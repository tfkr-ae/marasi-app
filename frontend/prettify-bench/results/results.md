# Prettify benchmark results

Apple M2, 24 GB, Darwin 27.0.0. Written by `scripts/bench-prettify.sh`; every sample is in `results.json`. Times are ms, median / worst.

Text showing is from the pair's selection to the drawn text, and Longest freeze is the longest time the UI thread was held from then until the editor went quiet. Highlighting `auto` leaves bodies of 75,000 characters or more uncoloured; `enabled` colours and folds them. Both go through `src/lib/prettify/shownText.js`, as in the drawers. Load is from the worker's answer (for raw text, the selection) to the editor holding the text. The webview's window is uncovered throughout, as the app's is in use.

## Chrome (headless)

2026-12-22, `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/159.0.0.0 Safari/537.36`, 15 runs of each case. Longest gap with nothing to do: 4.5 ms. Runs that never went quiet within 8 s: 4 of 660.

| Body | Highlighting | Text | Worker round trip | Load | Text showing | Longest freeze | Longest freeze once showing |
| --- | --- | --- | --- | --- | --- | --- | --- |
| JSON 100 KB | auto | raw | – | 6.3 / 15 | 10 / 20 | 10 / 20 | 0.0 / 8.9 |
| JSON 100 KB | auto | prettified | 9.6 / 23 | 3.1 / 6.3 | 16 / 42 | 4.2 / 9.1 | 0.0 / 9.1 |
| JSON 100 KB | enabled | raw | – | 16 / 21 | 23 / 27 | 23 / 27 | 11 / 11 |
| JSON 100 KB | enabled | prettified | 7.0 / 11 | 8.4 / 12 | 28 / 33 | 11 / 12 | 11 / 11 |
| JSON 1 MB | auto | raw | – | 6.9 / 10 | 10 / 22 | 10 / 15 | 0.0 / 10 |
| JSON 1 MB | auto | prettified | 42 / 46 | 8.7 / 15 | 52 / 63 | 6.3 / 11 | 0.0 / 11 |
| JSON 1 MB | enabled | raw | – | 11 / 17 | 17 / 24 | 18 / 24 | 17 / 23 |
| JSON 1 MB | enabled | prettified | 35 / 43 | 10 / 12 | 58 / 67 | 11 / 11 | 6.7 / 7.9 |
| JSON 10 MB | auto | raw | – | 6.0 / 16 | 8.4 / 19 | 9.7 / 19 | 0.0 / 11 |
| JSON 10 MB | auto | prettified | 287 / 305 | 64 / 95 | 350 / 402 | 22 / 29 | 5.4 / 8.2 |
| JSON 10 MB | enabled | raw | – | 13 / 20 | 19 / 26 | 112 / 117 | 112 / 117 |
| JSON 10 MB | enabled | prettified | 245 / 300 | 66 / 114 | 331 / 395 | 24 / 59 | 6.0 / 13 |
| XML 1 MB | auto | raw | – | 5.0 / 8.5 | 7.5 / 13 | 7.5 / 13 | 0.0 / 0.0 |
| XML 1 MB | auto | prettified | 44 / 53 | 5.5 / 6.3 | 53 / 61 | 3.9 / 7.4 | 0.0 / 7.4 |
| XML 1 MB | enabled | raw | – | 17 / 21 | 24 / 29 | 24 / 29 | 17 / 24 |
| XML 1 MB | enabled | prettified | 39 / 53 | 7.1 / 9.8 | 52 / 67 | 11 / 12 | 11 / 12 |
| XML 10 MB | auto | raw | – | 9.0 / 12 | 13 / 15 | 13 / 15 | 0.0 / 7.9 |
| XML 10 MB | auto | prettified | 287 / 315 | 27 / 60 | 325 / 379 | 12 / 43 | 5.8 / 9.4 |
| XML 10 MB | enabled | raw | – | 16 / 21 | 22 / 29 | 132 / 168 | 132 / 168 |
| XML 10 MB | enabled | prettified | 292 / 309 | 41 / 86 | 342 / 380 | 20 / 50 | 11 / 20 |
| HTML 1 MB | auto | raw | – | 6.6 / 8.4 | 11 / 13 | 12 / 13 | 0.0 / 12 |
| HTML 1 MB | auto | prettified | 68 / 98 | 4.3 / 5.8 | 73 / 106 | 3.4 / 8.6 | 0.0 / 8.6 |
| HTML 1 MB | enabled | raw | – | 14 / 24 | 21 / 32 | 36 / 45 | 36 / 45 |
| HTML 1 MB | enabled | prettified | 64 / 71 | 6.9 / 8.0 | 83 / 89 | 11 / 13 | 11 / 13 |
| HTML 10 MB | auto | raw | – | 4.8 / 14 | 6.6 / 18 | 8.5 / 18 | 0.0 / 8.7 |
| HTML 10 MB | auto | prettified | 441 / 490 | 21 / 47 | 465 / 524 | 11 / 36 | 7.5 / 11 |
| HTML 10 MB | enabled | raw | – | 16 / 23 | 24 / 31 | 316 / 394 | 316 / 394 |
| HTML 10 MB | enabled | prettified | 449 / 572 | 37 / 54 | 504 / 623 | 24 / 30 | 11 / 20 |
| jQuery 3.7.1 | auto | raw | – | 9.0 / 12 | 36 / 42 | 36 / 42 | 0.0 / 9.0 |
| jQuery 3.7.1 | auto | prettified | 9.7 / 19 | 2.6 / 5.6 | 20 / 25 | 3.1 / 5.7 | 0.0 / 0.0 |
| jQuery 3.7.1 | enabled | raw | – | 22 / 27 | 53 / 58 | 53 / 58 | 24 / 27 |
| jQuery 3.7.1 | enabled | prettified | 8.1 / 19 | 8.4 / 11 | 26 / 35 | 11 / 16 | 11 / 16 |
| ECharts 5.6.0 | auto | raw | – | 8.6 / 12 | 14 / 16 | 13 / 15 | 0.0 / 9.0 |
| ECharts 5.6.0 | auto | prettified | 74 / 83 | 5.4 / 6.0 | 82 / 91 | 8.5 / 13 | 8.5 / 13 |
| ECharts 5.6.0 | enabled | raw | – | 14 / 17 | 27 / 30 | 17 / 20 | 11 / 12 |
| ECharts 5.6.0 | enabled | prettified | 76 / 81 | 6.1 / 6.9 | 85 / 90 | 12 / 21 | 12 / 21 |
| Mermaid 11.4.1 | auto | raw | – | 13 / 16 | 18 / 22 | 8.3 / 12 | 0.0 / 12 |
| Mermaid 11.4.1 | auto | prettified | 133 / 150 | 9.8 / 16 | 153 / 163 | 4.0 / 5.0 | 0.0 / 0.0 |
| Mermaid 11.4.1 | enabled | raw | – | 20 / 27 | 29 / 36 | 35 / 49 | 35 / 49 |
| Mermaid 11.4.1 | enabled | prettified | 132 / 150 | 15 / 15 | 149 / 171 | 11 / 12 | 11 / 12 |
| Bootstrap 5.3.3 | auto | raw | – | 4.2 / 7.9 | 6.5 / 13 | 8.8 / 13 | 0.0 / 13 |
| Bootstrap 5.3.3 | auto | prettified | 12 / 16 | 3.7 / 4.6 | 19 / 24 | 3.8 / 4.7 | 0.0 / 0.0 |
| Bootstrap 5.3.3 | enabled | raw | – | 9.2 / 15 | 13 / 20 | 14 / 20 | 11 / 17 |
| Bootstrap 5.3.3 | enabled | prettified | 15 / 18 | 4.6 / 7.0 | 21 / 29 | 11 / 24 | 11 / 24 |

