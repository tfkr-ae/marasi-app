<script>
    // New Project: a name, created in the service's projects folder unless
    // the researcher picks another folder (local connection only, through
    // the native folder picker). It only creates: a name the projects folder
    // already holds, or a file already in the chosen folder, is refused
    // instead of opened (newProjectPlan in stores/projectApi.js).
    import { getModalStore, modeCurrent } from "@skeletonlabs/skeleton";
    import { onMount } from "svelte";
    import { projectStore } from "../../stores/projectStore.js";
    import { newProjectPlan, projectsFolder } from "../../stores/projectApi.js";
    import { connectionStore } from "../../stores/connectionStore.js";
    import { filePickerShown } from "../connection/status.js";
    import { neutralVariant, primaryVariant } from "../launchpad/format.js";
    import { ChooseProjectFolder, ProjectFileExists } from "../bindings/github.com/tfkr-ae/marasi-app/app.js";
    import { FolderOpen, RotateCcw, X } from "lucide-svelte";

    export let parent;
    const modalStore = getModalStore();

    let name = "";
    /** The chosen folder; null keeps the service's projects folder. */
    let folder = null;
    let named = [];
    let ready = false;
    let taken = false;
    let busy = false;

    $: plan = newProjectPlan({ name, folder, named });
    $: home = projectsFolder(named);
    $: canBrowse = filePickerShown($connectionStore.connection);
    $: location = folder ?? home ?? "Projects folder";
    // A chosen folder's file is checked on this machine as the name changes.
    $: checkTaken(plan);
    $: error = name.trim() ? (plan.error ?? (taken ? `${plan.name} already exists there` : null)) : null;
    $: canCreate = ready && !busy && !plan.error && !taken;

    let check = 0;
    async function checkTaken(p) {
        const mine = ++check;
        if (!folder || !p.path) return (taken = false);
        const exists = await ProjectFileExists(p.path).catch(() => false);
        if (mine === check) taken = exists;
    }

    async function chooseFolder() {
        try {
            const picked = await ChooseProjectFolder();
            if (picked) folder = picked;
        } catch (error) {
            console.error("Choosing a project folder failed:", error);
        }
    }

    async function create() {
        if (!canCreate) return;
        busy = true;
        // The file may have appeared since the last check.
        if (folder && (await ProjectFileExists(plan.path).catch(() => false))) {
            taken = true;
            busy = false;
            return;
        }
        $modalStore[0].response(plan.target);
        modalStore.close();
    }

    function focus(node) {
        setTimeout(() => node.focus(), 10);
    }

    onMount(() => {
        projectStore
            .named()
            .then((listed) => (named = listed))
            .catch((error) => console.error("Listing projects failed:", error))
            .finally(() => (ready = true));
    });
</script>

{#if $modalStore[0]}
    <!-- svelte-ignore a11y-no-static-element-interactions -->
    <div class="card p-4 w-modal shadow-xl space-y-3 text-sm bg-surface-50-800-token text-surface-900-50-token rounded-0"
         data-testid="new-project-modal"
         on:keydown={(event) => {
             if (event.key === "Escape") {
                 event.stopImmediatePropagation();
                 modalStore.close();
             }
         }}>
        <header class="flex justify-between items-center">
            <h2 class="text-base font-bold">{$modalStore[0].title ?? "New Project"}</h2>
            <button class="text-2xl leading-none" aria-label="Close" on:click={modalStore.close}>
                <X size={16} />
            </button>
        </header>
        <form class="space-y-3" on:submit|preventDefault={create}>
            <label class="block space-y-1">
                <span class="text-xs opacity-70">Name</span>
                <input class="input w-full h-8 py-1 text-sm bg-white dark:bg-surface-700 border-0 ring-0 focus:border-0 focus:ring-0"
                       type="text"
                       name="new-project-name"
                       data-testid="new-project-name"
                       autocomplete="off"
                       autocorrect="off"
                       autocapitalize="off"
                       spellcheck="false"
                       use:focus
                       bind:value={name}
                       placeholder="client-engagement" />
            </label>

            <div class="space-y-1">
                <span class="text-xs opacity-70">Location</span>
                <div class="flex items-center gap-2">
                    <div class="flex-1 min-w-0 h-8 px-3 flex items-center bg-white dark:bg-surface-700"
                         title={location}>
                        <span class="truncate font-mono text-2xs" data-testid="new-project-location">{location}</span>
                    </div>
                    {#if canBrowse}
                        {#if folder}
                            <button type="button" class="btn btn-sm !px-2 {neutralVariant($modeCurrent)}"
                                    title="Use the projects folder" aria-label="Use the projects folder"
                                    data-testid="new-project-default-folder"
                                    on:click={() => (folder = null)}>
                                <RotateCcw size={14} />
                            </button>
                        {/if}
                        <button type="button" class="btn btn-sm {neutralVariant($modeCurrent)}"
                                data-testid="new-project-change-folder"
                                on:click={chooseFolder}>
                            <FolderOpen size={14} /><span>Change…</span>
                        </button>
                    {/if}
                </div>
            </div>

            <p class="text-2xs min-h-4 {error ? 'text-error-500' : 'opacity-60'}" data-testid="new-project-hint">
                {#if error}{error}{:else if plan.path}{plan.path}{/if}
            </p>

            <div class="flex gap-2 justify-end">
                <button type="button" class="btn btn-sm {neutralVariant($modeCurrent)}" on:click={modalStore.close}>Cancel</button>
                <button type="submit" class="btn btn-sm {primaryVariant($modeCurrent)}" data-testid="new-project-create" disabled={!canCreate}>
                    Create
                </button>
            </div>
        </form>
    </div>
{/if}
