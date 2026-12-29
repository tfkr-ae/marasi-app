//go:build !ios && !server

package main

/*
#include <stdbool.h>
void marasiKeepLinksOfInterfaces(bool kept);
*/
import "C"

func keepLinksOfInterfaces(kept bool) { C.marasiKeepLinksOfInterfaces(C.bool(kept)) }
