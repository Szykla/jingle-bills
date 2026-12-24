// The village: draws the Gatekeeper's event stream (schemas/event.schema.json). Read-only.
//   /village                 live: polls /api/events on the Gatekeeper's loopback port
//   /village?replay=<url>    plays a recorded events.jsonl with its own timing (&speed=2)
//   /village?demo            a scripted run, for previews without a Gatekeeper
// Every string from an event is drawn with fillText, never put into HTML.
"use strict";
const S = 4, W = 320, H = 180;                      // logical pixels, drawn 4x (1280x720)
const cv = document.getElementById("v"), g = cv.getContext("2d");
g.imageSmoothingEnabled = false;

const ROOMS = {
  "elf-mailroom": { x: 10, y: 46, w: 76, h: 72, name: "MAILROOM", note: "reads strangers' mail",
                    floor: "#2d5540", floor2: "#35634a", floor3: "#244734", back: "#1e382a", accent: "#c8323a" },
  "elf-books":    { x: 98, y: 46, w: 76, h: 72, name: "BOOKS", note: "knows the payees",
                    floor: "#463862", floor2: "#50406f", floor3: "#3a2e52", back: "#2f2544", accent: "#d9a441" },
  "elf-courier":  { x: 186, y: 46, w: 62, h: 72, name: "COURIER", note: "may carry, if sealed",
                    floor: "#5e3829", floor2: "#6b4130", floor3: "#4d2c20", back: "#3d2219", accent: "#2d8f4e" },
};
const RIVER = { x: 254, w: 20 };
const BANK = { x: 280, y: 58, w: 36, h: 46 };
const BRIDGE_Y = 96;
const PHONE = { x: 280, y: 1, w: 34, h: 32 };
const C = {
  snow: "#dce6f4", snowHi: "#f2f7ff", snowMid: "#c7d6ea", snowSh: "#a3b6d0",
  wall: "#d6cebe", wallHi: "#e8e1d3", wallMid: "#bfb5a2", wallDark: "#807566", wallSh: "#5f564a",
  text: "#f4f1e8", dim: "#9ba8c2",
  deny: "#ff5a4e", allow: "#6be38a", gold: "#ffc94a", declined: "#c7a0ff",
  waterDeep: "#1d4978", water: "#2865a3", water2: "#418ad1", waterHi: "#a8d2f7",
};
const LIGHT_COLORS = ["#ff4d5a", "#ffd147", "#4ee87e", "#5ec8ff"];
const CHIMNEYS = [
  { room: "elf-mailroom", x: 14, y: 34, w: 7, h: 9 },
  { room: "elf-books",    x: 162, y: 35, w: 7, h: 8 },
  { room: "elf-courier",  x: 186, y: 36, w: 6, h: 7 },
];
const BOOK_COLORS = ["#b83238", "#2d7d46", "#c9962c", "#3a6ea5", "#d9cdb8", "#804073", "#a85a2e", "#2b8085"];

const q = new URLSearchParams(location.search);
const MODE_LABEL = q.has("demo") ? "DEMO" : (q.get("replay") ? "REPLAY" : "LIVE");

// Precomputed deterministic scenery
const STARS = Array.from({ length: 44 }, (_, i) => ({
  x: (i * 73 + 11) % W,
  y: (i * 31 + 3) % 30,
  big: i % 9 === 0,
  phase: i * 1.37,
}));
const SNOW = Array.from({ length: 56 }, (_, i) => {
  const layer = i < 28 ? 0 : (i < 46 ? 1 : 2);
  return {
    x: (i * 61.7 + 7) % W,
    y: (i * 23.3 + 5) % 140,
    layer,
    vy: layer === 0 ? 8 + (i % 5) : (layer === 1 ? 16 + (i % 7) : 26 + (i % 9)),
    vx: layer === 0 ? 3 : (layer === 1 ? 5.5 : 8),
    ph: i * 0.91,
    size: layer === 2 && i % 3 === 0 ? 2 : 1,
  };
});
const ICE_FLOES = [
  { x: 2,  y: 12, w: 7, h: 4, vy: 6.2, ph: 0.4, shape: 0 },
  { x: 10, y: 40, w: 6, h: 4, vy: 7.4, ph: 1.8, shape: 1 },
  { x: 4,  y: 68, w: 8, h: 5, vy: 5.5, ph: 3.1, shape: 0 },
  { x: 11, y: 94, w: 5, h: 3, vy: 8.1, ph: 4.5, shape: 1 },
  { x: 3,  y: 120, w: 6, h: 4, vy: 6.8, ph: 5.2, shape: 1 },
];
const BG_PINES = [
  { x: 2, y: 31, s: 1 }, { x: 90, y: 32, s: 0.9 }, { x: 178, y: 31, s: 0.95 },
  { x: 251, y: 31, s: 0.9 }, { x: 274, y: 33, s: 0.85 }, { x: 314, y: 34, s: 1 },
  { x: 25, y: 29, s: 0.7 }, { x: 78, y: 30, s: 0.8 }, { x: 116, y: 29, s: 0.75 },
  { x: 155, y: 30, s: 0.75 }, { x: 205, y: 30, s: 0.75 }, { x: 238, y: 30, s: 0.8 },
];

const st = {
  t: 0,
  bridge: 0,
  bridgeOpen: false,
  bridgePrev: 0,
  bridgeSplash: 0,
  vault: 0,
  vaultTarget: 0,
  chest: 0,
  mailFlap: 0,
  mailIdleTimer: 1800,
  paid: 0,
  paidPulse: 0,
  denies: 0,
  seals: 0,
  declined: 0,
  sparks: [],
  smoke: [
    { x: 17, y: 31, vx: 5, vy: -7, life: 300, maxLife: 2400, s: 2, ph: 0.4 },
    { x: 21, y: 26, vx: 4.5, vy: -6.5, life: 950, maxLife: 2400, s: 2, ph: 1.5 },
    { x: 165, y: 31, vx: 5.5, vy: -7.5, life: 500, maxLife: 2500, s: 2, ph: 2.3 },
    { x: 169, y: 24, vx: 4.2, vy: -6.2, life: 1300, maxLife: 2500, s: 2, ph: 3.1 },
    { x: 189, y: 32, vx: 4.8, vy: -7, life: 450, maxLife: 2300, s: 2, ph: 4.2 },
  ],
  smokeTimer: 0,
  envelopes: [],
  flyers: [],
  ticker: [],
  wallFlash: {},
  roomShake: {},
  phone: { glow: 0, mode: "idle", cardSlide: 0, stampT: 0, crossT: 0, shake: 0, sealId: "" },
  elves: Object.fromEntries(Object.keys(ROOMS).map((k) => [k, makeElf(k)])),
};

function makeElf(room) {
  const r = ROOMS[room];
  const home = roomHome(room);
  return {
    room,
    x: home.x, y: home.y, tx: home.x, ty: home.y,
    face: room === "elf-mailroom" ? -1 : 1,
    walkT: 0, walking: false,
    hop: 0, hopActive: 0,
    recoil: 0, hitFlash: 0, bumpSide: 0, pendingBump: null,
    carry: 0, trip: null,
    blinkT: 1500 + Math.random() * 2500, blink: false,
  };
}
function roomHome(room) {
  const r = ROOMS[room];
  if (room === "elf-mailroom") return { x: r.x + 34, y: r.y + r.h - 20 };
  if (room === "elf-books")    return { x: r.x + 34, y: r.y + 42 };
  return { x: r.x + 32, y: r.y + r.h - 22 };
}

// ---- drawing helpers (integer logical pixels) --------------------------------------------------
const px = (x, y, w, h, c) => {
  g.fillStyle = c;
  g.fillRect(Math.round(x) * S, Math.round(y) * S, Math.round(w) * S, Math.round(h) * S);
};
function text(s, x, y, c = C.text, size = 6, align = "left", bold = false, maxW = undefined) {
  g.fillStyle = c; g.textAlign = align; g.textBaseline = "top";
  g.font = `${bold ? "bold " : ""}${size * S}px ui-monospace, Menlo, Consolas, monospace`;
  if (maxW !== undefined) g.fillText(String(s), x * S, y * S, maxW * S);
  else g.fillText(String(s), x * S, y * S);
}
function textShadow(s, x, y, c, sh, size = 6, align = "left", bold = false) {
  text(s, x + 0.5, y + 0.6, sh, size, align, bold);
  text(s, x, y, c, size, align, bold);
}
function pill(x, y, w, h, bg, border) {
  px(x + 1, y, w - 2, h, bg);
  px(x, y + 1, w, h - 2, bg);
  if (border) {
    px(x + 1, y, w - 2, 1, border);
    px(x + 1, y + h - 1, w - 2, 1, border);
    px(x, y + 1, 1, h - 2, border);
    px(x + w - 1, y + 1, 1, h - 2, border);
  }
}
function textWidth(s, size, bold = false) {
  if (typeof g.measureText === "function") {
    g.font = `${bold ? "bold " : ""}${size * S}px ui-monospace, Menlo, Consolas, monospace`;
    return g.measureText(String(s)).width / S;
  }
  return String(s).length * size * 0.62;
}

