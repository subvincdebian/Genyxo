package compress

import (
	"encoding/json"
	"fmt"
	"math"
	"regexp"
	"sort"
	"strings"
	"sync/atomic"

	"github.com/genyxo/ai-gateway/internal/providers"
	"github.com/genyxo/ai-gateway/internal/tokens"
)

// Mode controls how aggressively the compressor trims older turns and tool outputs.
type Mode string

const (
	ModeOff        Mode = "off"
	ModeBalanced   Mode = "balanced"
	ModeAggressive Mode = "aggressive"
)

// Config configures fine-grained prompt and context compression.
type Config struct {
	Enabled             bool
	Mode                Mode
	TriggerTokens       int64   // Compress thread when estimated input tokens exceed this value
	TargetRatio         float64 // Target fraction of original tokens to keep (e.g. 0.55 = 45% savings)
	PreserveRecentTurns int     // Number of most recent messages kept verbatim
	ToolOutputMaxChars  int     // Threshold above which tool outputs are compacted
}

// DefaultConfig returns production defaults targeting 30-50% context window savings.
func DefaultConfig() Config {
	return Config{
		Enabled:             true,
		Mode:                ModeBalanced,
		TriggerTokens:       4000,
		TargetRatio:         0.55,
		PreserveRecentTurns: 4,
		ToolOutputMaxChars:  1800,
	}
}

// Result describes the outcome of compressing a single request.
type Result struct {
	Request               providers.Request
	OriginalTokens        int64
	CompressedTokens      int64
	TokensSaved           int64
	CompressionRatio      float64 // CompressedTokens / OriginalTokens (1.0 = no change)
	MessagesCompressed    int
	ToolOutputsCompressed int
}

// Stats holds lock-free aggregate compression telemetry for Prometheus /metrics.
type Stats struct {
	RequestsTotal         int64
	RequestsCompressed    int64
	OriginalTokensTotal   int64
	CompressedTokensTotal int64
	TokensSavedTotal      int64
	ToolOutputsCompressed int64
}

// Compressor performs deterministic, sub-millisecond fine-grained compression of
// long conversation threads and verbose tool outputs without requiring an LLM call.
type Compressor struct {
	cfg Config

	requestsTotal         atomic.Int64
	requestsCompressed    atomic.Int64
	originalTokensTotal   atomic.Int64
	compressedTokensTotal atomic.Int64
	tokensSavedTotal      atomic.Int64
	toolOutputsCompressed atomic.Int64
}

func New(cfg Config) *Compressor {
	if cfg.Mode == "" {
		cfg.Mode = ModeBalanced
	}
	if cfg.TriggerTokens <= 0 {
		cfg.TriggerTokens = 4000
	}
	if cfg.TargetRatio <= 0 || cfg.TargetRatio >= 1 {
		cfg.TargetRatio = 0.55
	}
	if cfg.PreserveRecentTurns <= 0 {
		cfg.PreserveRecentTurns = 4
	}
	if cfg.ToolOutputMaxChars <= 0 {
		cfg.ToolOutputMaxChars = 1800
	}
	return &Compressor{cfg: cfg}
}

// Stats returns a point-in-time snapshot of compression metrics.
func (c *Compressor) Stats() Stats {
	if c == nil {
		return Stats{}
	}
	return Stats{
		RequestsTotal:         c.requestsTotal.Load(),
		RequestsCompressed:    c.requestsCompressed.Load(),
		OriginalTokensTotal:   c.originalTokensTotal.Load(),
		CompressedTokensTotal: c.compressedTokensTotal.Load(),
		TokensSavedTotal:      c.tokensSavedTotal.Load(),
		ToolOutputsCompressed: c.toolOutputsCompressed.Load(),
	}
}

