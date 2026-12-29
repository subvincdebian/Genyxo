package streamstore

import (
	"context"
	"fmt"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"
)

type streamRecord struct {
	mu       sync.Mutex
	events   []Event
	done     bool
	seq      int64
	notify   chan struct{}
	cancel   context.CancelFunc
	created  time.Time
	finished time.Time
}

// MemoryStore is an ultra-low-allocation resumable stream store designed to
// sustain 5,000–100,000 concurrent SSE streams within <500MB RAM.
type MemoryStore struct {
	ttl     time.Duration
	maxLen  int
	mu      sync.RWMutex
	streams map[string]*streamRecord
	active  atomic.Int64
	claims  claimTable
}

// NewMemoryStore creates a new in-memory resumable stream store.
func NewMemoryStore(ttl time.Duration, maxLen int) *MemoryStore {
	if ttl <= 0 {
		ttl = 15 * time.Minute
	}
	if maxLen <= 0 {
		maxLen = 4096
	}
	return &MemoryStore{
		ttl:     ttl,
		maxLen:  maxLen,
		streams: make(map[string]*streamRecord),
	}
}

func (s *MemoryStore) Create(_ context.Context, streamID string, cancel context.CancelFunc) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if _, exists := s.streams[streamID]; exists {
		return ErrStreamExists
	}
	s.streams[streamID] = &streamRecord{
		notify:  make(chan struct{}),
		cancel:  cancel,
		created: time.Now(),
	}
	s.active.Add(1)
	return nil
}

func (s *MemoryStore) Append(_ context.Context, streamID string, ev Event) (Event, error) {
	s.mu.RLock()
	rec, ok := s.streams[streamID]
	s.mu.RUnlock()
	if !ok {
		return Event{}, ErrStreamNotFound
	}

	rec.mu.Lock()
	defer rec.mu.Unlock()
	if rec.done {
		return Event{}, ErrStreamClosed
	}
	rec.seq++
	ev.Seq = rec.seq
	ev.StreamID = streamID
	if ev.ID == "" {
		ev.ID = fmt.Sprintf("%d-0", rec.seq)
	}
	if ev.TimestampMs == 0 {
		ev.TimestampMs = time.Now().UnixMilli()
	}
	rec.events = append(rec.events, ev)
	if len(rec.events) > s.maxLen {
		rec.events = rec.events[len(rec.events)-s.maxLen:]
	}
	// Broadcast to all waiting subscribers by closing and replacing notify chan.
	close(rec.notify)
	rec.notify = make(chan struct{})
	return ev, nil
}

func (s *MemoryStore) MarkDone(_ context.Context, streamID string) error {
	s.mu.RLock()
	rec, ok := s.streams[streamID]
	s.mu.RUnlock()
	if !ok {
		return ErrStreamNotFound
	}

	rec.mu.Lock()
	if !rec.done {
		rec.done = true
		rec.finished = time.Now()
		close(rec.notify)
		s.active.Add(-1)
	}
	rec.mu.Unlock()
	return nil
}

func (s *MemoryStore) Cancel(_ context.Context, streamID string) bool {
	s.mu.RLock()
	rec, ok := s.streams[streamID]
	s.mu.RUnlock()
	if !ok {
		return false
	}
	rec.mu.Lock()
	cancel := rec.cancel
	rec.mu.Unlock()
	if cancel != nil {
		cancel()
		return true
	}
	return false
}

func (s *MemoryStore) ActiveCount() int64 {
	return s.active.Load()
}

// Subscribe replays all events after lastEventID and then tails live events
// until the stream completes or ctx is cancelled.
func (s *MemoryStore) Subscribe(ctx context.Context, streamID string, lastEventID string) (<-chan Event, error) {
	s.mu.RLock()
	rec, ok := s.streams[streamID]
	s.mu.RUnlock()
	if !ok {
		return nil, ErrStreamNotFound
	}

	lastSeq := parseEventSeq(lastEventID)
	out := make(chan Event, 32)

	go func() {
		defer close(out)
		cursorSeq := lastSeq
		for {
			rec.mu.Lock()
			var batch []Event
			for i := range rec.events {
				if rec.events[i].Seq > cursorSeq {
					batch = append(batch, rec.events[i])
				}
			}
			done := rec.done
			waitCh := rec.notify
			rec.mu.Unlock()

			for _, ev := range batch {
				select {
				case out <- ev:
					cursorSeq = ev.Seq
				case <-ctx.Done():
					return
				}
			}

			if done {
				return
			}

			select {
			case <-waitCh:
			case <-ctx.Done():
				return
			}
		}
	}()

	return out, nil
}

// CleanupExpired removes finished streams older than TTL.
func (s *MemoryStore) CleanupExpired() int {
	s.claims.cleanup()
	now := time.Now()
	removed := 0
	s.mu.Lock()
	for id, rec := range s.streams {
		rec.mu.Lock()
		expired := rec.done && now.Sub(rec.finished) > s.ttl
		rec.mu.Unlock()
		if expired {
			delete(s.streams, id)
			removed++
		}
	}
	s.mu.Unlock()
	return removed
}

func parseEventSeq(id string) int64 {
	id = strings.TrimSpace(id)
	if id == "" {
		return 0
	}
	// Supports both "42" and Redis-Stream style "42-0".
	if idx := strings.IndexByte(id, '-'); idx > 0 {
		id = id[:idx]
	}
	n, err := strconv.ParseInt(id, 10, 64)
	if err != nil || n < 0 {
		return 0
	}
	return n
}
