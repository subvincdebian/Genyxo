package probes

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"
)

type Config struct {
	Region          string
	GatewayBaseURL  string
	BackendBaseURL  string
	SyntheticAPIKey string
	OAuthTokenURL   string
	OAuthClientID   string
	OAuthSecret     string
	Model           string
	HTTPClient      *http.Client
}

type Result struct {
	Check      string
	Region     string
	Model      string
	Success    bool
	DurationMs float64
	TTFTMs     float64
	Error      string
}

func (c Config) client() *http.Client {
	if c.HTTPClient != nil {
		return c.HTTPClient
	}
	return &http.Client{Timeout: 15 * time.Second}
}

// RunMessagesSync verifies POST /v1/messages non-streaming contract & latency.
func RunMessagesSync(ctx context.Context, cfg Config) Result {
	start := time.Now()
	res := Result{Check: "messages_sync", Region: cfg.Region}
	model := cfg.Model
	if model == "" {
		model = "gpt-4o-mini"
	}
	res.Model = model

	payload, _ := json.Marshal(map[string]any{
		"model":      model,
		"max_tokens": 16,
		"stream":     false,
		"messages":   []map[string]string{{"role": "user", "content": "ping"}},
	})

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, strings.TrimRight(cfg.GatewayBaseURL, "/")+"/v1/messages", bytes.NewReader(payload))
	if err != nil {
		res.Error = err.Error()
		res.DurationMs = float64(time.Since(start).Milliseconds())
		return res
	}
	req.Header.Set("Authorization", "Bearer "+cfg.SyntheticAPIKey)
	req.Header.Set("Content-Type", "application/json")

	resp, err := cfg.client().Do(req)
	res.DurationMs = float64(time.Since(start).Milliseconds())
	if err != nil {
		res.Error = err.Error()
		return res
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		res.Error = fmt.Sprintf("unexpected status %d", resp.StatusCode)
		return res
	}

	var body struct {
		ID      string `json:"id"`
		Content []any  `json:"content"`
	}
	if err := json.NewDecoder(io.LimitReader(resp.Body, 1<<20)).Decode(&body); err != nil {
		res.Error = "invalid json: " + err.Error()
		return res
	}
	if body.ID == "" || len(body.Content) == 0 {
		res.Error = "empty message id or content"
		return res
	}
	res.Success = true
	return res
}

// RunMessagesSSE verifies POST /v1/messages SSE streaming, TTFT, and [DONE] termination.
func RunMessagesSSE(ctx context.Context, cfg Config) Result {
	start := time.Now()
	res := Result{Check: "messages_sse", Region: cfg.Region}
	model := cfg.Model
	if model == "" {
		model = "gpt-4o-mini"
	}
	res.Model = model

	payload, _ := json.Marshal(map[string]any{
		"model":      model,
		"max_tokens": 16,
		"stream":     true,
		"messages":   []map[string]string{{"role": "user", "content": "ping"}},
	})

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, strings.TrimRight(cfg.GatewayBaseURL, "/")+"/v1/messages", bytes.NewReader(payload))
	if err != nil {
		res.Error = err.Error()
		res.DurationMs = float64(time.Since(start).Milliseconds())
		return res
	}
	req.Header.Set("Authorization", "Bearer "+cfg.SyntheticAPIKey)
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", "text/event-stream")

	resp, err := cfg.client().Do(req)
	if err != nil {
		res.Error = err.Error()
		res.DurationMs = float64(time.Since(start).Milliseconds())
		return res
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		res.Error = fmt.Sprintf("unexpected status %d", resp.StatusCode)
		res.DurationMs = float64(time.Since(start).Milliseconds())
		return res
	}

	scanner := bufio.NewScanner(resp.Body)
	chunks := 0
	sawDone := false
	for scanner.Scan() {
		line := scanner.Text()
		if !strings.HasPrefix(line, "data:") {
			continue
		}
		data := strings.TrimSpace(strings.TrimPrefix(line, "data:"))
		if data == "[DONE]" {
			sawDone = true
			break
		}
		if chunks == 0 {
			res.TTFTMs = float64(time.Since(start).Milliseconds())
		}
		chunks++
	}
	res.DurationMs = float64(time.Since(start).Milliseconds())
	if err := scanner.Err(); err != nil {
		res.Error = err.Error()
		return res
	}
	if chunks == 0 || !sawDone {
		res.Error = fmt.Sprintf("incomplete stream: chunks=%d done=%v", chunks, sawDone)
		return res
	}
	res.Success = true
	return res
}

// RunOAuthHealth verifies the OAuth/OIDC discovery or auth health endpoint.
func RunOAuthHealth(ctx context.Context, cfg Config) Result {
	start := time.Now()
	res := Result{Check: "oauth_login", Region: cfg.Region}
	target := cfg.OAuthTokenURL
	if target == "" {
		target = strings.TrimRight(cfg.BackendBaseURL, "/") + "/api/v1/auth/health"
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodGet, target, nil)
	if err != nil {
		res.Error = err.Error()
		res.DurationMs = float64(time.Since(start).Milliseconds())
		return res
	}
	resp, err := cfg.client().Do(req)
	res.DurationMs = float64(time.Since(start).Milliseconds())
	if err != nil {
		res.Error = err.Error()
		return res
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		res.Error = fmt.Sprintf("unexpected status %d", resp.StatusCode)
		return res
	}
	res.Success = true
	return res
}

// RunBillingHealth verifies billing/entitlements read-only health for the synthetic tenant.
func RunBillingHealth(ctx context.Context, cfg Config) Result {
	start := time.Now()
	res := Result{Check: "billing_health", Region: cfg.Region}
	target := strings.TrimRight(cfg.BackendBaseURL, "/") + "/api/v1/billing/health"

	req, err := http.NewRequestWithContext(ctx, http.MethodGet, target, nil)
	if err != nil {
		res.Error = err.Error()
		res.DurationMs = float64(time.Since(start).Milliseconds())
		return res
	}
	if cfg.SyntheticAPIKey != "" {
		req.Header.Set("Authorization", "Bearer "+cfg.SyntheticAPIKey)
	}
	resp, err := cfg.client().Do(req)
	res.DurationMs = float64(time.Since(start).Milliseconds())
	if err != nil {
		res.Error = err.Error()
		return res
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		res.Error = fmt.Sprintf("unexpected status %d", resp.StatusCode)
		return res
	}
	res.Success = true
	return res
}