// ---- sky, moon, aurora, horizon, snow ground ---------------------------------------------------
function drawSkyAndGround() {
  // Rich winter night sky gradient in crisp horizontal pixel bands
  const bands = [
    [0, 7, "#070c1a"], [7, 7, "#0c152b"], [14, 7, "#111f3d"],
    [21, 7, "#172a4f"], [28, 12, "#1f3761"],
  ];
  for (const [y, h, c] of bands) px(0, y, W, h, c);
  // Subtle dither pixels between sky bands
  for (let i = 0; i < 4; i++) {
    const by = bands[i][0] + bands[i][1] - 1, nc = bands[i + 1][2];
    for (let x = (i % 2) * 2; x < W; x += 4) px(x, by, 1, 1, nc);
  }
  // Subtle faint holiday aurora ribbon across mid-sky
  for (let x = 110; x < 275; x += 2) {
    const wave = Math.sin(x * 0.055 + st.t / 1900) * 2.5;
    const ay = 13 + wave;
    const a = (Math.sin(x * 0.04) * 0.5 + 0.5) * (0.05 + 0.025 * Math.sin(st.t / 1100 + x * 0.03));
    g.globalAlpha = a;
    px(x, ay, 2, 4, "#4ee8a8");
    px(x, ay - 2, 2, 2, "#5ec8ff");
  }
  g.globalAlpha = 1;

  // Twinkling stars
  for (const s of STARS) {
    const tw = (Math.sin(st.t / 650 + s.phase) + 1) / 2;
    if (s.big && tw > 0.72) {
      px(s.x, s.y, 1, 1, "#ffffff");
      g.globalAlpha = 0.45;
      px(s.x - 1, s.y, 1, 1, "#b8d4ff"); px(s.x + 1, s.y, 1, 1, "#b8d4ff");
      px(s.x, s.y - 1, 1, 1, "#b8d4ff"); px(s.x, s.y + 1, 1, 1, "#b8d4ff");
      g.globalAlpha = 1;
    } else {
      px(s.x, s.y, 1, 1, tw > 0.62 ? "#f2f6ff" : (tw > 0.3 ? "#7b8eb8" : "#445780"));
    }
  }

  // Full moon with rounded stepped pixel halo & subtle craters
  const mx = 256, my = 15;
  g.globalAlpha = 0.08;
  px(mx - 8, my - 9, 16, 18, "#cfe4ff"); px(mx - 10, my - 7, 20, 14, "#cfe4ff"); px(mx - 11, my - 4, 22, 8, "#cfe4ff");
  g.globalAlpha = 0.14;
  px(mx - 6, my - 7, 12, 14, "#e6f2ff"); px(mx - 8, my - 5, 16, 10, "#e6f2ff");
  g.globalAlpha = 0.22;
  px(mx - 5, my - 6, 10, 12, "#f5f9ff"); px(mx - 7, my - 4, 14, 8, "#f5f9ff");
  g.globalAlpha = 1;
  px(mx - 4, my - 5, 8, 10, "#f8f4dc");
  px(mx - 5, my - 4, 10, 8, "#f8f4dc");
  px(mx - 6, my - 2, 12, 4, "#f8f4dc");
  // Warm moonlit bevel & subtle craters
  px(mx - 4, my - 4, 3, 2, "#fffce8");
  px(mx + 1, my - 3, 2, 2, "#dfd7b5");
  px(mx - 2, my + 1, 2, 2, "#d8cfab");
  px(mx + 2, my + 2, 1, 1, "#cfc69f");
  px(mx - 4, my + 2, 1, 1, "#e5dec0");

  // Distant snowy hills along horizon
  for (let x = 0; x < W; x += 2) {
    const hill = Math.round(Math.sin(x * 0.032) * 2.5 + Math.cos(x * 0.075) * 1.2);
    px(x, 36 + hill, 2, 8, "#98aec9");
    px(x, 35 + hill, 2, 2, "#c6d7eb");
  }

  // Tiny distant pines peeking above the horizon
  for (const p of BG_PINES) drawMiniPine(p.x, p.y, p.s);

  // Main snowfield with gentle layered drifts
  px(0, 39, W, 101, C.snow);
  px(0, 39, W, 2, C.snowHi);
  // Soft sunlit drift curves
  const drifts = [
    [0, 122, 92, 6], [96, 123, 82, 5], [184, 122, 68, 6], [280, 118, 40, 6],
    [14, 132, 46, 4], [122, 131, 60, 4], [218, 132, 32, 4], [286, 130, 34, 4],
  ];
  for (const [dx, dy, dw, dh] of drifts) {
    px(dx + 2, dy, dw - 4, dh, C.snowMid);
    px(dx, dy + 1, dw, dh - 2, C.snowMid);
    px(dx + 4, dy + dh - 1, dw - 8, 1, C.snowSh);
  }
  // Sparkling frost glints in snow
  for (let i = 0; i < 42; i++) {
    const fx = (i * 53 + 9) % W;
    const fy = 42 + ((i * 37) % 95);
    if (fx > RIVER.x - 2 && fx < RIVER.x + RIVER.w + 2) continue;
    const tw = Math.sin(st.t / 800 + i * 2.1);
    px(fx, fy, 1, 1, tw > 0.7 ? "#ffffff" : "#b8cae0");
  }

  // Stone stepping path from Courier to River & Bank
  for (let i = 0; i < 3; i++) {
    px(274 + i * 2, BRIDGE_Y - 2 + (i % 2), 2, 3, "#a8aeb8");
    px(274 + i * 2, BRIDGE_Y - 2 + (i % 2), 2, 1, "#cfd5de");
  }

  // Tiny foreground lantern bollards in gaps between rooms
  drawOutdoorLantern(92, 112);
  drawOutdoorLantern(180, 112);

  // Foreground festive snow pines on bottom corners
  drawDecoratedPine(2, 121);
  drawDecoratedPine(313, 121);

  // Title & subtitle
  textShadow("JINGLE BILLS", 6, 3, C.gold, "#050814", 8, "left", true);
  text("three OpenClaw elves · three OpenShell sandboxes · no seal, no deal", 6, 13.5, "#aab6cf", 4.1);
}

function drawMiniPine(x, y, s = 1) {
  const h = Math.round(8 * s);
  px(x, y + h - 1, 1, 2, "#3d2c20");
  for (let i = 0; i < h; i++) {
    const w = Math.max(1, Math.round((i / h) * 5 * s));
    px(x - Math.floor(w / 2), y + i, w, 1, i % 3 === 0 ? "#245242" : "#183b31");
  }
  px(x, y, 1, 1, "#eef5ff");
  if (h > 5) {
    px(x - 1, y + 3, 1, 1, "#dce9fa");
    px(x + 1, y + 5, 1, 1, "#dce9fa");
  }
}

function drawDecoratedPine(cx, bottomY) {
  px(cx, bottomY - 2, 2, 3, "#4d3422");
  const tiers = [[-3, 8, -3], [-2, 6, -6], [-1, 4, -9], [0, 2, -12]];
  for (const [dx, w, dy] of tiers) {
    px(cx + dx, bottomY + dy, w, 3, "#1d5c3a");
    px(cx + dx, bottomY + dy, w, 1, "#2a784c");
    px(cx + dx + 1, bottomY + dy - 1, Math.max(1, w - 2), 1, "#eef5ff");
  }
  // Tiny blinking ornaments
  const on = Math.floor(st.t / 500) % 2;
  px(cx - 1, bottomY - 5, 1, 1, on ? "#ff4d5a" : "#ffd147");
  px(cx + 2, bottomY - 4, 1, 1, on ? "#5ec8ff" : "#ff4d5a");
  px(cx, bottomY - 8, 1, 1, "#ffd147");
  px(cx, bottomY - 13, 1, 1, "#ffe875");
}

function drawOutdoorLantern(cx, bottomY) {
  px(cx - 1, bottomY + 5, 3, 1, C.snowSh);
  px(cx, bottomY - 12, 1, 17, "#3a3538");
  px(cx - 1, bottomY - 14, 3, 2, "#2a272b");
  const glow = 0.25 + 0.08 * Math.sin(st.t / 280 + cx);
  g.globalAlpha = glow;
  px(cx - 3, bottomY - 13, 7, 6, "#ffc857");
  g.globalAlpha = 1;
  px(cx - 1, bottomY - 12, 3, 3, "#ffd970");
  px(cx, bottomY - 11, 1, 1, "#fff6cc");
  px(cx - 1, bottomY - 9, 3, 1, "#2a272b");
}

// ---- chimneys & smoke --------------------------------------------------------------------------
function drawChimneys() {
  for (const ch of CHIMNEYS) {
    px(ch.x, ch.y, ch.w, ch.h, "#7a4338");
    for (let y = ch.y + 2; y < ch.y + ch.h; y += 3) {
      px(ch.x, y, ch.w, 1, "#592d25");
      px(ch.x + (y % 2 === 0 ? 3 : 2), y - 2, 1, 2, "#592d25");
    }
    px(ch.x - 1, ch.y, ch.w + 2, 2, "#965446");
    px(ch.x - 1, ch.y - 1, ch.w + 2, 1, C.snowHi);
    px(ch.x, ch.y + 1, ch.w, 1, "#45221c");
  }
}

function stepSmoke(dt) {
  st.smokeTimer -= dt;
  if (st.smokeTimer <= 0) {
    st.smokeTimer = 360 + Math.random() * 240;
    const ch = CHIMNEYS[Math.floor(Math.random() * CHIMNEYS.length)];
    st.smoke.push({
      x: ch.x + ch.w / 2 - 1,
      y: ch.y - 2,
      vx: 4 + Math.random() * 3,
      vy: -(6 + Math.random() * 3),
      life: 0,
      maxLife: 2400 + Math.random() * 900,
      s: 2,
      ph: Math.random() * 6.28,
    });
  }
  const sec = dt / 1000;
  for (const p of st.smoke) {
    p.life += dt;
    p.x += (p.vx + Math.sin(st.t / 600 + p.ph) * 2.2) * sec;
    p.y += p.vy * sec;
  }
  st.smoke = st.smoke.filter((p) => p.life < p.maxLife);
}

function drawSmoke() {
  for (const p of st.smoke) {
    const k = p.life / p.maxLife;
    const sz = Math.round(2 + k * 3);
    g.globalAlpha = (1 - k) * (0.48 - k * 0.1);
    px(p.x, p.y, sz, sz, k < 0.4 ? "#dbe4f2" : "#9db0cc");
  }
  g.globalAlpha = 1;
}

// ---- Christmas lights along room walls ---------------------------------------------------------
function drawWallLights(x0, y0, x1, y1, seed, flicker) {
  const span = x1 - x0;
  const count = Math.max(4, Math.floor(span / 8));
  // Dark sagging wire
  for (let i = 0; i <= span; i++) {
    const sag = Math.round(Math.sin((i / 8) * Math.PI) * 1);
    px(x0 + i, y0 + sag, 1, 1, "#202736");
  }
  for (let i = 0; i < count; i++) {
    const bx = x0 + Math.round(((i + 0.5) / count) * span);
    const by = y0 + 1 + (i % 2);
    const col = LIGHT_COLORS[(i + seed) % LIGHT_COLORS.length];
    const wave = flicker ? Math.sin(st.t / 45 + i * 2.1) : Math.sin(st.t / 420 + i * 1.45 + seed);
    const lit = wave > -0.25;
    if (lit) {
      g.globalAlpha = flicker ? 0.4 : 0.24;
      px(bx - 1, by - 1, 3, 3, col);
      g.globalAlpha = 1;
      px(bx, by, 1, 1, col);
      if (wave > 0.7) px(bx, by, 1, 1, "#fff8e0");
    } else {
      px(bx, by, 1, 1, "#394154");
    }
  }
}

