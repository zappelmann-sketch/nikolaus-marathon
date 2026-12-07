#!/usr/bin/env node
// Prüfwerkzeug: liefert docs/ über einen eigenen kleinen Webserver aus, öffnet die Seite im kopflosen Edge
// (eigener Profilordner, eigener Port), liest Konsole und Fehler mit, bedient die Seite, macht Bildschirmfotos
// und beendet Edge danach nachweislich wieder (zählt die eigenen Prozesse nach – es müssen 0 sein).
//
// Aufruf (Beispiele):
//   node tools/cdp.mjs --name lead --url "index.html?test&runde=4&auto&offline&stumm" --wait "window.__nm.state().state==='result'" --shot C:/pfad/bild.png
//   node tools/cdp.mjs --name welt --port 9331 --size 390x844 --mobile --url "dev.html?view=market:dom" --do sleep=1500 --do shot=C:/pfad/dom.png
//
// Schalter:
//   --name <n>        Kennung; bestimmt Profilordner (nm-edge-<n>) – jede Partei nimmt ihre eigene
//   --port <p>        DevTools-Port (Standard 9330) – jede Partei nimmt ihren eigenen
//   --profile <dir>   Elternordner für das Profil (Standard: Umgebungsvariable NM_PROFILE_BASE, sonst Temp-Ordner)
//   --size BxH        Fenstergröße (Standard 1280x720)      --mobile   Handy nachstellen (Touch, DPR 2)      --dpr <n>
//   --url <pfad>      Seite relativ zu docs/ (oder volle http-Adresse)
//   --wait <js>       warten, bis der Ausdruck wahr ist (Standard: window.__ready)      --timeout <ms> (Standard 30000)
//   --do <schritt>    beliebig oft, der Reihe nach: sleep=ms · shot=datei.png · eval=js (Ergebnis wird ausgegeben) · wait=js ·
//                     tap=x,y · hold=x,y,ms · drag=x1,y1,x2,y2,ms · key=Code (z. B. Space, ArrowLeft) · goto=pfad · size=BxH
//   --shot <datei>    Bildschirmfoto am Ende              --eval <js>   Ausdruck am Ende auswerten
//   --allow-errors    Seitenfehler nicht als Fehlschlag werten      --max <ms>   Notbremse fürs Ganze (Standard 180000)
//
// Als Bibliothek:  import { launch } from './cdp.mjs';  const b = await launch({ name: 'x', port: 9339 });  await b.page.goto('index.html'); …  await b.close();
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DOCS = path.resolve(HERE, '..', 'docs');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp',
  '.woff2': 'font/woff2', '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8', '.md': 'text/plain; charset=utf-8' };
const sleep = (ms) => new Promise((res) => setTimeout(res, ms));

function findEdge() {
  const c = [process.env['ProgramFiles(x86)'], process.env.ProgramFiles, process.env.LOCALAPPDATA].filter(Boolean).map((p) => path.join(p, 'Microsoft', 'Edge', 'Application', 'msedge.exe'));
  const hit = c.find((p) => fs.existsSync(p));
  if (!hit) throw new Error('msedge.exe nicht gefunden');
  return hit;
}

export function serve(root = DOCS, port = 0) {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
      if (p.endsWith('/')) p += 'index.html';
      const file = path.join(root, p);
      if (!file.startsWith(root)) { res.writeHead(403).end(); return; }
      fs.readFile(file, (err, data) => {
        if (err) { res.writeHead(404, { 'Content-Type': 'text/plain' }).end('404'); return; }
        res.writeHead(200, { 'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-store' }).end(data);
      });
    });
    server.on('error', reject);
    server.listen(port, '127.0.0.1', () => resolve({ server, port: server.address().port }));
  });
}

/** IDs aller msedge.exe, deren Befehlszeile die Kennung enthält. */
function edgePids(token) {
  try {
    const ps = `Get-CimInstance Win32_Process -Filter "Name='msedge.exe'" | Where-Object { $_.CommandLine -like '*${token}*' } | ForEach-Object { $_.ProcessId }`;
    const out = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { encoding: 'utf8', windowsHide: true });
    return out.split(/\s+/).filter(Boolean).map(Number).filter((n) => n > 0);
  } catch { return []; }
}
function kill(pid) { try { execFileSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true }); } catch { /* schon weg */ } }

