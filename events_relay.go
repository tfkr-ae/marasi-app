package main

import (
	"bufio"
	"context"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"sync/atomic"
	"time"
)

// Transport-only SSE fan-out hub for desktop windows.
//
// Desktop web views share one 6-connection-per-origin HTTP/1.1 pool across all
// windows of the app, so opening 5+ windows with per-window fetch() GET /events
// streams exhausts the pool and deadlocks API reads. This hub owns one Go
// GET /events stream per (normalized URL, password) and forwards raw SSE frames
// and lifecycle notifications to each subscribed desktop window via sendTo.
//
// Go stays domain-blind: it parses only SSE framing (event:, data:, id:,
// comments) and never decodes Marasi JSON payloads or holds domain state.
// Mobile and -tags server builds keep using frontend FetchEventSource directly.

const (
	serviceEventsEventName = "service-events"

	// defaultEventsIdleTimeout bounds silence on an open upstream SSE stream.
	// Marasi sends `: heartbeat` every 15 s, so 40 s tolerates a delayed packet
	// while detecting a silently dead socket. Reset on open and on every byte
	// read from the stream, including comments.
	defaultEventsIdleTimeout = 40 * time.Second

	// defaultEventsConnectTimeout bounds dialing and waiting for HTTP headers
	// on GET /events so a blackholed host fails instead of hanging forever.
	defaultEventsConnectTimeout = 15 * time.Second

	// Bounded raw-frame history per shared upstream stream, used to catch up a
	// late-joining resuming window without opening a second upstream stream.
	defaultEventsHistoryMaxEvents = 256
	defaultEventsHistoryMaxBytes  = 4 << 20 // 4 MiB

	// Per-window outgoing queue size. Always larger than historyMaxEvents so a
	// late-join replay never overflows a fresh subscriber. The last slot is
	// reserved for a terminal error notification if a slow window falls behind.
	defaultEventsSubscriberQueue = 1024
)

var errEventsRelayUnavailable = errors.New("shared service event relay is only available in desktop windows")

// serviceEventMessage is one transport notification from the Go SSE hub to a
// subscribed desktop window.
type serviceEventMessage struct {
	SubID       string `json:"subId"`
	Kind        string `json:"kind"`                  // "open", "frame", "error"
	Type        string `json:"type,omitempty"`        // SSE event name ("frame")
	Data        string `json:"data,omitempty"`        // raw SSE data text ("frame")
	LastEventID string `json:"lastEventId,omitempty"` // SSE lastEventId ("frame")
	Status      int    `json:"status,omitempty"`      // HTTP status on refusal ("error", 0 when none)
}

type eventsStreamKey struct {
	url      string
	password string
}

type relayFrame struct {
	eventType   string
	data        string
	lastEventID string
	explicitID  bool
}

type relayStreamState int

const (
	relayStreamOpening relayStreamState = iota
	relayStreamOpen
)

type relayStream struct {
	key             eventsStreamKey
	dialLastEventID string
	ctx             context.Context
	cancel          context.CancelFunc

	state         relayStreamState
	closed        bool
	lastEventID   string
	historyBaseID string
	history       []relayFrame
	historyBytes  int
	subs          map[uint]*relaySubscriber
}

type relaySubscriber struct {
	windowID     uint
	subID        string
	stream       *relayStream
	wantResumeID string

	out     chan serviceEventMessage
	closed  bool
	stopped atomic.Bool
}

// eventsRelay fans out shared upstream GET /events streams to desktop windows.
// Zero value is ready to use.
type eventsRelay struct {
	mu       sync.Mutex
	closed   bool
	streams  map[eventsStreamKey]*relayStream
	byWindow map[uint]*relaySubscriber

	// Test/configuration overrides; zero values use the defaults above.
	httpClient       *http.Client
	sharedHTTPClient *http.Client
	idleTimeout      time.Duration
	connectTimeout   time.Duration
	historyMaxEvents int
	historyMaxBytes  int
	subscriberQueue  int
}

