// Erzeugt die Nachweise für die Abgabe aus den Sitzungsprotokollen von Claude Code:
//   abgabe/02-minigame/prompts.md   der erste Prompt des Nutzers, wörtlich
//   abgabe/02-minigame/kosten.md    Token-Verbrauch und rechnerische Kosten
//   docs/nachweis/protokoll.html    Kurzprotokoll (erster Prompt, Zahlen der Sitzung, Agenten) – über die Spielseite erreichbar
//   docs/nachweis/zahlen.json       dieselben Zahlen für die Projektseite (docs/projekt.html), dazu nur der erste Prompt
//
// Aufruf:  node tools/protokoll.mjs [--quelle <Ordner mit .jsonl>] [--ziel abgabe/02-minigame] [--web docs/nachweis]
// Ohne --quelle wird der Ordner von Claude Code zum aktuellen Projekt genommen (~/.claude/projects/<Projektpfad>).
//
// Datenschutz: E-Mail-Adressen, Benutzernamen in Pfaden und interne Systemhinweise werden entfernt.
// Abgedruckt wird nur der erste Prompt (Wunsch des Nutzers); alles Weitere geht nur als Zahl ein.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const args = process.argv.slice(2);
const arg = (name, fallback) => { const i = args.indexOf('--' + name); return i >= 0 ? args[i + 1] : fallback; };
const ROOT = process.cwd();
const ZIEL = path.resolve(ROOT, arg('ziel', 'abgabe/02-minigame'));
const WEB = path.resolve(ROOT, arg('web', 'docs/nachweis'));
// Nur Verbrauch messen, nichts schreiben: --nur-kosten, wahlweise für einen Zeitraum (--seit / --bis, ISO-Zeit).
const SEIT = arg('seit', null) ? new Date(arg('seit')) : null;
const BIS = arg('bis', null) ? new Date(arg('bis')) : null;
const NUR_KOSTEN = args.includes('--nur-kosten') || !!SEIT || !!BIS;

// US-Dollar je Million Token. Listenpreise der Anthropic-API (Stand der mit Claude Code gelieferten Preisliste: 03.11.2026).
const PREISE = {
  'claude-fable-5-2': { name: 'Claude Fable 5.2', in: 8, out: 40, read: 0.2, w5m: 10, w1h: 16 },
  'claude-opus-5-5': { name: 'Claude Opus 5.5', in: 4, out: 20, read: 0.2, w5m: 5, w1h: 8 },
  'claude-sonnet-5-5': { name: 'Claude Sonnet 5.5', in: 2, out: 10, read: 0.1, w5m: 2.5, w1h: 4 },
};

function findSource() {
  const given = arg('quelle', null);
  if (given) return path.resolve(given);
  const base = path.join(os.homedir(), '.claude', 'projects');
  const want = ROOT.replace(/[:\\/]/g, '-').toLowerCase();
  const hit = fs.existsSync(base) ? fs.readdirSync(base).find((d) => d.toLowerCase() === want) : null;
  if (!hit) throw new Error('Kein Protokollordner gefunden unter ' + base + ' (mit --quelle angeben)');
  return path.join(base, hit);
}

// ───────────── Bereinigen ─────────────
// Benutzernamen, wie sie in Texten und Pfaden stehen können: Anmeldename, Name des Benutzerordners und dessen Kurzform aus dem Temp-Pfad
const userNames = [...new Set([os.userInfo().username, path.basename(os.homedir()),
  ...[process.env.TEMP, process.env.TMP, os.tmpdir()].map((p) => (/[\\/]Users[\\/]+([^\\/]+)/i.exec(p || '') || [])[1])].filter((n) => n && n.length > 2))];
