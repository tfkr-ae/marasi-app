<script>
	// The Logbook page, in the Ledger's frame: the dock holds the outline
	// and the create and status controls, the toolbar filters, and the
	// workspace shows the summary, or a record in its place. Back and Esc
	// return through the linked records followed (the store's trail), then
	// to the list, Next and ⌘] (logbook.next-record) and ⌘[
	// (logbook.previous-record) move through it, and ⌘⇧] / ⌘⇧[ step through
	// the open record's linked requests, ⌘N toggling a request's note.
	// A record opens on its first missing item (or the one asked for),
	// filled in place; moving away from one with input asks first. Edit
	// opens the modal.
	import { onMount } from "svelte";
	import { getModalStore, getToastStore, modeCurrent } from "@skeletonlabs/skeleton";
	import { projectData } from "../../stores/projectData.js";
	import { layoutAreas } from "../../stores/workspaceLayoutStore.js";
	import { ArrowLeft, ArrowRight, BookCheck, ChevronDown, ChevronUp, Eye, Link2, Maximize2, PanelLeft, Pencil, Search, ShieldAlert, SquareArrowRightIcon, StickyNote, Trash2 } from "lucide-svelte";
	import Dock from "../../lib/dock/Dock.svelte";
	import { LEDGER_DOCK } from "../../lib/dock/dock.js";
	import { primaryVariant, tertiaryVariant } from "../../lib/launchpad/format.js";
	import LogbookOutline from "../../lib/logbook/LogbookOutline.svelte";
	import LogbookRecord from "../../lib/logbook/LogbookRecord.svelte";
	import RecordMenu from "../../lib/logbook/RecordMenu.svelte";
	import { actionsOn, RECORD_ON } from "../../lib/extensions/actionItems.js";
	import { extensionActions } from "../../stores/extensionActionsStore.js";
	import LogbookSummary from "../../lib/logbook/LogbookSummary.svelte";
	import LogbookToolbar from "../../lib/logbook/LogbookToolbar.svelte";
	import { logbookStore, nextOf, openRecordOf } from "../../stores/logbookStore";
	import { editRecord, newRecord, showMovedSession } from "../../lib/logbook/recordEditor.js";
	import { toastError } from "../../lib/toasts.js";
	import { confirmModal } from "../../lib/modals.js";
	import MarasiMenu from "../../lib/components/MarasiMenu/MarasiMenu.svelte";
	import { menuDispatcher, useMenuActions } from "../../lib/keybindings/app.js";
	import { paneToggleMenu } from "../../lib/paneToggleMenu.js";
	import { shortcutLabel } from "../../lib/keybindings/keys.js";

	const modalStore = getModalStore();
	const toastStore = getToastStore();
	onMount(() => {
		projectData.ensureLoaded("logbook").catch((err) => console.error("Loading Logbook failed:", err));
	});
	// The outline's width and collapsed state outlast a restart
	// (lib/workspaceLayout.js).
	const dockState = layoutAreas.logbook_dock;

	let dock;
	let searchInput;
	// The outline's search, which the dock strip's search button focuses.
	let outlineSearch;
	let recordView;
	// The menu of extension actions on a record.
	let recordMenu;

	$: primary = primaryVariant($modeCurrent);
	$: tertiary = tertiaryVariant($modeCurrent);
	$: empty = $logbookStore.findings.length === 0 && $logbookStore.testCases.length === 0;

	$: opened = openRecordOf($logbookStore);
	// An inline fix whose record was deleted elsewhere carries on in the modal.
	$: if ($logbookStore.session?.remote === "deleted" && !$modalStore.length) showMovedSession(modalStore);
	$: offersActions = opened && actionsOn($extensionActions, RECORD_ON[opened.kind]).length > 0;
	$: next = nextOf($logbookStore);
	// Next's tooltip names the live key, since ⌘] can be remapped.
	$: nextKey = shortcutLabel($menuDispatcher, "logbook.next-record");
	$: nextLabel = $logbookStore.filters.status === "all" ? "Next in progress" : "Next";
	$: nextTitle = nextKey ? `${nextLabel} (${nextKey})` : nextLabel;

	// Opens the record in the workspace, in place of the list.
	function openRecord(kind, id) {
		if ($modalStore[0]) return;
		logbookStore.open(kind, id);
	}

	// Opens a record linked to the open one, so Back returns to it.
	function openLinked(kind, id) {
		if ($modalStore[0]) return;
		logbookStore.openLinked(kind, id);
	}

	// Edit opens the record in the modal, over its edit session. An inline
	// fix with input asks first (Keep editing or Discard).
	function editOpened() {
		if (!opened || $modalStore[0]) return;
		const { kind, record } = opened;
		logbookStore.guard(() => editRecord(modalStore, kind, record.ID));
	}

	function deleteRecord() {
		if (!opened || $modalStore[0]) return;
		const { kind, record } = opened;
		const finding = kind === "finding";
		modalStore.trigger(
			confirmModal({
				title: finding ? "Delete finding" : "Delete test case",
				body: `Delete "${record.Title}"?`,
				buttonTextConfirm: "Delete",
				// The record closes only once it is gone; a failure keeps it open.
				response: async (yes) => {
					if (!yes) return;
					const result = await logbookStore.deleteRecord(kind, record.ID);
					if (!result.ok) toastError(toastStore, "Not deleted", result.error);
				},
			}),
		);
	}

	$: leaving = Boolean($logbookStore.fix?.leaving || $logbookStore.requestsFix?.leaving);

	// Esc is Back (through the store's trail, then to the list), unless a
	// modal, a field or an editor has the key. Esc is reserved for the page (gate.js), so it is handled here, not
	// in the menu. Whether a modal was open is noted before the key reaches
	// it, since its own Esc closes it first.
	let modalHadKey = false;
	const noteModal = () => (modalHadKey = !!$modalStore[0]);
	function onWindowKeydown(event) {
		if (!opened || modalHadKey || $modalStore[0] || event.metaKey || event.ctrlKey || event.altKey) return;
		if (event.key !== "Escape") return;
		// The leave prompt: Esc keeps editing.
		if (leaving) {
			event.preventDefault();
			logbookStore.keepFix();
			return;
		}
		if (event.target?.closest?.("input, textarea, select, [contenteditable='true'], .cm-editor")) return;
		event.preventDefault();
		logbookStore.back();
	}

	// Record actions wait while a modal or the leave prompt is up.
	const onRecord = (run) => () => opened && !$modalStore[0] && !leaving && run();

	// newRecord does nothing while a modal is open.
	const newFinding = () => newRecord(modalStore, "finding");
	const newTestCase = () => newRecord(modalStore, "testCase");

	function openExport() {
		if ($modalStore[0] || empty) return;
		modalStore.trigger({ type: "component", component: "ExportReport", toggleAction: "logbook.export-report" });
	}

	const logbookMenu = [
		{
			actionId: "logbook.focus-search",
			icon: Search,
			handler: () => {
				if ($modalStore[0] || !searchInput) return;
				if (document.activeElement === searchInput) searchInput.blur();
				else searchInput.focus();
			},
		},
		{ actionId: "logbook.toggle-sidebar", icon: PanelLeft, handler: () => dock?.toggle() },
		{ actionId: "logbook.create-finding", icon: ShieldAlert, handler: newFinding },
		{ actionId: "logbook.create-test-case", icon: BookCheck, handler: newTestCase },
		{ actionId: "logbook.edit-record", icon: Pencil, handler: editOpened },
		{ actionId: "logbook.delete-record", icon: Trash2, handler: deleteRecord },
		{ actionId: "logbook.export-report", icon: SquareArrowRightIcon, handler: openExport },
		{ actionId: "logbook.next-record", icon: ArrowRight, handler: onRecord(() => logbookStore.openNext()) },
		{ actionId: "logbook.previous-record", icon: ArrowLeft, handler: onRecord(() => logbookStore.openPrevious()) },
		{ actionId: "logbook.next-request", icon: ChevronDown, handler: onRecord(() => recordView?.stepRequest(1)) },
		{ actionId: "logbook.previous-request", icon: ChevronUp, handler: onRecord(() => recordView?.stepRequest(-1)) },
		{ actionId: "logbook.toggle-note", icon: StickyNote, handler: onRecord(() => recordView?.toggleNote()) },
		{ actionId: "logbook.toggle-render", icon: Eye, handler: onRecord(() => recordView?.toggleRender()) },
		...paneToggleMenu("logbook").map((entry) => ({
			...entry,
			handler: onRecord(entry.handler),
		})),
		{ actionId: "logbook.toggle-evidence-fullscreen", icon: Maximize2, handler: onRecord(() => recordView?.toggleEvidenceFullscreen()) },
		{ actionId: "logbook.link-requests", icon: Link2, handler: onRecord(() => recordView?.linkRequests()) },
	];
	useMenuActions(logbookMenu);
