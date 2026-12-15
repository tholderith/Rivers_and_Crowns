// The adventure-map screen: runs the world turn loop, the AI rival, towns, heroes, the
// village, and hands encounters to the battle screen (or resolves them instantly when no human fights).

import {
  type Tile, type WorldEvent, type WorldState, type HeroState, type Res, RESOURCES, dayOfWeek, encounterArmies, endTurn,
  findPath, guardsNear, isExplored, shelteringTown, showsHero, moveHero, objectAt, recruit, resolveBattle, terrainAt, townHere, unitCost, weekOf, armyPower,
  garrisonOf, transfer, MAX_STACKS, BUILDINGS, build, cannotBuild, type WObject, encounterBattle,
  activeHero, selectHero, heroById, chooseSkill, heroPool, hireHero, hireCost, MAX_HEROES,
  maxMove, xpForLevel, SKILLS, MAX_SKILL_LEVEL, villageOffer, signAgreement, recruitAtVillage, swapArmies,
  routeHold, ROUTE_OBJECTS, routeDaysToWin, scenarioOf, deserializeWorld, whyUnreachable, type AgreementKind, type TradeDeal, communityOf, boatFee,
  type GameOptions, CONTRACT_INCOME, WINTER_FURS, chooseAtSite, heroStat, isWinter, logOf, siteOffer, swapItem,
} from '../sim/world';
import { EVENTS, ITEMS, type SiteChoice } from '../sim/finds';
import { type BattleState, UNITS, begin } from '../sim/battle';
import { fightOut } from '../sim/ai';
import { type Difficulty, DIFFICULTY_NAME, aiTurn as playAiTurn, difficultyOf, homeTown, newWorld, seenEnemies } from '../sim/mapAi';
import { MapView, loadMapTextures } from '../render/mapView';
import { asset, poseUrl, portraitUrl as portraitSrc } from '../render/assets';
import { music } from '../audio/music';
import { sfx } from '../audio/sfx';
import { type MapAction, cursorFor, ACTION_COLOR, ACTION_LABEL } from './cursors';
import { townFootprint } from '../sim/world';
import { FACTION_IDS, factionName, factionOf } from '../data/factions';
import { type CampaignState, type Carry, CAMPAIGN, advance, campaignDone, chapterRival, chapterWorld } from '../sim/campaign';
import { ROSTER } from '../sim/world';
import { type Ctrl, type SavedGame, AUTOSAVE_KEY, describeSave, makeSave, readAutosave, suggestName, writeAutosave } from './saves';
import { openSaves } from './savesDialog';

type PlayBattle = (st: BattleState, ctrl: [Ctrl, Ctrl]) => Promise<BattleState>;

const $ = (id: string) => document.getElementById(id)!;
const RES_ICON: Record<string, string> = { coin: 'I-01/I-01-01', timber: 'I-01/I-01-02', provisions: 'I-01/I-01-03', iron: 'I-01/I-01-04' };
const TERRAIN_NAME: Record<string, string> = { '.': 'Open ground', f: 'Forest', F: 'Ford', P: 'Portage', '~': 'Water', '^': 'Rock' };
const AGREEMENT_NAME: Record<AgreementKind, string> = { alliance: 'alliance', guides: 'guides', trade: 'trade', boatmen: 'boatmen', contract: 'fur contract', scouts: 'scouts' };

let world: WorldState;
let view: MapView;
let control: [Ctrl, Ctrl];
let playBattle: PlayBattle;
let exitToMenu: () => void;
let busy = false;
let planned: { to: Tile; path: Tile[]; cost: number[] } | null = null;
let battleSeed = 1;

/** What happened to each player since the end of their last turn: shown as a morning report when their turn starts. */
interface Report { income: Partial<Record<Res, number>>; week: boolean; owned: Map<string, number | null>; heroes: string[] }
let reports: (Report | null)[] = [];
/** The first-turn coach (a new one-human campaign, until finished or skipped once in this browser). */
let coach: null | { built: number; mines: number; moved: boolean; recruited: boolean } = null;
const COACH_KEY = 'rc-coach-done';

const viewer = (): number => {
  const humans = control.map((c, i) => (c === 'human' ? i : -1)).filter(i => i >= 0);
  return humans.length === 1 ? humans[0] : humans.length === 2 ? world.turn : 0;
};
const humanTurn = () => control[world.turn] === 'human' && world.winner === null;
const hero = (): HeroState | undefined => activeHero(world);
const portraitUrl = (h: { portrait: string }) => portraitSrc(h.portrait);
const skillIcon = (s: string) => asset(`sprites/skills/${s}.webp`);
const costHtml = (c: Partial<Record<string, number>>) => Object.entries(c).filter(([, n]) => n).map(([r, n]) => `<span class="cost"><img src="${asset(`sprites/${RES_ICON[r]}.webp`)}" alt="${r}">${n}</span>`).join('');
const resBar = (r: Record<Res, number>) => RESOURCES.map(k => `<span title="${k}"><img src="${asset(`sprites/${RES_ICON[k]}.webp`)}" alt="${k}">${r[k].toLocaleString('en-US')}</span>`).join('');
const homeTile = (): Tile => hero()?.tile ?? world.objects.find(o => o.type === 'town' && o.owner === viewer())?.tile ?? [20, 13];

// ------------------------------------------------------------------ start, save and load

/** The AI rival in a one-human game: its player index and difficulty, or null (hotseat). */
function aiRival(st: WorldState, ctrl: [Ctrl, Ctrl]): { p: number; difficulty: Difficulty } | null {
  const p = ctrl.indexOf('ai');
  return p >= 0 && ctrl.includes('human') ? { p, difficulty: difficultyOf(st, p) } : null;
}

/** Start a new campaign (AI players at `aiDifficulty`, humans at normal; `factions` for the west and east starts), or resume a saved one. */
export async function startCampaign(ctrl: [Ctrl, Ctrl], play: PlayBattle, onExit: () => void, saved?: WorldState, aiDifficulty: Difficulty = 'normal', factions?: readonly string[], scenario = 'basin', options: GameOptions = {}) {
  control = ctrl;
  playBattle = play;
  exitToMenu = onExit;
  world = saved ?? newWorld(Date.now() % 100000, ctrl.map(c => (c === 'ai' ? aiDifficulty : 'normal')), factions, scenario, options);
  busy = false;
  planned = null;
  reports = world.players.map(() => null);
  coach = null;
  try { if (!saved && ctrl.filter(c => c === 'human').length === 1 && !localStorage.getItem(COACH_KEY)) coach = coachStart(); } catch { /* storage blocked: no coach */ }
  installHotkeys();
  $('map').hidden = false;
  $('mapstage').innerHTML = '';
  view = new MapView();
  await view.init($('mapstage'), world, await loadMapTextures(world));
  view.onHover = onHover;
  view.onClick = onClick;
  view.attachMinimap($('minimap') as HTMLCanvasElement);
  $('zIn').onclick = () => view.zoomBy(1.25);
  $('zOut').onclick = () => view.zoomBy(0.8);
  $('zHome').onclick = () => view.resetView(homeTile());
  view.centerOn(homeTile(), true);
  render();
  if (!humanTurn()) await aiTurn();
  else await levelUps();
}

/** The browser's storage, or null when it is blocked. */
const store = (): Storage | null => { try { return localStorage; } catch { return null; } };
const autosave = (): SavedGame | null => { const st = store(); return st && readAutosave(st); };

/** Is there a saved campaign in this browser? Returns a short description, or null. */
export function savedCampaign(): string | null {
  const s = autosave();
  return s && describeSave(s);
}

/** The campaign chapter of the saved game (null if there is none, or it is a single game). */
export function savedChapter(): number | null {
  const s = autosave();
  return s ? deserializeWorld(s.world).chapter ?? null : null;
}

export async function continueCampaign(play: PlayBattle, onExit: () => void): Promise<boolean> {
  const s = autosave();
  if (s) await loadGame(s, play, onExit);
  return !!s;
}

/** Play a saved game. A campaign chapter brings its campaign back with it. */
export async function loadGame(s: SavedGame, play: PlayBattle, onExit: () => void) {
  if (s.campaign) storeCampaign(s.campaign);
  await startCampaign(s.ctrl, play, onExit, deserializeWorld(s.world));
  save(); // Continue on the title screen now means this game
}

/** The autosave, behind Continue on the title screen. */
function save() {
  if (world.encounter || world.winner !== null) return;
  try { writeAutosave(localStorage, makeSave(world, control, storedCampaign())); } catch { /* storage full or blocked: saving is best-effort */ }
}

/** The Saved games screen, with this game to save. */
function openSaveScreen() {
  if (busy || !humanTurn() || world.encounter) return;
  openSaves({
    current: { name: suggestName(world), make: name => makeSave(world, control, storedCampaign(), name) },
    saved: () => save(),
    load: s => { closeRecruit(); closeDlg(); hideMorning(); void loadGame(s, playBattle, exitToMenu); },
  });
}

// ------------------------------------------------------------------ rendering

/** The map theme of whichever faction's player is looking at the map. */
const mapTrack = () => factionOf(world.players[viewer()].faction).music.map;
const playMap = () => music.play(mapTrack(), factionOf(null).music.map);

const itemImg = (id: string) => `<img src="${asset(`sprites/${ITEMS[id].sprite}.webp`)}" alt="${ITEMS[id].name}">`;
const itemsHtml = (h: HeroState) => (h.items?.length ? `<div class="items">${h.items.map(id => `<button class="item" data-about="${id}" title="${ITEMS[id].name}: ${ITEMS[id].text}">${itemImg(id)}</button>`).join('')}</div>` : '');

