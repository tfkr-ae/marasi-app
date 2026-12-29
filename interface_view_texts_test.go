//go:build !server && !android && !windows && !(linux && gtk3)

package main

import (
	"slices"
	"testing"
)

func TestAViewHearsEachTextOnceAndEveryAskIsAnswered(t *testing.T) {
	var texts viewTexts
	var got []string
	answer := func(list string) { got = append(got, list) }
	texts.say("a")
	texts.say("b")
	texts.ask(answer)
	texts.ask(answer)
	texts.say("c")
	texts.ask(answer)
	texts.ask(answer)
	texts.end()
	if want := []string{`["a","b"]`, `["c"]`, `[]`, `[]`}; !slices.Equal(got, want) {
		t.Errorf("got %v, want %v", got, want)
	}
}
