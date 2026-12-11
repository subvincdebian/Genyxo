package probes

import (
	"context"
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestProbesEndToEnd(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/v1/messages":
			if r.Header.Get("Accept") == "text/event-stream" {
				w.Header().Set("Content-Type", "text/event-stream")
				fmt.Fprint(w, "data: {\"delta\":{\"text\":\"ok\"}}\n\ndata: [DONE]\n\n")
				return
			}
			w.Header().Set("Content-Type", "application/json")
			fmt.Fprint(w, `{"id":"msg_synth","content":[{"type":"text","text":"pong"}]}`)
		case "/api/v1/auth/health", "/api/v1/billing/health":
			w.WriteHeader(http.StatusOK)
			fmt.Fprint(w, `{"status":"ok"}`)
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer srv.Close()

	cfg := Config{
		Region:          "eu-central-1",
		GatewayBaseURL:  srv.URL,
		BackendBaseURL:  srv.URL,
		SyntheticAPIKey: "gx_synth_test",
		HTTPClient:      srv.Client(),
	}

	ctx := context.Background()
	for _, res := range []Result{
		RunMessagesSync(ctx, cfg),
		RunMessagesSSE(ctx, cfg),
		RunOAuthHealth(ctx, cfg),
		RunBillingHealth(ctx, cfg),
	} {
		if !res.Success {
			t.Fatalf("probe %s failed: %s", res.Check, res.Error)
		}
	}
}
