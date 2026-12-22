# Prettify benchmark results

Apple M2, 24 GB, Darwin 27.0.0. Written by `scripts/bench-prettify.sh`; every sample is in `results.json`. Times are ms, median / worst.

Text showing is from the pair's selection to the drawn text, and Longest freeze is the longest time the UI thread was held from then until the editor went quiet. Highlighting `auto` leaves bodies of 75,000 characters or more uncoloured; `enabled` colours and folds them. In slices means the editor's document was built by `src/lib/editorText.js` instead of from one string. The webview's window is uncovered throughout, as the app's is in use.

## Chrome (headless)

2026-12-22, `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/159.0.0.0 Safari/537.36`, 15 runs of each case. Longest gap with nothing to do: 5.6 ms. Runs that never went quiet within 8 s: 0 of 990.

| Body | Highlighting | Text | Worker round trip | Load | Text showing | Longest freeze | Longest freeze once showing |
| --- | --- | --- | --- | --- | --- | --- | --- |
| JSON 100 KB | auto | raw | – | 3.3 / 6.8 | 9.9 / 17 | 10 / 17 | 7.6 / 8.2 |
| JSON 100 KB | auto | prettified | 5.0 / 31 | 4.9 / 7.1 | 17 / 41 | 11 / 13 | 0.0 / 8.3 |
| JSON 100 KB | auto | prettified, in slices | 5.0 / 8.9 | 4.6 / 8.2 | 16 / 23 | 10 / 14 | 5.5 / 8.1 |
| JSON 100 KB | enabled | raw | – | 7.8 / 17 | 19 / 30 | 19 / 30 | 11 / 12 |
| JSON 100 KB | enabled | prettified | 5.7 / 9.4 | 6.2 / 9.8 | 27 / 35 | 12 / 15 | 11 / 11 |
| JSON 100 KB | enabled | prettified, in slices | 5.0 / 7.4 | 5.7 / 10 | 27 / 31 | 16 / 26 | 16 / 26 |
| JSON 1 MB | auto | raw | – | 3.6 / 4.5 | 10 / 12 | 10 / 12 | 0.0 / 8.2 |
| JSON 1 MB | auto | prettified | 42 / 48 | 9.6 / 12 | 53 / 61 | 12 / 15 | 0.0 / 9.0 |
| JSON 1 MB | auto | prettified, in slices | 30 / 41 | 10 / 11 | 41 / 55 | 9.3 / 10 | 0.0 / 0.0 |
| JSON 1 MB | enabled | raw | – | 6.9 / 13 | 19 / 23 | 20 / 23 | 17 / 21 |
| JSON 1 MB | enabled | prettified | 36 / 41 | 11 / 13 | 61 / 68 | 14 / 16 | 7.6 / 8.6 |
| JSON 1 MB | enabled | prettified, in slices | 37 / 41 | 11 / 14 | 64 / 72 | 12 / 21 | 7.4 / 9.6 |
| JSON 10 MB | auto | raw | – | 4.3 / 6.6 | 8.0 / 13 | 8.6 / 13 | 0.0 / 8.7 |
| JSON 10 MB | auto | prettified | 259 / 282 | 82 / 102 | 343 / 386 | 86 / 108 | 7.2 / 8.7 |
| JSON 10 MB | auto | prettified, in slices | 216 / 234 | 74 / 114 | 295 / 334 | 32 / 40 | 0.0 / 7.5 |
| JSON 10 MB | enabled | raw | – | 11 / 13 | 22 / 26 | 112 / 112 | 112 / 112 |
| JSON 10 MB | enabled | prettified | 233 / 252 | 84 / 90 | 317 / 348 | 88 / 94 | 4.4 / 11 |
| JSON 10 MB | enabled | prettified, in slices | 217 / 232 | 68 / 76 | 297 / 322 | 31 / 36 | 9.0 / 14 |
| XML 1 MB | auto | raw | – | 3.1 / 3.8 | 9.2 / 11 | 9.3 / 11 | 0.0 / 0.0 |
| XML 1 MB | auto | prettified | 50 / 55 | 4.9 / 5.5 | 59 / 63 | 8.8 / 10 | 0.0 / 10 |
| XML 1 MB | auto | prettified, in slices | 53 / 60 | 5.0 / 6.6 | 61 / 68 | 11 / 12 | 11 / 12 |
| XML 1 MB | enabled | raw | – | 12 / 16 | 26 / 31 | 26 / 31 | 15 / 20 |
| XML 1 MB | enabled | prettified | 50 / 56 | 5.9 / 9.1 | 62 / 69 | 12 / 16 | 11 / 12 |
| XML 1 MB | enabled | prettified, in slices | 49 / 60 | 6.4 / 8.2 | 62 / 73 | 11 / 13 | 11 / 12 |
| XML 10 MB | auto | raw | – | 4.4 / 8.3 | 10 / 15 | 10 / 15 | 0.0 / 7.7 |
| XML 10 MB | auto | prettified | 288 / 308 | 31 / 59 | 321 / 371 | 37 / 65 | 0.0 / 9.2 |
| XML 10 MB | auto | prettified, in slices | 289 / 303 | 34 / 43 | 324 / 346 | 20 / 21 | 0.0 / 11 |
| XML 10 MB | enabled | raw | – | 11 / 15 | 25 / 29 | 134 / 161 | 134 / 161 |
| XML 10 MB | enabled | prettified | 293 / 304 | 32 / 45 | 330 / 345 | 39 / 52 | 11 / 17 |
| XML 10 MB | enabled | prettified, in slices | 304 / 312 | 37 / 64 | 349 / 383 | 26 / 33 | 11 / 14 |
| HTML 1 MB | auto | raw | – | 3.0 / 4.6 | 9.8 / 12 | 9.7 / 12 | 0.0 / 6.3 |
| HTML 1 MB | auto | prettified | 67 / 89 | 3.5 / 3.9 | 74 / 94 | 8.1 / 9.4 | 8.1 / 9.4 |
| HTML 1 MB | auto | prettified, in slices | 68 / 74 | 3.5 / 3.7 | 74 / 80 | 4.4 / 4.7 | 0.0 / 0.0 |
| HTML 1 MB | enabled | raw | – | 12 / 18 | 25 / 28 | 36 / 42 | 36 / 42 |
| HTML 1 MB | enabled | prettified | 70 / 73 | 5.7 / 6.0 | 90 / 93 | 12 / 13 | 12 / 13 |
| HTML 1 MB | enabled | prettified, in slices | 71 / 76 | 4.3 / 5.7 | 90 / 94 | 11 / 14 | 11 / 14 |
| HTML 10 MB | auto | raw | – | 2.9 / 8.6 | 6.4 / 15 | 6.5 / 15 | 0.0 / 7.0 |
| HTML 10 MB | auto | prettified | 461 / 475 | 23 / 25 | 487 / 500 | 26 / 28 | 8.5 / 10 |
| HTML 10 MB | auto | prettified, in slices | 451 / 466 | 31 / 38 | 484 / 502 | 15 / 16 | 0.0 / 9.8 |
| HTML 10 MB | enabled | raw | – | 13 / 15 | 26 / 29 | 328 / 353 | 328 / 353 |
| HTML 10 MB | enabled | prettified | 462 / 478 | 25 / 26 | 501 / 517 | 29 / 30 | 12 / 14 |
| HTML 10 MB | enabled | prettified, in slices | 441 / 462 | 35 / 57 | 493 / 513 | 18 / 32 | 11 / 11 |
| jQuery 3.7.1 | auto | raw | – | 2.9 / 4.4 | 37 / 44 | 38 / 45 | 0.0 / 7.4 |
| jQuery 3.7.1 | auto | prettified | 14 / 18 | 1.5 / 3.1 | 22 / 25 | 5.7 / 11 | 0.0 / 0.0 |
| jQuery 3.7.1 | auto | prettified, in slices | 14 / 23 | 2.4 / 3.1 | 24 / 30 | 10 / 11 | 9.6 / 11 |
| jQuery 3.7.1 | enabled | raw | – | 13 / 16 | 49 / 60 | 49 / 60 | 24 / 25 |
| jQuery 3.7.1 | enabled | prettified | 13 / 15 | 6.7 / 11 | 32 / 39 | 19 / 25 | 11 / 18 |
| jQuery 3.7.1 | enabled | prettified, in slices | 12 / 17 | 4.5 / 7.0 | 27 / 34 | 14 / 21 | 11 / 12 |
| ECharts 5.6.0 | auto | raw | – | 4.4 / 6.3 | 12 / 14 | 11 / 13 | 0.0 / 0.0 |
| ECharts 5.6.0 | auto | prettified | 81 / 90 | 4.9 / 5.3 | 89 / 97 | 8.3 / 9.6 | 8.3 / 9.6 |
| ECharts 5.6.0 | auto | prettified, in slices | 80 / 91 | 4.9 / 6.0 | 87 / 99 | 6.1 / 10 | 0.0 / 10 |
| ECharts 5.6.0 | enabled | raw | – | 7.3 / 12 | 25 / 27 | 15 / 17 | 11 / 13 |
| ECharts 5.6.0 | enabled | prettified | 68 / 83 | 6.2 / 7.6 | 80 / 92 | 12 / 17 | 11 / 17 |
| ECharts 5.6.0 | enabled | prettified, in slices | 76 / 84 | 5.9 / 7.5 | 85 / 94 | 15 / 18 | 15 / 18 |
| Mermaid 11.4.1 | auto | raw | – | 6.4 / 9.4 | 13 / 22 | 13 / 22 | 0.0 / 8.4 |
| Mermaid 11.4.1 | auto | prettified | 140 / 165 | 10 / 11 | 153 / 179 | 14 / 15 | 0.0 / 14 |
| Mermaid 11.4.1 | auto | prettified, in slices | 138 / 146 | 11 / 11 | 151 / 160 | 10 / 14 | 10 / 14 |
| Mermaid 11.4.1 | enabled | raw | – | 14 / 17 | 30 / 36 | 34 / 41 | 34 / 41 |
| Mermaid 11.4.1 | enabled | prettified | 138 / 146 | 11 / 12 | 156 / 163 | 18 / 19 | 11 / 11 |
| Mermaid 11.4.1 | enabled | prettified, in slices | 134 / 144 | 13 / 23 | 155 / 169 | 14 / 23 | 11 / 12 |
| Bootstrap 5.3.3 | auto | raw | – | 3.7 / 4.9 | 11 / 24 | 11 / 13 | 0.0 / 8.4 |
| Bootstrap 5.3.3 | auto | prettified | 13 / 18 | 2.3 / 3.2 | 20 / 24 | 8.1 / 8.9 | 8.0 / 8.9 |
| Bootstrap 5.3.3 | auto | prettified, in slices | 18 / 20 | 3.0 / 4.5 | 25 / 30 | 7.9 / 11 | 0.0 / 11 |
| Bootstrap 5.3.3 | enabled | raw | – | 6.8 / 11 | 15 / 19 | 15 / 19 | 11 / 13 |
| Bootstrap 5.3.3 | enabled | prettified | 13 / 20 | 3.8 / 5.5 | 23 / 33 | 11 / 13 | 11 / 12 |
| Bootstrap 5.3.3 | enabled | prettified, in slices | 19 / 21 | 4.2 / 4.7 | 29 / 32 | 11 / 12 | 11 / 11 |

