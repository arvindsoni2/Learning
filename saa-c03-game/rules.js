/* Blast Radius — rules engine (sample night).
   Pure and deterministic: the same seed and actions give the same night in the browser
   and in Node. Every rule that decides an outcome is listed in RULES with its source
   (see design/brief.md). Costs are game credits, chosen to keep AWS's relative prices. */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.BlastRadius = api;
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const BUDGET = 80;          // credits a month
  const GOLD_SPEND = 64;      // the most cost-effective designs that meet the brief
  const MAX_DOWN = 5;         // minutes of outage allowed tonight
  const NIGHT_END = 300;      // 19:00 + 300 min = 00:00
  const EVENING_RATE = 3;     // orders a minute after the rush
  const AUDIT_DEADLINE = 120; // minutes

  // Deciding rules. Flip one to run an ablation (tests/rules.test.mjs).
  const RULES = {
    multiAzAutoFailover: true,     // RDS Multi-AZ: automatic, typically 60–120 s, synchronous standby
    replicaNeedsManualPromotion: true, // RDS read replica: async, promotion is manual
    pitrWindowMin: 5,              // RDS latest restorable time: typically within the last 5 min
    sqsRetentionMin: 4 * 24 * 60,  // SQS default retention 4 days (max 14)
    snsHttpRetryMin: 1,            // SNS → HTTP/S default: 3 retries 20 s apart, then discard (no DLQ)
    spotTwoMinuteReclaim: true,    // EC2 Spot: 2-minute interruption notice
    deepArchiveHasExpedited: false,// Deep Archive: standard ≤12 h, bulk ≤48 h, no expedited
    oneZoneSingleAz: true          // S3 One Zone-IA lives in one AZ
  };

  const SLOTS = [
    { id: "web", name: "Web tier", icon: "server", options: [
      { id: "fixed", name: "2 servers in one AZ", cost: 10, tags: ["AZ-a only", "fixed size", "On-Demand"],
        spec: "Two On-Demand EC2 instances in AZ-a behind the load balancer." },
      { id: "asg-od", name: "Auto Scaling · 2 AZs · On-Demand", cost: 30, tags: ["2 AZs", "scales", "On-Demand"],
        spec: "An Auto Scaling group across AZ-a and AZ-b, all On-Demand, behind the ALB." },
      { id: "asg-spot", name: "Auto Scaling · 2 AZs · all Spot", cost: 12, tags: ["2 AZs", "scales", "Spot"],
        spec: "The same group, but every instance is Spot capacity." },
      { id: "asg-mixed", name: "Auto Scaling · 2 AZs · On-Demand base + Spot burst", cost: 20, tags: ["2 AZs", "scales", "mixed"],
        spec: "A steady On-Demand base; extra rush capacity comes from Spot." }
    ]},
    { id: "intake", name: "Order intake", icon: "inbox", options: [
      { id: "direct", name: "Checkout writes straight to the database", cost: 0, tags: ["coupled"],
        spec: "Checkout processes the order and writes it in the same request." },
      { id: "sqs", name: "SQS queue + order workers", cost: 4, tags: ["queue", "pull"],
        spec: "Checkout drops the order in a queue; workers pull, record, then delete it." },
      { id: "sns", name: "SNS topic → order workers (HTTPS)", cost: 3, tags: ["topic", "push"],
        spec: "Checkout publishes the order; SNS pushes it to the workers' HTTPS endpoint." }
    ]},
    { id: "db", name: "Database", icon: "db", options: [
      { id: "single", name: "RDS · Single-AZ", cost: 15, tags: ["AZ-a"],
        spec: "One PostgreSQL instance in AZ-a." },
      { id: "replica", name: "RDS · Single-AZ + read replica in AZ-b", cost: 30, tags: ["AZ-a", "replica AZ-b"],
        spec: "Primary in AZ-a, plus a read replica in AZ-b." },
      { id: "multi", name: "RDS · Multi-AZ", cost: 30, tags: ["AZ-a", "standby AZ-b"],
        spec: "Primary in AZ-a with a standby in AZ-b." }
    ]},
    { id: "static", name: "Seat map & images", icon: "map", options: [
      { id: "web", name: "Served by the web servers", cost: 0, tags: ["London"],
        spec: "The web tier sends the seat map and images itself." },
      { id: "s3", name: "S3 bucket in London", cost: 5, tags: ["London", "S3"],
        spec: "Fans download straight from an S3 bucket in eu-west-2." },
      { id: "cf", name: "S3 + CloudFront", cost: 5, tags: ["edge", "S3"],
        spec: "The bucket sits behind CloudFront; fans hit the nearest edge location." }
    ]},
    { id: "archive", name: "Refund records (7 years)", icon: "box", options: [
      { id: "standard", name: "S3 Standard", cost: 20, tags: ["3+ AZs", "ms"],
        spec: "Hot storage for records nobody reads." },
      { id: "onezone", name: "S3 One Zone-IA", cost: 9, tags: ["1 AZ", "ms"],
        spec: "Infrequent-access storage, cheaper, kept in a single AZ." },
      { id: "gir", name: "S3 Glacier Instant Retrieval", cost: 4, tags: ["3+ AZs", "ms"],
        spec: "Archive pricing for data read about once a quarter." },
      { id: "flexible", name: "S3 Glacier Flexible Retrieval", cost: 3, tags: ["3+ AZs", "restore first"],
        spec: "Cheaper archive; objects must be restored before reading." },
      { id: "deep", name: "S3 Glacier Deep Archive", cost: 1, tags: ["3+ AZs", "restore first"],
        spec: "The cheapest storage AWS sells." }
    ]}
  ];

  const INCIDENTS = [
    { id: "rush", at: 0, title: "Tickets go on sale", kind: "surge",
      blurb: "The doors open. Traffic jumps to twenty times normal for forty minutes." },
    { id: "spot", at: 25, title: "Spot capacity reclaimed", kind: "capacity",
      blurb: "Mid-rush, EC2 needs its spare capacity back. Spot instances get a two-minute warning." },
    { id: "az", at: 70, title: "AZ-a goes dark", kind: "outage",
      blurb: "A power fault takes Availability Zone a offline until 06:00." },
    { id: "crash", at: 160, title: "Bad release", kind: "bug",
      blurb: "New order-processing code crashes on every order for thirty minutes until it is rolled back." },
    { id: "audit", at: 250, title: "Regulator on the phone", kind: "audit",
      blurb: "They want 40 refund records from 2023. You have two hours." }
  ];

  const FLOORS = { f3: "Networking", f4: "Compute", f5: "Storage", f6: "Databases", f7: "Decoupling", f9: "Resilience & DR" };

  // ---------- helpers ----------
  function rng(seed) { // mulberry32
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const between = (r, lo, hi) => lo + Math.floor(r() * (hi - lo + 1));
  const opt = (slot, id) => SLOTS.find(s => s.id === slot).options.find(o => o.id === id);
  const clone = o => JSON.parse(JSON.stringify(o));
  function clock(min) {
    const m = 19 * 60 + Math.round(min);
    return String(Math.floor(m / 60) % 24).padStart(2, "0") + ":" + String(m % 60).padStart(2, "0");
  }

  // ---------- state ----------
  function create(seed, rules) {
    const s = seed == null ? 1 : seed >>> 0;
    const r = rng(s);
    // Draws inside documented ranges, fixed per seed.
    const draws = {
      rushRate: between(r, 18, 22),
      asgWarm: between(r, 3, 5),
      spotDown: between(r, 6, 10),
      failoverSec: between(r, 60, 120),
      promoteMin: between(r, 3, 7),
      restoreMin: between(r, 20, 30),
      replicaLag: between(r, 1, 4),
      expeditedMin: between(r, 1, 5)
    };
    return {
      seed: s, rules: Object.assign({}, RULES, rules || {}), draws,
      phase: "build", picks: { web: null, intake: null, db: null, static: null, archive: null },
      next: 0, pending: null, t: 0, extraSpend: 0,
      m: { down: 0, slow: 0, dropped: 0, lost: 0, seatSlow: false, audit: null },
      flags: { webDeadAt: null, dbDownUntil: 0, dbWaited: false },
      log: []
    };
  }

  function spend(s) {
    let c = s.extraSpend;
    for (const k in s.picks) if (s.picks[k]) c += opt(k, s.picks[k]).cost;
    return c;
  }

  function legal(s) {
    if (s.phase === "build") {
      const a = [];
      SLOTS.forEach(sl => sl.options.forEach(o => a.push("pick:" + sl.id + ":" + o.id)));
      if (Object.values(s.picks).every(Boolean)) a.push("run");
      return a;
    }
    if (s.phase === "night") return s.pending ? s.pending.options.map(o => "choose:" + o.id) : ["next"];
    return [];
  }

  // ---------- incident resolution ----------
  function rule(text, floor, verdict) { return { text, floor, verdict }; }

  function resolve(s, inc, choice) {
    const p = s.picks, d = s.draws, R = s.rules;
    const out = { down: 0, slow: 0, dropped: 0, lost: 0, rulings: [], fx: {} };

    if (inc.id === "rush") {
      if (p.web === "fixed") {
        out.down = p.static === "web" ? 30 : 25; out.fx.webOverload = true;
        out.rulings.push(rule("Two fixed servers can't grow. They hit 100% CPU and start returning errors.", "f4", "bad"));
      } else {
        out.slow = d.asgWarm + (p.static === "web" ? 3 : 0); out.fx.scaleOut = true;
        out.rulings.push(rule(`Auto Scaling adds instances. They take about ${d.asgWarm} minutes to start, so the site is slow but stays up.`, "f4", "ok"));
      }
      if (p.static === "cf") {
        out.rulings.push(rule("CloudFront serves the seat map from edge locations near fans. Most requests never reach London.", "f3", "ok"));
      } else {
        s.m.seatSlow = true;
        out.rulings.push(rule(p.static === "web"
          ? "The seat map comes from London web servers, so fans in Asia wait several seconds. Those requests also use capacity the rush needs."
          : "S3 copes with the load, but every fan in Asia downloads from London. The seat map is slow.", "f3", "bad"));
      }
      if (p.intake === "direct") {
        out.dropped = 7 * d.rushRate; out.fx.dbSaturate = true;
        out.rulings.push(rule(`Checkout writes go straight to the database. It runs out of connections for about 7 minutes and ${out.dropped} orders fail.`, "f7", "bad"));
        if (p.db === "multi") out.rulings.push(rule("A Multi-AZ standby doesn't serve traffic, so it can't take any of the load.", "f6", "info"));
      } else if (p.intake === "sqs") {
        out.fx.backlog = 12;
        out.rulings.push(rule("Orders pile up in the SQS queue and the workers clear the backlog in about 12 minutes. No orders are lost.", "f7", "ok"));
      } else {
        out.dropped = 3 * d.rushRate; out.fx.snsDrop = true;
        out.rulings.push(rule(`SNS pushes orders faster than the workers can take them. The workers return 503 errors, SNS gives up after its retries, and ${out.dropped} orders are discarded.`, "f7", "bad"));
      }
    }

    else if (inc.id === "spot") {
      if (p.web === "asg-spot" && R.spotTwoMinuteReclaim) {
        out.down = d.spotDown; out.fx.spotLoss = 0.75;
        out.rulings.push(rule(`Every web server is Spot capacity. Most are reclaimed after the two-minute warning, and it takes ${d.spotDown} minutes to get capacity back.`, "f4", "bad"));
      } else if (p.web === "asg-mixed" && R.spotTwoMinuteReclaim) {
        out.slow = 4; out.fx.spotLoss = 0.35;
        out.rulings.push(rule("The burst Spot instances are reclaimed, but the On-Demand base keeps serving while Auto Scaling replaces them.", "f4", "ok"));
      } else {
        out.fx.calm = true;
        out.rulings.push(rule("You have no Spot capacity, so nothing is reclaimed.", "f4", "info"));
      }
    }

    else if (inc.id === "az") {
      const left = NIGHT_END - inc.at;
      let webDown = 0, dbDown = 0;
      out.fx.azDark = true;
      if (p.web === "fixed") {
        webDown = left; s.flags.webDeadAt = inc.at;
        out.rulings.push(rule("Both web servers are in AZ-a, so the site goes down with it.", "f4", "bad"));
      } else {
        out.slow += d.asgWarm;
        out.rulings.push(rule("The ALB stops routing to AZ-a and Auto Scaling launches replacements in AZ-b.", "f3", "ok"));
      }
      if (p.db === "multi" && R.multiAzAutoFailover) {
        dbDown = d.failoverSec / 60; out.fx.failover = true;
        out.rulings.push(rule(`RDS Multi-AZ fails over to the standby in AZ-b on its own, in ${d.failoverSec} seconds. The standby was written synchronously, so no data is lost.`, "f6", "ok"));
      } else if (p.db === "replica" || (p.db === "multi" && !R.multiAzAutoFailover)) {
        if (!R.replicaNeedsManualPromotion && p.db === "replica") {
          dbDown = d.failoverSec / 60; out.fx.failover = true;
          out.rulings.push(rule("(Ablation) The replica takes over automatically.", "f6", "info"));
        } else if (!choice) {
          return { need: { title: "The primary database is in AZ-a", prompt: "The read replica in AZ-b doesn't take over on its own. You've been paged. What do you do?",
            options: [
              { id: "promote", label: "Promote the read replica", hint: "It becomes a standalone primary" },
              { id: "wait", label: "Wait for AZ-a to come back", hint: "Expected back at 06:00" }
            ] } };
        } else if (choice === "promote") {
          dbDown = 10 + d.promoteMin; out.lost = d.replicaLag; out.fx.promote = true;
          out.rulings.push(rule(`Read replicas don't fail over by themselves. Ten minutes pass before you're on, then promotion takes ${d.promoteMin} minutes.`, "f6", "bad"));
          out.rulings.push(rule(`Replication was asynchronous, so the last ${d.replicaLag} confirmed orders never reached the replica.`, "f6", "bad"));
        } else {
          dbDown = left; s.flags.dbWaited = true;
          out.rulings.push(rule("Waiting means the database is down for the rest of the night.", "f9", "bad"));
        }
      } else { // single
        if (!choice) {
          return { need: { title: "The only database is in AZ-a", prompt: "No standby and no replica. You've been paged. What do you do?",
            options: [
              { id: "restore", label: "Restore to a point in time in AZ-b", hint: "This creates a new instance" },
              { id: "wait", label: "Wait for AZ-a to come back", hint: "Expected back at 06:00" }
            ] } };
        } else if (choice === "restore") {
          dbDown = 10 + d.restoreMin; out.lost = R.pitrWindowMin * EVENING_RATE; out.fx.restore = true;
          out.rulings.push(rule(`Point-in-time restore builds a new instance, which takes ${d.restoreMin} minutes after you're on.`, "f9", "bad"));
          out.rulings.push(rule(`The latest restorable time is usually up to ${R.pitrWindowMin} minutes back, so ${out.lost} confirmed orders are lost.`, "f6", "bad"));
        } else {
          dbDown = left; s.flags.dbWaited = true;
          out.rulings.push(rule("Waiting means the database is down for the rest of the night.", "f9", "bad"));
        }
      }
      if (webDown < left && dbDown > 0) {
        if (p.intake === "direct") {
          out.dropped = Math.round(dbDown * EVENING_RATE);
          out.rulings.push(rule(`Checkout can't write while the database is down, so ${out.dropped} orders fail.`, "f7", "bad"));
        } else if (p.intake === "sqs") {
          if (dbDown <= R.sqsRetentionMin) {
            out.rulings.push(rule("Orders wait in SQS until the database is back, because messages stay in the queue for days.", "f7", "ok"));
          } else {
            out.dropped = Math.round((dbDown - R.sqsRetentionMin) * EVENING_RATE);
            out.rulings.push(rule(`(Ablation) Messages expire from the queue before the database returns. ${out.dropped} orders are lost.`, "f7", "bad"));
          }
        } else {
          out.dropped = Math.round(Math.max(0, dbDown - R.snsHttpRetryMin) * EVENING_RATE);
          if (out.dropped) out.rulings.push(rule(`SNS retries each order for about a minute and then discards it. ${out.dropped} orders are gone.`, "f7", "bad"));
        }
      }
      s.flags.dbDownUntil = inc.at + dbDown;
      out.down = Math.max(webDown, dbDown);
      if (p.archive === "onezone" && R.oneZoneSingleAz) {
        out.fx.archiveDark = true;
        out.rulings.push(rule("Your One Zone-IA records were stored in AZ-a, so you can't read them until it comes back.", "f5", "bad"));
      }
    }

    else if (inc.id === "crash") {
      const siteDown = s.flags.webDeadAt !== null || s.flags.dbWaited;
      if (siteDown) {
        out.rulings.push(rule("The site is already down, so nobody is placing orders.", "f9", "info"));
      } else if (p.intake === "direct") {
        out.dropped = 30 * EVENING_RATE;
        out.rulings.push(rule(`Processing is part of checkout, so every order fails for 30 minutes. That's ${out.dropped} orders.`, "f7", "bad"));
      } else if (p.intake === "sqs") {
        out.fx.backlog = 6;
        out.rulings.push(rule("Workers crash before they delete each message, so the message becomes visible again after its visibility timeout. Orders wait until the rollback. None are lost.", "f7", "ok"));
      } else {
        out.dropped = Math.round((30 - R.snsHttpRetryMin) * EVENING_RATE); out.fx.snsDrop = true;
        out.rulings.push(rule(`SNS doesn't store messages. After its retries it discards them, unless a dead-letter queue is attached. ${out.dropped} orders are lost.`, "f7", "bad"));
      }
    }

    else if (inc.id === "audit") {
      const a = p.archive;
      if (a === "standard" || a === "gir") {
        s.m.audit = true;
        out.rulings.push(rule(a === "gir"
          ? "Glacier Instant Retrieval returns the records in milliseconds at archive prices."
          : "S3 Standard returns them in milliseconds, but you pay hot-storage prices for 7 years of records.", "f5", "ok"));
      } else if (a === "onezone") {
        s.m.audit = !R.oneZoneSingleAz;
        out.rulings.push(rule("The records are in AZ-a, which is down until 06:00. That's past the deadline.", "f5", "bad"));
      } else if (a === "deep") {
        s.m.audit = !!R.deepArchiveHasExpedited;
        out.rulings.push(rule("A Deep Archive restore takes up to 12 hours (standard) or 48 hours (bulk). There's no faster option, so you miss the deadline.", "f5", "bad"));
      } else { // flexible
        if (!choice) {
          return { need: { title: "The records are in Glacier Flexible Retrieval", prompt: "You need to restore them first. Which retrieval option?",
            options: [
              { id: "expedited", label: "Expedited", hint: "+2 credits" },
              { id: "standard", label: "Standard", hint: "Included" },
              { id: "bulk", label: "Bulk", hint: "Free" }
            ] } };
        }
        if (choice === "expedited") {
          s.m.audit = true; s.extraSpend += 2;
          out.rulings.push(rule(`An expedited restore typically finishes in 1–5 minutes. This one took ${d.expeditedMin}. Records delivered for 2 extra credits.`, "f5", "ok"));
        } else {
          s.m.audit = false;
          out.rulings.push(rule(choice === "standard" ? "A standard restore takes 3–5 hours, which misses the two-hour deadline." : "A bulk restore takes 5–12 hours, which misses the deadline.", "f5", "bad"));
        }
      }
    }
    return out;
  }

  function apply(state, action) {
    const s = clone(state);
    const [verb, a, b] = action.split(":");
    if (s.phase === "build" && verb === "pick") {
      if (!opt(a, b)) throw new Error("Unknown pick " + action);
      s.picks[a] = b; return s;
    }
    if (s.phase === "build" && verb === "run") {
      if (!Object.values(s.picks).every(Boolean)) throw new Error("Fill every slot first");
      s.phase = "night"; return s;
    }
    if (s.phase === "night" && (verb === "next" || verb === "choose")) {
      const inc = INCIDENTS[s.next];
      const choice = verb === "choose" ? a : null;
      if (verb === "choose" && !(s.pending && s.pending.options.some(o => o.id === a))) throw new Error("Illegal choice");
      if (verb === "next" && s.pending) throw new Error("A decision is pending");
      const out = resolve(s, inc, choice);
      if (out.need) { s.pending = Object.assign({ incident: inc.id }, out.need); return s; }
      s.pending = null;
      s.m.down += out.down; s.m.slow += out.slow; s.m.dropped += out.dropped; s.m.lost += out.lost;
      s.t = inc.at;
      s.log.push({ incident: inc.id, at: clock(inc.at), choice, down: out.down, slow: out.slow, dropped: out.dropped, lost: out.lost, rulings: out.rulings, fx: out.fx });
      s.next++;
      if (s.next >= INCIDENTS.length) { s.phase = "done"; s.t = NIGHT_END; }
      return s;
    }
    throw new Error("Illegal action " + action + " in phase " + s.phase);
  }

  function verify(s) {
    const total = spend(s);
    const req = [
      { id: "R1", label: "Stay up through the rush and an AZ failure", detail: `≤ ${MAX_DOWN} min down`, pass: s.m.down <= MAX_DOWN, value: Math.round(s.m.down * 10) / 10 + " min down" },
      { id: "R2", label: "Never lose an order", detail: "0 dropped or lost", pass: s.m.dropped + s.m.lost === 0, value: (s.m.dropped + s.m.lost) + " orders" },
      { id: "R3", label: "Seat map loads fast worldwide", detail: "Europe and Asia", pass: !s.m.seatSlow && s.picks.static === "cf", value: s.picks.static === "cf" ? "fast" : "slow in Asia" },
      { id: "R4", label: "Any refund record within 2 hours", detail: "7-year archive", pass: s.m.audit === true, value: s.m.audit ? "delivered" : (s.m.audit === false ? "missed" : "—") },
      { id: "R5", label: "Stay within budget", detail: `≤ ${BUDGET} credits`, pass: total <= BUDGET, value: total + " credits" }
    ];
    const met = req.every(r => r.pass);
    const grade = s.phase !== "done" ? null : met ? (total <= GOLD_SPEND ? "gold" : "silver") : "missed";
    const reward = req.filter(r => r.pass).length / req.length + (met ? (BUDGET - total) / BUDGET : 0);
    return { req, met, grade, spend: total, reward };
  }

  // Public observation for agents: no future draws, no hidden outcomes.
  function observe(s) {
    return { phase: s.phase, picks: Object.assign({}, s.picks), spend: spend(s), budget: BUDGET,
      clock: clock(s.t), nextIncident: s.phase === "night" ? INCIDENTS[s.next].title : null,
      pending: s.pending ? s.pending.options.map(o => o.id) : null,
      metrics: Object.assign({}, s.m), legal: legal(s) };
  }

  return { BUDGET, GOLD_SPEND, MAX_DOWN, NIGHT_END, AUDIT_DEADLINE, RULES, SLOTS, INCIDENTS, FLOORS,
    create, apply, legal, observe, verify, spend, clock, option: opt };
});
