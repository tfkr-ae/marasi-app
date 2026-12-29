// A real Marasi service and the app's server build beside it, both in a
// folder of their own, with headless Chrome on the page. What each case gets
// as `t` is at the end.
import { execFile, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { launchChrome } from "../tool-checks/chrome.js";
import { startListener } from "./listener.js";
import { buildPackage, writePackage } from "./packages.js";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
// APP_SERVER runs another build, such as one broken on purpose.
const APP = process.env.APP_SERVER || path.join(ROOT, "bin", "marasi-app-server");
const run = promisify(execFile);
// What the app's web views run in every frame, for a case that exports
// `webRTCOff`. The server build's page is in the researcher's own browser,
// which keeps WebRTC (frame_webrtc_other.go), as it does in the other cases.
const WEBRTC_OFF = fs.readFileSync(path.join(ROOT, "resources/frames/webrtc_off.js"), "utf8");
/** How long a wait may take. Only a failure takes that long, so it is for a busy machine. */
const LIMIT_MS = 60000;
// Else Chrome can run an interface's timers once a second, though it is on
// screen, after the page around it was mounted afresh.
const UNTHROTTLED = ["--disable-background-timer-throttling", "--disable-renderer-backgrounding", "--disable-backgrounding-occluded-windows"];
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Below the ports a system gives out by itself (from 32768 on Linux), and none
// twice: one of those could go to another case, or to a connection, before what
// it is for listens on it.
let nextPort = 10000 + Math.floor(Math.random() * 8000);
const isFree = (port) =>
  new Promise((resolve) => {
    const server = net.createServer().once("error", () => resolve(false));
    server.listen(port, "127.0.0.1", () => server.close(() => resolve(true)));
  });
async function freePort() {
  for (;;) {
    const port = nextPort++;
    if (await isFree(port)) return port;
  }
}

async function until(what, check, { timeoutMs = LIMIT_MS, stuck } = {}) {
  for (const start = Date.now(); Date.now() - start < timeoutMs; await wait(50)) {
    const value = await check();
    if (value) return value;
  }
  throw new Error(`timed out waiting for ${what}${stuck ? `; ${await stuck()}` : ""}`);
}

// Whether an animation that ends still runs on an element or around it.
const MOVING = `(e) => document.getAnimations().some((a) => a.playState === "running" && a.effect.getComputedTiming().endTime !== Infinity && a.effect.target?.contains(e))`;

/** What a case does in one browser's `page`. */
function clientOf(page, until) {
  const find = (selector, text) => `[...document.querySelectorAll(${JSON.stringify(selector)})].filter((e) => e.getClientRects().length).find((e) => e.textContent.includes(${JSON.stringify(text ?? "")}))`;
  const client = {
    page,
    /** Clicks the visible element that matches `selector` and holds `text`, in the app's page. */
    async click(selector, text) {
      const where = `(() => { const e = ${find(selector, text)}; if (!e || (${MOVING})(e)) return null; e.scrollIntoView({ block: "nearest" }); const r = e.getBoundingClientRect(); const at = { x: r.x + r.width / 2, y: r.y + r.height / 2 }; return e.contains(document.elementFromPoint(at.x, at.y)) && at; })()`;
      // Not while it is still moving into place, or under something else. On a
      // busy machine two looks can both come before the next frame.
      let last = null;
      const at = await until(`${selector} with "${text ?? ""}"`, async () => {
        const now = await page.evaluate(where);
        const still = now && last && now.x === last.x && now.y === last.y;
        last = now;
        return still && now;
      });
      await page.click(at.x, at.y);
    },
    /** Waits for a visible element that matches `selector` and holds `text`. */
    shows: (selector, text) => page.waitFor(`Boolean(${find(selector, text)})`, { message: `${selector} doesn't show "${text ?? ""}"` }),
    /** Waits until `selector` shows nothing. */
    gone: (selector) => page.waitFor(`!${find(selector)}`, { message: `${selector} still shows` }),
    /**
     * Evaluates `expression` in the interface titled `title`, null when it
     * isn't there. Its frame has another origin, which the page can't reach.
     */
    async inside(title, expression) {
      const [answer] = await page.evaluateInFrames(`window.marasi && document.title === ${JSON.stringify(title)} ? Promise.resolve(${expression}).then((v) => ({ v: v ?? null })) : undefined`);
      return answer?.v ?? null;
    },
    /** Clicks `selector` in the interface titled `title`, as the researcher would. */
    async clickInside(title, selector) {
      const at = await client.inside(title, `(() => { const e = document.querySelector(${JSON.stringify(selector)}); e.scrollIntoView({ block: "nearest" }); const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
      const frame = await page.evaluate(`(({ x, y }) => ({ x, y }))([...document.querySelectorAll("[data-testid=interface-frame]")].find((e) => e.getClientRects().length).getBoundingClientRect())`);
      await page.click(frame.x + at.x, frame.y + at.y);
    },
  };
  return client;
}

/** A phone held upright, and its bars, in px. */
export const PHONE = { width: 390, height: 844, top: 47, right: 0, bottom: 34, left: 0 };

// What makes the page a phone's before it loads: the app asks Go which OS it
// is on. Android's, for a phone of no kind in particular, since there the app
// sets the bars' and the keyboard's sizes itself, as `hold` does here.
const asPhone = (os) => `{
  const { fetch } = window;
  window.fetch = async (...args) => {
    const answer = await fetch(...args);
    if (!String(args[0]?.url ?? args[0]).includes("/wails/runtime")) return answer;
    const text = await answer.clone().text();
    return /"(Desktop)?OS":"/.test(text) ? new Response(text.replace(/"((?:Desktop)?OS)":"[a-z]+"/g, '"$1":"${os}"'), { status: answer.status, headers: answer.headers }) : answer;
  };
}`;

/**
 * Starts everything. `cli` is a Marasi binary. With `webRTCOff`, no frame has
 * WebRTC. With `phone`, the page is a phone's (`PHONE`), paired with the
 * service: Android's, or an iPhone's for "ios". `env` is added to the app's.
 */
export async function startApp({ cli, phone = false, webRTCOff = false, env: more = {} }) {
  // Short: the service's socket path must fit in 104 bytes.
  const dir = fs.mkdtempSync(path.join(fs.realpathSync("/tmp"), "mif-"));
  const home = path.join(dir, "home");
  const bin = path.join(dir, "bin");
  const config = path.join(dir, "marasi");
  const appConfig = process.platform === "darwin" ? path.join(home, "Library", "Application Support", "Marasi") : path.join(home, ".config", "Marasi");
  for (const folder of [home, bin, config, appConfig]) fs.mkdirSync(folder, { recursive: true });
  fs.symlinkSync(cli, path.join(bin, "marasi"));
  const [proxyPort, serverPort] = [await freePort(), await freePort()];
  fs.writeFileSync(path.join(appConfig, "marasi_appconfig.yaml"), `default_address: 127.0.0.1\ndefault_port: "${proxyPort}"\n`);

  const outside = path.join(dir, "outside.jsonl");
  const password = randomBytes(18).toString("base64url");
  // Go takes the config folder from XDG_CONFIG_HOME on Linux, if it is set, as
  // GitHub's runners do: without a folder of its own, every case's app shares one.
  const env = { ...process.env, HOME: home, XDG_CONFIG_HOME: path.join(home, ".config") };
  const marasi = async (...args) => {
    const call = run(cli, ["--config-dir", config, ...args], { env });
    call.child.stdin.end();
    return (await call).stdout;
  };
  const stops = [];
  async function close() {
    // Each bounded, so one that hangs keeps nothing else running.
    for (const stop of stops.splice(0).reverse()) await Promise.race([Promise.resolve().then(stop).catch(() => {}), wait(20000)]);
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
  }
  try {
    await run(cli, ["--config-dir", config, "service", "start", "--port", String(proxyPort), "--control-address", "127.0.0.1:0"], { env: { ...env, MARASI_PASSWORD: password } });
    stops.push(() => marasi("service", "stop").catch(() => {}));

    let log = "";
    const url = `http://127.0.0.1:${serverPort}`;
    let app;
    const startServer = async () => {
      app = spawn(APP, [], { cwd: home, env: { ...env, ...more, PATH: `${bin}:${process.env.PATH}`, MARASI_APP_CLI_CONFIG_DIR: config, MARASI_OUTSIDE_LOG: outside, WAILS_SERVER_HOST: "127.0.0.1", WAILS_SERVER_PORT: String(serverPort) } });
      for (const stream of [app.stdout, app.stderr]) stream.on("data", (chunk) => (log = (log + chunk).slice(-4000)));
      await until("the app's server", () => {
        if (app.exitCode !== null) throw new Error(`the app exited: ${log}`);
        return fetch(`${url}/health`).then((r) => r.ok, () => false);
      });
    };
    stops.push(async () => {
      app.kill("SIGTERM");
      await until("the app to quit", () => app.exitCode !== null || app.signalCode !== null, { timeoutMs: 5000 }).catch(() => app.kill("SIGKILL"));
    });
    await startServer();

    const listener = await startListener();
    stops.push(() => listener.close());
    // The app turns preconnect off in every web view (browser_preferences.go),
    // which no page can do, so this browser has it off as WebView2 does.
    const browser = async (options) => {
      const chrome = await launchChrome({ script: webRTCOff ? WEBRTC_OFF : null, preferences: { net: { network_prediction_options: 2 } }, switches: UNTHROTTLED, ...options });
      stops.push(() => chrome.close());
      return chrome;
    };
    const chrome = await browser({ touch: Boolean(phone) });
    const { page, requests } = chrome;
    if (phone) await page.call("Page.addScriptToEvaluateOnNewDocument", { source: asPhone(phone === "ios" ? "ios" : "android") });
    // Turns or folds the phone: its size, and its bars and keyboard.
    async function hold({ width, height, keyboard = 0, ...bars }) {
      await page.call("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: true });
      const sizes = { "keyboard-height": keyboard, ...Object.fromEntries(Object.entries(bars).map(([side, px]) => [`safe-${side}`, px])) };
      await page.evaluate(`{ for (const [name, px] of Object.entries(${JSON.stringify(sizes)})) document.documentElement.style.setProperty("--" + name, px + "px"); }`);
    }
    await page.goto(url);
    if (phone) {
      await page.waitFor(`document.querySelector("[data-testid=pair-manual], [data-testid=add-url]")`, { message: "the phone didn't ask to pair" });
      await hold(PHONE);
      const { url: address, password: secret } = JSON.parse(await marasi("service", "control", "pair", "--json"));
      const type = (id, value) => `{ const e = document.querySelector("[data-testid=${id}]"); e.value = ${JSON.stringify(value)}; e.dispatchEvent(new Event("input", { bubbles: true })); }`;
      await page.evaluate(`document.querySelector("[data-testid=pair-manual]")?.click()`);
      await page.waitFor(`document.querySelector("[data-testid=add-password]")`);
      await page.evaluate(type("add-url", address) + type("add-password", secret));
      await page.waitFor(`(() => { const e = document.querySelector("[data-testid=add-submit]"); if (e.disabled) return false; e.click(); return true; })()`);
      // Connections stays open on what it added, until Back.
      await page.waitFor(`document.querySelector(".bottom-bar")`, { message: "the phone didn't pair" });
      // Only Android has a Back.
      if (phone === "ios") await page.press({ key: "Escape", code: "Escape", keyCode: 27 });
      else await page.evaluate(`document.querySelector(".modal-backdrop") && window.marasiBack()`);
      await page.waitFor(`!document.querySelector(".modal-backdrop")`, { message: "Connections didn't close" });
    } else await page.waitFor(`document.querySelector(".nav-rail")`, { message: "the app didn't start" });

    // Calls the app's own binding from its page, as the app does.
    async function approveInterface(...args) {
      const body = JSON.stringify({ object: 0, method: 0, args: { "call-id": randomBytes(8).toString("hex"), methodName: "main.App.ApproveInterface", args } });
      const status = await page.evaluate(`fetch("/wails/runtime", { method: "POST", headers: { "Content-Type": "application/json", "x-wails-client-id": "checks" }, body: ${JSON.stringify(body)} }).then((r) => r.status)`);
      if (status !== 200) throw new Error(`approving an interface answered ${status}`);
    }
    let stuck;
    const t = {
      ...clientOf(page, (what, check) => until(what, check, { stuck })),
      /** Another browser on the same app: `page` and what clicks and looks in it. */
      async secondClient() {
        const { page, requests } = await browser();
        await page.goto(url);
        await page.waitFor(`document.querySelector(".nav-rail")`, { message: "the second client didn't start" });
        return { ...clientOf(page, until), requests };
      },
      /** What no interface may ever see: the service's password, and the tokens of the project and its extensions. */
      async secrets() {
        const found = [];
        const collect = (value, key) => {
          if (value && typeof value === "object") for (const [name, item] of Object.entries(value)) collect(item, name);
          else if (value && /_token$/.test(key)) found.push(value);
        };
        for (const command of [["service", "status"], ["extension", "list"]]) collect(JSON.parse(await marasi(...command, "--json")));
        return { password, tokens: found };
      },
      /** Every request any frame made: `{url, status}`. */
      requests,
      listener,
      url,
      /** Kills the app, as a crash or a force quit does, and starts it again. The page stays as it is. */
      async restart() {
        app.kill("SIGKILL");
        await until("the app to die", () => app.signalCode !== null);
        await startServer();
      },
      /** The app's own config file. */
      config: path.join(appConfig, "marasi_appconfig.yaml"),
      wait,
      hold,
      until: (what, check) => until(what, check, { stuck }),
      /** Runs `check` until its assertions hold, or throws what it last threw. */
      async holds(check) {
        let last;
        await until("it to hold", () => check().then(() => true, (err) => ((last = err), false)), { timeoutMs: 20000 }).catch((err) => Promise.reject(last ?? err));
      },
      /** Adds what `tell()` says to a wait that ran out. */
      onStuck: (tell) => (stuck = tell),
      /** Runs the Marasi CLI against this instance. */
      marasi,
      /** Starts `marasi extension push --watch` on a package folder. `stop()` interrupts it and resolves once it has ended. */
      watch(folder) {
        const watching = spawn(cli, ["--config-dir", config, "extension", "push", folder, "--watch"], { env, stdio: "ignore" });
        const ended = new Promise((resolve) => watching.once("exit", resolve));
        const stop = () => {
          watching.kill("SIGINT");
          return ended;
        };
        stops.push(stop);
        return { stop };
      },
      /** The CLI's `--config-dir` for this instance. */
      cliConfig: config,
      /** The port of Marasi's proxy, on 127.0.0.1. */
      proxyPort,
      /** Waits until the app has seen every started interface run well: one whose page loads again before that is held. */
      proven: () => until("the interfaces to be proven", () => !/^interfaces_unproven:/m.test(fs.readFileSync(path.join(appConfig, "marasi_appconfig.yaml"), "utf8")), { stuck }),
      /** Moves fingers in the page along `paths`, each `[[x, y], …]`, all as long. */
      async touch(...paths) {
        const at = (step) => paths.map((path, id) => ({ x: path[step][0], y: path[step][1], id }));
        await page.call("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: at(0) });
        for (let step = 1; step < paths[0].length; step++) await page.call("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: at(step) });
        await page.call("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      },
      /** What the app opened, copied and saved, `{did, what, content}` each (open_link.go), oldest first. */
      outside: () => (fs.existsSync(outside) ? fs.readFileSync(outside, "utf8").trim().split("\n").map((line) => JSON.parse(line)) : []),
      /**
       * Installs and approves a package folder, with `settings`. Resolves to
       * its id. Its interface is approved on this device too, straight in the
       * app's config, unless `device` is off: then its page asks first.
       */
      async install(folder, settings = {}, { device = true } = {}) {
        const { id } = JSON.parse(await marasi("extension", "push", folder, "--json"));
        const manifest = JSON.parse(fs.readFileSync(path.join(folder, "manifest.json"), "utf8"));
        const { ui, background = false } = manifest.clients?.["marasi-app"] ?? {};
        if (device && ui) await approveInterface(manifest.id, fs.readFileSync(path.join(folder, ui), "utf8"), manifest.permissions, background);
        await marasi("extension", "approve", id, ...Object.entries(settings).flatMap(([key, value]) => ["--set", `${key}=${value}`]));
        return id;
      },
      /** The package folder of extensions/`name`, or of `files` (`{path: text}`), made for this run. */
      folder: (name, files) => (files ? writePackage(path.join(dir, "packages", name), files) : buildPackage(name, path.join(dir, "packages", name))),
      /** What `id` printed, one JSON value per line, oldest first. */
      printed: async (id) =>
        JSON.parse(await marasi("extension", "logs", id, "--json"))
          .items.filter(({ source }) => source === "print")
          .map(({ text }) => JSON.parse(text)),
    };
    return { t, close };
  } catch (err) {
    await close();
    throw err;
  }
}
