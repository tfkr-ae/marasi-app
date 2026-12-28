//go:build ios

package main

import "github.com/wailsapp/wails/v3/pkg/application"

func init() {
	platformOpenAddress = func(address string) error {
		application.IOS.OpenURL(address)
		return nil
	}
}
