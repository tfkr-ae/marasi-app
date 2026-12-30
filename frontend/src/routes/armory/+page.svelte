<script context="module">
	// Whether Run settings and the traffic panel are open survives page
	// visits within a session.
	let savedSettingsOpen = true;
	let savedTrafficOpen = true;
	// Whether the drawer shows its details column, as in the Ledger.
	let savedDrawerExpanded = false;
	// The project state these belong to; a project opened since the last
	// visit puts them back to their defaults.
	let savedVersion = null;
</script>

<script>
	// The Armory page: the template dock (lib/armory/ArmoryDock.svelte) on
	// the left; on the right the selected template's header and editor, its
	// Run settings, and the selected run's traffic at the bottom. A traffic
	// row opens ArmoryDrawer over the bottom of the workspace, right of the
	// dock. The page holds the selection, draft and settings and keeps
	// armoryStore in step.
	import { onDestroy, onMount } from "svelte";
	import { get } from "svelte/store";
	import { getModalStore, getToastStore } from "@skeletonlabs/skeleton";
	import {
		ArrowLeft,
		ArrowRight,
		ChevronDown,
		ChevronRight,
		CircleStop,
		Copy,
		Edit,
		Eye,
		FileOutput,
		FilePlus2,
		Link,
		ListChecks,
		Maximize2,
		Menu,
		PanelLeft,
		Pause,
		Pen,
		RefreshCw,
		Rocket,
		Save,
		Send,
		SquareArrowUpRight,
		ToggleLeft,
		Trash2,
	} from "lucide-svelte";
	import { goToRoute } from "../../lib/navigation.js";
	import { page } from "$app/stores";
	import MarasiMenu from "../../lib/components/MarasiMenu/MarasiMenu.svelte";
	import { armoryDrawer, useMenuActions } from "../../lib/keybindings/app.js";
	import { paneToggleMenu } from "../../lib/paneToggleMenu.js";
	import { focusedSide } from "../../lib/focusedSide.js";
	import { paneWrap, prettify } from "../../stores";
	import { activeCountsOf, armoryStore, drawerShareOf } from "../../stores/armoryStore";
	import { isActiveRun } from "../../stores/armoryApi.js";
	import { layoutAreas } from "../../stores/workspaceLayoutStore.js";
	import {
		groupSelection,
		isColumnSortable,
		isRowSelected,
		openRunPair,
		runCanStep,
		runGroupMenuTarget,
		runRowMenuTarget,
		runSelectionLabel,
		runTrafficGroups,
		runTrafficNewLabel,
		runTrafficRows,
		runTrafficTotal,
		wholeRunSelection,
	} from "../../stores/createArmoryRunTraffic.js";
	import { ledgerStore } from "../../stores/ledgerStore";
	import { deleteTraffic } from "../../stores/deleteTraffic.js";
	import { deletionText, totalDeletionCounts } from "../../lib/ledger/counts.js";
	import { toastLaunchingRefusal } from "../../lib/launchPending.js";
	import { launchpadStore } from "../../stores/launchpadStore";
	import { findingStore } from "../../stores/findingStore";
	import { testCaseStore } from "../../stores/testCaseStore";
	import { extensionActions } from "../../stores/extensionActionsStore.js";
	import { runExtensionAction } from "../../lib/extensions/actions.js";
	import { linkedTo } from "../../lib/ledger/drawer.js";
	import { newRecord } from "../../lib/logbook/recordEditor.js";
	import { toastError, toastJump, showToast } from "../../lib/toasts.js";
	import { confirmModal } from "../../lib/modals.js";
	import { UNTITLED_LAUNCHPAD } from "../../lib/launchpad/format.js";
	import { armoryMenuFor, pairTarget, runArmoryAction } from "../../lib/armory/rowMenu.js";
	import RowMenu from "../../lib/ledger/RowMenu.svelte";
	import ArmoryDock from "../../lib/armory/ArmoryDock.svelte";
	import ArmoryDrawer from "../../lib/armory/ArmoryDrawer.svelte";
	import DrawerLinked from "../../lib/ledger/DrawerLinked.svelte";
	import RunSettings from "../../lib/armory/RunSettings.svelte";
	import TemplateEditor from "../../lib/armory/TemplateEditor.svelte";
	import TemplateHeader from "../../lib/armory/TemplateHeader.svelte";
	import TrafficRegion from "../../lib/armory/TrafficRegion.svelte";
	import { isGrpcRun } from "../../lib/armory/traffic.js";
	import { isSuperseded } from "../../lib/service/errors.js";
	import { mobile } from "../../lib/platform.js";
	import { pairMenu } from "../../lib/pairEditorMenu.js";
	import { pairURL } from "../../lib/ledger/rowMenu.js";
	import { observeSize } from "../../lib/observeSize.js";
	import { startSplitDrag } from "../../lib/resizeDrag.js";
	import { clampDrawerSplit, DRAWER_SPLIT } from "../../stores/ledger/state.js";

	const modalStore = getModalStore();
	const toastStore = getToastStore();

	const savedArmoryState = get(armoryStore);
	if (savedVersion !== savedArmoryState.projectStateVersion) {
		savedVersion = savedArmoryState.projectStateVersion;
		savedSettingsOpen = true;
		savedTrafficOpen = true;
		savedDrawerExpanded = false;
	}
	const savedTemplateId = savedArmoryState.selectedTemplateId;
	const savedTemplateDraft = savedArmoryState.templateDraft?.templateId ===
		savedTemplateId
		? savedArmoryState.templateDraft
		: null;
	const savedRunSettings = savedArmoryState.runSettingsByTemplate[
		savedTemplateId
	] || {
		attackType: "harpoon",
		useHTTPS: true,
		selectedWordlists: [],
		maxConcurrent: 10,
	};

	let search = savedArmoryState.search;
	let selectedTemplateId = savedTemplateId;
	let selectedRunId = savedArmoryState.selectedRunByTemplate[
		savedTemplateId
	] ?? null;
	let name = savedTemplateDraft?.name || "";
	let description = savedTemplateDraft?.description || "";
	let rawTemplate = savedTemplateDraft?.rawTemplate || "";
	let attackType = savedRunSettings.attackType;
	let useHTTPS = savedRunSettings.useHTTPS;
	let selectedWordlists = [...savedRunSettings.selectedWordlists];
	let maxConcurrent = savedRunSettings.maxConcurrent;
	let saving = false;
	let launching = false;
	let validating = true;
	let validationError = "";
	let validationReady = false;
	let validationTimer;
	let validationRequest = 0;
	let settingsOpen = savedSettingsOpen;
	let drawerMaximised = false;
	let drawerExpanded = savedDrawerExpanded;
	let drawerResponseMode = "raw";
	let armoryDock;
	let armoryDrawerPane;
	let drawerBoxEl;
	let workspace;
	// Measured for the drawer's height until it is dragged (drawerShareOf):
	// the traffic section's with its top border, so the edges meet.
	let workspaceHeight = 0;
	let trafficHeight = 0;
	let templateEditor;
	let handledRouteTemplateId = null;
	let projectStateVersion = savedArmoryState.projectStateVersion;

	let trafficOpen = savedTrafficOpen;
	// Whether the run's failed attempts show in the table's place; each run
	// opens on its traffic.
	let showFailed = false;

	$: savedSettingsOpen = settingsOpen;
	$: savedTrafficOpen = trafficOpen;
	$: savedDrawerExpanded = drawerExpanded;
	const armoryDrawerLayout = layoutAreas.armory_drawer;
	$: drawerShare = drawerShareOf($armoryDrawerLayout.split, { trafficOpen, trafficHeight, workspaceHeight });

	// The selected run's traffic: its rows, read a page at a time in the
	// sorted order, and the pair open in the drawer, which follows its row
	// as responses arrive.
	const runTraffic = armoryStore.runTraffic;

	$: query = search.trim().toLowerCase();
	$: filteredTemplates = $armoryStore.templates.filter(
		(template) =>
			!query ||
			template.Name.toLowerCase().includes(query) ||
			(template.Description || "")
				.toLowerCase()
				.includes(query),
	);
	$: selectedTemplate = $armoryStore.templates.find(
		(template) => template.ID === selectedTemplateId,
	);
	$: runs = filteredTemplates.some(
		(template) => template.ID === selectedTemplateId,
	)
		? $armoryStore.runsByTemplate[selectedTemplateId] || []
		: [];
	$: selectedRun = runs.find((run) => run.ID === selectedRunId);
	// A run's rows read when it is chosen; the run already shown keeps its
	// rows, place and open pair through page visits.
	$: trafficRunId = selectedRun ? selectedRunId : null;
	$: runTraffic.open(trafficRunId).catch((err) => console.error("Loading run traffic failed:", err));
	$: trafficRunId, (showFailed = false);
	$: requests = runTrafficRows($runTraffic);
	$: openRow = openRunPair($runTraffic);
	$: if (!openRow) drawerMaximised = false;
	$: drawerOpen = openRow != null;
	$: armoryDrawer.set({ open: drawerOpen });
	$: if ($armoryStore.projectStateVersion !== projectStateVersion) {
		projectStateVersion = $armoryStore.projectStateVersion;
		savedVersion = projectStateVersion;
		search = $armoryStore.search;
		selectedTemplateId = null;
		selectedRunId = null;
		name = "";
		description = "";
		rawTemplate = "";
		attackType = "harpoon";
		useHTTPS = true;
		selectedWordlists = [];
		maxConcurrent = 10;
		handledRouteTemplateId = null;
		settingsOpen = true;
		trafficOpen = true;
		drawerExpanded = false;
	}
	$: if (!selectedTemplate && $armoryStore.templates.length > 0) {
		selectTemplate($armoryStore.templates[0]);
	}
	$: routeTemplateId = $page.url.searchParams.get("id");
	$: if (!routeTemplateId) handledRouteTemplateId = null;
	$: if (routeTemplateId && routeTemplateId !== handledRouteTemplateId) {
		const routeTemplate = $armoryStore.templates.find(
			(template) => template.ID === routeTemplateId,
		);
		if (routeTemplate) {
			handledRouteTemplateId = routeTemplateId;
			selectTemplate(routeTemplate);
		}
	}
	$: armoryStore.setSearch(search);
	$: if (selectedTemplateId) {
		armoryStore.updateTemplateDraft(selectedTemplateId, {
			name,
			description,
			rawTemplate,
		});
	}
	$: if (selectedTemplateId) {
		armoryStore.updateRunSettings(selectedTemplateId, {
			attackType,
			useHTTPS,
			selectedWordlists,
			maxConcurrent,
		});
	}
	$: if (validationReady) {
		queueValidation(
			selectedTemplateId,
			rawTemplate,
			attackType,
			selectedWordlists,
			Number(maxConcurrent),
		);
	}

	function queueValidation(
		templateId,
		template,
		type,
		wordlists,
		concurrent,
	) {
		clearTimeout(validationTimer);
		const request = ++validationRequest;
		validationError = "";
		validating = !!templateId;
		if (!templateId) return;

		validationTimer = setTimeout(async () => {
			try {
				await armoryStore.validateRun({
					rawTemplate: template,
					attackType: type,
					wordlists,
					maxConcurrent: concurrent,
				});
			} catch (error) {
				if (request === validationRequest)
					validationError = String(error);
			} finally {
				if (request === validationRequest) validating = false;
			}
		}, 300);
	}

	$: mobileArmoryFullscreen = Boolean(openRow && $mobile && drawerMaximised);
	$: document.documentElement.classList.toggle("has-mobile-fullscreen", mobileArmoryFullscreen);
	let left = false;
	onDestroy(() => {
		left = true;
		document.documentElement.classList.remove("has-mobile-fullscreen");
	});

	const notify = (message, kind = "neutral") => showToast(toastStore, kind, message);

	// A connection switch stopped the action: nothing to report.
	function reportError(error) {
		if (isSuperseded(error)) return;
		notify(String(error), "error");
	}

	async function selectTemplate(template) {
		const selection = armoryStore.selectTemplate(template);
		selectedTemplateId = template.ID;
		selectedRunId = selection.selectedRunId;
		name = selection.templateDraft.name;
		description = selection.templateDraft.description;
		rawTemplate = selection.templateDraft.rawTemplate;
		attackType = selection.settings.attackType;
		useHTTPS = selection.settings.useHTTPS;
		selectedWordlists = [...selection.settings.selectedWordlists];
		maxConcurrent = selection.settings.maxConcurrent;
		await loadRuns(template);
	}

	async function loadRuns(template) {
		try {
			await armoryStore.loadRuns(template.ID);
		} catch (error) {
			reportError(error);
		}
	}

	function createTemplate() {
		modalStore.trigger({
			type: "component",
			component: "MenuInput",
			title: "New Armory Template",
			body: "Enter a name for the request template.",
			meta: { placeholder: "Template name" },
			buttonTextSubmit: "Create",
			response: async (value) => {
				if (typeof value !== "string" || !value.trim()) return;
				try {
					const template =
						await armoryStore.createTemplate(
							{
								name: value.trim(),
								description: "",
								rawTemplate: "",
							},
						);
					await selectTemplate(template);
					notify("Template created");
				} catch (error) {
					reportError(error);
				}
			},
		});
	}

	async function saveTemplate() {
		if (!selectedTemplate) return false;
		templateEditor?.cancelPrettify();
		saving = true;
		try {
			await armoryStore.updateTemplate(selectedTemplate.ID, {
				name,
				description,
				rawTemplate,
			});
			notify("Template saved");
			return true;
		} catch (error) {
			reportError(error);
			return false;
		} finally {
			saving = false;
		}
	}

	// What deleting the template takes with it, over every run it has; null
	// for one with an active run, which can't be deleted.
	async function templateDeletionCounts(template) {
		let runs;
		try {
			runs = await armoryStore.loadRuns(template.ID);
		} catch (error) {
			console.error("Reading the template's runs failed:", error);
			return { count: null, evidence: null };
		}
		if (runs.some(isActiveRun)) return null;
		return totalDeletionCounts(
			await Promise.all(runs.map((run) => ledgerStore.deletionCounts(wholeRunSelection(run.ID)))),
		);
	}

	// Deletes the selected template, its runs and every request they sent,
	// once confirmed.
	async function deleteTemplate() {
		if (!selectedTemplate || countingDelete) return;
		const template = selectedTemplate;
		countingDelete = true;
		const counts = await templateDeletionCounts(template);
		countingDelete = false;
		// Gone while it was counted: deleted elsewhere, or another project opened.
		if (left || !$armoryStore.templates.some(({ ID }) => ID === template.ID)) return;
		if (!counts) return notify(TEMPLATE_ACTIVE);
		modalStore.trigger(
			confirmModal({
				title: "Delete Template",
				body: deletionText(`"${template.Name}"`, counts),
				buttonTextConfirm: "Delete",
				response: async (confirmed) => {
					if (!confirmed) return;
					let failure = "Failed to delete the template";
					let deleted = 0;
					const deleteRequests = async (selection) => {
						failure = "Failed to delete all of the template's requests";
						deleted += await deleteTraffic(selection);
						failure = "Deleted the template's requests, but not the template";
					};
					try {
						await armoryStore.deleteTemplate(template.ID, { deleteRequests });
						if (selectedTemplateId !== template.ID) return;
						selectedTemplateId = null;
						selectedRunId = null;
						name = "";
						description = "";
						rawTemplate = "";
					} catch (error) {
						if (error?.code === "template_has_active_run") return notify(TEMPLATE_ACTIVE);
						// Its text says nothing was deleted.
						if (!deleted && toastLaunchingRefusal(toastStore, error, "deleted")) return;
						toastError(toastStore, failure, error);
					}
				},
			}),
		);
	}

	async function createRun(start) {
		if (!selectedTemplate || validating || validationError) return;
		templateEditor?.cancelPrettify();
		launching = true;
		const templateId = selectedTemplate.ID;
		try {
			const run = await armoryStore.launchRun(
				{
					templateId,
					attackType,
					useHTTPS,
					wordlists: selectedWordlists,
					maxConcurrent: Number(maxConcurrent),
				},
				{
					save: saveTemplate,
					start,
					created: (made) => {
						selectedRunId = made.ID;
						armoryStore.selectRun(templateId, made.ID);
					},
				},
			);
			if (!run) return;
			notify(start ? "Run started" : "Draft run created");
		} catch (error) {
			reportError(error);
		} finally {
			launching = false;
		}
	}

	function selectRun(run) {
		selectedRunId = run.ID;
		armoryStore.selectRun(selectedTemplateId, run.ID);
	}

	// A run picked in the dock may belong to another template; that template
	// is selected first.
	function selectTemplateRun(template, run) {
		if (template.ID !== selectedTemplateId) selectTemplate(template);
		selectRun(run);
	}

	async function startRun(run) {
		try {
			await armoryStore.startRun(run.ID);
			if (run.TemplateID === selectedTemplateId) selectedRunId = run.ID;
			armoryStore.selectRun(run.TemplateID, run.ID);
			notify("Run started");
		} catch (error) {
			reportError(error);
		}
	}

	// The refusals a run command can meet, in the toast's words.
	const RUN_REFUSALS = {
		run_not_in_progress: "Run is no longer in progress",
		run_not_paused: "Run is not paused",
		run_not_active: "Run has already finished",
		run_active: "Cancel the run before deleting it",
	};

	const TEMPLATE_ACTIVE = "Cancel the template's runs before deleting it";

	function reportRunError(error) {
		const refusal = RUN_REFUSALS[error?.code];
		if (refusal) notify(refusal);
		else reportError(error);
	}

	async function pauseRun(run) {
		try {
			await armoryStore.pauseRun(run.ID);
			notify("Run paused");
		} catch (error) {
			reportRunError(error);
		}
	}

	async function resumeRun(run) {
		try {
			await armoryStore.resumeRun(run.ID);
			notify("Run resumed");
		} catch (error) {
			reportRunError(error);
		}
	}

	async function cancelRun(run) {
		try {
			await armoryStore.cancelRun(run.ID);
			notify("Run cancellation requested");
		} catch (error) {
			reportRunError(error);
		}
	}

	// True while a delete's requests are counted for its confirmation, so a
	// second click doesn't ask twice.
	let countingDelete = false;

	// Deletes a run and every request it sent, once confirmed.
	async function deleteRun(run) {
		if (countingDelete) return;
		countingDelete = true;
		const counts = await ledgerStore.deletionCounts(wholeRunSelection(run.ID));
		countingDelete = false;
		if (left) return;
		modalStore.trigger(
			confirmModal({
				title: "Delete Run",
				body: deletionText("this run", counts),
				buttonTextConfirm: "Delete",
				response: async (confirmed) => {
					if (!confirmed) return;
					let failure = "Failed to delete the run";
					const deleteRequests = async (selection) => {
						failure = "Failed to delete the run's requests";
						await deleteTraffic(selection);
						failure = "Deleted the run's requests, but not the run";
					};
					try {
						await armoryStore.deleteRun(run.ID, { deleteRequests });
						if (selectedRunId === run.ID) {
							const remaining =
								$armoryStore.runsByTemplate[
									selectedTemplateId
								] || [];
							selectedRunId = remaining[0]?.ID ?? null;
							armoryStore.selectRun(
								selectedTemplateId,
								selectedRunId,
							);
						}
					} catch (error) {
						if (toastLaunchingRefusal(toastStore, error, "deleted")) return;
						if (RUN_REFUSALS[error?.code]) reportRunError(error);
						else toastError(toastStore, failure, error);
					}
				},
			}),
		);
	}

	function adjacent(items, currentId, direction) {
		if (items.length === 0) return;
		let index = items.findIndex((item) => item.ID === currentId);
		if (index === -1) index = direction > 0 ? 0 : items.length - 1;
		else index = (index + direction + items.length) % items.length;
		return items[index];
	}

	// The dock keeps the newly selected row in view.
	function cycleTemplate(direction) {
		const target = adjacent($armoryStore.templates, selectedTemplateId, direction);
		if (target) selectTemplate(target);
	}

	function cycleRun(direction) {
		const target = adjacent(runs, selectedRunId, direction);
		if (target) selectRun(target);
	}

	// Steps through the run's traffic in the table's order, grouped within
	// the open pair's group; the table scrolls the open row into view.
	function cycleRequest(direction) {
		runTraffic.step(direction).catch((err) => console.error("Reading run traffic failed:", err));
	}

	// Esc closes the drawer wherever focus is, unless a modal, the Marasi
	// menu or the row menu has the key. It runs in the capture phase, before
	// an editor can stop it, and leaves the key to a focused field or editor
	// too, so Vim still leaves insert mode. The row menu's own capture
	// listener runs first (Svelte adds this one after the page's children)
	// and claims the key with preventDefault as it closes.
	function onWindowKeydown(event) {
		if (event.key !== "Escape" || event.defaultPrevented) return;
		if (!drawerOpen || $modalStore[0] || rowMenu.open) return;
		if (document.querySelector("dialog[open]")) return;
		if (!event.target?.closest?.("input, textarea, select, [contenteditable='true'], .cm-editor")) {
			event.preventDefault();
		}
		runTraffic.closePair();
	}

	// Drag the drawer's top edge to resize it, as in the Ledger. Fixes the
	// drawer at max split height on pointerdown and slides it with GPU
	// translate3d inside rAF so dragging causes zero layout or CodeMirror
	// reflows; commits once on release.
	let drawerResizing = false;
	let stopDrawerDrag = null;
	function startDrawerResize(event) {
		stopDrawerDrag?.();
		stopDrawerDrag = startSplitDrag({
			event,
			areaEl: workspace,
			drawerEl: drawerBoxEl,
			initialSplit: drawerShare,
			maxSplit: DRAWER_SPLIT.max,
			clamp: clampDrawerSplit,
			onStart: () => {
				drawerResizing = true;
			},
			onCommit: (liveSplit) => {
				stopDrawerDrag = null;
				if (drawerBoxEl) drawerBoxEl.style.height = `${liveSplit * 100}%`;
				drawerResizing = false;
				armoryDrawerLayout.set({ split: liveSplit });
			},
		});
	}

	const COPIED = { request: "Request copied", response: "Response copied", url: "URL copied" };
	function copyFromDrawer(text, what, error) {
		if (!text) return toastError(toastStore, "Failed to copy", error);
		navigator.clipboard
			.writeText(text)
			.then(() => notify(COPIED[what]))
			.catch(() => notify("Failed to copy", "error"));
	}

	// The traffic row menu (lib/armory/rowMenu.js, drawn by the Ledger's
	// RowMenu), opened by right-clicking a row or by the drawer's Actions.
	// It acts on a target: the Selection when the row is in it, else the row
	// alone (runRowMenuTarget), or a right-clicked group header's whole group
	// (runGroupMenuTarget), through the Ledger's store methods, as the
	// Ledger's row menu does.
	let rowMenu = { open: false, x: 0, y: 0, target: null, number: null };

	function openRowMenu(row, index, event) {
		const target = runRowMenuTarget($runTraffic, row.ID);
		rowMenu = { open: true, x: event.clientX, y: event.clientY, target, number: row.Number || index + 1 };
	}

	function openGroupMenu(group, event) {
		const target = runGroupMenuTarget($runTraffic, group.value);
		rowMenu = { open: true, x: event.clientX, y: event.clientY, target, number: null };
	}

	function openDrawerMenu(event) {
		if (!openRow) return;
		const anchor = event?.currentTarget ?? document.querySelector(".armory-drawer-actions");
		const rect = anchor?.getBoundingClientRect?.() ?? { left: 48, bottom: 120 };
		rowMenu = {
			open: true,
			x: rect.left,
			y: rect.bottom,
			target: pairTarget(openRow),
			number: openRow.Number,
		};
	}

	// The row menu for the drawer's editors (pairEditorMenu.js): the open pair.
	function drawerEditorMenu() {
		if (!openRow) return null;
		const target = pairTarget(openRow);
		return {
			items: armoryMenuFor(target, {
				launchpads: $launchpadStore.launchpads,
				findings: $findingStore,
				testCases: $testCaseStore,
				extensions: $extensionActions,
			}),
			run: (action) => runRowAction(action, target),
			title: openRow.Number ? `Request ${openRow.Number}` : "Request",
			detail: `${openRow.Method ?? ""} ${pairURL(openRow)}`.trim(),
		};
	}

	$: rowMenuItems =
		rowMenu.open && rowMenu.target
			? armoryMenuFor(rowMenu.target, {
					launchpads: $launchpadStore.launchpads,
					findings: $findingStore,
					testCases: $testCaseStore,
					extensions: $extensionActions,
				})
			: [];

	// A jump toast, as the Ledger shows.
	function notifyJump(message, path) {
		toastJump(toastStore, message, "Jump to Launchpad", () => goToRoute(path));
	}

	const refreshLaunchpads = () =>
		launchpadStore.populate().catch((err) => console.error("Refreshing launchpads failed:", err));

	// What each action reports: [the failure toast, the success toast].
	const ROW_ACTION_TOASTS = {
		"new-launchpad": ["Failed to create a launchpad", ({ launchpadId }) =>
			notifyJump("Sent to a new launchpad", `/launchpad?id=${launchpadId}`)],
		"add-to-launchpad": ["Failed to add to the launchpad", ({ count, launchpadId, name }) =>
			count && notifyJump(`Added to "${name || UNTITLED_LAUNCHPAD}"`, `/launchpad?id=${launchpadId}`)],
		"copy-url": ["Failed to copy URLs", ({ count }) => notify(count === 1 ? "Copied URL" : `Copied ${count} URLs`)],
		"link-finding": ["Failed to link the finding", ({ count, title }) => count && notify(`Linked to finding "${title}"`)],
		"unlink-finding": ["Failed to unlink the finding", ({ count, title }) =>
			count && notify(`Unlinked from finding "${title}"`)],
		"link-test-case": ["Failed to link the test case", ({ count, title }) =>
			count && notify(`Linked to test case "${title}"`)],
		"unlink-test-case": ["Failed to unlink the test case", ({ count, title }) =>
			count && notify(`Unlinked from test case "${title}"`)],
	};

	/** Runs a row menu action (lib/armory/rowMenu.js) on `target`. */
	async function runRowAction(action, target) {
		if (!action || !target) return;
		if (action.type === "extension") return runExtensionAction(action, target.selection, { toastStore, modalStore });
		const [failed, done] = ROW_ACTION_TOASTS[action.type] ?? [];
		try {
			const outcome = await runArmoryAction(action, target, {
				ledger: ledgerStore,
				newRecord: (kind, options) => newRecord(modalStore, kind, options),
				copy: (text) => navigator.clipboard.writeText(text),
			});
			if (action.type === "new-launchpad" || action.type === "add-to-launchpad") refreshLaunchpads();
			done?.(outcome);
		} catch (error) {
			toastError(toastStore, failed ?? "Action failed", error);
		}
	}

	$: linkedFindings = openRow ? linkedTo(openRow.ID, $findingStore) : [];
	$: linkedTestCases = openRow ? linkedTo(openRow.ID, $testCaseStore) : [];

	async function refreshRuns() {
		if (!selectedTemplateId) return;
		try {
			await armoryStore.loadRuns(selectedTemplateId);
			notify("Runs refreshed");
		} catch (error) {
			reportError(error);
		}
	}

	// The template's Prettify is an edit of its own; it wraps with the requests.
	const toggleTemplate = {
		onPrettify: () => templateEditor?.togglePrettify(),
		onWrap: () => paneWrap.toggle("request"),
		prettifyOffered: () => Boolean(templateEditor?.prettifyOffered()),
	};
	const armoryMenu = [
		{
			// The id predates the redesign; it now shows or hides Run settings.
			actionId: "armory.page.toggle-settings",
			icon: ToggleLeft,
			handler: () => {
				if (!$modalStore[0]) settingsOpen = !settingsOpen;
			},
		},
		{
			actionId: "armory.page.toggle-sidebar",
			icon: PanelLeft,
			handler: () => armoryDock?.toggleDock(),
		},
		{
			actionId: "armory.page.next-template",
			icon: ArrowRight,
			handler: () => cycleTemplate(1),
		},
		{
			actionId: "armory.page.previous-template",
			icon: ArrowLeft,
			handler: () => cycleTemplate(-1),
		},
		{
			actionId: "armory.page.next-run",
			icon: ArrowRight,
			handler: () => cycleRun(1),
		},
		{
			actionId: "armory.page.previous-run",
			icon: ArrowLeft,
			handler: () => cycleRun(-1),
		},
		{
			actionId: "armory.page.open-first-request",
			icon: SquareArrowUpRight,
			handler: () => {
				if (requests.length > 0) runTraffic.openPair(requests[0].ID);
			},
		},
		{
			actionId: "armory.page.select-all-traffic",
			icon: ListChecks,
			handler: () => runTraffic.selectAll(),
		},
		{
			actionId: "armory.page.edit-template",
			icon: Edit,
			handler: () => templateEditor?.focus(),
		},
		...paneToggleMenu("armory.page", toggleTemplate),
		{
			actionId: "armory.page.create-template",
			icon: FilePlus2,
			handler: () => {
				if (!$modalStore[0]) createTemplate();
			},
		},
		{
			actionId: "armory.page.save-template",
			icon: Save,
			handler: () => {
				if (!$modalStore[0] && selectedTemplate)
					saveTemplate();
			},
		},
		{
			actionId: "armory.page.delete-template",
			icon: Trash2,
			handler: () => {
				if (!$modalStore[0] && selectedTemplate) deleteTemplate();
			},
		},
		{
			actionId: "armory.page.launch-run",
			icon: Rocket,
			handler: () => {
				if (!$modalStore[0] && selectedTemplate)
					createRun(true);
			},
		},
		{
			actionId: "armory.page.cancel-run",
			icon: CircleStop,
			handler: () => {
				if (
					!$modalStore[0] &&
					isActiveRun(selectedRun ?? {})
				) {
					cancelRun(selectedRun);
				}
			},
		},
		{
			actionId: "armory.page.pause-run",
			icon: Pause,
			handler: () => {
				if ($modalStore[0]) return;
				if (selectedRun?.Status === "in_progress") pauseRun(selectedRun);
				else if (selectedRun?.Status === "paused") resumeRun(selectedRun);
			},
		},
		{
			actionId: "armory.page.refresh-runs",
			icon: RefreshCw,
			handler: refreshRuns,
		},
	];
	const drawerMenu = [
		{
			actionId: "armory.drawer.next-request",
			icon: ArrowRight,
			handler: () => cycleRequest(1),
		},
		{
			actionId: "armory.drawer.previous-request",
			icon: ArrowLeft,
			handler: () => cycleRequest(-1),
		},
		{
			actionId: "armory.drawer.toggle-render",
			icon: Eye,
			handler: () => armoryDrawerPane?.toggleRender(),
		},
		{
			actionId: "armory.drawer.toggle-note",
			icon: Pen,
			handler: () => armoryDrawerPane?.toggleNote(),
		},
		...paneToggleMenu("armory.drawer", {
			onPrettify: () => (focusedSide() === "template" ? toggleTemplate.onPrettify() : prettify.toggle(focusedSide())),
			onWrap: () => (focusedSide() === "template" ? toggleTemplate.onWrap() : paneWrap.toggle(focusedSide())),
			prettifyOffered: () => focusedSide() !== "template" || toggleTemplate.prettifyOffered(),
		}),
		{
			actionId: "armory.drawer.send-to-launchpad",
			icon: Send,
			handler: () => openRow && runRowAction({ type: "new-launchpad" }, pairTarget(openRow)),
		},
		{
			actionId: "armory.drawer.toggle-fullscreen",
			icon: Maximize2,
			handler: () => (drawerMaximised = !drawerMaximised),
		},
		{
			actionId: "armory.drawer.copy-url",
			icon: Link,
			handler: () => armoryDrawerPane?.copy("url"),
		},
		{
			actionId: "armory.drawer.copy-raw-request",
			icon: Copy,
			handler: () => armoryDrawerPane?.copy("request"),
		},
		{
			actionId: "armory.drawer.copy-raw-response",
			icon: FileOutput,
			handler: () => armoryDrawerPane?.copy("response"),
		},
		{
			actionId: "armory.drawer.open-row-menu",
			icon: Menu,
			handler: () => openDrawerMenu(),
		},
	];
	// The armory.page and armory.drawer menu contexts decide which of these
	// a key reaches; the menu lists the actions of the drawer's state.
	useMenuActions([...armoryMenu, ...drawerMenu]);
	$: menuOptions = drawerOpen ? drawerMenu : armoryMenu;

	onMount(() => {
		validationReady = true;
		return () => {
			stopDrawerDrag?.();
			armoryDrawer.set({ open: false });
			modalStore.close();
			clearTimeout(validationTimer);
		};
	});
