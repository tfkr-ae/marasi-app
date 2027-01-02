// Native context menu (desktop) and bottom action sheet (phone / compact):
// `marasi.ui.show_menu(items, options?) -> Promise<string | null>`.
// Zero external dependencies; renders exclusively via DOM APIs / `textContent`
// (never `innerHTML`) so untrusted traffic metadata is always safe.
import { placeMenu } from "../../../../ledger/menuPlacement.js";
import { closesAt } from "../../../../swipeToClose.js";
import { buildIconSvg } from "./icons.js";

const EDGE = 4;
const OPTION_FIELDS = ["anchor", "x", "y", "title", "subtitle"];
const TONES = ["default", "danger"];

function sdkError(code, message) {
  return Object.assign(new Error(message), { code });
}

function validateOptions(options) {
  if (options === undefined || options === null) return {};
  if (typeof options !== "object" || Array.isArray(options)) {
    throw sdkError("invalid_argument", "options must be an object");
  }
  const clean = {};
  for (const [key, value] of Object.entries(options)) {
    if (!OPTION_FIELDS.includes(key)) {
      throw sdkError("invalid_argument", `unknown field ${key}, not one of: ${OPTION_FIELDS.join(", ")}`);
    }
    if (value === undefined || value === null) continue;
    if (key === "anchor") {
      if (typeof value !== "object" || value.nodeType !== 1 || typeof value.getBoundingClientRect !== "function") {
        throw sdkError("invalid_argument", "anchor must be an HTML element");
      }
      clean.anchor = value;
    } else if (key === "x" || key === "y") {
      if (typeof value !== "number" || !Number.isFinite(value)) {
        throw sdkError("invalid_argument", `${key} must be a number`);
      }
      clean[key] = value;
    } else if (key === "title" || key === "subtitle") {
      if (typeof value !== "string") {
        throw sdkError("invalid_argument", `${key} must be a text`);
      }
      clean[key] = value;
    }
  }
  return clean;
}

function validateItems(items) {
  if (!Array.isArray(items)) {
    throw sdkError("invalid_argument", "items must be an array");
  }
  return items.map((item) => {
    if (!item || typeof item !== "object") {
      throw sdkError("invalid_argument", "each item must be an object");
    }
    if (item.divider === true) {
      if (item.label !== undefined && item.label !== null && typeof item.label !== "string") {
        throw sdkError("invalid_argument", "divider label must be a text");
      }
      return { divider: true, label: item.label ?? undefined };
    }
    if (typeof item.id !== "string" || !item.id) {
      throw sdkError("invalid_argument", "each item must have a non-empty id");
    }
    if (typeof item.label !== "string") {
      throw sdkError("invalid_argument", "each item must have a label");
    }
    if (item.icon !== undefined && item.icon !== null && typeof item.icon !== "string") {
      throw sdkError("invalid_argument", "icon must be a text");
    }
    if (item.shortcut !== undefined && item.shortcut !== null && typeof item.shortcut !== "string") {
      throw sdkError("invalid_argument", "shortcut must be a text");
    }
    if (item.description !== undefined && item.description !== null && typeof item.description !== "string") {
      throw sdkError("invalid_argument", "description must be a text");
    }
    if (item.tone !== undefined && item.tone !== null && !TONES.includes(item.tone)) {
      throw sdkError("invalid_argument", `tone must be ${TONES.map((t) => `"${t}"`).join(" or ")}`);
    }
    if (item.checked !== undefined && item.checked !== null && typeof item.checked !== "boolean") {
      throw sdkError("invalid_argument", "checked must be true or false");
    }
    if (item.disabled !== undefined && item.disabled !== null && typeof item.disabled !== "boolean") {
      throw sdkError("invalid_argument", "disabled must be true or false");
    }
    return {
      id: item.id,
      label: item.label,
      icon: item.icon ?? undefined,
      shortcut: item.shortcut ?? undefined,
      description: item.description ?? undefined,
      tone: item.tone ?? "default",
      checked: item.checked ?? undefined,
      disabled: Boolean(item.disabled),
    };
  });
}

function createIconNode(win, doc, name, size) {
  if (!name) return null;
  // Delegate to `marasi.ui.icon` first, falling back to the shared SVG builder.
  if (typeof win.marasi?.ui?.icon === "function") {
    try {
      const node = win.marasi.ui.icon(name, { size });
      if (node && typeof node === "object" && node.nodeType === 1) return node;
    } catch {
      // Unknown icon name or unavailable helper — fall back cleanly.
    }
  }
  if (typeof doc.createElementNS !== "function") return null;
  try {
    return buildIconSvg(doc, name, { size });
  } catch {
    return null;
  }
}

