package status

import (
	"encoding/json"
	"math"
	"os"
	"path/filepath"
	"sort"
	"time"

	"github.com/genyxo/synthetics/internal/probes"
)

const MaxHistoryDays = 90
const MaxRecentIncidents = 25

// Snapshot is the public JSON contract consumed by status.genyxo.com.
type Snapshot struct {
	SchemaVersion int              `json:"schemaVersion"`
	GeneratedAt   string           `json:"generatedAt"`
	Region        string           `json:"region"`
	OverallStatus string           `json:"overallStatus"` // unknown | operational | degraded | outage
	SLA           SLASummary       `json:"sla"`
	Components    []ComponentState `json:"components"`
	Models        []ModelLatency   `json:"models"`
	Incidents     []Incident       `json:"incidents"`
}

type SLASummary struct {
	TargetPercent    float64  `json:"targetPercent"`
	Uptime24hPercent *float64 `json:"uptime24hPercent"`
	Uptime30dPercent *float64 `json:"uptime30dPercent"`
	Uptime90dPercent *float64 `json:"uptime90dPercent"`
	TotalChecks90d   int      `json:"totalChecks90d"`
}

type ComponentState struct {
	ID            string      `json:"id"`
	Name          string      `json:"name"`
	Group         string      `json:"group"`
	Status        string      `json:"status"` // operational | degraded | outage
	Uptime90d     *float64    `json:"uptime90d"`
	LastLatencyMs float64     `json:"lastLatencyMs"`
	LastTTFTMs    float64     `json:"lastTtftMs,omitempty"`
	LastError     string      `json:"lastError,omitempty"`
	History       []DayBucket `json:"history"` // oldest -> newest, up to 90 days
}

type DayBucket struct {
	Date         string  `json:"date"` // YYYY-MM-DD (UTC)
	Total        int     `json:"total"`
	Success      int     `json:"success"`
	Uptime       float64 `json:"uptime"`
	AvgLatencyMs float64 `json:"avgLatencyMs"`
	MaxLatencyMs float64 `json:"maxLatencyMs"`
}

type ModelLatency struct {
	Model          string    `json:"model"`
	Status         string    `json:"status"` // operational | degraded | outage
	LastDurationMs float64   `json:"lastDurationMs"`
	LastTTFTMs     float64   `json:"lastTtftMs"`
	P50Ms          float64   `json:"p50Ms"`
	P95Ms          float64   `json:"p95Ms"`
	Samples        []float64 `json:"samples,omitempty"` // rolling window (max 96 samples)
	LastError      string    `json:"lastError,omitempty"`
	UpdatedAt      string    `json:"updatedAt"`
}

type Incident struct {
	ID          string `json:"id"`
	ComponentID string `json:"componentId"`
	Title       string `json:"title"`
	Severity    string `json:"severity"` // minor | major
	Status      string `json:"status"`   // investigating | resolved
	StartedAt   string `json:"startedAt"`
	ResolvedAt  string `json:"resolvedAt,omitempty"`
	Details     string `json:"details"`
}

type componentMeta struct {
	Name  string
	Group string
}

var knownComponents = map[string]componentMeta{
	"messages_sync":  {Name: "AI Gateway, Sync API (/v1/messages)", Group: "Core AI Inference"},
	"messages_sse":   {Name: "AI Gateway, SSE Streaming", Group: "Core AI Inference"},
	"oauth_login":    {Name: "Authentication & OAuth/OIDC", Group: "Platform Services"},
	"billing_health": {Name: "Billing & Entitlements API", Group: "Platform Services"},
}

// Load reads an existing Snapshot from disk, or initializes an empty one if missing.
func Load(path string) (*Snapshot, error) {
	data, err := os.ReadFile(path)
	if err != nil {
		if os.IsNotExist(err) {
			return &Snapshot{
				SchemaVersion: 1,
				OverallStatus: "unknown",
				SLA:           SLASummary{TargetPercent: 99.95},
				Components:    []ComponentState{},
				Models:        []ModelLatency{},
				Incidents:     []Incident{},
			}, nil
		}
		return nil, err
	}

	var snap Snapshot
	if err := json.Unmarshal(data, &snap); err != nil {
		return nil, err
	}
	if snap.SLA.TargetPercent == 0 {
		snap.SLA.TargetPercent = 99.95
	}
	return &snap, nil
}

