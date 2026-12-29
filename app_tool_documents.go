package main

import (
	"context"
	"fmt"
	"maps"
	"slices"
	"strings"
	"time"
)

// The tool pages hold Drawings ("drawing") and Recipes ("recipe") backed by
// Marasi's project document store (GLOSSARY: Drawing, Recipe), falling back to
// in-memory-only mode on older services that answer 404. Each window reports
// its unsaved counts (or non-empty in-memory counts in fallback mode), its
// mode, and whether any saves are currently pending so Go can flush pending
// saves before deciding whether to prompt on window close, quit, or restart.

// flushToolDocumentsEvent asks a window's frontend to flush pending tool
// document saves, push the final counts, and answer with ToolDocumentsFlushed.
const flushToolDocumentsEvent = "tool-documents-flush"

// defaultToolDocumentsFlushTimeout bounds the wait for a window's flush reply
// before deciding whether to prompt on window close or quit.
const defaultToolDocumentsFlushTimeout = 2 * time.Second

// SetOpenToolDocuments records how many unsaved documents (or non-empty
// in-memory documents in legacy 404 fallback mode) of kind the calling window
// holds. The frontend calls it whenever that number changes.
func (a *App) SetOpenToolDocuments(ctx context.Context, kind string, count int) {
	a.work.report(callingWindow(ctx), func(work *windowWork) {
		if count <= 0 {
			delete(work.toolDocs, kind)
			return
		}
		work.toolDocs[kind] = count
	})
}

// SetToolDocumentsMode records whether the calling window's tool documents are
// running in legacy 404 in-memory fallback mode (true) or persisted document
// store mode (false).
func (a *App) SetToolDocumentsMode(ctx context.Context, inMemory bool) {
	a.work.report(callingWindow(ctx), func(work *windowWork) {
		work.toolDocsInMemory = inMemory
	})
}

// SetPendingToolDocuments records whether the calling window currently has
// flushable pending tool-document saves or editor buffers.
func (a *App) SetPendingToolDocuments(ctx context.Context, pending bool) {
	a.work.report(callingWindow(ctx), func(work *windowWork) {
		work.toolDocsPending = pending
	})
}

// ToolDocumentsFlushed is the frontend's answer to flushToolDocumentsEvent
// from the calling window once pending tool-document saves have flushed (or
// hit the leave timeout) and updated counts have been pushed. An answer nobody
// waits for is dropped.
func (a *App) ToolDocumentsFlushed(ctx context.Context) {
	id := callingWindow(ctx)
	a.toolDocsFlushMu.Lock()
	reply := a.toolDocsFlushReply[id]
	delete(a.toolDocsFlushReply, id)
	a.toolDocsFlushMu.Unlock()
	if reply != nil {
		close(reply)
	}
}

// flushToolDocuments asks each window in windows to flush its pending tool
// document saves and waits up to toolDocsFlushTimeout for every window to
// reply. It reports whether every window replied before the deadline.
func (a *App) flushToolDocuments(windows []uint) bool {
	if len(windows) == 0 {
		return true
	}
	replies := map[uint]chan struct{}{}
	a.toolDocsFlushMu.Lock()
	if a.toolDocsFlushReply == nil {
		a.toolDocsFlushReply = map[uint]chan struct{}{}
	}
	for _, id := range windows {
		replies[id] = make(chan struct{})
		a.toolDocsFlushReply[id] = replies[id]
	}
	a.toolDocsFlushMu.Unlock()
	defer func() {
		a.toolDocsFlushMu.Lock()
		for id, reply := range replies {
			if a.toolDocsFlushReply[id] == reply {
				delete(a.toolDocsFlushReply, id)
			}
		}
		a.toolDocsFlushMu.Unlock()
	}()

	for _, id := range windows {
		a.sendTo(id, flushToolDocumentsEvent)
	}
	timeout := a.toolDocsFlushTimeout
	if timeout <= 0 {
		timeout = defaultToolDocumentsFlushTimeout
	}
	deadline := time.After(timeout)
	for _, id := range windows {
		select {
		case <-replies[id]:
		case <-deadline:
			return false
		}
	}
	return true
}

func formatDocumentKinds(counts map[string]int) (string, int) {
	total := 0
	parts := make([]string, 0, len(counts))
	for _, kind := range slices.Sorted(maps.Keys(counts)) {
		count := counts[kind]
		if count <= 0 {
			continue
		}
		total += count
		noun := kind
		if count != 1 {
			noun += "s"
		}
		parts = append(parts, fmt.Sprintf("%d %s", count, noun))
	}
	return strings.Join(parts, " and "), total
}

// toolDocumentsMessage names the unsaved tool documents in persisted mode
// ("1 drawing has unsaved changes. …") and/or the in-memory documents in
// legacy 404 fallback mode ("1 drawing exists only in memory. …"), or is
// empty. Kinds are named in alphabetical order.
func toolDocumentsMessage(persisted, memory map[string]int, pending bool, action string) string {
	var sentences []string
	if list, total := formatDocumentKinds(persisted); total > 0 {
		if total == 1 {
			sentences = append(sentences, list+" has unsaved changes. "+action+" will discard them.")
		} else {
			sentences = append(sentences, list+" have unsaved changes. "+action+" will discard them.")
		}
	}
	if list, total := formatDocumentKinds(memory); total > 0 {
		if total == 1 {
			sentences = append(sentences, list+" exists only in memory. "+action+" will discard it.")
		} else {
			sentences = append(sentences, list+" exist only in memory. "+action+" will discard them.")
		}
	}
	if len(sentences) == 0 && pending {
		sentences = append(sentences, "Drawings or recipes have unsaved changes. "+action+" will discard them.")
	}
	return strings.Join(sentences, " ")
}
