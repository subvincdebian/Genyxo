package compress

import (
	"encoding/json"
	"fmt"
	"strings"
	"testing"

	"github.com/genyxo/ai-gateway/internal/providers"
)

func TestCompressor_CompactsLargeJSONToolOutput(t *testing.T) {
	items := make([]map[string]any, 40)
	for i := range items {
		items[i] = map[string]any{
			"id":          fmt.Sprintf("item-%d", i),
			"description": strings.Repeat("verbose telemetry payload data ", 15),
			"status":      "active",
		}
	}
	rawJSON, _ := json.MarshalIndent(items, "", "  ")

	req := providers.Request{
		Model:        "gpt-4o",
		SystemPrompt: "You are a concise engineering assistant.",
		Messages: []providers.Message{
			{Role: "user", Content: "Fetch all active items from the cluster."},
			{Role: "tool", Content: string(rawJSON)},
			{Role: "assistant", Content: "I retrieved 40 items."},
			{Role: "user", Content: "Summarize the anomalies."},
		},
	}

	c := New(DefaultConfig())
	res := c.Compress(req)

	if res.ToolOutputsCompressed != 1 {
		t.Fatalf("expected 1 tool output compressed, got %d", res.ToolOutputsCompressed)
	}
	if res.TokensSaved <= 0 {
		t.Fatalf("expected positive token savings, got %d", res.TokensSaved)
	}
	savingsPct := (1.0 - res.CompressionRatio) * 100
	if savingsPct < 50 {
		t.Fatalf("expected >=50%% savings on huge JSON tool output, got %.1f%% (orig=%d, comp=%d)",
			savingsPct, res.OriginalTokens, res.CompressedTokens)
	}
	if res.Request.Messages[3].Content != "Summarize the anomalies." {
		t.Fatalf("recent user message should be preserved verbatim")
	}
}

func TestCompressor_CompressesLongThreadAndPreservesRecent(t *testing.T) {
	msgs := make([]providers.Message, 0, 20)
	for i := 0; i < 16; i++ {
		var sb strings.Builder
		sb.WriteString(fmt.Sprintf("Turn %d context: we are investigating API latency spikes.\n", i))
		for j := 0; j < 12; j++ {
			sb.WriteString("Additional background prose repeating general observations about system behavior and team discussions without specific metrics.\n")
		}
		sb.WriteString(fmt.Sprintf("Decision %d: keep timeout at 1500ms and monitor error rate.\n", i))
		role := "user"
		if i%2 == 1 {
			role = "assistant"
		}
		msgs = append(msgs, providers.Message{Role: role, Content: sb.String()})
	}
	// Add 4 recent messages that must remain verbatim
	recent := []providers.Message{
		{Role: "user", Content: "Recent Q1: What is the current p95?"},
		{Role: "assistant", Content: "Recent A1: p95 is 142ms."},
		{Role: "user", Content: "Recent Q2: Should we deploy now?"},
		{Role: "assistant", Content: "Recent A2: Yes, canary looks healthy."},
	}
	msgs = append(msgs, recent...)

	cfg := DefaultConfig()
	cfg.TriggerTokens = 1000
	cfg.TargetRatio = 0.55
	c := New(cfg)

	res := c.Compress(providers.Request{
		Model:        "claude-3-7-sonnet",
		SystemPrompt: "System instructions must never be modified.",
		Messages:     msgs,
	})

	savingsPct := (1.0 - res.CompressionRatio) * 100
	if savingsPct < 30 {
		t.Fatalf("expected >=30%% savings on long thread, got %.1f%% (orig=%d, comp=%d)",
			savingsPct, res.OriginalTokens, res.CompressedTokens)
	}
	if res.Request.SystemPrompt != "System instructions must never be modified." {
		t.Fatalf("system prompt was mutated")
	}
	for i := 0; i < 4; i++ {
		got := res.Request.Messages[len(res.Request.Messages)-4+i].Content
		if got != recent[i].Content {
			t.Fatalf("recent message %d mutated: got %q, want %q", i, got, recent[i].Content)
		}
	}

	stats := c.Stats()
	if stats.RequestsTotal != 1 || stats.RequestsCompressed != 1 || stats.TokensSavedTotal != res.TokensSaved {
		t.Fatalf("unexpected stats: %+v", stats)
	}
}

func TestCompressor_SkipAndOffMode(t *testing.T) {
	c := New(DefaultConfig())
	req := providers.Request{
		Model:           "gpt-4o",
		SkipCompression: true,
		Messages: []providers.Message{
			{Role: "tool", Content: strings.Repeat("log line\n", 500)},
		},
	}
	res := c.Compress(req)
	if res.TokensSaved != 0 || res.CompressionRatio != 1.0 {
		t.Fatalf("expected no compression when SkipCompression=true, got %+v", res)
	}
}
