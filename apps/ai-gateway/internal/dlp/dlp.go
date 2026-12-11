package dlp

import (
	"errors"
	"fmt"
	"regexp"
	"strings"
	"sync/atomic"

	"github.com/genyxo/ai-gateway/internal/providers"
)

// Mode controls how the DLP filter reacts to detected PII/secrets.
type Mode string

const (
	ModeOff   Mode = "off"
	ModeAudit Mode = "audit"
	ModeMask  Mode = "mask"
	ModeBlock Mode = "block"
)

// ErrBlocked is returned when DLP mode is "block" and sensitive data is detected.
var ErrBlocked = errors.New("request blocked by DLP policy")

// BlockedError carries the list of detected finding categories.
type BlockedError struct {
	Findings []Finding
}

func (e *BlockedError) Error() string {
	cats := make([]string, 0, len(e.Findings))
	seen := make(map[string]struct{})
	for _, f := range e.Findings {
		if _, ok := seen[f.Category]; !ok {
			seen[f.Category] = struct{}{}
			cats = append(cats, f.Category)
		}
	}
	return fmt.Sprintf("request blocked by DLP policy: detected %s", strings.Join(cats, ", "))
}

func (e *BlockedError) Unwrap() error { return ErrBlocked }

// Finding represents a single detected PII or secret occurrence.
type Finding struct {
	Category    string `json:"category"`
	Placeholder string `json:"placeholder"`
	Location    string `json:"location"`
}

// Result contains the sanitized request and any findings/redactions.
type Result struct {
	Request  providers.Request
	Findings []Finding
	Modified bool
}

// Stats exposes Prometheus-ready DLP metrics.
type Stats struct {
	ScannedRequests int64
	RedactionsTotal int64
	BlockedRequests int64
}

type rule struct {
	category string
	re       *regexp.Regexp
	validate func(match string) bool
}

var defaultRules = []rule{
	// Secrets & credentials (checked first so they take precedence over generic patterns)
	{
		category: "PRIVATE_KEY",
		re:       regexp.MustCompile(`-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----`),
	},
	{
		category: "AWS_ACCESS_KEY",
		re:       regexp.MustCompile(`\b(?:AKIA|ASIA)[0-9A-Z]{16}\b`),
	},
	{
		category: "GITHUB_TOKEN",
		re:       regexp.MustCompile(`\b(?:ghp_[A-Za-z0-9]{36}|github_pat_[A-Za-z0-9_]{22,82}|gho_[A-Za-z0-9]{36})\b`),
	},
	{
		category: "API_SECRET_KEY",
		re:       regexp.MustCompile(`\b(?:sk-ant-[A-Za-z0-9\-_]{20,}|sk-(?:proj-)?[A-Za-z0-9\-_]{20,}|sk_live_[A-Za-z0-9]{16,}|xox[baprs]-[A-Za-z0-9\-]{10,}|AIza[0-9A-Za-z\-_]{35})\b`),
	},
	{
		category: "JWT_TOKEN",
		re:       regexp.MustCompile(`\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b`),
	},
	{
		category: "LABELED_SECRET",
		re:       regexp.MustCompile(`(?i)\b(?:api[_-]?key|secret[_-]?key|access[_-]?token|password|passwd|db_password)\s*[:=]\s*["']?([^\s"';,]{8,})["']?`),
	},
	// PII
	{
		category: "EMAIL",
		re:       regexp.MustCompile(`\b[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}\b`),
	},
	{
		category: "SSN",
		re:       regexp.MustCompile(`\b\d{3}-\d{2}-\d{4}\b`),
	},
	{
		category: "CREDIT_CARD",
		re:       regexp.MustCompile(`\b(?:\d[ -]*?){13,19}\b`),
		validate: isValidLuhn,
	},
	{
		category: "IBAN",
		re:       regexp.MustCompile(`\b[A-Z]{2}\d{2}[A-Z0-9]{11,30}\b`),
	},
	{
		category: "PHONE",
		re:       regexp.MustCompile(`(?:\+\d{1,3}[-.\s]?)?\(?\d{3}\)?[-.\s]\d{3}[-.\s]\d{4}\b`),
	},
}

