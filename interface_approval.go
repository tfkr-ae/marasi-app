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
// permissions it was shown with, sorted. Extension is the package ID, which
// only tells what was approved for that extension before: a service names its
// packages as it likes, so it decides nothing.
type InterfaceApproval struct {
	Extension   string   `yaml:"extension"`
	HTML        string   `yaml:"html"`
	Permissions []string `yaml:"permissions"`
}

// InterfaceReview is what this device knows of an interface it received.
type InterfaceReview struct {
	// Approved is whether it may run: this HTML was approved with these
	// permissions, or more.
	Approved bool `json:"approved"`
	// Known is whether anything was approved for the extension here, and
	// Permissions those of its newest approval. A binding turns a null list
	// into an empty one, which can't say that there was none.
	Known       bool     `json:"known"`
	Permissions []string `json:"permissions"`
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
		}
		if approval.Extension == extension {
			review.Known = true
			review.Permissions = append([]string{}, approval.Permissions...)
		}
	}
	return review
}

// ApproveInterface approves html with permissions on this device. The new
// approval takes the place of those it covers. On error nothing is approved.
func (a *App) ApproveInterface(extension, html string, permissions []string) error {
	cfg := a.Config
	cfg.mu.Lock()
	defer cfg.mu.Unlock()
	approval := InterfaceApproval{Extension: extension, HTML: hashInterface(html), Permissions: append([]string{}, permissions...)}
	slices.Sort(approval.Permissions)
	next := slices.DeleteFunc(slices.Clone(cfg.interfaceApprovals), func(old InterfaceApproval) bool {
		return old.Extension == extension && old.HTML == approval.HTML && within(old.Permissions, approval.Permissions)
	})
	next = append(next, approval)
	if err := writeConfigKeys(cfg.path(), map[string]any{interfaceApprovalsKey: next}); err != nil {
		return fmt.Errorf("saving the interface's approval: %w", err)
	}
	cfg.interfaceApprovals = next
	return nil
}
