<script>
	// Right/secondary Bench pane:
	// - Script snippets: Output (formatted JSON result + wrapped logs) | Run History (selectable runs + Load snapshot + Clear)
	// - Hook snippets: Live Feed (status, hits/errors, wrapped live logs) | Hook History (selectable sessions + Clear)
	// On desktop (`!$phoneWidth`), renders its own tab bar. On phones (`$phoneWidth`),
	// the parent `BenchWorkspace` controls `tab` (`"output" | "history"`) from the top
	// `Code | Output | History` tab bar.
	import { LoaderCircle, Trash2 } from "lucide-svelte";
	import { durationText, shortTime } from "../launchpad/format.js";
	import { phoneWidth } from "../platform.js";
	import { formatRunResult } from "./benchView.js";

	/** `"script"` or `"hook"`. */
	export let kind = "script";
	/** Active sub-tab: `"output"` (Output / Live Feed) or `"history"` (Run History / Hook History). */
	export let tab = "output";
	/** Script run state */
	export let runs = [];
	export let activeRun = null;
	export let selectedRun = null;
	/** Hook state */
	export let hook = { status: "detached", hooks: [], session: null };
	export let liveFeed = [];
	export let hookSessions = [];
	export let selectedSession = null;

	export let onSelectTab = (next) => {
		tab = next;
	};
	export let onSelectRun = () => {};
	export let onLoadSnapshot = () => {};
	export let onClearRuns = () => {};
	export let onSelectSession = () => {};
	export let onClearSessions = () => {};

	let showSnapshot = false;

	$: latestRun = runs[0] ?? null;
	$: latestJson = formatRunResult(latestRun?.result);
	$: inspectedJson = formatRunResult(selectedRun?.result);
	$: hookAttached = hook?.status === "attached";
	$: hookPending = hook?.status === "untrusted_pending";

	const LEVEL_CLASS = {
		error: "text-error-600 dark:text-error-400",
		warn: "text-warning-800 dark:text-warning-400",
		info: "text-dim-70",
	};

	const STATUS_DOT = {
		ok: "bg-success-500",
		error: "bg-error-500",
		stopped: "bg-warning-500",
	};

	const STATUS_BADGE = {
		ok: "bg-success-500/20 text-success-700 dark:text-success-400",
		error: "bg-error-500/20 text-error-600 dark:text-error-400",
		stopped: "bg-warning-500/25 text-warning-800 dark:text-warning-400",
	};
</script>