| Body | Highlighting | Text | Target | Median holds | Worst holds |
| --- | --- | --- | --- | --- | --- |
| JSON 100 KB | auto | prettified | Showing ≤ 50 | yes | yes |
| JSON 100 KB | auto | prettified | Freeze ≤ 50 | yes | yes |
| JSON 100 KB | enabled | prettified | Showing ≤ 50 | yes | yes |
| JSON 100 KB | enabled | prettified | Freeze ≤ 50 | yes | yes |
| JSON 1 MB | auto | prettified | Showing ≤ 150 | yes | yes |
| JSON 1 MB | auto | prettified | Freeze ≤ 50 | yes | yes |
| JSON 1 MB | enabled | prettified | Showing ≤ 150 | yes | yes |
| JSON 1 MB | enabled | prettified | Freeze ≤ 50 | yes | yes |
| JSON 10 MB | auto | prettified | Showing ≤ 1000 | yes | yes |
| JSON 10 MB | auto | prettified | Freeze ≤ 50 | yes | yes |
| JSON 10 MB | enabled | prettified | Showing ≤ 1000 | yes | yes |
| JSON 10 MB | enabled | prettified | Freeze ≤ 50 | yes | **no** |
| XML 1 MB | auto | prettified | Showing ≤ 150 | yes | yes |
| XML 1 MB | auto | prettified | Freeze ≤ 50 | yes | yes |
| XML 1 MB | enabled | prettified | Showing ≤ 150 | yes | yes |
| XML 1 MB | enabled | prettified | Freeze ≤ 50 | yes | yes |
| XML 10 MB | auto | prettified | Showing ≤ 1000 | yes | yes |
| XML 10 MB | auto | prettified | Freeze ≤ 50 | yes | yes |
| XML 10 MB | enabled | prettified | Showing ≤ 1000 | yes | yes |
| XML 10 MB | enabled | prettified | Freeze ≤ 50 | yes | yes |
| HTML 1 MB | auto | prettified | Showing ≤ 150 | yes | yes |
| HTML 1 MB | auto | prettified | Freeze ≤ 50 | yes | yes |
| HTML 1 MB | enabled | prettified | Showing ≤ 150 | yes | yes |
| HTML 1 MB | enabled | prettified | Freeze ≤ 50 | yes | yes |
| HTML 10 MB | auto | prettified | Showing ≤ 1000 | yes | yes |
| HTML 10 MB | auto | prettified | Freeze ≤ 50 | yes | yes |
| HTML 10 MB | enabled | prettified | Showing ≤ 1000 | yes | yes |
| HTML 10 MB | enabled | prettified | Freeze ≤ 50 | yes | yes |
| jQuery 3.7.1 | auto | prettified | Showing ≤ 50 | yes | yes |
| jQuery 3.7.1 | auto | prettified | Freeze ≤ 50 | yes | yes |
| jQuery 3.7.1 | enabled | prettified | Showing ≤ 50 | yes | yes |
| jQuery 3.7.1 | enabled | prettified | Freeze ≤ 50 | yes | yes |
| ECharts 5.6.0 | auto | prettified | Showing ≤ 150 | yes | yes |
| ECharts 5.6.0 | auto | prettified | Freeze ≤ 50 | yes | yes |
| ECharts 5.6.0 | enabled | prettified | Showing ≤ 150 | yes | yes |
| ECharts 5.6.0 | enabled | prettified | Freeze ≤ 50 | yes | yes |
| Mermaid 11.4.1 | auto | prettified | Freeze ≤ 50 | yes | yes |
| Mermaid 11.4.1 | enabled | prettified | Freeze ≤ 50 | yes | yes |
| Bootstrap 5.3.3 | auto | prettified | Freeze ≤ 50 | yes | yes |
| Bootstrap 5.3.3 | enabled | prettified | Freeze ≤ 50 | yes | yes |

