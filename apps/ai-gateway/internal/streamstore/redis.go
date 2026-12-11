package streamstore

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"strconv"
	"strings"
	"time"
)

// RedisStreamsStore implements Redis Streams persistence (XADD / XRANGE / XREAD / EXPIRE)
// using lightweight RESP2 over TCP, layered on top of MemoryStore for instant
// local fan-out and true cross-replica Last-Event-ID replay when a client
// reconnects to a different pod.
type RedisStreamsStore struct {
	addr     string
	password string
	ttl      time.Duration
	maxLen   int64
	local    *MemoryStore
}

// NewRedisStreamsStore creates a Redis Streams-backed resumable store.
func NewRedisStreamsStore(addr, password string, ttl time.Duration, maxLen int64) *RedisStreamsStore {
	if ttl <= 0 {
		ttl = 15 * time.Minute
	}
	if maxLen <= 0 {
		maxLen = 4096
	}
	return &RedisStreamsStore{
		addr:     addr,
		password: password,
		ttl:      ttl,
		maxLen:   maxLen,
		local:    NewMemoryStore(ttl, int(maxLen)),
	}
}

func (r *RedisStreamsStore) Create(ctx context.Context, streamID string, cancel context.CancelFunc) error {
	return r.local.Create(ctx, streamID, cancel)
}

func (r *RedisStreamsStore) Append(ctx context.Context, streamID string, ev Event) (Event, error) {
	ev, err := r.local.Append(ctx, streamID, ev)
	if err != nil {
		return ev, err
	}
	if r.addr != "" {
		_ = r.xadd(ctx, streamID, ev)
	}
	return ev, nil
}

func (r *RedisStreamsStore) MarkDone(ctx context.Context, streamID string) error {
	return r.local.MarkDone(ctx, streamID)
}

func (r *RedisStreamsStore) Cancel(ctx context.Context, streamID string) bool {
	return r.local.Cancel(ctx, streamID)
}

func (r *RedisStreamsStore) ActiveCount() int64 {
	return r.local.ActiveCount()
}

// CleanupExpired evicts expired finished streams from the local memory cache.
func (r *RedisStreamsStore) CleanupExpired() int {
	return r.local.CleanupExpired()
}

// Subscribe first checks the local MemoryStore; if the stream is not present
// locally (e.g. client reconnected to another replica with Last-Event-ID),
// it falls back to Redis Streams XRANGE + XREAD polling until completion.
func (r *RedisStreamsStore) Subscribe(ctx context.Context, streamID string, lastEventID string) (<-chan Event, error) {
	ch, err := r.local.Subscribe(ctx, streamID, lastEventID)
	if err == nil {
		return ch, nil
	}
	if !errors.Is(err, ErrStreamNotFound) || r.addr == "" {
		return nil, err
	}
	return r.subscribeRedis(ctx, streamID, lastEventID)
}

func (r *RedisStreamsStore) subscribeRedis(ctx context.Context, streamID, lastEventID string) (<-chan Event, error) {
	initial, lastRedisID, err := r.xrange(ctx, streamID, "-")
	if err != nil {
		return nil, err
	}
	if len(initial) == 0 {
		return nil, ErrStreamNotFound
	}

	minSeq := parseEventSeq(lastEventID)
	out := make(chan Event, 32)

	go func() {
		defer close(out)
		cursorRedisID := lastRedisID
		for _, ev := range initial {
			if ev.Seq > minSeq {
				select {
				case out <- ev:
				case <-ctx.Done():
					return
				}
			}
			if ev.Type == EventDone || ev.Type == EventError {
				return
			}
		}

		// Tail live events from Redis Streams until done/error or ctx cancel.
		ticker := time.NewTicker(100 * time.Millisecond)
		defer ticker.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
				startID := "(" + cursorRedisID
				batch, nextID, err := r.xrange(ctx, streamID, startID)
				if err != nil {
					return
				}
				if nextID != "" {
					cursorRedisID = nextID
				}
				for _, ev := range batch {
					if ev.Seq > minSeq {
						select {
						case out <- ev:
						case <-ctx.Done():
							return
						}
					}
					if ev.Type == EventDone || ev.Type == EventError {
						return
					}
				}
			}
		}
	}()

	return out, nil
}

func (r *RedisStreamsStore) dial(ctx context.Context) (net.Conn, *bufio.Reader, *bufio.Writer, error) {
	d := net.Dialer{Timeout: 2 * time.Second}
	conn, err := d.DialContext(ctx, "tcp", r.addr)
	if err != nil {
		return nil, nil, nil, err
	}
	_ = conn.SetDeadline(time.Now().Add(3 * time.Second))
	br := bufio.NewReader(conn)
	bw := bufio.NewWriter(conn)
	if r.password != "" {
		if err := writeRESP(bw, "AUTH", r.password); err != nil {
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

func (r *RedisStreamsStore) xadd(ctx context.Context, streamID string, ev Event) error {
	payload, err := json.Marshal(ev)
	if err != nil {
		return err
	}
	conn, br, bw, err := r.dial(ctx)
	if err != nil {
		return err
	}
	defer conn.Close()

	key := StreamKey(streamID)
	if err := writeRESP(bw, "XADD", key, "MAXLEN", "~", strconv.FormatInt(r.maxLen, 10), "*", "payload", string(payload)); err != nil {
		return err
	}
	if err := writeRESP(bw, "EXPIRE", key, strconv.Itoa(int(r.ttl.Seconds()))); err != nil {
		return err
	}
	if err := bw.Flush(); err != nil {
		return err
	}
	_, _ = readRESP(br)
	_, _ = readRESP(br)
	return nil
}

func (r *RedisStreamsStore) xrange(ctx context.Context, streamID, startID string) ([]Event, string, error) {
	conn, br, bw, err := r.dial(ctx)
	if err != nil {
		return nil, "", err
	}
	defer conn.Close()

	key := StreamKey(streamID)
	if err := writeRESP(bw, "XRANGE", key, startID, "+"); err != nil {
		return nil, "", err
	}
	if err := bw.Flush(); err != nil {
		return nil, "", err
	}

	val, err := readRESP(br)
	if err != nil {
		return nil, "", err
	}
	entries, ok := val.([]any)
	if !ok {
		return nil, "", nil
	}

	var events []Event
	var lastID string
	for _, item := range entries {
		pair, ok := item.([]any)
		if !ok || len(pair) < 2 {
			continue
		}
		if id, ok := pair[0].(string); ok {
			lastID = id
		}
		fields, ok := pair[1].([]any)
		if !ok {
			continue
		}
		for i := 0; i+1 < len(fields); i += 2 {
			k, _ := fields[i].(string)
			v, _ := fields[i+1].(string)
			if k == "payload" && v != "" {
				var ev Event
				if err := json.Unmarshal([]byte(v), &ev); err == nil {
					events = append(events, ev)
				}
			}
		}
	}
	return events, lastID, nil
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

// StreamKey returns the Redis Streams key for a given stream ID.
func StreamKey(streamID string) string {
	return "ai_gateway:stream:" + strings.TrimSpace(streamID)
}
