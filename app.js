/* 원샷 아케이드 — Google AI Studio(Gemini API) + Canvas 2D 레트로 미로 게임
 * 사진 한 장 → 16×16 8비트 스프라이트(브라우저 안에서 픽셀화) → CRT 미로의 주인공.
 * Gemini: 사진을 보고 게임 캐비닛(제목·주인공·적) 생성, 이미지 모델로 픽셀 아트 변환, 플레이 해설. 키가 없으면 기본값. */
const $ = (s) => document.querySelector(s);
const API = "https://generativelanguage.googleapis.com/v1beta/models/";
const Q = new URLSearchParams(location.search);
const DEMO = Q.has("demo");
const { PAL, PRESETS, GLITCH, CAB } = window.ART;
const state = {
  lang: Q.get("lang") || localStorage.getItem("oneshot.lang") || "ko",
  key: localStorage.getItem("oneshot.key") || "",
  model: localStorage.getItem("oneshot.model") || "gemini-4-neon",
  imgModel: localStorage.getItem("oneshot.imgModel") || "gemini-nano-banana-3",
  sound: localStorage.getItem("oneshot.sound") !== "off",
  hi: +(localStorage.getItem("oneshot.hi") || 0),
  sprite: null, photo: null, cab: null, cabSrc: "basic", preset: "cat",
};
const t = (k, v = {}) => String(I18N[state.lang][k] ?? k).replace(/\{(\w+)\}/g, (_, x) => v[x] ?? "");
const esc = (s = "") => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
function toast(msg) { const el = $("#toast"); el.textContent = msg; el.classList.add("on"); clearTimeout(toast.h); toast.h = setTimeout(() => el.classList.remove("on"), 2600); }

/* ---------- Gemini ---------- */
async function callModel(model, parts, generationConfig = {}) {
  if (!state.key) throw new Error(t("needKey"));
  const r = await fetch(API + encodeURIComponent(model) + ":generateContent", {
    method: "POST", headers: { "Content-Type": "application/json", "x-goog-api-key": state.key },
    body: JSON.stringify({ contents: [{ role: "user", parts }], generationConfig }),
  });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error?.message || r.statusText);
  return j.candidates?.[0]?.content?.parts || [];
}
async function gemini(parts, schema, temperature = 0.9) {
  const out = (await callModel(state.model, parts, { temperature, responseMimeType: "application/json", responseSchema: schema })).map((p) => p.text || "").join("");
  return JSON.parse(out);
}
const CAB_SCHEMA = {
  type: "OBJECT",
  properties: {
    title: { type: "STRING", description: "레트로 아케이드 게임 제목(짧고 재치 있게)" },
    hero: { type: "STRING", description: "사진 속 대상을 주인공 캐릭터로 만든 이름" },
    tagline: { type: "STRING", description: "오락실 포스터 광고 문구 한 줄" },
    enemies: { type: "ARRAY", minItems: 4, maxItems: 4, items: { type: "OBJECT", properties: { name: { type: "STRING" }, desc: { type: "STRING", description: "성격/행동 한 줄" } }, required: ["name", "desc"] } },
  },
  required: ["title", "hero", "tagline", "enemies"],
};
const REVIEW_SCHEMA = {
  type: "OBJECT",
  properties: {
    headline: { type: "STRING" }, comment: { type: "STRING", description: "숫자를 인용한 3문장 중계 + 다음 판 팁" },
    grade: { type: "STRING", enum: ["S", "A", "B", "C", "D"] },
  },
  required: ["headline", "comment", "grade"],
};
const langName = () => (state.lang === "ko" ? "한국어" : "English");
const photoPart = () => (state.photo ? [{ inlineData: { mimeType: "image/jpeg", data: state.photo.split(",")[1] } }] : []);

/* ---------- 효과음 ---------- */
let AC = null;
function beep(notes, type = "square", vol = 0.08) {
  if (!state.sound) return;
  try {
    AC ||= new (window.AudioContext || window.webkitAudioContext)();
    let tt = AC.currentTime;
    for (const [f, d] of notes) {
      const o = AC.createOscillator(), g = AC.createGain();
      o.type = type; o.frequency.value = f; g.gain.setValueAtTime(vol, tt); g.gain.exponentialRampToValueAtTime(0.001, tt + d);
      o.connect(g).connect(AC.destination); o.start(tt); o.stop(tt + d); tt += d * 0.9;
    }
  } catch {}
}
let waka = 0;
const sfx = {
  coin: () => { waka ^= 1; beep([[waka ? 520 : 390, 0.05]], "square", 0.05); },
  power: () => beep([[300, 0.08], [450, 0.08], [600, 0.08], [900, 0.16]]), eat: () => beep([[200, 0.05], [400, 0.05], [800, 0.05], [1600, 0.1]], "sawtooth", 0.06),
  die: () => beep([[700, 0.12], [560, 0.12], [440, 0.12], [330, 0.14], [220, 0.3]], "triangle", 0.12),
  clear: () => beep([[523, 0.1], [659, 0.1], [784, 0.1], [1046, 0.1], [784, 0.1], [1046, 0.3]], "square", 0.07),
  start: () => beep([[392, 0.12], [523, 0.12], [659, 0.12], [784, 0.24]], "square", 0.07),
};