// Compress applies multi-pass fine-grained compression to req.
func (c *Compressor) Compress(req providers.Request) Result {
	origTokens := estimateRequestTokens(req)
	res := Result{
		Request:          req,
		OriginalTokens:   origTokens,
		CompressedTokens: origTokens,
		CompressionRatio: 1.0,
	}
	if c == nil || !c.cfg.Enabled || req.SkipCompression {
		return res
	}
	mode := c.cfg.Mode
	if req.CompressionMode != "" {
		mode = Mode(strings.ToLower(strings.TrimSpace(req.CompressionMode)))
	}
	if mode == ModeOff {
		return res
	}

	c.requestsTotal.Add(1)
	c.originalTokensTotal.Add(origTokens)

	// Adjust aggressiveness by mode.
	targetRatio := c.cfg.TargetRatio
	toolMaxChars := c.cfg.ToolOutputMaxChars
	preserveRecent := c.cfg.PreserveRecentTurns
	if mode == ModeAggressive {
		targetRatio = math.Min(targetRatio, 0.45)
		toolMaxChars = int(float64(toolMaxChars) * 0.65)
		if preserveRecent > 2 {
			preserveRecent = 2
		}
	}

	msgs := make([]providers.Message, len(req.Messages))
	copy(msgs, req.Messages)

	lastIdx := len(msgs) - 1
	recentStart := len(msgs) - preserveRecent
	if recentStart < 0 {
		recentStart = 0
	}

	// Pass 1: Compact verbose tool outputs (and tool-like payloads in older turns).
	for i := range msgs {
		m := &msgs[i]
		isTool := strings.EqualFold(m.Role, "tool") || strings.EqualFold(m.Role, "function")
		if isTool && len(m.Content) > toolMaxChars {
			// Even for recent tool outputs, compact if > 2x threshold; for older ones, always compact above threshold.
			limit := toolMaxChars
			if i == lastIdx {
				limit = toolMaxChars * 2
			}
			if len(m.Content) > limit {
				compacted := compactToolOutput(m.Content, limit)
				if len(compacted) < len(m.Content) {
					m.Content = compacted
					res.ToolOutputsCompressed++
					res.MessagesCompressed++
				}
			}
		}
	}

	// Pass 2: Normalize excessive whitespace in older messages (outside fenced code blocks).
	for i := 0; i < recentStart; i++ {
		if strings.EqualFold(msgs[i].Role, "system") {
			continue
		}
		norm := normalizeWhitespace(msgs[i].Content)
		if len(norm) < len(msgs[i].Content) {
			msgs[i].Content = norm
		}
	}

	req.Messages = msgs
	curTokens := estimateRequestTokens(req)

	// Pass 3: Extractive salience compression on older turns when thread exceeds trigger threshold.
	if curTokens > c.cfg.TriggerTokens && recentStart > 0 {
		targetTokens := int64(float64(origTokens) * targetRatio)
		if targetTokens < c.cfg.TriggerTokens/2 {
			targetTokens = c.cfg.TriggerTokens / 2
		}
		tokensToTrim := curTokens - targetTokens
		if tokensToTrim > 0 {
			// Compute total tokens in compressible older messages.
			var olderTokens int64
			for i := 0; i < recentStart; i++ {
				if strings.EqualFold(msgs[i].Role, "system") {
					continue
				}
				olderTokens += tokens.EstimateTextTokens(msgs[i].Content)
			}
			if olderTokens > 0 {
				keepFraction := 1.0 - float64(tokensToTrim)/float64(olderTokens)
				if keepFraction < 0.28 {
					keepFraction = 0.28
				}
				if keepFraction < 0.92 {
					for i := 0; i < recentStart; i++ {
						if strings.EqualFold(msgs[i].Role, "system") {
							continue
						}
						if len(msgs[i].Content) < 200 {
							continue
						}
						compressed := compressMessageExtractive(msgs[i].Content, keepFraction)
						if len(compressed) < len(msgs[i].Content) {
							msgs[i].Content = compressed
							res.MessagesCompressed++
						}
					}
				}
			}
		}
	}

	req.Messages = msgs
	finalTokens := estimateRequestTokens(req)
	saved := origTokens - finalTokens
	if saved < 0 {
		saved = 0
		finalTokens = origTokens
	}

	res.Request = req
	res.CompressedTokens = finalTokens
	res.TokensSaved = saved
	if origTokens > 0 {
		res.CompressionRatio = float64(finalTokens) / float64(origTokens)
	}

	c.compressedTokensTotal.Add(finalTokens)
	if saved > 0 {
		c.requestsCompressed.Add(1)
		c.tokensSavedTotal.Add(saved)
	}
	if res.ToolOutputsCompressed > 0 {
		c.toolOutputsCompressed.Add(int64(res.ToolOutputsCompressed))
	}
	return res
}