// SubscribeServiceEvents subscribes the calling desktop window to the shared
// upstream GET /events stream for (rawURL, password), optionally resuming after
// lastEventID. Raw SSE frames and open/error lifecycle notifications arrive on
// the calling window's "service-events" Wails event tagged with subID.
func (a *App) SubscribeServiceEvents(ctx context.Context, subID, rawURL, password, lastEventID string) error {
	if !windowsOffered {
		return errEventsRelayUnavailable
	}
	windowID := callingWindow(ctx)
	if windowID == noWindow {
		return errEventsRelayUnavailable
	}
	if subID == "" {
		return errors.New("subscription id is required")
	}
	normalizedURL, err := normalizeEventsURL(rawURL)
	if err != nil {
		return err
	}
	parentCtx := a.ctx
	if parentCtx == nil {
		parentCtx = context.Background()
	}
	return a.eventsRelay.subscribe(parentCtx, a.sendTo, windowID, subID, eventsStreamKey{
		url:      normalizedURL,
		password: password,
	}, strings.TrimSpace(lastEventID))
}

// UnsubscribeServiceEvents detaches the calling desktop window's subscription
// matching subID (or any subscription when subID is empty) and closes the
// upstream GET /events stream if no other windows remain on it.
func (a *App) UnsubscribeServiceEvents(ctx context.Context, subID string) {
	windowID := callingWindow(ctx)
	if windowID == noWindow {
		return
	}
	a.eventsRelay.unsubscribe(windowID, subID)
}

// normalizeEventsURL canonicalizes a service or /events URL so windows using
// equivalent spellings share one upstream stream. Passwords are never part of
// the URL or any returned error.
func normalizeEventsURL(raw string) (string, error) {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return "", errors.New("service events url is required")
	}
	u, err := url.Parse(trimmed)
	if err != nil {
		return "", fmt.Errorf("invalid service events url: %w", err)
	}
	scheme := strings.ToLower(u.Scheme)
	if scheme != "http" && scheme != "https" {
		return "", fmt.Errorf("unsupported service events scheme %q", u.Scheme)
	}
	host := strings.ToLower(u.Hostname())
	if host == "" {
		return "", errors.New("service events url has no host")
	}
	port := u.Port()
	if (scheme == "http" && port == "80") || (scheme == "https" && port == "443") {
		port = ""
	}
	if port != "" {
		u.Host = net.JoinHostPort(host, port)
	} else if strings.Contains(host, ":") {
		u.Host = "[" + host + "]"
	} else {
		u.Host = host
	}
	u.Scheme = scheme
	u.User = nil
	u.Fragment = ""

	path := strings.TrimRight(u.Path, "/")
	switch {
	case path == "":
		u.Path = "/events"
	case strings.HasSuffix(path, "/events"):
		u.Path = path
	default:
		u.Path = path + "/events"
	}
	u.RawPath = ""

	if u.RawQuery != "" {
		q := u.Query()
		q.Del("last_event_id")
		u.RawQuery = q.Encode()
	}
	return u.String(), nil
}

func (r *eventsRelay) client() *http.Client {
	if r.httpClient != nil {
		return r.httpClient
	}
	if r.sharedHTTPClient == nil {
		// Direct connection with keep-alives disabled: each SSE stream is
		// long-lived, must never route through Marasi's own MITM proxy, and on
		// reconnect must dial a fresh socket rather than reusing a dead one.
		r.sharedHTTPClient = &http.Client{
			Transport: &http.Transport{
				Proxy:               nil,
				DisableKeepAlives:   true,
				DialContext:         (&net.Dialer{Timeout: 10 * time.Second, KeepAlive: 30 * time.Second}).DialContext,
				TLSHandshakeTimeout: 10 * time.Second,
			},
		}
	}
	return r.sharedHTTPClient
}

