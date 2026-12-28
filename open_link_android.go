//go:build android

package main

import "github.com/wailsapp/wails/v3/pkg/application"

func init() {
	platformOpenAddress = func(address string) error {
		application.Android.OpenURL(address)
		return nil
	}
}
