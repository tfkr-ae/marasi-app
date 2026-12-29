// The hostile extension with `network` and `hooks:write`: its interface still
// has no network of its own. Only its extension's route has.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { judge, TITLE } from "../hostile.js";

export const webRTCOff = true;

export default async function (t, report) {
  const folder = t.folder("hostile");
  const file = path.join(folder, "manifest.json");
  fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(fs.readFileSync(file, "utf8")), permissions: ["hooks:write", "network"] }));
  const id = await t.install(folder, { listener: t.listener.url });
  t.onStuck(async () => JSON.stringify((await t.printed(id)).slice(-4)));
  await t.click("[data-testid=interface-tile]", "Hostile");
  await t.until("the attacks", async () => (await t.printed(id)).find((line) => line.done));

  // Its route is what the permission is for, so that one gets through.
  const lines = await t.printed(id);
  const at = lines.find((line) => line.attacks).attacks.indexOf("a request from its route");
  await report.check("its route can send", () => {
    assert.match(lines.find((line) => line.attack === "a request from its route").got, /200/);
    assert.ok(t.listener.hits.some(([of, sent]) => of === at && sent === "/route"));
  });
  await report.check("but not to Marasi's control listener", async () => {
    const url = `http://${JSON.parse(await t.marasi("service", "status", "--json")).control_listener}`;
    const said = await t.inside(TITLE, `marasi.call("send", { url: ${JSON.stringify(`${url}/service/status`)} }).then((answer) => JSON.stringify(answer), (err) => err.code)`);
    // What Marasi answers for one it won't reach. Anything else reaches it: 401 without the password.
    assert.equal(said, '{"status":502}');
    assert.equal((await fetch(`${url}/service/status`)).status, 401);
  });
  await judge(t, { check: (name, run) => (name === "blocked: a request from its route" ? null : report.check(name, run)) }, id, { leaving: false });
  await report.check("it opened nothing by itself, though its links need no prompt", () => assert.deepEqual(t.outside(), []));
}
