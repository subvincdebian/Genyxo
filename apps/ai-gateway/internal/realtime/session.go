package realtime

import (
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"sync"
	"sync/atomic"
	"time"
)

var (
	ErrConcurrencyLimit = errors.New("tenant realtime concurrency limit exceeded")
	ErrInvalidToken     = errors.New("invalid or expired ephemeral realtime token")
	ErrSessionNotFound  = errors.New("realtime session not found")
)

type Provider string

const (
	ProviderOpenAIRealtime Provider = "openai-realtime"
	ProviderGeminiLive     Provider = "gemini-live"
)

// SessionRequest defines parameters for creating an ephemeral <300ms voice session.
type SessionRequest struct {
	OrgID          string   `json:"org_id"`
	UserID         string   `json:"user_id"`
	Provider       Provider `json:"provider"`
	Model          string   `json:"model"`
	Voice          string   `json:"voice,omitempty"`
	MaxDurationSec int      `json:"max_duration_sec,omitempty"`
	SampleRateHz   int      `json:"sample_rate_hz,omitempty"`
}

// SessionResponse is returned by POST /v1/realtime/sessions.
type SessionResponse struct {
	SessionID      string    `json:"session_id"`
	RoomName       string    `json:"room_name"`
	Provider       Provider  `json:"provider"`
	Model          string    `json:"model"`
	SampleRateHz   int       `json:"sample_rate_hz"`
	EphemeralToken string    `json:"ephemeral_token"`
	ExpiresAt      time.Time `json:"expires_at"`
	MaxDurationSec int       `json:"max_duration_sec"`
}

type tokenPayload struct {
	SID    string    `json:"sid"`
	OrgID  string    `json:"org"`
	UserID string    `json:"usr"`
	Room   string    `json:"room"`
	Exp    int64     `json:"exp"`
	Nonce  string    `json:"nonce"`
}

type ActiveSession struct {
	ID             string
	OrgID          string
	UserID         string
	RoomName       string
	Provider       Provider
	Model          string
	CreatedAt      time.Time
	MaxDurationSec int
	InputAudioMs   atomic.Int64
	OutputAudioMs  atomic.Int64
	BargeInCount   atomic.Int64
}

// Manager enforces per-tenant concurrency caps, issues single-use ephemeral HMAC tokens (60s TTL),
// and tracks active voice sessions for metering and graceful drain.
type Manager struct {
	signingKey           []byte
	maxConcurrentPerOrg  int
	tokenTTL             time.Duration
	defaultMaxDuration   int
	mu                   sync.RWMutex
	sessions             map[string]*ActiveSession
	orgCounts            map[string]int
	consumedNonces       map[string]int64
}

func NewManager(signingKey []byte, maxConcurrentPerOrg int) *Manager {
	if len(signingKey) == 0 {
		signingKey = make([]byte, 32)
		_, _ = rand.Read(signingKey)
	}
	if maxConcurrentPerOrg <= 0 {
		maxConcurrentPerOrg = 10
	}
	return &Manager{
		signingKey:          signingKey,
		maxConcurrentPerOrg: maxConcurrentPerOrg,
		tokenTTL:            60 * time.Second,
		defaultMaxDuration:  1800,
		sessions:            make(map[string]*ActiveSession),
		orgCounts:           make(map[string]int),
		consumedNonces:      make(map[string]int64),
	}
}

