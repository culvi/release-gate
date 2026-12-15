#!/usr/bin/env node
// release-gate: one run before a preview goes to production. See CHECKLIST.md.
// Usage: node audit.js <url> [more urls] [--steps steps.js] [--out report.json] [--shots dir]
// Checks phone AND desktop: section 6 lays the page out at 1440 and 1024 wide (plus 390 phone),
// flags content edges that don't line up and lopsided side-by-side panels, and saves screenshots
// to --shots (default qa-shots/) that must be looked at before merge.
// Needs: playwright and axe-core (npm install). AXE=/path/to/axe.min.js overrides where axe loads from.
// steps.js (optional) exports [{ name, scope, run: async page => {} }] to open dialogs, sheets and
// other states so each one is audited too. States run in order on the same page.
const { chromium, devices } = require('playwright');
const fs = require('fs');
const path = require('path');

const args = process.argv.slice(2);
const flag = (f) => { const i = args.indexOf(f); if (i < 0) return null; const v = args[i + 1]; args.splice(i, 2); return v; };
const stepsFile = flag('--steps');
const outFile = flag('--out') || 'qa-report.json';
const shotsDir = flag('--shots') || 'qa-shots';
const urls = args;
if (!urls.length) { console.error('usage: node audit.js <url> [--steps steps.js] [--out report.json]'); process.exit(1); }
const AXE = fs.readFileSync(process.env.AXE || require.resolve('axe-core/axe.min.js', { paths: [process.cwd(), __dirname] }), 'utf8');
const STEPS = stepsFile ? require(path.resolve(stepsFile)) : [];
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

// Themes: emulate the OS setting AND flip the site's own switch (a .light or .dark class on <html>).
async function setTheme(page, t) {
  await page.emulateMedia({ colorScheme: t });
  await page.evaluate((t) => { const h = document.documentElement; if (h.classList.contains('light') || h.classList.contains('dark') || h.dataset.themeKnown) { h.dataset.themeKnown = 1; h.classList.toggle('light', t === 'light'); h.classList.toggle('dark', t === 'dark'); } }, t);
  await page.waitForTimeout(250);
}
async function axe(page, scope) {
  await page.addScriptTag({ content: AXE }).catch(() => {});
  const res = {};
  for (const t of ['light', 'dark']) {
    await setTheme(page, t);
    res[t] = await page.evaluate(async ({ sc, tags }) => (await axe.run(sc ? document.querySelector(sc) : document, { runOnly: tags })).violations
      .map(v => ({ id: v.id, impact: v.impact, nodes: v.nodes.slice(0, 4).map(n => n.target.join(' ') + ' :: ' + (n.any[0]?.message || n.failureSummary || '')) })), { sc: scope, tags: TAGS });
  }
  await setTheme(page, 'light');
  return res;
}
// Tap targets under 44x44 (HIG 44pt; Material asks 48dp; WCAG 2.5.8 floor is 24px)
const targets = (page, scope) => page.evaluate((sc) => {
  const root = sc ? document.querySelector(sc) : document;
  return [...root.querySelectorAll('button, a[href], input:not([type=hidden]), textarea, select, summary, [role=button], [role=switch], [role=tab], [tabindex]:not([tabindex="-1"]), cds-button, cds-content-switcher-item, cds-accordion-item')]
    .filter(e => { const r = e.getBoundingClientRect(); return r.width && r.height && getComputedStyle(e).visibility !== 'hidden' && !e.closest('[hidden], .visually-hidden, .sr-only'); })
    .map(e => { const r = e.getBoundingClientRect(); return { el: e.localName + (e.id ? '#' + e.id : ''), text: (e.getAttribute('aria-label') || e.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 30), w: Math.round(r.width), h: Math.round(r.height) }; })
    .concat([...root.querySelectorAll('*')].filter(h => h.shadowRoot && h.localName.includes('-')).flatMap(h => {
      // Controls inside web components (Carbon's number keys etc.); skip the one that is the host itself
      const hr = h.getBoundingClientRect();
      return [...h.shadowRoot.querySelectorAll('button, input:not([type=hidden]):not([type=checkbox]), select, textarea, a[href]')]
        .filter(e => { const r = e.getBoundingClientRect(); return r.width && r.height && getComputedStyle(e).visibility !== 'hidden' && !(Math.abs(r.width - hr.width) < 2 && Math.abs(r.height - hr.height) < 2); })
        .map(e => { const r = e.getBoundingClientRect(); return { el: `${h.localName}${h.id ? '#' + h.id : ''} > ${e.localName}`, text: (e.getAttribute('aria-label') || e.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 30), w: Math.round(r.width), h: Math.round(r.height) }; });
    }))
    .filter(x => x.w < 44 || x.h < 44);
}, scope);
// Visible text under 12px (HIG body floor ~11pt for captions only; keep readable labels >= 12)
const smallText = (page, scope) => page.evaluate((sc) => {
  const root = sc ? document.querySelector(sc) : document.body; const seen = new Map();
  const walk = (n) => { for (const c of n.childNodes) {
    if (c.nodeType === 3 && c.textContent.trim()) { const e = c.parentElement; const s = getComputedStyle(e); const r = e.getBoundingClientRect(); const fs = parseFloat(s.fontSize);
      if (fs < 12 && r.width && r.height && s.visibility !== 'hidden' && !e.closest('[hidden], .visually-hidden, .sr-only')) { const k = `${e.localName}.${(e.className || '').toString().split(' ')[0]} ${fs}px`; if (!seen.has(k)) seen.set(k, c.textContent.trim().slice(0, 40)); } }
    else if (c.nodeType === 1) walk(c); } };
  walk(root); return Object.fromEntries(seen);
}, scope);
const clipped = (page, scope) => page.evaluate((sc) => [...(sc ? document.querySelector(sc) : document.body).querySelectorAll('*')]
  .filter(e => { const s = getComputedStyle(e); return /hidden|clip/.test(s.overflow + s.overflowX) && e.clientWidth > 0 && e.scrollWidth > e.clientWidth + 1 && !e.closest('.visually-hidden, .sr-only'); })
  .map(e => `${e.localName}.${(e.className || '').toString().split(' ')[0]} ${e.scrollWidth}>${e.clientWidth}`).slice(0, 10), scope);

