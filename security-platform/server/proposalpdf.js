// The signed proposal / agreement as a PDF: the document the customer agreed to, their
// signature, and an electronic-signature record (who, when, how, from where, fingerprint).
// Made once at signing and kept, so the copy everyone has is the same file.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { DATA_DIR, getSettings } from './db.js';
import { imagePath } from './media.js';
import { BILLING_FREQ } from '../public/js/schema.js';

const W = 612, H = 792, M = 54; // US Letter, 0.75" margins
const INK = rgb(0.09, 0.11, 0.16), MUTED = rgb(0.42, 0.45, 0.5), LINE = rgb(0.85, 0.87, 0.9), ACCENT = rgb(0.15, 0.39, 0.92);
const DIR = 'documents';

const money = n => `$${(Number(n) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const when = t => t ? new Date(t).toLocaleString('en-US', { dateStyle: 'long', timeStyle: 'short' }) : '';
const day = t => t ? new Date(`${String(t).slice(0, 10)}T12:00:00`).toLocaleDateString('en-US', { dateStyle: 'long' }) : '';

/** Build the PDF. `doc` is documentContent(); `p` the proposal row (signed). */
export async function buildProposalPdf(db, doc, p) {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`${doc.kind[0].toUpperCase()}${doc.kind.slice(1)} P-${doc.number}: ${doc.title}`);
  pdf.setAuthor(doc.company.name || '');
  pdf.setSubject(p.status === 'signed' ? `Signed by ${p.signed_by} on ${when(p.signed_at)}` : 'Unsigned copy');
  pdf.setCreator('Covenant Systems');
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);

  // Standard PDF fonts only cover Western European characters: swap or drop anything else.
  const okCache = new Map();
  const clean = s => [...String(s ?? '').replace(/\r/g, '').replace(/\t/g, '    ').replace(/[‐-–]/g, '-').replace(/[→]/g, '->')].map(ch => {
    if (ch === '\n') return ch;
    if (!okCache.has(ch)) { try { font.widthOfTextAtSize(ch, 10); okCache.set(ch, true); } catch { okCache.set(ch, false); } }
    return okCache.get(ch) ? ch : '';
  }).join('');

  let page, y;
  const pages = [];
  const newPage = () => { page = pdf.addPage([W, H]); pages.push(page); y = H - M; };
  const need = h => { if (y - h < M + 24) newPage(); };
  const text = (s, x, yy, { size = 10, f = font, color = INK } = {}) => page.drawText(clean(s), { x, y: yy, size, font: f, color });
  const width = (s, size = 10, f = font) => f.widthOfTextAtSize(clean(s), size);
  const wrap = (s, maxW, size = 10, f = font) => {
    const out = [];
    for (const para of clean(s).split('\n')) {
      if (!para.trim()) { out.push(''); continue; }
      let line = '';
      for (const word of para.split(/ +/)) {
        const tryLine = line ? `${line} ${word}` : word;
        if (f.widthOfTextAtSize(tryLine, size) <= maxW) { line = tryLine; continue; }
        if (line) out.push(line);
        // A single word longer than the line: break it.
        let w = word;
        while (f.widthOfTextAtSize(w, size) > maxW) {
          let n = w.length; while (n > 1 && f.widthOfTextAtSize(w.slice(0, n), size) > maxW) n--;
          out.push(w.slice(0, n)); w = w.slice(n);
        }
        line = w;
      }
      out.push(line);
    }
    return out;
  };
  const para = (s, { size = 10, f = font, color = INK, x = M, maxW = W - 2 * M, gap = 1.45 } = {}) => {
    for (const line of wrap(s, maxW, size, f)) { need(size * gap); text(line, x, y - size, { size, f, color }); y -= size * gap; }
  };
  const heading = s => { need(34); y -= 10; text(s, M, y - 12, { size: 12, f: bold }); y -= 18; page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 0.6, color: LINE }); y -= 8; };
  const embedImage = async file => {
    try {
      const buf = fs.readFileSync(file);
      if (buf[0] === 0x89 && buf[1] === 0x50) return await pdf.embedPng(buf);
      if (buf[0] === 0xff && buf[1] === 0xd8) return await pdf.embedJpg(buf);
    } catch { /* missing or unsupported */ }
    return null;
  };

  // ---- header
  newPage();
  const s = getSettings(db);
  let logo = null;
  if (s.logo_key) { try { logo = await embedImage(imagePath('branding', s.logo_key)); } catch { logo = null; } }
  let hx = M;
  if (logo) { const sc = Math.min(48 / logo.height, 140 / logo.width); page.drawImage(logo, { x: M, y: y - logo.height * sc, width: logo.width * sc, height: logo.height * sc }); hx = M + logo.width * sc + 12; }
  text(doc.company.name || '', hx, y - 14, { size: 14, f: bold });
  const coLines = [doc.company.office, doc.company.address, [doc.company.phone, doc.company.email].filter(Boolean).join('  ·  '), doc.company.license ? `License ${doc.company.license}` : ''].filter(Boolean);
  coLines.forEach((l, i) => text(String(l).replace(/\n/g, ', '), hx, y - 28 - i * 12, { size: 8.5, color: MUTED }));
  const kind = doc.kind.toUpperCase();
  text(kind, W - M - width(kind, 11, bold), y - 14, { size: 11, f: bold, color: ACCENT });
  const num = `P-${doc.number}`;
  text(num, W - M - width(num, 9), y - 28, { size: 9, color: MUTED });
  const dt = p.signed_at ? `Signed ${day(p.signed_at)}` : doc.valid_until ? `Valid until ${day(doc.valid_until)}` : '';
  if (dt) text(dt, W - M - width(dt, 9), y - 40, { size: 9, color: MUTED });
  y -= Math.max(62, 28 + coLines.length * 12 + 8);
  page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 1, color: ACCENT });
  y -= 22;
  para(doc.title, { size: 16, f: bold, gap: 1.3 });
  y -= 6;

  // ---- parties
  const c = doc.customer || {};
  const custLines = [c.name, c.contact_name && c.contact_name !== c.name ? `Attn: ${c.contact_name}` : '', c.billing_address, [c.city, c.state, c.zip].filter(Boolean).join(', ').replace(/, (\d)/, ' $1'), c.phone, c.email].filter(Boolean);
  const siteLines = doc.site ? [doc.site.name, doc.site.address, [doc.site.city, doc.site.state, doc.site.zip].filter(Boolean).join(', ')].filter(Boolean) : [];
  const colH = 14 + Math.max(custLines.length, siteLines.length, 1) * 12;
  need(colH + 10);
  text('CUSTOMER', M, y - 9, { size: 8, f: bold, color: MUTED });
  custLines.forEach((l, i) => text(l, M, y - 23 - i * 12, { size: 9.5, f: i ? font : bold }));
  if (siteLines.length) {
    text('SERVICE LOCATION', W / 2, y - 9, { size: 8, f: bold, color: MUTED });
    siteLines.forEach((l, i) => text(l, W / 2, y - 23 - i * 12, { size: 9.5, f: i ? font : bold }));
  }
  y -= colH + 10;

  if (doc.intro) { heading('Scope of work'); para(doc.intro); }

  // ---- items
  if (doc.items?.length) {
    heading('Equipment & labor');
    const cols = [M, W - M - 190, W - M - 120, W - M];
    const head = () => { need(18); text('Description', cols[0], y - 9, { size: 8, f: bold, color: MUTED }); text('Qty', cols[1], y - 9, { size: 8, f: bold, color: MUTED }); text('Unit price', cols[2], y - 9, { size: 8, f: bold, color: MUTED }); const a = 'Amount'; text(a, cols[3] - width(a, 8, bold), y - 9, { size: 8, f: bold, color: MUTED }); y -= 16; };
    head();
    for (const it of doc.items) {
      const lines = wrap(it.description, cols[1] - cols[0] - 12, 9.5);
      const h = lines.length * 13 + 4;
      if (y - h < M + 24) { newPage(); head(); }
      lines.forEach((l, i) => text(l, cols[0], y - 10 - i * 13, { size: 9.5 }));
      text(String(it.qty), cols[1], y - 10, { size: 9.5 });
      text(money(it.unit_price), cols[2], y - 10, { size: 9.5 });
      const amt = money((it.qty || 0) * (it.unit_price || 0));
      text(amt, cols[3] - width(amt, 9.5), y - 10, { size: 9.5 });
      y -= h;
      page.drawLine({ start: { x: M, y: y + 1 }, end: { x: W - M, y: y + 1 }, thickness: 0.4, color: LINE });
    }
    const total = (label, val, b = false) => { need(15); text(label, cols[2] - 40, y - 11, { size: 9.5, f: b ? bold : font }); text(val, cols[3] - width(val, 9.5, b ? bold : font), y - 11, { size: 9.5, f: b ? bold : font }); y -= 15; };
    y -= 4;
    total('Subtotal', money(doc.subtotal));
    if (doc.tax) total(`Tax (${doc.tax_rate}%)`, money(doc.tax));
    total('One-time total', money(doc.total), true);
    if (doc.deposit) total(`Deposit due at signing (${doc.deposit_percent}%)`, money(doc.deposit));
  }

  // ---- recurring
  if (doc.monthly_amount > 0) {
    heading('Recurring service');
    const freq = BILLING_FREQ[doc.billing_frequency || 'monthly'];
    const per = freq && doc.billing_frequency && doc.billing_frequency !== 'monthly'
      ? `${money(doc.monthly_amount)} per month, billed ${freq.label.toLowerCase()} (${money(doc.monthly_amount * (freq.months || 1))} each time)`
      : `${money(doc.monthly_amount)} per month`;
    para(`${doc.monthly_description || 'Monthly service'}: ${per}${doc.term_months ? `, for an initial term of ${doc.term_months} months` : ''}.`);
  }

  // ---- terms
  if (doc.terms) { heading('Terms & conditions'); para(doc.terms, { size: 8.5, gap: 1.4 }); }

  // ---- signature
  need(p.status === 'signed' ? 290 : 110); // keep the heading with the signature block
  heading(p.status === 'signed' ? 'Acceptance' : 'Acceptance (not yet signed)');
  if (p.status === 'signed') {
    need(110);
    let sig = null;
    if (p.signature_key) { try { sig = await embedImage(imagePath('signatures', p.signature_key)); } catch { sig = null; } }
    if (sig) { const sc = Math.min(60 / sig.height, 220 / sig.width); page.drawImage(sig, { x: M, y: y - 62, width: sig.width * sc, height: sig.height * sc }); }
    page.drawLine({ start: { x: M, y: y - 66 }, end: { x: M + 240, y: y - 66 }, thickness: 0.8, color: INK });
    text(`${p.signed_by}${p.signed_title ? `, ${p.signed_title}` : ''}`, M, y - 80, { size: 10, f: bold });
    text(`for ${c.name || ''}`, M, y - 93, { size: 9, color: MUTED });
    text(`Signed ${when(p.signed_at)}`, M, y - 106, { size: 9, color: MUTED });
    const rx = W / 2 + 20;
    text(doc.company.name || '', rx, y - 80, { size: 10, f: bold });
    if (doc.prepared_by) text(`Prepared by ${doc.prepared_by}`, rx, y - 93, { size: 9, color: MUTED });
    y -= 124;

    // Electronic signature record
    need(120);
    page.drawRectangle({ x: M, y: y - 104, width: W - 2 * M, height: 104, color: rgb(0.96, 0.97, 0.98), borderColor: LINE, borderWidth: 0.6 });
    text('ELECTRONIC SIGNATURE RECORD', M + 12, y - 16, { size: 8, f: bold, color: MUTED });
    const how = p.signed_method === 'in person' ? `In person${p.signed_in_person_with ? `, presented by ${p.signed_in_person_with}` : ''}` : 'Through a private signing link';
    const rec = [
      ['Signer', `${p.signed_by}${p.signed_email ? ` <${p.signed_email}>` : ''}`],
      ['Signed', when(p.signed_at)],
      ['How', how],
      ['IP address', p.signed_ip || '-'],
      ['Device', String(p.signed_agent || '-').slice(0, 95)],
      ['Fingerprint', `SHA-256 ${p.doc_hash || ''}`],
    ];
    rec.forEach(([k, v], i) => { text(k, M + 12, y - 32 - i * 12, { size: 8, f: bold }); text(v, M + 82, y - 32 - i * 12, { size: i === 5 ? 6.8 : 8 }); });
    y -= 112;
    para('The signer agreed to sign electronically. The fingerprint identifies the exact document content that was signed; any later change to it would produce a different fingerprint.', { size: 7.5, color: MUTED });
  } else {
    need(60);
    page.drawLine({ start: { x: M, y: y - 40 }, end: { x: M + 240, y: y - 40 }, thickness: 0.8, color: INK });
    text('Signature', M, y - 52, { size: 8, color: MUTED });
    page.drawLine({ start: { x: W / 2 + 20, y: y - 40 }, end: { x: W - M, y: y - 40 }, thickness: 0.8, color: INK });
    text('Date', W / 2 + 20, y - 52, { size: 8, color: MUTED });
    y -= 64;
  }

  // ---- page footers
  pages.forEach((pg, i) => {
    const f = `${doc.company.name || ''}  ·  ${doc.kind} P-${doc.number}  ·  Page ${i + 1} of ${pages.length}`;
    pg.drawText(clean(f), { x: (W - font.widthOfTextAtSize(clean(f), 7.5)) / 2, y: 28, size: 7.5, font, color: MUTED });
  });
  return Buffer.from(await pdf.save());
}

/** Save the signed PDF (made once at signing) and return its storage key. */
export function saveDocument(buf) {
  const dir = path.join(DATA_DIR, DIR);
  fs.mkdirSync(dir, { recursive: true });
  const key = `${crypto.randomBytes(14).toString('hex')}.pdf`;
  fs.writeFileSync(path.join(dir, key), buf, { mode: 0o600 });
  return key;
}
export function readDocument(key) {
  if (!key) return null;
  const p = path.join(DATA_DIR, DIR, path.basename(key));
  return fs.existsSync(p) ? fs.readFileSync(p) : null;
}
export const pdfFileName = (doc, p) => `${doc.kind.replace(/\s+/g, '-')}-P${doc.number}${p.status === 'signed' ? '-signed' : ''}.pdf`.replace(/[^A-Za-z0-9._-]/g, '');

export function sendPdf(res, buf, filename, { download = false } = {}) {
  res.writeHead(200, { 'Content-Type': 'application/pdf', 'Content-Length': buf.length, 'Cache-Control': 'private, no-store',
    'Content-Disposition': `${download ? 'attachment' : 'inline'}; filename="${filename}"`, 'X-Content-Type-Options': 'nosniff' });
  res.end(buf);
}