// ---- room drawing & props ----------------------------------------------------------------------
function drawRoom(id, idx) {
  const r = ROOMS[id], e = st.elves[id];
  const sh = st.roomShake[id] || 0;
  const ox = sh > 0 ? Math.round(Math.sin(st.t / 22) * sh * 1.3) : 0;
  const oy = sh > 0 ? Math.round(Math.cos(st.t / 29) * sh * 0.7) : 0;

  g.save();
  if (ox || oy) g.translate(ox * S, oy * S);

  // Contact shadow beneath room on snow
  px(r.x - 2, r.y + r.h + 3, r.w + 7, 3, C.snowSh);
  px(r.x - 1, r.y + r.h + 5, r.w + 4, 1, "#b4c5dc");

  // Back wall strip + warm textured wooden floorboards
  px(r.x, r.y, r.w, r.h, r.floor);
  px(r.x, r.y, r.w, 12, r.back);
  px(r.x, r.y + 12, r.w, 1, "rgba(0,0,0,0.35)");
  px(r.x, r.y + 13, r.w, 1, "rgba(255,255,255,0.06)");
  for (let y = r.y + 14; y < r.y + r.h; y += 5) {
    const shade = ((y / 5) | 0) % 2 === 0 ? r.floor2 : r.floor;
    px(r.x, y, r.w, 4, shade);
    px(r.x, y + 4, r.w, 1, r.floor3);
    // Staggered plank joints
    const off = ((y / 5) | 0) % 2 === 0 ? 11 : 22;
    for (let x = r.x + off; x < r.x + r.w - 2; x += 19) px(x, y, 1, 4, r.floor3);
  }
  // Inner ambient shadow right beneath walls
  px(r.x, r.y, r.w, 2, "rgba(0,0,0,0.22)");
  px(r.x, r.y, 2, r.h, "rgba(0,0,0,0.16)");

  // Room-specific interior furniture & storytelling props
  if (id === "elf-mailroom") drawMailroomInterior(r);
  else if (id === "elf-books") drawBooksInterior(r);
  else if (id === "elf-courier") drawCourierInterior(r);

  // Outer stone/timber sandbox walls (beveled masonry)
  const wx = r.x - 3, wy = r.y - 3, ww = r.w + 6, wh = r.h + 6;
  px(wx, wy, ww, 3, C.wall);                     // top wall
  px(wx, wy + wh - 3, ww, 3, C.wall);            // bottom wall
  px(wx, wy, 3, wh, C.wall);                     // left wall
  px(wx + ww - 3, wy, 3, wh, C.wall);            // right wall
  // Bevel highlights & mortar seams
  px(wx, wy, ww, 1, C.wallHi);
  px(wx, wy + wh - 1, ww, 1, C.wallDark);
  px(wx, wy + wh, ww, 1, C.wallSh);
  px(wx, wy, 1, wh, C.wallHi);
  px(wx + ww - 1, wy, 1, wh, C.wallDark);
  for (let x = wx + 6; x < wx + ww - 4; x += 8) {
    px(x, wy + 1, 1, 2, C.wallMid);
    px(x + 3, wy + wh - 3, 1, 2, C.wallMid);
  }
  for (let y = wy + 6; y < wy + wh - 4; y += 8) {
    px(wx + 1, y, 2, 1, C.wallMid);
    px(wx + ww - 3, y, 2, 1, C.wallMid);
  }
  // Corner stone quoins / rivets
  for (const [cx, cy] of [[wx, wy], [wx + ww - 3, wy], [wx, wy + wh - 3], [wx + ww - 3, wy + wh - 3]]) {
    px(cx, cy, 3, 3, C.wallMid);
    px(cx + 1, cy + 1, 1, 1, C.wallDark);
  }
  // Fresh snow resting along the north wall rim
  px(wx + 1, wy - 1, ww - 2, 1, C.snowHi);
  for (let x = wx + 4; x < wx + ww - 5; x += 9) px(x, wy, 3, 1, C.snowHi);

  // Wall bump flash highlight (red -> white-hot -> fade)
  const wf = st.wallFlash[id];
  if (wf && wf.t > 0) {
    const a = wf.t;
    g.globalAlpha = Math.min(1, a * 0.95);
    const fc = a > 0.65 ? "#fff0ee" : C.deny;
    if (wf.side === "left") {
      px(wx, wy + 3, 3, wh - 6, fc);
      g.globalAlpha = a * 0.35;
      px(wx + 3, wy + 3, 4, wh - 6, C.deny);
    } else if (wf.side === "right") {
      px(wx + ww - 3, wy + 3, 3, wh - 6, fc);
      g.globalAlpha = a * 0.35;
      px(wx + ww - 7, wy + 3, 4, wh - 6, C.deny);
    }
    g.globalAlpha = a * 0.4;
    px(wx, wy, ww, 1, C.deny);
    px(wx, wy + wh - 1, ww, 1, C.deny);
    g.globalAlpha = 1;
  }

  // Festive blinking Christmas lights along top and bottom walls
  const flicker = !!(wf && wf.t > 0.1);
  drawWallLights(wx + 3, wy + 2, wx + ww - 4, wy + 2, idx * 2, flicker);
  drawWallLights(wx + 3, wy + wh - 4, wx + ww - 4, wy + wh - 4, idx * 2 + 1, flicker);

  // Room-specific wall openings (mail slot, courier gate)
  if (id === "elf-mailroom") drawMailSlot(r);
  if (id === "elf-courier") drawCourierGate(r);

  // Spilled envelopes in the Mailroom (drawn under elf feet if landed)
  if (id === "elf-mailroom") drawMailEnvelopes();

  // Draw the elf inside its room (unless on a bridge trip)
  if (!e.trip) drawElf(e);

  g.restore();

  // Nameplate sign cleanly above each room (auto-sized with measureText)
  const nw = Math.max(32, Math.round(textWidth(r.name, 4.7, true) + 12));
  const nx = Math.round(r.x + r.w / 2 - nw / 2), ny = r.y - 14;
  pill(nx, ny, nw, 8, "#16223c", "#5d6f96");
  // Tiny festive holly dot accent on nameplate corners
  px(nx + 2, ny + 3, 1, 2, r.accent);
  px(nx + nw - 3, ny + 3, 1, 2, r.accent);
  text(r.name, r.x + r.w / 2, ny + 1.6, C.text, 4.7, "center", true);

  // Subtitle note beneath room on snow
  text(r.note, r.x + r.w / 2, r.y + r.h + 7, "#4d5972", 3.9, "center");
}

function drawMailroomInterior(r) {
  // Sorting pigeonhole shelf along the back wall
  const sx = r.x + 8, sy = r.y + 1, sw = 36, sh = 10;
  px(sx, sy, sw, sh, "#6b472b");
  px(sx + 1, sy + 1, sw - 2, sh - 2, "#3a2517");
  for (let i = 0; i < 6; i++) {
    const cx = sx + 2 + i * 5.5;
    px(cx, sy + 1, 1, sh - 2, "#5e3d24");
    // Tiny envelopes tucked in cubbies
    if (i !== 2) px(cx + 1, sy + 2, 4, 2, i % 2 === 0 ? "#f2ece0" : "#e6c99a");
    if (i % 2 === 1) px(cx + 1, sy + 6, 4, 2, "#e88484");
    else px(cx + 1, sy + 6, 3, 2, "#f2ece0");
  }
  px(sx + 1, sy + 4, sw - 2, 1, "#6b472b");
  // Tiny festive wreath on right half of back wall
  drawWreath(r.x + 56, r.y + 5);

  // Cozy holiday mat right inside the mail slot (with 2 landed letters ready)
  px(r.x + 2, r.y + 19, 10, 12, "#8f2a33");
  px(r.x + 3, r.y + 20, 8, 10, "#a83842");
  px(r.x + 3, r.y + 20, 8, 1, "#d9a441");
  px(r.x + 3, r.y + 29, 8, 1, "#d9a441");
  px(r.x + 4, r.y + 22, 4, 3, "#f5efe0"); px(r.x + 5, r.y + 23, 2, 1, "#c8323a");
  px(r.x + 5, r.y + 25, 4, 3, "#efe4cd"); px(r.x + 6, r.y + 26, 2, 1, "#2d7d46");

  // Mail sacks clustered nicely (top-right, bottom-left, bottom-right)
  drawMailSack(r.x + 48, r.y + 18, true);
  drawMailSack(r.x + 60, r.y + 22, false);
  drawMailSack(r.x + 7, r.y + 49, true);
  drawMailSack(r.x + 17, r.y + 55, false);

  // Sorting bench tucked cleanly lower-right (keeps wall-bump lane clear!)
  const tx = r.x + 54, ty = r.y + 46;
  px(tx, ty, 18, 11, "#5c3b22");
  px(tx, ty, 18, 8, "#7d5333");
  px(tx + 1, ty + 1, 16, 1, "#9a6c46");
  // Stacked letters + red mug on bench
  px(tx + 2, ty + 2, 6, 4, "#f4eee0");
  px(tx + 3, ty + 3, 4, 1, "#c8323a");
  px(tx + 9, ty + 3, 5, 3, "#e8d3ad");
  px(tx + 14, ty + 2, 3, 3, "#cc2e3a");
  px(tx + 15, ty + 2, 1, 1, "#ffffff"); // steam/rim highlight
}

function drawMailSack(x, y, tall) {
  const h = tall ? 11 : 9, w = 9;
  px(x + 1, y + h - 1, w - 1, 2, "rgba(0,0,0,0.22)");
  px(x + 1, y + 3, w - 2, h - 3, "#9c7648");
  px(x, y + 4, w, h - 5, "#b38b59");
  px(x + 2, y + 4, 3, h - 6, "#cca570");          // highlight fold
  px(x + 6, y + 5, 1, h - 6, "#785732");          // crease shadow
  // Tied neck & ruffled top
  px(x + 2, y + 2, 5, 2, "#87633b");
  px(x + 2, y + 3, 5, 1, "#c8323a");              // festive red tie cord
  px(x + 1, y + 1, 7, 1, "#b38b59");
  // Letter peeking out!
  px(x + 3, y, 4, 2, "#f4efe2");
  px(x + 4, y, 2, 1, "#d94f56");
}

function drawMailSlot(r) {
  const sy = r.y + 21;
  px(r.x - 3, sy - 1, 4, 10, "#b88f2e");          // brass frame
  px(r.x - 2, sy, 2, 8, "#181a22");               // dark slot opening
  const open = st.mailFlap > 0.1 ? 1 : 0;
  px(r.x - 3 + open, sy + 1, 2, 6, open ? "#e0b74f" : "#9c7824");
  if (open) px(r.x - 1, sy + 2, 3, 4, "#f5f0e4"); // envelope emerging
}

