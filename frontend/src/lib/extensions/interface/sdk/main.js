import { install } from "./install.js";

const { key, theme } = document.currentScript.dataset;
install(window, { key, theme: JSON.parse(theme) });
