package providers

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"strings"
	"sync/atomic"
	"time"
)

var (
	errUpstreamStream     = errors.New("upstream stream failed")
	errStreamIdle         = errors.New("upstream stream went silent")
	ErrStreamInterrupted  = errors.New("the answer was cut off before it finished")
	errNotConfigured      = errors.New("API key not configured")
	errLostRace           = errors.New("another candidate answered first")
	defaultHeaderTimeout  = 120 * time.Second
	defaultIdleTimeout    = 120 * time.Second
	defaultConnectTimeout = 10 * time.Second
)

type Timeouts struct {
	Header time.Duration
	Idle   time.Duration
}

type StatusError struct {
	Provider string
	Status   int
	Body     string
}

func (e *StatusError) Error() string {
	return fmt.Sprintf("%s HTTP %d: %s", e.Provider, e.Status, e.Body)
}

type upstream struct {
	client *http.Client
	idle   time.Duration
}

func newUpstream(limits []Timeouts) upstream {
	t := Timeouts{Header: defaultHeaderTimeout, Idle: defaultIdleTimeout}
	if len(limits) > 0 {
		if limits[0].Header > 0 {
			t.Header = limits[0].Header
		}
		if limits[0].Idle > 0 {
			t.Idle = limits[0].Idle
		}
	}
	return upstream{
		client: &http.Client{
			Transport: &http.Transport{
				DialContext:           (&net.Dialer{Timeout: defaultConnectTimeout, KeepAlive: 30 * time.Second}).DialContext,
				TLSHandshakeTimeout:   defaultConnectTimeout,
				ResponseHeaderTimeout: t.Header,
				MaxIdleConns:          1024,
				MaxIdleConnsPerHost:   256,
				IdleConnTimeout:       90 * time.Second,
				ForceAttemptHTTP2:     true,
			},
		},
		idle: t.Idle,
	}
}

func (u upstream) open(provider string, req *http.Request) (io.ReadCloser, error) {
	resp, err := u.client.Do(req)
	if err != nil {
		return nil, err
	}
	body := newIdleReader(resp.Body, u.idle)
	if resp.StatusCode >= 400 {
		defer body.Close()
		errBody, _ := io.ReadAll(io.LimitReader(body, 4096))
		return nil, &StatusError{
			Provider: provider,
			Status:   resp.StatusCode,
			Body:     strings.TrimSpace(string(errBody)),
		}
	}
	return body, nil
}

type idleReader struct {
	body    io.ReadCloser
	timer   *time.Timer
	timeout time.Duration
	expired atomic.Bool
}

func newIdleReader(body io.ReadCloser, timeout time.Duration) *idleReader {
	r := &idleReader{body: body, timeout: timeout}
	r.timer = time.AfterFunc(timeout, func() {
		r.expired.Store(true)
		_ = body.Close()
	})
	return r
}

func (r *idleReader) Read(p []byte) (int, error) {
	n, err := r.body.Read(p)
	if r.expired.Load() {
		return n, errStreamIdle
	}
	if n > 0 {
		r.timer.Reset(r.timeout)
	}
	return n, err
}

func (r *idleReader) Close() error {
	r.timer.Stop()
	return r.body.Close()
}

func providerAtFault(err error) bool {
	if err == nil || errors.Is(err, context.Canceled) {
		return false
	}
	var status *StatusError
	if errors.As(err, &status) {
		return status.Status == http.StatusTooManyRequests || status.Status >= 500
	}
	if errors.Is(err, errUpstreamStream) || errors.Is(err, errStreamIdle) || errors.Is(err, io.ErrUnexpectedEOF) {
		return true
	}
	var network net.Error
	return errors.As(err, &network)
}

func splitSystem(req Request) (string, []Message) {
	parts := make([]string, 0, 1)
	if req.SystemPrompt != "" {
		parts = append(parts, req.SystemPrompt)
	}
	rest := make([]Message, 0, len(req.Messages))
	for _, m := range req.Messages {
		if m.Role != "system" && m.Role != "developer" {
			rest = append(rest, m)
			continue
		}
		if strings.TrimSpace(m.Content) != "" {
			parts = append(parts, m.Content)
		}
	}
	return strings.Join(parts, "\n\n"), rest
}
