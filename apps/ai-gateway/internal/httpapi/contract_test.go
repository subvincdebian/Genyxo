package httpapi

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/genyxo/ai-gateway/internal/auth"
	"github.com/genyxo/ai-gateway/internal/gateway"
	"github.com/genyxo/ai-gateway/internal/providers"
	"github.com/genyxo/ai-gateway/internal/ratelimit"
	"github.com/genyxo/ai-gateway/internal/streamstore"
)

func fixture(t *testing.T, name string) string {
	t.Helper()
	raw, err := os.ReadFile("../../../../packages/contracts/fixtures/" + name)
	if err != nil {
		t.Fatal(err)
	}
	return strings.ReplaceAll(string(raw), "\r\n", "\n")
}

func render(t *testing.T, lastEventID string, events ...streamstore.Event) string {
	t.Helper()
	var out strings.Builder
	w := newSSEWriter(&out, "anthropic", lastEventID)
	for _, ev := range events {
		if err := w.write(ev); err != nil {
			t.Fatal(err)
		}
	}
	return out.String()
}

func TestAnthropicStreamMatchesTheSharedFixture(t *testing.T) {
	usage := &streamstore.Usage{InputTokens: 10, OutputTokens: 2, CachedInputTokens: 4}
	started := streamstore.Event{ID: "1-0", StreamID: "s1", Seq: 1, Type: streamstore.EventStarted, Model: "gpt-4o"}
	first := streamstore.Event{ID: "2-0", StreamID: "s1", Seq: 2, Type: streamstore.EventDelta, Delta: "Hel", Model: "claude-sonnet"}
	second := streamstore.Event{ID: "3-0", StreamID: "s1", Seq: 3, Type: streamstore.EventDelta, Delta: "lo", Model: "claude-sonnet"}
	spent := streamstore.Event{ID: "4-0", StreamID: "s1", Seq: 4, Type: streamstore.EventUsage, Usage: usage, Model: "claude-sonnet"}
	done := streamstore.Event{ID: "5-0", StreamID: "s1", Seq: 5, Type: streamstore.EventDone, FinishReason: "end_turn", Usage: usage, Model: "claude-sonnet"}
	failed := streamstore.Event{ID: "3-0", StreamID: "s1", Seq: 3, Type: streamstore.EventError, ErrorCode: "stream_interrupted", ErrorMessage: "the answer was cut off before it finished"}

	whole := fixture(t, "messages-stream.sse")
	if got := render(t, "", started, first, second, spent, done); got != whole {
		t.Fatalf("stream drifted from the fixture:\n%s", got)
	}
	if got := render(t, "", started, first, failed); got != fixture(t, "messages-stream-error.sse") {
		t.Fatalf("error stream drifted from the fixture:\n%s", got)
	}
	resumed := render(t, "2-0", second, spent, done)
	if strings.Contains(resumed, "message_start") || !strings.HasSuffix(whole, resumed) {
		t.Fatalf("resumed stream repeated its beginning:\n%s", resumed)
	}
}

type countingProvider struct {
	calls atomic.Int64
	hold  chan struct{}
	fail  atomic.Bool
}

func (*countingProvider) Name() string { return "openai" }
func (p *countingProvider) Stream(ctx context.Context, _ providers.Request, onChunk func(providers.Chunk) error) (providers.Usage, string, error) {
	p.calls.Add(1)
	if p.hold != nil {
		select {
		case <-p.hold:
		case <-ctx.Done():
			return providers.Usage{}, "", ctx.Err()
		}
	}
	if p.fail.Load() {
		return providers.Usage{}, "", errors.New("down")
	}
	return providers.Usage{OutputTokens: 1}, "stop", onChunk(providers.Chunk{Delta: "paid answer"})
}

func idempotentServer(p providers.Provider) *Server {
	router := providers.NewRouter(time.Hour, 5, time.Minute)
	router.Register(p)
	eng := gateway.NewEngine(router, streamstore.NewMemoryStore(time.Minute, 64), nil, ratelimit.Quota{}, ratelimit.Quota{})
	return NewServer(eng, auth.NewKeyStore("one:org:1,two:org:2"), "secret", time.Second)
}

func ask(ctx context.Context, s *Server, key, idem, body string) *httptest.ResponseRecorder {
	r := httptest.NewRequest(http.MethodPost, "/v1/messages", strings.NewReader(body)).WithContext(ctx)
	r.Header.Set("Authorization", "Bearer "+key)
	if idem != "" {
		r.Header.Set("Idempotency-Key", idem)
	}
	w := httptest.NewRecorder()
	s.ServeHTTP(w, r)
	return w
}

const plainBody = `{"model":"gpt","messages":[{"role":"user","content":"hi"}]}`
const streamBody = `{"model":"gpt","stream":true,"messages":[{"role":"user","content":"hi"}]}`

