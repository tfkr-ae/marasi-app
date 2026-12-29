package main

import (
	"go/ast"
	"go/parser"
	"go/token"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
)

// On Windows the frame script reaches Wails' web view through its unexported
// names (frame_webrtc_windows.go, frame_links_windows.go), which the compiler can't check. This reads
// them from the Wails version go.mod pins, on any system.
func TestWailsKeepsTheWebViewFrameScriptsNeed(t *testing.T) {
	out, err := exec.Command("go", "list", "-m", "-f", "{{.Dir}}", "github.com/wailsapp/wails/v3").Output()
	if err != nil {
		t.Fatalf("finding the Wails module: %v", err)
	}
	wails := strings.TrimSpace(string(out))
	application := filepath.Join(wails, "pkg", "application")
	for _, field := range []struct{ file, typeName, name, want string }{
		{filepath.Join(application, "webview_window.go"), "WebviewWindow", "impl", "webviewWindowImpl"},
		{filepath.Join(application, "webview_window_windows.go"), "windowsWebviewWindow", "chromium", "*edge.Chromium"},
		{filepath.Join(wails, "internal", "webview2", "pkg", "edge", "chromium.go"), "Chromium", "webview", "*ICoreWebView2"},
	} {
		if got := structField(t, field.file, field.typeName, field.name); got != field.want {
			t.Errorf("%s.%s is %q, want %q", field.typeName, field.name, got, field.want)
		}
	}
	if !hasInitMethod(t, filepath.Join(wails, "internal", "webview2", "pkg", "edge", "chromium.go")) {
		t.Error("(*Chromium).Init(string) is gone")
	}
}

func parseGo(t *testing.T, path string) *ast.File {
	t.Helper()
	file, err := parser.ParseFile(token.NewFileSet(), path, nil, parser.SkipObjectResolution)
	if err != nil {
		t.Fatal(err)
	}
	return file
}

// typeText is a field or parameter type as written: a name, a.B or *a.B.
func typeText(expr ast.Expr) string {
	switch e := expr.(type) {
	case *ast.Ident:
		return e.Name
	case *ast.SelectorExpr:
		return typeText(e.X) + "." + e.Sel.Name
	case *ast.StarExpr:
		return "*" + typeText(e.X)
	}
	return ""
}

func structField(t *testing.T, path, typeName, name string) (typed string) {
	t.Helper()
	ast.Inspect(parseGo(t, path), func(n ast.Node) bool {
		spec, ok := n.(*ast.TypeSpec)
		if !ok || spec.Name.Name != typeName {
			return true
		}
		if s, ok := spec.Type.(*ast.StructType); ok {
			for _, field := range s.Fields.List {
				for _, ident := range field.Names {
					if ident.Name == name {
						typed = typeText(field.Type)
					}
				}
			}
		}
		return false
	})
	return typed
}

func hasInitMethod(t *testing.T, path string) bool {
	t.Helper()
	for _, decl := range parseGo(t, path).Decls {
		f, ok := decl.(*ast.FuncDecl)
		if ok && f.Name.Name == "Init" && f.Recv != nil && typeText(f.Recv.List[0].Type) == "*Chromium" {
			params := f.Type.Params.List
			return len(params) == 1 && typeText(params[0].Type) == "string"
		}
	}
	return false
}