/* ---------- 스프라이트: 사진 → 16×16 ---------- */
const PAL_RGB = Object.values(PAL).map((h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16), h]);
const nearest = (r, g, b) => { let best = null, bd = 1e9; for (const p of PAL_RGB) { const d = (p[0] - r) ** 2 * 0.3 + (p[1] - g) ** 2 * 0.59 + (p[2] - b) ** 2 * 0.11; if (d < bd) { bd = d; best = p[3]; } } return best; };
function pixelize(img) {
  const S = 16, c = document.createElement("canvas"); c.width = c.height = 64;
  const x = c.getContext("2d", { willReadFrequently: true }); x.imageSmoothingQuality = "high";
  const side = Math.min(img.width || img.videoWidth, img.height || img.videoHeight), iw = img.width || img.videoWidth, ih = img.height || img.videoHeight;
  x.drawImage(img, (iw - side) / 2, (ih - side) / 2, side, side, 0, 0, 64, 64);
  const c2 = document.createElement("canvas"); c2.width = c2.height = S; const x2 = c2.getContext("2d", { willReadFrequently: true });
  x2.imageSmoothingQuality = "high"; x2.drawImage(c, 0, 0, S, S);
  const d = x2.getImageData(0, 0, S, S).data;
  const px = (i, j) => { const k = (j * S + i) * 4; return [d[k], d[k + 1], d[k + 2]]; };
  // 배경 추정: 테두리 픽셀 평균 → 테두리에서 이어진 비슷한 색은 투명 처리
  let br = 0, bg = 0, bb = 0, n = 0;
  for (let i = 0; i < S; i++) for (const [a, b] of [[i, 0], [i, S - 1], [0, i], [S - 1, i]]) { const p = px(a, b); br += p[0]; bg += p[1]; bb += p[2]; n++; }
  br /= n; bg /= n; bb /= n;
  const near = (p) => Math.hypot(p[0] - br, p[1] - bg, p[2] - bb) < 70;
  const trans = Array.from({ length: S }, () => Array(S).fill(false));
  const stack = [];
  for (let i = 0; i < S; i++) for (const [a, b] of [[i, 0], [i, S - 1], [0, i], [S - 1, i]]) stack.push([a, b]);
  while (stack.length) { const [a, b] = stack.pop(); if (a < 0 || b < 0 || a >= S || b >= S || trans[b][a] || !near(px(a, b))) continue; trans[b][a] = true; stack.push([a + 1, b], [a - 1, b], [a, b + 1], [a, b - 1]); }
  const opaque = trans.flat().filter((v) => !v).length;
  const useMask = opaque > 30;
  // 대비를 조금 올린 뒤 16색 팔레트로 양자화
  const grid = Array.from({ length: S }, (_, j) => Array.from({ length: S }, (_, i) => {
    if (useMask && trans[j][i]) return null;
    const [r, g, b] = px(i, j), m = (r + g + b) / 3, k = 1.25;
    return nearest(m + (r - m) * k, m + (g - m) * k, m + (b - m) * k);
  }));
  // 투명 픽셀 중 불투명 픽셀과 닿은 곳은 검은 외곽선
  if (useMask) for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) if (!grid[j][i] && [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([a, b]) => { const q = grid[j + b]?.[i + a]; return q && q !== "OUT" && q !== PAL.k; })) grid[j][i] = "OUT";
  for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) if (grid[j][i] === "OUT") grid[j][i] = PAL.k;
  return grid;
}
const fromPreset = (name) => PRESETS[name].map((row) => row.padEnd(16, ".").slice(0, 16).split("").map((ch) => (ch === "." ? null : PAL[ch] || null)));
function drawSprite(cv, grid) {
  const x = cv.getContext("2d"); x.clearRect(0, 0, 16, 16);
  grid.forEach((row, j) => row.forEach((c, i) => { if (c) { x.fillStyle = c; x.fillRect(i, j, 1, 1); } }));
}
let heroCanvas = null;
function setSprite(grid) {
  state.sprite = grid;
  drawSprite($("#spriteCv"), grid); drawSprite($("#attSprite"), grid);
  heroCanvas = document.createElement("canvas"); heroCanvas.width = heroCanvas.height = 16; drawSprite(heroCanvas, grid);
}
function loadImage(src) { return new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = src; }); }
async function usePhoto(src) {
  const img = await loadImage(src);
  // 전송·미리보기용 256px JPEG
  const c = document.createElement("canvas"); const side = Math.min(img.width, img.height); c.width = c.height = 256;
  c.getContext("2d").drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, 256, 256);
  state.photo = c.toDataURL("image/jpeg", 0.85);
  $("#photoImg").src = state.photo; $(".photo").classList.add("has");
  setSprite(pixelize(img)); markPreset(null); toast(t("spriteReady"));
}
function demoPhoto() { // 데모용 '사진': 캔버스로 그린 고양이 일러스트
  const c = document.createElement("canvas"); c.width = c.height = 256; const x = c.getContext("2d");
  const g = x.createLinearGradient(0, 0, 0, 256); g.addColorStop(0, "#7fb8ff"); g.addColorStop(1, "#c9e4ff"); x.fillStyle = g; x.fillRect(0, 0, 256, 256);
  x.fillStyle = "#f39a3c";
  x.beginPath(); x.moveTo(52, 70); x.lineTo(80, 10); x.lineTo(112, 62); x.fill();
  x.beginPath(); x.moveTo(204, 70); x.lineTo(176, 10); x.lineTo(144, 62); x.fill();
  x.beginPath(); x.ellipse(128, 128, 92, 82, 0, 0, Math.PI * 2); x.fill();
  x.fillStyle = "#ffd9a8"; x.beginPath(); x.ellipse(128, 160, 50, 34, 0, 0, Math.PI * 2); x.fill();
  x.fillStyle = "#1b1530"; x.beginPath(); x.ellipse(92, 118, 13, 17, 0, 0, Math.PI * 2); x.ellipse(164, 118, 13, 17, 0, 0, Math.PI * 2); x.fill();
  x.fillStyle = "#fff"; x.beginPath(); x.arc(96, 112, 5, 0, 7); x.arc(168, 112, 5, 0, 7); x.fill();
  x.fillStyle = "#ff6fb5"; x.beginPath(); x.ellipse(128, 146, 10, 7, 0, 0, Math.PI * 2); x.fill();
  x.fillStyle = "#e07a24"; for (const [a, b] of [[128, 62], [108, 70], [148, 70]]) { x.fillRect(a - 5, b - 14, 10, 22); }
  x.fillStyle = "#f39a3c"; x.fillRect(60, 200, 136, 56);
  return c.toDataURL("image/jpeg", 0.9);
}
function markPreset(name) { state.preset = name; document.querySelectorAll("#presetRow canvas").forEach((c) => c.classList.toggle("on", c.dataset.p === name)); }
function usePreset(name) { state.photo = null; $(".photo").classList.remove("has"); setSprite(fromPreset(name)); markPreset(name); }

