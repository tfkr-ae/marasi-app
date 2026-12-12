<script context="module">
    import { findMemory } from "../../lib/editorFindMemory.js";
    import { COMPACT_EDITOR_THEME, luaCompletion, luaLanguage } from "../../lib/editorLua.js";

    const workshopFind = findMemory("workshop");

    // The built-in Checkpoint holds traffic in its own page, so it is not a
    // Workshop script.
    const NOT_SCRIPTS = new Set(["checkpoint"]);
    const BUILT_IN_SOURCE = "marasi-internal";

    // The project setting that hides the built-in Scratch box. The service
    // refuses to delete a built-in (extension_built_in), so Scratch is hidden
    // instead, and a hidden Scratch is disabled so it runs nothing.
    const SCRATCH_HIDDEN = "workshop.scratch-hidden";

    // What a new script starts with. Its startup draws an icon, which gives
    // it a page in the rail, and that page's main view, so enabling it shows
    // its interface there at once.
    const newScriptCode = (name) => `-- ${name}
function startup()
  marasi.gui:render("icon", { type = "icon", icon = "Puzzle", size = 18 })
  marasi.gui:render("main", {
    type = "v-stack",
    children = {
      { type = "text", tag = "h3", value = { default = "${name}" } },
      { type = "text", value = { bind = "seen", default = "0 responses seen" } },
    },
  })
end

local seen = 0
function processResponse(res)
  seen = seen + 1
  marasi.gui:update("seen", seen .. " responses seen")
end
`;
</script>

