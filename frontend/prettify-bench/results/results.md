# Prettify benchmark results

Apple M2, 24 GB, Darwin 27.0.0. Written by `scripts/bench-prettify.sh`; every sample is in `results.json`. Times are ms, median / worst.

Text showing is from the pair's selection to the drawn text, and Longest freeze is the longest time the UI thread was held from then until the editor went quiet. Highlighting `auto` leaves bodies of 75,000 characters or more uncoloured; `enabled` colours and folds them. In slices means the editor's document was built by `src/lib/editorText.js` instead of from one string. The webview's window is uncovered throughout, as the app's is in use.

## Chrome (headless)

2026-12-22, `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/159.0.0.0 Safari/537.36`, 15 runs of each case. Longest gap with nothing to do: 5.5 ms. Runs that never went quiet within 8 s: 0 of 540.

| Body | Highlighting | Text | Worker round trip | Load | Text showing | Longest freeze | Longest freeze once showing |
| --- | --- | --- | --- | --- | --- | --- | --- |
| JSON 100 KB | auto | raw | – | 3.8 / 7.6 | 9.3 / 17 | 9.3 / 17 | 0.0 / 6.1 |
| JSON 100 KB | auto | prettified | 5.7 / 23 | 5.2 / 6.4 | 17 / 32 | 8.9 / 12 | 5.3 / 5.9 |
| JSON 100 KB | auto | prettified, in slices | 4.6 / 8.0 | 3.9 / 9.0 | 14 / 22 | 7.8 / 13 | 5.4 / 6.0 |
| JSON 100 KB | enabled | raw | – | 7.1 / 14 | 14 / 24 | 14 / 24 | 11 / 11 |
| JSON 100 KB | enabled | prettified | 4.1 / 6.5 | 7.0 / 11 | 28 / 30 | 11 / 15 | 11 / 11 |
| JSON 100 KB | enabled | prettified, in slices | 4.6 / 6.8 | 6.8 / 10 | 26 / 31 | 11 / 14 | 9.1 / 12 |
| JSON 1 MB | auto | raw | – | 3.8 / 4.9 | 8.0 / 12 | 8.0 / 12 | 5.3 / 5.9 |
| JSON 1 MB | auto | prettified | 30 / 42 | 11 / 12 | 43 / 57 | 14 / 15 | 5.1 / 5.7 |
| JSON 1 MB | auto | prettified, in slices | 34 / 39 | 9.7 / 12 | 46 / 53 | 9.1 / 10 | 4.4 / 5.5 |
| JSON 1 MB | enabled | raw | – | 6.8 / 15 | 15 / 24 | 17 / 24 | 12 / 17 |
| JSON 1 MB | enabled | prettified | 28 / 38 | 12 / 13 | 54 / 64 | 15 / 16 | 6.9 / 9.3 |
| JSON 1 MB | enabled | prettified, in slices | 31 / 38 | 11 / 12 | 55 / 62 | 11 / 12 | 6.7 / 8.1 |
| JSON 10 MB | auto | raw | – | 4.3 / 10 | 8.1 / 16 | 8.0 / 16 | 0.0 / 5.4 |
| JSON 10 MB | auto | prettified | 247 / 265 | 71 / 117 | 322 / 378 | 75 / 121 | 5.5 / 8.4 |
| JSON 10 MB | auto | prettified, in slices | 211 / 242 | 74 / 81 | 287 / 320 | 30 / 34 | 7.9 / 9.1 |
| JSON 10 MB | enabled | raw | – | 12 / 16 | 20 / 26 | 112 / 114 | 112 / 114 |
| JSON 10 MB | enabled | prettified | 218 / 252 | 107 / 112 | 332 / 377 | 111 / 116 | 6.0 / 9.1 |
| JSON 10 MB | enabled | prettified, in slices | 221 / 258 | 72 / 94 | 308 / 353 | 31 / 48 | 6.4 / 11 |
| jQuery 3.7.1 | auto | raw | – | 2.9 / 4.4 | 32 / 40 | 32 / 40 | 0.0 / 6.1 |
| jQuery 3.7.1 | auto | prettified | 11 / 17 | 1.6 / 2.7 | 17 / 25 | 6.2 / 8.1 | 6.1 / 7.0 |
| jQuery 3.7.1 | auto | prettified, in slices | 10 / 16 | 2.0 / 3.4 | 18 / 22 | 6.7 / 8.6 | 5.4 / 5.9 |
| jQuery 3.7.1 | enabled | raw | – | 15 / 21 | 50 / 60 | 50 / 60 | 25 / 28 |
| jQuery 3.7.1 | enabled | prettified | 7.4 / 13 | 5.5 / 9.2 | 23 / 33 | 16 / 21 | 11 / 12 |
| jQuery 3.7.1 | enabled | prettified, in slices | 7.1 / 15 | 4.7 / 8.4 | 21 / 30 | 13 / 19 | 11 / 12 |
| ECharts 5.6.0 | auto | raw | – | 3.8 / 6.9 | 8.1 / 15 | 7.8 / 15 | 0.0 / 5.3 |
| ECharts 5.6.0 | auto | prettified | 66 / 88 | 6.0 / 7.0 | 75 / 99 | 8.9 / 11 | 4.0 / 6.0 |
| ECharts 5.6.0 | auto | prettified, in slices | 61 / 70 | 5.8 / 9.1 | 70 / 83 | 6.7 / 10 | 0.0 / 5.3 |
| ECharts 5.6.0 | enabled | raw | – | 8.7 / 14 | 23 / 29 | 12 / 18 | 11 / 11 |
| ECharts 5.6.0 | enabled | prettified | 62 / 72 | 6.2 / 7.3 | 72 / 83 | 11 / 12 | 11 / 12 |
| ECharts 5.6.0 | enabled | prettified, in slices | 61 / 67 | 6.1 / 7.5 | 71 / 79 | 11 / 11 | 11 / 11 |
| Mermaid 11.4.1 | auto | raw | – | 7.1 / 11 | 15 / 21 | 14 / 21 | 5.2 / 5.9 |
| Mermaid 11.4.1 | auto | prettified | 116 / 151 | 11 / 12 | 130 / 166 | 15 / 17 | 5.4 / 6.0 |
| Mermaid 11.4.1 | auto | prettified, in slices | 111 / 154 | 11 / 12 | 125 / 169 | 7.9 / 9.0 | 0.0 / 6.9 |
| Mermaid 11.4.1 | enabled | raw | – | 17 / 21 | 30 / 35 | 32 / 39 | 26 / 39 |
| Mermaid 11.4.1 | enabled | prettified | 108 / 116 | 13 / 17 | 128 / 134 | 19 / 26 | 11 / 12 |
| Mermaid 11.4.1 | enabled | prettified, in slices | 111 / 117 | 12 / 14 | 130 / 138 | 12 / 15 | 11 / 15 |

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

