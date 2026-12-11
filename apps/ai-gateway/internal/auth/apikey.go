package auth

import (
	"crypto/sha256"
	"crypto/subtle"
	"errors"
	"net/http"
	"strings"
	"sync"
)

const (
	ScopeChatWrite     = "chat:write"
	ScopeMessagesWrite = "messages:write"
	ScopeStreamsRead   = "streams:read"
	ScopeAll           = "*"
)

var (
	ErrMissingKey      = errors.New("missing API key")
	ErrInvalidKey      = errors.New("invalid API key")
	ErrInsufficientKey = errors.New("API key lacks required scope")
)

// Principal represents an authenticated caller from a Scoped API Key.
type Principal struct {
	KeyID  string
	OrgID  string
	UserID string
	Scopes map[string]struct{}
	OrgRPM int64
	OrgTPM int64
}

// HasScope checks whether the principal has the requested scope or wildcard.
func (p Principal) HasScope(scope string) bool {
	if _, ok := p.Scopes[ScopeAll]; ok {
		return true
	}
	_, ok := p.Scopes[scope]
	return ok
}

type storedKey struct {
	hash      [32]byte
	principal Principal
}

// KeyStore validates Scoped API Keys using constant-time SHA-256 comparison.
type KeyStore struct {
	mu   sync.RWMutex
	keys []storedKey
}

// NewKeyStore builds a KeyStore from a comma-separated spec:
// "gx_live_abc:org_1:user_1:chat:write|messages:write|streams:read"
func NewKeyStore(spec string) *KeyStore {
	ks := &KeyStore{}
	for _, entry := range strings.Split(spec, ",") {
		entry = strings.TrimSpace(entry)
		if entry == "" {
			continue
		}
		parts := strings.SplitN(entry, ":", 4)
		if len(parts) < 3 {
			continue
		}
		scopes := []string{ScopeChatWrite, ScopeMessagesWrite, ScopeStreamsRead}
		if len(parts) == 4 && strings.TrimSpace(parts[3]) != "" {
			scopes = strings.Split(parts[3], "|")
		}
		ks.Register(parts[0], parts[1], parts[2], scopes)
	}
	return ks
}

// Register adds a scoped API key to the store.
func (ks *KeyStore) Register(rawKey, orgID, userID string, scopes []string) {
	if rawKey == "" {
		return
	}
	scopeSet := make(map[string]struct{}, len(scopes))
	for _, s := range scopes {
		s = strings.TrimSpace(s)
		if s != "" {
			scopeSet[s] = struct{}{}
		}
	}
	sum := sha256.Sum256([]byte(rawKey))
	keyID := rawKey
	if len(keyID) > 12 {
		keyID = keyID[:12]
	}
	ks.mu.Lock()
	ks.keys = append(ks.keys, storedKey{
		hash: sum,
		principal: Principal{
			KeyID:  keyID,
			OrgID:  orgID,
			UserID: userID,
			Scopes: scopeSet,
		},
	})
	ks.mu.Unlock()
}

// AuthenticateRequest extracts Bearer or x-api-key credentials and checks scope.
func (ks *KeyStore) AuthenticateRequest(r *http.Request, requiredScope string) (Principal, error) {
	raw := extractAPIKey(r)
	if raw == "" {
		return Principal{}, ErrMissingKey
	}
	sum := sha256.Sum256([]byte(raw))

	ks.mu.RLock()
	defer ks.mu.RUnlock()
	for i := range ks.keys {
		if subtle.ConstantTimeCompare(ks.keys[i].hash[:], sum[:]) == 1 {
			p := ks.keys[i].principal
			if requiredScope != "" && !p.HasScope(requiredScope) {
				return Principal{}, ErrInsufficientKey
			}
			return p, nil
		}
	}
	return Principal{}, ErrInvalidKey
}

func extractAPIKey(r *http.Request) string {
	if authz := strings.TrimSpace(r.Header.Get("Authorization")); authz != "" {
		if strings.HasPrefix(strings.ToLower(authz), "bearer ") {
			return strings.TrimSpace(authz[7:])
		}
	}
	if key := strings.TrimSpace(r.Header.Get("x-api-key")); key != "" {
		return key
	}
	return ""
}
