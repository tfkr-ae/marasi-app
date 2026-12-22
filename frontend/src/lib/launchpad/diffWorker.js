// Runs lineDiff off the UI thread; diffInWorker.js starts it.
import { lineDiff } from "./lineDiff.js";

// As CodeMirror reads them into its document, which the changes point into.
const lines = (text) => text.replace(/\r\n?/g, "\n");

self.onmessage = ({ data: { a, b } }) => self.postMessage(lineDiff(lines(a), lines(b)));
