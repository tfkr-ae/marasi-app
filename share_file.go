package main

// platformShareFile replaces the save dialog where there is none: iOS and
// Android set it to the platform share sheet (share_file_ios.go,
// share_file_android.go). On desktop it is nil, and a Save As shows the save
// dialog.
var platformShareFile func(name string, data []byte) (string, error)
