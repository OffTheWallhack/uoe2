// Children are born, play, sleep, never take a trade or leave on a trip, and grow up after a day. Usage: node tests/children.mjs 11 44
const M = await import("../js/sim.js");
const seed = +process.argv[2] || 11, HRS = +process.argv[3] || 44; let ok = true; const fail = m => { if (ok) console.log("FAIL", m); ok = false; };
let W = M.createWorld(seed, Date.parse("2026-10-23T05:30:00Z")); const wg = W.S.wagon; let set = false;
for (let r = 2; r < 14 && !set; r++) for (let a = 0; a < 12 && !set; a++) if (!M.act(W, { k: "settle", x: Math.round(wg.x + Math.cos(a) * r), y: Math.round(wg.y + Math.sin(a) * r) })) set = true;
let born = 0, grown = 0, maxKids = 0, moved = 0, samples = 0; const last = new Map(), trades = new Set();
for (let h = 0; h < HRS; h++) {
  for (let i = 0; i < 14400; i++) {
    M.step(W); for (const e of W.events) { if (e.k === "born") born++; if (e.k === "grown") { grown++; e.p._g = W.S.tick; } } W.events.length = 0; W.dirtyGround.length = 0; W.dirtyFog.length = 0; W.newChunks.length = 0;
    if (i % 240 === 0) {
      const kids = W.S.people.filter(p => p.kid); maxKids = Math.max(maxKids, kids.length); const H = M.clockOf(W.S).hour;
      for (const p of kids) { if (p.role !== "kid" || p.trek || p.boat || p.pioneer || p.watch || p.trade || p.carry || p.work) fail("child " + p.name + " got a grown-up's job " + JSON.stringify([p.role, p.state])); if (M.isWater(p.x, p.y)) fail("child in the water"); if (H > 21.5 && !p.asleep) fail("child awake at " + H.toFixed(1) + " " + p.state); if (H > 9 && H < 19) { samples++; const q = last.get(p.id); if (q && Math.hypot(q[0] - p.x, q[1] - p.y) > .3) moved++; } last.set(p.id, [p.x, p.y]); }
      for (const p of W.S.people) if (!p.kid && p.par) trades.add(p.name + ":" + p.role);
    }
  }
  if (h === (HRS >> 1)) W = M.load(JSON.parse(JSON.stringify(M.serialize(W)))); // a reload in the middle changes nothing
}
console.log("seed", seed, "hours", HRS, "pop", W.S.people.length, "born", born, "grown", grown, "most children at once", maxKids, "playing (moved between looks)", samples ? Math.round(moved / samples * 100) + "%" : "-", [...trades].slice(0, 6).join(" "));
if (!born) fail("no child was born"); if (HRS >= 40 && !grown) fail("nobody grew up"); console.log(ok ? "OK" : "NOT OK"); process.exit(ok ? 0 : 1);
