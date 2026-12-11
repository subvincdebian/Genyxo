package ratelimit

import (
	"context"
	"fmt"
	"sync"
	"time"
)

// SlidingWindowLuaScript is the atomic Redis Lua script for per-org / per-user
// RPM and TPM sliding-window rate limiting.
// KEYS[1] = zset key for requests (RPM)
// KEYS[2] = zset key for tokens (TPM)
// ARGV[1] = now_ms
// ARGV[2] = window_ms (60000)
// ARGV[3] = rpm_limit
// ARGV[4] = tpm_limit
// ARGV[5] = estimated_tokens
// ARGV[6] = unique_member_id
const SlidingWindowLuaScript = `
local now = tonumber(ARGV[1])
local window = tonumber(ARGV[2])
local rpm_limit = tonumber(ARGV[3])
local tpm_limit = tonumber(ARGV[4])
local req_tokens = tonumber(ARGV[5])
local member = ARGV[6]
local cutoff = now - window

redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', cutoff)
redis.call('ZREMRANGEBYSCORE', KEYS[2], '-inf', cutoff)

local cur_rpm = redis.call('ZCARD', KEYS[1])
if rpm_limit > 0 and cur_rpm >= rpm_limit then
  return {0, cur_rpm, 0, 'rpm_exceeded'}
end

local tok_entries = redis.call('ZRANGE', KEYS[2], 0, -1)
local cur_tpm = 0
for _, entry in ipairs(tok_entries) do
  local sep = string.find(entry, ':')
  if sep then
    cur_tpm = cur_tpm + (tonumber(string.sub(entry, sep + 1)) or 0)
  end
end

if tpm_limit > 0 and (cur_tpm + req_tokens) > tpm_limit then
  return {0, cur_rpm, cur_tpm, 'tpm_exceeded'}
end

redis.call('ZADD', KEYS[1], now, member)
redis.call('PEXPIRE', KEYS[1], window + 5000)

if req_tokens > 0 then
  redis.call('ZADD', KEYS[2], now, member .. ':' .. tostring(req_tokens))
  redis.call('PEXPIRE', KEYS[2], window + 5000)
end

return {1, cur_rpm + 1, cur_tpm + req_tokens, 'ok'}
`

// Quota defines per-minute request and token limits.
type Quota struct {
	RPM int64
	TPM int64
}

// Decision is the result of a rate-limit check.
type Decision struct {
	Allowed      bool
	Reason       string
	RemainingRPM int64
	RemainingTPM int64
	RetryAfter   time.Duration
}

// Limiter enforces per-org and per-user RPM & TPM sliding windows.
type Limiter interface {
	Allow(ctx context.Context, orgID, userID string, estimatedTokens int64, orgQuota, userQuota Quota) Decision
	RecordActualTokens(ctx context.Context, orgID, userID string, deltaTokens int64)
}

type windowEntry struct {
	ts     int64 // unix milliseconds
	tokens int64
}

type bucket struct {
	mu      sync.Mutex
	entries []windowEntry
	sumTok  int64
}

func (b *bucket) prune(cutoff int64) {
	i := 0
	for i < len(b.entries) && b.entries[i].ts <= cutoff {
		b.sumTok -= b.entries[i].tokens
		i++
	}
	if i > 0 {
		copy(b.entries, b.entries[i:])
		b.entries = b.entries[:len(b.entries)-i]
		if b.sumTok < 0 {
			b.sumTok = 0
		}
	}
}

// MemoryLimiter is a lock-sharded sliding-window limiter suitable for single-node
// high concurrency and unit/benchmark testing.
type MemoryLimiter struct {
	window  time.Duration
	nowFunc func() time.Time
	mu      sync.RWMutex
	buckets map[string]*bucket
}

// NewMemoryLimiter creates a sliding-window limiter (default 1 minute window).
func NewMemoryLimiter(window time.Duration) *MemoryLimiter {
	if window <= 0 {
		window = time.Minute
	}
	return &MemoryLimiter{
		window:  window,
		nowFunc: time.Now,
		buckets: make(map[string]*bucket),
	}
}

func (l *MemoryLimiter) getBucket(key string) *bucket {
	l.mu.RLock()
	b, ok := l.buckets[key]
	l.mu.RUnlock()
	if ok {
		return b
	}
	l.mu.Lock()
	defer l.mu.Unlock()
	if b, ok = l.buckets[key]; ok {
		return b
	}
	b = &bucket{}
	l.buckets[key] = b
	return b
}

