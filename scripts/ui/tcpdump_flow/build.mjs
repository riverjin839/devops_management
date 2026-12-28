// TCPDUMP 흐름 도해(frontend/src/components/tcpdump/flow/flow.svg)를 만든다. 배포·CI 에서는 돌지 않고, 그림을 바꿀 때만 손으로 실행한다.
//   ANATOMY_KIT=<anatomy 스킬>/kit node scripts/ui/tcpdump_flow/build.mjs   (Node 22.18+ — flowModel.ts 를 그대로 읽는다)
// 좌표·단계는 flowModel.ts, 움직임은 flowScene.ts. 색은 아래 CSS 의 변수로 라이트·다크를 가른다.
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { LANE, NODE_IN, NODES, POINTS, ROWS, X } from "../../../frontend/src/components/tcpdump/flow/flowModel.ts";

if (!process.env.ANATOMY_KIT) throw new Error("ANATOMY_KIT 에 anatomy 스킬의 kit 폴더를 넣으세요");
const kit = (name) => import(pathToFileURL(resolve(process.env.ANATOMY_KIT, name)).href);
const k = await kit("iso-kit.mjs");
const G = await kit("lathe.mjs");

const WIDTH = 980, HEIGHT = 590;
const PLATE = { x: -196, y: -112, w: 392, d: 208, r: 10 }, PLATE_H = 12, FOOT = 6;
const CON = { x: -98, y: -100, w: 236, d: 9, r: 1.5 }, CON_Z = 6, CON_H = 118;
const P = k.fitProjection([...k.boxCorners(PLATE, -PLATE_H - FOOT, 0), ...k.boxCorners(CON, 0, CON_Z + CON_H)], WIDTH, HEIGHT, { pad: 26, azimuth: 62, elevation: 33 });

const at = (p) => k.iso(p, P);
const S = (paths, style) => k.solidSvg(paths, style);
const L = (d, style) => k.lineSvg(d, style);
const D = (points, style) => k.dotsSvg(points.map(at), style);
const box = (x, y, w, d, z, h, style = {}, r = 1.2, bevel = 0.4) => S(k.slabOf({ x, y, w, d, r }, z, h, P, 3, bevel), { tone: "mid", ...style });
const rod = (x, y, r, z, h, style = {}) => S(k.cylinder(x, y, r, z, h, P, r > 8 ? 48 : 22), { tone: "mid", ...style });
const near = (list) => [...list].sort((a, b) => k.depthOf([a[0], a[1], 0], P) - k.depthOf([b[0], b[1], 0], P));
const screw = (x, y, z, r = 1.5) => L(k.ring(x, y, r, z, P, 14), { tone: "lo" }) + D([[x, y, z]], { size: 0.45 });
const TOP = 3, R = 4.4;

/* 받침대 */
function plate() {
  const out = [`<path class="iso-halo" d="${k.haloOf(PLATE, -PLATE_H - FOOT, PLATE_H, P)}"/>`];
  for (const [x, y] of near([...k.corners(PLATE, 24), [0, PLATE.y + PLATE.d - 24]])) out.push(rod(x, y, 9, -PLATE_H - FOOT, 1.8, { tone: "lo" }), rod(x, y, 7, -PLATE_H - FOOT + 1.8, FOOT - 1.8));
  out.push(S(k.slabOf(PLATE, -PLATE_H, PLATE_H, P, 8, 1.6), { tone: "mid", inner: L(k.sideSeam(PLATE, -8.5, P), { tone: "faint" }) }));
  out.push(L(k.planOutline(k.insetPlan(PLATE, 5), 0, P), { tone: "faint" }));
  out.push(k.corners(PLATE, 12).map(([x, y]) => screw(x, y, 0, 2.6)).join(""));
  const strip = { x: -150, y: PLATE.y + PLATE.d - 17, w: 300, d: 7, r: 1 };
  out.push(S(k.slabOf(strip, 0, 0.6, P, 3), { tone: "lo", crease: "none" }));
  const ticks = k.topTicks(strip.x + 5, strip.x + strip.w - 5, 5, 5, strip.y + 0.2, 0.6, [2, 3.8], P);
  out.push(L(ticks.minor, { tone: "lo" }), L(ticks.major, { tone: "mid" }));
  return out.join("");
}

