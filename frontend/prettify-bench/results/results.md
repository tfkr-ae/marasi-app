# Prettify benchmark results

Apple M2, 24 GB, Darwin 27.0.0. Written by `scripts/bench-prettify.sh`; every sample is in `results.json`. Times are ms, median / worst.

Text showing is from the pair's selection to the drawn text, and Longest freeze is the longest time the UI thread was held from then until the editor went quiet. Highlighting `auto` leaves bodies of 75,000 characters or more uncoloured; `enabled` colours and folds them. In slices means the editor's document was built by `src/lib/editorText.js` instead of from one string. The webview's window is uncovered throughout, as the app's is in use.

## Chrome (headless)

2026-12-22, `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/159.0.0.0 Safari/537.36`, 15 runs of each case. Longest gap with nothing to do: 5.4 ms. Runs that never went quiet within 8 s: 0 of 540.

| Body | Highlighting | Text | Worker round trip | Load | Text showing | Longest freeze | Longest freeze once showing |
| --- | --- | --- | --- | --- | --- | --- | --- |
| JSON 100 KB | auto | raw | – | 4.7 / 6.6 | 11 / 16 | 11 / 16 | 0.0 / 5.4 |
| JSON 100 KB | auto | prettified | 6.0 / 24 | 5.2 / 9.0 | 16 / 34 | 9.3 / 13 | 5.2 / 6.0 |
| JSON 100 KB | auto | prettified, in slices | 6.6 / 7.2 | 5.3 / 8.8 | 18 / 20 | 10 / 13 | 5.4 / 5.8 |
| JSON 100 KB | enabled | raw | – | 13 / 14 | 21 / 25 | 21 / 25 | 11 / 11 |
| JSON 100 KB | enabled | prettified | 6.4 / 9.1 | 9.0 / 10 | 30 / 34 | 13 / 14 | 11 / 11 |
| JSON 100 KB | enabled | prettified, in slices | 5.7 / 6.2 | 7.5 / 11 | 28 / 31 | 12 / 14 | 9.4 / 11 |
| JSON 1 MB | auto | raw | – | 2.8 / 4.9 | 7.5 / 13 | 7.4 / 13 | 5.3 / 5.7 |
| JSON 1 MB | auto | prettified | 34 / 42 | 11 / 12 | 48 / 56 | 13 / 14 | 5.2 / 6.0 |
| JSON 1 MB | auto | prettified, in slices | 35 / 39 | 10 / 12 | 49 / 61 | 9.5 / 11 | 4.5 / 5.8 |
| JSON 1 MB | enabled | raw | – | 12 / 14 | 20 / 24 | 20 / 24 | 14 / 17 |
| JSON 1 MB | enabled | prettified | 32 / 35 | 12 / 14 | 57 / 63 | 15 / 18 | 7.9 / 9.3 |
| JSON 1 MB | enabled | prettified, in slices | 32 / 36 | 12 / 14 | 57 / 63 | 12 / 13 | 7.4 / 8.4 |
| JSON 10 MB | auto | raw | – | 6.3 / 9.4 | 12 / 16 | 12 / 16 | 0.0 / 5.3 |
| JSON 10 MB | auto | prettified | 249 / 288 | 70 / 174 | 320 / 453 | 73 / 181 | 6.9 / 7.7 |
| JSON 10 MB | auto | prettified, in slices | 213 / 240 | 72 / 89 | 286 / 318 | 30 / 47 | 8.0 / 10 |
| JSON 10 MB | enabled | raw | – | 12 / 15 | 20 / 25 | 112 / 114 | 112 / 114 |
| JSON 10 MB | enabled | prettified | 229 / 249 | 107 / 114 | 346 / 368 | 111 / 118 | 5.9 / 11 |
| JSON 10 MB | enabled | prettified, in slices | 209 / 243 | 72 / 84 | 285 / 342 | 31 / 36 | 6.5 / 10 |
| jQuery 3.7.1 | auto | raw | – | 4.0 / 4.5 | 38 / 39 | 38 / 39 | 0.0 / 0.0 |
| jQuery 3.7.1 | auto | prettified | 10 / 23 | 2.8 / 4.3 | 19 / 29 | 8.7 / 11 | 5.9 / 6.9 |
| jQuery 3.7.1 | auto | prettified, in slices | 9.0 / 13 | 3.9 / 6.5 | 19 / 24 | 10 / 13 | 5.3 / 5.8 |
| jQuery 3.7.1 | enabled | raw | – | 15 / 19 | 53 / 56 | 53 / 56 | 25 / 28 |
| jQuery 3.7.1 | enabled | prettified | 8.7 / 11 | 8.7 / 10 | 27 / 32 | 18 / 21 | 11 / 11 |
| jQuery 3.7.1 | enabled | prettified, in slices | 8.3 / 9.3 | 7.7 / 10 | 27 / 30 | 18 / 21 | 11 / 11 |
| ECharts 5.6.0 | auto | raw | – | 5.8 / 7.9 | 13 / 16 | 13 / 15 | 0.0 / 5.2 |
| ECharts 5.6.0 | auto | prettified | 63 / 66 | 6.4 / 6.7 | 72 / 75 | 9.4 / 10 | 3.8 / 5.4 |
| ECharts 5.6.0 | auto | prettified, in slices | 54 / 58 | 6.5 / 7.2 | 64 / 67 | 7.3 / 8.2 | 0.0 / 5.7 |
| ECharts 5.6.0 | enabled | raw | – | 12 / 14 | 26 / 28 | 15 / 18 | 11 / 13 |
| ECharts 5.6.0 | enabled | prettified | 51 / 55 | 7.7 / 8.9 | 62 / 67 | 12 / 13 | 11 / 11 |
| ECharts 5.6.0 | enabled | prettified, in slices | 54 / 57 | 7.2 / 8.6 | 64 / 70 | 11 / 12 | 11 / 12 |
| Mermaid 11.4.1 | auto | raw | – | 7.1 / 12 | 15 / 21 | 15 / 21 | 0.0 / 5.9 |
| Mermaid 11.4.1 | auto | prettified | 98 / 107 | 10 / 12 | 112 / 119 | 14 / 16 | 5.3 / 5.8 |
| Mermaid 11.4.1 | auto | prettified, in slices | 101 / 107 | 11 / 12 | 113 / 122 | 8.9 / 9.7 | 0.0 / 5.9 |
| Mermaid 11.4.1 | enabled | raw | – | 21 / 22 | 34 / 36 | 34 / 36 | 26 / 34 |
| Mermaid 11.4.1 | enabled | prettified | 99 / 103 | 13 / 13 | 117 / 121 | 19 / 21 | 11 / 11 |
| Mermaid 11.4.1 | enabled | prettified, in slices | 100 / 104 | 12 / 14 | 118 / 124 | 13 / 15 | 11 / 12 |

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

