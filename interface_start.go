package main

import (
	"fmt"
	"log"
	"slices"

	"go.yaml.in/yaml/v3"
)

// Extension interfaces that start with the project (`background` in the
// manifest) on this device, by package ID, so for every project.

const (
	// interfacesOffKey lists those the researcher turned off.
	interfacesOffKey = "interfaces_not_started"
	// interfacesOnKey lists those the researcher turned on, which start
	// whatever their approval said (interface_approval.go).
	interfacesOnKey = "interfaces_started"
)

// InterfaceStarts is what decides whether an interface starts with the
// project, by package ID. For any that is in neither, its approval says.
type InterfaceStarts struct {
	On  []string `json:"on"`
	Off []string `json:"off"`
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

// interfaceStarts is what InterfaceStarts returns. The caller holds Config.mu.
func (a *App) interfaceStarts() InterfaceStarts {
	return InterfaceStarts{On: append([]string{}, a.Config.interfacesOn...), Off: append([]string{}, a.Config.interfacesOff...)}
}

// InterfaceStarts returns what the researcher turned on and off.
func (a *App) InterfaceStarts() InterfaceStarts {
	a.Config.mu.Lock()
	defer a.Config.mu.Unlock()
	return a.interfaceStarts()
}

func withoutID(ids []string, id string) []string {
	return slices.DeleteFunc(slices.Clone(ids), func(other string) bool { return other == id })
}

// SetInterfaceStart turns on or off that the interface of extension, a package
// ID, starts with the project on this device.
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
	return a.interfaceStarts(), nil
}
