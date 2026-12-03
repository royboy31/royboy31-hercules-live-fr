#!/usr/bin/env node
// Executable GTM gate (2026-12-03). Runs every inline <script> of every built HTML page in a
// sandbox with a fake DOM and records the GTM requests they would make, then checks noscript.
//   production: each page must request gtm.js?id=<ID> (primary), again on the fallback path
//               when the primary load errors, and carry the noscript ns.html?id=<ID>;
//               no other container, no staging marker.
//   staging:    no page may request any gtm.js or carry a GTM noscript iframe.
// Usage: node scripts/check-gtm.mjs <dist-dir> <production|staging> <GTM-ID>
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const [dir, target, id] = process.argv.slice(2);
if (!dir || !['production', 'staging'].includes(target) || !/^GTM-[A-Z0-9]+$/.test(id || '')) {
  console.error('usage: check-gtm.mjs <dist> <production|staging> <GTM-ID>');
  process.exit(2);
}

function htmlFiles(d) {
  return fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(d, e.name);
    return e.isDirectory() ? htmlFiles(p) : e.name.endsWith('.html') ? [p] : [];
  });
}

// Callable no-op that tolerates any property access or call.
function blackhole() {
  const fn = function () { return proxy; };
  const proxy = new Proxy(fn, {
    get: (t, k) => (k === Symbol.toPrimitive ? () => '' : k === 'then' ? undefined : proxy),
    set: () => true,
    apply: () => proxy,
    construct: () => proxy,
  });
  return proxy;
}

function runScripts(scripts) {
  const loads = [];
  const inserted = [];
  const makeEl = (tag) => {
    const el = { tagName: String(tag).toUpperCase(), async: false, src: '', dataset: {}, setAttribute() {}, addEventListener() {}, style: {} };
    return el;
  };
  const anchor = { parentNode: { insertBefore: (el) => inserted.push(el), appendChild: (el) => inserted.push(el) } };
  for (const s of scripts) {
    const pending = [];
    const currentScript = { dataset: s.dataset, getAttribute: (n) => s.attrs[n] ?? null, parentNode: anchor.parentNode };
    const document = new Proxy({
      currentScript,
      createElement: makeEl,
      getElementsByTagName: () => [anchor, anchor],
      querySelector: () => anchor,
      head: anchor.parentNode, body: anchor.parentNode, documentElement: anchor.parentNode,
      readyState: 'complete',
      addEventListener: () => {}, cookie: '',
    }, { get: (t, k) => (k in t ? t[k] : blackhole()) });
    const win = new Proxy({ document, dataLayer: [], setTimeout: (fn) => { if (typeof fn === 'function') pending.push(fn); return pending.length; }, clearTimeout() {}, addEventListener() {},
      requestIdleCallback: (fn) => { if (typeof fn === 'function') pending.push(fn); return pending.length; }, location: { hostname: 'example', pathname: '/', search: '', href: '/' },
      navigator: { userAgent: 'check' }, localStorage: { getItem: () => null, setItem() {} } },
      { get: (t, k) => (k in t ? t[k] : k in globalThis ? globalThis[k] : blackhole()), set: (t, k, v) => ((t[k] = v), true) });
    win.window = win; win.self = win;
    const ctx = vm.createContext(win);
    try { vm.runInContext(s.code, ctx, { timeout: 500 }); } catch { /* unrelated script errors are fine */ }
    for (let count = 0; pending.length && count < 100; count++) {
      try { pending.shift()(); } catch { /* unrelated deferred code */ }
    }
  }
  // Primary loads, then the fallback path: fire onerror on each GTM element once.
  for (const el of [...inserted]) if (el.src) loads.push({ src: el.src, kind: 'primary' });
  for (const el of [...inserted]) {
    if (typeof el.onerror === 'function') {
      const before = inserted.length;
      try { el.onerror(); } catch {}
      for (const e2 of inserted.slice(before)) if (e2.src) loads.push({ src: e2.src, kind: 'fallback' });
    }
  }
  return loads;
}

function parse(html) {
  const scripts = [];
  for (const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
    const attrText = m[1];
    const external = attrText.match(/\bsrc\s*=\s*["']([^"']+)["']/i)?.[1];
    if (external) {
      if (/gtm\.js\?/.test(external)) scripts.push({ code: "var tag=document.createElement('script');tag.src=" + JSON.stringify(external) + ";document.head.appendChild(tag);", attrs: {}, dataset: {} });
      continue;
    }
    const t = (attrText.match(/\btype\s*=\s*["']?([^"'\s>]+)/i) || [])[1];
    if (t && !/javascript|module/i.test(t)) continue;
    const attrs = {}; const dataset = {};
    for (const a of attrText.matchAll(/([\w-]+)\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/g)) {
      const v = a[3] ?? a[4] ?? a[5]; attrs[a[1]] = v;
      if (a[1].startsWith('data-')) dataset[a[1].slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase())] = v;
    }
    scripts.push({ code: m[2], attrs, dataset });
  }
  const noscript = [...html.matchAll(/<noscript\b[^>]*>([\s\S]*?)<\/noscript>/gi)].map((m) => m[1]).join('\n');
  return { scripts, noscript };
}

const gtmId = (src) => (src.match(/gtm\.js\?id=(GTM-[A-Z0-9]+)/) || [])[1];
const files = htmlFiles(dir);
let failed = 0; let checked = 0; let skipped = 0;
for (const f of files) {
  const html = fs.readFileSync(f, 'utf8');
  const rel = path.relative(dir, f);
  if (/http-equiv=["']refresh["']/i.test(html) && !/<body[^>]*>[\s\S]*<header/i.test(html) && html.length < 3000) { skipped++; continue; }
  checked++;
  const { scripts, noscript } = parse(html);
  const loads = runScripts(scripts).filter((l) => gtmId(l.src));
  const ns = [...noscript.matchAll(/ns\.html\?id=(GTM-[A-Z0-9]+)/g)].map((m) => m[1]);
  const errs = [];
  if (target === 'production') {
    if (!loads.some((l) => l.kind === 'primary' && gtmId(l.src) === id)) errs.push(`no executable primary load of ${id}`);
    if (!loads.some((l) => l.kind === 'fallback' && gtmId(l.src) === id) && !loads.some((l) => l.kind === 'primary' && /googletagmanager\.com/.test(l.src) && gtmId(l.src) === id))
      errs.push(`no fallback/direct load of ${id} when the gateway fails`);
    if (!ns.includes(id)) errs.push(`no noscript iframe for ${id}`);
    const other = [...new Set([...loads.map((l) => gtmId(l.src)), ...ns, ...(html.replace(/<!--[\s\S]*?-->/g, '').match(/GTM-[A-Z0-9]+/g) || [])])].filter((x) => x !== id);
    if (other.length) errs.push(`other container(s): ${other.join(',')}`);
    if (/data-no-gtm=/.test(html)) errs.push('staging marker present');
  } else {
    if (loads.length) errs.push(`GTM request(s): ${[...new Set(loads.map((l) => l.src))].join(' ')}`);
    if (ns.length) errs.push(`GTM noscript iframe(s): ${ns.join(',')}`);
  }
  if (errs.length) { failed++; if (failed <= 20) console.error(`FAIL ${rel}: ${errs.join('; ')}`); }
}
if (!checked) { console.error('FAIL: no HTML page checked'); process.exit(1); }
console.log(`${failed ? 'FAIL' : 'OK'}: ${target} ${id}, ${checked} pages checked, ${skipped} redirect stubs skipped, ${failed} failing`);
process.exit(failed ? 1 : 0);
