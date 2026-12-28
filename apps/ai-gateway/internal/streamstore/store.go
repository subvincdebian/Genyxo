package streamstore

import (
	"context"
	"errors"
)

var (
	ErrStreamNotFound = errors.New("stream not found")
	ErrStreamExists   = errors.New("stream already exists")
	ErrStreamClosed   = errors.New("stream already finished")
)

// EventType identifies the kind of resumable stream event.
type EventType string

const (
	EventStarted EventType = "started"
	EventDelta   EventType = "delta"
	EventUsage   EventType = "usage"
	EventDone    EventType = "done"
	EventError   EventType = "error"
)

// Usage holds token accounting for a stream.
type Usage struct {
	InputTokens         int64 `json:"input_tokens"`
	OutputTokens        int64 `json:"output_tokens"`
	CachedInputTokens   int64 `json:"cached_input_tokens"`
	CacheCreationTokens int64 `json:"cache_creation_tokens"`
	TotalTokens         int64 `json:"total_tokens"`
}

// Event is a single persisted chunk in a resumable stream.
type Event struct {
	ID           string    `json:"event_id"`
	StreamID     string    `json:"stream_id"`
	Seq          int64     `json:"seq"`
	Type         EventType `json:"type"`
	Delta        string    `json:"delta,omitempty"`
	FinishReason string    `json:"finish_reason,omitempty"`
	Usage        *Usage    `json:"usage,omitempty"`
	Provider     string    `json:"provider,omitempty"`
	Model        string    `json:"model,omitempty"`
	ErrorCode    string    `json:"error_code,omitempty"`
	ErrorMessage string    `json:"error_message,omitempty"`
	TimestampMs  int64     `json:"timestamp_unix_ms"`
}

// Store persists stream events and supports Last-Event-ID replay + live tailing.
type Store interface {
	Create(ctx context.Context, streamID string, cancel context.CancelFunc) error
	Append(ctx context.Context, streamID string, ev Event) (Event, error)
	MarkDone(ctx context.Context, streamID string) error
	Cancel(ctx context.Context, streamID string) bool
	// Subscribe replays all events strictly after lastEventID (if non-empty)
	// and then streams live events until the stream finishes or ctx is cancelled.
	Subscribe(ctx context.Context, streamID string, lastEventID string) (<-chan Event, error)
	ActiveCount() int64
	Claim(ctx context.Context, key, streamID string) (holder string, claimed bool)
	Release(ctx context.Context, key, streamID string)
	Ping(ctx context.Context) error
}
