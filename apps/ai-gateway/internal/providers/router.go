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
	mu          sync.RWMutex
	providers   map[string]Provider
	breakers    map[string]*CircuitBreaker
	hedgeDelay  time.Duration
	failThresh  int
	openTimeout time.Duration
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

// Result describes the answer of the candidate that served the request.
type Result struct {
	Usage        Usage
	Provider     string
	Model        string
	FinishReason string
}

type attempt struct {
	idx    int
	result Result
	err    error
}

type race struct {
	mu      sync.Mutex
	winner  int
	closed  bool
	cancels map[int]context.CancelFunc
	onChunk func(Chunk) error
}

func (r *race) claimLocked(idx int) bool {
	if r.closed || (r.winner != -1 && r.winner != idx) {
		return false
	}
	if r.winner == -1 {
		r.winner = idx
		for other, cancel := range r.cancels {
			if other != idx {
				cancel()
			}
		}
	}
	return true
}

func (r *race) claim(idx int) bool {
	r.mu.Lock()
	defer r.mu.Unlock()
	return r.claimLocked(idx)
}

func (r *race) deliver(idx int, ch Chunk) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	if !r.claimLocked(idx) {
		return errLostRace
	}
	return r.onChunk(ch)
}

func (r *race) leader() int {
	r.mu.Lock()
	defer r.mu.Unlock()
	return r.winner
}

func (r *race) close() {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.closed = true
}

// Stream executes a streaming request with circuit-breaker protection and
// hedged failover. Another candidate may take over only until the first chunk
// reaches the caller; after that a failure ends the answer.
func (r *Router) Stream(ctx context.Context, req Request, onChunk func(Chunk) error) (Result, error) {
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
		return Result{}, ErrNoProviderAvailable
	}

	contest := &race{winner: -1, cancels: make(map[int]context.CancelFunc), onChunk: onChunk}
	defer contest.close()
	ctx, stop := context.WithCancel(ctx)
	defer stop()

	finished := make(chan attempt, len(cands))
	next, running := 0, 0
	launch := func() bool {
		for next < len(cands) {
			idx := next
			next++
			if !cands[idx].breaker.Allow() {
				continue
			}
			attemptCtx, cancel := context.WithCancel(ctx)
			contest.mu.Lock()
			contest.cancels[idx] = cancel
			contest.mu.Unlock()
			running++
			go func() {
				defer cancel()
				finished <- run(attemptCtx, req, idx, cands[idx], contest)
			}()
			return true
		}
		return false
	}

	if !launch() {
		return Result{}, fmt.Errorf("%w: all circuits open", ErrNoProviderAvailable)
	}

	hedge := time.NewTimer(r.hedgeDelay)
	defer hedge.Stop()

	var lastErr error
	for running > 0 {
		select {
		case <-ctx.Done():
			return Result{}, ctx.Err()
		case <-hedge.C:
			if contest.leader() == -1 {
				launch()
			}
		case done := <-finished:
			running--
			if done.err == nil {
				return done.result, nil
			}
			if contest.leader() == done.idx {
				return done.result, fmt.Errorf("%w: %w", ErrStreamInterrupted, done.err)
			}
			if !errors.Is(done.err, errLostRace) && !errors.Is(done.err, context.Canceled) {
				lastErr = done.err
			}
			if running == 0 && contest.leader() == -1 {
				launch()
			}
		}
	}

	if lastErr == nil {
		lastErr = ErrNoProviderAvailable
	}
	return Result{}, lastErr
}

func run(ctx context.Context, req Request, idx int, c routeCandidate, contest *race) attempt {
	sub := req
	sub.Model = c.model
	out := attempt{idx: idx, result: Result{Provider: c.providerName, Model: c.model}}
	start := time.Now()
	var refused error
	usage, finish, err := c.provider.Stream(ctx, sub, func(ch Chunk) error {
		ch.Provider = c.providerName
		ch.Model = c.model
		refused = contest.deliver(idx, ch)
		return refused
	})
	if err == nil {
		usage = normalizeUsage(req, usage)
		c.breaker.RecordSuccess(time.Since(start), usage)
		if !contest.claim(idx) {
			out.err = errLostRace
			return out
		}
		out.result.Usage = usage
		out.result.FinishReason = finish
		return out
	}

	out.err = err
	switch {
	case refused != nil || ctx.Err() != nil || errors.Is(err, context.Canceled):
		c.breaker.Release()
	case providerAtFault(err):
		c.breaker.RecordFailure()
	default:
		c.breaker.RecordRejection()
	}
	return out
}

// Ready reports whether at least one configured provider can take a request.
func (r *Router) Ready() bool {
	r.mu.RLock()
	defer r.mu.RUnlock()
	for name, p := range r.providers {
		if c, ok := p.(interface{ Configured() bool }); ok && !c.Configured() {
			continue
		}
		if r.breakers[name].Reachable() {
			return true
		}
	}
	return false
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