## macOS webview (WKWebView)

2026-12-22, `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)`, 15 runs of each case. Longest gap with nothing to do: 0.0 ms. Runs that never went quiet within 8 s: 0 of 660.

| Body | Highlighting | Text | Worker round trip | Load | Text showing | Longest freeze | Longest freeze once showing |
| --- | --- | --- | --- | --- | --- | --- | --- |
| JSON 100 KB | auto | raw | – | 5.0 / 116 | 19 / 212 | 19 / 212 | 2.0 / 14 |
| JSON 100 KB | auto | prettified | 6.0 / 32 | 3.0 / 7.0 | 25 / 50 | 10 / 19 | 0.0 / 8.0 |
| JSON 100 KB | enabled | raw | – | 6.0 / 17 | 29 / 38 | 29 / 38 | 10 / 12 |
| JSON 100 KB | enabled | prettified | 6.0 / 8.0 | 5.0 / 11 | 25 / 39 | 14 / 25 | 11 / 15 |
| JSON 1 MB | auto | raw | – | 6.0 / 9.0 | 18 / 23 | 18 / 23 | 0.0 / 10 |
| JSON 1 MB | auto | prettified | 33 / 40 | 10 / 21 | 51 / 66 | 8.0 / 16 | 3.0 / 7.0 |
| JSON 1 MB | enabled | raw | – | 9.0 / 17 | 31 / 37 | 31 / 36 | 14 / 22 |
| JSON 1 MB | enabled | prettified | 30 / 37 | 7.0 / 12 | 57 / 69 | 13 / 17 | 3.0 / 17 |
| JSON 10 MB | auto | raw | – | 7.0 / 11 | 18 / 34 | 18 / 34 | 0.0 / 3.0 |
| JSON 10 MB | auto | prettified | 205 / 311 | 41 / 62 | 254 / 382 | 15 / 25 | 6.0 / 19 |
| JSON 10 MB | enabled | raw | – | 9.0 / 35 | 29 / 64 | 113 / 149 | 113 / 149 |
| JSON 10 MB | enabled | prettified | 189 / 217 | 38 / 77 | 237 / 287 | 16 / 35 | 11 / 11 |
| XML 1 MB | auto | raw | – | 2.0 / 11 | 12 / 26 | 12 / 26 | 0.0 / 6.0 |
| XML 1 MB | auto | prettified | 43 / 55 | 4.0 / 12 | 55 / 67 | 9.0 / 12 | 0.0 / 4.0 |
| XML 1 MB | enabled | raw | – | 8.0 / 23 | 35 / 49 | 35 / 49 | 14 / 17 |
| XML 1 MB | enabled | prettified | 36 / 64 | 6.0 / 12 | 56 / 93 | 18 / 26 | 11 / 12 |
| XML 10 MB | auto | raw | – | 10 / 13 | 23 / 27 | 23 / 28 | 0.0 / 3.0 |
| XML 10 MB | auto | prettified | 286 / 325 | 22 / 45 | 314 / 353 | 12 / 26 | 4.0 / 16 |
| XML 10 MB | enabled | raw | – | 12 / 16 | 38 / 48 | 114 / 131 | 114 / 131 |
| XML 10 MB | enabled | prettified | 279 / 325 | 24 / 36 | 310 / 377 | 15 / 23 | 11 / 11 |
| HTML 1 MB | auto | raw | – | 3.0 / 8.0 | 13 / 23 | 13 / 23 | 0.0 / 9.0 |
| HTML 1 MB | auto | prettified | 70 / 150 | 3.0 / 4.0 | 80 / 166 | 9.0 / 11 | 2.0 / 7.0 |
| HTML 1 MB | enabled | raw | – | 8.0 / 19 | 29 / 42 | 38 / 46 | 37 / 46 |
| HTML 1 MB | enabled | prettified | 62 / 89 | 4.0 / 6.0 | 83 / 112 | 18 / 23 | 11 / 15 |
| HTML 10 MB | auto | raw | – | 6.0 / 12 | 15 / 29 | 15 / 29 | 0.0 / 10 |
| HTML 10 MB | auto | prettified | 479 / 754 | 18 / 31 | 518 / 782 | 11 / 30 | 4.0 / 30 |
| HTML 10 MB | enabled | raw | – | 6.0 / 16 | 29 / 44 | 290 / 413 | 290 / 413 |
| HTML 10 MB | enabled | prettified | 461 / 690 | 19 / 35 | 496 / 748 | 22 / 34 | 11 / 17 |
| jQuery 3.7.1 | auto | raw | – | 2.0 / 8.0 | 22 / 37 | 22 / 37 | 0.0 / 10 |
| jQuery 3.7.1 | auto | prettified | 13 / 22 | 2.0 / 3.0 | 27 / 36 | 12 / 20 | 0.0 / 20 |
| jQuery 3.7.1 | enabled | raw | – | 6.0 / 17 | 51 / 66 | 65 / 74 | 64 / 74 |
| jQuery 3.7.1 | enabled | prettified | 8.0 / 22 | 3.0 / 5.0 | 33 / 51 | 21 / 31 | 11 / 13 |
| ECharts 5.6.0 | auto | raw | – | 4.0 / 7.0 | 18 / 33 | 19 / 49 | 0.0 / 49 |
| ECharts 5.6.0 | auto | prettified | 72 / 98 | 4.0 / 12 | 86 / 111 | 9.0 / 11 | 0.0 / 6.0 |
| ECharts 5.6.0 | enabled | raw | – | 3.0 / 10 | 23 / 41 | 27 / 47 | 24 / 47 |
| ECharts 5.6.0 | enabled | prettified | 76 / 89 | 4.0 / 9.0 | 91 / 108 | 13 / 16 | 11 / 14 |
| Mermaid 11.4.1 | auto | raw | – | 8.0 / 14 | 32 / 46 | 20 / 38 | 0.0 / 5.0 |
| Mermaid 11.4.1 | auto | prettified | 144 / 313 | 10 / 16 | 160 / 342 | 10 / 24 | 2.0 / 10 |
| Mermaid 11.4.1 | enabled | raw | – | 11 / 15 | 45 / 61 | 96 / 124 | 96 / 124 |
| Mermaid 11.4.1 | enabled | prettified | 143 / 217 | 9.0 / 80 | 172 / 271 | 20 / 55 | 11 / 22 |
| Bootstrap 5.3.3 | auto | raw | – | 3.0 / 11 | 18 / 24 | 18 / 24 | 0.0 / 8.0 |
| Bootstrap 5.3.3 | auto | prettified | 22 / 29 | 2.0 / 3.0 | 32 / 41 | 10 / 14 | 0.0 / 4.0 |
| Bootstrap 5.3.3 | enabled | raw | – | 7.0 / 12 | 22 / 33 | 22 / 33 | 13 / 16 |
| Bootstrap 5.3.3 | enabled | prettified | 20 / 24 | 3.0 / 4.0 | 36 / 40 | 13 / 18 | 11 / 14 |