/** Beendet alle Edge-Prozesse dieser Kennung und zählt nach. Rückgabe: Zahl der übrig gebliebenen (soll 0 sein). */
export function cleanup(token, pid) {
  if (pid) kill(pid);
  for (let round = 0; round < 4; round++) {
    const left = edgePids(token);
    if (!left.length) return 0;
    left.forEach(kill);
    execFileSync('powershell.exe', ['-NoProfile', '-Command', 'Start-Sleep -Milliseconds 400'], { windowsHide: true });
  }
  return edgePids(token).length;
}

export async function launch(o = {}) {
  const name = String(o.name || 'lead').replace(/[^a-z0-9-]/gi, '');
  const token = 'nm-edge-' + name;
  const port = Number(o.port) || 9330;
  const base = o.profile || process.env.NM_PROFILE_BASE || os.tmpdir();
  const profile = path.join(base, token);
  let width = o.width || 1280, height = o.height || 720;
  const mobile = !!o.mobile;
  const dpr = Number(o.dpr) || (mobile ? 2 : 1);
  fs.mkdirSync(profile, { recursive: true });

  const stale = edgePids(token);
  if (stale.length) { console.log(`[cdp] räume ${stale.length} alte Edge-Prozesse (${token}) weg`); cleanup(token); }

  const { server, port: httpPort } = await serve(o.root || DOCS, Number(o.http) || 0);
  const baseUrl = `http://127.0.0.1:${httpPort}/`;
  const args = ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--disable-sync',
    '--disable-background-networking', '--disable-component-update', '--mute-audio', '--hide-scrollbars', `--window-size=${width},${height}`, '--autoplay-policy=no-user-gesture-required',
    '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows',
    '--disable-features=Translate,msEdgeSidebarV2,msHubApps', 'about:blank'];
  const proc = spawn(findEdge(), args, { stdio: 'ignore', windowsHide: true });
  let closed = false;
  const close = async () => {
    if (closed) return 0;
    closed = true;
    try { if (ws && ws.readyState === 1) { send('Browser.close', {}, null).catch(() => {}); await sleep(500); } } catch { /* egal */ }
    try { server.close(); } catch { /* egal */ }
    const left = cleanup(token, proc.pid);
    console.log(`[cdp] Edge-Prozesse mit Profil ${token}: ${left}` + (left ? '  ← ACHTUNG, nicht alle beendet!' : ' (sauber)'));
    return left;
  };
  const emergency = () => { if (!closed) { closed = true; try { server.close(); } catch { /* egal */ } cleanup(token, proc.pid); } };
  process.on('exit', emergency);
  process.on('SIGINT', () => { emergency(); process.exit(130); });
  process.on('SIGTERM', () => { emergency(); process.exit(143); });

  let ws = null, seq = 0;
  const pending = new Map();
  const logs = [], errors = [], missing = [];
  let sessionId = null;
  const send = (method, params = {}, sid = sessionId) => new Promise((resolve, reject) => {
    const id = ++seq;
    pending.set(id, { resolve, reject, method });
    const msg = { id, method, params };
    if (sid) msg.sessionId = sid;
    ws.send(JSON.stringify(msg));
  });

  try {
    // auf die DevTools-Schnittstelle warten
    let info = null;
    for (let i = 0; i < 75 && !info; i++) {
      try { info = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json(); } catch { await sleep(200); }
    }
    if (!info) throw new Error(`Edge antwortet nicht auf Port ${port}`);
    ws = new WebSocket(info.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.addEventListener('open', res, { once: true }); ws.addEventListener('error', () => rej(new Error('WebSocket zu Edge fehlgeschlagen')), { once: true }); });
    const argText = (a) => (a.value !== undefined ? (typeof a.value === 'object' ? JSON.stringify(a.value) : String(a.value)) : a.description || a.unserializableValue || a.type);
    ws.addEventListener('message', (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id) {
        const p = pending.get(m.id);
        if (!p) return;
        pending.delete(m.id);
        if (m.error) p.reject(new Error(`${p.method}: ${m.error.message}`)); else p.resolve(m.result);
        return;
      }
      if (m.method === 'Runtime.consoleAPICalled') {
        const text = m.params.args.map(argText).join(' ');
        logs.push({ type: m.params.type, text });
        if (m.params.type === 'error' || m.params.type === 'assert') errors.push(text);
      } else if (m.method === 'Runtime.exceptionThrown') {
        const d = m.params.exceptionDetails;
        errors.push('Ausnahme: ' + ((d.exception && (d.exception.description || d.exception.value)) || d.text) + (d.url ? ` (${d.url}:${d.lineNumber})` : ''));
      } else if (m.method === 'Log.entryAdded') {
        const e = m.params.entry;
        if (e.level !== 'error') return;
        if (/status of 404/.test(e.text)) missing.push(e.url || e.text); else errors.push(`${e.source}: ${e.text} ${e.url || ''}`);
      }
    });

    const { targetId } = await send('Target.createTarget', { url: 'about:blank' }, null);
    ({ sessionId } = await send('Target.attachToTarget', { targetId, flatten: true }, null));
    await send('Page.enable'); await send('Runtime.enable'); await send('Log.enable');
    const applySize = async () => {
      await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: dpr, mobile });
      await send('Emulation.setTouchEmulationEnabled', { enabled: mobile, maxTouchPoints: mobile ? 5 : 1 });
    };
    await applySize();

    const evaluate = async (expr) => {
      const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true, userGesture: true });
      if (r.exceptionDetails) throw new Error('eval: ' + ((r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text));
      return r.result.value;
    };
    const touch = (type, pts) => send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], i) => ({ x, y, id: i + 1, radiusX: 8, radiusY: 8, force: 1 })) });
    const mouse = (type, x, y, buttons = 0) => send('Input.dispatchMouseEvent', { type, x, y, button: type === 'mouseMoved' ? (buttons ? 'left' : 'none') : 'left', buttons, clickCount: type === 'mouseMoved' ? 0 : 1 });
    const page = {
      logs, errors, missing, baseUrl,
      async goto(url) {
        const full = /^https?:/.test(url) ? url : baseUrl + url.replace(/^\//, '');
        await send('Page.navigate', { url: full });
        return full;
      },
      eval: evaluate,
      async waitFor(expr, timeout = 30000, interval = 200) {
        const t0 = Date.now();
        for (;;) {
          let v = false;
          try { v = await evaluate(`(() => { try { return !!(${expr}); } catch (e) { return false; } })()`); } catch { /* Seite lädt gerade */ }
          if (v) return true;
          if (Date.now() - t0 > timeout) throw new Error(`Zeitüberschreitung (${timeout} ms) beim Warten auf: ${expr}`);
          await sleep(interval);
        }
      },
      async shot(file) {
        // Endung .jpg ergibt ein JPEG (für Bilder auf der Webseite), alles andere ein PNG
        const r = await send('Page.captureScreenshot', /\.jpe?g$/i.test(file) ? { format: 'jpeg', quality: 86 } : { format: 'png' });
        fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
        fs.writeFileSync(file, Buffer.from(r.data, 'base64'));
        return path.resolve(file);
      },
      async size(w, h) { width = w; height = h; await applySize(); },
      async down(x, y) { return mobile ? touch('touchStart', [[x, y]]) : (await mouse('mouseMoved', x, y), mouse('mousePressed', x, y, 1)); },
      async move(x, y) { return mobile ? touch('touchMove', [[x, y]]) : mouse('mouseMoved', x, y, 1); },
      async up(x, y) { return mobile ? touch('touchEnd', []) : mouse('mouseReleased', x, y, 0); },
      async tap(x, y) { await page.down(x, y); await sleep(40); await page.up(x, y); },
      async hold(x, y, ms) { await page.down(x, y); await sleep(ms); await page.up(x, y); },
      async drag(x1, y1, x2, y2, ms = 300) {
        const steps = Math.max(4, Math.round(ms / 16));
        await page.down(x1, y1);
        for (let i = 1; i <= steps; i++) { await page.move(x1 + ((x2 - x1) * i) / steps, y1 + ((y2 - y1) * i) / steps); await sleep(ms / steps); }
        await page.up(x2, y2);
      },
      async key(code, ms = 60) {
        const vk = { Space: 32, Enter: 13, Escape: 27, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40 }[code] || (code.startsWith('Key') ? code.charCodeAt(3) : 0);
        const key = code === 'Space' ? ' ' : code.startsWith('Key') ? code.slice(3).toLowerCase() : code;
        await send('Input.dispatchKeyEvent', { type: 'keyDown', code, key, windowsVirtualKeyCode: vk });
        await sleep(ms);
        await send('Input.dispatchKeyEvent', { type: 'keyUp', code, key, windowsVirtualKeyCode: vk });
      },
      sleep,
    };
    return { page, close, baseUrl, token };
  } catch (e) {
    await close();
    throw e;
  }
}

