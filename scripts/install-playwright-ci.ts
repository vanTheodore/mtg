import { chromium } from '@playwright/test';

async function canLaunchHeadlessChromium(): Promise<boolean> {
  try {
    const browser = await chromium.launch({
      headless: true,
      args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu', '--disable-webgl']
    });
    await browser.close();
    return true;
  } catch {
    return false;
  }
}

const startedAt = Date.now();
const cacheHit = process.env.PLAYWRIGHT_CACHE_HIT === 'true';

if (cacheHit) {
  // Fast path: verify cached browser launches without running `apt-get update` (`--with-deps`)
  const ensure = Bun.spawnSync(['bun', '--bun', 'playwright', 'install', 'chromium'], {
    stdout: 'inherit',
    stderr: 'inherit',
    env: process.env
  });
  if (ensure.exitCode === 0 && (await canLaunchHeadlessChromium())) {
    const ms = Date.now() - startedAt;
    console.log(`Playwright Chromium ready from cache in ${ms}ms (skipped apt-get --with-deps)`);
    process.exit(0);
  }
  console.warn('Cached Chromium probe failed; falling back to full install --with-deps...');
}

const full = Bun.spawnSync(['bun', '--bun', 'playwright', 'install', '--with-deps', 'chromium'], {
  stdout: 'inherit',
  stderr: 'inherit',
  env: process.env
});
if (full.exitCode !== 0) {
  process.exit(full.exitCode ?? 1);
}

if (!(await canLaunchHeadlessChromium())) {
  console.error('Chromium failed launch verification after install --with-deps');
  process.exit(1);
}

const ms = Date.now() - startedAt;
console.log(`Playwright Chromium installed and verified in ${ms}ms`);
