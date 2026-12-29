//go:build !ios && !server

package main

// const char *marasiInterfacesBlocked(void);
import "C"

func interfacesBlocked() string {
	if why := C.marasiInterfacesBlocked(); why != nil {
		return C.GoString(why)
	}
	return ""
}