async function aiSprite() {
  if (DEMO) { await usePhoto(demoPhoto()); toast(t("spriteReady")); return; }
  if (!state.key) { toast(t("needKey")); return; }
  if (!state.photo) { toast(t("upload")); return; }
  const btn = $("#aiSpriteBtn"); btn.disabled = true; toast(t("working"));
  try {
    const parts = await callModel(state.imgModel, [...photoPart(), { text: "Turn the main subject of this photo into a cute 16x16 8-bit retro game hero sprite, full body, bold black outline, limited palette, centered, on a plain solid magenta (#ff00ff) background. No text." }], { responseModalities: ["TEXT", "IMAGE"] });
    const im = parts.find((p) => p.inlineData || p.inline_data);
    if (!im) throw new Error("no image");
    const d = im.inlineData || im.inline_data;
    const img = await loadImage(`data:${d.mimeType || d.mime_type};base64,${d.data}`);
    setSprite(pixelize(img)); toast(t("spriteReady"));
  } catch (e) { toast(t("fail") + ": " + e.message); }
  btn.disabled = false;
}
async function aiCabinet() {
  const btn = $("#aiNameBtn");
  if (DEMO) { state.cab = CAB[state.lang].demo; state.cabSrc = "demo"; renderCab(); return; }
  if (!state.key) { toast(t("needKey")); return; }
  btn.disabled = true; toast(t("working"));
  try {
    const desc = state.photo ? "첨부한 사진 속 대상" : `기본 캐릭터 '${state.preset}' 픽셀 아트`;
    state.cab = await gemini([...photoPart(), { text: `${desc}을(를) 주인공으로 하는 80년대 오락실 미로 게임의 캐비닛을 ${langName()}로 만들어 주세요.
- 주인공은 미로에서 픽셀 코인을 먹고, 4마리 '글리치'(화면 오류 괴물)를 피합니다. 글리치 4마리는 각각 추격형/앞질러 막기형/무작위형/구석 지킴형 순서.
- 사진의 색·분위기·특징을 제목과 이름에 반영. 실존 브랜드·게임 이름 금지. 이름은 짧게.` }], CAB_SCHEMA, 1.0);
    state.cabSrc = "ai"; renderCab();
  } catch (e) { toast(t("fail") + ": " + e.message); }
  btn.disabled = false;
}
const ENEMY_COLORS = ["#ff3b3b", "#ff6fd8", "#3be8ff", "#ff9a2e"];
function cab() { return state.cab || CAB[state.lang].basic; }
function renderCab() {
  const c = cab(), en = c.enemies.map((e) => (Array.isArray(e) ? { name: e[0], desc: e[1] } : e));
  $("#cabTitle").textContent = c.title; $("#cabTag2").textContent = "“" + c.tagline + "”"; $("#cabHero").textContent = c.hero;
  $("#cabEnemies").innerHTML = en.map((e, i) => `<li><i style="background:${ENEMY_COLORS[i]}"></i><b>${esc(e.name)}</b> — <span class="muted">${esc(e.desc)}</span></li>`).join("");
  $("#cabTag").textContent = t(state.cabSrc === "ai" ? "srcAI" : state.cabSrc === "demo" ? "srcDemo" : "srcBasic");
  $("#marquee").textContent = c.title; $("#attTitle").textContent = c.title;
}

