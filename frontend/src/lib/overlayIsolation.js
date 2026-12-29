import { tick } from "svelte";

const overlaySelector = "dialog[open], .drawer-backdrop, .modal-backdrop";
export const focusableSelector = [
  "a[href]",
  "button:not([disabled])",
  "input:not([disabled])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  '[tabindex]:not([tabindex="-1"])',
].join(",");
export const preferredInputSelector = [
  'input:not([type="hidden"]):not([type="button"]):not([type="submit"]):not([type="reset"]):not([type="checkbox"]):not([type="radio"]):not([readonly]):not([disabled])',
  "textarea:not([readonly]):not([disabled])",
  "select:not([disabled])",
].join(",");

function getActiveOverlay({ modalOpen, drawerOpen }) {
  const dialogs = Array.from(document.querySelectorAll("dialog[open]"));
  if (dialogs.length) return dialogs[dialogs.length - 1];

  if (modalOpen) {
    const modals = Array.from(document.querySelectorAll(".modal-backdrop"));
    if (modals.length) return modals[modals.length - 1];
  }

  if (drawerOpen) {
    const drawers = Array.from(document.querySelectorAll(".drawer-backdrop"));
    return drawers[drawers.length - 1] || null;
  }

  return null;
}

// A modal triggered with `toggleAction` (the id of the menu action that
// opens it) closes again on that action's binding. `stores.isModalToggle`
// resolves the binding through the keybinding dispatcher.
function isModalToggleShortcut(event, modal, stores) {
  return Boolean(
    modal.toggleAction && stores.isModalToggle?.(event, modal.toggleAction),
  );
}

// Escape normally closes the open modal before the modal's own code sees the
// key. A modal component that must decide for itself (the keybindings modal:
// cancel a shortcut capture, dismiss an in-modal card, or ask before
// discarding edits) registers a handler while it is mounted. The handler
// runs in place of the close, on Escape or closeTopOverlay (a swipe down
// on mobile), and decides whether to close.
// Returns a function that removes exactly this handler.
const modalEscapeHandlers = [];

export function interceptModalEscape(handler) {
  modalEscapeHandlers.push(handler);
  return () => {
    const index = modalEscapeHandlers.lastIndexOf(handler);
    if (index !== -1) modalEscapeHandlers.splice(index, 1);
  };
}

// The mounted isolation's close for the top overlay (isolateOverlays).
let closeTop = () => false;

// A page's own sheet, not a modal or a drawer (the Logbook's expanded
// evidence): its close, while it is open. It sits on the page, so a modal
// or a drawer above it closes first.
const pageSheets = [];

/**
 * Registers an open page sheet's close with closeTopOverlay; returns the
 * function that releases it (call it when the sheet closes).
 */
export function openPageSheet(close) {
  pageSheets.push(close);
  return () => {
    const index = pageSheets.lastIndexOf(close);
    if (index !== -1) pageSheets.splice(index, 1);
  };
}

/**
 * Svelte action: registers `close` with `openPageSheet` while `close` is
 * truthy, and releases it when it becomes falsy or the element unmounts.
 */
export function pageSheet(_node, close) {
  let onClose = null;
  let release = null;
  const sync = (fn) => {
    onClose = fn || null;
    if (onClose && !release) release = openPageSheet(() => onClose?.());
    else if (!onClose && release) {
      release();
      release = null;
    }
  };
  sync(close);
  return {
    update: sync,
    destroy: () => sync(null),
  };
}

/**
 * Closes the top overlay as Escape does, so a modal that asks before
 * discarding edits still asks: the mobile app's swipe down, its nav tiles
 * and Android's Back use it. Returns whether there was an overlay to close.
 */
export function closeTopOverlay() {
  if (closeTop()) return true;
  if (!pageSheets.length) return false;
  pageSheets.at(-1)();
  return true;
}

/**
 * Resolves once no modal is closing: Skeleton keeps a closed modal's
 * backdrop for its 150 ms fade, and a modal opened in that time is torn
 * down when the fade ends. Gives up after `timeoutMs`.
 */
export function modalClosed(doc = globalThis.document, timeoutMs = 500) {
  const end = Date.now() + timeoutMs;
  return new Promise((resolve) => {
    const check = () => {
      if (!doc?.querySelector(".modal-backdrop") || Date.now() > end) resolve();
      else setTimeout(check, 16);
    };
    check();
  });
}

function isVisible(element) {
  const style = getComputedStyle(element);
  return (
    style.visibility !== "hidden" &&
    style.display !== "none" &&
    element.getClientRects().length > 0
  );
}

function getFocusableElements(overlay, selector = focusableSelector) {
  return Array.from(overlay.querySelectorAll(selector)).filter(
    (element) =>
      element.tabIndex >= 0 &&
      !element.closest('[inert], [aria-hidden="true"]') &&
      isVisible(element),
  );
}

