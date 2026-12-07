<script>
    import { getModalStore, modeCurrent } from "@skeletonlabs/skeleton";
    import CodeMirror from "svelte-codemirror-editor";
    import { javascript } from "@codemirror/lang-javascript";
    import { editorTheme } from "../editorTheme.js";
    import { findMemory } from "../editorFindMemory.js";
    import { editorVim } from "../editorVimApp.js";
    import { marasiConfig } from "../../stores";
    import { X } from "lucide-svelte";

    export let parent;
    let content = '';
    const modalStore = getModalStore();
    const cBase = 'card p-4 w-modal shadow-xl space-y-3 text-sm bg-surface-50-800-token text-surface-900-50-token';

    // Reactive statement to update content when modalStore changes
    $: if ($modalStore[0] && $modalStore[0].content) {
        // Check if content is already a string
        if (typeof $modalStore[0].content === 'string') {
            content = $modalStore[0].content;
        } else {
            // Try to stringify if it's not a string
            try {
                content = JSON.stringify($modalStore[0].content, null, 2);
            } catch (e) {
                content = String($modalStore[0].content);
            }
        }
    }
</script>

{#if $modalStore[0]}
    <!-- svelte-ignore a11y-no-static-element-interactions -->
    <div class="modal-example-form {cBase} rounded-0" on:keydown={(event) => {
		if (event.key === 'Escape') {
            event.stopImmediatePropagation();
            modalStore.close();
        }
    }}>
		<header class="flex justify-between items-center">
			<h2 class="text-base font-bold">
				{$modalStore[0].title ?? '(title missing)'}
			</h2>
			<button class="text-2xl leading-none" aria-label="Close" on:click={modalStore.close}>
				<X size={16} />
			</button>
		</header>
        <CodeMirror
            class="text-xs"
            bind:value={content}
            lang={javascript()}
            lineWrapping={true}
            theme={editorTheme($modeCurrent)}
            extensions={[...($marasiConfig.VimEnabled ? editorVim() : []), ...findMemory("metadata")]}
            readonly={true}
        />
    </div>
{/if}
