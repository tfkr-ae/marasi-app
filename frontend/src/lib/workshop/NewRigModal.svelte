<script>
	// Compact `+ New Rig` modal: Name, auto-suggested Package ID (validated
	// against Marasi's author/slug rules), optional Description, and 3 starter
	// templates. Installs immediately as an approved development rig and opens
	// it in Workshop → Rigs.
	import { onMount } from "svelte";
	import { getModalStore, getToastStore, modeCurrent } from "@skeletonlabs/skeleton";
	import { Hammer, X } from "lucide-svelte";
	import { neutralVariant, primaryVariant } from "../launchpad/format.js";
	import { interceptModalEscape } from "../overlayIsolation.js";
	import { mobile } from "../platform.js";
	import { serviceErrorMessage } from "../service/errors.js";
	import { toastDone } from "../toasts.js";
	import { extensionsStore } from "../../stores/extensionsStore.js";
	import { workshopRigsStore } from "../../stores/workshopRigsStore.js";
	import { workshopStore } from "../../stores/workshopStore.js";
	import { RIG_TEMPLATES, suggestPackageId, validatePackageId } from "./rigTemplates.js";

	/** Skeleton passes its modal parent props; unused. */
	export const parent = undefined;

	const modalStore = getModalStore();
	const toastStore = getToastStore();

	let name = "";
	let packageId = "";
	let packageIdEdited = false;
	let description = "";
	let template = "minimal-lua";
	let submitting = false;
	let submitError = "";
	let attempted = false;
	let nameInput;
	let packageIdInput;
	let radioGroupEl;

	$: existingPackageIds = ($extensionsStore.installed ?? []).map((r) => r.packageId).filter(Boolean);
	$: if (!packageIdEdited) {
		packageId = name.trim() ? suggestPackageId(name, { existingPackageIds }) : "";
	}
	$: effectivePackageId = packageId.trim() || suggestPackageId(name || "My Rig", { existingPackageIds });
	$: nameError = attempted && !name.trim() ? "Enter a rig name" : "";
	$: packageIdError = packageId.trim() ? validatePackageId(packageId) : "";
	$: duplicateInstalled = existingPackageIds.some((id) => id.toLowerCase() === effectivePackageId.toLowerCase());
	$: packageIdInvalid = Boolean(packageIdError || duplicateInstalled);

	function close() {
		if (!submitting) modalStore.close();
	}

	function onTemplateKeydown(event) {
		const idx = RIG_TEMPLATES.findIndex((item) => item.id === template);
		let nextIdx = -1;
		if (event.key === "ArrowDown" || event.key === "ArrowRight") {
			nextIdx = (idx + 1) % RIG_TEMPLATES.length;
		} else if (event.key === "ArrowUp" || event.key === "ArrowLeft") {
			nextIdx = (idx - 1 + RIG_TEMPLATES.length) % RIG_TEMPLATES.length;
		} else if (event.key === "Home") {
			nextIdx = 0;
		} else if (event.key === "End") {
			nextIdx = RIG_TEMPLATES.length - 1;
		}
		if (nextIdx < 0 || nextIdx === idx) return;
		event.preventDefault();
		template = RIG_TEMPLATES[nextIdx].id;
		const radios = radioGroupEl ? [...radioGroupEl.querySelectorAll('[role="radio"]')] : [];
		radios[nextIdx]?.focus?.();
	}

	async function submit() {
		if (submitting) return;
		attempted = true;
		if (!name.trim()) {
			nameInput?.focus();
			return;
		}
		if (packageIdInvalid) {
			packageIdInput?.focus();
			return;
		}
		submitting = true;
		submitError = "";
		try {
			const created = await workshopRigsStore.createRig({
				template,
				name: name.trim(),
				packageId: effectivePackageId,
				description: description.trim(),
			});
			if (!created) return;
			workshopStore.setMode("rigs");
			modalStore.close();
			toastDone(toastStore, `Created "${created.name}"`);
		} catch (err) {
			submitError = serviceErrorMessage(err, "Could not create rig");
		} finally {
			submitting = false;
		}
	}

	onMount(() => {
		if (!$mobile) nameInput?.focus();
		return interceptModalEscape(() => {
			if (!submitting) modalStore.close();
		});
	});
</script>

<div
	class="new-rig-modal card flex max-h-[85vh] w-[min(34rem,94vw)] flex-col bg-surface-50 text-surface-900-50-token shadow-xl dark:bg-surface-800"
	role="dialog"
	aria-modal="true"
	aria-labelledby="new-rig-modal-title"
	data-testid="new-rig-modal"