<script>
    import { editorTheme } from "../../lib/editorTheme.js";
    import { editorVim } from "../../lib/editorVimApp.js";
    import { getDrawerStore, getToastStore, modeCurrent } from "@skeletonlabs/skeleton";
    import CodeMirror from "svelte-codemirror-editor";
    import { extensionsStore, WORKSHOP } from "../../stores/extensionsStore.js";
    import { luaErrorText } from "../../lib/extensions/luaError.js";
    import MarasiMenu from "../../lib/components/MarasiMenu/MarasiMenu.svelte";
    import { useMenuActions } from "../../lib/keybindings/app.js";
    import {
        ArrowLeft,
        EditIcon,
        FileCode,
        ExternalLink,
        Eye,
        EyeOff,
        Pencil,
        Plus,
        Puzzle,
        ScrollText,
        SquarePlay,
        ToggleLeftIcon,
        Trash2,
    } from "lucide-svelte";
    import { extensions, extensions_ui, workshopCode, marasiConfig } from "../../stores";
    import { isSuperseded } from "../../lib/service/errors.js";
    import { toastDone, toastError } from "../../lib/toasts.js";
    import { goToRoute } from "../../lib/navigation.js";
    import { onMount } from "svelte";
    import { service } from "../../lib/service/index.js";
    import { createClientSettings } from "../../stores/clientSettingsApi.js";
    import { neutralButton, primaryButton } from "../../lib/launchpad/format.js";

    const toastStore = getToastStore();
    const drawerStore = getDrawerStore();

    // "library" lists the scripts as boxes; "editor" edits the selected one.
    let view = "library";
    let selected = null;
    let code = "";
    let creating = false;
    let newName = "";
    let confirmingDelete = null;

    const projectSettings = createClientSettings(service);
    let scratchHidden = false;
    onMount(() => {
        projectSettings
            .get(SCRATCH_HIDDEN)
            .then((setting) => (scratchHidden = setting?.value === true))
            .catch(report);
    });

    $: scripts = $extensions.filter((ext) => !NOT_SCRIPTS.has(ext.Name) && !(scratchHidden && ext.Name === WORKSHOP));
    $: enabledCount = scripts.filter((ext) => ext.Enabled).length;
    $: current = scripts.find((ext) => ext.Name === selected);

    // An enabled script has a page in the rail when it draws an icon or ships
    // a web component (the layout's rule); its interface is drawn there, not
    // in its box.
    const hasPage = (ui, ext) => ext.Enabled && Boolean(ui[ext.Name]?.icon || ext.UICode);
    const open = (ext) => goToRoute("/extension/" + encodeURIComponent(ext.Name));
    const isBuiltIn = (ext) => ext.SourceURL === BUILT_IN_SOURCE;
    const label = (ext) => (ext.Name === WORKSHOP ? "Scratch" : ext.Name);

    function report(error) {
        // A connection switch stopped it: nothing to report.
        if (isSuperseded(error)) return;
        toastError(toastStore, luaErrorText(error), undefined, { sticky: true });
    }

    async function edit(name) {
        try {
            code = name === WORKSHOP ? $workshopCode : await extensionsStore.code(name);
            selected = name;
            view = "editor";
        } catch (error) {
            report(error);
        }
    }

    function back() {
        view = "library";
        confirmingDelete = null;
    }

    // Runs the editor's Lua on the service, which stores it when it runs.
    function run() {
        if (!selected) return;
        const name = selected;
        extensionsStore
            .run(name, code)
            .then(() => {
                if (name === WORKSHOP) workshopCode.set(code);
                toastDone(toastStore, `Ran ${name === WORKSHOP ? "Workshop" : name}`);
            })
            .catch(report);
    }

    function toggle(ext) {
        extensionsStore
            .setEnabled(ext.Name, !ext.Enabled)
            .then(() => toastDone(toastStore, `${ext.Enabled ? "Disabled" : "Enabled"} ${label(ext)}`))
            .catch(report);
    }

    // A name no script has yet: "New script", then "New script 2", and on.
    function freshName() {
        const taken = new Set($extensions.map((ext) => ext.Name.toLowerCase()));
        let name = "New script";
        for (let n = 2; taken.has(name.toLowerCase()); n++) name = `New script ${n}`;
        return name;
    }

    function startCreating() {
        newName = freshName();
        creating = true;
    }

    // Selects the prefilled name so typing replaces it.
    const selectOnMount = (node) => {
        node.select();
    };

    function create() {
        const name = newName.trim();
        if (!name) return;
        if (scripts.some((ext) => ext.Name.toLowerCase() === name.toLowerCase()) || NOT_SCRIPTS.has(name)) {
            toastError(toastStore, `A script named ${name} already exists. Choose another name.`);
            return;
        }
        extensionsStore
            .add(name, newScriptCode(name))
            .then(() => {
                creating = false;
                newName = "";
                toastDone(toastStore, `Added ${name}`);
                return edit(name);
            })
            .catch(report);
    }

    function remove(ext) {
        if (confirmingDelete !== ext.Name) {
            confirmingDelete = ext.Name;
            return;
        }
        confirmingDelete = null;
        extensionsStore
            .remove(ext.Name)
            .then(() => {
                if (selected === ext.Name) back();
                toastDone(toastStore, `Deleted ${ext.Name}`);
            })
            .catch(report);
    }

    async function hideScratch(ext) {
        try {
            if (ext.Enabled) await extensionsStore.setEnabled(ext.Name, false);
            await projectSettings.set(SCRATCH_HIDDEN, true);
            scratchHidden = true;
            if (selected === ext.Name) back();
            toastDone(toastStore, "Hid Scratch");
        } catch (error) {
            report(error);
        }
    }

    async function showScratch() {
        try {
            await projectSettings.delete(SCRATCH_HIDDEN);
            scratchHidden = false;
        } catch (error) {
            report(error);
        }
    }

    function showLogs(name) {
        if ($drawerStore.open) {
            drawerStore.close();
            return;
        }
        drawerStore.open({
            id: "extension-logs",
            meta: { extensionName: name },
            height: "h-full",
            width: "w-3/5",
            position: "right",
        });
    }

    const workshopMenu = [
        {
            actionId: "workshop.toggle-settings",
            icon: ToggleLeftIcon,
            handler: () => {
                if (view === "editor") back();
                else if (creating) creating = false;
                else startCreating();
            },
        },
        {
            actionId: "workshop.edit-code",
            icon: EditIcon,
            handler: () => {
                if (view !== "editor") return edit(WORKSHOP);
                document.querySelector('div[data-language="lua"] .cm-content')?.focus();
            },
        },
        {
            actionId: "workshop.update-code",
            icon: SquarePlay,
            handler: run,
        },
        {
            actionId: "workshop.show-logs",
            icon: FileCode,
            handler: () => showLogs(selected ?? WORKSHOP),
        },
    ];
    useMenuActions(workshopMenu);

    $: theme = editorTheme($modeCurrent);
    $: editorExtensions = [
        COMPACT_EDITOR_THEME,
        ...($marasiConfig.VimEnabled ? editorVim() : []),
        luaLanguage,
        luaCompletion,
        ...workshopFind,
    ];
