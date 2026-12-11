package providers

import (
	"sync"
	"time"
)

type CircuitState string

const (
	StateClosed   CircuitState = "closed"
	StateOpen     CircuitState = "open"
	StateHalfOpen CircuitState = "half_open"
)

// CircuitBreaker protects upstream LLM providers from cascading failures.
type CircuitBreaker struct {
	mu               sync.Mutex
	provider         string
	state            CircuitState
	failThreshold    int64
	openTimeout      time.Duration
	consecutiveFails int64
	totalRequests    int64
	totalFailures    int64
	openedAt         time.Time
	lastLatencyMs    int64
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
		provider:      provider,
		state:         StateClosed,
		failThreshold: int64(failThreshold),
		openTimeout:   openTimeout,
		nowFunc:       time.Now,
	}
}

func (cb *CircuitBreaker) Allow() bool {
	cb.mu.Lock()
	defer cb.mu.Unlock()

	if cb.state == StateOpen {
		if cb.nowFunc().Sub(cb.openedAt) >= cb.openTimeout {
			cb.state = StateHalfOpen
			return true
		}
		return false
	}
	return true
}

func (cb *CircuitBreaker) RecordSuccess(latency time.Duration) {
	cb.mu.Lock()
	defer cb.mu.Unlock()
	cb.totalRequests++
	cb.consecutiveFails = 0
	cb.state = StateClosed
	cb.lastLatencyMs = latency.Milliseconds()
}

func (cb *CircuitBreaker) RecordFailure() {
	cb.mu.Lock()
	defer cb.mu.Unlock()
	cb.totalRequests++
	cb.totalFailures++
	cb.consecutiveFails++
	if cb.consecutiveFails >= cb.failThreshold || cb.state == StateHalfOpen {
		cb.state = StateOpen
		cb.openedAt = cb.nowFunc()
	}
}

func (cb *CircuitBreaker) Snapshot() HealthSnapshot {
	cb.mu.Lock()
	defer cb.mu.Unlock()
	return HealthSnapshot{
		Provider:            cb.provider,
		CircuitState:        string(cb.state),
		ConsecutiveFailures: cb.consecutiveFails,
		TotalRequests:       cb.totalRequests,
		TotalFailures:       cb.totalFailures,
		P50LatencyMs:        cb.lastLatencyMs,
	}
}