func estimateRequestTokens(req providers.Request) int64 {
	msgs := make([]struct{ Role, Content string }, len(req.Messages))
	for i, m := range req.Messages {
		msgs[i] = struct{ Role, Content string }{Role: m.Role, Content: m.Content}
	}
	return tokens.EstimateMessagesTokens(req.SystemPrompt, msgs)
}

// compactToolOutput structurally compacts JSON payloads or deduplicates/truncates verbose logs.
func compactToolOutput(raw string, maxChars int) string {
	trimmed := strings.TrimSpace(raw)
	if len(trimmed) <= maxChars {
		return raw
	}

	// Attempt structural JSON compaction first.
	if (strings.HasPrefix(trimmed, "{") && strings.HasSuffix(trimmed, "}")) ||
		(strings.HasPrefix(trimmed, "[") && strings.HasSuffix(trimmed, "]")) {
		var parsed any
		if err := json.Unmarshal([]byte(trimmed), &parsed); err == nil {
			compacted := compactJSONValue(parsed, 0)
			if b, err := json.Marshal(compacted); err == nil {
				out := string(b)
				if len(out) <= maxChars {
					return out
				}
				return headTailTruncate(out, maxChars, "json-tool-output")
			}
		}
	}

	// Plain-text / log / stack-trace compaction: deduplicate consecutive identical lines.
	lines := strings.Split(trimmed, "\n")
	if len(lines) > 12 {
		deduped := make([]string, 0, len(lines))
		repeatCount := 0
		for i, line := range lines {
			if i > 0 && line == lines[i-1] {
				repeatCount++
				continue
			}
			if repeatCount > 0 {
				deduped = append(deduped, fmt.Sprintf("[... repeated %d more times ...]", repeatCount))
				repeatCount = 0
			}
			deduped = append(deduped, line)
		}
		if repeatCount > 0 {
			deduped = append(deduped, fmt.Sprintf("[... repeated %d more times ...]", repeatCount))
		}
		joined := strings.Join(deduped, "\n")
		if len(joined) <= maxChars {
			return joined
		}
		// Keep head and tail lines for diagnostic context.
		return headTailLines(deduped, maxChars)
	}

	return headTailTruncate(trimmed, maxChars, "tool-output")
}

func compactJSONValue(v any, depth int) any {
	if depth > 5 {
		return "[nested]"
	}
	switch val := v.(type) {
	case string:
		if len(val) > 240 {
			return val[:180] + fmt.Sprintf("...[%d chars omitted]", len(val)-180)
		}
		return val
	case []any:
		const maxItems = 6
		if len(val) <= maxItems {
			out := make([]any, len(val))
			for i, item := range val {
				out[i] = compactJSONValue(item, depth+1)
			}
			return out
		}
		out := make([]any, 0, maxItems+1)
		for i := 0; i < 4; i++ {
			out = append(out, compactJSONValue(val[i], depth+1))
		}
		out = append(out, fmt.Sprintf("...[%d items omitted]...", len(val)-6))
		for i := len(val) - 2; i < len(val); i++ {
			out = append(out, compactJSONValue(val[i], depth+1))
		}
		return out
	case map[string]any:
		out := make(map[string]any, len(val))
		for k, item := range val {
			out[k] = compactJSONValue(item, depth+1)
		}
		return out
	default:
		return v
	}
}

func headTailLines(lines []string, maxChars int) string {
	headBudget := int(float64(maxChars) * 0.55)
	tailBudget := int(float64(maxChars) * 0.35)

	var head []string
	headLen := 0
	headIdx := 0
	for i, l := range lines {
		if headLen+len(l)+1 > headBudget {
			break
		}
		head = append(head, l)
		headLen += len(l) + 1
		headIdx = i + 1
	}

	var tail []string
	tailLen := 0
	tailIdx := len(lines)
	for i := len(lines) - 1; i >= headIdx; i-- {
		if tailLen+len(lines[i])+1 > tailBudget {
			break
		}
		tail = append([]string{lines[i]}, tail...)
		tailLen += len(lines[i]) + 1
		tailIdx = i
	}

	omitted := tailIdx - headIdx
	if omitted <= 0 {
		return strings.Join(lines, "\n")
	}
	marker := fmt.Sprintf("[... %d lines compressed by ai-gateway ...]", omitted)
	parts := make([]string, 0, len(head)+len(tail)+1)
	parts = append(parts, head...)
	parts = append(parts, marker)
	parts = append(parts, tail...)
	return strings.Join(parts, "\n")
}

