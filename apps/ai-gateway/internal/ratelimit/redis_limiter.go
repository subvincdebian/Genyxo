package ratelimit

import (
	"bufio"
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"net"
	"strconv"
	"strings"
	"time"
)

// RedisLimiter executes SlidingWindowLuaScript atomically on Redis for
// cluster-wide per-org and per-user RPM/TPM enforcement, falling back to
// MemoryLimiter if Redis is transiently unreachable.
type RedisLimiter struct {
	addr     string
	password string
	window   time.Duration
	fallback *MemoryLimiter
}

// NewRedisLimiter creates a distributed Redis Lua sliding-window limiter.
func NewRedisLimiter(addr, password string, window time.Duration) *RedisLimiter {
	if window <= 0 {
		window = time.Minute
	}
	return &RedisLimiter{
		addr:     addr,
		password: password,
		window:   window,
		fallback: NewMemoryLimiter(window),
	}
}

func (l *RedisLimiter) Allow(ctx context.Context, orgID, userID string, estimatedTokens int64, orgQuota, userQuota Quota) Decision {
	if l.addr == "" {
		return l.fallback.Allow(ctx, orgID, userID, estimatedTokens, orgQuota, userQuota)
	}

	if orgID != "" && (orgQuota.RPM > 0 || orgQuota.TPM > 0) {
		dec, err := l.evalScope(ctx, "org:"+orgID, estimatedTokens, orgQuota)
		if err != nil {
			return l.fallback.Allow(ctx, orgID, userID, estimatedTokens, orgQuota, userQuota)
		}
		if !dec.Allowed {
			dec.Reason = "org_" + dec.Reason
			return dec
		}
	}

	if userID != "" && (userQuota.RPM > 0 || userQuota.TPM > 0) {
		dec, err := l.evalScope(ctx, "user:"+orgID+":"+userID, estimatedTokens, userQuota)
		if err != nil {
			return l.fallback.Allow(ctx, orgID, userID, estimatedTokens, orgQuota, userQuota)
		}
		if !dec.Allowed {
			dec.Reason = "user_" + dec.Reason
			return dec
		}
		return dec
	}

	return Decision{Allowed: true, Reason: "ok"}
}

func (l *RedisLimiter) RecordActualTokens(ctx context.Context, orgID, userID string, deltaTokens int64) {
	if deltaTokens <= 0 {
		return
	}
	if l.addr == "" {
		l.fallback.RecordActualTokens(ctx, orgID, userID, deltaTokens)
		return
	}
	nowMs := strconv.FormatInt(time.Now().UnixMilli(), 10)
	ttlMs := strconv.FormatInt(l.window.Milliseconds()+5000, 10)
	member := randomMember() + ":" + strconv.FormatInt(deltaTokens, 10)

	if orgID != "" {
		_ = l.zaddToken(ctx, "ai_gateway:rl:tpm:org:"+orgID, nowMs, member, ttlMs)
	}
	if userID != "" {
		_ = l.zaddToken(ctx, "ai_gateway:rl:tpm:user:"+orgID+":"+userID, nowMs, member, ttlMs)
	}
}

func (l *RedisLimiter) evalScope(ctx context.Context, scopeKey string, estTokens int64, q Quota) (Decision, error) {
	conn, br, bw, err := l.dial(ctx)
	if err != nil {
		return Decision{}, err
	}
	defer conn.Close()

	rpmKey := "ai_gateway:rl:rpm:" + scopeKey
	tpmKey := "ai_gateway:rl:tpm:" + scopeKey
	nowMs := strconv.FormatInt(time.Now().UnixMilli(), 10)
	winMs := strconv.FormatInt(l.window.Milliseconds(), 10)
	member := randomMember()

	if err := writeRESP(bw,
		"EVAL", SlidingWindowLuaScript, "2",
		rpmKey, tpmKey,
		nowMs, winMs,
		strconv.FormatInt(q.RPM, 10),
		strconv.FormatInt(q.TPM, 10),
		strconv.FormatInt(estTokens, 10),
		member,
	); err != nil {
		return Decision{}, err
	}
	if err := bw.Flush(); err != nil {
		return Decision{}, err
	}

	raw, err := readRESP(br)
	if err != nil {
		return Decision{}, err
	}
	arr, ok := raw.([]any)
	if !ok || len(arr) < 4 {
		return Decision{}, errors.New("unexpected redis lua response")
	}

	allowedInt, _ := arr[0].(int64)
	curRPM, _ := arr[1].(int64)
	curTPM, _ := arr[2].(int64)
	reason, _ := arr[3].(string)

	dec := Decision{
		Allowed:      allowedInt == 1,
		Reason:       reason,
		RemainingRPM: max64(0, q.RPM-curRPM),
		RemainingTPM: max64(0, q.TPM-curTPM),
	}
	if !dec.Allowed {
		dec.RetryAfter = 2 * time.Second
	}
	return dec, nil
}

