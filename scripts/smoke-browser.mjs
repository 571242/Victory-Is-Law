import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';

const PORT = 4175;
const BASE_URL = `http://127.0.0.1:${PORT}/`;
const SCREENSHOT_DIR = path.resolve('test-results', 'screenshots');
fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForServer(url, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // retry
    }
    await wait(250);
  }
  throw new Error(`Preview server did not start at ${url}`);
}

async function assertCanvasNonBlank(page, label) {
  const ok = await page.evaluate(() => {
    const canvas = document.querySelector('canvas');
    if (!canvas) return false;
    const tmp = document.createElement('canvas');
    tmp.width = 64;
    tmp.height = 36;
    const ctx = tmp.getContext('2d');
    if (!ctx) return false;
    ctx.drawImage(canvas, 0, 0, 64, 36);
    const data = ctx.getImageData(0, 0, 64, 36).data;
    let minLum = 255;
    let maxLum = 0;
    for (let i = 0; i < data.length; i += 4) {
      const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
      if (lum < minLum) minLum = lum;
      if (lum > maxLum) maxLum = lum;
    }
    return maxLum - minLum > 12;
  });
  if (!ok) {
    throw new Error(`Canvas appeared blank or flat during ${label}`);
  }
}

async function main() {
  const viteBin = path.resolve('node_modules', 'vite', 'bin', 'vite.js');
  const server = spawn(
    process.execPath,
    [viteBin, 'preview', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'],
    { stdio: 'pipe' }
  );

  let browser;
  try {
    await waitForServer(BASE_URL);
    try {
      browser = await chromium.launch({ headless: true });
    } catch {
      try {
        browser = await chromium.launch({ headless: true, channel: 'msedge' });
      } catch {
        browser = await chromium.launch({ headless: true, channel: 'chrome' });
      }
    }

    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    const errors = [];
    page.on('pageerror', (err) => errors.push(`PAGEERROR: ${err.message}`));
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(`CONSOLE_ERROR: ${msg.text()}`);
    });
    page.on('requestfailed', (req) => {
      errors.push(`REQUEST_FAILED: ${req.url()} (${req.failure()?.errorText || 'unknown'})`);
    });
    page.on('response', (res) => {
      if (res.status() >= 400) errors.push(`HTTP_${res.status()}: ${res.url()}`);
    });

    await page.goto(BASE_URL, { waitUntil: 'networkidle' });

    // 1. Verify menu dialog opens natively and semantic accessibility attributes exist
    const a11y = await page.evaluate(() => {
      const h1Count = document.querySelectorAll('h1').length;
      const menuOpen = Boolean(document.getElementById('menu-dialog')?.open);
      const liveRole = document.getElementById('game-status-live')?.getAttribute('role');
      const livePolite = document.getElementById('game-status-live')?.getAttribute('aria-live');
      const canvasRole = document.getElementById('game-canvas')?.getAttribute('role');
      const registryIds = window.__VICTORY_LAW__?.getRegistryIds() ?? [];
      return { h1Count, menuOpen, liveRole, livePolite, canvasRole, registryCount: registryIds.length };
    });
    if (
      a11y.h1Count !== 1 ||
      !a11y.menuOpen ||
      a11y.liveRole !== 'status' ||
      a11y.livePolite !== 'polite' ||
      a11y.canvasRole !== 'img' ||
      a11y.registryCount < 25
    ) {
      throw new Error(`Initial accessibility or registry check failed: ${JSON.stringify(a11y)}`);
    }

    await page.screenshot({ path: path.join(SCREENSHOT_DIR, '01-main-menu.png') });

    // 2. Start Campaign with Verdict archetype, enter bullet time, play cards, step simulation
    const campSnap = await page.evaluate(() => {
      window.__VICTORY_LAW__.startRun('campaign', 'verdict', 20270101);
      window.__VICTORY_LAW__.setBulletTime(true);
      window.__VICTORY_LAW__.playAnchored(0);
      window.__VICTORY_LAW__.playHand(0);
      return window.__VICTORY_LAW__.stepSeconds(0.8);
    });
    if (!campSnap.bulletTimeActive || campSnap.timeScale >= 0.5 || campSnap.stats.cardsPlayed < 2) {
      throw new Error(`Campaign bullet-time/card play failed: ${JSON.stringify(campSnap)}`);
    }
    await assertCanvasNonBlank(page, 'campaign-bullet-time');
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, '02-campaign-bullettime.png') });

    // Release bullet time -> verify normal time resumes
    const resumed = await page.evaluate(() => {
      window.__VICTORY_LAW__.setBulletTime(false);
      return window.__VICTORY_LAW__.stepSeconds(0.4);
    });
    if (resumed.bulletTimeActive || resumed.timeScale !== 1) {
      throw new Error(`Bullet time exit failed: ${JSON.stringify(resumed)}`);
    }

    // 3. Verify mute button toggle accessibility while in safe start room
    await page.click('#btn-mute');
    const mute1 = await page.getAttribute('#btn-mute', 'aria-pressed');
    await page.click('#btn-mute');
    const mute2 = await page.getAttribute('#btn-mute', 'aria-pressed');
    if (mute1 !== 'true' || mute2 !== 'false') {
      throw new Error(`Mute aria-pressed toggle failed: ${mute1} -> ${mute2}`);
    }

    // 4. Test Endless Ascension Floor 105 + 1100-projectile condensation stress test
    const stressSnap = await page.evaluate(() => {
      window.__VICTORY_LAW__.startRun('endless', 'barrage', 88888);
      window.__VICTORY_LAW__.jumpToEndlessFloor(105);
      window.__VICTORY_LAW__.spawnStressProjectiles(1100);
      return window.__VICTORY_LAW__.stepSeconds(0.25);
    });
    if (
      stressSnap.mode !== 'endless' ||
      stressSnap.endlessFloor !== 105 ||
      stressSnap.projectileCount > 850 ||
      stressSnap.condensedProjectiles <= 0
    ) {
      throw new Error(`Endless 105F condensation check failed: ${JSON.stringify(stressSnap)}`);
    }
    await assertCanvasNonBlank(page, 'endless-105f-stress');
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, '03-endless-105f-stress.png') });

    if (errors.length > 0) {
      throw new Error(`Browser smoke detected runtime errors:\n${errors.join('\n')}`);
    }

    console.log(
      `PASS BROWSER SMOKE | registry=${a11y.registryCount} sprites | endless105Proj=${stressSnap.projectileCount} (condensed=${stressSnap.condensedProjectiles}) | 0 errors`
    );
  } finally {
    if (browser) await browser.close();
    server.kill();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
