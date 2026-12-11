package main

import (
	"context"
	"encoding/json"
	"flag"
	"fmt"
	"log"
	"net/http"
	"os"
	"os/signal"
	"strings"
	"sync"
	"syscall"
	"time"

	"github.com/genyxo/synthetics/internal/probes"
	"github.com/genyxo/synthetics/internal/status"
)

type metricsStore struct {
	mu       sync.RWMutex
	results  map[string]probes.Result
	snapshot *status.Snapshot
	filePath string
}

func (m *metricsStore) updateBatch(region string, core []probes.Result, models []probes.Result) {
	m.mu.Lock()
	defer m.mu.Unlock()
	for _, res := range core {
		m.results[res.Check] = res
	}
	if m.snapshot != nil {
		m.snapshot.Record(time.Now().UTC(), region, core, models)
		if m.filePath != "" {
			if err := status.Save(m.filePath, m.snapshot); err != nil {
				log.Printf("[WARN] failed to save status file %s: %v", m.filePath, err)
			}
		}
	}
}

func (m *metricsStore) writeStatusJSON(w http.ResponseWriter) {
	m.mu.RLock()
	defer m.mu.RUnlock()
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Access-Control-Allow-Origin", "*")
	w.Header().Set("Cache-Control", "public, max-age=30")
	if m.snapshot == nil {
		w.WriteHeader(http.StatusServiceUnavailable)
		_, _ = w.Write([]byte(`{"error":"status not initialized"}`))
		return
	}
	_ = json.NewEncoder(w).Encode(m.snapshot)
}

func (m *metricsStore) writePrometheus(w http.ResponseWriter) {
	m.mu.RLock()
	defer m.mu.RUnlock()

	w.Header().Set("Content-Type", "text/plain; version=0.0.4")
	fmt.Fprintln(w, "# HELP genyxo_synthetic_probe_success 1 if synthetic probe succeeded, 0 otherwise")
	fmt.Fprintln(w, "# TYPE genyxo_synthetic_probe_success gauge")
	for _, r := range m.results {
		val := 0
		if r.Success {
			val = 1
		}
		fmt.Fprintf(w, "genyxo_synthetic_probe_success{region=%q,check=%q} %d\n", r.Region, r.Check, val)
	}

	fmt.Fprintln(w, "# HELP genyxo_synthetic_probe_duration_ms Synthetic probe duration in milliseconds")
	fmt.Fprintln(w, "# TYPE genyxo_synthetic_probe_duration_ms gauge")
	for _, r := range m.results {
		fmt.Fprintf(w, "genyxo_synthetic_probe_duration_ms{region=%q,check=%q} %.2f\n", r.Region, r.Check, r.DurationMs)
	}

	fmt.Fprintln(w, "# HELP genyxo_synthetic_ttft_ms Synthetic SSE time-to-first-token in milliseconds")
	fmt.Fprintln(w, "# TYPE genyxo_synthetic_ttft_ms gauge")
	if sse, ok := m.results["messages_sse"]; ok {
		fmt.Fprintf(w, "genyxo_synthetic_ttft_ms{region=%q} %.2f\n", sse.Region, sse.TTFTMs)
	}
}

func envOr(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}

func parseModels(raw, fallback string) []string {
	if strings.TrimSpace(raw) == "" {
		return []string{fallback}
	}
	parts := strings.Split(raw, ",")
	var out []string
	for _, p := range parts {
		if m := strings.TrimSpace(p); m != "" {
			out = append(out, m)
		}
	}
	if len(out) == 0 {
		return []string{fallback}
	}
	return out
}