/* 레일 */
function bed([x0, y0], [x1, y1], live = "") {
  const len = Math.hypot(x1 - x0, y1 - y0), nx = -(y1 - y0) / len, ny = (x1 - x0) / len, w = 7;
  const quad = [[x0 + nx * w, y0 + ny * w], [x0 - nx * w, y0 - ny * w], [x1 - nx * w, y1 - ny * w], [x1 + nx * w, y1 + ny * w]];
  const out = [S(k.extrude(quad, 0, TOP, P), { tone: "mid" })];
  for (const s of [-1, 1]) out.push(L(k.lineOnTop([x0 + nx * 2.6 * s, y0 + ny * 2.6 * s], [x1 + nx * 2.6 * s, y1 + ny * 2.6 * s], TOP, P), { tone: "lo" }));
  const n = Math.floor(len / 13);
  for (let i = 1; i < n; i++) for (const s of [-1, 1]) {
    const f = i / n;
    out.push(D([[x0 + (x1 - x0) * f + nx * 5 * s, y0 + (y1 - y0) * f + ny * 5 * s, TOP]], { size: 0.4, tone: "mid" }));
  }
  return out.join("") + live;
}
function tracks() {
  const out = [];
  out.push(bed([X.load - 12, 0], [X.lb, 0]));
  out.push(bed([X.lb, 0], [NODE_IN, LANE.a]), bed([X.lb, 0], [NODE_IN, LANE.c]));
  out.push(bed([NODE_IN - 4, LANE.a], [X.cup, LANE.a]), bed([X.lb, 0], [X.cup, 0]), bed([NODE_IN - 4, LANE.c], [X.node + 30, LANE.c]));
  const ends = [[X.node + 12, 0, TOP], [X.cup - 9, 0, TOP]];
  out.push(`<g class="tf-loss" data-part="loss">${L(k.segment(ends[0], ends[1], P), { tone: "red" })}${D(ends, { size: 2.2, tone: "hi" })}</g>`);
  // LB 분기 원판
  out.push(S(k.cylinder(X.lb, 0, 17, 0, TOP + 0.8, P, 56, 0.6), { tone: "hi", crease: "lo" }));
  const ticks = k.radialTicks(X.lb, 0, 16, 40, 5, TOP + 0.8, [1.4, 2.6], P);
  out.push(L(ticks.minor, { tone: "lo" }), L(ticks.major, { tone: "mid" }));
  out.push(`<path data-part="turn" class="iso-line" data-tone="hi" d=""/>`);
  // 배수구 — 차단된 호출이 빠지는 곳
  out.push(`<path d="${k.ring(X.drain, 0, 5.6, TOP, P, 32)}" class="tf-hole"/>`, L(k.ring(X.drain, 0, 5.6, TOP, P, 32), { tone: "hi" }), L(k.ring(X.drain, 0, 6.6, TOP, P, 32), { tone: "lo" }));
  out.push(`<g data-part="look" class="tf-look"><path d="${k.ring(X.drain, 0, 8.4, TOP, P, 40)}"/></g>`);
  out.push(`<g data-part="cause" class="tf-cause"><path d="${k.ring(X.drain, 0, 8.4, TOP, P, 40)}"/></g>`);
  // node-c 끝 멈춤쇠
  out.push(box(X.node + 28, LANE.c - 8, 5, 16, 0, 9), D([[X.node + 30.5, LANE.c - 4, 9], [X.node + 30.5, LANE.c + 4, 9]]));
  return out.join("");
}

