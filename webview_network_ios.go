//go:build ios

package main

/*
#cgo CFLAGS: -x objective-c -fobjc-arc
#cgo LDFLAGS: -framework WebKit -framework Network
#include <stdbool.h>
#include <stdlib.h>
const char *marasiLimitWebViewNetwork(bool closed, const char *hosts);
*/
import "C"

import (
	"errors"
	"fmt"
	"net/url"
	"strings"
	"unsafe"
)

func limitWebViewNetwork(network WebViewNetwork) error {
	hosts := make([]string, 0, len(network.Origins))
	for _, origin := range network.Origins {
		u, err := url.Parse(origin)
		if err != nil || u.Hostname() == "" {
			return fmt.Errorf("%q isn't a service's address", origin)
		}
		hosts = append(hosts, u.Hostname())
	}
	list := C.CString(strings.Join(hosts, "\n"))
	defer C.free(unsafe.Pointer(list))
	if why := C.marasiLimitWebViewNetwork(C.bool(network.Closed), list); why != nil {
		return errors.New(C.GoString(why))
	}
	return nil
}
