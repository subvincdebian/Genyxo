package httpapi

import (
	"encoding/json"
	"fmt"
	"io"
	"strconv"
	"strings"

	"github.com/genyxo/ai-gateway/internal/streamstore"
)

type sseFrame struct {
	event   string
	payload any
}

type sseWriter struct {
	out    io.Writer
	format string
	opened bool
}

func newSSEWriter(out io.Writer, format, lastEventID string) *sseWriter {
	seq, _, _ := strings.Cut(strings.TrimSpace(lastEventID), "-")
	last, _ := strconv.ParseInt(seq, 10, 64)
	return &sseWriter{out: out, format: format, opened: last > 1}
}

func (s *sseWriter) write(ev streamstore.Event) error {
	frames := []sseFrame{openAIFrame(ev)}
	if s.format == "anthropic" {
		frames = s.anthropicFrames(ev)
	}
	for i, frame := range frames {
		payload, err := json.Marshal(frame.payload)
		if err != nil {
			return err
		}
		id := ""
		if i == len(frames)-1 {
			id = "id: " + ev.ID + "\n"
		}
		if _, err := fmt.Fprintf(s.out, "%sevent: %s\ndata: %s\n\n", id, frame.event, payload); err != nil {
			return err
		}
	}
	return nil
}

func (s *sseWriter) anthropicFrames(ev streamstore.Event) []sseFrame {
	switch ev.Type {
	case streamstore.EventDelta:
		return append(s.openAnthropic(ev), sseFrame{"content_block_delta", map[string]any{
			"type":  "content_block_delta",
			"index": 0,
			"delta": map[string]string{"type": "text_delta", "text": ev.Delta},
		}})
	case streamstore.EventDone:
		usage := ev.Usage
		if usage == nil {
			usage = &streamstore.Usage{}
		}
		return append(s.openAnthropic(ev),
			sseFrame{"content_block_stop", map[string]any{"type": "content_block_stop", "index": 0}},
			sseFrame{"message_delta", map[string]any{
				"type":  "message_delta",
				"delta": map[string]any{"stop_reason": ev.FinishReason, "stop_sequence": nil},
				"usage": map[string]int64{
					"input_tokens":                usage.InputTokens,
					"output_tokens":               usage.OutputTokens,
					"cache_read_input_tokens":     usage.CachedInputTokens,
					"cache_creation_input_tokens": usage.CacheCreationTokens,
				},
			}},
			sseFrame{"message_stop", map[string]string{"type": "message_stop"}},
		)
	case streamstore.EventError:
		return []sseFrame{{"error", map[string]any{
			"type":  "error",
			"error": map[string]string{"type": ev.ErrorCode, "message": ev.ErrorMessage},
		}}}
	default:
		return nil
	}
}

func (s *sseWriter) openAnthropic(ev streamstore.Event) []sseFrame {
	if s.opened {
		return nil
	}
	s.opened = true
	return []sseFrame{
		{"message_start", map[string]any{
			"type": "message_start",
			"message": map[string]any{
				"id":            "msg_" + ev.StreamID,
				"type":          "message",
				"role":          "assistant",
				"model":         ev.Model,
				"content":       []any{},
				"stop_reason":   nil,
				"stop_sequence": nil,
				"usage":         map[string]int64{"input_tokens": 0, "output_tokens": 0},
			},
		}},
		{"content_block_start", map[string]any{
			"type":          "content_block_start",
			"index":         0,
			"content_block": map[string]string{"type": "text", "text": ""},
		}},
	}
}

func openAIFrame(ev streamstore.Event) sseFrame {
	chunk := map[string]any{"id": ev.StreamID, "object": "chat.completion.chunk", "model": ev.Model}
	switch ev.Type {
	case streamstore.EventDelta:
		chunk["choices"] = []map[string]any{{"index": 0, "delta": map[string]string{"content": ev.Delta}}}
	case streamstore.EventDone:
		chunk["choices"] = []map[string]any{{"index": 0, "delta": map[string]string{}, "finish_reason": ev.FinishReason}}
		if ev.Usage != nil {
			chunk["usage"] = map[string]int64{
				"prompt_tokens":         ev.Usage.InputTokens,
				"completion_tokens":     ev.Usage.OutputTokens,
				"input_tokens":          ev.Usage.InputTokens,
				"output_tokens":         ev.Usage.OutputTokens,
				"cached_input_tokens":   ev.Usage.CachedInputTokens,
				"cache_creation_tokens": ev.Usage.CacheCreationTokens,
				"total_tokens":          ev.Usage.TotalTokens,
			}
		}
	case streamstore.EventError:
		return sseFrame{"error", map[string]any{
			"error":         map[string]string{"type": ev.ErrorCode, "message": ev.ErrorMessage},
			"type":          ev.Type,
			"stream_id":     ev.StreamID,
			"error_code":    ev.ErrorCode,
			"error_message": ev.ErrorMessage,
		}}
	default:
		return sseFrame{string(ev.Type), ev}
	}
	return sseFrame{string(ev.Type), chunk}
}