function heroDetail(h: HeroState): string {
  const next = xpForLevel(h.level + 1);
  const skills = Object.entries(h.skills).map(([s, l]) => `<span class="skill" title="${SKILLS[s].name} ${l}: ${SKILLS[s].text[l - 1]}"><img src="${skillIcon(s)}" alt="${SKILLS[s].name}"><i>${l}</i></span>`).join('');
  const mx = maxMove(world, viewer(), h);
  return `<div class="sidehero"><img src="${portraitUrl(h)}" alt=""><div><b>${h.name}</b><span>${h.title} · Level ${h.level}</span>
      <span class="stats" title="Attack · Defense · Command">⚔ ${heroStat(h, 'attack')} · ⛨ ${heroStat(h, 'defense')} · ✦ ${heroStat(h, 'command')}</span></div></div>
    <div class="xpbar" title="Experience"><i style="width:${Math.min(100, Math.round(((h.xp - xpForLevel(h.level)) / Math.max(1, next - xpForLevel(h.level))) * 100))}%"></i><span>XP ${h.xp} / ${next}</span></div>
    ${skills ? `<div class="skills">${skills}</div>` : ''}
    ${itemsHtml(h)}
    ${h.pendingSkills.length && humanTurn() ? `<button class="btn cmd" id="btnLevel">Choose a new skill (${h.pendingSkills.length})</button>` : ''}
    <div class="mpbar" title="Movement left today"><i style="width:${Math.round((h.mp / Math.max(1, mx)) * 100)}%"></i><span>Movement ${Math.floor(h.mp / 10)} / ${Math.floor(mx / 10)}</span></div>
    <div class="army">${h.army.map(a => `<div class="slot" title="${UNITS[a.unit].name}"><img src="${poseUrl(a.unit, 'ready')}" alt="${UNITS[a.unit].name}"><b>${a.count}</b></div>`).join('')}</div>`;
}

/** The season under the date, and how soon winter comes. */
function seasonHtml(): string {
  if (!world.winterFrom) return '';
  const left = world.winterFrom - world.day;
  const what = 'In winter the fords freeze and are easy to cross, boats stop at the ice, marches are a tenth shorter, fields yield half and furs fetch half as much again';
  return `<span class="season${isWinter(world) ? ' winter' : ''}" title="${what}">${isWinter(world) ? 'Winter' : left <= 7 ? `Winter in ${left} day${left === 1 ? '' : 's'}` : 'Autumn'}</span>`;
}

function render() {
  const v = viewer();
  if ($('recruit').hidden && $('dlg').hidden && !$('map').hidden) playMap();
  view.sync(world, v);
  const pl = world.players[world.turn], me = world.players[v];
  $('mapres').innerHTML = resBar(me.resources);
  const held = ROUTE_OBJECTS.filter(id => world.objects.find(o => o.id === id)?.owner === v).length;
  const rival = aiRival(world, control);
  $('mapday').innerHTML = `<b>Week ${weekOf(world.day)} · Day ${dayOfWeek(world.day)}</b>${seasonHtml()}${pl.name} to move
    ${rival ? `<span class="rival diff-${rival.difficulty}" title="${world.chapter != null ? `${CAMPAIGN.name}, chapter ${world.chapter + 1}: ${CAMPAIGN.chapters[world.chapter]?.name ?? ''}. ` : ''}The AI rival's difficulty, chosen at the start of the campaign">${world.chapter != null ? `Chapter ${world.chapter + 1} · vs` : 'Rival:'} ${world.players[rival.p].name} AI · ${DIFFICULTY_NAME[rival.difficulty]}</span>` : ''}
    ${routeDaysToWin(world) ? `<span class="routes" title="Hold the ford blockhouse, the portage camp and the Island Trading Post at the start of ${routeDaysToWin(world)} of your turns in a row to win">River routes ${held}/3${held === 3 ? ` · ${routeHold(world, v)}/${routeDaysToWin(world)} days` : ''}</span>` : `<span class="routes" title="${scenarioOf(world.scenario).name}: only taking the enemy town wins">Take the town</span>`}`;
  // the panel is always the player's own side: never the rival's heroes and towns while the AI moves
  const h = activeHero(world, v);
  const ok = humanTurn() && !busy;
  const heroes = me.heroes.map((x, i) => `<button class="herochip${i === me.active ? ' on' : ''}" data-hero="${x.id}" ${ok ? '' : 'disabled'} title="${x.name}, level ${x.level}">
      <img src="${portraitUrl(x)}" alt=""><span>${x.name.split(' ')[0]}</span><i>${x.level}</i>${x.pendingSkills.length ? '<em>★</em>' : ''}
      <u style="width:${Math.round((x.mp / Math.max(1, maxMove(world, v, x))) * 100)}%"></u></button>`).join('');
  $('side').innerHTML = `
    <div class="heroes">${heroes}${me.heroes.length < MAX_HEROES ? `<span class="hirehint" title="Hire more heroes in a town (Heroes tab)">${me.heroes.length}/${MAX_HEROES}</span>` : ''}</div>
    ${h ? heroDetail(h) : '<p class="muted">No heroes in the field. Hire one in a town.</p>'}
    <h3 class="sidehead">Towns</h3>
    <div class="towns">${world.objects.filter(o => o.type === 'town' && o.owner === v && !o.gone).map(o => {
      const g = garrisonOf(o).reduce((n, a) => n + a.count, 0);
      const here = me.heroes.filter(x => townHere(world, v, x)?.id === o.id).map(x => x.name.split(' ')[0]);
      const canBuild = o.builtDay !== world.day;
      return `<div class="towncardside">
        <button class="townthumb" data-town="${o.id}" ${ok ? '' : 'disabled'} title="Open ${o.name}"><img src="${asset(`sprites/${o.sprite}.webp`)}" alt=""></button>
        <div class="towninfo"><b>${o.name}</b><span>Garrison ${g}${here.length ? ` · ${here.join(', ')} at the gate` : ''}</span><span class="${canBuild ? 'ok' : 'muted'}">${canBuild ? 'Can build today' : 'Built today'}</span>
          <div class="tbtns"><button class="btn" data-town="${o.id}" ${ok ? '' : 'disabled'}>Open</button><button class="btn" data-locate="${o.id}">Show</button></div></div>
      </div>`;
    }).join('') || '<p class="muted">You hold no towns.</p>'}</div>
    <div class="sidebtns">
      <button class="btn cmd" id="btnEnd" ${ok ? '' : 'disabled'} title="End the day (E)">End turn</button>
      <div class="row2"><button class="btn" id="btnSave" ${ok ? '' : 'disabled'} title="Save to a slot, load, export or import">Save / load</button><button class="btn" id="btnMenu">Main menu</button></div>
    </div>
    <ol class="log">${logOf(world, v, 7).map(l => `<li>${l}</li>`).join('')}</ol>`;
  renderCoach();
  $('btnEnd').onclick = () => void nextTurn();
  $('btnSave').onclick = () => { sfx.click(); openSaveScreen(); };
  const lv = document.getElementById('btnLevel');
  if (lv) lv.onclick = () => void levelUps();
  $('side').querySelectorAll<HTMLButtonElement>('[data-about]').forEach(b => b.onclick = () => { // the tooltip, for touch screens
    if (busy) return;
    const it = ITEMS[b.dataset.about!];
    void answer(openDlg(`<div class="sitecard"><img class="sitepic" src="${asset(`sprites/${it.sprite}.webp`)}" alt=""><div><h2>${it.name}</h2><p>${it.text}.</p></div></div>
      <div class="choices"><button class="choice primary" id="aboutOk"><b>Close</b></button></div>`), { aboutOk: true });
  });
  $('side').querySelectorAll<HTMLButtonElement>('[data-hero]').forEach(b => b.onclick = () => pickHero(b.dataset.hero!));
  $('side').querySelectorAll<HTMLButtonElement>('[data-town]').forEach(b => b.onclick = () => void openTown(b.dataset.town!));
  $('side').querySelectorAll<HTMLButtonElement>('[data-locate]').forEach(b => b.onclick = () => { const o = world.objects.find(x => x.id === b.dataset.locate)!; view.centerOn([o.tile[0], o.tile[1] - 2]); });
  $('btnMenu').onclick = () => { $('map').hidden = true; exitToMenu(); };
}

function pickHero(id: string) {
  if (busy || !humanTurn()) return;
  selectHero(world, id);
  planned = null;
  view.showPath(null, null, 0);
  sfx.click();
  const h = hero();
  if (h) view.centerOn(h.tile);
  render();
}

const near = (a: Tile, b: Tile) => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1])) <= 1;

/** What a click on this tile would do for the selected hero, and which tiles to outline. */
function actionAt(t: Tile): { act: MapAction; mark: Tile[]; focus?: Tile; path: { path: Tile[]; cost: number[] } | null } {
  const h = hero(), p = world.turn;
  if (!h || !humanTurn()) return { act: 'none', mark: [], path: null };
  const other = world.players.flatMap((pl, i) => pl.heroes.map(x => ({ x, i }))).find(e => e.x.tile[0] === t[0] && e.x.tile[1] === t[1]);
  if (other?.i === p) return { act: other.x === h ? 'select' : near(other.x.tile, h.tile) ? 'exchange' : 'select', mark: [other.x.tile], path: null };
  const o = objectAt(world, t);
  if (o?.type === 'town' && o.owner === p && townHere(world, p, h)?.id === o.id) return { act: 'enter', mark: townFootprint(o), focus: o.tile, path: null };
  if ((o?.type === 'village' || (o?.type === 'site' && !o.used)) && near(o.tile, h.tile)) return { act: 'talk', mark: [o.tile], path: null };
  const r = findPath(world, p, t);
  if (!r) return { act: 'none', mark: [], path: null };
  const end = r.path[r.path.length - 1];
  const g = guardsNear(world, end)[0];
  let act: MapAction = r.cost[r.cost.length - 1] <= h.mp ? 'move' : 'far';
  let mark: Tile[] = [end], focus: Tile | undefined;
  if (other) act = 'attack';
  else if (o?.type === 'town') { act = o.owner === p ? 'enter' : 'attack'; mark = townFootprint(o); focus = o.tile; }
  else if (o?.type === 'guard') { act = 'attack'; mark = [o.tile]; }
  else if (o?.type === 'mine') act = o.owner === p ? 'visit' : 'capture';
  else if (o?.type === 'pickup') act = 'pickup';
  else if (o?.type === 'village') act = 'talk';
  else if (o?.type === 'tower' || o?.type === 'site') act = 'visit';
  else if (g) { act = 'attack'; mark = [g.tile]; } // stepping next to a guard starts a fight
  // too far for today: keep the action's icon only if it happens today, else show the travel icon
  if (act !== 'move' && act !== 'far' && r.cost[r.cost.length - 1] > h.mp) act = 'far';
  return { act, mark, focus, path: r };
}

