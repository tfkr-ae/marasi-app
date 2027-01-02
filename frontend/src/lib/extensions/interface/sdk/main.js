import { install } from "./install.js";

const { key, theme, info } = document.currentScript.dataset;
install(window, { key, theme: JSON.parse(theme), info: info ? JSON.parse(info) : undefined });
