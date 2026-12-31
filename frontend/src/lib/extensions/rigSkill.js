// Pure state and presentation logic for installing the bundled marasi-rig-ui
// agent skill (rig_skill.go). Kept decoupled from Wails bindings so node --test
// exercises every status transition, preset switch, overwrite confirmation and
// error case directly.
import { get, writable } from "svelte/store";
import { codeCause, codeIDs } from "../errorCodes.js";

export const RIG_SKILL_NAME = "marasi-rig-ui";
export const RIG_SKILL_ACTION_ID = "global.install-rig-skill";
export const RIG_SKILL_DOWNLOAD_URL = "/skills/marasi-rig-ui.zip";

export const DEFAULT_PRESETS = Object.freeze([
	{ id: "agents", label: "~/.agents/skills (Default)", path: "~/.agents/skills" },
	{ id: "claude", label: "~/.claude/skills", path: "~/.claude/skills" },
	{ id: "codex", label: "~/.codex/skills", path: "~/.codex/skills" },
]);

/** Modal trigger for the Rig Interface Skill installer. */
export function rigSkillModal() {
	return {
		type: "component",
		component: "RigSkill",
		toggleAction: RIG_SKILL_ACTION_ID,
		title: "Rig Interface Skill",
	};
}

/** First 12 hex chars of a SHA-256 hash for compact display. */
export function shortHash(hash) {
	if (!hash || typeof hash !== "string") return "";
	return hash.slice(0, 12);
}

/**
 * Presentation metadata for a RigSkillStatus.
 * @param {string} status
 * @param {string} mode
 */
export function skillStatusMeta(status, mode = "desktop") {
	if (mode === "server") {
		return {
			label: "Download archive",
			shortLabel: "Download zip",
			dot: "bg-primary-500",
			detail: "Download marasi-rig-ui.zip and unzip it into your skills directory.",
		};
	}
	switch (status) {
		case "up_to_date":
			return {
				label: "Up to date",
				shortLabel: "Up to date",
				dot: "bg-success-500",
				detail: "Installed copy matches this app’s bundled skill.",
			};
		case "update_available":
			return {
				label: "Update available",
				shortLabel: "Update available",
				dot: "bg-warning-500",
				detail: "Installed copy differs from this app’s bundled skill (older version or modified locally).",
			};
		default:
			return {
				label: "Not installed",
				shortLabel: "Not installed",
				dot: "bg-surface-400 dark:bg-surface-500",
				detail: "Skill is not installed in this directory yet.",
			};
	}
}

/** Whether installing into the currently inspected target requires overwrite confirmation. */
export function needsOverwriteConfirm(status) {
	return status === "up_to_date" || status === "update_available";
}

/** Primary action button label for the current status. */
export function skillActionLabel(status, mode = "desktop") {
	if (mode === "server") return "Download marasi-rig-ui.zip";
	if (status === "update_available") return "Update Skill";
	if (status === "up_to_date") return "Reinstall Skill";
	return "Install Skill";
}

/** Compact trigger button label for Workshop → Rigs footer. */
export function skillTriggerLabel(status, mode = "desktop") {
	if (mode === "server") return "Download…";
	if (status === "update_available") return "Update…";
	if (status === "up_to_date") return "Manage…";
	return "Install…";
}

/** Shell command to unpack the downloaded zip into a parent skills directory. */
export function unzipCommand(parentDir) {
	const dir = String(parentDir || "~/.agents/skills").trim() || "~/.agents/skills";
	const safe = /^[~a-zA-Z0-9._/\-]+$/.test(dir) ? dir : `'${dir.replace(/'/g, "'\\''")}'`;
	return `mkdir -p ${safe} && unzip -o ${RIG_SKILL_NAME}.zip -d ${safe}`;
}

/** Turns a Go refusal from rig_skill.go into a concise user-facing error. */
export function skillErrorText(err) {
	if (codeIDs(err, "skill_already_exists")) {
		return "A marasi-rig-ui folder already exists here. Confirm replacement to overwrite it.";
	}
	if (codeIDs(err, "skill_path_invalid")) {
		const cause = codeCause(err, "skill_path_invalid");
		return cause
			? `Invalid skills directory: ${cause}. Choose a real folder or use one of the presets.`
			: "Invalid skills directory. Choose a real folder or use one of the presets.";
	}
	if (codeIDs(err, "skill_install_unsupported")) {
		return "Direct installation isn’t available in this build. Download marasi-rig-ui.zip instead.";
	}
	const message = err instanceof Error ? err.message : String(err ?? "");
	return message ? `Couldn’t install skill: ${message}` : "Couldn’t install skill. Check folder permissions and try again.";
}