/* 캡처 지점 = 문형 틀 + 탐침(tcpdump) */
const BEAM = 32, LIFT = 15;
function label(x, y, text) {
  const plan = { x: x - 17, y, w: 34, d: 10, r: 1.4 };
  return S(k.slabOf(plan, 0, 2.2, P, 4, 0.4), { tone: "hi", crease: "lo" }) + D([[x - 14.6, y + 5, 2.2], [x + 14.6, y + 5, 2.2]], { size: 0.45 })
    + k.faceTextSvg(k.topMatrix([x, y + 7.3], 2.2, P, "x"), text, { size: 6.4, tone: "hi", anchor: "middle" });
}
function rack(x, y) {
  const out = [box(x - 14, y, 28, 13, 0, 2, { tone: "lo" }), box(x - 12, y + 1, 24, 11, 2, 25, {}, 1, 0.5)];
  const f = y + 12;
  for (const z of [6, 11.5, 17, 22.5]) {
    out.push(L(k.pathOf([[x - 10, f, z - 1.8], [x + 10, f, z - 1.8], [x + 10, f, z + 1.8], [x - 10, f, z + 1.8]].map(at), true), { tone: "lo" }));
    out.push(D([[x + 7.6, f, z]], { size: 0.7, tone: "hi" }), D([[x - 8, f, z], [x - 5.6, f, z], [x - 3.2, f, z], [x - 0.8, f, z]], { size: 0.4 }));
  }
  return out.join("");
}
function station(name, x, y, { withRack = false } = {}) {
  const back = [], front = [];
  if (withRack) back.push(rack(x, y - 28));
  for (const [list, py] of [[back, y - 12], [front, y + 12]]) {
    list.push(box(x - 5, py - 4, 10, 8, 0, 3), rod(x, py, 3.2, 3, 2), rod(x, py, 2.1, 5, BEAM - 5, { crease: "none" }));
    list.push(L([14, 24].map((z) => k.sideArc(x, py, 2.1, z, P, 10)).join(""), { tone: "faint" }));
    list.push(D([[x - 3.4, py + 2, 3], [x + 3.4, py + 2, 3]], { size: 0.4 }));
  }
  const z0 = TOP + 2 * R + 1;
  const low = rod(x, y, 1.1, z0 + 2, BEAM - z0 + LIFT, { crease: "none", lit: true, tone: "hi" });
  const tip = rod(x, y, 3, z0, 2, { lit: true, tone: "hi" });
  const beam = box(x - 5, y - 16, 10, 32, BEAM, 6, {}, 1.6, 0.6) + D([[x, y - 12.5, BEAM + 6], [x, y + 12.5, BEAM + 6]], { size: 0.5 })
    + rod(x, y, 4.6, BEAM + 6, 2) + rod(x, y, 3.6, BEAM + 8, 9) + L(k.knurl(x, y, 3.6, BEAM + 8, BEAM + 17, 22, P), { tone: "lo" });
  const cap = rod(x, y, 1.1, BEAM + 17, 5, { crease: "none", lit: true, tone: "hi" }) + rod(x, y, 2.8, BEAM + 22, 3, { lit: true, tone: "hi" });
  // 올라간 만큼 드러나는 봉은 몸통 뒤에서 나온다 — 봉을 길게 두고 몸통을 나중에 그린다.
  const riser = rod(x, y, 1.1, BEAM + 17 - LIFT, LIFT + 5, { crease: "none", lit: true, tone: "hi" });
  return {
    back: back.join(""),
    front: `<g data-probe="${name}">${low}${tip}${riser}</g>` + front.join("") + beam + `<g data-probe="${name}">${cap}</g>` + (withRack ? label(x + 25, y + 9, name) : name.startsWith("api") ? "" : label(x, y + 20, name)),
  };
}