// Mobile (isolateOverlays' `quiet` option): an overlay that opens takes
// focus itself, not its first text field, and nothing scrolls to it. On a
// phone a focused field asks for the keyboard, and scrolling to one far down
// (the Connections modal's Address) opened the sheet halfway down.
let quietFocus = false;
const focusQuietly = (element) => element.focus(quietFocus ? { preventScroll: true } : undefined);

function focusInitially(element) {
  element.setAttribute("data-overlay-initial-focus", "");
  function handleBlur(event) {
    if (!event.relatedTarget && !document.hasFocus()) return;
    element.removeAttribute("data-overlay-initial-focus");
    element.removeEventListener("blur", handleBlur);
  }
  element.addEventListener("blur", handleBlur);
  focusQuietly(element);
}

function focusOverlay(overlay, initial = false) {
  if (overlay.contains(document.activeElement)) return;

  const target = getFocusableElements(overlay)[0];

  if (target && !(initial && quietFocus)) {
    if (initial) focusInitially(target);
    else target.focus();
    return;
  }

  const dialog = overlay.matches('[role="dialog"], dialog')
    ? overlay
    : overlay.querySelector('[role="dialog"]') || overlay;
  if (!dialog.hasAttribute("tabindex")) dialog.setAttribute("tabindex", "-1");
  if (initial) focusInitially(dialog);
  else dialog.focus();
}

const getPreferredInput = (overlay) => getFocusableElements(overlay, preferredInputSelector)[0];

function isEditable(element) {
  return (
    element instanceof HTMLInputElement ||
    element instanceof HTMLTextAreaElement ||
    element?.isContentEditable
  );
}

// Make the app inert under an overlay, but for the parts `live` names
// (the iOS app's rail or bottom bar, which stay in view and in use beside
// a modal): their ancestors stay live, and every other branch goes inert.
export function setAppInert(root, on, live) {
  const kept = on && live ? Array.from(root.querySelectorAll(live)) : [];
  if (!kept.length) {
    for (const element of root.querySelectorAll("[data-overlay-inert]")) {
      element.inert = false;
      delete element.dataset.overlayInert;
    }
    root.inert = on;
    return;
  }
  root.inert = false;
  const walk = (parent) => {
    for (const child of parent.children) {
      if (kept.includes(child)) {
        child.inert = false;
      } else if (kept.some((element) => child.contains(element))) {
        child.inert = false;
        walk(child);
      } else {
        child.inert = true;
        child.dataset.overlayInert = "";
      }
    }
  };
  walk(root);
}

