#!/usr/bin/env node
// Build a password-protected client report page for homfaxtm.com.
//
// homfaxtm.com is a static site (GitHub Pages), so there is no server to check
// a password. The page is protected the only way a static page can be: the
// whole report, files included, is encrypted with AES-256-GCM under a key
// derived from the client's username and password (PBKDF2-SHA256, 600,000
// rounds). The published HTML holds nothing readable; the browser decrypts it
// after the client signs in. Nothing is sent anywhere: the check is local.
//
// Usage:
//   node clients/build_client_page.mjs \
//     --slug hendricks-6878 --username Hendricks --password '...' \
//     --title "6878 Rolling Ridge Dr" --content report.html \
//     --file "Roof Measurement Report.pdf=/path/to/a.pdf" --file "..." \
//     [--out clients]
//
// Output: clients/<slug>/index.html (one self-contained file). Put the password
// only on the command line of a private shell; it is never written to disk.

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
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
  else if (a === '--brand-note') opt.brandNote = next();
}
for (const k of ['slug', 'username', 'password', 'title', 'content']) {
  if (!opt[k]) { console.error(`missing --${k}`); process.exit(2); }
}
if (!/^[a-z0-9-]+$/.test(opt.slug)) { console.error('slug must be lowercase letters, digits and hyphens'); process.exit(2); }

const MIME = { '.pdf': 'application/pdf', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', '.csv': 'text/csv', '.txt': 'text/plain', '.zip': 'application/zip' };

const files = opt.files.map((spec) => {
  const eq = spec.indexOf('=');
  const label = eq > 0 ? spec.slice(0, eq) : path.basename(spec);
  const file = eq > 0 ? spec.slice(eq + 1) : spec;
  const buf = readFileSync(file);
  const ext = path.extname(file).toLowerCase();
  return { label, name: path.basename(file), mime: MIME[ext] || 'application/octet-stream', size: buf.length, data: buf.toString('base64') };
});

const payload = JSON.stringify({
  title: opt.title, subtitle: opt.subtitle || '', content: readFileSync(opt.content, 'utf8'), files,
  builtAt: new Date().toISOString(),
});

// Key: PBKDF2-SHA256(username-normalised + password), 600k rounds, random salt.
const enc = new TextEncoder();
const salt = crypto.getRandomValues(new Uint8Array(16));
const iv = crypto.getRandomValues(new Uint8Array(12));
const secret = `${opt.username.trim().toLowerCase()}\u0000${opt.password}`;
const baseKey = await crypto.subtle.importKey('raw', enc.encode(secret), 'PBKDF2', false, ['deriveKey']);
const key = await crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: 600000, hash: 'SHA-256' }, baseKey, { name: 'AES-GCM', length: 256 }, false, ['encrypt']);
const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(payload)));
const b64 = (u8) => Buffer.from(u8).toString('base64');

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
  .file { display:flex; align-items:center; gap:14px; border:1px solid var(--line); border-radius:10px; padding:12px 14px; }
  .file .ic { width:40px; height:40px; border-radius:8px; background:#eef3fa; display:grid; place-items:center; font-weight:800; color:var(--blue-deep); font-size:.72rem; }
  .file b { display:block; } .file span { color:var(--muted); font-size:.82rem; }
  .file a { margin-left:auto; background:var(--green); color:#fff; padding:9px 14px; border-radius:8px; font-weight:700; white-space:nowrap; }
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
  .disc { color:var(--muted); font-size:.82rem; border-top:1px solid var(--line); padding-top:10px; margin-top:14px; }
  footer { color:var(--muted); font-size:.84rem; padding:20px 0 40px; }
  @media print { nav, .gate, .file a { display:none; } }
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
      <div class="note">Each file is the sealed original. Save them anywhere you like; the links above work only after you sign in.</div></div>
    <div class="panel report" id="content"></div>
    <footer>HomFax™ is the independent documentation layer between homeowners, contractors and carriers. This page is prepared for the named client and is not to be redistributed. · <a href="https://homfaxtm.com/privacy.html">Privacy</a> · <a href="https://homfaxtm.com/terms.html">Terms</a></footer>
  </div>
</div>

<script>
const SALT = "${b64(salt)}", IV = "${b64(iv)}", CIPHER = "${b64(cipher)}";
const b2u = (b) => Uint8Array.from(atob(b), (c) => c.charCodeAt(0));
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
async function unlock(e) {
  e.preventDefault();
  const btn = document.getElementById('go'), err = document.getElementById('err');
  btn.disabled = true; btn.textContent = 'Opening…'; err.textContent = '';
  try {
    const secret = document.getElementById('u').value.trim().toLowerCase() + '\\u0000' + document.getElementById('p').value;
    const enc = new TextEncoder();
    const base = await crypto.subtle.importKey('raw', enc.encode(secret), 'PBKDF2', false, ['deriveKey']);
    const key = await crypto.subtle.deriveKey({ name:'PBKDF2', salt:b2u(SALT), iterations:600000, hash:'SHA-256' }, base, { name:'AES-GCM', length:256 }, false, ['decrypt']);
    const plain = await crypto.subtle.decrypt({ name:'AES-GCM', iv:b2u(IV) }, key, b2u(CIPHER));
    render(JSON.parse(new TextDecoder().decode(plain)));
  } catch (x) {
    err.textContent = 'That username and password did not open this report. Check both and try again.';
    btn.disabled = false; btn.textContent = 'Open my report';
  }
  return false;
}
function render(d) {
  document.title = d.title + ' — HomFax™ Client Report';
  document.getElementById('t').textContent = d.title;
  document.getElementById('st').textContent = d.subtitle || '';
  document.getElementById('content').innerHTML = d.content;
  const kb = (n) => n > 1048576 ? (n/1048576).toFixed(1) + ' MB' : Math.round(n/1024) + ' KB';
  document.getElementById('files').innerHTML = d.files.map((f, i) => {
    const bytes = b2u(f.data); const url = URL.createObjectURL(new Blob([bytes], { type: f.mime }));
    const ext = (f.name.split('.').pop() || 'file').toUpperCase().slice(0, 4);
    return '<div class="file"><div class="ic">' + esc(ext) + '</div><div><b>' + esc(f.label) + '</b><span>' + esc(f.name) + ' · ' + kb(f.size) + '</span></div><a href="' + url + '" download="' + esc(f.name) + '">Download</a></div>';
  }).join('') || '<div class="note">No files attached.</div>';
  document.getElementById('gate').style.display = 'none';
  document.getElementById('page').style.display = '';
}
</script>
</body>
</html>
`;

const outDir = path.join(opt.out || 'clients', opt.slug);
mkdirSync(outDir, { recursive: true });
writeFileSync(path.join(outDir, 'index.html'), html);
console.log(`built ${path.join(outDir, 'index.html')}: ${files.length} file(s), ${(html.length / 1048576).toFixed(2)} MB`);
