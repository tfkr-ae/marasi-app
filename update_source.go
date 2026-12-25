package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"

	"github.com/tfkr-ae/marasi-app/internal/marasicli"
)

// releaseSource reads Marasi App releases from the GitHub releases API at
// base (https://api.github.com/repos/<owner>/<repo>, or a fake in tests).
type releaseSource struct {
	base   string
	client *http.Client
}

// errReleaseNotFound: GitHub has no such release (no release published yet,
// or the nightly is being republished).
var errReleaseNotFound = errors.New("release not found")

// latestRelease returns the latest release that is not a prerelease.
func (s releaseSource) latestRelease(ctx context.Context) (marasicli.Release, error) {
	return s.get(ctx, "/releases/latest")
}

// releaseByTag returns the release tagged tag, such as "nightly".
func (s releaseSource) releaseByTag(ctx context.Context, tag string) (marasicli.Release, error) {
	return s.get(ctx, "/releases/tags/"+url.PathEscape(tag))
}

func (s releaseSource) get(ctx context.Context, path string) (marasicli.Release, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, strings.TrimSuffix(s.base, "/")+path, nil)
	if err != nil {
		return marasicli.Release{}, fmt.Errorf("building the GitHub request: %w", err)
	}
	req.Header.Set("Accept", "application/vnd.github+json")
	req.Header.Set("X-GitHub-Api-Version", "2022-11-28")
	req.Header.Set("User-Agent", "marasi-app")

	res, err := s.client.Do(req)
	if err != nil {
		return marasicli.Release{}, fmt.Errorf("could not reach GitHub: %w", unwrapURLError(err))
	}
	defer res.Body.Close()

	switch {
	case res.StatusCode == http.StatusNotFound:
		return marasicli.Release{}, errReleaseNotFound
	case res.StatusCode == http.StatusForbidden && res.Header.Get("X-RateLimit-Remaining") == "0",
		res.StatusCode == http.StatusTooManyRequests:
		return marasicli.Release{}, errors.New("GitHub's rate limit for update checks is used up; try again in an hour")
	case res.StatusCode != http.StatusOK:
		return marasicli.Release{}, fmt.Errorf("GitHub answered %s", res.Status)
	}

	var release marasicli.Release
	if err := json.NewDecoder(io.LimitReader(res.Body, 4<<20)).Decode(&release); err != nil {
		return marasicli.Release{}, fmt.Errorf("reading GitHub's answer: %w", err)
	}
	return release, nil
}

// unwrapURLError drops the "Get <url>:" prefix net/http adds, which repeats
// the API address in a message meant for a researcher.
func unwrapURLError(err error) error {
	var urlErr *url.Error
	if errors.As(err, &urlErr) {
		return urlErr.Err
	}
	return err
}
