package gateway

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"log/slog"
	"strings"
	"time"

	"github.com/genyxo/ai-gateway/internal/cache"
	"github.com/genyxo/ai-gateway/internal/compress"
	"github.com/genyxo/ai-gateway/internal/dlp"
	"github.com/genyxo/ai-gateway/internal/providers"
	"github.com/genyxo/ai-gateway/internal/ratelimit"
	"github.com/genyxo/ai-gateway/internal/streamstore"
	"github.com/genyxo/ai-gateway/internal/tokens"
)

var (
	ErrRateLimited = errors.New("rate limit exceeded")
)

// RateLimitError carries retry metadata when RPM/TPM quota is exceeded.
type RateLimitError struct {
	Decision ratelimit.Decision
}

func (e *RateLimitError) Error() string {
	return fmt.Sprintf("rate limit exceeded: %s (retry after %s)", e.Decision.Reason, e.Decision.RetryAfter)
}

func (e *RateLimitError) Unwrap() error { return ErrRateLimited }

// Engine coordinates rate limiting, DLP filtering, prompt/semantic caching,
// provider routing, and resumable stream persistence.
type Engine struct {
	router       *providers.Router
	store        streamstore.Store
	limiter      ratelimit.Limiter
	cache        *cache.SemanticCache
	dlpFilter    *dlp.Filter
	compressor   *compress.Compressor
	defaultOrgQ  ratelimit.Quota
	defaultUserQ ratelimit.Quota
}

func NewEngine(
	router *providers.Router,
	store streamstore.Store,
	limiter ratelimit.Limiter,
	defaultOrgQ, defaultUserQ ratelimit.Quota,
) *Engine {
	return &Engine{
		router:       router,
		store:        store,
		limiter:      limiter,
		defaultOrgQ:  defaultOrgQ,
		defaultUserQ: defaultUserQ,
	}
}

// WithSemanticCache attaches an L1 exact + L2 semantic cache to the engine.
func (e *Engine) WithSemanticCache(c *cache.SemanticCache) *Engine {
	e.cache = c
	return e
}

// WithDLPFilter attaches an outbound PII/secrets DLP filter to the engine.
func (e *Engine) WithDLPFilter(f *dlp.Filter) *Engine {
	e.dlpFilter = f
	return e
}

// WithCompressor attaches a fine-grained prompt/context compressor to the engine.
func (e *Engine) WithCompressor(c *compress.Compressor) *Engine {
	e.compressor = c
	return e
}

type preparedRequest struct {
	req                    providers.Request
	redactions             int
	compressionTokensSaved int64
	compressionRatio       float64
}

// prepareRequest runs DLP sanitization, fine-grained context compression, and PromptCacheKey derivation.
func (e *Engine) prepareRequest(req providers.Request) (preparedRequest, error) {
	out := preparedRequest{req: req, compressionRatio: 1.0}
	if e.dlpFilter != nil {
		res, err := e.dlpFilter.Inspect(out.req)
		if err != nil {
			return out, err
		}
		out.req = res.Request
		out.redactions = len(res.Findings)
	}
	if e.compressor != nil {
		cres := e.compressor.Compress(out.req)
		out.req = cres.Request
		out.compressionTokensSaved = cres.TokensSaved
		out.compressionRatio = cres.CompressionRatio
	}
	if out.req.EnablePromptCache && out.req.PromptCacheKey == "" && out.req.SystemPrompt != "" {
		out.req.PromptCacheKey = cache.DerivePromptCacheKey(out.req.OrgID, out.req.Model, out.req.SystemPrompt)
	}
	return out, nil
}

func (e *Engine) estimateInputTokens(req providers.Request) int64 {
	msgs := make([]struct{ Role, Content string }, len(req.Messages))
	for i, m := range req.Messages {
		msgs[i] = struct{ Role, Content string }{Role: m.Role, Content: m.Content}
	}
	return tokens.EstimateMessagesTokens(req.SystemPrompt, msgs)
}

func (e *Engine) checkQuota(ctx context.Context, req providers.Request) (int64, error) {
	est := e.estimateInputTokens(req)
	if req.UserID == "" && req.OrgID == "" {
		return est, ErrNoCaller
	}
	if e.limiter == nil {
		return est, nil
	}
	dec := e.limiter.Allow(ctx, req.OrgID, req.UserID, est, e.defaultOrgQ, e.defaultUserQ)
	if !dec.Allowed {
		return est, &RateLimitError{Decision: dec}
	}
	return est, nil
}

