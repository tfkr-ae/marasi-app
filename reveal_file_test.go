package main

import (
	"os"
	"path/filepath"
	goruntime "runtime"
	"slices"
	"strings"
	"testing"
)

// fakeReveal records the reveal commands instead of opening a file manager.
type fakeReveal struct{ calls []revealCall }

func withFakeReveal(app *App) *fakeReveal {
	fake := &fakeReveal{}
	app.revealFile = func(command revealCall) error {
		fake.calls = append(fake.calls, command)
		return nil
	}
	return fake
}

func TestRevealProjectFileRevealsAnExistingProject(t *testing.T) {
	app := newTestApp(t)
	reveal := withFakeReveal(app)
	path := filepath.Join(t.TempDir(), "acme.marasi")
	if err := os.WriteFile(path, nil, 0o600); err != nil {
		t.Fatal(err)
	}

	if err := app.RevealProjectFile(path); err != nil {
		t.Fatalf("wanted the reveal to run, got %v", err)
	}
	want := revealCommand(goruntime.GOOS, path)
	if len(reveal.calls) != 1 || !slices.Equal(reveal.calls[0].args, want.args) || reveal.calls[0].name != want.name {
		t.Fatalf("wanted %+v, got %+v", want, reveal.calls)
	}
}

func TestRevealCommandPerOS(t *testing.T) {
	tests := []struct {
		goos, path string
		want       revealCall
	}{
		{"darwin", "/Users/r/Marasi/acme.marasi", revealCall{name: "/usr/bin/open", args: []string{"-R", "/Users/r/Marasi/acme.marasi"}}},
		{"windows", `C:\Users\r\Marasi\acme corp.marasi`, revealCall{name: "explorer.exe", args: []string{`/select,C:\Users\r\Marasi\acme corp.marasi`}, ignoreExit: true}},
		{"linux", "/home/r/Marasi/acme.marasi", revealCall{name: "xdg-open", args: []string{"/home/r/Marasi"}}},
	}
	for _, test := range tests {
		t.Run(test.goos, func(t *testing.T) {
			got := revealCommand(test.goos, test.path)
			if got.name != test.want.name || !slices.Equal(got.args, test.want.args) || got.ignoreExit != test.want.ignoreExit {
				t.Fatalf("wanted %+v, got %+v", test.want, got)
			}
		})
	}
}

func TestRevealProjectFileRefusesWhatIsNotAProjectFile(t *testing.T) {
	dir := t.TempDir()
	notes := filepath.Join(dir, "notes.txt")
	folder := filepath.Join(dir, "folder.marasi")
	if err := os.WriteFile(notes, nil, 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.Mkdir(folder, 0o700); err != nil {
		t.Fatal(err)
	}
	tests := map[string]string{
		"a missing file":  filepath.Join(dir, "gone.marasi"),
		"another kind":    notes,
		"a folder":        folder,
		"a relative path": "acme.marasi",
		"no path":         "",
	}
	for name, path := range tests {
		t.Run(name, func(t *testing.T) {
			app := newTestApp(t)
			reveal := withFakeReveal(app)
			err := app.RevealProjectFile(path)
			if err == nil || len(reveal.calls) != 0 {
				t.Fatalf("wanted a refusal and no reveal, got %v and %+v", err, reveal.calls)
			}
			if !strings.Contains(err.Error(), "not a project file") {
				t.Fatalf("wanted the refusal to say why, got %q", err)
			}
		})
	}
}

func TestServerRevealLogsEachRevealToTheNamedFile(t *testing.T) {
	log := filepath.Join(t.TempDir(), "reveals.log")
	reveal := serverReveal(log)

	for _, path := range []string{"/p/acme.marasi", "/p/beta.marasi"} {
		if err := reveal(revealCommand("darwin", path)); err != nil {
			t.Fatalf("wanted the reveal logged, got %v", err)
		}
	}

	got, err := os.ReadFile(log)
	if err != nil {
		t.Fatal(err)
	}
	if want := "/usr/bin/open -R /p/acme.marasi\n/usr/bin/open -R /p/beta.marasi\n"; string(got) != want {
		t.Fatalf("wanted %q, got %q", want, got)
	}
}
