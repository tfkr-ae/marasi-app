package main

import (
	"context"
	"errors"
	"slices"
	"sync"

	"github.com/wailsapp/wails/v3/pkg/application"
)

// Each extension interface runs in a web view of its own, over the page of the
// window it was opened in. Wails has one web view a window, so the app makes
// these itself (interface_view_*.go), on Android in MainActivity. They have
// none of Wails: all a view can do is give the page a text and take one, which
// frontend/src/lib/extensions/interface/wire.js makes messages of.

// ViewPlace is where a view lies, in the page's own px, Page px wide.
type ViewPlace struct {
	X      float64 `json:"x"`
	Y      float64 `json:"y"`
	Width  float64 `json:"width"`
	Height float64 `json:"height"`
	// Shown is whether it lies over the page. Else it is behind it, where it
	// goes on running.
	Shown bool `json:"shown"`
	// Holes are the parts, each left, top, right and bottom from the view's
	// corner, that show the page and leave it its clicks.
	Holes [][4]float64 `json:"holes"`
	Page  float64      `json:"page"`
}

// nativeView is a view's native side. Each method may be called from any
// goroutine, and none waits for what runs in the view.
type nativeView interface {
	// say gives the view's page a text. Not by running a script: a web view
	// takes that for a click of the researcher's.
	say(text string)
	place(place ViewPlace)
	// focus gives the view the keyboard, or gives it back to the page.
	focus(on bool)
	// picture calls done once with a PNG or JPEG address of how it looks, or "".
	picture(done func(address string))
	close()
}

// interfaceViews is the open views, by the ID their page picks.
type interfaceViews struct {
	mu   sync.Mutex
	open map[string]openView
}

type openView struct {
	window uint
	native nativeView
}

var errNoView = errors.New("the interface's view is closed")

func (v *interfaceViews) get(id string) (nativeView, error) {
	v.mu.Lock()
	defer v.mu.Unlock()
	view, ok := v.open[id]
	if !ok {
		return nil, errNoView
	}
	return view.native, nil
}

func (v *interfaceViews) add(id string, view openView) {
	v.mu.Lock()
	defer v.mu.Unlock()
	if v.open == nil {
		v.open = map[string]openView{}
	}
	v.open[id] = view
}

// take removes and returns the views that match.
func (v *interfaceViews) take(match func(id string, view openView) bool) []nativeView {
	v.mu.Lock()
	defer v.mu.Unlock()
	var taken []nativeView
	for id, view := range v.open {
		if match(id, view) {
			taken = append(taken, view.native)
			delete(v.open, id)
		}
	}
	return taken
}

func (v *interfaceViews) close(match func(id string, view openView) bool) {
	for _, view := range v.take(match) {
		view.close()
	}
}

// InterfaceViews is "" where interfaces have views of their own, "frame" where
// they are frames of the page, or why there are none.
func (a *App) InterfaceViews() string { return interfaceViewKind }

// OpenInterfaceView opens a view with the HTML page over the calling window's
// page, behind it at first. id is also the key that the view's page has, and
// what runs in its frame doesn't. What it says is sent to the window as
// interface-view events.
func (a *App) OpenInterfaceView(ctx context.Context, id, page string) error {
	window := callingWindow(ctx)
	native, err := openNativeView(a.nativeWindow(window), id, page, func(text string) {
		a.windows.send(window, "interface-view", map[string]string{"id": id, "text": text})
	})
	if err != nil {
		return err
	}
	a.interfaceViews.add(id, openView{window: window, native: native})
	return nil
}

// TellInterfaceView gives view id a text.
func (a *App) TellInterfaceView(id, text string) error {
	view, err := a.interfaceViews.get(id)
	if err != nil {
		return err
	}
	view.say(text)
	return nil
}

// PlaceInterfaceView puts view id where place says.
func (a *App) PlaceInterfaceView(id string, place ViewPlace) error {
	view, err := a.interfaceViews.get(id)
	if err != nil {
		return err
	}
	view.place(place)
	return nil
}

// FocusInterfaceView gives view id the keyboard, or gives it back to the page.
func (a *App) FocusInterfaceView(id string, on bool) error {
	view, err := a.interfaceViews.get(id)
	if err != nil {
		return err
	}
	view.focus(on)
	return nil
}

// PictureOfInterfaceView returns how view id looks, as a data: address, or ""
// when it can't say. A stuck view may never answer, until it is closed.
func (a *App) PictureOfInterfaceView(ctx context.Context, id string) (string, error) {
	view, err := a.interfaceViews.get(id)
	if err != nil {
		return "", err
	}
	taken := make(chan string, 1)
	view.picture(func(address string) {
		select {
		case taken <- address:
		default:
		}
	})
	select {
	case address := <-taken:
		return address, nil
	case <-ctx.Done():
		return "", ctx.Err()
	}
}

// CloseInterfaceView closes view id, and ends what runs in it.
func (a *App) CloseInterfaceView(id string) {
	a.interfaceViews.close(func(other string, _ openView) bool { return other == id })
}

// CloseInterfaceViews closes the calling window's views: those of the page it
// had before.
func (a *App) CloseInterfaceViews(ctx context.Context) {
	a.closeViewsOf(callingWindow(ctx))
}

func (a *App) closeViewsOf(windows ...uint) {
	a.interfaceViews.close(func(_ string, view openView) bool { return slices.Contains(windows, view.window) })
}

// nativeWindow is window id's own, nil when Wails doesn't have it.
func (a *App) nativeWindow(id uint) application.Window {
	if a.wails == nil {
		return nil
	}
	if window, ok := a.wails.Window.GetByID(id); ok {
		return window
	}
	// A phone's only window, when the call doesn't name it.
	if all := a.wails.Window.GetAll(); len(all) == 1 {
		return all[0]
	}
	return nil
}
