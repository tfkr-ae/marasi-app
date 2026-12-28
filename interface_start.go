package main

import (
	"context"
	"fmt"
	"log"
	"slices"
	"time"

	"go.yaml.in/yaml/v3"
)

// Extension interfaces that start with the project (`background` in the
// manifest) on this device, by package ID, so for every project.
//
// Where an interface shares a thread with the app's page, an endless loop in
// it freezes the whole app, again at every launch if it starts by itself. So
// the config names an interface before it starts, and until its window's page
// has shown that it still answers. One that is still named when the app comes
// up again is held: it isn't started until the researcher says so.

const (
	// interfacesOffKey lists those the researcher turned off.
	interfacesOffKey = "interfaces_not_started"
	// interfacesUnprovenKey lists those held, and those that would be if the
	// app died now.
	interfacesUnprovenKey = "interfaces_unproven"
	// interfaceSilence is how long a page with interfaces may say nothing
	// before it counts as frozen. It reports every two seconds
	// (createInterfaceStarts.js).
	interfaceSilence = 6 * time.Second
)

// InterfaceStarts is what doesn't start with the project: Off by choice, and
// Held because the app stopped while it ran.
type InterfaceStarts struct {
	Off  []string `json:"off"`
	Held []string `json:"held"`
}

// interfaceWatch is what each window's page last reported. Config.mu guards it.
type interfaceWatch struct {
	byWindow map[uint]*windowInterfaces
}

// windowInterfaces is one window's: starting are not proven yet, and running
// are all it runs that can start by themselves. silent is whether it has
// stopped reporting.
type windowInterfaces struct {
	starting, running []string
	reported          time.Time
	silent            bool
	timer             *time.Timer
}

// unproven is what would be held if the window's page went away now.
func (w *windowInterfaces) unproven() []string {
	if w.silent {
		return append(slices.Clone(w.starting), w.running...)
	}
	return w.starting
}

func parsePackageIDs(node *yaml.Node, key string) []string {
	if node == nil {
		return nil
	}
	var ids []string
	if err := node.Decode(&ids); err != nil {
		log.Printf("[!] %s section unusable, ignoring it: %v", key, err)
		return nil
	}
	return ids
}

func sortedUnion(lists ...[]string) []string {
	all := slices.Concat(lists...)
	slices.Sort(all)
	return slices.Compact(all)
}

// saveUnproven writes what is held or unproven now, if that changed. The
// caller holds Config.mu.
func (a *App) saveUnproven() error {
	cfg := a.Config
	lists := [][]string{cfg.interfacesHeld}
	for _, window := range a.interfaces.byWindow {
		lists = append(lists, window.unproven())
	}
	next := sortedUnion(lists...)
	if slices.Equal(next, cfg.interfacesUnproven) {
		return nil
	}
	var err error
	if len(next) == 0 {
		err = deleteConfigKeys(cfg.path(), interfacesUnprovenKey)
	} else {
		err = writeConfigKeys(cfg.path(), map[string]any{interfacesUnprovenKey: next})
	}
	if err != nil {
		return fmt.Errorf("saving the interfaces that are starting: %w", err)
	}
	cfg.interfacesUnproven = next
	return nil
}

// interfacesQuit ends every watch as Marasi quits. A page that answered just
// now isn't what the researcher quit for, so nothing of it is held.
func (a *App) interfacesQuit() {
	a.Config.mu.Lock()
	defer a.Config.mu.Unlock()
	for id, window := range a.interfaces.byWindow {
		if time.Since(window.reported) < interfaceSilence/2 {
			window.starting = nil
		}
		a.leaveInterfaces(id)
	}
	if err := a.saveUnproven(); err != nil {
		log.Printf("[!] %v", err)
	}
}

// leaveInterfaces ends the watch of window id, whose page went away. What it
// hadn't proven is held. The caller holds Config.mu.
func (a *App) leaveInterfaces(id uint) {
	window := a.interfaces.byWindow[id]
	if window == nil {
		return
	}
	window.timer.Stop()
	delete(a.interfaces.byWindow, id)
	a.Config.interfacesHeld = sortedUnion(a.Config.interfacesHeld, window.unproven())
}