// ErrNoCaller is returned when nobody can be charged with the request: such
// calls would all share one quota.
var ErrNoCaller = errors.New("user_id or org_id is required")

// CompleteResult holds the aggregated response of a unary completion.
type CompleteResult struct {
	Content                string
	Provider               string
	Model                  string
	FinishReason           string
	Usage                  providers.Usage
	LatencyMs              int64
	CacheStatus            string // "HIT-EXACT", "HIT-SEMANTIC", or "MISS"
	DLPRedactions          int
	CompressionTokensSaved int64
	CompressionRatio       float64
}

// Complete executes a non-streaming completion through DLP, context compression, semantic cache, and the hedged router.
func (e *Engine) Complete(ctx context.Context, req providers.Request) (CompleteResult, error) {
	prep, err := e.prepareRequest(req)
	if err != nil {
		return CompleteResult{}, err
	}
	req = prep.req
	redactions := prep.redactions
	start := time.Now()

	// Check L1 exact / L2 semantic cache before consuming provider quota
	if hit := e.cache.Lookup(ctx, req); hit.Hit {
		status := "HIT-EXACT"
		if hit.Kind == "semantic" {
			status = "HIT-SEMANTIC"
		}
		return CompleteResult{
			Content:                hit.Entry.Content,
			Provider:               hit.Entry.Provider,
			Model:                  hit.Entry.Model,
			FinishReason:           hit.Entry.FinishReason,
			Usage:                  providers.Usage{CachedInputTokens: hit.Entry.Usage.InputTokens, OutputTokens: 0, TotalTokens: 0},
			LatencyMs:              time.Since(start).Milliseconds(),
			CacheStatus:            status,
			DLPRedactions:          redactions,
			CompressionTokensSaved: prep.compressionTokensSaved,
			CompressionRatio:       prep.compressionRatio,
		}, nil
	}

	est, err := e.checkQuota(ctx, req)
	if err != nil {
		return CompleteResult{}, err
	}
	var buf strings.Builder
	usage, prov, finish, err := e.router.Stream(ctx, req, func(ch providers.Chunk) error {
		buf.WriteString(ch.Delta)
		return nil
	})
	if err != nil {
		return CompleteResult{}, err
	}
	if e.limiter != nil && usage.TotalTokens > est {
		e.limiter.RecordActualTokens(ctx, req.OrgID, req.UserID, usage.TotalTokens-est)
	}
	content := buf.String()
	e.cache.Store(ctx, req, content, prov, finish, usage)
	return CompleteResult{
		Content:                content,
		Provider:               prov,
		Model:                  req.Model,
		FinishReason:           finish,
		Usage:                  usage,
		LatencyMs:              time.Since(start).Milliseconds(),
		CacheStatus:            "MISS",
		DLPRedactions:          redactions,
		CompressionTokensSaved: prep.compressionTokensSaved,
		CompressionRatio:       prep.compressionRatio,
	}, nil
}