function onHover(t: Tile | null) {
  const tip = $('maptip');
  const stage = $('mapstage');
  // fogged ground has no tooltip, except for an enemy boat the landing watch sees out there
  const spotted = !!t && world.players.some((pl, i) => pl.heroes.some(h => h.tile[0] === t[0] && h.tile[1] === t[1] && showsHero(world, viewer(), i, h)));
  if (!t || busy || (!isExplored(world, viewer(), t) && !spotted)) { tip.hidden = true; view.markTarget(null); stage.style.cursor = busy ? 'wait' : ''; return; }
  const action = actionAt(t);
  stage.style.cursor = humanTurn() ? cursorFor(action.act) : '';
  view.markTarget(action.mark, ACTION_COLOR[action.act], action.focus);
  const o = objectAt(world, t);
  const g = guardsNear(world, t)[0];
  const lines: string[] = [];
  const other = world.players.flatMap((pl, i) => pl.heroes.map(h => ({ h, i }))).find(x => x.h.tile[0] === t[0] && x.h.tile[1] === t[1]);
  if (other) {
    const mine = other.i === world.turn;
    const shelter = mine ? undefined : shelteringTown(world, other.i, other.h);
    const about = mine ? (other.h === hero() ? 'Selected' : 'Click to select; next to your selected hero, click to exchange troops')
      : shelter ? `At the gate of ${shelter.name}: attacking it storms the town · ${strength(garrisonOf(shelter))}` : strength(other.h.army);
    lines.push(`<b>${other.h.name}</b>${world.players[other.i].name} · level ${other.h.level}${other.h.afloat ? ` · in a ${factionOf(world.players[other.i].faction).boat.name}` : ''}<small>${about}</small>`);
  } else if (o) {
    if (o.type === 'guard') lines.push(`<b>${o.name}</b>${o.army!.map(a => `${a.count} ${UNITS[a.unit].name}`).join(', ')}<small>${strength(o.army!)}${o.loot?.length ? ` · They hold: ${o.loot.map(i => ITEMS[i].name.toLowerCase()).join(', ')}` : ''}</small>`);
    else if (o.type === 'mine') lines.push(`<b>${o.name}</b>+${Object.entries(o.income ?? {}).map(([r, n]) => `${o.crop && isWinter(world) ? Math.floor(n / 2) : n} ${r}`).join(', ')} a day${o.crop && isWinter(world) ? ' in winter' : ''}${ROUTE_OBJECTS.includes(o.id) ? '<small>A river-route post</small>' : ''}${o.owner != null ? `<small>Held by ${world.players[o.owner].name}</small>` : '<small>Unclaimed</small>'}`);
    else if (o.type === 'town') lines.push(`<b>${o.name}</b>${world.players[o.owner ?? 0]?.name ?? ''}${o.owner !== world.turn ? `<small>Capture it to win · ${strength(garrisonOf(o))}</small>` : '<small>Your town: build, recruit, hire heroes</small>'}`);
    else if (o.type === 'village') {
      const kind = communityOf(o);
      lines.push(`<b>${o.name}</b>${kind.about}${o.owner != null ? `<small>Allied to ${world.players[o.owner].name}</small>` : `<small>Visit to talk: ${kind.agreements.map(a => AGREEMENT_NAME[a]).join(', ')}</small>`}`);
    }
    else if (o.type === 'tower') lines.push(`<b>${o.name}</b>Climb it to see far across the basin`);
    else if (o.type === 'landing') {
      const boat = factionOf(world.players[world.turn].faction).boat;
      const fee = boatFee(world, world.turn);
      lines.push(`<b>${o.name}</b>${fee ? `Hire a ${boat.name} here: ${fee} coin` : `Your hired boatmen have a ${boat.name} ready`}<small>Afloat, a hero moves over water and steps ashore anywhere${boat.carried ? '. Canoes are carried over portages' : ''}</small>`);
    }
    else if (o.type === 'site') lines.push(`<b>${o.name}</b>${o.used ? 'Nothing left to do here' : 'Visit to see what can be done here'}`);
    else if (o.item) lines.push(`<b>${ITEMS[o.item].name}</b>${ITEMS[o.item].text}`);
    else lines.push(`<b>Supplies</b>${o.give ? Object.entries(o.give).map(([r, n]) => `${n} ${r}`).join(', ') : ''}${o.bonus === 'reveal' ? 'A chart of the whole basin' : ''}${o.bonus === 'command' ? ' · dispatches' : ''}`);
  } else {
    lines.push(`<b>${terrainAt(world, t) === 'F' && isWinter(world) ? 'Frozen ford' : TERRAIN_NAME[terrainAt(world, t)] ?? ''}</b>${g ? `Guarded by the ${g.name}` : ''}`);
  }
  if (humanTurn()) {
    const r = action.path;
    lines.unshift(`<em class="act act-${action.act}">${ACTION_LABEL[action.act]}</em>`);
    if (r) {
      const boards = !hero()?.afloat && r.path.some(s => terrainAt(world, s) === '~');
      const fee = boatFee(world, world.turn);
      lines.push(`<small>${Math.ceil(r.cost[r.cost.length - 1] / 10)} movement · ${r.cost[r.cost.length - 1] <= (hero()?.mp ?? 0) ? 'reachable today' : 'more than one day'}${boards ? ` · by boat (${fee} coin)` : ''}</small>`);
    }
    else if (action.act === 'none' && hero()) { const why = whyUnreachable(world, world.turn, t); if (why) lines.push(`<small class="why">${why}</small>`); }
  }
  tip.innerHTML = lines.join('');
  const sp = view.tileToScreen(t);
  tip.style.left = `${sp.x}px`;
  tip.style.top = `${sp.y}px`;
  tip.hidden = false;
}

function strength(army: { unit: string; count: number }[]): string {
  const mine = armyPower(hero()?.army ?? []), theirs = armyPower(army);
  const r = theirs / Math.max(1, mine);
  return r < 0.5 ? 'Much weaker than your army' : r < 0.85 ? 'Weaker than your army' : r < 1.2 ? 'About as strong as your army' : r < 2 ? 'Stronger than your army' : 'Far stronger than your army';
}

async function onClick(t: Tile) {
  if (busy || !humanTurn()) return;
  const h = hero();
  // your own heroes: select, or exchange troops when next to the selected one
  const own = world.players[world.turn].heroes.find(x => x.tile[0] === t[0] && x.tile[1] === t[1]);
  if (own) {
    if (h && own !== h && Math.max(Math.abs(own.tile[0] - h.tile[0]), Math.abs(own.tile[1] - h.tile[1])) <= 1) openExchange(h.id, own.id);
    else pickHero(own.id);
    return;
  }
  if (!h) return;
  const action = actionAt(t);
  const o = objectAt(world, t);
  // already there: a village next to the hero, or your town with the hero at its gate, opens straight away
  if (action.act === 'talk' && !action.path && o) { if (o.type === 'site') openSite(o.id); else openVillage(o.id); return; }
  if (action.act === 'enter' && !action.path && o) { sfx.click(); void openTown(o.id); return; }
  const r = action.path;
  if (!r) { planned = null; view.showPath(null, null, 0); return; }
  const end = r.path[r.path.length - 1];
  // second click on the same destination (any tile of a town counts as its gate) marches
  if (planned && planned.path.length && planned.path[planned.path.length - 1][0] === end[0] && planned.path[planned.path.length - 1][1] === end[1]) {
    const path = planned.path;
    planned = null;
    view.showPath(null, null, 0);
    view.markTarget(null);
    await walk(path);
    return;
  }
  planned = { to: t, ...r };
  view.showPath(r.path, r.cost, h.mp);
}

// ------------------------------------------------------------------ turn flow

async function walk(path: Tile[]) {
  const h = hero();
  if (!h) return;
  busy = true;
  render();
  const p = world.turn, from = [...h.tile] as Tile;
  const events = moveHero(world, path);
  await animate(p, h.id, from, events);
  if (world.encounter) await fight();
  busy = false;
  render();
  if (world.winner !== null) return finish();
  await levelUps();
  const town = events.find(e => e.type === 'town');
  const here = townHere(world, world.turn);
  if (town && here && humanTurn()) { townTab = 'army'; void openTown(here.id); }
  const vil = events.find((e): e is Extract<WorldEvent, { type: 'village' }> => e.type === 'village');
  if (vil && humanTurn()) openVillage(vil.object);
  const site = events.find((e): e is Extract<WorldEvent, { type: 'site' }> => e.type === 'site');
  if (site && humanTurn()) openSite(site.object);
}