/* 보내는 곳 — 구슬 장전기와 명령판 */
function launcher() {
  const x = X.load - 26;
  const c = k.coil(x + 10, X.load - 6, [0, TOP + R], 3, 5, "x", P);
  return box(x - 5, -13, 15, 26, 0, 20, {}, 2, 0.8) + D([[x - 2, -9, 20], [x + 7, -9, 20], [x - 2, 9, 20], [x + 7, 9, 20]], { size: 0.5 })
    + rod(x + 2.5, 0, 4.4, 20, 3.4) + L(k.knurl(x + 2.5, 0, 4.4, 20, 23.4, 26, P), { tone: "lo" })
    + L(k.sideRing([x + 10, 0, TOP + R], 3, "x", P), { tone: "mid" }) + L(c.back, { tone: "lo" }) + L(c.front, { tone: "mid" });
}

/* 확대경 — 배수구를 들여다보는 커널 추적(pwru) */
function scope() {
  const x = X.drain, y = 24, z0 = 12.4, lens = 7.4;
  const foot = box(x - 7, y - 5, 14, 10, 0, 3, {}, 2) + D([[x - 4.8, y + 3, 3], [x + 4.8, y + 3, 3]], { size: 0.5 });
  const post = rod(x, y, 3, 3, 2) + rod(x, y, 2, 5, 23, { crease: "none" }) + L([11, 17].map((z) => k.sideArc(x, y, 2, z, P, 10)).join(""), { tone: "faint" });
  const arm = box(x - 2.2, 0, 4.4, y + 3.6, 20.6, 3.2, {}, 1.4, 0.4) + rod(x, y, 3.6, 23.8, 2) + L(k.knurl(x, y, 3.6, 23.8, 25.8, 20, P), { tone: "lo" });
  const barrel = rod(x, 0, lens, z0, 2.6, { lit: true, tone: "hi" }) + L(k.ring(x, 0, lens - 1.8, z0 + 2.6, P, 32), { tone: "mid" })
    + rod(x, 0, 4, z0 + 2.6, 10) + rod(x, 0, 5, z0 + 12.6, 1.8) + rod(x, 0, 3, z0 + 14.4, 2, { lit: true, tone: "hi" });
  return `<g data-part="scope">${barrel}</g>` + arm + foot + post;
}

/* 차단문 — node-b 와 api-b 사이 */
function gate() {
  const x = X.gate;
  return box(x - 4, -14, 8, 7, 0, 25) + box(x - 1.4, -9, 2.8, 18, TOP, 17, { tone: "hi", crease: "lo" }, 0.4, 0) + L(k.segment([x + 1.4, -9, 9], [x + 1.4, 9, 9], P) + k.segment([x + 1.4, -9, 14], [x + 1.4, 9, 14], P), { tone: "faint" })
    + box(x - 4, 7, 8, 7, 0, 25) + box(x - 4.6, -15, 9.2, 30, 25, 4.4) + rod(x, 0, 3.8, 29.4, 1.6)
    + `<g>${S(G.sphereOf([x, 0, 33.4], 3.2, P), { tone: "hi" })}<circle data-part="lamp" cx="${at([x, 0, 33.4])[0]}" cy="${at([x, 0, 33.4])[1]}" r="${3.2 * P.scale}"/></g>`;
}

/* 파드 */
function pod(y, name) {
  const x = X.cup + 4;
  return box(x - 13, y - 13, 26, 26, 0, 3, { tone: "lo" }, 3) + box(x - 11, y - 11, 22, 22, 3, 19, { tone: "hi", crease: "lo" }, 4, 0.8)
    + S(k.slabOf({ x: x - 7, y: y - 7, w: 14, d: 14, r: 3 }, 22, 2.4, P, 5, 0.5), { tone: "mid" }) + D([[x - 4, y - 4, 24.4], [x + 4, y - 4, 24.4], [x - 4, y + 4, 24.4], [x + 4, y + 4, 24.4]], { size: 0.5 })
    + L(k.planOutline({ x: x - 3, y: y - 3, w: 6, d: 6, r: 1 }, 24.4, P), { tone: "mid" })
    + D([[x - 8, y + 11, 6], [x + 8, y + 11, 6]], { size: 0.5 }) + k.faceTextSvg(k.sideMatrix([x + 1.6, y + 11], 10.5, P, FACE_SIDE), name, { size: 5, tone: "hi", anchor: "middle" });
}

