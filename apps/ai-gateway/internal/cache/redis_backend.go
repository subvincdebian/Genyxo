package cache

import (
	"bufio"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"strconv"
	"strings"
	"time"
)

// redisBackend is a lightweight, zero-dependency RESP2 client for distributed L1
// exact cache sharing across multiple ai-gateway replicas.
type redisBackend struct {
	addr     string
	password string
	timeout  time.Duration
}

func newRedisBackend(addr, password string) *redisBackend {
	if strings.TrimSpace(addr) == "" {
		return nil
	}
	return &redisBackend{
		addr:     addr,
		password: password,
		timeout:  500 * time.Millisecond,
	}
}

func (r *redisBackend) Get(ctx context.Context, exactKey string) (*Entry, bool) {
	if r == nil {
		return nil, false
	}
	raw, ok := r.do(ctx, "GET", "aigw:cache:"+exactKey)
	if !ok || raw == "" {
		return nil, false
	}
	var e Entry
	if err := json.Unmarshal([]byte(raw), &e); err != nil {
		return nil, false
	}
	if time.Now().After(e.ExpiresAt) {
		return nil, false
	}
	return &e, true
}

func (r *redisBackend) Set(ctx context.Context, e *Entry, ttl time.Duration) {
	if r == nil || e == nil {
		return
	}
	payload, err := json.Marshal(e)
	if err != nil {
		return
	}
	ms := ttl.Milliseconds()
	if ms <= 0 {
		ms = 60_000
	}
	_, _ = r.do(ctx, "SET", "aigw:cache:"+e.ExactKey, string(payload), "PX", strconv.FormatInt(ms, 10))
}

func (r *redisBackend) do(ctx context.Context, args ...string) (string, bool) {
	dialer := net.Dialer{Timeout: r.timeout}
	conn, err := dialer.DialContext(ctx, "tcp", r.addr)
	if err != nil {
		return "", false
	}
	defer conn.Close()
	_ = conn.SetDeadline(time.Now().Add(r.timeout))

	rw := bufio.NewReadWriter(bufio.NewReader(conn), bufio.NewWriter(conn))
	if r.password != "" {
		if err := writeRESP(rw.Writer, "AUTH", r.password); err != nil {
			return "", false
		}
		if _, ok := readRESP(rw.Reader); !ok {
			return "", false
		}
	}
	if err := writeRESP(rw.Writer, args...); err != nil {
		return "", false
	}
	return readRESP(rw.Reader)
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
	return w.Flush()
}

func readRESP(r *bufio.Reader) (string, bool) {
	line, err := r.ReadString('\n')
	if err != nil || len(line) < 3 {
		return "", false
	}
	switch line[0] {
	case '+':
		return strings.TrimSuffix(line[1:], "\r\n"), true
	case '$':
		n, err := strconv.Atoi(strings.TrimSuffix(line[1:], "\r\n"))
		if err != nil || n < 0 {
			return "", false
		}
		buf := make([]byte, n+2)
		if _, err := io.ReadFull(r, buf); err != nil {
			return "", false
		}
		return string(buf[:n]), true
	default:
		return "", false
	}
}
