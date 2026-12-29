package main

import (
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"log"
	"slices"

	"go.yaml.in/yaml/v3"
)

// The extension interfaces approved on this device, in the
// `interface_approvals` section of marasi_appconfig.yaml, oldest first. They
// hold across projects and connections, and never reach either
// (docs/adr/2026-12-28-interface-approval-is-kept-per-device-by-html-hash.md).

const interfaceApprovalsKey = "interface_approvals"

// InterfaceApproval is one approval: the HTML it was for, as a hash, and the
// permissions it was shown with, sorted. Background is whether it also said
// "Starts with the project", without which the interface runs only when it is
// visited; it never decides whether one asks. Extension is the package ID, which
// only tells what was approved for that extension before: a service names its
// packages as it likes, so it decides nothing.
type InterfaceApproval struct {
	Extension   string   `yaml:"extension"`
	HTML        string   `yaml:"html"`
	Permissions []string `yaml:"permissions"`
	Background  bool     `yaml:"background,omitempty"`
}

// InterfaceReview is what this device knows of an interface it received.
type InterfaceReview struct {
	// Approved is whether it may run: this HTML was approved with these
	// permissions, or more.
	Approved bool `json:"approved"`
	// Background is whether such an approval said that it starts with the
	// project.
	Background bool `json:"background"`
	// Known is whether anything was approved for the extension here.
	// Permissions and LastBackground are its newest approval's. A binding
	// turns a null list into an empty one, which can't say that there was none.
	Known          bool     `json:"known"`
	Permissions    []string `json:"permissions"`
	LastBackground bool     `json:"last_background"`
}

// parseInterfaceApprovals reads the saved section. An unusable one is no
// approvals: every interface asks again.
func parseInterfaceApprovals(node *yaml.Node) []InterfaceApproval {
	if node == nil {
		return nil
	}
	var approvals []InterfaceApproval
	if err := node.Decode(&approvals); err != nil {
		log.Printf("[!] %s section unusable, every interface asks again: %v", interfaceApprovalsKey, err)
		return nil
	}
	return approvals
}

func hashInterface(html string) string {
	sum := sha256.Sum256([]byte(html))
	return "sha256:" + hex.EncodeToString(sum[:])
}

// within is whether every one of permissions is among granted.
func within(permissions, granted []string) bool {
	return !slices.ContainsFunc(permissions, func(p string) bool { return !slices.Contains(granted, p) })
}

// ReviewInterface returns whether html, as received, may run on this device
// with permissions, and what was approved for the extension before.
func (a *App) ReviewInterface(extension, html string, permissions []string) InterfaceReview {
	cfg := a.Config
	cfg.mu.Lock()
	defer cfg.mu.Unlock()
	hash := hashInterface(html)
	var review InterfaceReview
	for _, approval := range cfg.interfaceApprovals {
		if approval.HTML == hash && within(permissions, approval.Permissions) {
			review.Approved = true
			review.Background = review.Background || approval.Background
		}
		if approval.Extension == extension {
			review.Known = true
			review.Permissions = append([]string{}, approval.Permissions...)
			review.LastBackground = approval.Background
		}
	}
	return review
}

// ApproveInterface approves html with permissions on this device. background is
// whether the approval said that it starts with the project. The new approval
// takes the place of those it covers. On error nothing is approved.
func (a *App) ApproveInterface(extension, html string, permissions []string, background bool) error {
	cfg := a.Config
	cfg.mu.Lock()
	defer cfg.mu.Unlock()
	approval := InterfaceApproval{Extension: extension, HTML: hashInterface(html), Permissions: append([]string{}, permissions...), Background: background}
	slices.Sort(approval.Permissions)
	next := slices.DeleteFunc(slices.Clone(cfg.interfaceApprovals), func(old InterfaceApproval) bool {
		return old.Extension == extension && old.HTML == approval.HTML && within(old.Permissions, approval.Permissions) && (background || !old.Background)
	})
	next = append(next, approval)
	if err := writeConfigKeys(cfg.path(), map[string]any{interfaceApprovalsKey: next}); err != nil {
		return fmt.Errorf("saving the interface's approval: %w", err)
	}
	cfg.interfaceApprovals = next
	return nil
}
