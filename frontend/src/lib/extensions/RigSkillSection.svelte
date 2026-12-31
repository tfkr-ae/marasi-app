<script>
	// Settings → Rigging: install or download the bundled marasi-rig-ui agent skill
	// on desktop and browser (-tags server) builds. Hidden on mobile.
	import RigSkillPanel from "./RigSkillPanel.svelte";
	import { RIG_SKILL_NAME } from "./rigSkill.js";
</script>

<div class="mt-3 space-y-3 border-b border-surface-300 pb-5 dark:border-surface-600" data-testid="settings-rig-skill">
	<div>
		<h4 class="text-sm font-bold">Rig Interface Skill</h4>
		<p class="text-xs text-dim-70">
			Install the bundled <span class="font-mono" translate="no">{RIG_SKILL_NAME}</span> skill so coding agents can build rig interfaces for Marasi.
		</p>
	</div>
	<RigSkillPanel />
</div>
