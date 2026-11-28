#!/usr/bin/env node
// Builds the printable / editable versions of the documentation:
//   docs/pdf/*.pdf     one PDF per guide, plus "Covenant Systems Complete Manual.pdf"
//   docs/word/*.docx   one Word document per guide (edit these in Word / Google Docs)
//
// The Markdown files in docs/ stay the source. After changing a guide, run:
//   node tools/build-docs.cjs
// Needs: pandoc, Playwright with Chromium, the `docx` npm package, Python 3 with pypdf.
'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const docx = require('docx');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const DOCS = path.join(ROOT, 'docs');
const OUT_PDF = path.join(DOCS, 'pdf');
const OUT_WORD = path.join(DOCS, 'word');
const BRAND = '1D4ED8', NAVY = '0F1F3D', INK = '1E293B', MUTED = '64748B', LINE = 'CBD5E1', SOFT = 'EFF6FF', HEAD_BG = 'DBEAFE', ZEBRA = 'F8FAFC', CODE_BG = 'F1F5F9';
const UPDATED = new Date().toLocaleString('en-US', { month: 'long', year: 'numeric' });

// ---------- the guides, in reading order ----------
const files = fs.readdirSync(DOCS).filter(f => /^\d\d-.*\.md$/.test(f)).sort();
const guides = ['README.md', ...files].map(file => {
  const md = fs.readFileSync(path.join(DOCS, file), 'utf8');
  const h1 = (md.match(/^#\s+(.+)$/m) || [, file])[1].trim();
  const num = file === 'README.md' ? '00' : file.slice(0, 2);
  const title = file === 'README.md' ? 'Start here' : h1.replace(/^\d+\s*[—-]\s*/, '');
  const kind = file === 'README.md' ? 'Overview' : Number(num) >= 30 ? 'Handbook' : 'Guide ' + Number(num);
  const name = `${num} ${title}`.replace(/[\\/:*?"<>|]/g, '');
  return { file, md, num, title, kind, name, ast: JSON.parse(execFileSync('pandoc', ['-f', 'gfm', '-t', 'json'], { input: md, maxBuffer: 64 << 20 }).toString()) };
});
const byFile = Object.fromEntries(guides.map(g => [g.file, g]));

// Split "NN-file.md#anchor" into the guide it points at (or null for an outside link).
function target(href) {
  if (/^[a-z]+:/i.test(href)) return null;
  const [f, a = ''] = href.split('#');
  if (!f) return { self: true, anchor: a };
  if (f.includes('/')) return { plain: true }; // a file elsewhere in the repository: shown as text
  const g = byFile[path.basename(f)];
  return g ? { guide: g, anchor: a } : null;
}

// ---------- text helpers over the pandoc AST ----------
const inlineText = xs => (xs || []).map(x => {
  switch (x.t) {
    case 'Str': return x.c; case 'Space': case 'SoftBreak': return ' '; case 'LineBreak': return ' ';
    case 'Code': return x.c[1]; case 'Link': case 'Span': return inlineText(x.t === 'Link' ? x.c[1] : x.c[1]);
    case 'Strong': case 'Emph': case 'Strikeout': case 'Underline': return inlineText(x.c);
    case 'Quoted': return '"' + inlineText(x.c[1]) + '"';
    default: return '';
  }
}).join('');
const blockText = bs => (bs || []).map(b => b.t === 'Plain' || b.t === 'Para' ? inlineText(b.c) : '').join(' ');

// ==========================================================================
// PDF (HTML printed by Chromium)
// ==========================================================================
const fontB64 = fs.readFileSync(path.join(ROOT, 'public/fonts/inter-latin-wght-normal.woff2')).toString('base64');
const logoSvg = fs.readFileSync(path.join(ROOT, 'public/icons/icon.svg'), 'utf8').replace(/<\?xml[^>]*>/, '');
const logoPng = fs.readFileSync(path.join(ROOT, 'public/icons/icon-192.png'));

const CSS = `
@font-face { font-family: Inter; src: url(data:font/woff2;base64,${fontB64}) format('woff2'); font-weight: 100 900; }
@page { size: Letter; margin: 0.75in 0.8in 0.8in; }
* { box-sizing: border-box; }
html { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
body { font-family: Inter, 'Noto Color Emoji', sans-serif; font-size: 10pt; line-height: 1.55; color: #${INK}; margin: 0; }
a { color: #${BRAND}; text-decoration: none; }
.masthead { display: flex; align-items: center; gap: 10px; padding-bottom: 12px; border-bottom: 3px solid #${BRAND}; margin-bottom: 26px; }
.masthead svg { width: 30px; height: 30px; }
.masthead .co { font-weight: 700; font-size: 13pt; color: #${NAVY}; letter-spacing: -0.01em; }
.masthead .kind { margin-left: auto; font-size: 8.5pt; font-weight: 600; text-transform: uppercase; letter-spacing: .09em; color: #${BRAND}; background: #${HEAD_BG}; padding: 3px 10px; border-radius: 99px; }
h1 { font-size: 26pt; line-height: 1.15; letter-spacing: -0.02em; color: #${NAVY}; margin: 0 0 10px; font-weight: 750; }
.lead { font-size: 11.5pt; color: #475569; margin: 0 0 8px; }
.updated { font-size: 8.5pt; color: #${MUTED}; margin-bottom: 22px; }
h2 { font-size: 15pt; color: #${NAVY}; margin: 26px 0 10px; padding-bottom: 5px; border-bottom: 1px solid #${LINE}; font-weight: 700; letter-spacing: -0.01em; break-after: avoid; }
h3 { font-size: 12pt; color: #${BRAND}; margin: 18px 0 6px; font-weight: 650; break-after: avoid; }
h4, h5 { font-size: 10.5pt; margin: 14px 0 4px; color: #${INK}; break-after: avoid; }
h2 + *, h3 + *, h4 + * { break-before: avoid; }
p { margin: 0 0 9px; orphans: 3; widows: 3; }
ul, ol { margin: 0 0 10px; padding-left: 22px; }
li { margin: 2px 0; }
li > p { margin: 0 0 4px; }
ul.task-list { list-style: none; padding-left: 2px; }
ul.task-list li { position: relative; padding-left: 22px; }
ul.task-list li input { position: absolute; left: 0; top: 2px; margin: 0; accent-color: #${BRAND}; }
hr { display: none; }
code { font-family: 'DejaVu Sans Mono', monospace; font-size: 8.6pt; background: #${CODE_BG}; padding: 1px 4px; border-radius: 3px; }
pre { background: #${CODE_BG}; border: 1px solid #e2e8f0; border-radius: 6px; padding: 10px 12px; font-size: 8.6pt; line-height: 1.45; white-space: pre-wrap; break-inside: avoid; }
pre code { background: none; padding: 0; }
blockquote { margin: 12px 0; padding: 10px 14px; background: #${SOFT}; border-left: 4px solid #${BRAND}; border-radius: 0 6px 6px 0; break-inside: avoid; }
blockquote p:last-child, blockquote ol:last-child, blockquote ul:last-child { margin-bottom: 0; }
table { width: 100%; border-collapse: separate; border-spacing: 0; margin: 8px 0 14px; font-size: 8.8pt; line-height: 1.45; border: 1px solid #${LINE}; border-radius: 6px; overflow: hidden; }
thead { display: table-header-group; }
th { background: #${HEAD_BG}; color: #${NAVY}; text-align: left; font-weight: 650; padding: 6px 8px; border-bottom: 1px solid #${LINE}; }
td { padding: 5px 8px; vertical-align: top; border-top: 1px solid #e2e8f0; }
tbody tr:first-child td { border-top: 0; }
tbody tr:nth-child(even) td { background: #${ZEBRA}; }
tr { break-inside: avoid; }
td code, th code { font-size: 8pt; }
.guide + .guide { break-before: page; }
/* Complete manual */
.cover { height: 9.2in; display: flex; flex-direction: column; justify-content: center; break-after: page; }
.cover svg { width: 72px; height: 72px; margin-bottom: 24px; }
.cover .t { font-size: 38pt; font-weight: 780; color: #${NAVY}; letter-spacing: -0.03em; line-height: 1.05; }
.cover .s { font-size: 14pt; color: #475569; margin-top: 12px; max-width: 5in; }
.cover .bar { width: 80px; height: 5px; background: #${BRAND}; border-radius: 3px; margin: 26px 0 14px; }
.cover .d { font-size: 10pt; color: #${MUTED}; }
.toc { break-after: page; }
.toc h1 { font-size: 22pt; margin-bottom: 18px; }
.toc .sec { font-size: 8.5pt; font-weight: 650; text-transform: uppercase; letter-spacing: .09em; color: #${BRAND}; margin: 12px 0 2px; }
.toc a { display: flex; gap: 10px; padding: 4px 0; border-bottom: 1px solid #e2e8f0; color: #${INK}; font-size: 10.5pt; }
.toc a b { color: #${BRAND}; width: 26px; font-weight: 650; }
`;

function guideHtml(g, mode) {
  // mode 'single': links to other guides point at their PDF files; 'manual': everything is in one file.
  let html = execFileSync('pandoc', ['-f', 'gfm', '-t', 'html5', '--wrap=none'], { input: g.md, maxBuffer: 64 << 20 }).toString();
  // Pull out the title and the first paragraph (shown as the lead under the title).
  html = html.replace(/<h1[^>]*>[\s\S]*?<\/h1>\s*/, '');
  let lead = '';
  html = html.replace(/^\s*<p>([\s\S]*?)<\/p>/, (_, p) => { lead = p; return ''; });
  const pre = mode === 'manual' ? `g${g.num}-` : '';
  const fix = h => h.replace(/<a href="([^"]+)">([\s\S]*?)<\/a>/g, (m, href, text) => target(href.replace(/&amp;/g, '&'))?.plain ? text : m).replace(/ id="([^"]+)"/g, (_, id) => ` id="${pre}${id}"`).replace(/href="([^"]+)"/g, (m, href) => {
    const t = target(href.replace(/&amp;/g, '&'));
    if (!t || t.plain) return m;
    if (t.self) return `href="#${pre}${t.anchor}"`;
    if (mode === 'manual') return `href="#${t.anchor ? `g${t.guide.num}-${t.anchor}` : `g${t.guide.num}`}"`;
    return `href="${encodeURI(t.guide.name)}.pdf${t.anchor ? '#' + t.anchor : ''}"`;
  }).replace(/<ul>(\s*<li><input type="checkbox")/g, '<ul class="task-list">$1');
  return `<section class="guide" id="g${g.num}">
    <div class="masthead">${logoSvg}<span class="co">Covenant Systems</span><span class="kind">${g.kind}</span></div>
    <h1>${g.title}</h1>${lead ? `<p class="lead">${fix(lead)}</p>` : ''}
    <div class="updated">Updated ${UPDATED}</div>
    ${fix(html)}
  </section>`;
}
const page = body => `<!doctype html><html><head><meta charset="utf-8"><style>${CSS}</style></head><body>${body}</body></html>`;
const footer = label => `<div style="width:100%;font-family:Inter,sans-serif;font-size:7.5pt;color:#94a3b8;padding:0 0.8in;display:flex;justify-content:space-between">
  <span>Covenant Systems · ${label.replace(/&/g, '&amp;')}</span><span>Page <span class="pageNumber"></span> of <span class="totalPages"></span></span></div>`;

async function buildPdfs() {
  fs.mkdirSync(OUT_PDF, { recursive: true });
  for (const f of fs.readdirSync(OUT_PDF)) if (f.endsWith('.pdf')) fs.unlinkSync(path.join(OUT_PDF, f));
  const browser = await chromium.launch();
  const tab = await browser.newPage();
  const print = async (html, file, label) => {
    const tmp = path.join(OUT_PDF, '.build.html');
    fs.writeFileSync(tmp, html);
    await tab.goto('file://' + tmp);
    await tab.evaluate(() => document.fonts.ready);
    await tab.pdf({ path: file, format: 'Letter', printBackground: true, preferCSSPageSize: true, displayHeaderFooter: true, headerTemplate: '<span></span>', footerTemplate: footer(label) });
    fs.unlinkSync(tmp);
  };
  for (const g of guides) await print(page(guideHtml(g, 'single')), path.join(OUT_PDF, g.name + '.pdf'), g.title);
  // The complete manual: cover, contents, every guide.
  const sections = [['Getting started', g => Number(g.num) < 10], ['Using Covenant Systems', g => Number(g.num) >= 10 && Number(g.num) < 30], ['Handbooks by job', g => Number(g.num) >= 30]];
  const toc = sections.map(([label, f]) => `<div class="sec">${label}</div>` + guides.filter(f).map(g => `<a href="#g${g.num}"><b>${g.num}</b><span>${g.title}</span></a>`).join('')).join('');
  await print(page(`<div class="cover">${logoSvg}<div class="t">Covenant Systems<br>Complete Manual</div><div class="s">Installation, every feature, and a handbook for each job in the company.</div><div class="bar"></div><div class="d">Updated ${UPDATED}</div></div>
    <div class="toc"><h1>Contents</h1>${toc}</div>${guides.map(g => guideHtml(g, 'manual')).join('')}`), path.join(OUT_PDF, 'Covenant Systems Complete Manual.pdf'), 'Complete Manual');
  await browser.close();
  // Chromium writes links to other files as absolute file:// URLs; make them relative "open that PDF" links.
  execFileSync('python3', ['-I', '-c', RELINK, OUT_PDF], { stdio: 'inherit' });
}
const RELINK = `
import sys, os, urllib.parse
from pypdf import PdfReader, PdfWriter
from pypdf.generic import NameObject, DictionaryObject, TextStringObject, ArrayObject, NumberObject
d = sys.argv[1]
for f in os.listdir(d):
    if not f.endswith('.pdf'): continue
    p = os.path.join(d, f); r = PdfReader(p); w = PdfWriter(clone_from=r); changed = False
    for pg in w.pages:
        for a in pg.get('/Annots', []) or []:
            a = a.get_object(); act = a.get('/A')
            if not act: continue
            act = act.get_object(); uri = act.get('/URI')
            if not uri or not str(uri).startswith('file://'): continue
            target = os.path.basename(urllib.parse.unquote(str(uri).split('#')[0][7:]))
            a[NameObject('/A')] = DictionaryObject({NameObject('/S'): NameObject('/GoToR'), NameObject('/F'): TextStringObject(target),
                NameObject('/D'): ArrayObject([NumberObject(0), NameObject('/Fit')]), NameObject('/NewWindow'): __import__('pypdf').generic.BooleanObject(True)})
            changed = True
    if changed:
        with open(p, 'wb') as fh: w.write(fh)
`;

// ==========================================================================
// Word (.docx) built from the pandoc AST
// ==========================================================================
const { Document, Packer, Paragraph, TextRun, HeadingLevel, Table, TableRow, TableCell, WidthType, ShadingType, BorderStyle,
  ExternalHyperlink, InternalHyperlink, Bookmark, AlignmentType, LevelFormat, Header, Footer, PageNumber, ImageRun, TabStopType, TableLayoutType } = docx;
const PAGE_W = 12240, MARGIN = 1300, TEXT_W = PAGE_W - 2 * MARGIN;
const FONT = 'Calibri', MONO = 'Consolas';

// Word bookmark names: start with a letter, letters/digits/underscore, at most 40 characters.
function bookmarkMap(g) {
  const map = {}, used = new Set();
  const walk = bs => (bs || []).forEach(b => {
    if (b.t === 'Header' && b.c[1][0]) {
      let n = ('h_' + b.c[1][0].replace(/[^A-Za-z0-9]/g, '_')).slice(0, 38), k = n, i = 2;
      while (used.has(k)) k = n.slice(0, 36) + '_' + i++;
      used.add(k); map[b.c[1][0]] = k;
    }
    if (b.t === 'BlockQuote' || b.t === 'Div') walk(b.t === 'Div' ? b.c[1] : b.c);
  });
  walk(g.ast.blocks);
  return map;
}
guides.forEach(g => { g.bookmarks = bookmarkMap(g); });

function runs(xs, g, fmt = {}) {
  const out = [];
  const text = (t, f = fmt) => out.push(new TextRun({ text: t, font: f.code ? MONO : FONT, bold: f.bold, italics: f.italics, strike: f.strike,
    size: f.code ? (f.size || 22) - 3 : f.size, color: f.color || (f.code ? '0F172A' : undefined), shading: f.code ? { type: ShadingType.CLEAR, fill: CODE_BG, color: 'auto' } : undefined,
    underline: f.link ? {} : undefined }));
  for (const x of xs || []) {
    switch (x.t) {
      case 'Str': text(x.c); break;
      case 'Space': case 'SoftBreak': text(' '); break;
      case 'LineBreak': out.push(new TextRun({ break: 1 })); break;
      case 'Strong': out.push(...runs(x.c, g, { ...fmt, bold: true })); break;
      case 'Emph': out.push(...runs(x.c, g, { ...fmt, italics: true })); break;
      case 'Strikeout': out.push(...runs(x.c, g, { ...fmt, strike: true })); break;
      case 'Underline': case 'Span': case 'SmallCaps': out.push(...runs(x.t === 'Span' ? x.c[1] : x.c, g, fmt)); break;
      case 'Quoted': text('“'); out.push(...runs(x.c[1], g, fmt)); text('”'); break;
      case 'Code': text(x.c[1], { ...fmt, code: true }); break;
      case 'Link': {
        const href = x.c[2][0], t = target(href);
        const children = runs(x.c[1], g, { ...fmt, color: BRAND, link: true });
        if (t && t.plain) out.push(...children);
        else if (t && t.self) { const b = g.bookmarks[t.anchor]; out.push(b ? new InternalHyperlink({ anchor: b, children }) : children[0]); }
        else if (t) { const b = t.anchor && t.guide.bookmarks[t.anchor]; out.push(new ExternalHyperlink({ link: encodeURI(t.guide.name) + '.docx' + (b ? '#' + b : ''), children })); }
        else out.push(new ExternalHyperlink({ link: href, children }));
        break;
      }
      case 'RawInline': if (/^<br/i.test(x.c[1])) out.push(new TextRun({ break: 1 })); break;
      default: break;
    }
  }
  return out;
}

let listInstance = 0;
function blocks(bs, g, ctx = {}) {
  const out = [];
  for (const b of bs || []) {
    switch (b.t) {
      case 'Header': {
        const [lvl, [id], xs] = b.c;
        const level = [, HeadingLevel.HEADING_1, HeadingLevel.HEADING_2, HeadingLevel.HEADING_3, HeadingLevel.HEADING_4, HeadingLevel.HEADING_5][Math.min(lvl, 5)];
        const kids = runs(xs, g);
        out.push(new Paragraph({ heading: level, children: g.bookmarks[id] ? [new Bookmark({ id: g.bookmarks[id], children: kids })] : kids }));
        break;
      }
      case 'Para': case 'Plain':
        out.push(new Paragraph({ children: runs(b.c, g, ctx.fmt), ...(ctx.para || {}), ...(ctx.list ? { numbering: ctx.list, spacing: { after: b.t === 'Plain' ? 40 : 80 } } : {}) }));
        if (ctx.list) ctx = { ...ctx, list: null, para: { ...(ctx.para || {}), indent: { left: ctx.indent } } };
        break;
      case 'BulletList': case 'OrderedList': {
        const ordered = b.t === 'OrderedList', items = ordered ? b.c[1] : b.c;
        const depth = ctx.depth || 0, instance = ++listInstance;
        const task = !ordered && items.every(it => /^[☐☒]$/.test(it[0]?.c?.[0]?.c || ''));
        for (const it of items) {
          const ref = task ? 'tasks' : ordered ? 'numbers' : 'bullets';
          out.push(...blocks(it, g, { depth: depth + 1, list: { reference: ref, level: depth, ...(ordered ? { instance } : {}) }, indent: 360 * (depth + 1) + 360, fmt: ctx.fmt, para: ctx.quote ? { ...ctx.para, indent: undefined } : ctx.para, quote: ctx.quote }));
        }
        break;
      }
      case 'BlockQuote':
        out.push(...blocks(b.c, g, { ...ctx, quote: true, para: { shading: { type: ShadingType.CLEAR, fill: SOFT, color: 'auto' }, border: { left: { style: BorderStyle.SINGLE, size: 24, color: BRAND, space: 8 } }, indent: { left: 200, right: 200 }, spacing: { before: 60, after: 60 } } }));
        break;
      case 'CodeBlock': {
        const lines = b.c[1].split('\n');
        lines.forEach((ln, i) => out.push(new Paragraph({ shading: { type: ShadingType.CLEAR, fill: CODE_BG, color: 'auto' }, spacing: { before: i ? 0 : 80, after: i === lines.length - 1 ? 160 : 0, line: 260 },
          indent: { left: 120, right: 120 }, children: [new TextRun({ text: ln || ' ', font: MONO, size: 17 })] })));
        break;
      }
      case 'Table': out.push(table(b, g), new Paragraph({ spacing: { after: 60 }, children: [] })); break;
      case 'Div': out.push(...blocks(b.c[1], g, ctx)); break;
      case 'HorizontalRule': break;
      default: break;
    }
  }
  return out;
}

function table(b, g) {
  const head = b.c[3][1], body = b.c[4].flatMap(x => x[3]);
  const rows = [...head.map(r => ({ r, head: true })), ...body.map(r => ({ r, head: false }))];
  const cols = b.c[2].length;
  // Column widths from how much text each column holds (long text columns get more room).
  const weight = Array.from({ length: cols }, (_, i) => {
    const lens = rows.map(({ r }) => blockText(r[1][i]?.[4]).length);
    const max = Math.max(...lens), avg = lens.reduce((s, n) => s + n, 0) / lens.length;
    return Math.max(6, Math.min(70, avg * 0.6 + max * 0.4));
  });
  const total = weight.reduce((s, n) => s + n, 0);
  // Never narrower than the longest single word in the column (so "Accounting" doesn't break mid-word).
  const minW = Array.from({ length: cols }, (_, i) => Math.min(TEXT_W / cols * 1.6, 260 + 100 * Math.max(...rows.map(({ r }) => Math.max(0, ...blockText(r[1][i]?.[4]).split(/\s+/).map(w => [...w].length))))));
  let widths = weight.map((w, i) => Math.max(minW[i], Math.round(TEXT_W * w / total)));
  const scale = TEXT_W / widths.reduce((s, n) => s + n, 0);
  widths = widths.map(w => Math.floor(w * scale));
  widths[widths.length - 1] += TEXT_W - widths.reduce((s, n) => s + n, 0);
  const small = cols > 4 ? 17 : 19;
  const border = { style: BorderStyle.SINGLE, size: 4, color: LINE };
  return new Table({
    width: { size: TEXT_W, type: WidthType.DXA }, columnWidths: widths, layout: TableLayoutType.FIXED,
    borders: { top: border, bottom: border, left: border, right: border, insideHorizontal: { ...border, color: 'E2E8F0' }, insideVertical: { ...border, color: 'E2E8F0' } },
    rows: rows.map(({ r, head }, ri) => new TableRow({
      tableHeader: head, cantSplit: true,
      children: r[1].map((cell, ci) => new TableCell({
        width: { size: widths[ci], type: WidthType.DXA },
        shading: head ? { type: ShadingType.CLEAR, fill: HEAD_BG, color: 'auto' } : ri % 2 === 0 ? { type: ShadingType.CLEAR, fill: ZEBRA, color: 'auto' } : undefined,
        margins: { top: 60, bottom: 60, left: 100, right: 100 },
        children: (() => { const ps = blocks(cell[4], g, { para: { spacing: { after: 40, line: 252 } }, fmt: { size: small, bold: head || undefined, color: head ? NAVY : undefined } }); return ps.length ? ps : [new Paragraph({ children: [] })]; })(),
      })),
    })),
  });
}

function wordDoc(g) {
  listInstance = 0;
  const all = g.ast.blocks.slice();
  // Title and lead paragraph become the opening title block.
  const h1i = all.findIndex(b => b.t === 'Header' && b.c[0] === 1);
  const titleBlock = h1i >= 0 ? all.splice(h1i, 1)[0] : null;
  const leadBlock = all[h1i >= 0 ? h1i : 0]?.t === 'Para' ? all.splice(h1i >= 0 ? h1i : 0, 1)[0] : null;
  const opening = [
    new Paragraph({ spacing: { after: 200, line: 420, lineRule: 'atLeast' }, border: { bottom: { style: BorderStyle.SINGLE, size: 18, color: BRAND, space: 8 } }, tabStops: [{ type: TabStopType.RIGHT, position: TEXT_W }],
      children: [new ImageRun({ type: 'png', data: logoPng, transformation: { width: 26, height: 26 } }), new TextRun({ text: '  Covenant Systems', font: FONT, bold: true, size: 26, color: NAVY }),
        new TextRun({ text: '\t' + g.kind.toUpperCase(), font: FONT, bold: true, size: 16, color: BRAND, characterSpacing: 30 })] }),
    new Paragraph({ style: 'Title', spacing: { before: 280, after: 120 }, children: [new TextRun({ text: g.title })] }),
    ...(leadBlock ? [new Paragraph({ style: 'Lead', children: runs(leadBlock.c, g, { size: 24, color: '475569' }) })] : []),
    new Paragraph({ spacing: { after: 240 }, children: [new TextRun({ text: 'Updated ' + UPDATED, font: FONT, size: 17, color: MUTED })] }),
  ];
  void titleBlock;
  const bullet = (lvl, ch) => ({ level: lvl, format: LevelFormat.BULLET, text: ch, alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 360 * (lvl + 1) + 360, hanging: 300 } }, run: { color: BRAND } } });
  return new Document({
    creator: 'Covenant Systems', title: `Covenant Systems — ${g.title}`, description: g.kind,
    styles: {
      default: { document: { run: { font: FONT, size: 22, color: INK }, paragraph: { spacing: { after: 120, line: 288 } } } },
      paragraphStyles: [
        { id: 'Title', name: 'Title', basedOn: 'Normal', run: { font: FONT, size: 52, bold: true, color: NAVY }, paragraph: { spacing: { before: 120, after: 120 }, keepNext: true } },
        { id: 'Lead', name: 'Lead', basedOn: 'Normal', run: { font: FONT, size: 24, color: '475569' }, paragraph: { spacing: { after: 120 } } },
        { id: 'Heading1', name: 'Heading 1', basedOn: 'Normal', next: 'Normal', quickFormat: true, run: { font: FONT, size: 36, bold: true, color: NAVY }, paragraph: { spacing: { before: 360, after: 160 }, keepNext: true, keepLines: true, outlineLevel: 0 } },
        { id: 'Heading2', name: 'Heading 2', basedOn: 'Normal', next: 'Normal', quickFormat: true, run: { font: FONT, size: 30, bold: true, color: NAVY }, paragraph: { spacing: { before: 400, after: 140 }, keepNext: true, keepLines: true, outlineLevel: 1, border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: LINE, space: 4 } } } },
        { id: 'Heading3', name: 'Heading 3', basedOn: 'Normal', next: 'Normal', quickFormat: true, run: { font: FONT, size: 25, bold: true, color: BRAND }, paragraph: { spacing: { before: 260, after: 100 }, keepNext: true, keepLines: true, outlineLevel: 2 } },
        { id: 'Heading4', name: 'Heading 4', basedOn: 'Normal', next: 'Normal', quickFormat: true, run: { font: FONT, size: 22, bold: true, color: INK }, paragraph: { spacing: { before: 200, after: 80 }, keepNext: true, keepLines: true, outlineLevel: 3 } },
        { id: 'Heading5', name: 'Heading 5', basedOn: 'Normal', next: 'Normal', quickFormat: true, run: { font: FONT, size: 22, bold: true, italics: true, color: INK }, paragraph: { spacing: { before: 160, after: 60 }, keepNext: true, outlineLevel: 4 } },
      ],
    },
    numbering: { config: [
      { reference: 'bullets', levels: [bullet(0, '•'), bullet(1, '◦'), bullet(2, '▪'), bullet(3, '•')] },
      { reference: 'tasks', levels: [0, 1, 2, 3].map(l => ({ level: l, format: LevelFormat.NONE, text: '', alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 360 * (l + 1), hanging: 0 } } } })) },
      { reference: 'numbers', levels: [0, 1, 2, 3].map(l => ({ level: l, format: [LevelFormat.DECIMAL, LevelFormat.LOWER_LETTER, LevelFormat.LOWER_ROMAN, LevelFormat.DECIMAL][l], text: `%${l + 1}.`, alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 360 * (l + 1) + 360, hanging: 360 } }, run: { bold: l === 0, color: l === 0 ? BRAND : undefined } } })) },
    ] },
    sections: [{
      properties: { page: { size: { width: PAGE_W, height: 15840 }, margin: { top: 1200, bottom: 1200, left: MARGIN, right: MARGIN, header: 560, footer: 560 } } },
      headers: { default: new Header({ children: [new Paragraph({ alignment: AlignmentType.RIGHT, children: [new TextRun({ text: `Covenant Systems · ${g.title}`, font: FONT, size: 16, color: '94A3B8' })] })] }) },
      footers: { default: new Footer({ children: [new Paragraph({ alignment: AlignmentType.RIGHT, children: ['Page ', PageNumber.CURRENT, ' of ', PageNumber.TOTAL_PAGES].map(c => new TextRun({ font: FONT, size: 16, color: '94A3B8', children: [c] })) })] }) },
      children: [...opening, ...blocks(all, g)],
    }],
  });
}