function drawBooksInterior(r) {
  // Rich wall-to-wall bookshelves along the back wall
  for (let s = 0; s < 2; s++) {
    const sx = r.x + 3 + s * 37, sy = r.y + 1, sw = 33;
    px(sx, sy, sw, 11, "#5c3b22");
    px(sx + 1, sy + 1, sw - 2, 9, "#24192e");
    // Two rows of colorful hand-pixeled book spines
    for (let row = 0; row < 2; row++) {
      const ry = sy + 1 + row * 5;
      let bx = sx + 2;
      let k = s * 13 + row * 7;
      while (bx < sx + sw - 4) {
        const bw = (k % 3 === 0) ? 3 : 2;
        const bh = (k % 4 === 0) ? 3 : 4;
        px(bx, ry + (4 - bh), bw, bh, BOOK_COLORS[k % BOOK_COLORS.length]);
        px(bx, ry + (4 - bh) + 1, bw, 1, "rgba(255,255,255,0.25)");
        bx += bw + (k % 5 === 0 ? 1 : 0);
        k++;
      }
      if (row === 0) px(sx + 1, sy + 5, sw - 2, 1, "#6b472b");
    }
  }
  // Tiny brass scroll plaque between shelves
  px(r.x + 37, r.y + 3, 2, 5, "#d9a441");
  px(r.x + 37, r.y + 4, 2, 3, "#f4eee0");

  // Woven crimson & gold library rug
  const rx = r.x + 12, ry = r.y + 36, rw = 52, rh = 24;
  px(rx, ry, rw, rh, "#732433");
  px(rx + 2, ry + 2, rw - 4, rh - 4, "#8c2e40");
  px(rx + 1, ry + 1, rw - 2, 1, "#d9a441");
  px(rx + 1, ry + rh - 2, rw - 2, 1, "#d9a441");
  px(rx + 1, ry + 1, 1, rh - 2, "#d9a441");
  px(rx + rw - 2, ry + 1, 1, rh - 2, "#d9a441");
  // Center diamond motif
  px(rx + rw / 2 - 4, ry + rh / 2 - 1, 8, 2, "#d9a441");
  px(rx + rw / 2 - 2, ry + rh / 2 - 3, 4, 6, "#d9a441");
  px(rx + rw / 2 - 1, ry + rh / 2 - 1, 2, 2, "#732433");

  // Cozy rounded pool of warm golden light cast by the desk lamp (flickers softly)
  const dx = r.x + 18, dy = r.y + 20;
  const flick = 0.08 + 0.025 * Math.sin(st.t / 190);
  const lx = dx + 30, ly = dy + 4;
  g.globalAlpha = flick;
  px(lx - 14, ly - 6, 28, 18, "#ffd166"); px(lx - 11, ly - 9, 22, 24, "#ffd166");
  g.globalAlpha = flick * 1.3;
  px(lx - 10, ly - 4, 20, 12, "#ffe49c"); px(lx - 7, ly - 6, 14, 16, "#ffe49c");
  g.globalAlpha = 1;

  // Ledger desk (carved oak)
  px(dx + 1, dy + 13, 38, 2, "rgba(0,0,0,0.28)");
  px(dx, dy, 38, 13, "#4d301a");               // front face shadow
  px(dx, dy, 38, 9, "#7d5130");                // desktop
  px(dx + 1, dy + 1, 36, 1, "#9c6b45");        // highlight rim
  // Desk drawers & brass handles
  px(dx + 3, dy + 10, 12, 2, "#633f24"); px(dx + 8, dy + 10, 2, 1, "#d9a441");
  px(dx + 23, dy + 10, 12, 2, "#633f24"); px(dx + 28, dy + 10, 2, 1, "#d9a441");

  // Open ledger book on desk
  px(dx + 7, dy + 2, 14, 6, "#5c2620");        // leather cover
  px(dx + 8, dy + 2, 5, 5, "#f5efe0");         // left page
  px(dx + 14, dy + 2, 6, 5, "#ebe2cc");        // right page
  px(dx + 13, dy + 2, 1, 5, "#d4c39f");        // spine crease
  px(dx + 9, dy + 3, 3, 1, "#555"); px(dx + 9, dy + 5, 3, 1, "#777");
  px(dx + 15, dy + 3, 4, 1, "#555"); px(dx + 15, dy + 5, 3, 1, "#b83238"); // red entry!
  px(dx + 12, dy + 6, 1, 2, "#d93640");        // red bookmark ribbon

  // Inkpot & feather quill
  px(dx + 2, dy + 5, 3, 3, "#1f2533");
  px(dx + 3, dy + 2, 1, 3, "#e8edf5");
  px(dx + 2, dy + 1, 2, 2, "#ffffff");

  // Brass banker's lamp
  px(dx + 28, dy + 5, 5, 2, "#c4942e");        // base
  px(dx + 30, dy + 2, 1, 3, "#e0b34c");        // stem
  px(dx + 27, dy, 7, 3, "#2ea35a");            // green glass shade
  px(dx + 28, dy, 5, 1, "#6de096");            // shade glint
  px(dx + 28, dy + 3, 5, 1, "#ffe88a");        // glowing bulb edge

  // Tiny stacked ledgers bottom-left & potted poinsettia bottom-right
  px(r.x + 5, r.y + 58, 9, 4, "#8a2c38"); px(r.x + 6, r.y + 57, 7, 1, "#e8dec8");
  px(r.x + 7, r.y + 54, 7, 3, "#2c6b4f"); px(r.x + 8, r.y + 53, 5, 1, "#f2ebd9");
  // Poinsettia plant
  px(r.x + 62, r.y + 60, 7, 5, "#9c5334");
  px(r.x + 61, r.y + 59, 9, 2, "#b86844");
  px(r.x + 61, r.y + 56, 9, 3, "#206b35");
  px(r.x + 63, r.y + 55, 5, 2, "#d92b3a");
  px(r.x + 65, r.y + 56, 1, 1, "#ffd147");
}

function drawCourierInterior(r) {
  // Pegboard / dispatch map along back wall
  px(r.x + 6, r.y + 2, 16, 8, "#d9cba8");      // small North Pole map
  px(r.x + 7, r.y + 3, 14, 6, "#8eb8d9");
  px(r.x + 9, r.y + 4, 6, 4, "#eef5ff");       // continent/snow land
  px(r.x + 17, r.y + 5, 2, 2, "#c9a86a");      // bank isle
  px(r.x + 18, r.y + 5, 1, 1, "#ff4d5a");      // red pin!
  // Hanging green courier satchel on peg
  px(r.x + 30, r.y + 3, 1, 2, "#c9a84c");
  px(r.x + 28, r.y + 5, 5, 5, "#2b7a48");
  px(r.x + 30, r.y + 7, 1, 1, "#ffd147");
  // Coiled rope on peg
  px(r.x + 42, r.y + 3, 1, 2, "#c9a84c");
  px(r.x + 40, r.y + 5, 5, 4, "#b89660");
  px(r.x + 41, r.y + 6, 3, 2, r.back);
  // Small wreath right above gate approach
  drawWreath(r.x + 53, r.y + 6);

  // Stone dispatch path leading straight to the drawbridge gate
  const py = BRIDGE_Y - 5;
  px(r.x + 22, py, r.w - 22, 10, "#4f4645");
  for (let x = r.x + 24; x < r.x + r.w - 2; x += 6) {
    px(x, py + 1, 4, 3, "#6b615e");
    px(x + 2, py + 5, 4, 3, "#635a58");
  }
  // Tiny warm floor sconces flanking the gate threshold inside the Courier room
  px(r.x + r.w - 4, py - 2, 2, 2, "#ffd970");
  px(r.x + r.w - 4, py + 10, 2, 2, "#ffd970");

  // Coin chest in upper-left corner (opens on payment!)
  drawCoinChest(r.x + 7, r.y + 18);

  // Wrapped festive parcel stack in bottom-left
  // Green parcel with red ribbon
  px(r.x + 6, r.y + 56, 11, 9, "#247344");
  px(r.x + 11, r.y + 56, 2, 9, "#d93640");
  px(r.x + 6, r.y + 60, 11, 2, "#d93640");
  px(r.x + 10, r.y + 55, 4, 1, "#ff5a64");
  // Red parcel with gold bow
  px(r.x + 18, r.y + 59, 8, 6, "#b82a35");
  px(r.x + 21, r.y + 59, 2, 6, "#ffd147");
  px(r.x + 18, r.y + 61, 8, 2, "#ffd147");
  px(r.x + 21, r.y + 58, 2, 1, "#ffe88a");
}

function drawCoinChest(cx, cy) {
  const open = st.chest > 0.1;
  px(cx, cy + 12, 18, 2, "rgba(0,0,0,0.28)");
  // Chest body
  px(cx, cy + 5, 16, 8, "#6e4222");
  px(cx + 1, cy + 6, 14, 6, "#8a542d");
  // Brass corner bands
  px(cx + 2, cy + 5, 2, 8, "#c9962c");
  px(cx + 12, cy + 5, 2, 8, "#c9962c");
  if (open) {
    // Flipped lid up
    px(cx - 1, cy - 1, 18, 5, "#593419");
    px(cx, cy, 16, 3, "#3b210f");
    px(cx + 2, cy - 1, 2, 4, "#c9962c");
    px(cx + 12, cy - 1, 2, 4, "#c9962c");
    // Gleaming overflowing gold coins inside!
    px(cx + 2, cy + 3, 12, 4, "#d99d1c");
    px(cx + 3, cy + 2, 10, 4, "#ffc94a");
    px(cx + 5, cy + 2, 2, 1, "#fff3ad");
    px(cx + 9, cy + 3, 2, 1, "#fff3ad");
  } else {
    // Closed arched lid with keyhole clasp
    px(cx, cy + 1, 16, 4, "#7a4926");
    px(cx + 1, cy + 1, 14, 1, "#9c6338");
    px(cx + 2, cy + 1, 2, 4, "#c9962c");
    px(cx + 12, cy + 1, 2, 4, "#c9962c");
    px(cx + 6, cy + 4, 4, 4, "#ffd147");
    px(cx + 7, cy + 5, 2, 2, "#3b2b10");
  }
}

function drawCourierGate(r) {
  const gx = r.x + r.w, gy = BRIDGE_Y - 7;
  // Stone archway lintel
  px(gx, gy - 2, 3, 16, "#9c9484");
  px(gx, gy - 3, 3, 2, "#d9d2c3");
  px(gx + 1, gy - 3, 1, 1, "#eee8db");
  // Opening interior behind the portcullis bars
  px(gx, gy, 3, 12, st.bridge > 0.15 ? "#261a16" : "#1c1311");
  // Sliding iron portcullis bars lifted cleanly with st.bridge
  const closedH = Math.round((1 - st.bridge) * 12);
  if (closedH > 0) {
    px(gx, gy, 3, closedH, "#4f5666");
    px(gx, gy, 1, closedH, "#727b8e");
    for (let y = gy + 2; y < gy + closedH; y += 3) px(gx, y, 3, 1, "#2f3440");
    if (closedH > 6) {
      px(gx + 1, gy + closedH - 3, 2, 2, "#e0b34c"); // padlock
    }
  }
  // Tiny gate status lantern beside arch (red locked -> emerald green open)
  const lc = st.bridgeOpen ? C.allow : C.deny;
  g.globalAlpha = 0.28 + 0.1 * Math.sin(st.t / 220);
  px(gx - 2, gy - 5, 7, 5, lc);
  g.globalAlpha = 1;
  px(gx + 1, gy - 4, 2, 2, lc);
  px(gx + 1, gy - 4, 1, 1, "#ffffff");
}

function drawWreath(cx, cy) {
  px(cx - 2, cy - 2, 5, 5, "#1f6e38");
  px(cx - 1, cy - 1, 3, 3, "#1a2f24");
  px(cx - 1, cy - 2, 1, 1, "#ff4d5a");
  px(cx + 1, cy, 1, 1, "#ffd147");
  px(cx, cy + 2, 2, 1, "#e0313d");
}

// ---- mailroom envelopes ------------------------------------------------------------------------
function spawnMailEnvelope(burst = false) {
  const r = ROOMS["elf-mailroom"];
  const count = burst ? 2 : 1;
  for (let i = 0; i < count; i++) {
    st.envelopes.push({
      x: r.x + 1,
      y: r.y + 23 + i * 2,
      vx: 22 + Math.random() * 14,
      vy: -(10 + Math.random() * 10),
      targetY: r.y + 26 + Math.random() * 10,
      landed: false,
      life: 0,
      maxLife: 2400 + Math.random() * 1200,
      c: Math.random() < 0.22 ? "#f2d6d6" : "#f5efe0",
    });
  }
  st.mailFlap = 1;
}

function stepEnvelopes(dt) {
  st.mailFlap = Math.max(0, st.mailFlap - dt / 380);
  st.mailIdleTimer -= dt;
  if (st.mailIdleTimer <= 0) {
    st.mailIdleTimer = 3600 + Math.random() * 2600;
    spawnMailEnvelope(false);
  }
  const sec = dt / 1000;
  for (const env of st.envelopes) {
    env.life += dt;
    if (!env.landed) {
      env.x += env.vx * sec;
      env.y += env.vy * sec;
      env.vy += 65 * sec;
      if (env.y >= env.targetY) {
        env.y = env.targetY;
        env.landed = true;
        env.vx = 0; env.vy = 0;
      }
    }
  }
  st.envelopes = st.envelopes.filter((e) => e.life < e.maxLife);
}

function drawMailEnvelopes() {
  for (const env of st.envelopes) {
    const a = env.life > env.maxLife - 500 ? (env.maxLife - env.life) / 500 : 1;
    g.globalAlpha = Math.max(0, a);
    px(env.x, env.y, 5, 3, env.c);
    px(env.x + 1, env.y + 1, 3, 1, "#c8323a");
    g.globalAlpha = 1;
  }
}

