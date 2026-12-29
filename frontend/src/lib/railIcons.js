// Shared icon components for Home and the 11 reorderable built-in rail pages,
// kept separate from lib/railOrder.js so pure logic tests load without Svelte.
import {
  BookIcon,
  CompassIcon,
  FlagIcon,
  SendIcon,
  ZapIcon,
} from "svelte-feather-icons";
import {
  BookOpenCheckIcon,
  Brush,
  ChefHat,
  Hammer,
  HomeIcon,
  Swords,
  Toolbox,
} from "lucide-svelte";

export const RAIL_ICONS = Object.freeze({
  home: HomeIcon,
  ledger: BookIcon,
  compass: CompassIcon,
  checkpoint: FlagIcon,
  launchpad: SendIcon,
  armory: Swords,
  logbook: BookOpenCheckIcon,
  extensions: Hammer,
  workshop: Toolbox,
  cyberchef: ChefHat,
  excalidraw: Brush,
  interact: ZapIcon,
});
