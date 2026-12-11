package realtime

import (
	"context"
	"strings"
	"testing"
)

func TestBridgeBargeInAndMetering(t *testing.T) {
	mgr := NewManager([]byte("test-key-32-bytes-long-enough!!!"), 5)
	resp, err := mgr.CreateSession(SessionRequest{
		OrgID:    "org_voice",
		UserID:   "usr_voice",
		Provider: ProviderOpenAIRealtime,
		Model:    "gpt-4o-realtime-preview",
	})
	if err != nil {
		t.Fatalf("CreateSession failed: %v", err)
	}
	sess, err := mgr.VerifyAndConsumeToken(resp.EphemeralToken)
	if err != nil {
		t.Fatalf("VerifyAndConsumeToken failed: %v", err)
	}

	var reported *UsageReport
	bridge := NewBridge(sess, NewAudioFramePool(), func(r UsageReport) {
		reported = &r
	})

	payload, err := bridge.EncodeInputFrame(make([]byte, PCM24kFrameBytes))
	if err != nil {
		t.Fatalf("EncodeInputFrame failed: %v", err)
	}
	if !strings.Contains(string(payload), "input_audio_buffer.append") {
		t.Fatalf("unexpected OpenAI payload: %s", string(payload))
	}

	turnCtx := bridge.BeginOutputTurn(context.Background())
	bridge.RecordOutputFrame()
	cancelPayload := bridge.TriggerBargeIn()
	if turnCtx.Err() == nil {
		t.Fatalf("expected output turn context to be cancelled on barge-in")
	}
	if !strings.Contains(string(cancelPayload), "response.cancel") {
		t.Fatalf("unexpected cancel payload: %s", string(cancelPayload))
	}

	bridge.Close()
	if reported == nil || reported.InputAudioMs != 20 || reported.OutputAudioMs != 20 || reported.BargeInCount != 1 {
		t.Fatalf("unexpected usage report: %+v", reported)
	}
}