// Save writes the Snapshot atomically to disk.
func Save(path string, snap *Snapshot) error {
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return err
	}
	data, err := json.MarshalIndent(snap, "", "  ")
	if err != nil {
		return err
	}
	tmp := path + ".tmp"
	if err := os.WriteFile(tmp, data, 0o644); err != nil {
		return err
	}
	return os.Rename(tmp, path)
}

// Record merges a batch of core probe results and per-model probe results into the 90-day snapshot.
func (s *Snapshot) Record(now time.Time, region string, coreResults []probes.Result, modelResults []probes.Result) {
	nowUTC := now.UTC()
	today := nowUTC.Format("2006-01-02")
	s.SchemaVersion = 1
	s.GeneratedAt = nowUTC.Format(time.RFC3339)
	if region != "" {
		s.Region = region
	}

	compMap := make(map[string]*ComponentState, len(s.Components))
	for i := range s.Components {
		compMap[s.Components[i].ID] = &s.Components[i]
	}

	for _, res := range coreResults {
		comp, ok := compMap[res.Check]
		if !ok {
			meta, known := knownComponents[res.Check]
			name, group := res.Check, "Platform Services"
			if known {
				name, group = meta.Name, meta.Group
			}
			s.Components = append(s.Components, ComponentState{
				ID:      res.Check,
				Name:    name,
				Group:   group,
				History: []DayBucket{},
			})
			comp = &s.Components[len(s.Components)-1]
			compMap[res.Check] = comp
		}

		comp.LastLatencyMs = round2(res.DurationMs)
		comp.LastTTFTMs = round2(res.TTFTMs)
		comp.LastError = res.Error
		if res.Success {
			if res.DurationMs > 3000 {
				comp.Status = "degraded"
			} else {
				comp.Status = "operational"
			}
		} else {
			comp.Status = "outage"
		}

		updateDayBucket(&comp.History, today, res.Success, res.DurationMs)
		comp.Uptime90d = computeUptime(comp.History, MaxHistoryDays)
		s.updateIncidents(nowUTC, comp.ID, comp.Name, res)
	}

	// Sort components deterministically by group then ID
	sort.Slice(s.Components, func(i, j int) bool {
		if s.Components[i].Group != s.Components[j].Group {
			return s.Components[i].Group < s.Components[j].Group
		}
		return s.Components[i].ID < s.Components[j].ID
	})

	// Update per-model latency metrics
	modelMap := make(map[string]*ModelLatency, len(s.Models))
	for i := range s.Models {
		modelMap[s.Models[i].Model] = &s.Models[i]
	}
	for _, res := range modelResults {
		modelName := res.Model
		if modelName == "" {
			continue
		}
		m, ok := modelMap[modelName]
		if !ok {
			s.Models = append(s.Models, ModelLatency{
				Model: modelName,
			})
			m = &s.Models[len(s.Models)-1]
			modelMap[modelName] = m
		}
		m.LastDurationMs = round2(res.DurationMs)
		m.LastTTFTMs = round2(res.TTFTMs)
		m.LastError = res.Error
		m.UpdatedAt = nowUTC.Format(time.RFC3339)
		if res.Success {
			if res.DurationMs > 4000 {
				m.Status = "degraded"
			} else {
				m.Status = "operational"
			}
			m.Samples = append(m.Samples, round2(res.DurationMs))
			if len(m.Samples) > 96 {
				m.Samples = m.Samples[len(m.Samples)-96:]
			}
			m.P50Ms = percentile(m.Samples, 50)
			m.P95Ms = percentile(m.Samples, 95)
		} else {
			m.Status = "outage"
		}
	}
	sort.Slice(s.Models, func(i, j int) bool {
		return s.Models[i].Model < s.Models[j].Model
	})

	// Overall status & aggregate SLA
	s.OverallStatus = "unknown"
	for _, c := range s.Components {
		if c.Status == "outage" {
			s.OverallStatus = "outage"
			break
		}
		if c.Status == "degraded" || (c.Status == "operational" && s.OverallStatus == "unknown") {
			s.OverallStatus = c.Status
		}
	}

	s.SLA = computeAggregateSLA(s.Components, s.SLA.TargetPercent)
}

