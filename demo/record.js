// Records the village canvas and the run's terminal output, both 1280x720, until the log says "== end of run ==".
// node demo/record.js LOG OUT_DIR MAX_SECONDS    Env: PLAYWRIGHT (path to playwright-core), CHROMIUM (path to the browser)
// The village is encoded from its own canvas (MediaRecorder); the terminal pane is a page that shows LOG as it grows.
const fs = require("fs"), path = require("path");
const { chromium } = require(process.env.PLAYWRIGHT);
const [log, out, max] = [process.argv[2], process.argv[3], Number(process.argv[4] || 600)];
const TERM = `<!doctype html><meta charset="utf-8"><style>body{margin:0;background:#0b1020;color:#d7dbe8;height:720px;overflow:hidden;
position:relative}pre{position:absolute;bottom:14px;left:18px;right:18px;margin:0;font:15px/21px Consolas,monospace;white-space:pre-wrap;
overflow-wrap:anywhere}</style><pre id="p"></pre>`;
const startRec = () => {
  const c = document.querySelector("canvas") , r = new MediaRecorder(c.captureStream(30), { mimeType: "video/webm;codecs=vp9", videoBitsPerSecond: 10e6 });
  let chain = Promise.resolve();
  r.ondataavailable = (e) => { chain = chain.then(async () => {
    const b = new Uint8Array(await e.data.arrayBuffer()); let s = "";
    for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode(...b.subarray(i, i + 32768));
    await window.saveChunk(btoa(s));
  }); };
  window.stopRec = () => new Promise((ok) => { r.onstop = () => chain.then(ok); r.stop(); });
  r.start(1000);
};
(async () => {
  fs.mkdirSync(out, { recursive: true });
  const b = await chromium.launch({ executablePath: process.env.CHROMIUM, headless: true,
    args: ["--disable-background-timer-throttling", "--disable-renderer-backgrounding", "--disable-backgrounding-occluded-windows"] });
  const size = { width: 1280, height: 720 };
  const vc = await b.newContext({ viewport: size }), v = await vc.newPage(), file = path.join(out, "village.webm");
  fs.writeFileSync(file, "");
  await v.exposeFunction("saveChunk", (s) => fs.appendFileSync(file, Buffer.from(s, "base64")));
  await v.goto("http://127.0.0.1:8079/village"); await v.waitForTimeout(1500); await v.evaluate(startRec);
  const tc = await b.newContext({ viewport: size, recordVideo: { dir: out, size } }), t = await tc.newPage();
  await t.setContent(TERM);
  const t0 = Date.now(); let shown = ""; let done = false, shots = 0;
  console.log("recording");
  while (!done && Date.now() - t0 < max * 1000) {
    const txt = fs.existsSync(log) ? fs.readFileSync(log, "utf8").replace(/\x1b\[[0-9;]*m/g, "") : "";
    if (txt !== shown) { shown = txt; await t.evaluate((s) => { document.getElementById("p").textContent = s; }, txt.slice(-6000)); }
    done = txt.includes("== end of run ==");
    if (Date.now() - t0 > shots * 60000) await v.screenshot({ path: path.join(out, `still-${shots++}.png`) });
    await t.waitForTimeout(250);
  }
  await v.waitForTimeout(4000); await v.screenshot({ path: path.join(out, "still-end.png") });
  await v.evaluate(() => window.stopRec());
  const tv = t.video(); await tc.close(); fs.renameSync(await tv.path(), path.join(out, "terminal.webm"));
  await b.close(); console.log(done ? "run ended" : "stopped at the time limit", Math.round((Date.now() - t0) / 1000), "s");
})().catch((e) => { console.error(e); process.exit(1); });