/* 계기판 — 캡처 창 6개 */
const FACE = CON.y + CON.d;
const quad = (x, z, w, h) => k.pathOf([[x, FACE, z], [x + w, FACE, z], [x + w, FACE, z + h], [x, FACE, z + h]].map(at), true);
const faceText = (x, z, text, style, extra = "") => k.faceTextSvg(k.sideMatrix([x, FACE], z, P, FACE_SIDE), text, style).replace("<text", `<text ${extra}`);
let FACE_SIDE = "left";
{ // y 면에서 글자가 +x 로 읽히는 쪽을 고른다
  const m = k.sideMatrix([0, FACE], 50, P, "left").match(/-?[\d.]+(e-?\d+)?/g).map(Number), v = k.axisVector(P, [1, 0, 0]);
  if (m[0] * v[0] + m[1] * v[1] <= 0.5 * Math.hypot(...v) * Math.hypot(m[0], m[1]) || Math.abs(m[0] * v[1] - m[1] * v[0]) > 0.02) FACE_SIDE = "right";
}
const WIN = { w: 70, h: 46, gx: 5, gz: 5 };
function consoleSvg() {
  const out = [box(CON.x + 14, CON.y - 6, 20, 21, 0, CON_Z, {}, 2), box(CON.x + CON.w - 34, CON.y - 6, 20, 21, 0, CON_Z, {}, 2)];
  out.push(S(k.slabOf(CON, CON_Z, CON_H, P, 4, 0.8), { tone: "mid" }));
  POINTS.forEach((name, i) => {
    const x = CON.x + 8 + (i % 3) * (WIN.w + WIN.gx), z = CON_Z + CON_H - 7 - WIN.h - Math.floor(i / 3) * (WIN.h + WIN.gz);
    const rows = Array.from({ length: ROWS }, (_, r) => {
      const y = z + WIN.h - 16.5 - r * 7.4;
      return `<g data-row="${name}:${r}"><path class="tf-pkt" d="${k.segment([x + 5, FACE, y], [x + 14, FACE, y], P)}"/><path class="tf-pkt tf-pkt-dim" d="${k.segment([x + 17, FACE, y], [x + 17 + [36, 30, 40, 33][r], FACE, y], P)}"/></g>`;
    }).join("");
    out.push(`<g data-window="${name}"><path class="tf-win" d="${quad(x, z, WIN.w, WIN.h)}"/><path class="tf-bar" d="${quad(x, z + WIN.h - 10, WIN.w, 10)}"/>`,
      faceText(x + 4, z + WIN.h - 7.6, name, { size: 6.4, tone: "hi" }), faceText(x + WIN.w - 4, z + WIN.h - 7.6, "0", { size: 6.4, tone: "hi", anchor: "end" }, `data-count="${name}"`),
      rows, `<path class="tf-frame" d="${quad(x, z, WIN.w, WIN.h)}"/></g>`);
  });
  out.push(sheet());
  for (const x of [CON.x + 4, CON.x + CON.w - 4]) out.push(D([[x, FACE, CON_Z + 6], [x, FACE, CON_Z + CON_H - 6]], { size: 0.6 }));
  return out.join("");
}