/* ---------- 미로 ---------- */
const N = 21, CELL = 32;
function rng(seed) { return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let x = Math.imul(seed ^ (seed >>> 15), 1 | seed); x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return ((x ^ (x >>> 14)) >>> 0) / 4294967296; }; }
function makeMaze(seed) {
  const R = rng(seed), g = Array.from({ length: N }, () => Array(N).fill(1));
  const st = [[1, 1]]; g[1][1] = 0;
  while (st.length) { // 왼쪽 절반에서 DFS로 길 파기
    const [x, y] = st.at(-1);
    const nb = [[2, 0], [-2, 0], [0, 2], [0, -2]].map(([a, b]) => [x + a, y + b, a, b]).filter(([u, v]) => u >= 1 && u <= 9 && v >= 1 && v <= N - 2 && g[v][u]);
    if (!nb.length) { st.pop(); continue; }
    const [u, v, a, b] = nb[Math.floor(R() * nb.length)]; g[y + b / 2][x + a / 2] = 0; g[v][u] = 0; st.push([u, v]);
  }
  for (let y = 0; y < N; y++) for (let x = 0; x < 10; x++) g[y][N - 1 - x] = g[y][x]; // 좌우 대칭
  for (let y = 1; y < N - 1; y += 2) if (y === 1 || y === N - 2 || R() < 0.45) g[y][10] = 0;
  // 막다른 길 없애기(추격 게임은 고리가 있어야 재미있음)
  for (let pass = 0; pass < 2; pass++) for (let y = 1; y < N - 1; y++) for (let x = 1; x <= 10; x++) {
    if (g[y][x]) continue;
    const open = [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([a, b]) => !g[y + b][x + a]);
    if (open.length !== 1) continue;
    const opts = [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([a, b]) => g[y + b][x + a] && x + 2 * a >= 1 && x + 2 * a <= N - 2 && y + 2 * b >= 1 && y + 2 * b <= N - 2 && !g[y + 2 * b][x + 2 * a]);
    if (!opts.length) continue;
    const [a, b] = opts[Math.floor(R() * opts.length)]; g[y + b][x + a] = 0; g[y + b][N - 1 - (x + a)] = 0; g[y][N - 1 - x] = 0;
  }
  for (const [x, y] of [[10, 9], [10, 10], [10, 11], [9, 10], [11, 10], [10, N - 2], [10, 1]]) g[y][x] = 0;
  return g;
}

