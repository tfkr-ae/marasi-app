//go:build !server && !android && !windows && !(linux && gtk3)

package main

import "encoding/json"

// viewTexts is what a WebKit view's page has yet to hear. The page asks for the
// next texts and is answered once there are some (relay.js), since WebKit has
// no other way in that doesn't count as a click. Used on the main thread only.
type viewTexts struct {
	waiting []string
	// answer gives the page a JSON list of texts, nil while it doesn't ask.
	answer func(texts string)
}

func (t *viewTexts) say(text string) {
	t.waiting = append(t.waiting, text)
	t.give()
}

func (t *viewTexts) ask(answer func(texts string)) {
	t.end()
	t.answer = answer
	t.give()
}

func (t *viewTexts) give() {
	if t.answer == nil || len(t.waiting) == 0 {
		return
	}
	texts, err := json.Marshal(t.waiting)
	if err != nil {
		texts = []byte("[]")
	}
	answer := t.answer
	t.waiting, t.answer = nil, nil
	answer(string(texts))
}

// end answers whoever still asks: WebKit wants each asked to be.
func (t *viewTexts) end() {
	if t.answer != nil {
		t.answer("[]")
		t.answer = nil
	}
}
