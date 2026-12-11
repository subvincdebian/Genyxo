package httpapi_test

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/genyxo/ai-gateway/internal/auth"
	"github.com/genyxo/ai-gateway/internal/connectrpc"
	"github.com/genyxo/ai-gateway/internal/gateway"
	"github.com/genyxo/ai-gateway/internal/httpapi"
	"github.com/genyxo/ai-gateway/internal/providers"
	"github.com/genyxo/ai-gateway/internal/ratelimit"
	"github.com/genyxo/ai-gateway/internal/streamstore"
)

type stubProvider struct {
	name   string
	tokens []string
}

func (s *stubProvider) Name() string { return s.name }

func (s *stubProvider) Stream(_ context.Context, req providers.Request, onChunk func(providers.Chunk) error) (providers.Usage, string, error) {
	for _, tok := range s.tokens {
		if err := onChunk(providers.Chunk{Delta: tok, Provider: s.name, Model: req.Model}); err != nil {
			return providers.Usage{}, "", err
		}
	}
	return providers.Usage{InputTokens: 10, OutputTokens: int64(len(s.tokens)), TotalTokens: 10 + int64(len(s.tokens))}, "stop", nil
}

func TestPublicAPI_ScopedAuth_And_ConnectRPC(t *testing.T) {
	router := providers.NewRouter(200*time.Millisecond, 5, time.Second)
	router.Register(&stubProvider{name: "openai", tokens: []string{"Hello ", "world"}})
	router.Register(&stubProvider{name: "anthropic", tokens: []string{"Claude ", "reply"}})

	store := streamstore.NewMemoryStore(5*time.Minute, 128)
	eng := gateway.NewEngine(router, store, ratelimit.NewMemoryLimiter(time.Minute),
		ratelimit.Quota{RPM: 100, TPM: 100_000},
		ratelimit.Quota{RPM: 100, TPM: 100_000},
	)

	keys := auth.NewKeyStore("gx_test_chat:org1:u1:chat:write|streams:read,gx_test_msg:org1:u2:messages:write")
	srv := httpapi.NewServer(eng, keys, "internal-secret", 5*time.Second)

	// 1. Missing key -> 401
	req := httptest.NewRequest(http.MethodPost, "/v1/chat/completions", strings.NewReader(`{"model":"gpt-4o","messages":[{"role":"user","content":"hi"}]}`))
	rec := httptest.NewRecorder()
	srv.ServeHTTP(rec, req)
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 without key, got %d", rec.Code)
	}

	// 2. Wrong scope -> 403
	req = httptest.NewRequest(http.MethodPost, "/v1/messages", strings.NewReader(`{"model":"claude-3-7-sonnet","messages":[{"role":"user","content":"hi"}]}`))
	req.Header.Set("x-api-key", "gx_test_chat")
	rec = httptest.NewRecorder()
	srv.ServeHTTP(rec, req)
	if rec.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for wrong scope, got %d", rec.Code)
	}

	// 3. Valid OpenAI /v1/chat/completions (non-streaming)
	req = httptest.NewRequest(http.MethodPost, "/v1/chat/completions", strings.NewReader(`{"model":"gpt-4o","messages":[{"role":"user","content":"hi"}]}`))
	req.Header.Set("Authorization", "Bearer gx_test_chat")
	rec = httptest.NewRecorder()
	srv.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200 for /v1/chat/completions, got %d: %s", rec.Code, rec.Body.String())
	}
	if !strings.Contains(rec.Body.String(), "Hello world") {
		t.Fatalf("unexpected OpenAI body: %s", rec.Body.String())
	}

	// 4. Valid Anthropic /v1/messages (non-streaming)
	req = httptest.NewRequest(http.MethodPost, "/v1/messages", strings.NewReader(`{"model":"claude-3-7-sonnet","messages":[{"role":"user","content":"hi"}]}`))
	req.Header.Set("x-api-key", "gx_test_msg")
	rec = httptest.NewRecorder()
	srv.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200 for /v1/messages, got %d: %s", rec.Code, rec.Body.String())
	}
	if !strings.Contains(rec.Body.String(), "Claude reply") {
		t.Fatalf("unexpected Anthropic body: %s", rec.Body.String())
	}

	// 5. Internal ConnectRPC Complete
	payload, _ := json.Marshal(map[string]any{
		"org_id":   "org1",
		"user_id":  "u1",
		"model":    "gpt-4o",
		"messages": []map[string]string{{"role": "user", "content": "hi"}},
	})
	req = httptest.NewRequest(http.MethodPost, connectrpc.PathComplete, bytes.NewReader(payload))
	req.Header.Set("Authorization", "Bearer internal-secret")
	rec = httptest.NewRecorder()
	srv.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200 for ConnectRPC Complete, got %d: %s", rec.Code, rec.Body.String())
	}
	if !strings.Contains(rec.Body.String(), "Hello world") {
		t.Fatalf("unexpected ConnectRPC response: %s", rec.Body.String())
	}
}