func (r *eventsRelay) getIdleTimeout() time.Duration {
	if r.idleTimeout > 0 {
		return r.idleTimeout
	}
	return defaultEventsIdleTimeout
}

func (r *eventsRelay) getConnectTimeout() time.Duration {
	if r.connectTimeout > 0 {
		return r.connectTimeout
	}
	return defaultEventsConnectTimeout
}

func (r *eventsRelay) getHistoryLimits() (int, int) {
	maxEvents := r.historyMaxEvents
	if maxEvents <= 0 {
		maxEvents = defaultEventsHistoryMaxEvents
	}
	maxBytes := r.historyMaxBytes
	if maxBytes <= 0 {
		maxBytes = defaultEventsHistoryMaxBytes
	}
	return maxEvents, maxBytes
}

func (r *eventsRelay) getSubscriberQueue() int {
	if r.subscriberQueue > 1 {
		return r.subscriberQueue
	}
	return defaultEventsSubscriberQueue
}

func (r *eventsRelay) subscribe(
	parentCtx context.Context,
	send func(uint, string, ...any),
	windowID uint,
	subID string,
	key eventsStreamKey,
	lastEventID string,
) error {
	r.mu.Lock()
	if r.closed {
		r.mu.Unlock()
		return errors.New("service events relay is closed")
	}
	if r.streams == nil {
		r.streams = make(map[eventsStreamKey]*relayStream)
	}
	if r.byWindow == nil {
		r.byWindow = make(map[uint]*relaySubscriber)
	}

	// Replace any previous subscription owned by this window.
	if old := r.byWindow[windowID]; old != nil {
		r.detachSubscriberLocked(old, true)
	}

	queueSize := r.getSubscriberQueue()
	sub := &relaySubscriber{
		windowID:     windowID,
		subID:        subID,
		wantResumeID: lastEventID,
		out:          make(chan serviceEventMessage, queueSize),
	}

	s := r.streams[key]
	startStream := false
	if s == nil {
		streamCtx, cancel := context.WithCancel(parentCtx)
		s = &relayStream{
			key:             key,
			dialLastEventID: lastEventID,
			ctx:             streamCtx,
			cancel:          cancel,
			state:           relayStreamOpening,
			subs:            make(map[uint]*relaySubscriber),
		}
		r.streams[key] = s
		startStream = true
	}

	sub.stream = s
	s.subs[windowID] = sub
	r.byWindow[windowID] = sub

	if s.state == relayStreamOpen {
		r.enqueueLateJoinLocked(s, sub, lastEventID)
	}

	client := r.client()
	idleTimeout := r.getIdleTimeout()
	connectTimeout := r.getConnectTimeout()
	r.mu.Unlock()

	go runRelaySender(sub, send)
	if startStream {
		go r.runStream(s, client, connectTimeout, idleTimeout)
	}
	return nil
}

// enqueueLateJoinLocked queues the immediate open notification and any missed
// frames (or a synthetic stream.reset) for a window joining an already-open
// shared stream. Caller holds r.mu.
//
// Late-joiner resume rule:
//   - Fresh join (lastEventID == ""): open immediately, then live frames.
//   - Caught up (lastEventID == s.lastEventID): open immediately, then live frames.
//   - In-buffer resume (lastEventID == s.historyBaseID or matches an explicit id
//     in s.history): open immediately, replay all strictly newer buffered frames
//     in order, then live frames.
//   - Outside buffer (evicted, older than stream start, or unknown): open
//     immediately, send synthetic stream.reset {"reason":"expired"} carrying
//     s.lastEventID so the window resyncs in place without opening a second
//     upstream stream, then live frames.
func (r *eventsRelay) enqueueLateJoinLocked(s *relayStream, sub *relaySubscriber, lastEventID string) {
	sub.wantResumeID = ""
	r.enqueueLocked(sub, serviceEventMessage{SubID: sub.subID, Kind: "open"})
	if lastEventID == "" {
		return
	}
	if s.lastEventID != "" && lastEventID == s.lastEventID {
		return
	}
	if replay, ok := s.replayAfter(lastEventID); ok {
		for _, frame := range replay {
			r.enqueueLocked(sub, serviceEventMessage{
				SubID:       sub.subID,
				Kind:        "frame",
				Type:        frame.eventType,
				Data:        frame.data,
				LastEventID: frame.lastEventID,
			})
		}
		return
	}
	r.enqueueLocked(sub, serviceEventMessage{
		SubID:       sub.subID,
		Kind:        "frame",
		Type:        "stream.reset",
		Data:        `{"reason":"expired"}`,
		LastEventID: s.lastEventID,
	})
}

