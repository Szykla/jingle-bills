// Santa's phone: holds a non-extractable Ed25519 key in this browser and signs exactly the grant
// the Gatekeeper shows. Card text comes from the Gatekeeper's diff and books, never from an agent;
// the agent's own words are shown only in the grey "the agent says" box.
const API = new URL("./api/", location.href);
const $ = (s) => document.querySelector(s);
const status = (t) => { $("#status").textContent = t; };

// Same canonical form as belt/canonical.py: sorted keys, no spaces, UTF-8.
export function canonical(v) {
  if (Array.isArray(v)) return "[" + v.map(canonical).join(",") + "]";
  if (v && typeof v === "object")
    return "{" + Object.keys(v).sort().map((k) => JSON.stringify(k) + ":" + canonical(v[k])).join(",") + "}";
  return JSON.stringify(v);
}
const hex = (b) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
const b64u = (b) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

function db() {
  return new Promise((ok, no) => {
    const r = indexedDB.open("santa-seal", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("kv");
    r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
  });
}
async function kv(op, key, val) {
  const d = await db();
  return new Promise((ok, no) => {
    const tx = d.transaction("kv", op === "get" ? "readonly" : "readwrite");
    const r = op === "get" ? tx.objectStore("kv").get(key) : tx.objectStore("kv").put(val, key);
    r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
  });
}

async function keyPair() { return kv("get", "key"); }

async function makeKey() {
  const kp = await crypto.subtle.generateKey({ name: "Ed25519" }, false, ["sign", "verify"]);
  await kv("put", "key", kp);
  await kv("put", "counter", 0);
  await showPublic(kp);
  await poll(); setInterval(poll, 2000);
}

async function showPublic(kp) {
  const raw = await crypto.subtle.exportKey("raw", kp.publicKey);
  const r = await fetch(new URL("enroll", API), { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ public_key: hex(raw) }) });
  const { key_id, active, error } = await r.json();
  $("#pair").hidden = active === true;
  $("#make-key").hidden = true;
  $("#pub").textContent = r.ok ? "Your phone code. Tell it to Claude so the Gatekeeper trusts this phone: " : `Refused: ${error}`;
  if (r.ok) { const c = document.createElement("code"); c.textContent = key_id.match(/.{4}/g).join(" "); $("#pub").append(c); }
}

function el(tag, text, cls) { const e = document.createElement(tag); if (text != null) e.textContent = text; if (cls) e.className = cls; return e; }
const money = (minor) => (minor / 100).toLocaleString("en-US", { style: "currency", currency: "USD" });

function render(card) {
  const box = el("article", null, "card");
  box.append(el("h2", card.title));
  for (const f of card.flags || []) box.append(el("span", f.text, "flag" + (f.level === "calm" ? " calm" : "")));
  const t = el("table");
  for (const line of card.lines || []) {
    const tr = el("tr");
    tr.append(el("td", `${line.payee}\n${line.account}`), el("td", money(line.amount_minor), "amt"));
    t.append(tr);
  }
  box.append(t);
  if (card.agent_says) { const a = el("div", null, "agent"); a.append(el("b", "the agent says"), el("span", card.agent_says)); box.append(a); }
  box.append(el("div", card.policy_diff_text, "diff"));
  box.append(el("p", `Door: ${card.sandbox}, one use, closes after ${card.ttl}s.`, "muted"));
  const row = el("div", null, "row");
  const yes = el("button", "Seal it", "seal"); yes.type = "button";
  const no = el("button", "Decline", "no"); no.type = "button";
  yes.onclick = () => seal(card, box); no.onclick = () => decline(card, box);
  row.append(no, yes); box.append(row);
  return box;
}

async function seal(card, box) {
  const kp = await keyPair();
  const counter = ((await kv("get", "counter")) || 0) + 1;
  const now = Math.floor(Date.now() / 1000);
  const grant = { ...card.pending, version: 1, issued_at: now, expires_at: now + card.ttl, counter };
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(canonical(grant)));
  const sig = await crypto.subtle.sign({ name: "Ed25519" }, kp.privateKey, digest);
  const pub = await crypto.subtle.exportKey("raw", kp.publicKey);
  const key_id = hex(await crypto.subtle.digest("SHA-256", pub)).slice(0, 16);
  await kv("put", "counter", counter);
  const r = await fetch(new URL("seal", API), { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ grant, signature: b64u(sig), key_id }) });
  box.remove();
  status(r.ok ? "Sealed. The door is open for this one request." : `Refused: ${(await r.json()).error}`);
}

async function decline(card, box) {
  await fetch(new URL("decline", API), { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ seal_id: card.pending.seal_id }) });
  box.remove(); status("Declined. No door.");
}

const shown = new Set();
async function poll() {
  try {
    const r = await fetch(new URL("pending", API));
    const cards = await r.json();
    for (const c of cards) if (!shown.has(c.pending.seal_id)) { shown.add(c.pending.seal_id); $("#cards").append(render(c)); }
    if (!cards.length && !$("#cards").children.length) status("Nothing to seal. The elves are working.");
  } catch { status("Can't reach the Gatekeeper."); }
}

(async () => {
  if (!window.isSecureContext || !crypto.subtle) { status("Open this page over https (or localhost): the key needs a secure context."); return; }
  const kp = await keyPair();
  if (!kp) { $("#pair").hidden = false; $("#make-key").onclick = () => makeKey().catch((e) => status(`No key: ${e.message}`)); return; }
  await showPublic(kp); await poll(); setInterval(poll, 2000);
})();
