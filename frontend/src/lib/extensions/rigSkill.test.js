import { test } from "node:test";
import assert from "node:assert/strict";
import { get } from "svelte/store";
import {
	RIG_SKILL_NAME,
	createRigSkillStore,
	needsOverwriteConfirm,
	shortHash,
	skillActionLabel,
	skillErrorText,
	skillStatusMeta,
	skillTriggerLabel,
	unzipCommand,
} from "./rigSkill.js";

function desktopStatus(overrides = {}) {
	return {
		name: RIG_SKILL_NAME,
		mode: "desktop",
		parent_dir: "/Users/test/.agents/skills",
		install_path: "/Users/test/.agents/skills/marasi-rig-ui",
		status: "not_installed",
		bundled_hash: "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
		installed_hash: "",
		file_count: 18,
		presets: [
			{ id: "agents", label: "~/.agents/skills (Default)", path: "/Users/test/.agents/skills" },
			{ id: "claude", label: "~/.claude/skills", path: "/Users/test/.claude/skills" },
			{ id: "codex", label: "~/.codex/skills", path: "/Users/test/.codex/skills" },
		],
		download_url: "",
		...overrides,
	};
}

test("status metadata, action labels, and overwrite confirmation rules", () => {
	assert.equal(skillStatusMeta("not_installed").label, "Not installed");
	assert.equal(skillStatusMeta("up_to_date").label, "Up to date");
	assert.equal(skillStatusMeta("update_available").label, "Update available");
	assert.equal(skillStatusMeta("not_installed", "server").label, "Download archive");

	assert.equal(needsOverwriteConfirm("not_installed"), false);
	assert.equal(needsOverwriteConfirm("up_to_date"), true);
	assert.equal(needsOverwriteConfirm("update_available"), true);

	assert.equal(skillActionLabel("not_installed"), "Install Skill");
	assert.equal(skillActionLabel("update_available"), "Update Skill");
	assert.equal(skillActionLabel("up_to_date"), "Reinstall Skill");
	assert.equal(skillActionLabel("not_installed", "server"), "Download marasi-rig-ui.zip");

	assert.equal(skillTriggerLabel("not_installed"), "Install…");
	assert.equal(skillTriggerLabel("update_available"), "Update…");
	assert.equal(skillTriggerLabel("up_to_date"), "Manage…");
	assert.equal(skillTriggerLabel("not_installed", "server"), "Download…");

	assert.equal(shortHash("abcdef0123456789"), "abcdef012345");
	assert.equal(shortHash(""), "");
});

test("unzipCommand quotes paths with spaces and leaves standard preset paths clean", () => {
	assert.equal(
		unzipCommand("~/.agents/skills"),
		"mkdir -p ~/.agents/skills && unzip -o marasi-rig-ui.zip -d ~/.agents/skills",
	);
	assert.equal(
		unzipCommand("/Users/test/my skills"),
		"mkdir -p '/Users/test/my skills' && unzip -o marasi-rig-ui.zip -d '/Users/test/my skills'",
	);
});

test("skillErrorText formats coded Go refusals cleanly", () => {
	assert.match(skillErrorText("installing rig skill: skill_already_exists: exists"), /already exists/i);
	assert.match(skillErrorText("resolving skills directory: skill_path_invalid: relative path"), /Invalid skills directory: relative path/);
	assert.match(skillErrorText("installing rig skill: skill_install_unsupported: server"), /Download marasi-rig-ui\.zip/);
});

