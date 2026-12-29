package connectrpc

import (
	"bytes"
	"context"
	"encoding/binary"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/genyxo/ai-gateway/internal/gateway"
	"github.com/genyxo/ai-gateway/internal/providers"
	"github.com/genyxo/ai-gateway/internal/ratelimit"
	"github.com/genyxo/ai-gateway/internal/streamstore"
)

// The actual handler, engine, router, store, and HTTP transport are exercised.
// This deterministic provider never sends a prompt outside this process.
type waitingProvider struct {
	started, cancelled chan struct{}
	release            chan struct{}
}

func (*waitingProvider) Name() string { return "openai" }
func (p *waitingProvider) Stream(ctx context.Context, _ providers.Request, _ func(providers.Chunk) error) (providers.Usage, string, error) {
	close(p.started)
	select {
	case <-ctx.Done():
		close(p.cancelled)
		return providers.Usage{}, "", ctx.Err()
	case <-p.release:
		return providers.Usage{}, "stop", nil
	}
}

func postStream(t *testing.T, url string, body map[string]any) *http.Response {
	t.Helper()
	msg, err := json.Marshal(body)
	if err != nil {
		t.Fatal(err)
	}
	frame := make([]byte, 5+len(msg))
	binary.BigEndian.PutUint32(frame[1:5], uint32(len(msg)))
	copy(frame[5:], msg)
	req, err := http.NewRequest(http.MethodPost, url+PathStreamChat, bytes.NewReader(frame))
	if err != nil {
		t.Fatal(err)
	}
	req.Header.Set("Content-Type", "application/connect+json")
	req.Header.Set("Authorization", "Bearer test-only")
	client := &http.Client{Timeout: 5 * time.Second}
	res, err := client.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	return res
}

func TestOwnedAndResumableStreamLifetimes(t *testing.T) {
	for _, owned := range []bool{true, false} {
		name := "resumable"
		if owned {
			name = "owned"
		}
		t.Run(name, func(t *testing.T) {
			p := &waitingProvider{make(chan struct{}), make(chan struct{}), make(chan struct{})}
			defer close(p.release)
			router := providers.NewRouter(time.Second, 3, time.Minute)
			router.Register(p)
			eng := gateway.NewEngine(router, streamstore.NewMemoryStore(time.Minute, 32), nil, ratelimit.Quota{}, ratelimit.Quota{})
			mux := http.NewServeMux()
			NewHandler(eng, "test-only").Register(mux)
			srv := httptest.NewServer(mux)
			defer srv.Close()

			for _, key := range []string{"stream_id", "last_event_id"} {
				res := postStream(t, srv.URL, map[string]any{"model": "example", "user_id": "7", "cancel_on_disconnect": true, key: "existing"})
				res.Body.Close()
				if res.StatusCode != 400 || eng.ActiveStreams() != 0 {
					t.Fatal("owned mode accepted existing stream")
				}
			}
			data := map[string]any{"model": "example", "user_id": "7"}
			if owned {
				data["cancel_on_disconnect"] = true
			}
			res := postStream(t, srv.URL, data)
			defer res.Body.Close()
			id := res.Header.Get("X-Stream-Id")
			if res.StatusCode != 200 || id == "" {
				t.Fatal("stream not started")
			}
			select {
			case <-p.started:
			case <-time.After(2 * time.Second):
				t.Fatal("no provider dispatch")
			}
			var hdr [5]byte
			if _, err := io.ReadFull(res.Body, hdr[:]); err != nil {
				t.Fatal(err)
			}
			if err := res.Body.Close(); err != nil {
				t.Fatal(err)
			}
			if !owned {
				// Go must keep the resumable producer alive after an observer disconnects.
				select {
				case <-p.cancelled:
					t.Fatal("observer stopped producer")
				case <-time.After(75 * time.Millisecond):
				}
				if !eng.Cancel(context.Background(), id) {
					t.Fatal("expected detached producer")
				}
			}
			select {
			case <-p.cancelled:
			case <-time.After(2 * time.Second):
				t.Fatal("generation was not cancelled")
			}
		})
	}
}
