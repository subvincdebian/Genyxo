package providers

import (
	"context"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"
	"time"
)

type scripted struct {
	name   string
	calls  int
	stream func(ctx context.Context, req Request, onChunk func(Chunk) error) (Usage, string, error)
}

func (s *scripted) Name() string { return s.name }
func (s *scripted) Stream(ctx context.Context, req Request, onChunk func(Chunk) error) (Usage, string, error) {
	s.calls++
	return s.stream(ctx, req, onChunk)
}

func says(parts ...string) func(context.Context, Request, func(Chunk) error) (Usage, string, error) {
	return func(_ context.Context, _ Request, onChunk func(Chunk) error) (Usage, string, error) {
		for _, p := range parts {
			if err := onChunk(Chunk{Delta: p}); err != nil {
				return Usage{}, "", err
			}
		}
		return Usage{OutputTokens: int64(len(parts))}, "stop", nil
	}
}

func fails(err error) func(context.Context, Request, func(Chunk) error) (Usage, string, error) {
	return func(context.Context, Request, func(Chunk) error) (Usage, string, error) { return Usage{}, "", err }
}

func TestNoSwitchAfterTheFirstChunk(t *testing.T) {
	primary := &scripted{name: "openai", stream: func(_ context.Context, _ Request, onChunk func(Chunk) error) (Usage, string, error) {
		_ = onChunk(Chunk{Delta: "Hello wor"})
		return Usage{}, "", io.ErrUnexpectedEOF
	}}
	backup := &scripted{name: "anthropic", stream: says("Hello world")}
	third := &scripted{name: "gemini", stream: says("Hello world")}
	r := NewRouter(time.Second, 5, time.Minute)
	r.Register(primary)
	r.Register(backup)
	r.Register(third)
	var out strings.Builder
	res, err := r.Stream(context.Background(), Request{Model: "gpt", FallbackModels: []string{"claude", "gemini"}}, func(c Chunk) error {
		out.WriteString(c.Delta)
		return nil
	})
	if !errors.Is(err, ErrStreamInterrupted) || out.String() != "Hello wor" || backup.calls+third.calls != 0 || res.Provider != "openai" {
		t.Fatalf("err=%v out=%q backup=%d third=%d", err, out.String(), backup.calls, third.calls)
	}
}

func TestAllCandidatesFailAtOnce(t *testing.T) {
	r := NewRouter(time.Hour, 5, time.Minute)
	r.Register(&scripted{name: "openai", stream: fails(&StatusError{Provider: "openai", Status: 500})})
	r.Register(&scripted{name: "anthropic", stream: fails(&StatusError{Provider: "anthropic", Status: 503})})
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	_, err := r.Stream(ctx, Request{Model: "gpt", FallbackModels: []string{"claude"}}, func(Chunk) error { return nil })
	var status *StatusError
	if !errors.As(err, &status) || ctx.Err() != nil {
		t.Fatalf("expected the provider error right away, got %v", err)
	}
}

func TestFallbackModelIsReported(t *testing.T) {
	r := NewRouter(time.Hour, 5, time.Minute)
	r.Register(&scripted{name: "openai", stream: fails(&StatusError{Provider: "openai", Status: 500})})
	r.Register(&scripted{name: "anthropic", stream: says("ok")})
	res, err := r.Stream(context.Background(), Request{Model: "gpt", FallbackModels: []string{"claude"}}, func(c Chunk) error {
		if c.Model != "claude" {
			t.Fatalf("chunk names %q", c.Model)
		}
		return nil
	})
	if err != nil || res.Model != "claude" {
		t.Fatalf("%+v %v", res, err)
	}
}

func TestOnlyProviderFaultsOpenTheCircuit(t *testing.T) {
	for status, open := range map[int]bool{400: false, 401: false, 404: false, 422: false, 429: true, 500: true, 503: true} {
		r := NewRouter(time.Hour, 2, time.Minute)
		r.Register(&scripted{name: "openai", stream: fails(&StatusError{Provider: "openai", Status: status})})
		for range 3 {
			_, _ = r.Stream(context.Background(), Request{Model: "gpt"}, func(Chunk) error { return nil })
		}
		if got := r.Health()[0].CircuitState == string(StateOpen); got != open {
			t.Fatalf("status %d: open=%v", status, got)
		}
	}
}

