import { chromium } from 'playwright';
const out = process.argv[2];
const browser = await chromium.launch({ executablePath: process.env.LOCALAPPDATA + '/ms-playwright/chromium-1248/chrome-win64/chrome.exe' });
const page = await browser.newPage({ viewport: { width: 1700, height: 1000 }, deviceScaleFactor: 1 });
page.on('console', m => console.log('console:', m.text()));
page.on('pageerror', e => console.log('pageerror:', e.message));
await page.goto('http://localhost:5182/', { waitUntil: 'networkidle' });
const W2 = ['8,0', '8,1', '8,2', '8,4', '8,5', '8,6'];
const cases = [
  { name: 'siege-fr-w1', bg: 'B-04', def: 'french', att: 'haudenosaunee', walls: ['8,1', '8,3', '8,5'] },
  { name: 'siege-fr-w2', bg: 'B-04', def: 'french', att: 'haudenosaunee', walls: W2 },
  { name: 'siege-hd-w1', bg: 'B-05', def: 'haudenosaunee', att: 'french', walls: ['8,1', '8,3', '8,5'] },
  { name: 'siege-hd-w2', bg: 'B-05', def: 'haudenosaunee', att: 'french', walls: W2 },
  { name: 'siege-hd-empty', bg: 'B-05', def: 'haudenosaunee', att: 'french', walls: [], empty: true },
  { name: 'siege-fr-empty', bg: 'B-04', def: 'french', att: 'haudenosaunee', walls: [], empty: true },
  { name: 'siege-hd-nowalls', bg: 'B-05', def: 'haudenosaunee', att: 'french', walls: [] },
  { name: 'siege-fr-nowalls', bg: 'B-04', def: 'french', att: 'haudenosaunee', walls: [] },
];
for (const c of cases) {
  await page.evaluate(async (c) => {
    const { BattleView } = await import('/src/render/battleView.ts');
    const { loadBattleTextures } = await import('/src/render/assets.ts');
    const { createCustomBattle } = await import('/src/sim/battle.ts');
    document.body.innerHTML = '<div id="shot" style="width:1600px;height:900px"></div>';
    document.body.style.margin = '0';
    const army = f => f === 'french'
      ? [{ unit: 'U-FR-03', count: 20 }, { unit: 'U-FR-01', count: 30 }, { unit: 'U-FR-05', count: 2 }, { unit: 'U-FR-02', count: 15 }, { unit: 'U-FR-04', count: 5 }]
      : [{ unit: 'U-HD-01', count: 20 }, { unit: 'U-HD-02', count: 15 }, { unit: 'U-HD-03', count: 12 }, { unit: 'U-HD-04', count: 10 }, { unit: 'U-HD-05', count: 8 }];
    const hero = { name: 'x', portrait: '', attack: 1, defense: 1, command: 3 };
    const left = { faction: c.att, name: 'A', hero, army: c.empty ? [] : army(c.att) };
    const right = { faction: c.def, name: 'D', hero, army: c.empty ? [] : army(c.def) };
    const presets = { 'B-04': { woods: ['0,0', '0,6'], rocks: ['5,3'] }, 'B-05': { woods: ['0,0', '0,6', '10,0'], rocks: ['5,3'] } };
    // empty frames: drop the woods that sit on deploy hexes (the game filters them out when units deploy)
    const st = createCustomBattle('shot', 1, left, right, c.bg, c.empty ? [] : presets[c.bg].woods, presets[c.bg].rocks);
    st.works = c.walls;
    const v = new BattleView();
    const tex = await loadBattleTextures(c.bg);
    await v.init(document.getElementById('shot'), tex, c.bg);
    v.build(st);
    await new Promise(r => setTimeout(r, 600));
  }, c);
  const el = await page.$('#shot canvas');
  await el.screenshot({ path: `${out}/${c.name}.png` });
  console.log('saved', c.name);
}
await browser.close();