func TestIdempotencyKeyPaysOnce(t *testing.T) {
	for _, body := range []string{plainBody, streamBody} {
		p := &countingProvider{}
		s := idempotentServer(p)
		for range 3 {
			if w := ask(context.Background(), s, "one", "retry-1", body); w.Code != 200 || strings.Count(w.Body.String(), "paid answer") != 1 {
				t.Fatalf("%d %s", w.Code, w.Body.String())
			}
		}
		if p.calls.Load() != 1 {
			t.Fatalf("provider was paid %d times", p.calls.Load())
		}
		ask(context.Background(), s, "two", "retry-1", body)
		ask(context.Background(), s, "one", "retry-2", body)
		ask(context.Background(), s, "one", "", body)
		if p.calls.Load() != 4 {
			t.Fatalf("keys are not separate: %d", p.calls.Load())
		}
	}
	if w := ask(context.Background(), idempotentServer(&countingProvider{}), "one", strings.Repeat("k", 256), plainBody); w.Code != http.StatusBadRequest {
		t.Fatalf("long key accepted: %d", w.Code)
	}
}

func TestRetryAfterAClientTimeoutJoinsTheFirstAnswer(t *testing.T) {
	p := &countingProvider{hold: make(chan struct{})}
	s := idempotentServer(p)
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Millisecond)
	defer cancel()
	ask(ctx, s, "one", "k", plainBody)
	time.AfterFunc(30*time.Millisecond, func() { close(p.hold) })
	w := ask(context.Background(), s, "one", "k", plainBody)
	if w.Code != 200 || w.Header().Get("Idempotency-Replayed") != "true" || p.calls.Load() != 1 {
		t.Fatalf("%d %s calls=%d", w.Code, w.Body.String(), p.calls.Load())
	}
}

func TestFailedRequestsMayBeRetriedWithTheSameKey(t *testing.T) {
	for _, body := range []string{plainBody, streamBody} {
		p := &countingProvider{}
		p.fail.Store(true)
		s := idempotentServer(p)
		if w := ask(context.Background(), s, "one", "k", body); strings.Contains(w.Body.String(), "paid answer") || !strings.Contains(w.Body.String(), "did not answer") {
			t.Fatalf("%d %s", w.Code, w.Body.String())
		}
		p.fail.Store(false)
		if w := ask(context.Background(), s, "one", "k", body); !strings.Contains(w.Body.String(), "paid answer") {
			t.Fatalf("%d %s", w.Code, w.Body.String())
		}
	}
}

func TestRepeatedStreamIDReplaysTheFinishedStream(t *testing.T) {
	p := &countingProvider{}
	s := idempotentServer(p)
	body := strings.Replace(streamBody, "{", `{"stream_id":"same",`, 1)
	for range 2 {
		if w := ask(context.Background(), s, "one", "", body); strings.Count(w.Body.String(), "paid answer") != 1 {
			t.Fatal(w.Body.String())
		}
	}
	if p.calls.Load() != 1 {
		t.Fatalf("finished stream was generated again: %d", p.calls.Load())
	}
}

type offlineStore struct{ *streamstore.MemoryStore }

func (offlineStore) Ping(context.Context) error { return errors.New("offline") }

func TestReadiness(t *testing.T) {
	build := func(key string, store streamstore.Store) *Server {
		router := providers.NewRouter(time.Hour, 5, time.Minute)
		router.Register(providers.NewOpenAIProvider(key, ""))
		return NewServer(gateway.NewEngine(router, store, nil, ratelimit.Quota{}, ratelimit.Quota{}), auth.NewKeyStore(""), "secret", time.Second)
	}
	memory := streamstore.NewMemoryStore(time.Minute, 8)
	for _, c := range []struct {
		server *Server
		code   int
		status string
	}{
		{build("test-only", memory), 200, `"ok"`},
		{build("test-only", offlineStore{memory}), 200, `"degraded"`},
		{build("", memory), 503, `"unavailable"`},
	} {
		w := httptest.NewRecorder()
		c.server.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/readyz", nil))
		if w.Code != c.code || !strings.Contains(w.Body.String(), `"status":`+c.status) {
			t.Fatalf("%d %s", w.Code, w.Body.String())
		}
	}
}

func TestProviderMetricsAreExported(t *testing.T) {
	s := idempotentServer(&countingProvider{})
	ask(context.Background(), s, "one", "", plainBody)
	r := httptest.NewRequest(http.MethodGet, "/metrics", nil)
	r.Header.Set("Authorization", "Bearer secret")
	w := httptest.NewRecorder()
	s.ServeHTTP(w, r)
	for _, line := range []string{
		`ai_gateway_provider_requests_total{provider="openai",outcome="success"} 1`,
		`ai_gateway_provider_tokens_total{provider="openai",direction="output"} 1`,
		`ai_gateway_provider_duration_seconds_count{provider="openai"} 1`,
	} {
		if !strings.Contains(w.Body.String(), line) {
			t.Fatalf("missing %s in\n%s", line, w.Body.String())
		}
	}
}

func TestModelsNeedAKey(t *testing.T) {
	s := idempotentServer(&countingProvider{}).WithModels([]string{"claude-sonnet"})
	r := httptest.NewRequest(http.MethodGet, "/v1/models", nil)
	w := httptest.NewRecorder()
	s.ServeHTTP(w, r)
	if w.Code != http.StatusUnauthorized {
		t.Fatalf("open model list: %d", w.Code)
	}
	r.Header.Set("Authorization", "Bearer one")
	w = httptest.NewRecorder()
	s.ServeHTTP(w, r)
	if w.Code != 200 || !strings.Contains(w.Body.String(), `"id":"claude-sonnet"`) {
		t.Fatalf("%d %s", w.Code, w.Body.String())
	}
}
