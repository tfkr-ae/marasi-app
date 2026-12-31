import { test } from "node:test";
import assert from "node:assert/strict";
import { activateTool, activeToolMenu, CLOSED_MENUS, fitTools, nextMenuIndex, syncMenus, titleBarWidth, toggleOverflow } from "./dockHeader.js";

// Measured in the app: the Launchpad title bar (4 tools, +) at 320px.
const launchpad = (titleWidth, rem, icon = rem * 1.75) => ({ barWidth: 319, titleWidth, rem, icon, tools: 4, compact: 1 });

test("the title bar's width adds up as DockHeader draws it", () => {
  // At Default, 4 tools, +, rule and collapse beside a 95px title filled
  // the 319px bar but for its 1px spacer.
  assert.equal(titleBarWidth({ titleWidth: 95, rem: 16, icon: 28, shown: 4, menu: false, compact: 1 }), 318);
});

test("every tool stays in the title bar when they all fit", () => {
  assert.equal(fitTools(launchpad(95, 16)), 4);
  assert.equal(fitTools({ ...launchpad(80, 16), tools: 0 }), 0);
});

test("a larger text size moves the tools that don't fit into the ⋯ menu", () => {
  assert.equal(fitTools(launchpad(106, 18)), 1);
  assert.equal(fitTools(launchpad(116, 20)), 1);
  assert.equal(fitTools({ ...launchpad(116, 20), barWidth: 360 }), 2);
  assert.equal(fitTools({ ...launchpad(116, 20), barWidth: 400 }), 4);
});

test("mobile's larger buttons move tools into the menu at Default", () => {
  // html.mobile draws the title bar's buttons 2.25rem (36px) wide.
  assert.equal(fitTools(launchpad(95, 16, 36)), 1);
});

test("a dock too narrow for any tool keeps none in the title bar", () => {
  assert.equal(fitTools({ ...launchpad(95, 16), barWidth: 150 }), 0);
});

const groupTool = { label: "Group", pressed: false, menu: { ariaLabel: "Group", sections: [] } };
const toggleTool = { label: "Auto-hide", pressed: true };
const actionTool = { label: "Expand all" };

test("a menu tool toggles its popover from the bar and opens it from the ⋯ overflow menu", () => {
  const opened = activateTool(CLOSED_MENUS, groupTool);
  assert.deepEqual(opened, { state: { overflowOpen: false, toolMenu: "Group" }, runClick: false });
  assert.equal(activeToolMenu(opened.state, [groupTool, actionTool]), groupTool);

  const toggledOff = activateTool(opened.state, groupTool);
  assert.deepEqual(toggledOff, { state: CLOSED_MENUS, runClick: false });

  // From the overflow menu: closes ⋯ and opens the tool's popover.
  const overflow = toggleOverflow(CLOSED_MENUS);
  assert.deepEqual(overflow, { overflowOpen: true, toolMenu: null });
  const fromMenu = activateTool(overflow, groupTool, { fromOverflow: true });
  assert.deepEqual(fromMenu, { state: { overflowOpen: false, toolMenu: "Group" }, runClick: false });

  // Opening ⋯ while a tool popover is open switches cleanly to ⋯.
  assert.deepEqual(toggleOverflow(fromMenu.state), { overflowOpen: true, toolMenu: null });
});

test("plain tools in the ⋯ menu close it while toggle tools keep it open", () => {
  const overflow = toggleOverflow(CLOSED_MENUS);
  assert.deepEqual(activateTool(overflow, toggleTool, { fromOverflow: true }), {
    state: { overflowOpen: true, toolMenu: null },
    runClick: true,
  });
  assert.deepEqual(activateTool(overflow, actionTool, { fromOverflow: true }), {
    state: CLOSED_MENUS,
    runClick: true,
  });
});

test("syncMenus keeps an open tool popover when it moves between the bar and ⋯, and closes removed menus", () => {
  const open = { overflowOpen: false, toolMenu: "Group" };
  assert.deepEqual(syncMenus(open, { barTools: [], menuTools: [groupTool] }), open);
  assert.deepEqual(syncMenus(open, { barTools: [actionTool], menuTools: [] }), CLOSED_MENUS);
  assert.deepEqual(syncMenus({ overflowOpen: true, toolMenu: null }, { barTools: [groupTool], menuTools: [] }), CLOSED_MENUS);
});

test("nextMenuIndex steps across enabled menu items with ArrowDown, ArrowUp, Home and End", () => {
  assert.equal(nextMenuIndex(0, 0, "ArrowDown"), -1);
  assert.equal(nextMenuIndex(4, 1, "Enter"), -1);
  assert.equal(nextMenuIndex(4, -1, "ArrowDown"), 0);
  assert.equal(nextMenuIndex(4, 2, "ArrowDown"), 3);
  assert.equal(nextMenuIndex(4, 3, "ArrowDown"), 0);
  assert.equal(nextMenuIndex(4, -1, "ArrowUp"), 3);
  assert.equal(nextMenuIndex(4, 0, "ArrowUp"), 3);
  assert.equal(nextMenuIndex(4, 2, "ArrowUp"), 1);
  assert.equal(nextMenuIndex(4, 2, "Home"), 0);
  assert.equal(nextMenuIndex(4, 0, "End"), 3);
});
