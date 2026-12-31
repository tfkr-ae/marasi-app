package main

import (
	"math"
	"reflect"
	"strings"
	"testing"
)

func TestAppWorkspaceLayout(t *testing.T) {
	t.Run("a fresh config has an empty layout and no section", func(t *testing.T) {
		dir := t.TempDir()
		app := loadConfigApp(t, dir)
		if got := app.GetWorkspaceLayout(); got == nil || len(got) != 0 {
			t.Fatalf("wanted: empty non-nil layout\ngot: %#v", got)
		}
	})

	t.Run("saved areas survive a restart without disturbing other keys", func(t *testing.T) {
		dir := t.TempDir()
		writeAppConfig(t, dir, "vim_enabled: false\nrail_order:\n  - ledger\n")
		app := loadConfigApp(t, dir)

		if err := app.SaveWorkspaceArea("ledger_dock", map[string]any{"width": 410.0, "collapsed": true}); err != nil {
			t.Fatalf("saving: %v", err)
		}
		if err := app.SaveWorkspaceArea("ledger_drawer", map[string]any{"split": 0.42, "leftExpanded": false}); err != nil {
			t.Fatalf("saving: %v", err)
		}
		if err := app.SaveWorkspaceArea("launchpad_dock", map[string]any{
			"width":           360.0,
			"autoHide":        true,
			"groupLaunchpads": "host",
			"groupEntries":    "status",
			"maxLen":          strings.Repeat("a", 64),
		}); err != nil {
			t.Fatalf("saving launchpad_dock: %v", err)
		}
		want := WorkspaceLayout{
			"ledger_dock":   {"width": 410.0, "collapsed": true},
			"ledger_drawer": {"split": 0.42, "leftExpanded": false},
			"launchpad_dock": {
				"width":           360.0,
				"autoHide":        true,
				"groupLaunchpads": "host",
				"groupEntries":    "status",
				"maxLen":          strings.Repeat("a", 64),
			},
		}
		if got := loadConfigApp(t, dir).GetWorkspaceLayout(); !reflect.DeepEqual(got, want) {
			t.Fatalf("after reload wanted: %#v\ngot: %#v", want, got)
		}
		raw := readAppConfig(t, dir)
		if !strings.Contains(raw, "vim_enabled: false") || !strings.Contains(raw, "rail_order:") {
			t.Fatalf("wanted: other keys preserved\ngot:\n%s", raw)
		}
	})

	t.Run("saving an empty area removes it, and the last one removes the section", func(t *testing.T) {
		dir := t.TempDir()
		app := loadConfigApp(t, dir)
		if err := app.SaveWorkspaceArea("armory_dock", map[string]any{"width": 333.0}); err != nil {
			t.Fatalf("saving: %v", err)
		}
		if err := app.SaveWorkspaceArea("armory_dock", map[string]any{}); err != nil {
			t.Fatalf("clearing: %v", err)
		}
		if raw := readAppConfig(t, dir); strings.Contains(raw, workspaceLayoutKey) {
			t.Fatalf("wanted: no %s section\ngot:\n%s", workspaceLayoutKey, raw)
		}
	})

	t.Run("reset removes every area", func(t *testing.T) {
		dir := t.TempDir()
		app := loadConfigApp(t, dir)
		if err := app.SaveWorkspaceArea("logbook_dock", map[string]any{"width": 300.0}); err != nil {
			t.Fatalf("saving: %v", err)
		}
		if err := app.ResetWorkspaceLayout(); err != nil {
			t.Fatalf("resetting: %v", err)
		}
		if got := app.GetWorkspaceLayout(); len(got) != 0 {
			t.Fatalf("wanted: empty layout\ngot: %#v", got)
		}
		if got := loadConfigApp(t, dir).GetWorkspaceLayout(); len(got) != 0 {
			t.Fatalf("after reload wanted: empty layout\ngot: %#v", got)
		}
	})

	t.Run("bad areas and values are rejected and change nothing", func(t *testing.T) {
		dir := t.TempDir()
		app := loadConfigApp(t, dir)
		cases := []struct {
			area   string
			fields map[string]any
		}{
			{"Bad Area", map[string]any{"width": 1.0}},
			{"ok", map[string]any{"width": []int{1, 2}}},
			{"ok", map[string]any{"mode": ""}},
			{"ok", map[string]any{"mode": "has space"}},
			{"ok", map[string]any{"mode": "line\nbreak"}},
			{"ok", map[string]any{"mode": "bad/slash"}},
			{"ok", map[string]any{"mode": strings.Repeat("a", 65)}},
			{"ok", map[string]any{"width": math.Inf(1)}},
			{"ok", map[string]any{"width": math.NaN()}},
			{"ok", map[string]any{"Bad Key": 1.0}},
		}
		for _, c := range cases {
			if err := app.SaveWorkspaceArea(c.area, c.fields); err == nil {
				t.Fatalf("wanted an error for %q %#v", c.area, c.fields)
			}
		}
		if got := app.GetWorkspaceLayout(); len(got) != 0 {
			t.Fatalf("wanted: empty layout\ngot: %#v", got)
		}
	})

	t.Run("an unusable saved area is skipped and the others load", func(t *testing.T) {
		dir := t.TempDir()
		writeAppConfig(t, dir, "workspace_layout:\n  ledger_dock:\n    width: 400\n  launchpad_dock:\n    groupEntries: status\n  broken: [1, 2]\n  checkpoint_dock:\n    groupEntries: \"bad value\"\n  oversized_dock:\n    groupEntries: "+strings.Repeat("x", 65)+"\n")
		want := WorkspaceLayout{
			"ledger_dock":    {"width": 400.0},
			"launchpad_dock": {"groupEntries": "status"},
		}
		if got := loadConfigApp(t, dir).GetWorkspaceLayout(); !reflect.DeepEqual(got, want) {
			t.Fatalf("wanted: %#v\ngot: %#v", want, got)
		}
	})
}
