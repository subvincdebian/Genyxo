package httpapi

import (
	"cmp"
	"fmt"
	"io"
	"slices"

	"github.com/genyxo/ai-gateway/internal/providers"
)

func writeProviderMetrics(w io.Writer, health []providers.HealthSnapshot) {
	slices.SortFunc(health, func(a, b providers.HealthSnapshot) int { return cmp.Compare(a.Provider, b.Provider) })

	fmt.Fprint(w, "# HELP ai_gateway_provider_requests_total Finished provider calls by outcome\n# TYPE ai_gateway_provider_requests_total counter\n")
	for _, h := range health {
		fmt.Fprintf(w, "ai_gateway_provider_requests_total{provider=%q,outcome=\"success\"} %d\n", h.Provider, h.TotalSuccesses)
		fmt.Fprintf(w, "ai_gateway_provider_requests_total{provider=%q,outcome=\"failure\"} %d\n", h.Provider, h.TotalFailures)
		fmt.Fprintf(w, "ai_gateway_provider_requests_total{provider=%q,outcome=\"rejected\"} %d\n", h.Provider, h.TotalRejections)
	}

	fmt.Fprint(w, "# HELP ai_gateway_provider_tokens_total Tokens spent per provider\n# TYPE ai_gateway_provider_tokens_total counter\n")
	for _, h := range health {
		fmt.Fprintf(w, "ai_gateway_provider_tokens_total{provider=%q,direction=\"input\"} %d\n", h.Provider, h.InputTokens)
		fmt.Fprintf(w, "ai_gateway_provider_tokens_total{provider=%q,direction=\"output\"} %d\n", h.Provider, h.OutputTokens)
	}

	fmt.Fprint(w, "# HELP ai_gateway_provider_circuit_open Whether calls to the provider are paused\n# TYPE ai_gateway_provider_circuit_open gauge\n")
	for _, h := range health {
		open := 0
		if h.CircuitState == string(providers.StateOpen) {
			open = 1
		}
		fmt.Fprintf(w, "ai_gateway_provider_circuit_open{provider=%q} %d\n", h.Provider, open)
	}

	fmt.Fprint(w, "# HELP ai_gateway_provider_duration_seconds Duration of successful provider calls\n# TYPE ai_gateway_provider_duration_seconds histogram\n")
	for _, h := range health {
		for i, bound := range providers.LatencyBucketsMs {
			fmt.Fprintf(w, "ai_gateway_provider_duration_seconds_bucket{provider=%q,le=\"%g\"} %d\n", h.Provider, float64(bound)/1000, h.LatencyBuckets[i])
		}
		fmt.Fprintf(w, "ai_gateway_provider_duration_seconds_bucket{provider=%q,le=\"+Inf\"} %d\n", h.Provider, h.TotalSuccesses)
		fmt.Fprintf(w, "ai_gateway_provider_duration_seconds_sum{provider=%q} %g\n", h.Provider, float64(h.LatencySumMs)/1000)
		fmt.Fprintf(w, "ai_gateway_provider_duration_seconds_count{provider=%q} %d\n", h.Provider, h.TotalSuccesses)
	}
}