const userRe = userNames.length ? new RegExp(userNames.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'gi') : null;
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
function scrub(s) {
  let t = String(s ?? '')
    .replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, '')
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, (m) => (/noreply\.github\.com$|^noreply@anthropic\.com$/i.test(m) ? m : '[E-Mail entfernt]'))
    .replace(/([A-Za-z]:[\\/]+Users[\\/]+)[^\\/\s"'`<>|)]+/gi, '$1…')
    .replace(/(\/[a-z]\/Users\/)[^/\s"'`<>|)]+/gi, '$1…');
  return userRe ? t.replace(userRe, '…') : t;
}
const projRe = new RegExp(ROOT.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\\\\/g, '[\\\\/]') + '[\\\\/]?', 'gi');
const short = (p) => scrub(String(p ?? '').replace(projRe, '').replace(/^.*[\\/]scratchpad[\\/]?/i, '<Scratch>/')).replace(/\\/g, '/');
const clip = (s, n = 150) => { const t = String(s ?? '').replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n - 1) + '…' : t; };
const zeit = (ts) => new Date(ts).toLocaleString('de-DE', { timeZone: 'Europe/Berlin', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const uhr = (ts) => new Date(ts).toLocaleTimeString('de-DE', { timeZone: 'Europe/Berlin', hour: '2-digit', minute: '2-digit' });

function toolLine(b) {
  const i = b.input || {};
  switch (b.name) {
    case 'Read': return 'liest ' + short(i.file_path);
    case 'Write': return 'schreibt ' + short(i.file_path);
    case 'Edit': return 'ändert ' + short(i.file_path);
    case 'Glob': return 'sucht Dateien: ' + clip(i.pattern, 80);
    case 'Grep': return 'durchsucht nach: ' + clip(i.pattern, 80);
    case 'Bash': case 'PowerShell': return b.name + ': ' + clip(scrub(i.description || i.command), 140);
    case 'Agent': return `startet Agent „${i.name || i.subagent_type || ''}“: ${clip(i.description, 100)}`;
    case 'SendMessage': return `Nachricht an Agent „${i.to}“: ${clip(i.summary || i.message, 100)}`;
    case 'Skill': return 'lädt Skill ' + i.skill;
    case 'ToolSearch': return 'lädt Werkzeug: ' + clip(i.query, 80);
    default: return b.name;
  }
}

/** /init und andere Befehle kommen als <command-name>…</command-name><command-args>…</command-args>. */
function humanText(raw) {
  let t = String(raw ?? '');
  const name = /<command-name>([\s\S]*?)<\/command-name>/.exec(t);
  if (name) {
    const a = /<command-args>([\s\S]*?)<\/command-args>/.exec(t);
    t = name[1].trim() + (a && a[1].trim() ? ' ' + a[1].trim() : '');
  }
  return scrub(t).trim();
}
const textOf = (content) => (typeof content === 'string' ? content : (content || []).filter((b) => b.type === 'text').map((b) => b.text).join('\n'));

// ───────────── Einlesen ─────────────
function readLines(file) {
  const out = [];
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    if (!line) continue;
    try { out.push(JSON.parse(line)); } catch { /* letzte Zeile kann gerade geschrieben werden */ }
  }
  return out;
}

/** Verbrauch je API-Antwort (eine Antwort steht mit mehreren Zeilen im Protokoll → je message.id nur einmal zählen). */
function collectUsage(entries, into) {
  const byId = new Map();
  for (const e of entries) {
    const m = e.type === 'assistant' && e.message;
    if (!m || !m.usage || !m.id) continue;
    if (SEIT || BIS) { const t = new Date(e.timestamp); if ((SEIT && t < SEIT) || (BIS && t >= BIS)) continue; }
    const old = byId.get(m.id);
    if (!old || (m.usage.output_tokens || 0) >= (old.usage.output_tokens || 0)) byId.set(m.id, { model: m.model, usage: m.usage });
  }
  for (const { model, usage: u } of byId.values()) {
    const k = model || 'unbekannt';
    const s = into[k] || (into[k] = { n: 0, in: 0, w5m: 0, w1h: 0, read: 0, out: 0 });
    const cc = u.cache_creation || {};
    const w1h = cc.ephemeral_1h_input_tokens || 0;
    const w5m = cc.ephemeral_5m_input_tokens != null ? cc.ephemeral_5m_input_tokens : Math.max(0, (u.cache_creation_input_tokens || 0) - w1h);
    s.n++; s.in += u.input_tokens || 0; s.w5m += w5m; s.w1h += w1h; s.read += u.cache_read_input_tokens || 0; s.out += u.output_tokens || 0;
  }
  return into;
}
const cost = (model, s) => { const p = PREISE[model]; return p ? (s.in * p.in + s.w5m * p.w5m + s.w1h * p.w1h + s.read * p.read + s.out * p.out) / 1e6 : null; };

function parseMain(entries) {
  const events = [];
  for (const e of entries) {
    if (e.isSidechain) continue;
    if (e.type === 'user') {
      if (e.isMeta) continue;
      if (e.isCompactSummary) { events.push({ kind: 'compact', ts: e.timestamp }); continue; }
      const c = e.message && e.message.content;
      const isToolResult = Array.isArray(c) && c.some((b) => b.type === 'tool_result');
      if (isToolResult) continue;
      const t = humanText(textOf(c));
      if (t && (!e.origin || e.origin.kind === 'human')) events.push({ kind: 'human', ts: e.timestamp, text: t });
    } else if (e.type === 'attachment' && e.attachment && e.attachment.type === 'queued_command') {
      const a = e.attachment;
      if (a.origin && a.origin.kind && a.origin.kind !== 'human') continue;
      const t = humanText(textOf(a.prompt));
      if (t && !t.startsWith('<task-notification')) events.push({ kind: 'human', ts: a.timestamp || e.timestamp, text: t, queued: true });
    } else if (e.type === 'assistant' && e.message) {
      for (const b of e.message.content || []) {
        if (b.type === 'text' && b.text.trim()) events.push({ kind: 'assistant', ts: e.timestamp, text: scrub(b.text).trim() });
        else if (b.type === 'tool_use') events.push({ kind: 'tool', ts: e.timestamp, text: toolLine(b), agent: b.name === 'Agent' ? b.input : null });
      }
    }
  }
  // doppelte Prompts (eingereiht und später zugestellt) nur einmal
  const seen = new Set();
  return events.filter((ev) => { if (ev.kind !== 'human') return true; const k = ev.text; if (seen.has(k)) return false; seen.add(k); return true; })
    .sort((a, b) => new Date(a.ts) - new Date(b.ts));
}

function parseAgent(file) {
  const entries = readLines(file);
  let meta = {};
  try { meta = JSON.parse(fs.readFileSync(file.replace(/\.jsonl$/, '.meta.json'), 'utf8')); } catch { /* ohne Metadaten */ }
  const events = [];
  let brief = '';
  for (const e of entries) {
    if (e.type === 'user') {
      const c = e.message && e.message.content;
      if (Array.isArray(c) && c.some((b) => b.type === 'tool_result')) continue;
      const t = scrub(textOf(c)).trim();
      if (!t) continue;
      if (!brief) brief = t; else events.push({ kind: 'lead', ts: e.timestamp, text: t });
    } else if (e.type === 'assistant' && e.message) {
      for (const b of e.message.content || []) {
        if (b.type === 'text' && b.text.trim()) events.push({ kind: 'assistant', ts: e.timestamp, text: scrub(b.text).trim() });
        else if (b.type === 'tool_use') events.push({ kind: 'tool', ts: e.timestamp, text: toolLine(b) });
      }
    }
  }
  const first = entries.find((e) => e.timestamp), last = [...entries].reverse().find((e) => e.timestamp);
  return { name: meta.name || path.basename(file, '.jsonl'), description: meta.description || '', brief, events, usage: collectUsage(entries, {}), from: first && first.timestamp, to: last && last.timestamp, tools: events.filter((x) => x.kind === 'tool').length };
}

// ───────────── Ausgabe ─────────────
/** Sehr kleines Markdown: Absätze, Listen, **fett**, `code`, Links, Codeblöcke. */
function md(text) {
  const blocks = [];
  let t = esc(text).replace(/```[^\n]*\n([\s\S]*?)```/g, (_, code) => { blocks.push(`<pre>${code}</pre>`); return `\u0000${blocks.length - 1}\u0000`; });
  t = t.replace(/`([^`\n]+)`/g, '<code>$1</code>').replace(/\*\*([^*\n]+)\*\*/g, '<b>$1</b>')
    .replace(/\[([^\]\n]+)\]\(([^)\s]+)\)/g, (_, label, url) => (/^https?:/.test(url) ? `<a href="${url}" rel="noopener">${label}</a>` : `<span class="ref">${label}</span>`));
  const out = [];
  let list = null;
  for (const line of t.split('\n')) {
    const li = /^\s*(?:[-*]|\d+\.)\s+(.*)$/.exec(line);
    if (li) { if (!list) { list = []; out.push(list); } list.push(li[1]); continue; }
    list = null;
    const h = /^#{1,4}\s+(.*)$/.exec(line);
    if (h) out.push(`<p class="h">${h[1]}</p>`);
    else if (line.trim()) out.push(`<p>${line}</p>`);
  }
  return out.map((x) => (Array.isArray(x) ? '<ul>' + x.map((i) => `<li>${i}</li>`).join('') + '</ul>' : x)).join('\n').replace(/\u0000(\d+)\u0000/g, (_, i) => blocks[+i]);
}
const num = (n) => Math.round(n).toLocaleString('de-DE');
const usd = (n) => (n == null ? '–' : n.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' $');

function main() {
  const src = findSource();
  const sessions = fs.readdirSync(src).filter((f) => f.endsWith('.jsonl')).map((f) => path.join(src, f));
  if (!sessions.length) throw new Error('Keine Sitzungsdateien in ' + src);
  let events = [];
  const usage = { Leitung: {} };
  const agents = [];
  for (const file of sessions) {
    const entries = readLines(file);
    events = events.concat(parseMain(entries));
    collectUsage(entries.filter((e) => !e.isSidechain), usage.Leitung);
    const sub = path.join(file.replace(/\.jsonl$/, ''), 'subagents');
    if (fs.existsSync(sub)) for (const f of fs.readdirSync(sub).filter((x) => x.endsWith('.jsonl'))) agents.push(parseAgent(path.join(sub, f)));
  }
  events.sort((a, b) => new Date(a.ts) - new Date(b.ts));
  agents.sort((a, b) => new Date(a.from) - new Date(b.from));
  for (const a of agents) usage['Agent „' + a.name + '“'] = a.usage;
  if (NUR_KOSTEN) {
    let usdSum = 0, outSum = 0;
    const parts = [];
    for (const [who, models] of Object.entries(usage)) {
      let c = 0;
      for (const [model, s] of Object.entries(models)) { c += cost(model, s) || 0; outSum += s.out; }
      usdSum += c;
      parts.push(`${who.replace(/Agent „|“/g, '')} ${c.toFixed(1)}`);
    }
    console.log(`KOSTEN ${usdSum.toFixed(2)} USD · Ausgabe ${outSum} Token · ${parts.join(' · ')}`);
    return;
  }
  const prompts = events.filter((e) => e.kind === 'human');
  const first = events[0], last = events[events.length - 1];

  fs.mkdirSync(ZIEL, { recursive: true });
  fs.mkdirSync(WEB, { recursive: true });

  // ── prompts.md ── (Wunsch des Nutzers: nur der erste Prompt, mit dem alles begann)
  const p1 = prompts[0];
  const pm = ['# Der erste Prompt des Nutzers – wörtlich', '',
    'Automatisch aus dem Sitzungsprotokoll von Claude Code erzeugt (`node tools/protokoll.mjs`). Der Text ist unverändert,',
    'einschließlich Tippfehlern und Diktat-Eigenheiten. Entfernt wurden nur E-Mail-Adressen und Benutzernamen in Pfaden.', '',
    `Mit diesem Prompt hat am ${zeit(p1.ts)} Uhr alles angefangen. Bis ${zeit(last.ts)} Uhr kamen ${prompts.length - 1} weitere Eingaben dazu`,
    '(Auswahl der Idee, Wünsche, Korrekturen); sie sind hier nicht abgedruckt.', '',
    `## Prompt · ${zeit(p1.ts)} Uhr`, '', ...p1.text.split('\n').map((l) => '> ' + l), ''];
  fs.writeFileSync(path.join(ZIEL, 'prompts.md'), pm.join('\n'), 'utf8');

  // ── kosten.md ──
  const rows = [], lines = [];
  let total = 0, known = true;
  const sum = { n: 0, in: 0, w5m: 0, w1h: 0, read: 0, out: 0 };
  for (const [who, models] of Object.entries(usage)) {
    for (const [model, s] of Object.entries(models)) {
      const c = cost(model, s);
      if (c == null) known = false; else total += c;
      for (const k of Object.keys(sum)) sum[k] += s[k];
      const name = PREISE[model] ? PREISE[model].name : model;
      lines.push({ wer: who, modell: name, anfragen: s.n, eingabe: s.in, cacheGeschrieben: s.w5m + s.w1h, cacheGelesen: s.read, ausgabe: s.out, usd: c == null ? null : Math.round(c * 100) / 100 });
      rows.push(`| ${who} | ${name} | ${num(s.n)} | ${num(s.in)} | ${num(s.w5m + s.w1h)} | ${num(s.read)} | ${num(s.out)} | ${usd(c)} |`);
    }
  }
  const km = ['# Verbrauch und rechnerische Kosten', '',
    'Automatisch aus den Sitzungsprotokollen von Claude Code erzeugt (`node tools/protokoll.mjs`).', '',
    `Zeitraum: ${zeit(first.ts)} bis ${zeit(last.ts)} Uhr`, '',
    '| Wer | Modell | Anfragen | Eingabe | Cache geschrieben | Cache gelesen | Ausgabe | Kosten |', '|---|---|---:|---:|---:|---:|---:|---:|', ...rows,
    `| **Summe** | | **${num(sum.n)}** | **${num(sum.in)}** | **${num(sum.w5m + sum.w1h)}** | **${num(sum.read)}** | **${num(sum.out)}** | **${usd(total)}**${known ? '' : ' (ohne Modelle ohne Preisangabe)'} |`, '',
    'Alle Zahlen sind Token. „Kosten“ ist der Listenpreis der Anthropic-API für genau diesen Verbrauch – gearbeitet wurde in Claude Code,',
    'abgerechnet wird dort über das Abo des Nutzers, nicht nach dieser Tabelle. Der Betrag zeigt, was dieselbe Arbeit über die API gekostet hätte.', '',
    'Preise je Million Token (US-Dollar, Stand der mit Claude Code gelieferten Preisliste vom 03.11.2026):', '',
    '| Modell | Eingabe | Ausgabe | Cache lesen | Cache schreiben (5 min) | Cache schreiben (1 h) |', '|---|---:|---:|---:|---:|---:|',
    ...Object.values(PREISE).map((p) => `| ${p.name} | ${p.in} | ${p.out} | ${p.read} | ${p.w5m} | ${p.w1h} |`), ''];
  fs.writeFileSync(path.join(ZIEL, 'kosten.md'), km.join('\n'), 'utf8');

  // ── protokoll.html ── (Kurzprotokoll: der erste Prompt, die Zahlen der ganzen Sitzung, die Agenten)
  const toolCount = events.filter((e) => e.kind === 'tool').length + agents.reduce((a, x) => a + x.tools, 0);
  const agentRows = agents.map((a) => `<tr><td><b>${esc(a.name)}</b></td><td>${esc(a.description)}</td><td>${zeit(a.from)} – ${uhr(a.to)}</td><td class="r">${num(a.tools)}</td></tr>`).join('\n');
  const html = `<!doctype html>
<html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>KI-Nachweis – Nikolaus-Marathon</title>
<link rel="icon" href="../bilder/icon.svg" type="image/svg+xml">
<style>
:root{--night:#0a1024;--panel:#111a3a;--line:rgba(255,255,255,.12);--cream:#f7eeda;--muted:#a9b4d6;--gold:#ffcf6b;--red:#e23a3a}
*{box-sizing:border-box}body{margin:0;background:var(--night);color:var(--cream);font:16px/1.55 system-ui,-apple-system,"Segoe UI",sans-serif}
main{max-width:60em;margin:0 auto;padding:1.5em 1em 4em}h1{font-size:1.9em;margin:.2em 0}h2{margin:2em 0 .6em;color:var(--gold);font-size:1.25em}
.lead{color:var(--muted)}.stats{display:flex;flex-wrap:wrap;gap:.6em;margin:1em 0}.stats div{background:var(--panel);border:1px solid var(--line);border-radius:12px;padding:.5em .9em}
.stats b{display:block;font-size:1.3em;color:var(--gold)}.msg{background:var(--panel);border:1px solid var(--line);border-radius:14px;padding:.7em 1em;margin:.7em 0;overflow-wrap:anywhere}
.msg header{display:flex;gap:.8em;align-items:baseline;flex-wrap:wrap;font-size:.85em;color:var(--muted);margin-bottom:.2em}
.msg.human{border-color:var(--gold);background:#1a2247}.msg.human header b{color:var(--gold)}
.msg p{margin:.45em 0}.msg ul{margin:.4em 0;padding-left:1.3em}code{font-family:ui-monospace,Consolas,monospace;font-size:.9em;background:rgba(0,0,0,.35);border-radius:5px;padding:.05em .3em}
.ref{color:var(--gold)}a{color:var(--gold)}nav{display:flex;gap:1.2em;flex-wrap:wrap;margin-bottom:1.2em;font-size:.95em}
.tablewrap{overflow-x:auto;background:var(--panel);border:1px solid var(--line);border-radius:14px;padding:.3em .9em}
table{border-collapse:collapse;width:100%;font-size:.95em}th,td{text-align:left;padding:.5em .6em;border-bottom:1px solid var(--line);vertical-align:top}
th{color:var(--muted);font-weight:600;font-size:.88em}tr:last-child td{border-bottom:0}.r{text-align:right;white-space:nowrap}td:nth-child(3){white-space:nowrap;color:var(--muted)}
</style></head><body><main>
<nav><a href="../index.html">Zum Spiel</a><a href="../projekt.html">Zur Projektseite</a></nav>
<p class="lead">Ship It Adventure · Aufgabe 2 „Minigame, Thema Nikolaus“</p>
<h1>KI-Nachweis: So ist der Nikolaus-Marathon entstanden</h1>
<p class="lead">Das Spiel wurde vollständig mit Claude Code gebaut: Claude Fable 5.2 als Leitung, dazu ${agents.length} Agenten mit Claude Opus 5.5.
Unten steht der erste Prompt des Nutzers im Wortlaut; mit ihm hat alles angefangen. Die Zahlen fassen die ganze Arbeit zusammen.
Automatisch erzeugt mit <code>tools/protokoll.mjs</code> aus den Sitzungsprotokollen von Claude Code; entfernt wurden nur E-Mail-Adressen und Benutzernamen in Pfaden.</p>
<div class="stats"><div><b>${prompts.length}</b>Prompts des Nutzers</div><div><b>${num(sum.n)}</b>Anfragen an die KI</div><div><b>${num(toolCount)}</b>Werkzeugaufrufe</div><div><b>${agents.length}</b>Agenten</div><div><b>${num(sum.out)}</b>Token geschrieben</div><div><b>${zeit(first.ts)} – ${zeit(last.ts)}</b>Zeitraum</div></div>
<h2>Der erste Prompt</h2>
<article class="msg human"><header><b>Nutzer</b><time>${zeit(p1.ts)} Uhr</time></header>${md(p1.text)}</article>
<p class="lead">Darauf hat die KI vier Spielideen vorgeschlagen; gewählt wurde der „Nikolaus-Marathon“. Wie es danach weiterging, steht auf der <a href="../projekt.html#entstehung">Projektseite</a>.</p>
<h2>Die Agenten</h2>
<p class="lead">Die Leitung hat ${agents.length} Agenten mit je einem eigenen Auftrag gestartet: vier beim Bau, die übrigen für die Wünsche nach dem Probespielen.</p>
<div class="tablewrap"><table><thead><tr><th>Agent</th><th>Aufgabe</th><th>Zeitraum</th><th class="r">Werkzeugaufrufe</th></tr></thead><tbody>
${agentRows}
</tbody></table></div>
</main></body></html>`;
  fs.writeFileSync(path.join(WEB, 'protokoll.html'), html, 'utf8');

  // ── zahlen.json (für die Projektseite) ──
  const zahlen = {
    erzeugt: new Date().toISOString(), von: first.ts, bis: last.ts, zeitraum: `${zeit(first.ts)} bis ${zeit(last.ts)} Uhr`,
    // Die Projektseite zeigt nur den ersten Prompt (Wunsch des Nutzers); gezählt werden trotzdem alle.
    promptAnzahl: prompts.length,
    prompts: prompts.slice(0, 1).map((p, i) => ({ nr: i + 1, zeit: zeit(p.ts), nachgereicht: !!p.queued, text: p.text })),
    anfragen: sum.n, werkzeugaufrufe: toolCount, antworten: events.filter((e) => e.kind === 'assistant').length,
    agenten: agents.map((a) => ({ name: a.name, aufgabe: a.description, werkzeugaufrufe: a.tools })),
    token: { eingabe: sum.in, cacheGeschrieben: sum.w5m + sum.w1h, cacheGelesen: sum.read, ausgabe: sum.out },
    kosten: { usd: Math.round(total * 100) / 100, vollstaendig: known, zeilen: lines },
  };
  fs.writeFileSync(path.join(WEB, 'zahlen.json'), JSON.stringify(zahlen, null, 1), 'utf8');

  console.log(`Prompts: ${prompts.length} · Ereignisse: ${events.length} · Agenten: ${agents.length} · Werkzeugaufrufe: ${toolCount}`);
  console.log(`Summe: ${num(sum.out)} Token Ausgabe, rechnerisch ${usd(total)}${known ? '' : ' (Modelle ohne Preis nicht eingerechnet)'}`);
  console.log('Geschrieben nach ' + path.relative(ROOT, ZIEL) + ' und ' + path.relative(ROOT, WEB));
}

main();