</script>

<svelte:window on:keydown|capture={onWindowKeydown} />

<div class="flex h-full min-h-0 overflow-hidden text-sm">
	<MarasiMenu paletteTier="page" pageName="Armory" pageEntries={menuOptions} />
	<ArmoryDock
		bind:this={armoryDock}
		templates={filteredTemplates}
		runsByTemplate={$armoryStore.runsByTemplate}
		runningByTemplate={activeCountsOf($armoryStore).byTemplate}
		pausedByTemplate={activeCountsOf($armoryStore).pausedByTemplate}
		{selectedTemplateId}
		{selectedRunId}
		{projectStateVersion}
		bind:search
		onSelectTemplate={selectTemplate}
		onSelectRun={selectTemplateRun}
		onExpand={loadRuns}
		onCreate={createTemplate}
		onRefresh={refreshRuns}
		onStartRun={startRun}
		onCancelRun={cancelRun}
		onPauseRun={pauseRun}
		onResumeRun={resumeRun}
		onDeleteRun={deleteRun}
	/>

	<div
		bind:this={workspace}
		use:observeSize={{ onHeight: (h) => (workspaceHeight = h) }}
		class="armory-workspace relative flex min-w-0 flex-1 flex-col overflow-hidden"
	>
		{#if selectedTemplate}
			<TemplateHeader
				bind:name
				bind:description
				{saving}
				onSave={saveTemplate}
				onDelete={deleteTemplate}
			/>
			<!-- Editor and Run settings side by side when wide, stacked when narrow. -->
			<div class="armory-editor-area flex min-h-0 flex-1 flex-col lg:flex-row">
				<section class="min-h-24 min-w-0 flex-1">
					<TemplateEditor
						bind:this={templateEditor}
						id={selectedTemplateId}
						bind:value={rawTemplate}
						framing={selectedTemplate.Framing ?? ""}
						context={drawerOpen ? "armory.drawer" : "armory.page"}
					/>
				</section>
				<section
					class="armory-run-settings flex flex-none flex-col border-t border-surface-500/30 lg:border-l lg:border-t-0 {settingsOpen
						? 'lg:w-80'
						: 'lg:w-9'}"
				>
					<button
						type="button"
						class="flex flex-none items-center gap-1.5 bg-surface-50 px-3 py-1.5 text-left text-xs font-bold dark:bg-surface-900 {settingsOpen
							? 'border-b border-surface-500/30'
							: 'lg:h-full lg:flex-col lg:px-0 lg:py-2'}"
						aria-expanded={settingsOpen}
						title={settingsOpen ? "Hide run settings" : "Show run settings"}
						on:click={() => (settingsOpen = !settingsOpen)}
					>
						{#if settingsOpen}<ChevronDown size={13} />{:else}<ChevronRight size={13} />{/if}
						<span class={settingsOpen ? "" : "lg:[writing-mode:vertical-rl]"}>Run settings</span>
					</button>
					{#if settingsOpen}
						<div class="armory-run-body flex max-h-80 min-h-0 flex-col lg:max-h-none lg:flex-1">
							<RunSettings
								bind:attackType
								bind:useHTTPS
								bind:selectedWordlists
								bind:maxConcurrent
								{launching}
								{validating}
								{validationError}
								onLaunch={() => createRun(true)}
								onDraft={() => createRun(false)}
							/>
						</div>
					{/if}
				</section>
			</div>
			<div
				class="armory-traffic flex-none border-t border-surface-500/30 {trafficOpen ? 'h-[38%] min-h-36' : ''}"
				use:observeSize={{ box: "border-box", onHeight: (h) => (trafficHeight = h) }}
			>
				<TrafficRegion
					bind:open={trafficOpen}
					requests={selectedRun ? requests : null}
					hasMore={$runTraffic.list.hasMore}
					groupBy={$runTraffic.groupBy}
					groups={runTrafficGroups($runTraffic)}
					total={runTrafficTotal($runTraffic)}
					isSortable={(column) => isColumnSortable($runTraffic, column)}
					sort={$runTraffic.sort}
					newLabel={runTrafficNewLabel($runTraffic)}
					scrollTop={$runTraffic.scrollTop}
					openId={openRow?.ID ?? null}
					isSelected={(row) => isRowSelected($runTraffic, row)}
					groupSelected={(group) => groupSelection($runTraffic, group)}
					selectionLabel={runSelectionLabel($runTraffic)}
					onClick={(row, modifiers) => runTraffic.clickPair(row.ID, modifiers)}
					onClearSelection={runTraffic.clearSelection}
					onMenu={openRowMenu}
					onSort={(column) =>
						runTraffic.sortBy(column).catch((err) => console.error("Sorting run traffic failed:", err))}
					onLoadMore={(value) =>
						runTraffic.loadMore(value).catch((err) => console.error("Reading run traffic failed:", err))}
					onGroupBy={(groupBy) =>
						runTraffic.groupBy(groupBy).catch((err) => console.error("Grouping run traffic failed:", err))}
					onGroupClick={(group, { toggle }) =>
						toggle
							? runTraffic.toggleGroupSelection(group.value)
							: runTraffic.toggleGroup(group.value).catch((err) => console.error("Reading run traffic failed:", err))}
					onGroupMenu={openGroupMenu}
					onExpandAll={() =>
						runTraffic.expandAll().catch((err) => console.error("Reading run traffic failed:", err))}
					onCollapseAll={runTraffic.collapseAll}
					onShowNew={() =>
						runTraffic.showNew().catch((err) => console.error("Reading run traffic failed:", err))}
					onScroll={runTraffic.setScrollTop}
					grpc={isGrpcRun(selectedRun, requests)}
					grpcStatus={$runTraffic.grpcStatus}
					onFilterGrpcStatus={(value) =>
						runTraffic
							.filterGrpcStatus(value)
							.catch((err) => console.error("Filtering run traffic failed:", err))}
					failedAttempts={selectedRun ? $runTraffic.failedAttempts : null}
					failedCount={selectedRun?.Progress?.FailedAttempts ?? 0}
					bind:showFailed
				/>
			</div>
			{#if openRow}
				<!-- Over the bottom of the workspace only, so it moves with the
				     dock. The red top line is drawn over the drawer, as in the
				     Ledger, so CodeMirror's sticky gutters can't paint over it. -->
				<!-- On mobile, maximised fills the screen (app.css, .mobile-fullscreen). -->
				<div
					bind:this={drawerBoxEl}
					class="armory-drawer-box absolute inset-x-0 bottom-0 isolate z-40 {drawerMaximised ? 'top-0' : ''}"
					class:mobile-fullscreen={$mobile && drawerMaximised}
					style={drawerMaximised ? "" : `height: ${drawerShare * 100}%`}
					use:pairMenu={drawerEditorMenu}
				>
					{#if !drawerMaximised}
						<div
							class="pointer-events-none absolute inset-x-0 top-0 z-[300] h-px bg-primary-500"
							aria-hidden="true"
						></div>
						<!-- The handle takes no room: it straddles the red top line. -->
						<!-- svelte-ignore a11y-no-static-element-interactions -->
						<div
							class="armory-drawer-resize resize-handle resize-handle-row absolute inset-x-0 -top-1 z-[301] h-2 cursor-row-resize"
							class:resizing={drawerResizing}
							title="Drag to resize the drawer"
							on:pointerdown={startDrawerResize}
						></div>
					{/if}
					<ArmoryDrawer
						bind:this={armoryDrawerPane}
						pair={openRow}
						number={openRow.Number}
						maximised={drawerMaximised}
						bind:expanded={drawerExpanded}
						bind:responseMode={drawerResponseMode}
						onClose={runTraffic.closePair}
						onStep={cycleRequest}
						canPrevious={runCanStep($runTraffic, -1)}
						canNext={runCanStep($runTraffic, 1)}
						onMaximise={() => (drawerMaximised = !drawerMaximised)}
						onCopy={copyFromDrawer}
						onActions={openDrawerMenu}
					>
						<svelte:fragment slot="details">
							<DrawerLinked
								findings={linkedFindings}
								testCases={linkedTestCases}
								onUnlink={(kind, target, title) =>
									runRowAction(
										{ type: kind === "finding" ? "unlink-finding" : "unlink-test-case", id: target.ID, title },
										pairTarget(openRow),
									)}
							/>
						</svelte:fragment>
					</ArmoryDrawer>
				</div>
			{/if}
		{:else}
			<div class="flex h-full items-center justify-center p-8 text-center opacity-60">
				<div>
					<h2 class="text-base font-bold">No template selected</h2>
					<p class="mt-1 text-xs">Create or select a template to begin.</p>
				</div>
			</div>
		{/if}
	</div>
</div>

<RowMenu
	bind:open={rowMenu.open}
	x={rowMenu.x}
	y={rowMenu.y}
	pairs={rowMenu.target?.pairs ?? []}
	items={rowMenuItems}
	context={{
		numberOf: (pair) => pair.Number || rowMenu.number,
		// A query target holding pairs not read is named by its count alone.
		all: !!rowMenu.target?.selection && !rowMenu.target.selection.ids && rowMenu.target.pairs.length !== rowMenu.target.count,
		count: rowMenu.target?.count ?? null,
	}}
	extendHint={false}
	on:action={(e) => runRowAction(e.detail, rowMenu.target)}
/>

<style>
	/* The mobile layout (html.mobile, lib/platform.js). The selectors are
	   global, as app.css's shared mobile rules are, so they weigh the same
	   against Skeleton's and Tailwind's classes. */
	/* The mobile Armory, stacked on the phone's short screen: Run settings
	   shrinks and scrolls (RunSettings.svelte) instead of spilling under the
	   Traffic panel. */
	:global(html.mobile .armory-run-settings) {
		flex-shrink: 1;
		min-height: 0;
	}
	@media (max-width: 40rem) {
		/* The Armory: the template editor and Run settings scroll as one
		   column above the traffic, each at its own height. */
		:global(html.mobile .armory-editor-area) {
			overflow-y: auto;
		}
		:global(html.mobile .armory-editor-area > section:first-child) {
			flex: none;
			height: 12.75rem;
		}
		:global(html.mobile .armory-run-settings) {
			flex: none;
		}
		/* The narrow mobile Armory: Run settings shows whole, its Launch and Draft
		   under it, and the editor area scrolls as one rather than nesting a
		   second scroll inside it. */
		:global(html.mobile .armory-run-body) {
			max-height: none;
		}
		:global(html.mobile .armory-run-body .overflow-y-auto) {
			overflow: visible;
		}
		:global(html.mobile .armory-run-body > *),
		:global(html.mobile .armory-run-body > * > *) {
			flex: none;
			min-height: auto;
		}
	}
</style>
