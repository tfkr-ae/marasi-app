package main

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

func requireDesktopRelay(t *testing.T) {
	t.Helper()
	if !windowsOffered {
		t.Skip("shared service event relay only runs on desktop builds")
	}
}

func waitForCondition(t *testing.T, timeout time.Duration, check func() bool, msg string) {
	t.Helper()
	deadline := time.Now().Add(timeout)
	for time.Now().Before(deadline) {
		if check() {
			return
		}
		time.Sleep(5 * time.Millisecond)
	}
	t.Fatal(msg)
}

func relayMessagesFor(windows *fakeWindows, windowID uint) []serviceEventMessage {
	var out []serviceEventMessage
	for _, ev := range windows.sentNamed(serviceEventsEventName) {
		if ev.window != windowID || len(ev.data) != 1 {
			continue
		}
		if msg, ok := ev.data[0].(serviceEventMessage); ok {
			out = append(out, msg)
		}
	}
	return out
}

func TestNormalizeEventsURL(t *testing.T) {
	same := []string{
		"http://127.0.0.1:51391",
		"http://127.0.0.1:51391/",
		"http://127.0.0.1:51391/events",
		"http://127.0.0.1:51391/events/",
		"http://127.0.0.1:51391/events?last_event_id=run.41",
		"HTTP://127.0.0.1:51391/events#frag",
		"  http://127.0.0.1:51391/events  ",
	}
	for _, raw := range same {
		got, err := normalizeEventsURL(raw)
		if err != nil {
			t.Fatalf("normalizeEventsURL(%q) error = %v", raw, err)
		}
		if got != "http://127.0.0.1:51391/events" {
			t.Fatalf("normalizeEventsURL(%q) = %q, want http://127.0.0.1:51391/events", raw, got)
		}
	}

	cases := [][2]string{
		{"http://example.com:80/events", "http://example.com/events"},
		{"https://EXAMPLE.COM:443/", "https://example.com/events"},
		{"http://host:8080/marasi", "http://host:8080/marasi/events"},
		{"http://host:8080/marasi/events/", "http://host:8080/marasi/events"},
		{"http://[::1]:51391", "http://[::1]:51391/events"},
	}
	for _, tc := range cases {
		got, err := normalizeEventsURL(tc[0])
		if err != nil {
			t.Fatalf("normalizeEventsURL(%q) error = %v", tc[0], err)
		}
		if got != tc[1] {
			t.Fatalf("normalizeEventsURL(%q) = %q, want %q", tc[0], got, tc[1])
		}
	}

	for _, bad := range []string{"", "   ", "ftp://127.0.0.1:9/events", "http:///events", "://bad"} {
		if _, err := normalizeEventsURL(bad); err == nil {
			t.Fatalf("expected error for %q", bad)
		}
	}
}

