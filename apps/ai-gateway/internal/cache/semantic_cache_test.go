package cache

import (
	"context"
	"testing"
	"time"

	"github.com/genyxo/ai-gateway/internal/providers"
)

func degrees(v float64) *float64 { return &v }

func TestSemanticCache_ExactAndSemanticHit(t *testing.T) {
	cfg := DefaultConfig()
	cfg.SimilarityThreshold = 0.75
	c := NewSemanticCache(cfg, nil)

	req1 := providers.Request{
		OrgID:        "org-1",
		UserID:       "user-1",
		Model:        "gpt-4o",
		SystemPrompt: "You are a helpful assistant.",
		Messages:     []providers.Message{{Role: "user", Content: "How do I reset my corporate VPN password?"}},
		Temperature:  degrees(0.1),
	}

	if res := c.Lookup(context.Background(), req1); res.Hit {
		t.Fatalf("expected miss on empty cache")
	}

	c.Store(context.Background(), req1, "Visit portal.corp/vpn-reset.", "openai", "gpt-4o", "stop", providers.Usage{
		InputTokens: 40, OutputTokens: 15, TotalTokens: 55,
	})

	// L1 exact hit (ignoring casing/punctuation)
	reqExact := req1
	reqExact.Messages = []providers.Message{{Role: "user", Content: "how do i reset my corporate vpn password"}}
	res := c.Lookup(context.Background(), reqExact)
	if !res.Hit || res.Kind != "exact" {
		t.Fatalf("expected exact hit, got %+v", res)
	}
	if res.Entry.Content != "Visit portal.corp/vpn-reset." {
		t.Fatalf("unexpected cached content: %q", res.Entry.Content)
	}

	// L2 semantic hit (minor paraphrase)
	reqSemi := req1
	reqSemi.Messages = []providers.Message{{Role: "user", Content: "How do I reset my corporate VPN password please?"}}
	res2 := c.Lookup(context.Background(), reqSemi)
	if !res2.Hit || res2.Kind != "semantic" {
		t.Fatalf("expected semantic hit, got %+v", res2)
	}

	// Tenant isolation: different OrgID must miss
	reqOtherOrg := req1
	reqOtherOrg.OrgID = "org-2"
	if res3 := c.Lookup(context.Background(), reqOtherOrg); res3.Hit {
		t.Fatalf("expected tenant isolation miss for org-2")
	}

	reqOtherUser := req1
	reqOtherUser.UserID = "user-2"
	reqNobody := req1
	reqNobody.UserID = ""
	for _, other := range []providers.Request{reqOtherUser, reqNobody} {
		if c.Lookup(context.Background(), other).Hit {
			t.Fatalf("an answer reached another person: %q", other.UserID)
		}
	}

	stats := c.Stats()
	if stats.HitsExact != 1 || stats.HitsSemantic != 1 || stats.TokensSaved != 110 {
		t.Fatalf("unexpected stats: %+v", stats)
	}
}

func TestSemanticCache_HighTempAndTTL(t *testing.T) {
	cfg := DefaultConfig()
	cfg.TTL = 20 * time.Millisecond
	cfg.MaxTemperature = 0.2
	c := NewSemanticCache(cfg, nil)

	hotReq := providers.Request{
		OrgID:       "org-1",
		UserID:      "user-1",
		Model:       "gpt-4o",
		Messages:    []providers.Message{{Role: "user", Content: "Write a creative poem"}},
		Temperature: degrees(0.9),
	}
	c.Store(context.Background(), hotReq, "Roses are red", "openai", "gpt-4o", "stop", providers.Usage{TotalTokens: 10})
	if res := c.Lookup(context.Background(), hotReq); res.Hit {
		t.Fatalf("high-temperature request should bypass cache")
	}

	coldReq := hotReq
	coldReq.Temperature = degrees(0)
	c.Store(context.Background(), coldReq, "Deterministic answer", "openai", "gpt-4o", "stop", providers.Usage{TotalTokens: 10})
	time.Sleep(30 * time.Millisecond)
	if res := c.Lookup(context.Background(), coldReq); res.Hit {
		t.Fatalf("expired entry should miss")
	}
	if removed := c.CleanupExpired(); removed != 1 {
		t.Fatalf("expected 1 expired entry evicted, got %d", removed)
	}
}

func TestDerivePromptCacheKey(t *testing.T) {
	k1 := DerivePromptCacheKey("org-1", "gpt-4o", "System A")
	k2 := DerivePromptCacheKey("org-1", "gpt-4o", "  System A  ")
	k3 := DerivePromptCacheKey("org-2", "gpt-4o", "System A")
	if k1 == "" || k1 != k2 {
		t.Fatalf("expected stable key, got %q vs %q", k1, k2)
	}
	if k1 == k3 {
		t.Fatalf("expected tenant-isolated prompt cache key")
	}
}