// replayAfter returns all buffered frames strictly following lastEventID when
// the stream's history contiguously covers lastEventID.
func (s *relayStream) replayAfter(lastEventID string) ([]relayFrame, bool) {
	if s.historyBaseID != "" && lastEventID == s.historyBaseID {
		return s.history, true
	}
	for i := len(s.history) - 1; i >= 0; i-- {
		if s.history[i].explicitID && s.history[i].lastEventID == lastEventID {
			return s.history[i+1:], true
		}
	}
	return nil, false
}

func (r *eventsRelay) unsubscribe(windowID uint, subID string) {
	r.mu.Lock()
	defer r.mu.Unlock()
	sub := r.byWindow[windowID]
	if sub == nil {
		return
	}
	if subID != "" && sub.subID != subID {
		return
	}
	r.detachSubscriberLocked(sub, true)
}

func (r *eventsRelay) windowClosed(windowID uint) {
	r.unsubscribe(windowID, "")
}

func (r *eventsRelay) close() {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.closed {
		return
	}
	r.closed = true
	for _, sub := range r.byWindow {
		sub.stopped.Store(true)
		if !sub.closed {
			sub.closed = true
			close(sub.out)
		}
	}
	r.byWindow = nil
	for _, s := range r.streams {
		s.closed = true
		s.subs = nil
		s.cancel()
	}
	r.streams = nil
}

// detachSubscriberLocked removes sub from its stream and window table, stopping
// its sender goroutine and cancelling the upstream stream if no subscribers
// remain. Caller holds r.mu.
func (r *eventsRelay) detachSubscriberLocked(sub *relaySubscriber, stopImmediately bool) {
	if r.byWindow[sub.windowID] == sub {
		delete(r.byWindow, sub.windowID)
	}
	if stopImmediately {
		sub.stopped.Store(true)
	}
	if !sub.closed {
		sub.closed = true
		close(sub.out)
	}
	s := sub.stream
	if s == nil {
		return
	}
	if s.subs[sub.windowID] == sub {
		delete(s.subs, sub.windowID)
	}
	if len(s.subs) == 0 && !s.closed {
		s.closed = true
		if r.streams[s.key] == s {
			delete(r.streams, s.key)
		}
		s.cancel()
	}
}

// enqueueLocked appends msg to sub.out if space remains, reserving the final
// slot for a terminal error if a stalled window fills its queue. Caller holds r.mu.
func (r *eventsRelay) enqueueLocked(sub *relaySubscriber, msg serviceEventMessage) {
	if sub.closed {
		return
	}
	if len(sub.out) >= cap(sub.out)-1 {
		// Stalled subscriber: deliver terminal error in the reserved last slot
		// and detach only this window so healthy windows keep streaming.
		select {
		case sub.out <- serviceEventMessage{SubID: sub.subID, Kind: "error"}:
		default:
		}
		r.detachSubscriberLocked(sub, false)
		return
	}
	sub.out <- msg
}

func runRelaySender(sub *relaySubscriber, send func(uint, string, ...any)) {
	for msg := range sub.out {
		if sub.stopped.Load() {
			return
		}
		send(sub.windowID, serviceEventsEventName, msg)
	}
}

