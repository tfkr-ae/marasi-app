package main

import (
	"bytes"
	"compress/gzip"
	"container/list"
	"io"
	"io/fs"
	"net/http"
	"path"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/wailsapp/wails/v3/pkg/application"
)

// newAssetHandler serves the frontend build, in which the build step
// (frontend/gzipBuild.js) replaced each file that compresses well with
// <name>.gz. Wails' own file server does the serving, so content types (by
// the original name), Range, HEAD and its fallbacks stay as they were; it
// sees each such file under its original name.
//
// With gzipPassthrough, a request that accepts gzip gets the stored bytes
// with Content-Encoding: gzip. Only a client that decodes it may get them,
// so main passes it only for the server build (serverBuild), whose client is
// a browser over HTTP. The native web views get no passthrough: WKWebView's
// custom scheme (macOS, iOS) neither sends Accept-Encoding nor decodes the
// body, Wails' Android path drops request and response headers, and
// WebView2 and WebKitGTK are untested, so every other response is
// decompressed here.
func newAssetHandler(build fs.FS, gzipPassthrough bool) http.Handler {
	decoded := application.AssetFileServerFS(newGunzipFS(build))
	if !gzipPassthrough {
		return decoded
	}
	// Pre-index stored files once at startup and share a single
	// AssetFileServerFS handler across all gzip requests instead of
	// constructing one per HTTP request.
	allPaths, gzPaths := indexAssetPaths(build)
	rawGzip := application.AssetFileServerFS(&gzipFS{base: build})
	return http.HandlerFunc(func(rw http.ResponseWriter, req *http.Request) {
		rw.Header().Add("Vary", "Accept-Encoding")
		if !acceptsGzip(req.Header.Get("Accept-Encoding")) {
			decoded.ServeHTTP(rw, req)
			return
		}
		clean := strings.TrimPrefix(path.Clean("/"+req.URL.Path), "/")
		encoded := isEncodedPath(clean, allPaths, gzPaths)
		rawGzip.ServeHTTP(&encodingWriter{ResponseWriter: rw, encoded: encoded}, req)
	})
}

func indexAssetPaths(build fs.FS) (allPaths map[string]bool, gzPaths map[string]bool) {
	allPaths = make(map[string]bool)
	gzPaths = make(map[string]bool)
	_ = fs.WalkDir(build, ".", func(p string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() {
			return nil
		}
		allPaths[p] = true
		if strings.HasSuffix(p, ".gz") {
			orig := strings.TrimSuffix(p, ".gz")
			allPaths[orig] = true
			if _, statErr := fs.Stat(build, orig); statErr != nil {
				gzPaths[orig] = true
			}
		}
		return nil
	})
	return allPaths, gzPaths
}

// isEncodedPath mirrors Wails AssetFileServerFS path resolution (direct file,
// extensionless <path>.html, directory index.html, or SPA fallback to root
// index.html) to determine whether the served file comes from a stored .gz.
func isEncodedPath(clean string, allPaths, gzPaths map[string]bool) bool {
	if clean == "" || clean == "." {
		return gzPaths["index.html"]
	}
	if allPaths[clean] {
		return gzPaths[clean]
	}
	if !strings.HasSuffix(clean, "/") && allPaths[clean+".html"] {
		return gzPaths[clean+".html"]
	}
	dirIndex := strings.TrimSuffix(clean, "/") + "/index.html"
	if allPaths[dirIndex] {
		return gzPaths[dirIndex]
	}
	return gzPaths["index.html"]
}

// acceptsGzip reports whether an Accept-Encoding value allows gzip.
func acceptsGzip(accept string) bool {
	for _, part := range strings.Split(accept, ",") {
		coding, params, _ := strings.Cut(strings.TrimSpace(part), ";")
		coding = strings.ToLower(strings.TrimSpace(coding))
		if coding != "gzip" && coding != "*" {
			continue
		}
		q := 1.0
		for _, param := range strings.Split(params, ";") {
			key, value, ok := strings.Cut(strings.TrimSpace(param), "=")
			if ok && strings.TrimSpace(key) == "q" {
				if parsed, err := strconv.ParseFloat(strings.TrimSpace(value), 64); err == nil {
					q = parsed
				}
			}
		}
		return q > 0
	}
	return false
}

// gzipFS presents <name>.gz as <name>, still compressed.
type gzipFS struct {
	base fs.FS
}

func (g *gzipFS) Open(name string) (fs.File, error) {
	f, err := g.base.Open(name)
	if err == nil {
		return f, nil
	}
	gz, gzErr := g.base.Open(name + ".gz")
	if gzErr != nil {
		return nil, err
	}
	return gz, nil
}

// encodingWriter marks a response from a stored .gz as gzip-encoded.
type encodingWriter struct {
	http.ResponseWriter
	encoded     bool
	wroteHeader bool
}

