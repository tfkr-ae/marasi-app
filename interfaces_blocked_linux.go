//go:build !android && !server && !purego && !gtk3

package main

// const char *marasi_interfaces_blocked(void);
import "C"

func interfacesBlocked() string {
	if C.marasi_interfaces_blocked() != nil {
		return cantStayOffline
	}
	return ""
}
