# Prettify benchmark results

2026-12-22, Apple M2, 24 GB, Darwin 27.0.0. Written by `scripts/bench-prettify.sh`; every sample is in `results.json`. Times are ms, median / worst.

Text showing is from the pair's selection to the drawn text, and Longest freeze is the longest time the UI thread was held from then until the editor went quiet. Highlighting `auto` leaves bodies of 75,000 characters or more uncoloured; `enabled` colours and folds them. In slices means the editor's document was built by `src/lib/editorText.js` instead of from one string. The webview's window is uncovered throughout, as the app's is in use.

## Chrome (headless)

`Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/159.0.0.0 Safari/537.36`, 15 runs of each case. Longest gap with nothing to do: 5.6 ms. Runs that never went quiet within 8 s: 0 of 540.

| Body | Highlighting | Text | Worker round trip | Load | Text showing | Longest freeze | Longest freeze once showing |
| --- | --- | --- | --- | --- | --- | --- | --- |
| JSON 100 KB | auto | raw | – | 3.0 / 6.1 | 8.4 / 13 | 8.3 / 13 | 0.0 / 5.6 |
| JSON 100 KB | auto | prettified | 5.4 / 11 | 5.3 / 7.3 | 15 / 23 | 9.0 / 13 | 5.3 / 7.0 |
| JSON 100 KB | auto | prettified, in slices | 4.0 / 8.7 | 5.2 / 8.1 | 15 / 22 | 9.4 / 13 | 5.3 / 5.9 |
| JSON 100 KB | enabled | raw | – | 12 / 15 | 20 / 24 | 20 / 24 | 11 / 11 |
| JSON 100 KB | enabled | prettified | 5.3 / 8.8 | 8.6 / 11 | 28 / 34 | 13 / 15 | 11 / 11 |
| JSON 100 KB | enabled | prettified, in slices | 5.0 / 9.1 | 4.8 / 10 | 26 / 36 | 11 / 16 | 11 / 12 |
| JSON 1 MB | auto | raw | – | 3.4 / 5.9 | 9.9 / 13 | 9.9 / 13 | 0.0 / 5.6 |
| JSON 1 MB | auto | prettified | 30 / 41 | 12 / 14 | 45 / 56 | 14 / 17 | 3.8 / 5.5 |
| JSON 1 MB | auto | prettified, in slices | 29 / 37 | 11 / 14 | 44 / 53 | 9.7 / 12 | 0.0 / 5.8 |
| JSON 1 MB | enabled | raw | – | 10 / 15 | 19 / 25 | 19 / 25 | 14 / 18 |
| JSON 1 MB | enabled | prettified | 33 / 38 | 11 / 14 | 58 / 64 | 14 / 17 | 7.1 / 9.8 |
| JSON 1 MB | enabled | prettified, in slices | 32 / 37 | 11 / 13 | 57 / 62 | 11 / 12 | 7.4 / 8.1 |
| JSON 10 MB | auto | raw | – | 6.6 / 9.4 | 11 / 16 | 11 / 16 | 0.0 / 5.7 |
| JSON 10 MB | auto | prettified | 263 / 281 | 75 / 119 | 347 / 399 | 79 / 125 | 5.5 / 8.0 |
| JSON 10 MB | auto | prettified, in slices | 208 / 355 | 75 / 125 | 283 / 486 | 31 / 61 | 8.1 / 8.9 |
| JSON 10 MB | enabled | raw | – | 12 / 16 | 20 / 26 | 112 / 114 | 112 / 114 |
| JSON 10 MB | enabled | prettified | 205 / 281 | 85 / 112 | 307 / 407 | 90 / 117 | 5.5 / 10 |
| JSON 10 MB | enabled | prettified, in slices | 223 / 310 | 76 / 93 | 309 / 422 | 33 / 42 | 7.0 / 16 |
| jQuery 3.7.1 | auto | raw | – | 3.3 / 4.8 | 31 / 41 | 31 / 41 | 0.0 / 5.6 |
| jQuery 3.7.1 | auto | prettified | 7.6 / 13 | 3.3 / 5.6 | 19 / 23 | 9.9 / 13 | 6.1 / 7.9 |
| jQuery 3.7.1 | auto | prettified, in slices | 7.7 / 15 | 3.3 / 6.2 | 19 / 23 | 8.5 / 15 | 5.2 / 5.8 |
| jQuery 3.7.1 | enabled | raw | – | 14 / 20 | 49 / 58 | 49 / 58 | 25 / 30 |
| jQuery 3.7.1 | enabled | prettified | 7.0 / 8.8 | 7.9 / 10 | 24 / 31 | 18 / 22 | 11 / 11 |
| jQuery 3.7.1 | enabled | prettified, in slices | 7.0 / 9.5 | 8.2 / 10 | 26 / 30 | 18 / 22 | 11 / 11 |
| ECharts 5.6.0 | auto | raw | – | 4.5 / 8.0 | 11 / 16 | 11 / 15 | 0.0 / 5.4 |
| ECharts 5.6.0 | auto | prettified | 52 / 64 | 6.5 / 7.8 | 61 / 74 | 9.9 / 11 | 3.7 / 5.4 |
| ECharts 5.6.0 | auto | prettified, in slices | 51 / 57 | 6.5 / 7.5 | 61 / 67 | 7.4 / 8.2 | 0.0 / 5.7 |
| ECharts 5.6.0 | enabled | raw | – | 10 / 14 | 24 / 28 | 14 / 18 | 11 / 13 |
| ECharts 5.6.0 | enabled | prettified | 53 / 68 | 7.7 / 10 | 65 / 80 | 12 / 15 | 11 / 11 |
| ECharts 5.6.0 | enabled | prettified, in slices | 54 / 60 | 6.9 / 8.5 | 64 / 72 | 11 / 11 | 11 / 11 |
| Mermaid 11.4.1 | auto | raw | – | 6.6 / 12 | 13 / 21 | 13 / 21 | 0.0 / 5.6 |
| Mermaid 11.4.1 | auto | prettified | 100 / 122 | 11 / 13 | 113 / 136 | 15 / 18 | 5.1 / 5.7 |
| Mermaid 11.4.1 | auto | prettified, in slices | 98 / 115 | 11 / 14 | 112 / 133 | 9.1 / 11 | 0.0 / 5.7 |
| Mermaid 11.4.1 | enabled | raw | – | 17 / 21 | 29 / 35 | 31 / 42 | 29 / 42 |
| Mermaid 11.4.1 | enabled | prettified | 97 / 105 | 13 / 15 | 116 / 124 | 19 / 24 | 11 / 11 |
| Mermaid 11.4.1 | enabled | prettified, in slices | 100 / 106 | 12 / 15 | 120 / 125 | 13 / 17 | 11 / 12 |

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
| JSON 10 MB | auto | prettified, in slices | Freeze ≤ 50 | yes | **no** |
| JSON 10 MB | enabled | prettified | Showing ≤ 1000 | yes | yes |
| JSON 10 MB | enabled | prettified | Freeze ≤ 50 | **no** | **no** |
| JSON 10 MB | enabled | prettified, in slices | Showing ≤ 1000 | yes | yes |
| JSON 10 MB | enabled | prettified, in slices | Freeze ≤ 50 | yes | yes |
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