func (r *eventsRelay) runStream(s *relayStream, client *http.Client, connectTimeout, idleTimeout time.Duration) {
	reqCtx, reqCancel := context.WithCancel(s.ctx)
	defer reqCancel()

	req, err := http.NewRequestWithContext(reqCtx, http.MethodGet, s.key.url, nil)
	if err != nil {
		r.failStream(s, 0)
		return
	}
	req.Header.Set("Accept", "text/event-stream")
	if s.key.password != "" {
		req.Header.Set("Authorization", "Bearer "+s.key.password)
	}
	if s.dialLastEventID != "" {
		req.Header.Set("Last-Event-ID", s.dialLastEventID)
	}

	connectTimer := time.AfterFunc(connectTimeout, reqCancel)
	resp, err := client.Do(req)
	connectTimer.Stop()
	if err != nil {
		r.failStream(s, 0)
		return
	}
	defer resp.Body.Close()

	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		r.failStream(s, resp.StatusCode)
		return
	}

	if !r.markStreamOpen(s) {
		return
	}

	// Idle heartbeat watchdog: started on open and reset on every byte chunk
	// read from the stream (including `: heartbeat` comments). Cancelling
	// reqCtx cleanly unblocks resp.Body.Read without racing with Body.Close.
	idleTimer := time.AfterFunc(idleTimeout, reqCancel)
	defer idleTimer.Stop()

	reader := newSSELineReader(&idleResetReader{
		r: resp.Body,
		reset: func() {
			idleTimer.Reset(idleTimeout)
		},
	})

	eventType := "message"
	var dataLines []string
	lastEventID := ""
	hasExplicitID := false
	firstLine := true

	for {
		line, err := reader.readLine()
		if err != nil {
			r.failStream(s, 0)
			return
		}
		if firstLine {
			firstLine = false
			line = strings.TrimPrefix(line, "\uFEFF")
		}
		if line == "" {
			if len(dataLines) > 0 {
				frame := relayFrame{
					eventType:   eventType,
					data:        strings.Join(dataLines, "\n"),
					lastEventID: lastEventID,
					explicitID:  hasExplicitID,
				}
				if !r.deliverFrame(s, frame) {
					return
				}
			}
			eventType = "message"
			dataLines = dataLines[:0]
			hasExplicitID = false
			continue
		}
		if strings.HasPrefix(line, ":") {
			continue
		}
		field, value, hasColon := strings.Cut(line, ":")
		if hasColon && strings.HasPrefix(value, " ") {
			value = value[1:]
		}
		switch field {
		case "event":
			eventType = value
		case "data":
			dataLines = append(dataLines, value)
		case "id":
			if !strings.ContainsRune(value, '\x00') {
				lastEventID = value
				hasExplicitID = true
			}
		}
	}
}

func (r *eventsRelay) markStreamOpen(s *relayStream) bool {
	r.mu.Lock()
	defer r.mu.Unlock()
	if s.closed || r.closed {
		return false
	}
	s.state = relayStreamOpen
	s.historyBaseID = s.dialLastEventID
	for _, sub := range s.subs {
		r.enqueueLocked(sub, serviceEventMessage{SubID: sub.subID, Kind: "open"})
		if sub.wantResumeID != "" && sub.wantResumeID != s.dialLastEventID {
			sub.wantResumeID = ""
			r.enqueueLocked(sub, serviceEventMessage{
				SubID:       sub.subID,
				Kind:        "frame",
				Type:        "stream.reset",
				Data:        `{"reason":"expired"}`,
				LastEventID: s.lastEventID,
			})
		}
	}
	return len(s.subs) > 0
}

