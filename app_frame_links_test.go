package main

import (
	"slices"
	"testing"
)

func TestLinksAreKeptInWhileAnyWindowShowsAnInterface(t *testing.T) {
	var links frameLinks
	var kept []bool
	set := func(id uint, shown bool) { links.set(id, shown, func(k bool) { kept = append(kept, k) }) }
	set(1, false)
	set(1, true)
	set(2, true)
	set(1, false)
	set(2, false)
	if want := []bool{false, true, true, true, false}; !slices.Equal(kept, want) {
		t.Errorf("kept in %v, want %v", kept, want)
	}
}