func TestEventsRelaySharesOneStreamAcrossEightWindowsAndClosesOnLastLeave(t *testing.T) {
	requireDesktopRelay(t)
	var upstreamCount atomic.Int32
	var gotAuth atomic.Value
	var gotAccept atomic.Value
	chunks := make(chan string, 32)
	streamDone := make(chan struct{}, 4)

	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		upstreamCount.Add(1)
		gotAuth.Store(r.Header.Get("Authorization"))
		gotAccept.Store(r.Header.Get("Accept"))
		w.Header().Set("Content-Type", "text/event-stream")
		flusher := w.(http.Flusher)
		fmt.Fprint(w, ": connected\n\n")
		flusher.Flush()
		for {
			select {
			case <-r.Context().Done():
				streamDone <- struct{}{}
				return
			case chunk, ok := <-chunks:
				if !ok {
					streamDone <- struct{}{}
					return
				}
				fmt.Fprint(w, chunk)
				flusher.Flush()
			}
		}
	}))
	defer server.Close()

	app := newTestApp(t)
	defer app.eventsRelay.close()
	windows := withWindows(app)

	var ids []uint
	for range 8 {
		ids = append(ids, windows.open(WindowSpec{}))
	}

	// Subscribe all 8 windows concurrently with equivalent URL spellings.
	urlVariants := []string{
		server.URL,
		server.URL + "/",
		server.URL + "/events",
		server.URL + "/events/",
	}
	var wg sync.WaitGroup
	for i, id := range ids {
		wg.Add(1)
		go func(i int, id uint) {
			defer wg.Done()
			if err := app.SubscribeServiceEvents(from(id), fmt.Sprintf("sub-%d", id), urlVariants[i%len(urlVariants)], "s3cret", ""); err != nil {
				t.Errorf("SubscribeServiceEvents window %d: %v", id, err)
			}
		}(i, id)
	}
	wg.Wait()

	for _, id := range ids {
		waitForCondition(t, 2*time.Second, func() bool {
			msgs := relayMessagesFor(windows, id)
			return len(msgs) >= 1 && msgs[0].Kind == "open"
		}, fmt.Sprintf("window %d never received open", id))
	}

	if got := upstreamCount.Load(); got != 1 {
		t.Fatalf("expected exactly 1 upstream GET /events, got %d", got)
	}
	if got := gotAuth.Load(); got != "Bearer s3cret" {
		t.Fatalf("Authorization = %v, want Bearer s3cret", got)
	}
	if got := gotAccept.Load(); got != "text/event-stream" {
		t.Fatalf("Accept = %v, want text/event-stream", got)
	}

	largePayload := `{"blob":"` + strings.Repeat("a", 80_000) + `"}`
	chunks <- ": heartbeat\n\n"
	chunks <- "event: log.added\nid: r1.1\ndata: {\"a\":1}\ndata: {\"b\":2}\n\n"
	chunks <- "event: traffic.request\r\nid: r1.2\r\ndata: " + largePayload + "\r\n\r\n"
	chunks <- "event: rig.log\rdata: {\"msg\":\"no-id\"}\r\r"

	for _, id := range ids {
		waitForCondition(t, 2*time.Second, func() bool {
			return len(relayMessagesFor(windows, id)) >= 4
		}, fmt.Sprintf("window %d did not receive all 3 frames", id))
		msgs := relayMessagesFor(windows, id)
		if msgs[1].Type != "log.added" || msgs[1].Data != "{\"a\":1}\n{\"b\":2}" || msgs[1].LastEventID != "r1.1" {
			t.Fatalf("window %d frame 1 = %+v", id, msgs[1])
		}
		if msgs[2].Type != "traffic.request" || len(msgs[2].Data) != len(largePayload) || msgs[2].LastEventID != "r1.2" {
			t.Fatalf("window %d frame 2 mismatch: type=%q len=%d id=%q", id, msgs[2].Type, len(msgs[2].Data), msgs[2].LastEventID)
		}
		// An event without an id: line preserves the last id.
		if msgs[3].Type != "rig.log" || msgs[3].Data != `{"msg":"no-id"}` || msgs[3].LastEventID != "r1.2" {
			t.Fatalf("window %d frame 3 = %+v", id, msgs[3])
		}
	}

	// Close 7 of 8 windows: upstream stream must stay alive for the 8th.
	for _, id := range ids[:7] {
		windows.closed(id)
	}
	chunks <- "event: log.added\nid: r1.3\ndata: {\"still\":\"open\"}\n\n"
	lastID := ids[7]
	waitForCondition(t, 2*time.Second, func() bool {
		msgs := relayMessagesFor(windows, lastID)
		return len(msgs) >= 5 && msgs[4].LastEventID == "r1.3"
	}, "8th window did not receive frame after first 7 closed")

	select {
	case <-streamDone:
		t.Fatal("upstream closed while 8th window was still subscribed")
	default:
	}

	// Closing the 8th window must close the upstream GET /events stream.
	windows.closed(lastID)
	select {
	case <-streamDone:
	case <-time.After(2 * time.Second):
		t.Fatal("upstream stream was not closed after last window closed")
	}
}

