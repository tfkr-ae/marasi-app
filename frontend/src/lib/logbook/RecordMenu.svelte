<script>
	// The menu of a finding or test case: a right-click or a long press on it
	// in the outline or the list offers Open and the extension actions on it,
	// and the open record's Extensions button only the actions. Drawn by the
	// Ledger's RowMenu. With no action on offer there is no menu.
	import { getModalStore, getToastStore } from "@skeletonlabs/skeleton";
	import RowMenu from "../ledger/RowMenu.svelte";
	import { extensionItems, RECORD_ON } from "../extensions/actionItems.js";
	import { runExtensionAction } from "../extensions/actions.js";
	import { extensionActions } from "../../stores/extensionActionsStore.js";

	export let onOpen = (kind, id) => {};

	const modalStore = getModalStore();
	const toastStore = getToastStore();

	// What the menu opened from, which gets the focus back.
	let opener = null;
	let menu = { open: false, x: 0, y: 0, kind: "finding", record: null, row: false };
	$: offered = extensionItems($extensionActions, RECORD_ON[menu.kind]);
	$: items = menu.row ? [{ id: "open", label: "Open", icon: "eye", action: { type: "open" } }, ...offered] : (offered[0]?.sub ?? []);

	/** Opens the menu of a row at the pointer. */
	export function openAt(event, kind, record) {
		if ($modalStore[0] || !extensionItems($extensionActions, RECORD_ON[kind]).length) return;
		event.preventDefault();
		opener = event.currentTarget;
		menu = { open: true, x: event.clientX, y: event.clientY, kind, record, row: true };
	}

	/** Opens the open record's actions under the button pressed. */
	export function openUnder(event, kind, record) {
		opener = event.currentTarget;
		const { left, bottom } = opener.getBoundingClientRect();
		menu = { open: true, x: left, y: bottom, kind, record, row: false };
	}

	function run(action) {
		const { kind, record } = menu;
		if (action.type === "open") onOpen(kind, record.ID);
		else runExtensionAction(action, { ids: [record.ID] }, { toastStore, modalStore });
	}
</script>

<RowMenu bind:open={menu.open} x={menu.x} y={menu.y} pairs={[]} {items} extendHint={false} label="Actions for {menu.record?.Title}" on:close={({ detail }) => detail.refocus && opener?.focus()} on:action={(event) => run(event.detail)}>
	<svelte:fragment slot="header">
		<div class="truncate font-semibold" title={menu.record?.Title}>{menu.record?.Title}</div>
	</svelte:fragment>
</RowMenu>
