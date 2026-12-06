package main

import (
	"context"
	"fmt"
	"sort"
	"strings"
)

// The tool pages hold their non-empty documents in memory, by kind
// ("drawing" for Excalidraw, "recipe" for CyberChef). Each window's frontend
// reports them (toolDocuments.js), so switching the project or quitting asks
// before they are lost. A Marasi document store replaces this later
// (GLOSSARY: Drawing, Recipe).

// SetOpenToolDocuments records how many non-empty documents of kind the
// calling window holds. The frontend calls it whenever that number changes.
func (a *App) SetOpenToolDocuments(ctx context.Context, kind string, count int) {
	a.work.report(callingWindow(ctx), func(work *windowWork) {
		if count <= 0 {
			delete(work.toolDocs, kind)
			return
		}
		work.toolDocs[kind] = count
	})
}

// toolDocumentsMessage names the open documents counts holds by kind, such
// as "2 drawings and 1 recipe exist only in memory. Switch Project will
// discard them.", or is empty. Kinds are named in alphabetical order.
func toolDocumentsMessage(counts map[string]int, action string) string {
	kinds := make([]string, 0, len(counts))
	total := 0
	for kind, count := range counts {
		kinds = append(kinds, kind)
		total += count
	}
	if total == 0 {
		return ""
	}
	sort.Strings(kinds)
	parts := make([]string, len(kinds))
	for i, kind := range kinds {
		count := counts[kind]
		noun := kind
		if count != 1 {
			noun += "s"
		}
		parts[i] = fmt.Sprintf("%d %s", count, noun)
	}
	if total == 1 {
		return parts[0] + " exists only in memory. " + action + " will discard it."
	}
	return strings.Join(parts, " and ") + " exist only in memory. " + action + " will discard them."
}
