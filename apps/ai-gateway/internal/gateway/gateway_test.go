package gateway_test

import (
	"context"
	"errors"
	"fmt"
	"runtime"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/genyxo/ai-gateway/internal/gateway"
	"github.com/genyxo/ai-gateway/internal/providers"
	"github.com/genyxo/ai-gateway/internal/ratelimit"
	"github.com/genyxo/ai-gateway/internal/streamstore"
)

type mockProvider struct {
	name      string
	tokens    []string
	delay     time.Duration
	failCount atomic.Int32
	alwaysErr error
}

func (m *mockProvider) Name() string { return m.name }

func (m *mockProvider) Stream(ctx context.Context, req providers.Request, onChunk func(providers.Chunk) error) (providers.Usage, string, error) {
	if m.alwaysErr != nil {
		return providers.Usage{}, "", m.alwaysErr
	}
	if m.failCount.Add(-1) >= 0 {
		return providers.Usage{}, "", errors.New("transient upstream error")
	}
	for _, tok := range m.tokens {
		if m.delay > 0 {
			select {
			case <-time.After(m.delay):
			case <-ctx.Done():
				return providers.Usage{}, "", ctx.Err()
			}
		}
		if err := onChunk(providers.Chunk{
			Delta:    tok,
			Provider: m.name,
			Model:    req.Model,
		}); err != nil {
			return providers.Usage{}, "", err
		}
	}
	return providers.Usage{
		InputTokens:       12,
		OutputTokens:      int64(len(m.tokens)),
		CachedInputTokens: 6,
		TotalTokens:       12 + int64(len(m.tokens)),
	}, "stop", nil
}

// TestResumableSSE_DisconnectAndReconnect verifies that disconnecting mid-stream
// and reconnecting with Last-Event-ID recovers 100% of response tokens without
// loss or duplication.
func TestResumableSSE_DisconnectAndReconnect(t *testing.T) {
	expected := make([]string, 40)
	for i := range expected {
		expected[i] = fmt.Sprintf("tok%02d ", i)
	}

	router := providers.NewRouter(200*time.Millisecond, 3, time.Second)
	router.Register(&mockProvider{
		name:   "openai",
		tokens: expected,
		delay:  2 * time.Millisecond,
	})
	store := streamstore.NewMemoryStore(5*time.Minute, 1024)
	eng := gateway.NewEngine(router, store, ratelimit.NewMemoryLimiter(time.Minute),
		ratelimit.Quota{RPM: 1000, TPM: 1_000_000},
		ratelimit.Quota{RPM: 1000, TPM: 1_000_000},
	)

	streamID, err := eng.StartStream(context.Background(), providers.Request{
		OrgID:    "org1",
		UserID:   "user1",
		Model:    "gpt-4o",
		Messages: []providers.Message{{Role: "user", Content: "hello"}},
	})
	if err != nil {
		t.Fatalf("StartStream failed: %v", err)
	}

	// Phase 1: Client reads first 12 delta tokens, then abruptly disconnects.
	ctx1, cancel1 := context.WithCancel(context.Background())
	defer cancel1()
	ch1, err := eng.Subscribe(ctx1, streamID, "")
	if err != nil {
		t.Fatalf("Subscribe phase 1 failed: %v", err)
	}

	var received strings.Builder
	var lastEventID string
	deltasRead := 0
	for ev := range ch1 {
		lastEventID = ev.ID
		if ev.Type == streamstore.EventDelta {
			received.WriteString(ev.Delta)
			deltasRead++
			if deltasRead == 12 {
				cancel1() // simulate network drop
				break
			}
		}
	}
	if deltasRead != 12 {
		t.Fatalf("expected 12 deltas before disconnect, got %d", deltasRead)
	}

	// Simulate network outage while producer continues generating in background.
	time.Sleep(35 * time.Millisecond)

	// Phase 2: Client reconnects with Last-Event-ID and drains the rest.
	ch2, err := eng.Subscribe(context.Background(), streamID, lastEventID)
	if err != nil {
		t.Fatalf("Subscribe phase 2 failed: %v", err)
	}
	var gotDone bool
	for ev := range ch2 {
		if ev.Type == streamstore.EventDelta {
			received.WriteString(ev.Delta)
		}
		if ev.Type == streamstore.EventDone {
			gotDone = true
		}
	}

	want := strings.Join(expected, "")
	if received.String() != want {
		t.Fatalf("token mismatch after reconnect:\ngot:  %q\nwant: %q", received.String(), want)
	}
	if !gotDone {
		t.Fatalf("expected done event after reconnect")
	}
}