| Body | Highlighting | Text | Target | Median holds | Worst holds |
| --- | --- | --- | --- | --- | --- |
| JSON 100 KB | auto | prettified | Showing ≤ 50 | yes | yes |
| JSON 100 KB | auto | prettified | Freeze ≤ 50 | yes | yes |
| JSON 100 KB | auto | prettified, in slices | Showing ≤ 50 | yes | yes |
| JSON 100 KB | auto | prettified, in slices | Freeze ≤ 50 | yes | yes |
| JSON 100 KB | enabled | prettified | Showing ≤ 50 | yes | yes |
| JSON 100 KB | enabled | prettified | Freeze ≤ 50 | yes | yes |
| JSON 100 KB | enabled | prettified, in slices | Showing ≤ 50 | yes | yes |
| JSON 100 KB | enabled | prettified, in slices | Freeze ≤ 50 | yes | yes |
| JSON 1 MB | auto | prettified | Showing ≤ 150 | yes | yes |
| JSON 1 MB | auto | prettified | Freeze ≤ 50 | yes | yes |
| JSON 1 MB | auto | prettified, in slices | Showing ≤ 150 | yes | yes |
| JSON 1 MB | auto | prettified, in slices | Freeze ≤ 50 | yes | yes |
| JSON 1 MB | enabled | prettified | Showing ≤ 150 | yes | yes |
| JSON 1 MB | enabled | prettified | Freeze ≤ 50 | yes | yes |
| JSON 1 MB | enabled | prettified, in slices | Showing ≤ 150 | yes | yes |
| JSON 1 MB | enabled | prettified, in slices | Freeze ≤ 50 | yes | yes |
| JSON 10 MB | auto | prettified | Showing ≤ 1000 | yes | yes |
| JSON 10 MB | auto | prettified | Freeze ≤ 50 | **no** | **no** |
| JSON 10 MB | auto | prettified, in slices | Showing ≤ 1000 | yes | yes |
| JSON 10 MB | auto | prettified, in slices | Freeze ≤ 50 | yes | yes |
| JSON 10 MB | enabled | prettified | Showing ≤ 1000 | yes | yes |
| JSON 10 MB | enabled | prettified | Freeze ≤ 50 | **no** | **no** |
| JSON 10 MB | enabled | prettified, in slices | Showing ≤ 1000 | yes | yes |
| JSON 10 MB | enabled | prettified, in slices | Freeze ≤ 50 | yes | yes |
| XML 1 MB | auto | prettified | Showing ≤ 150 | yes | yes |
| XML 1 MB | auto | prettified | Freeze ≤ 50 | yes | yes |
| XML 1 MB | auto | prettified, in slices | Showing ≤ 150 | yes | yes |
| XML 1 MB | auto | prettified, in slices | Freeze ≤ 50 | yes | yes |
| XML 1 MB | enabled | prettified | Showing ≤ 150 | yes | yes |
| XML 1 MB | enabled | prettified | Freeze ≤ 50 | yes | yes |
| XML 1 MB | enabled | prettified, in slices | Showing ≤ 150 | yes | yes |
| XML 1 MB | enabled | prettified, in slices | Freeze ≤ 50 | yes | yes |
| XML 10 MB | auto | prettified | Showing ≤ 1000 | yes | yes |
| XML 10 MB | auto | prettified | Freeze ≤ 50 | yes | **no** |
| XML 10 MB | auto | prettified, in slices | Showing ≤ 1000 | yes | yes |
| XML 10 MB | auto | prettified, in slices | Freeze ≤ 50 | yes | yes |
| XML 10 MB | enabled | prettified | Showing ≤ 1000 | yes | yes |
| XML 10 MB | enabled | prettified | Freeze ≤ 50 | yes | **no** |
| XML 10 MB | enabled | prettified, in slices | Showing ≤ 1000 | yes | yes |
| XML 10 MB | enabled | prettified, in slices | Freeze ≤ 50 | yes | yes |
| HTML 1 MB | auto | prettified | Showing ≤ 150 | yes | yes |
| HTML 1 MB | auto | prettified | Freeze ≤ 50 | yes | yes |
| HTML 1 MB | auto | prettified, in slices | Showing ≤ 150 | yes | yes |
| HTML 1 MB | auto | prettified, in slices | Freeze ≤ 50 | yes | yes |
| HTML 1 MB | enabled | prettified | Showing ≤ 150 | yes | yes |
| HTML 1 MB | enabled | prettified | Freeze ≤ 50 | yes | yes |
| HTML 1 MB | enabled | prettified, in slices | Showing ≤ 150 | yes | yes |
| HTML 1 MB | enabled | prettified, in slices | Freeze ≤ 50 | yes | yes |
| HTML 10 MB | auto | prettified | Showing ≤ 1000 | yes | yes |
| HTML 10 MB | auto | prettified | Freeze ≤ 50 | yes | yes |
| HTML 10 MB | auto | prettified, in slices | Showing ≤ 1000 | yes | yes |
| HTML 10 MB | auto | prettified, in slices | Freeze ≤ 50 | yes | yes |
| HTML 10 MB | enabled | prettified | Showing ≤ 1000 | yes | yes |
| HTML 10 MB | enabled | prettified | Freeze ≤ 50 | yes | yes |
| HTML 10 MB | enabled | prettified, in slices | Showing ≤ 1000 | yes | yes |
| HTML 10 MB | enabled | prettified, in slices | Freeze ≤ 50 | yes | yes |
| jQuery 3.7.1 | auto | prettified | Showing ≤ 50 | yes | yes |
| jQuery 3.7.1 | auto | prettified | Freeze ≤ 50 | yes | yes |
| jQuery 3.7.1 | auto | prettified, in slices | Showing ≤ 50 | yes | yes |
| jQuery 3.7.1 | auto | prettified, in slices | Freeze ≤ 50 | yes | yes |
| jQuery 3.7.1 | enabled | prettified | Showing ≤ 50 | yes | yes |
| jQuery 3.7.1 | enabled | prettified | Freeze ≤ 50 | yes | yes |
| jQuery 3.7.1 | enabled | prettified, in slices | Showing ≤ 50 | yes | yes |
| jQuery 3.7.1 | enabled | prettified, in slices | Freeze ≤ 50 | yes | yes |
| ECharts 5.6.0 | auto | prettified | Showing ≤ 150 | yes | yes |
| ECharts 5.6.0 | auto | prettified | Freeze ≤ 50 | yes | yes |
| ECharts 5.6.0 | auto | prettified, in slices | Showing ≤ 150 | yes | yes |
| ECharts 5.6.0 | auto | prettified, in slices | Freeze ≤ 50 | yes | yes |
| ECharts 5.6.0 | enabled | prettified | Showing ≤ 150 | yes | yes |
| ECharts 5.6.0 | enabled | prettified | Freeze ≤ 50 | yes | yes |
| ECharts 5.6.0 | enabled | prettified, in slices | Showing ≤ 150 | yes | yes |
| ECharts 5.6.0 | enabled | prettified, in slices | Freeze ≤ 50 | yes | yes |
| Mermaid 11.4.1 | auto | prettified | Freeze ≤ 50 | yes | yes |
| Mermaid 11.4.1 | auto | prettified, in slices | Freeze ≤ 50 | yes | yes |
| Mermaid 11.4.1 | enabled | prettified | Freeze ≤ 50 | yes | yes |
| Mermaid 11.4.1 | enabled | prettified, in slices | Freeze ≤ 50 | yes | yes |
| Bootstrap 5.3.3 | auto | prettified | Freeze ≤ 50 | yes | yes |
| Bootstrap 5.3.3 | auto | prettified, in slices | Freeze ≤ 50 | yes | yes |
| Bootstrap 5.3.3 | enabled | prettified | Freeze ≤ 50 | yes | yes |
| Bootstrap 5.3.3 | enabled | prettified, in slices | Freeze ≤ 50 | yes | yes |

