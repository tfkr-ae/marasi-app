<script>
    import { onDestroy } from "svelte";
    import { page } from "$app/stores";
    import { extensions, extensions_ui } from "../../../stores.js";
    import ExtensionUI from "../../../lib/extensions/ExtensionUI.svelte";
    import WebComponent from "../../../lib/extensions/WebComponent.svelte";
    import { Accordion, AccordionItem, getToastStore } from "@skeletonlabs/skeleton";
    import { HelpCircle, SettingsIcon, ToggleLeftIcon } from "lucide-svelte";
    import { loadLucideIcons } from "../../../lib/extensions/lucideDynamic.js";
    import { luaErrorText } from "../../../lib/extensions/luaError.js";
    import { extensionEdits } from "../../../lib/extensions/components/flush.js";
    import { isSuperseded } from "../../../lib/service/errors.js";
    import { toastError } from "../../../lib/toasts.js";
    import MarasiMenu from "../../../lib/components/MarasiMenu/MarasiMenu.svelte";
    import { registerMenuActions } from "../../../lib/keybindings/app.js";
    import {
        extensionMenuActionId,
        extensionPageActionId,
    } from "../../../lib/keybindings/catalog.js";
    import { extensionsStore } from "../../../stores/extensionsStore.js";
    const toastStore = getToastStore();
    let accOpened = false;

    $: extensionName = $page.params.name;
    $: extensionData = $extensions.find((ext) => ext.Name === extensionName);

    $: menuSchema = $extensions_ui[extensionName]?.menu;
    $: mainSchema = $extensions_ui[extensionName]?.main;
    $: panelSchema = $extensions_ui[extensionName]?.panel;

    function callExtension(action) {
        extensionEdits.flush(extensionName);
        extensionsStore
            .call(extensionName, action)
            .catch((err) => {
                if (isSuperseded(err)) return;
                console.error(`Calling ${action} on ${extensionName} failed:`, err);
                toastError(toastStore, luaErrorText(err), undefined, { sticky: true });
            });
    }

    let loadedIcons = null;
    $: if (Array.isArray(menuSchema) && menuSchema.some((item) => item?.icon) && !loadedIcons) {
        loadLucideIcons().then((icons) => (loadedIcons = icons));
    }

    // Declared items keep their catalog identity (extension + action), so
    // the first item wins when two declare the same action, as in the
    // catalog. Items without an action are listed but run nothing.
    function declaredMenu(name, schema, icons) {
        const seen = new Set();
        return (Array.isArray(schema) ? schema : []).flatMap((item) => {
            if (!item || typeof item !== "object") return [];
            const actionId = extensionMenuActionId(
                name,
                typeof item.action === "string" ? item.action : "",
            );
            if (actionId && seen.has(actionId)) return [];
            if (actionId) seen.add(actionId);
            return [
                {
                    ...(actionId && {
                        actionId,
                        handler: () => callExtension(item.action),
                    }),
                    name: item.name,
                    subtitle: item.subtitle || "",
                    keywords: item.keywords || "",
                    icon: (icons && item.icon && icons[item.icon]) || HelpCircle,
                },
            ];
        });
    }

    $: menuOptions = [
        {
            actionId: extensionPageActionId(extensionName, "toggle-settings"),
            name: `Toggle ${extensionName} Settings`,
            icon: ToggleLeftIcon,
            handler: () => (accOpened = !accOpened),
        },
        ...declaredMenu(extensionName, menuSchema, loadedIcons),
    ];

    // The page component is reused when navigating between extensions, so
    // handlers follow the current extension and menu.
    let unregisterMenu = () => {};
    $: {
        unregisterMenu();
        unregisterMenu = registerMenuActions(
            menuOptions.filter((option) => option.actionId),
        );
    }
    onDestroy(() => unregisterMenu());
</script>

<MarasiMenu paletteTier="page" pageName={extensionName} pageEntries={menuOptions} />
<Accordion rounded="false" padding="py-3 px-3" regionControl="text-sm font-bold">
    <AccordionItem bind:open={accOpened}>
        <svelte:fragment slot="lead"><SettingsIcon size="16" /></svelte:fragment>
        <svelte:fragment slot="summary"
            >{extensionName} Settings</svelte:fragment
        >
        <svelte:fragment slot="content">
            {#if panelSchema}
                {#key extensionName}
                    <ExtensionUI
                        {extensionData}
                        schema={panelSchema}
                        classes="w-full"
                    />
                {/key}
            {:else}
                <div class="flex items-center justify-center text-surface-400">
                    <div class="text-center">
                        <p class="text-sm font-semibold">No Interface Loaded</p>
                        <p class="text-xs">
                            This extension hasn't rendered to the "panel" target
                            yet.
                        </p>
                    </div>
                </div>
            {/if}
        </svelte:fragment>
    </AccordionItem>
</Accordion>
{#if extensionData?.UICode}
    <WebComponent
        name={extensionName}
        target="extension"
        code={extensionData.UICode}
        version={extensionData.Version}
    />
{/if}
{#if mainSchema}
    {#key extensionName}
        <ExtensionUI
            {extensionData}
            schema={mainSchema}
            classes="w-full"
            enableSync={true}
        />
    {/key}
{:else if !extensionData?.UICode}
    <div class="flex items-center justify-center text-surface-400">
        <div class="text-center">
            <p class="text-base font-bold">No Interface Loaded</p>
            <p class="text-xs">
                This extension hasn't rendered to the "main" target yet.
            </p>
        </div>
    </div>
{/if}
