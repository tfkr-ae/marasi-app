package main

import (
	"slices"
	"strings"
	"testing"
)

func approveInterface(t *testing.T, app *App, extension, html string, permissions ...string) {
	t.Helper()
	if err := app.ApproveInterface(extension, html, permissions, false); err != nil {
		t.Fatalf("approving: %v", err)
	}
}

func TestInterfaceApproval(t *testing.T) {
	const extension, html = "acme/notes", "<h1>Notes</h1>"

	t.Run("an approval holds after a restart, for that HTML with no permission more", func(t *testing.T) {
		dir := t.TempDir()
		app := loadConfigApp(t, dir)
		if got := app.ReviewInterface(extension, html, nil); got.Approved || got.Known {
			t.Fatalf("before any approval, got %+v", got)
		}
		approveInterface(t, app, extension, html, "traffic:write", "traffic:read")

		for name, app := range map[string]*App{"this run": app, "the next run": loadConfigApp(t, dir)} {
			cases := []struct {
				what        string
				html        string
				permissions []string
				approved    bool
			}{
				{"the same", html, []string{"traffic:read", "traffic:write"}, true},
				{"a permission less", html, []string{"traffic:read"}, true},
				{"a permission more", html, []string{"traffic:read", "traffic:write", "network"}, false},
				{"another permission", html, []string{"traffic:read", "network"}, false},
				{"other HTML", html + " ", []string{"traffic:read", "traffic:write"}, false},
			}
			for _, c := range cases {
				got := app.ReviewInterface(extension, c.html, c.permissions)
				if got.Approved != c.approved {
					t.Errorf("%s, %s: approved = %v, wanted %v", name, c.what, got.Approved, c.approved)
				}
				if want := []string{"traffic:read", "traffic:write"}; !got.Known || !slices.Equal(got.Permissions, want) {
					t.Errorf("%s, %s: approved before with %v, wanted %v", name, c.what, got.Permissions, want)
				}
			}
		}
		if raw := readAppConfig(t, dir); strings.Contains(raw, "Notes</h1>") {
			t.Fatalf("wanted a hash of the HTML, got the HTML:\n%s", raw)
		}
	})

	t.Run("permissions approved apart don't add up", func(t *testing.T) {
		app := loadConfigApp(t, t.TempDir())
		approveInterface(t, app, extension, html, "traffic:read")
		approveInterface(t, app, extension, html, "network")
		if app.ReviewInterface(extension, html, []string{"network", "traffic:read"}).Approved {
			t.Fatal("wanted both together to ask")
		}
	})

	t.Run("approving again keeps one approval, the newest last", func(t *testing.T) {
		dir := t.TempDir()
		app := loadConfigApp(t, dir)
		approveInterface(t, app, extension, html)
		approveInterface(t, app, extension, "v2", "network")
		approveInterface(t, app, extension, html, "traffic:read")
		saved, _ := parsedAppConfig(t, readAppConfig(t, dir))[interfaceApprovalsKey].([]any)
		if len(saved) != 2 {
			t.Fatalf("wanted 2 approvals, got %v", saved)
		}
		if got := app.ReviewInterface(extension, "v3", nil).Permissions; !slices.Equal(got, []string{"traffic:read"}) {
			t.Fatalf("wanted the newest approval's permissions, got %v", got)
		}
	})

	t.Run("whether it starts with the project is each approval's own, and never decides whether it asks", func(t *testing.T) {
		dir := t.TempDir()
		app := loadConfigApp(t, dir)
		approve := func(html string, background bool, permissions ...string) {
			t.Helper()
			if err := app.ApproveInterface(extension, html, permissions, background); err != nil {
				t.Fatal(err)
			}
		}
		approve(html, true, "traffic:read")
		// Another version that didn't say so, and the first with more permissions.
		approve("v2", false)
		approve(html, false, "traffic:read", "network")
		app = loadConfigApp(t, dir)
		for _, c := range []struct {
			html        string
			permissions []string
			background  bool
		}{{html, []string{"traffic:read"}, true}, {html, []string{"network"}, false}, {"v2", nil, false}} {
			got := app.ReviewInterface(extension, c.html, c.permissions)
			if !got.Approved || got.Background != c.background || got.LastBackground {
				t.Errorf("%q with %v: got %+v, wanted approved, background %v, last without", c.html, c.permissions, got, c.background)
			}
		}
		// Approving v2 again, in a prompt that says so.
		approve("v2", true)
		if got := app.ReviewInterface(extension, "v2", nil); !got.Background || !got.LastBackground {
			t.Errorf("got %+v, wanted both to start with the project", got)
		}
	})

	t.Run("an unusable section approves nothing", func(t *testing.T) {
		dir := t.TempDir()
		writeAppConfig(t, dir, "interface_approvals: yes\n")
		if app := loadConfigApp(t, dir); app.ReviewInterface(extension, html, nil).Approved {
			t.Fatal("wanted it to ask")
		}
	})

	t.Run("an approval that can't be saved isn't one", func(t *testing.T) {
		dir := t.TempDir()
		app := loadConfigApp(t, dir)
		writeAppConfig(t, dir, "[broken")
		if err := app.ApproveInterface(extension, html, nil, false); err == nil {
			t.Fatal("wanted an error")
		}
		if app.ReviewInterface(extension, html, nil).Approved {
			t.Fatal("wanted it to ask")
		}
	})
}
