package providers

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"sync"
	"time"

	"github.com/genyxo/ai-gateway/internal/tokens"
)

var (
	ErrNoProviderAvailable = errors.New("no healthy provider available for requested model")
)

// Router routes unified requests to Anthropic, OpenAI, Gemini, or OpenRouter
// with circuit breakers, hedged failover, prompt caching keys, and exact token accounting.
type Router struct {
	mu           sync.RWMutex
	providers    map[string]Provider
	breakers     map[string]*CircuitBreaker
	hedgeDelay   time.Duration
	failThresh   int
	openTimeout  time.Duration
}

func NewRouter(hedgeDelay time.Duration, failThreshold int, openTimeout time.Duration) *Router {
	if hedgeDelay <= 0 {
		hedgeDelay = 1500 * time.Millisecond
	}
	return &Router{
		providers:   make(map[string]Provider),
		breakers:    make(map[string]*CircuitBreaker),
		hedgeDelay:  hedgeDelay,
		failThresh:  failThreshold,
		openTimeout: openTimeout,
	}
}

func (r *Router) Register(p Provider) {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.providers[p.Name()] = p
	r.breakers[p.Name()] = NewCircuitBreaker(p.Name(), r.failThresh, r.openTimeout)
}

// ResolveProvider maps a model identifier to its canonical provider name.
func ResolveProvider(model string) string {
	m := strings.ToLower(strings.TrimSpace(model))
	switch {
	case strings.HasPrefix(m, "claude") || strings.HasPrefix(m, "anthropic/"):
		return "anthropic"
	case strings.HasPrefix(m, "gemini") || strings.HasPrefix(m, "google/"):
		return "gemini"
	case strings.HasPrefix(m, "openrouter/") || strings.Contains(m, "/"):
		return "openrouter"
	default:
		return "openai"
	}
}

type routeCandidate struct {
	providerName string
	model        string
	provider     Provider
	breaker      *CircuitBreaker
}

func (r *Router) candidates(req Request) []routeCandidate {
	models := make([]string, 0, 1+len(req.FallbackModels))
	models = append(models, req.Model)
	models = append(models, req.FallbackModels...)

	r.mu.RLock()
	defer r.mu.RUnlock()

	var out []routeCandidate
	for _, m := range models {
		pName := ResolveProvider(m)
		p, ok := r.providers[pName]
		if !ok {
			continue
		}
		out = append(out, routeCandidate{
			providerName: pName,
			model:        m,
			provider:     p,
			breaker:      r.breakers[pName],
		})
	}
	return out
}

// Stream executes a streaming request with circuit-breaker protection and
// hedged failover: if the primary fails or stalls before emitting its first
// token within hedgeDelay, the backup candidate is raced and the first to emit
// a valid chunk wins.
func (r *Router) Stream(ctx context.Context, req Request, onChunk func(Chunk) error) (Usage, string, string, error) {
	if req.EnablePromptCache && req.PromptCacheKey == "" {
		var cachedParts []string
		for _, m := range req.Messages {
			if m.CacheControl {
				cachedParts = append(cachedParts, m.Content)
			}
		}
		req.PromptCacheKey = tokens.PromptCacheKey(req.Model, req.SystemPrompt, cachedParts)
	}

	cands := r.candidates(req)
	if len(cands) == 0 {
		return Usage{}, "", "", ErrNoProviderAvailable
	}

	// Filter by circuit breaker state.
	healthy := make([]routeCandidate, 0, len(cands))
	for _, c := range cands {
		if c.breaker.Allow() {
			healthy = append(healthy, c)
		}
	}
	if len(healthy) == 0 {
		return Usage{}, "", "", fmt.Errorf("%w: all circuits open", ErrNoProviderAvailable)
	}

	// If we have >= 2 healthy candidates, run hedged execution between primary & secondary.
	if len(healthy) >= 2 {
		usage, prov, finish, err := r.streamHedged(ctx, req, healthy[0], healthy[1], onChunk)
		if err == nil {
			return usage, prov, finish, nil
		}
		// Fall through to remaining fallbacks if both hedged attempts failed before emitting.
		healthy = healthy[2:]
	}

	var lastErr error
	for _, c := range healthy {
		subReq := req
		subReq.Model = c.model
		start := time.Now()
		usage, finish, err := c.provider.Stream(ctx, subReq, onChunk)
		if err == nil {
			c.breaker.RecordSuccess(time.Since(start))
			return normalizeUsage(req, usage), c.providerName, finish, nil
		}
		c.breaker.RecordFailure()
		lastErr = err
	}

	if lastErr == nil {
		lastErr = ErrNoProviderAvailable
	}
	return Usage{}, "", "", lastErr
}

