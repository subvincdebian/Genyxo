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

// OpenAIProvider streams from OpenAI (or OpenAI-compatible endpoints like OpenRouter).
type OpenAIProvider struct {
	name         string
	apiKey       string
	baseURL      string
	extraHeaders map[string]string
	upstream     upstream
}

func NewOpenAIProvider(apiKey, baseURL string, limits ...Timeouts) *OpenAIProvider {
	if baseURL == "" {
		baseURL = "https://api.openai.com/v1"
	}
	return &OpenAIProvider{
		name:     "openai",
		apiKey:   apiKey,
		baseURL:  strings.TrimRight(baseURL, "/"),
		upstream: newUpstream(limits),
	}
}

func NewOpenRouterProvider(apiKey, baseURL string, limits ...Timeouts) *OpenAIProvider {
	if baseURL == "" {
		baseURL = "https://openrouter.ai/api/v1"
	}
	return &OpenAIProvider{
		name:    "openrouter",
		apiKey:  apiKey,
		baseURL: strings.TrimRight(baseURL, "/"),
		extraHeaders: map[string]string{
			"HTTP-Referer": "https://genyxo.com",
			"X-Title":      "Genyxo AI Gateway",
		},
		upstream: newUpstream(limits),
	}
}

func (p *OpenAIProvider) Name() string { return p.name }

func (p *OpenAIProvider) Stream(ctx context.Context, req Request, onChunk func(Chunk) error) (Usage, string, error) {
	if p.apiKey == "" {
		return Usage{}, "", fmt.Errorf("%s: %w", p.name, errNotConfigured)
	}

	msgs := make([]map[string]any, 0, len(req.Messages)+1)
	if req.SystemPrompt != "" {
		msgs = append(msgs, map[string]any{"role": "system", "content": req.SystemPrompt})
	}
	for _, m := range req.Messages {
		msgs = append(msgs, map[string]any{"role": m.Role, "content": m.Content})
	}

	modelID := strings.TrimPrefix(req.Model, "openrouter/")
	body := map[string]any{
		"model":          modelID,
		"messages":       msgs,
		"stream":         true,
		"stream_options": map[string]any{"include_usage": true},
	}
	if req.MaxTokens > 0 {
		body["max_tokens"] = req.MaxTokens
	}
	if req.Temperature != nil {
		body["temperature"] = *req.Temperature
	}
	if req.JSONMode {
		body["response_format"] = map[string]string{"type": "json_object"}
	}
	if req.PromptCacheKey != "" {
		body["prompt_cache_key"] = req.PromptCacheKey
	}

	raw, err := json.Marshal(body)
	if err != nil {
		return Usage{}, "", err
	}

	httpReq, err := http.NewRequestWithContext(ctx, http.MethodPost, p.baseURL+"/chat/completions", bytes.NewReader(raw))
	if err != nil {
		return Usage{}, "", err
	}
	httpReq.Header.Set("Content-Type", "application/json")
	httpReq.Header.Set("Authorization", "Bearer "+p.apiKey)
	for k, v := range p.extraHeaders {
		httpReq.Header.Set(k, v)
	}

	stream, err := p.upstream.open(p.Name(), httpReq)
	if err != nil {
		return Usage{}, "", err
	}
	defer stream.Close()

	var (
		usage        Usage
		finishReason string
		complete     bool
		outputBuf    strings.Builder
	)

	scanner := bufio.NewScanner(stream)
	scanner.Buffer(make([]byte, 0, 64*1024), 1024*1024)
	for scanner.Scan() {
		line := strings.TrimSpace(scanner.Text())
		if !strings.HasPrefix(line, "data:") {
			continue
		}
		data := strings.TrimSpace(strings.TrimPrefix(line, "data:"))
		if data == "[DONE]" {
			complete = true
			break
		}

		var ev struct {
			Error   *json.RawMessage `json:"error"`
			Choices []struct {
				Delta struct {
					Content string `json:"content"`
				} `json:"delta"`
				FinishReason *string `json:"finish_reason"`
			} `json:"choices"`
			Usage *struct {
				PromptTokens        int64 `json:"prompt_tokens"`
				CompletionTokens    int64 `json:"completion_tokens"`
				TotalTokens         int64 `json:"total_tokens"`
				PromptTokensDetails *struct {
					CachedTokens int64 `json:"cached_tokens"`
				} `json:"prompt_tokens_details"`
			} `json:"usage"`
		}
		if err := json.Unmarshal([]byte(data), &ev); err != nil {
			return usage, finishReason, fmt.Errorf("invalid openai stream event: %w", errUpstreamStream)
		}

		if ev.Error != nil {
			return usage, finishReason, errUpstreamStream
		}
		if ev.Usage != nil {
			usage.InputTokens = ev.Usage.PromptTokens
			usage.OutputTokens = ev.Usage.CompletionTokens
			usage.TotalTokens = ev.Usage.TotalTokens
			if ev.Usage.PromptTokensDetails != nil {
				usage.CachedInputTokens = ev.Usage.PromptTokensDetails.CachedTokens
			}
		}

		if len(ev.Choices) > 0 {
			c := ev.Choices[0]
			if c.FinishReason != nil && *c.FinishReason != "" {
				finishReason = *c.FinishReason
			}
			if c.Delta.Content != "" {
				outputBuf.WriteString(c.Delta.Content)
				if err := onChunk(Chunk{
					Delta:    c.Delta.Content,
					Provider: p.name,
					Model:    modelID,
				}); err != nil {
					return usage, finishReason, err
				}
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
	if finishReason == "" {
		finishReason = "stop"
	}
	return usage, finishReason, nil
}

func (p *OpenAIProvider) Configured() bool { return p.apiKey != "" }
