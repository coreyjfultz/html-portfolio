#!/usr/bin/env node
// Draws the app icons and launch screens for Android and iPhone from the Covenant Systems shield.
// Run after changing the logo:  node tools/make-icons.cjs   (needs Playwright with Chromium)
'use strict';
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const BG = '#0f1b2d';
// The shield and check mark, drawn in a 512 x 512 box (same artwork as public/icons/icon.svg).
const SHIELD = `<path d="M256 84 400 138v108c0 92-60 160-144 186-84-26-144-94-144-186V138z" fill="#1d4ed8"/>
  <path d="M256 84 400 138v108c0 92-60 160-144 186z" fill="#2563eb"/>
  <path d="m196 258 44 44 84-92" fill="none" stroke="#fff" stroke-width="34" stroke-linecap="round" stroke-linejoin="round"/>`;

// kind: 'square' (full bleed, iOS masks it), 'rounded' (Android legacy), 'round' (circle),
// 'foreground' (Android adaptive: transparent, shield inside the 66/108 safe zone), 'splash'
function svg(kind, w, h = w) {
  if (kind === 'foreground') {
    // Shield spans ~y 84..432 (348) of 512; fit it in 56% of the canvas so it stays inside the mask.
    const s = (w * 0.56) / 348, tx = w / 2 - 256 * s, ty = h / 2 - 258 * s;
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><g transform="translate(${tx} ${ty}) scale(${s})">${SHIELD}</g></svg>`;
  }
  if (kind === 'splash') {
    const size = Math.min(w, h) * 0.28, s = size / 512, tx = w / 2 - 256 * s, ty = h / 2 - 256 * s;
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="100%" height="100%" fill="${BG}"/><g transform="translate(${tx} ${ty}) scale(${s})">${SHIELD}</g></svg>`;
  }
  const s = w / 512;
  const bg = kind === 'round' ? `<circle cx="256" cy="256" r="256" fill="${BG}"/>` : kind === 'rounded' ? `<rect width="512" height="512" rx="112" fill="${BG}"/>` : `<rect width="512" height="512" fill="${BG}"/>`;
  const inner = kind === 'round' ? `<g transform="translate(38 38) scale(0.85)">${SHIELD}</g>` : SHIELD;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><g transform="scale(${s})">${bg}${inner}</g></svg>`;
}

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const draw = async (kind, file, w, h = w, transparent = kind === 'foreground' || kind === 'round' || kind === 'rounded') => {
    await page.setViewportSize({ width: w, height: h });
    await page.setContent(`<html><body style="margin:0;background:transparent">${svg(kind, w, h)}</body></html>`);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    await page.screenshot({ path: file, omitBackground: transparent, clip: { x: 0, y: 0, width: w, height: h } });
  };

  // ---- Android
  const res = path.join(ROOT, 'android/app/src/main/res');
  for (const [d, n] of Object.entries({ mdpi: 48, hdpi: 72, xhdpi: 96, xxhdpi: 144, xxxhdpi: 192 })) {
    await draw('rounded', `${res}/mipmap-${d}/ic_launcher.png`, n);
    await draw('round', `${res}/mipmap-${d}/ic_launcher_round.png`, n);
    await draw('foreground', `${res}/mipmap-${d}/ic_launcher_foreground.png`, Math.round(n * 2.25));
  }
  fs.writeFileSync(`${res}/values/ic_launcher_background.xml`, `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">${BG.toUpperCase()}</color>\n</resources>\n`);
  for (const dir of fs.readdirSync(res).filter(d => d.startsWith('drawable'))) {
    const f = `${res}/${dir}/splash.png`;
    if (!fs.existsSync(f)) continue;
    const b = fs.readFileSync(f);
    await draw('splash', f, b.readUInt32BE(16), b.readUInt32BE(20), false);
  }

  // ---- iPhone / iPad
  const xc = path.join(ROOT, 'ios/App/App/Assets.xcassets');
  await draw('square', `${xc}/AppIcon.appiconset/AppIcon-512@2x.png`, 1024, 1024, false);
  for (const f of ['splash-2732x2732.png', 'splash-2732x2732-1.png', 'splash-2732x2732-2.png']) await draw('splash', `${xc}/Splash.imageset/${f}`, 2732, 2732, false);

  await browser.close();
  console.log('Icons and launch screens drawn.');
})().catch(e => { console.error(e); process.exit(1); });
