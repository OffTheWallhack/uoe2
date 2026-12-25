// ============================================================
// Usage of Empires II — renderer. Ground and fog are painted per chunk into
// canvases (only when needed), entities are drawn per frame in depth order.
// Zoom: 1×..5× crisp pixels, 0.75×/0.5× smooth, 0.33×/0.25× from small overview tiles.
// ============================================================
import * as M from "./sim.js";
import { PAL, buildSprites, mix } from "./gfx.js";
import { wonderSprites, wonderSpritesBig, boatSprites } from "./wonders.js";
const { C, C4, WK } = M;
export const sx = (x, y) => (x - y) * 8, sy = (x, y) => (x + y) * 4;
const rgb = c => "rgb(" + (c[0] | 0) + "," + (c[1] | 0) + "," + (c[2] | 0) + ")";
const pick = (arr, t) => arr[Math.min(arr.length - 1, Math.max(0, t | 0))];
const LOOK = { cloth: [[170, 70, 52], [72, 110, 170], [200, 160, 70], [86, 140, 84], [150, 90, 140], [190, 120, 90], [96, 150, 160], [180, 180, 170]], hair: [[60, 40, 24], [200, 160, 70], [40, 30, 24], [150, 70, 40], [90, 90, 96], [220, 190, 110], [50, 34, 26], [120, 60, 36]], skin: [[240, 200, 160], [220, 170, 130], [250, 215, 180], [200, 150, 110], [240, 190, 150]] };
const CROPC = { wheat: [[170, 128, 44], [214, 170, 60], [240, 206, 100]], barley: [[176, 160, 92], [210, 196, 122], [232, 222, 160]], cabbage: [[60, 110, 70], [96, 156, 96], [150, 200, 130]], flax: [[70, 110, 60], [110, 130, 200], [150, 170, 230]] };
const PLOW = [[60, 40, 28], [82, 56, 38], [104, 74, 50]];
// ---------- fog pattern (tileable 128x128) ----------
const FP = 128, fogPat = new Uint8ClampedArray(FP * FP * 3);
(() => {
  const per = (x, y, s) => { const n = FP / s, xi = Math.floor(x / s), yi = Math.floor(y / s), xf = x / s - xi, yf = y / s - yi, u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf), h = (i, j) => M.ih(((i % n) + n) % n + 77, ((j % n) + n) % n + 13); const a = h(xi, yi), b = h(xi + 1, yi), c = h(xi, yi + 1), d = h(xi + 1, yi + 1); return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v; };
  for (let y = 0; y < FP; y++) for (let x = 0; x < FP; x++) {
    const w = per(x, y * 2, 32) * .7 + per(x, y * 2, 8) * .3, o = (y * FP + x) * 3;
    const c = w > .62 ? [44, 54, 58] : w > .47 ? [34, 43, 47] : [27, 35, 38]; const n = (M.ih(x, y) - .5) * 6;
    fogPat[o] = c[0] + n; fogPat[o + 1] = c[1] + n; fogPat[o + 2] = c[2] + n;
  }
})();
let fogPatCanvas = null;
function fogPattern(ctx) {
  if (!fogPatCanvas) { fogPatCanvas = document.createElement("canvas"); fogPatCanvas.width = FP; fogPatCanvas.height = FP; const x = fogPatCanvas.getContext("2d"), im = x.createImageData(FP, FP); for (let i = 0; i < FP * FP; i++) { im.data[i * 4] = fogPat[i * 3]; im.data[i * 4 + 1] = fogPat[i * 3 + 1]; im.data[i * 4 + 2] = fogPat[i * 3 + 2]; im.data[i * 4 + 3] = 255; } x.putImageData(im, 0, 0); }
  return ctx.createPattern(fogPatCanvas, "repeat");
}
// ---------- terrain height (cached samples, 4 per tile, bilinear) ----------
const HC = new Map(), HS = C4 + 1;
function hcache(cx, cy) {
  const k = cx + "," + cy; let h = HC.get(k); if (h) return h;
  const a = new Float32Array(HS * HS); let mx = 0;
  for (let j = 0; j < HS; j++) for (let i = 0; i < HS; i++) { const v = M.heightAt(cx * C + i / 4, cy * C + j / 4); a[j * HS + i] = v; if (v > mx) mx = v; }
  h = { a, mx }; HC.set(k, h); return h;
}
// the same work in small steps: true when the heights of this chunk are ready, false when the time ran out (it goes on in the next picture)
const HPEND = new Map();
function warmHeights(cx, cy, until) {
  const k = cx + "," + cy; if (HC.has(k)) return true; let p = HPEND.get(k); if (!p) HPEND.set(k, p = { a: new Float32Array(HS * HS), j: 0, mx: 0 });
  while (p.j < HS) { const j = p.j++; for (let i = 0; i < HS; i++) { const v = M.heightAt(cx * C + i / 4, cy * C + j / 4); p.a[j * HS + i] = v; if (v > p.mx) p.mx = v; } if ((j & 3) === 3 && p.j < HS && performance.now() > until) return false; }
  HC.set(k, { a: p.a, mx: p.mx }); HPEND.delete(k); return true;
}
let hcK = NaN, hcA = null; // last chunk looked up (most calls hit the same one)
export function hR(x, y) {
  const cx = Math.floor(x / C), cy = Math.floor(y / C), key = cx * 100003 + cy; if (key !== hcK) { hcA = hcache(cx, cy).a; hcK = key; } const h = hcA, fx = (x - cx * C) * 4, fy = (y - cy * C) * 4, i = Math.min(HS - 2, Math.floor(fx)), j = Math.min(HS - 2, Math.floor(fy)), tx = fx - i, ty = fy - j, o = j * HS + i;
  return (h[o] * (1 - tx) + h[o + 1] * tx) * (1 - ty) + (h[o + HS] * (1 - tx) + h[o + HS + 1] * tx) * ty;
}
const gyH = (x, y) => sy(x, y) - hR(x, y);
// ray through a screen pixel: the visible ground point (x, y, z) and which face (1 top, 2 side facing +x, 3 side facing +y)
function rayHit(gx, gy, tmax) {
  const a = (gx + .5) / 8, b = (gy + .5) / 4, x0 = (a + b) / 2, y0 = (b - a) / 2;
  let t = tmax; while (t > 0 && 8 * t > hR(x0 + t, y0 + t)) t -= .125;
  if (t < 0) t = 0;
  return rayFinish(x0, y0, t, tmax);
}
function rayFinish(x0, y0, t, tmax) {
  let lo = t, hi = Math.min(tmax, t + .125);
  if (hi > lo) for (let q = 0; q < 5; q++) { const m = (lo + hi) / 2; if (8 * m <= hR(x0 + m, y0 + m)) lo = m; else hi = m; }
  const x = x0 + lo, y = y0 + lo, z = 8 * lo, h = hR(x, y);
  let face = 1;
  if (h - z > 1.1) { const dx = hR(x + .2, y) - hR(x - .2, y), dy = hR(x, y + .2) - hR(x, y - .2); face = Math.abs(dx) > Math.abs(dy) ? 2 : 3; }
  return { x, y, z, face };
}
// ---------- per chunk painting ----------
const CW = C * 16, CH = C * 8, OVM = 24; // chunk canvas size; overview top margin (1/4 px)
export const chunkOrigin = ch => [(ch.cx - ch.cy - 1) * C * 8, (ch.cx + ch.cy) * C * 4 - (ch.hm || 0)];
function chunkMargin(ch) { if (ch.hm === undefined) { let m = 0; for (let j = 0; j <= 1; j++) for (let i = 0; i <= 1; i++) m = Math.max(m, hcache(ch.cx + i, ch.cy + j).mx); ch.hm = Math.ceil(m) + 2; ch.hmax = m; } return ch.hm; }
function samples(ch, until = Infinity) {
  if (ch.g) return true;
  if (!ch.gj) { ch.gj = { j: 0 }; for (const k of ["lf", "fd", "lk", "rv", "bi", "fl", "ds", "sw", "tu", "gv"]) ch.gj[k] = new Float32Array(C4 * C4); }
  const q = ch.gj, { lf, fd, lk, rv, bi, fl, ds, sw, tu, gv } = q;
  while (q.j < C4) { const j = q.j++; if ((j & 3) === 3 && performance.now() > until) { q.j--; return false; } for (let i = 0; i < C4; i++) { const x = ch.x0 + (i + .5) / 4, y = ch.y0 + (j + .5) / 4, k = j * C4 + i; lf[k] = M.lfV(x, y); fd[k] = M.fdV(x, y); lk[k] = M.lakeV(x, y); rv[k] = M.isWater(x, y) ? 9 : M.riverD(x, y) - Math.max(.55, M.riverW(x, y) - .8); bi[k] = M.birchV(x, y); fl[k] = M.flowerV(x, y); ds[k] = M.desertV(x, y); sw[k] = M.swampV(x, y); tu[k] = M.tundraV(x, y); gv[k] = M.groveV(x, y); } }
  ch.g = q; ch.gj = null; return true;
}
let W = null, season = "summer", SP = null;
function fieldPix(b, x, y, gx, gy, P, h, h2) {
  const ph = (((x - b.x) * 2.3) % 1 + 1) % 1, edge = x - b.x < .25 || y - b.y < .25 || b.x + b.a - x < .25 || b.y + b.b - y < .25;
  let c;
  if (!b.done) { c = ph < .4 ? PLOW[0] : PLOW[1]; if (b.prog < (y - b.y) / b.b) c = mix(c, P.g[1], .6); }
  else if (b.stage === 0) { c = ph < .34 ? PLOW[0] : ph < .6 ? PLOW[1] : PLOW[0]; if (ph > .34 && ph < .46) c = PLOW[2]; }
  else if (b.stage === 1) { c = ph < .5 ? PLOW[1] : PLOW[0]; if (ph > .2 && ph < .38 && h2 < .55) c = [80, 140, 60]; }
  else if (b.stage === 2) { c = ph < .62 ? (h2 < .5 ? [72, 128, 52] : [96, 156, 64]) : PLOW[0]; }
  else { const cc = CROPC[b.crop] || CROPC.wheat; c = ph < .7 ? (ph < .12 ? cc[0] : ph < .45 ? cc[1] : cc[0]) : PLOW[0]; if (h2 < .2) c = cc[2]; if (b.crop === "flax" && h2 > .55 && ph < .7) c = [80, 130, 70]; if (b.crop === "cabbage" && ph < .7 && h2 > .6) c = [70, 120, 70]; }
  if (P.snow) c = mix(c, [236, 242, 248], b.stage === 0 ? .85 : .6);
  if (edge) c = mix(c, [70, 52, 36], .45);
  return [c[0] * (.94 + h * .12), c[1] * (.94 + h * .12), c[2] * (.94 + h * .12)];
}
const SAND = [[214, 196, 146], [226, 210, 160], [236, 224, 180]], WETSAND = [[178, 160, 116], [196, 178, 132]], ROCK = [[112, 104, 94], [132, 122, 108], [152, 142, 126], [96, 88, 80]];
// short level strokes of light on the water, in screen pixels
function dash(gx, gy, n) { const o = (M.ih(gy, 91) * 9) | 0, q = Math.floor((gx + o) / 9), r = M.ih(q * 5 + 3, gy * 3 + 1); return r < n && ((gx + o) % 9 + 9) % 9 < 3 + r / n * 5; }
// rock walls: grey stone with long cracks, lit slabs on top and snow on the highest parts
const PEAK = [[88, 86, 92], [120, 117, 117], [150, 146, 141], [182, 178, 169]];
function wallPix(gx, z, h, h2, up, P) {
  const cr = M.vn(gx * .9 + 40, z * .16, 1.9), bd = M.vn(gx * .13, z * .55 + 70, 1.3); let t = cr * 2.2 + bd * 1.3 - .35 + (h - .5) * .5; if (cr < .2) t = 0;
  let c = PEAK[Math.max(0, Math.min(3, t | 0))]; if (up < 4) c = P.snow ? P.g[2] : PEAK[2]; else if (h2 > .985 && !P.snow) c = [96, 116, 70]; return c;
}
function peakPix(x, y, ht, h, h2, P) {
  const sl = (hR(x + .25, y) - hR(x - .25, y)) + (hR(x, y + .25) - hR(x, y - .25)); // brighter towards the light, like the meadows
  let t = 2 + M.clamp(sl * .3, -1.9, 1.5) + (h - .5) * .7 + (M.vn(x * 1.7, y * 1.7, 1.5) - .5) * 1.1, c = PEAK[Math.max(0, Math.min(3, t | 0))];
  const pat = (M.vn(x * 1.1 + 9, y * 1.1, 1.8) - .5) * .9 + (h - .5) * .25, sn = P.snow ? .95 + M.clamp(sl * .13, -1.3, .3) + pat : (ht - 58) / 14 + M.clamp(sl * .05, -.5, .2) + pat; // snow lies on the flat ledges, bare rock shows on the steep dark sides
  if (sn > .45) c = sl < -2 ? [184, 198, 216] : sl < 0 ? [214, 224, 236] : [240, 244, 250]; else if (h2 < .035 && ht < 46 && !P.snow) c = [98, 112, 74];
  return c;
}
function pix(ch, gx, gy, P, x, y, face, z) {
  const g = ch.g, i = Math.min(C4 - 1, Math.floor((x - ch.x0) * 4)), j = Math.min(C4 - 1, Math.floor((y - ch.y0) * 4)), k = j * C4 + i, h = M.ih(gx, gy), h2 = M.ih(gx * 7 + 3, gy * 5 + 1);
  const lk = g.lk[k], lf = g.lf[k], fd = g.fd[k];
  const ov = M.overAt(x, y);
  if (ov && ov.k === "b") { // bridge: plank deck, dark posts on the sides
    if (face > 1) return (Math.floor((ov.d ? x : y) * 3) % 3 === 0) ? [70, 48, 30] : [104, 74, 46];
    const along = ov.d ? x : y, across = ov.d ? y : x, fa = ((across % 1) + 1) % 1;
    if (fa < .13 || fa > .87) return [92, 64, 40];
    let c = (((along * 3.2) % 1 + 1) % 1) < .16 ? [96, 68, 42] : h < .5 ? [168, 124, 78] : [150, 108, 66]; if (P.snow && h2 < .6) c = [232, 238, 244]; return c;
  }
  if (face > 1) { // cliff face: layered rock
    const hh = hR(x, y); if (hh - z < 1.3) return P.snow ? P.g[2] : (hh < 3 ? SAND[0] : P.g[0]);
    let c = ROCK[((Math.floor(z / 3) + (h < .2 ? 1 : 0)) & 1) + (h2 < .3 ? 2 : 0)]; if (h2 > .93) c = ROCK[3];
    if (hh - z > 2 && z > 8 && M.isPeak(x, y)) c = wallPix(gx, z, h, h2, hh - z, P);
    const sh = face === 2 ? .72 : .98; return [c[0] * sh, c[1] * sh, c[2] * sh];
  }
  const ht = z;
  if (ht > 14 && M.isPeak(x, y)) return peakPix(x, y, ht, h, h2, P);
  if (ov && ov.k === "f") { let c = h < .33 ? [146, 138, 124] : h < .66 ? [170, 160, 142] : [124, 116, 104]; if (h2 < .1) c = [196, 188, 170]; if (P.snow && h2 < .5) c = P.g[2]; return c; }
  const rl = M.isRoad(x, y);
  if (rl) {
    // a path, not a stamped square: the edge wobbles, corners are rounded and the verge blends into the grass
    const fx = ((x % 1) + 1) % 1, fy = ((y % 1) + 1) % 1, sx1 = fx < .5 ? -1 : 1, sy1 = fy < .5 ? -1 : 1;
    const jx = !!M.isRoad(x + sx1, y), jy = !!M.isRoad(x, y + sy1), dxe = fx < .5 ? fx : 1 - fx, dye = fy < .5 ? fy : 1 - fy;
    let d = jx && jy ? 1 : jx ? dye : jy ? dxe : Math.min(dxe, dye); if (!jx && !jy && dxe < .25 && dye < .25) d = Math.min(d, .25 - Math.hypot(.25 - dxe, .25 - dye));
    const mg = .07 + .13 * M.vn(x * 5.5 + 11, y * 5.5 - 7, 1) + (h2 - .5) * .05;
    if (d >= mg) {
      if (d < mg + .07) { let c = h < .5 ? [118, 102, 80] : [132, 116, 90]; if (P.snow && h2 < .6) c = P.g[1]; return c; }
      if (rl === 2 && !P.snow) { const u = x * 3.2 + (Math.floor(y * 3.2) & 1) * .5, v = y * 3.2, gu = u - Math.floor(u), gv = v - Math.floor(v); if (gu < .12 || gv < .14) return [104, 96, 86]; const r = M.ih(Math.floor(u) * 13 + 7, Math.floor(v) * 11 + 3), q = 146 + r * 40 - (gu > .8 || gv > .8 ? 16 : 0); return [q, q * .95, q * .87]; }
      let c = h < .3 ? [150, 134, 108] : h < .7 ? [170, 154, 126] : [132, 118, 96];
      if (h2 < .07) c = [204, 192, 166]; else if (h2 > .94) c = [112, 100, 82];
      if (P.snow && h2 < .7) c = P.g[1];
      return c;
    }
  }
  if (lk > .7) { const dp = M.clamp((lk - .7) / .08, 0, 1); let c = mix(P.water[1], P.water[0], M.clamp(dp * 1.3 + (h - .5) * .25, 0, 1));
    if (P.snow) { if (h2 < .05) c = P.water[2]; return c; }
    if (dp < .16 + (h2 - .5) * .1) return mix(P.water[2], [226, 238, 236], dp < .07 ? .55 : .15); // foam where the water meets the shore
    if (dash(gx, gy, .05)) c = mix(c, P.water[2], .7); return c; }
  if (g.rv[k] < 2.2) { // the stream and its pebbly banks
    if (M.isRiver(x, y)) {
      if (P.snow) return h2 < .07 || dash(gx, gy, .05) ? [212, 226, 238] : mix([176, 200, 216], [190, 211, 224], h);
      const edge = M.clamp((g.rv[k] + .1) / .7, 0, 1); let c = mix([58, 112, 146], [92, 150, 174], M.clamp(edge * .8 + (h - .5) * .2, 0, 1)); // deep in the middle, shallow at the banks
      if (dash(gx, gy, .075)) c = mix(c, [150, 196, 210], .65); return c; }
    if (g.rv[k] < .9 && !P.snow) { let c = h < .5 ? P.dirt[1] : [150, 142, 128]; if (h2 < .2) c = [178, 172, 160]; return c; }
  }
  if (g.ds[k] > 0 && lk < .6) { // desert: dunes
    if (P.snow) return h2 < .5 ? P.g[2] : P.g[1];
    const rp = Math.sin((x - y) * 1.15 + Math.sin(y * .35) * 2.2 + g.ds[k] * 6); let c = SAND[(h * 2.4) | 0]; if (rp > .72) c = [240, 228, 186]; else if (rp < -.78) c = [196, 172, 124]; if (h2 < .03) c = [168, 146, 108]; return c;
  }
  if (g.sw[k] > 0 && lk < .68) { // swamp: mud, moss and shallow pools
    const pool = M.vn(x * .8 + 300, y * .8 - 40, 3.4) + (h2 - .5) * .12;
    let c = h < .35 ? [78, 86, 48] : h < .7 ? [92, 98, 56] : [66, 76, 44]; if (lf > .55) c = mix(c, [84, 112, 52], .45); if (h2 < .05) c = [52, 58, 36];
    if (pool > .64) { c = h2 < .08 ? [132, 156, 140] : pool > .72 ? [48, 66, 62] : [64, 88, 78]; if (P.snow) c = pool > .72 ? [176, 200, 212] : [204, 220, 230]; }
    else if (P.snow) c = mix(c, [232, 238, 244], h2 < .4 ? .8 : .55);
    return c;
  }
  if (lk > .6 && ht < 2.6 + (M.vn(x + 60, y, 2.2) - .5) * 3 + (h - .5) * 1.4) { // beach, with a ragged edge where low cliffs begin
    if (P.snow) return h2 < .5 ? P.g[2] : P.g[1];
    let c = lk > .675 ? WETSAND[h < .5 ? 0 : 1] : SAND[(h * 2.4) | 0]; if (h2 < .04) c = [236, 232, 220]; if (h2 > .985 && lk < .67) c = [196, 120, 110];
    return c;
  }
  if (lk > .675) { let c = mix(h < .5 ? P.dirt[1] : P.dirt[2], WETSAND[0], P.snow ? 0 : .5); if (h2 < .15) c = P.dirt[2]; return c; }
  const b = M.occAt(W, x, y);
  if (b) { const T = M.TYPES[b.type]; if (T.field) return fieldPix(b, x, y, gx, gy, P, h, h2); if (!T.deco) { let c = P.dirt[(h * 2.6) | 0]; if (P.snow && h2 < .5) c = P.g[1]; return c; } }
  const w = ch.wear[k] / WK, dn = w + (h - .5) * .55;
  if (dn > .42) {
    let c = P.dirt[Math.min(3, Math.floor((h * 2 + (dn > .9 ? 1 : 0)) * 1.3))];
    if (h2 < .05) c = P.dirt[0]; if (h2 > .95) c = [150, 140, 128];
    if (dn < .55 && h < .5) c = pick(P.g, lf * 2.2 + h);
    if (P.snow && dn < .75 && h2 > .4) c = P.g[1];
    return c;
  }
  // slope light: ground facing the upper left is brighter
  const sl = (hR(x + .25, y) - hR(x - .25, y)) + (hR(x, y + .25) - hR(x, y - .25));
  let t = lf * 2.1 + h * 1.4 - .35 + M.clamp(sl * .38, -1.6, 1.3); if (fd > .6) t -= .7; if (gx % 2 === gy % 2 && h2 < .5) t += .4; if (w > .18) t -= .6;
  const bv = g.bi[k], fv = g.fl[k], alp = ht + (h - .5) * 5 >= 20.5 && ht + (h - .5) * 5 < 38;
  if (bv > .45 && ht < 15) t += .45;                  // birch grove: lighter, sunnier grass
  if (fv > .45 && ht < 15) t += .3;
  let c = pick(P.g, t); if (h2 < .03) c = P.g[0];
  if (g.gv[k] > 0 && !P.snow) { c = mix(c, h < .5 ? [190, 138, 48] : [168, 122, 40], .6); if (h2 > .93) c = h < .5 ? [200, 76, 32] : [226, 160, 44]; else if (h2 < .05) c = [130, 74, 30]; }
  if (g.tu[k] > 0) { const sh = M.clamp(-sl * .05, 0, .3); c = h2 < .12 ? [168, 188, 204] : h < .22 ? [212, 226, 238] : [240, 245, 251]; if (!P.snow && h2 > .9 && lf > .45) c = h < .5 ? [118, 130, 96] : [98, 112, 84]; if (M.vn(x * .6 + 900, y * .6, 4) > .7 && h2 < .5) c = [190, 214, 232]; c = mix(c, [168, 186, 210], sh); return c; }
  if (alp && !P.snow) c = mix(c, [150, 162, 80], .35); // mountain meadow
  if (!P.snow && w < .15) {
    if (fv > .45 && ht < 15) { const dens = (fv - .45) * (season === "autumn" ? .25 : season === "spring" ? 1.1 : 1); const tuft = M.vn(x * 2.1 - 70, y * 2.1 + 30, 1.6); if (h2 > 1 - dens * (tuft > .56 ? .5 : .07)) { const kind = Math.floor(M.vn(x * 1.3 + 50, y * 1.3, 2.5) * 5) % 4; c = [[214, 58, 48], [80, 110, 220], [244, 242, 230], [240, 206, 64]][kind]; if (M.ih(gx + 1, gy) < .3) c = mix(c, [0, 0, 0], .2); } }
    else if (alp && h2 > .985) c = h < .5 ? [70, 100, 210] : [240, 240, 232];
    else if (bv > .45 && ht < 15 && season === "spring" && h2 > .985) c = [246, 246, 236];
  }
  if (sl < -4.2 && !P.snow) c = mix(c, h < .6 ? mix(P.g[0], [20, 30, 16], .3) : ROCK[0], M.clamp((-sl - 4.2) / 4, 0, .7));
  // (height contour lines removed: on wide gentle slopes they ran as long random dotted "roads" across the whole map)
  if (ht > 27 && !P.snow) { const r = (ht - 27) / 12 + (h - .5) * .5 + (lf - .5); if (r > .7) c = ROCK[(h2 * 3) | 0]; else if (r > .35 && h2 < .3) c = mix(c, ROCK[1], .55); }
  if (ht > 38 + (h - .5) * 4) c = h2 < .15 || sl < -2 ? [206, 216, 228] : [238, 243, 250];
  if (h2 > .9965 && !P.snow && fd < .55 && w < .1 && ht < 22) c = P.flo[(h * 4 * 977 | 0) % P.flo.length];
  return c;
}
function paintRect(ch, pxa, pya, pxb, pyb) {
  const [X0, Y0] = chunkOrigin(ch), Hh = CH + ch.hm; pxa = Math.max(0, pxa); pya = Math.max(0, pya); pxb = Math.min(CW, pxb); pyb = Math.min(Hh, pyb);
  const w = pxb - pxa, h = pyb - pya; if (w <= 0 || h <= 0) return;
  const P = PAL[season], ctx = ch.gc.getContext("2d"), img = ctx.getImageData(pxa, pya, w, h), d = img.data;
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const q = (pya + j) * CW + pxa + i, f = ch.hf[q]; if (!f) continue; const pos = ch.hp[q], x = ch.x0 + ((pos & 255) + .5) / 8, y = ch.y0 + ((pos >> 8) + .5) / 8; const c = pix(ch, X0 + pxa + i, Y0 + pya + j, P, x, y, f, ch.hz[q]); const o = (j * w + i) * 4; d[o] = c[0]; d[o + 1] = c[1]; d[o + 2] = c[2]; d[o + 3] = 255; }
  ctx.putImageData(img, pxa, pya); ch.ovG = (ch.ovG || 0) + 1;
}
// Baking a chunk's ground is expensive (a ray-march + a colour per pixel), so it runs as a resumable job:
// a few rows per frame within a time budget, never freezing the view.
function bakeSome(ch, until) {
  let j = ch.job;
  if (!j) {
    if (!samples(ch, until)) return false; chunkMargin(ch);
    j = ch.job = { st: ch.hf ? 1 : 0, py: 0, n: CW * (CH + ch.hm) };
    if (!ch.hf) { j.hp = new Uint16Array(j.n); j.hf = new Uint8Array(j.n); j.hz = new Uint8Array(j.n); }
  }
  const Hh = CH + ch.hm, [X0, Y0] = chunkOrigin(ch);
  if (j.st === 0) {
    // Every pixel of one screen column looks along the same line on the ground, shifted by 1/8 tile per row.
    // So terrain heights along that line are sampled once per column and the ray march only reads the array.
    const MT = Math.ceil((ch.hmax / 8 + .05) * 8), tmax = MT / 8, L = Hh + MT + 1;
    if (!j.col) { j.col = new Float32Array(CW * L); j.px = 0; }
    while (j.px < CW) {
      const px = j.px++, a = (X0 + px + .5) / 8, b = (Y0 + .5) / 4, x0 = (a + b) / 2, y0 = (b - a) / 2, o = px * L;
      for (let k = 0; k < L; k++) j.col[o + k] = hR(x0 + k * .125, y0 + k * .125);
      if ((px & 15) === 15 && performance.now() > until) return false;
    }
    while (j.py < Hh) {
      const py = j.py++;
      for (let px = 0; px < CW; px++) {
        const o = px * L + py; let m = MT; while (m > 0 && m > j.col[o + m]) m--;
        const a = (X0 + px + .5) / 8, b = (Y0 + py + .5) / 4;
        const r = rayFinish((a + b) / 2, (b - a) / 2, m / 8, tmax); if (Math.floor((r.x + .2) / C) !== ch.cx && Math.floor(r.x / C) !== ch.cx || Math.floor((r.y + .2) / C) !== ch.cy && Math.floor(r.y / C) !== ch.cy) continue; // neighbours claim a thin overlap so no seam pixel is left unpainted
        const q = py * CW + px; j.hf[q] = r.face; j.hz[q] = Math.min(255, Math.round(r.z)); j.hp[q] = (Math.max(0, Math.min(255, Math.floor((r.y - ch.y0) * 8))) << 8) | Math.max(0, Math.min(255, Math.floor((r.x - ch.x0) * 8)));
      }
      if ((py & 3) === 3 && performance.now() > until) return false;
    }
    ch.hp = j.hp; ch.hf = j.hf; ch.hz = j.hz; j.hp = j.hf = j.hz = j.col = null; j.st = 1; j.py = 0;
  }
  if (j.st === 1) {
    if (!ch.hf) { ch.job = null; return false; }
    if (!j.img) { j.img = new ImageData(CW, Hh); j.wp = []; j.season = season; }
    if (j.season !== season) { j.img = new ImageData(CW, Hh); j.wp = []; j.season = season; j.py = 0; }
    const P = PAL[season], d = j.img.data;
    while (j.py < Hh) {
      const py = j.py++;
      for (let px = 0; px < CW; px++) {
        const q = py * CW + px, f = ch.hf[q]; if (!f) continue; const pos = ch.hp[q], x = ch.x0 + ((pos & 255) + .5) / 8, y = ch.y0 + ((pos >> 8) + .5) / 8;
        const c = pix(ch, X0 + px, Y0 + py, P, x, y, f, ch.hz[q]); const o = q * 4; d[o] = c[0]; d[o + 1] = c[1]; d[o + 2] = c[2]; d[o + 3] = 255;
        if ((c === P.water[0] || c === P.water[1]) && (px * 7 + py * 13) % 5 === 0) j.wp.push(px, py);
      }
      if ((py & 3) === 3 && performance.now() > until) return false;
    }
    if (!ch.gc) { ch.gc = document.createElement("canvas"); ch.gc.width = CW; ch.gc.height = Hh; }
    const ctx = ch.gc.getContext("2d"); ctx.putImageData(j.img, 0, 0); ch.waterPx = j.wp; ch.bakedSeason = season; ch.ovG = (ch.ovG || 0) + 1;
    details(ch, ctx, P);
    
    ch.job = null; return true;
  }
  ch.job = null; return true;
}
function bake(ch) { bakeSome(ch, Infinity); }
// Quick 1/4-resolution version of a chunk's ground (1/16 of the work). Shown while the full one is still baking,
// and used as is for the far-out overview. Hidden tiles stay transparent.
function quickSome(ch, until) {
  let j = ch.qj;
  if (!j || j.season !== season) { if (!samples(ch, until)) return false; chunkMargin(ch); const w = CW / 4, h = Math.ceil((CH + ch.hm) / 4); j = ch.qj = { py: 0, w, h, img: new ImageData(w, h), season }; }
  const [X0, Y0] = chunkOrigin(ch), P = PAL[season], d = j.img.data, tmax = ch.hmax / 8 + .05;
  while (j.py < j.h) {
    const py = j.py++;
    for (let px = 0; px < j.w; px++) {
      const gx = X0 + px * 4 + 2, gy = Y0 + py * 4 + 2, r = rayHit(gx, gy, tmax);
      if (Math.floor(r.x / C) !== ch.cx || Math.floor(r.y / C) !== ch.cy) continue;
      const c = pix(ch, gx, gy, P, r.x, r.y, r.face, Math.min(255, Math.round(r.z))), o = (py * j.w + px) * 4; d[o] = c[0]; d[o + 1] = c[1]; d[o + 2] = c[2]; d[o + 3] = 255;
    }
    if (performance.now() > until) return false;
  }
  if (!ch.lq || ch.lq.height !== j.h) { ch.lq = document.createElement("canvas"); ch.lq.width = j.w; ch.lq.height = j.h; }
  ch.lq.getContext("2d").putImageData(j.img, 0, 0); ch.lqSeason = season; ch.qj = null; ch.ovG = (ch.ovG || 0) + 1; return true;
}
function details(ch, ctx, P) {
  const [X0, Y0] = chunkOrigin(ch);
  for (let y = ch.y0 + .5; y < ch.y0 + C; y += .9) for (let x = ch.x0 + .5; x < ch.x0 + C; x += .9) {
    const r = M.ih(Math.floor(x * 17), Math.floor(y * 13)); if (r > .07) continue;
    const jx = x + M.ih(Math.floor(x * 3), Math.floor(y)) * .8, jy = y + M.ih(Math.floor(x), Math.floor(y * 3)) * .8;
    if (Math.floor(jx / C) !== ch.cx || Math.floor(jy / C) !== ch.cy) continue;
    if (M.wearAt(W, jx, jy) > .3 || M.lakeV(jx, jy) > .64 || M.occAt(W, jx, jy)) continue;
    if (M.steep(jx, jy, jx + .5, jy) || M.steep(jx, jy, jx, jy + .5) || M.lakeV(jx, jy) > .6) continue;
    const px = Math.round(sx(jx, jy) - X0), py = Math.round(gyH(jx, jy) - Y0);
    if (r < .03) { ctx.fillStyle = P.snow ? "#c9d2dc" : "#7e7a72"; ctx.fillRect(px, py, 2, 1); ctx.fillStyle = "#a8a49a"; ctx.fillRect(px, py - 1, 1, 1); }
    else if (r < .05 && !P.snow) { ctx.fillStyle = "#e8dcc4"; ctx.fillRect(px, py - 1, 1, 2); ctx.fillStyle = "#c04a30"; ctx.fillRect(px - 1, py - 2, 3, 1); }
  }
}
function worldRectPx(x0, y0, x1, y1) { const hm = Math.max(hR(x0, y0), hR(x1, y1), hR(x0, y1), hR(x1, y0), hR((x0 + x1) / 2, (y0 + y1) / 2)) + 4; return [Math.floor(sx(x0, y1)) - 2, Math.floor(sy(x0, y0) - hm) - 2, Math.ceil(sx(x1, y0)) + 2, Math.ceil(sy(x1, y1)) + 2]; }
function repaintWorldRect(x0, y0, x1, y1) {
  const [ga, gb, gc, gd] = worldRectPx(x0, y0, x1, y1);
  for (let cy = Math.floor(y0 / C); cy <= Math.floor(y1 / C); cy++) for (let cx = Math.floor(x0 / C); cx <= Math.floor(x1 / C); cx++) {
    const ch = W.chunks.get(M.ckey(cx, cy)); if (!ch || !ch.gc) continue; const [X0, Y0] = chunkOrigin(ch);
    paintRect(ch, ga - X0, gb - Y0, gc - X0, gd - Y0);
  }
}
// ---------- mist and sight ----------
// Three kinds of land: seen right now (people and houses near by) in full colour; known but not watched at the moment, a little darker;
// and unknown. The edge of the unknown is thin enough to make out hills, water and woods up to about MIST tiles away, then it closes.
// It is one small picture for the whole screen (a cell is about 4 x 4 pixels), stretched softly over the map.
const MIST = 25, DF = C + 2 * MIST + 2; let fogRev = 0;
const dfT = new Uint8Array(DF * DF);
function mistOf(ch) { // distance of every tile of the chunk to the nearest known tile (0 = known, up to MIST)
  let sig = 0; for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const q = W.chunks.get(M.ckey(ch.cx + i, ch.cy + j)); if (q) sig += (q.fogV || 0) + 1; }
  if (ch.md && ch.mdS === sig) return ch.md;
  const N = DF, o = MIST + 1, a = dfT, near = {}; for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) near[(j + 1) * 3 + i + 1] = W.chunks.get(M.ckey(ch.cx + i, ch.cy + j));
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const i = x - o, j = y - o, ci = i < 0 ? 0 : i >= C ? 2 : 1, cj = j < 0 ? 0 : j >= C ? 2 : 1, q = near[cj * 3 + ci]; a[y * N + x] = q && !q.fog[(j - (cj - 1) * C) * C + i - (ci - 1) * C] ? 0 : 250; }
  for (let y = 1; y < N - 1; y++) for (let x = 1; x < N - 1; x++) { const k = y * N + x; a[k] = Math.min(a[k], a[k - 1] + 5, a[k - N] + 5, a[k - N - 1] + 7, a[k - N + 1] + 7); } // fifths of a tile
  for (let y = N - 2; y > 0; y--) for (let x = N - 2; x > 0; x--) { const k = y * N + x; a[k] = Math.min(a[k], a[k + 1] + 5, a[k + N] + 5, a[k + N + 1] + 7, a[k + N - 1] + 7); }
  const d = new Uint8Array(C * C); let mn = 250, mx = 0; for (let j = 0; j < C; j++) for (let i = 0; i < C; i++) { const v = a[(j + o) * N + i + o]; d[j * C + i] = v; if (v < mn) mn = v; if (v > mx) mx = v; }
  ch.mdS = sig; return ch.md = { d, far: mn >= MIST * 5, clear: mx === 0 };
}
export function mistAt(x, y) { const ch = W.chunks.get(M.ckey(Math.floor(x / C), Math.floor(y / C))); return ch ? mistOf(ch).d[(Math.floor(y) - ch.y0) * C + Math.floor(x) - ch.x0] / 5 : 99; }
// what is being watched right now: soft circles around people, houses and boats, easing in and out as they move
let seenAt = -9, seenRev = 0;
function watchLand() {
  if (T - seenAt < .4 && T >= seenAt) return; const first = seenAt < 0; seenAt = T; seenRev++;
  const S = W.S, tg = new Map(), spot = (x, y, r) => { // r: full sight, fading over the next 4 tiles
    const R2 = r + 4; for (let ty = Math.floor(y - R2); ty <= y + R2; ty++) for (let tx = Math.floor(x - R2); tx <= x + R2; tx++) {
      const d = Math.hypot(tx + .5 - x, ty + .5 - y), v = d <= r ? 255 : d >= R2 ? 0 : 255 * (1 - (d - r) / 4) | 0; if (!v) continue;
      const cx = Math.floor(tx / C), cy = Math.floor(ty / C), k = cx * 65536 + cy; let a = tg.get(k); if (!a) tg.set(k, a = new Uint8Array(C * C)); const o = (ty - cy * C) * C + tx - cx * C; if (a[o] < v) a[o] = v;
    } };
  for (const p of S.people) if (!p.asleep && !p.inside) spot(p.x, p.y, p.trek ? 12 : 7); for (const bt of S.boats) spot(bt.x, bt.y, 12); if (S.phase !== "settled") spot(S.wagon.x, S.wagon.y, 12);
  const sig = S.b.length + ":" + S.b.reduce((n, b) => n + (b.done ? 1 : 0), 0) + ":" + S.seed;
  if (sig !== houseSig) { houseSig = sig; const keep = new Map(tg); tg.clear(); for (const b of S.b) if (b.done && b.type !== "bridge") spot(b.x + b.a / 2, b.y + b.b / 2, b.type === "tower" || b.type === "cathedral" ? 24 : 9); houseMap = new Map(tg); tg.clear(); for (const [k, a] of keep) tg.set(k, a); }
  for (const ch of W.chunks.values()) {
    const k = ch.cx * 65536 + ch.cy, a = tg.get(k), h = houseMap.get(k); if (!a && !h && !ch.sn) continue; if (!ch.sn) ch.sn = new Uint8Array(C * C); const s = ch.sn; let any = 0;
    for (let i = 0; i < s.length; i++) { const w = Math.max(a ? a[i] : 0, h ? h[i] : 0); let v = s[i]; if (first || view.fast) v = w; else if (v < w) v = Math.min(w, v + 70); else if (v > w) v = Math.max(w, v - 22); s[i] = v; any |= v; } if (!any) ch.sn = null;
  }
}
let houseSig = "", houseMap = new Map(), mist = null;
function drawMist(VWa, VHa, hour) {
  watchLand(); const Z = view.zoom, cell = Z >= 2 ? 4 : Z >= 1 ? 6 : 6 / Z, mg = cell * 12, m0 = mist;
  if (!m0 || m0.W !== W || m0.cell !== cell || m0.VWa !== VWa || m0.VHa !== VHa || vx0 < m0.x || vy0 < m0.y || vx0 + VWa > m0.x + m0.w * cell || vy0 + VHa > m0.y + m0.h * cell || ((m0.f !== fogRev || m0.s !== seenRev) && T - m0.t > (view.fast ? 1 : .38))) {
    const cvM = m0 ? m0.cv : document.createElement("canvas"), w = Math.ceil((VWa + 2 * mg) / cell), h = Math.ceil((VHa + 2 * mg) / cell), x0 = Math.floor((vx0 - mg) / cell) * cell, y0 = Math.floor((vy0 - mg) / cell) * cell;
    if (cvM.width !== w || cvM.height !== h) { cvM.width = w; cvM.height = h; } const c = cvM.getContext("2d"), img = c.createImageData(w, h), d = img.data; let lk = NaN, ch = null, md = null, hot = false;
    const get = (tx, ty) => { const cx = Math.floor(tx / C), cy = Math.floor(ty / C), k = cx * 65536 + cy; if (k !== lk) { lk = k; ch = W.chunks.get(cx + "," + cy); md = ch ? mistOf(ch).d : null; hot = ch ? HC.has(cx + "," + cy) : false; } return ch ? (ty - cy * C) * C + tx - cx * C : -1; };
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const gx = x0 + (i + .5) * cell, gy = y0 + (j + .5) * cell, a = gx / 8, b = gy / 4; let x = (a + b) / 2, y = (b - a) / 2;
      get(Math.floor(x), Math.floor(y)); if (hot) { let t = hR(x, y) / 8; for (let q = 0; q < 2; q++) { get(Math.floor(x + t), Math.floor(y + t)); if (!hot) break; t = hR(x + t, y + t) / 8; } x += t; y += t; } // the land is not flat: follow the hill under this cell
      const o = (j * w + i) * 4, fx = x - .5, fy = y - .5, ix = Math.floor(fx), iy = Math.floor(fy), tx = fx - ix, ty = fy - iy; let D = 0, Sn = 0;
      for (let q = 0; q < 4; q++) { const wq = (q & 1 ? tx : 1 - tx) * (q & 2 ? ty : 1 - ty); if (wq < .001) continue; const n = get(ix + (q & 1), iy + (q >> 1)); D += wq * (n < 0 ? 200 : md[n]); if (ch && ch.sn) Sn += wq * ch.sn[n]; }
      D /= 5; const wob = M.vn(x + 900, y - 300, 7) * .6 + M.vn(x - 200, y + 700, 2.6) * .4;
      if (D <= .01) { const al = (1 - Sn / 255) * 54; if (al > 1) { d[o] = 20; d[o + 1] = 26; d[o + 2] = 46; d[o + 3] = al; } continue; }
      const e = D + (wob - .5) * Math.min(7, D * 1.6), v = e < 3 ? M.clamp(e / 3, 0, 1) * .5 : e < 10 ? .5 + (e - 3) * .012 : M.clamp(.584 + (e - 10) * .032, 0, 1), cl = M.clamp((wob - .3) * 1.6, 0, 1), base = 1 - Sn / 255, k2 = Math.max(v, base * .21 * (1 - Math.min(1, D / 3)));
      d[o] = 26 + cl * 26; d[o + 1] = 34 + cl * 28; d[o + 2] = 48 + cl * 32; d[o + 3] = k2 * 255;
    }
    c.putImageData(img, 0, 0); mist = { W, cv: cvM, cell, VWa, VHa, x: x0, y: y0, w, h, f: fogRev, s: seenRev, t: T };
  }
  const m = mist, sm = ctx.imageSmoothingEnabled; ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = "low"; ctx.drawImage(m.cv, m.x - vx0, m.y - vy0, m.w * m.cell, m.h * m.cell); ctx.imageSmoothingEnabled = sm;
}
// woods behind the edge of the known land: only their shapes under the mist
function drawMistTrees(vis, VWa, VHa) {
  for (const ch of vis) {
    const md = mistOf(ch); if (md.clear || md.far) continue; const dd = md.d;
    for (const t of ch.trees) { if (t.gone || t.felled) continue; const n = dd[(Math.floor(t.y) - ch.y0) * C + Math.floor(t.x) - ch.x0]; if (!n || n > 95) continue; if (t._x === undefined) { t._x = sx(t.x, t.y); t._y = gyH(t.x, t.y); } const x = t._x - vx0, y = t._y - vy0; if (x < -24 || x > VWa + 24 || y < -8 || y > VHa + 50) continue; const s = treeSprite(t); blit(s, x - s.ax, y - s.ay); }
  }
}
// what explorers left behind at their camps
function drawMark(x, y, m, hour) {
  if (m.k === "camp") { const s = SP.pit; ctx.drawImage(s.canvas, x - s.ax, y - s.ay); px(ctx, x - 3, y - 1, 6, 1, "#3a2a20"); px(ctx, x + 8, y - 1, 7, 2, "#7a5434"); px(ctx, x + 8, y - 2, 7, 1, "#a07848"); px(ctx, x - 14, y, 6, 2, "#7a5434"); px(ctx, x - 14, y - 1, 6, 1, "#a07848"); }
  else if (m.k === "cairn") { px(ctx, x - 4, y, 9, 1, "#000", .25); px(ctx, x - 4, y - 3, 8, 3, "#8a8880"); px(ctx, x - 3, y - 6, 6, 3, "#a4a29a"); px(ctx, x - 2, y - 8, 4, 2, "#8a8880"); px(ctx, x - 1, y - 10, 2, 2, "#bcbab2"); px(ctx, x - 4, y - 1, 8, 1, "#64625c"); }
  else { px(ctx, x - 1, y, 5, 1, "#000", .25); px(ctx, x, y - 15, 1, 15, "#5a3c24"); const w = Math.floor(T * 3) % 2; px(ctx, x + 1, y - 15, 7, 2, "#c8503c"); px(ctx, x + 1, y - 13, 6 + w, 2, "#a83c2c"); }
}
// ---------- sync with simulation ----------
export function setWorld(nw, old) {
  const prev = old || W; W = nw;
  // a different world (new seed, start spot or generation version) must not inherit the old one's baked ground or heights
  const same = prev && prev !== nw && prev.S.seed === nw.S.seed && (prev.S.re || 0) === (nw.S.re || 0) && (prev.S.gv || 0) === (nw.S.gv || 0);
  if (prev && prev !== nw && !same) { HC.clear(); HPEND.clear(); hcK = NaN; hcA = null; }
  if (same) {
    for (const ch of nw.chunks.values()) {
      const o = prev.chunks.get(ch.k); if (!o || !o.gc) continue;
      ch.gc = o.gc; ch.ov2 = o.ov2; ch.ov4 = o.ov4; ch.g = o.g; ch.waterPx = o.waterPx; ch.bakedSeason = o.bakedSeason; ch.ovG = (ch.ovG || 0) + 1; ch.hm = o.hm; ch.hmax = o.hmax; ch.hp = o.hp; ch.hf = o.hf; ch.hz = o.hz;
      // repaint what differs
      for (let k = 0; k < C4 * C4; k++) if (((o.wear[k] / WK * 14) | 0) !== ((ch.wear[k] / WK * 14) | 0)) nw.dirtyGround.push(ch, k);
    }
    const ob = new Map(prev.S.b.map(b => [b.id, b])); for (const b of nw.S.b) { const q = ob.get(b.id); if (!q || q.done !== b.done || q.stage !== b.stage || q.crop !== b.crop || (!b.done && Math.abs((q.prog || 0) - b.prog) > .05)) repaintWorldRect(b.x - .5, b.y - .5, b.x + b.a + .5, b.y + b.b + .5); }
    for (const b of prev.S.b) if (!nw.S.b.find(q => q.id === b.id)) repaintWorldRect(b.x - .5, b.y - .5, b.x + b.a + .5, b.y + b.b + .5);
  }
}
export function setSeason(s) { if (s === season && SP) return; season = s; SP = buildSprites(s); if (W) for (const ch of W.chunks.values()) ch.bakedSeason = null; }
function consume() {
  // changes are gathered per chunk and painted only when that chunk is on the screen (see flushDirty)
  const dg = W.dirtyGround;
  for (let i = 0; i < dg.length; i += 2) { const ch = dg[i]; if (ch.gc) (ch.dq || (ch.dq = new Set())).add(dg[i + 1]); else ch.lqOld = 1; } dg.length = 0;
  const df = W.dirtyFog;
  for (const [cx, cy, r] of df) for (let j = Math.floor((cy - r - 1.5) / C); j <= Math.floor((cy + r + 1.5) / C); j++) for (let i = Math.floor((cx - r - 1.5) / C); i <= Math.floor((cx + r + 1.5) / C); i++) { const ch = W.chunks.get(M.ckey(i, j)); if (!ch) continue; ch.fogV = (ch.fogV || 0) + 1; }
  if (df.length) fogRev++;
  df.length = 0;
  for (const e of W.events) {
    if (e.k === "build" || e.k === "built" || e.k === "field" || e.k === "removed") { const b = e.b; repaintWorldRect(b.x - .5, b.y - .5, b.x + b.a + .5, b.y + b.b + .5); }
    else if (e.k === "road") for (const k of e.tiles) { const [x, y] = k.split(":").map(Number); repaintWorldRect(x - .6, y - .6, x + 1.6, y + 1.6); }
    else if (e.k === "over") {
      for (let cy = Math.floor((e.y0 - 1) / C); cy <= Math.floor((e.y1 + 1) / C); cy++) for (let cx = Math.floor((e.x0 - 1) / C); cx <= Math.floor((e.x1 + 1) / C); cx++) {
        HC.delete(cx + "," + cy); HPEND.delete(cx + "," + cy); hcK = NaN; const ch = W.chunks.get(M.ckey(cx, cy)); if (ch) { ch.mmc = null; for (const t of ch.trees) t._x = undefined; ch.g = null; ch.dq = null; ch.fq = null; ch.hf = null; ch.hm = undefined; ch.job = null; ch.qj = null; ch.lq = null; ch.lqSeason = null; ch.bakedSeason = null; ch.gc = null; ch.fc = null; ch.ov2 = null; ch.ov4 = null; }
      }
    }
    else if (e.k === "bell") { if (!view.fast) floats.push({ x: e.b.x + 3.4, y: e.b.y + .9, t: "ding dong", c: "#f0c860", a: 0 }); }
  }
}
// paint the gathered changes of one visible chunk; a chunk that changed all over is simply baked again
function flushDirty(ch, until) {
  if (ch.dq && ch.dq.size && ch.gc) {
    if (ch.dq.size > 2500) { ch.dq = null; ch.bakedSeason = null; ch.job = null; return; }
    let n = 0; for (const k of ch.dq) { ch.dq.delete(k); const x = ch.x0 + (k % C4) / 4, y = ch.y0 + ((k / C4) | 0) / 4; repaintWorldRect(x, y, x + .25, y + .25); if ((++n & 15) === 0 && performance.now() > until) return; }
  }
}
// ---------- overview tiles (1/4 scale) ----------
function buildOverview(ch, f) {
  // simplified pre-rendered tile (1/f resolution) used when zoomed out: ground + trees + rocks + buildings, fog on top
  const key = "ov" + f + (view.gfx >= 2 ? "s" : ""), m = OVM * 4 / f; let o = ch[key];
  if (!o) { o = ch[key] = document.createElement("canvas"); o.width = CW / f; o.height = Math.ceil((CH + ch.hm) / f) + m; }
  const c = o.getContext("2d"), [X0, Y0] = chunkOrigin(ch);
  c.clearRect(0, 0, o.width, o.height); c.imageSmoothingEnabled = true; c.imageSmoothingQuality = "high";
  const full = ch.gc && ch.bakedSeason === season;
  if (full) c.drawImage(ch.gc, 0, m, CW / f, (CH + ch.hm) / f); else if (ch.lq) { c.imageSmoothingEnabled = f > 2; c.drawImage(ch.lq, 0, m, CW / f, ch.lq.height * 4 / f); c.imageSmoothingEnabled = true; }
  const ents = [];
  for (const t of view.gfx >= 2 ? [] : ch.trees) { if (t.gone) continue; const a = t.felled ? (t.sapling ? SP.bld.sapling[(t.t === "oak" || t.t === "birch" ? 2 : 0) + 1] : t.cleared ? null : SP.stump) : treeSprite(t); if (a) ents.push([t.x + t.y, a, t.x, t.y, 0]); }
  for (const r of view.gfx >= 2 ? [] : ch.rocks) if (r.stone > 0) ents.push([r.x + r.y, (r.big ? SP.bigRock : SP.rock)[Math.floor(r.v * 3) % 3], r.x, r.y, 0]);
  for (const b of W.S.b) { if (Math.floor((b.x + b.a / 2) / C) !== ch.cx || Math.floor((b.y + b.b / 2) / C) !== ch.cy) continue; const s = bSprite(b); if (!s) continue; ents.push([b.x + b.y + b.a / 2 + b.b / 2, s, b.x, b.y, 1, b]); }
  { const WS = wsp(); for (const w of W.S.wonders || []) if (Math.floor(w.x / C) === ch.cx && Math.floor(w.y / C) === ch.cy && WS[w.k]) ents.push([w.x + w.y, WS[w.k], w.x, w.y, 0]); }
  ents.sort((a, b) => a[0] - b[0]); c.imageSmoothingQuality = "low";
  c.globalAlpha = .26; for (const [, , x, y, isB, b] of ents) { const q = isB && b.done && SP.sh[b.type === "camp" || b.type === "outpost" ? "tent" : b.type]; if (q) c.drawImage(q.canvas, (sx(x, y) - X0 - q.ax) / f, (sy(x, y) - bH(b) - Y0 - q.ay) / f + m, q.w / f, q.h / f); } c.globalAlpha = 1;
  for (const [, s, x, y, isB, b] of ents) {
    const px = (sx(x, y) - X0 - s.ax) / f, py = ((isB ? sy(x, y) - bH(b) : gyH(x, y)) - Y0 - s.ay) / f + m;
    c.drawImage(s.canvas, px, py, s.w / f, s.h / f);
  }
  ch[key + "G"] = ch.ovG || 0; ch[key + "At"] = performance.now();
}
// A painted chunk takes about 2.5 MB. Only the ones seen lately are kept (a phone browser closes the page when it runs out of memory);
// the others keep their small quick picture, which is shown at once and painted again in full when somebody comes back.
let swept = 0; const KEEP = 32;
function forgetFar(nVis) {
  const full = []; for (const ch of W.chunks.values()) if (ch.gc || ch.g) full.push(ch); const max = Math.max(KEEP, nVis + 10); if (full.length <= max) return;
  full.sort((a, b) => (a.seen || 0) - (b.seen || 0));
  for (const ch of full.slice(0, full.length - max)) { if (T - (ch.seen || 0) < 5) break; if (ch.gc) { ch.gc.width = ch.gc.height = 0; } if (ch.fc) { ch.fc.width = ch.fc.height = 0; } ch.gc = ch.fc = ch.g = ch.hp = ch.hf = ch.hz = ch.waterPx = ch.dq = ch.fq = ch.job = null; ch.bakedSeason = null; ch.lqOld = 1; }
}
// ---------- sprites for things ----------
function treeSprite(t) { if (t.t === "fspruce") { const WS = buildSprites("winter"); return WS.spruce[Math.min(2, Math.floor(t.v * 3)) * 3 + (t.s < .95 ? 0 : t.s < 1.2 ? 1 : 2)]; } if (t.t === "willow") return SP.willow[Math.min(2, Math.floor(t.v * 3)) * 3 + (t.s < .95 ? 0 : t.s < 1.15 ? 1 : 2)]; if (t.t === "maple") return SP.maple[Math.min(2, Math.floor(t.v * 3)) * 3 + (t.s < .95 ? 0 : t.s < 1.2 ? 1 : 2)]; if (t.t === "larch") return SP.larch[Math.min(2, Math.floor(t.v * 3)) * 3 + (t.s < .95 ? 0 : t.s < 1.2 ? 1 : 2)]; if (t.t === "dwarf") return SP.dwarf[Math.min(2, Math.floor(t.v * 3)) * 3 + (t.s < .95 ? 0 : t.s < 1.15 ? 1 : 2)]; const g = Math.min(2, Math.floor(t.v * 3)) * 3 + (t.s < .95 ? 0 : t.s < 1.2 ? 1 : 2); if (t.t === "oak") return SP.oak[g]; if (t.t === "birch") return SP.birch[g & 1]; return SP.spruce[t.t === "spruceS" ? Math.min(2, Math.floor(t.v * 3)) * 3 : g]; }
const bH = b => hR(b.x + b.a / 2, b.y + b.b / 2);
function bSprite(b) { const B = SP.bld; if (b.type === "apiary") return B.skeps; if (b.type === "fold") return B.shed; if (B[b.type]) return B[b.type]; if (b.type === "camp" || b.type === "outpost") return B.tent; if (b.type === "well") return B.well; if (b.type === "bench") return B.bench; if (b.type === "torch") return B.torch; return null; }
// ---------- frame ----------
export const view = { cam: { x: 0, y: 0 }, zoom: 3, hover: null, ghost: null, sel: 0, hourOverride: null, seasonOverride: null, weatherOverride: null };
let wkNow = "clear", flash = 0, auroraK = 0; let cv, ctx, Vw = 300, Vh = 200, k = 1, R = 3, vx0 = 0, vy0 = 0, T = 0, hits = [], parts = [], floats = [], says = new Map();
export function init(canvas) { cv = canvas; ctx = cv.getContext("2d"); }
export function resize() {
  const r = cv.getBoundingClientRect(); const Z = view.zoom, u = (view.ui || 1) / (r.width / (cv.clientWidth || r.width) || 1); const low = Z >= 1 ? 1 : view.gfx >= 2 ? (Z < .5 ? 3 : 2) : view.gfx === 1 ? 2 : (Z < .5 ? 2 : 1); R = (Z >= 1 ? Z : low) / u; k = Z >= 1 ? 1 : Z / low; // low: simple graphics draw the far view on a coarser canvas; u: interface scale (CSS px are u screen px)
  Vw = Math.max(60, Math.floor(r.width / R)); Vh = Math.max(60, Math.floor(r.height / R)); cv.width = Vw; cv.height = Vh;
}
const STOPS = [[0, [56, 70, 128]], [5.2, [70, 84, 140]], [6.4, [255, 176, 140]], [8, [255, 238, 220]], [10, [255, 255, 255]], [15, [255, 252, 240]], [17.2, [255, 222, 170]], [18.4, [255, 160, 120]], [19.6, [100, 96, 150]], [21, [58, 72, 128]], [24, [56, 70, 128]]];
function tint(h) { for (let i = 0; i < STOPS.length - 1; i++) { const a = STOPS[i], b = STOPS[i + 1]; if (h >= a[0] && h <= b[0]) { const t = (h - a[0]) / (b[0] - a[0]); return [0, 1, 2].map(q => a[1][q] + (b[1][q] - a[1][q]) * t); } } return [255, 255, 255]; }
export const wonderArt = k => (wonderSprites(season) || {})[k];
// the wonders on the map: twice as big in new worlds (gv >= 3); the Album keeps using the normal art
const wsp = () => ((W && W.S && W.S.gv) || 0) >= 3 ? wonderSpritesBig(season) : wonderSprites(season);
export function nightOf(h) { const t = tint(h); return M.clamp((1 - (t[0] + t[1] + t[2]) / 765) / .45, 0, 1); }
const rain = Array.from({ length: 160 }, () => ({ x: Math.random(), y: Math.random(), s: .7 + Math.random() * .6 }));
function px(c, x, y, w, h, col, a) { c.fillStyle = col; if (a !== undefined) c.globalAlpha = a; c.fillRect(x, y, w, h); if (a !== undefined) c.globalAlpha = 1; }
export function screenOf(x, y) { const q = k * cv.clientWidth / Vw; return [(sx(x, y) - vx0) * q, (gyH(x, y) - vy0) * q]; }
export function frame(now, rdt) {
  T = now / 1000; if (!W) return; wkNow = view.weatherOverride || W.S.weather.kind;
  const S = W.S, clk = M.clockOf(S), hour = view.hourOverride ?? clk.hour, sea = view.seasonOverride || M.seasonOf(clk.month);
  if (sea !== season || !SP) setSeason(sea);
  consume(); W.events.length = 0;
  const Z = view.zoom, over = Z < 1, gfx = view.gfx || 0, OF = Z < .5 || gfx >= 2 ? 4 : 2;
  vx0 = Math.round(view.cam.x - Vw / k / 2); vy0 = Math.round(view.cam.y - Vh / k / 2);
  const VWa = Vw / k, VHa = Vh / k;
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.imageSmoothingEnabled = false;
  const pat = fogPattern(ctx); pat.setTransform(new DOMMatrix([k, 0, 0, k, -vx0 * k % (FP * k), -vy0 * k % (FP * k)]));
  ctx.fillStyle = over ? "rgb(31,39,42)" : pat; ctx.fillRect(0, 0, Vw, Vh);
  ctx.setTransform(k, 0, 0, k, 0, 0); ctx.imageSmoothingEnabled = k < 1; ctx.imageSmoothingQuality = over ? "low" : "high";
  // visible tile range
  const inv = (gx, gy) => { const a = gx / 8, b = gy / 4; return [(a + b) / 2, (b - a) / 2]; };
  const cs = [inv(vx0, vy0), inv(vx0 + VWa, vy0), inv(vx0, vy0 + VHa), inv(vx0 + VWa, vy0 + VHa + 60)];
  const tx0 = Math.min(...cs.map(c => c[0])) - 2, tx1 = Math.max(...cs.map(c => c[0])) + 2, ty0 = Math.min(...cs.map(c => c[1])) - 2, ty1 = Math.max(...cs.map(c => c[1])) + 2;
  const vis = [], tb = performance.now(), budget = (view.warm && tb < view.warm) ? 40 : over ? 8 : 10, want = [];
  for (let cy = Math.floor(ty0 / C); cy <= Math.floor(ty1 / C); cy++) for (let cx = Math.floor(tx0 / C); cx <= Math.floor(tx1 / C); cx++) {
    const ch = W.chunks.get(M.ckey(cx, cy)); if (!ch) continue;
    if (ch.hm === undefined) { // new land: its heights are worked out in small steps, the middle of the screen first
      const X = (cx - cy - 1) * C * 8, Y = (cx + cy) * C * 4; if (X - vx0 > VWa || X + CW < vx0 || Y - 140 - vy0 > VHa || Y + CH < vy0) continue;
      want.push([Math.hypot(X + CW / 2 - view.cam.x, Y + CH / 2 - view.cam.y), ch]); continue;
    }
    const [X0, Y0] = chunkOrigin(ch); if (X0 - vx0 > VWa || Y0 - vy0 > VHa + 40 || X0 + CW - vx0 < 0 || Y0 + CH + ch.hm - vy0 < -OVM * 4) continue; vis.push(ch);
  }
  want.sort((a, b) => a[0] - b[0]);
  for (const [, ch] of want) { let ok = true; for (let j = 0; j <= 1 && ok; j++) for (let i = 0; i <= 1 && ok; i++) ok = warmHeights(ch.cx + i, ch.cy + j, tb + budget); if (!ok) break; chunkMargin(ch); }
  // bake on a time budget so zooming out never freezes the frame
  vis.sort((a, b) => Math.hypot(chunkOrigin(a)[0] + CW / 2 - view.cam.x, chunkOrigin(a)[1] + CH / 2 - view.cam.y) - Math.hypot(chunkOrigin(b)[0] + CW / 2 - view.cam.x, chunkOrigin(b)[1] + CH / 2 - view.cam.y));
  for (const ch of vis) { ch.allFog = mistOf(ch).far; if (ch.lqOld && !ch.gc && T - (ch.lqAt || 0) > 2) { ch.lqOld = 0; ch.lqAt = T; ch.lqSeason = null; } }
  { const till = tb + (view.fast ? 4 : 6); for (const ch of vis) { flushDirty(ch, till); if (performance.now() > till) break; } }
  for (const ch of vis) { if (performance.now() - tb > budget) break; if (ch.bakedSeason !== season && ch.lqSeason !== season && !ch.allFog) quickSome(ch, tb + budget); }
  if (Z >= .5) for (const ch of vis) { if (performance.now() - tb > budget) break; if (ch.bakedSeason !== season && !ch.allFog) bakeSome(ch, tb + budget); }
  for (const ch of vis) ch.seen = T; if (T - swept > 3) { swept = T; forgetFar(vis.length); }
  hits = [];
  if (over) {
    const key = "ov" + OF + (gfx >= 2 ? "s" : "");
    for (const ch of vis) { if (performance.now() - tb > budget + 4) break; if (!(ch.gc && ch.bakedSeason === season) && !(ch.lq && ch.lqSeason === season)) continue; const o = ch[key]; if (!o || (ch[key + "G"] !== (ch.ovG || 0) && performance.now() - (ch[key + "At"] || 0) > 1500)) buildOverview(ch, OF); }
    vis.sort((a, b) => (a.cx + a.cy) - (b.cx + b.cy));
    const m = OVM * 4;
    for (let pass = 0; pass < 2; pass++) for (const ch of vis) { // first a little larger, so that no thin line shows between neighbours
      const g = pass ? 0 : 5;
      if (ch.allFog) continue; const [X0, Y0] = chunkOrigin(ch), o = ch[key] || ch["ov" + (OF === 4 ? 2 : 4) + (gfx >= 2 ? "s" : "")];
      if (o) { const f = o === ch.ov2 || o === ch.ov2s ? 2 : 4; ctx.drawImage(o, X0 - vx0 - g, Y0 - vy0 - m - g / 2, CW + 2 * g, o.height * f + g); }
      else if (ch.lq) { ctx.drawImage(ch.lq, X0 - vx0 - g, Y0 - vy0 - g / 2, CW + 2 * g, ch.lq.height * 4 + g); }
    }
    if (!view.noMist) drawMist(VWa, VHa, hour);
    const ps = Z < .5 ? [4, 6] : [3, 5];
    for (const p of S.people) if (!p.asleep && !p.inside) { const x = Math.round(sx(p.x, p.y) - vx0 - ps[0] / 2), y = Math.round(gyH(p.x, p.y) - vy0 - ps[1]); ctx.fillStyle = "#3a2a1c"; ctx.fillRect(x - 1, y - 1, ps[0] + 2, ps[1] + 2); ctx.fillStyle = p.pioneer || p.state === "pioneer" ? "#ffd27a" : "#f4e6c0"; ctx.fillRect(x, y, ps[0], ps[1]); }
  } else {
    for (const ch of vis) { if (ch.allFog) continue; const [X0, Y0] = chunkOrigin(ch); if (ch.gc && (ch.bakedSeason === season || !ch.lq)) ctx.drawImage(ch.gc, X0 - vx0, Y0 - vy0); else if (ch.lq) { const sm = ctx.imageSmoothingEnabled; ctx.imageSmoothingEnabled = false; ctx.drawImage(ch.lq, X0 - vx0, Y0 - vy0, CW, ch.lq.height * 4); ctx.imageSmoothingEnabled = sm; } }
    if (k >= 1) { ctx.fillStyle = rgb(PAL[season].water[2]); const ph = Math.floor(T * 2); for (const ch of vis) { const wp = ch.waterPx; if (!wp || !wp.length) continue; const [X0, Y0] = chunkOrigin(ch), n = wp.length / 2; for (let i = 0; i < Math.min(12, n / 30); i++) { const q = ((ph * 7919 + i * 104729 + ch.cx * 31) % n) * 2; ctx.fillRect(X0 + wp[q] - vx0, Y0 + wp[q + 1] - vy0, 2, 1); } } }
    drawMistTrees(vis, VWa, VHa);
    drawShadows(hour, VWa, VHa);
    drawEntities(vis, hour, VWa, VHa);
    if (!gfx && !view.fast) drawSmoke(hour);
    if (!view.noMist) drawMist(VWa, VHa, hour);
    drawGhost();
    for (const p of parts) { const q = p.a / p.l; ctx.globalAlpha = (1 - q) * .7; ctx.fillStyle = "#d6d6d0"; const s = q < .4 ? 2 : 1; ctx.fillRect(Math.round(p.x - vx0), Math.round(p.y - vy0), s, s); } ctx.globalAlpha = 1;
  }

  drawCloudShade(hour, VWa, VHa);
  // particles update
  for (const p of parts) { p.a += rdt; p.y -= rdt * 7; p.x += rdt * (p.vx + 2); } parts = parts.filter(p => p.a < p.l);
  // light
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  const wk = view.weatherOverride || S.weather.kind;
  let tn = tint(hour); if (wk !== "clear") tn = tn.map(v => v * (wk === "cloudy" || wk === "fog" ? .9 : .84));
  if (tn[0] + tn[1] + tn[2] < 758) { ctx.globalCompositeOperation = "multiply"; ctx.fillStyle = rgb(tn); ctx.fillRect(0, 0, Vw, Vh); ctx.globalCompositeOperation = "source-over"; } // at bright noon there is nothing to tint
  const n = nightOf(hour); if (n > .2 && Z >= .5 && gfx < 2) drawGlow(n, hour);
  if (wk === "fog") { ctx.fillStyle = "rgba(200,206,210,.18)"; ctx.fillRect(0, 0, Vw, Vh); }
  { // polar lights over the frozen lands (only on clear or cloudy nights while the view is over the tundra)
    const wx = (view.cam.x / 8 + view.cam.y / 4) / 2, wy = (view.cam.y / 4 - view.cam.x / 8) / 2, dark = nightOf(hour), over = M.tundraV(wx, wy) > 0 || M.tundraV(wx + 20, wy + 20) > 0 || M.tundraV(wx - 20, wy - 20) > 0;
    auroraK += ((over && dark > .55 && wk !== "rain" && wk !== "fog" ? 1 : 0) - auroraK) * Math.min(1, rdt * .6); if (auroraK > .02 && gfx < 2) drawAurora(auroraK * dark);
    if (wk === "rain") { if (Math.random() < rdt * .035) { flash = 1; if (view.sfx) view.sfx("thunder"); } } flash = Math.max(0, flash - rdt * 2.6); if (flash > .02) { ctx.fillStyle = "rgba(226,232,255," + (flash * .28).toFixed(3) + ")"; ctx.fillRect(0, 0, Vw, Vh); }
  }
  drawWeather(wk, rdt);
  if (Z >= 2 && !over && !view.fast) drawTexts(rdt); else if (view.fast) floats.length = 0;
}
// ---------- building shadows, chimney smoke, cloud shadows ----------
function drawShadows(hour, VWa, VHa) {
  const n = nightOf(hour), a = (wkNow === "clear" ? .3 : .17) * (1 - n * .75); if (a < .03) return; ctx.globalAlpha = a;
  for (const b of W.S.b) {
    const s = SP.sh[b.type === "camp" || b.type === "outpost" ? "tent" : b.type]; if (!s || (!b.done && b.prog < .5 && !b.upTo)) continue;
    const tent = b.type === "camp" || b.type === "outpost", ox = tent ? .2 : b.type === "well" ? -.2 : 0, oy = tent ? -.3 : b.type === "well" ? -.2 : 0;
    const x = sx(b.x + ox, b.y + oy) - s.ax - vx0, y0 = sy(b.x + ox, b.y + oy) - vy0 - s.ay; if (x > VWa || x + s.w < 0 || y0 - 60 > VHa || y0 + s.h < 0) continue;
    ctx.drawImage(s.canvas, Math.round(x), Math.round(y0 - bH(b)));
    if (b.type === "chapel") { const t = SP.sh.belltower; ctx.drawImage(t.canvas, Math.round(sx(b.x + b.a - 1.4, b.y + 1) - t.ax - vx0), Math.round(sy(b.x + b.a - 1.4, b.y + 1) - bH(b) - t.ay - vy0)); }
  }
  ctx.globalAlpha = 1;
}
const COOKS = { bakery: 1, brewery: 1 };
function drawSmoke(hour) {
  const S = W.S, cold = M.coldNow(S) || season === "winter", up = hour >= 5 && hour < 23.5, meal = (hour >= 5.5 && hour < 8) || (hour >= 11.5 && hour < 13) || (hour >= 17.5 && hour < 21), wind = wkNow === "rain" ? 1.6 : 1;
  for (const b of S.b) {
    if (!b.done || b.upTo) continue; const T0 = M.TYPES[b.type], s = SP.bld[b.type]; if (!s || !s.chim) continue;
    const home = !!T0.beds; if (!(home ? (cold || meal) && up : COOKS[b.type] ? !b.idle && hour >= 5.5 && hour < 21.5 : b.type === "tavern" && hour >= 16)) continue;
    const x = sx(b.x, b.y) - s.ax + s.chim[0] - vx0, y = sy(b.x, b.y) - bH(b) - s.ay + s.chim[1] - vy0; if (x < -30 || y < -10 || x > Vw / k + 30 || y > Vh / k + 40) continue;
    const thick = cold || COOKS[b.type] ? 1 : .6, N = 8;
    for (let i = 0; i < N; i++) {
      const u = (T * .13 + i / N + b.id * .371) % 1, r = u < .15 ? 2 : u < .4 ? 3 : u < .7 ? 4 : 5, px0 = x + (u * u * 13 + Math.sin(T * .8 + b.id + u * 5) * 1.6 * u) * wind, py0 = y - u * 24;
      ctx.globalAlpha = Math.min(1, (1 - u) * 1.25) * .8 * thick; ctx.fillStyle = season === "winter" ? (i & 1 ? "#8f98a8" : "#a3acba") : (i & 1 ? "#e6e4dc" : "#cfcdc4");
      ctx.fillRect(Math.round(px0 - r / 2), Math.round(py0 - r / 2), r, r); if (r > 2) ctx.fillRect(Math.round(px0 - r / 2) - 1, Math.round(py0 - r / 2) + 1, r + 2, r - 2);
    }
  }
  ctx.globalAlpha = 1;
}
// big soft shadows of clouds slide over the land by day: one small picture that the browser moves over the map (it costs the canvas nothing)
let cloudC = null, cloudZ = "";
function drawCloudShade(hour, VWa, VHa) {
  const el = view.cloudEl; if (!el) return; const day = 1 - nightOf(hour); if ((view.gfx || 0) > 0 || view.fast || day < .5 || wkNow === "fog" || wkNow === "rain" || wkNow === "snow") { el.hidden = true; return; }
  if (!cloudC) { // a repeating 512 x 256 patch, drawn once at an eighth of the size
    const w = 64, h = 32, big = document.createElement("canvas"); big.width = w; big.height = h; const x = big.getContext("2d"), im = x.createImageData(w, h);
    const per = (u, v, s) => { const n = w / s, m = h / s, i = Math.floor(u / s), j = Math.floor(v / s), f = u / s - i, g = v / s - j, a = f * f * (3 - 2 * f), b = g * g * (3 - 2 * g), H = (p, q) => M.ih(p % n + 311, q % m + 77), A = H(i, j), B = H(i + 1, j), c = H(i, j + 1), D = H(i + 1, j + 1); return A + (B - A) * a + (c - A) * b + (A - B - c + D) * a * b; };
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const n = per(i, j, 16) * .65 + per(i, j, 8) * .25 + per(i, j, 4) * .1, a = M.clamp((n - .56) * 5, 0, 1), o = (j * w + i) * 4; im.data[o] = 16; im.data[o + 1] = 26; im.data[o + 2] = 52; im.data[o + 3] = a * 255; }
    x.putImageData(im, 0, 0); cloudC = big;
  }
  const S0 = 12, w = 64 * S0, h = 32 * S0, q = k * cv.clientWidth / Vw, ox = (((T * 5 - vx0) % w + w) % w - w) * q, oy = (((T * 1.6 - vy0) % h + h) % h - h) * q, st = el.firstElementChild.style;
  if (cloudZ !== q + ":" + VWa) { cloudZ = q + ":" + VWa; st.width = Math.ceil((VWa + 2 * w) * q) + "px"; st.height = Math.ceil((VHa + 2 * h) * q) + "px"; st.backgroundSize = w * q + "px " + h * q + "px"; st.backgroundImage = "url(" + cloudC.toDataURL() + ")"; }
  st.transform = "translate3d(" + ox.toFixed(1) + "px," + oy.toFixed(1) + "px,0)"; el.style.opacity = ((wkNow === "cloudy" ? .2 : .13) * day * (season === "winter" ? .8 : 1)).toFixed(3); el.hidden = false;
}
// ---------- December: a Christmas tree on the village square ----------
const XCOL = ["#ffd24a", "#ff5a48", "#6cc4ff", "#8ee06a"];
export const xmasNow = (now = new Date()) => { const m = now.getMonth(), d = now.getDate(); return m === 11 || (m === 0 && d <= 6); };
function xmasSpot(b) { if (b._xs && M.occAt(W, b._xs[0], b._xs[1])) delete b._xs; if (b._xs === undefined) { b._xs = 0; for (const [x, y] of [[4.4, -1.9], [2.6, -2.2], [-2.2, -1.6], [-3.4, 1.6], [6.4, 1.2], [-2.6, 5.2], [5.2, 4.6], [3.4, 6], [7, -2], [-4.5, -3]]) if (!M.wet(b.x + x, b.y + y) && !M.isRoad(b.x + x, b.y + y) && [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]].every(([i, j]) => !M.occAt(W, b.x + x + i, b.y + y + j))) { b._xs = [b.x + x, b.y + y]; break; } Object.defineProperty(b, "_xs", { value: b._xs, enumerable: false, configurable: true }); } return b._xs; }
function drawXmas(X, Y, s, hour) {
  ctx.drawImage(s.canvas, X, Y); const f = Math.floor(T * 1.6);
  s.lights.forEach(([x, y], i) => { const on = (i * 7 + f) % 5 !== 0; ctx.fillStyle = on ? XCOL[i % 4] : "#6a5a3a"; ctx.fillRect(X + x, Y + y, 1, 1); });
  const [a, b] = s.star; ctx.fillStyle = "#ffe27a"; ctx.fillRect(X + a - 1, Y + b, 3, 1); ctx.fillRect(X + a, Y + b - 1, 1, 3); ctx.fillStyle = "#fff8d0"; ctx.fillRect(X + a, Y + b, 1, 1);
  for (const [dx, c, r] of [[-7, "#c8403a", "#ffe27a"], [-3, "#3a78b8", "#f4f4f4"], [6, "#4a9a50", "#ffd24a"]]) { px(ctx, X + s.ax + dx, Y + s.h - 5, 4, 3, c); px(ctx, X + s.ax + dx + 1, Y + s.h - 5, 1, 3, r); }
}
function drawAurora(a) {
  const prev = ctx.globalCompositeOperation; ctx.globalCompositeOperation = "lighter"; const H = Vh * .5, step = Math.max(2, Math.round(Vw / 160));
  for (let x = 0; x < Vw; x += step) {
    const u = x / Vw, w1 = Math.sin(u * 7 + T * .35) * .5 + .5, w2 = Math.sin(u * 13 - T * .5 + 1.7) * .5 + .5, top = Vh * (.04 + .08 * Math.sin(u * 3 + T * .2)), len = H * (.5 + .5 * w1);
    const g = ctx.createLinearGradient(0, top, 0, top + len); const hue = u + Math.sin(T * .1) * .15;
    g.addColorStop(0, "rgba(120,60,200,0)"); g.addColorStop(.25, "rgba(" + Math.round(70 + 90 * hue) + ",255,170," + (.5 * a * (.4 + .6 * w2)).toFixed(3) + ")"); g.addColorStop(.7, "rgba(40,200,150," + (.3 * a * (.4 + .6 * w1)).toFixed(3) + ")"); g.addColorStop(1, "rgba(30,120,160,0)");
    ctx.fillStyle = g; ctx.fillRect(x, top, step, len);
  }
  ctx.globalCompositeOperation = prev;
}
function spr(list, s, wx, wy, depth, info, VWa, VHa, zz) {
  if (!s) return; const x = sx(wx, wy) - s.ax - vx0, y = sy(wx, wy) - (zz ?? hR(wx, wy)) - s.ay - vy0;
  if (x > VWa || y > VHa || x + s.w < 0 || y + s.h < 0) return;
  list.push({ depth, s, x, y, box: info ? [x, y, x + s.w, y + s.h, info] : null });
}
const blit = (s, x, y) => { if (s.at) ctx.drawImage(s.at, s.u, s.v, s.w, s.h, x, y, s.w, s.h); else ctx.drawImage(s.canvas, x, y); };
const TREEN = { oak: "Oak", birch: "Birch", dwarf: "Dwarf pine", willow: "Bog willow", maple: "Maple", larch: "Golden larch", fspruce: "Frost spruce" };
// Trees, rocks, bushes and reeds stand still, so their sorted list is kept and only made again twice a second, or when the view has moved
// past the margin around it. In every picture it is merged with the people, animals and houses.
const cutSprite = (a, n) => ({ at: a.at || a.canvas, u: a.u || 0, v: a.v || 0, w: a.w, h: a.h - n, ax: a.ax, ay: a.ay });
let still = null; const SM = 64;
function stillThings(vis, VWa, VHa) {
  const q = still; if (q && q.W === W && q.season === season && q.VWa === VWa && q.VHa === VHa && T - q.t < .5 && T >= q.t && Math.abs(vx0 - SM - q.ox) < SM && Math.abs(vy0 - SM - q.oy) < SM) return q;
  const kx = vx0, ky = vy0, kw = VWa, kh = VHa, S = W.S, ents = [], P = PAL[season]; vx0 -= SM; vy0 -= SM; VWa += SM * 2; VHa += SM * 2;
  for (const ch of vis) {
    for (const t of ch.trees) {
      if (t.gone) continue; if (t._x === undefined) { t._x = sx(t.x, t.y); t._y = gyH(t.x, t.y); }
      const x0 = t._x - vx0, y0 = t._y - vy0; if (x0 < -24 || x0 > VWa + 24 || y0 < -8 || y0 > VHa + 50) continue; if (!t._v) { if (M.hidden(W, t.x, t.y)) continue; t._v = 1; }
      if (t.felled) {
        if (t.sapling) { const g = M.clamp(1 - (t.regrow || 0) / 1200, 0, .999), s2 = SP.bld.sapling[(t.t === "oak" || t.t === "birch" ? 2 : 0) + (g > .5 ? 1 : 0)]; spr(ents, s2, t.x, t.y, t.x + t.y, { t: "Young tree", d: "A young tree. Growing." }, VWa, VHa); continue; }
        if (!t.cleared || !M.occAt(W, t.x, t.y)) spr(ents, SP.stump, t.x, t.y, t.x + t.y, t.cleared ? null : { t: "Stump", d: t.cleared ? "Cleared." : "Sprouts again in time, or rots away." }, VWa, VHa); continue; }
      const a = treeSprite(t), x = x0 - a.ax, y = y0 - a.ay;
      if (t._oc === undefined) t._oc = Math.round(M.rockShade(t.x, t.y)); if (t._oc > 2) { if (a.h - 6 > t._oc) ents.push({ depth: t.x + t.y, s: cutSprite(a, t._oc), x, y, box: null, tree: t, bx: x0, by: y0 }); continue; } // only the crown looks over the rock
      ents.push({ depth: t.x + t.y, s: a, x, y, box: null, tree: t, bx: x0, by: y0 });
    }
    for (const b of ch.bushes) { if (b.gone || M.hidden(W, b.x, b.y)) continue; if (b.mush) { const has = b.berries > 0 && !P.snow; spr(ents, (has ? SP.mush : SP.mushBare)[Math.floor(b.v * 3) % 3], b.x, b.y, b.x + b.y, { t: "Mushrooms", d: has ? "Boletes and chanterelles. Mind the red one." : "Picked clean. More will grow." }, VWa, VHa); continue; } if (b.bog) { const has = b.berries > 0 && !P.snow; spr(ents, (has ? SP.reed : SP.reedBare)[Math.floor(b.v * 3) % 3], b.x, b.y, b.x + b.y, { t: "Bog reeds", d: has ? "Cranberries hide among the reeds." : "No berries right now." }, VWa, VHa); continue; } const has = b.berries > 0 && P.berry; spr(ents, (has ? SP.bush : SP.bushBare)[Math.floor(b.v * 3) % 3], b.x, b.y, b.x + b.y, { t: "Berry bush", d: has ? "Ripe berries to pick." : "No berries right now." }, VWa, VHa); }
    for (const sh of ch.shore) { if (M.hidden(W, sh.x, sh.y) || M.ih(Math.floor(sh.x * 7) + 3, Math.floor(sh.y * 5) + 1) > .5 || M.occAt(W, sh.x, sh.y) || M.isRoad(sh.x, sh.y)) continue; const rx = sh.x + (M.ih(Math.floor(sh.x * 3), Math.floor(sh.y * 11)) - .5) * .5, ry = sh.y + (M.ih(Math.floor(sh.x * 13), Math.floor(sh.y * 3)) - .5) * .5; if (M.isWater(rx, ry) || M.lakeV(rx, ry) > .66) continue; spr(ents, SP.reedBare[Math.floor(M.ih(Math.floor(sh.x * 5), Math.floor(sh.y * 7)) * 3) % 3], rx, ry, rx + ry, { t: "Reeds", d: "Reeds and cattails along the water." }, VWa, VHa); }
    for (const r of ch.rocks) { if (r.stone <= 0 || M.hidden(W, r.x, r.y)) continue; spr(ents, (r.big ? SP.bigRock : SP.rock)[Math.floor(r.v * 3) % 3], r.x, r.y, r.x + r.y, { t: r.big ? "Stone outcrop" : "Rock", d: r.stone + " loads of stone left." }, VWa, VHa); }
  }
  ents.sort((a, b) => a.depth - b.depth);
  still = { W, season, VWa: kw, VHa: kh, t: T, ox: vx0, oy: vy0, list: ents }; vx0 = kx; vy0 = ky; return still;
}
function drawEntities(vis, hour, VWa, VHa) {
  const S = W.S, ents = [], P = PAL[season], hv = view.hover;
  let R0 = S.res; const tier = v => v >= 300 ? 2 : v >= 60 ? 1 : 0;
  for (const b of S.b) {
    { const cx = sx(b.x + b.a / 2, b.y + b.b / 2) - vx0, cy = sy(b.x + b.a / 2, b.y + b.b / 2) - bH(b) - vy0; if (cx < -110 || cx > VWa + 110 || cy < -70 || cy > VHa + 110) continue; } // far off the screen: skip it before any work
    R0 = M.townRes(S, b.town);
    const T = M.TYPES[b.type], stg = T.stages ? ((b.stage || 0) + Math.min(1, b.prog || 0)) / T.stages.length : null;
    const info = { t: T.name + (b.done ? "" : " (being built)"), d: b.done ? T.d : (T.stages ? "Stage " + ((b.stage || 0) + 1) + " of " + T.stages.length + ", " + Math.round(stg * 100) + "% in all." + (Object.entries(b.need || {}).filter(([k, v]) => v > 0).length ? " Still needed: " + Object.entries(b.need).filter(([k, v]) => v > 0).map(([k, v]) => v + " " + (k === "coin" ? "coins" : M.GOOD_NAME[k].toLowerCase())).join(", ") + "." : "") : "Building site: " + Math.round(b.prog * 100) + "% done." + (b.by === "mayor" ? " Ordered by the Mayor." : " The villagers' own idea.")), b: b.id };
    if (b.done && (b.wear || 0) >= .6) info.d += (b.wear >= .85 ? " Badly worn: it needs mending." : " Getting worn; the builders will mend it.");
    if (b.done && T.craft && T.craft !== "trade") { const rc = M.RECIPES[T.craft], ins = Object.keys(rc.in).map(k => ((b.in && b.in[k]) || 0) + "/" + rc.in[k] + " " + M.GOOD_NAME[k].toLowerCase()).join(", "), out = b.out && Object.entries(b.out).filter(([k, v]) => v > 0).map(([k, v]) => v + " " + M.GOOD_NAME[k].toLowerCase()).join(", "); info.d += " Makes " + Object.entries(rc.out).map(([k, v]) => v + " " + M.GOOD_NAME[k].toLowerCase()).join(", ") + " from " + Object.entries(rc.in).map(([k, v]) => v + " " + M.GOOD_NAME[k].toLowerCase()).join(" and ") + ". In the workshop: " + ins + (out ? "; ready: " + out : "") + (b.idle ? ". Resting: the shelves are full." : "."); }
    if (b.done && b.type === "market") { const q = Object.entries(b.sellQ || {}).filter(([k, v]) => v > 0), o = Object.entries(b.out || {}).filter(([k, v]) => v > 0); info.d += (q.length ? " For sale: " + q.map(([k, v]) => v + " " + M.GOOD_NAME[k].toLowerCase()).join(", ") + "." : "") + (o.length ? " Bought, waiting to be carried in: " + o.map(([k, v]) => v + " " + M.GOOD_NAME[k].toLowerCase()).join(", ") + "." : ""); }
    if (b.type === "field") {
      if (b.done) { info.d = ["Plowed, waiting to be sown.", "Sown. Small sprouts.", "Growing.", "Ripe! Ready to harvest."][b.stage] + " Crop: " + M.CROPS[b.crop].name + (b.auto ? " (villagers' choice)." : " (Mayor's choice)."); if (b.stage >= 1) spr(ents, SP.bld.scarecrow, b.x + .7, b.y + .7, b.x + b.y + 1.4, null, VWa, VHa); }
      const [x0, y0] = [sx(b.x + b.a / 2, b.y + b.b / 2) - vx0, gyH(b.x + b.a / 2, b.y + b.b / 2) - vy0]; hitsPush([x0 - 24, y0 - 10, x0 + 24, y0 + 10, info]); continue;
    }
    if (b.type === "camp" || b.type === "outpost") {
      spr(ents, SP.bld.tent, b.x + .2, b.y - .3, b.x + b.y + 2.6, info, VWa, VHa);
      const f = { x: b.x + 1.6, y: b.y + 2.3 }, fx = Math.round(sx(f.x, f.y) - vx0), fy = Math.round(gyH(f.x, f.y) - vy0);
      ents.push({ depth: f.x + f.y, draw: () => drawFire(fx, fy, hour), box: [fx - 7, fy - 10, fx + 7, fy + 4, { t: "Firepit", d: "The heart of the village. People gather here at night." }] });
      if (Math.random() < .08) parts.push({ x: sx(f.x, f.y), y: gyH(f.x, f.y) - 6, a: 0, l: 3 + Math.random() * 2, vx: (Math.random() - .3) * 3 });
      if (xmasNow() && !view.noXmas) { const q = xmasSpot(b), xs = SP.xmas; if (q) { const X = Math.round(sx(q[0], q[1]) - xs.ax - vx0), Y = Math.round(gyH(q[0], q[1]) - xs.ay - vy0); ents.push({ depth: q[0] + q[1], draw: () => drawXmas(X, Y, xs, hour), box: [X, Y, X + xs.w, Y + xs.h, { t: "Christmas tree", d: "The villagers dressed it with lights and straw stars. It stays until Three Kings." }] }); } }
      if (b.type === "outpost") continue;
      const st = { x: b.x - .7, y: b.y + 2.4 }, inf = { t: "Stockpile", d: "Wood " + R0.wood + " · Stone " + R0.stone + " · Food " + R0.food };
      if (R0.wood > 0) spr(ents, SP.wood[tier(R0.wood)], st.x, st.y, st.x + st.y, inf, VWa, VHa);
      if (R0.stone > 0) spr(ents, SP.stone[tier(R0.stone)], st.x + 1.2, st.y + .9, st.x + st.y + 2.1, inf, VWa, VHa);
      if (R0.food > 0) spr(ents, SP.food[tier(R0.food)], st.x - .5, st.y - 1.1, st.x + st.y - 1.6, inf, VWa, VHa);
      continue;
    }
    if (b.type === "tunnel") { drawTunnel(ents, b, info, hour); continue; }
    if (b.type === "bridge" || b.type === "fill") { if (!b.done) { const ws = { x: b.x + b.a / 2, y: b.y + b.b / 2 }, X = Math.round(sx(ws.x, ws.y) - vx0), Y = Math.round(gyH(ws.x, ws.y) - vy0); ents.push({ depth: ws.x + ws.y, draw: () => siteMarks(b), box: [X - 16, Y - 10, X + 16, Y + 6, info] }); } else { const X = Math.round(sx(b.x + b.a / 2, b.y + b.b / 2) - vx0), Y = Math.round(gyH(b.x + b.a / 2, b.y + b.b / 2) - vy0); hitsPush([X - 10, Y - 6, X + 10, Y + 4, info]); } continue; }
    if (b.type === "fold") drawFold(ents, b, info);
    const s = bSprite(b); if (!s) continue;
    const ox = b.type === "well" ? -.2 : 0, fo = b.type === "fold" ? .15 : 0, X = sx(b.x + ox + fo, b.y + ox + fo) - s.ax - vx0, Y = sy(b.x + ox + fo, b.y + ox + fo) - bH(b) - s.ay - vy0;
    if (X > VWa || Y > VHa || X + s.w < 0 || Y + s.h < 0) continue;
    const depth = b.type === "fold" ? b.x + b.y + 3.2 : b.x + b.a + b.y + b.b - .5;
    if (b.upTo) { info.t = M.TYPES[b.upTo].name + " (rebuilding)"; info.d = "The villagers are turning this " + M.TYPES[b.type].name + " into a " + M.TYPES[b.upTo].name + ": " + Math.round(b.prog * 100) + "%."; ents.push({ depth: depth + 1, draw: () => { ctx.drawImage(s.canvas, X, Y); scaffold(b); }, box: [X, Y, X + s.w, Y + s.h, info] }); continue; }
    if (b.done) {
      if (b.type === "cathedral") for (const oy of [.1, 2.2]) spr(ents, SP.bld.cattower, b.x + b.a - 1.5, b.y + oy, b.x + b.a + b.y + b.b - .4 + oy * .01, info, VWa, VHa, bH(b));
      if (b.type === "chapel") { const t = SP.bld.belltower, tx = b.x + b.a - 1.4, ty = b.y + 1, z = bH(b); spr(ents, t, tx, ty, b.x + b.a + b.y + b.b - .4, info, VWa, VHa, z); }
      if (b.type === "tavern") spr(ents, SP.bld.sign, b.x + b.a + .2, b.y + b.b - .2, b.x + b.a + b.y + b.b + .1, info, VWa, VHa, bH(b));
      if (b.type === "mill") { const z = bH(b), hx = sx(b.x, b.y) - s.ax + s.hub[0] - vx0, hy = sy(b.x, b.y) - z - s.ay + s.hub[1] - vy0, fast = (b.grind || 0) > W.S.tick; ents.push({ depth: depth + .05, draw: () => drawSails(hx, hy, fast) }); }
      if (b.type === "apiary" && season !== "winter") { const cx = sx(b.x + 1, b.y + .5) - vx0, cy = gyH(b.x + 1, b.y + .5) - vy0 - 8; ents.push({ depth: depth + .1, draw: () => bees(cx, cy) }); }
      const worn = (b.wear || 0) >= .6 ? b.wear : 0;
      ents.push({ depth, draw: () => { ctx.drawImage(s.canvas, X, Y); if (worn) wornMarks(X, Y, s, b, worn); }, box: [X, Y, X + s.w, Y + s.h, info] });
      if (b.type === "torch") ents.push({ depth: depth + .01, draw: () => flame(X + s.flame[0], Y + s.flame[1], hour) });
    } else {
      const p = Math.max(.12, stg != null ? stg : b.prog), cut = Math.floor(s.h * (1 - p));
      ents.push({ depth, draw: () => { ctx.drawImage(s.canvas, 0, cut, s.w, s.h - cut, X, Y + cut, s.w, s.h - cut); scaffold(b); }, box: [X, Y, X + s.w, Y + s.h, info] });
    }
    const prop = { wcut: [SP.wood[1], 2.5, .7], forage: [SP.food[1], 2.4, 1.2], fisher: [SP.bld.rack, 2.6, .9], quarry: [SP.stone[2], 2.5, .9], store: [SP.wood[tier(R0.wood)], 3.4, 1.4], woodshed: [SP.wood[2], 2.4, .8], sawmill: [SP.bld.planks, 3.4, 1.2], mason: [SP.bld.blocks, 3.4, 1.3], brewery: [SP.bld.barrels, 3.4, 1.2], granary: [SP.food[tier(R0.food)], 2.4, 1.1], market: [SP.bld.awning, 1.5, 1.9] }[b.type];
    if (prop && b.done) spr(ents, prop[0], b.x + prop[1], b.y + prop[2], b.x + prop[1] + b.y + prop[2], info, VWa, VHa, bH(b));
  }
  { const WS = wsp();
    for (const w of S.wonders) { const s = WS[w.k], d = M.WONDERS[w.k]; if (!s) continue; spr(ents, s, w.x, w.y, w.x + w.y, { t: d.name, d: d.d + " Found by " + w.by + "." }, VWa, VHa); }
    for (const t of S.treasures || []) { const d = M.TREASURES[t.k], s = d && d.place && WS["p_" + t.k]; if (s) spr(ents, s, t.x, t.y, t.x + t.y, { t: d.name, d: d.d + " Found by " + t.by + "." }, VWa, VHa); }
    const T = S.trek; if (T) { const lead = S.people.find(q => q.id === T.members[0]);
      if (lead && !M.hidden(W, lead.x, lead.y) && (T.rest > 0 || hour >= 21.5 || hour < 5.3)) { const f = { x: lead.x + 1.2, y: lead.y + .9 }, fx = Math.round(sx(f.x, f.y) - vx0), fy = Math.round(gyH(f.x, f.y) - vy0);
        ents.push({ depth: f.x + f.y, draw: () => drawFire(fx, fy, hour), box: [fx - 7, fy - 10, fx + 7, fy + 4, { t: "Campfire", d: "The " + T.name + " is resting here." }] }); if (Math.random() < .08) parts.push({ x: sx(f.x, f.y), y: gyH(f.x, f.y) - 6, a: 0, l: 3 + Math.random() * 2, vx: (Math.random() - .3) * 3 }); } } }
  for (const b of S.b) if (b.type === "harbor" && b.pdx !== undefined) { const cx = b.x + b.a / 2, cy = b.y + b.b / 2; if (Math.abs(sx(cx, cy) - vx0 - VWa / 2) < VWa / 2 + 90 && Math.abs(gyH(cx, cy) - vy0 - VHa / 2) < VHa / 2 + 90) ents.push({ depth: -1e5, draw: () => drawPier(b) }); }
  for (const m of S.marks || []) { const x = Math.round(sx(m.x, m.y) - vx0), y = Math.round(gyH(m.x, m.y) - vy0); if (x < -20 || x > VWa + 20 || y < -4 || y > VHa + 20) continue; ents.push({ depth: m.x + m.y, draw: () => drawMark(x, y, m, hour), box: [x - 9, y - 12, x + 9, y + 3, { t: { camp: "Explorers' camp", cairn: "Stone cairn", flag: "Way flag" }[m.k], d: "Left here by " + m.by + " on an expedition." }] }); }
  { const BS = boatSprites();
    for (const bt of S.boats) { const hb = S.b.find(q => q.id === bt.hb); if (!hb || M.hidden(W, bt.x, bt.y)) continue; const s = Math.cos(bt.hd) < 0 ? BS.l : BS.r, wx = bt.x + Math.sin(T * 1.3 + bt.id) * .0, bob = Math.round(Math.sin(T * (wkNow === "rain" ? 3 : 1.7) + bt.id) * (wkNow === "rain" ? 1.8 : .6));
      const crew = S.people.filter(q => bt.crew.includes(q.id)).map(q => q.name).join(", ");
      const x = Math.round(sx(bt.x, bt.y) - vx0 - s.ax), y = Math.round(gyH(bt.x, bt.y) - vy0 - s.ay) + bob; if (x > VWa || y > VHa || x + s.w < 0 || y + s.h < 0) continue;
      const moving = bt.st !== "dock" && bt.rest <= 0, cxs = Math.round(sx(bt.x, bt.y) - vx0), cys = Math.round(gyH(bt.x, bt.y) - vy0);
      ents.push({ depth: bt.x + bt.y + .3, draw: () => { ctx.globalAlpha = .22; ctx.fillStyle = "#e8f4f8"; ctx.fillRect(cxs - 11, cys + 1, 22, 1); if (moving) { ctx.fillRect(cxs - (Math.cos(bt.hd) < 0 ? -8 : 14), cys + 2, 6, 1); } ctx.globalAlpha = 1; ctx.drawImage(s.canvas, x, y); },
        box: [x, y, x + s.w, y + s.h, { t: "Boat", d: bt.st === "dock" ? "Moored at the pier, waiting for the next trip." : (crew ? crew + " are " : "") + (bt.rest > 0 ? "fishing and looking around." : bt.st === "back" ? "sailing home." : "sailing to unexplored waters.") }] }); } }
  // wagon + ox
  const wg = S.wagon, ws = wg.alongY ? SP.wagonM : SP.wagon;
  spr(ents, ws, wg.alongY ? wg.x - .65 : wg.x - 1.2, wg.alongY ? wg.y - 1.2 : wg.y - .65, wg.x + wg.y + .8, { t: "Wagon", d: S.phase === "choose" ? "Everything the settlers own. Waiting for the Mayor's decision." : "It carried the first settlers and all their tools." }, VWa, VHa);
  { const o = S.ox, x = Math.round(sx(o.x, o.y) - vx0), y = Math.round(gyH(o.x, o.y) - vy0), fl = S.phase === "travel" ? (wg.hx - wg.hy >= 0 ? 1 : -1) : 1, fr = S.phase === "travel" ? Math.floor(T * 5) % 2 : 0; ents.push({ depth: o.x + o.y, draw: () => drawOx(x, y, fl, fr), box: [x - 5, y - 7, x + 6, y + 1, { t: "Ox", d: "Pulled the wagon all the way here. Now it grazes." }] }); }
  for (const p of S.people) {
    if (p.asleep || p.inside) continue; const x = Math.round(sx(p.x, p.y) - vx0), y = Math.round(gyH(p.x, p.y) - vy0); if (x < -6 || x > VWa + 6 || y < -4 || y > VHa + 10) continue;
    if (M.hidden(W, p.x, p.y) || M.isPeak(p.x, p.y) || M.rockShade(p.x, p.y) > 6) continue; // in a tunnel, or behind the mountain
    const fr = p.moving ? Math.floor(T * 6 + p.id) % 2 : 0;
    ents.push({ depth: p.x + p.y + .2, draw: () => drawPerson(x, y, p, fr), box: [x - 3, y - 9, x + 4, y + 1, { t: p.name, d: (p.act || "") + ". " + p.trait[0].toUpperCase() + p.trait.slice(1) + "." + (p.kid ? " Child of " + (p.par || []).join(" and ") + ". Grown up in " + Math.max(1, Math.ceil((p.kid - S.tick) / 14400)) + " h." : p.par ? " Born here to " + p.par.join(" and ") + "." : "") }], p });
  }
  const dg = S.dog; if (dg && !M.hidden(W, dg.x, dg.y) && !M.isPeak(dg.x, dg.y) && M.rockShade(dg.x, dg.y) <= 4) { const x = Math.round(sx(dg.x, dg.y) - vx0), y = Math.round(gyH(dg.x, dg.y) - vy0); ents.push({ depth: dg.x + dg.y + .15, draw: () => drawDog(x, y, dg), box: [x - 4, y - 5, x + 4, y + 1, { t: dg.name, d: dg.sleep ? "Sleeping by the camp. Twitching paws, chasing dream rabbits." : "The village dog. Follows " + ((S.people.find(p => p.id === dg.owner) || {}).name || "everyone") + " everywhere." }] }); }
  ents.sort((a, b) => a.depth - b.depth);
  const st = stillThings(vis, VWa, VHa), SL = st.list, dx = st.ox - vx0, dy = st.oy - vy0; let si = 0;
  hdx = dx; hdy = dy;
  const stillTo = d => {
    while (si < SL.length && SL[si].depth <= d) {
      const e = SL[si++], s = e.s, x = e.x + dx, y = e.y + dy; if (x > VWa || y > VHa || x + s.w < 0 || y + s.h < 0) continue;
      ctx.drawImage(s.at || s.canvas, s.u || 0, s.v || 0, s.w, s.h, x, y, s.w, s.h);
      if (e.box) hits.push(e);
      else if (hv && e.tree && Math.abs(hv.vx - e.bx - dx) < 12 && hv.vy > y && hv.vy < e.by + dy + 2) { const t = e.tree, X = e.bx + dx; hits.push([X - 6, y, X + 6, e.by + dy + 2, { t: TREEN[t.t] || "Spruce", d: t.t === "dwarf" ? "Kosodrevina. Low, tough, smells of resin." : t.logs + " loads of wood left." }]); }
    }
  };
  for (const e of ents) { stillTo(e.depth); if (e.s) blit(e.s, e.x, e.y); else e.draw(); if (e.box) hits.push(e.box); }
  stillTo(Infinity);
  textAnchors = ents.filter(e => e.p).map(e => [e.p, e.box]);
}
let textAnchors = [];
function hitsPush(b) { hits.push(b); }
// The mouth of a tunnel that looks towards us (+x or +y); the other mouth is behind the mountain and only its lamp post is drawn.
let mouths = null;
function mouthSprite(dx) {
  if (!mouths) mouths = [0, 1].map(d => { // a slanted wall face: 25 px wide, dropping (or rising) one pixel every two
    const w = 25, h = 36, c = document.createElement("canvas"); c.width = w; c.height = h; const x = c.getContext("2d");
    for (let i = 0; i < w; i++) { const u = i - 12, a = Math.abs(u), base = 28 + Math.round((d ? -u : u) / 2), top = Math.round(19 * Math.sqrt(1 - (a / 13) ** 2 * .9)), hole = a > 8 ? 0 : Math.round(14 * Math.sqrt(1 - (a / 9) ** 2 * .9));
      for (let q = 0; q < top; q++) { x.fillStyle = q < hole ? (q > hole - 3 ? "#0a080a" : a > 5 ? "#221a18" : "#141014") : (q + (a >> 1)) % 4 === 0 || (a + (q >> 2)) % 5 === 0 ? "#6a645c" : u < 0 === !d ? "#c4bcac" : "#a0988a"; x.fillRect(i, base - q, 1, 1); }
      if (a === 8 || a === 7) { x.fillStyle = "#8a5e36"; x.fillRect(i, base - 9, 1, 10); } if (a <= 8) { x.fillStyle = a === 8 ? "#5a3a20" : "#b07c48"; x.fillRect(i, base - 10, 1, 1); x.fillStyle = "#7a5230"; x.fillRect(i, base - 9, 1, 1); } }
    return { canvas: c, w, h, ax: 12, ay: 28 }; });
  return mouths[dx ? 0 : 1];
}
function drawTunnel(ents, b, info, hour) {
  const E = M.tunnelEnds(b), s = mouthSprite(b.dx), len = b.a * b.b, F = b.dx ? { x: b.x + b.a - .02, y: b.y + .5 } : { x: b.x + .5, y: b.y + b.b - .02 }; info.d = b.done ? "A way through the rock, " + len + " tiles long." : "The diggers are " + Math.min(len, b.dug || 0) + " of " + len + " tiles deep in the rock.";
  const dugFront = b.done || (b.end || 2) === 2 || b.prog > .97, X = Math.round(sx(F.x, F.y) - vx0), Y = Math.round(sy(F.x, F.y) - hR(E[1].x, E[1].y) - vy0);
  if (dugFront && !M.hidden(W, E[1].x, E[1].y) && (b.done || b.prog > 0)) ents.push({ depth: F.x + F.y + .1, draw: () => { ctx.drawImage(s.canvas, X - s.ax, Y - s.ay); if (!b.done) { ctx.fillStyle = "#8a6038"; ctx.fillRect(X - 13, Y - 21, 1, 21); ctx.fillRect(X + 13, Y - 21, 1, 21); ctx.fillRect(X - 14, Y - 21, 29, 1); ctx.fillRect(X - 14, Y - 14, 29, 1); } }, box: [X - 13, Y - 21, X + 13, Y + 6, info] });
  E.forEach((e, i) => { // a lamp and, while they dig, a heap of stone in front of the mouth
    if (M.hidden(W, e.x, e.y) || M.rockShade(e.x, e.y) > 6) return; if (!b.done && (b.end || 2) !== i + 1) return; const lx = e.x + (b.dx ? .1 : .85), ly = e.y + (b.dx ? .85 : .1), x = Math.round(sx(lx, ly) - vx0), y = Math.round(gyH(lx, ly) - vy0);
    ents.push({ depth: lx + ly, draw: () => { ctx.fillStyle = "#4a3220"; ctx.fillRect(x, y - 9, 1, 9); ctx.fillRect(x, y - 9, 3, 1); ctx.fillStyle = nightOf(hour) > .2 ? "#ffd86a" : "#c8a050"; ctx.fillRect(x + 2, y - 8, 1, 2); }, box: [x - 5, y - 10, x + 6, y + 2, info] });
    if (!b.done) { const q = SP.stone[(b.dug || 0) > len / 2 ? 1 : 0], hx = e.x + (b.dx ? .7 : -1), hy = e.y + (b.dx ? -1 : .7); spr(ents, q, hx, hy, hx + hy, info, Vw, Vh); }
  });
}
function siteMarks(b) {
  ctx.fillStyle = "#8a6038";
  for (let j = 0; j < b.b; j++) for (let i = 0; i < b.a; i++) { const x = b.x + i + .5, y = b.y + j + .5, X = Math.round(sx(x, y) - vx0), Y = Math.round(gyH(x, y) - vy0); if ((i + j) % 2 === 0 || b.prog * b.a * b.b > i + j * b.a) { ctx.fillRect(X - 5, Y - 1, 10, 2); ctx.fillStyle = "#5a3c24"; ctx.fillRect(X - 1, Y - 6, 1, 6); ctx.fillStyle = "#8a6038"; } }
}
function drawFold(ents, b, info) {
  const z = bH(b), P = [[b.x, b.y], [b.x + b.a, b.y], [b.x + b.a, b.y + b.b], [b.x, b.y + b.b]];
  const side = (p, q, depth, gate) => ents.push({ depth, draw: () => {
    const L = Math.hypot(q[0] - p[0], q[1] - p[1]), n = Math.round(L / .9);
    let prev = null; for (let i = 0; i <= n; i++) { const t = i / n, x = p[0] + (q[0] - p[0]) * t, y = p[1] + (q[1] - p[1]) * t, X = Math.round(sx(x, y) - vx0), Y = Math.round(sy(x, y) - z - vy0);
      if (gate && t > .4 && t < .62) { prev = null; continue; }
      ctx.fillStyle = "#5a3c24"; ctx.fillRect(X, Y - 5, 1, 5);
      if (prev) { ctx.fillStyle = "#8a6038"; for (const hh of [4, 2]) { const L2 = Math.max(Math.abs(X - prev[0]), Math.abs(Y - prev[1])); for (let s = 0; s <= L2; s++) ctx.fillRect(Math.round(prev[0] + (X - prev[0]) * s / L2), Math.round(prev[1] + (Y - prev[1]) * s / L2) - hh, 1, 1); } }
      prev = [X, Y]; } } });
  side(P[0], P[1], b.x + b.y, false); side(P[3], P[0], b.x + b.y, false);
  side(P[1], P[2], b.x + b.a + b.y + b.b, false); side(P[2], P[3], b.x + b.a + b.y + b.b, true);
  for (const sh of W.S.sheep) { if (sh.f !== b.id) continue; const x = Math.round(sx(sh.x, sh.y) - vx0), y = Math.round(gyH(sh.x, sh.y) - vy0); ents.push({ depth: sh.x + sh.y + .1, draw: () => drawSheep(x, y, sh), box: [x - 4, y - 5, x + 5, y + 1, { t: "Sheep", d: "Wool, milk and very strong opinions about grass." }] }); }
}
function drawSheep(x, y, s) {
  px(ctx, x - 3, y, 7, 1, "#000", .2); const d = s.fx || 1, graze = !s.moving && Math.floor(T + s.x) % 3 === 0, hx = d > 0 ? x + 2 : x - 3, hy = graze ? y - 1 : y - 3;
  px(ctx, x - 3, y - 4, 6, 3, "#ecebe2"); px(ctx, x - 3, y - 4, 6, 1, "#fbfaf4"); px(ctx, x - 3, y - 2, 6, 1, "#c8c6bb");
  px(ctx, hx, hy, 2, 2, "#40372f"); px(ctx, x - 2, y - 1, 1, 1, "#3a322c"); px(ctx, x + 1, y - 1, 1, 1, "#3a322c");
}
function bees(cx, cy) { ctx.fillStyle = "#f0d040"; for (let i = 0; i < 6; i++) { const a = T * (1.3 + i * .21) + i * 2.1, r = 5 + (i % 3) * 3; ctx.fillRect(Math.round(cx + Math.cos(a) * r), Math.round(cy + Math.sin(a * 1.3) * r * .5), 1, 1); } }
function drawSails(hx, hy, fast) {
  const R = 20, ang = T * (fast ? 1.6 : .5);
  for (let q = 0; q < 4; q++) { const th = ang + q * Math.PI / 2, dy = R * Math.cos(th) / 8.94, dz = R * Math.sin(th), ex = -8 * dy, ey = 4 * dy - dz, L = Math.hypot(ex, ey) || 1, ux = ex / L, uy = ey / L, nx = -uy, ny = ux;
    for (let i = 3; i < L; i++) { const x = hx + ux * i, y = hy + uy * i; ctx.fillStyle = "#6e4c30"; ctx.fillRect(Math.round(x), Math.round(y), 1, 1); if (i > 5 && i % 3 !== 0) { ctx.fillStyle = "#e6dcc2"; ctx.fillRect(Math.round(x + nx * 2), Math.round(y + ny * 2), 1, 1); ctx.fillRect(Math.round(x + nx * 3), Math.round(y + ny * 3), 1, 1); ctx.fillStyle = "#b8ac8e"; ctx.fillRect(Math.round(x + nx), Math.round(y + ny), 1, 1); } } }
  ctx.fillStyle = "#3a2a1c"; ctx.fillRect(Math.round(hx) - 1, Math.round(hy) - 1, 3, 3);
}
// a worn building: a few dark gaps in the roof and wall
function wornMarks(X, Y, s, b, w) {
  const n = w >= .85 ? 7 : 3; ctx.fillStyle = "rgba(40,28,20,.75)";
  for (let i = 0; i < n; i++) { const h = M.ih(b.id * 7 + i, i * 3), v = M.ih(i * 5, b.id + i); ctx.fillRect(Math.round(X + 4 + h * (s.w - 8)), Math.round(Y + 3 + v * (s.h * .55)), 2, 1); }
}
function scaffold(b) {
  ctx.fillStyle = "#8a6038";
  const pts = [[b.x, b.y + b.b], [b.x + b.a, b.y + b.b], [b.x + b.a, b.y], [b.x, b.y]];
  const z = bH(b);
  for (const [x, y] of pts) { const X = Math.round(sx(x, y) - vx0), Y = Math.round(sy(x, y) - z - vy0); ctx.fillRect(X, Y - 16, 1, 16); }
  for (const h of [6, 12]) for (let i = 0; i < 3; i++) { const [x0, y0] = pts[i], [x1, y1] = pts[i + 1]; const A = [sx(x0, y0) - vx0, sy(x0, y0) - z - vy0 - h], B = [sx(x1, y1) - vx0, sy(x1, y1) - z - vy0 - h], L = Math.max(Math.abs(B[0] - A[0]), Math.abs(B[1] - A[1])); for (let s = 0; s <= L; s++) ctx.fillRect(Math.round(A[0] + (B[0] - A[0]) * s / L), Math.round(A[1] + (B[1] - A[1]) * s / L), 1, 1); }
}
function drawPerson(x, y, p, fr) {
  if (p.kid) { drawKid(x, y, p, fr); return; }
  const cl = LOOK.cloth[p.look[0]], hair = LOOK.hair[p.look[1]], skin = LOOK.skin[p.look[2]];
  px(ctx, x - 2, y, 5, 1, "#000", .22);
  const bob = fr ? 1 : 0, s = p.sit ? 2 : 0;
  px(ctx, x - 1, y - 6 + bob + s, 3, 2, rgb(skin)); px(ctx, x - 1, y - 7 + bob + s, 3, 1, rgb(hair));
  px(ctx, x - 1, y - 4 + bob + s, 3, 2, rgb(cl)); px(ctx, x - 1, y - 4 + bob + s, 1, 2, rgb(cl.map(v => Math.min(255, v * 1.15))));
  if (!p.sit) { px(ctx, x - 1, y - 2 + bob, 1, 2 - bob, "#3a2c22"); px(ctx, x + 1, y - 2 + bob, 1, 1 + bob, "#3a2c22"); } else px(ctx, x - 2, y - 1, 5, 1, "#3a2c22");
  if (p.state === "work") {
    const sw = Math.floor(T * 4) % 2;
    if (p.job === "wood" || p.job === "stone" || p.job === "construct") { px(ctx, x + 2, y - 6 + sw * 2, 1, 3, "#6a4a2c"); px(ctx, x + 2, y - 6 + sw * 2, 2, 1, "#b8b8b8"); }
    else if (p.job === "fish") { ctx.fillStyle = "#cfd6d8"; for (let i = 0; i < 5; i++) ctx.fillRect(x + 2 + i, y - 7 + i, 1, 1); }
    else if (p.job === "berries" || p.job === "harvest" || p.job === "sow") px(ctx, x + 2, y - 3 + sw, 2, 2, "#8a5a30");
    else if (p.job === "chore") { px(ctx, x + 2, y - 6 + sw, 1, 4, "#6a4a2c"); px(ctx, x + 1, y - 2 + sw, 3, 1, "#c8a860"); }
  }
  if (p.state === "patrol") { px(ctx, x + 2, y - 5 + bob, 1, 2, "#3a2c22"); px(ctx, x + 2, y - 3 + bob, 2, 2, "#ffd27a"); px(ctx, x + 2, y - 3 + bob, 1, 1, "#fff4c0"); }
  if (p.pack && !p.carry) { px(ctx, x - 3, y - 7 + bob, 3, 3, "#7a5634"); px(ctx, x - 3, y - 7 + bob, 3, 1, "#a07848"); }
  if (p.carry) { const t = p.carry.type; px(ctx, x - 2, y - 8 + bob, 4, 2, t === "wood" ? "#9a6a3a" : t === "stone" ? "#9a9890" : "#b03a30"); px(ctx, x - 2, y - 8 + bob, 4, 1, t === "wood" ? "#c89a60" : t === "stone" ? "#c8c6c0" : "#7050a0"); }
}
function drawKid(x, y, p, fr) {
  const cl = LOOK.cloth[p.look[0]], hop = p.moving && fr ? 1 : 0;
  px(ctx, x - 1, y, 4, 1, "#000", .2); y -= hop;
  px(ctx, x, y - 5, 2, 1, season === "winter" ? "#c8403a" : rgb(LOOK.hair[p.look[1]])); px(ctx, x, y - 4, 2, 1, rgb(LOOK.skin[p.look[2]]));
  px(ctx, x, y - 3, 2, 2, rgb(cl)); px(ctx, x, y - 1, 1, 1, "#3a2c22"); if (!hop) px(ctx, x + 1, y - 1, 1, 1, "#3a2c22");
}
function drawDog(x, y, d) {
  px(ctx, x - 3, y, 7, 1, "#000", .2);
  const f = d.fx || 1, body = "#a0683a", dark = "#6e4426", fr = d.moving ? Math.floor(T * 10) % 2 : 0;
  if (d.sleep) { px(ctx, x - 3, y - 2, 6, 2, body); px(ctx, f > 0 ? x + 2 : x - 4, y - 3, 2, 2, body); px(ctx, f > 0 ? x + 3 : x - 4, y - 3, 1, 1, dark); return; }
  px(ctx, x - 3, y - 4, 6, 2, body); px(ctx, x - 3, y - 4, 6, 1, "#b8804c");
  px(ctx, x - 3 + (fr ? 1 : 0), y - 2, 1, 2, dark); px(ctx, x + 1 + (fr ? 0 : 1), y - 2, 1, 2, dark);
  const hx = f > 0 ? x + 3 : x - 5; px(ctx, hx, y - 6, 2, 2, body); px(ctx, f > 0 ? hx + 1 : hx, y - 7, 1, 1, dark); px(ctx, f > 0 ? hx + 2 : hx - 1, y - 5, 1, 1, "#2a1a10");
  const wag = Math.floor(T * (d.moving ? 12 : 5)) % 2, tx = f > 0 ? x - 4 : x + 3; px(ctx, tx, y - 5 - wag, 1, 2, dark);
  if (d.mode === "sniff" && !d.moving) px(ctx, f > 0 ? hx + 2 : hx - 1, y - 4, 1, 1, "#2a1a10");
}
function drawOx(x, y, fl, fr) {
  px(ctx, x - 5, y, 11, 1, "#000", .22); const b = "#7a5034", d = "#5a3a24", h = fl > 0 ? x + 4 : x - 6;
  px(ctx, x - 4, y - 5, 8, 4, b); px(ctx, x - 4, y - 5, 8, 1, "#94643f"); px(ctx, x - 4, y - 2, 8, 1, d);
  px(ctx, x - 3, y - 1 + fr, 1, 1, d); px(ctx, x + 2, y - fr, 1, 1, d); px(ctx, x - 2, y - 1, 1, 1, d); px(ctx, x + 3, y - 1, 1, 1, d);
  px(ctx, h, y - 5, 3, 3, "#6a4430"); px(ctx, h, y - 6, 1, 1, "#e8dcc0"); px(ctx, h + 2, y - 6, 1, 1, "#e8dcc0"); px(ctx, fl > 0 ? h + 2 : h, y - 3, 1, 1, "#2a1a10");
}
function drawPier(b) {
  const dx = b.pdx, dy = b.pdy, pk = b.ppk || 0, cx = b.x + b.a / 2, cy = b.y + b.b / 2, ext = (dx ? b.a : b.b) / 2, e0 = ext - .1, d = M.dockOf(b), e1 = Math.hypot(d.x - cx, d.y - cy) + 1.2, px_ = -dy, py_ = dx;
  const P = (s, w) => { const wx = cx + dx * s + px_ * w, wy = cy + dy * s + py_ * w; return [sx(wx, wy) - vx0, gyH(wx, wy) - vy0 - (M.isWater(wx, wy) ? 1 : 0)]; };
  for (let s = e0; s < e1; s += .5) {
    const A = P(s, -.6), B = P(s + .5, -.6), C2 = P(s + .5, .6), D = P(s, .6), odd = Math.floor((s - e0) / .5) % 2;
    ctx.fillStyle = "rgba(0,0,0,.25)"; ctx.beginPath(); ctx.moveTo(A[0], A[1] + 3); ctx.lineTo(B[0], B[1] + 3); ctx.lineTo(C2[0], C2[1] + 3); ctx.lineTo(D[0], D[1] + 3); ctx.fill();
    ctx.fillStyle = odd ? "#9c7242" : "#b08450"; ctx.beginPath(); ctx.moveTo(A[0], A[1]); ctx.lineTo(B[0], B[1]); ctx.lineTo(C2[0], C2[1]); ctx.lineTo(D[0], D[1]); ctx.closePath(); ctx.fill();
  }
  for (let s = e0 + .5; s < e1; s += 2) for (const w of [-.6, .6]) { const q = P(s, w); px(ctx, Math.round(q[0]) - 1, Math.round(q[1]) - 2, 2, 5, "#4a3320"); px(ctx, Math.round(q[0]) - 1, Math.round(q[1]) - 2, 2, 1, "#6e4e30"); }
}
function drawFire(x, y, hour) {
  const s = SP.pit; ctx.drawImage(s.canvas, x - s.ax, y - s.ay);
  px(ctx, x - 3, y - 1, 6, 1, "#4a3020"); px(ctx, x - 2, y - 2, 4, 1, "#6a4228");
  const big = nightOf(hour) > .3 ? 1 : 0;
  for (let i = -2; i <= 2; i++) { const h = 2 + big + Math.floor((Math.sin(T * 9 + i * 1.7) + Math.sin(T * 13 + i)) * 1.2 + 1.5 - Math.abs(i) * .6); for (let q = 0; q < h; q++) { ctx.fillStyle = q >= h - 1 ? "#fff2a0" : q > h * .5 ? "#ffb040" : "#e05a20"; ctx.fillRect(x + i, y - 2 - q, 1, 1); } }
}
function flame(x, y, hour) { if (nightOf(hour) < .15) { px(ctx, x - 1, y, 3, 1, "#3a2a1c"); return; } for (let i = -1; i <= 1; i++) { const h = 2 + Math.floor((Math.sin(T * 11 + i * 2) + 1) * 1.2) - Math.abs(i); for (let q = 0; q < h; q++) { ctx.fillStyle = q >= h - 1 ? "#fff2a0" : "#ffa030"; ctx.fillRect(x + i, y - q, 1, 1); } } }
let glowC = null;
function drawGlow(n, hour) {
  const S = W.S; ctx.globalCompositeOperation = "lighter"; ctx.imageSmoothingEnabled = true;
  if (!glowC) { glowC = document.createElement("canvas"); glowC.width = glowC.height = 64; const x = glowC.getContext("2d"), g = x.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, "rgba(255,170,70,1)"); g.addColorStop(1, "rgba(255,110,40,0)"); x.fillStyle = g; x.fillRect(0, 0, 64, 64); }
  const glow = (x, y, r, a) => { x = (x - vx0) * k; y = (y - vy0) * k; r *= k; if (x < -r || y < -r || x > Vw + r || y > Vh + r) return; ctx.globalAlpha = Math.min(1, a); ctx.drawImage(glowC, x - r, y - r, r * 2, r * 2); };
  for (const p of S.people) if (p.state === "patrol" && !p.inside) glow(sx(p.x, p.y) + 3, gyH(p.x, p.y) - 4, 18, .5 * n);
  for (const b of S.b) {
    if (!b.done) continue;
    const z = bH(b);
    if ((b.type === "camp" || b.type === "outpost") && xmasNow() && !view.noXmas) { const q = xmasSpot(b); if (q) glow(sx(q[0], q[1]), gyH(q[0], q[1]) - 20, 26, .4 * n); }
    if (b.type === "camp" || b.type === "outpost") { const f = { x: b.x + 1.6, y: b.y + 2.3 }; glow(sx(f.x, f.y), gyH(f.x, f.y) - 3, 40 * (1 + Math.sin(T * 7) * .06), .55 * n); if (lit(b, hour)) glow(sx(b.x + 2.8, b.y + 1), sy(b.x + 2.8, b.y + 1) - z - 4, 12, .45 * n); }
    else if (b.type === "torch") glow(sx(b.x, b.y), sy(b.x, b.y) - z - 14, 22, .5 * n);
    else if (lit(b, hour)) { const s = bSprite(b); if (s && s.wins) for (const w of s.wins) glow(sx(b.x, b.y) - s.ax + w[0], sy(b.x, b.y) - z - s.ay + w[1], 9, .5 * n); }
  }
  ctx.globalAlpha = 1; ctx.globalCompositeOperation = "source-over";
  if (xmasNow() && !view.noXmas && k >= 1) for (const b of S.b) if (b.type === "camp" || b.type === "outpost") { // the lights on the tree shine through the dark
    const q = xmasSpot(b), s = SP.xmas; if (!q) continue; const X = Math.round(sx(q[0], q[1]) - s.ax - vx0), Y = Math.round(gyH(q[0], q[1]) - s.ay - vy0), f = Math.floor(T * 1.6); if (X > Vw || Y > Vh || X < -40 || Y < -70) continue;
    ctx.globalAlpha = n; s.lights.forEach(([x, y], i) => { if ((i * 7 + f) % 5 === 0) return; ctx.fillStyle = XCOL[i % 4]; ctx.fillRect(X + x, Y + y, 1, 1); }); ctx.fillStyle = "#fff0a0"; ctx.fillRect(X + s.star[0] - 1, Y + s.star[1], 3, 1); ctx.fillRect(X + s.star[0], Y + s.star[1] - 1, 1, 3); ctx.globalAlpha = 1;
  }
  for (const b of S.b) { if (b.type === "camp" || b.type === "outpost" || !lit(b, hour)) continue; const s = bSprite(b); if (!s) continue; const z = bH(b); ctx.fillStyle = "rgba(255,214,120," + n + ")"; for (const w of s.wins) ctx.fillRect(Math.round((sx(b.x, b.y) - s.ax + w[0] - vx0) * k) - 1, Math.round((sy(b.x, b.y) - z - s.ay + w[1] - vy0) * k) - 1, 2, 2); }
}
// a home's windows glow when someone is up inside: in the morning one by one as people wake, in the evening until the last one goes to bed
function lit(b, hour) {
  if (!b.done) return false;
  if (b.type === "tavern" || b.type === "chapel") return W.S.people.some(p => p.inside && (p.state === "inn" || p.state === "church") && Math.hypot(p.x - b.x - b.a / 2, p.y - b.y - b.b) < 3);
  if (!M.TYPES[b.type].beds) return false;
  let any = false;
  for (const p of W.S.people) { if (p.home !== b.id) continue; if (p.state === "morning") return true; if (hour >= 17.5 && hour < M.sleepAt(p) && p.state !== "sleep") any = true; }
  return any;
}
function drawWeather(wk, dt) {
  if (wk !== "rain" && wk !== "snow") return;
  for (const d of rain) { if (wk === "rain") { d.y += dt * 1.5 * d.s; d.x -= dt * .12; } else { d.y += dt * .22 * d.s; d.x += Math.sin(T * 1.5 + d.s * 9) * dt * .04; } if (d.y > 1.05) { d.y = -.05; d.x = Math.random(); } if (d.x < -.05) d.x = 1.05;
    const x = Math.round(d.x * Vw), y = Math.round(d.y * Vh); if (wk === "rain") { ctx.fillStyle = "rgba(170,200,236,.7)"; ctx.fillRect(x, y, 1, 3); } else { ctx.fillStyle = "rgba(250,252,255,.95)"; ctx.fillRect(x, y, 1, 1); } }
}
const SAY = ["Smells like rain.", "Good soil here.", "Listen, an eagle.", "I miss bread.", "Nice view.", "My back hurts.", "Who took my axe?", "Lovely day.", "The Mayor is watching.", "Warm fire tonight?"], XSAY = ["Merry Christmas!", "Look at the lights!", "Is that snow?", "Peace to this house.", "Carp for dinner!", "The star is crooked."];
function drawTexts(dt) {
  ctx.font = "7px ui-monospace,Menlo,Consolas,monospace"; ctx.textBaseline = "top";
  for (const b of W.S.b) if (b.type === "tavern" && lit(b, 22) && Math.random() < dt * .6) floats.push({ x: b.x + 1 + Math.random() * 2, y: b.y + .5, t: Math.random() < .5 ? "♪" : "♫", c: "#f0c860", a: 0 });
  for (const f of floats) { f.a += dt; ctx.globalAlpha = Math.max(0, 1 - f.a / 2.2); ctx.fillStyle = f.c; ctx.fillText(f.t, Math.round(sx(f.x, f.y) - vx0 - 8), Math.round(gyH(f.x, f.y) - vy0 - 14 - f.a * 6)); } ctx.globalAlpha = 1; floats = floats.filter(f => f.a < 2.2);
  for (const [p, box] of textAnchors) {
    let s = says.get(p.id);
    if (!s && Math.random() < dt * .012 && p.state !== "sleep") { s = { t: xmasNow() && Math.random() < .5 ? XSAY[(Math.random() * XSAY.length) | 0] : p.kid ? ["Catch me!", "Again!", "I am not tired!", "Look, a beetle!"][(Math.random() * 4) | 0] : SAY[(Math.random() * SAY.length) | 0], ttl: 4 }; says.set(p.id, s); }
    if (!s) continue; s.ttl -= dt; if (s.ttl <= 0) { says.delete(p.id); continue; }
    const w = Math.ceil(ctx.measureText(s.t).width) + 4, x = box[0] + 3, y = box[1] - 3;
    ctx.globalAlpha = .94; ctx.fillStyle = "#f6eedb"; ctx.fillRect(x - w / 2 | 0, y - 8, w, 9); ctx.fillRect((x | 0) - 1, y + 1, 2, 2); ctx.globalAlpha = 1; ctx.fillStyle = "#2a2218"; ctx.fillText(s.t, (x - w / 2 | 0) + 2, y - 7);
  }
}
export function addFloat(x, y, t, c) { floats.push({ x, y, t, c, a: 0 }); }
// ---------- placement ghost ----------
function drawGhost() {
  const g = view.ghost; if (!g) return;
  const col = g.ok ? "#ffd36a" : "#ff6a5a";
  if (g.kind === "trek") {
    const x = sx(g.x, g.y) - vx0, y = gyH(g.x, g.y) - vy0, r = 8;
    ctx.globalAlpha = .16; ctx.fillStyle = col; ctx.beginPath(); ctx.ellipse(x, y, r * 11.3, r * 5.66, 0, 0, 6.29); ctx.fill(); ctx.globalAlpha = 1; ctx.fillStyle = col;
    for (let a = 0; a < 6.28; a += .04) { if (Math.floor(a * 8 + T * 2) % 2 === 0) continue; ctx.fillRect(Math.round(x + Math.cos(a) * r * 11.3) - 1, Math.round(y + Math.sin(a) * r * 5.66), 2, 1); }
    px(ctx, x, y - 16, 1, 16, "#5a3a24"); px(ctx, x + 1, y - 16, 6, 3, "#d8503c"); px(ctx, x + 1, y - 13, 4, 1, "#d8503c"); return;
  }
  if (g.kind === "settle") {
    const x = sx(g.x, g.y) - vx0, y = gyH(g.x, g.y) - vy0, r = 4.3;
    ctx.globalAlpha = .18; ctx.fillStyle = col; ctx.beginPath(); ctx.ellipse(x, y, r * 11.3, r * 5.66, 0, 0, 6.29); ctx.fill(); ctx.globalAlpha = 1;
    for (let a = 0; a < 6.28; a += .05) { if (Math.floor(a * 8 + T * 2) % 2 === 0) continue; ctx.fillRect(Math.round(x + Math.cos(a) * r * 11.3) - 1, Math.round(y + Math.sin(a) * r * 5.66), 2, 1); }
    px(ctx, x, y - 14, 1, 14, "#5a3a24"); px(ctx, x + 1, y - 14, 5, 3, col); return;
  }
  const T0 = M.TYPES[g.type], x0 = g.x, y0 = g.y, a = g.a || T0.a, b = g.b || T0.b;
  const P = [[x0, y0], [x0 + a, y0], [x0 + a, y0 + b], [x0, y0 + b]].map(([x, y]) => [sx(x, y) - vx0, gyH(x, y) - vy0]);
  ctx.globalAlpha = .28; ctx.fillStyle = col; ctx.beginPath(); ctx.moveTo(P[0][0], P[0][1]); for (const q of P) ctx.lineTo(q[0], q[1]); ctx.closePath(); ctx.fill(); ctx.globalAlpha = 1;
  ctx.strokeStyle = col; ctx.lineWidth = 1; ctx.stroke();
  const s = bSprite({ type: g.type }); if (s) { ctx.globalAlpha = .55; ctx.drawImage(s.canvas, sx(x0, y0) - s.ax - vx0, sy(x0, y0) - hR(x0 + a / 2, y0 + b / 2) - s.ay - vy0); ctx.globalAlpha = 1; }
}
// ---------- coordinates ----------
export function toWorld(clientX, clientY) {
  const r = cv.getBoundingClientRect(), cxp = (clientX - r.left) / r.width * Vw, cyp = (clientY - r.top) / r.height * Vh;
  const ax = cxp / k + vx0, ay = cyp / k + vy0, r0 = rayHit(Math.floor(ax), Math.floor(ay), 7); return { x: r0.x, y: r0.y, vx: ax - vx0, vy: ay - vy0 };
}
let hdx = 0, hdy = 0;
export function hitAt(vx, vy) { for (let i = hits.length - 1; i >= 0; i--) { let b = hits[i]; if (b.box) { const q = b.box; if (vx >= q[0] + hdx && vx <= q[2] + hdx && vy >= q[1] + hdy && vy <= q[3] + hdy) return q[4]; continue; } if (vx >= b[0] && vx <= b[2] && vy >= b[1] && vy <= b[3]) return b[4]; } return null; }
export function artPerCss() { return Vw / k / cv.getBoundingClientRect().width; }
export function exploredBounds() {
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  for (const ch of W.chunks.values()) for (let j = 0; j < C; j++) for (let i = 0; i < C; i++) { if (ch.fog[j * C + i]) continue; const x = ch.x0 + i, y = ch.y0 + j, X = sx(x, y), Y = sy(x, y); if (X - 8 < x0) x0 = X - 8; if (X + 8 > x1) x1 = X + 8; if (Y < y0) y0 = Y; if (Y + 8 > y1) y1 = Y + 8; }
  return { x0, y0, x1, y1 };
}
export function cssSize() { const r = cv.getBoundingClientRect(); return { w: r.width, h: r.height }; }
// ---------- UI helpers: building thumbnails and the minimap ----------
export function thumb(type, size = 44) {
  if (!SP) setSeason(season);
  const c = document.createElement("canvas"); c.width = size; c.height = size; const x = c.getContext("2d"); x.imageSmoothingEnabled = false;
  if (type === "field") { x.fillStyle = "#6a4a30"; x.beginPath(); x.moveTo(size / 2, size * .3); x.lineTo(size * .95, size * .55); x.lineTo(size / 2, size * .8); x.lineTo(size * .05, size * .55); x.closePath(); x.fill(); x.strokeStyle = "#d6aa40"; for (let i = 0; i < 5; i++) { x.beginPath(); x.moveTo(size * (.2 + i * .1), size * (.6 - i * .05)); x.lineTo(size * (.4 + i * .1), size * (.7 - i * .05)); x.stroke(); } return c; }
  if (type === "tunnel") { x.fillStyle = "#74706e"; x.beginPath(); x.moveTo(size * .04, size * .82); x.lineTo(size * .3, size * .3); x.lineTo(size * .45, size * .42); x.lineTo(size * .64, size * .14); x.lineTo(size * .97, size * .82); x.fill(); x.fillStyle = "#eef2f8"; x.beginPath(); x.moveTo(size * .64, size * .14); x.lineTo(size * .55, size * .27); x.lineTo(size * .66, size * .33); x.lineTo(size * .72, size * .3); x.fill(); x.fillStyle = "#a49c90"; x.fillRect(size * .32, size * .5, size * .36, size * .32); x.fillStyle = "#120f12"; x.fillRect(size * .38, size * .57, size * .24, size * .25); return c; }
  if (type === "bridge" || type === "fill") { const f = type === "fill"; x.fillStyle = f ? "#2e5a7a" : "#3a6a8a"; x.fillRect(0, size * .55, size, size * .3); x.fillStyle = f ? "#a89c84" : "#a8743e"; if (f) { x.beginPath(); x.moveTo(size * .1, size * .7); x.lineTo(size * .5, size * .45); x.lineTo(size * .9, size * .7); x.lineTo(size * .5, size * .85); x.fill(); } else { x.fillRect(size * .08, size * .5, size * .84, size * .12); x.fillStyle = "#5a3c24"; for (let i = 0; i < 5; i++) x.fillRect(size * (.1 + i * .2), size * .38, 2, size * .4); } return c; }
  const s = bSprite({ type }); if (!s) return c;
  const k = Math.max(1, Math.floor(Math.min(size / s.w, size / s.h) * 10) / 10), w = s.w * k, h = s.h * k;
  x.drawImage(s.canvas, (size - w) / 2, (size - h) / 2 + 2, w, h); return c;
}
let mmBase = null, mmSig = "", mmWin = null;
function mmColor(x, y) {
  const P = PAL[season], e = M.elev(x, y);
  if (e < M.SEA) return P.water[e < M.SEA - .03 ? 0 : 1];
  if (M.isRiver(x, y)) return P.water[1];
  const h = M.heightAt(x, y), lk = M.lakeV(x, y);
  if (M.isPeak(x, y)) return h > 50 ? [226, 230, 236] : [122, 118, 116];
  if (lk > .6 && h < 2.6) return P.snow ? P.g[2] : [214, 196, 146];
  if (M.desertV(x, y) > 0) return P.snow ? P.g[2] : [228, 196, 124];
  if (M.swampV(x, y) > 0) return P.snow ? P.g[2] : [74, 84, 50];
  if (M.tundraV(x, y) > 0) return [236, 242, 248];
  if (M.groveV(x, y) > 0 && !P.snow) return [204, 138, 46];
  if (h > 38) return [238, 243, 250];
  if (h > 30) return [140, 132, 118];
  return P.g[1 + ((M.fdV(x, y) < .55) ? 1 : 0)];
}
let mmAt = 0;
// the colour of a map tile never changes within a season, so it is worked out once and remembered with its chunk
function mmTile(x, y) {
  const ch = W.chunks.get(M.ckey(Math.floor(x / C), Math.floor(y / C))); if (!ch) return mmColor(x, y);
  if (!ch.mmc || ch.mmS !== season) { ch.mmc = new Uint32Array(C * C); ch.mmS = season; }
  const i = (Math.floor(y) - ch.y0) * C + Math.floor(x) - ch.x0; let v = ch.mmc[i];
  if (!v && mmTill && (mmLate || ((++mmCnt & 31) === 0 && performance.now() > mmTill))) { mmLate = true; const c = PAL[season].g[1]; MC[0] = c[0]; MC[1] = c[1]; MC[2] = c[2]; return MC; } // out of time: plain ground for now, the rest next time
  if (!v) { const c = mmColor(Math.floor(x) + .5, Math.floor(y) + .5); v = ch.mmc[i] = (255 << 24 | c[0] << 16 | c[1] << 8 | c[2]) >>> 0; }
  MC[0] = v >> 16 & 255; MC[1] = v >> 8 & 255; MC[2] = v & 255; return MC;
}
const MC = [0, 0, 0]; let mmTill = 0, mmLate = false, mmCnt = 0;
export function minimap(cv2, focusX, focusY) {
  if (!W) return; const S = W.S;
  // window: around everything explored, at least 64 tiles
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  for (const ch of W.chunks.values()) for (let j = 0; j < C; j += 2) for (let i = 0; i < C; i += 2) if (!ch.fog[j * C + i]) { const x = ch.x0 + i, y = ch.y0 + j; if (x < x0) x0 = x; if (y < y0) y0 = y; if (x > x1) x1 = x; if (y > y1) y1 = y; }
  if (x0 > x1) return;
  // when the explored land is huge (villages are hundreds of steps apart) the little map follows the camera instead of showing everything
  const MAXL = 170, ext = Math.max(x1 - x0 + 6, y1 - y0 + 6), L = Math.max(48, Math.min(ext, MAXL));
  let cx0 = (x0 + x1) / 2, cy0 = (y0 + y1) / 2;
  if (ext > MAXL) { const ga = (vx0 + Vw / k / 2) / 8, gb = (vy0 + Vh / k / 2) / 4; cx0 = Math.round(((ga + gb) / 2) / 8) * 8; cy0 = Math.round(((gb - ga) / 2) / 8) * 8; }
  const ox = Math.floor(cx0 - L / 2), oy = Math.floor(cy0 - L / 2);
  if (cv2.width !== L * 2 || cv2.height !== L) { cv2.width = L * 2; cv2.height = L; mmSig = ""; }
  const c = cv2.getContext("2d");
  let revealed = 0; for (const ch of W.chunks.values()) for (let i = 0; i < ch.fog.length; i += 7) if (!ch.fog[i]) revealed++;
  const sig = [L, ox, oy, revealed, season, S.b.length, S.b.filter(b => b.done).length].join();
  if (!mmBase || (sig !== mmSig && (performance.now() - mmAt > 6000 || mmBase.width !== L * 2))) {
    mmSig = sig; mmAt = performance.now(); mmTill = mmAt + 7; mmLate = false; mmBase = document.createElement("canvas"); mmBase.width = L * 2; mmBase.height = L; const b = mmBase.getContext("2d"), img = b.createImageData(L * 2, L), d = img.data;
    for (let ry = 0; ry < L; ry++) for (let rx = 0; rx < L; rx++) {
      const x = ox + rx, y = oy + ry, mi = mistAt(x + .5, y + .5); if (mi >= 20) continue;
      const col = mmTile(x + .5, y + .5); if (mi > 0) { col[0] = col[0] * .42 + 10; col[1] = col[1] * .42 + 14; col[2] = col[2] * .42 + 24; } const u = rx - ry + L - 1, v = (rx + ry) >> 1; if (v >= L) continue;
      for (const uu of [u, u + 1]) { const o = (v * L * 2 + uu) * 4; d[o] = col[0]; d[o + 1] = col[1]; d[o + 2] = col[2]; d[o + 3] = 255; }
    }
    b.putImageData(img, 0, 0); mmTill = 0; if (mmLate) { mmSig = ""; mmAt -= 4000; }
    b.fillStyle = "#1c4a1c"; for (const ch of W.chunks.values()) for (const t of ch.trees) { if (t.felled || M.hidden(W, t.x, t.y)) continue; const rx = t.x - ox, ry = t.y - oy; if (rx < 0 || ry < 0 || rx >= L || ry >= L) continue; if ((t.i & 1) === 0) b.fillRect(Math.floor(rx - ry + L - 1), Math.floor((rx + ry) / 2), 1, 1); }
    for (const bb of S.b) { b.fillStyle = bb.type === "field" ? "#d8b040" : bb.done ? "#f0c860" : "#b08850"; const rx = bb.x - ox, ry = bb.y - oy; for (let j = 0; j < bb.b; j++) for (let i = 0; i < bb.a; i++) b.fillRect(Math.floor(rx + i - ry - j + L - 1), Math.floor((rx + i + ry + j) / 2), 2, 1); }
  }
  c.clearRect(0, 0, cv2.width, cv2.height); c.drawImage(mmBase, 0, 0);
  c.fillStyle = "#ffffff"; for (const p of S.people) { if (p.asleep) continue; const rx = p.x - ox, ry = p.y - oy; c.fillRect(Math.floor(rx - ry + L - 1), Math.floor((rx + ry) / 2), 1, 1); }
  // camera view
  const inv = (gx, gy) => { const a = gx / 8, b = gy / 4; return [(a + b) / 2 - ox, (b - a) / 2 - oy]; }, vwA = Vw / k, vhA = Vh / k;
  const cs = [inv(vx0, vy0), inv(vx0 + vwA, vy0), inv(vx0 + vwA, vy0 + vhA), inv(vx0, vy0 + vhA)].map(([rx, ry]) => [rx - ry + L - 1, (rx + ry) / 2]);
  c.strokeStyle = "rgba(255,255,255,.85)"; c.lineWidth = 1; c.beginPath(); c.moveTo(cs[0][0], cs[0][1]); for (const q of cs) c.lineTo(q[0], q[1]); c.closePath(); c.stroke();
  mmWin = { L, ox, oy };
}
// ---------- the big world map ----------
let wmBase = null, wmSig = "", wmAt = 0; export let wmWin = null;
// ---- preview of the whole world: the land is made from the seed, so the map can be drawn before anybody has walked there ----
export let wmPreview = false; export function setWmPreview(v) { wmPreview = !!v; }
let pvBase = null, pvSig = "", pvWon = [];
function previewMap(cv2) {
  const S = W.S, L = 1200, st = 3, ox = -L / 2, oy = -L / 2, sig = [S.seed, S.re || 0, S.gv || 0, season].join();
  if (!pvBase || pvSig !== sig) {
    pvSig = sig; pvBase = document.createElement("canvas"); pvBase.width = L * 2; pvBase.height = L;
    const b = pvBase.getContext("2d"), img = b.createImageData(L * 2, L), d = img.data;
    for (let i = 0; i < d.length; i += 4) { d[i] = 14; d[i + 1] = 22; d[i + 2] = 32; d[i + 3] = 255; }
    for (let ry = 0; ry < L; ry += st) for (let rx = 0; rx < L; rx += st) {
      const x = ox + rx + st / 2, y = oy + ry + st / 2, col = mmColor(x, y), u = rx - ry + L - 1, v = (rx + ry) >> 1; if (v >= L) continue;
      for (let dv = 0; dv < st && v + dv < L; dv++) for (let du = 0; du < 2 * st; du++) { const uu = u + du - (st - 1); if (uu < 0 || uu >= L * 2) continue; const o = ((v + dv) * L * 2 + uu) * 4; d[o] = col[0]; d[o + 1] = col[1]; d[o + 2] = col[2]; }
    }
    b.putImageData(img, 0, 0); pvWon = M.wondersInRect(W, ox, oy, ox + L, oy + L);
  }
  cv2.width = L * 2; cv2.height = L; const c = cv2.getContext("2d"); c.imageSmoothingEnabled = false; c.drawImage(pvBase, 0, 0);
  const P = (x, y) => [(x - ox) - (y - oy) + L, ((x - ox) + (y - oy)) / 2];
  const fz = Math.max(1, cv2.width / Math.max(300, cv2.clientWidth || cv2.width)); c.textAlign = "center"; c.lineJoin = "round";
  const label = (t, x, y, col, size) => { c.font = "700 " + Math.round(size * fz * .85) + "px 'Trebuchet MS',sans-serif"; c.lineWidth = 3 * fz; c.strokeStyle = "rgba(10,14,20,.9)"; c.strokeText(t, x, y); c.fillStyle = col; c.fillText(t, x, y); };
  const star = (x, y, r, fill) => { c.beginPath(); for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, q = i % 2 ? r * .45 : r; c.lineTo(x + Math.cos(a) * q, y + Math.sin(a) * q); } c.closePath(); if (fill) { c.fillStyle = "#ffd24a"; c.fill(); } c.lineWidth = 1.5 * fz; c.strokeStyle = fill ? "#3a2a10" : "#ffffff"; c.stroke(); };
  const found = new Set((S.wonders || []).map(w => w.id));
  for (const w of pvWon) { const [x, y] = P(w.x, w.y); star(x, y, 5 * fz, found.has(w.id)); }
  for (const w of S.wonders || []) { const [x, y] = P(w.x, w.y); label(M.WONDERS[w.k].name, x, y - 8 * fz, "#fff0b0", 9); }
  { const [x, y] = P(0, 0); c.beginPath(); c.arc(x, y, 4 * fz, 0, 6.3); c.fillStyle = "#ff5a44"; c.fill(); c.lineWidth = 1.5 * fz; c.strokeStyle = "#2a0a08"; c.stroke(); label("Start", x, y - 8 * fz, "#ffb0a0", 10); }
  for (const t of S.towns || []) { const [x, y] = P(t.x, t.y); c.beginPath(); c.arc(x, y, 3.5 * fz, 0, 6.3); c.fillStyle = "#f0c860"; c.fill(); c.lineWidth = 1.5 * fz; c.strokeStyle = "#2a1a0a"; c.stroke(); label(t.name, x, y - 7 * fz, "#ffffff", 10); }
  wmWin = { L, ox, oy, sc: 1 }; return true;
}
export function worldMap(cv2, force) {
  if (!W) return false; if (wmPreview) return previewMap(cv2); const S = W.S;
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9, revealed = 0;
  for (const ch of W.chunks.values()) for (let j = 0; j < C; j += 2) for (let i = 0; i < C; i += 2) if (!ch.fog[j * C + i]) { revealed++; const x = ch.x0 + i, y = ch.y0 + j; if (x < x0) x0 = x; if (y < y0) y0 = y; if (x > x1) x1 = x; if (y > y1) y1 = y; }
  if (x0 > x1) return false;
  const L = Math.max(64, x1 - x0 + 10, y1 - y0 + 10) | 0, ox = Math.floor((x0 + x1) / 2 - L / 2), oy = Math.floor((y0 + y1) / 2 - L / 2), sc = L <= 160 ? 3 : L <= 300 ? 2 : 1, st = L > 800 ? 4 : L > 520 ? 3 : L > 260 ? 2 : 1;
  const sig = [L, ox, oy, revealed, season].join();
  if (!wmBase || force || (sig !== wmSig && performance.now() - wmAt > 3000)) {
    wmSig = sig; wmAt = performance.now(); wmBase = document.createElement("canvas"); wmBase.width = L * 2; wmBase.height = L;
    const b = wmBase.getContext("2d"), img = b.createImageData(L * 2, L), d = img.data;
    for (let i = 0; i < d.length; i += 4) { d[i] = 14; d[i + 1] = 22; d[i + 2] = 32; d[i + 3] = 255; }
    for (let ry = 0; ry < L; ry += st) for (let rx = 0; rx < L; rx += st) {
      const x = ox + rx + st / 2, y = oy + ry + st / 2; const mi = mistAt(x, y); if (mi >= 20) continue;
      const col = mmTile(x, y); if (mi > 0) { col[0] = col[0] * .42 + 10; col[1] = col[1] * .42 + 14; col[2] = col[2] * .42 + 24; } const u = rx - ry + L - 1, v = (rx + ry) >> 1; if (v >= L) continue;
      for (let dv = 0; dv < st && v + dv < L; dv++) for (let du = 0; du < 2 * st; du++) { const uu = u + du - (st - 1); if (uu < 0 || uu >= L * 2) continue; const o = ((v + dv) * L * 2 + uu) * 4; d[o] = col[0]; d[o + 1] = col[1]; d[o + 2] = col[2]; }
    }
    b.putImageData(img, 0, 0);
  }
  cv2.width = L * 2 * sc; cv2.height = L * sc; const c = cv2.getContext("2d"); c.imageSmoothingEnabled = false; c.drawImage(wmBase, 0, 0, cv2.width, cv2.height);
  const P = (x, y) => [((x - ox) - (y - oy) + L - 1) * sc + sc, ((x - ox) + (y - oy)) / 2 * sc];
  const fz = Math.max(1, cv2.width / Math.max(300, cv2.clientWidth || cv2.width)); c.textAlign = "center"; c.lineJoin = "round";
  const label = (t, x, y, col, size) => { c.font = "700 " + Math.round(size * fz * .85) + "px 'Trebuchet MS',sans-serif"; c.lineWidth = 3 * fz; c.strokeStyle = "rgba(10,14,20,.9)"; c.strokeText(t, x, y); c.fillStyle = col; c.fillText(t, x, y); };
  const star = (x, y, r) => { c.beginPath(); for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, q = i % 2 ? r * .45 : r; c.lineTo(x + Math.cos(a) * q, y + Math.sin(a) * q); } c.closePath(); c.fillStyle = "#ffd24a"; c.fill(); c.lineWidth = 1.5; c.strokeStyle = "#3a2a10"; c.stroke(); };
  for (const w of S.wonders || []) { const [x, y] = P(w.x, w.y); star(x, y, (6 + sc) * fz * .8); if ((cv2.clientWidth || 999) > 500) label(M.WONDERS[w.k].name, x, y - (9 + sc) * fz * .8, "#fff0b0", 9 + sc * 1.5); }
  for (const t of S.towns || []) { const [x, y] = P(t.x, t.y); c.beginPath(); c.arc(x, y, (3 + sc) * fz * .8, 0, 6.3); c.fillStyle = "#f0c860"; c.fill(); c.lineWidth = 1.5 * fz; c.strokeStyle = "#2a1a0a"; c.stroke(); label(t.name, x, y - (7 + sc) * fz * .8, "#ffffff", 10 + sc * 1.5); }
  for (const b of S.b) if (b.type === "harbor" && b.done) { const [x, y] = P(b.x + 1.5, b.y + 1); c.fillStyle = "#5cb0e8"; c.fillRect(x - 3, y - 3, 6, 6); c.strokeStyle = "#0a2038"; c.lineWidth = 1.5; c.strokeRect(x - 3, y - 3, 6, 6); }
  for (const bt of S.boats || []) if (bt.st !== "dock") { const [x, y] = P(bt.x, bt.y); c.beginPath(); c.moveTo(x, y - 5); c.lineTo(x + 4, y + 3); c.lineTo(x - 4, y + 3); c.closePath(); c.fillStyle = "#fff"; c.fill(); c.lineWidth = 1.5; c.strokeStyle = "#0a2038"; c.stroke(); }
  if (S.trek) { const lead = S.people.find(q => q.id === S.trek.members[0]); if (lead) { const [x, y] = P(lead.x, lead.y); c.beginPath(); c.arc(x, y, 3 + sc / 2, 0, 6.3); c.fillStyle = "#ff5a44"; c.fill(); c.lineWidth = 1.5; c.strokeStyle = "#2a0a08"; c.stroke(); label("Expedition", x, y - 7 - sc, "#ffb0a0", 9 + sc); } }
  wmWin = { L, ox, oy, sc }; return true;
}
export function wmToWorld(u, v) { if (!wmWin) return null; const { L, ox, oy, sc } = wmWin, a = (u / sc - 1 - (L - 1)) / 2, vv = v / sc; return { x: ox + vv + a, y: oy + vv - a }; }
export function minimapToWorld(u, v) { if (!mmWin) return null; const { L, ox, oy } = mmWin, a = (u - (L - 1)) / 2; return { x: ox + v + a, y: oy + v - a }; }
