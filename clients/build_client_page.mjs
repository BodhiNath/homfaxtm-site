#!/usr/bin/env node
// Build a password-protected client report page for homfaxtm.com.
//
// homfaxtm.com is a static site (GitHub Pages), so there is no server to check
// a password. The page is protected the only way a static page can be: the
// report and every attached file are encrypted with AES-256-GCM under a key
// derived from the client's username and password (PBKDF2-SHA256, 600,000
// rounds). The published files hold nothing readable; the browser decrypts
// after the client signs in. Nothing is sent anywhere: the check is local.
//
// Layout: <out>/<slug>/index.html carries the encrypted report text and the
// file manifest; each attachment is its own encrypted blob under
// <out>/<slug>/files/, fetched and decrypted only after sign-in, so the page
// itself stays small whatever the attachments weigh.
//
// Usage:
//   node clients/build_client_page.mjs \
//     --slug hendricks-6878 --username Hendricks --password '...' \
//     --title "6878 Rolling Ridge Dr" --subtitle "..." --content report.html \
//     --file "Label shown=/path/to/a.pdf" --file "..." [--out clients]
//
// The password goes only on the command line of a private shell; it is never
// written to disk.

import { readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { webcrypto as crypto } from 'node:crypto';
import path from 'node:path';

const args = process.argv.slice(2);
const opt = { files: [] };
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  const next = () => args[++i];
  if (a === '--slug') opt.slug = next();
  else if (a === '--username') opt.username = next();
  else if (a === '--password') opt.password = next();
  else if (a === '--title') opt.title = next();
  else if (a === '--subtitle') opt.subtitle = next();
  else if (a === '--content') opt.content = next();
  else if (a === '--file') opt.files.push(next());
  else if (a === '--out') opt.out = next();
}
for (const k of ['slug', 'username', 'password', 'title', 'content']) {
  if (!opt[k]) { console.error(`missing --${k}`); process.exit(2); }
}
if (!/^[a-z0-9-]+$/.test(opt.slug)) { console.error('slug must be lowercase letters, digits and hyphens'); process.exit(2); }

const MIME = { '.pdf': 'application/pdf', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', '.csv': 'text/csv', '.txt': 'text/plain', '.zip': 'application/zip' };
const b64 = (u8) => Buffer.from(u8).toString('base64');
const enc = new TextEncoder();

// One key for the page and all its files: PBKDF2-SHA256 over the normalised
// username and the password, 600k rounds, a random salt per build.
const salt = crypto.getRandomValues(new Uint8Array(16));
const secret = `${opt.username.trim().toLowerCase()}\u0000${opt.password}`;
const baseKey = await crypto.subtle.importKey('raw', enc.encode(secret), 'PBKDF2', false, ['deriveKey']);
const key = await crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: 600000, hash: 'SHA-256' }, baseKey, { name: 'AES-GCM', length: 256 }, false, ['encrypt']);
async function seal(bytes) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, bytes));
  return { iv, cipher };
}

const outDir = path.join(opt.out || 'clients', opt.slug);
rmSync(path.join(outDir, 'files'), { recursive: true, force: true });
mkdirSync(path.join(outDir, 'files'), { recursive: true });

