// Renders the ShiftSafe mark to the PNG icons the PWA manifest needs.
// Run with: node scripts/generate-icons.mjs  (needs Playwright's Chromium: npx playwright install chromium)
import { chromium } from '@playwright/test';
import { mkdir } from 'node:fs/promises';

const mark = (size, padding, radius) => `
<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 48 48">
  <rect width="48" height="48" rx="${radius}" fill="#F4A623"/>
  <g transform="translate(24 24) scale(${1 - padding}) translate(-24 -24)">
    <path d="M14.5 26a9.5 9.5 0 0 1 19 0Z" fill="#0B1729"/>
    <path d="M9 31h30M15 37h18" stroke="#0B1729" stroke-width="3.2" stroke-linecap="round"/>
  </g>
</svg>`;

const icons = [
  { file: 'pwa-192.png', size: 192, padding: 0, radius: 12 },
  { file: 'pwa-512.png', size: 512, padding: 0, radius: 12 },
  // Maskable icons need the artwork inside the central safe zone and a full-bleed background.
  { file: 'pwa-maskable-512.png', size: 512, padding: 0.3, radius: 0 },
  { file: 'apple-touch-icon.png', size: 180, padding: 0.1, radius: 0 },
];

await mkdir('web/public/icons', { recursive: true });
const browser = await chromium.launch();
const page = await browser.newPage();
for (const icon of icons) {
  await page.setViewportSize({ width: icon.size, height: icon.size });
  await page.setContent(`<html><body style="margin:0;background:transparent">${mark(icon.size, icon.padding, icon.radius)}</body></html>`);
  await page.locator('svg').screenshot({ path: `web/public/icons/${icon.file}`, omitBackground: true });
  console.log('wrote', icon.file);
}
await browser.close();