func (l *MemoryLimiter) checkAndAdd(key string, nowMs int64, tokens int64, q Quota) (bool, string, int64, int64, time.Duration) {
	b := l.getBucket(key)
	b.mu.Lock()
	defer b.mu.Unlock()

	cutoff := nowMs - l.window.Milliseconds()
	b.prune(cutoff)

	curRPM := int64(len(b.entries))
	if q.RPM > 0 && curRPM >= q.RPM {
		retry := time.Second
		if len(b.entries) > 0 {
			waitMs := (b.entries[0].ts + l.window.Milliseconds()) - nowMs
			if waitMs > 0 {
				retry = time.Duration(waitMs) * time.Millisecond
			}
		}
		return false, "rpm_exceeded", 0, max64(0, q.TPM-b.sumTok), retry
	}

	if q.TPM > 0 && b.sumTok+tokens > q.TPM {
		retry := time.Second
		if len(b.entries) > 0 {
			waitMs := (b.entries[0].ts + l.window.Milliseconds()) - nowMs
			if waitMs > 0 {
				retry = time.Duration(waitMs) * time.Millisecond
			}
		}
		return false, "tpm_exceeded", max64(0, q.RPM-curRPM), max64(0, q.TPM-b.sumTok), retry
	}

	b.entries = append(b.entries, windowEntry{ts: nowMs, tokens: tokens})
	b.sumTok += tokens
	return true, "ok", max64(0, q.RPM-(curRPM+1)), max64(0, q.TPM-b.sumTok), 0
}

// Allow checks both org-level and user-level quotas, rolling back the org reservation
// if the user-level quota rejects the request.
func (l *MemoryLimiter) Allow(_ context.Context, orgID, userID string, estimatedTokens int64, orgQuota, userQuota Quota) Decision {
	nowMs := l.nowFunc().UnixMilli()
	orgAdded := false

	if orgID != "" && (orgQuota.RPM > 0 || orgQuota.TPM > 0) {
		ok, reason, remRPM, remTPM, retry := l.checkAndAdd("org:"+orgID, nowMs, estimatedTokens, orgQuota)
		if !ok {
			return Decision{
				Allowed:      false,
				Reason:       fmt.Sprintf("org_%s", reason),
				RemainingRPM: remRPM,
				RemainingTPM: remTPM,
				RetryAfter:   retry,
			}
		}
		orgAdded = true
	}

	if userID != "" && (userQuota.RPM > 0 || userQuota.TPM > 0) {
		ok, reason, remRPM, remTPM, retry := l.checkAndAdd("user:"+orgID+":"+userID, nowMs, estimatedTokens, userQuota)
		if !ok {
			if orgAdded {
				l.rollbackLast("org:"+orgID, nowMs, estimatedTokens)
			}
			return Decision{
				Allowed:      false,
				Reason:       fmt.Sprintf("user_%s", reason),
				RemainingRPM: remRPM,
				RemainingTPM: remTPM,
				RetryAfter:   retry,
			}
		}
		return Decision{
			Allowed:      true,
			Reason:       "ok",
			RemainingRPM: remRPM,
			RemainingTPM: remTPM,
		}
	}

	return Decision{Allowed: true, Reason: "ok"}
}

func (l *MemoryLimiter) rollbackLast(key string, ts int64, tokens int64) {
	b := l.getBucket(key)
	b.mu.Lock()
	defer b.mu.Unlock()
	for i := len(b.entries) - 1; i >= 0; i-- {
		if b.entries[i].ts == ts && b.entries[i].tokens == tokens {
			b.sumTok -= b.entries[i].tokens
			b.entries = append(b.entries[:i], b.entries[i+1:]...)
			return
		}
	}
}

// RecordActualTokens adjusts the token counter after stream completion when
// actual output tokens exceed the initial estimate.
func (l *MemoryLimiter) RecordActualTokens(_ context.Context, orgID, userID string, deltaTokens int64) {
	if deltaTokens <= 0 {
		return
	}
	nowMs := l.nowFunc().UnixMilli()
	if orgID != "" {
		b := l.getBucket("org:" + orgID)
		b.mu.Lock()
		b.entries = append(b.entries, windowEntry{ts: nowMs, tokens: deltaTokens})
		b.sumTok += deltaTokens
		b.mu.Unlock()
	}
	if userID != "" {
		b := l.getBucket("user:" + orgID + ":" + userID)
		b.mu.Lock()
		b.entries = append(b.entries, windowEntry{ts: nowMs, tokens: deltaTokens})
		b.sumTok += deltaTokens
		b.mu.Unlock()
	}
}

func max64(a, b int64) int64 {
	if a > b {
		return a
	}
	return b
}
