package realtime

import (
	"errors"
	"testing"
)

func TestManagerEphemeralTokenAndConcurrency(t *testing.T) {
	mgr := NewManager([]byte("super-secret-test-key-32-bytes!!"), 2)

	s1, err := mgr.CreateSession(SessionRequest{
		OrgID:    "org_1",
		UserID:   "usr_1",
		Provider: ProviderOpenAIRealtime,
		Model:    "gpt-4o-realtime-preview",
	})
	if err != nil {
		t.Fatalf("CreateSession s1 failed: %v", err)
	}
	if s1.SampleRateHz != 24000 {
		t.Fatalf("expected 24000Hz default, got %d", s1.SampleRateHz)
	}

	// Single-use token verification
	active, err := mgr.VerifyAndConsumeToken(s1.EphemeralToken)
	if err != nil {
		t.Fatalf("VerifyAndConsumeToken failed: %v", err)
	}
	if active.ID != s1.SessionID {
		t.Fatalf("expected session %s, got %s", s1.SessionID, active.ID)
	}

	// Replay of the same single-use token must fail
	if _, err := mgr.VerifyAndConsumeToken(s1.EphemeralToken); !errors.Is(err, ErrInvalidToken) {
		t.Fatalf("expected ErrInvalidToken on replay, got %v", err)
	}

	// Concurrency cap enforcement (max 2 per org)
	if _, err := mgr.CreateSession(SessionRequest{OrgID: "org_1", UserID: "usr_2"}); err != nil {
		t.Fatalf("CreateSession s2 failed: %v", err)
	}
	if _, err := mgr.CreateSession(SessionRequest{OrgID: "org_1", UserID: "usr_3"}); !errors.Is(err, ErrConcurrencyLimit) {
		t.Fatalf("expected ErrConcurrencyLimit, got %v", err)
	}

	// Closing session frees slot
	mgr.CloseSession(s1.SessionID)
	if mgr.ActiveCount() != 1 {
		t.Fatalf("expected 1 active session, got %d", mgr.ActiveCount())
	}
}

func TestAudioFramePool(t *testing.T) {
	pool := NewAudioFramePool()
	frame := pool.Get()
	if len(*frame) != PCM24kFrameBytes {
		t.Fatalf("expected %d bytes, got %d", PCM24kFrameBytes, len(*frame))
	}
	(*frame)[0] = 0x7f
	pool.Put(frame)

	reused := pool.Get()
	if (*reused)[0] != 0 {
		t.Fatalf("expected zeroed buffer on reuse, got %x", (*reused)[0])
	}
	pool.Put(reused)
}