func headTailTruncate(s string, maxChars int, label string) string {
	if len(s) <= maxChars {
		return s
	}
	head := int(float64(maxChars) * 0.6)
	tail := maxChars - head - 48
	if tail < 0 {
		tail = 0
	}
	omitted := len(s) - head - tail
	if omitted <= 0 {
		return s
	}
	return s[:head] + fmt.Sprintf("\n[... %d chars compressed (%s) ...]\n", omitted, label) + s[len(s)-tail:]
}

var multiBlankRe = regexp.MustCompile(`\n{3,}`)

func normalizeWhitespace(s string) string {
	if strings.Contains(s, "```") {
		return s
	}
	return multiBlankRe.ReplaceAllString(strings.TrimSpace(s), "\n\n")
}

type scoredSegment struct {
	index int
	text  string
	score float64
}

var (
	salientTokenRe = regexp.MustCompile(`\b(error|failed|fix|decision|config|api|sql|http|token|key|id|url|path|must|should|return|select|create|update|delete|\d+)\b`)
)

// compressMessageExtractive retains the highest-salience segments of an older message
// in their original order to hit keepFraction of its character length.
func compressMessageExtractive(content string, keepFraction float64) string {
	targetChars := int(float64(len(content)) * keepFraction)
	if targetChars < 120 {
		targetChars = 120
	}
	if len(content) <= targetChars {
		return content
	}

	// Split into paragraphs/sentences while keeping fenced code blocks atomic.
	rawSegments := splitPreservingCode(content)
	if len(rawSegments) <= 2 {
		return headTailTruncate(content, targetChars, "message")
	}

	scored := make([]scoredSegment, len(rawSegments))
	for i, seg := range rawSegments {
		score := scoreSegment(seg, i, len(rawSegments))
		scored[i] = scoredSegment{index: i, text: seg, score: score}
	}

	// Sort by descending salience score.
	byScore := make([]scoredSegment, len(scored))
	copy(byScore, scored)
	sort.SliceStable(byScore, func(i, j int) bool {
		return byScore[i].score > byScore[j].score
	})

	selected := make(map[int]bool)
	usedChars := 0
	for _, seg := range byScore {
		if usedChars+len(seg.text) > targetChars && len(selected) > 0 {
			continue
		}
		selected[seg.index] = true
		usedChars += len(seg.text) + 2
		if usedChars >= targetChars {
			break
		}
	}

	var b strings.Builder
	omittedRun := 0
	for i, seg := range rawSegments {
		if selected[i] {
			if omittedRun > 0 {
				b.WriteString(" [...] ")
				omittedRun = 0
			} else if b.Len() > 0 {
				b.WriteString("\n")
			}
			b.WriteString(seg)
		} else {
			omittedRun++
		}
	}
	if omittedRun > 0 {
		b.WriteString(" [...]")
	}
	return strings.TrimSpace(b.String())
}

func splitPreservingCode(content string) []string {
	var segments []string
	parts := strings.Split(content, "```")
	for i, part := range parts {
		if i%2 == 1 {
			// Inside fenced code block: compact if huge, keep as one segment.
			block := "```" + part + "```"
			if len(block) > 400 {
				block = headTailTruncate(block, 360, "code-block")
			}
			segments = append(segments, block)
			continue
		}
		trimmed := strings.TrimSpace(part)
		if trimmed == "" {
			continue
		}
		for _, p := range strings.Split(trimmed, "\n") {
			p = strings.TrimSpace(p)
			if p != "" {
				segments = append(segments, p)
			}
		}
	}
	return segments
}

func scoreSegment(seg string, idx, total int) float64 {
	score := 1.0
	if idx == 0 {
		score += 2.5 // Opening context / question
	}
	if idx == total-1 {
		score += 2.0 // Concluding decision / answer
	}
	if strings.Contains(seg, "?") {
		score += 1.5
	}
	if strings.HasPrefix(seg, "```") || strings.Contains(seg, "`") {
		score += 1.2
	}
	matches := salientTokenRe.FindAllString(strings.ToLower(seg), -1)
	score += math.Min(float64(len(matches))*0.4, 3.0)
	// Slight penalty for very long verbose prose segments.
	if len(seg) > 300 {
		score *= 0.85
	}
	return score
}
