package httpapi

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/genyxo/ai-gateway/internal/auth"
)

func TestStreamsBelongToTheKeyThatStartedThem(t *testing.T) {
	first := auth.Principal{OrgID: "org", UserID: "1"}
	second := auth.Principal{OrgID: "org", UserID: "2"}
	id := ownStreamID(first, "1")
	if ownStreamID(first, id) != id || ownStreamID(second, "1") == id {
		t.Fatalf("stream ids are not tied to their owner: %q", id)
	}
	keys := auth.NewKeyStore("key-one:org:1,key-two:org:2")
	s := &Server{keys: keys, mux: http.NewServeMux()}
	r := httptest.NewRequest("GET", "/v1/streams/"+id+"/events", nil)
	r.SetPathValue("stream_id", id)
	r.Header.Set("Authorization", "Bearer key-two")
	w := httptest.NewRecorder()
	s.handleResumeSSE(w, r)
	if w.Code != http.StatusNotFound {
		t.Fatalf("another key read the stream: %d", w.Code)
	}
}

func TestMetricsNeedTheInternalToken(t *testing.T) {
	for _, token := range []string{"", "secret"} {
		s := &Server{internalToken: token, mux: http.NewServeMux()}
		w := httptest.NewRecorder()
		s.handleMetrics(w, httptest.NewRequest("GET", "/metrics", nil))
		if w.Code != http.StatusNotFound || strings.Contains(w.Body.String(), "ai_gateway") {
			t.Fatalf("metrics are open with token %q", token)
		}
	}
}
