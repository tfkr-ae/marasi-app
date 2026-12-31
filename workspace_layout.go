package main

import (
	"fmt"
	"log"
	"maps"
	"math"
	"regexp"

	"go.yaml.in/yaml/v3"
)

// App-wide workspace layout: the sizes, collapsed states and grouping modes
// of the resizable parts of the pages (the docks' widths, the Ledger and
// Armory drawers' heights), persisted in the `workspace_layout` section of
// marasi_appconfig.yaml as one mapping per area. The frontend owns each
// area's fields, defaults and limits (frontend/src/lib/workspaceLayout.js);
// Go only keeps flat mappings of numbers, booleans and bounded identifier
// strings. An area at its defaults is omitted, and a reset removes the
// section.

const workspaceLayoutKey = "workspace_layout"

// WorkspaceLayout is the saved layout: area id → field → number, boolean or safe string.
type WorkspaceLayout map[string]map[string]any

var (
	workspaceAreaID   = regexp.MustCompile(`^[a-z][a-z0-9_]{0,63}$`)
	workspaceFieldID  = regexp.MustCompile(`^[A-Za-z][A-Za-z0-9_]{0,63}$`)
	workspaceStringID = regexp.MustCompile(`^[A-Za-z0-9_-]{1,64}$`)
)

// normalizeWorkspaceArea checks an area's fields: each key an id, each value
// a finite number, a boolean or a bounded safe string. Nil values are dropped.
func normalizeWorkspaceArea(fields map[string]any) (map[string]any, error) {
	out := make(map[string]any, len(fields))
	for key, value := range fields {
		if !workspaceFieldID.MatchString(key) {
			return nil, fmt.Errorf("field %q is not a valid id", key)
		}
		switch v := value.(type) {
		case nil:
			continue
		case bool:
			out[key] = v
		case float64:
			if math.IsNaN(v) || math.IsInf(v, 0) {
				return nil, fmt.Errorf("field %q is not a finite number", key)
			}
			out[key] = v
		case int:
			out[key] = float64(v)
		case string:
			if !workspaceStringID.MatchString(v) {
				return nil, fmt.Errorf("field %q is not a valid string value", key)
			}
			out[key] = v
		default:
			return nil, fmt.Errorf("field %q is not a number, boolean or string", key)
		}
	}
	return out, nil
}

// parseWorkspaceLayout reads the saved `workspace_layout` node. A missing
// node is the default layout; an unusable area is skipped with a warning, so
// one bad entry never loses the others.
func parseWorkspaceLayout(node *yaml.Node) WorkspaceLayout {
	layout := WorkspaceLayout{}
	if node == nil {
		return layout
	}
	if node.Kind != yaml.MappingNode {
		log.Printf("[!] %s section unusable, using the default layout: expected a mapping", workspaceLayoutKey)
		return layout
	}
	for i := 0; i+1 < len(node.Content); i += 2 {
		id := node.Content[i].Value
		if !workspaceAreaID.MatchString(id) {
			log.Printf("[!] %s area %q skipped: not a valid id", workspaceLayoutKey, id)
			continue
		}
		var raw map[string]any
		if err := node.Content[i+1].Decode(&raw); err != nil {
			log.Printf("[!] %s area %q skipped: %v", workspaceLayoutKey, id, err)
			continue
		}
		fields, err := normalizeWorkspaceArea(raw)
		if err != nil {
			log.Printf("[!] %s area %q skipped: %v", workspaceLayoutKey, id, err)
			continue
		}
		if len(fields) > 0 {
			layout[id] = fields
		}
	}
	return layout
}

func cloneWorkspaceLayout(layout WorkspaceLayout) WorkspaceLayout {
	out := make(WorkspaceLayout, len(layout))
	for id, fields := range layout {
		out[id] = maps.Clone(fields)
	}
	return out
}

// GetWorkspaceLayout returns the saved workspace layout (an empty mapping
// when every area is at its defaults).
func (a *App) GetWorkspaceLayout() WorkspaceLayout {
	a.Config.mu.Lock()
	defer a.Config.mu.Unlock()
	return cloneWorkspaceLayout(a.Config.workspaceLayout)
}

// SaveWorkspaceArea saves one area's fields, replacing what was saved for it.
// Empty or nil fields remove the area, and the section goes when it empties.
// On error, disk and memory are unchanged.
func (a *App) SaveWorkspaceArea(area string, fields map[string]any) error {
	if !workspaceAreaID.MatchString(area) {
		return fmt.Errorf("workspace area %q is not a valid id", area)
	}
	normalized, err := normalizeWorkspaceArea(fields)
	if err != nil {
		return fmt.Errorf("workspace area %q: %w", area, err)
	}
	cfg := a.Config
	cfg.mu.Lock()
	defer cfg.mu.Unlock()
	next := cloneWorkspaceLayout(cfg.workspaceLayout)
	if len(normalized) == 0 {
		delete(next, area)
	} else {
		next[area] = normalized
	}
	if len(next) == 0 {
		if err := deleteConfigKeys(cfg.path(), workspaceLayoutKey); err != nil {
			return fmt.Errorf("saving workspace layout: %w", err)
		}
	} else if err := writeConfigKeys(cfg.path(), map[string]any{workspaceLayoutKey: map[string]map[string]any(next)}); err != nil {
		return fmt.Errorf("saving workspace layout: %w", err)
	}
	cfg.workspaceLayout = next
	return nil
}

// ResetWorkspaceLayout removes `workspace_layout` from the app config, so
// every area goes back to its defaults.
func (a *App) ResetWorkspaceLayout() error {
	cfg := a.Config
	cfg.mu.Lock()
	defer cfg.mu.Unlock()
	if err := deleteConfigKeys(cfg.path(), workspaceLayoutKey); err != nil {
		return fmt.Errorf("resetting workspace layout: %w", err)
	}
	cfg.workspaceLayout = WorkspaceLayout{}
	return nil
}
