//go:build viewcheck && !server && !android && !ios

package main

import (
	"errors"
	"fmt"
	"net/http"
	"os"
	"runtime"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/wailsapp/wails/v3/pkg/application"
)

// The check of the interfaces' own views, in a real window of this system's:
// scripts/check-views.sh. The compiler can't check what they call.

var checkWindow application.Window

func init() { runtime.LockOSThread() }

// The app keeps the main thread, so the tests run beside it.
func TestMain(m *testing.M) {
	app := application.New(application.Options{
		Name: "Marasi view check",
		Assets: application.AssetOptions{Handler: http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
			w.Header().Set("Content-Type", "text/html")
			fmt.Fprint(w, checkPage)
		})},
	})
	checkWindow = app.Window.NewWithOptions(application.WebviewWindowOptions{Width: 700, Height: 560, BackgroundColour: windowColour})
	go func() {
		time.Sleep(time.Second)
		os.Exit(m.Run())
	}()
	if err := app.Run(); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}

// The app's page: red, but for a see-through part where the view goes, which a
// blue box lies in.
const checkPage = `<!doctype html><style>html,body{margin:0;background:transparent;overflow:hidden}
#top{height:100px;background:#e00}#left{position:fixed;top:100px;bottom:0;left:400px;right:0;background:#e00}#below{position:fixed;top:400px;bottom:0;left:0;width:400px;background:#e00}
#box{position:fixed;left:50px;top:150px;width:100px;height:100px;background:#00e}</style><div id=top></div><div id=left></div><div id=below></div><div id=box></div>`

// A view's page: green, says what it hears, and hangs when told to.
const checkView = `<!doctype html><body style="margin:0;background:#0b0"><script>
const apple = window.webkit?.messageHandlers, port = window.chrome?.webview, out = apple?.marasi ?? port;
const hear = (text) => { if (text === "hang") for (;;); out.postMessage("heard " + text); };
if (apple) (async () => { for (;;) for (const text of JSON.parse(await apple.marasiNext.postMessage("key"))) hear(text); })();
else port.addEventListener("message", ({ data }) => hear(data));
out.postMessage("up");
</script>`

// heardTexts is what a view said.
type heardTexts struct {
	mu    sync.Mutex
	texts []string
}

func (h *heardTexts) hear(text string) {
	h.mu.Lock()
	defer h.mu.Unlock()
	h.texts = append(h.texts, text)
}

func (h *heardTexts) has(text string) func() error {
	return func() error {
		h.mu.Lock()
		defer h.mu.Unlock()
		if !slices.Contains(h.texts, text) {
			return fmt.Errorf("didn't say %q, only %q", text, h.texts)
		}
		return nil
	}
}

// soon fails t unless check is nil within a while.
func soon(t *testing.T, what string, check func() error) {
	t.Helper()
	var err error
	for end := time.Now().Add(15 * time.Second); time.Now().Before(end); time.Sleep(100 * time.Millisecond) {
		if err = check(); err == nil {
			return
		}
	}
	t.Fatalf("%s: %v", what, err)
}

func openCheckView(t *testing.T, page string) (nativeView, *heardTexts, <-chan struct{}) {
	t.Helper()
	heard := &heardTexts{}
	gone := make(chan struct{}, 1)
	view, err := openNativeView(checkWindow, "key", page, heard.hear, func() {
		select {
		case gone <- struct{}{}:
		default:
		}
	})
	if err != nil {
		t.Fatal(err)
	}
	return view, heard, gone
}

// sees is whether the window shows these colours, each "red", "green" or
// "blue", at the view's middle right and at the box.
func sees(view, box string) func() error {
	return func() error {
		gotView, err := colourAt(300, 300)
		if err != nil {
			return err
		}
		gotBox, err := colourAt(100, 200)
		if err != nil {
			return err
		}
		if gotView != view || gotBox != box {
			return fmt.Errorf("saw %s with %s in the box, not %s with %s", gotView, gotBox, view, box)
		}
		return nil
	}
}

// colourName is the channel that stands out, "" for none.
func colourName(r, g, b uint8) string {
	for name, c := range map[string][3]int{"red": {int(r), int(g), int(b)}, "green": {int(g), int(r), int(b)}, "blue": {int(b), int(r), int(g)}} {
		if c[0] > 120 && c[0] > 2*c[1] && c[0] > 2*c[2] {
			return name
		}
	}
	return fmt.Sprintf("(%d %d %d)", r, g, b)
}

func TestInterfaceViews(t *testing.T) {
	soon(t, "the app's page shows", func() error {
		if got, err := colourAt(600, 50); err != nil || got != "red" {
			return errors.Join(err, fmt.Errorf("saw %s", got))
		}
		return nil
	})
	view, heard, _ := openCheckView(t, checkView)
	defer view.close()
	width := checkPageWidth()
	soon(t, "it runs", heard.has("up"))
	view.say("hello")
	soon(t, "it hears", heard.has("heard hello"))

	at := ViewPlace{X: 0, Y: 100, Width: 400, Height: 300, Page: width}
	at.Shown = true
	view.place(at)
	soon(t, "it is over the page", sees("green", "green"))
	at.Holes = [][4]float64{{50, 50, 150, 150}}
	view.place(at)
	soon(t, "a hole shows the page", sees("green", "blue"))
	at.Shown, at.Holes = false, nil
	view.place(at)
	soon(t, "the page is over it, and see-through", sees("green", "blue"))

	stuck, stuckHeard, _ := openCheckView(t, strings.Replace(checkView, "#0b0", "#fff", 1))
	soon(t, "a second one runs", stuckHeard.has("up"))
	under := at
	stuck.place(under)
	time.Sleep(500 * time.Millisecond)
	soon(t, "one that never showed stays behind it", sees("green", "blue"))
	at.Shown = true
	view.place(at)
	soon(t, "it is over the page again", sees("green", "green"))

	stuck.say("hang")
	time.Sleep(500 * time.Millisecond)
	began := time.Now()
	stuck.close()
	application.InvokeSync(func() {})
	if took := time.Since(began); took > 2*time.Second {
		t.Errorf("closing one that hangs held the app up for %v", took)
	}
	view.say("still here")
	soon(t, "the first goes on", heard.has("heard still here"))
	soon(t, "the first still shows", sees("green", "green"))

	// Killing a view's renderer process detaches it immediately (no blank white
	// view left over the page) and fires the termination callback without
	// affecting other views.
	at.Shown = false
	view.place(at)
	soon(t, "the first goes behind the page", sees("green", "blue"))
	dying, dyingHeard, dyingGone := openCheckView(t, strings.Replace(checkView, "#0b0", "#00e", 1))
	defer dying.close()
	soon(t, "a third one runs", dyingHeard.has("up"))
	at.Shown = true
	dying.place(at)
	soon(t, "the third is over the page", sees("blue", "blue"))
	terminateCheckView(t, dying)
	select {
	case <-dyingGone:
	case <-time.After(15 * time.Second):
		t.Fatal("renderer termination callback did not fire")
	}
	soon(t, "the dead view is gone and the page shows through again", sees("green", "blue"))
	view.place(at)
	soon(t, "the first shows over the page again", sees("green", "green"))
	view.say("after crash")
	soon(t, "the first still answers after another view's renderer dies", heard.has("heard after crash"))
}
