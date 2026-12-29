package status

import (
	"path/filepath"
	"testing"
	"time"

	"github.com/genyxo/synthetics/internal/probes"
)

func TestSnapshotRecordAndPersistence(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "status.json")

	snap, err := Load(path)
	if err != nil {
		t.Fatalf("Load fresh: %v", err)
	}

	day1 := time.Date(2026, 12, 10, 10, 0, 0, 0, time.UTC)
	snap.Record(day1, "eu-central-1", []probes.Result{
		{Check: "messages_sync", Region: "eu-central-1", Success: true, DurationMs: 420},
		{Check: "messages_sse", Region: "eu-central-1", Success: true, DurationMs: 650, TTFTMs: 180},
	}, []probes.Result{
		{Check: "messages_sse", Region: "eu-central-1", Model: "gpt-4o-mini", Success: true, DurationMs: 500, TTFTMs: 140},
		{Check: "messages_sse", Region: "eu-central-1", Model: "claude-3-5-sonnet", Success: true, DurationMs: 820, TTFTMs: 220},
	})

	if snap.OverallStatus != "operational" {
		t.Fatalf("expected operational, got %s", snap.OverallStatus)
	}
	if len(snap.Components) != 2 {
		t.Fatalf("expected 2 components, got %d", len(snap.Components))
	}
	if len(snap.Models) != 2 {
		t.Fatalf("expected 2 models, got %d", len(snap.Models))
	}

	// Simulate an outage and recovery to verify incident lifecycle
	day1Later := day1.Add(15 * time.Minute)
	snap.Record(day1Later, "eu-central-1", []probes.Result{
		{Check: "messages_sync", Region: "eu-central-1", Success: false, DurationMs: 15000, Error: "timeout"},
	}, nil)
	if snap.OverallStatus != "outage" {
		t.Fatalf("expected outage, got %s", snap.OverallStatus)
	}
	if len(snap.Incidents) != 1 || snap.Incidents[0].Status != "investigating" {
		t.Fatalf("expected 1 investigating incident, got %+v", snap.Incidents)
	}

	day1Recover := day1.Add(30 * time.Minute)
	snap.Record(day1Recover, "eu-central-1", []probes.Result{
		{Check: "messages_sync", Region: "eu-central-1", Success: true, DurationMs: 390},
	}, nil)
	if snap.Incidents[0].Status != "resolved" || snap.Incidents[0].ResolvedAt == "" {
		t.Fatalf("expected incident resolved, got %+v", snap.Incidents[0])
	}

	if err := Save(path, snap); err != nil {
		t.Fatalf("Save: %v", err)
	}
	reloaded, err := Load(path)
	if err != nil {
		t.Fatalf("Reload: %v", err)
	}
	if reloaded.SLA.TotalChecks90d != 4 {
		t.Fatalf("expected 4 total checks, got %d", reloaded.SLA.TotalChecks90d)
	}
}

func TestRolling90DayTrim(t *testing.T) {
	snap := &Snapshot{SchemaVersion: 1}
	start := time.Date(2026, 1, 1, 12, 0, 0, 0, time.UTC)
	for i := 0; i < 100; i++ {
		snap.Record(start.AddDate(0, 0, i), "eu-central-1", []probes.Result{
			{Check: "oauth_login", Region: "eu-central-1", Success: true, DurationMs: 50},
		}, nil)
	}
	if len(snap.Components[0].History) != MaxHistoryDays {
		t.Fatalf("expected %d days, got %d", MaxHistoryDays, len(snap.Components[0].History))
	}
}

func TestNoChecksMeansUnknown(t *testing.T) {
	snap := &Snapshot{
		SchemaVersion: 1,
		Components:    []ComponentState{{ID: "messages_sync", Status: "unknown", History: []DayBucket{}}},
	}
	now := time.Date(2026, 12, 28, 10, 0, 0, 0, time.UTC)
	snap.Record(now, "eu-central-1", nil, nil)
	if snap.OverallStatus != "unknown" {
		t.Fatalf("expected unknown without checks, got %s", snap.OverallStatus)
	}
	if snap.SLA.Uptime90dPercent != nil || snap.SLA.TotalChecks90d != 0 {
		t.Fatalf("expected no uptime without checks, got %+v", snap.SLA)
	}

	snap.Record(now, "eu-central-1", []probes.Result{
		{Check: "messages_sync", Region: "eu-central-1", Success: true, DurationMs: 420},
	}, nil)
	if snap.OverallStatus != "operational" {
		t.Fatalf("expected operational after a good check, got %s", snap.OverallStatus)
	}
	if snap.SLA.Uptime90dPercent == nil || *snap.SLA.Uptime90dPercent != 100 {
		t.Fatalf("expected 100 after one good check, got %+v", snap.SLA)
	}
}