func TestEventsRelayKeysByPasswordAndReportsAuthFailure(t *testing.T) {
	requireDesktopRelay(t)
	chunks := make(chan string, 8)
	authServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "Bearer good" {
			w.WriteHeader(http.StatusUnauthorized)
			return
		}
		w.Header().Set("Content-Type", "text/event-stream")
		flusher := w.(http.Flusher)
		fmt.Fprint(w, ": connected\n\n")
		flusher.Flush()
		for {
			select {
			case <-r.Context().Done():
				return
			case chunk := <-chunks:
				fmt.Fprint(w, chunk)
				flusher.Flush()
			}
		}
	}))
	defer authServer.Close()

	var sawAuthHeader atomic.Bool
	noPassServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if _, ok := r.Header["Authorization"]; ok {
			sawAuthHeader.Store(true)
		}
		w.Header().Set("Content-Type", "text/event-stream")
		flusher := w.(http.Flusher)
		fmt.Fprint(w, ": connected\n\n")
		flusher.Flush()
		<-r.Context().Done()
	}))
	defer noPassServer.Close()

	app := newTestApp(t)
	defer app.eventsRelay.close()
	windows := withWindows(app)
	wGood := windows.open(WindowSpec{})
	wBad := windows.open(WindowSpec{})
	wNoPass := windows.open(WindowSpec{})

	if err := app.SubscribeServiceEvents(from(wGood), "g1", authServer.URL, "good", ""); err != nil {
		t.Fatal(err)
	}
	waitForCondition(t, 2*time.Second, func() bool {
		msgs := relayMessagesFor(windows, wGood)
		return len(msgs) >= 1 && msgs[0].Kind == "open"
	}, "good window never opened")

	if err := app.SubscribeServiceEvents(from(wBad), "b1", authServer.URL, "wrong", ""); err != nil {
		t.Fatal(err)
	}
	waitForCondition(t, 2*time.Second, func() bool {
		msgs := relayMessagesFor(windows, wBad)
		return len(msgs) == 1 && msgs[0].Kind == "error" && msgs[0].Status == 401
	}, "bad password window did not receive 401 error")

	// Good window stays connected and receives live frames.
	chunks <- "event: log.added\nid: r1.1\ndata: {\"ok\":true}\n\n"
	waitForCondition(t, 2*time.Second, func() bool {
		msgs := relayMessagesFor(windows, wGood)
		return len(msgs) >= 2 && msgs[1].LastEventID == "r1.1"
	}, "good window stopped receiving frames after bad-password attempt")

	if err := app.SubscribeServiceEvents(from(wNoPass), "n1", noPassServer.URL, "", ""); err != nil {
		t.Fatal(err)
	}
	waitForCondition(t, 2*time.Second, func() bool {
		msgs := relayMessagesFor(windows, wNoPass)
		return len(msgs) >= 1 && msgs[0].Kind == "open"
	}, "no-password window never opened")
	if sawAuthHeader.Load() {
		t.Fatal("empty password sent an Authorization header")
	}
}

