// Headless smoke test: serves the production build and drives it with a headless
// Chromium (playwright-core + the sandbox's installed browser). Verifies the menu
// renders, a Quick Match boots the WebGL view, the canvas draws, and no fatal
// console errors occur. Exits non-zero on failure.
import { preview } from 'vite';
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';

const PORT = 4178;
const EXECUTABLE = process.env.CHROME_PATH || '/usr/local/bin/chrome';
mkdirSync('.kiro/artifacts/screenshots', { recursive: true });

function fail(msg) {
  console.error('SMOKE FAIL:', msg);
  process.exitCode = 1;
}

const server = await preview({ preview: { port: PORT, host: '127.0.0.1', strictPort: true } });
const url = `http://127.0.0.1:${PORT}/`;
console.log('serving', url);

let browser;
try {
  browser = await chromium.launch({
    executablePath: EXECUTABLE,
    headless: true,
    chromiumSandbox: false,
    handleSIGINT: false,
    handleSIGTERM: false,
    handleSIGHUP: false,
    args: [
      '--no-sandbox',
      '--disable-gpu-sandbox',
      '--use-gl=angle',
      '--use-angle=swiftshader',
      '--enable-unsafe-swiftshader',
      '--ignore-gpu-blocklist',
      '--disable-dev-shm-usage',
      '--disable-crashpad',
      '--no-crashpad',
      '--disable-breakpad',
      '--disable-features=Crashpad',
      '--in-process-gpu',
    ],
    env: { ...process.env },
  });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));

  await page.goto(url, { waitUntil: 'load', timeout: 60000 });
  await page.waitForFunction(() => /QUICK MATCH/i.test(document.body.innerText), { timeout: 60000 });
  console.log('menu rendered');
  await page.screenshot({ path: '.kiro/artifacts/screenshots/smoke-menu.png' }).catch(() => {});

  await page.getByText('Quick Match', { exact: false }).first().click();
  await page.waitForFunction(() => /KICK OFF/i.test(document.body.innerText), { timeout: 20000 });
  console.log('quick match screen');
  try {
    await page.getByText('Watch', { exact: true }).first().click({ timeout: 2000 });
  } catch {
    /* optional */
  }
  await page.getByText('Kick Off', { exact: false }).first().click();

  await page.waitForSelector('canvas', { timeout: 60000 });
  await page.waitForFunction(() => { const c = document.querySelector('canvas'); return c && c.width > 100 && c.height > 100; }, { timeout: 60000 });
  console.log('match canvas present');
  await page.waitForTimeout(9000);

  const drew = await page.evaluate(() => {
    const canvas = document.querySelector('canvas');
    if (!canvas) return { ok: false, reason: 'no canvas' };
    const off = document.createElement('canvas');
    off.width = 80;
    off.height = 45;
    const ctx = off.getContext('2d');
    ctx.drawImage(canvas, 0, 0, off.width, off.height);
    const data = ctx.getImageData(0, 0, off.width, off.height).data;
    let nonBlack = 0;
    const variance = new Set();
    for (let i = 0; i < data.length; i += 4) {
      if (data[i] + data[i + 1] + data[i + 2] > 30) nonBlack++;
      variance.add(`${data[i] >> 4},${data[i + 1] >> 4},${data[i + 2] >> 4}`);
    }
    return { ok: nonBlack > 200 && variance.size > 12, nonBlack, colors: variance.size };
  });
  console.log('frame sample', JSON.stringify(drew));
  if (!drew.ok) fail('canvas did not render a varied 3D frame: ' + JSON.stringify(drew));
  await page.screenshot({ path: '.kiro/artifacts/screenshots/smoke-match.png' }).catch(() => {});

  const clock = await page.evaluate(() => { const m = document.body.innerText.match(/\b\d{2}:\d{2}\b/); return m ? m[0] : null; });
  console.log('match clock', clock);

  const fatal = errors.filter((e) => !/Download the|DevTools|WebGL|SwiftShader|ANGLE|deprecated|willReadFrequently|AudioContext|favicon|Autoplay|GroupMarker/i.test(e));
  if (fatal.length) fail('console errors:\n' + fatal.slice(0, 10).join('\n'));
  else console.log('no fatal console errors (' + errors.length + ' benign)');
  if (!clock) fail('no match clock visible');
  console.log(process.exitCode ? 'SMOKE RESULT: FAIL' : 'SMOKE RESULT: PASS');
} catch (e) {
  fail(String(e && e.stack ? e.stack : e));
} finally {
  await browser?.close().catch(() => {});
  try {
    server.httpServer?.close?.();
    server.close?.();
  } catch {
    /* ignore */
  }
  setTimeout(() => process.exit(process.exitCode ?? 0), 300);
}