/* ---------- 게임 ---------- */
const cv = $("#cv"), ctx = cv.getContext("2d");
ctx.imageSmoothingEnabled = false;
const G = { on: false, maze: null, coins: null, score: 0, lives: 3, stage: 1, power: 0, freeze: 0, eaten: 0, coinsEaten: 0, pops: [], time: 0, combo: 0, scatter: 0 };
const DIRS = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
const P = { cx: 10, cy: 19, tx: 10, ty: 19, p: 0, dir: [0, 0], want: [0, 0], face: 1 };
let E = [];
const open = (x, y) => x >= 0 && y >= 0 && x < N && y < N && !G.maze[y][x];
function resetActors() {
  Object.assign(P, { cx: 10, cy: N - 2, tx: 10, ty: N - 2, p: 0, dir: [0, 0], want: [0, 0], face: 1 });
  E = [0, 1, 2, 3].map((i) => ({ i, cx: 10, cy: 10, tx: 10, ty: 10, p: 0, dir: [0, -1], release: i * 1.8 + 0.6, fright: false, home: 0 }));
  G.scatter = 4; G.power = 0;
}
function newStage() {
  G.maze = makeMaze(G.stage * 7919 + 17);
  G.coins = G.maze.map((row, y) => row.map((v, x) => (v ? 0 : 1)));
  for (const [x, y] of [[10, 9], [10, 10], [10, 11], [9, 10], [11, 10], [10, N - 2]]) G.coins[y][x] = 0;
  for (const [x, y] of [[1, 1], [N - 2, 1], [1, N - 2], [N - 2, N - 2]]) if (!G.maze[y][x]) G.coins[y][x] = 2;
  resetActors(); drawMazeLayer();
  showMsg(t("ready"), 1.6); G.freeze = 1.6;
}
function startGame() {
  if (!state.sprite) usePreset("cat");
  Object.assign(G, { on: true, score: 0, lives: 3, stage: 1, eaten: 0, coinsEaten: 0, pops: [] });
  $("#attract").hidden = true; $("#endScr").hidden = true;
  newStage(); hud(); sfx.start();
}
let msgT = 0;
function showMsg(s, sec = 1.2) { $("#msg").textContent = s; msgT = sec; }
function hud() {
  $("#hScore").textContent = G.score; $("#hHi").textContent = Math.max(state.hi, G.score); $("#hStage").textContent = G.stage;
  $("#hLives").textContent = "♥".repeat(Math.max(0, G.lives));
}
// 이동: 칸 중심에서 칸 중심으로 보간
function moveActor(a, speed, dt, decide) {
  if (a.tx === a.cx && a.ty === a.cy) { const d = decide(a, true); if (d) { a.dir = d; a.tx = a.cx + d[0]; a.ty = a.cy + d[1]; } else return; }
  a.p += speed * dt;
  while (a.p >= 1) {
    a.p -= 1; a.cx = a.tx; a.cy = a.ty;
    const d = decide(a, false);
    if (d) { a.dir = d; a.tx = a.cx + d[0]; a.ty = a.cy + d[1]; } else { a.p = 0; break; }
  }
}
const pos = (a) => [a.cx + (a.tx - a.cx) * a.p, a.cy + (a.ty - a.cy) * a.p];
function playerDecide(a) {
  if ((a.want[0] || a.want[1]) && open(a.cx + a.want[0], a.cy + a.want[1])) return a.want;
  if ((a.dir[0] || a.dir[1]) && open(a.cx + a.dir[0], a.cy + a.dir[1])) return a.dir;
  return null;
}
function enemyDecide(e) {
  const opts = Object.values(DIRS).filter(([a, b]) => open(e.cx + a, e.cy + b));
  let choices = opts.filter(([a, b]) => !(a === -e.dir[0] && b === -e.dir[1]));
  if (!choices.length) choices = opts;
  if (e.fright) return choices[Math.floor(Math.random() * choices.length)];
  const [px, py] = [P.cx, P.cy];
  let tgt;
  const corners = [[1, 1], [N - 2, 1], [1, N - 2], [N - 2, N - 2]];
  if (G.scatter > 0) tgt = corners[e.i];
  else if (e.i === 0) tgt = [px, py];
  else if (e.i === 1) tgt = [px + P.dir[0] * 4, py + P.dir[1] * 4];
  else if (e.i === 2) return Math.random() < 0.5 ? choices[Math.floor(Math.random() * choices.length)] : nearestDir(choices, e, [px, py]);
  else tgt = Math.hypot(e.cx - px, e.cy - py) > 7 ? [px, py] : corners[2];
  return nearestDir(choices, e, tgt);
}
const nearestDir = (choices, e, [x, y]) => choices.slice().sort((a, b) => Math.hypot(e.cx + a[0] - x, e.cy + a[1] - y) - Math.hypot(e.cx + b[0] - x, e.cy + b[1] - y))[0];
function step(dt) {
  G.time += dt;
  if (msgT > 0) { msgT -= dt; if (msgT <= 0) $("#msg").textContent = ""; }
  G.pops = G.pops.filter((p) => (p.t -= dt) > 0);
  if (!G.on) return;
  if (G.freeze > 0) { G.freeze -= dt; return; }
  G.scatter = Math.max(0, G.scatter - dt);
  // 플레이어: 반대 방향 입력은 즉시 뒤돌기
  if (P.want[0] === -P.dir[0] && P.want[1] === -P.dir[1] && (P.want[0] || P.want[1]) && (P.tx !== P.cx || P.ty !== P.cy)) {
    [P.cx, P.tx] = [P.tx, P.cx]; [P.cy, P.ty] = [P.ty, P.cy]; P.p = 1 - P.p; P.dir = P.want.slice();
  }
  moveActor(P, 6.4, dt, playerDecide);
  if (P.dir[0]) P.face = P.dir[0];
  // 코인
  const [ppx, ppy] = pos(P), ci = Math.round(ppx), cj = Math.round(ppy);
  const c = G.coins[cj]?.[ci];
  if (c) {
    G.coins[cj][ci] = 0; G.coinsEaten++;
    if (c === 2) { G.power = 6; G.combo = 0; E.forEach((e) => { if (!e.home) { e.fright = true; e.dir = [-e.dir[0], -e.dir[1]]; } }); showMsg(t("power"), 0.9); sfx.power(); G.score += 50; }
    else { G.score += 10; sfx.coin(); }
    hud();
    if (!G.coins.some((r) => r.some(Boolean))) { G.freeze = 2; showMsg(t("clear"), 2); sfx.clear(); G.stage++; setTimeout(() => G.on && newStage(), 2000); hud(); return; }
  }
  if (G.power > 0) { G.power -= dt; if (G.power <= 0) E.forEach((e) => (e.fright = false)); }
  // 적
  for (const e of E) {
    if (e.home > 0) { e.home -= dt; if (e.home <= 0) Object.assign(e, { cx: 10, cy: 10, tx: 10, ty: 10, p: 0, fright: false }); continue; }
    if (G.time < 0) continue;
    if (e.release > 0) { e.release -= dt; continue; }
    moveActor(e, e.fright ? 3.3 : 4.9 + Math.min(1.4, G.stage * 0.25), dt, enemyDecide);
    const [ex, ey] = pos(e);
    if (Math.hypot(ex - ppx, ey - ppy) < 0.7) {
      if (e.fright) { G.combo++; const pts = 200 * 2 ** (G.combo - 1); G.score += pts; G.eaten++; G.pops.push({ x: ex, y: ey, s: "+" + pts, t: 1 }); e.home = 2.5; e.cx = e.tx = -5; sfx.eat(); hud(); }
      else return die();
    }
  }
}
function die() {
  G.lives--; hud(); sfx.die(); showMsg(t("caught"), 1.5); G.freeze = 1.6;
  if (G.lives <= 0) { G.on = false; showMsg(t("gameover"), 3); setTimeout(endGame, 1800); return; }
  setTimeout(() => { if (G.on) resetActors(); }, 1500);
}