async function buildWord() {
  fs.mkdirSync(OUT_WORD, { recursive: true });
  for (const f of fs.readdirSync(OUT_WORD)) if (f.endsWith('.docx')) fs.unlinkSync(path.join(OUT_WORD, f));
  const JSZip = require(require.resolve('jszip', { paths: [path.dirname(require.resolve('docx'))] }));
  for (const g of guides) {
    // docx gives every bookmark the same numeric id; Word wants them unique, so number them in order.
    const zip = await JSZip.loadAsync(await Packer.toBuffer(wordDoc(g)), { createFolders: false });
    let n = 0, m = 0;
    const xml = (await zip.file('word/document.xml').async('string'))
      .replace(/<w:bookmarkStart([^>]*?) w:id="\d+"/g, (_, a) => `<w:bookmarkStart${a} w:id="${++n}"`)
      .replace(/<w:bookmarkEnd([^>]*?) w:id="\d+"/g, (_, a) => `<w:bookmarkEnd${a} w:id="${++m}"`);
    zip.file('word/document.xml', xml);
    // Drop bare folder entries (only the entries, not their files): some cloud viewers refuse files that have them.
    for (const k of Object.keys(zip.files)) if (zip.files[k].dir) delete zip.files[k];
    fs.writeFileSync(path.join(OUT_WORD, g.name + '.docx'), await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }));
  }
}

(async () => {
  const only = process.argv[2];
  if (only !== 'pdf') await buildWord();
  if (only !== 'word') await buildPdfs();
  console.log(`Built ${guides.length} guides → docs/word and docs/pdf (plus the complete manual).`);
})().catch(e => { console.error(e); process.exit(1); });