// ───────────── Aufruf von der Kommandozeile ─────────────
async function main() {
  const argv = process.argv.slice(2);
  const opt = { do: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) continue;
    const k = a.slice(2);
    if (k === 'mobile' || k === 'allow-errors' || k === 'quiet') opt[k] = true;
    else if (k === 'do') opt.do.push(argv[++i]);
    else opt[k] = argv[++i];
  }
  if (!opt.url) { console.log('Aufruf siehe Kopf von tools/cdp.mjs. Mindestens --url angeben.'); process.exit(1); }
  const [w, h] = (opt.size || (opt.mobile ? '390x844' : '1280x720')).split('x').map(Number);
  const watchdog = setTimeout(() => { console.error('[cdp] Notbremse: Gesamtzeit überschritten'); process.exit(3); }, Number(opt.max) || 180000);
  let b = null, fail = null;
  const out = [];
  try {
    b = await launch({ name: opt.name, port: opt.port, http: opt.http, profile: opt.profile, width: w, height: h, mobile: opt.mobile, dpr: opt.dpr });
    const { page } = b;
    const timeout = Number(opt.timeout) || 30000;
    await page.goto(opt.url);
    await page.waitFor(opt.wait || 'window.__ready', timeout);
    const num = (s) => s.split(',').map(Number);
    for (const step of opt.do) {
      const i = step.indexOf('=');
      const cmd = i < 0 ? step : step.slice(0, i), val = i < 0 ? '' : step.slice(i + 1);
      if (cmd === 'sleep') await sleep(Number(val));
      else if (cmd === 'shot') console.log('[cdp] Bild:', await page.shot(val));
      else if (cmd === 'eval') { const r = await page.eval(val); out.push(r); console.log('[cdp] eval:', JSON.stringify(r)); }
      else if (cmd === 'wait') await page.waitFor(val, timeout);
      else if (cmd === 'tap') { const [x, y] = num(val); await page.tap(x, y); }
      else if (cmd === 'hold') { const [x, y, ms] = num(val); await page.hold(x, y, ms); }
      else if (cmd === 'drag') { const [x1, y1, x2, y2, ms] = num(val); await page.drag(x1, y1, x2, y2, ms || 300); }
      else if (cmd === 'key') await page.key(val);
      else if (cmd === 'goto') { await page.goto(val); await page.waitFor('window.__ready', timeout); }
      else if (cmd === 'size') { const [sw, sh] = val.split('x').map(Number); await page.size(sw, sh); await sleep(300); }
      else throw new Error('Unbekannter Schritt: ' + step);
    }
    if (opt.eval) { const r = await page.eval(opt.eval); console.log('[cdp] eval:', JSON.stringify(r)); }
    if (opt.shot) console.log('[cdp] Bild:', await page.shot(opt.shot));
  } catch (e) { fail = e; }
  const page = b && b.page;
  if (page) {
    if (!opt.quiet) for (const l of page.logs) if (l.type === 'warning' || l.type === 'info') console.log(`[seite:${l.type}] ${l.text.slice(0, 300)}`);
    if (page.missing.length) console.log(`[cdp] fehlende Dateien (404): ${[...new Set(page.missing)].map((u) => u.replace(page.baseUrl, '')).join(', ')}`);
    for (const e of page.errors) console.log('[seite:FEHLER] ' + String(e).slice(0, 600));
  }
  const left = b ? await b.close() : 0;
  clearTimeout(watchdog);
  if (fail) console.error('[cdp] FEHLGESCHLAGEN:', fail.message);
  const bad = !!fail || left > 0 || (page && page.errors.length > 0 && !opt['allow-errors']);
  console.log(bad ? '[cdp] Ergebnis: NICHT in Ordnung' : '[cdp] Ergebnis: in Ordnung');
  process.exit(bad ? 1 : 0);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