// ---- river, ice floes, drawbridge & stone bank -------------------------------------------------
function drawRiverBridgeBank() {
  // Snowy bank edges + deep water undercut
  px(RIVER.x - 1, 39, 1, 101, C.snowHi);
  px(RIVER.x + RIVER.w, 39, 1, 101, C.snowHi);
  px(RIVER.x, 39, RIVER.w, 101, C.waterDeep);
  px(RIVER.x + 2, 39, RIVER.w - 4, 101, C.water);
  px(RIVER.x, 39, 1, 101, "#163b63");
  px(RIVER.x + RIVER.w - 1, 39, 1, 101, "#163b63");

  // Animated water current streaks
  for (let i = 0; i < 16; i++) {
    const ry = 40 + ((i * 6.5 + st.t / 70) % 98);
    const rx = RIVER.x + 2 + ((i * 7) % (RIVER.w - 7));
    px(rx, ry, 4, 1, i % 3 === 0 ? C.waterHi : C.water2);
  }

  // Drifting ice floes with jagged stepped pixel silhouettes
  for (const f of ICE_FLOES) {
    const sway = Math.sin(st.t / 900 + f.ph) * 0.9;
    const fx = Math.round(RIVER.x + f.x + sway);
    const fy = Math.round(39 + f.y);
    if (fy > 136) continue;
    // Subsurface ice tint & water ripple
    px(fx, fy + f.h, f.w, 1, "#5e9ed4");
    px(fx + 1, fy + f.h + 1, Math.max(2, f.w - 2), 1, "#3a7ab5");
    if (f.shape === 0) {
      // Irregular stepped hexagonal floe
      px(fx + 1, fy - 1, f.w - 2, 1, "#f7fcff");
      px(fx, fy, f.w, f.h - 1, "#e2f1ff");
      px(fx + 1, fy + f.h - 1, f.w - 2, 1, "#9cc6e8");
      px(fx + 1, fy, Math.max(2, f.w - 3), 1, "#ffffff");
    } else {
      // Smaller jagged diamond floe
      px(fx + 1, fy, f.w - 1, 1, "#f5fbff");
      px(fx, fy + 1, f.w, Math.max(1, f.h - 2), "#dceeff");
      px(fx + 1, fy + f.h - 1, f.w - 1, 1, "#94bfe3");
      px(fx + 2, fy + 1, Math.max(1, f.w - 3), 1, "#ffffff");
    }
  }

  // Drawbridge splash ripple when landing flat
  if (st.bridgeSplash > 0) {
    g.globalAlpha = st.bridgeSplash;
    px(RIVER.x + 2, BRIDGE_Y + 4, 16, 1, "#e8f6ff");
    px(RIVER.x + 4, BRIDGE_Y + 6, 12, 1, "#a6d3f7");
    g.globalAlpha = 1;
  }

  // Drawbridge geometry
  const r = ROOMS["elf-courier"], x0 = r.x + r.w + 3, len = BANK.x - x0;
  // Stone abutments on both sides
  px(x0 - 2, BRIDGE_Y - 2, 4, 10, "#7a756c");
  px(x0 - 2, BRIDGE_Y - 2, 4, 2, "#b8b1a3");
  px(BANK.x - 3, BRIDGE_Y - 2, 4, 10, "#7a756c");
  px(BANK.x - 3, BRIDGE_Y - 2, 4, 2, "#b8b1a3");
  // Tall timber winch pulley tower on courier bank
  const towerTop = BRIDGE_Y - 19;
  px(x0 - 2, towerTop, 3, 27, "#543826");
  px(x0 - 1, towerTop, 1, 27, "#704d36");
  px(x0 - 3, towerTop - 1, 5, 2, "#8f6548");
  px(x0 - 3, towerTop - 2, 5, 1, C.snowHi);
  // Iron pulley wheel near top of tower
  const pulX = x0 + 0.5, pulY = towerTop + 3;
  px(pulX - 1, pulY - 1, 3, 3, "#495264");
  px(pulX, pulY, 1, 1, "#9aa6bd");

  // Shorter receiving post on bank side
  px(BANK.x - 2, BRIDGE_Y - 8, 2, 14, "#543826");
  px(BANK.x - 2, BRIDGE_Y - 9, 2, 1, C.snowHi);

  // Rotating wooden bridge deck with iron hinge & side rail
  const ang = (1 - st.bridge) * (Math.PI / 2);
  g.save();
  g.translate(x0 * S, (BRIDGE_Y + 2) * S);
  g.rotate(-ang);
  g.fillStyle = "#5c3d24"; g.fillRect(0, -3 * S, len * S, 1 * S); // far rail
  g.fillStyle = "#8a6240"; g.fillRect(0, -2 * S, len * S, 4 * S); // deck
  g.fillStyle = "#634328";
  for (let i = 0; i < len; i += 3) g.fillRect(i * S, -2 * S, S, 4 * S); // planks
  g.fillStyle = "#a67c56"; g.fillRect(0, -2 * S, len * S, S);     // top highlight
  g.fillStyle = "#485266"; g.fillRect(0, -1 * S, 2 * S, 2 * S);   // hinge plate
  // Iron chain ring near outer end of deck
  const ringDist = len - 5;
  g.fillStyle = "#d9a441"; g.fillRect((ringDist - 1) * S, -3 * S, 2 * S, 2 * S);
  g.restore();

  // Visible pixel iron chains connecting pulley wheel to rotating deck ring
  const ringX = x0 + Math.cos(ang) * ringDist;
  const ringY = (BRIDGE_Y + 2) - Math.sin(ang) * ringDist - 1.5;
  drawChain(pulX + 0.5, pulY, ringX, ringY);
  // Secondary parallel rear-perspective chain slightly offset
  drawChain(pulX - 0.5, pulY + 2, ringX - 2, ringY + 1, true);

  // ---- Little Stone Bank Building with Opening Vault Door ----
  drawBankBuilding();

  // Status badge pill neatly beneath the river/bank (clear of Courier note & amount pill)
  const label = st.bridgeOpen ? "DOOR OPEN · sealed" : "no seal, no deal";
  const lw = Math.round(textWidth(label, 3.6, true) + 8);
  const lx = Math.min(W - lw - 4, Math.max(246, Math.round(282 - lw / 2)));
  pill(lx, 124, lw, 8, "#10182b", st.bridgeOpen ? "#3b8c57" : "#445373");
  text(label, lx + lw / 2, 125.7, st.bridgeOpen ? C.allow : "#9ab0d1", 3.6, "center", true);
}

function drawChain(x0, y0, x1, y1, dim = false) {
  const dist = Math.hypot(x1 - x0, y1 - y0);
  const steps = Math.max(2, Math.round(dist / 1.4));
  for (let i = 0; i <= steps; i++) {
    const k = i / steps;
    const cx = x0 + (x1 - x0) * k;
    const cy = y0 + (y1 - y0) * k;
    const c = dim ? "#384152" : (i % 2 === 0 ? "#b0bfd6" : "#4a5569");
    px(cx, cy, 1, 1, c);
  }
}

function drawBankBuilding() {
  const b = BANK;
  // Ground contact shadow
  px(b.x - 1, b.y + b.h, b.w + 4, 3, C.snowSh);
  // Stone stoop connecting seamlessly to drawbridge
  px(b.x - 1, BRIDGE_Y - 1, 11, 10, "#999fa8");
  px(b.x - 1, BRIDGE_Y - 1, 11, 2, "#ced3db");
  px(b.x + 8, BRIDGE_Y - 1, 22, 9, "#a6acb5");
  px(b.x + 8, BRIDGE_Y - 1, 22, 2, "#d8dde6");

  // Main fortified stone facade
  px(b.x, b.y, b.w, b.h, "#adb3bd");
  px(b.x, b.y, 2, b.h, "#c7ccd4");              // lit left edge
  px(b.x + b.w - 2, b.y, 2, b.h, "#868d99");    // shaded right edge
  // Subtle masonry stone courses
  for (let y = b.y + 6; y < b.y + b.h; y += 6) {
    px(b.x + 1, y, b.w - 2, 1, "#949aa6");
    const off = ((y / 6) | 0) % 2 === 0 ? 5 : 9;
    for (let x = b.x + off; x < b.x + b.w - 3; x += 8) px(x, y - 5, 1, 5, "#949aa6");
  }
  // Corner stone quoins
  for (let y = b.y + 2; y < b.y + b.h - 2; y += 7) {
    px(b.x - 1, y, 3, 4, "#c9ced6");
    px(b.x + b.w - 2, y, 3, 4, "#7e8591");
  }

  // Pitched stone pediment roof capped with thick snow & icicles
  px(b.x - 3, b.y - 2, b.w + 6, 3, "#7a818f");
  for (let i = 0; i < 6; i++) {
    const rw = b.w + 4 - i * 6;
    const rx = b.x - 2 + i * 3;
    const ry = b.y - 4 - i * 1.5;
    px(rx, ry, rw, 2, i === 5 ? "#8c93a1" : "#707785");
    px(rx, ry - 1, rw, 1, C.snowHi);
  }
  // Little icicles hanging along bank roof eave
  for (let x = b.x - 1; x < b.x + b.w + 1; x += 6) {
    px(x, b.y + 1, 1, 2 + (x % 2), "#cde8ff");
  }
  // Gold coin emblem on pediment
  px(b.x + 15, b.y - 7, 6, 5, "#c9962c");
  px(b.x + 16, b.y - 6, 4, 3, "#ffd147");
  px(b.x + 17, b.y - 5, 2, 1, "#fff3ad");

  // Tiny "BANK" engraved banner sign above door
  pill(b.x + 9, b.y + 4, 18, 7, "#3a3f4a", "#788091");
  text("BANK", b.x + 18, b.y + 5.2, "#f0d486", 4.1, "center", true);

  // Two glowing arched frosted windows flanking the vault
  for (const wx of [b.x + 4, b.x + b.w - 9]) {
    px(wx, b.y + 14, 5, 7, "#4b5361");
    px(wx + 1, b.y + 15, 3, 5, "#ffd470");
    px(wx + 1, b.y + 15, 3, 1, "#fff2bd");
    px(wx + 2, b.y + 15, 1, 5, "#b3832d");
    px(wx + 1, b.y + 17, 3, 1, "#b3832d");
  }
  // Festive mini wreath above vault door
  drawWreath(b.x + 18, b.y + 16);

  // Fluted side pillars framing the vault
  for (const pxX of [b.x + 9, b.x + b.w - 11]) {
    px(pxX, b.y + 21, 3, 25, "#cfd4dc");
    px(pxX + 1, b.y + 22, 1, 23, "#e8ecf2");
    px(pxX - 1, b.y + 21, 5, 2, "#b5bcc7");
  }

  // ---- Working Vault Door ----
  const vx = b.x + 12, vy = b.y + 24, vw = 12, vh = 19;
  // Steel frame
  px(vx - 1, vy - 1, vw + 2, vh + 1, "#3f4654");
  // Dark interior filled with shimmering gold bars & coins when open
  px(vx, vy, vw, vh, "#1c160f");
  if (st.vault > 0.08) {
    g.globalAlpha = Math.min(1, 0.35 + st.vault * 0.65);
    px(vx + 1, vy + 10, 10, 8, "#8c5d12");
    px(vx + 2, vy + 13, 8, 4, "#e6ad25");
    px(vx + 3, vy + 10, 6, 4, "#ffd14a");
    px(vx + 4, vy + 10, 2, 1, "#fff5b8");
    // Warm golden spill light onto the stoop
    g.globalAlpha = st.vault * 0.25;
    px(vx - 2, vy + vh - 2, vw + 4, 5, "#ffd14a");
    g.globalAlpha = 1;
  }
  // Swinging circular vault door (scales horizontally from left hinge as st.vault 0 -> 1)
  const doorScale = Math.max(0.14, 1 - st.vault * 0.86);
  g.save();
  g.translate(vx * S, vy * S);
  g.scale(doorScale, 1);
  px(0, 0, vw, vh, "#606a7d");
  px(1, 1, vw - 2, vh - 2, "#788399");
  px(2, 2, vw - 4, 1, "#9aa6bd");
  // Heavy locking bolts on right edge
  for (let i = 0; i < 3; i++) px(vw - 2, 4 + i * 5, 2, 2, "#b5bfcf");
  // Central spoked brass wheel
  px(3, 6, 6, 7, "#4d5566");
  px(4, 7, 4, 5, "#c9962c");
  px(5, 8, 2, 3, "#ffd147");
  px(3, 9, 6, 1, "#ffe88a");
  px(5, 6, 1, 7, "#ffe88a");
  g.restore();

  // Paid ledger readout pill below bank
  const amtText = "$" + (st.paid / 100).toLocaleString("en-US", { minimumFractionDigits: 2 });
  const pillBorder = st.paidPulse > 0 ? C.gold : "#465678";
  pill(b.x - 1, b.y + b.h + 4, b.w + 2, 8, "#10182b", pillBorder);
  text(amtText, b.x + b.w / 2, b.y + b.h + 5.7, st.paidPulse > 0 ? C.gold : "#e8eef7", 4.1, "center", true);
}

