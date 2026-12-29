package main

import (
	"slices"
	"testing"
)

func TestAnInterfaceTurnedOnOrOffStaysSoAfterARestart(t *testing.T) {
	dir := t.TempDir()
	app := loadConfigApp(t, dir)
	for _, on := range []bool{false, true, false} {
		if _, err := app.SetInterfaceStart("acme/notes", on); err != nil {
			t.Fatal(err)
		}
		got := loadConfigApp(t, dir).InterfaceStarts()
		if slices.Contains(got.Off, "acme/notes") == on || slices.Contains(got.On, "acme/notes") != on {
			t.Fatalf("turned on = %v, but got %+v", on, got)
		}
	}
}
