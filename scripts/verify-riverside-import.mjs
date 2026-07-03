// scripts/verify-riverside-import.mjs
// Issue #178: paste a local Riverside-style link with three WebM track URLs,
// import into Host/Guest buckets, confirm preview + presets + export, then
// confirm an unsupported link shows an error without wiping the setup.
import http from "node:http";
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function findChrome() {
  const candidates = [process.env.CHROME_BIN, "google-chrome", "chromium", "chromium-browser",
    "/root/.cache/ms-playwright/chromium-1148/chrome-linux/chrome",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"].filter(Boolean);
  for (const c of candidates) if (spawnSync(c, ["--version"], { encoding: "utf8" }).status === 0) return c;
  throw new Error("Chrome/Chromium was not found. Set CHROME_BIN to run riverside-import verification.");
}
function getFreePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.on("error", reject);
    s.listen(0, "127.0.0.1", () => { const { port } = s.address(); s.close(() => resolve(port)); });
  });
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function waitForExit(child, timeoutMs) {
  if (child.exitCode !== null || child.signalCode !== null) return Promise.resolve(true);
  return new Promise((resolve) => {
    let done = false;
    const finish = (ok) => { if (done) return; done = true; clearTimeout(t); child.off("exit", onExit); resolve(ok); };
    const onExit = () => finish(true);
    const t = setTimeout(() => finish(false), timeoutMs);
    child.once("exit", onExit);
  });
}
async function stopChrome(child) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  child.kill("SIGTERM");
  if (await waitForExit(child, 2000)) return;
  child.kill("SIGKILL");
  await waitForExit(child, 2000);
}
async function removeDirEventually(dir) {
  for (let i = 0; i < 8; i++) {
    try { fs.rmSync(dir, { recursive: true, force: true }); return; }
    catch (e) { if (i === 7) return; await sleep(100 * (i + 1)); }
  }
}
async function fetchJson(url, attempts = 60) {
  let last;
  for (let i = 0; i < attempts; i++) {
    try { const r = await fetch(url); if (r.ok) return await r.json(); last = new Error("HTTP " + r.status); }
    catch (e) { last = e; }
    await sleep(250);
  }
  throw last;
}
function connectWebSocket(url) {
  const ws = new WebSocket(url);
  const pending = new Map();
  let id = 0;
  ws.addEventListener("message", (event) => {
    const m = JSON.parse(event.data);
    if (!m.id || !pending.has(m.id)) return;
    const { resolve, reject } = pending.get(m.id);
    pending.delete(m.id);
    if (m.error) reject(new Error(JSON.stringify(m.error)));
    else resolve(m.result);
  });
  const ready = new Promise((resolve, reject) => {
    ws.addEventListener("open", resolve, { once: true });
    ws.addEventListener("error", reject, { once: true });
  });
  const send = (method, params = {}) => {
    const callId = ++id;
    ws.send(JSON.stringify({ id: callId, method, params }));
    return new Promise((resolve, reject) => pending.set(callId, { resolve, reject }));
  };
  return { ws, ready, send };
}

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".webm": "video/webm",
};

function startAppServer(port) {
  const tracks = new Map();
  const server = http.createServer((req, res) => {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "GET, PUT, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
    if (req.method === "OPTIONS") { res.writeHead(204); res.end(); return; }

    const url = new URL(req.url, `http://127.0.0.1:${port}`);

    if (req.method === "PUT" && url.pathname.startsWith("/tracks/")) {
      const name = decodeURIComponent(url.pathname.slice("/tracks/".length));
      const chunks = [];
      req.on("data", (c) => chunks.push(c));
      req.on("end", () => { tracks.set(name, Buffer.concat(chunks)); res.writeHead(204); res.end(); });
      return;
    }

    if (req.method === "GET" && url.pathname.startsWith("/tracks/")) {
      const name = decodeURIComponent(url.pathname.slice("/tracks/".length));
      const buf = tracks.get(name);
      if (!buf) { res.writeHead(404); res.end("not found"); return; }
      res.writeHead(200, { "Content-Type": "video/webm" });
      res.end(buf);
      return;
    }

    let rel = url.pathname === "/" ? "/index.html" : url.pathname;
    rel = path.normalize(rel).replace(/^(\.\.[/\\])+/, "");
    const filePath = path.join(root, rel);
    if (!filePath.startsWith(root)) { res.writeHead(403); res.end(); return; }
    fs.readFile(filePath, (err, data) => {
      if (err) { res.writeHead(404); res.end(); return; }
      res.writeHead(200, { "Content-Type": MIME[path.extname(filePath)] || "application/octet-stream" });
      res.end(data);
    });
  });

  return new Promise((resolve, reject) => {
    server.on("error", reject);
    server.listen(port, "127.0.0.1", () => resolve({ server, tracks }));
  });
}

