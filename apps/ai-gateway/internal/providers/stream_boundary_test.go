package providers

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestAdaptersRequireUpstreamTerminalEvent(t *testing.T) {
	cases := []struct {
		name, delta, end, fault string
		makeProvider            func(string) Provider
	}{
		{"openai", `{"choices":[{"delta":{"content":"ok"}}]}`, "[DONE]", `{"error":{"message":"private fixture"}}`, func(u string) Provider { return NewOpenAIProvider("test-only", u) }},
		{"openrouter", `{"choices":[{"delta":{"content":"ok"}}]}`, "[DONE]", `{"error":{"message":"private fixture"}}`, func(u string) Provider { return NewOpenRouterProvider("test-only", u) }},
		{"anthropic", `{"type":"content_block_delta","delta":{"type":"text_delta","text":"ok"}}`, `{"type":"message_stop"}`, `{"type":"error","error":{"message":"private fixture"}}`, func(u string) Provider { return NewAnthropicProvider("test-only", u) }},
		{"gemini", `{"candidates":[{"content":{"parts":[{"text":"ok"}]}}]}`, `{"candidates":[{"finishReason":"STOP"}]}`, `{"error":{"message":"private fixture"}}`, func(u string) Provider { return NewGeminiProvider("test-only", u) }},
	}
	for _, c := range cases {
		for _, mode := range []string{"done", "truncated", "error", "malformed"} {
			t.Run(c.name+"/"+mode, func(t *testing.T) {
				s := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
					w.Header().Set("Content-Type", "text/event-stream")
					fmt.Fprintf(w, "data: %s\n\n", c.delta)
					switch mode {
					case "done":
						fmt.Fprintf(w, "data: %s\n\n", c.end)
					case "error":
						fmt.Fprintf(w, "data: %s\n\ndata: %s\n\n", c.fault, c.end)
					case "malformed":
						fmt.Fprintf(w, "data: bad-json\n\ndata: %s\n\n", c.end)
					}
				}))
				defer s.Close()
				var out strings.Builder
				_, finish, err := c.makeProvider(s.URL).Stream(context.Background(), Request{Model: "example"}, func(c Chunk) error { out.WriteString(c.Delta); return nil })
				if out.String() != "ok" {
					t.Fatal("missing initial delta")
				}
				if mode == "done" {
					if err != nil || finish == "" {
						t.Fatalf("valid terminal: %v %q", err, finish)
					}
					return
				}
				if err == nil || strings.Contains(err.Error(), "private fixture") {
					t.Fatal("missing safely categorized failure")
				}
				if mode == "truncated" && !errors.Is(err, io.ErrUnexpectedEOF) {
					t.Fatalf("wanted incomplete stream, got %v", err)
				}
			})
		}
	}
}