func TestEventsRelayLateJoinersAndResumeSemantics(t *testing.T) {
	requireDesktopRelay(t)
	var upstreamCount atomic.Int32
	chunks := make(chan string, 32)
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		upstreamCount.Add(1)
		w.Header().Set("Content-Type", "text/event-stream")
		flusher := w.(http.Flusher)
		fmt.Fprint(w, ": connected\n\n")
		flusher.Flush()
		for {
			select {
			case <-r.Context().Done():
				return
			case chunk := <-chunks:
				fmt.Fprint(w, chunk)
				flusher.Flush()
			}
		}
	}))
	defer server.Close()

	app := newTestApp(t)
	defer app.eventsRelay.close()
	app.eventsRelay.historyMaxEvents = 4
	windows := withWindows(app)

	w1 := windows.open(WindowSpec{})
	if err := app.SubscribeServiceEvents(from(w1), "s1", server.URL, "pw", ""); err != nil {
		t.Fatal(err)
	}
	waitForCondition(t, 2*time.Second, func() bool {
		return len(relayMessagesFor(windows, w1)) >= 1
	}, "w1 never opened")

	for i := 1; i <= 5; i++ {
		chunks <- fmt.Sprintf("event: log.added\nid: r1.%d\ndata: {\"n\":%d}\n\n", i, i)
	}
	waitForCondition(t, 2*time.Second, func() bool {
		msgs := relayMessagesFor(windows, w1)
		return len(msgs) == 6 && msgs[5].LastEventID == "r1.5"
	}, "w1 did not receive r1.1..r1.5")

	// 1. Fresh late joiner: open immediately, no replay, no stream.reset.
	wFresh := windows.open(WindowSpec{})
	if err := app.SubscribeServiceEvents(from(wFresh), "sf", server.URL, "pw", ""); err != nil {
		t.Fatal(err)
	}
	// 2. Caught-up late joiner (at r1.5): open immediately, no replay, no reset.
	wCaughtUp := windows.open(WindowSpec{})
	if err := app.SubscribeServiceEvents(from(wCaughtUp), "sc", server.URL, "pw", "r1.5"); err != nil {
		t.Fatal(err)
	}
	// 3. In-buffer late joiner (at r1.3): open + replay r1.4, r1.5.
	wReplay := windows.open(WindowSpec{})
	if err := app.SubscribeServiceEvents(from(wReplay), "sr", server.URL, "pw", "r1.3"); err != nil {
		t.Fatal(err)
	}
	// 4. Evicted-boundary late joiner (at r1.1, evicted into historyBaseID): open + replay r1.2..r1.5.
	wBase := windows.open(WindowSpec{})
	if err := app.SubscribeServiceEvents(from(wBase), "sb", server.URL, "pw", "r1.1"); err != nil {
		t.Fatal(err)
	}
	// 5. Expired/unknown late joiner (at r0.9): open + synthetic stream.reset carrying r1.5.
	wExpired := windows.open(WindowSpec{})
	if err := app.SubscribeServiceEvents(from(wExpired), "se", server.URL, "pw", "r0.9"); err != nil {
		t.Fatal(err)
	}

	// Emit one more live event after all late joiners attached.
	chunks <- "event: log.added\nid: r1.6\ndata: {\"n\":6}\n\n"

	waitForCondition(t, 2*time.Second, func() bool {
		return len(relayMessagesFor(windows, wFresh)) == 2 &&
			len(relayMessagesFor(windows, wCaughtUp)) == 2 &&
			len(relayMessagesFor(windows, wReplay)) == 4 &&
			len(relayMessagesFor(windows, wBase)) == 6 &&
			len(relayMessagesFor(windows, wExpired)) == 3
	}, "late joiners did not receive expected messages")

	if got := upstreamCount.Load(); got != 1 {
		t.Fatalf("expected still 1 upstream GET /events, got %d", got)
	}

	fresh := relayMessagesFor(windows, wFresh)
	if fresh[0].Kind != "open" || fresh[1].LastEventID != "r1.6" {
		t.Fatalf("fresh late joiner got %+v", fresh)
	}

	caughtUp := relayMessagesFor(windows, wCaughtUp)
	if caughtUp[0].Kind != "open" || caughtUp[1].LastEventID != "r1.6" {
		t.Fatalf("caught-up late joiner got %+v", caughtUp)
	}

	replayed := relayMessagesFor(windows, wReplay)
	if replayed[0].Kind != "open" || replayed[1].LastEventID != "r1.4" || replayed[2].LastEventID != "r1.5" || replayed[3].LastEventID != "r1.6" {
		t.Fatalf("in-buffer late joiner got %+v", replayed)
	}

	base := relayMessagesFor(windows, wBase)
	if base[0].Kind != "open" || base[1].LastEventID != "r1.2" || base[5].LastEventID != "r1.6" {
		t.Fatalf("historyBaseID late joiner got %+v", base)
	}

	expired := relayMessagesFor(windows, wExpired)
	if expired[0].Kind != "open" ||
		expired[1].Kind != "frame" || expired[1].Type != "stream.reset" || expired[1].Data != `{"reason":"expired"}` || expired[1].LastEventID != "r1.5" ||
		expired[2].LastEventID != "r1.6" {
		t.Fatalf("expired late joiner got %+v", expired)
	}
}