async function animate(p: number, heroId: string, from: Tile, events: WorldEvent[]) {
  const stepEvents = events.filter((e): e is Extract<WorldEvent, { type: 'step' }> => e.type === 'step');
  const steps = stepEvents.map(e => e.tile);
  const visible = p === viewer() || steps.some(s => isExplored(world, viewer(), s));
  if (steps.length && visible) await view.walk(heroId, from, steps, stepEvents.map(e => !!e.afloat));
  const at = heroById(world, heroId)?.hero.tile ?? steps[steps.length - 1] ?? from;
  for (const e of events) {
    if (e.type === 'collect') { if (visible) { view.float(e.text.split('. ')[0].replace(/\.$/, ''), at); sfx.coins(); } }
    if (e.type === 'flag' && visible) { view.float('Captured!', at, 0x8fd07a); sfx.drum(); }
    if (e.type === 'encounter' && visible) view.float('To arms!', at, 0xf0a06a);
  }
  view.sync(world, viewer());
}

async function fight() {
  const p = world.turn;
  const e = world.encounter!;
  const d = encounterArmies(world);
  const attacker = heroById(world, d.attacker)!.hero;
  const at = [...attacker.tile] as Tile;
  if (!d.army.some(a => a.count > 0)) { // nobody home: walk in unopposed
    resolveBattle(world, true, attacker.army.map(a => a.count), []);
    view.float('Taken unopposed!', at, 0x8fd07a);
    return;
  }
  const defenderPlayer = e.kind === 'hero' ? e.player : e.kind === 'town' ? world.objects.find(x => x.id === e.object)!.owner ?? null : null;
  const id = `map-${battleSeed}`, seed = world.day * 1000 + battleSeed++;
  const bst = encounterBattle(world, id, seed);
  const ctrl: [Ctrl, Ctrl] = [control[p], defenderPlayer != null ? control[defenderPlayer] : 'ai'];
  let result: BattleState;
  if (ctrl[0] === 'ai' && ctrl[1] === 'ai') {
    result = autoResolve(bst);
  } else if (ctrl[0] !== ctrl[1] && await choosesOfficers(bst, ctrl[0] === 'human' ? 0 : 1)
    && await acceptsResult(autoResolve(bst), ctrl[0] === 'human' ? 0 : 1)) {
    result = bst;
  } else {
    const fresh = encounterBattle(world, id, seed); // fought by hand after all: from the start, same dice
    $('map').hidden = true;
    result = await playBattle(fresh, ctrl);
    $('map').hidden = false;
  }
  const survivors = (side: 0 | 1) => result.stacks.filter(s => s.side === side).map(s => s.count);
  const won = result.winner === 0;
  const events = resolveBattle(world, won, survivors(0), survivors(1));
  const good = ctrl[0] !== 'human' && ctrl[1] === 'human' ? !won : won; // told from the player's side
  view.float(good ? 'Victory' : 'Defeat', at, good ? 0x8fd07a : 0xf0a06a);
  for (const ev of events) {
    if (ev.type === 'level' && control[ev.player] === 'human') { sfx.fanfare(); const lh = heroById(world, ev.hero); if (lh) view.float(`${lh.hero.name}: level ${ev.level}!`, lh.hero.tile, 0xf2d68c); }
  }
}

function autoResolve(bst: BattleState): BattleState {
  begin(bst);
  return fightOut(bst);
}

/** Both armies of a battle side by side, the player's first; after a battle, with what each stack lost. */
function armiesHtml(bst: BattleState, me: 0 | 1, after = false): string {
  return `<div class="armies">${([me, 1 - me] as (0 | 1)[]).map(side => {
    const rows = bst.stacks.filter(s => s.side === side).map(s => `<li class="${after && s.count === 0 ? 'gone' : ''}"><img src="${poseUrl(s.unit, after && s.count === 0 ? 'defeated' : 'ready')}" alt=""><b>${after ? s.count : s.startCount}</b><span>${UNITS[s.unit].name}${after && s.count < s.startCount ? `<small>lost ${s.startCount - s.count}</small>` : ''}</span></li>`).join('');
    const sd = bst.sides[side];
    return `<div><h3>${sd.hero.name}</h3><p class="muted">${[sd.name !== sd.hero.name ? sd.name : 'Not led by a hero', side === me ? 'You' : ''].filter(Boolean).join(' · ')}</p><ul>${rows}</ul></div>`;
  }).join('')}</div>`;
}

/** Before a battle against the AI: true if the player leaves it to their officers (the AI plays it out unseen). */
function choosesOfficers(bst: BattleState, me: 0 | 1): Promise<boolean> {
  const power = (side: number) => armyPower(bst.stacks.filter(s => s.side === side).map(s => ({ unit: s.unit, count: s.count })));
  const r = power(1 - me) / Math.max(1, power(me));
  const odds = r < 0.5 ? 'The enemy is much weaker than your army.' : r < 0.85 ? 'The enemy is weaker than your army.' : r < 1.2 ? 'The two sides are about even.' : r < 2 ? 'The enemy is stronger than your army.' : 'The enemy is far stronger than your army.';
  const walls = bst.walls ? (me === 1 ? ' Your troops fight from behind the walls.' : ' They fight from behind their walls, which count for more than their numbers.') : '';
  const el = openDlg(`<h2>${me === 0 ? 'To arms' : 'You are attacked'}</h2><p>${odds}${walls}</p>${armiesHtml(bst, me)}
    <div class="choices two" data-must><button class="choice primary" id="fightSelf"><b>Lead the battle</b><span>Give the orders yourself</span></button>
    <button class="choice" id="fightAuto"><b>Leave it to your officers</b><span>Fought out at once. You see the result before you accept it.</span></button></div>`);
  return answer(el, { fightSelf: false, fightAuto: true });
}

/** The result of a battle left to the officers: true if the player accepts it, false to lead the battle after all. */
function acceptsResult(bst: BattleState, me: 0 | 1): Promise<boolean> {
  const title = bst.winner === me ? 'Victory' : bst.winner === 'draw' ? 'A draw' : 'Defeat';
  const el = openDlg(`<h2>${title}</h2><p>Your officers fought for ${bst.round} round${bst.round === 1 ? '' : 's'}.</p>${armiesHtml(bst, me, true)}
    <div class="choices two" data-must><button class="choice primary" id="resultOk"><b>Accept</b><span>Back to the map</span></button>
    <button class="choice" id="resultRedo"><b>Lead it yourself</b><span>Fight this battle from the start instead</span></button></div>`);
  return answer(el, { resultOk: true, resultRedo: false });
}

/** Wait for one of a dialog's buttons (by id) and close it. */
function answer(el: HTMLElement, buttons: Record<string, boolean>): Promise<boolean> {
  return new Promise(res => {
    for (const [id, value] of Object.entries(buttons)) $(id).onclick = () => { closeDlg(); sfx.click(); res(value); };
    el.querySelector<HTMLButtonElement>('.choice.primary')?.focus();
  });
}

async function aiTurn() {
  busy = true;
  await playAiTurn(world, {
    managed: render,
    moved: async (id, from, ev) => { await animate(world.turn, id, from, ev); render(); await new Promise(res => setTimeout(res, 150)); },
    fight: async () => { await fight(); render(); },
  });
  render();
  busy = false;
  if (world.winner !== null) return finish();
  await nextTurn();
}

async function nextTurn() {
  if (busy) return;
  planned = null;
  view.showPath(null, null, 0);
  closeRecruit();
  closeDlg();
  hideMorning();
  const ending = world.turn;
  if (control[ending] === 'human') reports[ending] = { income: {}, week: false, owned: new Map(world.objects.map(o => [o.id, o.owner ?? null])), heroes: world.players[ending].heroes.map(h => h.id) };
  if (coach && control[ending] === 'human') coachFinish();
  noteEvents(endTurn(world));
  const hot = control[0] === 'human' && control[1] === 'human';
  render();
  if (world.winner !== null) return finish();
  if (hot) await passScreen();
  if (humanTurn()) {
    save(); // autosave at the start of each human turn
    view.centerOn(homeTile());
    showMorning(world.turn);
    await levelUps();
  }
  if (!humanTurn()) await aiTurn();
}

function passScreen(): Promise<void> {
  const el = $('pass');
  const pl = world.players[world.turn];
  el.innerHTML = `<div class="card"><h2>${pl.name}</h2><p>Week ${weekOf(world.day)}, day ${dayOfWeek(world.day)}. Pass the screen to the ${pl.name} player.</p><button class="choice primary" id="passGo"><b>Begin turn</b><span>${hero()?.name ?? 'Your towns'} await${hero() ? 's' : ''} orders</span></button></div>`;
  el.hidden = false;
  return new Promise(res => { $('passGo').onclick = () => { el.hidden = true; render(); res(); }; });
}

function finish() {
  const humansWon = control.map((c, i) => (c === 'human' ? i : -1)).filter(i => i >= 0);
  music.play(humansWon.length !== 1 || humansWon[0] === world.winner ? 'victory' : 'defeat');
  try { localStorage.removeItem(AUTOSAVE_KEY); } catch { /* ignore */ }
  const el = $('end');
  const w = world.winner!;
  const humans = control.map((c, i) => (c === 'human' ? i : -1)).filter(i => i >= 0);
  const title = humans.length === 1 ? (humans[0] === w ? 'Victory' : 'Defeat') : `${world.players[w].name} Win`;
  const when = `week ${weekOf(world.day)}, day ${dayOfWeek(world.day)}`;
  const how = world.winReason === 'routes' ? `${world.players[w].name} held the river routes for ${routeDaysToWin(world)} days and control the trade (${when}).`
    : world.winReason === 'elimination' ? `${world.players[(w + 1) % 2].name} have no heroes and no towns left (${when}).`
    : `${world.players[w].name} took the enemy town in ${when}.`;
  el.style.backgroundImage = `url(${asset(`scenes/${humans.length !== 1 || humans[0] === w ? 'K-06' : 'K-07'}.webp`)})`;
  const camp = world.chapter != null && control[0] === 'human' && control[1] === 'ai' ? storedCampaign() : null;
  if (camp && camp.chapter === world.chapter) return finishChapter(camp, title, how);
  el.innerHTML = `<div class="card"><h2>${title}</h2><p>${how}</p>
    <div class="choices"><button class="choice primary" id="endMenu"><b>Main menu</b><span>Play again</span></button></div></div>`;
  el.hidden = false;
  $('endMenu').onclick = () => { el.hidden = true; $('map').hidden = true; exitToMenu(); };
}