## macOS webview (WKWebView)

2026-12-22, `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)`, 15 runs of each case. Longest gap with nothing to do: 0.0 ms. Runs that never went quiet within 8 s: 0 of 540.

| Body | Highlighting | Text | Worker round trip | Load | Text showing | Longest freeze | Longest freeze once showing |
| --- | --- | --- | --- | --- | --- | --- | --- |
| JSON 100 KB | auto | raw | – | 4.0 / 7.0 | 19 / 23 | 19 / 23 | 0.0 / 4.0 |
| JSON 100 KB | auto | prettified | 5.0 / 25 | 5.0 / 8.0 | 25 / 44 | 17 / 22 | 2.0 / 5.0 |
| JSON 100 KB | auto | prettified, in slices | 5.0 / 7.0 | 5.0 / 10 | 25 / 28 | 17 / 24 | 0.0 / 4.0 |
| JSON 100 KB | enabled | raw | – | 7.0 / 17 | 32 / 34 | 32 / 34 | 11 / 13 |
| JSON 100 KB | enabled | prettified | 5.0 / 7.0 | 6.0 / 10 | 31 / 35 | 20 / 29 | 11 / 17 |
| JSON 100 KB | enabled | prettified, in slices | 5.0 / 7.0 | 7.0 / 12 | 31 / 37 | 20 / 29 | 11 / 13 |
| JSON 1 MB | auto | raw | – | 4.0 / 6.0 | 19 / 22 | 19 / 22 | 0.0 / 4.0 |
| JSON 1 MB | auto | prettified | 28 / 38 | 9.0 / 11 | 45 / 66 | 17 / 26 | 2.0 / 6.0 |
| JSON 1 MB | auto | prettified, in slices | 28 / 42 | 10 / 24 | 46 / 73 | 7.0 / 17 | 0.0 / 4.0 |
| JSON 1 MB | enabled | raw | – | 7.0 / 11 | 33 / 37 | 33 / 37 | 13 / 17 |
| JSON 1 MB | enabled | prettified | 28 / 31 | 9.0 / 12 | 59 / 66 | 14 / 25 | 3.0 / 4.0 |
| JSON 1 MB | enabled | prettified, in slices | 27 / 29 | 11 / 16 | 58 / 65 | 11 / 17 | 3.0 / 5.0 |
| JSON 10 MB | auto | raw | – | 6.0 / 9.0 | 19 / 21 | 18 / 21 | 2.0 / 4.0 |
| JSON 10 MB | auto | prettified | 155 / 195 | 46 / 56 | 216 / 271 | 56 / 66 | 2.0 / 8.0 |
| JSON 10 MB | auto | prettified, in slices | 147 / 162 | 50 / 58 | 207 / 227 | 26 / 41 | 5.0 / 12 |
| JSON 10 MB | enabled | raw | – | 8.0 / 14 | 29 / 36 | 112 / 147 | 112 / 147 |
| JSON 10 MB | enabled | prettified | 151 / 161 | 46 / 56 | 212 / 230 | 55 / 91 | 10 / 11 |
| JSON 10 MB | enabled | prettified, in slices | 156 / 166 | 51 / 58 | 217 / 233 | 29 / 42 | 11 / 11 |
| jQuery 3.7.1 | auto | raw | – | 4.0 / 6.0 | 32 / 40 | 32 / 40 | 0.0 / 6.0 |
| jQuery 3.7.1 | auto | prettified | 7.0 / 25 | 4.0 / 5.0 | 26 / 39 | 14 / 20 | 0.0 / 8.0 |
| jQuery 3.7.1 | auto | prettified, in slices | 7.0 / 10 | 4.0 / 5.0 | 25 / 30 | 15 / 19 | 0.0 / 5.0 |
| jQuery 3.7.1 | enabled | raw | – | 11 / 18 | 61 / 64 | 62 / 67 | 61 / 67 |
| jQuery 3.7.1 | enabled | prettified | 7.0 / 10 | 7.0 / 9.0 | 43 / 45 | 29 / 37 | 11 / 17 |
| jQuery 3.7.1 | enabled | prettified, in slices | 7.0 / 9.0 | 7.0 / 8.0 | 42 / 46 | 30 / 38 | 11 / 14 |
| ECharts 5.6.0 | auto | raw | – | 5.0 / 6.0 | 26 / 50 | 26 / 50 | 0.0 / 6.0 |
| ECharts 5.6.0 | auto | prettified | 55 / 67 | 5.0 / 6.0 | 68 / 80 | 10 / 13 | 0.0 / 6.0 |
| ECharts 5.6.0 | auto | prettified, in slices | 53 / 62 | 5.0 / 7.0 | 66 / 75 | 10 / 12 | 0.0 / 6.0 |
| ECharts 5.6.0 | enabled | raw | – | 7.0 / 10 | 36 / 46 | 36 / 46 | 23 / 29 |
| ECharts 5.6.0 | enabled | prettified | 55 / 62 | 5.0 / 7.0 | 71 / 80 | 13 / 17 | 11 / 13 |
| ECharts 5.6.0 | enabled | prettified, in slices | 52 / 57 | 5.0 / 8.0 | 68 / 74 | 13 / 15 | 11 / 11 |
| Mermaid 11.4.1 | auto | raw | – | 6.0 / 14 | 32 / 39 | 32 / 39 | 0.0 / 3.0 |
| Mermaid 11.4.1 | auto | prettified | 99 / 123 | 8.0 / 9.0 | 114 / 144 | 15 / 18 | 2.0 / 7.0 |
| Mermaid 11.4.1 | auto | prettified, in slices | 95 / 113 | 9.0 / 14 | 111 / 129 | 10 / 12 | 0.0 / 9.0 |
| Mermaid 11.4.1 | enabled | raw | – | 10 / 14 | 49 / 55 | 94 / 101 | 94 / 101 |
| Mermaid 11.4.1 | enabled | prettified | 94 / 111 | 9.0 / 10 | 121 / 140 | 17 / 27 | 11 / 14 |
| Mermaid 11.4.1 | enabled | prettified, in slices | 94 / 112 | 9.0 / 12 | 119 / 140 | 17 / 24 | 11 / 13 |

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
