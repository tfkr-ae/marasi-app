package main

import (
	"testing"

	"aead.dev/minisign"
)

// A key pair made once with `minisign -G`, used only by these tests.
const testSigningPublicKey = "RWR2MnQ7OgeiRIR+LXFXyxjovzMjwhQ4prFrQdxLVGm00oJVrca0VGaC"

func TestDevelopmentBuildCarriesNoSigningKey(t *testing.T) {
	setSigningPublicKey(t, "")

	if key := loadSigningKey(); key != nil {
		t.Fatalf("a development build reported a signing key: %v", key)
	}
}

func TestBuildWithSigningKeyParsesIt(t *testing.T) {
	setSigningPublicKey(t, testSigningPublicKey)

	key := loadSigningKey()
	if key == nil {
		t.Fatal("a build with a signing key reported none")
	}
	var want minisign.PublicKey
	if err := want.UnmarshalText([]byte(testSigningPublicKey)); err != nil {
		t.Fatal(err)
	}
	if !key.Equal(want) {
		t.Fatalf("key = %v, want %v", *key, want)
	}
}

func TestBuildWithMalformedSigningKeyFails(t *testing.T) {
	setSigningPublicKey(t, "not-a-minisign-key")

	if key := loadSigningKey(); key != nil {
		t.Fatalf("a malformed signing key parsed as %v, want nil", key)
	}
}

func setSigningPublicKey(t *testing.T, key string) {
	t.Helper()
	old := signingPublicKey
	signingPublicKey = key
	t.Cleanup(func() { signingPublicKey = old })
}