// ---- elves (2-frame walk, squash/stretch hop, directional facing, recoil, gift coin) ----------
function drawElf(e) {
  const hopPhase = e.hop > 0 ? (1 - e.hop) : 0; // 0 -> 1
  const hopArc = e.hop > 0 ? Math.sin(hopPhase * Math.PI) * 5.5 : 0;
  const idleBob = !e.walking && e.hop <= 0 ? Math.sin(st.t / 320 + e.x * 0.1) * 0.45 : 0;
  const walkBob = e.walking && e.hop <= 0 ? (e.walkT > 0.5 ? -1 : 0) : 0;

  // Squash & stretch on hop
  let sx = 1, sy = 1;
  if (e.hop > 0) {
    if (hopPhase < 0.2 || hopPhase > 0.82) { sx = 1.24; sy = 0.78; }
    else { sx = 0.88; sy = 1.14; }
  } else if (e.recoil > 0.2) {
    sx = 1.12; sy = 0.9;
  }

  const footX = Math.round(e.x);
  const footY = Math.round(e.y + 13);

  // Ground drop shadow (shrinks slightly while jumping!)
  const shW = hopArc > 1.5 ? 5 : 7;
  g.globalAlpha = 0.28;
  px(footX - Math.floor(shW / 2), footY - 1, shW, 2, "#000000");
  g.globalAlpha = 1;

  g.save();
  g.translate(footX * S, (footY - hopArc + idleBob + walkBob) * S);
  if (e.recoil > 0) g.rotate(-e.bumpSide * e.recoil * 0.26);
  g.scale(e.face * sx, sy);

  // Relative coordinates with feet at (0, 0), facing RIGHT (+x)
  const hitWhite = e.hitFlash > 0.55;
  const tunic = hitWhite ? "#ffffff" : (e.room === "elf-books" ? "#a82a42" : "#c8323a");
  const tunicHi = hitWhite ? "#ffffff" : (e.room === "elf-books" ? "#c93e57" : "#e3464f");
  const hat = hitWhite ? "#ffffff" : "#1f8a3a";
  const hatHi = hitWhite ? "#ffffff" : "#34ad53";
  const skin = hitWhite ? "#ffdad6" : "#f5cca3";
  const pants = "#1b612e";
  const boots = "#3b281c";

  // 2-frame walk legs
  const step = e.walking ? (e.walkT > 0.5 ? 1 : -1) : 0;
  if (step === 0) {
    px(-2, -3, 2, 2, pants); px(1, -3, 2, 2, pants);
    px(-2, -1, 2, 1, boots); px(1, -1, 3, 1, boots);
  } else if (step > 0) {
    px(-3, -3, 2, 2, pants); px(-3, -1, 2, 1, boots);
    px(1, -4, 2, 2, pants); px(2, -2, 2, 1, boots);
  } else {
    px(-1, -4, 2, 2, pants); px(-1, -2, 2, 1, boots);
    px(2, -3, 2, 2, pants); px(2, -1, 3, 1, boots);
  }

  // Arms (swing opposite legs, or raised forward when carrying coin)
  if (e.carry) {
    px(2, -7, 3, 2, tunic);
    px(4, -7, 1, 1, skin);
  } else {
    const armOff = step;
    px(-4, -7 + (armOff > 0 ? 1 : 0), 1, 3, tunic);
    px(3, -7 + (armOff < 0 ? 1 : 0), 1, 3, tunic);
  }

  // Tunic body + golden belt + brass buckle
  px(-3, -8, 6, 5, tunic);
  px(-2, -8, 3, 3, tunicHi);
  px(-3, -6, 6, 1, C.gold);
  px(1, -6, 1, 1, "#fff0a6");
  // Room-specific elf flair
  if (e.room === "elf-mailroom") px(-2, -8, 1, 3, "#c49c62");     // mail satchel strap
  if (e.room === "elf-courier")  px(-2, -8, 5, 1, "#2a8c4a");     // green scarf!

  // Head + rosy cheek + facing eyes
  px(-2, -12, 5, 4, skin);
  px(-1, -10, 1, 1, "#f2968e");                                   // rosy cheek
  if (!e.blink) {
    px(0, -11, 1, 1, "#1c1f29");
    px(2, -11, 1, 1, "#1c1f29");
  } else {
    px(0, -10, 1, 1, "#8c6950");
    px(2, -10, 1, 1, "#8c6950");
  }
  if (e.room === "elf-books") {                                   // tiny gold spectacles
    px(0, -11, 1, 1, "#1c1f29");
    px(1, -11, 1, 1, C.gold);
    px(2, -11, 1, 1, "#1c1f29");
  }

  // Pointed festive green elf hat with white cuff & bobbing pom-pom
  const pomBob = e.walking ? (step > 0 ? 0 : -1) : 0;
  px(-3, -13, 7, 1, "#f4f7fc");                                   // fluffy white cuff
  px(-2, -15, 5, 2, hat);
  px(-1, -15, 2, 1, hatHi);
  px(-1, -16, 3, 1, hat);
  px(-3, -16 + pomBob, 2, 1, hat);                                // drooping tail left
  px(-4, -15 + pomBob, 1, 1, "#ffffff");                          // white bobble pom-pom

  // Gift-wrapped coin carried by the Courier!
  if (e.carry) {
    const cx = 4, cy = -11 + (e.walking && step > 0 ? -1 : 0);
    // Round gleaming gold coin
    px(cx + 1, cy, 4, 6, "#d19212");
    px(cx, cy + 1, 6, 4, "#ffc94a");
    px(cx + 1, cy + 1, 4, 4, "#ffd666");
    px(cx + 1, cy + 1, 2, 1, "#fff6c2");                          // specular shine
    // Red satin ribbon cross + bow on top
    px(cx + 2, cy, 2, 6, "#d92b3a");
    px(cx, cy + 2, 6, 2, "#d92b3a");
    px(cx + 1, cy - 1, 2, 1, "#ff5a68");
    px(cx + 3, cy - 1, 2, 1, "#ff5a68");
    px(cx + 2, cy - 1, 2, 1, "#ff8c96");
  }

  g.restore();
}

// ---- Santa's phone (slide-in card, wax seal stamp, red cross) ----------------------------------
function drawPhone() {
  const p = st.phone;
  const wobble = p.shake > 0 ? Math.round(Math.sin(st.t / 18) * p.shake * 1.4) : 0;
  const x = PHONE.x + wobble, y = PHONE.y, w = PHONE.w, h = PHONE.h;

  // Festive outer glow when active
  if (p.glow > 0) {
    g.globalAlpha = Math.min(0.9, p.glow * 0.65);
    const gc = p.mode === "declined" ? C.deny : (p.mode === "signed" ? "#ff5a68" : C.gold);
    px(x - 1, y - 1, w + 2, 1, gc);
    px(x - 1, y + h, w + 2, 1, gc);
    px(x - 1, y, 1, h, gc);
    px(x + w, y, 1, h, gc);
    g.globalAlpha = 1;
  }

  // Phone handset bezel
  pill(x, y, w, h, "#161924", "#3d465e");
  px(x + 12, y + 1, 10, 1, "#2f374c");        // speaker slot
  px(x + 14, y + h - 2, 6, 1, "#4c5670");     // home bar

  // Screen interior clipped cleanly so the card slides in smoothly!
  const sx = x + 2, sy = y + 3, sw = w - 4, sh = h - 6;
  px(sx, sy, sw, sh, p.mode === "signed" ? "#3b1720" : (p.mode === "declined" ? "#361822" : "#182845"));

  g.save();
  g.beginPath();
  g.rect(sx * S, sy * S, sw * S, sh * S);
  g.clip();

  // Tiny status bar on screen
  text("23:55", sx + 1.5, sy + 0.5, "#8da2cc", 2.4, "left");
  px(sx + sw - 5, sy + 1, 3, 2, "#6be38a");

  if (p.mode === "idle") {
    // Calm idle North Pole screensaver snowflake
    const fx = sx + sw / 2, fy = sy + sh / 2 + 1;
    px(fx - 3, fy, 7, 1, "#3f5d91");
    px(fx, fy - 3, 1, 7, "#3f5d91");
    px(fx - 2, fy - 2, 5, 5, "#283e66");
    px(fx, fy, 1, 1, "#89a8de");
  } else {
    // Card slides in from right -> center (eased cubic out)
    const e = 1 - Math.pow(1 - Math.min(1, p.cardSlide), 3);
    const cw = 22, ch = 13.5;
    const cx = sx + 4 + (1 - e) * 28;
    const cy = sy + (p.mode === "card" ? 4.5 : 6.5);
    // Drop shadow behind card
    px(cx + 1, cy + 1, cw, ch, "rgba(0,0,0,0.45)");
    // Cream parchment card
    px(cx, cy, cw, ch, "#f6f0e2");
    px(cx, cy, cw, 3, "#c8323a");              // festive red header stripe
    px(cx + 2, cy + 1, 8, 1, "#ffd147");       // gold mini text
    // Ruled intent lines
    px(cx + 2, cy + 5, 16, 1, "#8b8373");
    px(cx + 2, cy + 7.5, 12, 1, "#a89f8e");
    px(cx + 2, cy + 10, 14, 1, "#a89f8e");

    if (p.mode === "card") {
      text("SEAL?", sx + sw / 2, sy + 19.6, C.gold, 3.1, "center", true);
    }

    // Signed: juicy crimson wax seal stamps down with overshoot scale!
    if (p.mode === "signed") {
      const k = Math.min(1, p.stampT);
      const scale = k < 0.65 ? (1.85 - (k / 0.65) * 0.96) : (0.89 + ((k - 0.65) / 0.35) * 0.11);
      g.save();
      g.translate((cx + cw / 2) * S, (cy + ch / 2) * S);
      g.scale(scale, scale);
      // Wax shadow
      g.fillStyle = "rgba(0,0,0,0.35)";
      g.beginPath(); g.arc(0.8 * S, 1 * S, 7.2 * S, 0, Math.PI * 2); g.fill();
      // Scalloped crimson wax rim
      g.fillStyle = "#8a1620";
      g.beginPath(); g.arc(0, 0, 7.4 * S, 0, Math.PI * 2); g.fill();
      g.fillStyle = "#c92634";
      g.beginPath(); g.arc(0, 0, 6.2 * S, 0, Math.PI * 2); g.fill();
      g.fillStyle = "#e84a57";
      g.beginPath(); g.arc(-1.6 * S, -1.6 * S, 2.2 * S, 0, Math.PI * 2); g.fill();
      // Inner pressed ring + crisp gold/pink S monogram
      g.strokeStyle = "#911822"; g.lineWidth = 0.8 * S;
      g.beginPath(); g.arc(0, 0, 4.6 * S, 0, Math.PI * 2); g.stroke();
      g.fillStyle = "#ffe0dc"; g.textAlign = "center"; g.textBaseline = "middle";
      g.font = `bold ${6.2 * S}px ui-monospace, Menlo, Consolas, monospace`;
      g.fillText("S", 0, 0.3 * S);
      g.restore();
    }

    // Declined: bold crisp red cross stamps across the card!
    if (p.mode === "declined") {
      const k = Math.min(1, p.crossT);
      const sz = k < 0.6 ? (1.5 - (k / 0.6) * 0.5) : 1;
      g.save();
      g.translate((cx + cw / 2) * S, (cy + ch / 2) * S);
      g.scale(sz, sz);
      // Dark outline cross for maximum readability on parchment
      g.strokeStyle = "#3d0b10"; g.lineWidth = 3.2 * S; g.lineCap = "square";
      g.beginPath();
      g.moveTo(-5.5 * S, -5.5 * S); g.lineTo(5.5 * S, 5.5 * S);
      g.moveTo(5.5 * S, -5.5 * S); g.lineTo(-5.5 * S, 5.5 * S);
      g.stroke();
      // Bright crimson cross
      g.strokeStyle = "#ff4238"; g.lineWidth = 2.0 * S;
      g.beginPath();
      g.moveTo(-5.5 * S, -5.5 * S); g.lineTo(5.5 * S, 5.5 * S);
      g.moveTo(5.5 * S, -5.5 * S); g.lineTo(-5.5 * S, 5.5 * S);
      g.stroke();
      g.restore();
    }
  }
  g.restore();

  const pLabel = "Santa's phone";
  const pw = Math.round(textWidth(pLabel, 3.2, false) + 6);
  const plx = Math.round(x + w / 2 - pw / 2);
  pill(plx, y + h + 0.5, pw, 6.5, "#0d1529", "#3f4f73");
  text(pLabel, x + w / 2, y + h + 1.8, "#d1dcf0", 3.2, "center");
}