</script>

<MarasiMenu paletteTier="page" pageName="Workshop" pageEntries={workshopMenu} />

{#if view === "library"}
    <div class="flex flex-col gap-3 p-4 text-surface-900-50-token">
        <header class="flex flex-wrap items-center gap-x-6 gap-y-2">
            <h2 class="text-lg font-bold">Workshop</h2>
            <div class="flex gap-4 text-xs uppercase tracking-wider opacity-70">
                <span><strong class="font-mono text-sm tabular-nums">{scripts.length}</strong> scripts</span>
                <span><strong class="font-mono text-sm tabular-nums text-success-600">{enabledCount}</strong> enabled</span>
            </div>
            <button type="button" class="{primaryButton($modeCurrent)} ml-auto" on:click={() => (creating ? (creating = false) : startCreating())}>
                <Plus size="16" /><span>New script</span>
            </button>
        </header>

        {#if creating}
            <form
                class="flex flex-wrap items-end gap-2 p-3 bg-surface-100 dark:bg-surface-800 border border-surface-300 dark:border-surface-600"
                on:submit|preventDefault={create}
            >
                <label class="flex flex-col gap-1 text-xs uppercase tracking-wider opacity-80">
                    Script name
                    <!-- svelte-ignore a11y-autofocus -->
                    <input
                        class="input w-64 font-mono normal-case tracking-normal bg-white dark:bg-surface-700"
                        bind:value={newName}
                        placeholder="Script name"
                        autofocus
                        use:selectOnMount
                        spellcheck="false"
                    />
                </label>
                <button type="submit" class={primaryButton($modeCurrent)} disabled={!newName.trim()}>Add script</button>
                <button type="button" class={neutralButton($modeCurrent)} on:click={() => (creating = false)}>Cancel</button>
            </form>
        {/if}

        <div class="grid gap-3" style="grid-template-columns: repeat(auto-fill, minmax(300px, 1fr));">
            {#each scripts as ext (ext.ID)}
                {@const page = hasPage($extensions_ui, ext)}
                <article
                    class="relative flex flex-col bg-surface-50 dark:bg-surface-800 border border-surface-300 dark:border-surface-600 pl-1"
                    data-testid="workshop-script"
                >
                    <span
                        class="absolute left-0 top-0 bottom-0 w-1 {ext.Enabled ? 'bg-success-500' : 'bg-surface-400'}"
                        aria-hidden="true"
                    ></span>

                    <div class="flex items-start gap-2 px-3 pt-3">
                        <div class="min-w-0">
                            {#if page}
                                <h3 class="font-bold truncate">
                                    <button
                                        type="button"
                                        class="inline-flex items-center gap-1 hover:underline hover:text-primary-500"
                                        on:click={() => open(ext)}
                                        title="Open {label(ext)}'s page"
                                    >
                                        {label(ext)}<ExternalLink size="13" class="opacity-70" />
                                    </button>
                                </h3>
                            {:else}
                                <h3 class="font-bold truncate">{label(ext)}</h3>
                            {/if}
                            {#if ext.Description}<p class="text-xs opacity-70">{ext.Description}</p>{/if}
                        </div>
                        <span
                            class="ml-auto text-xs font-bold uppercase tracking-wider px-2 py-0.5 {ext.Enabled
                                ? 'bg-success-500 text-surface-900'
                                : 'bg-surface-200 dark:bg-surface-700 opacity-80'}">{ext.Enabled ? "Enabled" : "Disabled"}</span
                        >
                    </div>

                    {#if ext.Enabled && !page}
                        <p class="flex items-center gap-2 px-3 pt-2 text-xs opacity-70">
                            <Puzzle size="14" />
                            No page: draw an "icon" in startup to add one to the rail.
                        </p>
                    {/if}
                    <div class="pb-3"></div>

                    <footer class="mt-auto flex flex-wrap items-center gap-1 px-3 py-2 border-t border-surface-300 dark:border-surface-600 bg-surface-100 dark:bg-surface-900">
                        <label class="flex items-center gap-2 cursor-pointer text-xs uppercase tracking-wider">
                            <input
                                type="checkbox"
                                class="checkbox"
                                checked={ext.Enabled}
                                on:change|preventDefault={() => toggle(ext)}
                                aria-label="{ext.Enabled ? 'Disable' : 'Enable'} {label(ext)}"
                            />
                            {ext.Enabled ? "On" : "Off"}
                        </label>
                        <div class="ml-auto flex flex-wrap justify-end gap-1">
                            <button type="button" class={neutralButton($modeCurrent)} on:click={() => edit(ext.Name)}>
                                <Pencil size="14" /><span>Edit</span>
                            </button>
                            <button type="button" class={neutralButton($modeCurrent)} on:click={() => showLogs(ext.Name)} title="Logs">
                                <ScrollText size="14" />
                            </button>
                            {#if ext.Name === WORKSHOP}
                                <button
                                    type="button"
                                    class={neutralButton($modeCurrent)}
                                    on:click={() => hideScratch(ext)}
                                    title="Hide Scratch: built-in scripts can't be deleted"
                                >
                                    <EyeOff size="14" /><span>Hide</span>
                                </button>
                            {:else if !isBuiltIn(ext)}
                                <button
                                    type="button"
                                    class={confirmingDelete === ext.Name ? primaryButton($modeCurrent) : neutralButton($modeCurrent)}
                                    on:click={() => remove(ext)}
                                    on:blur={() => confirmingDelete === ext.Name && (confirmingDelete = null)}
                                    title="Delete this script and its page"
                                >
                                    <Trash2 size="14" /><span>{confirmingDelete === ext.Name ? "Confirm?" : "Delete"}</span>
                                </button>
                            {/if}
                        </div>
                    </footer>
                </article>
            {/each}

            <button
                type="button"
                class="flex flex-col items-center justify-center gap-2 min-h-48 border border-dashed border-surface-400 opacity-70 hover:opacity-100 hover:border-primary-500"
                on:click={startCreating}
            >
                <Plus size="22" />
                <strong>New script</strong>
                <span class="text-xs">Starts a new extension with its own page</span>
            </button>
        </div>

        {#if scratchHidden}
            <div class="flex justify-end">
                <button type="button" class={neutralButton($modeCurrent)} on:click={showScratch}>
                    <Eye size="14" /><span>Show Scratch</span>
                </button>
            </div>
        {/if}
    </div>
{:else}
    <div class="flex flex-wrap items-center gap-2 px-3 py-2 border-b border-surface-300 dark:border-surface-600 bg-surface-50 dark:bg-surface-900 text-surface-900-50-token">
        <button type="button" class={neutralButton($modeCurrent)} on:click={back}>
            <ArrowLeft size="16" /><span>Library</span>
        </button>
        <strong class="font-mono">{current ? label(current) : selected}</strong>
        {#if current}
            <span class="text-xs uppercase tracking-wider {current.Enabled ? 'text-success-600' : 'opacity-60'}">
                {current.Enabled ? "Enabled" : "Disabled"}
            </span>
        {/if}
        <div class="ml-auto flex gap-1">
            {#if current && hasPage($extensions_ui, current)}
                <button type="button" class={neutralButton($modeCurrent)} on:click={() => open(current)}>
                    <ExternalLink size="14" /><span>Open</span>
                </button>
            {/if}
            {#if current}
                <button type="button" class={neutralButton($modeCurrent)} on:click={() => toggle(current)}>
                    {current.Enabled ? "Disable" : "Enable"}
                </button>
            {/if}
            <button type="button" class={neutralButton($modeCurrent)} on:click={() => showLogs(selected)}>
                <ScrollText size="14" /><span>Logs</span>
            </button>
            {#if current && !isBuiltIn(current)}
                <button
                    type="button"
                    class={confirmingDelete === current.Name ? primaryButton($modeCurrent) : neutralButton($modeCurrent)}
                    on:click={() => remove(current)}
                    on:blur={() => confirmingDelete === current?.Name && (confirmingDelete = null)}
                    title="Delete this script and its page"
                >
                    <Trash2 size="14" /><span>{confirmingDelete === current.Name ? "Confirm?" : "Delete"}</span>
                </button>
            {/if}
            <button
                type="button"
                class={primaryButton($modeCurrent)}
                on:click={run}
            >
                <SquarePlay size="14" /><span>Run</span>
            </button>
        </div>
    </div>
    <div>
        <CodeMirror bind:value={code} class="text-xs" {theme} extensions={editorExtensions} />
    </div>
{/if}