func TestEventsRelayDropAndDeduplicatedReconnect(t *testing.T) {
	requireDesktopRelay(t)
	var upstreamCount atomic.Int32
	var secondLastEventID atomic.Value
	dropFirst := make(chan struct{})
	chunks2 := make(chan string, 16)

	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		n := upstreamCount.Add(1)
		w.Header().Set("Content-Type", "text/event-stream")
		flusher := w.(http.Flusher)
		fmt.Fprint(w, ": connected\n\n")
		if n == 1 {
			fmt.Fprint(w, "event: log.added\nid: r1.10\ndata: {\"n\":10}\n\n")
			flusher.Flush()
			<-dropFirst
			return
		}
		secondLastEventID.Store(r.Header.Get("Last-Event-ID"))
		fmt.Fprint(w, "event: log.added\nid: r1.11\ndata: {\"n\":11}\n\n")
		flusher.Flush()
		for {
			select {
			case <-r.Context().Done():
				return
			case chunk := <-chunks2:
				fmt.Fprint(w, chunk)
				flusher.Flush()
			}
		}
	}))
	defer server.Close()

	app := newTestApp(t)
	defer app.eventsRelay.close()
	windows := withWindows(app)
	w1, w2, w3 := windows.open(WindowSpec{}), windows.open(WindowSpec{}), windows.open(WindowSpec{})

	if err := app.SubscribeServiceEvents(from(w1), "a1", server.URL, "pw", ""); err != nil {
		t.Fatal(err)
	}
	if err := app.SubscribeServiceEvents(from(w2), "b1", server.URL, "pw", ""); err != nil {
		t.Fatal(err)
	}
	waitForCondition(t, 2*time.Second, func() bool {
		return len(relayMessagesFor(windows, w1)) >= 2 && len(relayMessagesFor(windows, w2)) >= 2
	}, "initial windows did not receive r1.10")

	// Drop the upstream stream: both windows must receive error.
	close(dropFirst)
	waitForCondition(t, 2*time.Second, func() bool {
		m1, m2 := relayMessagesFor(windows, w1), relayMessagesFor(windows, w2)
		return len(m1) == 3 && m1[2].Kind == "error" && len(m2) == 3 && m2[2].Kind == "error"
	}, "windows did not receive drop error")

	// Both windows reconnect concurrently from r1.10 -> deduplicated into 1 upstream.
	var wg sync.WaitGroup
	for _, pair := range []struct {
		id  uint
		sub string
	}{{w1, "a2"}, {w2, "b2"}} {
		wg.Add(1)
		go func(id uint, sub string) {
			defer wg.Done()
			if err := app.SubscribeServiceEvents(from(id), sub, server.URL, "pw", "r1.10"); err != nil {
				t.Errorf("reconnect window %d: %v", id, err)
			}
		}(pair.id, pair.sub)
	}
	wg.Wait()

	waitForCondition(t, 2*time.Second, func() bool {
		m1, m2 := relayMessagesFor(windows, w1), relayMessagesFor(windows, w2)
		return len(m1) == 5 && m1[4].LastEventID == "r1.11" && len(m2) == 5 && m2[4].LastEventID == "r1.11"
	}, "reconnected windows did not receive r1.11")

	// Window 3 reconnects slightly later from r1.10 (matching dialLastEventID/historyBaseID):
	// must get r1.11 replayed cleanly without a synthetic stream.reset.
	if err := app.SubscribeServiceEvents(from(w3), "c2", server.URL, "pw", "r1.10"); err != nil {
		t.Fatal(err)
	}
	waitForCondition(t, 2*time.Second, func() bool {
		m3 := relayMessagesFor(windows, w3)
		return len(m3) == 2 && m3[0].Kind == "open" && m3[1].LastEventID == "r1.11"
	}, "w3 did not replay r1.11 from dialLastEventID base")

	if got := upstreamCount.Load(); got != 2 {
		t.Fatalf("expected 2 total upstream streams (1 initial + 1 deduplicated reconnect), got %d", got)
	}
	if got := secondLastEventID.Load(); got != "r1.10" {
		t.Fatalf("reconnect Last-Event-ID = %v, want r1.10", got)
	}
}

func TestEventsRelayOpeningFreshJoinerDoesNotGetResumersStreamReset(t *testing.T) {
	requireDesktopRelay(t)
	releaseOpen := make(chan struct{})
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		<-releaseOpen
		w.Header().Set("Content-Type", "text/event-stream")
		flusher := w.(http.Flusher)
		fmt.Fprint(w, ": connected\n\n")
		fmt.Fprint(w, "event: stream.reset\nid: new.5\ndata: {\"reason\":\"restarted\"}\n\n")
		fmt.Fprint(w, "event: log.added\nid: new.6\ndata: {\"ok\":true}\n\n")
		flusher.Flush()
		<-r.Context().Done()
	}))
	defer server.Close()

	app := newTestApp(t)
	defer app.eventsRelay.close()
	windows := withWindows(app)
	wResumer := windows.open(WindowSpec{})
	wFresh := windows.open(WindowSpec{})
	wOtherResume := windows.open(WindowSpec{})

	if err := app.SubscribeServiceEvents(from(wResumer), "r1", server.URL, "pw", "old.1"); err != nil {
		t.Fatal(err)
	}
	if err := app.SubscribeServiceEvents(from(wFresh), "f1", server.URL, "pw", ""); err != nil {
		t.Fatal(err)
	}
	if err := app.SubscribeServiceEvents(from(wOtherResume), "o1", server.URL, "pw", "old.2"); err != nil {
		t.Fatal(err)
	}
	close(releaseOpen)

	waitForCondition(t, 2*time.Second, func() bool {
		return len(relayMessagesFor(windows, wResumer)) == 3 &&
			len(relayMessagesFor(windows, wFresh)) == 2 &&
			len(relayMessagesFor(windows, wOtherResume)) == 3
	}, "opening joiners did not receive expected messages")

	resumer := relayMessagesFor(windows, wResumer)
	if resumer[1].Type != "stream.reset" || resumer[1].Data != `{"reason":"restarted"}` || resumer[1].LastEventID != "new.5" || resumer[2].LastEventID != "new.6" {
		t.Fatalf("resumer got %+v", resumer)
	}
	fresh := relayMessagesFor(windows, wFresh)
	if fresh[0].Kind != "open" || fresh[1].Type != "log.added" || fresh[1].LastEventID != "new.6" {
		t.Fatalf("fresh joiner got unexpected stream.reset: %+v", fresh)
	}
	other := relayMessagesFor(windows, wOtherResume)
	if other[1].Type != "stream.reset" || other[1].Data != `{"reason":"expired"}` || other[2].Type != "log.added" || other[2].LastEventID != "new.6" {
		t.Fatalf("mismatched resumer got %+v", other)
	}
}

