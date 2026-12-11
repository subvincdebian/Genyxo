package tokens

import (
	"crypto/sha256"
	"encoding/hex"
	"strings"
	"unicode/utf8"
)

// EstimateTextTokens provides a fast, deterministic BPE-like token count
// fallback when an upstream provider omits token usage on partial/aborted streams.
// Average English/code BPE ratio is ~3.7 bytes/token; CJK/emoji are ~1 token/rune.
func EstimateTextTokens(s string) int64 {
	if s == "" {
		return 0
	}
	var asciiChars, nonASCIIRunes int64
	for _, r := range s {
		if r < utf8.RuneSelf {
			asciiChars++
		} else {
			nonASCIIRunes++
		}
	}
	asciiTokens := (asciiChars + 3) / 4
	total := asciiTokens + nonASCIIRunes
	if total == 0 {
		return 1
	}
	return total
}

// EstimateMessagesTokens estimates input tokens including per-message framing overhead.
func EstimateMessagesTokens(systemPrompt string, messages []struct{ Role, Content string }) int64 {
	var total int64 = 3 // priming tokens
	if systemPrompt != "" {
		total += 4 + EstimateTextTokens(systemPrompt)
	}
	for _, m := range messages {
		total += 4 + EstimateTextTokens(m.Role) + EstimateTextTokens(m.Content)
	}
	return total
}

// PromptCacheKey computes a stable SHA-256 key for the cacheable prefix
// (model + system prompt + cache-marked messages) used for cross-request prompt caching.
func PromptCacheKey(model, systemPrompt string, cachedParts []string) string {
	h := sha256.New()
	h.Write([]byte(strings.ToLower(strings.TrimSpace(model))))
	h.Write([]byte{0})
	h.Write([]byte(systemPrompt))
	for _, p := range cachedParts {
		h.Write([]byte{0})
		h.Write([]byte(p))
	}
	return hex.EncodeToString(h.Sum(nil))
}