/* 드롭 추적 시트 — 창 6개 자리에 뜬다. 값은 앱의 판정 시트와 같은 뜻이다 */
function sheet() {
  const x = CON.x + 8, w = 3 * WIN.w + 2 * WIN.gx, h = 2 * WIN.h + WIN.gz, z = CON_Z + CON_H - 7 - h, head = 13, row = (h - head) / NODES.length;
  const col = { name: x + 6, syn: x + 54, cilium: x + 86, reason: x + 124, rp: x + 213 };
  const text = (cx, cz, value, extra = "", anchor = "start") => faceText(cx, cz, value, { size: 7, tone: "hi", anchor }, extra);
  const out = [`<path class="tf-win" d="${quad(x, z, w, h)}"/><path class="tf-bar" d="${quad(x, z + h - head, w, head)}"/>`];
  const top = z + h - head + 4;
  out.push(text(col.name, top, "노드"), text(col.syn, top, "SYN"), text(col.cilium, top, "Cilium"), text(col.reason, top, "드롭 사유"), text(col.rp, top, "rp_filter", "", "end"));
  NODES.forEach((name, i) => {
    const bottom = z + h - head - (i + 1) * row, base = bottom + row / 2 - 2.6, hit = name === "node-b", passed = !["node-a", "node-c"].includes(name);
    if (hit) out.push(`<path class="tf-hit" d="${quad(x + 1, bottom + 0.5, w - 2, row - 1)}"/>`);
    out.push(text(col.name, base, name), text(col.syn, base, "0/2", `data-syn="${name}"`));
    if (!passed) return;
    out.push(`<g data-col="cilium">${text(col.cilium, base, "없음")}</g>`,
      `<g data-col="reason"${hit ? ' class="tf-bad"' : ""}>${text(col.reason, base, hit ? "IP_RPFILTER" : "없음")}</g>`,
      `<g data-col="rp"${hit ? ' class="tf-bad"' : ""}>${text(col.rp, base, hit ? "1 / 1" : "0 / 0", "", "end")}</g>`);
  });
  return `<g data-part="sheet" class="tf-sheet">${out.join("")}<path class="tf-frame" d="${quad(x, z, w, h)}"/></g>`;
}

const st = {
  client: station("client", X.client, 0), lb: station("lb", X.lb, 0),
  a: station("node-a", X.node, LANE.a, { withRack: true }), b: station("node-b", X.node, 0, { withRack: true }), c: station("node-c", X.node, LANE.c, { withRack: true }),
  pa: station("api-a", X.pod, LANE.a), pb: station("api-b", X.pod, 0),
};
const slot = (id) => `<g data-slot="${id}"></g>`;
const body = [
  plate(), consoleSvg(), tracks(),
  launcher(), slot("load"), st.client.back, slot("client"), st.client.front,
  slot("g1"), st.lb.back, slot("lb"), st.lb.front,
  slot("g2"), st.a.back, slot("a"), st.a.front, st.b.back, slot("b"), st.b.front, st.c.back, st.c.front,
  slot("g3"), scope(), gate(), st.pa.back, slot("pa"), st.pa.front, st.pb.back, st.pb.front,
  slot("g4"), pod(LANE.a, "api-a"), pod(0, "api-b"),
].join("");
const ball = `<g data-part="ball"><ellipse class="tf-shade" data-part="shade" cx="${at([0, 0, TOP])[0]}" cy="${at([0, 0, TOP])[1]}" rx="${R * 1.05 * P.scale}" ry="${R * 0.55 * P.scale}"/><g data-part="body">${S(G.sphereOf([0, 0, TOP + R], R, P), { tone: "hi", lit: true, className: "tf-ball" })}</g></g>`;

const svg = k.figureSvg({
  width: WIDTH, height: HEIGHT, body: body + ball,
  label: "",
});