func updateDayBucket(history *[]DayBucket, today string, success bool, durationMs float64) {
	h := *history
	if len(h) > 0 && h[len(h)-1].Date == today {
		b := &h[len(h)-1]
		prevTotal := float64(b.Total)
		b.Total++
		if success {
			b.Success++
		}
		b.AvgLatencyMs = round2((b.AvgLatencyMs*prevTotal + durationMs) / float64(b.Total))
		if durationMs > b.MaxLatencyMs {
			b.MaxLatencyMs = round2(durationMs)
		}
		b.Uptime = round3((float64(b.Success) / float64(b.Total)) * 100)
	} else {
		succ := 0
		uptime := 0.0
		if success {
			succ = 1
			uptime = 100.0
		}
		h = append(h, DayBucket{
			Date:         today,
			Total:        1,
			Success:      succ,
			Uptime:       uptime,
			AvgLatencyMs: round2(durationMs),
			MaxLatencyMs: round2(durationMs),
		})
	}
	if len(h) > MaxHistoryDays {
		h = h[len(h)-MaxHistoryDays:]
	}
	*history = h
}

func (s *Snapshot) updateIncidents(now time.Time, compID, compName string, res probes.Result) {
	openIdx := -1
	for i := range s.Incidents {
		if s.Incidents[i].ComponentID == compID && s.Incidents[i].Status != "resolved" {
			openIdx = i
			break
		}
	}
	if !res.Success {
		if openIdx == -1 {
			inc := Incident{
				ID:          compID + "-" + now.Format("20060102T150405Z"),
				ComponentID: compID,
				Title:       compName + " probe failure",
				Severity:    "major",
				Status:      "investigating",
				StartedAt:   now.Format(time.RFC3339),
				Details:     res.Error,
			}
			s.Incidents = append([]Incident{inc}, s.Incidents...)
			if len(s.Incidents) > MaxRecentIncidents {
				s.Incidents = s.Incidents[:MaxRecentIncidents]
			}
		} else {
			s.Incidents[openIdx].Details = res.Error
		}
	} else if openIdx != -1 {
		s.Incidents[openIdx].Status = "resolved"
		s.Incidents[openIdx].ResolvedAt = now.Format(time.RFC3339)
	}
}

func computeUptime(history []DayBucket, days int) *float64 {
	start := 0
	if len(history) > days {
		start = len(history) - days
	}
	total, succ := 0, 0
	for _, b := range history[start:] {
		total += b.Total
		succ += b.Success
	}
	if total == 0 {
		return nil
	}
	uptime := round3((float64(succ) / float64(total)) * 100)
	return &uptime
}

func computeAggregateSLA(components []ComponentState, target float64) SLASummary {
	if target == 0 {
		target = 99.95
	}
	totalChecks := 0
	for _, c := range components {
		for _, b := range c.History {
			totalChecks += b.Total
		}
	}
	return SLASummary{
		TargetPercent:    target,
		Uptime24hPercent: averageUptime(components, 1),
		Uptime30dPercent: averageUptime(components, 30),
		Uptime90dPercent: averageUptime(components, 90),
		TotalChecks90d:   totalChecks,
	}
}

func averageUptime(components []ComponentState, days int) *float64 {
	sum, measured := 0.0, 0
	for _, c := range components {
		if uptime := computeUptime(c.History, days); uptime != nil {
			sum += *uptime
			measured++
		}
	}
	if measured == 0 {
		return nil
	}
	average := round3(sum / float64(measured))
	return &average
}

func percentile(samples []float64, p float64) float64 {
	if len(samples) == 0 {
		return 0
	}
	cp := make([]float64, len(samples))
	copy(cp, samples)
	sort.Float64s(cp)
	idx := int(math.Ceil((p/100.0)*float64(len(cp)))) - 1
	if idx < 0 {
		idx = 0
	}
	if idx >= len(cp) {
		idx = len(cp) - 1
	}
	return round2(cp[idx])
}

func round2(v float64) float64 {
	return math.Round(v*100) / 100
}

func round3(v float64) float64 {
	return math.Round(v*1000) / 1000
}
