package cache

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"hash/fnv"
	"math"
	"net/http"
	"strings"
	"sync"
	"sync/atomic"
	"time"
	"unicode"

	"github.com/genyxo/ai-gateway/internal/providers"
)

// Config controls the L1 exact + L2 semantic cache behavior.
type Config struct {
	Enabled             bool
	TTL                 time.Duration
	MaxEntries          int
	SimilarityThreshold float64
	MaxTemperature      float64
	EmbeddingBaseURL    string
	EmbeddingAPIKey     string
	EmbeddingModel      string
	RedisAddr           string
	RedisPassword       string
}

// DefaultConfig returns production-safe defaults for the semantic cache.
func DefaultConfig() Config {
	return Config{
		Enabled:             true,
		TTL:                 10 * time.Minute,
		MaxEntries:          4096,
		SimilarityThreshold: 0.92,
		MaxTemperature:      0.3,
	}
}

// Entry is a cached LLM completion stored per tenant/model/system-prompt partition.
type Entry struct {
	ExactKey     string
	PartitionKey string
	OrgID        string
	Model        string
	Content      string
	Provider     string
	FinishReason string
	Usage        providers.Usage
	Vector       []float32
	CreatedAt    time.Time
	ExpiresAt    time.Time
}

// LookupResult describes a cache hit (exact or semantic).
type LookupResult struct {
	Hit        bool
	Kind       string  // "exact" or "semantic"
	Similarity float64 // 1.0 for exact, cosine similarity for semantic
	Entry      Entry
}

// Stats exposes Prometheus-ready cache metrics.
type Stats struct {
	HitsExact    int64
	HitsSemantic int64
	Misses       int64
	TokensSaved  int64
	Entries      int64
}

// Embedder converts normalized text into an L2-normalized dense vector.
type Embedder interface {
	Embed(ctx context.Context, text string) ([]float32, error)
}

// LocalNGramEmbedder is a zero-dependency, sub-millisecond deterministic feature-hashing
// embedder combining word unigrams, word bigrams, and character trigrams.
type LocalNGramEmbedder struct {
	dims int
}

func NewLocalNGramEmbedder(dims int) *LocalNGramEmbedder {
	if dims <= 0 {
		dims = 256
	}
	return &LocalNGramEmbedder{dims: dims}
}

func (e *LocalNGramEmbedder) Embed(_ context.Context, text string) ([]float32, error) {
	vec := make([]float32, e.dims)
	norm := normalizeText(text)
	if norm == "" {
		return vec, nil
	}

	words := strings.Fields(norm)
	for i, w := range words {
		// Word unigram (higher weight)
		addHashedFeature(vec, "w:"+w, 2.0)
		// Word bigram
		if i+1 < len(words) {
			addHashedFeature(vec, "b:"+w+"_"+words[i+1], 1.5)
		}
		// Character trigrams for typo/morphology resilience
		runes := []rune(w)
		if len(runes) >= 3 {
			for j := 0; j <= len(runes)-3; j++ {
				addHashedFeature(vec, "c:"+string(runes[j:j+3]), 0.6)
			}
		}
	}

	l2Normalize(vec)
	return vec, nil
}

// OpenAIEmbedder calls an OpenAI-compatible /embeddings endpoint with fallback to LocalNGramEmbedder.
type OpenAIEmbedder struct {
	baseURL  string
	apiKey   string
	model    string
	client   *http.Client
	fallback Embedder
}

func NewOpenAIEmbedder(baseURL, apiKey, model string) *OpenAIEmbedder {
	if baseURL == "" {
		baseURL = "https://api.openai.com/v1"
	}
	if model == "" {
		model = "text-embedding-3-small"
	}
	return &OpenAIEmbedder{
		baseURL:  strings.TrimRight(baseURL, "/"),
		apiKey:   apiKey,
		model:    model,
		client:   &http.Client{Timeout: 3 * time.Second},
		fallback: NewLocalNGramEmbedder(256),
	}
}

