# Prettify benchmark results

Apple M2, 24 GB, Darwin 27.0.0. Written by `scripts/bench-prettify.sh`; every sample is in `results.json`. Times are ms, median / worst.

Text showing is from the pair's selection to the drawn text, and Longest freeze is the longest time the UI thread was held from then until the editor went quiet. Highlighting `auto` leaves bodies of 75,000 characters or more uncoloured; `enabled` colours and folds them. Both go through `src/lib/prettify/shownText.js`, as in the drawers. Load is from the worker's answer (for raw text, the selection) to the editor holding the text. The webview's window is uncovered throughout, as the app's is in use.

## Chrome (headless)

2026-12-22, `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/159.0.0.0 Safari/537.36`, 15 runs of each case. Longest gap with nothing to do: 5.0 ms. Runs that never went quiet within 8 s: 0 of 660.

| Body | Highlighting | Text | Worker round trip | Load | Text showing | Longest freeze | Longest freeze once showing |
| --- | --- | --- | --- | --- | --- | --- | --- |
| JSON 100 KB | auto | raw | – | 6.4 / 15 | 11 / 21 | 11 / 21 | 0.0 / 7.1 |
| JSON 100 KB | auto | prettified | 4.7 / 22 | 7.1 / 8.9 | 17 / 32 | 7.8 / 9.2 | 7.5 / 8.2 |
| JSON 100 KB | enabled | raw | – | 14 / 20 | 21 / 28 | 21 / 28 | 11 / 11 |
| JSON 100 KB | enabled | prettified | 5.7 / 8.0 | 10 / 16 | 30 / 37 | 11 / 16 | 11 / 11 |
| JSON 1 MB | auto | raw | – | 4.2 / 6.6 | 6.7 / 9.9 | 6.6 / 9.9 | 0.0 / 0.0 |
| JSON 1 MB | auto | prettified | 40 / 49 | 11 / 16 | 54 / 69 | 8.3 / 9.9 | 0.0 / 8.6 |
| JSON 1 MB | enabled | raw | – | 13 / 19 | 19 / 28 | 22 / 27 | 17 / 24 |
| JSON 1 MB | enabled | prettified | 39 / 47 | 14 / 15 | 65 / 71 | 11 / 12 | 6.1 / 7.0 |
| JSON 10 MB | auto | raw | – | 7.3 / 11 | 10 / 15 | 10 / 15 | 8.4 / 9.0 |
| JSON 10 MB | auto | prettified | 251 / 286 | 70 / 97 | 322 / 384 | 30 / 35 | 0.0 / 6.0 |
| JSON 10 MB | enabled | raw | – | 16 / 21 | 20 / 29 | 112 / 117 | 112 / 117 |
| JSON 10 MB | enabled | prettified | 225 / 281 | 78 / 109 | 314 / 373 | 32 / 49 | 7.7 / 9.9 |
| XML 1 MB | auto | raw | – | 6.6 / 8.9 | 11 / 14 | 11 / 14 | 0.0 / 11 |
| XML 1 MB | auto | prettified | 50 / 54 | 6.5 / 7.4 | 58 / 64 | 5.4 / 8.0 | 0.0 / 8.0 |
| XML 1 MB | enabled | raw | – | 17 / 20 | 23 / 29 | 23 / 29 | 16 / 24 |
| XML 1 MB | enabled | prettified | 47 / 56 | 8.1 / 11 | 61 / 70 | 11 / 12 | 11 / 12 |
| XML 10 MB | auto | raw | – | 8.9 / 12 | 13 / 15 | 13 / 15 | 5.3 / 8.7 |
| XML 10 MB | auto | prettified | 292 / 318 | 34 / 47 | 329 / 358 | 20 / 22 | 7.5 / 9.9 |
| XML 10 MB | enabled | raw | – | 18 / 19 | 25 / 28 | 133 / 173 | 133 / 173 |
| XML 10 MB | enabled | prettified | 298 / 305 | 51 / 72 | 352 / 379 | 25 / 43 | 12 / 17 |
| HTML 1 MB | auto | raw | – | 3.4 / 7.9 | 5.8 / 13 | 5.7 / 13 | 0.0 / 11 |
| HTML 1 MB | auto | prettified | 71 / 86 | 4.9 / 5.2 | 77 / 92 | 3.9 / 7.8 | 0.0 / 7.8 |
| HTML 1 MB | enabled | raw | – | 17 / 22 | 22 / 31 | 34 / 40 | 34 / 40 |
| HTML 1 MB | enabled | prettified | 71 / 79 | 6.8 / 7.7 | 91 / 99 | 11 / 12 | 11 / 12 |
| HTML 10 MB | auto | raw | – | 8.0 / 12 | 11 / 16 | 11 / 16 | 0.0 / 10 |
| HTML 10 MB | auto | prettified | 452 / 474 | 26 / 58 | 479 / 526 | 15 / 48 | 0.0 / 11 |
| HTML 10 MB | enabled | raw | – | 18 / 27 | 25 / 35 | 325 / 361 | 325 / 361 |
| HTML 10 MB | enabled | prettified | 467 / 479 | 28 / 46 | 509 / 526 | 18 / 20 | 11 / 17 |
| jQuery 3.7.1 | auto | raw | – | 7.2 / 11 | 34 / 45 | 34 / 45 | 0.0 / 8.5 |
| jQuery 3.7.1 | auto | prettified | 14 / 17 | 3.2 / 6.3 | 23 / 27 | 3.4 / 6.4 | 0.0 / 0.0 |
| jQuery 3.7.1 | enabled | raw | – | 28 / 30 | 60 / 63 | 60 / 64 | 23 / 25 |
| jQuery 3.7.1 | enabled | prettified | 9.5 / 21 | 8.7 / 15 | 27 / 39 | 11 / 15 | 11 / 12 |
| ECharts 5.6.0 | auto | raw | – | 9.6 / 10 | 14 / 15 | 14 / 15 | 0.0 / 8.3 |
| ECharts 5.6.0 | auto | prettified | 81 / 92 | 6.1 / 6.9 | 89 / 100 | 8.3 / 11 | 8.3 / 11 |
| ECharts 5.6.0 | enabled | raw | – | 14 / 16 | 26 / 30 | 16 / 19 | 11 / 12 |
| ECharts 5.6.0 | enabled | prettified | 80 / 84 | 7.3 / 7.7 | 91 / 95 | 12 / 15 | 12 / 15 |
| Mermaid 11.4.1 | auto | raw | – | 11 / 17 | 17 / 23 | 7.1 / 11 | 0.0 / 0.0 |
| Mermaid 11.4.1 | auto | prettified | 138 / 157 | 12 / 27 | 159 / 188 | 6.2 / 15 | 0.0 / 8.7 |
| Mermaid 11.4.1 | enabled | raw | – | 25 / 27 | 33 / 37 | 34 / 54 | 34 / 54 |
| Mermaid 11.4.1 | enabled | prettified | 138 / 144 | 15 / 17 | 162 / 168 | 11 / 12 | 11 / 12 |
| Bootstrap 5.3.3 | auto | raw | – | 6.5 / 7.8 | 10 / 13 | 10 / 13 | 8.2 / 8.4 |
| Bootstrap 5.3.3 | auto | prettified | 17 / 27 | 5.2 / 6.4 | 28 / 41 | 5.3 / 6.5 | 0.0 / 0.0 |
| Bootstrap 5.3.3 | enabled | raw | – | 11 / 15 | 15 / 21 | 16 / 21 | 12 / 16 |
| Bootstrap 5.3.3 | enabled | prettified | 11 / 19 | 5.3 / 8.4 | 21 / 32 | 11 / 12 | 11 / 12 |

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