</script>

<svelte:window on:keydown|capture={noteModal} on:keydown={onWindowKeydown} />

<MarasiMenu paletteTier="page" pageName="Logbook" pageEntries={logbookMenu} />

<RecordMenu bind:this={recordMenu} onOpen={openRecord} />

<div class="logbook-page relative flex h-full min-h-0 overflow-hidden text-xs">
	<Dock
		bind:this={dock}
		state={dockState}
		limits={LEDGER_DOCK}
		stripLabel="Logbook"
		expandLabel="Show the outline"
		searchLabel="Search the Logbook"
		collapseLabel="Collapse the outline"
		searchInput={outlineSearch}
	>
		<svelte:fragment slot="strip">
			<button
				class="btn btn-sm px-2 {primary}"
				title="New finding"
				aria-label="New finding"
				on:click={newFinding}><ShieldAlert size={16} /></button
			>
			<button
				class="btn btn-sm px-2 {tertiary}"
				title="New test case"
				aria-label="New test case"
				on:click={newTestCase}><BookCheck size={16} /></button
			>
		</svelte:fragment>
		<LogbookOutline store={logbookStore} bind:searchInput={outlineSearch} onOpen={openRecord} onMenu={recordMenu?.openAt} onNewFinding={newFinding} onNewTestCase={newTestCase} />
	</Dock>
	<section class="flex min-w-0 flex-1 flex-col">
		<LogbookToolbar
			store={logbookStore}
			bind:searchInput
			onExport={openExport}
			exportDisabled={empty}
		/>
		<div class="min-h-0 flex-1 bg-surface-50 dark:bg-surface-900">
			{#if opened}
				<LogbookRecord
					bind:this={recordView}
					store={logbookStore}
					kind={opened.kind}
					record={opened.record}
					focus={opened.focus}
					hasNext={!!next}
					{nextTitle}
					onBack={logbookStore.back}
					onNext={logbookStore.openNext}
					onEdit={editOpened}
					onDelete={deleteRecord}
					onOpen={openLinked}
					onExtensions={offersActions ? (event) => recordMenu.openUnder(event, opened.kind, opened.record) : null}
				/>
			{:else}
				<LogbookSummary store={logbookStore} onOpen={openRecord} onMenu={recordMenu?.openAt} />
			{/if}
		</div>
	</section>
</div>
