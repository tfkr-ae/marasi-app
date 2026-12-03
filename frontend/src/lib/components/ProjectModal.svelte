<script>
    // Projects (⌘O): every project with its size, requests and last change,
    // to sort, filter and open. The rows come from `projectRows`
    // (stores/projectRows.js); opening answers the modal's response with a
    // `{name, path}` project or a typed path, as `openProjectFile` takes.
    // Renaming edits the name cell in place (`renameCheck` checks it as the
    // service will) and keeps Projects open. Duplicating makes a copy under
    // the first free `-copy` name (`copyName`) and selects it. Deleting asks
    // first, in the row. At phone width (`phoneWidth`) the rows are two
    // lines, a select sorts, and a row's ⋯ opens ProjectActionSheet; on a
    // tablet the table fills the sheet.
    import { getModalStore, getToastStore, modeCurrent } from "@skeletonlabs/skeleton";
    import { onDestroy, onMount, tick } from "svelte";
    import { projectStore, loadedProject } from "../../stores/projectStore.js";
    import { DEFAULT_SORT, PHONE_SORTS, backStep, copyName, projectRows, renameCheck, sortBy } from "../../stores/projectRows.js";
    import { projectTarget } from "../../stores/projectApi.js";
    import { serviceErrorMessage } from "../service/errors.js";
    import { toastDone, toastError } from "../toasts.js";
    import { connectionStore } from "../../stores/connectionStore.js";
    import { filePickerShown } from "../connection/status.js";
    import { mobile, phoneWidth } from "../platform.js";
    import ProjectActionSheet from "./ProjectActionSheet.svelte";
    import { openNewProject } from "../globalActions.js";
    import { interceptModalEscape, modalClosed } from "../overlayIsolation.js";
    import { neutralVariant, primaryVariant } from "../launchpad/format.js";
    import { OpenFileDialog, RevealProjectFile } from "../bindings/github.com/tfkr-ae/marasi-app/app.js";
    import { ArrowDown, ArrowUp, Copy, FolderOpen, FolderSearch, MoreHorizontal, Pencil, Plus, Search, Trash2, X } from "lucide-svelte";

    export let parent;
    const modalStore = getModalStore();
    const toastStore = getToastStore();

    const COLUMNS = [
        { by: "name", label: "Name", width: "w-auto" },
        { by: "size", label: "Size", width: "w-28 text-right" },
        { by: "pairs", label: "Requests", width: "w-28 text-right" },
        { by: "modified", label: "Modified", width: "w-40 text-right" },
    ];

    // Name runs A–Z, the other columns largest or newest first, until reversed.
    $: ascending = (by) => (by === "name") !== sort.reversed;

    let projects = [];
    let manages = true;
    let ready = false;
    let filter = "";
    let sort = DEFAULT_SORT;
    let selectedKey = null;
    let body;
    // The row whose name is being edited, the typed name, the row whose
    // delete awaits its confirm, and the row whose action runs.
    let renaming = null;
    let draft = "";
    let deleting = null;
    let busyKey = null;
    // Phone: the row whose action sheet is open, and whether its Delete
    // asks for the confirm.
    let sheetKey = null;
    let sheetConfirming = false;
    let phoneSort = PHONE_SORTS[0].label;

    $: check = renaming ? renameCheck({ projects, project: renaming.project, name: draft }) : null;

    // While a name is being edited, a delete asks or the action sheet is
    // open, Escape (and Android's Back) undoes that one step, not Projects.
    let releaseEscape = null;
    $: editing = !!(renaming || deleting || sheetRow);
    $: if (editing && !releaseEscape) releaseEscape = interceptModalEscape(stepBack);
    $: if (!editing && releaseEscape) {
        releaseEscape();
        releaseEscape = null;
    }
    onDestroy(() => releaseEscape?.());

    $: model = projectRows({
        projects,
        openPath: $loadedProject?.path ?? null,
        filter,
        sort,
        manages,
        fileBrowsing: filePickerShown($connectionStore.connection) && !$mobile,
    });
    // The selection follows its project through sorting and filtering, else
    // falls to the first row.
    $: selectedIndex = Math.max(0, model.rows.findIndex((r) => r.key === selectedKey));
    $: selected = model.rows[selectedIndex];
    // The sheet follows its row through a re-list, and goes with it.
    $: sheetRow = sheetKey ? model.rows.find((r) => r.key === sheetKey && r.kind === "project") ?? null : null;
    $: if ($phoneWidth) sort = PHONE_SORTS.find((s) => s.label === phoneSort)?.sort ?? DEFAULT_SORT;

    function openRow(row = selected) {
        if (!row) return;
        if (row.kind === "path") respond(row.text);
        else if (!row.actions.open.disabled) respond(row.project);
    }

    function respond(choice) {
        $modalStore[0].response(choice);
        modalStore.close();
    }

    async function openOther() {
        try {
            const path = await OpenFileDialog();
            if (path) respond(path);
        } catch (error) {
            console.error("Error opening file dialog:", error);
        }
    }

    // Show in Finder: a local connection on the desktop only (row.actions.reveal).
    async function reveal(row) {
        try {
            await RevealProjectFile(row.project.path);
        } catch (error) {
            toastError(toastStore, "Failed to show the project", error);
        }
    }

    // New Project once Projects has faded out: Skeleton tears down a modal
    // opened during the fade (modalClosed).
    async function newProject() {
        modalStore.close();
        await modalClosed();
        openNewProject(toastStore, modalStore);
    }

    async function select(index) {
        selectedKey = model.rows[index]?.key ?? null;
        await tick();
        body?.querySelector("tr.selected")?.scrollIntoView({ block: "nearest", behavior: "auto" });
    }

    function list() {
        return projectStore
            .list()
            .then((listed) => ({ projects, manages } = listed))
            .catch((error) => console.error("Listing projects failed:", error));
    }

    async function startRename(row) {
        if (row.actions.rename?.disabled) return;
        selectedKey = row.key;
        deleting = null;
        renaming = row;
        draft = row.project.name;
        await tick();
        body?.querySelector("input[name=project-name]")?.select();
    }

    function cancelRename() {
        renaming = null;
    }

    function cancelEdit() {
        renaming = null;
        deleting = null;
    }

    function stepBack() {
        const step = backStep({ sheet: !!sheetRow, confirming: sheetConfirming, renaming: !!renaming, deleting: !!deleting });
        if (step === "keep") sheetConfirming = false;
        else if (step === "sheet") closeSheet();
        else if (step === "edit") cancelEdit();
    }

    function openSheet(row) {
        cancelEdit();
        sheetConfirming = false;
        sheetKey = row.key;
    }

    function closeSheet() {
        sheetKey = null;
        sheetConfirming = false;
    }

    // The action sheet's actions: each closes the sheet first.
    function fromSheet(run) {
        const row = sheetRow;
        closeSheet();
        if (row) run(row);
    }

    function copyPath(row) {
        navigator.clipboard
            .writeText(row.project.path)
            .then(() => toastDone(toastStore, "Copied path"))
            .catch((error) => toastError(toastStore, "Failed to copy", error));
    }

    function deleteFromSheet(row) {
        deleting = row;
        confirmDelete();
    }

    async function askDelete(row) {
        if (row.actions.delete?.disabled) return;
        selectedKey = row.key;
        renaming = null;
        deleting = row;
        await tick();
        body?.querySelector("[data-testid=project-keep]")?.focus();
    }

    async function confirmDelete() {
        const row = deleting;
        if (!row || busyKey) return;
        deleting = null;
        busyKey = row.key;
        try {
            const result = await projectStore.remove(projectTarget(row.project));
            if (result.status !== "deleted") return;
            toastDone(toastStore, `Deleted ${result.name}`);
            await list();
        } catch (error) {
            toastError(toastStore, serviceErrorMessage(error, `Couldn't delete ${row.project.name}`));
            if (error?.code === "project_not_found" || error?.code === "project_changed") await list();
        } finally {
            busyKey = null;
        }
    }

    // Saves the typed name: an invalid one stays to fix (or, on blur,
    // cancels), the same name just closes the field.
    async function saveRename({ blur = false } = {}) {
        const row = renaming;
        if (!row || busyKey) return;
        if (check.error) {
            if (blur) cancelRename();
            return;
        }
        renaming = null;
        if (check.same) return;
        const name = check.name;
        busyKey = row.key;
        try {
            const result = await projectStore.rename(projectTarget(row.project), name);
            if (result.status !== "renamed") return;
            selectedKey = result.path;
            toastDone(toastStore, `Renamed to ${result.name}`);
            await list();
        } catch (error) {
            toastError(toastStore, serviceErrorMessage(error, `Couldn't rename ${row.project.name}`));
            if (error?.code === "project_not_found" || error?.code === "project_changed") await list();
        } finally {
            busyKey = null;
        }
    }

    // Duplicates the row's project in its folder, then selects the copy and
    // scrolls it into view.
    async function duplicate(row) {
        if (row.actions.duplicate?.disabled || busyKey) return;
        // A delete asking on another row backs out.
        deleting = null;
        busyKey = row.key;
        try {
            const result = await projectStore.duplicate(projectTarget(row.project), copyName(projects, row.project.name));
            if (result.status !== "duplicated") return;
            toastDone(toastStore, `Duplicated as ${result.name}`);
            selectedKey = result.path;
            await list();
            await tick();
            body?.querySelector("tr.selected")?.scrollIntoView({ block: "nearest", behavior: "auto" });
        } catch (error) {
            toastError(toastStore, serviceErrorMessage(error, `Couldn't duplicate ${row.project.name}`));
            if (error?.code === "project_not_found" || error?.code === "project_changed") await list();
        } finally {
            busyKey = null;
        }
    }

    function renameKeydown(event) {
        if (event.key === "Enter") {
            event.preventDefault();
            event.stopPropagation();
            saveRename();
        } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.stopPropagation();
        }
    }

    function handleKeydown(event) {
        if (event.key === "Escape") {
            event.stopImmediatePropagation();
            modalStore.close();
        } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            const step = event.key === "ArrowDown" ? 1 : -1;
            select(Math.max(0, Math.min(model.rows.length - 1, selectedIndex + step)));
        } else if (event.key === "Enter" && !event.target.closest?.("button")) {
            event.preventDefault();
            openRow();
        }
    }

    // Not on mobile: a focused field asks for the keyboard.
    function focus(node) {
        if (!$mobile) setTimeout(() => node.focus(), 10);
    }

    onMount(() => {
        list().finally(() => (ready = true));
        // Another client's rename, duplicate or delete: read the list again.
        return projectStore.onChanged(() => list());
    });