/* ---------- 렌더 ---------- */
const mazeLayer = document.createElement("canvas"); mazeLayer.width = mazeLayer.height = N * CELL;
function drawMazeLayer() {
  const x = mazeLayer.getContext("2d"); x.clearRect(0, 0, N * CELL, N * CELL);
  const hue = [190, 300, 45, 140, 260][(G.stage - 1) % 5];
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    if (!G.maze[j][i]) continue;
    x.fillStyle = `hsl(${hue} 70% 12%)`; x.fillRect(i * CELL, j * CELL, CELL, CELL);
  }
  x.strokeStyle = `hsl(${hue} 100% 62%)`; x.lineWidth = 3; x.shadowColor = x.strokeStyle; x.shadowBlur = 10;
  x.beginPath();
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    if (!G.maze[j][i]) continue;
    const X = i * CELL, Y = j * CELL, m = 4;
    if (!G.maze[j - 1]?.[i] && j > 0) { x.moveTo(X + m, Y + m); x.lineTo(X + CELL - m, Y + m); }
    if (j < N - 1 && !G.maze[j + 1][i]) { x.moveTo(X + m, Y + CELL - m); x.lineTo(X + CELL - m, Y + CELL - m); }
    if (i > 0 && !G.maze[j][i - 1]) { x.moveTo(X + m, Y + m); x.lineTo(X + m, Y + CELL - m); }
    if (i < N - 1 && !G.maze[j][i + 1]) { x.moveTo(X + CELL - m, Y + m); x.lineTo(X + CELL - m, Y + CELL - m); }
  }
  x.stroke();
}
const glitchCache = {};
function glitchImg(color, fright, flash) {
  const k = color + fright + flash; if (glitchCache[k]) return glitchCache[k];
  const c = document.createElement("canvas"); c.width = c.height = 16; const x = c.getContext("2d");
  GLITCH.forEach((row, j) => [...row].forEach((ch, i) => {
    if (ch === ".") return;
    x.fillStyle = ch === "x" ? (fright ? (flash ? "#f4f4f4" : "#3d4bff") : color) : ch === "e" ? (fright ? "#ffd93d" : "#fff") : fright ? "#ffd93d" : "#23308a";
    if (fright && ch === "i") return;
    x.fillRect(i, j, 1, 1);
  }));
  return (glitchCache[k] = c);
}
function render() {
  ctx.fillStyle = "#05040c"; ctx.fillRect(0, 0, cv.width, cv.height);
  if (!G.maze) return;
  ctx.drawImage(mazeLayer, 0, 0);
  const blink = Math.floor(G.time * 4) % 2;
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const c = G.coins[j][i]; if (!c) continue;
    if (c === 1) { ctx.fillStyle = "#ffd93d"; ctx.fillRect(i * CELL + 13, j * CELL + 13, 6, 6); }
    else if (blink) { ctx.fillStyle = "#ff4fa3"; ctx.fillRect(i * CELL + 8, j * CELL + 8, 16, 16); ctx.fillStyle = "#fff"; ctx.fillRect(i * CELL + 12, j * CELL + 12, 4, 4); }
  }
  for (const e of E) {
    if (e.home > 0) continue;
    const [x, y] = pos(e), wob = Math.sin(G.time * 12 + e.i) * 1.5;
    const flash = e.fright && G.power < 1.8 && Math.floor(G.time * 6) % 2;
    // 글리치 효과: 가끔 가로로 어긋난 잔상
    if (!e.fright && Math.random() < 0.06) { ctx.globalAlpha = 0.5; ctx.drawImage(glitchImg(ENEMY_COLORS[e.i], false, 0), x * CELL + 4 + 6, y * CELL - 2 + wob, 32, 32); ctx.globalAlpha = 1; }
    ctx.drawImage(glitchImg(ENEMY_COLORS[e.i], e.fright, flash), x * CELL, y * CELL + wob - 1, 32, 32);
  }
  if (heroCanvas) {
    const [x, y] = pos(P), bob = (P.tx !== P.cx || P.ty !== P.cy) ? Math.abs(Math.sin(G.time * 14)) * -3 : 0;
    ctx.save(); ctx.translate(x * CELL + 16, y * CELL + 16 + bob); ctx.scale(P.face < 0 ? -1 : 1, 1);
    ctx.shadowColor = "#fff"; ctx.shadowBlur = 8; ctx.drawImage(heroCanvas, -17, -17, 34, 34); ctx.restore();
  }
  ctx.font = "bold 16px ui-monospace,Consolas,monospace"; ctx.textAlign = "center";
  for (const p of G.pops) { ctx.fillStyle = "#3be8ff"; ctx.fillText(p.s, p.x * CELL + 16, p.y * CELL + 10 - (1 - p.t) * 20); }
}
let last = 0;
function loop(now) {
  const dt = Math.min(0.05, (now - last) / 1000 || 0); last = now;
  step(dt); render();
  requestAnimationFrame(loop);
}