func (l *RedisLimiter) zaddToken(ctx context.Context, key, score, member, pexpireMs string) error {
	conn, br, bw, err := l.dial(ctx)
	if err != nil {
		return err
	}
	defer conn.Close()
	if err := writeRESP(bw, "ZADD", key, score, member); err != nil {
		return err
	}
	if err := writeRESP(bw, "PEXPIRE", key, pexpireMs); err != nil {
		return err
	}
	if err := bw.Flush(); err != nil {
		return err
	}
	_, _ = readRESP(br)
	_, _ = readRESP(br)
	return nil
}

func (l *RedisLimiter) dial(ctx context.Context) (net.Conn, *bufio.Reader, *bufio.Writer, error) {
	d := net.Dialer{Timeout: 1500 * time.Millisecond}
	conn, err := d.DialContext(ctx, "tcp", l.addr)
	if err != nil {
		return nil, nil, nil, err
	}
	_ = conn.SetDeadline(time.Now().Add(2 * time.Second))
	br := bufio.NewReader(conn)
	bw := bufio.NewWriter(conn)
	if l.password != "" {
		if err := writeRESP(bw, "AUTH", l.password); err != nil {
			conn.Close()
			return nil, nil, nil, err
		}
		if err := bw.Flush(); err != nil {
			conn.Close()
			return nil, nil, nil, err
		}
		if _, err := readRESP(br); err != nil {
			conn.Close()
			return nil, nil, nil, err
		}
	}
	return conn, br, bw, nil
}

func randomMember() string {
	var b [8]byte
	_, _ = rand.Read(b[:])
	return hex.EncodeToString(b[:])
}

func writeRESP(w *bufio.Writer, args ...string) error {
	if _, err := fmt.Fprintf(w, "*%d\r\n", len(args)); err != nil {
		return err
	}
	for _, a := range args {
		if _, err := fmt.Fprintf(w, "$%d\r\n%s\r\n", len(a), a); err != nil {
			return err
		}
	}
	return nil
}

func readRESP(r *bufio.Reader) (any, error) {
	line, err := r.ReadString('\n')
	if err != nil {
		return nil, err
	}
	line = strings.TrimSuffix(strings.TrimSuffix(line, "\n"), "\r")
	if len(line) == 0 {
		return nil, io.ErrUnexpectedEOF
	}
	switch line[0] {
	case '+':
		return line[1:], nil
	case '-':
		return nil, errors.New(line[1:])
	case ':':
		return strconv.ParseInt(line[1:], 10, 64)
	case '$':
		n, err := strconv.Atoi(line[1:])
		if err != nil {
			return nil, err
		}
		if n < 0 {
			return nil, nil
		}
		buf := make([]byte, n+2)
		if _, err := io.ReadFull(r, buf); err != nil {
			return nil, err
		}
		return string(buf[:n]), nil
	case '*':
		n, err := strconv.Atoi(line[1:])
		if err != nil {
			return nil, err
		}
		if n < 0 {
			return nil, nil
		}
		arr := make([]any, n)
		for i := 0; i < n; i++ {
			v, err := readRESP(r)
			if err != nil {
				return nil, err
			}
			arr[i] = v
		}
		return arr, nil
	default:
		return line, nil
	}
}
