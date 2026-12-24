<script context="module">
	// One shared passive pointer tracker across all mounted MarasiMenu
	// instances (2-3 per page), storing plain coordinates without string
	// allocations on every mousemove.
	let sharedPointerX = null;
	let sharedPointerY = null;
	let pointerTrackers = 0;
	function onSharedMouseMove(event) {
		sharedPointerX = event.screenX;
		sharedPointerY = event.screenY;
	}
	function retainPointerTracker() {
		if (typeof window === "undefined") return () => {};
		if (pointerTrackers++ === 0) {
			window.addEventListener("mousemove", onSharedMouseMove, { capture: true, passive: true });
		}
		return () => {
			if (--pointerTrackers === 0) {
				window.removeEventListener("mousemove", onSharedMouseMove, true);
			}
		};
	}
</script>

<script>
	// The Marasi menu (⌘K) with menu groups. menuModel.js builds the menu and
	// answers which entry a key picks and what a search matches; this draws
	// it and keeps the open group, the search text and the highlight. Every
	// shortcut works with the menu open: the dispatcher sees it first, closes
	// the menu and runs the action (app.js installMenuShortcuts), so every key
	// the menu shows is the action's real one. ⌥ (Alt on Windows/Linux) + a
	// menu letter opens a group. Typing searches.
	import { onMount, tick } from "svelte";
	import { ChevronRight, CornerDownLeft, Search, X } from "lucide-svelte";
	import {
		globalMenuEntries,
		menuDispatcher,
		menuPalettes,
	} from "../../keybindings/app.js";
	import { bindingFromEvent, formatBinding } from "../../keybindings/keys.js";
	import { buildMenu, entryForKey, isReservedKey, searchMenu } from "./menuModel.js";
	import { groupIcon, groupTone, NEUTRAL_TONE } from "./groupStyle.js";
	import MenuKeys from "./MenuKeys.svelte";
	import { MOBILE_GROUP_DESCRIPTIONS, mobile, mobileCheck } from "../../platform.js";

	// The page's entries: { actionId, icon }, optionally with a live name,
	// subtitle or keywords. Text not given comes from the catalog. An entry
	// without an actionId (an extension menu item that declares no action) is
	// listed, keyed by its name, and runs nothing. The Marasi section lists
	// the global entries GlobalMenu publishes. The global tier passes no page
	// entries, so it shows only that section. An entry with `offered`, a function,
	// is listed only when that says yes as the menu opens.
	export let pageEntries = [];
	// The page section's heading, in the primary colour.
	export let pageName = "";
	// Menu-context tier: the menu shortcut opens the most specific mounted
	// menu (overlay, then page, then global).
	export let paletteTier = "global";

	let dialog;
	let input;
	let menuOpen = false;
	let query = "";
	let groupId = null;
	let active = 0;
	let letterHeld = false;
	let missedKey = "";
	let missedTimer;
	// A group's description, as the mobile app words it where it differs.
	const describe = (group, isMobile) => (isMobile && MOBILE_GROUP_DESCRIPTIONS[group.id]) || group.description;
	let onMobile = false;
	mobileCheck.then((isMobile) => (onMobile = isMobile));

	const offeredNow = (entries) => entries.filter((entry) => entry.offered?.() ?? true);
	$: shownEntries = menuOpen ? offeredNow(pageEntries) : [];

	export async function toggle() {
		if (dialog.open) return close();
		query = "";
		groupId = null;
		active = 0;
		letterHeld = false;
		lastPointerX = sharedPointerX;
		lastPointerY = sharedPointerY;
		menuOpen = true;
		// iOS: the search box stays read-only, so no keyboard, until it is
		// tapped (unlockSearch); the dialog focuses itself (focusSelfOnMobile).
		if (onMobile) input.readOnly = true;
		dialog.showModal();
		if (onMobile) return;
		await tick();
		input?.focus();
	}
	// On iOS the dialog focuses itself when it opens, not the search box (or
	// the list, which scrolled the search box away). Set as an attribute: the
	// dialog reads it when it opens.
	const focusSelfOnMobile = (node) => {
		mobileCheck.then((isMobile) => isMobile && node.setAttribute("autofocus", ""));
	};
	// The tap that unlocks the search box focuses it, raising the keyboard.
	function unlockSearch() {
		if (!input.readOnly) return;
		input.readOnly = false;
		input.focus();
	}
	function close() {
		if (dialog?.open) dialog.close();
		menuOpen = false;
	}

	// The menu opens under a still pointer, and the WebView reports a
	// mousemove for it; only a pointer that has really moved since the menu
	// opened moves the highlight, from its first move on.
	let lastPointerX = null;
	let lastPointerY = null;
	function hover(event, index) {
		const moved =
			lastPointerX === null
				? Boolean(event.movementX || event.movementY)
				: lastPointerX !== event.screenX || lastPointerY !== event.screenY;
		lastPointerX = event.screenX;
		lastPointerY = event.screenY;
		if (moved) active = index;
	}

	$: platform = $menuDispatcher.platform;
	// ⌥ on every platform, as the key badges print it (formatBinding).
	const letterName = "⌥";
	$: menu = menuOpen
		? buildMenu({
				catalog: $menuDispatcher.catalog,
				pageEntries: shownEntries,
				globalEntries: $globalMenuEntries,
				bindingsFor: $menuDispatcher.bindingsFor,
				platform,
				letters: $menuDispatcher.letters,
			})
		: { sections: [] };
	$: group = groupId ? menu.sections.flatMap((s) => s.groups).find((g) => g.id === groupId) : null;
	$: searching = query.trim() !== "";

	// The drawn rows: section headings and rows at the top, else the
	// matches at the open level.
	$: rows = !menuOpen
		? []
		: searching || group
			? searchMenu(menu, { group: groupId, query })
			: menu.sections.flatMap((section) => [
					{ heading: section.scope === "page" ? pageName : "Marasi", scope: section.scope },
					...section.rows,
				]);
	$: selectable = rows.filter((row) => !row.heading);
	$: indexOf = new Map(selectable.map((row, i) => [row, i]));
	$: query, groupId, (active = 0);
	$: current = selectable[active];

	const rowKey = (row) =>
		row.heading !== undefined
			? `h:${row.scope}:${row.heading}`
			: row.kind === "group"
				? `g:${row.id}`
				: `a:${row.actionId ?? row.name}`;

	function openGroup(id) {
		groupId = id;
		query = "";
		active = 0;
		input?.focus();
	}

	function pick(row) {
		if (!row) return;
		if (row.kind === "group") return openGroup(row.id);
		close();
		if (row.actionId) menuDispatcher.run(row.actionId);
	}

	function missed(binding) {
		missedKey = binding;
		clearTimeout(missedTimer);
		missedTimer = setTimeout(() => (missedKey = ""), 900);
	}

	const MODIFIER_KEYS = new Set(["meta", "control", "shift", "alt", "os"]);

	async function onKeydown(event) {
		const key = event.key?.toLowerCase();
		if (key === "alt") letterHeld = true;
		// The dispatcher has already run any key an action is bound to; what
		// reaches here is ⌥ + a menu letter, or a ⌘ key of an entry whose
		// context isn't live.
		const menuModifier = event.metaKey || event.ctrlKey || event.altKey;
		if (menuModifier && !searching && !MODIFIER_KEYS.has(key)) {
			const binding = bindingFromEvent(event);
			// Reserved keys pass through untouched: the menu shortcut reaches
			// the dispatcher, which closes the menu, and ⌘Q and ⌘H reach macOS.
			if (!binding || isReservedKey(menu, binding)) return;
			event.preventDefault();
			event.stopPropagation();
			const entry = entryForKey(menu, { group: groupId, query, binding });
			if (entry) pick(entry);
			else missed(binding);
			return;
		}
		if (event.key === "ArrowDown") {
			event.preventDefault();
			active = (active + 1) % Math.max(1, selectable.length);
		} else if (event.key === "ArrowUp") {
			event.preventDefault();
			active = (active - 1 + selectable.length) % Math.max(1, selectable.length);
		} else if (event.key === "Enter") {
			event.preventDefault();
			pick(current);
		} else if (
			event.key === "ArrowRight" &&
			current?.kind === "group" &&
			input.selectionStart === query.length
		) {
			event.preventDefault();
			pick(current);
		} else if ((event.key === "Backspace" || event.key === "ArrowLeft") && query === "" && groupId) {
			event.preventDefault();
			groupId = null;
		}
		await tick();
		dialog?.querySelector("[data-menu-active]")?.scrollIntoView({ block: "nearest" });
	}
	function onKeyup(event) {
		if (event.key?.toLowerCase() === "alt") letterHeld = false;
	}

	// A backdrop click targets the dialog itself. A row's click also bubbles
	// here, after opening a group has already re-rendered and re-centred the
	// smaller dialog, so its point may lie outside the new box: only the
	// dialog's own clicks count.
	function handleClickOutside(event) {
		if (event.target !== dialog) return;
		const rect = dialog.getBoundingClientRect();
		if (
			event.clientX < rect.left ||
			event.clientX > rect.right ||
			event.clientY < rect.top ||
			event.clientY > rect.bottom
		) {
			close();
		}
	}

	function toneOf(row) {
		if (row.kind === "group") return groupTone(row);
		return row.group ? groupTone(row.group) : NEUTRAL_TONE;
	}

	// The highlighted action's bindings besides its menu key, for the footer.
	$: otherBindings =
		current && current.kind !== "group" && current.actionId
			? $menuDispatcher.bindingsFor(current.actionId).filter((binding) => binding !== current.menuKey)
			: [];

	onMount(() => {
		const unregister = menuPalettes.register(paletteTier, { toggle });
		const releasePointer = retainPointerTracker();
		return () => {
			unregister();
			releasePointer();
		};
	});