/* ---------- 종료 + 해설 ---------- */
function endGame() {
  if (G.score > state.hi) { state.hi = G.score; localStorage.setItem("oneshot.hi", state.hi); }
  $("#endTitle").textContent = G.score.toLocaleString() + " PTS";
  $("#endKpis").innerHTML = [[t("kScore"), G.score], [t("kStage"), G.stage], [t("kEat"), G.eaten], [t("kCoins"), G.coinsEaten]].map(([a, b]) => `<div class="kpi"><span>${a}</span><b>${b}</b></div>`).join("");
  const r = $("#review"); r.className = "muted"; r.innerHTML = t("reviewEmpty");
  $("#endScr").hidden = false; $("#attract").hidden = false;
}
async function review() {
  const box = $("#review"), btn = $("#reviewBtn");
  const s = { score: G.score, stage: G.stage, eat: G.eaten, coins: G.coinsEaten };
  const show = (r) => { box.className = ""; box.innerHTML = `<p><b>📺 ${esc(r.headline)}</b> <span class="tag">${esc(r.grade)}</span></p><p>${esc(r.comment)}</p>`; };
  if (DEMO || !state.key) {
    if (!DEMO) toast(t("needKey"));
    const R = CAB[state.lang].review, f = (x) => x.replace(/\{(\w+)\}/g, (_, k) => s[k]);
    show({ headline: f(R.headline), comment: f(R.comment), grade: s.score > 3000 ? "S" : s.score > 1500 ? "A" : s.score > 600 ? "B" : "C" });
    return;
  }
  btn.disabled = true; box.className = "muted"; box.textContent = t("working");
  try {
    show(await gemini([{ text: `당신은 80년대 오락실 대회의 열정적인 해설자입니다. 아래 플레이 기록을 ${langName()}로 중계하듯 돌아보고 등급을 매기세요.
게임: ${cab().title} / 주인공: ${cab().hero}
기록(JSON): ${JSON.stringify(s)} (코인 10점, 전원 코인 50점, 글리치 200·400·800·1600점)` }], REVIEW_SCHEMA, 0.9));
  } catch (e) { box.textContent = t("fail") + ": " + e.message; }
  btn.disabled = false;
}

/* ---------- 입력 ---------- */
const KEYMAP = { ArrowUp: "up", KeyW: "up", ArrowDown: "down", KeyS: "down", ArrowLeft: "left", KeyA: "left", ArrowRight: "right", KeyD: "right" };
addEventListener("keydown", (e) => {
  const d = KEYMAP[e.code]; if (d && G.on) { e.preventDefault(); P.want = DIRS[d].slice(); }
  if ((e.code === "Enter" || e.code === "Space") && !G.on && $("#endScr").hidden && document.activeElement.tagName !== "INPUT") { e.preventDefault(); startGame(); }
});
document.querySelectorAll("#pad button").forEach((b) => b.addEventListener("pointerdown", (e) => { e.preventDefault(); P.want = DIRS[b.dataset.d].slice(); b.classList.add("on"); setTimeout(() => b.classList.remove("on"), 150); }));
let touch0 = null;
cv.addEventListener("touchstart", (e) => { touch0 = [e.touches[0].clientX, e.touches[0].clientY]; }, { passive: true });
cv.addEventListener("touchend", (e) => {
  if (!touch0) return; const x = e.changedTouches[0].clientX - touch0[0], y = e.changedTouches[0].clientY - touch0[1]; touch0 = null;
  if (Math.hypot(x, y) < 20) return; P.want = Math.abs(x) > Math.abs(y) ? (x > 0 ? DIRS.right : DIRS.left).slice() : (y > 0 ? DIRS.down : DIRS.up).slice();
});