</script>

{#if $modalStore[0] && $phoneWidth}
    <div class="projects card flex flex-col text-sm bg-surface-50-800-token text-surface-900-50-token rounded-0" data-testid="projects">
        <header class="flex items-center gap-2 px-4 pt-4">
            <h2 class="text-lg font-bold">Projects</h2>
            <span class="text-xs opacity-60" data-testid="projects-summary">{model.count} · {model.total}</span>
            <div class="flex-1"></div>
            <button class="w-9 h-9 grid place-items-center" aria-label="Close" on:click={modalStore.close}><X size={18} /></button>
        </header>

        <div class="flex gap-2 px-4 py-3">
            <label class="flex items-center gap-2 bg-white dark:bg-surface-700 px-3 h-10 flex-1 min-w-0">
                <Search size={15} class="opacity-50 shrink-0" />
                <input class="bg-transparent border-0 ring-0 focus:ring-0 p-0 text-base w-full"
                       type="search"
                       name="project-filter"
                       aria-label="Filter projects"
                       autocomplete="off"
                       autocorrect="off"
                       autocapitalize="off"
                       spellcheck="false"
                       placeholder="Filter"
                       bind:value={filter} />
            </label>
            <select class="select h-10 w-auto py-0 pl-3 pr-8 text-sm bg-white dark:bg-surface-700 border-0 rounded-none"
                    name="project-sort" aria-label="Sort" bind:value={phoneSort}>
                {#each PHONE_SORTS as choice}<option value={choice.label}>{choice.label}</option>{/each}
            </select>
        </div>

        <ul bind:this={body} class="flex-1 overflow-y-auto bg-white dark:bg-surface-700">
            {#each model.rows as row (row.key)}
                <li class="phone-row" data-testid="project-row" aria-busy={busyKey === row.key}>
                    {#if row.kind === "path"}
                        <button class="flex-1 min-w-0 text-left py-3" on:click={() => openRow(row)}>
                            <div class="font-medium text-[0.9375rem]">Open path</div>
                            <div class="text-xs opacity-60 truncate mt-0.5">{row.target.path}</div>
                        </button>
                    {:else if renaming?.key === row.key}
                        <div class="flex-1 min-w-0 py-2 pr-3">
                            <input class="input h-10 px-2 text-base w-full rounded-none {check?.error ? 'input-error' : ''}"
                                   type="text"
                                   name="project-name"
                                   aria-label="New name for {row.project.name}"
                                   aria-invalid={!!check?.error}
                                   autocomplete="off"
                                   autocorrect="off"
                                   autocapitalize="off"
                                   spellcheck="false"
                                   bind:value={draft}
                                   on:keydown={renameKeydown} />
                            <div class="flex items-center gap-2 mt-2">
                                <span class="text-xs flex-1 min-w-0 truncate {check?.error ? 'text-error-500' : 'opacity-60'}" data-testid="rename-error">{check?.error ?? `${check?.name ?? ""}.marasi`}</span>
                                <button class="btn btn-sm {neutralVariant($modeCurrent)}" on:click={cancelRename}>Cancel</button>
                                <button class="btn btn-sm {primaryVariant($modeCurrent)}" disabled={!!check?.error} on:click={() => saveRename()}>Rename</button>
                            </div>
                        </div>
                    {:else}
                        <button class="flex-1 min-w-0 text-left py-3"
                                disabled={busyKey === row.key}
                                title={row.actions.open.reason ?? `Open ${row.project.name}`}
                                on:click={() => openRow(row)}>
                            <div class="flex items-center gap-2">
                                <span class="font-medium truncate text-[0.9375rem]">{row.project.name}</span>
                                {#if row.open}<span class="badge text-3xs variant-soft-primary rounded-none shrink-0">Open</span>{/if}
                                <span class="flex-1"></span>
                                <span class="tabular-nums shrink-0">{row.size}</span>
                            </div>
                            <div class="flex gap-2 text-xs opacity-60 mt-0.5">
                                <span class="truncate flex-1">{row.folder}</span>
                                <span class="shrink-0">{row.changed}</span>
                            </div>
                        </button>
                        <button class="w-11 h-11 grid place-items-center shrink-0 opacity-60"
                                aria-label="Actions for {row.project.name}"
                                data-testid="project-more"
                                disabled={busyKey === row.key}
                                on:click={() => openSheet(row)}><MoreHorizontal size={18} /></button>
                    {/if}
                </li>
            {/each}
            {#if ready && !model.rows.length}
                <li class="p-6 text-center text-xs opacity-60">{projects.length ? "No projects match" : "No projects yet"}</li>
            {/if}
        </ul>

        <footer class="p-4">
            <button class="btn w-full h-11 {primaryVariant($modeCurrent)}" on:click={newProject}>
                <Plus size={16} /><span>New Project</span>
            </button>
        </footer>
    </div>

    {#if sheetRow}
        <ProjectActionSheet row={sheetRow}
                            bind:confirming={sheetConfirming}
                            busy={busyKey === sheetRow.key}
                            on:close={closeSheet}
                            on:rename={() => fromSheet(startRename)}
                            on:duplicate={() => fromSheet(duplicate)}
                            on:copy={() => fromSheet(copyPath)}
                            on:delete={() => fromSheet(deleteFromSheet)}
                            on:open={() => fromSheet(openRow)} />
    {/if}
{:else if $modalStore[0]}
    <!-- svelte-ignore a11y-no-static-element-interactions -->
    <div class="projects card w-[min(1040px,94vw)] max-h-[80vh] flex flex-col shadow-xl text-sm bg-surface-50-800-token text-surface-900-50-token rounded-0"
         data-testid="projects"
         on:keydown={handleKeydown}>
        <header class="flex flex-wrap items-center gap-x-3 gap-y-2 p-4 pb-3">
            <h2 class="text-base font-bold">Projects</h2>
            <span class="text-xs opacity-60" data-testid="projects-summary">
                {model.count} {model.count === 1 ? "project" : "projects"} · {model.total} on disk
            </span>
            <div class="flex-1"></div>
            <label class="flex items-center gap-2 bg-white dark:bg-surface-700 px-2 h-8 w-64 max-w-full">
                <Search size={14} class="opacity-50 shrink-0" />
                <input class="bg-transparent border-0 ring-0 focus:ring-0 p-0 text-sm w-full"
                       type="search"
                       name="project-filter"
                       aria-label="Filter projects"
                       autocomplete="off"
                       autocorrect="off"
                       autocapitalize="off"
                       spellcheck="false"
                       placeholder="Filter by name or path"
                       use:focus
                       bind:value={filter} />
            </label>
            <button aria-label="Close" on:click={modalStore.close}><X size={16} /></button>
        </header>

        <div bind:this={body} class="overflow-y-auto flex-1 min-h-[12rem] bg-white dark:bg-surface-700 mx-4">
            <table class="w-full text-left table-fixed">
                <thead class="sticky top-0 z-10 bg-surface-100 dark:bg-surface-600 text-xs uppercase tracking-wide">
                    <tr>
                        {#each COLUMNS as column}
                            <th class="px-3 py-2 font-medium {column.width}"
                                aria-sort={sort.by === column.by ? (ascending(column.by) ? "ascending" : "descending") : "none"}>
                                <button class="inline-flex items-center gap-1 uppercase" on:click={() => (sort = sortBy(sort, column.by))}>
                                    {column.label}
                                    {#if sort.by === column.by}
                                        <svelte:component this={ascending(column.by) ? ArrowUp : ArrowDown} size={11} />
                                    {/if}
                                </button>
                            </th>
                        {/each}
                        <th class="px-3 py-2 w-44"><span class="sr-only">Actions</span></th>
                    </tr>
                </thead>
                <tbody>
                    {#each model.rows as row, i (row.key)}
                        <tr class="project-row {i === selectedIndex ? 'selected' : ''}"
                            data-testid="project-row"
                            aria-busy={busyKey === row.key}
                            on:click={() => (selectedKey = row.key)}
                            on:dblclick={() => renaming?.key !== row.key && openRow(row)}>
                            {#if row.kind === "path"}
                                <td class="px-3 py-2" colspan="4">
                                    <div class="font-medium truncate">Open path</div>
                                    <div class="text-xs opacity-60 truncate">{row.target.path}</div>
                                </td>
                                <td class="px-3 py-2 text-right">
                                    <button class="btn btn-sm h-7 {primaryVariant($modeCurrent)}" on:click|stopPropagation={() => openRow(row)}>Open</button>
                                </td>
                            {:else}
                                <td class="px-3 py-2">
                                    {#if renaming?.key === row.key}
                                        <input class="input h-7 py-0 px-1 text-sm w-full rounded-none {check?.error ? 'input-error' : ''}"
                                               type="text"
                                               name="project-name"
                                               aria-label="New name for {row.project.name}"
                                               aria-invalid={!!check?.error}
                                               autocomplete="off"
                                               autocorrect="off"
                                               autocapitalize="off"
                                               spellcheck="false"
                                               bind:value={draft}
                                               on:keydown={renameKeydown}
                                               on:blur={() => saveRename({ blur: true })}
                                               on:click|stopPropagation
                                               on:dblclick|stopPropagation />
                                        {#if check?.error}<div class="text-xs text-error-500 mt-0.5" data-testid="rename-error">{check.error}</div>{/if}
                                    {:else}
                                        <div class="font-medium truncate flex items-center gap-2">
                                            <span class="truncate" title={row.project.name}>{row.project.name}</span>
                                            {#if row.open}<span class="badge text-3xs variant-soft-primary rounded-none">Open</span>{/if}
                                        </div>
                                        <div class="text-xs opacity-60 truncate" title={row.project.path}>{row.folder}</div>
                                    {/if}
                                </td>
                                <td class="px-3 py-2 text-right tabular-nums">{row.size}</td>
                                <td class="px-3 py-2 text-right tabular-nums opacity-80">{row.pairs}</td>
                                <td class="px-3 py-2 text-right opacity-80 truncate" title={row.project.modifiedAt}>{row.changed}</td>
                                <td class="px-3 py-2">
                                    {#if deleting?.key === row.key}
                                    <div class="flex justify-end items-center gap-1" data-testid="project-delete-confirm">
                                        <button class="btn btn-sm h-7 {primaryVariant($modeCurrent)}"
                                                data-testid="project-delete-confirm-button"
                                                title="Delete {row.project.name} ({row.size}) for good"
                                                on:click|stopPropagation={confirmDelete}>Delete</button>
                                        <button class="btn btn-sm h-7 {neutralVariant($modeCurrent)}"
                                                data-testid="project-keep"
                                                on:click|stopPropagation={cancelEdit}>Keep</button>
                                    </div>
                                    {:else}
                                    <div class="row-actions flex justify-end items-center gap-1">
                                        {#if row.actions.rename}
                                            <button aria-label="Rename {row.project.name}"
                                                    title={row.actions.rename.reason ?? "Rename"}
                                                    disabled={row.actions.rename.disabled || busyKey === row.key}
                                                    on:click|stopPropagation={() => startRename(row)}><Pencil size={14} /></button>
                                        {/if}
                                        {#if row.actions.reveal}
                                            <button title="Show in Finder"
                                                    aria-label="Show {row.project.name} in Finder"
                                                    data-testid="project-reveal"
                                                    disabled={row.actions.reveal.disabled}
                                                    on:click|stopPropagation={() => reveal(row)}><FolderSearch size={14} /></button>
                                        {/if}
                                        {#if row.actions.duplicate}
                                            <button aria-label="Duplicate {row.project.name}"
                                                    title={row.actions.duplicate.reason ?? "Duplicate"}
                                                    data-testid="project-duplicate"
                                                    disabled={row.actions.duplicate.disabled || busyKey === row.key}
                                                    on:click|stopPropagation={() => duplicate(row)}><Copy size={14} /></button>
                                        {/if}
                                        {#if row.actions.delete}
                                            <button aria-label="Delete {row.project.name}"
                                                    title={row.actions.delete.reason ?? "Delete"}
                                                    data-testid="project-delete"
                                                    disabled={row.actions.delete.disabled || busyKey === row.key}
                                                    on:click|stopPropagation={() => askDelete(row)}><Trash2 size={14} /></button>
                                        {/if}
                                        <button class="btn btn-sm h-7 ml-1 {primaryVariant($modeCurrent)}"
                                                disabled={row.actions.open.disabled || busyKey === row.key}
                                                title={row.actions.open.reason ?? `Open ${row.project.name}`}
                                                on:click|stopPropagation={() => openRow(row)}>Open</button>
                                    </div>
                                    {/if}
                                </td>
                            {/if}
                        </tr>
                    {/each}
                </tbody>
            </table>
            {#if ready && !model.rows.length}
                <div class="p-6 text-center text-xs opacity-60">{projects.length ? "No projects match" : "No projects yet"}</div>
            {/if}
        </div>

        <footer class="flex items-center gap-2 p-4 pt-3">
            <!-- Open Other…: a local connection on the desktop; a remote opens from the list or a typed path. -->
            {#if model.openOther}
                <button class="btn btn-sm {neutralVariant($modeCurrent)}" on:click={openOther}>
                    <FolderOpen size={14} /><span>Open Other…</span>
                </button>
            {/if}
            <div class="flex-1"></div>
            <button class="btn btn-sm {primaryVariant($modeCurrent)}" on:click={newProject}>
                <Plus size={14} /><span>New Project</span>
            </button>
        </footer>
    </div>
{/if}

<style>
    .phone-row {
        display: flex;
        align-items: center;
        gap: 4px;
        padding-left: 1rem;
        padding-right: 0.25rem;
        border-top: 1px solid rgb(var(--color-surface-500) / 0.15);
    }

    .phone-row:first-child {
        border-top: 0;
    }

    .phone-row > button:first-child:active {
        opacity: 0.6;
    }

    .phone-row[aria-busy="true"] {
        opacity: 0.6;
    }

    .project-row {
        cursor: default;
        border-top: 1px solid rgb(var(--color-surface-500) / 0.15);
    }

    .project-row:hover,
    .project-row.selected {
        background-color: rgb(var(--color-primary-100));
    }

    :global(.dark) .project-row:hover,
    :global(.dark) .project-row.selected {
        background-color: rgb(var(--color-primary-500) / 0.2);
    }

    .project-row[aria-busy="true"] {
        opacity: 0.6;
    }

    /* Row action icons: faint until the row is hovered or selected; always
       shown, with bigger targets, on touch (no hover). */
    .row-actions > button:not(.btn) {
        display: grid;
        place-items: center;
        width: 28px;
        height: 28px;
        opacity: 0.4;
    }

    .project-row:hover .row-actions > button:not(.btn),
    .project-row.selected .row-actions > button:not(.btn) {
        opacity: 0.8;
    }

    .row-actions > button:not(.btn):hover {
        opacity: 1 !important;
        background: rgb(var(--color-surface-500) / 0.15);
    }

    :global(html.mobile) .row-actions > button:not(.btn) {
        opacity: 1;
        width: 36px;
        height: 36px;
    }

    .row-actions > button:not(.btn):disabled {
        opacity: 0.15 !important;
        cursor: not-allowed;
    }
</style>