func TestEventsRelayIdleHeartbeatWatchdog(t *testing.T) {
	requireDesktopRelay(t)
	streamDone := make(chan struct{}, 2)
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/event-stream")
		flusher := w.(http.Flusher)
		fmt.Fprint(w, ": connected\n\n")
		flusher.Flush()

		// Send 6 heartbeats every 35ms (210ms total > 150ms idleTimeout) to prove
		// comment lines reset the watchdog and keep a quiet stream alive.
		for range 6 {
			select {
			case <-r.Context().Done():
				streamDone <- struct{}{}
				return
			case <-time.After(35 * time.Millisecond):
				fmt.Fprint(w, ": heartbeat\n\n")
				flusher.Flush()
			}
		}
		fmt.Fprint(w, "event: log.added\nid: r1.1\ndata: {\"alive\":true}\n\n")
		flusher.Flush()

		// Now go completely silent without closing TCP: idle watchdog must fire.
		<-r.Context().Done()
		streamDone <- struct{}{}
	}))
	defer server.Close()

	app := newTestApp(t)
	defer app.eventsRelay.close()
	app.eventsRelay.idleTimeout = 150 * time.Millisecond
	windows := withWindows(app)
	w1 := windows.open(WindowSpec{})

	if err := app.SubscribeServiceEvents(from(w1), "h1", server.URL, "pw", ""); err != nil {
		t.Fatal(err)
	}

	// Stream must survive past 150ms of heartbeats and deliver log.added.
	waitForCondition(t, 2*time.Second, func() bool {
		msgs := relayMessagesFor(windows, w1)
		return len(msgs) >= 2 && msgs[1].Type == "log.added"
	}, "heartbeat comments failed to keep idle stream alive")

	// Then silence must trigger the idle watchdog, cancelling upstream and
	// reporting an error to the window.
	waitForCondition(t, 2*time.Second, func() bool {
		msgs := relayMessagesFor(windows, w1)
		return len(msgs) >= 3 && msgs[2].Kind == "error" && msgs[2].Status == 0
	}, "idle watchdog did not drop silently stalled stream")

	select {
	case <-streamDone:
	case <-time.After(2 * time.Second):
		t.Fatal("upstream handler context was not cancelled after idle timeout")
	}
}

