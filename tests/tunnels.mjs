// Rock walls and tunnels. node tests/tunnels.mjs [seed] [hours]
// The villagers live on their own; nobody may ever stand in solid rock outside a tunnel, nobody may be shut in, no building stands on rock.
const M = await import("../js/sim.js");
const seed = +(process.argv[2] || 11), HRS = +(process.argv[3] || 40);
let W = M.createWorld(seed, Date.parse("2026-10-23T05:30:00Z")); const wg = W.S.wagon; let ok = false, bad = 0;
for (let r = 2; r < 14 && !ok; r++) for (let a = 0; a < 12 && !ok; a++) if (!M.act(W, { k: "settle", x: Math.round(wg.x + Math.cos(a) * r), y: Math.round(wg.y + Math.sin(a) * r) })) ok = true;
const seen = new Set(), rock = new Map(); let used = 0;
for (let h = 1; h <= HRS; h++) {
  for (let i = 0; i < 14400; i++) {
    M.step(W); for (const k of ["events", "dirtyGround", "dirtyFog", "newChunks"]) W[k].length = 0;
    if (i % 40) continue;
    for (const p of W.S.people) {
      if (!M.isPeak(p.x, p.y)) { if (rock.delete(p.id)) used++; continue; }
      const t = W.S.b.find(b => b.type === "tunnel" && b.done && p.x > b.x - 1 && p.x < b.x + b.a + 1 && p.y > b.y - 1 && p.y < b.y + b.b + 1);
      if (!t) { bad++; if (bad < 9) console.log("in solid rock", p.name, p.state, p.job, p.x.toFixed(1), p.y.toFixed(1)); }
      const n = (rock.get(p.id) || 0) + 1; rock.set(p.id, n); if (n === 30) { bad++; console.log("stuck in a tunnel", p.name, p.state); }
    }
  }
  for (const b of W.S.b) if (b.type === "tunnel" && !seen.has(b.id + ":" + b.done)) { seen.add(b.id + ":" + b.done); console.log("h", h, "tunnel", b.done ? "open" : "started", "by", b.by, b.a * b.b, "tiles at", b.x, b.y); }
  for (const b of W.S.b) if (b.type !== "tunnel" && M.isPeak(b.x + b.a / 2, b.y + b.b / 2)) { bad++; console.log("building on rock", b.type); }
  if (h % 10 === 0) { W = M.load(JSON.parse(JSON.stringify(M.serialize(W)))); console.log("seed", seed, "h", h, "pop", W.S.people.length, "towns", W.S.towns.length, "wonders", W.S.wonders.length, "walks through tunnels", used, "bad", bad); }
}
console.log(bad ? "NOT OK" : "OK"); process.exit(bad ? 1 : 0);
