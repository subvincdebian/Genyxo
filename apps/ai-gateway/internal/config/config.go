package config

import (
	"os"
	"strconv"
	"strings"
	"time"
)

// Config holds runtime configuration for the AI Streaming Gateway.
type Config struct {
	ListenAddr        string
	InternalAuthToken string

	// Redis connection for Redis Streams & Lua sliding-window rate limiting.
	RedisAddr     string
	RedisPassword string
	RedisDB       int

	// Stream retention in Redis Streams / memory store.
	StreamTTL             time.Duration
	StreamMaxLen          int64
	HeartbeatInterval     time.Duration
	HedgeDelay            time.Duration
	CircuitFailThresh     int
	CircuitOpenTimeout    time.Duration
	ProviderHeaderTimeout time.Duration
	ProviderIdleTimeout   time.Duration

	// Default rate limits (can be overridden per API key / org).
	DefaultOrgRPM  int64
	DefaultOrgTPM  int64
	DefaultUserRPM int64
	DefaultUserTPM int64

	// Provider API keys & base URLs.
	OpenAIAPIKey     string
	OpenAIBaseURL    string
	AnthropicAPIKey  string
	AnthropicBaseURL string
	GeminiAPIKey     string
	GeminiBaseURL    string
	OpenRouterAPIKey string
	OpenRouterURL    string

	// Static scoped API keys (format: "key:orgId:userId:scope1|scope2,...")
	ScopedAPIKeys string
	PublicModels  []string

	// Semantic cache & prompt caching
	SemanticCacheEnabled        bool
	SemanticCacheTTL            time.Duration
	SemanticCacheMaxEntries     int
	SemanticCacheThreshold      float64
	SemanticCacheMaxTemperature float64
	SemanticCacheEmbeddingModel string

	// DLP filter mode: "off", "audit", "mask" (default), "block"
	DLPMode string

	// Fine-grained prompt/context compression
	ContextCompressionEnabled        bool
	ContextCompressionMode           string
	ContextCompressionTriggerTokens  int64
	ContextCompressionTargetRatio    float64
	ContextCompressionPreserveRecent int
	ContextCompressionToolMaxChars   int
}