// ------------------------------------------------------------------ the campaign: chapter cards

const CAMPAIGN_KEY = 'rivers-and-crowns-campaign';

/** The campaign in progress in this browser, or null. */
export function storedCampaign(): CampaignState | null {
  try {
    const c = JSON.parse(localStorage.getItem(CAMPAIGN_KEY) ?? 'null') as CampaignState | null;
    return c && typeof c.chapter === 'number' && FACTION_IDS.includes(c.faction) && !campaignDone(c) ? c : null;
  } catch { return null; }
}
function storeCampaign(c: CampaignState | null) {
  try { if (c && !campaignDone(c)) localStorage.setItem(CAMPAIGN_KEY, JSON.stringify(c)); else localStorage.removeItem(CAMPAIGN_KEY); } catch { /* best-effort */ }
}

/** One line on what a hero carries into a chapter: name, level, skills and troops. */
function carryText(faction: string, c: Carry): string {
  const name = ROSTER[faction]?.find(d => d.id === c.id)?.name ?? 'Your hero';
  const skills = Object.entries(c.skills).map(([k, l]) => `${SKILLS[k]?.name ?? k} ${'I'.repeat(Math.min(3, l))}`).join(', ');
  const troops = c.army.map(a => `${a.count} ${UNITS[a.unit]?.name ?? a.unit}`).join(', ');
  return `<b>${name}</b> comes with you: level ${c.level}${skills ? ` (${skills})` : ''}${troops ? `, bringing ${troops}` : ''}.`;
}

/** The card before a chapter: its story, the rival and the hero carried in. Begin starts it. */
export function openChapter(c: CampaignState, play: PlayBattle, onExit: () => void) {
  storeCampaign(c);
  const ch = CAMPAIGN.chapters[c.chapter];
  const el = $('end');
  el.style.backgroundImage = `url(${asset(`scenes/${c.chapter === 1 ? 'K-02' : c.chapter === 2 ? 'K-03' : 'K-01'}.webp`)})`;
  el.innerHTML = `<div class="card chapter"><p class="kicker">${CAMPAIGN.name} · Chapter ${c.chapter + 1} of ${CAMPAIGN.chapters.length}</p><h2>${ch.name}</h2>
    <p>${ch.intro}</p>
    <p>You play the ${factionName(c.faction)} against the ${factionName(chapterRival(c))} AI (${DIFFICULTY_NAME[c.difficulty]}) on ${scenarioOf(ch.scenario).name}.</p>
    ${c.carry ? `<p>${carryText(c.faction, c.carry)}</p>` : ''}
    <div class="choices"><button class="choice primary" id="chapGo"><b>Begin</b><span>${ch.name}</span></button>
    <button class="choice" id="chapMenu"><b>Main menu</b><span>The campaign waits on the title screen</span></button></div></div>`;
  el.hidden = false;
  $('chapGo').onclick = () => { el.hidden = true; void startCampaign(['human', 'ai'], play, onExit, chapterWorld(c, Date.now() % 100000)); };
  $('chapMenu').onclick = () => { el.hidden = true; onExit(); };
}

/** The end of a campaign chapter: on to the next one (carrying the best hero), or try this one again. */
function finishChapter(c: CampaignState, title: string, how: string) {
  const el = $('end');
  const won = world.winner === 0;
  const ch = CAMPAIGN.chapters[c.chapter];
  const next = won ? advance(c, world) : c;
  storeCampaign(next);
  const done = campaignDone(next);
  const nextCh = CAMPAIGN.chapters[next.chapter];
  el.innerHTML = `<div class="card chapter"><p class="kicker">${CAMPAIGN.name} · Chapter ${c.chapter + 1} of ${CAMPAIGN.chapters.length}</p>
    <h2>${won ? (done ? 'The campaign is won' : `${ch.name}: won`) : title}</h2><p>${how}</p>
    ${won ? `<p>${ch.won}</p>` : '<p>Try the chapter again: you start it as you did before.</p>'}
    ${won && !done && next.carry ? `<p>${carryText(c.faction, next.carry)}</p>` : ''}
    <div class="choices">${done ? '' : `<button class="choice primary" id="chapNext"><b>${won ? `Chapter ${next.chapter + 1}: ${nextCh.name}` : 'Try again'}</b><span>Against the ${factionName(chapterRival(next))} AI</span></button>`}
    <button class="choice${done ? ' primary' : ''}" id="endMenu"><b>Main menu</b><span>${done ? 'Play again' : 'The campaign waits on the title screen'}</span></button></div></div>`;
  el.hidden = false;
  const next$ = document.getElementById('chapNext');
  if (next$) next$.onclick = () => { $('map').hidden = true; openChapter(next, playBattle, exitToMenu); };
  $('endMenu').onclick = () => { el.hidden = true; $('map').hidden = true; exitToMenu(); };
}

// ------------------------------------------------------------------ dialogs: level-up, village, exchange

function openDlg(html: string) {
  const el = $('dlg');
  el.innerHTML = `<div class="card dlgcard">${html}</div>`;
  el.hidden = false;
  return el;
}
function closeDlg() { $('dlg').hidden = true; }

/** Ask the human to pick a skill for every level their heroes have gained. */
async function levelUps() {
  if (!humanTurn()) return;
  for (const h of [...world.players[world.turn].heroes]) {
    while (h.pendingSkills.length) {
      const pair = h.pendingSkills[0];
      const card = (s: string) => {
        const lv = (h.skills[s] ?? 0) + 1;
        return `<button class="choice skillpick" data-skill="${s}"><img src="${skillIcon(s)}" alt=""><b>${SKILLS[s].name} ${lv > 1 ? ['', 'I', 'II', 'III'][lv] : ''}</b><span>${SKILLS[s].text[Math.min(lv, MAX_SKILL_LEVEL) - 1]}</span></button>`;
      };
      const el = openDlg(`<div class="lvlhead"><img src="${portraitUrl(h)}" alt=""><div><h2>${h.name} reaches level ${h.level - h.pendingSkills.length + 1}</h2><p class="muted">Choose a skill.</p></div></div>
        <div class="choices two">${pair.map(card).join('')}</div>`);
      sfx.fanfare();
      await new Promise<void>(res => el.querySelectorAll<HTMLButtonElement>('[data-skill]').forEach(b => b.onclick = () => { chooseSkill(world, h.id, b.dataset.skill!); sfx.click(); res(); }));
    }
  }
  closeDlg();
  render();
}

function openVillage(villageId: string) {
  const v = world.objects.find(o => o.id === villageId);
  const offer = villageOffer(world, villageId, world.turn);
  if (!v || !offer) return;
  const pl = world.players[world.turn];
  const reason = (r: string) => (r ? `<small class="muted">${r}</small>` : '');
  const allyName = offer.ally != null ? world.players[offer.ally].name : null;
  const stock = Object.entries(offer.stock).map(([u, n]) => {
    const c = unitCost(u), afford = Math.min(n, Math.floor(pl.resources.coin / c));
    return `<div class="rrow"><img src="${poseUrl(u, 'ready')}" alt=""><div><b>${UNITS[u].name}</b><span>${c} coin each · ${n} available</span></div>
      <button class="btn" data-vu="${u}" data-n="1" ${afford >= 1 && offer.heroHere ? '' : 'disabled'}>+1</button><button class="btn" data-vu="${u}" data-n="${afford}" ${afford >= 1 && offer.heroHere ? '' : 'disabled'}>All (${afford})</button></div>`;
  }).join('');
  const card = (title: string, text: string, o: { cost: Partial<Record<Res, number>>; available: boolean; reason: string }, kind: string, label: string) =>
    `<div class="bcard"><div><b>${title}</b><span>${text}</span><div class="costs">${costHtml(o.cost)}</div>${reason(o.reason)}</div>
      <button class="btn${o.available ? ' cmd' : ''}" data-va="${kind}" ${o.available ? '' : 'disabled'}>${label}</button></div>`;
  const until = (day: number) => (day >= world.day ? ` Active to day ${dayOfWeek(day)}.` : '');
  const cards = [
    offer.alliance && card('Alliance', `Warriors to recruit each week, and the ${offer.kind.name}'s eyes on the land around it.`, offer.alliance, 'alliance', 'Sign'),
    offer.guides && card('Guides', `Forest costs no more than open ground for all your heroes until the week ends.${until(offer.guides.activeUntil)}`, offer.guides, 'guides', 'Hire'),
    offer.boatmen && card('Boatmen', `Boats cost nothing at the landings, and every boat moves faster on the water, until the week ends.${until(offer.boatmen.activeUntil)}`, offer.boatmen, 'boatmen', 'Hire'),
    offer.contract && card('Fur contract', `Pay now; the traders send ${costHtml({ coin: Math.round((CONTRACT_INCOME.coin ?? 0) * (isWinter(world) ? WINTER_FURS : 1)) })} every day for ${offer.contract.days} days.${offer.contract.activeUntil >= world.day ? ` Running to day ${offer.contract.activeUntil}.` : ''}`, offer.contract, 'contract', 'Sign'),
    offer.scouts && card('Scouts', 'Their scouts map the land all around the post for you, once.', offer.scouts, 'scouts', 'Hire'),
    ...(offer.trade ? offer.trade.deals.map(dl => `<div class="bcard"><div><b>Trade</b><span>Once a week.</span><div class="costs">${costHtml(dl.give)} → ${costHtml(dl.get)}</div>${reason(offer.trade!.reason)}</div>
      <button class="btn" data-vt="${dl.id}" ${offer.trade!.available && dl.affordable ? '' : 'disabled'}>Trade</button></div>`) : []),
  ].filter(Boolean).join('');
  const stance = allyName ? `The ${offer.kind.name} is allied to <b>${allyName}</b>.` : offer.alliance ? `The ${offer.kind.name} keeps its own counsel. Its people will hear an offer.` : `${offer.kind.about}: they deal with anyone who pays.`;
  const el = openDlg(`<div class="townhead"><h2>${v.name}</h2><div class="mapres">${resBar(pl.resources)}</div><button class="btn" id="vClose">Leave</button></div>
    <img class="vilpic" src="${asset(`sprites/${v.sprite}.webp`)}" alt="">
    <p>${stance}${offer.discount ? ` <span class="ok">Diplomacy: ${Math.round(offer.discount * 100)}% off agreements.</span>` : ''}</p>
    <div class="bgrid">${cards}</div>
    ${stock ? `<h3 class="sidehead">Warriors of the ${offer.kind.name}</h3>${stock}` : ''}
    ${offer.heroHere ? '' : `<p class="muted">Bring a hero to the ${offer.kind.name} to deal with it.</p>`}`);
  const again = () => { render(); openVillage(villageId); };
  el.querySelectorAll<HTMLButtonElement>('[data-va]').forEach(b => b.onclick = () => { if (signAgreement(world, villageId, b.dataset.va as AgreementKind)) sfx.coins(); again(); });
  el.querySelectorAll<HTMLButtonElement>('[data-vt]').forEach(b => b.onclick = () => { if (signAgreement(world, villageId, 'trade', b.dataset.vt as TradeDeal)) sfx.coins(); again(); });
  el.querySelectorAll<HTMLButtonElement>('[data-vu]').forEach(b => b.onclick = () => { if (recruitAtVillage(world, villageId, b.dataset.vu!, Number(b.dataset.n))) sfx.coins(); again(); });
  $('vClose').onclick = () => { closeDlg(); render(); };
}

