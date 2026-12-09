// Regression for the Phase AI->local navigation race. A genuine externally
// generated fixture is admitted and rendered repeatedly with fresh storage.
import {chromium} from 'playwright-core';
import {readFile} from 'node:fs/promises';
import {openPhaseLocal} from './phase-local.mjs';
const fixturePath=process.env.PHASE_DEVELOPED_FIXTURE;
if (!fixturePath) throw new Error('PHASE_DEVELOPED_FIXTURE required');
const fixture=JSON.parse(await readFile(fixturePath,'utf8'));
const database={...JSON.parse(await readFile('static/data/cards.json','utf8')),...JSON.parse(await readFile('static/data/catalog/packs/10e.json','utf8'))};
const phaseUrl=process.env.PHASE_ORIGINAL_URL ?? 'http://127.0.0.1:4173';
const repetitions=Number(process.env.PHASE_RESTORE_REPETITIONS ?? 5);
if (!Number.isInteger(repetitions) || repetitions < 1 || repetitions > 20) throw new Error('Invalid repetition count');
const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,args:['--no-sandbox','--disable-dev-shm-usage','--disable-gpu']});
try {
  for(let i=0;i<repetitions;i++) {
    const context=await browser.newContext({viewport:{width:1440,height:900},locale:'es-419',reducedMotion:'reduce',serviceWorkers:'block'});
    try {
      const page=await context.newPage();
      await page.route('**/api.scryfall.com/**',r=>r.abort());
      await page.route('**/cards.scryfall.io/**',r=>r.abort());
      await page.route('**/card-data.json',r=>r.fulfill({json:database}));
      await page.route('**/scryfall-data.json',r=>r.fulfill({json:{}}));
      await page.route('**/scryfall-sets.json',r=>r.fulfill({json:{}}));
      await page.addInitScript(()=>localStorage.setItem('phase-preferences',JSON.stringify({version:42,state:{language:'es',logPanelLastChoice:'closed',boardBackground:'air_angelic_sky',animationSpeedMultiplier:0,nativeEngineEnabled:false,priorityPassingMode:'FullControl'}})));
      await openPhaseLocal(page,phaseUrl,fixture.state);
      console.log(`Phase local restore ${i+1}/${repetitions} passed`);
    } finally {await context.close();}
  }
} finally {await browser.close();}