## macOS webview (WKWebView)

2026-12-22, `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)`, 15 runs of each case. Longest gap with nothing to do: 0.0 ms. Runs that never went quiet within 8 s: 0 of 990.

| Body | Highlighting | Text | Worker round trip | Load | Text showing | Longest freeze | Longest freeze once showing |
| --- | --- | --- | --- | --- | --- | --- | --- |
| JSON 100 KB | auto | raw | – | 3.0 / 9.0 | 20 / 28 | 20 / 28 | 0.0 / 12 |
| JSON 100 KB | auto | prettified | 6.0 / 34 | 5.0 / 7.0 | 30 / 53 | 19 / 25 | 0.0 / 11 |
| JSON 100 KB | auto | prettified, in slices | 4.0 / 7.0 | 5.0 / 9.0 | 28 / 32 | 20 / 25 | 0.0 / 11 |
| JSON 100 KB | enabled | raw | – | 6.0 / 17 | 37 / 43 | 37 / 43 | 11 / 14 |
| JSON 100 KB | enabled | prettified | 4.0 / 7.0 | 5.0 / 11 | 34 / 38 | 24 / 32 | 11 / 14 |
| JSON 100 KB | enabled | prettified, in slices | 4.0 / 6.0 | 6.0 / 9.0 | 34 / 36 | 24 / 32 | 11 / 11 |
| JSON 1 MB | auto | raw | – | 4.0 / 6.0 | 20 / 23 | 20 / 23 | 0.0 / 3.0 |
| JSON 1 MB | auto | prettified | 34 / 42 | 9.0 / 11 | 50 / 60 | 16 / 17 | 0.0 / 11 |
| JSON 1 MB | auto | prettified, in slices | 33 / 44 | 9.0 / 12 | 50 / 62 | 8.0 / 15 | 0.0 / 14 |
| JSON 1 MB | enabled | raw | – | 6.0 / 9.0 | 37 / 40 | 37 / 40 | 12 / 17 |
| JSON 1 MB | enabled | prettified | 34 / 41 | 10 / 11 | 64 / 70 | 13 / 24 | 3.0 / 8.0 |
| JSON 1 MB | enabled | prettified, in slices | 32 / 38 | 10 / 12 | 62 / 69 | 13 / 18 | 3.0 / 13 |
| JSON 10 MB | auto | raw | – | 4.0 / 10 | 20 / 24 | 20 / 24 | 0.0 / 11 |
| JSON 10 MB | auto | prettified | 183 / 203 | 50 / 59 | 236 / 267 | 54 / 60 | 0.0 / 15 |
| JSON 10 MB | auto | prettified, in slices | 168 / 194 | 51 / 57 | 229 / 263 | 31 / 46 | 7.0 / 24 |
| JSON 10 MB | enabled | raw | – | 7.0 / 10 | 36 / 40 | 112 / 159 | 112 / 159 |
| JSON 10 MB | enabled | prettified | 168 / 181 | 49 / 62 | 227 / 244 | 58 / 63 | 11 / 22 |
| JSON 10 MB | enabled | prettified, in slices | 161 / 188 | 51 / 64 | 220 / 252 | 35 / 38 | 11 / 24 |
| XML 1 MB | auto | raw | – | 4.0 / 5.0 | 21 / 23 | 21 / 23 | 2.0 / 9.0 |
| XML 1 MB | auto | prettified | 49 / 61 | 4.0 / 5.0 | 62 / 74 | 12 / 14 | 2.0 / 3.0 |
| XML 1 MB | auto | prettified, in slices | 49 / 60 | 5.0 / 5.0 | 62 / 72 | 12 / 12 | 0.0 / 9.0 |
| XML 1 MB | enabled | raw | – | 8.0 / 13 | 44 / 45 | 44 / 45 | 12 / 17 |
| XML 1 MB | enabled | prettified | 49 / 55 | 5.0 / 8.0 | 70 / 77 | 17 / 23 | 11 / 11 |
| XML 1 MB | enabled | prettified, in slices | 48 / 55 | 5.0 / 6.0 | 69 / 77 | 19 / 22 | 11 / 13 |
| XML 10 MB | auto | raw | – | 4.0 / 7.0 | 20 / 24 | 20 / 24 | 0.0 / 6.0 |
| XML 10 MB | auto | prettified | 298 / 336 | 26 / 27 | 332 / 371 | 32 / 36 | 0.0 / 11 |
| XML 10 MB | auto | prettified, in slices | 299 / 307 | 28 / 33 | 334 / 343 | 16 / 28 | 5.0 / 17 |
| XML 10 MB | enabled | raw | – | 8.0 / 11 | 43 / 45 | 113 / 129 | 113 / 129 |
| XML 10 MB | enabled | prettified | 296 / 308 | 27 / 30 | 339 / 348 | 30 / 46 | 11 / 11 |
| XML 10 MB | enabled | prettified, in slices | 298 / 303 | 29 / 43 | 340 / 357 | 20 / 32 | 11 / 22 |
| HTML 1 MB | auto | raw | – | 4.0 / 6.0 | 21 / 24 | 21 / 24 | 3.0 / 9.0 |
| HTML 1 MB | auto | prettified | 69 / 131 | 3.0 / 4.0 | 80 / 142 | 10 / 12 | 3.0 / 7.0 |
| HTML 1 MB | auto | prettified, in slices | 69 / 99 | 3.0 / 5.0 | 79 / 109 | 9.0 / 13 | 2.0 / 3.0 |
| HTML 1 MB | enabled | raw | – | 9.0 / 19 | 46 / 50 | 46 / 50 | 35 / 42 |
| HTML 1 MB | enabled | prettified | 69 / 87 | 4.0 / 4.0 | 90 / 108 | 20 / 22 | 11 / 13 |
| HTML 1 MB | enabled | prettified, in slices | 69 / 77 | 4.0 / 4.0 | 90 / 98 | 20 / 21 | 11 / 12 |
| HTML 10 MB | auto | raw | – | 4.0 / 8.0 | 20 / 24 | 20 / 24 | 0.0 / 7.0 |
| HTML 10 MB | auto | prettified | 474 / 562 | 19 / 21 | 499 / 588 | 27 / 28 | 0.0 / 10 |
| HTML 10 MB | auto | prettified, in slices | 470 / 602 | 21 / 36 | 497 / 629 | 18 / 19 | 2.0 / 10 |
| HTML 10 MB | enabled | raw | – | 9.0 / 12 | 45 / 49 | 281 / 395 | 281 / 395 |
| HTML 10 MB | enabled | prettified | 461 / 511 | 20 / 22 | 497 / 548 | 37 / 42 | 11 / 18 |
| HTML 10 MB | enabled | prettified, in slices | 459 / 505 | 23 / 26 | 498 / 546 | 28 / 30 | 11 / 20 |
| jQuery 3.7.1 | auto | raw | – | 4.0 / 7.0 | 38 / 43 | 38 / 43 | 2.0 / 10 |
| jQuery 3.7.1 | auto | prettified | 13 / 28 | 2.0 / 3.0 | 33 / 43 | 15 / 21 | 2.0 / 3.0 |
| jQuery 3.7.1 | auto | prettified, in slices | 12 / 25 | 3.0 / 4.0 | 32 / 41 | 16 / 21 | 0.0 / 3.0 |
| jQuery 3.7.1 | enabled | raw | – | 10 / 16 | 66 / 70 | 66 / 70 | 62 / 69 |
| jQuery 3.7.1 | enabled | prettified | 14 / 22 | 6.0 / 6.0 | 51 / 56 | 33 / 40 | 11 / 12 |
| jQuery 3.7.1 | enabled | prettified, in slices | 11 / 20 | 6.0 / 7.0 | 51 / 54 | 33 / 41 | 11 / 12 |
| ECharts 5.6.0 | auto | raw | – | 4.0 / 5.0 | 28 / 30 | 28 / 30 | 0.0 / 5.0 |
| ECharts 5.6.0 | auto | prettified | 78 / 100 | 4.0 / 5.0 | 89 / 111 | 10 / 12 | 0.0 / 11 |
| ECharts 5.6.0 | auto | prettified, in slices | 80 / 100 | 4.0 / 5.0 | 91 / 111 | 7.0 / 10 | 0.0 / 3.0 |
| ECharts 5.6.0 | enabled | raw | – | 6.0 / 8.0 | 41 / 44 | 41 / 44 | 23 / 25 |
| ECharts 5.6.0 | enabled | prettified | 78 / 88 | 4.0 / 5.0 | 94 / 103 | 15 / 22 | 11 / 22 |
| ECharts 5.6.0 | enabled | prettified, in slices | 79 / 96 | 5.0 / 6.0 | 96 / 114 | 15 / 16 | 11 / 13 |
| Mermaid 11.4.1 | auto | raw | – | 5.0 / 8.0 | 37 / 39 | 37 / 39 | 0.0 / 9.0 |
| Mermaid 11.4.1 | auto | prettified | 153 / 203 | 8.0 / 9.0 | 168 / 219 | 15 / 16 | 0.0 / 10 |
| Mermaid 11.4.1 | auto | prettified, in slices | 141 / 192 | 9.0 / 10 | 157 / 208 | 8.0 / 12 | 0.0 / 3.0 |
| Mermaid 11.4.1 | enabled | raw | – | 11 / 13 | 57 / 59 | 87 / 103 | 87 / 103 |
| Mermaid 11.4.1 | enabled | prettified | 143 / 176 | 10 / 11 | 169 / 204 | 18 / 29 | 11 / 14 |
| Mermaid 11.4.1 | enabled | prettified, in slices | 140 / 152 | 10 / 14 | 168 / 178 | 22 / 24 | 11 / 21 |
| Bootstrap 5.3.3 | auto | raw | – | 4.0 / 5.0 | 21 / 22 | 21 / 22 | 0.0 / 5.0 |
| Bootstrap 5.3.3 | auto | prettified | 18 / 34 | 3.0 / 4.0 | 36 / 47 | 15 / 20 | 0.0 / 14 |
| Bootstrap 5.3.3 | auto | prettified, in slices | 20 / 28 | 3.0 / 4.0 | 36 / 42 | 14 / 18 | 0.0 / 3.0 |
| Bootstrap 5.3.3 | enabled | raw | – | 5.0 / 9.0 | 29 / 33 | 29 / 33 | 11 / 13 |
| Bootstrap 5.3.3 | enabled | prettified | 18 / 27 | 4.0 / 4.0 | 38 / 45 | 18 / 24 | 11 / 14 |
| Bootstrap 5.3.3 | enabled | prettified, in slices | 17 / 21 | 4.0 / 5.0 | 39 / 42 | 17 / 23 | 11 / 14 |

