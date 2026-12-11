package dlp

import (
	"errors"
	"strings"
	"testing"

	"github.com/genyxo/ai-gateway/internal/providers"
)

func TestDLPFilter_MasksSecretsAndPII(t *testing.T) {
	f := NewFilter(ModeMask)
	req := providers.Request{
		OrgID:        "org-1",
		SystemPrompt: "Contact admin@acme.com for escalation.",
		Messages: []providers.Message{
			{
				Role:    "user",
				Content: "My AWS key is AKIAIOSFODNN7EXAMPLE and SSN 123-45-6789, OpenAI sk-proj-1234567890abcdefghij1234",
			},
		},
	}

	res, err := f.Inspect(req)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if !res.Modified || len(res.Findings) < 4 {
		t.Fatalf("expected >=4 findings, got %d (%+v)", len(res.Findings), res.Findings)
	}
	if strings.Contains(res.Request.SystemPrompt, "admin@acme.com") {
		t.Fatalf("email was not masked: %q", res.Request.SystemPrompt)
	}
	msg := res.Request.Messages[0].Content
	if strings.Contains(msg, "AKIAIOSFODNN7EXAMPLE") || strings.Contains(msg, "123-45-6789") || strings.Contains(msg, "sk-proj-") {
		t.Fatalf("secrets/PII were not masked: %q", msg)
	}
	if !strings.Contains(msg, "[REDACTED_AWS_ACCESS_KEY_1]") || !strings.Contains(msg, "[REDACTED_SSN_1]") {
		t.Fatalf("missing expected placeholders in: %q", msg)
	}
}

func TestDLPFilter_BlockMode(t *testing.T) {
	f := NewFilter(ModeBlock)
	req := providers.Request{
		Messages: []providers.Message{
			{Role: "user", Content: "Token: ghp_1234567890abcdefghijklmnopqrstuvwxyz"},
		},
	}
	_, err := f.Inspect(req)
	if !errors.Is(err, ErrBlocked) {
		t.Fatalf("expected ErrBlocked, got %v", err)
	}
	if f.Stats().BlockedRequests != 1 {
		t.Fatalf("expected 1 blocked request in stats")
	}
}

func TestDLPFilter_LuhnValidation(t *testing.T) {
	if !isValidLuhn("4532-0151-1283-0366") {
		t.Fatalf("expected valid Luhn card")
	}
	if isValidLuhn("4532-0151-1283-0367") {
		t.Fatalf("expected invalid Luhn card to fail")
	}
}
