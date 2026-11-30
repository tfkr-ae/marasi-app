package main

import (
	"fmt"
	"log"
	"maps"
	"math"
	"regexp"
	"slices"

	"go.yaml.in/yaml/v3"
)

// The Ledger's column layout (GLOSSARY: Column layout), persisted app-wide
// in the `ledger_column_layout` section of marasi_appconfig.yaml, one for
// the desktop and one for the phone, with no project override
// (docs/adr/2026-12-01-column-layout-is-app-wide-per-form-factor.md). The
// frontend owns the columns, their defaults and how a layout fits
// (frontend/src/lib/ledger/columnLayout.js); Go only checks the shape. A
// form factor with no saved layout is omitted, and the section goes when
// both are.

const ledgerColumnLayoutKey = "ledger_column_layout"

// The form factors that each keep a column layout, as the frontend names
// them (stores/columnLayoutStore.js).
const (
	ledgerFormFactorDesktop = "desktop"
	ledgerFormFactorPhone   = "phone"
)

// ledgerFormFactors are the form factors that each keep a column layout.
var ledgerFormFactors = []string{ledgerFormFactorDesktop, ledgerFormFactorPhone}

var ledgerColumnID = regexp.MustCompile(`^[a-z][a-z0-9_]{0,63}$`)

// LedgerColumnLayout is one form factor's column layout: the columns in
// order, the hidden ones, and each resized column's share. An empty Order
// means none is saved, and the frontend uses its default.
type LedgerColumnLayout struct {
	Order  []string           `json:"order" yaml:"order"`
	Hidden []string           `json:"hidden" yaml:"hidden"`
	Shares map[string]float64 `json:"shares" yaml:"shares"`
}

func (l LedgerColumnLayout) clone() LedgerColumnLayout {
	out := LedgerColumnLayout{Order: slices.Clone(l.Order), Hidden: slices.Clone(l.Hidden), Shares: maps.Clone(l.Shares)}
	if out.Order == nil {
		out.Order = []string{}
	}
	if out.Hidden == nil {
		out.Hidden = []string{}
	}
	if out.Shares == nil {
		out.Shares = map[string]float64{}
	}
	return out
}

// checkLedgerColumnLayout checks a layout's shape: every column an id and
// every share a finite positive number.
func checkLedgerColumnLayout(l LedgerColumnLayout) error {
	for _, list := range [][]string{l.Order, l.Hidden} {
		for _, key := range list {
			if !ledgerColumnID.MatchString(key) {
				return fmt.Errorf("column %q is not a valid id", key)
			}
		}
	}
	for key, share := range l.Shares {
		if !ledgerColumnID.MatchString(key) {
			return fmt.Errorf("column %q is not a valid id", key)
		}
		if math.IsNaN(share) || math.IsInf(share, 0) || share <= 0 {
			return fmt.Errorf("column %q has share %v, not a positive number", key, share)
		}
	}
	return nil
}

// parseLedgerColumnLayouts reads the saved section. A missing section is no
// layout; an unusable form factor is skipped with a warning and leaves the
// file untouched, so a hand-edit never loses the other one.
func parseLedgerColumnLayouts(node *yaml.Node) map[string]LedgerColumnLayout {
	layouts := map[string]LedgerColumnLayout{}
	if node == nil {
		return layouts
	}
	if node.Kind != yaml.MappingNode {
		log.Printf("[!] %s section unusable, using the default layouts: expected a mapping", ledgerColumnLayoutKey)
		return layouts
	}
	for i := 0; i+1 < len(node.Content); i += 2 {
		formFactor := node.Content[i].Value
		if !slices.Contains(ledgerFormFactors, formFactor) {
			log.Printf("[!] %s %q skipped: not a form factor", ledgerColumnLayoutKey, formFactor)
			continue
		}
		var layout LedgerColumnLayout
		if err := node.Content[i+1].Decode(&layout); err != nil {
			log.Printf("[!] %s %q skipped: %v", ledgerColumnLayoutKey, formFactor, err)
			continue
		}
		if err := checkLedgerColumnLayout(layout); err != nil {
			log.Printf("[!] %s %q skipped: %v", ledgerColumnLayoutKey, formFactor, err)
			continue
		}
		if len(layout.Order) > 0 {
			layouts[formFactor] = layout.clone()
		}
	}
	return layouts
}

// GetLedgerColumnLayout returns the saved column layout for formFactor
// ("desktop" or "phone"), or an empty one when none is saved.
func (a *App) GetLedgerColumnLayout(formFactor string) LedgerColumnLayout {
	a.Config.mu.Lock()
	defer a.Config.mu.Unlock()
	return a.Config.ledgerColumnLayouts[formFactor].clone()
}

// SetLedgerColumnLayout saves formFactor's column layout. A layout with no
// Order removes it, so the frontend's default applies again. On error, disk
// and memory are unchanged.
func (a *App) SetLedgerColumnLayout(formFactor string, layout LedgerColumnLayout) error {
	if !slices.Contains(ledgerFormFactors, formFactor) {
		return fmt.Errorf("%q is not a form factor", formFactor)
	}
	if err := checkLedgerColumnLayout(layout); err != nil {
		return fmt.Errorf("%s column layout: %w", formFactor, err)
	}
	cfg := a.Config
	cfg.mu.Lock()
	defer cfg.mu.Unlock()
	next := make(map[string]LedgerColumnLayout, len(ledgerFormFactors))
	for key, saved := range cfg.ledgerColumnLayouts {
		next[key] = saved.clone()
	}
	if len(layout.Order) == 0 {
		delete(next, formFactor)
	} else {
		next[formFactor] = layout.clone()
	}
	if len(next) == 0 {
		if err := deleteConfigKeys(cfg.path(), ledgerColumnLayoutKey); err != nil {
			return fmt.Errorf("saving the column layout: %w", err)
		}
	} else if err := writeConfigKeys(cfg.path(), map[string]any{ledgerColumnLayoutKey: next}); err != nil {
		return fmt.Errorf("saving the column layout: %w", err)
	}
	cfg.ledgerColumnLayouts = next
	return nil
}