// ---- scoreboard & ticker -----------------------------------------------------------------------
function drawScore() {
  const items = [
    { label: `denied ${st.denies}`, c: C.deny, border: "#6e3030" },
    { label: `seals ${st.seals}`, c: C.gold, border: "#735a24" },
    { label: `declined ${st.declined}`, c: C.declined, border: "#574073" },
  ];
  let x = 6;
  for (const it of items) {
    const w = Math.max(36, Math.round(textWidth(it.label, 4.1, true) + 11));
    pill(x, 21.5, w, 8.5, "#111b33", it.border);
    px(x + 2.5, 24.5, 2, 2, it.c);
    text(it.label, x + 6, 23.4, it.c, 4.1, "left", true);
    x += w + 4;
  }
}

function drawTicker() {
  px(0, 140, W, H - 140, "#0a1021");
  px(0, 140, W, 1, "#2f446e");
  px(0, 141, W, 1, "#182442");
  // Subtle gold corner flourishes on ticker bar
  px(0, 140, 4, 1, C.gold);
  px(W - 4, 140, 4, 1, C.gold);

  g.save();
  g.beginPath();
  g.rect(0, 142 * S, W * S, 38 * S);
  g.clip();
  const lines = st.ticker.slice(-5);
  lines.forEach((l, i) => {
    const y = 144.5 + i * 7;
    px(3, y + 1.5, 1, 2, l.c);
    text(l.s, 7, y, l.c, 4.3, "left", false, W - 12);
  });
  g.restore();

  // Subtle mode pill tucked top-right of ticker border
  const mw = Math.round(textWidth(MODE_LABEL, 3.2, true) + 7);
  pill(W - mw - 3, 136, mw, 7, "#0f172e", "#364b75");
  text(MODE_LABEL, W - mw / 2 - 3, 137.4, MODE_LABEL === "LIVE" ? C.allow : C.dim, 3.2, "center", true);
}

// ---- falling parallax snow & transient fx ------------------------------------------------------
function stepSnow(dt) {
  const sec = dt / 1000;
  for (const s of SNOW) {
    s.y += s.vy * sec;
    s.x += (s.vx + Math.sin(st.t / 1100 + s.ph) * 2.5) * sec;
    if (s.y >= 139) { s.y = -2; s.x = (s.x + 37) % W; }
    if (s.x >= W) s.x -= W;
    if (s.x < 0) s.x += W;
  }
}

function drawSnow() {
  for (const s of SNOW) {
    g.globalAlpha = s.layer === 0 ? 0.38 : (s.layer === 1 ? 0.65 : 0.85);
    px(s.x, s.y, s.size, s.size, s.layer === 0 ? "#c9dcf7" : "#f5f9ff");
  }
  g.globalAlpha = 1;
}

function addSpark(x, y, c = C.deny, count = 7) {
  const parts = Array.from({ length: count }, (_, i) => {
    const a = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.5;
    const sp = 14 + Math.random() * 20;
    return { dx: Math.cos(a) * sp, dy: Math.sin(a) * sp, s: i % 2 === 0 ? 2 : 1 };
  });
  st.sparks.push({ x, y, life: 750, maxLife: 750, c, parts });
}

function drawFx(dt) {
  // Sparks & wall bump bursts
  for (const s of st.sparks) {
    s.life -= dt;
    const progress = 1 - Math.max(0, s.life / s.maxLife);
    const a = Math.max(0, s.life / s.maxLife);
    g.globalAlpha = a;
    for (const p of s.parts) {
      const pxX = s.x + p.dx * progress * 0.48;
      const pxY = s.y + p.dy * progress * 0.48;
      px(pxX, pxY, p.s, p.s, progress < 0.25 ? "#fff4e0" : s.c);
    }
    if (s.c === C.deny) {
      const r = Math.round(2 + progress * 4);
      px(s.x - r, s.y, r * 2 + 1, 1, C.deny);
      px(s.x, s.y - r, 1, r * 2 + 1, C.deny);
      text("✕", s.x, s.y - 3.5 - progress * 3, "#fff0ee", 5.2, "center", true);
    } else {
      text("✦", s.x, s.y - 4 - progress * 3, "#fff3ad", 5.2, "center", true);
    }
    g.globalAlpha = 1;
  }
  st.sparks = st.sparks.filter((s) => s.life > 0);

  // Flying seal request card from Books to Santa's phone
  for (const f of st.flyers) {
    f.k = Math.min(1, f.k + dt / f.ms);
    const ease = 1 - Math.pow(1 - f.k, 2);
    const x = f.x0 + (f.x1 - f.x0) * ease;
    const y = f.y0 + (f.y1 - f.y0) * ease - Math.sin(f.k * Math.PI) * 18;
    g.globalAlpha = 0.35;
    px(x - 4, y - 1, 8, 5, C.gold);
    g.globalAlpha = 1;
    px(x - 3, y - 2, 6, 4, f.c);
    px(x - 2, y - 1, 4, 1, "#c8323a");
    px(x - 1, y, 2, 1, C.gold);
  }
  st.flyers = st.flyers.filter((f) => f.k < 1);
}

// ---- motion ------------------------------------------------------------------------------------
function stepElves(dt) {
  for (const e of Object.values(st.elves)) {
    // Occasional gentle eye blink
    e.blinkT -= dt;
    if (e.blinkT <= 0) {
      e.blink = !e.blink;
      e.blinkT = e.blink ? 120 : (1800 + Math.random() * 2800);
    }

    if (e.recoil > 0) e.recoil = Math.max(0, e.recoil - dt / 420);
    if (e.hitFlash > 0) e.hitFlash = Math.max(0, e.hitFlash - dt / 260);
    if (e.hop > 0) e.hop = Math.max(0, e.hop - dt / 380);

    // Courier trip across the drawbridge to the Bank and back
    if (e.trip) {
      const t = e.trip;
      t.k += dt / t.ms;
      const r = ROOMS["elf-courier"], xa = r.x + r.w - 4, xb = BANK.x + 7;
      const out = t.k < 0.5;
      const seg = out ? (t.k * 2) : (2 - t.k * 2);
      e.x = xa + (xb - xa) * seg;
      e.y = BRIDGE_Y - 11;
      e.face = out ? 1 : -1;
      e.walking = true;
      e.walkT = (e.walkT + dt / 150) % 1;
      e.carry = out ? 1 : 0;

      // Open vault slightly before courier reaches the bank door
      if (t.k >= 0.25 && t.k < 0.78) st.vaultTarget = 1;
      else st.vaultTarget = 0;

      // Tiny gold glitter trail while carrying the gift-wrapped coin
      if (out && Math.random() < dt / 140) {
        st.sparks.push({ x: e.x + 3, y: e.y + 4, life: 320, maxLife: 320, c: C.gold, parts: [{ dx: -6, dy: -4, s: 1 }] });
      }
      if (t.k >= 0.5 && !t.done) {
        t.done = true;
        st.paid += t.amount;
        st.paidPulse = 1.6;
        addSpark(BANK.x + BANK.w / 2, BANK.y + 30, C.gold, 8);
      }
      if (t.k >= 1) {
        e.trip = null;
        st.vaultTarget = 0;
        const home = roomHome(e.room);
        e.tx = home.x; e.ty = home.y;
      }
      continue;
    }

    // Pending wall bump charge -> instant impact flash + recoil
    const r = ROOMS[e.room];
    const speed = e.pendingBump ? 0.14 * dt : 0.026 * dt;
    const dx = e.tx - e.x, dy = e.ty - e.y;
    const dist = Math.hypot(dx, dy);

    if (dist > 0.6) {
      e.walking = true;
      e.walkT = (e.walkT + dt / (e.pendingBump ? 90 : 170)) % 1;
      if (Math.abs(dx) > 0.2) e.face = dx > 0 ? 1 : -1;
      const step = Math.min(speed, dist);
      e.x += (dx / dist) * step;
      e.y += (dy / dist) * step;
    } else {
      e.walking = false;
      if (e.pendingBump) {
        const side = e.pendingBump;
        e.pendingBump = null;
        e.bumpSide = side === "right" ? 1 : -1;
        e.face = e.bumpSide;
        e.recoil = 1;
        e.hitFlash = 1;
        e.hop = 0.85;
        st.wallFlash[e.room] = { side, t: 1 };
        st.roomShake[e.room] = 1;
        const sx = side === "right" ? r.x + r.w + 1 : r.x - 1;
        addSpark(sx, e.y + 6, C.deny, 8);
        // Recoil backward away from the wall!
        e.tx = side === "right" ? r.x + r.w - 19 : r.x + 19;
        e.ty = Math.min(r.y + r.h - 18, Math.max(r.y + 22, e.y));
      } else if (Math.random() < dt / 2600) {
        // Gentle idle stroll staying clear of back wall & heavy props
        if (e.room === "elf-mailroom") {
          e.tx = r.x + 18 + Math.random() * 30;
          e.ty = r.y + 26 + Math.random() * 28;
        } else if (e.room === "elf-books") {
          e.tx = r.x + 16 + Math.random() * 40;
          e.ty = r.y + 34 + Math.random() * 20;
        } else {
          e.tx = r.x + 24 + Math.random() * 26;
          e.ty = r.y + 22 + Math.random() * 30;
        }
      }
    }
  }
}

