package connectrpc

import (
	"context"
	"crypto/subtle"
	"encoding/binary"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"strings"

	"github.com/genyxo/ai-gateway/internal/gateway"
	"github.com/genyxo/ai-gateway/internal/providers"
	"github.com/genyxo/ai-gateway/internal/streamstore"
)

const (
	PathComplete          = "/ai_gateway.v1.AIGatewayService/Complete"
	PathStreamChat        = "/ai_gateway.v1.AIGatewayService/StreamChat"
	PathResumeStream      = "/ai_gateway.v1.AIGatewayService/ResumeStream"
	PathCancelStream      = "/ai_gateway.v1.AIGatewayService/CancelStream"
	PathGetProviderHealth = "/ai_gateway.v1.AIGatewayService/GetProviderHealth"
)

// Handler serves the ConnectRPC wire protocol (unary JSON + server-streaming
// application/connect+json 5-byte length-prefixed frames) for apps/backend.
type Handler struct {
	engine        *gateway.Engine
	internalToken string
}

func NewHandler(engine *gateway.Engine, internalToken string) *Handler {
	return &Handler{
		engine:        engine,
		internalToken: internalToken,
	}
}

func (h *Handler) Register(mux *http.ServeMux) {
	mux.HandleFunc("POST "+PathComplete, h.auth(h.handleComplete))
	mux.HandleFunc("POST "+PathStreamChat, h.auth(h.handleStreamChat))
	mux.HandleFunc("POST "+PathResumeStream, h.auth(h.handleResumeStream))
	mux.HandleFunc("POST "+PathCancelStream, h.auth(h.handleCancelStream))
	mux.HandleFunc("POST "+PathGetProviderHealth, h.auth(h.handleGetProviderHealth))
}

func (h *Handler) auth(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		got := strings.TrimPrefix(r.Header.Get("Authorization"), "Bearer ")
		if h.internalToken == "" || subtle.ConstantTimeCompare([]byte(got), []byte(h.internalToken)) != 1 {
			writeConnectError(w, http.StatusUnauthorized, "unauthenticated", "invalid internal token")
			return
		}
		next(w, r)
	}
}

func (h *Handler) handleComplete(w http.ResponseWriter, r *http.Request) {
	var req providers.Request
	if err := json.NewDecoder(io.LimitReader(r.Body, 4<<20)).Decode(&req); err != nil {
		writeConnectError(w, http.StatusBadRequest, "invalid_argument", err.Error())
		return
	}
	if req.UserID == "" {
		writeConnectError(w, http.StatusBadRequest, "invalid_argument", "user_id is required")
		return
	}
	res, err := h.engine.Complete(r.Context(), req)
	if err != nil {
		if errors.Is(err, gateway.ErrRateLimited) {
			writeConnectError(w, http.StatusTooManyRequests, "resource_exhausted", err.Error())
			return
		}
		slog.Error("completion failed", "error", err)
		writeConnectError(w, http.StatusBadGateway, "unavailable", "the model provider did not answer")
		return
	}
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(map[string]any{
		"content":       res.Content,
		"provider":      res.Provider,
		"model":         res.Model,
		"finish_reason": res.FinishReason,
		"usage":         res.Usage,
		"latency_ms":    res.LatencyMs,
	})
}

func (h *Handler) handleStreamChat(w http.ResponseWriter, r *http.Request) {
	var req struct {
		providers.Request
		LastEventID        string `json:"last_event_id,omitempty"`
		CancelOnDisconnect bool   `json:"cancel_on_disconnect,omitempty"`
	}
	if err := decodeConnectRequest(r, &req); err != nil {
		writeConnectError(w, http.StatusBadRequest, "invalid_argument", err.Error())
		return
	}

	if req.CancelOnDisconnect && (req.StreamID != "" || req.LastEventID != "") {
		writeConnectError(w, http.StatusBadRequest, "invalid_argument", "owned stream must be a new server-assigned stream")
		return
	}

	if req.UserID == "" {
		writeConnectError(w, http.StatusBadRequest, "invalid_argument", "user_id is required")
		return
	}

	streamID, err := h.engine.StartStream(r.Context(), req.Request)
	if err != nil {
		if errors.Is(err, gateway.ErrRateLimited) {
			writeConnectError(w, http.StatusTooManyRequests, "resource_exhausted", err.Error())
			return
		}
		slog.Error("stream failed to start", "error", err)
		writeConnectError(w, http.StatusInternalServerError, "internal", "the stream could not be started")
		return
	}

	// Only opt-in, server-assigned streams belong to this RPC. Legacy streams
	// and all ResumeStream subscribers remain independent of producer life.
	if req.CancelOnDisconnect {
		defer h.engine.Cancel(context.Background(), streamID)
	}
	h.pipeConnectStream(w, r, streamID, req.LastEventID)
}

