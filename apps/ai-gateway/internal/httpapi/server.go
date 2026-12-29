package httpapi

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"runtime"
	"strings"
	"time"

	"github.com/genyxo/ai-gateway/internal/auth"
	"github.com/genyxo/ai-gateway/internal/connectrpc"
	"github.com/genyxo/ai-gateway/internal/dlp"
	"github.com/genyxo/ai-gateway/internal/gateway"
	"github.com/genyxo/ai-gateway/internal/providers"
	"github.com/genyxo/ai-gateway/internal/realtime"
)

// Server exposes:
// - Public OpenAI-compatible API: POST /v1/chat/completions
// - Public Anthropic-compatible API: POST /v1/messages
// - Resumable SSE endpoint: GET /v1/streams/{stream_id}/events (with Last-Event-ID)
// - Internal ConnectRPC service: /ai_gateway.v1.AIGatewayService/*
// - Health & Prometheus metrics: /healthz, /readyz, /metrics
type Server struct {
	engine            *gateway.Engine
	keys              *auth.KeyStore
	connect           *connectrpc.Handler
	realtime          *realtime.Manager
	internalToken     string
	heartbeatInterval time.Duration
	mux               *http.ServeMux
	models            []string
}

func NewServer(
	engine *gateway.Engine,
	keys *auth.KeyStore,
	internalToken string,
	heartbeatInterval time.Duration,
) *Server {
	if heartbeatInterval <= 0 {
		heartbeatInterval = 15 * time.Second
	}
	s := &Server{
		engine:            engine,
		keys:              keys,
		connect:           connectrpc.NewHandler(engine, internalToken),
		realtime:          realtime.NewManager(nil, 10),
		internalToken:     internalToken,
		heartbeatInterval: heartbeatInterval,
		mux:               http.NewServeMux(),
	}
	s.routes()
	return s
}

func (s *Server) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	s.mux.ServeHTTP(w, r)
}

func (s *Server) routes() {
	s.mux.HandleFunc("GET /healthz", s.handleHealth)
	s.mux.HandleFunc("GET /readyz", s.handleReady)
	s.mux.HandleFunc("GET /metrics", s.handleMetrics)

	s.mux.HandleFunc("GET /v1/models", s.handleModels)
	s.mux.HandleFunc("POST /v1/chat/completions", s.handleOpenAIChatCompletions)
	s.mux.HandleFunc("POST /v1/messages", s.handleAnthropicMessages)
	s.mux.HandleFunc("POST /v1/realtime/sessions", s.handleCreateRealtimeSession)
	s.mux.HandleFunc("GET /v1/streams/{stream_id}/events", s.handleResumeSSE)

	s.connect.Register(s.mux)
}

func (s *Server) handleHealth(w http.ResponseWriter, _ *http.Request) {
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(map[string]any{"status": "ok"})
}

// WithModels sets the model identifiers that GET /v1/models returns.
func (s *Server) WithModels(models []string) *Server {
	s.models = models
	return s
}

func (s *Server) handleModels(w http.ResponseWriter, r *http.Request) {
	if _, err := s.keys.AuthenticateRequest(r, ""); err != nil {
		writeAuthError(w, err)
		return
	}
	data := make([]map[string]string, 0, len(s.models))
	for _, id := range s.models {
		data = append(data, map[string]string{"id": id, "object": "model", "owned_by": providers.ResolveProvider(id)})
	}
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(map[string]any{"object": "list", "data": data})
}

func (s *Server) handleReady(w http.ResponseWriter, r *http.Request) {
	ctx, cancel := context.WithTimeout(r.Context(), 2*time.Second)
	defer cancel()
	providersReady, storageErr := s.engine.Readiness(ctx)
	status, code := "ok", http.StatusOK
	checks := map[string]string{"providers": "ok", "storage": "ok"}
	if storageErr != nil {
		status = "degraded"
		checks["storage"] = "unavailable"
	}
	if !providersReady {
		status, code = "unavailable", http.StatusServiceUnavailable
		checks["providers"] = "unavailable"
	}
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(code)
	_ = json.NewEncoder(w).Encode(map[string]any{"status": status, "checks": checks})
}