>
	<header class="flex flex-none items-center justify-between gap-2 border-b border-surface-500/30 px-4 py-3">
		<div class="flex items-center gap-2">
			<Hammer size={16} class="text-primary-500" aria-hidden="true" />
			<h2 id="new-rig-modal-title" class="text-base font-bold">New Rig</h2>
		</div>
		<button
			type="button"
			class="modal-close-btn inline-flex h-7 w-7 items-center justify-center text-dim-60 hover:bg-surface-500/15 hover:text-current disabled:cursor-not-allowed"
			aria-label="Close"
			disabled={submitting}
			on:click={close}
		>
			<X size={16} aria-hidden="true" />
		</button>
	</header>

	<form class="flex min-h-0 flex-1 flex-col" novalidate on:submit|preventDefault={submit}>
		<div class="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain p-4 text-xs">
			{#if submitError}
				<div class="bg-error-500/15 px-3 py-2 font-mono text-2xs whitespace-pre-wrap break-words text-error-600 dark:text-error-400" role="alert">
					{submitError}
				</div>
			{/if}

			<label class="block space-y-1">
				<span class="block text-2xs font-semibold">Name</span>
				<input
					bind:this={nameInput}
					type="text"
					name="name"
					autocomplete="off"
					class="field-focus h-8 w-full border-0 bg-surface-500/10 px-2.5 text-xs focus:ring-0"
					placeholder="Auth Header Inspector…"
					aria-invalid={Boolean(nameError)}
					aria-describedby={nameError ? "new-rig-name-error" : undefined}
					bind:value={name}
					disabled={submitting}
					data-testid="new-rig-name"
				/>
				{#if nameError}
					<p id="new-rig-name-error" class="text-2xs text-error-600 dark:text-error-400" role="alert">{nameError}</p>
				{/if}
			</label>

			<label class="block space-y-1">
				<span class="block text-2xs font-semibold">Package ID</span>
				<input
					bind:this={packageIdInput}
					type="text"
					name="packageId"
					autocomplete="off"
					spellcheck="false"
					autocapitalize="off"
					class="field-focus h-8 w-full border-0 bg-surface-500/10 px-2.5 font-mono text-xs focus:ring-0"
					placeholder="local/my-rig…"
					aria-invalid={packageIdInvalid}
					aria-describedby="new-rig-package-id-help"
					value={packageId}
					disabled={submitting}
					data-testid="new-rig-package-id"
					on:input={(e) => {
						packageId = e.currentTarget.value;
						packageIdEdited = true;
					}}
				/>
				{#if packageIdError}
					<p id="new-rig-package-id-help" class="text-2xs text-error-600 dark:text-error-400" role="alert">{packageIdError}</p>
				{:else if duplicateInstalled}
					<p id="new-rig-package-id-help" class="text-2xs text-error-600 dark:text-error-400" role="alert">Package ID already installed</p>
				{:else}
					<p id="new-rig-package-id-help" class="text-3xs text-dim-60">Author-qualified ID (<span class="font-mono">author/slug</span>).</p>
				{/if}
			</label>

			<label class="block space-y-1">
				<span class="block text-2xs font-semibold">Description <span class="font-normal text-dim-50">(optional)</span></span>
				<input
					type="text"
					name="description"
					autocomplete="off"
					class="field-focus h-8 w-full border-0 bg-surface-500/10 px-2.5 text-xs focus:ring-0"
					placeholder="What this rig does…"
					bind:value={description}
					disabled={submitting}
					data-testid="new-rig-description"
				/>
			</label>

			<fieldset class="space-y-1.5">
				<legend class="text-2xs font-semibold">Starter template</legend>
				<div bind:this={radioGroupEl} class="space-y-1.5" role="radiogroup" aria-label="Starter template">
					{#each RIG_TEMPLATES as item (item.id)}
						{@const active = template === item.id}
						<button
							type="button"
							role="radio"
							aria-checked={active}
							tabindex={active ? 0 : -1}
							data-testid="new-rig-template-{item.id}"
							class="flex w-full flex-col gap-0.5 border border-surface-500/25 border-l-[3px] px-3 py-2 text-left transition-colors {active
								? 'border-l-primary-500 bg-primary-500/15'
								: 'border-l-transparent bg-surface-100 hover:bg-surface-200 dark:bg-surface-900 dark:hover:bg-surface-700'}"
							disabled={submitting}
							on:click={() => (template = item.id)}
							on:keydown={onTemplateKeydown}
						>
							<span class="font-semibold">{item.label}</span>
							<span class="text-2xs text-dim-70">{item.description}</span>
							<span class="font-mono text-3xs text-dim-50">{item.filesLabel}</span>
						</button>
					{/each}
				</div>
			</fieldset>
		</div>

		<footer class="flex flex-none justify-end gap-2 border-t border-surface-500/30 px-4 py-3">
			<button type="button" class="btn btn-sm {neutralVariant($modeCurrent)}" disabled={submitting} on:click={close}>
				Cancel
			</button>
			<button
				type="submit"
				class="btn btn-sm {primaryVariant($modeCurrent)}"
				disabled={submitting}
				data-testid="new-rig-submit"
			>
				{submitting ? "Creating…" : "Create Rig"}
			</button>
		</footer>
	</form>
</div>

<style>
	:global(html.mobile) .modal-close-btn {
		min-width: 2.25rem;
		min-height: 2.25rem;
	}
</style>
