package main

import (
	"context"
	"errors"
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
	// interfacesOnKey lists those the researcher turned on, which start
	// whatever their approval said (interface_approval.go).
	interfacesOnKey = "interfaces_started"
	// interfacesUnprovenKey lists those held, and those that would be if the
	// app died now.
	interfacesUnprovenKey = "interfaces_unproven"
	// interfaceSilence is how long a page with interfaces may say nothing
	// before it counts as frozen. It reports every two seconds
	// (createInterfaceStarts.js).
	interfaceSilence = 6 * time.Second
)

// errPageGone refuses a start from a page its window has left.
var errPageGone = errors.New("the page has gone")

// InterfaceStarts is what decides whether an interface starts with the
// project: On and Off by the researcher's choice, and Held because the app
// stopped while it ran. For one in none of them its approval says.
type InterfaceStarts struct {
	On   []string `json:"on"`
	Off  []string `json:"off"`
	Held []string `json:"held"`
}

// interfaceWatch is what each page last reported, by the ID the page picks as
// it loads. The window alone doesn't say which page a report is from: the last
// one of a page can come after the next page's first. A page is in it until its
// window has another, or closes. Config.mu guards it.
type interfaceWatch struct {
	byPage map[string]*pageInterfaces
}

// pageInterfaces is one page's: starting are not proven yet, and running
// are all it runs that can start by themselves. silent is whether it has
// stopped reporting.
type pageInterfaces struct {
	window            uint
	starting, running []string
	reported          time.Time
	silent            bool
	timer             *time.Timer
}