<div class="flex h-full min-h-0 flex-col bg-surface-50 dark:bg-surface-900" data-testid="workshop-output-pane">
	{#if !$phoneWidth}
		<div class="flex h-9 flex-none items-stretch border-b border-surface-500/30 px-2 text-xs" role="tablist" aria-label={kind === "hook" ? "Hook output" : "Script output"}>
			<button
				type="button"
				role="tab"
				aria-selected={tab === "output"}
				class="relative flex items-center gap-1.5 px-3 {tab === 'output' ? 'font-bold' : 'text-dim-70 hover:text-current'}"
				data-testid="workshop-tab-output"
				on:click={() => onSelectTab("output")}
			>
				{#if kind === "hook"}
					{#if hookAttached}<span class="h-2 w-2 rounded-full bg-success-500" aria-hidden="true"></span>{/if}
					Live Feed
				{:else}
					Output
				{/if}
				{#if tab === "output"}<span class="absolute -bottom-px left-0 right-0 h-0.5 bg-primary-500"></span>{/if}
			</button>
			<button
				type="button"
				role="tab"
				aria-selected={tab === "history"}
				class="relative flex items-center gap-1.5 px-3 {tab === 'history' ? 'font-bold' : 'text-dim-70 hover:text-current'}"
				data-testid="workshop-tab-history"
				on:click={() => onSelectTab("history")}
			>
				{kind === "hook" ? `Hook History (${hookSessions.length})` : `Run History (${runs.length})`}
				{#if tab === "history"}<span class="absolute -bottom-px left-0 right-0 h-0.5 bg-primary-500"></span>{/if}
			</button>
		</div>
	{/if}

	{#if kind === "hook"}
		{#if tab === "output"}
			<!-- Hook Live Feed -->
			<div class="flex min-h-0 flex-1 flex-col">
				<div class="pane-head flex h-8 flex-none items-center gap-2 border-b border-surface-500/20 bg-surface-100 px-3 text-2xs dark:bg-surface-800">
					<span class="inline-flex items-center gap-1.5 font-semibold">
						<span
							class="h-2 w-2 rounded-full {hookAttached ? 'bg-success-500' : hookPending ? 'bg-warning-500' : 'bg-surface-400'}"
							aria-hidden="true"
						></span>
						{#if hookAttached}
							Attached: {hook.snippetName || "Bench hook"}
						{:else if hookPending}
							Pending trust
						{:else}
							Detached
						{/if}
					</span>
					{#if hookAttached && hook.hooks?.length}
						<span class="truncate font-mono text-3xs text-dim-60">{hook.hooks.join(", ")}</span>
					{/if}
					<span class="min-w-0 flex-1"></span>
					{#if hook.session}
						<span class="flex-none font-mono text-3xs text-dim-70">
							{hook.session.hits} {hook.session.hits === 1 ? "hit" : "hits"} · {hook.session.errors} {hook.session.errors === 1 ? "error" : "errors"}
						</span>
					{/if}
				</div>
				<div class="min-h-0 flex-1 overflow-y-auto overflow-x-hidden">
					{#if liveFeed.length}
						{#each liveFeed as row, idx (`${row.time}-${idx}`)}
							<div class="bench-log-row border-b border-surface-500/15 px-3 py-1 font-mono text-2xs">
								<span class="text-dim-50">{shortTime(row.time)}</span>
								<span class="font-semibold uppercase {LEVEL_CLASS[row.level] ?? 'text-dim-60'}">{row.level}</span>
								<span class="bench-log-text">{row.text}</span>
							</div>
						{/each}
					{:else}
						<p class="p-4 text-xs text-dim-60">
							{hookAttached ? "Bench hook is attached. Waiting for matching proxy traffic…" : "Attach a hook snippet to watch live print() output and errors from proxy traffic."}
						</p>
					{/if}
				</div>
			</div>
		{:else}
			<!-- Hook History -->
			<div class="flex min-h-0 flex-1 flex-col">
				<div class="pane-head flex h-8 flex-none items-center justify-between gap-2 border-b border-surface-500/20 bg-surface-100 px-3 dark:bg-surface-800">
					<span class="text-3xs font-bold uppercase tracking-wider text-dim-60">Persisted sessions ({hookSessions.length})</span>
					{#if hookSessions.length}
						<button
							type="button"
							class="inline-flex h-6 items-center gap-1 px-2 text-2xs text-dim-70 hover:bg-surface-500/15 hover:text-current"
							title="Clear hook history"
							on:click={onClearSessions}
						>
							<Trash2 size={12} aria-hidden="true" />Clear
						</button>
					{/if}
				</div>
				{#if hookSessions.length}
					<div class="max-h-[42%] flex-none overflow-y-auto border-b border-surface-500/30">
						{#each hookSessions as session (session.id)}
							{@const active = !session.detachedAt}
							{@const picked = session.id === selectedSession?.id}
							<button
								type="button"
								class="flex w-full items-center gap-2 border-b border-surface-500/15 border-l-[3px] px-3 py-1.5 text-left text-xs {picked
									? 'border-l-primary-500 bg-primary-500/15'
									: 'border-l-transparent hover:bg-surface-500/10'}"
								on:click={() => onSelectSession(session.id)}
							>
								<span class="h-2 w-2 flex-none rounded-full {active ? 'bg-success-500' : 'bg-surface-400'}" aria-hidden="true"></span>
								<div class="min-w-0 flex-1">
									<div class="truncate font-semibold">{session.snippetName || "Unnamed hook"}</div>
									<div class="truncate font-mono text-3xs text-dim-60">
										{shortTime(session.attachedAt)} → {active ? "live" : shortTime(session.detachedAt)} · {session.hits} hits · {session.errors} err
									</div>
								</div>
								<span class="flex-none px-1.5 py-0.5 text-3xs font-semibold uppercase {active ? 'bg-success-500/20 text-success-700 dark:text-success-400' : 'bg-surface-500/15 text-dim-70'}">
									{active ? "Live" : "Ended"}
								</span>
							</button>
						{/each}
					</div>
					{#if selectedSession}
						<div class="flex min-h-0 flex-1 flex-col">
							<div class="pane-head flex h-7 flex-none items-center justify-between gap-2 border-b border-surface-500/20 bg-surface-100 px-3 dark:bg-surface-800">
								<span class="truncate text-3xs font-bold uppercase tracking-wider text-dim-60">
									Session logs ({selectedSession.logs?.length ?? 0})
								</span>
								<span class="flex-none font-mono text-3xs text-dim-60">{selectedSession.scope}</span>
							</div>
							<div class="min-h-0 flex-1 overflow-y-auto overflow-x-hidden">
								{#if selectedSession.logs?.length}
									{#each selectedSession.logs as row, idx (`${row.time}-${idx}`)}
										<div class="bench-log-row border-b border-surface-500/15 px-3 py-1 font-mono text-2xs">
											<span class="text-dim-50">{shortTime(row.time)}</span>
											<span class="font-semibold uppercase {LEVEL_CLASS[row.level] ?? 'text-dim-60'}">{row.level}</span>
											<span class="bench-log-text">{row.text}</span>
										</div>
									{/each}
								{:else}
									<p class="p-3 text-xs text-dim-60">No logs recorded in this session.</p>
								{/if}
							</div>
						</div>
					{/if}
				{:else}
					<p class="p-4 text-xs text-dim-60">No Bench hook sessions recorded for this project yet.</p>
				{/if}
			</div>
		{/if}
	{:else if tab === "output"}
		<!-- Script Output (Latest Run / In-flight) -->
		<div class="flex min-h-0 flex-1 flex-col">
			{#if activeRun}
				<div class="flex items-center gap-2 border-b border-surface-500/20 bg-surface-100 px-3 py-2 text-xs dark:bg-surface-800" role="status">
					<LoaderCircle size={14} class="animate-spin text-primary-500" aria-hidden="true" />
					<span class="font-semibold">Running {activeRun.snippetName}…</span>
				</div>
			{/if}
			{#if latestRun}
				<div class="pane-head flex h-8 flex-none items-center gap-2 border-b border-surface-500/20 bg-surface-100 px-3 text-2xs dark:bg-surface-800">
					<span class="h-2 w-2 flex-none rounded-full {STATUS_DOT[latestRun.status] ?? 'bg-surface-400'}" aria-hidden="true"></span>
					<span class="px-1.5 py-0.5 text-3xs font-semibold uppercase {STATUS_BADGE[latestRun.status] ?? 'bg-surface-500/15'}">{latestRun.status}</span>
					<span class="min-w-0 truncate font-semibold">{latestRun.snippetName || "Script"}</span>
					<span class="min-w-0 flex-1"></span>
					<span class="flex-none font-mono text-3xs text-dim-60">{durationText(latestRun.durationMs) || `${latestRun.durationMs} ms`} · {shortTime(latestRun.startedAt)}</span>
				</div>
				<div class="flex min-h-0 flex-1 flex-col">
					{#if latestRun.error}
						<div class="max-h-36 flex-none overflow-auto border-b border-surface-500/20 bg-error-500/15 px-3 py-2 font-mono text-2xs whitespace-pre-wrap break-words text-error-600 dark:text-error-400" role="alert">
							{latestRun.error}
						</div>
					{/if}
					<div class="min-h-0 flex-1 overflow-auto border-b border-surface-500/20 p-3">
						<div class="mb-1 text-3xs font-bold uppercase tracking-wider text-dim-50">Return value</div>
						{#if latestJson}
							<pre class="font-mono text-2xs whitespace-pre-wrap break-words">{latestJson}</pre>
						{:else}
							<p class="font-mono text-2xs text-dim-50">nil</p>
						{/if}
					</div>
					<div class="flex h-[38%] min-h-[6rem] flex-none flex-col">
						<div class="pane-head flex h-7 flex-none items-center justify-between border-b border-surface-500/20 bg-surface-100 px-3 dark:bg-surface-800">
							<span class="text-3xs font-bold uppercase tracking-wider text-dim-60">Logs ({latestRun.logs?.length ?? 0})</span>
						</div>
						<div class="min-h-0 flex-1 overflow-y-auto overflow-x-hidden">
							{#if latestRun.logs?.length}
								{#each latestRun.logs as row, idx (`${row.time}-${idx}`)}
									<div class="bench-log-row border-b border-surface-500/15 px-3 py-1 font-mono text-2xs">
										<span class="text-dim-50">{shortTime(row.time)}</span>
										<span class="font-semibold uppercase {LEVEL_CLASS[row.level] ?? 'text-dim-60'}">{row.level}</span>
										<span class="bench-log-text">{row.text}</span>
									</div>
								{/each}
							{:else}
								<p class="p-3 text-xs text-dim-60">No print() output.</p>
							{/if}
						</div>
					</div>
				</div>
			{:else if !activeRun}
				<p class="p-4 text-xs text-dim-60">Run a script snippet to see its JSON return value and print() logs here.</p>
			{/if}
		</div>
	{:else}
		<!-- Script Run History -->
		<div class="flex min-h-0 flex-1 flex-col">
			<div class="pane-head flex h-8 flex-none items-center justify-between gap-2 border-b border-surface-500/20 bg-surface-100 px-3 dark:bg-surface-800">
				<span class="text-3xs font-bold uppercase tracking-wider text-dim-60">Persisted runs ({runs.length})</span>
				{#if runs.length}
					<button
						type="button"
						class="inline-flex h-6 items-center gap-1 px-2 text-2xs text-dim-70 hover:bg-surface-500/15 hover:text-current"
						title="Clear run history"
						on:click={onClearRuns}
					>
						<Trash2 size={12} aria-hidden="true" />Clear
					</button>
				{/if}
			</div>
			{#if runs.length}
				<div class="max-h-[38%] flex-none overflow-y-auto border-b border-surface-500/30">
					{#each runs as run (run.id)}
						{@const picked = run.id === selectedRun?.id}
						<button
							type="button"
							class="flex w-full items-center gap-2 border-b border-surface-500/15 border-l-[3px] px-3 py-1.5 text-left text-xs {picked
								? 'border-l-primary-500 bg-primary-500/15'
								: 'border-l-transparent hover:bg-surface-500/10'}"
							on:click={() => onSelectRun(run.id)}
						>
							<span class="h-2 w-2 flex-none rounded-full {STATUS_DOT[run.status] ?? 'bg-surface-400'}" aria-hidden="true"></span>
							<div class="min-w-0 flex-1">
								<div class="truncate font-semibold">{run.snippetName || "Script"}</div>
								<div class="truncate font-mono text-3xs text-dim-60">
									{shortTime(run.startedAt)} · {durationText(run.durationMs) || `${run.durationMs} ms`} · {run.scope}
								</div>
							</div>
							<span class="flex-none px-1.5 py-0.5 text-3xs font-semibold uppercase {STATUS_BADGE[run.status] ?? 'bg-surface-500/15'}">{run.status}</span>
						</button>
					{/each}
				</div>
				{#if selectedRun}
					<div class="flex min-h-0 flex-1 flex-col">
						<div class="pane-head flex h-8 flex-none items-center gap-2 border-b border-surface-500/20 bg-surface-100 px-3 dark:bg-surface-800">
							<span class="min-w-0 flex-1 truncate font-mono text-2xs">{selectedRun.snippetName || "Script"} · {shortTime(selectedRun.startedAt)}</span>
							<button
								type="button"
								class="h-6 flex-none px-2 text-2xs text-dim-70 hover:bg-surface-500/15 hover:text-current"
								on:click={() => (showSnapshot = !showSnapshot)}
							>
								{showSnapshot ? "Hide code" : "Code"}
							</button>
							<button
								type="button"
								class="h-6 flex-none bg-surface-500/20 px-2 text-2xs font-semibold hover:bg-surface-500/30"
								data-testid="workshop-load-snapshot"
								on:click={() => onLoadSnapshot(selectedRun.id)}
							>
								Load snapshot
							</button>
						</div>
						{#if selectedRun.error}
							<div class="max-h-28 flex-none overflow-auto border-b border-surface-500/20 bg-error-500/15 px-3 py-1.5 font-mono text-2xs whitespace-pre-wrap break-words text-error-600 dark:text-error-400">
								{selectedRun.error}
							</div>
						{/if}
						{#if showSnapshot}
							<pre class="max-h-36 flex-none overflow-auto border-b border-surface-500/20 bg-surface-100 p-2 font-mono text-2xs whitespace-pre-wrap break-words dark:bg-surface-800">{selectedRun.codeSnapshot}</pre>
						{/if}
						<div class="min-h-0 flex-1 overflow-auto border-b border-surface-500/20 p-3">
							<div class="mb-1 text-3xs font-bold uppercase tracking-wider text-dim-50">Return value</div>
							{#if inspectedJson}
								<pre class="font-mono text-2xs whitespace-pre-wrap break-words">{inspectedJson}</pre>
							{:else}
								<p class="font-mono text-2xs text-dim-50">nil</p>
							{/if}
						</div>
						<div class="flex h-[34%] min-h-[5rem] flex-none flex-col">
							<div class="pane-head flex h-7 flex-none items-center border-b border-surface-500/20 bg-surface-100 px-3 dark:bg-surface-800">
								<span class="text-3xs font-bold uppercase tracking-wider text-dim-60">Logs ({selectedRun.logs?.length ?? 0})</span>
							</div>
							<div class="min-h-0 flex-1 overflow-y-auto overflow-x-hidden">
								{#if selectedRun.logs?.length}
									{#each selectedRun.logs as row, idx (`${row.time}-${idx}`)}
										<div class="bench-log-row border-b border-surface-500/15 px-3 py-1 font-mono text-2xs">
											<span class="text-dim-50">{shortTime(row.time)}</span>
											<span class="font-semibold uppercase {LEVEL_CLASS[row.level] ?? 'text-dim-60'}">{row.level}</span>
											<span class="bench-log-text">{row.text}</span>
										</div>
									{/each}
								{:else}
									<p class="p-3 text-xs text-dim-60">No logs recorded.</p>
								{/if}
							</div>
						</div>
					</div>
				{/if}
			{:else}
				<p class="p-4 text-xs text-dim-60">No script runs recorded for this project yet.</p>
			{/if}
		</div>
	{/if}
</div>

<style>
	.bench-log-row {
		display: grid;
		grid-template-columns: auto 3rem minmax(0, 1fr);
		gap: 0.5rem;
		align-items: baseline;
	}
	.bench-log-text {
		min-width: 0;
		overflow-wrap: anywhere;
		word-break: break-word;
		white-space: pre-wrap;
	}
</style>