test("createRigSkillStore loads status, switches presets, installs, and enforces overwrite confirmation", async () => {
	const installedDirs = new Set();
	const calls = [];
	const store = createRigSkillStore({
		async getStatus(parentDir) {
			calls.push(["status", parentDir]);
			const dir = parentDir || "/Users/test/.agents/skills";
			const isInstalled = installedDirs.has(dir);
			return desktopStatus({
				parent_dir: dir,
				install_path: `${dir}/marasi-rig-ui`,
				status: isInstalled ? "up_to_date" : "not_installed",
				installed_hash: isInstalled ? desktopStatus().bundled_hash : "",
			});
		},
		async install(parentDir, overwrite) {
			calls.push(["install", parentDir, overwrite]);
			const dir = parentDir || "/Users/test/.agents/skills";
			if (installedDirs.has(dir) && !overwrite) {
				throw new Error("installing rig skill: skill_already_exists: already exists");
			}
			const replaced = installedDirs.has(dir);
			installedDirs.add(dir);
			return {
				parent_dir: dir,
				install_path: `${dir}/marasi-rig-ui`,
				bundled_hash: desktopStatus().bundled_hash,
				file_count: 18,
				replaced,
			};
		},
		async browse() {
			return "/Users/test/custom-skills";
		},
	});

	await store.load("");
	assert.equal(get(store).loaded, true);
	assert.equal(get(store).status, "not_installed");
	assert.equal(get(store).fileCount, 18);

	// Fresh install succeeds and reloads status to up_to_date
	const fresh = await store.install({ overwrite: false });
	assert.equal(fresh.installed, true);
	assert.equal(fresh.result.replaced, false);
	assert.equal(get(store).status, "up_to_date");

	// Reinstall without overwrite returns needsConfirm
	const needsConfirm = await store.install({ overwrite: false });
	assert.equal(needsConfirm.installed, false);
	assert.equal(needsConfirm.needsConfirm, true);

	// Reinstall with overwrite succeeds
	const replaced = await store.install({ overwrite: true });
	assert.equal(replaced.installed, true);
	assert.equal(replaced.result.replaced, true);

	// Switching preset updates status accurately
	await store.selectDirectory("/Users/test/.claude/skills");
	assert.equal(get(store).parentDir, "/Users/test/.claude/skills");
	assert.equal(get(store).status, "not_installed");

	// Native browse updates parentDir and loads status
	const picked = await store.browseDirectory();
	assert.equal(picked, "/Users/test/custom-skills");
	assert.equal(get(store).parentDir, "/Users/test/custom-skills");
	assert.equal(get(store).status, "not_installed");
});

test("createRigSkillStore ignores out-of-order status responses and supports server mode presets", async () => {
	let resolveSlow;
	const store = createRigSkillStore({
		getStatus(parentDir) {
			if (parentDir === "/slow") {
				return new Promise((resolve) => {
					resolveSlow = () => resolve(desktopStatus({ parent_dir: "/slow", status: "update_available" }));
				});
			}
			return Promise.resolve(desktopStatus({ parent_dir: "/fast", status: "up_to_date" }));
		},
		install: async () => {},
		browse: async () => "",
	});

	const slowPromise = store.load("/slow");
	await store.load("/fast");
	resolveSlow();
	await slowPromise;

	assert.equal(get(store).parentDir, "/fast");
	assert.equal(get(store).status, "up_to_date");

	// Cancelled browse keeps current directory untouched
	const cancelled = await store.browseDirectory();
	assert.equal(cancelled, null);
	assert.equal(get(store).parentDir, "/fast");

	// Server mode preset switching updates path locally without re-querying Go
	let statusCalls = 0;
	const serverStore = createRigSkillStore({
		async getStatus() {
			statusCalls += 1;
			return {
				name: RIG_SKILL_NAME,
				mode: "server",
				parent_dir: "~/.agents/skills",
				install_path: "~/.agents/skills/marasi-rig-ui",
				status: "not_installed",
				bundled_hash: "aaaa",
				file_count: 18,
				download_url: "/skills/marasi-rig-ui.zip",
			};
		},
		install: async () => {},
		browse: async () => "",
	});
	await serverStore.load("");
	await serverStore.selectDirectory("~/.codex/skills");
	assert.equal(statusCalls, 1);
	assert.equal(get(serverStore).parentDir, "~/.codex/skills");
	assert.equal(get(serverStore).installPath, "~/.codex/skills/marasi-rig-ui");
	assert.equal(get(serverStore).downloadUrl, "/skills/marasi-rig-ui.zip");
});