func (w *encodingWriter) WriteHeader(code int) {
	if !w.wroteHeader {
		w.wroteHeader = true
		if w.encoded && (code == http.StatusOK || code == http.StatusPartialContent) {
			w.Header().Set("Content-Encoding", "gzip")
		}
	}
	w.ResponseWriter.WriteHeader(code)
}

func (w *encodingWriter) Write(b []byte) (int, error) {
	if !w.wroteHeader {
		w.WriteHeader(http.StatusOK)
	}
	return w.ResponseWriter.Write(b)
}

func (w *encodingWriter) Unwrap() http.ResponseWriter { return w.ResponseWriter }

type cachedAsset struct {
	name string
	data []byte
	info memInfo
}

const (
	// Keep hot shell/route chunks cached without retaining 50-100 MB of
	// decompressed CyberChef/Excalidraw bundles forever on mobile/desktop.
	maxGunzipCacheBytes = 12 * 1024 * 1024
	maxGunzipEntryBytes = 4 * 1024 * 1024
)

// gunzipFS presents <name>.gz as <name>, decompressed with a bounded LRU cache.
type gunzipFS struct {
	base       fs.FS
	mu         sync.Mutex
	entries    map[string]*list.Element
	order      *list.List
	totalBytes int
}

func newGunzipFS(base fs.FS) *gunzipFS {
	return &gunzipFS{
		base:    base,
		entries: make(map[string]*list.Element),
		order:   list.New(),
	}
}

func (g *gunzipFS) get(name string) (cachedAsset, bool) {
	g.mu.Lock()
	defer g.mu.Unlock()
	if g.entries == nil {
		return cachedAsset{}, false
	}
	if elem, ok := g.entries[name]; ok {
		g.order.MoveToFront(elem)
		return elem.Value.(cachedAsset), true
	}
	return cachedAsset{}, false
}

func (g *gunzipFS) put(entry cachedAsset) {
	size := len(entry.data)
	if size > maxGunzipEntryBytes {
		return
	}
	g.mu.Lock()
	defer g.mu.Unlock()
	if g.entries == nil {
		g.entries = make(map[string]*list.Element)
		g.order = list.New()
	}
	if elem, ok := g.entries[entry.name]; ok {
		old := elem.Value.(cachedAsset)
		g.totalBytes -= len(old.data)
		elem.Value = entry
		g.totalBytes += size
		g.order.MoveToFront(elem)
	} else {
		elem := g.order.PushFront(entry)
		g.entries[entry.name] = elem
		g.totalBytes += size
	}
	for g.totalBytes > maxGunzipCacheBytes {
		back := g.order.Back()
		if back == nil {
			break
		}
		evicted := back.Value.(cachedAsset)
		g.order.Remove(back)
		delete(g.entries, evicted.name)
		g.totalBytes -= len(evicted.data)
	}
}

func (g *gunzipFS) Open(name string) (fs.File, error) {
	if entry, ok := g.get(name); ok {
		return &memFile{Reader: bytes.NewReader(entry.data), info: entry.info}, nil
	}
	f, err := g.base.Open(name)
	if err == nil {
		return f, nil
	}
	gz, gzErr := g.base.Open(name + ".gz")
	if gzErr != nil {
		return nil, err
	}
	defer gz.Close()
	info, err := gz.Stat()
	if err != nil {
		return nil, err
	}
	r, err := gzip.NewReader(gz)
	if err != nil {
		return nil, &fs.PathError{Op: "open", Path: name, Err: err}
	}
	defer r.Close()
	data, err := io.ReadAll(r)
	if err != nil {
		return nil, &fs.PathError{Op: "open", Path: name, Err: err}
	}
	entry := cachedAsset{
		name: name,
		data: data,
		info: memInfo{
			name:    info.Name()[:len(info.Name())-len(".gz")],
			size:    int64(len(data)),
			mode:    info.Mode(),
			modTime: info.ModTime(),
		},
	}
	g.put(entry)
	return &memFile{Reader: bytes.NewReader(entry.data), info: entry.info}, nil
}

// memFile is a decompressed asset: a seekable reader, as http.ServeContent
// needs for Range.
type memFile struct {
	*bytes.Reader
	info memInfo
}

func (f *memFile) Stat() (fs.FileInfo, error) { return f.info, nil }
func (f *memFile) Close() error               { return nil }

type memInfo struct {
	name    string
	size    int64
	mode    fs.FileMode
	modTime time.Time
}

func (i memInfo) Name() string       { return i.name }
func (i memInfo) Size() int64        { return i.size }
func (i memInfo) Mode() fs.FileMode  { return i.mode }
func (i memInfo) ModTime() time.Time { return i.modTime }
func (i memInfo) IsDir() bool        { return false }
func (i memInfo) Sys() any           { return nil }
