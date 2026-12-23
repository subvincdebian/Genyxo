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

// GeminiProvider streams from Google Gemini streamGenerateContent?alt=sse.
type GeminiProvider struct {
	apiKey  string
	baseURL string
	client  *http.Client
}

func NewGeminiProvider(apiKey, baseURL string) *GeminiProvider {
	if baseURL == "" {
		baseURL = "https://generativelanguage.googleapis.com/v1beta"
	}
	return &GeminiProvider{
		apiKey:  apiKey,
		baseURL: strings.TrimRight(baseURL, "/"),
		client:  newHighConcurrencyHTTPClient(),
	}
}

func (p *GeminiProvider) Name() string { return "gemini" }

func (p *GeminiProvider) Stream(ctx context.Context, req Request, onChunk func(Chunk) error) (Usage, string, error) {
	if p.apiKey == "" {
		return Usage{}, "", fmt.Errorf("gemini: API key not configured")
	}

	modelID := strings.TrimPrefix(req.Model, "google/")
	contents := make([]map[string]any, 0, len(req.Messages))
	for _, m := range req.Messages {
		role := m.Role
		if role == "assistant" {
			role = "model"
		}
		if role == "system" {
			continue
		}
		contents = append(contents, map[string]any{
			"role":  role,
			"parts": []map[string]string{{"text": m.Content}},
		})
	}

	body := map[string]any{
		"contents": contents,
	}
	if req.SystemPrompt != "" {
		body["systemInstruction"] = map[string]any{
			"parts": []map[string]string{{"text": req.SystemPrompt}},
		}
	}
	genCfg := map[string]any{}
	if req.MaxTokens > 0 {
		genCfg["maxOutputTokens"] = req.MaxTokens
	}
	if req.Temperature > 0 {
		genCfg["temperature"] = req.Temperature
	}
	if req.JSONMode {
		genCfg["responseMimeType"] = "application/json"
	}
	if len(genCfg) > 0 {
		body["generationConfig"] = genCfg
	}

	raw, err := json.Marshal(body)
	if err != nil {
		return Usage{}, "", err
	}

	endpoint := fmt.Sprintf("%s/models/%s:streamGenerateContent?alt=sse&key=%s", p.baseURL, modelID, p.apiKey)
	httpReq, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, bytes.NewReader(raw))
	if err != nil {
		return Usage{}, "", err
	}
	httpReq.Header.Set("Content-Type", "application/json")

	resp, err := p.client.Do(httpReq)
	if err != nil {
		return Usage{}, "", err
	}
	defer resp.Body.Close()

	if resp.StatusCode >= 400 {
		errBody, _ := io.ReadAll(io.LimitReader(resp.Body, 4096))
		return Usage{}, "", fmt.Errorf("gemini HTTP %d: %s", resp.StatusCode, strings.TrimSpace(string(errBody)))
	}

	var (
		usage        Usage
		finishReason string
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
			Error      *json.RawMessage `json:"error"`
			Candidates []struct {
				Content struct {
					Parts []struct {
						Text string `json:"text"`
					} `json:"parts"`
				} `json:"content"`
				FinishReason string `json:"finishReason"`
			} `json:"candidates"`
			UsageMetadata *struct {
				PromptTokenCount        int64 `json:"promptTokenCount"`
				CandidatesTokenCount    int64 `json:"candidatesTokenCount"`
				CachedContentTokenCount int64 `json:"cachedContentTokenCount"`
				TotalTokenCount         int64 `json:"totalTokenCount"`
			} `json:"usageMetadata"`
		}
		if err := json.Unmarshal([]byte(data), &ev); err != nil {
			return usage, finishReason, fmt.Errorf("invalid gemini stream event")
		}
		if ev.Error != nil {
			return usage, finishReason, fmt.Errorf("upstream stream failed")
		}
		if ev.UsageMetadata != nil {
			usage.InputTokens = ev.UsageMetadata.PromptTokenCount
			usage.OutputTokens = ev.UsageMetadata.CandidatesTokenCount
			usage.CachedInputTokens = ev.UsageMetadata.CachedContentTokenCount
			usage.TotalTokens = ev.UsageMetadata.TotalTokenCount
		}
		if len(ev.Candidates) > 0 {
			c := ev.Candidates[0]
			if c.FinishReason != "" {
				finishReason = strings.ToLower(c.FinishReason)
			}
			for _, part := range c.Content.Parts {
				if part.Text != "" {
					outputBuf.WriteString(part.Text)
					if err := onChunk(Chunk{
						Delta:    part.Text,
						Provider: "gemini",
						Model:    modelID,
					}); err != nil {
						return usage, finishReason, err
					}
				}
			}
		}
	}
	if err := scanner.Err(); err != nil {
		return usage, finishReason, err
	}
	if usage.OutputTokens == 0 && outputBuf.Len() > 0 {
		usage.OutputTokens = tokens.EstimateTextTokens(outputBuf.String())
	}
	if finishReason == "" {
		return usage, "", io.ErrUnexpectedEOF
	}
	return usage, finishReason, nil
}
