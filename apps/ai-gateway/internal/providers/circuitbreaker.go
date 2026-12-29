package providers

import (
	"slices"
	"sync"
	"time"
)

type CircuitState string

const (
	StateClosed   CircuitState = "closed"
	StateOpen     CircuitState = "open"
	StateHalfOpen CircuitState = "half_open"
)

const latencySamples = 256

var LatencyBucketsMs = []int64{250, 500, 1000, 2500, 5000, 10000, 30000, 60000, 120000, 300000}

// CircuitBreaker protects upstream LLM providers from cascading failures.
type CircuitBreaker struct {
	mu               sync.Mutex
	provider         string
	state            CircuitState
	failThreshold    int64
	openTimeout      time.Duration
	consecutiveFails int64
	successes        int64
	failures         int64
	rejections       int64
	inputTokens      int64
	outputTokens     int64
	openedAt         time.Time
	probing          bool
	latencies        []int64
	latencyNext      int
	latencySumMs     int64
	latencyBuckets   []int64
	nowFunc          func() time.Time
}

func NewCircuitBreaker(provider string, failThreshold int, openTimeout time.Duration) *CircuitBreaker {
	if failThreshold <= 0 {
		failThreshold = 5
	}
	if openTimeout <= 0 {
		openTimeout = 30 * time.Second
	}
	return &CircuitBreaker{
		provider:       provider,
		state:          StateClosed,
		failThreshold:  int64(failThreshold),
		openTimeout:    openTimeout,
		latencyBuckets: make([]int64, len(LatencyBucketsMs)),
		nowFunc:        time.Now,
	}
}

func (cb *CircuitBreaker) Allow() bool {
	cb.mu.Lock()
	defer cb.mu.Unlock()

	if cb.state == StateClosed {
		return true
	}
	if !cb.availableLocked() {
		return false
	}
	cb.state = StateHalfOpen
	cb.probing = true
	return true
}

func (cb *CircuitBreaker) availableLocked() bool {
	switch cb.state {
	case StateOpen:
		return cb.nowFunc().Sub(cb.openedAt) >= cb.openTimeout
	case StateHalfOpen:
		return !cb.probing
	default:
		return true
	}
}

func (cb *CircuitBreaker) Reachable() bool {
	cb.mu.Lock()
	defer cb.mu.Unlock()
	return cb.state == StateHalfOpen || cb.availableLocked()
}

func (cb *CircuitBreaker) RecordSuccess(latency time.Duration, usage Usage) {
	cb.mu.Lock()
	defer cb.mu.Unlock()
	cb.successes++
	cb.consecutiveFails = 0
	cb.state = StateClosed
	cb.probing = false
	cb.inputTokens += usage.InputTokens
	cb.outputTokens += usage.OutputTokens

	ms := latency.Milliseconds()
	cb.latencySumMs += ms
	for i, bound := range LatencyBucketsMs {
		if ms <= bound {
			cb.latencyBuckets[i]++
		}
	}
	if len(cb.latencies) < latencySamples {
		cb.latencies = append(cb.latencies, ms)
		return
	}
	cb.latencies[cb.latencyNext] = ms
	cb.latencyNext = (cb.latencyNext + 1) % latencySamples
}

func (cb *CircuitBreaker) RecordFailure() {
	cb.mu.Lock()
	defer cb.mu.Unlock()
	cb.failures++
	cb.consecutiveFails++
	cb.probing = false
	if cb.consecutiveFails >= cb.failThreshold || cb.state == StateHalfOpen {
		cb.state = StateOpen
		cb.openedAt = cb.nowFunc()
	}
}

func (cb *CircuitBreaker) RecordRejection() {
	cb.mu.Lock()
	defer cb.mu.Unlock()
	cb.rejections++
	cb.probing = false
}

func (cb *CircuitBreaker) Release() {
	cb.mu.Lock()
	defer cb.mu.Unlock()
	cb.probing = false
}

func (cb *CircuitBreaker) Snapshot() HealthSnapshot {
	cb.mu.Lock()
	defer cb.mu.Unlock()
	return HealthSnapshot{
		Provider:            cb.provider,
		CircuitState:        string(cb.state),
		ConsecutiveFailures: cb.consecutiveFails,
		TotalRequests:       cb.successes + cb.failures + cb.rejections,
		TotalFailures:       cb.failures,
		TotalRejections:     cb.rejections,
		TotalSuccesses:      cb.successes,
		InputTokens:         cb.inputTokens,
		OutputTokens:        cb.outputTokens,
		P50LatencyMs:        median(cb.latencies),
		LatencySumMs:        cb.latencySumMs,
		LatencyBuckets:      slices.Clone(cb.latencyBuckets),
	}
}

func median(samples []int64) int64 {
	if len(samples) == 0 {
		return 0
	}
	sorted := slices.Clone(samples)
	slices.Sort(sorted)
	return sorted[(len(sorted)-1)/2]
}