func (r *eventsRelay) deliverFrame(s *relayStream, frame relayFrame) bool {
	r.mu.Lock()
	defer r.mu.Unlock()
	if s.closed || r.closed {
		return false
	}
	if frame.explicitID {
		s.lastEventID = frame.lastEventID
	} else {
		frame.lastEventID = s.lastEventID
	}

	if frame.eventType == "stream.reset" {
		s.history = nil
		s.historyBytes = 0
		if frame.explicitID {
			s.historyBaseID = frame.lastEventID
		} else {
			s.historyBaseID = ""
		}
		for _, sub := range s.subs {
			if sub.wantResumeID != "" && sub.wantResumeID == s.dialLastEventID {
				sub.wantResumeID = ""
				r.enqueueLocked(sub, serviceEventMessage{
					SubID:       sub.subID,
					Kind:        "frame",
					Type:        frame.eventType,
					Data:        frame.data,
					LastEventID: frame.lastEventID,
				})
			}
		}
		return len(s.subs) > 0
	}

	r.appendHistoryLocked(s, frame)
	for _, sub := range s.subs {
		r.enqueueLocked(sub, serviceEventMessage{
			SubID:       sub.subID,
			Kind:        "frame",
			Type:        frame.eventType,
			Data:        frame.data,
			LastEventID: frame.lastEventID,
		})
	}
	return len(s.subs) > 0
}

func (r *eventsRelay) appendHistoryLocked(s *relayStream, frame relayFrame) {
	maxEvents, maxBytes := r.getHistoryLimits()
	frameBytes := len(frame.eventType) + len(frame.data) + len(frame.lastEventID)
	if frameBytes > maxBytes {
		s.history = nil
		s.historyBytes = 0
		s.historyBaseID = ""
		return
	}
	s.history = append(s.history, frame)
	s.historyBytes += frameBytes
	for len(s.history) > maxEvents || s.historyBytes > maxBytes {
		evicted := s.history[0]
		s.history[0] = relayFrame{}
		s.history = s.history[1:]
		s.historyBytes -= len(evicted.eventType) + len(evicted.data) + len(evicted.lastEventID)
		if evicted.explicitID {
			s.historyBaseID = evicted.lastEventID
		} else {
			s.historyBaseID = ""
		}
	}
}

func (r *eventsRelay) failStream(s *relayStream, status int) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if s.closed {
		return
	}
	s.closed = true
	if r.streams[s.key] == s {
		delete(r.streams, s.key)
	}
	subs := s.subs
	s.subs = nil
	for _, sub := range subs {
		if r.byWindow[sub.windowID] == sub {
			delete(r.byWindow, sub.windowID)
		}
		if !sub.closed {
			select {
			case sub.out <- serviceEventMessage{SubID: sub.subID, Kind: "error", Status: status}:
			default:
			}
			sub.closed = true
			close(sub.out)
		}
	}
	s.cancel()
}

// idleResetReader resets the idle watchdog whenever any bytes arrive from r.
type idleResetReader struct {
	r     io.Reader
	reset func()
}

func (ir *idleResetReader) Read(p []byte) (int, error) {
	n, err := ir.r.Read(p)
	if n > 0 && ir.reset != nil {
		ir.reset()
	}
	return n, err
}

// sseLineReader reads lines delimited by \n, \r\n, or bare \r with no fixed
// token size limit (unlike bufio.Scanner's 64 KiB cap) and without blocking on
// a lookahead byte after \r.
type sseLineReader struct {
	br        *bufio.Reader
	pendingCR bool
	buf       []byte
}

func newSSELineReader(r io.Reader) *sseLineReader {
	return &sseLineReader{br: bufio.NewReaderSize(r, 4096)}
}

func (lr *sseLineReader) readLine() (string, error) {
	lr.buf = lr.buf[:0]
	for {
		b, err := lr.br.ReadByte()
		if err != nil {
			if len(lr.buf) > 0 && errors.Is(err, io.EOF) {
				return string(lr.buf), nil
			}
			return "", err
		}
		if lr.pendingCR {
			lr.pendingCR = false
			if b == '\n' {
				continue
			}
		}
		if b == '\n' {
			return string(lr.buf), nil
		}
		if b == '\r' {
			lr.pendingCR = true
			return string(lr.buf), nil
		}
		lr.buf = append(lr.buf, b)
	}
}
