// The Extensions page's tabs, in order: a tab is one component, which gets
// the selected extension as `ext`. One with `phone` shows only at phone
// width, for what the Overview shows on a wider screen.
import LogsTab from "./LogsTab.svelte";
import OverviewTab from "./OverviewTab.svelte";
import RoutesTab from "./RoutesTab.svelte";
import SettingsTab from "./SettingsTab.svelte";

export const TABS = [
	{ key: "overview", label: "Overview", component: OverviewTab },
	{ key: "settings", label: "Settings", component: SettingsTab, phone: true },
	{ key: "routes", label: "Routes", component: RoutesTab },
	{ key: "logs", label: "Logs", component: LogsTab },
];

/** The tabs to show, and which of them `key` opens: the first when it isn't one. */
export function tabsFor(key, phone) {
	const tabs = TABS.filter((tab) => phone || !tab.phone);
	return { tabs, open: tabs.find((tab) => tab.key === key) ?? tabs[0] };
}