// Filter inspects and masks/blocks PII and secrets in outbound LLM requests.
type Filter struct {
	mode  Mode
	rules []rule

	scanned    atomic.Int64
	redactions atomic.Int64
	blocked    atomic.Int64
}

func NewFilter(mode Mode) *Filter {
	switch mode {
	case ModeOff, ModeAudit, ModeMask, ModeBlock:
	default:
		mode = ModeMask
	}
	return &Filter{
		mode:  mode,
		rules: defaultRules,
	}
}

func (f *Filter) Mode() Mode {
	if f == nil {
		return ModeOff
	}
	return f.mode
}

// Inspect scans SystemPrompt and all Messages. In ModeMask it returns a cloned Request
// with redacted text; in ModeBlock it returns *BlockedError on any finding.
func (f *Filter) Inspect(req providers.Request) (Result, error) {
	if f == nil || f.mode == ModeOff {
		return Result{Request: req}, nil
	}
	f.scanned.Add(1)

	out := req
	out.Messages = make([]providers.Message, len(req.Messages))
	copy(out.Messages, req.Messages)

	var findings []Finding
	counters := make(map[string]int)

	if out.SystemPrompt != "" {
		masked, fs := f.scanText(out.SystemPrompt, "system_prompt", counters)
		if len(fs) > 0 {
			findings = append(findings, fs...)
			if f.mode == ModeMask {
				out.SystemPrompt = masked
			}
		}
	}

	for i := range out.Messages {
		if out.Messages[i].Content == "" {
			continue
		}
		loc := fmt.Sprintf("messages[%d]", i)
		masked, fs := f.scanText(out.Messages[i].Content, loc, counters)
		if len(fs) > 0 {
			findings = append(findings, fs...)
			if f.mode == ModeMask {
				out.Messages[i].Content = masked
			}
		}
	}

	if len(findings) == 0 {
		return Result{Request: req}, nil
	}

	if f.mode == ModeBlock {
		f.blocked.Add(1)
		return Result{Request: req, Findings: findings}, &BlockedError{Findings: findings}
	}

	if f.mode == ModeMask {
		f.redactions.Add(int64(len(findings)))
		return Result{Request: out, Findings: findings, Modified: true}, nil
	}

	// ModeAudit: record findings without modifying request
	return Result{Request: req, Findings: findings, Modified: false}, nil
}

func (f *Filter) scanText(input, location string, counters map[string]int) (string, []Finding) {
	text := input
	var findings []Finding

	for _, r := range f.rules {
		text = r.re.ReplaceAllStringFunc(text, func(match string) string {
			if r.validate != nil && !r.validate(match) {
				return match
			}
			counters[r.category]++
			placeholder := fmt.Sprintf("[REDACTED_%s_%d]", r.category, counters[r.category])
			findings = append(findings, Finding{
				Category:    r.category,
				Placeholder: placeholder,
				Location:    location,
			})
			return placeholder
		})
	}
	return text, findings
}

// Stats returns a snapshot of DLP counters.
func (f *Filter) Stats() Stats {
	if f == nil {
		return Stats{}
	}
	return Stats{
		ScannedRequests: f.scanned.Load(),
		RedactionsTotal: f.redactions.Load(),
		BlockedRequests: f.blocked.Load(),
	}
}

// isValidLuhn validates a candidate credit card number using the Luhn checksum.
func isValidLuhn(s string) bool {
	var digits []int
	for _, r := range s {
		if r >= '0' && r <= '9' {
			digits = append(digits, int(r-'0'))
		}
	}
	if len(digits) < 13 || len(digits) > 19 {
		return false
	}
	sum := 0
	alt := false
	for i := len(digits) - 1; i >= 0; i-- {
		n := digits[i]
		if alt {
			n *= 2
			if n > 9 {
				n -= 9
			}
		}
		sum += n
		alt = !alt
	}
	return sum%10 == 0
}