// Layout (desktop and tablet): every top-level block should share one content edge, and panels
// placed side by side should not be lopsided (one tall, one nearly empty).
const layout = (page) => page.evaluate(() => {
  const main = document.querySelector('main') || document.body;
  const vis = (e) => { const r = e.getBoundingClientRect(); const s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' && !e.closest('[hidden], dialog:not([open])'); };
  const name = (e) => e.localName + (e.id ? '#' + e.id : '') + (e.classList[0] ? '.' + e.classList[0] : '');
  // Inline-sized children (a lone button or link) aren't content edges; only blocks count.
  const edges = [...main.children].filter(vis).filter(sec => !['script', 'style', 'dialog'].includes(sec.localName) && !getComputedStyle(sec).display.startsWith('inline')).map(sec => {
    // Find the block's content container (like .wrap): step into its only child, then keep going
    // only through same-width wrapper divs, never into a heading or a narrower card.
    let box = sec;
    for (let i = 0; i < 4; i++) {
      const kids = [...box.children].filter(vis); const k = kids[0];
      if (kids.length !== 1 || !/^(div|form|article|section|aside)$/.test(k.localName)) break;
      if (i > 0 && k.getBoundingClientRect().width < box.getBoundingClientRect().width - 2) break;
      box = k;
    }
    const r = box.getBoundingClientRect();
    // A block whose container spans the whole viewport is an intentional full-bleed band; skip it.
    const bleed = r.left <= 1 && r.right >= innerWidth - 1;
    return { block: name(sec), left: Math.round(r.left), right: Math.round(r.right), bleed };
  });
  const widths = [...new Set(edges.filter(e => !e.bleed).map(e => `${e.left}-${e.right}`))];
  const lopsided = [];
  main.querySelectorAll('*').forEach(p => {
    const d = getComputedStyle(p).display; if (!/grid|flex/.test(d) || !vis(p)) return;
    const kids = [...p.children].filter(vis).map(k => ({ k, r: k.getBoundingClientRect() })).filter(x => x.r.width >= 240);
    const rows = new Map(); kids.forEach(x => { const t = Math.round(x.r.top / 8); rows.set(t, [...(rows.get(t) || []), x]); });
    rows.forEach(row => { if (row.length < 2) return; const hs = row.map(x => x.r.height); const hi = Math.max(...hs), lo = Math.min(...hs);
      if (hi > 200 && lo / hi < 0.5) lopsided.push(`${name(p)}: ${row.map(x => name(x.k) + ' ' + Math.round(x.r.height) + 'px').join(' | ')}`); });
  });
  return { edges, distinctEdges: widths.length, lopsided, overflow: document.documentElement.scrollWidth - innerWidth };
});

async function load(page, url) { await page.goto(url, { waitUntil: 'networkidle' }); await page.waitForTimeout(500); }
async function runStates(page, fn) { for (const s of STEPS) { await s.run(page); await page.waitForTimeout(350); await fn(s); } }

(async () => {
  const b = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {}); const report = {};
  for (const url of urls) {
    const r = report[url] = { errors: [], states: {}, reflow: {}, spacing: {}, page: {} };
    // 1. Phone pass: axe both themes, targets, small text, every state
    const ctx = await b.newContext({ ...devices['iPhone 13'], serviceWorkers: 'block' }); const page = await ctx.newPage();
    page.on('pageerror', e => r.errors.push('pageerror: ' + e.message));
    page.on('console', m => m.type() === 'error' && r.errors.push('console: ' + m.text()));
    await load(page, url);
    r.page = await page.evaluate(() => ({ lang: document.documentElement.lang, title: document.title, titleLength: document.title.length,
      landmarks: ['header', 'main', 'nav', 'footer'].filter(l => document.querySelector(l)),
      headings: [...document.querySelectorAll('h1,h2,h3,h4')].filter(h => !h.closest('dialog')).map(h => h.localName + ' ' + h.textContent.trim().slice(0, 40)),
      h1Count: document.querySelectorAll('h1').length,
      placeholders: [...document.querySelectorAll('[placeholder]')].filter(e => e.getAttribute('placeholder').trim()).map(e => (e.id || e.name || e.localName) + ': ' + e.getAttribute('placeholder').slice(0, 40)),
      numberInputs: [...document.querySelectorAll('input[type=number], cds-number-input')].map(e => e.id || e.localName),
      vagueLinks: [...document.querySelectorAll('a, button')].filter(e => /^(click here|here|more|see all|read more|learn more)$/i.test(e.textContent.trim()) && !e.getAttribute('aria-label')).map(e => e.textContent.trim()),
      themeFollowsSystem: matchMedia('(prefers-color-scheme: dark)').matches }));
    const audit = async (name, scope) => { r.states[name] = { axe: await axe(page, scope), smallTargets: await targets(page, scope), smallText: await smallText(page, scope) }; };
    await audit('page');
    await runStates(page, s => audit(s.name, s.scope));
    // Keyboard: first 12 tab stops, each must show a visible focus ring
    await load(page, url); r.focus = [];
    for (let i = 0; i < 12; i++) { await page.keyboard.press('Tab'); r.focus.push(await page.evaluate(() => { let a = document.activeElement; if (!a || a === document.body) return 'end of page (focus left the document)'; const host = a; while (a && a.shadowRoot && a.shadowRoot.activeElement) a = a.shadowRoot.activeElement; const s = getComputedStyle(a); a = Object.assign({}, { localName: host.localName, id: host.id, textContent: host.textContent }); return `${a.localName}${a.id ? '#' + a.id : ''} "${(a.textContent || '').trim().slice(0, 20)}" ring:${s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0 ? s.outlineWidth + ' ' + s.outlineColor : (s.boxShadow !== 'none' ? 'box-shadow' : 'NONE')}`; })); }
    await ctx.close();
    // 2. Reflow (1.4.10): 320 wide, 200% and 400% zoom of a 1280 desktop
    for (const [lab, vp] of [['320px', { width: 320, height: 640 }], ['zoom200', { width: 640, height: 400 }], ['zoom400', { width: 320, height: 256 }]]) {
      const c = await b.newContext({ viewport: vp, serviceWorkers: 'block' }); const p = await c.newPage(); await load(p, url);
      r.reflow[lab] = { page: await p.evaluate(() => document.documentElement.scrollWidth - innerWidth) };
      await runStates(p, async s => { r.reflow[lab][s.name] = await p.evaluate(sc => { const e = sc ? document.querySelector(sc) : document.documentElement; return e.scrollWidth - e.clientWidth; }, s.scope); });
      await c.close();
    }
    // 3. Text spacing (1.4.12): nothing may clip
    { const c = await b.newContext({ ...devices['iPhone 13'], serviceWorkers: 'block' }); const p = await c.newPage(); await load(p, url);
      await p.addStyleTag({ content: '* { line-height: 1.5 !important; letter-spacing: .12em !important; word-spacing: .16em !important; } p { margin-bottom: 2em !important; }' });
      r.spacing.page = await clipped(p); await runStates(p, async s => { r.spacing[s.name] = await clipped(p, s.scope); }); await c.close(); }
    // 4. Reduced motion: list animations still running
    { const c = await b.newContext({ ...devices['iPhone 13'], reducedMotion: 'reduce', serviceWorkers: 'block' }); const p = await c.newPage(); await load(p, url);
      const moving = () => p.evaluate(() => [...document.querySelectorAll('*')].filter(e => { const s = getComputedStyle(e); return s.animationName !== 'none' && parseFloat(s.animationDuration) > 0.01; }).map(e => e.localName + '.' + (e.className || '').toString().split(' ')[0] + ' ' + getComputedStyle(e).animationName).slice(0, 10));
      r.reducedMotion = { page: await moving() }; await runStates(p, async s => { r.reducedMotion[s.name] = await moving(); }); await c.close(); }
    // 5. System dark mode: does a first visit follow the phone setting?
    { const c = await b.newContext({ ...devices['iPhone 13'], colorScheme: 'dark', serviceWorkers: 'block' }); const p = await c.newPage(); await load(p, url);
      r.systemDark = await p.evaluate(() => { const bg = getComputedStyle(document.body).backgroundColor.match(/\d+/g).slice(0, 3).map(Number); return (bg[0] + bg[1] + bg[2]) / 3 < 128 ? 'follows dark' : 'stays light'; }); await c.close(); }
    // 6. Layout on every screen size: desktop 1440, tablet 1024, phone 390. Checks + screenshots
    //    of the page and every state. Look at the screenshots; numbers alone don't judge a layout.
    fs.mkdirSync(shotsDir, { recursive: true });
    const slug = url.replace(/^https?:\/\//, '').replace(/[^a-z0-9]+/gi, '-').replace(/-+$/, '').slice(-60);
    r.layout = {}; r.shots = [];
    for (const [lab, opts] of [['desktop-1440', { viewport: { width: 1440, height: 900 } }], ['tablet-1024', { viewport: { width: 1024, height: 768 } }], ['phone-390', { ...devices['iPhone 13'], deviceScaleFactor: 1 }]]) {
      const c = await b.newContext({ ...opts, serviceWorkers: 'block' }); const p = await c.newPage();
      p.on('pageerror', e => r.errors.push(`${lab} pageerror: ` + e.message));
      await load(p, url);
      r.layout[lab] = await layout(p);
      if (lab === 'desktop-1440') r.layout[lab].axe = await axe(p);
      const shot = async (state, full) => { const f = path.join(shotsDir, `${slug}-${lab}-${state.replace(/\W+/g, '-')}.png`); await p.screenshot({ path: f, fullPage: full }); r.shots.push(f); };
      await shot('page', true);
      await runStates(p, s => shot(s.name, false));
      await c.close();
    }
  }
  await b.close();
  fs.writeFileSync(outFile, JSON.stringify(report, null, 1));
  // Short summary for the thread
  for (const [url, r] of Object.entries(report)) {
    const ax = Object.entries(r.states).flatMap(([n, s]) => ['light', 'dark'].map(t => [n + ' ' + t, s.axe[t].length])).filter(x => x[1]);
    console.log(`\n${url}\n  axe WCAG 2.2 AA: ${ax.length ? 'FAIL ' + ax.map(x => x.join('=')).join(', ') : '0 violations, all states, both themes'}`);
    console.log(`  errors: ${r.errors.length}  targets<44: ${Object.values(r.states).reduce((a, s) => a + s.smallTargets.length, 0)}  text<12px: ${Object.values(r.states).reduce((a, s) => a + Object.keys(s.smallText).length, 0)}`);
    console.log(`  reflow overflow: ${JSON.stringify(r.reflow)}  clipped: ${Object.values(r.spacing).flat().length}  systemDark: ${r.systemDark}`);
    console.log(`  focus without ring: ${r.focus.filter(f => f.endsWith('NONE')).length}  placeholders: ${r.page.placeholders.length}  vague links: ${r.page.vagueLinks.join(', ') || 0}`);
    const dax = r.layout['desktop-1440'].axe; console.log(`  desktop axe: ${dax.light.length + dax.dark.length ? 'FAIL ' + [...dax.light, ...dax.dark].map(v => v.id).join(', ') : '0 violations, both themes'}`);
    for (const [lab, l] of Object.entries(r.layout)) {
      const bad = l.distinctEdges > 1 || l.lopsided.length || l.overflow > 0;
      console.log(`  layout ${lab}: ${bad ? 'CHECK' : 'ok'}  content edges: ${l.distinctEdges}${l.distinctEdges > 1 ? ' (' + l.edges.filter(e => !e.bleed).map(e => `${e.block} ${e.left}-${e.right}`).join(', ') + ')' : ''}  lopsided: ${l.lopsided.length ? l.lopsided.join('; ') : 0}  overflow: ${l.overflow}`);
    }
    console.log(`  screenshots (look at every one): ${r.shots.length} in ${shotsDir}/`);
  }
  console.log(`\nfull report: ${outFile}`);
})();