// unproven is what would be held if the page went away now.
func (p *pageInterfaces) unproven() []string {
	if p.silent {
		return append(slices.Clone(p.starting), p.running...)
	}
	return p.starting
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
	for _, page := range a.interfaces.byPage {
		lists = append(lists, page.unproven())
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
	for id, page := range a.interfaces.byPage {
		if time.Since(page.reported) < interfaceSilence/2 {
			page.starting = nil
		}
		a.leaveInterfaces(id)
	}
	if err := a.saveUnproven(); err != nil {
		log.Printf("[!] %v", err)
	}
}

// leaveInterfaces ends the watch of page id, which went away. What it hadn't
// proven is held. The caller holds Config.mu.
func (a *App) leaveInterfaces(id string) {
	page := a.interfaces.byPage[id]
	page.timer.Stop()
	delete(a.interfaces.byPage, id)
	a.Config.interfacesHeld = sortedUnion(a.Config.interfacesHeld, page.unproven())
}

// leaveWindow ends the watch of every page window had. The caller holds
// Config.mu.
func (a *App) leaveWindow(window uint) {
	for id, page := range a.interfaces.byPage {
		if page.window == window {
			a.leaveInterfaces(id)
		}
	}
}

// interfacesLeft ends the watch of window id, which closed.
func (a *App) interfacesLeft(id uint) {
	if a.quitting.Load() || a.restarting.Load() {
		return // interfacesQuit
	}
	a.Config.mu.Lock()
	defer a.Config.mu.Unlock()
	a.leaveWindow(id)
	if err := a.saveUnproven(); err != nil {
		log.Printf("[!] %v", err)
	}
}

// interfaceStarts is what InterfaceStarts returns. The caller holds Config.mu.
func (a *App) interfaceStarts() InterfaceStarts {
	held := [][]string{a.Config.interfacesHeld}
	for _, page := range a.interfaces.byPage {
		if page.silent {
			held = append(held, page.unproven())
		}
	}
	return InterfaceStarts{On: append([]string{}, a.Config.interfacesOn...), Off: append([]string{}, a.Config.interfacesOff...), Held: append([]string{}, sortedUnion(held...)...)}
}

// InterfaceStarts returns what doesn't start with the project here. page is the
// calling window's page now, which asks before it starts any, so whatever an
// earlier one in that window had not proven is held.
func (a *App) InterfaceStarts(ctx context.Context, page string) InterfaceStarts {
	a.Config.mu.Lock()
	defer a.Config.mu.Unlock()
	window := callingWindow(ctx)
	a.leaveWindow(window)
	if a.interfaces.byPage == nil {
		a.interfaces.byPage = map[string]*pageInterfaces{}
	}
	now := &pageInterfaces{window: window}
	now.timer = time.AfterFunc(interfaceSilence, func() { a.interfacesSilent(now) })
	now.timer.Stop()
	a.interfaces.byPage[page] = now
	if err := a.saveUnproven(); err != nil {
		log.Printf("[!] %v", err)
	}
	return a.interfaceStarts()
}

// ReportInterfaces records what page runs, by package ID:
// starting are those it can't vouch for yet, and running all that can start by
// themselves. The page reports before it starts one, which must wait for the
// answer, and then regularly while any is running, which shows that it isn't
// frozen. On error nothing may start. A late report of a page that its window
// has left changes nothing.
func (a *App) ReportInterfaces(page string, starting, running []string) error {
	a.Config.mu.Lock()
	defer a.Config.mu.Unlock()
	now := a.interfaces.byPage[page]
	if now == nil {
		if len(starting) > 0 {
			return errPageGone
		}
		return nil
	}
	now.starting, now.running = starting, running
	now.reported, now.silent = time.Now(), false
	now.timer.Stop()
	if len(running) > 0 {
		now.timer.Reset(interfaceSilence)
	}
	return a.saveUnproven()
}

// interfacesSilent runs once page has reported nothing for a while.
// Its interfaces are proven again if it comes back.
func (a *App) interfacesSilent(page *pageInterfaces) {
	// A quit closes the pages first, and may then take a while.
	if a.quitting.Load() || a.restarting.Load() {
		return
	}
	a.Config.mu.Lock()
	defer a.Config.mu.Unlock()
	if time.Since(page.reported) < interfaceSilence || len(page.running) == 0 {
		return
	}
	page.silent = true
	if err := a.saveUnproven(); err != nil {
		log.Printf("[!] %v", err)
	}
}

// ReleaseInterface lets the interface of extension, a package ID, start again
// after it was held.
func (a *App) ReleaseInterface(extension string) (InterfaceStarts, error) {
	a.Config.mu.Lock()
	defer a.Config.mu.Unlock()
	if err := a.releaseInterface(extension); err != nil {
		return InterfaceStarts{}, err
	}
	return a.interfaceStarts(), nil
}

// releaseInterface is ReleaseInterface. The caller holds Config.mu.
func (a *App) releaseInterface(extension string) error {
	held := a.Config.interfacesHeld
	a.Config.interfacesHeld = withoutID(held, extension)
	if err := a.saveUnproven(); err != nil {
		a.Config.interfacesHeld = held
		return err
	}
	return nil
}

func withoutID(ids []string, id string) []string {
	return slices.DeleteFunc(slices.Clone(ids), func(other string) bool { return other == id })
}

// SetInterfaceStart turns on or off that the interface of extension, a package
// ID, starts with the project on this device. Turning it on also lets one that
// was held start again.
func (a *App) SetInterfaceStart(extension string, on bool) (InterfaceStarts, error) {
	cfg := a.Config
	cfg.mu.Lock()
	defer cfg.mu.Unlock()
	turnedOn, off := withoutID(cfg.interfacesOn, extension), withoutID(cfg.interfacesOff, extension)
	if on {
		turnedOn = append(turnedOn, extension)
	} else {
		off = append(off, extension)
	}
	if !slices.Equal(off, cfg.interfacesOff) || !slices.Equal(turnedOn, cfg.interfacesOn) {
		if err := writeConfigKeys(cfg.path(), map[string]any{interfacesOffKey: off, interfacesOnKey: turnedOn}); err != nil {
			return InterfaceStarts{}, fmt.Errorf("saving whether the interface starts: %w", err)
		}
		cfg.interfacesOn, cfg.interfacesOff = turnedOn, off
	}
	if on {
		if err := a.releaseInterface(extension); err != nil {
			return InterfaceStarts{}, err
		}
	}
	return a.interfaceStarts(), nil
}
