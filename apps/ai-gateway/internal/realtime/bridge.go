package realtime

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"sync"
	"time"
)

// UpstreamEvent represents a normalized control/audio event exchanged with
// OpenAI Realtime API or Gemini Multimodal Live API.
type UpstreamEvent struct {
	Type       string `json:"type"`
	AudioB64   string `json:"audio,omitempty"`
	Transcript string `json:"transcript,omitempty"`
	Timestamp  int64  `json:"ts"`
}

// UsageReport is flushed asynchronously to apps/backend for billing/metering.
type UsageReport struct {
	SessionID     string
	OrgID         string
	UserID        string
	Provider      Provider
	Model         string
	InputAudioMs  int64
	OutputAudioMs int64
	BargeInCount  int64
	DurationSec   int64
}

// Bridge coordinates low-latency bidirectional audio frames between a WebRTC/LiveKit
// participant and an upstream LLM voice provider with instant barge-in cancellation.
type Bridge struct {
	session   *ActiveSession
	pool      *AudioFramePool
	mu        sync.Mutex
	speaking  bool
	cancelOut context.CancelFunc
	onUsage   func(UsageReport)
}

func NewBridge(session *ActiveSession, pool *AudioFramePool, onUsage func(UsageReport)) *Bridge {
	if pool == nil {
		pool = NewAudioFramePool()
	}
	return &Bridge{
		session: session,
		pool:    pool,
		onUsage: onUsage,
	}
}

// EncodeInputFrame converts a 20ms 24kHz PCM16 frame into the provider-specific JSON payload.
func (b *Bridge) EncodeInputFrame(pcm20ms []byte) ([]byte, error) {
	b.session.InputAudioMs.Add(20)
	encoded := base64.StdEncoding.EncodeToString(pcm20ms)

	switch b.session.Provider {
	case ProviderGeminiLive:
		return json.Marshal(map[string]any{
			"realtimeInput": map[string]any{
				"mediaChunks": []map[string]string{
					{"mimeType": "audio/pcm;rate=24000", "data": encoded},
				},
			},
		})
	default: // ProviderOpenAIRealtime
		return json.Marshal(map[string]any{
			"type":  "input_audio_buffer.append",
			"audio": encoded,
		})
	}
}

// TriggerBargeIn immediately cancels any in-flight assistant audio playback and returns
// the upstream cancellation frame so glass-to-glass interruption stays <300ms.
func (b *Bridge) TriggerBargeIn() []byte {
	b.mu.Lock()
	if b.cancelOut != nil {
		b.cancelOut()
		b.cancelOut = nil
	}
	b.speaking = false
	b.mu.Unlock()

	b.session.BargeInCount.Add(1)

	switch b.session.Provider {
	case ProviderGeminiLive:
		raw, _ := json.Marshal(map[string]any{"clientContent": map[string]any{"turnComplete": false}})
		return raw
	default:
		raw, _ := json.Marshal(map[string]any{"type": "response.cancel"})
		return raw
	}
}

// BeginOutputTurn starts a cancellable output audio stream for the assistant's turn.
func (b *Bridge) BeginOutputTurn(parent context.Context) context.Context {
	ctx, cancel := context.WithCancel(parent)
	b.mu.Lock()
	if b.cancelOut != nil {
		b.cancelOut()
	}
	b.cancelOut = cancel
	b.speaking = true
	b.mu.Unlock()
	return ctx
}

// RecordOutputFrame accounts for a 20ms assistant audio frame sent to the WebRTC track.
func (b *Bridge) RecordOutputFrame() {
	b.session.OutputAudioMs.Add(20)
}

// Close flushes final metering metrics without logging any raw audio or PII transcripts.
func (b *Bridge) Close() {
	b.mu.Lock()
	if b.cancelOut != nil {
		b.cancelOut()
		b.cancelOut = nil
	}
	b.speaking = false
	b.mu.Unlock()

	if b.onUsage != nil {
		b.onUsage(UsageReport{
			SessionID:     b.session.ID,
			OrgID:         b.session.OrgID,
			UserID:        b.session.UserID,
			Provider:      b.session.Provider,
			Model:         b.session.Model,
			InputAudioMs:  b.session.InputAudioMs.Load(),
			OutputAudioMs: b.session.OutputAudioMs.Load(),
			BargeInCount:  b.session.BargeInCount.Load(),
			DurationSec:   int64(time.Since(b.session.CreatedAt).Seconds()),
		})
	}
}
