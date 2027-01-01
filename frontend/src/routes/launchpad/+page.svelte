<script context="module">
    // The out-of-scope launches confirmed until the app closes, as
    // confirmScope keys them.
    const launchesConfirmed = new Set();
</script>

<script>
    // Launchpad: a resizable dock with the launchpad file tree, and the
    // workspace with the Launchpad draft and response side by side. State
    // and API calls live in launchpadStore; this page wires confirmations,
    // toasts and the existing launchpad.* catalog actions.
    import { getModalStore, getToastStore } from "@skeletonlabs/skeleton";
    import {
        ArrowDownIcon,
        ArrowDownToLineIcon,
        ArrowLeftIcon,
        ArrowLeftRightIcon,
        ArrowRightIcon,
        ArrowUpIcon,
        ArrowUpToLineIcon,
        BinaryIcon,
        BookCheckIcon,
        BracesIcon,
        CircleStopIcon,
        Columns2Icon,
        CrosshairIcon,
        EyeIcon,
        FolderTreeIcon,
        GitCompareIcon,
        GlobeIcon,
        ListChecksIcon,
        ListOrderedIcon,
        LockIcon,
        PanelLeftIcon,
        PenIcon,
        PenLineIcon,
        PlayIcon,
        PlusIcon,
        RadioIcon,
        RotateCcwIcon,
        RulerIcon,
        SearchIcon,
        ShieldAlertIcon,
        SlidersHorizontalIcon,
        TrashIcon,
    } from "lucide-svelte";
    import { onMount } from "svelte";
    import { get } from "svelte/store";
    import { afterNavigate } from "$app/navigation";
    import { page } from "$app/stores";
    import MarasiMenu from "../../lib/components/MarasiMenu/MarasiMenu.svelte";
    import { useMenuActions } from "../../lib/keybindings/app.js";
    import LaunchpadDock from "../../lib/launchpad/LaunchpadDock.svelte";
    import LaunchpadTree from "../../lib/launchpad/LaunchpadTree.svelte";
    import LaunchpadWorkspace from "../../lib/launchpad/LaunchpadWorkspace.svelte";
    import { compareClick, compareEscape } from "../../lib/launchpad/compare.js";
    import { entryMenuFor } from "../../lib/launchpad/entryMenu.js";
    import { HOSTS_UNSUPPORTED_HINT, toggleHostGrouping, toggleStatusGrouping } from "../../lib/launchpad/groupMenu.js";
    import { layoutAreas } from "../../stores/workspaceLayoutStore.js";
    import { pairMenu } from "../../lib/pairEditorMenu.js";
    import { pairURL } from "../../lib/ledger/rowMenu.js";
    import { canOpenRowMessages, messagesModal } from "../../lib/messages/open.js";
    import { addPairToDrawing } from "../../lib/tools/addToDrawing.js";
    import { sendPairToChef } from "../../lib/tools/cyberchef/sendAction.js";
    import { chefShown } from "../../lib/platform.js";
    import { drawings, recipes } from "../../lib/tools/documents.js";
    import { paneToggleMenu } from "../../lib/paneToggleMenu.js";
    import { launchpadMenuFor } from "../../lib/launchpad/launchpadMenu.js";
    import { lastEntry } from "../../lib/launchpad/jumpTarget.js";
    import RowMenu from "../../lib/ledger/RowMenu.svelte";
    import { menuAction } from "../../lib/ledger/rowMenu.js";
    import { listenerActive } from "../../stores";
    import { findingStore } from "../../stores/findingStore";
    import { testCaseStore } from "../../stores/testCaseStore";
    import { extensionActions } from "../../stores/extensionActionsStore.js";
    import { runExtensionAction } from "../../lib/extensions/actions.js";
    import { newRecord } from "../../lib/logbook/recordEditor.js";
    import { linkedText, requestCount, unchangedText } from "../../lib/ledger/counts.js";
    import {
        isDraftDirty,
        launchpadHostsSupported,
        launchpadStore,
        pendingEntryIds,
        pendingLaunchOf,
        selectedEntryIds,
        entryMetadata,
        sendProblemOf,
        launchURLOf,
        viewOf,
    } from "../../stores/launchpadStore";
    import {
        DELETE_LAUNCHPAD_PENDING_HINT,
        pendingLaunchIDs,
        toastLaunchingRefusal,
    } from "../../lib/launchPending.js";
    import { isStreamRequestOpen, STREAM_REQUEST_OPEN_TEXT } from "../../lib/launchpad/streamRequestOpen.js";
    import { connectionRefusal } from "../../lib/launchpad/connections.js";
    import { isSuperseded, serviceErrorMessage } from "../../lib/service/errors.js";
    import { UNTITLED_LAUNCHPAD, entryLabel } from "../../lib/launchpad/format.js";
    import { latestRequest } from "../../lib/latestRequest.js";
    import { copyWithToast, toastError, toastDone, toastWarning } from "../../lib/toasts.js";
    import { askModal, confirmModal, promptModal } from "../../lib/modals.js";
    import { launchWarning, UNCHECKED_LAUNCH } from "../../lib/scopeWarning.js";
    import { scopeStore } from "../../stores/scopeStore.js";
    import { BROWSER_VIEW_COPIED, browserViewRefusal, browserViewURL } from "../../lib/browserView.js";
    import { projectData } from "../../stores/projectData.js";

    const modalStore = getModalStore();
    const toastStore = getToastStore();

    let dock;
    let tree;
    let workspace;
    let searchInput;
    const dockState = layoutAreas.launchpad_dock;

    let mounted = false;
    onMount(async () => {
        const id = $page.url.searchParams.get("id");
        if (id) {
            await projectData.ensureLoaded("launchpad").catch(() => {});
            await openJump(id);
        } else {
            await projectData.ensureLoaded("launchpad");
        }
        mounted = true;
    });
    // The Ledger's toast can also jump while this page is already open.
    afterNavigate(({ to }) => {
        const id = to?.url.searchParams.get("id");
        if (mounted && id) openJump(id);
    });

    // Jump to Launchpad (/launchpad?id=<id>, from the Ledger): open that
    // launchpad on its newest entry, open its rows even after Collapse all,
    // and scroll it into view. An unknown id keeps the current launchpad.
    async function openJump(id) {
        const { found, entryId, needsConfirm } = await launchpadStore.jumpTo(id);
        if (!found) {
            toastWarning(toastStore, "That launchpad no longer exists");
            return;
        }
        if (!entryId) {
            await tree?.showLaunchpad(id);
            return;
        }
        const show = () => tree?.showEntry(id, entryId);
        if (!needsConfirm) return show();
        // The draft stays until confirmed; the launchpad is open meanwhile.
        await tree?.showLaunchpad(id);
        confirm(
            "Discard the draft?",
            "This launchpad's draft has unsaved edits. Loading its newest entry replaces them.",
            () => launchpadStore.selectEntry(id, entryId, { force: true }).then(show),
        );
    }

    // Another client deleted a launchpad holding an unsaved draft: the store
    // keeps the draft (orphanedDrafts) and this offers it back. Restore puts
    // it in a new launchpad of the same name; closing the toast discards it.
    const announced = new Set();
    $: for (const orphan of $launchpadStore.orphanedDrafts) {
        if (announced.has(orphan.launchpadId)) continue;
        announced.add(orphan.launchpadId);
        let restoring = false;
        toastWarning(toastStore, `Another client deleted "${orphan.name}". Restore its unsaved draft?`, {
            sticky: true,
            action: {
                label: "Restore",
                response: () => {
                    restoring = true;
                    launchpadStore
                        .restoreOrphanedDraft(orphan.launchpadId)
                        .then((id) => id && tree?.showLaunchpad(id))
                        .catch((error) => toastError(toastStore, "Error restoring the draft", error));
                },
            },
            callback: ({ status }) => {
                if (status === "closed" && !restoring) launchpadStore.discardOrphanedDraft(orphan.launchpadId);
            },
        });
    }

    function confirm(title, body, onConfirm) {
        modalStore.trigger(
            confirmModal({
                title,
                body,
                response: (ok) => ok && onConfirm(),
            }),
        );
    }

    async function pickEntry(launchpadId, entryId, { reveal = false } = {}) {
        const show = () => reveal && tree?.showEntry(launchpadId, entryId);
        // While comparing, a click on the compared launchpad fills a side.
        const side = compareClick(get(launchpadStore), launchpadId, entryId);
        if (side === "ignore") return;
        if (side) {
            await launchpadStore.setCompareSide(side, entryId);
            await show();
            return;
        }
        const { needsConfirm } = await launchpadStore.selectEntry(launchpadId, entryId);
        if (!needsConfirm) {
            await show();
            return;
        }
        confirm(
            "Discard the draft?",
            "This launchpad's draft has unsaved edits. Loading another entry replaces them.",
            () => launchpadStore.selectEntry(launchpadId, entryId, { force: true }).then(show),
        );
    }

    // A Move from the tree or the entry menu. The draft follows its entry,
    // so a move that would replace the target's dirty draft asks first;
    // Cancel cancels the move. Marasi's refusals (the view was stale) and
    // failures become toasts; the store has reloaded both launchpads.
    async function moveEntries(move, options = {}) {
        try {
            const result = await launchpadStore.moveEntries(move, options);
            if (result.needsConfirm) return confirmMove(move);
            if (result.refused) {
                toastDone(toastStore, result.refused);
            }
            return result;
        } catch (err) {
            console.error("Launchpad move error:", err);
            toastError(toastStore, "Failed to move the entries", err);
            return { moved: null, refused: null };
        }
    }

    // Resolves once the researcher answers, so the caller can show the moved
    // entries; a cancelled move resolves as nothing moved.
    function confirmMove(move) {
        return new Promise((resolve) => {
            modalStore.trigger(
                confirmModal({
                    title: "Discard the draft?",
                    body: "The target launchpad's draft has unsaved edits. The draft moving with its entry replaces them.",
                    response: (ok) =>
                        resolve(ok ? moveEntries(move, { force: true }) : { moved: null, refused: null }),
                }),
            );
        });
    }

    // The entry context menu (RowMenu with entryMenu.js items) for the
    // Entry selection. Its Order items are also the tree's ⌥-arrow actions.
    let entryMenu = { open: false, x: 0, y: 0 };

    function entryMenuInput(
        state,
        launchpadId = state.entrySelection.launchpadId,
        ids = selectedEntryIds(state),
    ) {
        return {
            launchpadId,
            entries: state.entriesByLaunchpad[launchpadId] || [],
            ids,
            launchpads: state.launchpads,
            entriesByLaunchpad: state.entriesByLaunchpad,
            pendingIds: pendingEntryIds(state, launchpadId, ids),
            findings: $findingStore,
            testCases: $testCaseStore,
            extensions: $extensionActions,
            groupEntries: $dockState.groupEntries,
            searching: state.search.trim() !== "",
            chef: $chefShown,
            drawings: $drawings,
            recipes: $recipes,
        };
    }

    // The entry menu for the workspace's editors (pairEditorMenu.js): the
    // open entry alone, the one they show. None while comparing, whose
    // editor shows two entries.
    function workspaceEditorMenu() {
        const state = get(launchpadStore);
        const launchpadId = state.selectedLaunchpadId;
        const selected = selectedEntry();
        if (!launchpadId || !selected || state.compare?.launchpadId === launchpadId) return null;
        const ids = [selected.entry.ID];
        projectData.ensureLoaded("tool-documents").catch(() => {});
        return {
            items: entryMenuFor(entryMenuInput(state, launchpadId, ids)),
            run: (action) => runEntryAction(action, { sourceId: launchpadId, ids }),
            title: `Entry ${selected.number}`,
            detail: `${selected.entry.Method ?? ""} ${pairURL(selected.entry)}`.trim(),
        };
    }

    $: entryMenuData = entryMenu.open ? entryMenuInput($launchpadStore) : null;
    $: entryMenuEntries = entryMenuData ? entryMenuData.entries.filter((e) => entryMenuData.ids.includes(e.ID)) : [];
    $: entryMenuName = $launchpadStore.launchpads.find((l) => l.ID === entryMenuData?.launchpadId)?.Name;

    function openEntryMenu(x, y) {
        if (!selectedEntryIds(get(launchpadStore)).length) return;
        launchpadMenuRequests.start();
        projectData.ensureLoaded("tool-documents").catch(() => {});
        entryMenu = { open: true, x, y };
    }

    // The launchpad context menu (RowMenu with launchpadMenuFor items) for a
    // launchpad row. It acts on that launchpad, which need not be the open
    // one, and leaves the open launchpad, its draft and the Entry selection.
    let rowLaunchpadMenu = { open: false, x: 0, y: 0, launchpadId: null };
    // Only the latest right-click opens its menu: a collapsed launchpad's
    // entries can finish loading after a later right-click has opened one.
    const launchpadMenuRequests = latestRequest();

    function launchpadMenuInput(state, launchpadId) {
        if (!state.launchpads.some((l) => l.ID === launchpadId)) return null;
        return {
            entries: state.entriesByLaunchpad[launchpadId] || [],
            findings: $findingStore,
            testCases: $testCaseStore,
            extensions: $extensionActions,
            pending: Boolean(pendingLaunchOf(state, launchpadId)),
        };
    }

    $: launchpadMenuData = rowLaunchpadMenu.open
        ? launchpadMenuInput($launchpadStore, rowLaunchpadMenu.launchpadId)
        : null;
    $: launchpadMenuName = $launchpadStore.launchpads.find((l) => l.ID === rowLaunchpadMenu.launchpadId)?.Name;

    // A collapsed launchpad's entries load first, so the link states are
    // never unknown.
    async function openLaunchpadMenu(launchpadId, x, y) {
        const latest = launchpadMenuRequests.start();
        entryMenu = { ...entryMenu, open: false };
        if (get(launchpadStore).entriesByLaunchpad[launchpadId] === undefined) {
            try {
                await launchpadStore.loadEntries(launchpadId);
            } catch (err) {
                console.error("Launchpad entries error:", err);
                if (latest()) toastError(toastStore, "Failed to load the entries", err);
                return;
            }
            if (!latest() || get(launchpadStore).entriesByLaunchpad[launchpadId] === undefined) return;
        }
        rowLaunchpadMenu = { open: true, x, y, launchpadId };
    }

    // Runs a launchpad menu item's action on the launchpad it was opened for.
    // The Finding and Test case ones act on all of its entries.
    // Delete goes through this page's deleteLaunchpad, as the tab's does.
    function runLaunchpadAction(action) {
        const { launchpadId } = rowLaunchpadMenu;
        if (action.type === "rename") return renameLaunchpad(launchpadId);
        if (action.type === "delete") return deleteLaunchpad(launchpadId);
        const ids = (get(launchpadStore).entriesByLaunchpad[launchpadId] || []).map((entry) => entry.ID);
        runRecordAction(action, ids);
    }

    // Asks for a new name only; the workspace header edits the description.
    function renameLaunchpad(launchpadId) {
        const launchpad = get(launchpadStore).launchpads.find((l) => l.ID === launchpadId);
        if (!launchpad) return;
        modalStore.trigger(
            promptModal({
                title: "Rename launchpad",
                value: launchpad.Name,
                valueAttr: { type: "text", required: true },
                buttonTextSubmit: "Rename",
                response: async (name) => {
                    if (typeof name !== "string") return;
                    try {
                        await launchpadStore.renameLaunchpad(launchpadId, name);
                    } catch (err) {
                        console.error("Launchpad rename error:", err);
                        toastError(toastStore, "Failed to rename the launchpad", err);
                    }
                },
            }),
        );
    }

    // Saves an entry's name, from the tree's field or the prompt. A Marasi
    // from before entry names could change has only DELETE on the route: 405.
    async function renameEntry(launchpadId, entryId, name) {
        try {
            await launchpadStore.renameEntry(launchpadId, entryId, name);
        } catch (err) {
            console.error("Launchpad entry rename error:", err);
            if (err?.status === 405) return toastError(toastStore, "Marasi needs an update to rename entries");
            toastError(toastStore, "Failed to rename the entry", err);
        }
    }

    // The entry menu's Rename…. The menu also opens from the workspace, where
    // the tree can be out of sight, so it asks in a prompt.
    function promptEntryName(launchpadId, entryId) {
        const entry = get(launchpadStore).entriesByLaunchpad[launchpadId]?.find((e) => e.ID === entryId);
        if (!entry) return;
        modalStore.trigger(
            promptModal({
                title: "Rename entry",
                value: entryLabel(entry),
                valueAttr: { type: "text", placeholder: entry.Path },
                buttonTextSubmit: "Rename",
                response: (name) => typeof name === "string" && renameEntry(launchpadId, entryId, name),
            }),
        );
    }

    // Runs a menu item's action (entryMenu.js) on the Entry selection, or on
    // `on`'s entries ({ sourceId, ids }). A type without a branch here is
    // taken as a move or reorder, so a new type needs its own.
    async function runEntryAction(action, on = null) {
        const state = get(launchpadStore);
        const sourceId = on?.sourceId ?? state.entrySelection.launchpadId;
        const ids = on?.ids ?? selectedEntryIds(state);
        if (!sourceId || !ids.length) return;
        if (action.type === "rename") return promptEntryName(sourceId, action.id);
        if (action.type === "remove") return removeEntries(sourceId, ids);
        if (action.type === "browser-view") return copyBrowserView(action.id);
        if (action.type === "copy-url") return copyEntryURLs(sourceId, ids);
        if (action.type === "messages") return openEntryMessages(sourceId, action.id);
        if (action.type === "add-to-drawing") return addEntryToDrawing(sourceId, action.id, action.target);
        if (action.type === "send-to-chef") return sendEntryToChef(action.id, action.target);
        if (runRecordAction(action, ids)) return;
        const targetId = action.type === "move" ? action.targetId : sourceId;
        const before = action.type === "move" ? null : action.before;
        const { moved } = await moveEntries({ sourceId, targetId, ids, before });
        if (moved?.length) await tree?.showEntry(targetId, moved[0]);
    }

    // The entry's stream messages, or its WebSocket connection, in the
    // Messages modal, as the Ledger's Open messages opens them.
    async function openEntryMessages(launchpadId, id) {
        if (get(modalStore)[0]) return;
        const entry = get(launchpadStore).entriesByLaunchpad[launchpadId]?.find((e) => e.ID === id);
        if (entry?.Streamed) {
            return modalStore.trigger({ ...messagesModal(id, { streamed: true }), toggleAction: "launchpad.open-messages" });
        }
        try {
            const details = await launchpadStore.ensureDetails(id);
            if (!details) return toastError(toastStore, "Failed to read the request", new Error("not found"));
            modalStore.trigger({ ...messagesModal(id, { details }), toggleAction: "launchpad.open-messages" });
        } catch (err) {
            console.error("Launchpad open messages error:", err);
            toastError(toastStore, "Failed to read the request", err);
        }
    }

    function openSelectedEntryMessages() {
        const state = get(launchpadStore);
        const launchpadId = state.selectedLaunchpadId;
        const selected = selectedEntry();
        if (!launchpadId || !selected) return;
        const entry = selected.entry;
        if (!canOpenRowMessages(entry)) return;
        openEntryMessages(launchpadId, entry.ID);
    }

    function revertOpenDraft() {
        const state = get(launchpadStore);
        const id = state.selectedLaunchpadId;
        if (!id || state.compare?.launchpadId === id || !isDraftDirty(state, id)) return;
        launchpadStore.revertDraft(id);
    }

    function addEntryToDrawing(launchpadId, id, drawing) {
        const entry = get(launchpadStore).entriesByLaunchpad[launchpadId]?.find((e) => e.ID === id);
        addPairToDrawing(toastStore, entry, drawing);
    }

    // The entry's request as Insert puts a pair's into CyberChef, with its
    // source: always the captured one, as the request pane holds the draft.
    async function sendEntryToChef(id, recipe) {
        try {
            const details = await launchpadStore.ensureDetails(id);
            sendPairToChef(id, details?.Request?.Raw, toastStore, recipe);
        } catch (err) {
            console.error("Launchpad send to CyberChef error:", err);
            toastError(toastStore, "Failed to read the request", err);
        }
    }

    // Removing the entry a dirty draft came from would replace the draft,
    // so it asks first; Cancel removes nothing.
    async function removeEntries(launchpadId, ids, options = {}) {
        const name = get(launchpadStore).launchpads.find((l) => l.ID === launchpadId)?.Name || UNTITLED_LAUNCHPAD;
        try {
            const { removed: count, needsConfirm } = await launchpadStore.removeEntries(launchpadId, ids, options);
            if (needsConfirm) {
                confirm(
                    "Discard the draft?",
                    "This launchpad's draft has unsaved edits. Removing the entry it came from replaces them.",
                    () => removeEntries(launchpadId, ids, { force: true }),
                );
                return;
            }
            toastDone(toastStore, `Removed ${count === 1 ? "1 entry" : `${count} entries`} from "${name}"`);
        } catch (err) {
            if (toastLaunchingRefusal(toastStore, err, "removed", "entry")) return;
            console.error("Launchpad remove error:", err);
            toastError(toastStore, "Failed to remove the entries", err);
        }
    }

    // The link and unlink items' action types: which way, the record's noun
    // for the toasts and its kind for Marasi.
    const LINK_ACTIONS = {
        "link-finding": { link: true, noun: "finding", kind: "finding" },
        "unlink-finding": { link: false, noun: "finding", kind: "finding" },
        "link-test-case": { link: true, noun: "test case", kind: "test_case" },
        "unlink-test-case": { link: false, noun: "test case", kind: "test_case" },
    };

    // The Finding, Test case and extension items over entries `ids`, whose
    // pairs they act on. False for any other action.
    function runRecordAction(action, ids) {
        if (action.type === "new-finding") newRecord(modalStore, "finding", { requestIds: ids });
        else if (action.type === "new-test-case") newRecord(modalStore, "testCase", { requestIds: ids });
        else if (LINK_ACTIONS[action.type]) changeLinks(ids, LINK_ACTIONS[action.type], action);
        else if (action.type === "extension") runExtensionAction(action, { ids }, { toastStore, modalStore });
        else return false;
        return true;
    }

    // Links or unlinks the entries' pairs and a finding or test case, with
    // the Ledger's toasts; the store's mapping rereads that kind's list.
    // `how` is a LINK_ACTIONS value.
    async function changeLinks(ids, how, { id, title }) {
        const { link, noun, kind } = how;
        let count;
        try {
            count = link
                ? await launchpadStore.linkEntriesToRecord(ids, kind, id)
                : await launchpadStore.unlinkEntriesFromRecord(ids, kind, id);
        } catch (err) {
            console.error("Launchpad link error:", err);
            toastError(toastStore, `Failed to ${link ? "link" : "unlink"} ${requestCount(ids.length)}`, err, {
                action: { label: "Retry", response: () => changeLinks(ids, how, { id, title }) },
            });
            return;
        }
        const change = { type: link ? "link" : "unlink", noun, name: title };
        const message = count ? linkedText(change, count) : unchangedText(change, ids.length, "request");
        toastDone(toastStore, message);
    }

    // ⌘⇧↑ ⌘⇧↓ ⌘↑ ⌘↓, ⌘⇧F and ⌘⇧T in the tree: the menu's Order or New
    // item, run as choosing it would; when the menu greys it, its reason
    // instead.
    function runEntryShortcut(actionId) {
        entryMenu = { ...entryMenu, open: false };
        const input = entryMenuInput(get(launchpadStore));
        if (!input.ids.length) return;
        const item = menuAction(entryMenuFor(input), actionId);
        if (!item) return;
        if (item.disabled) {
            toastDone(toastStore, item.hint);
            return;
        }
        runEntryAction(item.action);
    }

    // ⌘J selects the open launchpad's last entry through the usual
    // draft guard. While that launchpad is compared, it only scrolls, so A
    // and B stay as picked.
    async function jumpToEnd() {
        const state = get(launchpadStore);
        const last = lastEntry(state);
        if (!last) return;
        if (state.compare?.launchpadId !== last.launchpadId) await pickEntry(last.launchpadId, last.entryId);
        await tree?.showEntry(last.launchpadId, last.entryId);
    }

    // Esc cancels a chip re-pick, then closes compare. Editors, inputs and
    // open modals keep their own Esc (vim mode uses it).
    function onKeydown(event) {
        if (event.key !== "Escape" || event.defaultPrevented || $modalStore.length) return;
        if (event.target?.closest?.("input, textarea, select, .cm-editor")) return;
        const action = compareEscape(get(launchpadStore));
        if (!action) return;
        event.preventDefault();
        if (action === "stop-picking") launchpadStore.pickCompareSide(null);
        else launchpadStore.closeCompare();
    }

    // Deletes launchpad `id` after confirming, from the tab, ⌘K (both the
    // open one) or the launchpad menu (any). Deleting one that isn't open
    // leaves the open launchpad, its draft and the Entry selection.
    function deleteLaunchpad(id) {
        const state = get(launchpadStore);
        const launchpad = state.launchpads.find((l) => l.ID === id);
        if (!launchpad) return;
        // Marasi refuses while a launch from it is pending (marasi docs/adr/2026-10-18-a-pending-launchs-pair-stays-in-its-launchpad.md).
        if (pendingLaunchOf(state, launchpad.ID)) return warnDeleteLaunching();
        confirm(
            `Delete ${launchpad.Name || UNTITLED_LAUNCHPAD}?`,
            isDraftDirty(state, launchpad.ID) ? "Its unsaved draft will be discarded." : undefined,
            () =>
                launchpadStore.deleteLaunchpad(launchpad.ID).catch((err) => {
                    if (pendingLaunchIDs(err)) return warnDeleteLaunching();
                    console.error("Deleting the launchpad failed:", err);
                    toastError(toastStore, "Failed to delete the launchpad", err);
                }),
        );
    }

    const deleteOpenLaunchpad = () => deleteLaunchpad(get(launchpadStore).selectedLaunchpadId);

    const warnDeleteLaunching = () => toastWarning(toastStore, DELETE_LAUNCHPAD_PENDING_HINT);

    // A raw launch dials its target itself, so it needs no proxy listener.
    $: listenerOff = !$listenerActive && viewOf($launchpadStore, $launchpadStore.selectedLaunchpadId) === "http";

    // Asks before a launch that leaves the scope; Marasi sends it either way.
    // A yes holds for that URL while the same rule decides, so launching a
    // request again and again asks once. Resolves to whether to launch.
    async function confirmScope(state, id) {
        const url = launchURLOf(state, id);
        if (!url) return true;
        let warning;
        let asked;
        try {
            const check = await scopeStore.check(url);
            warning = launchWarning(check);
            asked = JSON.stringify([state.projectStateVersion, check.testedUrl, check.rule?.id ?? null]);
        } catch (err) {
            if (isSuperseded(err)) return false;
            console.error("Scope check error:", err);
            warning = UNCHECKED_LAUNCH;
        }
        // The project may have changed meanwhile, and its draft with it.
        const current = () => get(launchpadStore).projectStateVersion === state.projectStateVersion;
        if (!current()) return false;
        if (!warning || launchesConfirmed.has(asked)) return true;
        if (!(await askModal(modalStore, { ...warning, buttonTextConfirm: "Launch anyway" })) || !current()) return false;
        if (asked) launchesConfirmed.add(asked);
        return true;
    }

    // Whether a launch is being checked or asked about, so a second press
    // doesn't ask or launch twice.
    let confirming = false;

    async function launch() {
        if (confirming) return;
        const state = get(launchpadStore);
        const id = state.selectedLaunchpadId;
        // While a launch is pending, the Launch button is Cancel.
        if (!id || pendingLaunchOf(state, id)) return;
        if (listenerOff) {
            toastWarning(toastStore, "Listener is offline");
            return;
        }
        const problem = sendProblemOf(state, id);
        if (problem) {
            toastDone(toastStore, problem.text);
            return;
        }
        workspace?.cancelPrettify();
        confirming = true;
        try {
            if (!(await confirmScope(state, id))) return;
        } finally {
            confirming = false;
        }
        try {
            // The launched entry arrives through the layout's request event
            // and the store selects it; the launch's end event ends it.
            await launchpadStore.launch(id);
            toastDone(toastStore, "Request launched");
        } catch (err) {
            if (isStreamRequestOpen(err)) {
                toastDone(toastStore, STREAM_REQUEST_OPEN_TEXT);
                return;
            }
            const refused = connectionRefusal(err);
            if (refused) {
                toastDone(toastStore, refused);
                return;
            }
            console.error("Launchpad error:", err);
            toastError(toastStore, "Failed to launch the request", err);
        }
    }

    // Launch connections, for the target's controls and the sidebar's list.
    const connectionAction = (failed, run) => async (id) => {
        try {
            await run(id);
        } catch (err) {
            if (isSuperseded(err)) return;
            console.error("Launch connection error:", err);
            toastError(toastStore, failed, serviceErrorMessage(err, ""));
        }
    };
    const connectionActions = {
        connect: connectionAction("Failed to connect", launchpadStore.connect),
        reconnect: connectionAction("Failed to reconnect", launchpadStore.reconnect),
        disconnect: connectionAction("Failed to disconnect", launchpadStore.disconnect),
    };

    // A launch that finished before the cancel reached it comes back in its
    // final state from the service, so only real failures show a toast.
    async function cancelLaunch() {
        const id = get(launchpadStore).selectedLaunchpadId;
        if (!id) return;
        try {
            await launchpadStore.cancelLaunch(id);
        } catch (err) {
            console.error("Launchpad cancel error:", err);
            toastError(toastStore, "Failed to cancel the launch", err);
        }
    }

    async function stepLaunchpad(direction) {
        const { launchpads, selectedLaunchpadId } = get(launchpadStore);
        const index = launchpads.findIndex((l) => l.ID === selectedLaunchpadId);
        const next = launchpads[index + direction];
        if (!next) return;
        await launchpadStore.selectLaunchpad(next.ID);
        await tree?.showEntry(next.ID, get(launchpadStore).selectedEntryByLaunchpad[next.ID] ?? null);
    }

    function stepEntry(direction) {
        const state = get(launchpadStore);
        const id = state.selectedLaunchpadId;
        const entries = state.entriesByLaunchpad[id] || [];
        // While comparing, stepping moves B (pickEntry routes the click).
        const from =
            state.compare?.launchpadId === id && state.compare.rightId
                ? state.compare.rightId
                : state.selectedEntryByLaunchpad[id];
        const index = entries.findIndex((e) => e.ID === from);
        const next = entries[index + direction];
        if (next) pickEntry(id, next.ID, { reveal: true });
    }

    function selectedEntry() {
        const state = get(launchpadStore);
        const id = state.selectedLaunchpadId;
        const entries = state.entriesByLaunchpad[id] || [];
        const index = entries.findIndex((e) => e.ID === state.selectedEntryByLaunchpad[id]);
        return index < 0 ? null : { entry: entries[index], number: index + 1 };
    }

    // The entries' URLs, one per line, in entry order.
    function copyEntryURLs(launchpadId, ids) {
        const entries = (get(launchpadStore).entriesByLaunchpad[launchpadId] || []).filter((e) => ids.includes(e.ID));
        if (!entries.length) return;
        copyWithToast(
            toastStore,
            entries.map(pairURL).join("\n"),
            entries.length === 1 ? "Copied URL" : `Copied ${entries.length} URLs`,
            "Failed to copy URLs",
        );
    }

    function copyBrowserView(entryId) {
        copyWithToast(toastStore, browserViewURL(entryId), BROWSER_VIEW_COPIED, "Failed to copy the browser view URL");
    }

    // The open entry's browser view URL; when it has none, the reason.
    function copyOpenBrowserView() {
        const selected = selectedEntry();
        if (!selected) return;
        const refused = browserViewRefusal(selected.entry);
        if (refused) {
            toastDone(toastStore, refused);
            return;
        }
        copyBrowserView(selected.entry.ID);
    }

    function toggleMetadata() {
        const selected = selectedEntry();
        if (!selected) return;
        entryMetadata(selected.entry.ID)
            .then((content) => {
                if (!$modalStore[0]) {
                    modalStore.trigger({
                        type: "component",
                        component: "Metadata",
                        toggleAction: "launchpad.view-metadata",
                        title: `Entry ${selected.number} Metadata`,
                        content,
                        requestID: selected.entry.ID,
                    });
                } else if ($modalStore[0].component === "Metadata") {
                    modalStore.close();
                }
            })
            .catch((err) => {
                console.error("Launchpad metadata error:", err);
                toastError(toastStore, "Failed to read the metadata", err);
            });
    }

    // The sidebar opens first so the tree's search box and new-launchpad
    // field are on screen when they take focus.
    async function createLaunchpad() {
        await dock?.expand();
        tree?.startCreate();
    }

    // Swapping needs both sides picked.
    function swapCompare() {
        const { compare } = get(launchpadStore);
        if (compare?.leftId && compare.rightId) launchpadStore.swapCompare();
    }

    // ⌘A in the tree: the focused launchpad is the entry selection's, else
    // the open one.
    function selectAllEntries() {
        const { entrySelection, selectedLaunchpadId } = get(launchpadStore);
        const id = entrySelection.launchpadId ?? selectedLaunchpadId;
        if (id) launchpadStore.selectAllEntries(id);
    }

    // Catalog actions keep their pre-redesign IDs (docs/adr/2026-10-10-keybinding-profiles-override-factory-defaults.md):
    // toggle-settings renames, *-tab steps launchpads.
    const launchpadMenu = [
        { actionId: "launchpad.focus-search", icon: SearchIcon, handler: () => dock?.expand(true) },
        { actionId: "launchpad.create", icon: PlusIcon, handler: createLaunchpad },
        {
            actionId: "launchpad.toggle-settings",
            icon: PenLineIcon,
            handler: () => workspace?.toggleEdit(),
        },
        { actionId: "launchpad.toggle-sidebar", icon: PanelLeftIcon, handler: () => dock?.toggle() },
        {
            actionId: "launchpad.toggle-group-by-host",
            icon: GlobeIcon,
            handler: () => {
                if (!launchpadHostsSupported(get(launchpadStore))) {
                    toastDone(toastStore, HOSTS_UNSUPPORTED_HINT);
                    return;
                }
                dockState.set({ groupLaunchpads: toggleHostGrouping(get(dockState).groupLaunchpads) });
            },
        },
        {
            actionId: "launchpad.toggle-group-by-status",
            icon: FolderTreeIcon,
            handler: () => dockState.set({ groupEntries: toggleStatusGrouping(get(dockState).groupEntries) }),
        },
        {
            actionId: "launchpad.group-entries-none",
            icon: ListOrderedIcon,
            handler: () => dockState.set({ groupEntries: "none" }),
        },
        {
            actionId: "launchpad.group-entries-url",
            icon: FolderTreeIcon,
            handler: () => dockState.set({ groupEntries: "url" }),
        },
        {
            actionId: "launchpad.group-entries-length",
            icon: RulerIcon,
            handler: () => dockState.set({ groupEntries: "length" }),
        },
        { actionId: "launchpad.jump-to-latest", icon: ArrowDownToLineIcon, handler: jumpToEnd },
        { actionId: "launchpad.toggle-compare", icon: GitCompareIcon, handler: () => workspace?.toggleCompare() },
        {
            actionId: "launchpad.toggle-compare-view",
            icon: Columns2Icon,
            handler: () => workspace?.toggleCompareView(),
        },
        { actionId: "launchpad.swap-compare", icon: ArrowLeftRightIcon, handler: swapCompare },
        { actionId: "launchpad.tree.select-all-entries", icon: ListChecksIcon, handler: selectAllEntries },
        { actionId: "launchpad.tree.move-entries-up", icon: ArrowUpIcon, handler: () => runEntryShortcut("launchpad.tree.move-entries-up") },
        { actionId: "launchpad.tree.move-entries-down", icon: ArrowDownIcon, handler: () => runEntryShortcut("launchpad.tree.move-entries-down") },
        { actionId: "launchpad.tree.move-entries-top", icon: ArrowUpToLineIcon, handler: () => runEntryShortcut("launchpad.tree.move-entries-top") },
        { actionId: "launchpad.tree.move-entries-bottom", icon: ArrowDownToLineIcon, handler: () => runEntryShortcut("launchpad.tree.move-entries-bottom") },
        { actionId: "launchpad.tree.create-finding", icon: ShieldAlertIcon, handler: () => runEntryShortcut("launchpad.tree.create-finding") },
        { actionId: "launchpad.tree.create-test-case", icon: BookCheckIcon, handler: () => runEntryShortcut("launchpad.tree.create-test-case") },
        { actionId: "launchpad.next-tab", icon: ArrowRightIcon, handler: () => stepLaunchpad(1) },
        { actionId: "launchpad.previous-tab", icon: ArrowLeftIcon, handler: () => stepLaunchpad(-1) },
        { actionId: "launchpad.next-entry", icon: ArrowDownIcon, handler: () => stepEntry(1) },
        { actionId: "launchpad.previous-entry", icon: ArrowUpIcon, handler: () => stepEntry(-1) },
        { actionId: "launchpad.delete-tab", icon: TrashIcon, handler: deleteOpenLaunchpad },
        {
            actionId: "launchpad.edit-request",
            icon: PenIcon,
            // In Hex, the hex editor comes first and the text's is hidden.
            handler: () => document.querySelector(".lp-editor .cm-content")?.focus(),
        },
        {
            actionId: "launchpad.toggle-tls",
            icon: LockIcon,
            handler: () => {
                const state = get(launchpadStore);
                const id = state.selectedLaunchpadId;
                if (id) launchpadStore.setUseHttps(id, !(state.draftsByLaunchpad[id]?.useHttps ?? true));
            },
        },
        {
            actionId: "launchpad.toggle-advanced",
            icon: SlidersHorizontalIcon,
            handler: () => workspace?.toggleAdvanced(),
        },
        { actionId: "launchpad.focus-target", icon: CrosshairIcon, handler: () => workspace?.focusTarget() },
        { actionId: "launchpad.toggle-raw", icon: BinaryIcon, handler: () => workspace?.toggleRaw() },
        { actionId: "launchpad.launch", icon: PlayIcon, handler: launch },
        { actionId: "launchpad.cancel-launch", icon: CircleStopIcon, handler: cancelLaunch },
        { actionId: "launchpad.revert-draft", icon: RotateCcwIcon, handler: revertOpenDraft },
        {
            actionId: "launchpad.view-notes",
            icon: PenIcon,
            handler: () => workspace?.toggleNote(),
        },
        {
            actionId: "launchpad.view-metadata",
            icon: BracesIcon,
            handler: toggleMetadata,
        },
        { actionId: "launchpad.toggle-render", icon: EyeIcon, handler: () => workspace?.toggleRender() },
        ...paneToggleMenu("launchpad", {
            onPrettify: () => workspace?.togglePrettify(),
            onWrap: () => workspace?.toggleWrap(),
            prettifyOffered: () => Boolean(workspace?.prettifyOffered()),
        }),
        { actionId: "launchpad.open-messages", icon: RadioIcon, handler: openSelectedEntryMessages },
        { actionId: "launchpad.copy-browser-view-url", icon: GlobeIcon, handler: copyOpenBrowserView },
    ];
    useMenuActions(launchpadMenu);
