// The icons a rail tile can have, by lucide's own names: `rail.icon` in the
// manifest. Any other name shows the puzzle piece.
import {
  Activity, Archive, Bell, Book, Bookmark, Bot, Braces, Bug, ChartBar, ChartLine, Clipboard, Clock, Cloud, Code, Cookie, Cpu, Crosshair, Database, Eye, File, FileText, Filter,
  Fingerprint, FlaskConical, Folder, Gauge, GitBranch, Globe, Hash, Highlighter, Image, Key, Layers, Link, List, ListChecks, Lock, Mail, Map, MessageSquare, Microscope, Network,
  Notebook, Pencil, Play, Plug, Puzzle, Radar, Regex, Replace, Route, Scan, Search, Server, Shield, ShieldAlert, ShieldCheck, Sparkles, Star, Table, Tag, Target, Terminal, Timer,
  User, Users, Webhook, Workflow, Wrench, Zap,
} from "lucide-svelte";

const ICONS = {
  activity: Activity, archive: Archive, bell: Bell, book: Book, bookmark: Bookmark, bot: Bot, braces: Braces, bug: Bug, "chart-bar": ChartBar, "chart-line": ChartLine,
  clipboard: Clipboard, clock: Clock, cloud: Cloud, code: Code, cookie: Cookie, cpu: Cpu, crosshair: Crosshair, database: Database, eye: Eye, file: File, "file-text": FileText,
  filter: Filter, fingerprint: Fingerprint, "flask-conical": FlaskConical, folder: Folder, gauge: Gauge, "git-branch": GitBranch, globe: Globe, hash: Hash,
  highlighter: Highlighter, image: Image, key: Key, layers: Layers, link: Link, list: List, "list-checks": ListChecks, lock: Lock, mail: Mail, map: Map,
  "message-square": MessageSquare, microscope: Microscope, network: Network, notebook: Notebook, pencil: Pencil, play: Play, plug: Plug, puzzle: Puzzle, radar: Radar,
  regex: Regex, replace: Replace, route: Route, scan: Scan, search: Search, server: Server, shield: Shield, "shield-alert": ShieldAlert, "shield-check": ShieldCheck,
  sparkles: Sparkles, star: Star, table: Table, tag: Tag, target: Target, terminal: Terminal, timer: Timer, user: User, users: Users, webhook: Webhook, workflow: Workflow,
  wrench: Wrench, zap: Zap,
};

export { RAIL_ICON_NAMES } from "./iconNames.js";

/** The icon component for a manifest's `rail.icon`. */
export const interfaceIcon = (name) => (Object.hasOwn(ICONS, name) ? ICONS[name] : Puzzle);