func (h *Handler) handleResumeStream(w http.ResponseWriter, r *http.Request) {
	var req struct {
		StreamID    string `json:"stream_id"`
		LastEventID string `json:"last_event_id"`
	}
	if err := decodeConnectRequest(r, &req); err != nil {
		writeConnectError(w, http.StatusBadRequest, "invalid_argument", err.Error())
		return
	}
	h.pipeConnectStream(w, r, req.StreamID, req.LastEventID)
}

func (h *Handler) pipeConnectStream(w http.ResponseWriter, r *http.Request, streamID, lastEventID string) {
	ch, err := h.engine.Subscribe(r.Context(), streamID, lastEventID)
	if err != nil {
		writeConnectError(w, http.StatusNotFound, "not_found", err.Error())
		return
	}

	flusher, _ := w.(http.Flusher)
	w.Header().Set("Content-Type", "application/connect+json")
	w.Header().Set("X-Stream-Id", streamID)
	w.WriteHeader(http.StatusOK)

	for ev := range ch {
		if err := writeConnectFrame(w, 0x00, ev); err != nil {
			return
		}
		if flusher != nil {
			flusher.Flush()
		}
	}
	// ConnectRPC EndStreamResponse frame (flags = 0x02).
	_ = writeConnectFrame(w, 0x02, map[string]any{})
	if flusher != nil {
		flusher.Flush()
	}
}

func (h *Handler) handleCancelStream(w http.ResponseWriter, r *http.Request) {
	var req struct {
		StreamID string `json:"stream_id"`
	}
	if err := json.NewDecoder(io.LimitReader(r.Body, 1<<20)).Decode(&req); err != nil {
		writeConnectError(w, http.StatusBadRequest, "invalid_argument", err.Error())
		return
	}
	cancelled := h.engine.Cancel(r.Context(), req.StreamID)
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(map[string]any{"cancelled": cancelled})
}

func (h *Handler) handleGetProviderHealth(w http.ResponseWriter, _ *http.Request) {
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(map[string]any{
		"providers": h.engine.ProviderHealth(),
	})
}

// decodeConnectRequest supports both raw JSON and 5-byte ConnectRPC envelope framing.
func decodeConnectRequest(r *http.Request, dst any) error {
	body, err := io.ReadAll(io.LimitReader(r.Body, 4<<20))
	if err != nil {
		return err
	}
	if strings.Contains(r.Header.Get("Content-Type"), "application/connect+json") && len(body) >= 5 {
		frameLen := binary.BigEndian.Uint32(body[1:5])
		if int(5+frameLen) <= len(body) {
			body = body[5 : 5+frameLen]
		}
	}
	return json.Unmarshal(body, dst)
}

func writeConnectFrame(w io.Writer, flags byte, payload any) error {
	raw, err := json.Marshal(payload)
	if err != nil {
		return err
	}
	var hdr [5]byte
	hdr[0] = flags
	binary.BigEndian.PutUint32(hdr[1:5], uint32(len(raw)))
	if _, err := w.Write(hdr[:]); err != nil {
		return err
	}
	_, err = w.Write(raw)
	return err
}

func writeConnectError(w http.ResponseWriter, status int, code, msg string) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(map[string]string{
		"code":    code,
		"message": msg,
	})
}

var _ = streamstore.EventStarted