function buildRiversideLink(basePort, tracks) {
  const payload = encodeURIComponent(JSON.stringify(tracks));
  return `https://riverside.fm/studio/recordings/pdc-verify#pdc-tracks=${payload}`;
}

function browserExpression(appPort) {
  return `
(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const assert = (c, m) => { if (!c) throw new Error(m); };
  const waitFor = async (fn, label, tries) => {
    for (let i = 0; i < (tries || 200); i++) { if (fn()) return; await sleep(50); }
    throw new Error(label);
  };
  const base = "http://127.0.0.1:${appPort}";

  async function makeVideo(name, color, freq) {
    const canvas = document.createElement("canvas");
    canvas.width = 320; canvas.height = 180;
    const ctx = canvas.getContext("2d");
    const stream = canvas.captureStream(12);
    const ac = new AudioContext();
    const osc = ac.createOscillator(); osc.frequency.value = freq || 440;
    const d = ac.createMediaStreamDestination(); osc.connect(d); osc.start();
    const mix = new MediaStream([...stream.getVideoTracks(), ...d.stream.getAudioTracks()]);
    const mimeType = MediaRecorder.isTypeSupported("video/webm;codecs=vp8,opus") ? "video/webm;codecs=vp8,opus" : "video/webm";
    const rec = new MediaRecorder(mix, { mimeType });
    const chunks = [];
    rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
    rec.start(250);
    for (let i = 0; i < 82; i++) { ctx.fillStyle = color; ctx.fillRect(0, 0, 320, 180); await sleep(100); }
    await new Promise((r) => { rec.onstop = r; rec.stop(); });
    osc.stop(); ac.close(); stream.getTracks().forEach((t) => t.stop());
    return new Blob(chunks, { type: "video/webm" });
  }

  async function storeTrack(name, blob) {
    const r = await fetch(base + "/tracks/" + encodeURIComponent(name), { method: "PUT", body: blob });
    assert(r.status === 204, "track upload failed for " + name);
    return base + "/tracks/" + encodeURIComponent(name);
  }

  const typeInto = (input, v) => { input.value = v; input.dispatchEvent(new Event("input", { bubbles: true })); };
  const stage = () => document.querySelector("#stage-canvas");
  const bucketStatus = (bucket) => document.querySelector('[data-status="' + bucket + '"]').textContent;

  await waitFor(() => window.PDC && window.PDC.riversideImport && document.querySelector("#riverside-link"),
    "Riverside import controls should exist");

  const [hostBlob, g1Blob, g2Blob] = await Promise.all([
    makeVideo("host.webm", "#b91c1c", 300),
    makeVideo("guest1.webm", "#10b981", 520),
    makeVideo("guest2.webm", "#2563eb", 740),
  ]);
  const tracks = {
    host: await storeTrack("host.webm", hostBlob),
    guest1: await storeTrack("guest1.webm", g1Blob),
    guest2: await storeTrack("guest2.webm", g2Blob),
  };
  const payload = encodeURIComponent(JSON.stringify(tracks));
  const link = "https://riverside.fm/studio/recordings/pdc-verify#pdc-tracks=" + payload;

  typeInto(document.querySelector("#riverside-link"), link);
  document.querySelector("#riverside-load").click();
  await waitFor(() => /imported/i.test(document.querySelector("#riverside-status").textContent || ""), "Riverside import should succeed");
  assert(document.querySelector("#riverside-error").hidden, "no error on valid Riverside link");

  await waitFor(() => document.querySelectorAll("video[data-speaker]").length === 3, "three decoder videos");
  await waitFor(
    () => [...document.querySelectorAll("video[data-speaker]")].every((v) => v.readyState >= 2 && isFinite(v.duration) && v.duration >= 7),
    "imported tracks should decode", 500,
  );
  assert(bucketStatus("host") !== "No file" && bucketStatus("guest1") !== "No file" && bucketStatus("guest2") !== "No file",
    "all three buckets should show imported media");

  document.querySelector('[data-preset="split"]').click();
  await waitFor(() => stage().dataset.preset === "split" && stage().dataset.speakers === "3", "Split shows three speakers");
  await waitFor(() => {
    const data = stage().getContext("2d").getImageData(200, 200, 40, 40).data;
    let nonBg = 0;
    for (let i = 0; i < data.length; i += 4) if (data[i] > 20 || data[i + 1] > 20 || data[i + 2] > 20) nonBg++;
    return nonBg > data.length / 16;
  }, "Split preview should render imported video pixels");

  document.querySelector('[data-preset="stack"]').click();
  await waitFor(() => stage().dataset.preset === "stack", "Stack preset");
  assert(stage().dataset.speakers === "3", "Stack keeps three imported tracks");

  document.querySelector('[data-preset="spotlight"]').click();
  await waitFor(() => stage().dataset.preset === "spotlight", "Spotlight preset");
  assert(stage().dataset.speakers === "3", "Spotlight keeps three imported tracks");

  document.querySelector("#export").click();
  await waitFor(() => document.querySelector("#export-download"), "export completes", 700);
  const blob = await (await fetch(document.querySelector("#export-download").href)).blob();
  assert(blob.size > 4096, "export has bytes");
  const v = document.createElement("video");
  v.muted = true; v.src = URL.createObjectURL(blob);
  await new Promise((r) => { v.onloadedmetadata = r; v.onerror = r; setTimeout(r, 5000); });
  assert(v.videoWidth > 0 && v.videoHeight > 0, "exported video playable");

  const beforeBad = {
    host: bucketStatus("host"),
    guest1: bucketStatus("guest1"),
    guest2: bucketStatus("guest2"),
    exportEnabled: !document.querySelector("#export").disabled,
  };
  typeInto(document.querySelector("#riverside-link"), "https://riverside.fm/studio/recordings/no-tracks-here");
  document.querySelector("#riverside-load").click();
  await waitFor(() => !document.querySelector("#riverside-error").hidden, "unsupported link should show error");
  assert(bucketStatus("host") === beforeBad.host, "host bucket survives bad import");
  assert(bucketStatus("guest1") === beforeBad.guest1, "guest1 bucket survives bad import");
  assert(bucketStatus("guest2") === beforeBad.guest2, "guest2 bucket survives bad import");
  assert(!document.querySelector("#export").disabled === beforeBad.exportEnabled, "export readiness survives bad import");

  return { tracks, exportBytes: blob.size };
})()
`;
}

