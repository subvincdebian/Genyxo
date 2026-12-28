package main

import (
	"context"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/genyxo/ai-gateway/internal/auth"
	"github.com/genyxo/ai-gateway/internal/cache"
	"github.com/genyxo/ai-gateway/internal/compress"
	"github.com/genyxo/ai-gateway/internal/config"
	"github.com/genyxo/ai-gateway/internal/dlp"
	"github.com/genyxo/ai-gateway/internal/gateway"
	"github.com/genyxo/ai-gateway/internal/httpapi"
	"github.com/genyxo/ai-gateway/internal/providers"
	"github.com/genyxo/ai-gateway/internal/ratelimit"
	"github.com/genyxo/ai-gateway/internal/streamstore"
)

func main() {
	logger := slog.New(slog.NewJSONHandler(os.Stdout, &slog.HandlerOptions{Level: slog.LevelInfo}))
	slog.SetDefault(logger)

	cfg := config.Load()

	router := providers.NewRouter(cfg.HedgeDelay, cfg.CircuitFailThresh, cfg.CircuitOpenTimeout)
	limits := providers.Timeouts{Header: cfg.ProviderHeaderTimeout, Idle: cfg.ProviderIdleTimeout}
	router.Register(providers.NewOpenAIProvider(cfg.OpenAIAPIKey, cfg.OpenAIBaseURL, limits))
	router.Register(providers.NewAnthropicProvider(cfg.AnthropicAPIKey, cfg.AnthropicBaseURL, limits))
	router.Register(providers.NewGeminiProvider(cfg.GeminiAPIKey, cfg.GeminiBaseURL, limits))
	router.Register(providers.NewOpenRouterProvider(cfg.OpenRouterAPIKey, cfg.OpenRouterURL, limits))

	var store streamstore.Store
	var cleaner interface{ CleanupExpired() int }
	if cfg.RedisAddr != "" {
		rs := streamstore.NewRedisStreamsStore(cfg.RedisAddr, cfg.RedisPassword, cfg.StreamTTL, cfg.StreamMaxLen)
		store = rs
		cleaner = rs
		logger.Info("resumable stream store initialized", "backend", "redis_streams", "addr", cfg.RedisAddr)
	} else {
		ms := streamstore.NewMemoryStore(cfg.StreamTTL, int(cfg.StreamMaxLen))
		store = ms
		cleaner = ms
		logger.Info("resumable stream store initialized", "backend", "memory")
	}

	var limiter ratelimit.Limiter
	if cfg.RedisAddr != "" {
		limiter = ratelimit.NewRedisLimiter(cfg.RedisAddr, cfg.RedisPassword, time.Minute)
		logger.Info("rate limiter initialized", "backend", "redis_lua", "addr", cfg.RedisAddr)
	} else {
		limiter = ratelimit.NewMemoryLimiter(time.Minute)
		logger.Info("rate limiter initialized", "backend", "memory")
	}

	semCache := cache.NewSemanticCache(cache.Config{
		Enabled:             cfg.SemanticCacheEnabled,
		TTL:                 cfg.SemanticCacheTTL,
		MaxEntries:          cfg.SemanticCacheMaxEntries,
		SimilarityThreshold: cfg.SemanticCacheThreshold,
		MaxTemperature:      cfg.SemanticCacheMaxTemperature,
		EmbeddingBaseURL:    cfg.OpenAIBaseURL,
		EmbeddingAPIKey:     cfg.OpenAIAPIKey,
		EmbeddingModel:      cfg.SemanticCacheEmbeddingModel,
		RedisAddr:           cfg.RedisAddr,
		RedisPassword:       cfg.RedisPassword,
	}, nil)
	dlpFilter := dlp.NewFilter(dlp.Mode(cfg.DLPMode))
	compressor := compress.New(compress.Config{
		Enabled:             cfg.ContextCompressionEnabled,
		Mode:                compress.Mode(cfg.ContextCompressionMode),
		TriggerTokens:       cfg.ContextCompressionTriggerTokens,
		TargetRatio:         cfg.ContextCompressionTargetRatio,
		PreserveRecentTurns: cfg.ContextCompressionPreserveRecent,
		ToolOutputMaxChars:  cfg.ContextCompressionToolMaxChars,
	})
	logger.Info("semantic cache, DLP, and context compressor initialized",
		"semantic_cache_enabled", cfg.SemanticCacheEnabled,
		"semantic_cache_threshold", cfg.SemanticCacheThreshold,
		"dlp_mode", dlpFilter.Mode(),
		"compression_enabled", cfg.ContextCompressionEnabled,
		"compression_mode", cfg.ContextCompressionMode,
	)

	// Periodic TTL eviction for finished streams and semantic cache entries.
	stopCleanup := make(chan struct{})
	go func() {
		t := time.NewTicker(time.Minute)
		defer t.Stop()
		for {
			select {
			case <-t.C:
				if removed := cleaner.CleanupExpired(); removed > 0 {
					logger.Debug("evicted expired streams", "count", removed)
				}
				if removed := semCache.CleanupExpired(); removed > 0 {
					logger.Debug("evicted expired semantic cache entries", "count", removed)
				}
			case <-stopCleanup:
				return
			}
		}
	}()
	engine := gateway.NewEngine(
		router,
		store,
		limiter,
		ratelimit.Quota{RPM: cfg.DefaultOrgRPM, TPM: cfg.DefaultOrgTPM},
		ratelimit.Quota{RPM: cfg.DefaultUserRPM, TPM: cfg.DefaultUserTPM},
	).WithSemanticCache(semCache).WithDLPFilter(dlpFilter).WithCompressor(compressor)

	keys := auth.NewKeyStore(cfg.ScopedAPIKeys)
	handler := httpapi.NewServer(engine, keys, cfg.InternalAuthToken, cfg.HeartbeatInterval).WithModels(cfg.PublicModels)

	// Enable HTTP/1.1 + unencrypted HTTP/2 (h2c) for ConnectRPC in Go 1.24+.
	var protocols http.Protocols
	protocols.SetHTTP1(true)
	protocols.SetUnencryptedHTTP2(true)

	srv := &http.Server{
		Addr:              cfg.ListenAddr,
		Handler:           handler,
		ReadHeaderTimeout: 10 * time.Second,
		IdleTimeout:       120 * time.Second,
		Protocols:         &protocols,
	}

	go func() {
		logger.Info("ai-gateway listening", "addr", cfg.ListenAddr)
		if err := srv.ListenAndServe(); err != nil && err != http.ErrServerClosed {
			logger.Error("server failed", "err", err)
			os.Exit(1)
		}
	}()

	sigCh := make(chan os.Signal, 1)
	signal.Notify(sigCh, syscall.SIGINT, syscall.SIGTERM)
	<-sigCh
	close(stopCleanup)

	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	logger.Info("shutting down ai-gateway")
	_ = srv.Shutdown(ctx)
}