type hedgeResult struct {
	idx      int
	usage    Usage
	provider string
	finish   string
	err      error
}

func (r *Router) streamHedged(
	ctx context.Context,
	req Request,
	primary, backup routeCandidate,
	onChunk func(Chunk) error,
) (Usage, string, string, error) {
	pCtx, pCancel := context.WithCancel(ctx)
	bCtx, bCancel := context.WithCancel(ctx)
	defer pCancel()
	defer bCancel()

	var (
		winMu  sync.Mutex
		winner = -1 // 0 = primary, 1 = backup
	)
	firstTokenCh := make(chan struct{}, 1)
	resCh := make(chan hedgeResult, 2)

	runCandidate := func(idx int, cCtx context.Context, cancelOther context.CancelFunc, c routeCandidate) {
		subReq := req
		subReq.Model = c.model
		start := time.Now()
		usage, finish, err := c.provider.Stream(cCtx, subReq, func(ch Chunk) error {
			winMu.Lock()
			if winner == -1 {
				winner = idx
				cancelOther()
				select {
				case firstTokenCh <- struct{}{}:
				default:
				}
			}
			isWinner := winner == idx
			winMu.Unlock()
			if !isWinner {
				return context.Canceled
			}
			return onChunk(ch)
		})
		if err == nil {
			c.breaker.RecordSuccess(time.Since(start))
		} else if !errors.Is(err, context.Canceled) {
			c.breaker.RecordFailure()
		}
		resCh <- hedgeResult{idx: idx, usage: usage, provider: c.providerName, finish: finish, err: err}
	}

	go runCandidate(0, pCtx, bCancel, primary)

	timer := time.NewTimer(r.hedgeDelay)
	defer timer.Stop()

	backupStarted := false
	select {
	case <-firstTokenCh:
		// Primary emitted first token within hedgeDelay; wait for primary to finish.
		res := <-resCh
		if res.err != nil {
			return Usage{}, "", "", res.err
		}
		return normalizeUsage(req, res.usage), res.provider, res.finish, nil
	case res := <-resCh:
		// Primary finished or failed before hedgeDelay.
		if res.err == nil {
			return normalizeUsage(req, res.usage), res.provider, res.finish, nil
		}
		// Primary failed fast -> immediately launch backup.
		backupStarted = true
		go runCandidate(1, bCtx, pCancel, backup)
	case <-timer.C:
		// Primary stalled past hedgeDelay -> launch hedged backup.
		backupStarted = true
		go runCandidate(1, bCtx, pCancel, backup)
	case <-ctx.Done():
		return Usage{}, "", "", ctx.Err()
	}

	if !backupStarted {
		return Usage{}, "", "", ErrNoProviderAvailable
	}

	// Collect remaining results (1 if primary already returned, 2 if both are running).
	var firstErr error
	pending := 1
	winMu.Lock()
	if winner == -1 {
		// Check if primary already sent its result; if we entered via timer.C, 2 are pending.
		pending = 2
	}
	winMu.Unlock()

	// Drain until we get a successful winner or all launched goroutines finish.
	received := 0
	for received < pending {
		select {
		case res := <-resCh:
			received++
			if res.err == nil {
				return normalizeUsage(req, res.usage), res.provider, res.finish, nil
			}
			if !errors.Is(res.err, context.Canceled) {
				firstErr = res.err
			}
		case <-ctx.Done():
			return Usage{}, "", "", ctx.Err()
		}
	}
	if firstErr == nil {
		firstErr = ErrNoProviderAvailable
	}
	return Usage{}, "", "", firstErr
}

// Health returns circuit-breaker and latency snapshots for all registered providers.
func (r *Router) Health() []HealthSnapshot {
	r.mu.RLock()
	defer r.mu.RUnlock()
	out := make([]HealthSnapshot, 0, len(r.breakers))
	for _, b := range r.breakers {
		out = append(out, b.Snapshot())
	}
	return out
}

func normalizeUsage(req Request, u Usage) Usage {
	if u.InputTokens == 0 {
		msgs := make([]struct{ Role, Content string }, len(req.Messages))
		for i, m := range req.Messages {
			msgs[i] = struct{ Role, Content string }{Role: m.Role, Content: m.Content}
		}
		u.InputTokens = tokens.EstimateMessagesTokens(req.SystemPrompt, msgs)
	}
	if u.TotalTokens == 0 {
		u.TotalTokens = u.InputTokens + u.OutputTokens
	}
	return u
}