func TestEventsRelayUnsubscribeSubIDAndSlowWindowIsolation(t *testing.T) {
	requireDesktopRelay(t)
	chunks := make(chan string, 32)
	streamDone := make(chan struct{}, 2)
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/event-stream")
		flusher := w.(http.Flusher)
		fmt.Fprint(w, ": connected\n\n")
		flusher.Flush()
		for {
			select {
			case <-r.Context().Done():
				streamDone <- struct{}{}
				return
			case chunk := <-chunks:
				fmt.Fprint(w, chunk)
				flusher.Flush()
			}
		}
	}))
	defer server.Close()

	app := newTestApp(t)
	defer app.eventsRelay.close()
	app.eventsRelay.subscriberQueue = 4
	windows := withWindows(app)
	wSlow := windows.open(WindowSpec{})
	wFast := windows.open(WindowSpec{})

	// Block wSlow's first delivery until we release it.
	slowEntered := make(chan struct{}, 1)
	releaseSlow := make(chan struct{})
	windows.onSend = func(ev sentEvent) {
		if ev.window == wSlow && ev.name == serviceEventsEventName {
			select {
			case slowEntered <- struct{}{}:
			default:
			}
			<-releaseSlow
		}
	}

	if err := app.SubscribeServiceEvents(from(wSlow), "slow-1", server.URL, "pw", ""); err != nil {
		t.Fatal(err)
	}
	if err := app.SubscribeServiceEvents(from(wFast), "fast-2", server.URL, "pw", ""); err != nil {
		t.Fatal(err)
	}

	select {
	case <-slowEntered:
	case <-time.After(2 * time.Second):
		t.Fatal("slow window never entered send")
	}

	// Wait for wFast to receive open, then send 8 frames one by one as wFast
	// consumes them (so wFast's small 4-slot queue never fills while wSlow is
	// blocked and overflows).
	waitForCondition(t, 2*time.Second, func() bool {
		msgs := relayMessagesFor(windows, wFast)
		return len(msgs) >= 1 && msgs[0].Kind == "open"
	}, "fast window never received open")

	for i := 1; i <= 8; i++ {
		wantID := fmt.Sprintf("r1.%d", i)
		chunks <- fmt.Sprintf("event: log.added\nid: %s\ndata: {\"n\":%d}\n\n", wantID, i)
		waitForCondition(t, 2*time.Second, func() bool {
			msgs := relayMessagesFor(windows, wFast)
			return len(msgs) == i+1 && msgs[i].LastEventID == wantID
		}, fmt.Sprintf("fast window was stalled by slow window on frame %d", i))
	}

	// Releasing slow window reveals its terminal overflow error.
	close(releaseSlow)
	waitForCondition(t, 2*time.Second, func() bool {
		msgs := relayMessagesFor(windows, wSlow)
		return len(msgs) > 0 && msgs[len(msgs)-1].Kind == "error"
	}, "stalled window did not receive overflow error")

	// Mismatched subID must not detach fast window; matching subID closes upstream.
	app.UnsubscribeServiceEvents(from(wFast), "stale-sub-id")
	chunks <- "event: log.added\nid: r1.9\ndata: {\"n\":9}\n\n"
	waitForCondition(t, 2*time.Second, func() bool {
		msgs := relayMessagesFor(windows, wFast)
		return len(msgs) == 10 && msgs[9].LastEventID == "r1.9"
	}, "mismatched UnsubscribeServiceEvents detached active subscription")

	app.UnsubscribeServiceEvents(from(wFast), "fast-2")
	select {
	case <-streamDone:
	case <-time.After(2 * time.Second):
		t.Fatal("matching UnsubscribeServiceEvents did not close upstream")
	}
}

func TestEventsRelayRequiresDesktopWindowAndClosesOnShutdown(t *testing.T) {
	streamDone := make(chan struct{}, 2)
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/event-stream")
		flusher := w.(http.Flusher)
		fmt.Fprint(w, ": connected\n\n")
		flusher.Flush()
		<-r.Context().Done()
		streamDone <- struct{}{}
	}))
	defer server.Close()

	app := newTestApp(t)
	windows := withWindows(app)

	if err := app.SubscribeServiceEvents(t.Context(), "no-win", server.URL, "pw", ""); err == nil {
		t.Fatal("expected error when called without a desktop window context")
	}

	w1 := windows.open(WindowSpec{})
	if !windowsOffered {
		if err := app.SubscribeServiceEvents(from(w1), "s1", server.URL, "pw", ""); err != errEventsRelayUnavailable {
			t.Fatalf("non-desktop build got %v, want %v", err, errEventsRelayUnavailable)
		}
		return
	}
	if err := app.SubscribeServiceEvents(from(w1), "s1", server.URL, "pw", ""); err != nil {
		t.Fatal(err)
	}
	waitForCondition(t, 2*time.Second, func() bool {
		return len(relayMessagesFor(windows, w1)) >= 1
	}, "w1 never opened")

	if err := app.ServiceShutdown(); err != nil {
		t.Fatal(err)
	}
	select {
	case <-streamDone:
	case <-time.After(2 * time.Second):
		t.Fatal("ServiceShutdown did not close upstream SSE stream")
	}
}