// Load reads configuration from environment variables with production defaults.
func Load() Config {
	return Config{
		ListenAddr:                       envOr("AI_GATEWAY_ADDR", ":"+envOr("PORT", "8081")),
		InternalAuthToken:                os.Getenv("AI_GATEWAY_INTERNAL_TOKEN"),
		RedisAddr:                        envOr("REDIS_ADDR", buildRedisAddr()),
		RedisPassword:                    envOr("REDIS_PASSWORD", os.Getenv("REDISPASSWORD")),
		RedisDB:                          envInt("REDIS_DB", 0),
		StreamTTL:                        envDuration("STREAM_TTL", 15*time.Minute),
		StreamMaxLen:                     int64(envInt("STREAM_MAX_LEN", 4096)),
		HeartbeatInterval:                envDuration("SSE_HEARTBEAT_INTERVAL", 15*time.Second),
		HedgeDelay:                       envDuration("PROVIDER_HEDGE_DELAY", 1500*time.Millisecond),
		CircuitFailThresh:                envInt("CIRCUIT_FAIL_THRESHOLD", 5),
		CircuitOpenTimeout:               envDuration("CIRCUIT_OPEN_TIMEOUT", 30*time.Second),
		ProviderHeaderTimeout:            envDuration("PROVIDER_HEADER_TIMEOUT", 120*time.Second),
		ProviderIdleTimeout:              envDuration("PROVIDER_IDLE_TIMEOUT", 120*time.Second),
		DefaultOrgRPM:                    int64(envInt("DEFAULT_ORG_RPM", 600)),
		DefaultOrgTPM:                    int64(envInt("DEFAULT_ORG_TPM", 500_000)),
		DefaultUserRPM:                   int64(envInt("DEFAULT_USER_RPM", 120)),
		DefaultUserTPM:                   int64(envInt("DEFAULT_USER_TPM", 120_000)),
		OpenAIAPIKey:                     os.Getenv("OPENAI_API_KEY"),
		OpenAIBaseURL:                    strings.TrimRight(envOr("OPENAI_BASE_URL", "https://api.openai.com/v1"), "/"),
		AnthropicAPIKey:                  os.Getenv("ANTHROPIC_API_KEY"),
		AnthropicBaseURL:                 strings.TrimRight(envOr("ANTHROPIC_BASE_URL", "https://api.anthropic.com/v1"), "/"),
		GeminiAPIKey:                     envOr("GEMINI_API_KEY", os.Getenv("GOOGLE_AI_API_KEY")),
		GeminiBaseURL:                    strings.TrimRight(envOr("GEMINI_BASE_URL", "https://generativelanguage.googleapis.com/v1beta"), "/"),
		OpenRouterAPIKey:                 os.Getenv("OPENROUTER_API_KEY"),
		OpenRouterURL:                    strings.TrimRight(envOr("OPENROUTER_BASE_URL", "https://openrouter.ai/api/v1"), "/"),
		ScopedAPIKeys:                    os.Getenv("AI_GATEWAY_SCOPED_KEYS"),
		PublicModels:                     envList("AI_GATEWAY_MODELS"),
		SemanticCacheEnabled:             envBool("SEMANTIC_CACHE_ENABLED", true),
		SemanticCacheTTL:                 envDuration("SEMANTIC_CACHE_TTL", 10*time.Minute),
		SemanticCacheMaxEntries:          envInt("SEMANTIC_CACHE_MAX_ENTRIES", 4096),
		SemanticCacheThreshold:           envFloat("SEMANTIC_CACHE_THRESHOLD", 0.92),
		SemanticCacheMaxTemperature:      envFloat("SEMANTIC_CACHE_MAX_TEMPERATURE", 0.3),
		SemanticCacheEmbeddingModel:      os.Getenv("SEMANTIC_CACHE_EMBEDDING_MODEL"),
		DLPMode:                          envOr("DLP_MODE", "mask"),
		ContextCompressionEnabled:        envBool("CONTEXT_COMPRESSION_ENABLED", true),
		ContextCompressionMode:           envOr("CONTEXT_COMPRESSION_MODE", "balanced"),
		ContextCompressionTriggerTokens:  int64(envInt("CONTEXT_COMPRESSION_TRIGGER_TOKENS", 4000)),
		ContextCompressionTargetRatio:    envFloat("CONTEXT_COMPRESSION_TARGET_RATIO", 0.55),
		ContextCompressionPreserveRecent: envInt("CONTEXT_COMPRESSION_PRESERVE_RECENT", 4),
		ContextCompressionToolMaxChars:   envInt("CONTEXT_COMPRESSION_TOOL_MAX_CHARS", 1800),
	}
}

func envList(key string) []string {
	return strings.FieldsFunc(os.Getenv(key), func(r rune) bool { return r == ',' || r == ' ' || r == '\n' })
}

func buildRedisAddr() string {
	host := os.Getenv("REDISHOST")
	if host == "" {
		return ""
	}
	port := envOr("REDISPORT", "6379")
	return host + ":" + port
}

func envOr(key, fallback string) string {
	if v := strings.TrimSpace(os.Getenv(key)); v != "" {
		return v
	}
	return fallback
}

func envInt(key string, fallback int) int {
	if v := strings.TrimSpace(os.Getenv(key)); v != "" {
		if n, err := strconv.Atoi(v); err == nil {
			return n
		}
	}
	return fallback
}

func envDuration(key string, fallback time.Duration) time.Duration {
	if v := strings.TrimSpace(os.Getenv(key)); v != "" {
		if d, err := time.ParseDuration(v); err == nil {
			return d
		}
	}
	return fallback
}

func envBool(key string, fallback bool) bool {
	if v := strings.TrimSpace(os.Getenv(key)); v != "" {
		if b, err := strconv.ParseBool(v); err == nil {
			return b
		}
	}
	return fallback
}

func envFloat(key string, fallback float64) float64 {
	if v := strings.TrimSpace(os.Getenv(key)); v != "" {
		if f, err := strconv.ParseFloat(v, 64); err == nil {
			return f
		}
	}
	return fallback
}