func (s *Server) handleMetrics(w http.ResponseWriter, r *http.Request) {
	got := strings.TrimPrefix(r.Header.Get("Authorization"), "Bearer ")
	if s.internalToken == "" || subtle.ConstantTimeCompare([]byte(got), []byte(s.internalToken)) != 1 {
		http.NotFound(w, r)
		return
	}
	var ms runtime.MemStats
	runtime.ReadMemStats(&ms)
	w.Header().Set("Content-Type", "text/plain; version=0.0.4")
	fmt.Fprintf(w, "# HELP ai_gateway_active_streams Current active SSE/ConnectRPC streams\n")
	fmt.Fprintf(w, "# TYPE ai_gateway_active_streams gauge\n")
	fmt.Fprintf(w, "ai_gateway_active_streams %d\n", s.engine.ActiveStreams())
	fmt.Fprintf(w, "# HELP ai_gateway_heap_alloc_bytes Current heap allocation in bytes\n")
	fmt.Fprintf(w, "# TYPE ai_gateway_heap_alloc_bytes gauge\n")
	fmt.Fprintf(w, "ai_gateway_heap_alloc_bytes %d\n", ms.HeapAlloc)
	fmt.Fprintf(w, "# HELP ai_gateway_goroutines Current goroutine count\n")
	fmt.Fprintf(w, "# TYPE ai_gateway_goroutines gauge\n")
	fmt.Fprintf(w, "ai_gateway_goroutines %d\n", runtime.NumGoroutine())

	cs := s.engine.CacheStats()
	fmt.Fprintf(w, "# HELP ai_gateway_cache_hits_total Total prompt/semantic cache hits\n")
	fmt.Fprintf(w, "# TYPE ai_gateway_cache_hits_total counter\n")
	fmt.Fprintf(w, "ai_gateway_cache_hits_total{kind=\"exact\"} %d\n", cs.HitsExact)
	fmt.Fprintf(w, "ai_gateway_cache_hits_total{kind=\"semantic\"} %d\n", cs.HitsSemantic)
	fmt.Fprintf(w, "# HELP ai_gateway_cache_misses_total Total semantic cache misses\n")
	fmt.Fprintf(w, "# TYPE ai_gateway_cache_misses_total counter\n")
	fmt.Fprintf(w, "ai_gateway_cache_misses_total %d\n", cs.Misses)
	fmt.Fprintf(w, "# HELP ai_gateway_cache_tokens_saved_total Total LLM tokens saved by caching\n")
	fmt.Fprintf(w, "# TYPE ai_gateway_cache_tokens_saved_total counter\n")
	fmt.Fprintf(w, "ai_gateway_cache_tokens_saved_total %d\n", cs.TokensSaved)
	fmt.Fprintf(w, "# HELP ai_gateway_cache_entries Current semantic cache entries\n")
	fmt.Fprintf(w, "# TYPE ai_gateway_cache_entries gauge\n")
	fmt.Fprintf(w, "ai_gateway_cache_entries %d\n", cs.Entries)

	ds := s.engine.DLPStats()
	fmt.Fprintf(w, "# HELP ai_gateway_dlp_redactions_total Total PII/secret redactions performed\n")
	fmt.Fprintf(w, "# TYPE ai_gateway_dlp_redactions_total counter\n")
	fmt.Fprintf(w, "ai_gateway_dlp_redactions_total %d\n", ds.RedactionsTotal)
	fmt.Fprintf(w, "# HELP ai_gateway_dlp_blocked_total Total requests blocked by DLP policy\n")
	fmt.Fprintf(w, "# TYPE ai_gateway_dlp_blocked_total counter\n")
	fmt.Fprintf(w, "ai_gateway_dlp_blocked_total %d\n", ds.BlockedRequests)

	cms := s.engine.CompressionStats()
	fmt.Fprintf(w, "# HELP ai_gateway_compression_requests_total Total requests compressed by fine-grained context compressor\n")
	fmt.Fprintf(w, "# TYPE ai_gateway_compression_requests_total counter\n")
	fmt.Fprintf(w, "ai_gateway_compression_requests_total %d\n", cms.RequestsCompressed)
	fmt.Fprintf(w, "# HELP ai_gateway_compression_tokens_saved_total Total input tokens saved by context compression\n")
	fmt.Fprintf(w, "# TYPE ai_gateway_compression_tokens_saved_total counter\n")
	fmt.Fprintf(w, "ai_gateway_compression_tokens_saved_total %d\n", cms.TokensSavedTotal)
	fmt.Fprintf(w, "# HELP ai_gateway_compression_tool_outputs_total Total verbose tool outputs compacted\n")
	fmt.Fprintf(w, "# TYPE ai_gateway_compression_tool_outputs_total counter\n")
	fmt.Fprintf(w, "ai_gateway_compression_tool_outputs_total %d\n", cms.ToolOutputsCompressed)
	fmt.Fprintf(w, "# HELP ai_gateway_realtime_active_sessions Current active realtime voice sessions\n")
	fmt.Fprintf(w, "# TYPE ai_gateway_realtime_active_sessions gauge\n")
	fmt.Fprintf(w, "ai_gateway_realtime_active_sessions %d\n", s.realtime.ActiveCount())
	writeProviderMetrics(w, s.engine.ProviderHealth())
}

