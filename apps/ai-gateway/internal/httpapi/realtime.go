package httpapi

import (
	"encoding/json"
	"errors"
	"io"
	"net/http"

	"github.com/genyxo/ai-gateway/internal/auth"
	"github.com/genyxo/ai-gateway/internal/realtime"
)

func (s *Server) handleCreateRealtimeSession(w http.ResponseWriter, r *http.Request) {
	principal, err := s.keys.AuthenticateRequest(r, auth.ScopeMessagesWrite)
	if err != nil {
		writeAuthError(w, err)
		return
	}

	var body struct {
		Provider       realtime.Provider `json:"provider"`
		Model          string            `json:"model"`
		Voice          string            `json:"voice"`
		MaxDurationSec int               `json:"max_duration_sec"`
		SampleRateHz   int               `json:"sample_rate_hz"`
	}
	if err := json.NewDecoder(io.LimitReader(r.Body, 1<<20)).Decode(&body); err != nil {
		writeJSONError(w, http.StatusBadRequest, "invalid_request_error", err.Error())
		return
	}

	resp, err := s.realtime.CreateSession(realtime.SessionRequest{
		OrgID:          principal.OrgID,
		UserID:         principal.UserID,
		Provider:       body.Provider,
		Model:          body.Model,
		Voice:          body.Voice,
		MaxDurationSec: body.MaxDurationSec,
		SampleRateHz:   body.SampleRateHz,
	})
	if err != nil {
		if errors.Is(err, realtime.ErrConcurrencyLimit) {
			writeJSONError(w, http.StatusTooManyRequests, "rate_limit_error", err.Error())
			return
		}
		writeJSONError(w, http.StatusBadRequest, "invalid_request_error", err.Error())
		return
	}

	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(http.StatusCreated)
	_ = json.NewEncoder(w).Encode(resp)
}
