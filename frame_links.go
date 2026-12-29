package main

import (
	"context"
	"sync"
)

// The desktops take from their web views what a browser does with a link by
// itself: items of its menu, a middle click, a force click's preview
// (frame_links_*). None says for sure which frame it is about, and Interactsh
// and CyberChef are frames too. So it is all taken away only while an
// extension's interface is on screen in some window, and the app's own tools
// keep it.

// frameLinks is the windows whose page shows an interface.
type frameLinks struct {
	mu      sync.Mutex
	windows map[uint]bool
}

// set records whether window id shows one, and has apply act on whether any
// window does. It applies one at a time, so the last one counts.
func (f *frameLinks) set(id uint, shown bool, apply func(kept bool)) {
	f.mu.Lock()
	defer f.mu.Unlock()
	if shown {
		if f.windows == nil {
			f.windows = map[uint]bool{}
		}
		f.windows[id] = true
	} else {
		delete(f.windows, id)
	}
	apply(len(f.windows) > 0)
}

// ShowsInterface records whether the calling window has an extension's
// interface on screen.
func (a *App) ShowsInterface(ctx context.Context, shown bool) {
	a.frameLinks.set(callingWindow(ctx), shown, keepLinksOfInterfaces)
}
