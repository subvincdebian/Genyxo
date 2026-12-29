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
	ErrRateLimited  = errors.New("rate limit exceeded")
	ErrStillRunning = errors.New("the first request with this idempotency key is still running")
)

const maxGeneration = 30 * time.Minute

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
	res, err := e.router.Stream(ctx, req, func(ch providers.Chunk) error {
		buf.WriteString(ch.Delta)
		return nil
	})
	if err != nil {
		return CompleteResult{}, err
	}
	if e.limiter != nil && res.Usage.TotalTokens > est {
		e.limiter.RecordActualTokens(ctx, req.OrgID, req.UserID, res.Usage.TotalTokens-est)
	}
	content := buf.String()
	e.cache.Store(ctx, req, content, res.Provider, res.Model, res.FinishReason, res.Usage)
	return CompleteResult{
		Content:                content,
		Provider:               res.Provider,
		Model:                  res.Model,
		FinishReason:           res.FinishReason,
		Usage:                  res.Usage,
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
	req.StreamID = streamIDOr(req.StreamID)
	if req.IdempotencyKey == "" {
		return e.startStream(ctx, req)
	}
	holder, claimed := e.store.Claim(ctx, req.IdempotencyKey, req.StreamID)
	if !claimed {
		return holder, nil
	}
	id, err := e.startStream(ctx, req)
	if err != nil {
		e.releaseClaim(req)
	}
	return id, err
}

func (e *Engine) startStream(ctx context.Context, req providers.Request) (string, error) {
	prep, err := e.prepareRequest(req)
	if err != nil {
		return "", err
	}
	req = prep.req
	streamID := req.StreamID

	hit := e.cache.Lookup(ctx, req)
	var est int64
	if !hit.Hit {
		if est, err = e.checkQuota(ctx, req); err != nil {
			return "", err
		}
	}

	prodCtx, prodCancel := context.WithTimeout(context.Background(), maxGeneration)
	if err := e.store.Create(prodCtx, streamID, prodCancel); err != nil {
		prodCancel()
		if errors.Is(err, streamstore.ErrStreamExists) {
			return streamID, nil
		}
		return "", err
	}

	go func() {
		defer prodCancel()
		defer func() { _ = e.store.MarkDone(context.Background(), streamID) }()
		if hit.Hit {
			e.replayCached(prodCtx, streamID, hit)
			return
		}
		e.produce(prodCtx, streamID, req, est)
	}()

	return streamID, nil
}

func (e *Engine) replayCached(ctx context.Context, streamID string, hit cache.LookupResult) {
	_, _ = e.store.Append(ctx, streamID, streamstore.Event{
		Type:  streamstore.EventStarted,
		Model: hit.Entry.Model,
	})
	_, _ = e.store.Append(ctx, streamID, streamstore.Event{
		Type:     streamstore.EventDelta,
		Delta:    hit.Entry.Content,
		Provider: hit.Entry.Provider + ":cache:" + hit.Kind,
		Model:    hit.Entry.Model,
	})
	e.finishStream(streamID, providers.Result{
		Usage:        providers.Usage{CachedInputTokens: hit.Entry.Usage.InputTokens},
		Provider:     hit.Entry.Provider,
		Model:        hit.Entry.Model,
		FinishReason: hit.Entry.FinishReason,
	})
}

func (e *Engine) produce(ctx context.Context, streamID string, req providers.Request, est int64) {
	_, _ = e.store.Append(ctx, streamID, streamstore.Event{
		Type:  streamstore.EventStarted,
		Model: req.Model,
	})

	var fullContent strings.Builder
	res, err := e.router.Stream(ctx, req, func(ch providers.Chunk) error {
		if ch.Delta == "" {
			return nil
		}
		fullContent.WriteString(ch.Delta)
		_, appendErr := e.store.Append(ctx, streamID, streamstore.Event{
			Type:     streamstore.EventDelta,
			Delta:    ch.Delta,
			Provider: ch.Provider,
			Model:    ch.Model,
		})
		return appendErr
	})
	if err != nil {
		slog.Error("provider stream failed", "provider", res.Provider, "model", req.Model, "error", err)
		e.releaseClaim(req)
		e.failStream(streamID, res, req.Model, err)
		return
	}

	e.cache.Store(context.Background(), req, fullContent.String(), res.Provider, res.Model, res.FinishReason, res.Usage)
	if e.limiter != nil && res.Usage.TotalTokens > est {
		e.limiter.RecordActualTokens(context.Background(), req.OrgID, req.UserID, res.Usage.TotalTokens-est)
	}
	e.finishStream(streamID, res)
}