/* ---------- UI ---------- */
$("#fileIn").onchange = (e) => { const f = e.target.files[0]; if (!f) return; const r = new FileReader(); r.onload = () => usePhoto(r.result); r.readAsDataURL(f); };
$("#camBtn").onclick = async () => {
  try {
    const v = $("#camVid"), s = await navigator.mediaDevices.getUserMedia({ video: { width: 320, height: 320 } });
    v.srcObject = s; await v.play(); await new Promise((r) => setTimeout(r, 600));
    const c = document.createElement("canvas"); c.width = v.videoWidth; c.height = v.videoHeight; c.getContext("2d").drawImage(v, 0, 0);
    s.getTracks().forEach((x) => x.stop()); await usePhoto(c.toDataURL("image/jpeg", 0.9));
  } catch { toast(t("camFail")); }
};
$("#presetRow").innerHTML = Object.keys(PRESETS).map((k) => `<canvas width="16" height="16" data-p="${k}" title="${k}"></canvas>`).join("");
document.querySelectorAll("#presetRow canvas").forEach((c) => { drawSprite(c, fromPreset(c.dataset.p)); c.onclick = () => usePreset(c.dataset.p); });
$("#aiSpriteBtn").onclick = aiSprite;
$("#aiNameBtn").onclick = aiCabinet;
$("#startBtn").onclick = startGame;
$("#againBtn").onclick = startGame;
$("#reviewBtn").onclick = review;
function applyLang() {
  document.documentElement.lang = state.lang;
  document.querySelectorAll("[data-i18n]").forEach((el) => { el.innerHTML = t(el.dataset.i18n); });
  document.querySelectorAll("[data-i18n-ph]").forEach((el) => { el.placeholder = t(el.dataset.i18nPh); });
  $("#langBtn").textContent = state.lang === "ko" ? "EN" : "한국어";
  $("#soundBtn").textContent = state.sound ? "🔊" : "🔇";
  if (state.cabSrc === "demo") state.cab = CAB[state.lang].demo;
  renderCab(); hud();
}
function openKey() {
  $("#keyIn").value = state.key; $("#imgModelIn").value = state.imgModel;
  const known = ["gemini-4-neon", "gemini-4-carbon", "gemini-helium"].includes(state.model);
  $("#modelSel").value = known ? state.model : "custom"; $("#modelIn").hidden = known; $("#modelIn").value = known ? "" : state.model;
  $("#keyDlg").showModal();
}
$("#modelSel").onchange = () => { $("#modelIn").hidden = $("#modelSel").value !== "custom"; };
$("#keyBtn").onclick = openKey;
$("#keySave").onclick = () => {
  state.key = $("#keyIn").value.trim();
  const v = $("#modelSel").value; state.model = v === "custom" ? $("#modelIn").value.trim() || "gemini-4-neon" : v;
  state.imgModel = $("#imgModelIn").value.trim() || "gemini-nano-banana-3";
  localStorage.setItem("oneshot.key", state.key); localStorage.setItem("oneshot.model", state.model); localStorage.setItem("oneshot.imgModel", state.imgModel); toast(t("saved"));
};
$("#langBtn").onclick = () => { state.lang = state.lang === "ko" ? "en" : "ko"; localStorage.setItem("oneshot.lang", state.lang); applyLang(); };
$("#soundBtn").onclick = () => { state.sound = !state.sound; localStorage.setItem("oneshot.sound", state.sound ? "on" : "off"); applyLang(); };

// 녹화·테스트용: 가까운 코인으로 가는 방향(위험한 글리치 근처는 피함)
function suggest() {
  const danger = new Set();
  for (const e of E) if (!e.fright && e.home <= 0 && e.release <= 0) { const [x, y] = pos(e).map(Math.round); for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) if (Math.abs(a) + Math.abs(b) <= 2) danger.add((x + a) + "," + (y + b)); }
  const sx = P.tx, sy = P.ty, seen = new Set([sx + "," + sy]), q = [[sx, sy, null]];
  while (q.length) {
    const [x, y, first] = q.shift();
    if (G.coins[y][x] && first) return first;
    for (const [name, [a, b]] of Object.entries(DIRS)) {
      const u = x + a, v = y + b, k = u + "," + v;
      if (!open(u, v) || seen.has(k) || (danger.has(k) && !(u === sx && v === sy))) continue;
      seen.add(k); q.push([u, v, first || name]);
    }
  }
  return null;
}
window.__arcade = { G, P, get E() { return E; }, startGame, usePreset, usePhoto, demoPhoto, aiCabinet, aiSprite, endGame, review, suggest, step, state };

usePreset("cat"); applyLang();
if (DEMO) { $("#demoBadge").hidden = false; toast(t("demoLoaded")); usePhoto(demoPhoto()); state.cab = CAB[state.lang].demo; state.cabSrc = "demo"; renderCab(); }
G.maze = makeMaze(17); G.coins = G.maze.map((r) => r.map((v) => (v ? 0 : 1))); resetActors(); drawMazeLayer();
requestAnimationFrame(loop);
