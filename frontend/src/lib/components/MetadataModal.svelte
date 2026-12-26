<script>
    import { getModalStore, modeCurrent } from "@skeletonlabs/skeleton";
    import CodeMirror from "svelte-codemirror-editor";
    import { javascript } from "@codemirror/lang-javascript";
    import { editorTheme } from "../editorTheme.js";
    import { findMemory } from "../editorFindMemory.js";
    import { editorVim } from "../editorVimApp.js";
    import { marasiConfig } from "../../stores";
    import { metadataText } from "../ledger/drawer.js";
    import { X } from "lucide-svelte";

    export let parent;
    const modalStore = getModalStore();
    const cBase = 'card p-4 w-modal shadow-xl space-y-3 text-sm text-surface-900-50-token';

    $: content = metadataText($modalStore[0]?.content);
</script>

{#if $modalStore[0]}
    <div class="modal-example-form {cBase} rounded-0">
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
