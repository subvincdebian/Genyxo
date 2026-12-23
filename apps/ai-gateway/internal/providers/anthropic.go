package providers

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strings"

	"github.com/genyxo/ai-gateway/internal/tokens"
)

// AnthropicProvider streams from Anthropic /v1/messages with ephemeral prompt caching
// and exact cache_read_input_tokens / cache_creation_input_tokens accounting.
type AnthropicProvider struct {
	apiKey  string
	baseURL string
	client  *http.Client
}

func NewAnthropicProvider(apiKey, baseURL string) *AnthropicProvider {
	if baseURL == "" {
		baseURL = "https://api.anthropic.com/v1"
	}
	return &AnthropicProvider{
		apiKey:  apiKey,
		baseURL: strings.TrimRight(baseURL, "/"),
		client:  newHighConcurrencyHTTPClient(),
	}
}

func (p *AnthropicProvider) Name() string { return "anthropic" }

func (p *AnthropicProvider) Stream(ctx context.Context, req Request, onChunk func(Chunk) error) (Usage, string, error) {
	if p.apiKey == "" {
		return Usage{}, "", fmt.Errorf("anthropic: API key not configured")
	}

	modelID := strings.TrimPrefix(req.Model, "anthropic/")
	maxTok := req.MaxTokens
	if maxTok <= 0 {
		maxTok = 4096
	}

	msgs := make([]map[string]any, 0, len(req.Messages))
	for _, m := range req.Messages {
		if m.Role == "system" {
			continue
		}
		if req.EnablePromptCache && m.CacheControl {
			msgs = append(msgs, map[string]any{
				"role": m.Role,
				"content": []map[string]any{
					{
						"type":          "text",
						"text":          m.Content,
						"cache_control": map[string]string{"type": "ephemeral"},
					},
				},
			})
		} else {
			msgs = append(msgs, map[string]any{
				"role":    m.Role,
				"content": m.Content,
			})
		}
	}

	body := map[string]any{
		"model":      modelID,
		"max_tokens": maxTok,
		"messages":   msgs,
		"stream":     true,
	}
	if req.Temperature > 0 {
		body["temperature"] = req.Temperature
	}
	if req.SystemPrompt != "" {
		if req.EnablePromptCache {
			body["system"] = []map[string]any{
				{
					"type":          "text",
					"text":          req.SystemPrompt,
					"cache_control": map[string]string{"type": "ephemeral"},
				},
			}
		} else {
			body["system"] = req.SystemPrompt
		}
	}

	raw, err := json.Marshal(body)
	if err != nil {
		return Usage{}, "", err
	}

	httpReq, err := http.NewRequestWithContext(ctx, http.MethodPost, p.baseURL+"/messages", bytes.NewReader(raw))
	if err != nil {
		return Usage{}, "", err
	}
	httpReq.Header.Set("Content-Type", "application/json")
	httpReq.Header.Set("x-api-key", p.apiKey)
	httpReq.Header.Set("anthropic-version", "2023-06-01")
	if req.EnablePromptCache {
		httpReq.Header.Set("anthropic-beta", "prompt-caching-2024-07-31")
	}

	resp, err := p.client.Do(httpReq)
	if err != nil {
		return Usage{}, "", err
	}
	defer resp.Body.Close()

	if resp.StatusCode >= 400 {
		errBody, _ := io.ReadAll(io.LimitReader(resp.Body, 4096))
		return Usage{}, "", fmt.Errorf("anthropic HTTP %d: %s", resp.StatusCode, strings.TrimSpace(string(errBody)))
	}

	var (
		usage        Usage
		finishReason string
		complete     bool
		outputBuf    strings.Builder
	)

	scanner := bufio.NewScanner(resp.Body)
	scanner.Buffer(make([]byte, 0, 64*1024), 1024*1024)
	for scanner.Scan() {
		line := strings.TrimSpace(scanner.Text())
		if !strings.HasPrefix(line, "data:") {
			continue
		}
		data := strings.TrimSpace(strings.TrimPrefix(line, "data:"))
		var ev struct {
			Type    string `json:"type"`
			Message *struct {
				Usage struct {
					InputTokens              int64 `json:"input_tokens"`
					CacheReadInputTokens     int64 `json:"cache_read_input_tokens"`
					CacheCreationInputTokens int64 `json:"cache_creation_input_tokens"`
				} `json:"usage"`
			} `json:"message"`
			Delta *struct {
				Type       string `json:"type"`
				Text       string `json:"text"`
				StopReason string `json:"stop_reason"`
			} `json:"delta"`
			Usage *struct {
				OutputTokens int64 `json:"output_tokens"`
			} `json:"usage"`
		}
		if err := json.Unmarshal([]byte(data), &ev); err != nil {
			return usage, finishReason, fmt.Errorf("invalid anthropic stream event")
		}

		switch ev.Type {
		case "error":
			return usage, finishReason, fmt.Errorf("upstream stream failed")
		case "message_stop":
			complete = true
		case "message_start":
			if ev.Message != nil {
				usage.InputTokens = ev.Message.Usage.InputTokens
				usage.CachedInputTokens = ev.Message.Usage.CacheReadInputTokens
				usage.CacheCreationTokens = ev.Message.Usage.CacheCreationInputTokens
			}
		case "content_block_delta":
			if ev.Delta != nil && ev.Delta.Text != "" {
				outputBuf.WriteString(ev.Delta.Text)
				if err := onChunk(Chunk{
					Delta:    ev.Delta.Text,
					Provider: "anthropic",
					Model:    modelID,
				}); err != nil {
					return usage, finishReason, err
				}
			}
		case "message_delta":
			if ev.Delta != nil && ev.Delta.StopReason != "" {
				finishReason = ev.Delta.StopReason
			}
			if ev.Usage != nil {
				usage.OutputTokens = ev.Usage.OutputTokens
			}
		}
	}
	if err := scanner.Err(); err != nil {
		return usage, finishReason, err
	}
	if !complete {
		return usage, finishReason, io.ErrUnexpectedEOF
	}
	if usage.OutputTokens == 0 && outputBuf.Len() > 0 {
		usage.OutputTokens = tokens.EstimateTextTokens(outputBuf.String())
	}
	usage.TotalTokens = usage.InputTokens + usage.OutputTokens + usage.CachedInputTokens + usage.CacheCreationTokens
	if finishReason == "" {
		finishReason = "end_turn"
	}
	return usage, finishReason, nil
}
