<script>
	// The interfaces opened in this project, the one at `path` on screen and
	// the others hidden. Each mounts on its first visit, or by itself when it
	// starts with the project, and stays until its extension is turned off or
	// removed; a new version, or other permissions, mount afresh. The layout
	// mounts this once per project, when it is open.
	import { onDestroy } from "svelte";
	import { Command, FolderCog, RotateCw } from "lucide-svelte";
	import MarasiMenu from "../../components/MarasiMenu/MarasiMenu.svelte";
	import { useMenuActions } from "../../keybindings/app.js";
	import { goToRoute } from "../../navigation.js";
	import { extensionInterfaces } from "../../../stores/extensionInterfacesStore.js";
	import { extensionsStore } from "../../../stores/extensionsStore.js";
	import { interfaceCommands } from "../../../stores/interfaceCommandsStore.js";
	import { interfacesAllowed } from "../../../stores/interfacesAllowedStore.js";
	import { interfaceStarts } from "../../../stores/interfaceStartsStore.js";
	import { startsWithProject } from "../../../stores/createInterfaceStarts.js";
	import { INTERFACES_OFF, STATUS } from "../extensionText.js";
	import InterfacePage from "./InterfacePage.svelte";
	import { hostFor, interfaceHost } from "./rehost.js";
	import { interfaceIdOf } from "./route.js";

	export let path;

	let visited = new Set();
	// Those that were on screen.
	const seen = new Set();
	const pages = {};

	$: id = interfaceIdOf(path);
	$: slotId = $interfaceHost?.id ?? null;
	$: entry = $extensionInterfaces.find((e) => e.id === id);
	interfaceStarts.read();
	$: if (id) seen.add(id);
	$: if (slotId) seen.add(slotId);
	// Whether its approval agreed to that, InterfacePage finds out: until then it only waits.
	$: starting = $extensionInterfaces.filter((e) => e.background && startsWithProject($interfaceStarts, e.packageId, true)).map((e) => e.id);
	$: visited = visitedNow($interfacesAllowed ? $extensionsStore.installed : [], [id, slotId, ...starting]);
	// Once it is off, or interfaces are, it has to be visited again.
	function visitedNow(installed, now) {
		const running = installed.filter((e) => e.status === "enabled").map((e) => e.id);
		return new Set(running.filter((e) => visited.has(e) || now.includes(e)));
	}
	$: mounted = $extensionInterfaces.filter((e) => visited.has(e.id));
	// Why there is nothing at `path`, once that is known.
	$: ext = $extensionsStore.installed.find((e) => e.id === id);
	$: missing = !$interfacesAllowed ? INTERFACES_OFF : !$extensionsStore.loaded || ext?.status === "enabled" ? "" : ext ? `${ext.name}: ${STATUS[ext.status].label}` : "Rig is gone";

	function manage() {
		if (ext) extensionsStore.select(id, "overview");
		goToRoute("/extensions");
	}
	const baseMenu = [
		{ actionId: "interface.reload", icon: RotateCw, handler: () => pages[id]?.reload() },
		{ actionId: "interface.manage", icon: FolderCog, handler: manage },
	];
	useMenuActions(baseMenu);
	$: rigCommands = id ? ($interfaceCommands[id] ?? []) : [];
	$: menuEntries = [
		...baseMenu,
		...rigCommands.map((cmd) => ({
			key: `rig-command:${id}:${cmd.id}`,
			name: cmd.label,
			badge: cmd.group || undefined,
			subtitle: cmd.description || cmd.group || undefined,
			keywords: [cmd.group, cmd.description].filter(Boolean).join(" "),
			icon: Command,
			run: () => interfaceCommands.invoke(id, cmd.id),
		})),
	];
	onDestroy(interfaceHost.onReload((rid) => pages[rid]?.reload()));
</script>

{#if id}<MarasiMenu paletteTier="page" pageName={entry?.title ?? "Interface"} pageEntries={menuEntries} />{/if}
{#each mounted as open (`${open.id} ${open.digest} ${open.permissions}`)}
	{@const hosting = hostFor($interfaceHost, open.id, open.id === id)}
	<InterfacePage bind:this={pages[open.id]} entry={open} active={hosting.active} slot={hosting.slot} visited={seen.has(open.id) || hosting.active} />
{/each}
{#if id && missing}
	<p class="flex h-full items-center justify-center p-4 text-xs text-dim-60" role="status" data-testid="interface-missing">{missing}</p>
{/if}
