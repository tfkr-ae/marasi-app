<script context="module">
	// Whether the inspector panel, its active tab, and the traffic panel are
	// open survives page visits within a session.
	let savedSettingsOpen = true;
	let savedInspectorTab = "run";
	let savedMobileTab = "request";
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
	import { onDestroy, onMount, tick } from "svelte";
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
		FileCode2,
		FileOutput,
		FilePlus2,
		Link,
		ListChecks,
		ListFilter,
		Maximize2,
		Menu,
		PanelLeft,
		Pause,
		Pen,
		RefreshCw,
		Rocket,
		Save,
		Send,
		Sliders,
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
	import { projectData } from "../../stores/projectData.js";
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
	} from "../../stores/createArmoryRunTraffic.js";
	import { ledgerStore } from "../../stores/ledgerStore";
	import { deleteTraffic } from "../../stores/deleteTraffic.js";
	import { deletionText } from "../../lib/ledger/counts.js";
	import { launchpadStore, refreshLaunchpads } from "../../stores/launchpadStore";
	import { findingStore } from "../../stores/findingStore";
	import { testCaseStore } from "../../stores/testCaseStore";
	import { extensionActions } from "../../stores/extensionActionsStore.js";
	import { runExtensionAction } from "../../lib/extensions/actions.js";
	import { linkedTo } from "../../lib/ledger/drawer.js";
	import { newRecord } from "../../lib/logbook/recordEditor.js";
	import { toastError, toastJump, showToast } from "../../lib/toasts.js";
	import { askModal, confirmModal } from "../../lib/modals.js";
	import { runWarning } from "../../lib/scopeWarning.js";
	import { UNTITLED_LAUNCHPAD } from "../../lib/launchpad/format.js";
	import { deletionFailure } from "../../lib/armory/deletion.js";
	import { armoryMenuFor, pairTarget, runArmoryAction } from "../../lib/armory/rowMenu.js";
	import RowMenu from "../../lib/ledger/RowMenu.svelte";
	import ArmoryDock from "../../lib/armory/ArmoryDock.svelte";
	import ArmoryDrawer from "../../lib/armory/ArmoryDrawer.svelte";
	import DrawerLinked from "../../lib/ledger/DrawerLinked.svelte";
	import ParameterCategorySheet from "../../lib/armory/ParameterCategorySheet.svelte";
	import ParametersPanel from "../../lib/armory/ParametersPanel.svelte";
	import RunSettings from "../../lib/armory/RunSettings.svelte";
	import TemplateEditor from "../../lib/armory/TemplateEditor.svelte";
	import WordlistPicker from "../../lib/armory/WordlistPicker.svelte";
	import {
		ARMORY_PHONE_TABS,
		armoryPagerTakes,
		hasRunValidationError,
		nextPhoneTab,
		phoneTabIndex,
	} from "../../lib/armory/phonePager.js";
	import {
		analyzeTemplate,
		buildAddChanges,
		buildClearChanges,
		buildSplitGroups,
		buildToggleChanges,
	} from "../../lib/armory/templateParameters.js";
	import {
		defaultRunSettings,
		formatValidationError,
		missingWordlistError,
		normalizeRunSettings,
		resolveWireWordlists,
		switchAttackType,
		switchHarpoonMode,
		syncWordlistAssignments,
	} from "../../lib/armory/wordlistAssignment.js";
	import TemplateHeader from "../../lib/armory/TemplateHeader.svelte";
	import TrafficRegion from "../../lib/armory/TrafficRegion.svelte";
	import { isGrpcRun } from "../../lib/armory/traffic.js";
	import { isSuperseded } from "../../lib/service/errors.js";
	import { swipePanes } from "../../lib/paneSwipe.js";
	import { mobile, phoneWidth } from "../../lib/platform.js";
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
		savedInspectorTab = "run";
		savedMobileTab = "request";
		savedTrafficOpen = true;
		savedDrawerExpanded = false;
	}
	const savedTemplateId = savedArmoryState.selectedTemplateId;
	const savedTemplateDraft = savedArmoryState.templateDraft?.templateId ===
		savedTemplateId
		? savedArmoryState.templateDraft
		: null;
	const savedRunSettings = normalizeRunSettings(
		savedArmoryState.runSettingsByTemplate[savedTemplateId],
	);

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
	let sharedWordlist = savedRunSettings.sharedWordlist;
	let perPositionWordlists = { ...savedRunSettings.perPositionWordlists };
	let harpoonPerPosition = savedRunSettings.harpoonPerPosition;
	let maxConcurrent = savedRunSettings.maxConcurrent;
	let saving = false;
	let launching = false;
	let validating = true;
	let validationError = "";
	let validationErrorKind = "error";
	let validationReady = false;
	let validationTimer;
	let validationRequest = 0;
	let validationAbort;
	let settingsOpen = savedSettingsOpen;
	let inspectorTab = savedInspectorTab;
	let inspectorTabEls = {};
	let mobileTab = savedMobileTab;
	let phoneTabEls = {};
	let openMarkGroupId = null;
	let openWordlistPicker = null;
	let highlightRanges = [];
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
	$: savedInspectorTab = inspectorTab;
	$: savedMobileTab = mobileTab;
	$: savedTrafficOpen = trafficOpen;
	$: savedDrawerExpanded = drawerExpanded;
	$: phoneLayout = $phoneWidth;
	$: mobileTabIndex = phoneTabIndex(mobileTab);
	$: if (phoneLayout && (mobileTab === "parameters" || mobileTab === "run")) inspectorTab = mobileTab;
	$: if (!settingsOpen) highlightRanges = [];
	$: inspectorTab, (highlightRanges = []);
	$: mobileTab, (highlightRanges = []);
	$: selectedTemplateId, ((highlightRanges = []), (openMarkGroupId = null), (openWordlistPicker = null));
	$: if (!phoneLayout) {
		openMarkGroupId = null;
		openWordlistPicker = null;
	}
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
	$: templateAnalysis = analyzeTemplate(rawTemplate, selectedTemplate?.Framing ?? "");
	let trackedPositionsTemplateId = savedTemplateId;
	let trackedPositions = savedTemplateDraft?.rawTemplate
		? analyzeTemplate(
				savedTemplateDraft.rawTemplate,
				savedArmoryState.templates.find((t) => t.ID === savedTemplateId)?.Framing ?? "",
			).positions
		: [];
	let trackedPositionsSig = positionsSignature(trackedPositions);

	function positionsSignature(list) {
		return (list || []).map((p) => `${p.index}:${p.location}:${p.fallback}`).join("|");
	}

	function reconcileWordlistPositions(templateId, nextPositions) {
		const nextSig = positionsSignature(nextPositions);
		if (templateId !== trackedPositionsTemplateId) {
			trackedPositionsTemplateId = templateId;
			trackedPositions = nextPositions;
			trackedPositionsSig = nextSig;
			return;
		}
		if (nextSig === trackedPositionsSig) return;
		const synced = syncWordlistAssignments(trackedPositions, nextPositions, perPositionWordlists);
		trackedPositions = nextPositions;
		trackedPositionsSig = nextSig;
		perPositionWordlists = synced;
	}
	$: reconcileWordlistPositions(selectedTemplateId, templateAnalysis.positions);
	$: wireResolution = resolveWireWordlists({
		attackType,
		positions: templateAnalysis.positions,
		sharedWordlist,
		perPositionWordlists,
		harpoonPerPosition,
	});
	$: markSplitGroups = buildSplitGroups(templateAnalysis.categories || []);
	$: activeMarkGroup =
		phoneLayout && openMarkGroupId
			? (markSplitGroups.find((group) => group.id === openMarkGroupId) ?? null)
			: null;
	function pruneMarkGroup(groups) {
		if (openMarkGroupId && !groups.some((group) => group.id === openMarkGroupId)) {
			openMarkGroupId = null;
		}
	}
	$: pruneMarkGroup(markSplitGroups);
	$: hasRunError = hasRunValidationError({
		validationError,
		wireResolution,
		positionCount: templateAnalysis.positions.length,
	});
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
		const defaults = defaultRunSettings();
		attackType = defaults.attackType;
		useHTTPS = defaults.useHTTPS;
		sharedWordlist = defaults.sharedWordlist;
		perPositionWordlists = { ...defaults.perPositionWordlists };
		harpoonPerPosition = defaults.harpoonPerPosition;
		maxConcurrent = defaults.maxConcurrent;
		trackedPositionsTemplateId = null;
		trackedPositions = [];
		trackedPositionsSig = "";
		handledRouteTemplateId = null;
		settingsOpen = true;
		inspectorTab = "run";
		mobileTab = "request";
		openMarkGroupId = null;
		openWordlistPicker = null;
		highlightRanges = [];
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
			sharedWordlist,
			perPositionWordlists,
			harpoonPerPosition,
			maxConcurrent,
		});
	}
	$: if (validationReady) {
		queueValidation(
			selectedTemplateId,
			rawTemplate,
			selectedTemplate?.Framing ?? "",
			attackType,
			useHTTPS,
			wireResolution,
			Number(maxConcurrent),
		);
	}

	function queueValidation(
		templateId,
		template,
		framing,
		type,
		https,
		resolution,
		concurrent,
	) {
		clearTimeout(validationTimer);
		validationAbort?.abort();
		const abort = (validationAbort = new AbortController());
		const request = ++validationRequest;
		validationError = "";
		validationErrorKind = "error";
		validating = !!templateId;
		if (!templateId) return;

		const wordlists = resolution.wireWordlists;
		const missingPerPos = resolution.perPosition && resolution.hasMissing;

		validationTimer = setTimeout(async () => {
			try {
				await armoryStore.validateRun(
					{
						rawTemplate: template,
						framing,
						attackType: type,
						useHTTPS: https,
						wordlists,
						maxConcurrent: concurrent,
					},
					{ signal: abort.signal },
				);
				if (request === validationRequest && missingPerPos) {
					validationError = missingWordlistError(resolution.missingCount);
					validationErrorKind = "error";
				}
			} catch (error) {
				if (request === validationRequest) {
					const formatted = formatValidationError(error, {
						attackType: type,
						wireWordlists: wordlists,
						missingCount: missingPerPos ? resolution.missingCount : 0,
					});
					validationError = formatted.text;
					validationErrorKind = formatted.kind;
				}
			} finally {
				if (request === validationRequest) validating = false;
			}
		}, 300);
	}

	$: mobileArmoryFullscreen = Boolean(openRow && $mobile && drawerMaximised);
	$: document.documentElement.classList.toggle("has-mobile-fullscreen", mobileArmoryFullscreen);
	let destroyed = false;
	onDestroy(() => {
		destroyed = true;
		clearTimeout(validationTimer);
		validationAbort?.abort();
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
		const normalized = normalizeRunSettings(selection.settings);
		selectedTemplateId = template.ID;
		selectedRunId = selection.selectedRunId;
		name = selection.templateDraft.name;
		description = selection.templateDraft.description;
		rawTemplate = selection.templateDraft.rawTemplate;
		attackType = normalized.attackType;
		useHTTPS = normalized.useHTTPS;
		sharedWordlist = normalized.sharedWordlist;
		perPositionWordlists = { ...normalized.perPositionWordlists };
		harpoonPerPosition = normalized.harpoonPerPosition;
		maxConcurrent = normalized.maxConcurrent;
		trackedPositionsTemplateId = template.ID;
		trackedPositions = analyzeTemplate(rawTemplate, template.Framing ?? "").positions;
		trackedPositionsSig = positionsSignature(trackedPositions);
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

	// True while a delete's requests are counted for its confirmation, so a
	// second click doesn't ask twice.
	let countingDelete = false;

	function reportDeletion(kind, outcome) {
		const failure = deletionFailure(kind, outcome);
		if (!failure) return;
		if (failure.error) toastError(toastStore, failure.message, failure.error);
		else notify(failure.message, failure.kind);
	}

	// Asks about a "run" or "template", which the question calls `what`, and
	// deletes it with every request it sent once confirmed.
	async function confirmDelete(kind, id, what, title, onDeleted) {
		if (countingDelete) return;
		countingDelete = true;
		let plan;
		try {
			plan = await armoryStore.planDelete(kind, id, {
				countRequests: ledgerStore.deletionCounts,
				deleteRequests: deleteTraffic,
			});
		} catch (error) {
			return reportDeletion(kind, { error });
		} finally {
			countingDelete = false;
		}
		if (destroyed || !plan) return;
		modalStore.trigger(
			confirmModal({
				title,
				body: deletionText(what, plan.counts),
				buttonTextConfirm: "Delete",
				response: async (confirmed) => {
					if (!confirmed) return;
					const outcome = await plan.confirm();
					if (outcome.error) reportDeletion(kind, outcome);
					else onDeleted();
				},
			}),
		);
	}

	function deleteTemplate() {
		if (!selectedTemplate) return;
		const { ID, Name } = selectedTemplate;
		confirmDelete("template", ID, `"${Name}"`, "Delete Template", () => {
			if (selectedTemplateId !== ID) return;
			selectedTemplateId = null;
			selectedRunId = null;
			name = "";
			description = "";
			rawTemplate = "";
		});
	}

	// Asks before a run that leaves the scope, or whose URLs Marasi couldn't
	// all check. Resolves to whether to start it.
	async function confirmScope(scope) {
		const warning = runWarning(scope);
		if (!warning) return true;
		return !destroyed && askModal(modalStore, { ...warning, buttonTextConfirm: "Start anyway" });
	}

	async function createRun(start) {
		if (!selectedTemplate || launching || validating || validationError || wireResolution.hasMissing) return;
		templateEditor?.cancelPrettify();
		launching = true;
		const templateId = selectedTemplate.ID;
		const framing = selectedTemplate.Framing ?? "";
		const wordlists = wireResolution.wireWordlists;
		try {
			const run = await armoryStore.launchRun(
				{
					templateId,
					rawTemplate,
					framing,
					attackType,
					useHTTPS,
					wordlists,
					maxConcurrent: Number(maxConcurrent),
				},
				{
					save: saveTemplate,
					start,
					confirmScope,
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

	// The draft run being checked or asked about, so a second press doesn't
	// ask twice.
	let startingRunId = null;

	async function startRun(run) {
		if (startingRunId) return;
		startingRunId = run.ID;
		try {
			if (!(await armoryStore.startRun(run.ID, { confirmScope }))) return;
			if (run.TemplateID === selectedTemplateId) selectedRunId = run.ID;
			armoryStore.selectRun(run.TemplateID, run.ID);
			notify("Run started");
		} catch (error) {
			reportError(error);
		} finally {
			startingRunId = null;
		}
	}

	// The refusals a run command can meet, in the toast's words.
	const RUN_REFUSALS = {
		run_not_in_progress: "Run is no longer in progress",
		run_not_paused: "Run is not paused",
		run_not_active: "Run has already finished",
	};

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

	function deleteRun(run) {
		confirmDelete("run", run.ID, "this run", "Delete Run", () => {
			if (selectedRunId !== run.ID) return;
			const remaining = $armoryStore.runsByTemplate[selectedTemplateId] || [];
			selectedRunId = remaining[0]?.ID ?? null;
			armoryStore.selectRun(selectedTemplateId, selectedRunId);
		});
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
		if (openMarkGroupId || openWordlistPicker) return;
		if (document.querySelector("[data-armory-popover]")) return;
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
		projectData.ensureLoaded("launchpad").catch(() => {});
		const target = runRowMenuTarget($runTraffic, row.ID);
		rowMenu = { open: true, x: event.clientX, y: event.clientY, target, number: row.Number || index + 1 };
	}

	function openGroupMenu(group, event) {
		projectData.ensureLoaded("launchpad").catch(() => {});
		const target = runRowMenuTarget($runTraffic, group.value);
		rowMenu = { open: true, x: event.clientX, y: event.clientY, target, number: null };
	}

	function openDrawerMenu(event) {
		if (!openRow) return;
		projectData.ensureLoaded("launchpad").catch(() => {});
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
		projectData.ensureLoaded("launchpad").catch(() => {});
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

	function addParameters(params) {
		highlightRanges = [];
		templateEditor?.applyChanges(buildAddChanges(rawTemplate, params));
	}

	function toggleParameter(param) {
		highlightRanges = [];
		templateEditor?.applyChanges(buildToggleChanges(rawTemplate, param));
	}

	function clearParameters() {
		highlightRanges = [];
		templateEditor?.applyChanges(buildClearChanges(rawTemplate));
	}

	function handleAttackTypeChange(nextType) {
		const next = switchAttackType(
			{ sharedWordlist, perPositionWordlists, harpoonPerPosition },
			templateAnalysis.positions,
			nextType,
		);
		attackType = next.attackType;
		sharedWordlist = next.sharedWordlist;
		perPositionWordlists = next.perPositionWordlists;
		harpoonPerPosition = next.harpoonPerPosition;
	}

	function handleHarpoonModeChange(perPos) {
		const next = switchHarpoonMode(
			{ sharedWordlist, perPositionWordlists },
			templateAnalysis.positions,
			perPos,
		);
		harpoonPerPosition = next.harpoonPerPosition;
		sharedWordlist = next.sharedWordlist;
		perPositionWordlists = next.perPositionWordlists;
	}

	function handleSetSharedWordlist(name) {
		sharedWordlist = name;
	}

	function handleSetPositionWordlist(index, name) {
		const next = { ...perPositionWordlists };
		if (!name) delete next[index];
		else next[index] = name;
		perPositionWordlists = next;
	}

	function handleSetAllPositionWordlists(name) {
		if (!name) return;
		const next = {};
		for (const p of templateAnalysis.positions) next[p.index] = name;
		perPositionWordlists = next;
	}

	function revealPosition(pos) {
		if (!pos) return;
		if (phoneLayout && mobileTab !== "request") {
			mobileTab = "request";
			tick().then(() => templateEditor?.revealRange(pos.from, pos.to));
			return;
		}
		templateEditor?.revealRange(pos.from, pos.to);
	}

	function openRunTab() {
		if (phoneLayout) mobileTab = "run";
		else inspectorTab = "run";
	}

	function openParametersTab() {
		if (phoneLayout) mobileTab = "parameters";
		else inspectorTab = "parameters";
	}

	function openMarkGroupSheet(group) {
		openWordlistPicker = null;
		openMarkGroupId = group?.id ?? null;
	}

	function closeMarkGroupSheet() {
		openMarkGroupId = null;
	}

	function openWordlistPickerSheet(request) {
		openMarkGroupId = null;
		openWordlistPicker = request;
	}

	function closeWordlistPickerSheet() {
		openWordlistPicker = null;
	}

	function onInspectorTabKeydown(event) {
		let next = null;
		if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
			next = inspectorTab === "parameters" ? "run" : "parameters";
		} else if (event.key === "Home") {
			next = "parameters";
		} else if (event.key === "End") {
			next = "run";
		}
		if (!next) return;
		event.preventDefault();
		inspectorTab = next;
		inspectorTabEls[next]?.focus?.();
	}

	function onPhoneTabKeydown(event) {
		const next = nextPhoneTab(mobileTab, event.key);
		if (!next) return;
		event.preventDefault();
		mobileTab = next;
		phoneTabEls[next]?.focus?.();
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
				if ($modalStore[0]) return;
				if (phoneLayout) mobileTab = mobileTab === "request" ? "run" : "request";
				else settingsOpen = !settingsOpen;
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
			handler: () => {
				if (phoneLayout) mobileTab = "request";
				tick().then(() => templateEditor?.focus());
			},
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
		projectData.ensureLoaded("armory").catch((err) => console.error("Loading Armory failed:", err));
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
			{#if phoneLayout}
				<div
					role="tablist"
					aria-label="Armory workspace"
					data-testid="armory-phone-tabs"
					class="grid h-9 flex-none grid-cols-3 border-b border-surface-500/30 bg-surface-50 text-xs dark:bg-surface-900"
				>
					<button
						bind:this={phoneTabEls.request}
						type="button"
						role="tab"
						id="armory-phone-tab-request"
						aria-selected={mobileTab === "request"}
						aria-controls="armory-phone-panel-request"
						tabindex={mobileTab === "request" ? 0 : -1}
						data-testid="armory-phone-tab-request"
						class="flex min-w-0 items-center justify-center gap-1.5 border-b-2 px-1.5 font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-primary-500 {mobileTab === 'request'
							? 'border-primary-500 text-primary-600 dark:text-primary-400'
							: 'border-transparent text-dim-60 hover:text-surface-900 dark:hover:text-surface-50'}"
						on:click={() => (mobileTab = "request")}
						on:keydown={onPhoneTabKeydown}
					>
						<FileCode2 size={13} class="flex-none" aria-hidden="true" />
						<span class="truncate">Request</span>
					</button>
					<button
						bind:this={phoneTabEls.parameters}
						type="button"
						role="tab"
						id="armory-phone-tab-parameters"
						aria-selected={mobileTab === "parameters"}
						aria-controls="armory-phone-panel-parameters"
						tabindex={mobileTab === "parameters" ? 0 : -1}
						data-testid="armory-phone-tab-parameters"
						class="flex min-w-0 items-center justify-center gap-1.5 border-b-2 px-1.5 font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-primary-500 {mobileTab === 'parameters'
							? 'border-primary-500 text-primary-600 dark:text-primary-400'
							: 'border-transparent text-dim-60 hover:text-surface-900 dark:hover:text-surface-50'}"
						on:click={() => (mobileTab = "parameters")}
						on:keydown={onPhoneTabKeydown}
					>
						<ListFilter size={13} class="flex-none" aria-hidden="true" />
						<span class="truncate">Params</span>
						<span
							data-testid="armory-phone-tab-parameters-count"
							class="flex-none bg-amber-500/20 px-1 font-mono text-3xs tabular-nums text-amber-700 dark:text-amber-300"
						>
							{templateAnalysis.positions.length}
						</span>
					</button>
					<button
						bind:this={phoneTabEls.run}
						type="button"
						role="tab"
						id="armory-phone-tab-run"
						aria-selected={mobileTab === "run"}
						aria-controls="armory-phone-panel-run"
						tabindex={mobileTab === "run" ? 0 : -1}
						data-testid="armory-phone-tab-run"
						class="flex min-w-0 items-center justify-center gap-1.5 border-b-2 px-1.5 font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-primary-500 {mobileTab === 'run'
							? 'border-primary-500 text-primary-600 dark:text-primary-400'
							: 'border-transparent text-dim-60 hover:text-surface-900 dark:hover:text-surface-50'}"
						on:click={() => (mobileTab = "run")}
						on:keydown={onPhoneTabKeydown}
					>
						<Sliders size={13} class="flex-none" aria-hidden="true" />
						<span class="truncate">Run</span>
						{#if hasRunError}
							<span
								data-testid="armory-phone-tab-run-error"
								class="h-1.5 w-1.5 flex-none rounded-full bg-error-500"
								title={validationError || missingWordlistError(wireResolution.missingCount)}
								aria-hidden="true"
							></span>
							<span class="sr-only">Run configuration has a validation error</span>
						{/if}
					</button>
				</div>
			{/if}
			<!-- Desktop: Request editor + two-tab right inspector. Phone (<= 40rem):
			     3-pane horizontal swipePanes track (Request | Params | Run) keeping
			     the single TemplateEditor instance alive across resize. -->
			<div
				class={phoneLayout
					? "armory-phone-pager relative min-h-0 flex-1 overflow-hidden"
					: "armory-editor-area flex min-h-0 flex-1 flex-col lg:flex-row"}
				style={phoneLayout ? `--tab-index: ${mobileTabIndex}` : undefined}
				data-testid={phoneLayout ? "armory-phone-pager" : undefined}
				use:swipePanes={{
					index: mobileTabIndex,
					count: ARMORY_PHONE_TABS.length,
					enabled: () => phoneLayout,
					takes: armoryPagerTakes,
					pullLeft: armoryDock?.pullHandoff,
					onChange: (next) => (mobileTab = ARMORY_PHONE_TABS[next]),
				}}
			>
				<div class={phoneLayout ? "armory-phone-track absolute inset-y-0 flex w-[300%]" : "contents"}>
					<section
						id={phoneLayout ? "armory-phone-panel-request" : undefined}
						role={phoneLayout ? "tabpanel" : undefined}
						aria-labelledby={phoneLayout ? "armory-phone-tab-request" : undefined}
						aria-hidden={phoneLayout ? mobileTab !== "request" : undefined}
						inert={(phoneLayout && mobileTab !== "request") || undefined}
						data-phone-pane={phoneLayout ? "request" : undefined}
						class={phoneLayout
							? "armory-phone-pane flex h-full w-1/3 flex-none flex-col"
							: "min-h-24 min-w-0 flex-1"}
					>
						<TemplateEditor
							bind:this={templateEditor}
							id={selectedTemplateId}
							bind:value={rawTemplate}
							framing={selectedTemplate.Framing ?? ""}
							analysis={templateAnalysis}
							{highlightRanges}
							context={drawerOpen ? "armory.drawer" : "armory.page"}
							onOpenMarkGroup={phoneLayout ? openMarkGroupSheet : null}
							activeMarkGroupId={openMarkGroupId}
						/>
					</section>
					<section
						data-testid="armory-inspector"
						class={phoneLayout
							? "contents"
							: `armory-run-settings flex flex-none flex-col border-t border-surface-500/30 lg:border-l lg:border-t-0 ${settingsOpen ? "lg:w-96" : "lg:w-9"}`}
					>
						{#if phoneLayout || settingsOpen}
							{#if !phoneLayout}
								<div class="flex h-8 flex-none items-stretch border-b border-surface-500/30 bg-surface-50 text-xs dark:bg-surface-900">
									<div
										role="tablist"
										aria-label="Armory inspector"
										class="flex min-w-0 flex-1 items-stretch"
									>
										<button
											bind:this={inspectorTabEls.parameters}
											type="button"
											role="tab"
											id="armory-tab-parameters"
											aria-selected={inspectorTab === "parameters"}
											aria-controls="armory-panel-parameters"
											tabindex={inspectorTab === "parameters" ? 0 : -1}
											data-testid="armory-tab-parameters"
											class="flex min-w-0 flex-1 items-center justify-center gap-1.5 border-b-2 px-2 font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-primary-500 {inspectorTab === 'parameters'
												? 'border-primary-500 text-primary-600 dark:text-primary-400'
												: 'border-transparent text-dim-60 hover:text-surface-900 dark:hover:text-surface-50'}"
											on:click={() => (inspectorTab = "parameters")}
											on:keydown={onInspectorTabKeydown}
										>
											<ListFilter size={13} class="flex-none" aria-hidden="true" />
											<span class="truncate">Parameters</span>
											<span
												data-testid="armory-tab-parameters-count"
												class="flex-none bg-amber-500/20 px-1 font-mono text-3xs tabular-nums text-amber-700 dark:text-amber-300"
											>
												{templateAnalysis.positions.length}
											</span>
										</button>
										<button
											bind:this={inspectorTabEls.run}
											type="button"
											role="tab"
											id="armory-tab-run"
											aria-selected={inspectorTab === "run"}
											aria-controls="armory-panel-run"
											tabindex={inspectorTab === "run" ? 0 : -1}
											data-testid="armory-tab-run"
											class="flex min-w-0 flex-1 items-center justify-center gap-1.5 border-b-2 px-2 font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-primary-500 {inspectorTab === 'run'
												? 'border-primary-500 text-primary-600 dark:text-primary-400'
												: 'border-transparent text-dim-60 hover:text-surface-900 dark:hover:text-surface-50'}"
											on:click={() => (inspectorTab = "run")}
											on:keydown={onInspectorTabKeydown}
										>
											<Sliders size={13} class="flex-none" aria-hidden="true" />
											<span class="truncate">Run & Wordlists</span>
											{#if hasRunError}
												<span
													data-testid="armory-tab-run-error"
													class="h-1.5 w-1.5 flex-none rounded-full bg-error-500"
													title={validationError || missingWordlistError(wireResolution.missingCount)}
													aria-hidden="true"
												></span>
												<span class="sr-only">Run configuration has a validation error</span>
											{/if}
										</button>
									</div>
									<button
										type="button"
										data-testid="armory-inspector-toggle"
										class="flex flex-none items-center justify-center border-l border-surface-500/25 px-2 text-dim-65 hover:bg-surface-200/60 hover:text-surface-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-primary-500 dark:hover:bg-surface-800 dark:hover:text-surface-50"
										aria-expanded={true}
										aria-label="Hide run settings"
										title="Hide run settings"
										on:click={() => (settingsOpen = false)}
									>
										<ChevronRight size={13} class="hidden lg:block" aria-hidden="true" />
										<ChevronDown size={13} class="lg:hidden" aria-hidden="true" />
									</button>
								</div>
							{/if}
							<div class={phoneLayout ? "contents" : "armory-run-body flex max-h-80 min-h-0 flex-col lg:max-h-none lg:flex-1"}>
								<div
									id={phoneLayout ? "armory-phone-panel-parameters" : "armory-panel-parameters"}
									role="tabpanel"
									aria-labelledby={phoneLayout ? "armory-phone-tab-parameters" : "armory-tab-parameters"}
									aria-hidden={phoneLayout ? mobileTab !== "parameters" : undefined}
									inert={(phoneLayout && mobileTab !== "parameters") || undefined}
									data-phone-pane={phoneLayout ? "parameters" : undefined}
									class={phoneLayout
										? "armory-phone-pane flex h-full w-1/3 flex-none flex-col"
										: inspectorTab === "parameters"
											? "flex min-h-0 flex-1 flex-col"
											: "hidden"}
								>
									<ParametersPanel
										templateId={selectedTemplateId}
										analysis={templateAnalysis}
										onAdd={addParameters}
										onToggle={toggleParameter}
										onClear={clearParameters}
										onHover={(ranges) => (highlightRanges = ranges)}
										onConfigureRun={openRunTab}
									/>
								</div>
								<div
									id={phoneLayout ? "armory-phone-panel-run" : "armory-panel-run"}
									role="tabpanel"
									aria-labelledby={phoneLayout ? "armory-phone-tab-run" : "armory-tab-run"}
									aria-hidden={phoneLayout ? mobileTab !== "run" : undefined}
									inert={(phoneLayout && mobileTab !== "run") || undefined}
									data-phone-pane={phoneLayout ? "run" : undefined}
									class={phoneLayout
										? "armory-phone-pane flex h-full w-1/3 flex-none flex-col"
										: inspectorTab === "run"
											? "flex min-h-0 flex-1 flex-col"
											: "hidden"}
								>
									<RunSettings
										{attackType}
										bind:useHTTPS
										{sharedWordlist}
										{perPositionWordlists}
										{harpoonPerPosition}
										bind:maxConcurrent
										positions={templateAnalysis.positions}
										wordlists={$armoryStore.wordlists}
										{wireResolution}
										{launching}
										{validating}
										{validationError}
										{validationErrorKind}
										onAttackTypeChange={handleAttackTypeChange}
										onHarpoonModeChange={handleHarpoonModeChange}
										onSetSharedWordlist={handleSetSharedWordlist}
										onSetPositionWordlist={handleSetPositionWordlist}
										onSetAllPositionWordlists={handleSetAllPositionWordlists}
										onHoverPosition={(ranges) => (highlightRanges = ranges)}
										onRevealPosition={revealPosition}
										onPickParameters={openParametersTab}
										onOpenPicker={phoneLayout ? openWordlistPickerSheet : null}
										onLaunch={() => createRun(true)}
										onDraft={() => createRun(false)}
									/>
								</div>
							</div>
						{:else}
							<button
								type="button"
								data-testid="armory-inspector-toggle"
								class="flex flex-none items-center gap-1.5 bg-surface-50 px-3 py-1.5 text-left text-xs font-bold hover:bg-surface-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-1px] focus-visible:outline-primary-500 dark:bg-surface-900 dark:hover:bg-surface-800 lg:h-full lg:flex-col lg:px-0 lg:py-2"
								aria-expanded={false}
								title="Show run settings"
								on:click={() => (settingsOpen = true)}
							>
								<ChevronRight size={13} aria-hidden="true" />
								<span class="lg:[writing-mode:vertical-rl]">Run settings</span>
							</button>
						{/if}
					</section>
				</div>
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

{#if phoneLayout && activeMarkGroup}
	<ParameterCategorySheet
		group={activeMarkGroup}
		onAdd={addParameters}
		onToggle={toggleParameter}
		on:close={closeMarkGroupSheet}
	/>
{/if}

{#if phoneLayout && openWordlistPicker}
	<WordlistPicker
		sheet
		wordlists={$armoryStore.wordlists}
		selected={openWordlistPicker.selected}
		defaultLabel={openWordlistPicker.defaultLabel}
		allowClear={openWordlistPicker.allowClear}
		clearLabel={openWordlistPicker.clearLabel}
		title={openWordlistPicker.title}
		on:select={(e) => {
			openWordlistPicker?.onSelect?.(e.detail);
			closeWordlistPickerSheet();
		}}
		on:close={closeWordlistPickerSheet}
	/>
{/if}

<style>
	/* Phone 3-pane horizontal pager (mobile <= 40rem): the track sits one
	   pane-width left per tab and follows the finger by paneSwipe.js's
	   --swipe-dx, with no transition while it drags. Each pane resets
	   --swipe-dx and paints an opaque surface so Android's WebView leaves
	   zero stale pixels. Scoped strictly under html.mobile. */
	:global(html.mobile .armory-phone-pager) {
		touch-action: pan-y;
	}
	:global(html.mobile .armory-phone-track) {
		left: calc(var(--tab-index, 0) * -100% + var(--swipe-dx, 0px));
		transition: left 220ms cubic-bezier(0.22, 1, 0.36, 1);
	}
	:global(html.mobile .armory-phone-pager[data-swiping] > .armory-phone-track) {
		transition: none;
	}
	:global(html.mobile .armory-phone-pane) {
		--swipe-dx: 0px;
		background-color: rgb(var(--color-surface-50));
	}
	:global(html.mobile.dark .armory-phone-pane) {
		background-color: rgb(var(--color-surface-900));
	}
	/* Tablet mobile (> 40rem, stacked below lg): the inspector shrinks and
	   scrolls instead of spilling under the Traffic panel. */
	:global(html.mobile .armory-run-settings) {
		flex-shrink: 1;
		min-height: 0;
	}
</style>