/** What a choice costs and gives, for its button. */
function choiceHtml(c: SiteChoice, item: string | undefined, troops: { unit: string; count: number } | undefined): string {
  const cost = [c.cost ? costHtml(c.cost) : '', c.day ? 'the rest of the day' : ''].filter(Boolean);
  const gain = [
    c.give ? costHtml(c.give) : '', c.xp ? `${c.xp} experience` : '', c.item && item ? 'a piece of equipment' : '',
    troops ? `${troops.count} ${UNITS[troops.unit].name}` : '', c.reveal === 'foe' ? 'sight of the rival town' : c.reveal ? 'the land around on your map' : '', c.rest ? 'a full day\'s movement back' : '',
  ].filter(Boolean);
  return `${cost.length ? `<span class="gives"><i>Costs</i> ${cost.join(', ')}</span>` : ''}<span class="gives"><i>Gives</i> ${gain.join(', ')}</span>`;
}

/** A place with a choice: its story, the two things a hero can do there, or walking on (it waits for the next visit). */
function openSite(siteId: string) {
  const o = world.objects.find(x => x.id === siteId), h = hero();
  const offer = o && h && siteOffer(world, siteId, world.turn, h);
  if (!o?.event || !h || !offer) return;
  const ev = EVENTS[o.event];
  const el = openDlg(`<div class="sitecard"><img class="sitepic" src="${asset(`sprites/${o.sprite}.webp`)}" alt=""><div><h2>${ev.name}</h2><p>${ev.text}</p></div></div>
    <div class="choices two">${offer.map((x, i) => `<button class="choice" data-site="${i}" ${x.available ? '' : 'disabled'}><b>${x.choice.label}</b>${choiceHtml(x.choice, x.item, x.troops)}${x.reason ? `<span>${x.reason}</span>` : ''}</button>`).join('')}</div>
    <div class="choices"><button class="choice" id="siteLeave"><b>Walk on</b><span>You can come back, unless someone else gets here first</span></button></div>`);
  el.querySelectorAll<HTMLButtonElement>('[data-site]').forEach(b => b.onclick = async () => {
    const r = chooseAtSite(world, siteId, h.id, Number(b.dataset.site));
    if (!r) return;
    sfx.coins();
    const got = offer[Number(b.dataset.site)].item && ev.choices[Number(b.dataset.site)].item ? h.items![h.items!.length - 1] : null;
    render();
    const done = openDlg(`<div class="sitecard">${got ? `<img class="sitepic" src="${asset(`sprites/${ITEMS[got].sprite}.webp`)}" alt="">` : `<img class="sitepic" src="${asset(`sprites/${o.sprite}.webp`)}" alt="">`}<div><h2>${got ? ITEMS[got].name : ev.name}</h2><p>${got ? `${ITEMS[got].text}.` : r.text}</p></div></div>
      <div class="choices"><button class="choice primary" id="siteOk"><b>March on</b></button></div>`);
    await answer(done, { siteOk: true });
    await levelUps();
  });
  $('siteLeave').onclick = () => { closeDlg(); sfx.click(); render(); };
}

function openExchange(aId: string, bId: string) {
  const a = heroById(world, aId)!.hero, b = heroById(world, bId)!.hero;
  const row = (h: HeroState, other: HeroState) => {
    const slots = h.army.map((s, i) => {
      const can = h.army.length > 1 || s.count > 1;
      return `<div class="aslot"><img src="${poseUrl(s.unit, 'ready')}" alt=""><b>${s.count}</b><span>${UNITS[s.unit].name}</span>
        <button class="btn" data-from="${h.id}" data-to="${other.id}" data-i="${i}" data-c="${h.army.length > 1 ? s.count : s.count - 1}" ${can ? '' : 'disabled'}>${h === a ? 'Give ↓' : 'Give ↑'}</button>
        ${s.count > 1 ? `<button class="btn" data-from="${h.id}" data-to="${other.id}" data-i="${i}" data-c="${Math.floor(s.count / 2)}">Half</button>` : ''}</div>`;
    }).join('');
    return slots + Array.from({ length: Math.max(0, MAX_STACKS - h.army.length) }, () => '<div class="aslot empty"></div>').join('');
  };
  const kit = (h: HeroState, other: HeroState) => (h.items?.length ? `<div class="items give">${h.items.map(id => `<button class="item" data-item="${id}" data-giver="${h.id}" data-taker="${other.id}" title="${ITEMS[id].name}: ${ITEMS[id].text}. Click to give it to ${other.name}">${itemImg(id)}<span>${ITEMS[id].name}<small>${ITEMS[id].text}</small></span></button>`).join('')}</div>` : '');
  const el = openDlg(`<div class="townhead"><h2>Exchange</h2><button class="btn" id="xClose">Done</button></div>
    <div class="armyrow"><h3>${a.name}</h3><div class="aslots">${row(a, b)}</div>${kit(a, b)}</div>
    <div class="armyrow"><h3>${b.name}</h3><div class="aslots">${row(b, a)}</div>${kit(b, a)}</div>
    <p class="muted">A hero must keep at least one figure.${a.items?.length || b.items?.length ? ' Click a piece of equipment to hand it over.' : ''}</p>`);
  el.querySelectorAll<HTMLButtonElement>('[data-item]').forEach(btn => btn.onclick = () => {
    if (swapItem(world, btn.dataset.giver!, btn.dataset.taker!, btn.dataset.item!)) sfx.click();
    render(); openExchange(aId, bId);
  });
  el.querySelectorAll<HTMLButtonElement>('[data-from]').forEach(btn => btn.onclick = () => {
    if (swapArmies(world, btn.dataset.from!, btn.dataset.to!, Number(btn.dataset.i), Number(btn.dataset.c))) sfx.click();
    render(); openExchange(aId, bId);
  });
  $('xClose').onclick = () => { closeDlg(); render(); };
}

// ------------------------------------------------------------------ town screen

let townTab: 'build' | 'recruit' | 'army' | 'heroes' = 'build';
const layerCache: Record<string, null | { size: [number, number]; draw_order: string[]; layers: Record<string, { left: number; top: number; width: number; replaces?: string; adds_to?: string }> }> = {};

/** The town layers of a faction, or null while its town painting does not exist yet. */
async function townLayers(faction: string) {
  if (!(faction in layerCache)) {
    try {
      const r = await fetch(asset(`towns/${faction}/layers.json`));
      const j = r.ok ? await r.json() : null;
      layerCache[faction] = j && j.layers ? j : null;
    } catch { layerCache[faction] = null; }
  }
  return layerCache[faction];
}

