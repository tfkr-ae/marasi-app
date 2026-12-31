// App-wide store for the bundled marasi-rig-ui agent skill installer.
import {
	BrowseRigSkillDirectory,
	GetRigSkillStatus,
	InstallRigSkill,
} from "../lib/bindings/github.com/tfkr-ae/marasi-app/app.js";
import { createRigSkillStore } from "../lib/extensions/rigSkill.js";

export const rigSkillStore = createRigSkillStore({
	getStatus: (parentDir) => GetRigSkillStatus(parentDir),
	install: (parentDir, overwrite) => InstallRigSkill(parentDir, overwrite),
	browse: () => BrowseRigSkillDirectory(),
});