function isFocusableOutside(target) {
  if (!target || typeof target !== "object") return false;
  const tag = target.tagName || target.localName?.toUpperCase?.();
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || tag === "BUTTON" || tag === "A") return true;
  if (typeof target.tabIndex === "number" && target.tabIndex >= 0) return true;
  return Boolean(target.isContentEditable);
}

function computeDesktopPosition(options, width, height, viewport) {
  if (options.anchor && options.x === undefined && options.y === undefined) {
    const rect = options.anchor.getBoundingClientRect();
    const belowY = rect.bottom + 2;
    const aboveY = rect.top - 2 - height;
    const top =
      belowY + height <= viewport.height - EDGE
        ? Math.max(EDGE, belowY)
        : aboveY >= EDGE
          ? aboveY
          : Math.max(EDGE, viewport.height - height - EDGE);
    const fitsRight = rect.left + width <= viewport.width - EDGE;
    const left = fitsRight
      ? Math.max(EDGE, rect.left)
      : Math.max(EDGE, Math.min(rect.right - width, viewport.width - width - EDGE));
    return { left, top };
  }
  const x = options.x ?? 16;
  const y = options.y ?? 16;
  const placed = placeMenu({ x, y, width, height, viewport });
  return {
    left: Math.min(Math.max(EDGE, placed.left), Math.max(EDGE, viewport.width - width - EDGE)),
    top: Math.min(Math.max(EDGE, placed.top), Math.max(EDGE, viewport.height - height - EDGE)),
  };
}

function nextEnabledIndex(buttons, from, step) {
  const count = buttons.length;
  if (!count) return -1;
  for (let i = 1; i <= count; i++) {
    const idx = (((from + step * i) % count) + count) % count;
    if (!buttons[idx].disabled) return idx;
  }
  return -1;
}

function firstEnabledIndex(buttons) {
  return buttons.findIndex((b) => !b.disabled);
}

function lastEnabledIndex(buttons) {
  for (let i = buttons.length - 1; i >= 0; i--) {
    if (!buttons[i].disabled) return i;
  }
  return -1;
}

function scrolledDownInside(target, sheet) {
  for (let el = target; el && el !== sheet.parentElement; el = el.parentElement) {
    if (el.scrollTop > 0 && el.scrollHeight > el.clientHeight) return true;
  }
  return false;
}