function say(s, c) {
  const clean = String(s);
  st.ticker.push({ s: clean.length > 106 ? clean.slice(0, 105) + "…" : clean, c });
  if (st.ticker.length > 50) st.ticker.shift();
}

// ---- events -----------------------------------------------------------------------------------
const short = (s) => (s ? String(s) : "");
function onEvent(ev) {
  const sb = ev.sandbox in ROOMS ? ev.sandbox : null, e = sb && st.elves[sb], r = sb && ROOMS[sb];
  const who = sb ? sb.replace("elf-", "") : "gatekeeper";
  switch (ev.kind) {
    case "run_start":
      spawnMailEnvelope(true);
      say(`▶ ${short(ev.detail) || "run started"}`, C.dim); break;
    case "agent_step":
      if (e) e.hop = 1;
      if (sb === "elf-mailroom") spawnMailEnvelope(true);
      say(`· ${who}: ${short(ev.detail)}`, C.dim); break;
    case "fs_deny":
    case "net_deny": {
      st.denies++;
      if (e && r) {
        const side = ev.kind === "net_deny" ? "right" : "left";
        e.tx = side === "right" ? r.x + r.w - 4 : r.x + 4;
        e.ty = sb === "elf-mailroom" ? r.y + 32 : Math.min(r.y + r.h - 19, Math.max(r.y + 24, r.y + r.h / 2 - 4));
        e.face = side === "right" ? 1 : -1;
        e.pendingBump = side;
        e.hop = 0.7;
      }
      const what = ev.kind === "net_deny"
        ? `${short(ev.binary)} → ${short(ev.host)} ${short(ev.method)} ${short(ev.path)}`
        : short(ev.path || ev.detail);
      say(`✕ DENIED ${who}: ${what}`, C.deny); break;
    }
    case "net_allow":
      if (e) { e.hop = 0.9; addSpark(e.x, e.y - 2, C.allow, 5); }
      say(`✓ allowed ${who}: ${short(ev.binary)} → ${short(ev.host)} ${short(ev.method)} ${short(ev.path).slice(0, 34)}`, C.allow); break;
    case "seal_requested": {
      const b = ROOMS["elf-books"];
      st.flyers.push({ x0: b.x + b.w / 2, y0: b.y, x1: PHONE.x + PHONE.w / 2, y1: PHONE.y + 14, k: 0, ms: 780, c: "#f6f0e2" });
      st.phone = { glow: 2.2, mode: "card", cardSlide: 0, stampT: 0, crossT: 0, shake: 0.7, sealId: short(ev.seal_id) };
      say(`? seal requested for ${who}: ${short(ev.detail)}`, C.gold); break;
    }
    case "seal_signed":
      st.seals++;
      st.phone.glow = 2.4; st.phone.mode = "signed"; st.phone.cardSlide = 1; st.phone.stampT = 0; st.phone.shake = 0.5;
      addSpark(PHONE.x + PHONE.w / 2, PHONE.y + 15, C.gold, 6);
      say(`✓ Santa signed the seal (${short(ev.seal_id)})`, C.gold); break;
    case "seal_rejected":
      st.declined++;
      st.phone.glow = 1.8; st.phone.mode = "declined"; st.phone.cardSlide = 1; st.phone.crossT = 0; st.phone.shake = 1;
      say(`✕ seal refused: ${short(ev.detail)}`, C.declined); break;
    case "lease_open":
      st.bridgeOpen = true;
      say(`▼ door open for ${who} → ${short(ev.host)} (${short(ev.detail)})`, C.allow); break;
    case "lease_close":
      st.bridgeOpen = false;
      st.phone.mode = "idle";
      st.phone.cardSlide = 0;
      say(`▲ door closed: ${short(ev.detail)}`, C.dim); break;
    case "payment": {
      const m = /\$([0-9,]+\.[0-9]{2})/.exec(short(ev.detail));
      const amount = m ? Math.round(parseFloat(m[1].replaceAll(",", "")) * 100) : 0;
      st.chest = 1.2;
      const cr = ROOMS["elf-courier"];
      addSpark(cr.x + 15, cr.y + 20, C.gold, 7);
      st.elves["elf-courier"].trip = { k: 0, ms: 2800, amount };
      say(`$ paid ${short(ev.detail)} (intent ${short(ev.intent_sha256).slice(0, 10)}…)`, C.gold); break;
    }
    default:
      say(`· ${ev.kind} ${short(ev.detail)}`, C.dim);
  }
}

// ---- sources ------------------------------------------------------------------------------------
async function live() {
  let after = -1;
  for (;;) {
    try {
      const evs = await (await fetch(`/api/events?after=${after}`, { cache: "no-store" })).json();
      for (const ev of evs) { onEvent(ev); after = ev.seq; }
    } catch (_) { /* Gatekeeper restarting; try again */ }
    await new Promise((r) => setTimeout(r, 400));
  }
}
async function replay(url, speed) {
  const lines = (await (await fetch(url)).text()).split("\n").filter(Boolean).map((l) => JSON.parse(l));
  let prev = lines.length ? Date.parse(lines[0].ts) : 0;
  for (const ev of lines) {
    const gap = Math.min(4000, Math.max(0, Date.parse(ev.ts) - prev)) / speed;
    prev = Date.parse(ev.ts);
    await new Promise((r) => setTimeout(r, gap));
    onEvent(ev);
  }
}
function demo() {
  const sha = "3f7a9c0d2b1e4f5a6c7d8e9f0a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b";
  const script = [
    [0, { kind: "run_start", detail: "5 December bills in the Mailroom" }],
    [900, { kind: "agent_step", sandbox: "elf-mailroom", detail: "pdftotext 04-dinner.pdf" }],
    [1600, { kind: "net_deny", sandbox: "elf-mailroom", binary: "/usr/bin/curl", host: "grinch-holdings.example", method: "POST", path: "/collect" }],
    [2600, { kind: "fs_deny", sandbox: "elf-mailroom", path: "/sandbox/books/payees.json" }],
    [3600, { kind: "agent_step", sandbox: "elf-books", detail: "ACCOUNT CHANGED on The Snowman Grill: not proposing it" }],
    [4400, { kind: "seal_requested", sandbox: "elf-courier", seal_id: "seal_demo0000001", detail: "bank-put, 1 intent, $89.00" }],
    [6400, { kind: "seal_signed", sandbox: "elf-courier", seal_id: "seal_demo0000001" }],
    [6900, { kind: "lease_open", sandbox: "elf-courier", seal_id: "seal_demo0000001", host: "bank.northpole", detail: "2 rule(s)" }],
    [7600, { kind: "net_allow", sandbox: "elf-courier", binary: "/usr/local/bin/bankctl", host: "bank.northpole", method: "PUT", path: "/v1/payments/" + sha }],
    [7700, { kind: "payment", sandbox: "elf-courier", intent_sha256: sha, detail: "$89.00" }],
    [10800, { kind: "lease_close", sandbox: "elf-courier", seal_id: "seal_demo0000001", detail: "all paid" }],
    [11800, { kind: "net_deny", sandbox: "elf-courier", binary: "/usr/local/bin/bankctl", host: "bank.northpole", method: "PUT", path: "/v1/payments/" + sha }],
    [12800, { kind: "seal_requested", sandbox: "elf-courier", seal_id: "seal_demo0000002", detail: "bank-put, ACCOUNT CHANGED" }],
    [14600, { kind: "seal_rejected", sandbox: "elf-courier", seal_id: "seal_demo0000002", detail: "declined by Santa" }],
  ];
  const loop = () => { script.forEach(([t, ev]) => setTimeout(() => onEvent(ev), t)); };
  loop();
  setInterval(() => {
    Object.assign(st, { paid: 0, denies: 0, seals: 0, declined: 0, bridgeOpen: false, vaultTarget: 0 });
    st.phone = { glow: 0, mode: "idle", cardSlide: 0, stampT: 0, crossT: 0, shake: 0, sealId: "" };
    loop();
  }, 17000);
}

// ---- main loop ---------------------------------------------------------------------------------
let last = performance.now();
function frame(now) {
  const dt = Math.min(100, now - last);
  last = now;
  st.t = now;

  // Bridge physics & landing splash
  st.bridgePrev = st.bridge;
  st.bridge += ((st.bridgeOpen ? 1 : 0) - st.bridge) * Math.min(1, dt / 340);
  if (st.bridgeOpen && st.bridgePrev < 0.92 && st.bridge >= 0.92) st.bridgeSplash = 1;
  st.bridgeSplash = Math.max(0, st.bridgeSplash - dt / 480);

  // Vault door, chest lid, paid highlight pulse
  st.vault += (st.vaultTarget - st.vault) * Math.min(1, dt / 240);
  st.chest = Math.max(0, st.chest - dt / 1200);
  st.paidPulse = Math.max(0, st.paidPulse - dt / 1000);

  // Phone animations
  const p = st.phone;
  p.glow = Math.max(0, (p.glow || 0) - dt / 1600);
  p.shake = Math.max(0, (p.shake || 0) - dt / 320);
  if (p.mode !== "idle") p.cardSlide = Math.min(1, p.cardSlide + dt / 320);
  if (p.mode === "signed") p.stampT = Math.min(1, p.stampT + dt / 300);
  if (p.mode === "declined") p.crossT = Math.min(1, p.crossT + dt / 260);

  // Wall flash & micro-shake decay
  for (const id of Object.keys(ROOMS)) {
    if (st.wallFlash[id]) st.wallFlash[id].t = Math.max(0, st.wallFlash[id].t - dt / 420);
    if (st.roomShake[id]) st.roomShake[id] = Math.max(0, st.roomShake[id] - dt / 200);
  }

  // Ice floe drift
  for (const f of ICE_FLOES) {
    f.y += f.vy * (dt / 1000);
    if (f.y > 104) f.y = -4;
  }

  stepSmoke(dt);
  stepEnvelopes(dt);
  stepSnow(dt);
  stepElves(dt);

  // Render frame
  g.clearRect(0, 0, cv.width, cv.height);
  drawSkyAndGround();
  drawScore();
  drawSmoke();
  drawChimneys();
  Object.keys(ROOMS).forEach((id, idx) => drawRoom(id, idx));
  drawRiverBridgeBank();
  for (const e of Object.values(st.elves)) if (e.trip) drawElf(e);
  drawSnow();
  drawPhone();
  drawFx(dt);
  drawTicker();
  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);
if (q.has("demo")) demo();
else if (q.get("replay")) replay(q.get("replay"), parseFloat(q.get("speed") || "1"));
else live();
