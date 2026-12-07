// Headless checks for the Blast Radius sample: determinism, the intended answers,
// informed vs random play, and rule ablation. Run: node --test saa-c03-game/tests
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const BR = createRequire(import.meta.url)("../rules.js");

function play(picks, seed = 7, policy = {}, rules) {
  let s = BR.create(seed, rules);
  for (const [k, v] of Object.entries(picks)) s = BR.apply(s, `pick:${k}:${v}`);
  s = BR.apply(s, "run");
  while (s.phase === "night") {
    if (s.pending) s = BR.apply(s, "choose:" + (policy[s.pending.incident] || s.pending.options[0].id));
    else s = BR.apply(s, "next");
  }
  return { s, v: BR.verify(s) };
}

const BEST = { web: "asg-mixed", intake: "sqs", db: "multi", static: "cf", archive: "gir" };

test("same seed and actions give the same night", () => {
  assert.deepEqual(play(BEST, 11).s, play(BEST, 11).s);
});

test("most cost-effective design earns gold on every seed", () => {
  for (let seed = 1; seed <= 50; seed++) {
    const { v } = play(BEST, seed);
    assert.equal(v.grade, "gold", `seed ${seed}`);
    assert.equal(v.spend, 63);
  }
});

test("Flexible Retrieval + expedited also earns gold; standard restore misses", () => {
  assert.equal(play({ ...BEST, archive: "flexible" }, 3, { audit: "expedited" }).v.grade, "gold");
  assert.equal(play({ ...BEST, archive: "flexible" }, 3, { audit: "standard" }).v.grade, "missed");
});

test("all On-Demand web tier meets the brief but only at silver", () => {
  assert.equal(play({ ...BEST, web: "asg-od" }).v.grade, "silver");
});

test("each classic trap misses the brief", () => {
  const traps = [
    [{ db: "replica" }, { az: "promote" }],   // a read replica is not a standby
    [{ db: "single" }, { az: "restore" }],
    [{ intake: "sns" }, {}],                  // SNS is not a buffer
    [{ intake: "direct" }, {}],
    [{ web: "asg-spot" }, {}],                // all Spot during the peak
    [{ web: "fixed" }, {}],
    [{ static: "s3" }, {}],
    [{ archive: "deep" }, {}],
    [{ archive: "onezone" }, {}]
  ];
  for (const [change, pol] of traps) assert.equal(play({ ...BEST, ...change }, 5, pol).v.grade, "missed", JSON.stringify(change));
});

test("informed play beats random play", () => {
  let rand = 0, n = 200;
  for (let seed = 1; seed <= n; seed++) {
    const r = Math.random;
    let x = seed;
    const pick = arr => arr[(x = (x * 1103515245 + 12345) % 2147483648) % arr.length];
    const picks = Object.fromEntries(BR.SLOTS.map(sl => [sl.id, pick(sl.options).id]));
    rand += play(picks, seed).v.reward;
  }
  const informed = play(BEST, 1).v.reward;
  assert.ok(informed > (rand / n) * 2, `informed ${informed} vs random ${rand / n}`);
});

test("ablation: removing a deciding rule changes the outcome", () => {
  const replica = { ...BEST, db: "replica" };
  assert.equal(play(replica, 9, { az: "promote" }).v.req[0].pass, false);
  assert.equal(play(replica, 9, {}, { replicaNeedsManualPromotion: false }).v.req[0].pass, true);
  assert.equal(play({ ...BEST, archive: "deep" }, 9, {}, { deepArchiveHasExpedited: true }).v.req[3].pass, true);
  assert.equal(play({ ...BEST, web: "asg-spot" }, 9, {}, { spotTwoMinuteReclaim: false }).v.req[0].pass, true);
  assert.equal(play(BEST, 9, {}, { multiAzAutoFailover: false }).v.grade, "missed");
});
