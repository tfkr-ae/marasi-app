<script>
	// The header every sidebar (Dock) draws above its rows, so the sidebars
	// share one layout and the same core controls:
	//
	//   title bar   the title and count, the tools, the compact actions (+)
	//               in the primary variant, then the dock's collapse button
	//   search      every sidebar has one, the same size
	//   actions     labelled actions (New finding, Forward n), side by side
	//   controls    a page's own switches (the `controls` slot)
	//   segments    one segmented filter (All / Matching, the statuses)
	//
	// The title never truncates: the tools that don't fit beside it at the
	// dock's width and the text size move into a ⋯ menu, the last first.
	import { getContext, onDestroy, tick } from "svelte";
	import { modeCurrent } from "@skeletonlabs/skeleton";
	import { Check, ChevronRight, LoaderCircle, MoreHorizontal, PanelLeftClose, Search, X } from "lucide-svelte";
	import { primaryVariant, tertiaryVariant } from "../launchpad/format.js";
	import { observeSize } from "../observeSize.js";
	import { pageSheet } from "../overlayIsolation.js";
	import { textScale } from "../../stores/textSizeStore.js";
	import { activateTool, activeToolMenu, CLOSED_MENUS, fitTools, nextMenuIndex, syncMenus, toggleOverflow } from "./dockHeader.js";

	export let title = "";
	/** The count beside the title, or null for none. */
	export let count = null;
	/** A line under the title bar, with a spinner (the sitemap still building). */
	export let status = null;
	export let statusTitle = "";
	export let searchValue = "";
	export let searchPlaceholder = "Search…";
	export let searchLabel = searchPlaceholder;
	/** The search input's class, for a page's own hooks. */
	export let searchClass = "";
	export let onSearch = (value) => {};
	export let onSearchKeydown = (event) => {};
	/** The search input, focused by the dock strip's search button. */
	export let searchInput = null;
	/**
	 * [{ label, icon, onClick, compact, tone, disabled, title, ariaLabel, id, class }]:
	 * compact ones are an icon in the title bar, the rest labelled buttons.
	 */
	export let actions = [];
	/**
	 * [{ label, icon, onClick, pressed, disabled, title, class, menu }]
	 * When `menu` ({ ariaLabel, sections: [{ id, label, value, onChange, options }] })
	 * is set, clicking the tool (in the bar or inside ⋯) opens a radio popover.
	 */
	export let tools = [];
	/** { label, value, onChange, class, options: [{ key, label, count, disabled, title }] } */
	export let segments = null;

	const dock = getContext("dock");
	$: primary = primaryVariant($modeCurrent);
	$: tertiary = tertiaryVariant($modeCurrent);
	$: compact = actions.filter((a) => a.compact);
	$: labelled = actions.filter((a) => !a.compact);

	let barWidth = 0;
	let titleWidth = 0;
	// A button's width, read from the collapse button: mobile's are larger.
	let iconWidth = 0;
	$: rem = 16 * ($textScale || 1);
	$: shown =
		barWidth && iconWidth
			? fitTools({ barWidth, titleWidth, rem, icon: iconWidth, tools: tools.length, compact: compact.length })
			: tools.length;
	$: barTools = tools.slice(0, shown);
	$: menuTools = tools.slice(shown);

	let menus = CLOSED_MENUS;
	let titlebarEl;
	let menuEl;
	let toolMenuEl;
	$: menus = syncMenus(menus, { barTools, menuTools });
	$: openTool = activeToolMenu(menus, tools);
	$: anyMenuOpen = menus.overflowOpen || Boolean(openTool);
	$: overflowActive = menus.overflowOpen || menuTools.some((t) => t.pressed || (t.menu && menus.toolMenu === t.label));

	const closeOnPointerDown = (event) => {
		const target = event.target;
		if (menus.overflowOpen && !menuEl?.contains(target)) {
			menus = { ...menus, overflowOpen: false };
		}
		if (menus.toolMenu) {
			const inPopover = toolMenuEl?.contains(target);
			const onTrigger = target?.closest?.("[data-dock-tool-menu]")?.dataset?.dockToolMenu === menus.toolMenu;
			if (!inPopover && !onTrigger) menus = { ...menus, toolMenu: null };
		}
	};
	const closeOnKeydown = (event) => {
		if (event.key !== "Escape" || !anyMenuOpen) return;
		event.preventDefault();
		event.stopPropagation();
		const wasTool = menus.toolMenu;
		menus = CLOSED_MENUS;
		const trigger = wasTool
			? titlebarEl?.querySelector(`[data-dock-tool-menu="${CSS.escape(wasTool)}"]`) ?? menuEl?.querySelector("button")
			: menuEl?.querySelector("button");
		trigger?.focus?.();
	};

	let listeningMenus = false;
	$: if (typeof window !== "undefined") {
		if (anyMenuOpen && !listeningMenus) {
			listeningMenus = true;
			window.addEventListener("pointerdown", closeOnPointerDown, true);
			window.addEventListener("keydown", closeOnKeydown, true);
		} else if (!anyMenuOpen && listeningMenus) {
			listeningMenus = false;
			window.removeEventListener("pointerdown", closeOnPointerDown, true);
			window.removeEventListener("keydown", closeOnKeydown, true);
		}
	}
	onDestroy(() => {
		if (listeningMenus && typeof window !== "undefined") {
			listeningMenus = false;
			window.removeEventListener("pointerdown", closeOnPointerDown, true);
			window.removeEventListener("keydown", closeOnKeydown, true);
		}
	});

	function enabledToolMenuItems() {
		if (!toolMenuEl) return [];
		return [...toolMenuEl.querySelectorAll('[role="menuitemradio"]:not(:disabled)')];
	}

	function focusToolMenuInitial() {
		const items = enabledToolMenuItems();
		if (!items.length) return;
		const initial = items.find((item) => item.getAttribute("aria-checked") === "true") ?? items[0];
		initial.focus();
	}

	function onToolMenuKeydown(event) {
		const items = enabledToolMenuItems();
		const next = nextMenuIndex(items.length, items.indexOf(document.activeElement), event.key);
		if (next < 0) return;
		event.preventDefault();
		event.stopPropagation();
		items[next].focus();
	}

	async function runTool(tool, fromOverflow = false) {
		const prevTool = menus.toolMenu;
		const result = activateTool(menus, tool, { fromOverflow });
		menus = result.state;
		if (result.runClick) tool.onClick?.();
		if (menus.toolMenu && menus.toolMenu !== prevTool) {
			await tick();
			focusToolMenuInitial();
		}
	}

	function clear() {
		onSearch("");
		searchInput?.focus();
	}