func (s *Server) handleOpenAIChatCompletions(w http.ResponseWriter, r *http.Request) {
	principal, err := s.keys.AuthenticateRequest(r, auth.ScopeChatWrite)
	if err != nil {
		writeAuthError(w, err)
		return
	}

	var body struct {
		Model             string              `json:"model"`
		Messages          []providers.Message `json:"messages"`
		Stream            bool                `json:"stream"`
		MaxTokens         int                 `json:"max_tokens"`
		Temperature       *float64            `json:"temperature"`
		EnablePromptCache bool                `json:"enable_prompt_cache"`
		SkipCompression   bool                `json:"skip_compression"`
		CompressionMode   string              `json:"compression_mode"`
		FallbackModels    []string            `json:"fallback_models"`
		StreamID          string              `json:"stream_id"`
	}
	raw, err := io.ReadAll(io.LimitReader(r.Body, 4<<20))
	if err == nil {
		err = json.Unmarshal(raw, &body)
	}
	if err != nil {
		writeJSONError(w, http.StatusBadRequest, "invalid_request_error", err.Error())
		return
	}
	idempotencyKey, err := ownIdempotencyKey(principal, r, raw)
	if err != nil {
		writeJSONError(w, http.StatusBadRequest, "invalid_request_error", err.Error())
		return
	}

	req := providers.Request{
		StreamID:          ownStreamID(principal, body.StreamID),
		OrgID:             principal.OrgID,
		UserID:            principal.UserID,
		Model:             body.Model,
		Messages:          body.Messages,
		MaxTokens:         body.MaxTokens,
		Temperature:       body.Temperature,
		EnablePromptCache: body.EnablePromptCache,
		SkipCompression:   body.SkipCompression,
		CompressionMode:   body.CompressionMode,
		FallbackModels:    body.FallbackModels,
		IdempotencyKey:    idempotencyKey,
	}

	if !body.Stream {
		res, replayed, err := s.engine.CompleteOnce(r.Context(), req)
		if err != nil {
			writeEngineError(w, err)
			return
		}
		if replayed {
			w.Header().Set("Idempotency-Replayed", "true")
		}
		if res.CacheStatus != "" {
			w.Header().Set("X-Cache", res.CacheStatus)
		}
		if res.DLPRedactions > 0 {
			w.Header().Set("X-DLP-Redactions", fmt.Sprintf("%d", res.DLPRedactions))
		}
		if res.CompressionTokensSaved > 0 {
			w.Header().Set("X-Context-Tokens-Saved", fmt.Sprintf("%d", res.CompressionTokensSaved))
			w.Header().Set("X-Context-Compression-Ratio", fmt.Sprintf("%.2f", res.CompressionRatio))
		}
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]any{
			"id":      "chatcmpl-" + req.StreamID,
			"object":  "chat.completion",
			"created": time.Now().Unix(),
			"model":   res.Model,
			"choices": []map[string]any{
				{
					"index": 0,
					"message": map[string]string{
						"role":    "assistant",
						"content": res.Content,
					},
					"finish_reason": res.FinishReason,
				},
			},
			"usage": map[string]any{
				"prompt_tokens":     res.Usage.InputTokens,
				"completion_tokens": res.Usage.OutputTokens,
				"total_tokens":      res.Usage.TotalTokens,
				"prompt_tokens_details": map[string]any{
					"cached_tokens": res.Usage.CachedInputTokens,
				},
			},
		})
		return
	}

	streamID, err := s.engine.StartStream(r.Context(), req)
	if err != nil {
		writeEngineError(w, err)
		return
	}
	s.serveSSE(w, r, streamID, r.Header.Get("Last-Event-ID"), "openai")
}