2026-12-22, `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)`, 15 runs of each case. Longest gap with nothing to do: 2.0 ms. Runs that never went quiet within 8 s: 0 of 540.

| Body | Highlighting | Text | Worker round trip | Load | Text showing | Longest freeze | Longest freeze once showing |
| --- | --- | --- | --- | --- | --- | --- | --- |
| JSON 100 KB | auto | raw | – | 3.0 / 11 | 15 / 28 | 14 / 27 | 2.0 / 4.0 |
| JSON 100 KB | auto | prettified | 5.0 / 26 | 4.0 / 7.0 | 25 / 45 | 14 / 20 | 0.0 / 5.0 |
| JSON 100 KB | auto | prettified, in slices | 5.0 / 6.0 | 5.0 / 10 | 25 / 36 | 17 / 30 | 2.0 / 14 |
| JSON 100 KB | enabled | raw | – | 7.0 / 15 | 28 / 40 | 28 / 40 | 10 / 12 |
| JSON 100 KB | enabled | prettified | 4.0 / 6.0 | 7.0 / 10 | 30 / 35 | 21 / 30 | 11 / 12 |
| JSON 100 KB | enabled | prettified, in slices | 4.0 / 7.0 | 5.0 / 9.0 | 29 / 34 | 18 / 22 | 11 / 14 |
| JSON 1 MB | auto | raw | – | 4.0 / 6.0 | 18 / 22 | 18 / 22 | 2.0 / 3.0 |
| JSON 1 MB | auto | prettified | 27 / 36 | 9.0 / 11 | 44 / 54 | 12 / 19 | 0.0 / 4.0 |
| JSON 1 MB | auto | prettified, in slices | 27 / 39 | 9.0 / 12 | 44 / 62 | 12 / 17 | 0.0 / 5.0 |
| JSON 1 MB | enabled | raw | – | 7.0 / 10 | 32 / 36 | 32 / 36 | 14 / 17 |
| JSON 1 MB | enabled | prettified | 28 / 33 | 9.0 / 11 | 58 / 66 | 16 / 23 | 3.0 / 8.0 |
| JSON 1 MB | enabled | prettified, in slices | 28 / 30 | 10 / 17 | 57 / 75 | 15 / 22 | 4.0 / 8.0 |
| JSON 10 MB | auto | raw | – | 6.0 / 10 | 18 / 22 | 18 / 22 | 2.0 / 4.0 |
| JSON 10 MB | auto | prettified | 161 / 203 | 48 / 57 | 223 / 264 | 58 / 73 | 2.0 / 10 |
| JSON 10 MB | auto | prettified, in slices | 155 / 209 | 50 / 60 | 214 / 277 | 28 / 35 | 6.0 / 11 |
| JSON 10 MB | enabled | raw | – | 9.0 / 12 | 30 / 35 | 113 / 149 | 113 / 149 |
| JSON 10 MB | enabled | prettified | 154 / 175 | 46 / 57 | 214 / 235 | 62 / 78 | 10 / 24 |
| JSON 10 MB | enabled | prettified, in slices | 153 / 163 | 51 / 57 | 212 / 227 | 36 / 40 | 11 / 18 |
| jQuery 3.7.1 | auto | raw | – | 3.0 / 6.0 | 26 / 38 | 26 / 38 | 2.0 / 5.0 |
| jQuery 3.7.1 | auto | prettified | 10 / 27 | 2.0 / 5.0 | 28 / 40 | 13 / 19 | 2.0 / 5.0 |
| jQuery 3.7.1 | auto | prettified, in slices | 10 / 22 | 3.0 / 4.0 | 26 / 35 | 13 / 15 | 0.0 / 6.0 |
| jQuery 3.7.1 | enabled | raw | – | 11 / 18 | 63 / 67 | 63 / 67 | 53 / 65 |
| jQuery 3.7.1 | enabled | prettified | 10 / 19 | 6.0 / 6.0 | 45 / 53 | 30 / 38 | 12 / 15 |
| jQuery 3.7.1 | enabled | prettified, in slices | 10 / 14 | 5.0 / 16 | 43 / 53 | 27 / 35 | 11 / 15 |
| ECharts 5.6.0 | auto | raw | – | 5.0 / 7.0 | 26 / 33 | 26 / 33 | 0.0 / 6.0 |
| ECharts 5.6.0 | auto | prettified | 61 / 80 | 4.0 / 5.0 | 73 / 96 | 10 / 17 | 2.0 / 5.0 |
| ECharts 5.6.0 | auto | prettified, in slices | 61 / 82 | 5.0 / 12 | 73 / 97 | 7.0 / 13 | 0.0 / 5.0 |
| ECharts 5.6.0 | enabled | raw | – | 7.0 / 11 | 33 / 43 | 33 / 43 | 23 / 27 |
| ECharts 5.6.0 | enabled | prettified | 61 / 66 | 5.0 / 7.0 | 76 / 83 | 14 / 17 | 11 / 15 |
| ECharts 5.6.0 | enabled | prettified, in slices | 59 / 66 | 5.0 / 15 | 76 / 87 | 13 / 18 | 11 / 14 |
| Mermaid 11.4.1 | auto | raw | – | 4.0 / 10 | 30 / 39 | 30 / 39 | 0.0 / 6.0 |
| Mermaid 11.4.1 | auto | prettified | 108 / 143 | 8.0 / 8.0 | 125 / 159 | 11 / 17 | 2.0 / 6.0 |
| Mermaid 11.4.1 | auto | prettified, in slices | 106 / 124 | 9.0 / 15 | 122 / 140 | 8.0 / 13 | 0.0 / 13 |
| Mermaid 11.4.1 | enabled | raw | – | 10 / 14 | 50 / 56 | 93 / 100 | 93 / 100 |
| Mermaid 11.4.1 | enabled | prettified | 105 / 118 | 9.0 / 10 | 130 / 147 | 17 / 36 | 11 / 15 |
| Mermaid 11.4.1 | enabled | prettified, in slices | 104 / 127 | 10 / 12 | 129 / 153 | 19 / 23 | 11 / 11 |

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
| jQuery 3.7.1 | enabled | prettified | Showing ≤ 50 | yes | **no** |
| jQuery 3.7.1 | enabled | prettified | Freeze ≤ 50 | yes | yes |
| jQuery 3.7.1 | enabled | prettified, in slices | Showing ≤ 50 | yes | **no** |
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