/* 색 — 라이트 / .dark */
const pick = (list) => k.ISO_CSS.split("\n").filter((line) => list.some((part) => line.startsWith(part))).join("\n");
const vars = (theme) => {
  const css = k.ISO_CSS, from = css.indexOf(theme === "dark" ? ".iso{" : '.iso[data-theme="light"]{');
  return css.slice(css.indexOf("{", from) + 1, css.indexOf("}", from)).split(/;\s*/)
    .filter((v) => /--anatomy-(paper|face|top|shade|lit|hi|mid|lo|faint|halo|dot|red|weight)/.test(v)).join(";").replace(/\s+/g, " ").trim();
};
const CSS = `
.tcpdump-flow{display:block;width:100%;height:auto;${vars("light")};--anatomy-weight:.6px;--anatomy-lit:#0f6cbd;--anatomy-lit-top:#cfe4fa;--anatomy-lit-shade:#a9cff3;--tf-hole:#33373d;--tf-screen:#272822;--tf-bar:#3a3b33}
.dark .tcpdump-flow{${vars("dark")};--anatomy-lit:#62abf5;--anatomy-lit-top:#1d3a57;--anatomy-lit-shade:#173049;--tf-hole:#0b0f16;--tf-screen:#0b0c0a;--tf-bar:#1c1d18}
.tcpdump-flow path,.tcpdump-flow circle{vector-effect:non-scaling-stroke}
${pick([".iso-fill", ".iso-solid", ".iso-shade", ".iso-top", ".iso-halo", ".iso-line{", ".iso-line[data-tone=", ".iso-dots circle{", ".iso-dots[data-tone="])}
.iso-face-text{fill:var(--anatomy-hi);font-family:ui-monospace,monospace;letter-spacing:.04em}
.tf-ball .iso-fill{fill:var(--anatomy-lit)}
.iso-solid.tf-ball>.iso-shade{fill:var(--anatomy-lit)!important;stroke:none!important}
.iso-solid.tf-ball>.iso-top{fill:color-mix(in srgb,var(--anatomy-lit) 62%,white)!important;stroke:none!important}
.tf-shade{fill:#000;opacity:.22}.tf-hole{fill:var(--tf-hole)}
.tf-win{fill:var(--tf-screen)}.tf-bar{fill:var(--tf-bar)}.tf-frame{fill:none;stroke:var(--anatomy-mid);stroke-width:.8}
[data-window] .iso-face-text,.tf-sheet .iso-face-text{fill:#f8f8f2}
.tf-sheet .tf-bad .iso-face-text{fill:#ff8a80}.tf-hit{fill:none}
[data-cause] .tf-hit{fill:rgb(255 138 128/.18);stroke:var(--anatomy-red);stroke-width:1.6}
.tf-look path,.tf-cause path{fill:none;stroke:var(--anatomy-lit);stroke-width:2.4}.tf-cause path{stroke:var(--anatomy-red);stroke-width:3}
.tf-pkt{stroke:#66d9ef;stroke-width:2.6;stroke-linecap:round}.tf-pkt-dim{stroke:#fd971f;opacity:.75}
.tf-loss path{stroke-width:3}.tf-loss circle{fill:var(--anatomy-red);opacity:1}
[data-part="lamp"]{fill:var(--anatomy-red)}[data-part="turn"]{stroke-width:1.6}
[data-lost] [data-window="api-b"] .tf-frame{stroke:var(--anatomy-red);stroke-width:2}
[data-lost] [data-count="api-b"]{fill:#ff8a80}
@media(max-width:640px){.tf-pkt{stroke-width:1.2}.tf-loss path{stroke-width:1.8}}`;

const view = [...at([0, 0, 0]), ...k.axisVector(P, [1, 0, 0]), ...k.axisVector(P, [0, 1, 0]), k.axisVector(P, [0, 0, 1])[1], TOP, LIFT]
  .map((v) => +v.toFixed(5)).join(" ");
const out = svg.replace(/^<svg[^>]*>/, `<svg class="tcpdump-flow" viewBox="0 0 ${WIDTH} ${HEIGHT}" data-view="${view}"><style>${CSS}\n</style>`);
writeFileSync(new URL("../../../frontend/src/components/tcpdump/flow/flow.svg", import.meta.url), out + "\n");
console.log(`flow.svg ${(out.length / 1024) | 0}KB`);