func (s *Server) handleAnthropicMessages(w http.ResponseWriter, r *http.Request) {
	principal, err := s.keys.AuthenticateRequest(r, auth.ScopeMessagesWrite)
	if err != nil {
		writeAuthError(w, err)
		return
	}

	var body struct {
		Model             string              `json:"model"`
		System            string              `json:"system"`
		Messages          []providers.Message `json:"messages"`
		Stream            bool                `json:"stream"`
		MaxTokens         int                 `json:"max_tokens"`
		Temperature       *float64            `json:"temperature"`
		EnablePromptCache bool                `json:"enable_prompt_cache"`
		SkipCompression   bool                `json:"skip_compression"`
		CompressionMode   string              `json:"compression_mode"`
		FallbackModels    []string            `json:"fallback_models"`
		StreamID          string              `json:"stream_id"`
	}
	raw, err := io.ReadAll(io.LimitReader(r.Body, 4<<20))
	if err == nil {
		err = json.Unmarshal(raw, &body)
	}
	if err != nil {
		writeJSONError(w, http.StatusBadRequest, "invalid_request_error", err.Error())
		return
	}
	idempotencyKey, err := ownIdempotencyKey(principal, r, raw)
	if err != nil {
		writeJSONError(w, http.StatusBadRequest, "invalid_request_error", err.Error())
		return
	}

	req := providers.Request{
		StreamID:          ownStreamID(principal, body.StreamID),
		OrgID:             principal.OrgID,
		UserID:            principal.UserID,
		Model:             body.Model,
		SystemPrompt:      body.System,
		Messages:          body.Messages,
		MaxTokens:         body.MaxTokens,
		Temperature:       body.Temperature,
		EnablePromptCache: body.EnablePromptCache,
		SkipCompression:   body.SkipCompression,
		CompressionMode:   body.CompressionMode,
		FallbackModels:    body.FallbackModels,
		IdempotencyKey:    idempotencyKey,
	}

	if !body.Stream {
		res, replayed, err := s.engine.CompleteOnce(r.Context(), req)
		if err != nil {
			writeEngineError(w, err)
			return
		}
		if replayed {
			w.Header().Set("Idempotency-Replayed", "true")
		}
		if res.CacheStatus != "" {
			w.Header().Set("X-Cache", res.CacheStatus)
		}
		if res.DLPRedactions > 0 {
			w.Header().Set("X-DLP-Redactions", fmt.Sprintf("%d", res.DLPRedactions))
		}
		if res.CompressionTokensSaved > 0 {
			w.Header().Set("X-Context-Tokens-Saved", fmt.Sprintf("%d", res.CompressionTokensSaved))
			w.Header().Set("X-Context-Compression-Ratio", fmt.Sprintf("%.2f", res.CompressionRatio))
		}
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]any{
			"id":          "msg_" + req.StreamID,
			"type":        "message",
			"role":        "assistant",
			"model":       res.Model,
			"stop_reason": res.FinishReason,
			"content": []map[string]string{
				{"type": "text", "text": res.Content},
			},
			"usage": map[string]any{
				"input_tokens":                res.Usage.InputTokens,
				"output_tokens":               res.Usage.OutputTokens,
				"cache_read_input_tokens":     res.Usage.CachedInputTokens,
				"cache_creation_input_tokens": res.Usage.CacheCreationTokens,
			},
		})
		return
	}

	streamID, err := s.engine.StartStream(r.Context(), req)
	if err != nil {
		writeEngineError(w, err)
		return
	}
	s.serveSSE(w, r, streamID, r.Header.Get("Last-Event-ID"), "anthropic")
}

func (s *Server) handleResumeSSE(w http.ResponseWriter, r *http.Request) {
	principal, err := s.keys.AuthenticateRequest(r, auth.ScopeStreamsRead)
	if err != nil {
		writeAuthError(w, err)
		return
	}
	streamID := r.PathValue("stream_id")
	if !strings.HasPrefix(streamID, streamPrefix(principal)) {
		writeJSONError(w, http.StatusNotFound, "not_found", "stream not found")
		return
	}
	lastEventID := r.Header.Get("Last-Event-ID")
	if lastEventID == "" {
		lastEventID = r.URL.Query().Get("last_event_id")
	}
	format := r.URL.Query().Get("format")
	if format == "" {
		format = "openai"
	}
	s.serveSSE(w, r, streamID, lastEventID, format)
}