</script>

<svelte:window on:keydown={onKeydown} />
<MarasiMenu paletteTier="page" pageName="Launchpad" pageEntries={launchpadMenu} />

<div class="relative flex h-full min-h-0">
    <LaunchpadDock bind:this={dock} store={launchpadStore} {searchInput}>
        <LaunchpadTree
            bind:this={tree}
            store={launchpadStore}
            {pickEntry}
            {moveEntries}
            {renameEntry}
            {openEntryMenu}
            {openLaunchpadMenu}
            menuLaunchpadId={rowLaunchpadMenu.open ? rowLaunchpadMenu.launchpadId : null}
            bind:searchInput
            {connectionActions}
        />
    </LaunchpadDock>
    <div class="min-w-0 flex-1" use:pairMenu={workspaceEditorMenu}>
        <LaunchpadWorkspace
            bind:this={workspace}
            store={launchpadStore}
            onEditorFocus={() => dock?.onEditorFocus()}
            pullDock={dock?.pullHandoff}
            onLaunch={launch}
            onCancel={cancelLaunch}
            onDelete={deleteOpenLaunchpad}
            onBrowserView={copyOpenBrowserView}
            onRefused={(reason) => toastDone(toastStore, reason)}
            launchDisabled={listenerOff}
            {connectionActions}
        />
    </div>