async function main() {
  const chrome = findChrome();
  const appPort = await getFreePort();
  const debugPort = await getFreePort();
  const { server } = await startAppServer(appPort);
  const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), "pdc-riverside-"));
  const entryUrl = `http://127.0.0.1:${appPort}/`;
  const child = spawn(chrome, [
    "--headless=new", "--no-sandbox", "--disable-gpu",
    "--autoplay-policy=no-user-gesture-required",
    `--remote-debugging-port=${debugPort}`, `--user-data-dir=${profileDir}`, entryUrl,
  ]);
  try {
    const targets = await fetchJson(`http://127.0.0.1:${debugPort}/json`);
    const page = targets.find((t) => t.type === "page");
    if (!page) throw new Error("Chrome did not expose a page target");
    const { ws, ready, send } = connectWebSocket(page.webSocketDebuggerUrl);
    await ready;
    await send("Runtime.enable");
    const result = await send("Runtime.evaluate", {
      expression: browserExpression(appPort),
      awaitPromise: true,
      returnByValue: true,
      timeout: 180000,
    });
    ws.close();
    if (result.exceptionDetails) {
      throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
    }
    console.log("verify-riverside-import: OK — Riverside link populates speaker buckets through preview and export");
    console.log(JSON.stringify(result.result.value, null, 2));
  } finally {
    await stopChrome(child);
    await removeDirEventually(profileDir);
    await new Promise((r) => server.close(r));
  }
}

main().catch((e) => { console.error(`verify-riverside-import: ${e.message}`); process.exit(1); });