func (e *Engine) finishStream(streamID string, res providers.Result) {
	usage := &streamstore.Usage{
		InputTokens:         res.Usage.InputTokens,
		OutputTokens:        res.Usage.OutputTokens,
		CachedInputTokens:   res.Usage.CachedInputTokens,
		CacheCreationTokens: res.Usage.CacheCreationTokens,
		TotalTokens:         res.Usage.TotalTokens,
	}
	_, _ = e.store.Append(context.Background(), streamID, streamstore.Event{
		Type:     streamstore.EventUsage,
		Usage:    usage,
		Provider: res.Provider,
		Model:    res.Model,
	})
	_, _ = e.store.Append(context.Background(), streamID, streamstore.Event{
		Type:         streamstore.EventDone,
		FinishReason: res.FinishReason,
		Usage:        usage,
		Provider:     res.Provider,
		Model:        res.Model,
	})
}

func (e *Engine) failStream(streamID string, res providers.Result, requested string, err error) {
	ev := streamstore.Event{
		Type:         streamstore.EventError,
		ErrorCode:    "provider_error",
		ErrorMessage: "the model provider did not answer",
		Provider:     res.Provider,
		Model:        requested,
	}
	if errors.Is(err, providers.ErrStreamInterrupted) {
		ev.ErrorCode = "stream_interrupted"
		ev.ErrorMessage = providers.ErrStreamInterrupted.Error()
		ev.Model = res.Model
	}
	_, _ = e.store.Append(context.Background(), streamID, ev)
}

func (e *Engine) releaseClaim(req providers.Request) {
	if req.IdempotencyKey != "" {
		e.store.Release(context.Background(), req.IdempotencyKey, req.StreamID)
	}
}

// CompleteOnce answers a repeated request with the result of the first one. The
// generation outlives a caller that gave up, so a retry never pays twice.
func (e *Engine) CompleteOnce(ctx context.Context, req providers.Request) (CompleteResult, bool, error) {
	if req.IdempotencyKey == "" {
		res, err := e.Complete(ctx, req)
		return res, false, err
	}
	req.StreamID = streamIDOr(req.StreamID)
	holder, claimed := e.store.Claim(ctx, req.IdempotencyKey, req.StreamID)
	if !claimed {
		res, err := e.collect(ctx, holder)
		return res, true, err
	}

	runCtx, cancel := context.WithTimeout(context.Background(), maxGeneration)
	if err := e.store.Create(runCtx, req.StreamID, cancel); err != nil {
		cancel()
		e.releaseClaim(req)
		return CompleteResult{}, false, err
	}

	type outcome struct {
		res CompleteResult
		err error
	}
	finished := make(chan outcome, 1)
	go func() {
		defer cancel()
		defer func() { _ = e.store.MarkDone(context.Background(), req.StreamID) }()
		_, _ = e.store.Append(runCtx, req.StreamID, streamstore.Event{Type: streamstore.EventStarted, Model: req.Model})
		res, err := e.Complete(runCtx, req)
		if err != nil {
			e.releaseClaim(req)
			e.failStream(req.StreamID, providers.Result{Provider: res.Provider}, req.Model, err)
		} else {
			_, _ = e.store.Append(context.Background(), req.StreamID, streamstore.Event{
				Type:     streamstore.EventDelta,
				Delta:    res.Content,
				Provider: res.Provider,
				Model:    res.Model,
			})
			e.finishStream(req.StreamID, providers.Result{
				Usage:        res.Usage,
				Provider:     res.Provider,
				Model:        res.Model,
				FinishReason: res.FinishReason,
			})
		}
		finished <- outcome{res: res, err: err}
	}()

	select {
	case out := <-finished:
		return out.res, false, out.err
	case <-ctx.Done():
		return CompleteResult{}, false, ctx.Err()
	}
}

func (e *Engine) collect(ctx context.Context, streamID string) (CompleteResult, error) {
	events, err := e.Subscribe(ctx, streamID, "")
	if err != nil {
		return CompleteResult{}, ErrStillRunning
	}
	var content strings.Builder
	for ev := range events {
		switch ev.Type {
		case streamstore.EventDelta:
			content.WriteString(ev.Delta)
		case streamstore.EventError:
			return CompleteResult{}, errors.New(ev.ErrorMessage)
		case streamstore.EventDone:
			res := CompleteResult{
				Content:          content.String(),
				Provider:         ev.Provider,
				Model:            ev.Model,
				FinishReason:     ev.FinishReason,
				CompressionRatio: 1,
			}
			if ev.Usage != nil {
				res.Usage = providers.Usage(*ev.Usage)
			}
			return res, nil
		}
	}
	if ctx.Err() != nil {
		return CompleteResult{}, ctx.Err()
	}
	return CompleteResult{}, ErrStillRunning
}

// Readiness reports whether requests can be served and whether shared storage answers.
func (e *Engine) Readiness(ctx context.Context) (providersReady bool, storage error) {
	return e.router.Ready(), e.store.Ping(ctx)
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

func streamIDOr(given string) string {
	if id := strings.TrimSpace(given); id != "" {
		return id
	}
	return newStreamID()
}

func newStreamID() string {
	var b [12]byte
	_, _ = rand.Read(b[:])
	return "str_" + hex.EncodeToString(b[:])
}
