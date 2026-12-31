<script>
    // Export Project: streams a consistent `.marasi` snapshot of the open
    // project from GET /project/export straight to disk (desktop save dialog)
    // or to the system share sheet (iOS/Android), showing live progress and
    // cleaning up any partial file on cancel or connection drop.
    import { getModalStore, getToastStore, modeCurrent, ProgressBar } from "@skeletonlabs/skeleton";
    import { onDestroy } from "svelte";
    import { Download, Share2, X } from "lucide-svelte";
    import { loadedProject } from "../../stores/projectStore.js";
    import { service } from "../service/index.js";
    import { on } from "../runtime.js";
    import { mobile } from "../platform.js";
    import { interceptModalEscape } from "../overlayIsolation.js";
    import { neutralVariant, primaryVariant } from "../launchpad/format.js";
    import { toastSuccess } from "../toasts.js";
    import { formatBytes } from "../home/overview.js";
    import {
        createProjectExporter,
        exportErrorText,
        exportFilename,
        exportProgressPercent,
        exportProgressText,
    } from "../projectExport.js";
    import { CancelDownload, DownloadFileAs } from "../bindings/github.com/tfkr-ae/marasi-app/app.js";

    export let parent;
    const modalStore = getModalStore();
    const toastStore = getToastStore();

    const exporter = createProjectExporter({
        client: service,
        downloadFileAs: DownloadFileAs,
        cancelDownload: CancelDownload,
        subscribeProgress: on,
    });

    $: project = $modalStore[0]?.meta?.project ?? $loadedProject;
    $: projectName = project?.name ?? "project";
    $: filename = exportFilename(projectName);
    $: sizeText = typeof project?.size === "number" && Number.isFinite(project.size) ? formatBytes(project.size) : null;

    let exporting = false;
    let progress = null;
    let error = "";
    let active = null;
    let closeAfterCancel = false;

    $: progressText = exportProgressText(progress);
    $: progressPercent = exportProgressPercent(progress);

    // While an export streams, Escape (and Android Back) cancels the transfer
    // instead of closing the modal and leaving the download running.
    let releaseEscape = null;
    $: if (exporting && !releaseEscape) releaseEscape = interceptModalEscape(cancelExport);
    $: if (!exporting && releaseEscape) {
        releaseEscape();
        releaseEscape = null;
    }

    onDestroy(() => {
        releaseEscape?.();
        active?.cancel();
    });

    async function startExport() {
        if (exporting || !project) return;
        exporting = true;
        progress = null;
        error = "";
        closeAfterCancel = false;

        const run = exporter.start({
            name: projectName,
            path: project.path ?? null,
            onProgress: (next) => {
                if (active === run) progress = next;
            },
        });
        active = run;

        try {
            const result = await run.promise;
            if (active !== run) return;
            active = null;
            exporting = false;
            progress = null;

            if (result.status === "exported") {
                modalStore.close();
                toastSuccess(toastStore, $mobile ? `Shared ${result.filename}` : `Exported ${result.filename}`);
            } else if (result.status === "superseded" || closeAfterCancel) {
                modalStore.close();
            }
        } catch (err) {
            if (active !== run) return;
            active = null;
            exporting = false;
            progress = null;
            error = exportErrorText(err);
        }
    }

    function cancelExport() {
        active?.cancel();
    }

    function closeModal() {
        if (exporting) {
            closeAfterCancel = true;
            active?.cancel();
            return;
        }
        modalStore.close();
    }
</script>

{#if $modalStore[0]}
    <div class="card p-4 w-modal max-h-[85vh] overflow-y-auto overscroll-contain shadow-xl space-y-3 text-sm text-surface-900-50-token rounded-0"
         data-testid="export-project-modal">
        <header class="flex justify-between items-center gap-2">
            <h2 class="text-base font-bold text-balance">{$modalStore[0].title ?? "Export Project"}</h2>
            <button type="button" class="w-8 h-8 grid place-items-center hover:bg-surface-500/15" aria-label="Close" on:click={closeModal}>
                <X size={16} aria-hidden="true" />
            </button>
        </header>

        <div class="space-y-2">
            <div class="flex items-baseline justify-between gap-2 bg-surface-100 dark:bg-surface-700 px-3 py-2 min-w-0">
                <span class="font-medium truncate min-w-0" title={projectName} data-testid="export-project-name">{projectName}</span>
                <span class="font-mono text-2xs text-dim-70 truncate max-w-[55%] shrink-0 tabular-nums" translate="no" title={filename} data-testid="export-project-file">
                    {filename}{#if sizeText}{" · "}{sizeText}{/if}
                </span>
            </div>

            <dl class="space-y-1.5 text-xs" data-testid="export-project-contents">
                <div class="flex gap-2">
                    <dt class="font-semibold w-16 shrink-0">Included</dt>
                    <dd class="text-dim-80">Captured traffic, findings, test cases, saved extension data and settings.</dd>
                </div>
                <div class="flex gap-2">
                    <dt class="font-semibold w-16 shrink-0">Excluded</dt>
                    <dd class="text-dim-80">Extension secrets and API keys stay local to this machine.</dd>
                </div>
            </dl>
        </div>

        {#if exporting}
            <div class="space-y-1.5 pt-1" data-testid="export-progress">
                <p id="export-progress-text" class="text-xs tabular-nums" role="status" aria-live="polite">
                    {progressText}
                </p>
                <ProgressBar value={progressPercent} max={100} height="h-1.5" meter="bg-primary-500" labelledby="export-progress-text" />
                <p class="text-2xs text-dim-60">Cancelling deletes any partial file.</p>
            </div>
        {/if}

        {#if error}
            <p class="text-xs text-error-600 dark:text-error-400" role="alert" data-testid="export-error">{error}</p>
        {/if}

        <footer class="flex gap-2 justify-end pt-1">
            {#if exporting}
                <button type="button" class="btn btn-sm {neutralVariant($modeCurrent)}"
                        data-testid="export-cancel"
                        on:click={cancelExport}>Cancel</button>
            {:else}
                <button type="button" class="btn btn-sm {neutralVariant($modeCurrent)}"
                        on:click={closeModal}>Cancel</button>
                <button type="button" class="btn btn-sm {primaryVariant($modeCurrent)}"
                        data-testid="export-start"
                        disabled={!project}
                        on:click={startExport}>
                    {#if $mobile}
                        <Share2 size={14} aria-hidden="true" /><span>{error ? "Try Again" : "Share…"}</span>
                    {:else}
                        <Download size={14} aria-hidden="true" /><span>{error ? "Try Again" : "Export…"}</span>
                    {/if}
                </button>
            {/if}
        </footer>
    </div>
{/if}