| Body | Highlighting | Text | Target | Median holds | Worst holds |
| --- | --- | --- | --- | --- | --- |
| JSON 100 KB | auto | prettified | Showing ≤ 50 | yes | yes |
| JSON 100 KB | auto | prettified | Freeze ≤ 50 | yes | yes |
| JSON 100 KB | enabled | prettified | Showing ≤ 50 | yes | yes |
| JSON 100 KB | enabled | prettified | Freeze ≤ 50 | yes | yes |
| JSON 1 MB | auto | prettified | Showing ≤ 150 | yes | yes |
| JSON 1 MB | auto | prettified | Freeze ≤ 50 | yes | yes |
| JSON 1 MB | enabled | prettified | Showing ≤ 150 | yes | yes |
| JSON 1 MB | enabled | prettified | Freeze ≤ 50 | yes | yes |
| JSON 10 MB | auto | prettified | Showing ≤ 1000 | yes | yes |
| JSON 10 MB | auto | prettified | Freeze ≤ 50 | yes | yes |
| JSON 10 MB | enabled | prettified | Showing ≤ 1000 | yes | yes |
| JSON 10 MB | enabled | prettified | Freeze ≤ 50 | yes | yes |
| XML 1 MB | auto | prettified | Showing ≤ 150 | yes | yes |
| XML 1 MB | auto | prettified | Freeze ≤ 50 | yes | yes |
| XML 1 MB | enabled | prettified | Showing ≤ 150 | yes | yes |
| XML 1 MB | enabled | prettified | Freeze ≤ 50 | yes | yes |
| XML 10 MB | auto | prettified | Showing ≤ 1000 | yes | yes |
| XML 10 MB | auto | prettified | Freeze ≤ 50 | yes | yes |
| XML 10 MB | enabled | prettified | Showing ≤ 1000 | yes | yes |
| XML 10 MB | enabled | prettified | Freeze ≤ 50 | yes | yes |
| HTML 1 MB | auto | prettified | Showing ≤ 150 | yes | **no** |
| HTML 1 MB | auto | prettified | Freeze ≤ 50 | yes | yes |
| HTML 1 MB | enabled | prettified | Showing ≤ 150 | yes | yes |
| HTML 1 MB | enabled | prettified | Freeze ≤ 50 | yes | yes |
| HTML 10 MB | auto | prettified | Showing ≤ 1000 | yes | yes |
| HTML 10 MB | auto | prettified | Freeze ≤ 50 | yes | yes |
| HTML 10 MB | enabled | prettified | Showing ≤ 1000 | yes | yes |
| HTML 10 MB | enabled | prettified | Freeze ≤ 50 | yes | yes |
| jQuery 3.7.1 | auto | prettified | Showing ≤ 50 | yes | yes |
| jQuery 3.7.1 | auto | prettified | Freeze ≤ 50 | yes | yes |
| jQuery 3.7.1 | enabled | prettified | Showing ≤ 50 | yes | **no** |
| jQuery 3.7.1 | enabled | prettified | Freeze ≤ 50 | yes | yes |
| ECharts 5.6.0 | auto | prettified | Showing ≤ 150 | yes | yes |
| ECharts 5.6.0 | auto | prettified | Freeze ≤ 50 | yes | yes |
| ECharts 5.6.0 | enabled | prettified | Showing ≤ 150 | yes | yes |
| ECharts 5.6.0 | enabled | prettified | Freeze ≤ 50 | yes | yes |
| Mermaid 11.4.1 | auto | prettified | Freeze ≤ 50 | yes | yes |
| Mermaid 11.4.1 | enabled | prettified | Freeze ≤ 50 | yes | **no** |
| Bootstrap 5.3.3 | auto | prettified | Freeze ≤ 50 | yes | yes |
| Bootstrap 5.3.3 | enabled | prettified | Freeze ≤ 50 | yes | yes |
