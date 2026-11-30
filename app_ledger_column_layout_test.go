package main

import (
	"math"
	"reflect"
	"strings"
	"testing"
)

func assertColumnLayout(t *testing.T, want, got LedgerColumnLayout) {
	t.Helper()
	if !reflect.DeepEqual(want, got) {
		t.Fatalf("\nwanted:\n%#v\ngot:\n%#v", want, got)
	}
}

var noColumnLayout = LedgerColumnLayout{Order: []string{}, Hidden: []string{}, Shares: map[string]float64{}}

func TestLedgerColumnLayout(t *testing.T) {
	t.Run("a fresh config has no layout for either form factor and writes none", func(t *testing.T) {
		dir := t.TempDir()
		app := loadConfigApp(t, dir)

		assertColumnLayout(t, noColumnLayout, app.GetLedgerColumnLayout(ledgerFormFactorDesktop))
		assertColumnLayout(t, noColumnLayout, app.GetLedgerColumnLayout(ledgerFormFactorPhone))
		if raw := readAppConfig(t, dir); strings.Contains(raw, ledgerColumnLayoutKey) {
			t.Fatalf("wanted: no %s section\ngot:\n%s", ledgerColumnLayoutKey, raw)
		}
	})

	t.Run("the desktop and the phone each keep their own layout across a restart", func(t *testing.T) {
		dir := t.TempDir()
		writeAppConfig(t, dir, "vim_enabled: false\n")
		app := loadConfigApp(t, dir)
		desktop := LedgerColumnLayout{
			Order:  []string{"path", "host", "number"},
			Hidden: []string{"number"},
			Shares: map[string]float64{"host": 12.5, "path": 40},
		}
		phone := LedgerColumnLayout{
			Order:  []string{"number", "path"},
			Hidden: []string{"time", "type"},
			Shares: map[string]float64{},
		}

		if err := app.SetLedgerColumnLayout(ledgerFormFactorDesktop, desktop); err != nil {
			t.Fatalf("saving the desktop layout: %v", err)
		}
		if err := app.SetLedgerColumnLayout(ledgerFormFactorPhone, phone); err != nil {
			t.Fatalf("saving the phone layout: %v", err)
		}

		restarted := loadConfigApp(t, dir)
		assertColumnLayout(t, desktop, restarted.GetLedgerColumnLayout(ledgerFormFactorDesktop))
		assertColumnLayout(t, phone, restarted.GetLedgerColumnLayout(ledgerFormFactorPhone))
		if raw := readAppConfig(t, dir); !strings.Contains(raw, "vim_enabled: false") {
			t.Fatalf("wanted: other keys preserved\ngot:\n%s", raw)
		}
	})

	t.Run("saving an empty layout resets that form factor, and the last one removes the section", func(t *testing.T) {
		dir := t.TempDir()
		app := loadConfigApp(t, dir)
		layout := LedgerColumnLayout{Order: []string{"path"}}
		for _, formFactor := range []string{ledgerFormFactorDesktop, ledgerFormFactorPhone} {
			if err := app.SetLedgerColumnLayout(formFactor, layout); err != nil {
				t.Fatalf("saving %s: %v", formFactor, err)
			}
		}

		if err := app.SetLedgerColumnLayout(ledgerFormFactorPhone, LedgerColumnLayout{}); err != nil {
			t.Fatalf("resetting the phone: %v", err)
		}
		assertColumnLayout(t, noColumnLayout, loadConfigApp(t, dir).GetLedgerColumnLayout(ledgerFormFactorPhone))
		assertColumnLayout(t, LedgerColumnLayout{Order: []string{"path"}, Hidden: []string{}, Shares: map[string]float64{}},
			loadConfigApp(t, dir).GetLedgerColumnLayout(ledgerFormFactorDesktop))

		if err := app.SetLedgerColumnLayout(ledgerFormFactorDesktop, LedgerColumnLayout{}); err != nil {
			t.Fatalf("resetting the desktop: %v", err)
		}
		if raw := readAppConfig(t, dir); strings.Contains(raw, ledgerColumnLayoutKey) {
			t.Fatalf("wanted: no %s section\ngot:\n%s", ledgerColumnLayoutKey, raw)
		}
	})

	t.Run("an unusable layout is refused and changes nothing", func(t *testing.T) {
		dir := t.TempDir()
		app := loadConfigApp(t, dir)
		cases := []struct {
			formFactor string
			layout     LedgerColumnLayout
		}{
			{"tablet", LedgerColumnLayout{Order: []string{"path"}}},
			{ledgerFormFactorDesktop, LedgerColumnLayout{Order: []string{"Bad Key"}}},
			{ledgerFormFactorDesktop, LedgerColumnLayout{Order: []string{"path"}, Hidden: []string{""}}},
			{ledgerFormFactorDesktop, LedgerColumnLayout{Order: []string{"path"}, Shares: map[string]float64{"path": math.NaN()}}},
			{ledgerFormFactorDesktop, LedgerColumnLayout{Order: []string{"path"}, Shares: map[string]float64{"path": math.Inf(1)}}},
			{ledgerFormFactorDesktop, LedgerColumnLayout{Order: []string{"path"}, Shares: map[string]float64{"path": -2}}},
		}
		for _, c := range cases {
			if err := app.SetLedgerColumnLayout(c.formFactor, c.layout); err == nil {
				t.Fatalf("wanted an error for %s %#v", c.formFactor, c.layout)
			}
		}
		assertColumnLayout(t, noColumnLayout, app.GetLedgerColumnLayout(ledgerFormFactorDesktop))
		if raw := readAppConfig(t, dir); strings.Contains(raw, ledgerColumnLayoutKey) {
			t.Fatalf("wanted: no %s section\ngot:\n%s", ledgerColumnLayoutKey, raw)
		}
	})

	t.Run("a malformed saved layout reads as none and leaves the other form factor", func(t *testing.T) {
		dir := t.TempDir()
		writeAppConfig(t, dir, "ledger_column_layout:\n  desktop: not-a-layout\n  phone:\n    order: [number, path]\n    hidden: [time]\n    shares:\n      path: 9.5\n")

		app := loadConfigApp(t, dir)

		assertColumnLayout(t, noColumnLayout, app.GetLedgerColumnLayout(ledgerFormFactorDesktop))
		assertColumnLayout(t, LedgerColumnLayout{
			Order:  []string{"number", "path"},
			Hidden: []string{"time"},
			Shares: map[string]float64{"path": 9.5},
		}, app.GetLedgerColumnLayout(ledgerFormFactorPhone))
	})

	t.Run("a section that isn't a mapping reads as no layout", func(t *testing.T) {
		for _, content := range []string{
			"ledger_column_layout: wide\n",
			"ledger_column_layout: [1, 2]\n",
			"ledger_column_layout:\n  desktop:\n    order: [path]\n    shares:\n      path: wide\n",
		} {
			dir := t.TempDir()
			writeAppConfig(t, dir, content)

			assertColumnLayout(t, noColumnLayout, loadConfigApp(t, dir).GetLedgerColumnLayout(ledgerFormFactorDesktop))
		}
	})
}