const manifest = [];
for (const [i, spec] of opt.files.entries()) {
  const eq = spec.indexOf('=');
  const label = eq > 0 ? spec.slice(0, eq) : path.basename(spec);
  const file = eq > 0 ? spec.slice(eq + 1) : spec;
  const buf = readFileSync(file);
  const { iv, cipher } = await seal(buf);
  const rel = `files/${i + 1}.bin`;
  writeFileSync(path.join(outDir, rel), cipher);
  manifest.push({ label, name: path.basename(file), mime: MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', size: buf.length, path: rel, iv: b64(iv) });
}

const payload = JSON.stringify({ title: opt.title, subtitle: opt.subtitle || '', content: readFileSync(opt.content, 'utf8'), files: manifest, builtAt: new Date().toISOString() });
const page = await seal(enc.encode(payload));

const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<meta name="robots" content="noindex, nofollow, noarchive, nosnippet">
<title>HomFax™ Client Report</title>
<link rel="icon" type="image/jpeg" href="../../logo.jpg">
<style>
  :root { --blue:#1553a4; --blue-deep:#0b2e63; --blue-ink:#0a1f42; --green:#3ea82c; --green-deep:#23761d; --ink:#14213a; --muted:#5b6b85; --line:#e3e9f2; --bg:#f6f8fb; --card:#fff; --red:#c8452c; --gold:#c98a1b; }
  * { box-sizing:border-box; margin:0; padding:0; }
  body { font-family:'Segoe UI',system-ui,-apple-system,sans-serif; color:var(--ink); background:var(--bg); line-height:1.55; }
  a { color:var(--blue); text-decoration:none; }
  .wrap { max-width:900px; margin:0 auto; padding:0 20px; }
  nav { background:rgba(255,255,255,.96); border-bottom:1px solid var(--line); }
  .nav-inner { display:flex; align-items:center; gap:16px; height:60px; }
  .brand { display:flex; align-items:center; gap:10px; font-weight:800; font-size:1.15rem; }
  .brand img { height:34px; border-radius:6px; }
  .brand .hom { color:var(--blue-deep); } .brand .fax { color:var(--green); }
  .tag { margin-left:auto; color:var(--muted); font-size:.85rem; }
  .gate { max-width:420px; margin:70px auto; background:var(--card); border:1px solid var(--line); border-radius:14px; padding:26px 28px; box-shadow:0 8px 26px rgba(10,31,66,.08); }
  .gate h1 { font-size:1.25rem; margin-bottom:4px; }
  .gate p { color:var(--muted); font-size:.92rem; margin-bottom:16px; }
  label { display:block; font-size:.78rem; font-weight:700; letter-spacing:.05em; text-transform:uppercase; color:var(--muted); margin:10px 0 4px; }
  input { width:100%; padding:11px 12px; border:1px solid var(--line); border-radius:8px; font:inherit; }
  .btn { display:inline-block; width:100%; margin-top:16px; padding:12px; border-radius:9px; font-weight:700; border:0; cursor:pointer; background:var(--blue); color:#fff; font:inherit; font-weight:700; }
  .btn:disabled { opacity:.6; cursor:wait; }
  .err { color:var(--red); font-size:.88rem; margin-top:10px; min-height:1.2em; }
  .note { color:var(--muted); font-size:.82rem; margin-top:14px; }
  header.hero { background:linear-gradient(160deg,var(--blue-ink),var(--blue-deep)); color:#fff; padding:36px 0 30px; }
  header.hero h1 { font-size:1.7rem; line-height:1.2; }
  header.hero p { color:#c9d8ef; margin-top:6px; }
  .panel { background:var(--card); border:1px solid var(--line); border-radius:14px; padding:20px 22px; margin:18px 0; }
  .panel h2 { font-size:1.05rem; margin-bottom:10px; }
  .files { display:grid; gap:10px; }
  .file { display:flex; align-items:center; gap:14px; border:1px solid var(--line); border-radius:10px; padding:12px 14px; flex-wrap:wrap; }
  .file .ic { width:40px; height:40px; border-radius:8px; background:#eef3fa; display:grid; place-items:center; font-weight:800; color:var(--blue-deep); font-size:.72rem; flex:none; }
  .file .m { flex:1; min-width:200px; }
  .file b { display:block; } .file span { color:var(--muted); font-size:.82rem; }
  .file button { margin-left:auto; background:var(--green); color:#fff; padding:9px 14px; border-radius:8px; font-weight:700; white-space:nowrap; border:0; cursor:pointer; font:inherit; font-weight:700; }
  .file button:disabled { background:#8fb98a; cursor:wait; }
  .report { font-size:.97rem; }
  .report h2 { font-size:1.05rem; margin:16px 0 6px; color:var(--blue-deep); }
  .report h3 { font-size:.95rem; margin:12px 0 4px; }
  .report p { margin:0 0 8px; }
  .report ul { padding-left:20px; margin:0 0 8px; }
  .report table { border-collapse:collapse; width:100%; font-size:.9rem; margin:6px 0 10px; }
  .report th, .report td { text-align:left; padding:6px 8px; border-bottom:1px solid var(--line); vertical-align:top; }
  .report th { font-size:.72rem; letter-spacing:.05em; text-transform:uppercase; color:var(--muted); background:#eef3fa; }
  .report td.r, .report th.r { text-align:right; white-space:nowrap; }
  .tiles { display:grid; grid-template-columns:repeat(auto-fit,minmax(150px,1fr)); gap:10px; margin:8px 0 14px; }
  .tile { background:#eef3fa; border-radius:10px; padding:10px 12px; }
  .tile b { display:block; font-size:1.25rem; color:var(--blue-deep); }
  .tile span { color:var(--muted); font-size:.8rem; }
  .callout { border-left:4px solid var(--gold); background:#fff8e1; padding:10px 14px; border-radius:0 8px 8px 0; margin:8px 0 12px; }
  .disc { color:var(--muted); font-size:.82rem; border-top:1px solid var(--line); padding-top:10px; margin-top:14px; }
  footer { color:var(--muted); font-size:.84rem; padding:20px 0 40px; }
  @media print { nav, .gate, .file button { display:none; } }
</style>
</head>
<body>
<nav><div class="wrap nav-inner">
  <a class="brand" href="https://homfaxtm.com/"><img src="../../logo.jpg" alt="HomFax logo"><span><span class="hom">HOM</span><span class="fax">FAX</span><sup style="font-size:.6rem;color:var(--green)">™</sup></span></a>
  <span class="tag">Private client report</span>
</div></nav>

<div id="gate" class="gate">
  <h1>Your HomFax™ report</h1>
  <p>This page is private. Sign in with the username and password HomFax gave you.</p>
  <form onsubmit="return unlock(event)">
    <label for="u">Username</label><input id="u" autocomplete="username" autocapitalize="off" required>
    <label for="p">Password</label><input id="p" type="password" autocomplete="current-password" required>
    <button class="btn" id="go">Open my report</button>
    <div class="err" id="err"></div>
  </form>
  <div class="note">Your report is decrypted in your browser and nothing you type is sent anywhere. Questions: (844) 466-3290 or homfaxtm@homfaxtm.com.</div>
</div>

<div id="page" style="display:none">
  <header class="hero"><div class="wrap"><h1 id="t"></h1><p id="st"></p></div></header>
  <div class="wrap">
    <div class="panel"><h2>Your documents</h2><div class="files" id="files"></div>
      <div class="note">Each file is the sealed original. Save them anywhere you like. Large files take a moment to prepare the first time.</div></div>
    <div class="panel report" id="content"></div>
    <footer>HomFax™ is the independent documentation layer between homeowners, contractors and carriers. This page is prepared for the named client and is not to be redistributed. · <a href="https://homfaxtm.com/privacy.html">Privacy</a> · <a href="https://homfaxtm.com/terms.html">Terms</a></footer>
  </div>
</div>

<script>
const SALT = "${b64(salt)}", IV = "${b64(page.iv)}", CIPHER = "${b64(page.cipher)}";
const b2u = (b) => Uint8Array.from(atob(b), (c) => c.charCodeAt(0));
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let KEY = null, DOC = null; const urls = {};
async function unlock(e) {
  e.preventDefault();
  const btn = document.getElementById('go'), err = document.getElementById('err');
  btn.disabled = true; btn.textContent = 'Opening…'; err.textContent = '';
  try {
    const secret = document.getElementById('u').value.trim().toLowerCase() + '\\u0000' + document.getElementById('p').value;
    const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), 'PBKDF2', false, ['deriveKey']);
    KEY = await crypto.subtle.deriveKey({ name:'PBKDF2', salt:b2u(SALT), iterations:600000, hash:'SHA-256' }, base, { name:'AES-GCM', length:256 }, false, ['decrypt']);
    const plain = await crypto.subtle.decrypt({ name:'AES-GCM', iv:b2u(IV) }, KEY, b2u(CIPHER));
    DOC = JSON.parse(new TextDecoder().decode(plain));
    render(DOC);
  } catch (x) {
    KEY = null;
    err.textContent = 'That username and password did not open this report. Check both and try again.';
    btn.disabled = false; btn.textContent = 'Open my report';
  }
  return false;
}
const kb = (n) => n > 1048576 ? (n/1048576).toFixed(1) + ' MB' : Math.round(n/1024) + ' KB';
function render(d) {
  document.title = d.title + ' — HomFax™ Client Report';
  document.getElementById('t').textContent = d.title;
  document.getElementById('st').textContent = d.subtitle || '';
  document.getElementById('content').innerHTML = d.content;
  document.getElementById('files').innerHTML = d.files.map((f, i) => {
    const ext = (f.name.split('.').pop() || 'file').toUpperCase().slice(0, 4);
    return '<div class="file"><div class="ic">' + esc(ext) + '</div><div class="m"><b>' + esc(f.label) + '</b><span>' + esc(f.name) + ' · ' + kb(f.size) + '</span></div><button id="dl' + i + '" onclick="download(' + i + ')">Download</button></div>';
  }).join('') || '<div class="note">No files attached.</div>';
  document.getElementById('gate').style.display = 'none';
  document.getElementById('page').style.display = '';
}
async function download(i) {
  const f = DOC.files[i], btn = document.getElementById('dl' + i);
  try {
    if (!urls[i]) {
      btn.disabled = true; btn.textContent = 'Preparing ' + kb(f.size) + '…';
      const res = await fetch(f.path, { cache: 'force-cache' });
      if (!res.ok) throw new Error('fetch ' + res.status);
      const plain = await crypto.subtle.decrypt({ name:'AES-GCM', iv:b2u(f.iv) }, KEY, await res.arrayBuffer());
      urls[i] = URL.createObjectURL(new Blob([plain], { type: f.mime }));
    }
    const a = document.createElement('a'); a.href = urls[i]; a.download = f.name; document.body.appendChild(a); a.click(); a.remove();
    btn.disabled = false; btn.textContent = 'Download again';
  } catch (x) {
    btn.disabled = false; btn.textContent = 'Retry download';
  }
}
</script>
</body>
</html>
`;

writeFileSync(path.join(outDir, 'index.html'), html);
console.log(`built ${outDir}/index.html (${(html.length / 1024).toFixed(0)} KB) + ${manifest.length} encrypted file(s): ${manifest.map((f) => `${f.path} ${(f.size / 1048576).toFixed(1)} MB`).join(', ')}`);