export function menu(_link, win, given = {}) {
  let activeClose = null;

  const dismissOnHide = () => {
    if (activeClose) activeClose(null, { restoreFocus: false });
  };
  win.addEventListener?.("pagehide", dismissOnHide);

  return {
    ui: {
      /**
       * Opens a clamped, keyboard-navigable context menu on desktop, or a
       * native bottom action sheet on phone (`compact`) screens. Resolves to
       * the chosen item's `id`, or `null` if dismissed.
       */
      async show_menu(rawItems, rawOptions) {
        // Validate options first so unknown fields are always reported cleanly.
        const options = validateOptions(rawOptions);
        const items = validateItems(rawItems);

        // Enforce single active menu invariant before anything else.
        if (activeClose) {
          activeClose(null, { restoreFocus: false });
        }

        if (items.length === 0) return null;

        const doc = win.document;
        if (!doc?.body || typeof doc.createElement !== "function") return null;

        const compact = Boolean(win.marasi?.ui?.theme?.compact ?? given?.theme?.compact);
        const previousFocus =
          doc.activeElement && doc.activeElement !== doc.body && doc.activeElement !== doc.documentElement
            ? doc.activeElement
            : (options.anchor ?? null);

        const hasLeading = items.some((item) => !item.divider && (item.icon || item.checked !== undefined));
        const iconSize = compact ? 16 : 14;

        return new Promise((resolve) => {
          let closed = false;
          let activeIndex = -1;
          let unsubBack = null;
          let openRaf = 0;
          let swipeRaf = 0;
          const cleanups = [];

          const listen = (target, type, fn, opts) => {
            target.addEventListener(type, fn, opts);
            cleanups.push(() => target.removeEventListener(type, fn, opts));
          };

          const raf = typeof win.requestAnimationFrame === "function" ? (fn) => win.requestAnimationFrame(fn) : (fn) => win.setTimeout(fn, 0);
          const caf = typeof win.cancelAnimationFrame === "function" ? (id) => win.cancelAnimationFrame(id) : (id) => win.clearTimeout(id);

          let rootEl;
          let menuPanelEl;
          const actionButtons = [];
          const buttonItems = [];

          function setActive(index, focus = false) {
            if (activeIndex >= 0 && actionButtons[activeIndex]) {
              delete actionButtons[activeIndex].dataset.active;
            }
            activeIndex = index;
            if (activeIndex >= 0 && actionButtons[activeIndex]) {
              actionButtons[activeIndex].dataset.active = "true";
              if (focus) {
                actionButtons[activeIndex].focus?.({ preventScroll: true });
                actionButtons[activeIndex].scrollIntoView?.({ block: "nearest" });
              }
            }
          }

          function close(result, { restoreFocus = true } = {}) {
            if (closed) return;
            closed = true;
            if (activeClose === close) activeClose = null;
            if (openRaf) {
              caf(openRaf);
              openRaf = 0;
            }
            if (swipeRaf) {
              caf(swipeRaf);
              swipeRaf = 0;
            }
            if (unsubBack) {
              try {
                unsubBack();
              } catch {
                // Ignore cleanup failure if bridge already closed.
              }
              unsubBack = null;
            }
            for (const off of cleanups) off();
            cleanups.length = 0;
            rootEl?.remove?.();
            if (restoreFocus && previousFocus && previousFocus.isConnected !== false) {
              previousFocus.focus?.({ preventScroll: true });
            }
            resolve(result);
          }

          activeClose = close;

          // Register Android Back dismissal (newest-first via `marasi.ui.on_back`).
          if (typeof win.marasi?.ui?.on_back === "function") {
            try {
              unsubBack = win.marasi.ui.on_back(() => {
                close(null);
                return true;
              });
            } catch {
              unsubBack = null;
            }
          }

          function buildItemButton(item, isSheet) {
            const btn = doc.createElement("button");
            btn.type = "button";
            btn.setAttribute(isSheet ? "data-m-sheet-item" : "data-m-menu-item", "");
            btn.setAttribute("data-menu-id", item.id);
            btn.setAttribute("role", item.checked !== undefined ? "menuitemcheckbox" : "menuitem");
            btn.tabIndex = -1;
            if (item.checked !== undefined) btn.setAttribute("aria-checked", String(item.checked));
            if (item.disabled) {
              btn.disabled = true;
              btn.setAttribute("aria-disabled", "true");
            }
            if (item.tone === "danger") btn.setAttribute("data-tone", "danger");

            if (hasLeading) {
              const slot = doc.createElement("span");
              slot.setAttribute(isSheet ? "data-m-sheet-icon" : "data-m-menu-icon", "");
              slot.setAttribute("aria-hidden", "true");
              const iconNode = item.checked === true ? createIconNode(win, doc, "check", iconSize) : item.icon ? createIconNode(win, doc, item.icon, iconSize) : null;
              if (iconNode) slot.appendChild(iconNode);
              btn.appendChild(slot);
            }

            if (isSheet) {
              const textWrap = doc.createElement("span");
              textWrap.setAttribute("data-m-sheet-text", "");
              const labelEl = doc.createElement("span");
              labelEl.setAttribute("data-m-sheet-label", "");
              labelEl.textContent = item.label;
              textWrap.appendChild(labelEl);
              if (item.description) {
                const descEl = doc.createElement("span");
                descEl.setAttribute("data-m-sheet-desc", "");
                descEl.textContent = item.description;
                textWrap.appendChild(descEl);
              }
              btn.appendChild(textWrap);
            } else {
              const labelEl = doc.createElement("span");
              labelEl.setAttribute("data-m-menu-label", "");
              labelEl.textContent = item.label;
              btn.appendChild(labelEl);
              if (item.shortcut) {
                const kbd = doc.createElement("kbd");
                kbd.setAttribute("data-m-menu-shortcut", "");
                kbd.textContent = item.shortcut;
                btn.appendChild(kbd);
              }
            }

            const index = actionButtons.length;
            actionButtons.push(btn);
            buttonItems.push(item);

            listen(btn, "click", (event) => {
              event.stopPropagation();
              if (item.disabled) return;
              close(item.id);
            });
            if (!isSheet) {
              listen(btn, "pointerenter", () => {
                if (!item.disabled) setActive(index, false);
              });
            }
            return btn;
          }

          if (compact) {
            // ---- Phone / compact bottom action sheet ----
            rootEl = doc.createElement("div");
            rootEl.setAttribute("data-m-sheet-layer", "");

            const scrim = doc.createElement("div");
            scrim.setAttribute("data-m-sheet-scrim", "");
            scrim.setAttribute("aria-hidden", "true");
            scrim.style.position = "fixed";
            scrim.style.inset = "0";
            rootEl.appendChild(scrim);

            const sheet = doc.createElement("div");
            sheet.setAttribute("data-m-sheet", "");
            sheet.setAttribute("role", "dialog");
            sheet.setAttribute("aria-modal", "true");
            sheet.setAttribute("aria-label", options.title || "Actions");
            sheet.tabIndex = -1;
            sheet.style.position = "fixed";
            sheet.style.left = "0";
            sheet.style.right = "0";
            sheet.style.bottom = "0";
            menuPanelEl = sheet;

            const grabber = doc.createElement("div");
            grabber.setAttribute("data-m-sheet-grabber", "");
            grabber.setAttribute("aria-hidden", "true");
            sheet.appendChild(grabber);

            if (options.title || options.subtitle) {
              const head = doc.createElement("div");
              head.setAttribute("data-m-sheet-head", "");
              if (options.title) {
                const titleEl = doc.createElement("div");
                titleEl.setAttribute("data-m-sheet-title", "");
                titleEl.textContent = options.title;
                head.appendChild(titleEl);
              }
              if (options.subtitle) {
                const subEl = doc.createElement("div");
                subEl.setAttribute("data-m-sheet-subtitle", "");
                subEl.textContent = options.subtitle;
                head.appendChild(subEl);
              }
              sheet.appendChild(head);
            }

            const list = doc.createElement("div");
            list.setAttribute("data-m-sheet-list", "");
            list.setAttribute("role", "menu");
            for (const item of items) {
              if (item.divider) {
                const sep = doc.createElement("div");
                sep.setAttribute("data-m-sheet-divider", "");
                sep.setAttribute("role", "separator");
                list.appendChild(sep);
                if (item.label) {
                  const grp = doc.createElement("div");
                  grp.setAttribute("data-m-sheet-group", "");
                  grp.setAttribute("role", "presentation");
                  grp.textContent = item.label;
                  list.appendChild(grp);
                }
              } else {
                list.appendChild(buildItemButton(item, true));
              }
            }
            sheet.appendChild(list);
            rootEl.appendChild(sheet);
            doc.body.appendChild(rootEl);

            // Slide up on next animation frame via `translate3d`.
            openRaf = raf(() => {
              openRaf = 0;
              if (closed) return;
              scrim.dataset.open = "true";
              sheet.dataset.open = "true";
            });
            sheet.focus?.({ preventScroll: true });

            // Backdrop tap dismisses cleanly without passing click through.
            listen(scrim, "click", (event) => {
              event.preventDefault();
              event.stopPropagation();
              close(null);
            });

            // Swipe-down to dismiss (`translate3d` on rAF, closes via swipeToClose.closesAt).
            let drag = null;
            const paintSwipe = () => {
              swipeRaf = 0;
              if (!drag?.on || closed) return;
              sheet.style.transform = `translate3d(0, ${drag.dy}px, 0)`;
              const h = Math.max(win.innerHeight || 600, 1);
              scrim.style.opacity = String(Math.max(0, 1 - drag.dy / h));
            };
            listen(
              sheet,
              "touchstart",
              (event) => {
                drag = null;
                if (!event.touches || event.touches.length !== 1) return;
                const touch = event.touches[0];
                const top = sheet.getBoundingClientRect?.().top ?? 0;
                const inHeader = touch.clientY - top < 72;
                if (!inHeader && scrolledDownInside(event.target, sheet)) return;
                drag = { x: touch.clientX, y: touch.clientY, t: event.timeStamp || Date.now(), dy: 0, v: 0, on: false };
              },
              { passive: true },
            );
            listen(
              sheet,
              "touchmove",
              (event) => {
                if (!drag || !event.touches || event.touches.length !== 1) return;
                const touch = event.touches[0];
                const dx = touch.clientX - drag.x;
                const dy = touch.clientY - drag.y;
                if (!drag.on) {
                  if (dy <= 0 || Math.abs(dx) > Math.abs(dy)) {
                    drag = null;
                    return;
                  }
                  drag.on = true;
                  sheet.style.transition = "none";
                  scrim.style.transition = "none";
                }
                event.preventDefault?.();
                const now = event.timeStamp || Date.now();
                const dt = Math.max(now - drag.t, 1);
                const next = Math.max(dy, 0);
                drag.v = drag.v * 0.6 + ((next - drag.dy) / dt) * 0.4;
                drag.t = now;
                drag.dy = next;
                if (!swipeRaf) swipeRaf = raf(paintSwipe);
              },
              { passive: false },
            );
            const endSwipe = () => {
              const current = drag;
              drag = null;
              if (!current?.on) return;
              if (swipeRaf) {
                caf(swipeRaf);
                swipeRaf = 0;
              }
              if (closesAt(current.dy, current.v)) {
                close(null);
              } else {
                sheet.style.transition = "";
                sheet.style.transform = "";
                scrim.style.transition = "";
                scrim.style.opacity = "";
              }
            };
            listen(sheet, "touchend", endSwipe);
            listen(sheet, "touchcancel", endSwipe);
          } else {
            // ---- Desktop clamped context menu ----
            rootEl = doc.createElement("div");
            rootEl.setAttribute("data-m-menu", "");
            rootEl.setAttribute("role", "menu");
            rootEl.setAttribute("aria-label", options.title || "Actions");
            rootEl.tabIndex = -1;
            rootEl.style.position = "fixed";
            rootEl.style.visibility = "hidden";
            menuPanelEl = rootEl;

            for (const item of items) {
              if (item.divider) {
                const sep = doc.createElement("div");
                sep.setAttribute("data-m-menu-divider", "");
                sep.setAttribute("role", "separator");
                rootEl.appendChild(sep);
                if (item.label) {
                  const grp = doc.createElement("div");
                  grp.setAttribute("data-m-menu-group", "");
                  grp.setAttribute("role", "presentation");
                  grp.textContent = item.label;
                  rootEl.appendChild(grp);
                }
              } else {
                rootEl.appendChild(buildItemButton(item, false));
              }
            }

            doc.body.appendChild(rootEl);

            const positionMenu = () => {
              if (closed) return;
              const viewport = { width: win.innerWidth || 800, height: win.innerHeight || 600 };
              const rect = rootEl.getBoundingClientRect?.() ?? { width: 180, height: 120 };
              const maxH = Math.max(120, viewport.height - EDGE * 2);
              const measuredH = Math.min(rect.height || rootEl.scrollHeight || 120, maxH);
              const measuredW = rect.width || 180;
              const pos = computeDesktopPosition(options, measuredW, measuredH, viewport);
              rootEl.style.left = `${Math.round(pos.left)}px`;
              rootEl.style.top = `${Math.round(pos.top)}px`;
              rootEl.style.maxHeight = `${Math.max(120, Math.floor(viewport.height - pos.top - EDGE))}px`;
              rootEl.style.visibility = "";
            };

            positionMenu();
            rootEl.focus?.({ preventScroll: true });

            listen(rootEl, "contextmenu", (event) => event.preventDefault());
            listen(win, "resize", positionMenu);
            listen(win, "blur", () => close(null, { restoreFocus: false }));
            listen(
              win,
              "pointerdown",
              (event) => {
                if (rootEl.contains?.(event.target)) return;
                close(null, { restoreFocus: !isFocusableOutside(event.target) });
              },
              { capture: true },
            );
          }

          // Shared keyboard navigation (desktop + hardware keyboards on compact).
          listen(
            win,
            "keydown",
            (event) => {
              const key = event.key;
              const claim = () => {
                event.preventDefault();
                event.stopImmediatePropagation?.();
                event.stopPropagation();
              };
              if (key === "Escape") {
                claim();
                close(null);
              } else if (key === "ArrowDown") {
                claim();
                const next = nextEnabledIndex(actionButtons, activeIndex, 1);
                if (next >= 0) setActive(next, true);
              } else if (key === "ArrowUp") {
                claim();
                const next = nextEnabledIndex(actionButtons, activeIndex < 0 ? 0 : activeIndex, -1);
                if (next >= 0) setActive(next, true);
              } else if (key === "Home") {
                claim();
                const first = firstEnabledIndex(actionButtons);
                if (first >= 0) setActive(first, true);
              } else if (key === "End") {
                claim();
                const last = lastEnabledIndex(actionButtons);
                if (last >= 0) setActive(last, true);
              } else if (key === "Enter" || key === " ") {
                claim();
                if (activeIndex >= 0 && !actionButtons[activeIndex]?.disabled) {
                  close(buttonItems[activeIndex].id);
                }
              } else if (key === "Tab") {
                claim();
                menuPanelEl?.focus?.({ preventScroll: true });
              }
            },
            { capture: true },
          );
        });
      },
    },
  };
}
