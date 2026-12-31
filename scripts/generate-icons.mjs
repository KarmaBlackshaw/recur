#!/usr/bin/env node
// Run: node scripts/generate-icons.mjs
// Requires: npm install --save-dev sharp

import sharp from 'sharp';
import { readFileSync, mkdirSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dir = dirname(fileURLToPath(import.meta.url));
const root = resolve(__dir, '..');
const svg = readFileSync(resolve(root, 'assets/recur.svg'), 'utf8');

const BG_COLOR = '#161618';
const MAX_STORE_ICON_BYTES = 1024 * 1024;
// Adaptive icons keep the glyph inside the 66 dp safe circle of the 108 dp canvas.
const SAFE_RADIUS = 33;

const bgPattern = /<rect\b[^>]*\bid="bg"[^>]*\/>/;
const glyphPattern = /<g\b[^>]*\bid="glyph"[^>]*>[\s\S]*?<\/g>/;
const paintPattern = /\b(fill|stroke)="(?!none")[^"]*"/g;

const glyph = svg.match(glyphPattern)?.[0];

if (!bgPattern.test(svg)) {
  throw new Error('assets/recur.svg has no rect#bg layer');
}

if (!glyph) {
  throw new Error('assets/recur.svg has no g#glyph layer');
}

const viewBoxWidth = Number(svg.match(/viewBox="[\d.-]+\s+[\d.-]+\s+([\d.]+)\s+[\d.]+"/)?.[1]);

if (!(viewBoxWidth > 0)) {
  throw new Error('assets/recur.svg has no usable viewBox');
}

const foregroundSvg = svg.replace(bgPattern, '');
const monochromeSvg = foregroundSvg.replace(glyph, glyph.replace(paintPattern, '$1="#FFFFFF"'));

const sources = { full: svg, foreground: foregroundSvg, monochrome: monochromeSvg };

const icons = [
  { out: 'assets/icon.png',                    size: 1024, layer: 'full' },
  { out: 'assets/splash-icon.png',             size: 1024, layer: 'full' },
  { out: 'assets/favicon.png',                 size: 48,   layer: 'full' },
  { out: 'assets/android-icon-background.png', size: 1024, layer: 'solid' },
  { out: 'assets/android-icon-foreground.png', size: 1024, layer: 'foreground' },
  { out: 'assets/android-icon-monochrome.png', size: 1024, layer: 'monochrome' },
  { out: 'store/google-play/icon-512.png',     size: 512,  layer: 'full', store: true },
];

const renderSvg = (source, size) =>
  sharp(Buffer.from(source), { density: Math.ceil((72 * size) / viewBoxWidth) })
    .resize(size, size)
    .ensureAlpha()
    .png();

const render = ({ layer, size }) => {
  if (layer === 'solid') {
    return sharp({ create: { width: size, height: size, channels: 4, background: BG_COLOR } }).png();
  }

  return renderSvg(sources[layer], size);
};

// Safe zone: read the glyph-only raster, never the full-bleed icon.
const assertGlyphInSafeZone = async () => {
  const { data, info } = await renderSvg(foregroundSvg, viewBoxWidth)
    .raw()
    .toBuffer({ resolveWithObject: true });
  const centre = viewBoxWidth / 2;
  let farthest = 0;

  for (let y = 0; y < info.height; y++) {
    for (let x = 0; x < info.width; x++) {
      if (data[(y * info.width + x) * info.channels + 3] > 0) {
        farthest = Math.max(farthest, Math.hypot(x + 0.5 - centre, y + 0.5 - centre));
      }
    }
  }

  if (farthest > SAFE_RADIUS) {
    throw new Error(
      `Glyph pixel ${farthest.toFixed(1)} px from centre, beyond the ${SAFE_RADIUS} px safe zone`,
    );
  }
};

const assertStoreIcon = async (buffer, out) => {
  const meta = await sharp(buffer).metadata();
  // stats() reads the source image and ignores pipeline ops, so index the alpha channel directly.
  const minAlpha = (await sharp(buffer).stats()).channels[3]?.min;

  if (meta.width !== 512 || meta.height !== 512 || meta.channels !== 4) {
    throw new Error(`${out} must be 512x512 with 4 channels, got ${meta.width}x${meta.height} with ${meta.channels}`);
  }

  if (minAlpha !== 255) {
    throw new Error(`${out} must be full-bleed (every alpha 255), min alpha is ${minAlpha}`);
  }

  if (buffer.length > MAX_STORE_ICON_BYTES) {
    throw new Error(`${out} is ${buffer.length} bytes, over the 1024 KB Play limit`);
  }
};

await assertGlyphInSafeZone();

const rendered = [];

for (const icon of icons) {
  const buffer = await render(icon).toBuffer();

  if (icon.store) {
    await assertStoreIcon(buffer, icon.out);
  }

  rendered.push({ ...icon, buffer });
}

mkdirSync(resolve(root, 'store/google-play'), { recursive: true });

for (const { out, size, buffer } of rendered) {
  await sharp(buffer).toFile(resolve(root, out));
  console.log(`✓ ${out} (${size}×${size})`);
}