/** The town painting with every standing building drawn on the empty base. */
async function townPicture(o: WObject): Promise<string> {
  const L = await townLayers(o.faction!);
  const defs = BUILDINGS[o.faction!].buildings;
  if (!L) { // no painting for this faction yet: the first faction's empty town with the buildings listed on it
    const home = (await townLayers(FACTION_IDS[0]))!;
    const names = (o.built ?? []).map(id => defs[id]?.name).filter(Boolean).map(n => `<span class="muted" style="background:#0b1428c0;padding:2px 8px;border-radius:4px;margin:2px">${n}</span>`).join('');
    return `<div class="townpic" style="aspect-ratio:${home.size[0]}/${home.size[1]}"><img class="base" src="${asset(`towns/${FACTION_IDS[0]}/base.webp`)}" alt="${o.name}">
      <div style="position:absolute;left:0;right:0;bottom:0;padding:8px;text-align:center"><p class="muted" style="margin:0 0 4px">The town painting for ${factionName(o.faction!)} is still being made. Standing: ${names || 'nothing yet'}</p></div></div>`;
  }
  const built = new Set(o.built ?? []);
  const show = new Set<string>();
  for (const id of built) {
    const d = defs[id];
    if (!d) continue;
    if (d.replaces) { show.delete(defs[d.replaces].layer); show.add(d.layer); }
    else if (!(defs[id] && [...built].some(b => defs[b]?.replaces === id))) show.add(d.layer);
    if (d.adds) show.add(defs[d.adds].layer);
  }
  if (built.size >= 4) show.add('townsfolk');
  const order = [...L.draw_order];
  for (const k of Object.keys(L.layers)) if (!order.includes(k)) {
    const lay = L.layers[k];
    const anchor = lay.replaces ?? lay.adds_to;
    order.splice(anchor ? order.indexOf(anchor) + (lay.adds_to ? 1 : 0) : order.length, 0, k);
  }
  const imgs = order.filter(k => show.has(k) && L.layers[k]).map(k => {
    const v = L.layers[k];
    return `<img src="${asset(`towns/${o.faction}/${k}.webp`)}" alt="" style="left:${v.left * 100}%;top:${v.top * 100}%;width:${v.width * 100}%">`;
  });
  return `<div class="townpic" style="aspect-ratio:${L.size[0]}/${L.size[1]}"><img class="base" src="${asset(`towns/${o.faction}/base.webp`)}" alt="${o.name}">${imgs.join('')}</div>`;
}


async function openTown(townId: string) {
  const town = world.objects.find(o => o.id === townId);
  if (!town || !town.stock || town.owner !== world.turn) return;
  music.play(factionOf(town.faction).music.town, factionOf(null).music.town);
  const pl = world.players[world.turn];
  // the hero at the gate: the selected one if it is there, else any of yours there
  const atGate = pl.heroes.filter(h => townHere(world, world.turn, h)?.id === townId);
  const gateHero = atGate.find(h => h === hero()) ?? atGate[0];
  const heroHere = !!gateHero;
  const el = $('recruit');
  const defs = BUILDINGS[town.faction!].buildings;
  const cost = costHtml;
  const buildList = Object.entries(defs).map(([id, d]) => {
    const why = cannotBuild(world, town.id, id);
    const built = why === 'Built';
    return `<div class="bcard${built ? ' built' : ''}"><div><b>${d.name}</b><span>${d.text}</span><div class="costs">${built ? '<em>Built</em>' : cost(d.cost)}</div></div>
      ${built ? '' : `<button class="btn${why ? '' : ' cmd'}" data-b="${id}" ${why ? 'disabled' : ''} title="${why}">${why || 'Build'}</button>`}</div>`;
  }).join('');
  const recruitList = Object.keys(town.stock).map(u => {
    const n = town.stock![u], c = unitCost(u);
    const afford = Math.min(n, Math.floor(pl.resources.coin / c));
    return `<div class="rrow"><img src="${poseUrl(u, 'ready')}" alt=""><div><b>${UNITS[u].name}</b><span>${UNITS[u].job} · ${c} coin each · ${n} available</span></div>
      <button class="btn" data-u="${u}" data-n="1" ${afford >= 1 ? '' : 'disabled'}>+1</button><button class="btn" data-u="${u}" data-n="${afford}" ${afford >= 1 ? '' : 'disabled'}>All (${afford})</button></div>`;
  }).join('') + '<p class="muted">Recruits join the town garrison. Your hero collects them at the gate (Army tab).</p>';
  const garrison = garrisonOf(town), heroArmy = gateHero?.army ?? [];
  const stackRow = (army: { unit: string; count: number }[], side: 'garrison' | 'hero') => {
    const slots = army.map((a, i) => {
      const can = heroHere && !(side === 'hero' && heroArmy.length === 1);
      return `<div class="aslot"><img src="${poseUrl(a.unit, 'ready')}" alt=""><b>${a.count}</b><span>${UNITS[a.unit].name}</span>
        <button class="btn" data-x="${side}" data-i="${i}" data-c="${a.count}" ${can ? '' : 'disabled'}>${side === 'garrison' ? 'To hero ↓' : 'To garrison ↑'}</button>
        ${a.count > 1 ? `<button class="btn" data-x="${side}" data-i="${i}" data-c="${Math.floor(a.count / 2)}" ${heroHere ? '' : 'disabled'}>Half</button>` : ''}</div>`;
    }).join('');
    return slots + Array.from({ length: Math.max(0, MAX_STACKS - army.length) }, () => '<div class="aslot empty"></div>').join('');
  };
  const armyTab = `<div class="armyrow"><h3>Garrison of ${town.name}</h3><div class="aslots">${stackRow(garrison, 'garrison')}</div></div>
    ${atGate.length > 1 ? `<div class="tabs">${atGate.map(h => `<button class="btn${h === gateHero ? ' armed' : ''}" data-gh="${h.id}">${h.name}</button>`).join('')}</div>` : ''}
    <div class="armyrow"><h3>${gateHero ? gateHero.name : 'No hero at the gate'}</h3><div class="aslots">${gateHero ? stackRow(heroArmy, 'hero') : ''}</div></div>
    <p class="muted">${heroHere ? 'Move troops between the garrison and your hero. The garrison defends the town if it is attacked; an empty town is taken without a fight.' : 'A hero must be at the town gate to exchange troops.'}</p>`;
  const price = hireCost(world, world.turn);
  const pool = heroPool(world, world.turn);
  const hireWhy = pl.heroes.length >= MAX_HEROES ? `You already have ${MAX_HEROES} heroes` : town.hiredDay === world.day ? 'One hire per town a day' : pl.resources.coin < price ? 'Cannot afford it' : '';
  const heroesTab = `<div class="bgrid">${pool.map(d => `<div class="bcard"><img class="hirepic" src="${portraitUrl(d)}" alt=""><div><b>${d.name}</b><span>${d.title} · ${SKILLS[d.skill]?.name ?? ''}</span>
      <span>⚔ ${d.attack} · ⛨ ${d.defense} · ✦ ${d.command}</span><div class="costs">${costHtml({ coin: price })}</div></div>
      <button class="btn${hireWhy ? '' : ' cmd'}" data-hire="${d.id}" ${hireWhy ? 'disabled' : ''} title="${hireWhy}">${hireWhy || 'Hire'}</button></div>`).join('') || '<p class="muted">Every hero of your people is already in the field.</p>'}</div>
    <p class="muted">A new hero arrives with a small band of troops and can move at once. Up to ${MAX_HEROES} heroes.</p>`;
  el.innerHTML = `<div class="towncard">
    <div class="townhead"><h2>${town.name}</h2><div class="mapres">${RESOURCES.map(r => `<span><img src="${asset(`sprites/${RES_ICON[r]}.webp`)}" alt="${r}">${pl.resources[r].toLocaleString('en-US')}</span>`).join('')}</div>
      <button class="btn" id="rClose">Back to the map</button></div>
    ${await townPicture(town)}
    <div class="tabs">${(['build', 'recruit', 'army', 'heroes'] as const).map(t => `<button class="btn${townTab === t ? ' armed' : ''}" data-tab="${t}">${t === 'build' ? 'Build' : t === 'recruit' ? 'Recruit' : t === 'army' ? 'Army' : 'Heroes'}</button>`).join('')}
      <span class="muted">One building a day. New recruits gather each week.</span></div>
    <div class="tabbody">${townTab === 'build' ? `<div class="bgrid">${buildList}</div>` : townTab === 'recruit' ? recruitList : townTab === 'army' ? armyTab : heroesTab}</div></div>`;
  el.hidden = false;
  const again = () => { render(); void openTown(townId); };
  el.querySelectorAll<HTMLButtonElement>('[data-u]').forEach(b => b.onclick = () => { if (recruit(world, townId, b.dataset.u!, Number(b.dataset.n))) { sfx.coins(); if (coach) coach.recruited = true; } again(); });
  el.querySelectorAll<HTMLButtonElement>('[data-b]').forEach(b => b.onclick = () => { if (build(world, townId, b.dataset.b!)) sfx.build(); again(); });
  el.querySelectorAll<HTMLButtonElement>('[data-x]').forEach(b => b.onclick = () => { transfer(world, townId, b.dataset.x as 'garrison' | 'hero', Number(b.dataset.i), Number(b.dataset.c), gateHero?.id); again(); });
  el.querySelectorAll<HTMLButtonElement>('[data-gh]').forEach(b => b.onclick = () => { selectHero(world, b.dataset.gh!); again(); });
  el.querySelectorAll<HTMLButtonElement>('[data-hire]').forEach(b => b.onclick = () => { if (hireHero(world, townId, b.dataset.hire!)) { sfx.fanfare(); const nh = world.players[world.turn].heroes.at(-1)!; selectHero(world, nh.id); } again(); });
  el.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach(b => b.onclick = () => { townTab = b.dataset.tab as typeof townTab; void openTown(townId); });
  $('rClose').onclick = closeRecruit;
}

function closeRecruit() { $('recruit').hidden = true; if (world && !$('map').hidden) playMap(); }

// ------------------------------------------------------------------ morning report

/** Add a day's income and a new week's recruits to the reports waiting for each human player. */
function noteEvents(events: WorldEvent[]) {
  for (const e of events) {
    if (e.type !== 'day') continue;
    reports.forEach((r, p) => {
      if (!r) return;
      for (const [k, n] of Object.entries(e.income[p] ?? {})) r.income[k as Res] = (r.income[k as Res] ?? 0) + (n ?? 0);
      if (dayOfWeek(world.day) === 1) r.week = true;
    });
  }
}