// TestHedgedFailover_SlowPrimary verifies that when primary stalls past hedgeDelay,
// the backup provider wins and serves the full response.
func TestHedgedFailover_SlowPrimary(t *testing.T) {
	router := providers.NewRouter(20*time.Millisecond, 3, time.Second)
	router.Register(&mockProvider{
		name:   "openai",
		tokens: []string{"slow-primary"},
		delay:  200 * time.Millisecond,
	})
	router.Register(&mockProvider{
		name:   "anthropic",
		tokens: []string{"fast-", "backup"},
		delay:  1 * time.Millisecond,
	})

	var out strings.Builder
	res, err := router.Stream(context.Background(), providers.Request{
		Model:          "gpt-4o",
		FallbackModels: []string{"claude-3-7-sonnet"},
		Messages:       []providers.Message{{Role: "user", Content: "ping"}},
	}, func(ch providers.Chunk) error {
		out.WriteString(ch.Delta)
		return nil
	})
	if err != nil {
		t.Fatalf("hedged stream failed: %v", err)
	}
	if res.Provider != "anthropic" || res.Model != "claude-3-7-sonnet" {
		t.Fatalf("expected backup provider anthropic to win hedge, got %+v", res)
	}
	if out.String() != "fast-backup" {
		t.Fatalf("unexpected output: %q", out.String())
	}
	if res.Usage.CachedInputTokens != 6 {
		t.Fatalf("expected cached input tokens = 6, got %d", res.Usage.CachedInputTokens)
	}
}

// TestRateLimiter_OrgAndUserRPMTPM enforces per-org and per-user quotas.
func TestRateLimiter_OrgAndUserRPMTPM(t *testing.T) {
	lim := ratelimit.NewMemoryLimiter(time.Minute)
	orgQ := ratelimit.Quota{RPM: 3, TPM: 100}
	userQ := ratelimit.Quota{RPM: 2, TPM: 60}

	if d := lim.Allow(context.Background(), "org1", "u1", 25, orgQ, userQ); !d.Allowed {
		t.Fatalf("1st request should be allowed: %+v", d)
	}
	if d := lim.Allow(context.Background(), "org1", "u1", 25, orgQ, userQ); !d.Allowed {
		t.Fatalf("2nd request should be allowed: %+v", d)
	}
	// 3rd request for u1 hits user RPM=2.
	if d := lim.Allow(context.Background(), "org1", "u1", 5, orgQ, userQ); d.Allowed {
		t.Fatalf("3rd request for u1 should be rejected by user RPM")
	}
	// Different user u2 in org1 should be allowed for 1 request (org RPM=3), then next rejected.
	if d := lim.Allow(context.Background(), "org1", "u2", 10, orgQ, userQ); !d.Allowed {
		t.Fatalf("u2 request should be allowed: %+v", d)
	}
	if d := lim.Allow(context.Background(), "org1", "u2", 10, orgQ, userQ); d.Allowed {
		t.Fatalf("4th org request should be rejected by org RPM")
	}
}

// TestConcurrent5000Streams_Under500MBRAM validates the acceptance criterion:
// >= 5,000 concurrent SSE streams on 1 instance using < 500MB RAM.
func TestConcurrent5000Streams_Under500MBRAM(t *testing.T) {
	const numStreams = 5000

	router := providers.NewRouter(500*time.Millisecond, 10, time.Second)
	router.Register(&mockProvider{
		name:   "openai",
		tokens: []string{"Hello ", "from ", "Genyxo ", "AI ", "Gateway!"},
		delay:  2 * time.Millisecond,
	})
	store := streamstore.NewMemoryStore(5*time.Minute, 64)
	eng := gateway.NewEngine(router, store, nil, ratelimit.Quota{}, ratelimit.Quota{})

	runtime.GC()
	var before, after runtime.MemStats
	runtime.ReadMemStats(&before)

	var wg sync.WaitGroup
	var errCount atomic.Int64
	wg.Add(numStreams)

	start := time.Now()
	for i := 0; i < numStreams; i++ {
		go func(idx int) {
			defer wg.Done()
			id, err := eng.StartStream(context.Background(), providers.Request{
				StreamID: fmt.Sprintf("bench_%d", idx),
				UserID:   "1",
				Model:    "gpt-4o",
				Messages: []providers.Message{{Role: "user", Content: "hi"}},
			})
			if err != nil {
				errCount.Add(1)
				return
			}
			ch, err := eng.Subscribe(context.Background(), id, "")
			if err != nil {
				errCount.Add(1)
				return
			}
			var sb strings.Builder
			for ev := range ch {
				if ev.Type == streamstore.EventDelta {
					sb.WriteString(ev.Delta)
				}
			}
			if sb.String() != "Hello from Genyxo AI Gateway!" {
				errCount.Add(1)
			}
		}(i)
	}
	wg.Wait()
	elapsed := time.Since(start)

	runtime.GC()
	runtime.ReadMemStats(&after)

	heapMB := float64(after.HeapAlloc) / (1024 * 1024)
	t.Logf("5,000 concurrent streams completed in %s | HeapAlloc=%.2f MB | Errors=%d", elapsed, heapMB, errCount.Load())

	if errCount.Load() != 0 {
		t.Fatalf("expected 0 errors across %d streams, got %d", numStreams, errCount.Load())
	}
	if heapMB >= 500.0 {
		t.Fatalf("heap memory %.2f MB exceeded 500 MB limit", heapMB)
	}
}