2026-12-22, `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)`, 15 runs of each case. Longest gap with nothing to do: 2.0 ms. Runs that never went quiet within 8 s: 0 of 660.

| Body | Highlighting | Text | Worker round trip | Load | Text showing | Longest freeze | Longest freeze once showing |
| --- | --- | --- | --- | --- | --- | --- | --- |
| JSON 100 KB | auto | raw | – | 4.0 / 17 | 20 / 32 | 20 / 32 | 0.0 / 8.0 |
| JSON 100 KB | auto | prettified | 8.0 / 30 | 4.0 / 9.0 | 29 / 51 | 16 / 23 | 0.0 / 0.0 |
| JSON 100 KB | enabled | raw | – | 7.0 / 16 | 36 / 38 | 36 / 38 | 10 / 11 |
| JSON 100 KB | enabled | prettified | 4.0 / 7.0 | 6.0 / 11 | 35 / 40 | 22 / 30 | 11 / 11 |
| JSON 1 MB | auto | raw | – | 4.0 / 8.0 | 20 / 24 | 20 / 24 | 0.0 / 0.0 |
| JSON 1 MB | auto | prettified | 35 / 44 | 9.0 / 13 | 52 / 64 | 9.0 / 14 | 0.0 / 0.0 |
| JSON 1 MB | enabled | raw | – | 7.0 / 9.0 | 36 / 40 | 37 / 39 | 12 / 16 |
| JSON 1 MB | enabled | prettified | 33 / 41 | 10 / 12 | 63 / 73 | 16 / 18 | 3.0 / 4.0 |
| JSON 10 MB | auto | raw | – | 7.0 / 10 | 22 / 24 | 22 / 24 | 0.0 / 0.0 |
| JSON 10 MB | auto | prettified | 185 / 208 | 50 / 76 | 250 / 293 | 29 / 36 | 0.0 / 14 |
| JSON 10 MB | enabled | raw | – | 10 / 11 | 38 / 40 | 120 / 159 | 120 / 159 |
| JSON 10 MB | enabled | prettified | 173 / 194 | 51 / 55 | 236 / 258 | 26 / 41 | 10 / 12 |
| XML 1 MB | auto | raw | – | 5.0 / 7.0 | 21 / 23 | 21 / 23 | 0.0 / 6.0 |
| XML 1 MB | auto | prettified | 49 / 63 | 4.0 / 5.0 | 63 / 76 | 9.0 / 13 | 0.0 / 3.0 |
| XML 1 MB | enabled | raw | – | 8.0 / 15 | 44 / 45 | 43 / 45 | 14 / 17 |
| XML 1 MB | enabled | prettified | 50 / 64 | 5.0 / 8.0 | 72 / 87 | 19 / 23 | 11 / 11 |
| XML 10 MB | auto | raw | – | 7.0 / 10 | 22 / 25 | 22 / 24 | 0.0 / 10 |
| XML 10 MB | auto | prettified | 300 / 342 | 28 / 51 | 340 / 378 | 16 / 27 | 0.0 / 12 |
| XML 10 MB | enabled | raw | – | 10 / 16 | 45 / 49 | 119 / 133 | 119 / 133 |
| XML 10 MB | enabled | prettified | 298 / 313 | 30 / 34 | 343 / 360 | 17 / 32 | 11 / 11 |
| HTML 1 MB | auto | raw | – | 5.0 / 7.0 | 21 / 23 | 20 / 23 | 0.0 / 0.0 |
| HTML 1 MB | auto | prettified | 72 / 132 | 3.0 / 4.0 | 83 / 144 | 9.0 / 12 | 0.0 / 0.0 |
| HTML 1 MB | enabled | raw | – | 9.0 / 20 | 46 / 51 | 46 / 51 | 32 / 42 |
| HTML 1 MB | enabled | prettified | 71 / 89 | 4.0 / 5.0 | 93 / 111 | 17 / 21 | 10 / 17 |
| HTML 10 MB | auto | raw | – | 7.0 / 11 | 22 / 24 | 22 / 24 | 0.0 / 11 |
| HTML 10 MB | auto | prettified | 504 / 602 | 21 / 40 | 532 / 650 | 12 / 20 | 0.0 / 10 |
| HTML 10 MB | enabled | raw | – | 11 / 14 | 46 / 47 | 278 / 344 | 278 / 344 |
| HTML 10 MB | enabled | prettified | 468 / 519 | 23 / 33 | 510 / 560 | 29 / 32 | 11 / 11 |
| jQuery 3.7.1 | auto | raw | – | 4.0 / 6.0 | 37 / 43 | 37 / 43 | 0.0 / 8.0 |
| jQuery 3.7.1 | auto | prettified | 15 / 30 | 3.0 / 3.0 | 34 / 45 | 16 / 21 | 0.0 / 0.0 |
| jQuery 3.7.1 | enabled | raw | – | 11 / 15 | 66 / 69 | 66 / 72 | 55 / 72 |
| jQuery 3.7.1 | enabled | prettified | 14 / 27 | 5.0 / 7.0 | 52 / 60 | 33 / 40 | 11 / 12 |
| ECharts 5.6.0 | auto | raw | – | 5.0 / 8.0 | 29 / 34 | 29 / 34 | 0.0 / 0.0 |
| ECharts 5.6.0 | auto | prettified | 82 / 103 | 4.0 / 5.0 | 93 / 114 | 10 / 10 | 0.0 / 0.0 |
| ECharts 5.6.0 | enabled | raw | – | 7.0 / 8.0 | 42 / 44 | 42 / 44 | 22 / 28 |
| ECharts 5.6.0 | enabled | prettified | 79 / 104 | 5.0 / 5.0 | 96 / 124 | 14 / 15 | 11 / 11 |
| Mermaid 11.4.1 | auto | raw | – | 7.0 / 10 | 37 / 44 | 20 / 23 | 0.0 / 11 |
| Mermaid 11.4.1 | auto | prettified | 152 / 174 | 9.0 / 10 | 168 / 192 | 8.0 / 13 | 0.0 / 0.0 |
| Mermaid 11.4.1 | enabled | raw | – | 13 / 15 | 57 / 60 | 98 / 121 | 98 / 121 |
| Mermaid 11.4.1 | enabled | prettified | 149 / 192 | 10 / 19 | 177 / 222 | 23 / 24 | 11 / 24 |
| Bootstrap 5.3.3 | auto | raw | – | 5.0 / 5.0 | 21 / 24 | 21 / 24 | 0.0 / 9.0 |
| Bootstrap 5.3.3 | auto | prettified | 28 / 33 | 3.0 / 4.0 | 42 / 47 | 12 / 17 | 0.0 / 0.0 |
| Bootstrap 5.3.3 | enabled | raw | – | 5.0 / 11 | 29 / 33 | 29 / 33 | 11 / 13 |
| Bootstrap 5.3.3 | enabled | prettified | 27 / 30 | 3.0 / 4.0 | 44 / 48 | 16 / 20 | 11 / 11 |

| Body | Highlighting | Text | Target | Median holds | Worst holds |
| --- | --- | --- | --- | --- | --- |
| JSON 100 KB | auto | prettified | Showing ≤ 50 | yes | **no** |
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
| jQuery 3.7.1 | enabled | prettified | Showing ≤ 50 | **no** | **no** |
| jQuery 3.7.1 | enabled | prettified | Freeze ≤ 50 | yes | yes |
| ECharts 5.6.0 | auto | prettified | Showing ≤ 150 | yes | yes |
| ECharts 5.6.0 | auto | prettified | Freeze ≤ 50 | yes | yes |
| ECharts 5.6.0 | enabled | prettified | Showing ≤ 150 | yes | yes |
| ECharts 5.6.0 | enabled | prettified | Freeze ≤ 50 | yes | yes |
| Mermaid 11.4.1 | auto | prettified | Freeze ≤ 50 | yes | yes |
| Mermaid 11.4.1 | enabled | prettified | Freeze ≤ 50 | yes | yes |
| Bootstrap 5.3.3 | auto | prettified | Freeze ≤ 50 | yes | yes |
| Bootstrap 5.3.3 | enabled | prettified | Freeze ≤ 50 | yes | yes |