| Body | Highlighting | Text | Target | Median holds | Worst holds |
| --- | --- | --- | --- | --- | --- |
| JSON 100 KB | auto | prettified | Showing ≤ 50 | yes | **no** |
| JSON 100 KB | auto | prettified | Freeze ≤ 50 | yes | yes |
| JSON 100 KB | auto | prettified, in slices | Showing ≤ 50 | yes | yes |
| JSON 100 KB | auto | prettified, in slices | Freeze ≤ 50 | yes | yes |
| JSON 100 KB | enabled | prettified | Showing ≤ 50 | yes | yes |
| JSON 100 KB | enabled | prettified | Freeze ≤ 50 | yes | yes |
| JSON 100 KB | enabled | prettified, in slices | Showing ≤ 50 | yes | yes |
| JSON 100 KB | enabled | prettified, in slices | Freeze ≤ 50 | yes | yes |
| JSON 1 MB | auto | prettified | Showing ≤ 150 | yes | yes |
| JSON 1 MB | auto | prettified | Freeze ≤ 50 | yes | yes |
| JSON 1 MB | auto | prettified, in slices | Showing ≤ 150 | yes | yes |
| JSON 1 MB | auto | prettified, in slices | Freeze ≤ 50 | yes | yes |
| JSON 1 MB | enabled | prettified | Showing ≤ 150 | yes | yes |
| JSON 1 MB | enabled | prettified | Freeze ≤ 50 | yes | yes |
| JSON 1 MB | enabled | prettified, in slices | Showing ≤ 150 | yes | yes |
| JSON 1 MB | enabled | prettified, in slices | Freeze ≤ 50 | yes | yes |
| JSON 10 MB | auto | prettified | Showing ≤ 1000 | yes | yes |
| JSON 10 MB | auto | prettified | Freeze ≤ 50 | **no** | **no** |
| JSON 10 MB | auto | prettified, in slices | Showing ≤ 1000 | yes | yes |
| JSON 10 MB | auto | prettified, in slices | Freeze ≤ 50 | yes | yes |
| JSON 10 MB | enabled | prettified | Showing ≤ 1000 | yes | yes |
| JSON 10 MB | enabled | prettified | Freeze ≤ 50 | **no** | **no** |
| JSON 10 MB | enabled | prettified, in slices | Showing ≤ 1000 | yes | yes |
| JSON 10 MB | enabled | prettified, in slices | Freeze ≤ 50 | yes | yes |
| XML 1 MB | auto | prettified | Showing ≤ 150 | yes | yes |
| XML 1 MB | auto | prettified | Freeze ≤ 50 | yes | yes |
| XML 1 MB | auto | prettified, in slices | Showing ≤ 150 | yes | yes |
| XML 1 MB | auto | prettified, in slices | Freeze ≤ 50 | yes | yes |
| XML 1 MB | enabled | prettified | Showing ≤ 150 | yes | yes |
| XML 1 MB | enabled | prettified | Freeze ≤ 50 | yes | yes |
| XML 1 MB | enabled | prettified, in slices | Showing ≤ 150 | yes | yes |
| XML 1 MB | enabled | prettified, in slices | Freeze ≤ 50 | yes | yes |
| XML 10 MB | auto | prettified | Showing ≤ 1000 | yes | yes |
| XML 10 MB | auto | prettified | Freeze ≤ 50 | yes | yes |
| XML 10 MB | auto | prettified, in slices | Showing ≤ 1000 | yes | yes |
| XML 10 MB | auto | prettified, in slices | Freeze ≤ 50 | yes | yes |
| XML 10 MB | enabled | prettified | Showing ≤ 1000 | yes | yes |
| XML 10 MB | enabled | prettified | Freeze ≤ 50 | yes | yes |
| XML 10 MB | enabled | prettified, in slices | Showing ≤ 1000 | yes | yes |
| XML 10 MB | enabled | prettified, in slices | Freeze ≤ 50 | yes | yes |
| HTML 1 MB | auto | prettified | Showing ≤ 150 | yes | yes |
| HTML 1 MB | auto | prettified | Freeze ≤ 50 | yes | yes |
| HTML 1 MB | auto | prettified, in slices | Showing ≤ 150 | yes | yes |
| HTML 1 MB | auto | prettified, in slices | Freeze ≤ 50 | yes | yes |
| HTML 1 MB | enabled | prettified | Showing ≤ 150 | yes | yes |
| HTML 1 MB | enabled | prettified | Freeze ≤ 50 | yes | yes |
| HTML 1 MB | enabled | prettified, in slices | Showing ≤ 150 | yes | yes |
| HTML 1 MB | enabled | prettified, in slices | Freeze ≤ 50 | yes | yes |
| HTML 10 MB | auto | prettified | Showing ≤ 1000 | yes | yes |
| HTML 10 MB | auto | prettified | Freeze ≤ 50 | yes | yes |
| HTML 10 MB | auto | prettified, in slices | Showing ≤ 1000 | yes | yes |
| HTML 10 MB | auto | prettified, in slices | Freeze ≤ 50 | yes | yes |
| HTML 10 MB | enabled | prettified | Showing ≤ 1000 | yes | yes |
| HTML 10 MB | enabled | prettified | Freeze ≤ 50 | yes | yes |
| HTML 10 MB | enabled | prettified, in slices | Showing ≤ 1000 | yes | yes |
| HTML 10 MB | enabled | prettified, in slices | Freeze ≤ 50 | yes | yes |
| jQuery 3.7.1 | auto | prettified | Showing ≤ 50 | yes | yes |
| jQuery 3.7.1 | auto | prettified | Freeze ≤ 50 | yes | yes |
| jQuery 3.7.1 | auto | prettified, in slices | Showing ≤ 50 | yes | yes |
| jQuery 3.7.1 | auto | prettified, in slices | Freeze ≤ 50 | yes | yes |
| jQuery 3.7.1 | enabled | prettified | Showing ≤ 50 | **no** | **no** |
| jQuery 3.7.1 | enabled | prettified | Freeze ≤ 50 | yes | yes |
| jQuery 3.7.1 | enabled | prettified, in slices | Showing ≤ 50 | **no** | **no** |
| jQuery 3.7.1 | enabled | prettified, in slices | Freeze ≤ 50 | yes | yes |
| ECharts 5.6.0 | auto | prettified | Showing ≤ 150 | yes | yes |
| ECharts 5.6.0 | auto | prettified | Freeze ≤ 50 | yes | yes |
| ECharts 5.6.0 | auto | prettified, in slices | Showing ≤ 150 | yes | yes |
| ECharts 5.6.0 | auto | prettified, in slices | Freeze ≤ 50 | yes | yes |
| ECharts 5.6.0 | enabled | prettified | Showing ≤ 150 | yes | yes |
| ECharts 5.6.0 | enabled | prettified | Freeze ≤ 50 | yes | yes |
| ECharts 5.6.0 | enabled | prettified, in slices | Showing ≤ 150 | yes | yes |
| ECharts 5.6.0 | enabled | prettified, in slices | Freeze ≤ 50 | yes | yes |
| Mermaid 11.4.1 | auto | prettified | Freeze ≤ 50 | yes | yes |
| Mermaid 11.4.1 | auto | prettified, in slices | Freeze ≤ 50 | yes | yes |
| Mermaid 11.4.1 | enabled | prettified | Freeze ≤ 50 | yes | yes |
| Mermaid 11.4.1 | enabled | prettified, in slices | Freeze ≤ 50 | yes | yes |
| Bootstrap 5.3.3 | auto | prettified | Freeze ≤ 50 | yes | yes |
| Bootstrap 5.3.3 | auto | prettified, in slices | Freeze ≤ 50 | yes | yes |
| Bootstrap 5.3.3 | enabled | prettified | Freeze ≤ 50 | yes | yes |
| Bootstrap 5.3.3 | enabled | prettified, in slices | Freeze ≤ 50 | yes | yes |
