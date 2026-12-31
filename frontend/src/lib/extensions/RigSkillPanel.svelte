<script>
	// Shared installer panel for the bundled marasi-rig-ui agent skill,
	// embedded inside Settings → Rigging and RigSkillModal (Workshop → Rigs / ⌘K).
	import { onMount } from "svelte";
	import { getToastStore, modeCurrent } from "@skeletonlabs/skeleton";
	import { Check, Copy, Download, FolderOpen, RefreshCw } from "lucide-svelte";
	import { neutralVariant, primaryVariant } from "../launchpad/format.js";
	import { toastDone, toastSuccess } from "../toasts.js";
	import { rigSkillStore } from "../../stores/rigSkillStore.js";
	import {
		RIG_SKILL_DOWNLOAD_URL,
		RIG_SKILL_NAME,
		needsOverwriteConfirm,
		shortHash,
		skillActionLabel,
		skillStatusMeta,
		unzipCommand,
	} from "./rigSkill.js";

	export let inModal = false;
	export let onClose = null;

	const toastStore = getToastStore();
	const inputId = inModal ? "rig-skill-dir-modal" : "rig-skill-dir-settings";

	let pathDraft = "";
	let lastSyncedParent = "";
	let confirmingReplace = false;
	let copied = false;
	let copyTimer = null;
	let dirInputEl = null;

	$: primary = primaryVariant($modeCurrent);
	$: neutral = neutralVariant($modeCurrent);
	$: isServer = $rigSkillStore.mode === "server";
	$: statusMeta = skillStatusMeta($rigSkillStore.status, $rigSkillStore.mode);
	$: actionLabel = skillActionLabel($rigSkillStore.status, $rigSkillStore.mode);
	$: downloadHref = $rigSkillStore.downloadUrl || RIG_SKILL_DOWNLOAD_URL;
	$: cmd = unzipCommand(pathDraft || $rigSkillStore.parentDir);
	$: pathDirty =
		!isServer &&
		pathDraft.trim() !== "" &&
		pathDraft.trim() !== ($rigSkillStore.parentDir || "").trim();

	$: if ($rigSkillStore.parentDir && $rigSkillStore.parentDir !== lastSyncedParent) {
		lastSyncedParent = $rigSkillStore.parentDir;
		pathDraft = $rigSkillStore.parentDir;
		confirmingReplace = false;
	}

	onMount(() => {
		rigSkillStore.load($rigSkillStore.parentDir || "");
		return () => {
			if (copyTimer) clearTimeout(copyTimer);
		};
	});

	async function pickPreset(presetPath) {
		confirmingReplace = false;
		pathDraft = presetPath;
		lastSyncedParent = "";
		await rigSkillStore.selectDirectory(presetPath);
	}

	async function commitCustomPath() {
		const trimmed = pathDraft.trim();
		confirmingReplace = false;
		if (!trimmed) {
			await rigSkillStore.selectDirectory("");
			return;
		}
		if (trimmed === $rigSkillStore.parentDir && $rigSkillStore.loaded && !$rigSkillStore.error) return;
		await rigSkillStore.selectDirectory(trimmed);
	}

	async function browseFolder() {
		confirmingReplace = false;
		const picked = await rigSkillStore.browseDirectory();
		if (picked) {
			pathDraft = picked;
		}
	}

	async function handleInstallClick() {
		const trimmed = pathDraft.trim();
		if (pathDirty || $rigSkillStore.error) {
			const updated = await rigSkillStore.selectDirectory(trimmed);
			if (updated.error) {
				dirInputEl?.focus();
				return;
			}
		}
		const state = $rigSkillStore;
		if (state.error) {
			dirInputEl?.focus();
			return;
		}
		if (needsOverwriteConfirm(state.status)) {
			confirmingReplace = true;
			return;
		}
		await runInstall(false);
	}

	async function runInstall(overwrite) {
		const res = await rigSkillStore.install({
			parentDir: pathDraft.trim() || $rigSkillStore.parentDir,
			overwrite,
		});
		if (res.needsConfirm) {
			confirmingReplace = true;
			return;
		}
		if (res.installed) {
			confirmingReplace = false;
			toastSuccess(
				toastStore,
				res.result.replaced
					? `Updated ${RIG_SKILL_NAME} in ${res.result.installPath}`
					: `Installed ${RIG_SKILL_NAME} to ${res.result.installPath}`,
			);
		}
	}

	async function copyUnzipCommand() {
		try {
			await navigator.clipboard?.writeText(cmd);
			copied = true;
			toastDone(toastStore, "Copied install command");
			if (copyTimer) clearTimeout(copyTimer);
			copyTimer = setTimeout(() => {
				copied = false;
			}, 2000);
		} catch {
			// Ignore clipboard failures in restricted environments.
		}
	}
