package main

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestAndroidBackupExcludesEncryptedPasswordStore(t *testing.T) {
	manifest, err := os.ReadFile(filepath.Join("build", "android", "app", "src", "main", "AndroidManifest.xml"))
	if err != nil {
		t.Fatalf("reading AndroidManifest.xml: %v", err)
	}
	text := string(manifest)
	if !strings.Contains(text, `android:fullBackupContent="@xml/backup_rules"`) {
		t.Fatalf("AndroidManifest.xml must wire android:fullBackupContent to @xml/backup_rules")
	}
	if !strings.Contains(text, `android:dataExtractionRules="@xml/data_extraction_rules"`) {
		t.Fatalf("AndroidManifest.xml must wire android:dataExtractionRules to @xml/data_extraction_rules")
	}

	for _, name := range []string{"backup_rules.xml", "data_extraction_rules.xml"} {
		path := filepath.Join("build", "android", "app", "src", "main", "res", "xml", name)
		data, err := os.ReadFile(path)
		if err != nil {
			t.Fatalf("reading %s: %v", name, err)
		}
		xml := string(data)
		if !strings.Contains(xml, `domain="sharedpref"`) || !strings.Contains(xml, `path="wails_secure.xml"`) {
			t.Fatalf("%s must exclude sharedpref wails_secure.xml, got:\n%s", name, xml)
		}
		if name == "data_extraction_rules.xml" {
			if !strings.Contains(xml, "<cloud-backup>") || !strings.Contains(xml, "<device-transfer>") {
				t.Fatalf("%s must cover both cloud-backup and device-transfer", name)
			}
		}
	}
}