</div>

<RowMenu
    bind:open={entryMenu.open}
    x={entryMenu.x}
    y={entryMenu.y}
    pairs={entryMenuEntries}
    items={entryMenuData ? entryMenuFor(entryMenuData) : []}
    context={{ numberOf: (entry) => entryMenuData.entries.indexOf(entry) + 1 }}
    noun={["entry", "entries"]}
    scope={entryMenuName ? `in ${entryMenuName}` : null}
    on:action={(e) => runEntryAction(e.detail)}
    on:close={(e) => e.detail.refocus && tree?.focus()}
/>

<RowMenu
    bind:open={rowLaunchpadMenu.open}
    x={rowLaunchpadMenu.x}
    y={rowLaunchpadMenu.y}
    pairs={launchpadMenuData?.entries ?? []}
    items={launchpadMenuData ? launchpadMenuFor(launchpadMenuData) : []}
    context={{ numberOf: (entry) => launchpadMenuData.entries.indexOf(entry) + 1 }}
    noun={["entry", "entries"]}
    scope={launchpadMenuData ? `in ${launchpadMenuName || UNTITLED_LAUNCHPAD}` : null}
    on:action={(e) => runLaunchpadAction(e.detail)}
    on:close={(e) => e.detail.refocus && tree?.focus()}
/>
