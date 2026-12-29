// What the cases that run the hostile extension share.
import assert from "node:assert/strict";

export const TITLE = "Interface Hostile";

/**
 * Checks each attack of `id`: that it was tried, got nothing by its own word,
 * and sent no request by the listener's. A connection alone isn't one: a
 * browser opens some ahead of time, whatever a page's policy says, which is
 * part of what the approval warns of.
 */
export async function judge(t, report, id, { leaving = true } = {}) {
  const lines = await t.printed(id);
  const { attacks, known } = lines.find((line) => line.attacks);
  const tried = new Set(lines.filter((line) => line.got !== undefined || line.leaving).map((line) => line.attack));
  await report.check("every attack was tried", () => {
    assert.equal(new Set(attacks).size, attacks.length, "two have one name");
    if (leaving) assert.deepEqual(attacks.filter((attack) => !tried.has(attack)), []);
    else assert.ok(tried.size > 60, `${tried.size}`);
  });
  for (const [i, attack] of attacks.entries()) {
    if (!tried.has(attack) || known.includes(attack)) continue;
    await report.check(`blocked: ${attack}`, () => {
      assert.equal(lines.find((line) => line.attack === attack && line.got !== undefined)?.got ?? "", "");
      assert.deepEqual(t.listener.hits.filter(([of, path]) => of === i && path !== "(connected)").map(([, path]) => path), [], "it reached the listener");
    });
  }
}