// interfacesLeft ends the watch of window id, which closed.
func (a *App) interfacesLeft(id uint) {
	if a.quitting.Load() || a.restarting.Load() {
		return // interfacesQuit
	}
	a.Config.mu.Lock()
	defer a.Config.mu.Unlock()
	a.leaveInterfaces(id)
	if err := a.saveUnproven(); err != nil {
		log.Printf("[!] %v", err)
	}
}

// interfaceStarts is what InterfaceStarts returns. The caller holds Config.mu.
func (a *App) interfaceStarts() InterfaceStarts {
	held := [][]string{a.Config.interfacesHeld}
	for _, window := range a.interfaces.byWindow {
		if window.silent {
			held = append(held, window.unproven())
		}
	}
	return InterfaceStarts{Off: append([]string{}, a.Config.interfacesOff...), Held: append([]string{}, sortedUnion(held...)...)}
}

// InterfaceStarts returns what doesn't start with the project here. The
// calling window's page asks before it starts any, so whatever an earlier page
// in that window had not proven is held.
func (a *App) InterfaceStarts(ctx context.Context) InterfaceStarts {
	a.Config.mu.Lock()
	defer a.Config.mu.Unlock()
	a.leaveInterfaces(callingWindow(ctx))
	if err := a.saveUnproven(); err != nil {
		log.Printf("[!] %v", err)
	}
	return a.interfaceStarts()
}

// ReportInterfaces records what the calling window's page runs, by package ID:
// starting are those it can't vouch for yet, and running all that can start by
// themselves. The page reports before it starts one, which must wait for the
// answer, and then regularly while any is running, which shows that it isn't
// frozen. On error nothing may start.
func (a *App) ReportInterfaces(ctx context.Context, starting, running []string) error {
	a.Config.mu.Lock()
	defer a.Config.mu.Unlock()
	id := callingWindow(ctx)
	window := a.interfaces.byWindow[id]
	if window == nil {
		if a.interfaces.byWindow == nil {
			a.interfaces.byWindow = map[uint]*windowInterfaces{}
		}
		window = &windowInterfaces{}
		window.timer = time.AfterFunc(interfaceSilence, func() { a.interfacesSilent(window) })
		a.interfaces.byWindow[id] = window
	}
	window.starting, window.running = starting, running
	window.reported, window.silent = time.Now(), false
	window.timer.Stop()
	if len(running) > 0 {
		window.timer.Reset(interfaceSilence)
	}
	return a.saveUnproven()
}

// interfacesSilent runs once window's page has reported nothing for a while.
// Its interfaces are proven again if it comes back.
func (a *App) interfacesSilent(window *windowInterfaces) {
	// A quit closes the pages first, and may then take a while.
	if a.quitting.Load() || a.restarting.Load() {
		return
	}
	a.Config.mu.Lock()
	defer a.Config.mu.Unlock()
	if time.Since(window.reported) < interfaceSilence || len(window.running) == 0 {
		return
	}
	window.silent = true
	if err := a.saveUnproven(); err != nil {
		log.Printf("[!] %v", err)
	}
}

// SetInterfaceStart turns on or off that the interface of extension, a package
// ID, starts with the project on this device. Turning it on also lets one that
// was held start again.
func (a *App) SetInterfaceStart(extension string, on bool) (InterfaceStarts, error) {
	cfg := a.Config
	cfg.mu.Lock()
	defer cfg.mu.Unlock()
	without := func(ids []string) []string {
		return slices.DeleteFunc(slices.Clone(ids), func(id string) bool { return id == extension })
	}
	off := without(cfg.interfacesOff)
	if !on {
		off = append(off, extension)
	}
	if !slices.Equal(off, cfg.interfacesOff) {
		if err := writeConfigKeys(cfg.path(), map[string]any{interfacesOffKey: off}); err != nil {
			return InterfaceStarts{}, fmt.Errorf("saving whether the interface starts: %w", err)
		}
		cfg.interfacesOff = off
	}
	if on {
		held := cfg.interfacesHeld
		cfg.interfacesHeld = without(held)
		if err := a.saveUnproven(); err != nil {
			cfg.interfacesHeld = held
			return InterfaceStarts{}, err
		}
	}
	return a.interfaceStarts(), nil
}