export function isolateOverlays(appRoot, stores) {
  let activeOverlay = null;
  let currentModal = null;
  let drawerOpen = false;
  let syncPending = false;
  let destroyed = false;
  let lastBackgroundFocus = document.activeElement;
  const lastOverlayFocus = new WeakMap();

  function syncOverlay() {
    const previousOverlay = activeOverlay;
    if (previousOverlay?.contains(document.activeElement)) {
      lastOverlayFocus.set(previousOverlay, document.activeElement);
    }
    quietFocus = Boolean(stores.quiet?.());
    activeOverlay = getActiveOverlay({
      modalOpen: Boolean(currentModal),
      drawerOpen,
    });

    for (const overlay of document.querySelectorAll(overlaySelector)) {
      overlay.inert =
        overlay !== activeOverlay && !overlay.contains(activeOverlay);
    }

    setAppInert(
      appRoot,
      Boolean(activeOverlay && !appRoot.contains(activeOverlay)),
      stores.live?.(),
    );
    for (const toast of document.querySelectorAll(".snackbar-wrapper")) {
      toast.inert = false;
    }

    if (activeOverlay === previousOverlay) return;

    const nextOverlay = activeOverlay;

    queueMicrotask(() => {
      if (activeOverlay !== nextOverlay) return;

      if (nextOverlay) {
        const previousFocus = lastOverlayFocus.get(nextOverlay);
        if (previousFocus?.isConnected) {
          if (previousFocus.tabIndex < 0) {
            focusInitially(previousFocus);
          } else {
            previousFocus.focus();
          }
        } else {
          const preferredInput = quietFocus ? null : getPreferredInput(nextOverlay);
          if (preferredInput) {
            focusInitially(preferredInput);
          } else if (nextOverlay.contains(document.activeElement)) {
            focusInitially(document.activeElement);
          } else {
            focusOverlay(nextOverlay, true);
          }
        }
        if (nextOverlay.contains(document.activeElement)) {
          lastOverlayFocus.set(nextOverlay, document.activeElement);
        }
        return;
      }

      if (
        previousOverlay &&
        (document.activeElement === document.body ||
          previousOverlay.contains(document.activeElement)) &&
        lastBackgroundFocus?.isConnected
      ) {
        lastBackgroundFocus.focus();
      }
    });
  }

  // A frame takes the focus without a focusin here, only a blur of the window.
  function rememberFrame() {
    const focused = document.activeElement;
    if (!activeOverlay && focused?.tagName === "IFRAME" && appRoot.contains(focused)) lastBackgroundFocus = focused;
  }

  function scheduleSync() {
    if (syncPending) return;
    syncPending = true;
    tick().then(() => {
      syncPending = false;
      if (!destroyed) syncOverlay();
    });
  }

  function handleFocusIn(event) {
    const overlay = activeOverlay;
    if (!overlay) {
      // The menu is in the app's root, and has the focus before it is noticed.
      if (appRoot.contains(event.target) && !event.target.closest(overlaySelector)) lastBackgroundFocus = event.target;
      return;
    }

    if (overlay.contains(event.target)) {
      lastOverlayFocus.set(overlay, event.target);
    }
  }

  // Escape's close, for the top overlay: a dialog is cancelled, a modal
  // with an Escape handler decides for itself (it may ask first), any
  // other modal answers false and closes, and a drawer closes.
  function closeOverlay(overlay) {
    if (overlay instanceof HTMLDialogElement) {
      const cancelEvent = new Event("cancel", { cancelable: true });
      if (overlay.dispatchEvent(cancelEvent)) overlay.close();
    } else if (overlay.matches(".modal-backdrop") && modalEscapeHandlers.length) {
      modalEscapeHandlers.at(-1)();
    } else if (overlay.matches(".modal-backdrop")) {
      currentModal?.response?.(false);
      stores.modalStore.close();
    } else {
      stores.drawerStore.close();
    }
  }
  closeTop = () => {
    syncOverlay();
    if (!activeOverlay) return false;
    closeOverlay(activeOverlay);
    return true;
  };

  function handleKeydown(event) {
    const overlay = activeOverlay;
    if (!overlay) return;

    if (
      overlay.matches(".modal-backdrop") &&
      currentModal &&
      isModalToggleShortcut(event, currentModal, stores)
    ) {
      event.preventDefault();
      event.stopImmediatePropagation();
      stores.modalStore.close();
      return;
    }

    if (event.key === "Escape") {
      event.preventDefault();
      event.stopImmediatePropagation();
      closeOverlay(overlay);
      return;
    }

    if (event.key === "Tab" && overlay instanceof HTMLDialogElement) {
      const focusable = getFocusableElements(overlay);
      const currentIndex = focusable.indexOf(document.activeElement);
      const leavingForwards =
        !event.shiftKey && currentIndex === focusable.length - 1;
      const leavingBackwards = event.shiftKey && currentIndex === 0;

      if (currentIndex === -1 || leavingForwards || leavingBackwards) {
        event.preventDefault();
        const target = event.shiftKey
          ? focusable[focusable.length - 1]
          : focusable[0];
        if (target) target.focus();
        else focusOverlay(overlay);
      }
      return;
    }

    if (event.key === "Backspace" && !isEditable(event.target)) {
      event.preventDefault();
    }
  }

  const unsubscribeModal = stores.modalStore.subscribe((modals) => {
    currentModal = modals[0] || null;
    scheduleSync();
  });
  const unsubscribeDrawer = stores.drawerStore.subscribe((drawer) => {
    drawerOpen = drawer.open === true;
    scheduleSync();
  });
  const unsubscribeToast = stores.toastStore.subscribe(scheduleSync);
  // Watch the whole body: a modal renders outside appRoot, and a dialog it
  // holds (the WebSocket modal's Marasi menu) must become the active
  // overlay, so that Escape closes that dialog and not the modal under it.
  const dialogObserver = new MutationObserver(scheduleSync);
  dialogObserver.observe(document.body, {
    attributes: true,
    subtree: true,
    attributeFilter: ["open"],
  });
  document.addEventListener("focusin", handleFocusIn);
  window.addEventListener("blur", rememberFrame);
  window.addEventListener("keydown", handleKeydown, true);
  syncOverlay();

  return {
    destroy() {
      destroyed = true;
      closeTop = () => false;
      unsubscribeModal();
      unsubscribeDrawer();
      unsubscribeToast();
      dialogObserver.disconnect();
      document.removeEventListener("focusin", handleFocusIn);
      window.removeEventListener("blur", rememberFrame);
      window.removeEventListener("keydown", handleKeydown, true);
      setAppInert(appRoot, false);
      for (const overlay of document.querySelectorAll(overlaySelector)) {
        overlay.inert = false;
      }
      for (const toast of document.querySelectorAll(".snackbar-wrapper")) {
        toast.inert = false;
      }
    },
  };
}
