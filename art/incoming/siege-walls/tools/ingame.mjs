// Render town sieges with the real BattleView (dev server on :5182) and save screenshots.
// usage (from a folder with playwright installed): node ingame.mjs <outdir>
import { chromium } from 'playwright';
const out = process.argv[2];
const browser = await chromium.launch({ executablePath: process.env.LOCALAPPDATA + '/ms-playwright/chromium-1248/chrome-win64/chrome.exe' });
const page = await browser.newPage({ viewport: { width: 1700, height: 1000 }, deviceScaleFactor: 1 });
const problems = [];
page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') problems.push(`${m.type()}: ${m.text()}`); });
page.on('pageerror', e => problems.push('pageerror: ' + e.message));
page.on('response', r => { if (r.status() >= 400) problems.push(`${r.status()} ${r.url()}`); });
await page.goto('http://localhost:5182/', { waitUntil: 'networkidle' });
const W1 = ['8,1', '8,3', '8,5'], W2 = ['8,0', '8,1', '8,2', '8,4', '8,5', '8,6'];
const cases = [
  { name: 'siege-french-walls1', bg: 'B-04', def: 'french', att: 'haudenosaunee', level: 1, works: W1 },
  { name: 'siege-french-walls2', bg: 'B-04', def: 'french', att: 'haudenosaunee', level: 2, works: W2 },
  { name: 'siege-haudenosaunee-walls1', bg: 'B-05', def: 'haudenosaunee', att: 'french', level: 1, works: W1 },
  { name: 'siege-haudenosaunee-walls2', bg: 'B-05', def: 'haudenosaunee', att: 'french', level: 2, works: W2 },
  // fieldworks dug during the siege keep the fence prop
  { name: 'siege-french-walls2-fieldworks', bg: 'B-04', def: 'french', att: 'haudenosaunee', level: 2, works: W2, dig: '9,3' },
];
for (const c of cases) {
  problems.push(`-- ${c.name}`);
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
    const presets = { 'B-04': { woods: ['0,0', '0,6'], rocks: ['5,3'] }, 'B-05': { woods: ['0,0', '0,6', '10,0'], rocks: ['5,3'] } };
    const st = createCustomBattle('shot', 1, { faction: c.att, name: 'A', hero, army: army(c.att) },
      { faction: c.def, name: 'D', hero, army: army(c.def) }, c.bg, presets[c.bg].woods, presets[c.bg].rocks);
    // as mapScreen.ts sets up a town siege
    st.works = c.works;
    st.walls = { faction: c.def, level: c.level };
    // one defender holding a wall hex, one attacker at the wall
    st.stacks.find(s => s.side === 1 && s.hex.col === 9 && s.hex.row === 2).hex = { col: 8, row: 1 };
    st.stacks.find(s => s.side === 0 && s.hex.col === 1 && s.hex.row === 4).hex = { col: 7, row: 3 };
    const v = new BattleView();
    const tex = await loadBattleTextures(c.bg);
    await v.init(document.getElementById('shot'), tex, c.bg);
    v.build(st);
    if (c.dig) { st.works.push(c.dig); v.sync(st); }
    await new Promise(r => setTimeout(r, 600));
  }, c);
  const el = await page.$('#shot canvas');
  await el.screenshot({ path: `${out}/${c.name}.png` });
  console.log('saved', c.name);
}
console.log(problems.join('\n'));
await browser.close();
