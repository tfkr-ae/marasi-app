package main

import (
	"slices"
	"sync"

	"github.com/wailsapp/wails/v3/pkg/application"
	"github.com/wailsapp/wails/v3/pkg/events"
)

// The connection window's look: its title until the frontend sets one, its
// default size, and the background shown before the frontend paints.
const (
	windowTitle         = "Marasi"
	defaultWindowWidth  = 1600
	defaultWindowHeight = 900
)

// wailsWindows is the windows seam over Wails' window manager, for the
// Wails application in app.wails.
type wailsWindows struct {
	app *App
	mu  sync.Mutex
	// opened is every open window, in the order it opened, with the spec
	// it started on.
	opened []openedWindow
}

type openedWindow struct {
	window *application.WebviewWindow
	spec   WindowSpec
}

func (w *wailsWindows) open(spec WindowSpec) uint {
	options := application.WebviewWindowOptions{
		Title:            windowTitle,
		URL:              windowURL(spec),
		Width:            defaultWindowWidth,
		Height:           defaultWindowHeight,
		BackgroundColour: application.NewRGB(27, 38, 54),
		// The Window tabs setting (window_tabs.go) picks whether macOS opens
		// the window as a tab; a window keeps the mode it opened with.
		Mac: application.MacWindow{TabbingMode: w.app.windowTabbingMode()},
	}
	if spec.Bounds != nil {
		options.InitialPosition = application.WindowXY
		options.X, options.Y = spec.Bounds.X, spec.Bounds.Y
		options.Width, options.Height = spec.Bounds.Width, spec.Bounds.Height
	}
	window := w.app.wails.Window.NewWithOptions(options)
	if bounds := spec.Bounds; bounds != nil {
		// The options size the window's content, but list() reads its
		// frame (title bar included), so the frame is set to the bounds
		// once the page is up (Wails sends no WindowShow for a first show).
		// Otherwise each relaunch or cascade would grow it by the title
		// bar. A window saved on a screen that has since gone is then
		// centred.
		var once sync.Once
		window.OnWindowEvent(events.Common.WindowRuntimeReady, func(*application.WindowEvent) {
			once.Do(func() {
				window.SetSize(bounds.Width, bounds.Height)
				window.SetPosition(bounds.X, bounds.Y)
				w.bringOnScreen(window)
			})
		})
	}
	id := window.ID()
	w.mu.Lock()
	w.opened = append(w.opened, openedWindow{window: window, spec: spec})
	w.mu.Unlock()
	// A hook runs before the window closes and can cancel it; a listener
	// runs only once nothing cancelled it, as the window goes.
	window.RegisterHook(events.Common.WindowClosing, func(event *application.WindowEvent) {
		w.app.windowClosing(id, event.Cancel)
	})
	window.OnWindowEvent(events.Common.WindowFocus, func(*application.WindowEvent) {
		w.app.windowFocused(id)
	})
	window.OnWindowEvent(events.Common.WindowClosing, func(*application.WindowEvent) {
		w.mu.Lock()
		w.opened = slices.DeleteFunc(w.opened, func(o openedWindow) bool { return o.window.ID() == id })
		w.mu.Unlock()
		w.app.windowClosed(id)
	})
	return id
}

// bringOnScreen centres window when too little of its title bar is on any
// screen to drag it back (titleBarOnScreen).
func (w *wailsWindows) bringOnScreen(window *application.WebviewWindow) {
	var screens []WindowBounds
	for _, s := range w.app.wails.Screen.GetAll() {
		screens = append(screens, WindowBounds{X: s.WorkArea.X, Y: s.WorkArea.Y, Width: s.WorkArea.Width, Height: s.WorkArea.Height})
	}
	if len(screens) == 0 {
		return
	}
	x, y := window.Position()
	width, height := window.Size()
	if !titleBarOnScreen(WindowBounds{X: x, Y: y, Width: width, Height: height}, screens) {
		window.Center()
	}
}

// find returns open window id, or nil.
func (w *wailsWindows) find(id uint) *application.WebviewWindow {
	w.mu.Lock()
	defer w.mu.Unlock()
	for _, o := range w.opened {
		if o.window.ID() == id {
			return o.window
		}
	}
	return nil
}

func (w *wailsWindows) focus(id uint) {
	if window := w.find(id); window != nil {
		if window.IsMinimised() {
			window.UnMinimise()
		}
		window.Focus()
	}
}

func (w *wailsWindows) close(id uint) {
	if window := w.find(id); window != nil {
		window.Close()
	}
}

func (w *wailsWindows) list() []WindowState {
	w.mu.Lock()
	opened := slices.Clone(w.opened)
	w.mu.Unlock()
	states := make([]WindowState, len(opened))
	for i, o := range opened {
		x, y := o.window.Position()
		width, height := o.window.Size()
		states[i] = WindowState{
			ID:           o.window.ID(),
			ConnectionID: o.spec.ConnectionID,
			Page:         o.spec.Page,
			Bounds:       WindowBounds{X: x, Y: y, Width: width, Height: height},
		}
	}
	return states
}

// send dispatches the event to window id alone. Wails' own EmitEvent on a
// window still reaches every window, so the event goes straight to the
// window's page. The server build's page isn't a Wails window, and a mobile
// app has one window, so there the event goes out app-wide.
func (w *wailsWindows) send(id uint, name string, data ...any) {
	if serverBuild || mobileApp {
		w.app.emit(name, data...)
		return
	}
	window := w.find(id)
	if window == nil {
		return
	}
	event := &application.CustomEvent{Name: name}
	if len(data) == 1 {
		event.Data = data[0]
	} else if len(data) > 1 {
		event.Data = data
	}
	window.DispatchWailsEvent(event)
}