func streamPrefix(p auth.Principal) string {
	sum := sha256.Sum256([]byte(p.OrgID + "\x00" + p.UserID))
	return "own_" + hex.EncodeToString(sum[:8]) + "_"
}

func ownStreamID(p auth.Principal, given string) string {
	id := strings.TrimSpace(given)
	prefix := streamPrefix(p)
	if id == "" {
		var b [12]byte
		_, _ = rand.Read(b[:])
		id = hex.EncodeToString(b[:])
	}
	if strings.HasPrefix(id, prefix) {
		return id
	}
	return prefix + id
}

const maxIdempotencyKey = 255

func ownIdempotencyKey(p auth.Principal, r *http.Request, body []byte) (string, error) {
	given := strings.TrimSpace(r.Header.Get("Idempotency-Key"))
	if given == "" {
		return "", nil
	}
	if len(given) > maxIdempotencyKey {
		return "", fmt.Errorf("Idempotency-Key is longer than %d characters", maxIdempotencyKey)
	}
	sum := sha256.New()
	fmt.Fprintf(sum, "%s\x00%s\x00%s\x00", streamPrefix(p), r.URL.Path, given)
	_, _ = sum.Write(body)
	return hex.EncodeToString(sum.Sum(nil)), nil
}

func (s *Server) serveSSE(w http.ResponseWriter, r *http.Request, streamID, lastEventID, format string) {
	ch, err := s.engine.Subscribe(r.Context(), streamID, lastEventID)
	if err != nil {
		writeJSONError(w, http.StatusNotFound, "not_found", err.Error())
		return
	}

	flusher, _ := w.(http.Flusher)
	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("Cache-Control", "no-cache, no-transform")
	w.Header().Set("Connection", "keep-alive")
	w.Header().Set("X-Accel-Buffering", "no")
	w.Header().Set("X-Stream-Id", streamID)
	w.WriteHeader(http.StatusOK)
	if flusher != nil {
		flusher.Flush()
	}

	out := newSSEWriter(w, format, lastEventID)
	hb := time.NewTicker(s.heartbeatInterval)
	defer hb.Stop()

	for {
		select {
		case ev, ok := <-ch:
			if !ok {
				if format == "openai" {
					_, _ = fmt.Fprint(w, "data: [DONE]\n\n")
					if flusher != nil {
						flusher.Flush()
					}
				}
				return
			}
			if err := out.write(ev); err != nil {
				return
			}
			if flusher != nil {
				flusher.Flush()
			}
		case <-hb.C:
			if _, err := fmt.Fprint(w, ": keepalive\n\n"); err != nil {
				return
			}
			if flusher != nil {
				flusher.Flush()
			}
		case <-r.Context().Done():
			return
		}
	}
}

func writeAuthError(w http.ResponseWriter, err error) {
	status := http.StatusUnauthorized
	if errors.Is(err, auth.ErrInsufficientKey) {
		status = http.StatusForbidden
	}
	writeJSONError(w, status, "authentication_error", err.Error())
}

func writeEngineError(w http.ResponseWriter, err error) {
	if errors.Is(err, dlp.ErrBlocked) {
		writeJSONError(w, http.StatusForbidden, "dlp_policy_violation", err.Error())
		return
	}
	var rlErr *gateway.RateLimitError
	if errors.As(err, &rlErr) {
		if rlErr.Decision.RetryAfter > 0 {
			w.Header().Set("Retry-After", fmt.Sprintf("%.0f", rlErr.Decision.RetryAfter.Seconds()))
		}
		writeJSONError(w, http.StatusTooManyRequests, "rate_limit_error", rlErr.Error())
		return
	}
	if errors.Is(err, gateway.ErrStillRunning) {
		w.Header().Set("Retry-After", "2")
		writeJSONError(w, http.StatusConflict, "idempotency_conflict", err.Error())
		return
	}
	slog.Error("completion failed", "error", err)
	writeJSONError(w, http.StatusBadGateway, "upstream_error", "the model provider did not answer")
}

func writeJSONError(w http.ResponseWriter, status int, errType, msg string) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(map[string]any{
		"error": map[string]string{
			"type":    errType,
			"message": msg,
		},
	})
}
