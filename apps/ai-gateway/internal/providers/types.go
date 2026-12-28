package providers

import (
	"context"
)

// Message is a provider-agnostic chat message.
type Message struct {
	Role         string `json:"role"`
	Content      string `json:"content"`
	CacheControl bool   `json:"cache_control,omitempty"`
}

// Request is a unified completion/streaming request across all providers.
type Request struct {
	StreamID          string    `json:"stream_id,omitempty"`
	OrgID             string    `json:"org_id,omitempty"`
	UserID            string    `json:"user_id,omitempty"`
	Model             string    `json:"model"`
	SystemPrompt      string    `json:"system_prompt,omitempty"`
	Messages          []Message `json:"messages"`
	MaxTokens         int       `json:"max_tokens,omitempty"`
	Temperature       *float64  `json:"temperature,omitempty"`
	JSONMode          bool      `json:"json_mode,omitempty"`
	EnablePromptCache bool      `json:"enable_prompt_cache,omitempty"`
	SkipSemanticCache bool      `json:"skip_semantic_cache,omitempty"`
	SkipCompression   bool      `json:"skip_compression,omitempty"`
	CompressionMode   string    `json:"compression_mode,omitempty"`
	FallbackModels    []string  `json:"fallback_models,omitempty"`
	PromptCacheKey    string    `json:"prompt_cache_key,omitempty"`
	IdempotencyKey    string    `json:"-"`
}

func (r Request) TemperatureOr(fallback float64) float64 {
	if r.Temperature == nil {
		return fallback
	}
	return *r.Temperature
}

// Usage captures exact input, output, and prompt-cached token counts.
type Usage struct {
	InputTokens         int64 `json:"input_tokens"`
	OutputTokens        int64 `json:"output_tokens"`
	CachedInputTokens   int64 `json:"cached_input_tokens"`
	CacheCreationTokens int64 `json:"cache_creation_tokens"`
	TotalTokens         int64 `json:"total_tokens"`
}

// Chunk is a single normalized streaming delta or final usage/finish marker.
type Chunk struct {
	Delta        string
	FinishReason string
	Usage        *Usage
	Provider     string
	Model        string
}

// Provider is the unified interface implemented by OpenAI, Anthropic, Gemini, OpenRouter.
type Provider interface {
	Name() string
	Stream(ctx context.Context, req Request, onChunk func(Chunk) error) (Usage, string, error)
}

// HealthSnapshot reports circuit breaker and latency metrics for a provider.
type HealthSnapshot struct {
	Provider            string  `json:"provider"`
	CircuitState        string  `json:"circuit_state"`
	ConsecutiveFailures int64   `json:"consecutive_failures"`
	TotalRequests       int64   `json:"total_requests"`
	TotalFailures       int64   `json:"total_failures"`
	P50LatencyMs        int64   `json:"p50_latency_ms"`
	TotalSuccesses      int64   `json:"total_successes"`
	TotalRejections     int64   `json:"total_rejections"`
	InputTokens         int64   `json:"input_tokens"`
	OutputTokens        int64   `json:"output_tokens"`
	LatencySumMs        int64   `json:"-"`
	LatencyBuckets      []int64 `json:"-"`
}