</script>

<header class="dock-header flex-none border-b border-surface-500/30 text-xs">
	<div
		class="dock-titlebar relative flex h-9 items-center gap-1 pl-3 pr-1"
		bind:this={titlebarEl}
		use:observeSize={{ onWidth: (w) => (barWidth = w) }}
	>
		<h2 class="dock-title flex-none whitespace-nowrap text-sm font-bold" use:observeSize={{ onWidth: (w) => (titleWidth = w) }}>
			{title}{#if count !== null}<span class="dock-count ml-1.5 text-2xs font-normal opacity-50">{count}</span>{/if}
		</h2>
		<span class="min-w-0 flex-1"></span>
		{#each barTools as tool}
			<button
				type="button"
				class="dock-icon {tool.class ?? ''}"
				class:dock-icon-pressed={tool.pressed || (tool.menu && menus.toolMenu === tool.label)}
				title={tool.title ?? tool.label}
				aria-label={tool.label}
				aria-pressed={tool.menu ? undefined : (tool.pressed ?? undefined)}
				aria-haspopup={tool.menu ? "menu" : undefined}
				aria-expanded={tool.menu ? menus.toolMenu === tool.label : undefined}
				data-dock-tool-menu={tool.menu ? tool.label : undefined}
				disabled={tool.disabled}
				on:click={() => runTool(tool, false)}><svelte:component this={tool.icon} size={14} aria-hidden="true" /></button
			>
		{/each}
		{#if menuTools.length}
			<div class="relative" bind:this={menuEl}>
				<button
					type="button"
					class="dock-icon"
					class:dock-icon-pressed={overflowActive}
					title="More"
					aria-label="More"
					aria-haspopup="menu"
					aria-expanded={menus.overflowOpen}
					on:click={() => (menus = toggleOverflow(menus))}><MoreHorizontal size={15} aria-hidden="true" /></button
				>
				{#if menus.overflowOpen}
					<div
						class="dock-menu absolute right-0 top-full z-50 mt-1 min-w-[12rem] border border-surface-500/30 bg-surface-50 py-1 shadow-xl dark:bg-surface-800"
						role="menu"
						use:pageSheet={() => (menus = CLOSED_MENUS)}
					>
						{#each menuTools as tool}
							<button
								type="button"
								class="flex w-full items-center gap-2 px-3 py-1.5 text-xs hover:bg-surface-500/15 disabled:opacity-40 {tool.class ?? ''}"
								role="menuitem"
								aria-label={tool.label}
								aria-haspopup={tool.menu ? "menu" : undefined}
								disabled={tool.disabled}
								on:click={() => runTool(tool, true)}
							>
								<svelte:component this={tool.icon} size={14} aria-hidden="true" class="opacity-70" />
								<span class="flex-1 text-left">{tool.label}</span>
								{#if tool.pressed}<Check size={13} aria-hidden="true" />{/if}
								{#if tool.menu}<ChevronRight size={13} aria-hidden="true" class="text-dim-60" />{/if}
							</button>
						{/each}
					</div>
				{/if}
			</div>
		{/if}
		{#if openTool?.menu}
			<div
				bind:this={toolMenuEl}
				class="dock-tool-menu absolute right-1 top-full z-50 mt-1 w-[13rem] max-w-[calc(100%-0.5rem)] border border-surface-500/30 bg-surface-50 py-1 text-xs shadow-xl focus:outline-none dark:bg-surface-800"
				role="menu"
				tabindex="-1"
				aria-label={openTool.menu.ariaLabel ?? openTool.label}
				use:pageSheet={() => (menus = CLOSED_MENUS)}
				on:keydown={onToolMenuKeydown}
			>
				{#each openTool.menu.sections as section, sectionIndex (section.id)}
					<div
						class={sectionIndex > 0 ? "mt-1 border-t border-surface-500/20 pt-1" : ""}
						role="group"
						aria-label={section.label}
					>
						<div class="px-3 pb-1 pt-1 text-3xs font-bold uppercase tracking-wider text-dim-50">
							{section.label}
						</div>
						{#each section.options as option (option.value)}
							{@const checked = option.value === section.value}
							<button
								type="button"
								class="dock-tool-option flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs enabled:hover:bg-surface-500/15 disabled:cursor-not-allowed disabled:text-dim-45"
								role="menuitemradio"
								aria-checked={checked}
								disabled={option.disabled}
								title={option.hint || option.title || undefined}
								on:click={() => !option.disabled && section.onChange(option.value)}
							>
								<span class="flex w-3.5 flex-none items-center justify-center">
									{#if checked}<Check size={12} aria-hidden="true" />{/if}
								</span>
								<span class="min-w-0 flex-1">
									<span class="block truncate">{option.label}</span>
									{#if option.disabled && option.hint}
										<span class="block truncate text-3xs">{option.hint}</span>
									{/if}
								</span>
							</button>
						{/each}
					</div>
				{/each}
			</div>
		{/if}
		{#each compact as action}
			<button
				type="button"
				id={action.id}
				class="dock-icon dock-icon-filled ml-0.5 {primary} {action.class ?? ''}"
				title={action.title ?? action.label}
				aria-label={action.ariaLabel ?? action.label}
				disabled={action.disabled}
				on:click={action.onClick}><svelte:component this={action.icon} size={15} aria-hidden="true" /></button
			>
		{/each}
		<span class="mx-0.5 h-4 w-px flex-none bg-surface-500/30"></span>
		<button
			type="button"
			use:observeSize={{ onWidth: (w) => (iconWidth = w) }}
			class="dock-icon dock-collapse"
			title="Collapse"
			aria-label={dock?.collapseLabel ?? "Collapse sidebar"}
			on:click={() => dock?.collapse()}><PanelLeftClose size={14} aria-hidden="true" /></button
		>
	</div>
	{#if status}
		<p class="dock-status flex items-center gap-1 px-3 pb-2 text-2xs text-warning-800 dark:text-warning-400" title={statusTitle}>
			<LoaderCircle size={11} aria-hidden="true" class="animate-spin" />{status}
		</p>
	{/if}
	<div class="space-y-2 px-3 pb-3">
		<div class="dock-search field-box flex h-8 items-center gap-2 bg-surface-500/10 px-2.5">
			<Search size={13} aria-hidden="true" class="flex-none opacity-60" />
			<input
				bind:this={searchInput}
				name="dock-search"
				autocomplete="off"
				class="min-w-0 flex-1 border-0 bg-transparent p-0 text-xs focus:ring-0 {searchClass}"
				placeholder={searchPlaceholder}
				aria-label={searchLabel}
				value={searchValue}
				on:input={(e) => onSearch(e.currentTarget.value)}
				on:keydown={onSearchKeydown}
			/>
			{#if searchValue}
				<button type="button" class="flex-none opacity-60 hover:opacity-100" aria-label="Clear the search" on:click={clear}><X size={12} aria-hidden="true" /></button>
			{/if}
		</div>
		{#if labelled.length}
			<div class="dock-actions flex gap-2">
				{#each labelled as action}
					<button
						type="button"
						id={action.id}
						class="btn btn-sm h-8 flex-1 {action.tone === 'tertiary' ? tertiary : primary} {action.class ?? ''}"
						title={action.title ?? action.label}
						aria-label={action.ariaLabel}
						disabled={action.disabled}
						on:click={action.onClick}><svelte:component this={action.icon} size={13} aria-hidden="true" class="mr-1" />{action.label}</button
					>
				{/each}
			</div>
		{/if}
		<slot name="controls" />
		{#if segments}
			<div class="dock-segments flex bg-surface-500/10 text-2xs {segments.class ?? ''}" role="group" aria-label={segments.label}>
				{#each segments.options as option}
					<button
						type="button"
						class="h-7 flex-1 whitespace-nowrap px-2 disabled:cursor-not-allowed disabled:opacity-40 {segments.value === option.key
							? primary
							: 'hover:bg-surface-500/10'}"
						aria-pressed={segments.value === option.key}
						disabled={option.disabled}
						title={option.title ?? ""}
						on:click={() => segments.onChange(option.key)}
						>{option.label}{#if option.count !== undefined}<span class="ml-1 opacity-70">{option.count}</span>{/if}</button
					>
				{/each}
			</div>
		{/if}
	</div>
</header>

<style>
	.dock-search:focus-within {
		box-shadow: inset 0 -2px 0 rgb(var(--color-primary-500));
	}
	.dock-icon {
		display: inline-flex;
		flex: none;
		align-items: center;
		justify-content: center;
		width: 1.75rem;
		height: 1.75rem;
		opacity: 0.6;
	}
	.dock-icon:hover:not(:disabled):not(.dock-icon-filled) {
		opacity: 1;
		background: rgb(var(--color-surface-500) / 0.15);
	}
	.dock-icon:disabled {
		opacity: 0.25;
	}
	.dock-icon-pressed {
		opacity: 1;
		color: rgb(var(--color-primary-500));
		background: rgb(var(--color-primary-500) / 0.12);
	}
	.dock-icon-filled {
		opacity: 1;
	}
	/* The mobile layout (html.mobile, lib/platform.js): the same controls,
	   big enough to tap. */
	:global(html.mobile) .dock-titlebar {
		height: 2.75rem;
	}
	:global(html.mobile) .dock-icon {
		width: 2.25rem;
		height: 2.25rem;
		opacity: 0.8;
	}
	:global(html.mobile) .dock-icon :global(svg) {
		width: 18px;
		height: 18px;
	}
	:global(html.mobile) .dock-search,
	:global(html.mobile) .dock-actions > :global(.btn) {
		height: 2.5rem;
	}
	:global(html.mobile) .dock-segments > button {
		height: 2.25rem;
	}
	:global(html.mobile) .dock-menu > button,
	:global(html.mobile) .dock-tool-option {
		padding: 0.75rem 1rem;
		font-size: 0.875rem;
	}
</style>