</script>

<div class="space-y-3 text-xs" data-testid="rig-skill-panel" data-mode={$rigSkillStore.mode}>
	<!-- Status Summary Strip -->
	<div
		class="flex flex-wrap items-center justify-between gap-2 bg-surface-100 px-3 py-2 dark:bg-surface-800"
		role="status"
		aria-live="polite"
		data-testid="rig-skill-status"
		data-status={$rigSkillStore.status}
	>
		<div class="flex min-w-0 items-center gap-2">
			<span class="h-2 w-2 flex-none rounded-full {statusMeta.dot}" aria-hidden="true"></span>
			<span class="font-semibold">{$rigSkillStore.loading && !$rigSkillStore.loaded ? "Checking…" : statusMeta.label}</span>
			{#if $rigSkillStore.fileCount > 0}
				<span class="text-2xs tabular-nums text-dim-60">
					· {$rigSkillStore.fileCount} files{#if $rigSkillStore.bundledHash} · <span class="font-mono" translate="no">{shortHash($rigSkillStore.bundledHash)}</span>{/if}
				</span>
			{/if}
		</div>
		{#if !isServer}
			<button
				type="button"
				class="inline-flex h-6 items-center gap-1 px-1.5 text-2xs font-medium text-dim-70 hover:bg-surface-500/15 hover:text-current focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500"
				disabled={$rigSkillStore.loading}
				aria-label="Refresh skill status"
				data-testid="rig-skill-refresh"
				on:click={() => rigSkillStore.load(pathDraft.trim() || $rigSkillStore.parentDir)}
			>
				<RefreshCw size={12} class={$rigSkillStore.loading ? "motion-safe:animate-spin" : ""} aria-hidden="true" />
				<span>Refresh</span>
			</button>
		{/if}
	</div>

	<p class="text-2xs text-dim-70">{statusMeta.detail}</p>

	<!-- Quick Directory Presets -->
	<div class="space-y-1.5">
		<span class="block text-2xs font-semibold text-dim-70">
			{isServer ? "Target skills directory" : "Skills directory presets"}
		</span>
		<div class="flex flex-wrap gap-1.5" role="group" aria-label="Skills directory presets" data-testid="rig-skill-presets">
			{#each $rigSkillStore.presets as preset (preset.id)}
				{@const active = (pathDraft.trim() || $rigSkillStore.parentDir) === preset.path}
				<button
					type="button"
					aria-pressed={active}
					data-testid="rig-skill-preset-{preset.id}"
					class="px-2.5 py-1 font-mono text-2xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500 {active
						? primary
						: 'bg-surface-200 hover:bg-surface-300 dark:bg-surface-700 dark:hover:bg-surface-600'}"
					on:click={() => pickPreset(preset.path)}
				>
					<span translate="no">{preset.label}</span>
				</button>
			{/each}
		</div>
	</div>

	{#if isServer}
		<!-- Browser / Server Mode: Direct .zip download + unzip snippet -->
		<div class="space-y-2 border border-surface-300 bg-surface-50 p-3 dark:border-surface-600 dark:bg-surface-900" data-testid="rig-skill-server-box">
			<p class="text-2xs text-dim-70">
				Download the bundled <span class="font-mono font-semibold" translate="no">{RIG_SKILL_NAME}.zip</span> archive (includes
				<span class="font-mono" translate="no">SKILL.md</span>, references, and starter template with dotfiles) and extract it into your skills folder:
			</p>
			<div class="flex items-center gap-2 bg-surface-100 px-2.5 py-2 dark:bg-surface-800">
				<code class="min-w-0 flex-1 break-all font-mono text-2xs" translate="no" data-testid="rig-skill-unzip-cmd">{cmd}</code>
				<button
					type="button"
					class="btn btn-sm flex-none {neutral}"
					aria-label="Copy unzip command"
					data-testid="rig-skill-copy-cmd"
					on:click={copyUnzipCommand}
				>
					{#if copied}
						<Check size={13} aria-hidden="true" /><span>Copied</span>
					{:else}
						<Copy size={13} aria-hidden="true" /><span>Copy</span>
					{/if}
				</button>
			</div>
		</div>

		<div class="flex flex-wrap items-center justify-end gap-2 pt-1">
			{#if inModal && onClose}
				<button type="button" class="btn btn-sm {neutral}" on:click={onClose}>Close</button>
			{/if}
			<a
				href={downloadHref}
				download="{RIG_SKILL_NAME}.zip"
				class="btn btn-sm {primary}"
				data-testid="rig-skill-download-zip"
			>
				<Download size={14} aria-hidden="true" />
				<span>{actionLabel}</span>
			</a>
		</div>
	{:else}
		<!-- Desktop Mode: Custom path input + Native folder picker + Atomic install -->
		<form class="space-y-1.5" on:submit|preventDefault={commitCustomPath}>
			<label for={inputId} class="block text-2xs font-semibold text-dim-70">Parent skills directory</label>
			<div class="flex flex-wrap items-center gap-2">
				<input
					bind:this={dirInputEl}
					id={inputId}
					name="skillsDirectory"
					type="text"
					autocomplete="off"
					autocapitalize="off"
					spellcheck="false"
					placeholder="~/.agents/skills…"
					class="input h-8 min-w-[14rem] flex-1 py-1 font-mono text-2xs"
					data-testid="rig-skill-dir-input"
					bind:value={pathDraft}
					on:input={() => {
						confirmingReplace = false;
						if ($rigSkillStore.error) rigSkillStore.clearError();
					}}
					on:blur={commitCustomPath}
				/>
				<button
					type="button"
					class="btn btn-sm flex-none {neutral}"
					disabled={$rigSkillStore.browsing || $rigSkillStore.installing}
					data-testid="rig-skill-browse"
					on:click={browseFolder}
				>
					<FolderOpen size={14} aria-hidden="true" />
					<span>{$rigSkillStore.browsing ? "Choosing…" : "Browse…"}</span>
				</button>
			</div>
			{#if $rigSkillStore.installPath && !$rigSkillStore.error}
				<p class="break-all text-2xs text-dim-60">
					Installs to <span class="font-mono font-medium text-surface-900-50-token" translate="no" data-testid="rig-skill-install-path">{$rigSkillStore.installPath}</span>
				</p>
			{/if}
		</form>

		{#if $rigSkillStore.error}
			<p class="text-xs text-error-600 dark:text-error-400" role="alert" data-testid="rig-skill-error">
				{$rigSkillStore.error}
			</p>
		{/if}

		{#if confirmingReplace}
			<div
				class="space-y-2 border border-warning-500/50 bg-warning-500/10 p-3"
				role="alertdialog"
				aria-label="Confirm skill replacement"
				data-testid="rig-skill-confirm-replace"
			>
				<p class="text-xs font-semibold">Replace existing <span class="font-mono" translate="no">{RIG_SKILL_NAME}</span>?</p>
				<p class="break-all text-2xs text-dim-70">
					Existing files in <span class="font-mono" translate="no">{$rigSkillStore.installPath}</span> will be replaced atomically with this app’s bundled copy.
				</p>
				<div class="flex justify-end gap-2">
					<button
						type="button"
						class="btn btn-sm {neutral}"
						disabled={$rigSkillStore.installing}
						data-testid="rig-skill-cancel-replace"
						on:click={() => (confirmingReplace = false)}
					>
						Cancel
					</button>
					<button
						type="button"
						class="btn btn-sm {primary}"
						disabled={$rigSkillStore.installing}
						data-testid="rig-skill-confirm-replace-btn"
						on:click={() => runInstall(true)}
					>
						{$rigSkillStore.installing ? "Replacing…" : "Replace Skill"}
					</button>
				</div>
			</div>
		{/if}

		<div class="flex flex-wrap items-center justify-end gap-2 pt-1">
			{#if inModal && onClose}
				<button type="button" class="btn btn-sm {neutral}" disabled={$rigSkillStore.installing} on:click={onClose}>
					Close
				</button>
			{/if}
			{#if !confirmingReplace}
				<button
					type="button"
					class="btn btn-sm {primary}"
					disabled={$rigSkillStore.installing || $rigSkillStore.loading}
					data-testid="rig-skill-install-btn"
					on:click={handleInstallClick}
				>
					<Download size={14} aria-hidden="true" />
					<span>{$rigSkillStore.installing ? "Installing…" : actionLabel}</span>
				</button>
			{/if}
		</div>
	{/if}
</div>