// StartStream launches an asynchronous producer that streams tokens from the
// routed provider into the resumable StreamStore. Clients can disconnect and
// reconnect with Last-Event-ID without losing any generated tokens.
func (e *Engine) StartStream(ctx context.Context, req providers.Request) (string, error) {
	prep, err := e.prepareRequest(req)
	if err != nil {
		return "", err
	}
	req = prep.req

	// Fast-path: if semantic cache hits, replay immediately into StreamStore (2-3x+ faster TTFT)
	if hit := e.cache.Lookup(ctx, req); hit.Hit {
		streamID := strings.TrimSpace(req.StreamID)
		if streamID == "" {
			streamID = newStreamID()
		}
		prodCtx, prodCancel := context.WithCancel(context.Background())
		if err := e.store.Create(prodCtx, streamID, prodCancel); err != nil {
			prodCancel()
			return "", err
		}
		go func() {
			defer prodCancel()
			defer func() { _ = e.store.MarkDone(context.Background(), streamID) }()
			_, _ = e.store.Append(prodCtx, streamID, streamstore.Event{
				Type:  streamstore.EventStarted,
				Model: hit.Entry.Model,
			})
			_, _ = e.store.Append(prodCtx, streamID, streamstore.Event{
				Type:     streamstore.EventDelta,
				Delta:    hit.Entry.Content,
				Provider: hit.Entry.Provider + ":cache:" + hit.Kind,
				Model:    hit.Entry.Model,
			})
			su := &streamstore.Usage{
				CachedInputTokens: hit.Entry.Usage.InputTokens,
			}
			_, _ = e.store.Append(context.Background(), streamID, streamstore.Event{
				Type:     streamstore.EventUsage,
				Usage:    su,
				Provider: hit.Entry.Provider,
				Model:    hit.Entry.Model,
			})
			_, _ = e.store.Append(context.Background(), streamID, streamstore.Event{
				Type:         streamstore.EventDone,
				FinishReason: hit.Entry.FinishReason,
				Usage:        su,
				Provider:     hit.Entry.Provider,
				Model:        hit.Entry.Model,
			})
		}()
		return streamID, nil
	}

	est, err := e.checkQuota(ctx, req)
	if err != nil {
		return "", err
	}

	streamID := strings.TrimSpace(req.StreamID)
	if streamID == "" {
		streamID = newStreamID()
	}
	req.StreamID = streamID

	// Detach producer lifecycle from individual HTTP request context so a
	// client disconnect does NOT kill generation — enabling 100% Last-Event-ID recovery.
	prodCtx, prodCancel := context.WithCancel(context.Background())
	if err := e.store.Create(prodCtx, streamID, prodCancel); err != nil {
		prodCancel()
		return "", err
	}

	go func() {
		defer prodCancel()
		defer func() { _ = e.store.MarkDone(context.Background(), streamID) }()

		_, _ = e.store.Append(prodCtx, streamID, streamstore.Event{
			Type:  streamstore.EventStarted,
			Model: req.Model,
		})

		var fullContent strings.Builder
		usage, prov, finish, err := e.router.Stream(prodCtx, req, func(ch providers.Chunk) error {
			if ch.Delta == "" {
				return nil
			}
			fullContent.WriteString(ch.Delta)
			_, appendErr := e.store.Append(prodCtx, streamID, streamstore.Event{
				Type:     streamstore.EventDelta,
				Delta:    ch.Delta,
				Provider: ch.Provider,
				Model:    ch.Model,
			})
			return appendErr
		})
		if err != nil {
			slog.Error("provider stream failed", "provider", prov, "model", req.Model, "error", err)
			_, _ = e.store.Append(context.Background(), streamID, streamstore.Event{
				Type:         streamstore.EventError,
				ErrorCode:    "provider_error",
				ErrorMessage: "the model provider did not answer",
				Provider:     prov,
				Model:        req.Model,
			})
			return
		}

		e.cache.Store(context.Background(), req, fullContent.String(), prov, finish, usage)

		if e.limiter != nil && usage.TotalTokens > est {
			e.limiter.RecordActualTokens(context.Background(), req.OrgID, req.UserID, usage.TotalTokens-est)
		}

		su := &streamstore.Usage{
			InputTokens:         usage.InputTokens,
			OutputTokens:        usage.OutputTokens,
			CachedInputTokens:   usage.CachedInputTokens,
			CacheCreationTokens: usage.CacheCreationTokens,
			TotalTokens:         usage.TotalTokens,
		}
		_, _ = e.store.Append(context.Background(), streamID, streamstore.Event{
			Type:     streamstore.EventUsage,
			Usage:    su,
			Provider: prov,
			Model:    req.Model,
		})
		_, _ = e.store.Append(context.Background(), streamID, streamstore.Event{
			Type:         streamstore.EventDone,
			FinishReason: finish,
			Usage:        su,
			Provider:     prov,
			Model:        req.Model,
		})
	}()

	return streamID, nil
}

func (e *Engine) Subscribe(ctx context.Context, streamID, lastEventID string) (<-chan streamstore.Event, error) {
	return e.store.Subscribe(ctx, streamID, lastEventID)
}

func (e *Engine) Cancel(ctx context.Context, streamID string) bool {
	return e.store.Cancel(ctx, streamID)
}

func (e *Engine) ActiveStreams() int64 {
	return e.store.ActiveCount()
}

func (e *Engine) ProviderHealth() []providers.HealthSnapshot {
	return e.router.Health()
}

func (e *Engine) CacheStats() cache.Stats {
	return e.cache.Stats()
}

func (e *Engine) DLPStats() dlp.Stats {
	return e.dlpFilter.Stats()
}

func (e *Engine) CompressionStats() compress.Stats {
	return e.compressor.Stats()
}

func newStreamID() string {
	var b [12]byte
	_, _ = rand.Read(b[:])
	return "str_" + hex.EncodeToString(b[:])
}