function hideMorning() { document.getElementById('morning')?.remove(); }

/** The start of a human turn: what came in, what changed hands, which enemies are in sight. */
function showMorning(p: number) {
  const r = reports[p];
  reports[p] = null;
  if (!r) return;
  const lines: string[] = [];
  const inc = RESOURCES.filter(k => r.income[k]).map(k => `<span class="cost"><img src="${asset(`sprites/${RES_ICON[k]}.webp`)}" alt="${k}">+${r.income[k]}</span>`).join('');
  if (inc) lines.push(`<li><b>Income</b> ${inc}</li>`);
  if (world.winterFrom && world.day === world.winterFrom) lines.push('<li><b>Winter:</b> the first snow has fallen. The fords are frozen and easy to cross, and boats stop at the ice. Marches are a tenth shorter, and fields yield half.</li>');
  else if (world.winterFrom && world.winterFrom - world.day === 3) lines.push('<li><b>Hard frost:</b> winter is three days off. The fords will freeze.</li>');
  if (r.week) lines.push('<li><b>A new week:</b> fresh recruits gather in your towns.</li>');
  for (const o of world.objects) {
    const before = r.owned.get(o.id);
    if (before === p && o.owner !== p && o.owner != null) lines.push(`<li class="bad"><b>Lost:</b> ${world.players[o.owner].name} took the ${o.name}.</li>`);
  }
  const fallen = r.heroes.filter(id => !world.players[p].heroes.some(h => h.id === id));
  for (const id of fallen) lines.push(`<li class="bad"><b>Defeated:</b> ${heroName(id)} was beaten in the field.</li>`);
  const home = homeTown(world, p);
  const ours = armyPower(world.players[p].heroes.reduce<{ unit: string; count: number }[]>((a, h) => a.concat(h.army), []));
  for (const e of seenEnemies(world, p).sort((a, b) => b.power - a.power).slice(0, 3)) {
    const d = home ? Math.max(Math.abs(e.hero.tile[0] - home.tile[0]), Math.abs(e.hero.tile[1] - home.tile[1])) : 99;
    const size = e.power > ours * 1.2 ? 'a strong army' : e.power < ours * 0.6 ? 'a small band' : 'an army like yours';
    lines.push(`<li${d <= 8 ? ' class="bad"' : ''}><b>In sight:</b> ${e.hero.name} (${world.players[e.player].name}), ${size}${d <= 8 && home ? `, ${d} tiles from ${home.name}` : ''}. <button class="btn link" data-look="${e.hero.tile[0]},${e.hero.tile[1]}">Show</button></li>`);
  }
  if (!lines.length) lines.push('<li class="muted">A quiet night. Nothing to report.</li>');
  hideMorning();
  const el = document.createElement('div');
  el.id = 'morning';
  el.className = 'morning';
  el.innerHTML = `<h3>Week ${weekOf(world.day)} · Day ${dayOfWeek(world.day)}: the morning's news</h3><ul>${lines.join('')}</ul><button class="btn cmd" id="mOk">To work</button>`;
  $('mapstage').parentElement!.appendChild(el);
  el.querySelectorAll<HTMLButtonElement>('[data-look]').forEach(b => b.onclick = () => { const [x, y] = b.dataset.look!.split(',').map(Number); view.centerOn([x, y]); });
  $('mOk').onclick = hideMorning;
}

const heroName = (id: string) => world.players.flatMap(pl => pl.heroes).find(h => h.id === id)?.name ?? id;

// ------------------------------------------------------------------ hotkeys

let hotkeys = false;
/** H (or Tab) next hero, T town, Space march the planned route, E end turn, Esc close a dialog. Arrow keys and WASD scroll (MapView). */
function installHotkeys() {
  if (hotkeys) return;
  hotkeys = true;
  addEventListener('keydown', ev => {
    if (!world || $('map').hidden || ev.ctrlKey || ev.metaKey || ev.altKey) return;
    if ((ev.target as HTMLElement)?.closest('input, textarea, select')) return;
    const k = ev.key.toLowerCase();
    if (k === 'escape') {
      if (!$('recruit').hidden) { ev.preventDefault(); closeRecruit(); render(); }
      else if (!$('dlg').hidden && !$('dlg').querySelector('[data-skill], [data-must]')) { ev.preventDefault(); closeDlg(); render(); }
      else hideMorning();
      return;
    }
    if (!$('saves').hidden || !$('recruit').hidden || !$('dlg').hidden || !$('pass').hidden || !humanTurn() || busy) return;
    if (k === 'h' || k === 'tab') { ev.preventDefault(); nextHero(); }
    else if (k === 't') { ev.preventDefault(); const t = townForKey(); if (t) { sfx.click(); void openTown(t.id); } }
    else if (k === 'e') { ev.preventDefault(); void nextTurn(); }
    else if (k === ' ' && planned) { ev.preventDefault(); const path = planned.path; planned = null; view.showPath(null, null, 0); view.markTarget(null); void walk(path); }
  });
}

/** The next hero after the selected one, those with movement left first. */
function nextHero() {
  const pl = world.players[world.turn];
  if (!pl.heroes.length) return;
  const order = pl.heroes.map((_, i) => pl.heroes[(pl.active + 1 + i) % pl.heroes.length]);
  pickHero((order.find(h => h.mp >= 20) ?? order[0]).id);
}

/** The town the T key opens: the one the selected hero stands at, else your first town. */
function townForKey(): WObject | undefined {
  const h = hero();
  return (h && townHere(world, world.turn, h)) || world.objects.find(o => o.type === 'town' && o.owner === world.turn && !o.gone);
}

// ------------------------------------------------------------------ first-turn coach

const builtOf = (p: number) => world.objects.filter(o => o.type === 'town' && o.owner === p).reduce((n, o) => n + (o.built?.length ?? 0), 0);
const minesOf = (p: number) => world.objects.filter(o => o.type === 'mine' && o.owner === p).length;
const humanSeat = () => control.indexOf('human');

function coachStart() {
  const p = humanSeat();
  return { built: builtOf(p), mines: minesOf(p), moved: false, recruited: false };
}

/** The nearest unclaimed mine (not a river post) the human's selected hero can reach, for the coach to point at. */
function coachMine(): WObject | undefined {
  const p = humanSeat();
  if (world.turn !== p || !hero()) return undefined;
  const cands = world.objects.filter(o => o.type === 'mine' && o.owner == null && !o.gone && !ROUTE_OBJECTS.includes(o.id));
  const dist = (o: WObject) => { const r = findPath(world, p, o.tile); return r ? r.cost[r.cost.length - 1] : Infinity; };
  return cands.map(o => ({ o, d: dist(o) })).filter(x => isFinite(x.d)).sort((a, b) => a.d - b.d)[0]?.o;
}

function renderCoach() {
  const old = document.getElementById('coach');
  if (!coach || world.winner !== null) { old?.remove(); return; }
  const p = humanSeat();
  if (world.players[p].heroes.some(h => h.mp < maxMove(world, p, h))) coach.moved = true;
  const steps = [
    { done: coach.moved, text: 'Move a hero: click a tile to see the route, click it again (or press Space) to march. H picks the next hero.' },
    { done: minesOf(p) > coach.mines, text: 'Claim a mine: march onto one to fly your flag. It pays every morning.', look: 'mine' },
    { done: coach.recruited, text: 'Recruit: open your town (T), Recruit tab. Your hero collects the troops at the gate.', look: 'town' },
    { done: builtOf(p) > coach.built, text: 'Build: in the town, Build tab. One building a day.', look: 'town' },
    { done: false, text: 'End the day (E). In the morning you hear what came in overnight.' },
  ];
  const cur = steps.findIndex(s => !s.done);
  const html = `<div class="coachhead"><b>Your first day</b><button class="btn link" id="coachSkip">Skip</button></div><ol>${steps.map((s, i) => `<li class="${s.done ? 'done' : i === cur ? 'cur' : ''}">${s.text}${i === cur && s.look ? ` <button class="btn link" data-coach="${s.look}">Show me</button>` : ''}</li>`).join('')}</ol>`;
  const el = old ?? document.createElement('div');
  el.id = 'coach';
  el.className = 'coach';
  if (el.innerHTML !== html) el.innerHTML = html;
  if (!old) $('mapstage').parentElement!.appendChild(el);
  el.querySelector<HTMLButtonElement>('#coachSkip')!.onclick = () => { coachFinish(); render(); };
  el.querySelectorAll<HTMLButtonElement>('[data-coach]').forEach(b => b.onclick = () => {
    const o = b.dataset.coach === 'mine' ? coachMine() : homeTown(world, p);
    if (!o) return;
    view.centerOn(o.tile);
    view.markTarget(o.type === 'town' ? townFootprint(o) : [o.tile], ACTION_COLOR.capture, o.tile);
  });
}

function coachFinish() {
  coach = null;
  document.getElementById('coach')?.remove();
  try { localStorage.setItem(COACH_KEY, '1'); } catch { /* ignore */ }
}

// test hook for automated playtests
(window as unknown as { __map: unknown }).__map = {
  get world() { return world; },
  get busy() { return busy; },
  walkTo: async (t: Tile) => { const r = findPath(world, world.turn, t); if (r) await walk(r.path); },
  select: (id: string) => pickHero(id),
  openTown: (id: string) => openTown(id),
  openVillage: (id: string) => openVillage(id),
  openSite: (id: string) => openSite(id),
  save: () => save(),
  screenOf: (t: Tile) => { const r = $('mapstage').getBoundingClientRect(), p = view.tileToScreen(t); return { x: r.left + p.x, y: r.top + p.y + 24 }; },
  nextTurn: () => nextTurn(),
  coach: () => coach,
};