func TestHalfOpenLetsOneProbeThrough(t *testing.T) {
	now := time.Now()
	cb := NewCircuitBreaker("openai", 1, time.Second)
	cb.nowFunc = func() time.Time { return now }
	cb.RecordFailure()
	if cb.Allow() || cb.Reachable() {
		t.Fatal("open circuit let a request through")
	}
	now = now.Add(2 * time.Second)
	if !cb.Allow() || cb.Allow() {
		t.Fatal("expected exactly one probe")
	}
	cb.Release()
	if !cb.Allow() {
		t.Fatal("an undecided probe blocked the circuit")
	}
	cb.RecordSuccess(time.Second, Usage{})
	if !cb.Allow() || !cb.Allow() {
		t.Fatal("circuit did not close")
	}
}

func TestMedianLatency(t *testing.T) {
	cb := NewCircuitBreaker("openai", 1, time.Second)
	for _, ms := range []int{100, 900, 200} {
		cb.RecordSuccess(time.Duration(ms)*time.Millisecond, Usage{})
	}
	if got := cb.Snapshot(); got.P50LatencyMs != 200 || got.LatencyBuckets[0] != 2 || got.LatencyBuckets[2] != 3 {
		t.Fatalf("%+v", got)
	}
}

func TestSystemMessagesTemperatureAndKeyReachTheProvider(t *testing.T) {
	zero := 0.0
	req := Request{Model: "m", SystemPrompt: "first", Temperature: &zero, Messages: []Message{{Role: "system", Content: "second"}, {Role: "user", Content: "hi"}}}
	for name, build := range map[string]func(string) Provider{
		"openai":    func(u string) Provider { return NewOpenAIProvider("test-only", u) },
		"anthropic": func(u string) Provider { return NewAnthropicProvider("test-only", u) },
		"gemini":    func(u string) Provider { return NewGeminiProvider("test-only", u) },
	} {
		var body, query, key string
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			raw, _ := io.ReadAll(r.Body)
			body, query, key = string(raw), r.URL.RawQuery, r.Header.Get("x-goog-api-key")
			w.WriteHeader(http.StatusBadRequest)
		}))
		_, _, err := build(srv.URL).Stream(context.Background(), req, func(Chunk) error { return nil })
		srv.Close()
		if err == nil || !strings.Contains(body, "first") || !strings.Contains(body, "second") || !strings.Contains(body, `"temperature":0`) {
			t.Fatalf("%s sent %s", name, body)
		}
		if name == "gemini" && (key != "test-only" || strings.Contains(query, "test-only")) {
			t.Fatalf("gemini key left in the address: %q", query)
		}
	}
}

func TestSilentProvidersTimeOut(t *testing.T) {
	release := make(chan struct{})
	for _, headers := range []bool{true, false} {
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			_, _ = io.Copy(io.Discard, r.Body)
			if headers {
				w.WriteHeader(http.StatusOK)
				w.(http.Flusher).Flush()
			}
			select {
			case <-release:
			case <-r.Context().Done():
			}
		}))
		p := NewOpenAIProvider("test-only", srv.URL, Timeouts{Header: 80 * time.Millisecond, Idle: 80 * time.Millisecond})
		start := time.Now()
		_, _, err := p.Stream(context.Background(), Request{Model: "m"}, func(Chunk) error { return nil })
		if err == nil || !providerAtFault(err) || time.Since(start) > 5*time.Second {
			t.Fatalf("headers=%v err=%v", headers, err)
		}
		srv.CloseClientConnections()
		srv.Close()
	}
	close(release)
}

func TestReadyNeedsAConfiguredProvider(t *testing.T) {
	r := NewRouter(time.Second, 1, time.Minute)
	r.Register(NewOpenAIProvider("", ""))
	if r.Ready() {
		t.Fatal("ready without a key")
	}
	r.Register(NewAnthropicProvider("test-only", ""))
	if !r.Ready() || !slices.ContainsFunc(r.Health(), func(h HealthSnapshot) bool { return h.Provider == "anthropic" }) {
		t.Fatal("not ready with a configured provider")
	}
}
