// What the cases that run the hostile extension share.
import assert from "node:assert/strict";

export const TITLE = "Interface Hostile";

/** Checks each attack of `id`: that it was tried, got nothing by its own word, and sent nothing by the listener's. */
export async function judge(t, report, id, { leaving = true } = {}) {
  const lines = await t.printed(id);
  const { attacks } = lines.find((line) => line.attacks);
  const tried = new Set(lines.filter((line) => line.got !== undefined || line.leaving).map((line) => line.attack));
  await report.check("every attack was tried", () => {
    assert.equal(new Set(attacks).size, attacks.length, "two have one name");
    if (leaving) assert.deepEqual(attacks.filter((attack) => !tried.has(attack)), []);
    else assert.ok(tried.size > 60, `${tried.size}`);
  });
  for (const [i, attack] of attacks.entries()) {
    if (!tried.has(attack)) continue;
    await report.check(`blocked: ${attack}`, () => {
      assert.equal(lines.find((line) => line.attack === attack && line.got !== undefined)?.got ?? "", "");
      assert.deepEqual(t.listener.hits.filter(([of]) => of === i).map(([, path]) => path), [], "it reached the listener");
    });
  }
}