## macOS webview (WKWebView)

`Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)`, 15 runs of each case. Longest gap with nothing to do: 2.0 ms. Runs that never went quiet within 8 s: 0 of 540.

| Body | Highlighting | Text | Worker round trip | Load | Text showing | Longest freeze | Longest freeze once showing |
| --- | --- | --- | --- | --- | --- | --- | --- |
| JSON 100 KB | auto | raw | – | 5.0 / 10 | 18 / 25 | 18 / 25 | 2.0 / 3.0 |
| JSON 100 KB | auto | prettified | 5.0 / 15 | 5.0 / 10 | 26 / 36 | 16 / 21 | 2.0 / 4.0 |
| JSON 100 KB | auto | prettified, in slices | 4.0 / 6.0 | 5.0 / 10 | 24 / 28 | 15 / 22 | 0.0 / 2.0 |
| JSON 100 KB | enabled | raw | – | 8.0 / 15 | 30 / 36 | 30 / 36 | 10 / 11 |
| JSON 100 KB | enabled | prettified | 5.0 / 6.0 | 6.0 / 12 | 29 / 35 | 18 / 25 | 11 / 11 |
| JSON 100 KB | enabled | prettified, in slices | 5.0 / 6.0 | 6.0 / 9.0 | 29 / 33 | 20 / 26 | 11 / 11 |
| JSON 1 MB | auto | raw | – | 4.0 / 6.0 | 17 / 24 | 17 / 24 | 0.0 / 8.0 |
| JSON 1 MB | auto | prettified | 28 / 35 | 8.0 / 12 | 43 / 60 | 9.0 / 19 | 0.0 / 6.0 |
| JSON 1 MB | auto | prettified, in slices | 27 / 29 | 9.0 / 23 | 43 / 57 | 13 / 15 | 0.0 / 14 |
| JSON 1 MB | enabled | raw | – | 7.0 / 11 | 30 / 34 | 30 / 34 | 12 / 19 |
| JSON 1 MB | enabled | prettified | 27 / 34 | 9.0 / 11 | 56 / 62 | 11 / 20 | 3.0 / 9.0 |
| JSON 1 MB | enabled | prettified, in slices | 27 / 29 | 10 / 16 | 57 / 70 | 12 / 18 | 3.0 / 14 |
| JSON 10 MB | auto | raw | – | 5.0 / 18 | 18 / 26 | 18 / 26 | 0.0 / 9.0 |
| JSON 10 MB | auto | prettified | 149 / 180 | 45 / 51 | 205 / 236 | 51 / 58 | 0.0 / 17 |
| JSON 10 MB | auto | prettified, in slices | 147 / 164 | 47 / 51 | 201 / 220 | 29 / 33 | 6.0 / 16 |
| JSON 10 MB | enabled | raw | – | 9.0 / 11 | 31 / 34 | 113 / 164 | 113 / 164 |
| JSON 10 MB | enabled | prettified | 144 / 164 | 44 / 51 | 197 / 224 | 51 / 57 | 10 / 16 |
| JSON 10 MB | enabled | prettified, in slices | 144 / 150 | 47 / 52 | 199 / 208 | 32 / 36 | 11 / 17 |
| jQuery 3.7.1 | auto | raw | – | 5.0 / 7.0 | 32 / 35 | 32 / 35 | 2.0 / 5.0 |
| jQuery 3.7.1 | auto | prettified | 7.0 / 13 | 4.0 / 5.0 | 26 / 31 | 15 / 20 | 0.0 / 3.0 |
| jQuery 3.7.1 | auto | prettified, in slices | 7.0 / 9.0 | 4.0 / 5.0 | 25 / 28 | 16 / 21 | 0.0 / 3.0 |
| jQuery 3.7.1 | enabled | raw | – | 11 / 17 | 59 / 63 | 61 / 66 | 61 / 66 |
| jQuery 3.7.1 | enabled | prettified | 8.0 / 11 | 7.0 / 8.0 | 42 / 45 | 27 / 34 | 11 / 11 |
| jQuery 3.7.1 | enabled | prettified, in slices | 7.0 / 9.0 | 6.0 / 8.0 | 41 / 43 | 28 / 35 | 11 / 12 |
| ECharts 5.6.0 | auto | raw | – | 5.0 / 8.0 | 25 / 28 | 25 / 28 | 2.0 / 14 |
| ECharts 5.6.0 | auto | prettified | 53 / 64 | 5.0 / 5.0 | 65 / 75 | 11 / 16 | 0.0 / 10 |
| ECharts 5.6.0 | auto | prettified, in slices | 51 / 60 | 5.0 / 5.0 | 64 / 72 | 10 / 12 | 0.0 / 4.0 |
| ECharts 5.6.0 | enabled | raw | – | 7.0 / 12 | 34 / 38 | 34 / 38 | 23 / 27 |
| ECharts 5.6.0 | enabled | prettified | 52 / 56 | 5.0 / 6.0 | 67 / 73 | 11 / 17 | 11 / 11 |
| ECharts 5.6.0 | enabled | prettified, in slices | 52 / 58 | 5.0 / 6.0 | 67 / 73 | 11 / 14 | 11 / 11 |
| Mermaid 11.4.1 | auto | raw | – | 7.0 / 9.0 | 31 / 37 | 32 / 37 | 0.0 / 10 |
| Mermaid 11.4.1 | auto | prettified | 93 / 109 | 7.0 / 13 | 107 / 124 | 8.0 / 15 | 0.0 / 14 |
| Mermaid 11.4.1 | auto | prettified, in slices | 94 / 105 | 8.0 / 10 | 108 / 119 | 11 / 12 | 0.0 / 4.0 |
| Mermaid 11.4.1 | enabled | raw | – | 12 / 19 | 50 / 54 | 90 / 97 | 90 / 97 |
| Mermaid 11.4.1 | enabled | prettified | 90 / 95 | 9.0 / 9.0 | 114 / 123 | 16 / 25 | 11 / 14 |
| Mermaid 11.4.1 | enabled | prettified, in slices | 91 / 94 | 9.0 / 19 | 116 / 125 | 21 / 21 | 11 / 14 |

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