</script>

<!-- svelte-ignore a11y-click-events-have-key-events -->
<!-- svelte-ignore a11y-no-noninteractive-element-interactions -->
<dialog
	class="marasi-menu w-[40rem] max-w-[92vw] overflow-hidden border border-surface-300-600-token bg-surface-50-900-token p-0 text-surface-900-50-token shadow-2xl"
	bind:this={dialog}
	use:focusSelfOnMobile
	on:click={handleClickOutside}
	on:close={() => (menuOpen = false)}
	on:cancel|preventDefault={close}
	on:keyup={onKeyup}
	aria-label="Marasi commands"
	aria-modal="true"
>
	<div class="flex items-center gap-2 border-b border-surface-300-600-token px-4 py-3 focus-within:border-primary-500">
		<Search size="16" aria-hidden="true" class="flex-none opacity-50" />
		{#if group}
			{@const icon = groupIcon(group)}
			<button
				type="button"
				class="flex flex-none items-center gap-1.5 px-2 py-0.5 text-xs font-semibold {groupTone(group).chip}"
				on:click={() => {
					groupId = null;
					input.focus();
				}}
				title="Back (⌫)"
			>
				{#if icon}<svelte:component this={icon} size="12" aria-hidden="true" />{/if}
				{group.label}
			</button>
		{/if}
		<input
			id="commandmenu"
			bind:this={input}
			bind:value={query}
			on:click={unlockSearch}
			on:keydown={onKeydown}
			class="min-w-0 flex-1 border-0 bg-transparent p-0 text-sm focus:outline-none focus:ring-0"
			placeholder={group ? `Search ${group.label}…` : "Search actions…"}
			spellcheck="false"
			autocomplete="off"
			aria-label="Search commands"
		/>
		<!-- On iOS the menu is a full-screen sheet with no backdrop to tap. -->
		{#if onMobile}
			<button type="button" class="flex-none p-1 opacity-70" aria-label="Close" on:click={close}><X size="16" aria-hidden="true" /></button>
		{/if}
	</div>

	<div class="marasi-menu-list max-h-[58vh] overflow-y-auto overscroll-contain p-1.5">
		{#each rows as row (rowKey(row))}
			{#if row.heading !== undefined}
				<div class="flex items-center gap-2 px-2.5 pb-1.5 pt-3">
					<span class="h-3 w-1 flex-none {row.scope === 'page' ? 'bg-primary-500' : 'bg-tertiary-500'}"></span>
					<span
						class="text-2xs font-bold uppercase tracking-wider {row.scope === 'page'
							? 'text-primary-600 dark:text-primary-400'
							: 'text-tertiary-700 dark:text-tertiary-400'}">{row.heading}</span
					>
					<span
						class="h-px flex-1 bg-gradient-to-r to-transparent {row.scope === 'page'
							? 'from-primary-500/40'
							: 'from-tertiary-500/50'}"
					></span>
				</div>
			{:else}
				{@const index = indexOf.get(row)}
				{@const isActive = index === active}
				{@const tone = toneOf(row)}
				{@const icon = row.kind === "group" ? groupIcon(row) : null}
				{@const tag = row.kind !== "group" && !group && searching ? row.group : null}
				<button
					type="button"
					data-menu-active={isActive ? "" : undefined}
					class="relative flex w-full items-center gap-3 px-2.5 py-1.5 text-left {isActive
						? 'bg-surface-200-700-token'
						: ''}"
					on:mousemove={(event) => hover(event, index)}
					on:mousedown|preventDefault
					on:click={() => pick(row)}
				>
					{#if isActive}<span class="absolute inset-y-1.5 left-0 w-0.5 {tone.bar}"></span>{/if}
					<span
						class="flex h-7 w-7 flex-none items-center justify-center {row.kind === 'group' || row.group
							? tone.tile
							: NEUTRAL_TONE.tile}"
					>
						{#if icon}
							<svelte:component this={icon} size="15" />
						{:else if row.icon}
							<svelte:component
								this={row.icon.component || row.icon}
								{...row.icon.props || {}}
								size="14"
								class="h-3.5 w-3.5"
							/>
						{/if}
					</span>
					<span class="min-w-0 flex-1">
						{#if row.kind === "group"}
							<span class="flex items-baseline gap-2.5 truncate">
								<span class="text-sm font-semibold">{row.label}</span>
								<span class="truncate text-xs opacity-60">{describe(row, $mobile)}</span>
							</span>
						{:else}
							<span class="block truncate text-sm">
								{#if tag}<span class="mr-1 px-1.5 py-px text-2xs font-semibold {groupTone(tag).chip}"
										>{tag.label}</span
									>{/if}
								{row.name}
							</span>
						{/if}
					</span>
					<!-- Keys end at the same x on every row: the chevron slot is
					     always there, so actions line up with groups. -->
					<span class="ml-auto flex flex-none items-center gap-2">
						{#if row.kind === "group"}
							<span
								class="inline-flex h-6 min-w-[1.5rem] items-center justify-center px-1.5 text-xs font-semibold leading-none {tone.chip}"
								>{row.items.length}</span
							>
						{/if}
						<span class="flex items-center justify-end gap-1">
							<!-- Only the menu key: a key without ⌘ is typing here. The
							     footer lists the action's other keys. -->
							{#if row.menuKey && !(searching && row.kind === "group")}
								<MenuKeys bindings={[row.menuKey]} {platform} />
							{/if}
						</span>
						<span class="flex w-3.5 flex-none justify-center">
							{#if row.kind === "group"}<ChevronRight size="14" aria-hidden="true" class="opacity-50" />{/if}
						</span>
					</span>
				</button>
			{/if}
		{:else}
			<div class="px-3 py-6 text-center text-xs opacity-60">No actions match “{query}”</div>
		{/each}
	</div>

	<div
		class="flex items-center gap-3 border-t border-surface-300-600-token bg-surface-100-800-token px-4 py-2 text-2xs"
	>
		<span class="min-w-0 flex-1 truncate opacity-70">
			{#if missedKey}
				<b>{formatBinding(missedKey, platform)}</b> isn't a menu key here
			{:else if current?.kind === "group"}
				{describe(current, $mobile)} · {current.items.length} actions
			{:else if current}
				{current.subtitle || current.name}
			{/if}
		</span>
		<!-- The highlighted action's keys the row doesn't show, such as a bare
		     key, which works only outside the menu. -->
		{#if current && current.kind !== "group" && otherBindings.length}
			<span class="key-hints flex flex-none items-center gap-1.5 opacity-80"
				>{current.menuKey ? "Also" : "Outside the menu"} <MenuKeys bindings={otherBindings} {platform} /></span
			>
		{/if}
		<span class="key-hints flex flex-none items-center gap-2 opacity-60">
			<span class="flex items-center gap-1"
				><CornerDownLeft size="11" aria-hidden="true" />
				{current?.kind === "group" ? "open" : "run"}</span
			>
			{#if group}<span>⌫ back</span>{/if}
			<span class={letterHeld ? "font-semibold opacity-100" : ""}
				>{searching ? "Clear search for menu keys" : `${letterName} + letter opens a group`}</span
			>
		</span>
	</div>
</dialog>

<style>
	dialog::backdrop {
		background: rgba(0, 0, 0, 0.45);
		backdrop-filter: blur(2px);
	}
	:global(html.mobile) dialog::backdrop {
		backdrop-filter: none;
	}

	/* The mobile layout (html.mobile, lib/platform.js). The selectors are
	   global, as app.css's shared mobile rules are, so they weigh the same
	   against Skeleton's and Tailwind's classes. */
	/* The mobile Marasi menu is a full-screen sheet too (MarasiMenu.svelte),
	   its list taking the height between the search and the footer. */
	:global(html.mobile dialog.marasi-menu[open]) {
		display: flex;
		flex-direction: column;
		width: 100%;
		max-width: none;
		height: 100%;
		max-height: none;
		margin: 0;
		border-width: 0;
		box-shadow: none;
		padding: var(--safe-top) var(--safe-right) var(--safe-bottom)
		var(--safe-left);
	}
	:global(html.mobile .marasi-menu-list) {
		flex: 1 1 0;
		max-height: none;
	}
</style>
