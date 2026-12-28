package streamstore

import (
	"context"
	"strconv"
	"sync"
	"time"
)

type claim struct {
	streamID string
	expires  time.Time
}

type claimTable struct {
	mu      sync.Mutex
	entries map[string]claim
}

func (t *claimTable) take(key, streamID string, ttl time.Duration) (string, bool) {
	now := time.Now()
	t.mu.Lock()
	defer t.mu.Unlock()
	if held, ok := t.entries[key]; ok && now.Before(held.expires) {
		return held.streamID, false
	}
	if t.entries == nil {
		t.entries = make(map[string]claim)
	}
	t.entries[key] = claim{streamID: streamID, expires: now.Add(ttl)}
	return streamID, true
}

func (t *claimTable) drop(key, streamID string) {
	t.mu.Lock()
	defer t.mu.Unlock()
	if t.entries[key].streamID == streamID {
		delete(t.entries, key)
	}
}

func (t *claimTable) cleanup() {
	now := time.Now()
	t.mu.Lock()
	defer t.mu.Unlock()
	for key, held := range t.entries {
		if now.After(held.expires) {
			delete(t.entries, key)
		}
	}
}

func (s *MemoryStore) Claim(_ context.Context, key, streamID string) (string, bool) {
	return s.claims.take(key, streamID, s.ttl)
}

func (s *MemoryStore) Release(_ context.Context, key, streamID string) {
	s.claims.drop(key, streamID)
}

func (s *MemoryStore) Ping(context.Context) error { return nil }

const releaseClaimScript = `if redis.call("GET", KEYS[1]) == ARGV[1] then return redis.call("DEL", KEYS[1]) end return 0`

func claimKey(key string) string { return "ai_gateway:claim:" + key }

func (r *RedisStreamsStore) command(ctx context.Context, args ...string) (any, error) {
	conn, br, bw, err := r.dial(ctx)
	if err != nil {
		return nil, err
	}
	defer conn.Close()
	if err := writeRESP(bw, args...); err != nil {
		return nil, err
	}
	if err := bw.Flush(); err != nil {
		return nil, err
	}
	return readRESP(br)
}

func (r *RedisStreamsStore) Claim(ctx context.Context, key, streamID string) (string, bool) {
	holder, claimed := r.local.Claim(ctx, key, streamID)
	if !claimed || r.addr == "" {
		return holder, claimed
	}
	reply, err := r.command(ctx, "SET", claimKey(key), streamID, "NX", "PX", strconv.FormatInt(r.ttl.Milliseconds(), 10))
	if err != nil || reply != nil {
		return streamID, true
	}
	current, err := r.command(ctx, "GET", claimKey(key))
	if other, ok := current.(string); err == nil && ok && other != "" {
		r.local.Release(ctx, key, streamID)
		return other, false
	}
	return streamID, true
}

func (r *RedisStreamsStore) Release(ctx context.Context, key, streamID string) {
	if r.addr != "" {
		_, _ = r.command(ctx, "EVAL", releaseClaimScript, "1", claimKey(key), streamID)
	}
	r.local.Release(ctx, key, streamID)
}

func (r *RedisStreamsStore) Ping(ctx context.Context) error {
	_, err := r.command(ctx, "PING")
	return err
}