function normalizeStatus(raw) {
	if (!raw) return null;
	const presets = Array.isArray(raw.presets) && raw.presets.length
		? raw.presets.map((p) => ({ id: p.id, label: p.label, path: p.path }))
		: DEFAULT_PRESETS;
	return {
		name: raw.name || RIG_SKILL_NAME,
		mode: raw.mode || "desktop",
		parentDir: raw.parent_dir || presets[0].path,
		installPath: raw.install_path || "",
		status: raw.status || "not_installed",
		bundledHash: raw.bundled_hash || "",
		installedHash: raw.installed_hash || "",
		fileCount: Number(raw.file_count || 0),
		presets,
		downloadUrl: raw.download_url || "",
	};
}

/**
 * Creates the reactive store managing marasi-rig-ui skill status, directory
 * selection, folder browsing, and atomic installation.
 */
export function createRigSkillStore(api) {
	const initial = {
		loaded: false,
		loading: false,
		installing: false,
		browsing: false,
		mode: "desktop",
		parentDir: "",
		installPath: "",
		status: "not_installed",
		bundledHash: "",
		installedHash: "",
		fileCount: 0,
		presets: DEFAULT_PRESETS,
		downloadUrl: "",
		error: "",
		lastInstalled: null,
	};

	const state = writable(initial);
	let loadSeq = 0;

	async function load(parentDir) {
		const target = parentDir !== undefined ? String(parentDir) : get(state).parentDir;
		const seq = ++loadSeq;
		state.update((s) => ({ ...s, loading: true, error: "" }));
		try {
			const raw = await api.getStatus(target);
			if (seq !== loadSeq) return get(state);
			const next = normalizeStatus(raw);
			state.update((s) => ({
				...s,
				loaded: true,
				loading: false,
				mode: next.mode,
				parentDir: next.parentDir,
				installPath: next.installPath,
				status: next.status,
				bundledHash: next.bundledHash,
				installedHash: next.installedHash,
				fileCount: next.fileCount,
				presets: next.presets,
				downloadUrl: next.downloadUrl,
				error: "",
			}));
			return get(state);
		} catch (err) {
			if (seq !== loadSeq) return get(state);
			state.update((s) => ({
				...s,
				loading: false,
				parentDir: target,
				error: skillErrorText(err),
			}));
			return get(state);
		}
	}

	async function selectDirectory(parentDir) {
		const current = get(state);
		if (current.mode === "server") {
			const nextDir = String(parentDir || "~/.agents/skills").trim() || "~/.agents/skills";
			state.update((s) => ({
				...s,
				parentDir: nextDir,
				installPath: `${nextDir.replace(/\/+$/, "")}/${RIG_SKILL_NAME}`,
				error: "",
			}));
			return get(state);
		}
		return load(parentDir);
	}

	async function browseDirectory() {
		if (get(state).browsing || get(state).mode !== "desktop") return null;
		state.update((s) => ({ ...s, browsing: true, error: "" }));
		try {
			const picked = await api.browse();
			state.update((s) => ({ ...s, browsing: false }));
			if (!picked) return null;
			await load(picked);
			return picked;
		} catch (err) {
			state.update((s) => ({
				...s,
				browsing: false,
				error: skillErrorText(err),
			}));
			return null;
		}
	}

	async function install({ parentDir, overwrite = false } = {}) {
		const target = parentDir !== undefined ? String(parentDir) : get(state).parentDir;
		state.update((s) => ({ ...s, installing: true, error: "" }));
		try {
			const result = await api.install(target, Boolean(overwrite));
			const normalized = {
				parentDir: result?.parent_dir || target,
				installPath: result?.install_path || "",
				bundledHash: result?.bundled_hash || "",
				fileCount: Number(result?.file_count || 0),
				replaced: Boolean(result?.replaced),
			};
			state.update((s) => ({
				...s,
				installing: false,
				error: "",
				lastInstalled: normalized,
			}));
			await load(normalized.parentDir);
			return { installed: true, needsConfirm: false, result: normalized };
		} catch (err) {
			if (codeIDs(err, "skill_already_exists")) {
				state.update((s) => ({ ...s, installing: false, error: "" }));
				return { installed: false, needsConfirm: true };
			}
			const message = skillErrorText(err);
			state.update((s) => ({ ...s, installing: false, error: message }));
			return { installed: false, needsConfirm: false, error: message };
		}
	}

	function clearError() {
		state.update((s) => ({ ...s, error: "" }));
	}

	return {
		subscribe: state.subscribe,
		load,
		selectDirectory,
		browseDirectory,
		install,
		clearError,
	};
}