func (m *Manager) CreateSession(req SessionRequest) (*SessionResponse, error) {
	if req.OrgID == "" {
		return nil, errors.New("org_id is required")
	}
	if req.Provider == "" {
		req.Provider = ProviderOpenAIRealtime
	}
	if req.SampleRateHz == 0 {
		req.SampleRateHz = 24000 // Native 24kHz PCM16 for OpenAI Realtime & Gemini Live
	}
	if req.MaxDurationSec <= 0 || req.MaxDurationSec > 3600 {
		req.MaxDurationSec = m.defaultMaxDuration
	}

	m.mu.Lock()
	defer m.mu.Unlock()

	if m.orgCounts[req.OrgID] >= m.maxConcurrentPerOrg {
		return nil, ErrConcurrencyLimit
	}

	sid := "rt_" + randomHex(12)
	room := "voice_" + req.OrgID + "_" + sid
	nonce := randomHex(8)
	now := time.Now().UTC()
	exp := now.Add(m.tokenTTL)

	tok, err := m.signToken(tokenPayload{
		SID:    sid,
		OrgID:  req.OrgID,
		UserID: req.UserID,
		Room:   room,
		Exp:    exp.Unix(),
		Nonce:  nonce,
	})
	if err != nil {
		return nil, err
	}

	m.sessions[sid] = &ActiveSession{
		ID:             sid,
		OrgID:          req.OrgID,
		UserID:         req.UserID,
		RoomName:       room,
		Provider:       req.Provider,
		Model:          req.Model,
		CreatedAt:      now,
		MaxDurationSec: req.MaxDurationSec,
	}
	m.orgCounts[req.OrgID]++

	return &SessionResponse{
		SessionID:      sid,
		RoomName:       room,
		Provider:       req.Provider,
		Model:          req.Model,
		SampleRateHz:   req.SampleRateHz,
		EphemeralToken: tok,
		ExpiresAt:      exp,
		MaxDurationSec: req.MaxDurationSec,
	}, nil
}

// VerifyAndConsumeToken validates signature, expiration, and single-use nonce.
func (m *Manager) VerifyAndConsumeToken(token string) (*ActiveSession, error) {
	p, err := m.verifyToken(token)
	if err != nil {
		return nil, err
	}

	m.mu.Lock()
	defer m.mu.Unlock()

	if _, used := m.consumedNonces[p.Nonce]; used {
		return nil, ErrInvalidToken
	}
	sess, ok := m.sessions[p.SID]
	if !ok {
		return nil, ErrSessionNotFound
	}
	m.consumedNonces[p.Nonce] = p.Exp
	return sess, nil
}

func (m *Manager) CloseSession(sessionID string) {
	m.mu.Lock()
	defer m.mu.Unlock()

	sess, ok := m.sessions[sessionID]
	if !ok {
		return
	}
	delete(m.sessions, sessionID)
	if m.orgCounts[sess.OrgID] > 0 {
		m.orgCounts[sess.OrgID]--
	}
}

func (m *Manager) ActiveCount() int {
	m.mu.RLock()
	defer m.mu.RUnlock()
	return len(m.sessions)
}

func (m *Manager) signToken(p tokenPayload) (string, error) {
	raw, err := json.Marshal(p)
	if err != nil {
		return "", err
	}
	encoded := base64.RawURLEncoding.EncodeToString(raw)
	mac := hmac.New(sha256.New, m.signingKey)
	mac.Write([]byte(encoded))
	sig := base64.RawURLEncoding.EncodeToString(mac.Sum(nil))
	return encoded + "." + sig, nil
}

func (m *Manager) verifyToken(token string) (tokenPayload, error) {
	var p tokenPayload
	var dot int = -1
	for i := 0; i < len(token); i++ {
		if token[i] == '.' {
			dot = i
			break
		}
	}
	if dot <= 0 || dot >= len(token)-1 {
		return p, ErrInvalidToken
	}

	encoded := token[:dot]
	sigBytes, err := base64.RawURLEncoding.DecodeString(token[dot+1:])
	if err != nil {
		return p, ErrInvalidToken
	}

	mac := hmac.New(sha256.New, m.signingKey)
	mac.Write([]byte(encoded))
	if !hmac.Equal(mac.Sum(nil), sigBytes) {
		return p, ErrInvalidToken
	}

	raw, err := base64.RawURLEncoding.DecodeString(encoded)
	if err != nil {
		return p, ErrInvalidToken
	}
	if err := json.Unmarshal(raw, &p); err != nil {
		return p, ErrInvalidToken
	}
	if time.Now().UTC().Unix() > p.Exp {
		return p, ErrInvalidToken
	}
	return p, nil
}

func randomHex(n int) string {
	b := make([]byte, n)
	if _, err := rand.Read(b); err != nil {
		return fmt.Sprintf("%d", time.Now().UnixNano())
	}
	return hex.EncodeToString(b)
}
