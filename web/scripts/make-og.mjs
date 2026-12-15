// Generates a 1200x630 OG image. Run with `node scripts/make-og.mjs`.
import sharp from 'sharp';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const out = join(__dirname, '..', 'public', 'og.png');

const svg = `
<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#2438e8"/>
      <stop offset="1" stop-color="#15226c"/>
    </linearGradient>
  </defs>
  <rect width="1200" height="630" fill="url(#bg)"/>
  <circle cx="1080" cy="100" r="180" fill="#ffd028" opacity="0.85"/>
  <circle cx="980"  cy="220" r="50" fill="#ff4d78" opacity="0.92"/>

  <g transform="translate(84 196)">
    <g transform="scale(0.137)">
      <defs>
          <linearGradient id="icbg" x1="0" y1="0" x2="0.35" y2="1">
            <stop offset="0" stop-color="#23e2a5"/>
            <stop offset="0.55" stop-color="#10b981"/>
            <stop offset="1" stop-color="#047551"/>
          </linearGradient>
          <linearGradient id="rim" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stop-color="#ffffff" stop-opacity="0.45"/>
            <stop offset="0.25" stop-color="#ffffff" stop-opacity="0"/>
          </linearGradient>
          <filter id="sh" x="-30%" y="-30%" width="160%" height="160%">
            <feDropShadow dx="0" dy="14" stdDeviation="16" flood-color="#02432d" flood-opacity="0.35"/>
          </filter>
        </defs>
        <rect x="64" y="64" width="896" height="896" rx="208" fill="url(#icbg)"/>
        <rect x="66" y="66" width="892" height="892" rx="206" fill="none" stroke="url(#rim)" stroke-width="4"/>
        <g filter="url(#sh)">
          <rect x="204" y="204" width="290" height="384" rx="48" fill="#ffffff"/>
          <rect x="204" y="624" width="290" height="196" rx="48" fill="#ffffff" fill-opacity="0.5"/>
          <rect x="530" y="204" width="290" height="176" rx="48" fill="#ffffff" fill-opacity="0.5"/>
          <rect x="530" y="724" width="290" height="96" rx="48" fill="#ffffff" fill-opacity="0.5"/>
          <path d="M 580 420 L 770 420 Q 818 420 793 461 L 701 614 Q 675 657 649 614 L 557 461 Q 532 420 580 420 Z" fill="#ffffff"/>
        </g>
    </g>
    <text x="150" y="98" font-family="Inter, system-ui, sans-serif" font-size="92" font-weight="800" fill="#ffffff" letter-spacing="-3">Diver</text>
  </g>

  <text x="96" y="430" font-family="Inter, 'Zen Kaku Gothic New', system-ui, sans-serif" font-size="56" font-weight="800" fill="#ffffff" letter-spacing="-2">クリエイターのための、画像ライブラリ。</text>
  <text x="96" y="500" font-family="Inter, system-ui, sans-serif" font-size="28" font-weight="500" fill="#ffffff" opacity="0.8">URL import · pHash dedupe · WD-Tagger · CLIP search</text>
  <text x="96" y="560" font-family="JetBrains Mono, monospace" font-size="22" font-weight="600" fill="#ffd028" letter-spacing="3">FREE · OPEN SOURCE · MIT</text>
</svg>
`;

await sharp(Buffer.from(svg))
  .png({ quality: 92 })
  .toFile(out);

console.log('wrote', out);