func main() {
	once := flag.Bool("once", false, "Run all synthetic probes once, update status file, and exit")
	statusFile := flag.String("status-file", envOr("STATUS_FILE", ""), "Path to 90-day rolling status.json file")
	flag.Parse()

	defaultModel := envOr("SYNTHETIC_MODEL", "gpt-4o-mini")
	models := parseModels(os.Getenv("SYNTHETIC_MODELS"), defaultModel)

	cfg := probes.Config{
		Region:          envOr("SYNTHETIC_REGION", "eu-central-1"),
		GatewayBaseURL:  envOr("GATEWAY_BASE_URL", "http://ai-gateway:8080"),
		BackendBaseURL:  envOr("BACKEND_BASE_URL", "http://backend:3000"),
		SyntheticAPIKey: os.Getenv("SYNTHETIC_API_KEY"),
		Model:           defaultModel,
	}

	var snap *status.Snapshot
	if *statusFile != "" {
		loaded, err := status.Load(*statusFile)
		if err != nil {
			log.Printf("[WARN] could not load %s (%v); initializing fresh snapshot", *statusFile, err)
			loaded = &status.Snapshot{SchemaVersion: 1, SLA: status.SLASummary{TargetPercent: 99.95}}
		}
		snap = loaded
	} else {
		snap = &status.Snapshot{SchemaVersion: 1, SLA: status.SLASummary{TargetPercent: 99.95}}
	}

	store := &metricsStore{
		results:  make(map[string]probes.Result),
		snapshot: snap,
		filePath: *statusFile,
	}

	runAll := func(ctx context.Context) {
		runners := []func(context.Context, probes.Config) probes.Result{
			probes.RunMessagesSync,
			probes.RunMessagesSSE,
			probes.RunOAuthHealth,
			probes.RunBillingHealth,
		}
		coreResults := make([]probes.Result, len(runners))
		modelResults := make([]probes.Result, len(models))

		var wg sync.WaitGroup
		for i, fn := range runners {
			wg.Add(1)
			go func(idx int, run func(context.Context, probes.Config) probes.Result) {
				defer wg.Done()
				res := run(ctx, cfg)
				coreResults[idx] = res
				if !res.Success {
					log.Printf("[ALERT] region=%s check=%s err=%s duration_ms=%.0f", res.Region, res.Check, res.Error, res.DurationMs)
				}
			}(i, fn)
		}

		for i, modelName := range models {
			wg.Add(1)
			go func(idx int, m string) {
				defer wg.Done()
				mCfg := cfg
				mCfg.Model = m
				res := probes.RunMessagesSSE(ctx, mCfg)
				res.Model = m
				modelResults[idx] = res
				if !res.Success {
					log.Printf("[ALERT] region=%s model=%s err=%s duration_ms=%.0f", res.Region, m, res.Error, res.DurationMs)
				}
			}(i, modelName)
		}
		wg.Wait()

		store.updateBatch(cfg.Region, coreResults, modelResults)
	}

	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()

	if *once {
		runAll(ctx)
		log.Printf("genyxo-synthetics completed single run (region=%s, models=%d, status_file=%s)", cfg.Region, len(models), *statusFile)
		return
	}

	go func() {
		runAll(ctx)
		ticker := time.NewTicker(60 * time.Second)
		defer ticker.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
				runAll(ctx)
			}
		}
	}()

	mux := http.NewServeMux()
	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte(`{"status":"ok"}`))
	})
	mux.HandleFunc("GET /metrics", func(w http.ResponseWriter, _ *http.Request) {
		store.writePrometheus(w)
	})
	mux.HandleFunc("GET /status.json", func(w http.ResponseWriter, _ *http.Request) {
		store.writeStatusJSON(w)
	})

	addr := envOr("LISTEN_ADDR", ":9095")
	srv := &http.Server{Addr: addr, Handler: mux, ReadHeaderTimeout: 5 * time.Second}
	go func() {
		<-ctx.Done()
		shutdownCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		_ = srv.Shutdown(shutdownCtx)
	}()

	log.Printf("genyxo-synthetics listening on %s (region=%s)", addr, cfg.Region)
	if err := srv.ListenAndServe(); err != nil && err != http.ErrServerClosed {
		log.Fatal(err)
	}
}
