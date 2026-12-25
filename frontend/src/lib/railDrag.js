// Pure desktop app rail pointer drag-and-drop state controller.
// Keeps threshold gating, drop-slot tracking, click suppression, and
// Escape/cancel handling testable without DOM globals.
import {
  dropSlotFromMidpoints,
  reorderRailOrder,
  targetIndexFromDropSlot,
} from "./railOrder.js";

const RAIL_DRAG_THRESHOLD_PX = 6;

/** Only desktop primary non-touch pointer interactions may start a rail drag. */
function canStartRailDrag({
  mobile = false,
  button = 0,
  pointerType = "mouse",
} = {}) {
  return !mobile && button === 0 && pointerType !== "touch";
}

export function createRailDragController() {
  let session = null;
  let suppressClick = false;
  let cancelledPointerId = null;

  function publicState() {
    if (!session) return null;
    return {
      fromIndex: session.fromIndex,
      dropSlot: session.dropSlot,
      active: session.active,
    };
  }

  function pointerDown({
    fromIndex,
    pointerId,
    clientX,
    clientY,
    button = 0,
    pointerType = "mouse",
    mobile = false,
  }) {
    suppressClick = false;
    cancelledPointerId = null;
    if (!canStartRailDrag({ mobile, button, pointerType })) {
      return { started: false, state: null };
    }
    session = {
      fromIndex,
      pointerId,
      startX: clientX,
      startY: clientY,
      dropSlot: fromIndex,
      active: false,
    };
    return { started: true, state: publicState() };
  }

  function pointerMove({ pointerId, clientX, clientY, midpoints = [] }) {
    if (!session || pointerId !== session.pointerId) {
      return { changed: false, state: publicState() };
    }
    let activated = false;
    if (!session.active) {
      const distance = Math.hypot(
        clientX - session.startX,
        clientY - session.startY,
      );
      if (distance < RAIL_DRAG_THRESHOLD_PX) {
        return { changed: false, state: publicState() };
      }
      session.active = true;
      activated = true;
    }
    const nextDropSlot = dropSlotFromMidpoints(midpoints, clientY);
    const changed = activated || nextDropSlot !== session.dropSlot;
    session.dropSlot = nextDropSlot;
    return { changed, state: publicState() };
  }

  function pointerUp({ pointerId, fullOrder }) {
    if (
      !session &&
      cancelledPointerId !== null &&
      pointerId === cancelledPointerId
    ) {
      cancelledPointerId = null;
      suppressClick = true;
      return { wasActive: false, nextOrder: null, suppressClick: true };
    }
    if (!session || pointerId !== session.pointerId) {
      return { wasActive: false, nextOrder: null, suppressClick: false };
    }
    const { active, fromIndex, dropSlot } = session;
    session = null;
    if (!active) {
      return { wasActive: false, nextOrder: null, suppressClick: false };
    }
    suppressClick = true;
    let nextOrder = null;
    if (
      Array.isArray(fullOrder) &&
      fromIndex >= 0 &&
      fromIndex < fullOrder.length &&
      dropSlot >= 0 &&
      dropSlot <= fullOrder.length
    ) {
      const targetIndex = targetIndexFromDropSlot(fromIndex, dropSlot);
      if (targetIndex !== null) {
        nextOrder = reorderRailOrder(fullOrder, fromIndex, targetIndex);
      }
    }
    return { wasActive: true, nextOrder, suppressClick: true };
  }

  function cancel({ pointerId } = {}) {
    if (!session) {
      return { cancelled: false, wasActive: false, suppressClick: false };
    }
    if (pointerId !== undefined && pointerId !== session.pointerId) {
      return { cancelled: false, wasActive: false, suppressClick: false };
    }
    const wasActive = session.active;
    const activePointerId = session.pointerId;
    session = null;
    if (wasActive) {
      suppressClick = true;
      cancelledPointerId = pointerId === undefined ? activePointerId : null;
    }
    return { cancelled: true, wasActive, suppressClick: wasActive };
  }

  function consumeSuppressedClick() {
    if (!suppressClick) return false;
    suppressClick = false;
    cancelledPointerId = null;
    return true;
  }

  function clearSuppressedClick() {
    suppressClick = false;
    cancelledPointerId = null;
  }

  return {
    state: publicState,
    pointerDown,
    pointerMove,
    pointerUp,
    cancel,
    consumeSuppressedClick,
    clearSuppressedClick,
  };
}