func (e *OpenAIEmbedder) Embed(ctx context.Context, text string) ([]float32, error) {
	if e.apiKey == "" {
		return e.fallback.Embed(ctx, text)
	}
	payload, _ := json.Marshal(map[string]any{
		"model": e.model,
		"input": text,
	})
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, e.baseURL+"/embeddings", bytes.NewReader(payload))
	if err != nil {
		return e.fallback.Embed(ctx, text)
	}
	req.Header.Set("Authorization", "Bearer "+e.apiKey)
	req.Header.Set("Content-Type", "application/json")

	resp, err := e.client.Do(req)
	if err != nil {
		return e.fallback.Embed(ctx, text)
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return e.fallback.Embed(ctx, text)
	}
	var parsed struct {
		Data []struct {
			Embedding []float32 `json:"embedding"`
		} `json:"data"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&parsed); err != nil || len(parsed.Data) == 0 {
		return e.fallback.Embed(ctx, text)
	}
	vec := parsed.Data[0].Embedding
	l2Normalize(vec)
	return vec, nil
}

// SemanticCache provides tenant-isolated L1 exact and L2 semantic caching for LLM completions.
type SemanticCache struct {
	cfg      Config
	embedder Embedder
	redis    *redisBackend

	mu         sync.RWMutex
	exact      map[string]*Entry
	partitions map[string][]*Entry // partitionKey -> entries for cosine scan
	order      []string            // FIFO eviction queue of exact keys

	hitsExact    atomic.Int64
	hitsSemantic atomic.Int64
	misses       atomic.Int64
	tokensSaved  atomic.Int64
}

func NewSemanticCache(cfg Config, embedder Embedder) *SemanticCache {
	if cfg.TTL <= 0 {
		cfg.TTL = 10 * time.Minute
	}
	if cfg.MaxEntries <= 0 {
		cfg.MaxEntries = 4096
	}
	if cfg.SimilarityThreshold <= 0 || cfg.SimilarityThreshold > 1 {
		cfg.SimilarityThreshold = 0.92
	}
	if embedder == nil {
		if cfg.EmbeddingAPIKey != "" && cfg.EmbeddingModel != "" {
			embedder = NewOpenAIEmbedder(cfg.EmbeddingBaseURL, cfg.EmbeddingAPIKey, cfg.EmbeddingModel)
		} else {
			embedder = NewLocalNGramEmbedder(256)
		}
	}
	return &SemanticCache{
		cfg:        cfg,
		embedder:   embedder,
		redis:      newRedisBackend(cfg.RedisAddr, cfg.RedisPassword),
		exact:      make(map[string]*Entry),
		partitions: make(map[string][]*Entry),
	}
}

// DerivePromptCacheKey builds a stable, tenant-scoped prompt cache key for
// provider-native prompt caching (OpenAI prompt_cache_key, Anthropic ephemeral prefix).
func DerivePromptCacheKey(orgID, model, systemPrompt string) string {
	if strings.TrimSpace(systemPrompt) == "" {
		return ""
	}
	h := sha256.Sum256([]byte(orgID + "\x00" + model + "\x00" + strings.TrimSpace(systemPrompt)))
	return "pc_" + hex.EncodeToString(h[:12])
}

// Lookup checks L1 exact match first, then L2 cosine similarity within the same
// (orgID, model, systemPrompt, jsonMode) partition.
func (c *SemanticCache) Lookup(ctx context.Context, req providers.Request) LookupResult {
	if c == nil || !c.cfg.Enabled || req.SkipSemanticCache || req.UserID == "" {
		return LookupResult{}
	}
	if req.TemperatureOr(0) > c.cfg.MaxTemperature {
		return LookupResult{}
	}

	now := time.Now()
	exactKey, partKey, queryText := buildKeys(req)

	// L1 exact lookup (local)
	c.mu.RLock()
	if e, ok := c.exact[exactKey]; ok && now.Before(e.ExpiresAt) {
		res := LookupResult{
			Hit:        true,
			Kind:       "exact",
			Similarity: 1.0,
			Entry:      *e,
		}
		c.mu.RUnlock()
		c.hitsExact.Add(1)
		c.tokensSaved.Add(e.Usage.TotalTokens)
		return res
	}
	candidates := c.partitions[partKey]
	var snap []*Entry
	if len(candidates) > 0 {
		snap = make([]*Entry, len(candidates))
		copy(snap, candidates)
	}
	c.mu.RUnlock()

	// L1 distributed exact lookup (Redis, when configured)
	if e, ok := c.redis.Get(ctx, exactKey); ok {
		c.hitsExact.Add(1)
		c.tokensSaved.Add(e.Usage.TotalTokens)
		return LookupResult{
			Hit:        true,
			Kind:       "exact",
			Similarity: 1.0,
			Entry:      *e,
		}
	}

	if len(snap) == 0 {
		c.misses.Add(1)
		return LookupResult{}
	}

	// L2 semantic similarity lookup
	vec, err := c.embedder.Embed(ctx, queryText)
	if err != nil || len(vec) == 0 {
		c.misses.Add(1)
		return LookupResult{}
	}

	var best *Entry
	bestSim := -1.0
	for _, e := range snap {
		if now.After(e.ExpiresAt) || len(e.Vector) != len(vec) {
			continue
		}
		sim := cosineSimilarity(vec, e.Vector)
		if sim >= c.cfg.SimilarityThreshold && sim > bestSim {
			bestSim = sim
			best = e
		}
	}

	if best != nil {
		c.hitsSemantic.Add(1)
		c.tokensSaved.Add(best.Usage.TotalTokens)
		return LookupResult{
			Hit:        true,
			Kind:       "semantic",
			Similarity: bestSim,
			Entry:      *best,
		}
	}

	c.misses.Add(1)
	return LookupResult{}
}

// Store inserts a completed response into both L1 exact and L2 semantic partitions.
func (c *SemanticCache) Store(ctx context.Context, req providers.Request, content, provider, model, finishReason string, usage providers.Usage) {
	if c == nil || !c.cfg.Enabled || req.SkipSemanticCache || req.UserID == "" || content == "" {
		return
	}
	if req.TemperatureOr(0) > c.cfg.MaxTemperature {
		return
	}

	exactKey, partKey, queryText := buildKeys(req)
	vec, _ := c.embedder.Embed(ctx, queryText)

	now := time.Now()
	entry := &Entry{
		ExactKey:     exactKey,
		PartitionKey: partKey,
		OrgID:        req.OrgID,
		Model:        model,
		Content:      content,
		Provider:     provider,
		FinishReason: finishReason,
		Usage:        usage,
		Vector:       vec,
		CreatedAt:    now,
		ExpiresAt:    now.Add(c.cfg.TTL),
	}

	c.mu.Lock()
	defer c.mu.Unlock()

	if _, exists := c.exact[exactKey]; !exists {
		c.order = append(c.order, exactKey)
	}
	c.exact[exactKey] = entry

	// Replace or append in partition
	part := c.partitions[partKey]
	replaced := false
	for i, existing := range part {
		if existing.ExactKey == exactKey {
			part[i] = entry
			replaced = true
			break
		}
	}
	if !replaced {
		c.partitions[partKey] = append(part, entry)
	}

	// Evict oldest entries if over MaxEntries
	for len(c.exact) > c.cfg.MaxEntries && len(c.order) > 0 {
		oldest := c.order[0]
		c.order = c.order[1:]
		if oldEntry, ok := c.exact[oldest]; ok {
			delete(c.exact, oldest)
			c.removeFromPartitionLocked(oldEntry.PartitionKey, oldest)
		}
	}

	// Replicate L1 exact entry to Redis asynchronously when configured
	if c.redis != nil {
		go c.redis.Set(context.Background(), entry, c.cfg.TTL)
	}
}

// CleanupExpired removes expired cache entries and returns the count evicted.
func (c *SemanticCache) CleanupExpired() int {
	if c == nil {
		return 0
	}
	now := time.Now()
	c.mu.Lock()
	defer c.mu.Unlock()

	removed := 0
	for k, e := range c.exact {
		if now.After(e.ExpiresAt) {
			delete(c.exact, k)
			c.removeFromPartitionLocked(e.PartitionKey, k)
			removed++
		}
	}
	if removed > 0 {
		newOrder := c.order[:0]
		for _, k := range c.order {
			if _, ok := c.exact[k]; ok {
				newOrder = append(newOrder, k)
			}
		}
		c.order = newOrder
	}
	return removed
}

func (c *SemanticCache) removeFromPartitionLocked(partKey, exactKey string) {
	part := c.partitions[partKey]
	for i, e := range part {
		if e.ExactKey == exactKey {
			part[i] = part[len(part)-1]
			part = part[:len(part)-1]
			break
		}
	}
	if len(part) == 0 {
		delete(c.partitions, partKey)
	} else {
		c.partitions[partKey] = part
	}
}

// Stats returns a snapshot of cache performance counters.
func (c *SemanticCache) Stats() Stats {
	if c == nil {
		return Stats{}
	}
	c.mu.RLock()
	entries := int64(len(c.exact))
	c.mu.RUnlock()
	return Stats{
		HitsExact:    c.hitsExact.Load(),
		HitsSemantic: c.hitsSemantic.Load(),
		Misses:       c.misses.Load(),
		TokensSaved:  c.tokensSaved.Load(),
		Entries:      entries,
	}
}

func buildKeys(req providers.Request) (exactKey, partKey, queryText string) {
	var msgBuf strings.Builder
	for _, m := range req.Messages {
		msgBuf.WriteString(m.Role)
		msgBuf.WriteByte(':')
		msgBuf.WriteString(strings.TrimSpace(m.Content))
		msgBuf.WriteByte('\n')
	}
	queryText = msgBuf.String()

	jsonFlag := "0"
	if req.JSONMode {
		jsonFlag = "1"
	}

	partHash := sha256.Sum256([]byte(req.OrgID + "\x00" + req.UserID + "\x00" + req.Model + "\x00" + strings.TrimSpace(req.SystemPrompt) + "\x00" + jsonFlag))
	partKey = hex.EncodeToString(partHash[:16])

	exactHash := sha256.Sum256([]byte(partKey + "\x00" + normalizeText(queryText)))
	exactKey = hex.EncodeToString(exactHash[:])
	return exactKey, partKey, queryText
}

func normalizeText(s string) string {
	var b strings.Builder
	b.Grow(len(s))
	lastSpace := true
	for _, r := range strings.ToLower(s) {
		if unicode.IsLetter(r) || unicode.IsDigit(r) {
			b.WriteRune(r)
			lastSpace = false
		} else if !lastSpace {
			b.WriteByte(' ')
			lastSpace = true
		}
	}
	return strings.TrimSpace(b.String())
}

func addHashedFeature(vec []float32, feature string, weight float32) {
	h := fnv.New32a()
	_, _ = h.Write([]byte(feature))
	sum := h.Sum32()
	idx := int(sum % uint32(len(vec)))
	sign := float32(1.0)
	if (sum>>31)&1 == 1 {
		sign = -1.0
	}
	vec[idx] += sign * weight
}

func l2Normalize(vec []float32) {
	var sum float64
	for _, v := range vec {
		sum += float64(v) * float64(v)
	}
	if sum == 0 {
		return
	}
	inv := float32(1.0 / math.Sqrt(sum))
	for i := range vec {
		vec[i] *= inv
	}
}

func cosineSimilarity(a, b []float32) float64 {
	var dot float64
	for i := range a {
		dot += float64(a[i]) * float64(b[i])
	}
	return dot
}
