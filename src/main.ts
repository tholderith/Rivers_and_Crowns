import { type BattleCursor, battleCursor } from './ui/battleCursors';
import './ui/style.css';
import {
  ABILITIES, type Ability, type Action, type BattleState, type SideIndex, type Stack, abilityUsable, commandsOf, hasActed, slipHexes, act, activeStack,
  alive, engagedBy, battleInfo, begin, canFire, createBattle, firePositions, has, isCover, isShooter, preview,
  reachable, stackAt, unitOf, UNITS, moraleOf, canDig, inShallows, isWallHex, isWoods, onRampart,
} from './sim/battle';
import { chooseAbility, chooseAction, fightOut } from './sim/ai';
import { type Hex, distance, fromKey, key, neighbors, same } from './sim/hex';
import { BattleView, center } from './render/battleView';
import { asset, loadBattleTextures, poseUrl, portraitUrl } from './render/assets';
import { startCampaign, savedCampaign, continueCampaign, loadGame, storedCampaign, openChapter, savedChapter } from './ui/mapScreen';
import { CAMPAIGN, newCampaign } from './sim/campaign';
import { type Difficulty, DIFFICULTIES, DIFFICULTY_NAME as DIFF_NAME } from './sim/mapAi';
import { type GameOptions, SCENARIOS, scenarioOf } from './sim/world';
import { openSaves } from './ui/savesDialog';
import { music, mountMusicControl } from './audio/music';
import { DEFAULT_FACTIONS, FACTIONS, FACTION_IDS, factionColor, factionName } from './data/factions';
import { initPwa, mountPwa, pwaSlot } from './pwa';

type Controller = 'human' | 'ai';
const [WEST, EAST] = DEFAULT_FACTIONS;
const BATTLE = 'forest-edge';
const TRAITS: Record<string, string> = {
  musket: 'Musket: must reload after firing',
  skirmish: 'Skirmish: may move 2 hexes and fire',
  drilled: 'Drilled: may move 2 hexes while reloading',
  woodland: 'Woodland: moves through woods at full speed',
  rapid: 'Bow: shoots every turn, never reloads',
  ambush: 'Ambush: +25% damage firing from woods',
  charge: 'Charge: +25% damage after moving 3+ hexes',
  platoon: 'Platoon fire: +25% damage when firing without moving this turn',
  grapeshot: 'Grapeshot: also hits enemies next to the target',
  colours: 'Colours: neighbours never falter, +1 morale',
  inspire: 'Inspire: neighbours get +1 attack and morale',
  bayonet: 'Bayonet: full strength in melee',
  heavy: 'Heavy: cannot enter woods',
};

const $ = (id: string) => document.getElementById(id)!;
let st: BattleState;
let view: BattleView;
let control: [Controller, Controller] = ['human', 'ai'];
let busy = false;
let armed: Ability | null = null;
let hover: Hex | null = null;
let retreatArmed = false;
let finishArmed = false;
let finishing = false; // Finish battle was confirmed: the AI plays out both sides at once
let seed = Date.now() % 100000;

// ------------------------------------------------------------------ campaign rival's difficulty, remembered in this browser

const DIFF_KEY = 'rivers-and-crowns-difficulty';
const DIFF_TEXT: Record<Difficulty, string> = {
  easy: 'The rival starts short of timber, iron and provisions and only fights with a big edge.',
  normal: 'An even start. The rival fights once it has a clear edge.',
  hard: 'The rival starts with extra coin, iron and provisions and fights at a slimmer edge.',
};
function storedDifficulty(): Difficulty {
  try {
    const v = localStorage.getItem(DIFF_KEY) as Difficulty | null;
    return v && DIFFICULTIES.includes(v) ? v : 'normal';
  } catch { return 'normal'; }
}
let difficulty: Difficulty = storedDifficulty();

// ------------------------------------------------------------------ the scenario a new game plays, remembered in this browser

const SCEN_KEY = 'rivers-and-crowns-scenario';
let scenario = (() => { try { return scenarioOf(localStorage.getItem(SCEN_KEY) ?? undefined).id; } catch { return 'basin'; } })();

// ------------------------------------------------------------------ how a new game is laid out, remembered in this browser

const SETUP_KEY = 'rivers-and-crowns-setup';
const setup: { layout: 'drawn' | 'fresh'; season: 'turns' | 'autumn' } = { layout: 'drawn', season: 'turns' };
try { const s = JSON.parse(localStorage.getItem(SETUP_KEY) ?? '{}'); if (s.layout === 'fresh') setup.layout = 'fresh'; if (s.season === 'autumn') setup.season = 'autumn'; } catch { /* the defaults */ }
const options = (): GameOptions => ({ shuffle: setup.layout === 'fresh', winter: setup.season === 'turns' });
const SETUP_TEXT = {
  drawn: 'Mines, guards and finds stand where the map was drawn.', fresh: 'Mines, guards and finds are laid out afresh for this game, as far from each side as before.',
  turns: 'Winter comes in week 3: the fords freeze.', autumn: 'It stays autumn throughout.',
};

/** A row of buttons of which one is chosen: clicks and arrow keys move the choice. `attr` is the data attribute each value is in. */
function radioRow<T extends string>(el: HTMLElement, attr: string, values: T[], get: () => T, set: (v: T) => void) {
  const buttons = () => [...el.querySelectorAll<HTMLButtonElement>(`[data-${attr}]`)];
  const show = () => buttons().forEach(b => {
    const on = b.dataset[attr] === get();
    b.setAttribute('aria-checked', String(on));
    b.tabIndex = on ? 0 : -1;
  });
  const pick = (v: T) => { set(v); show(); };
  for (const b of buttons()) {
    b.onclick = () => pick(b.dataset[attr] as T);
    b.onkeydown = e => {
      const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
      if (!step) return;
      e.preventDefault();
      const next = values[(values.indexOf(get()) + step + values.length) % values.length];
      pick(next);
      buttons().find(x => x.dataset[attr] === next)?.focus();
    };
  }
  show();
}

// ------------------------------------------------------------------ start

function startScreen() {
  music.play('title');
  const el = $('start');
  el.style.backgroundImage = `url(${asset('scenes/K-01.webp')})`;
  el.hidden = false;
  const saved = savedCampaign();
  const camp = storedCampaign();
  const resumable = camp && savedChapter() !== camp.chapter ? camp : null; // a chapter in play resumes from Continue
  el.innerHTML = `<div class="card">
    <h1>Rivers &amp; Crowns</h1>
    ${pwaSlot()}
    <div class="sidepick camppick">
      <span class="lbl">Campaign: ${CAMPAIGN.name}</span>
      <p class="hint">${CAMPAIGN.blurb}</p>
      <label>Your faction
        <select id="campFac" aria-label="Campaign faction">${FACTION_IDS.map(f => `<option value="${f}"${f === (camp?.faction ?? WEST) ? ' selected' : ''}>${FACTIONS[f].name}</option>`).join('')}</select>
      </label>
      <button class="choice${saved || resumable ? '' : ' primary'}" id="campGo"><b>Begin the campaign</b><span>Three chapters · the rivals play at <i class="campdiff"></i></span></button>
      ${resumable ? `<button class="choice${saved ? '' : ' primary'}" id="campResume"><b>Chapter ${resumable.chapter + 1}: ${CAMPAIGN.chapters[resumable.chapter].name}</b><span>Resume the ${FACTIONS[resumable.faction].name} campaign</span></button>` : ''}
    </div>
    <div class="diffpick scenpick">
      <span class="lbl" id="scenLbl">Scenario</span>
      <div class="seg" role="radiogroup" aria-labelledby="scenLbl">
        ${SCENARIOS.map(x => `<button type="button" role="radio" data-scen="${x.id}">${x.name}</button>`).join('')}
      </div>
    </div>
    <p id="scenText"></p>
    <div class="diffpick setuppick">
      <div class="pair"><span class="lbl" id="layLbl">Map</span><div class="seg" role="radiogroup" aria-labelledby="layLbl"><button type="button" role="radio" data-layout="drawn">As drawn</button><button type="button" role="radio" data-layout="fresh">Fresh layout</button></div></div>
      <div class="pair"><span class="lbl" id="seaLbl">Season</span><div class="seg" role="radiogroup" aria-labelledby="seaLbl"><button type="button" role="radio" data-season="turns">Autumn into winter</button><button type="button" role="radio" data-season="autumn">Autumn only</button></div></div>
      <span class="hint" id="setupHint"></span>
    </div>
    <div class="choices">
      ${saved ? `<button class="choice primary" id="contGame"><b>Continue</b><span>${saved}</span></button>` : ''}
      <button class="choice" data-camp="west"><b>New game: ${factionName(WEST)}</b><span>Against the ${factionName(EAST)} AI · <i class="campdiff"></i></span></button>
      <button class="choice" data-camp="east"><b>New game: ${factionName(EAST)}</b><span>Against the ${factionName(WEST)} AI · <i class="campdiff"></i></span></button>
      <button class="choice" data-camp="hotseat"><b>Hotseat game</b><span>Two players, one screen</span></button>
      <button class="choice" id="loadGame"><b>Saved games</b><span>Load, export or import a game</span></button>
    </div>
    <div class="diffpick">
      <span class="lbl" id="diffLbl">Rival AI</span>
      <div class="seg" role="radiogroup" aria-labelledby="diffLbl">
        ${DIFFICULTIES.map(d => `<button type="button" role="radio" data-diff="${d}">${DIFF_NAME[d]}</button>`).join('')}
      </div>
      <span class="hint" id="diffHint"></span>
    </div>
    <div class="sidepick">
      <span class="lbl">Custom game</span>
      ${(['West', 'East'] as const).map((side, i) => `<label>${side} start
        <select id="fac${i}" aria-label="${side} faction">${FACTION_IDS.map(f => `<option value="${f}"${f === DEFAULT_FACTIONS[i] ? ' selected' : ''}>${FACTIONS[f].name}</option>`).join('')}</select>
        <select id="ctl${i}" aria-label="${side} player"><option value="human"${i === 0 ? ' selected' : ''}>Human</option><option value="ai"${i === 1 ? ' selected' : ''}>AI</option></select>
      </label>`).join('')}
      <button class="choice" id="customGo"><b>Start custom game</b><span>Any AI side plays at <i class="campdiff"></i></span></button>
    </div>
    <p><b>Quick battle.</b> ${battleInfo(BATTLE).name}.</p>
    <div class="choices">
      <button class="choice" data-mode="west"><b>Play ${factionName(WEST)}</b><span>Against the ${factionName(EAST)} AI</span></button>
      <button class="choice" data-mode="east"><b>Play ${factionName(EAST)}</b><span>Against the ${factionName(WEST)} AI</span></button>
      <button class="choice" data-mode="hotseat"><b>Battle hotseat</b><span>Two players, one screen</span></button>
      <button class="choice" data-mode="watch"><b>Watch AI vs AI</b><span>See how a battle plays out</span></button>
    </div>
    <ul>
      <li>Click an enemy to shoot it, or to march up and attack it in melee.</li>
      <li>Muskets must <b>reload</b> after every shot. Bows never do. That pause is your opponent's chance to close in.</li>
      <li><b>Woods</b> halve incoming fire. Woodland units cross them at full speed. At a <b>ford</b> the shallows are slow to wade, and a unit standing in them takes a quarter more damage.</li>
      <li>On the map, look for <b>equipment</b> your heroes can carry, and for places with a choice to make.</li>
      <li>In a siege no one crosses the town's <b>walls</b>: the way in is the gate, or the gaps between palisaded strongpoints. Troops on the walls take half damage from fire (a third behind a stone rampart or fortified palisade) and from blows struck over the wall.</li>
      <li>Your hero's <b>Command</b> points pay for Rally, Coordinated Volley, Fieldworks and your faction's own command, one per round.</li>
      <li><b>Finish battle</b> hands the rest of a fight to the AI, which plays it out for both sides at once.</li>
    </ul>
    <p class="credits">Sound effects: “Oculus Audio Pack 01” by Oculus VR, LLC (CC BY 4.0); Kenney (CC0); Musket Mod by ewewukek (MIT/CC0). Details in assets/sfx/CREDITS.md.</p>
  </div>`;
  mountPwa();
  const showDifficulty = () => {
    el.querySelectorAll('.campdiff').forEach(i => { i.textContent = DIFF_NAME[difficulty]; });
    $('diffHint').textContent = DIFF_TEXT[difficulty];
  };
  radioRow(el, 'diff', DIFFICULTIES, () => difficulty, d => {
    difficulty = d;
    try { localStorage.setItem(DIFF_KEY, d); } catch { /* best-effort */ }
    showDifficulty();
  });
  showDifficulty();
  const showScenario = () => { const sc = scenarioOf(scenario); $('scenText').innerHTML = `<b>${sc.name}.</b> ${sc.blurb}`; };
  radioRow(el, 'scen', SCENARIOS.map(x => x.id), () => scenario, id => {
    scenario = id;
    try { localStorage.setItem(SCEN_KEY, id); } catch { /* best-effort */ }
    showScenario();
  });
  showScenario();
  const showSetup = () => { $('setupHint').textContent = `${SETUP_TEXT[setup.layout]} ${SETUP_TEXT[setup.season]}`; };
  const keepSetup = () => { try { localStorage.setItem(SETUP_KEY, JSON.stringify(setup)); } catch { /* best-effort */ } showSetup(); };
  radioRow(el, 'layout', ['drawn', 'fresh'], () => setup.layout, v => { setup.layout = v; keepSetup(); });
  radioRow(el, 'season', ['turns', 'autumn'], () => setup.season, v => { setup.season = v; keepSetup(); });
  showSetup();
  const cont = document.getElementById('contGame');
  if (cont) cont.onclick = () => { el.hidden = true; void continueCampaign(playBattle, startScreen).then(ok => { if (!ok) startScreen(); }); };
  $('loadGame').onclick = () => openSaves({ load: s => { el.hidden = true; void loadGame(s, playBattle, startScreen); } });
  $('campGo').onclick = () => { el.hidden = true; openChapter(newCampaign(($('campFac') as HTMLSelectElement).value, difficulty), playBattle, startScreen); };
  const resume = document.getElementById('campResume');
  if (resume && resumable) resume.onclick = () => { el.hidden = true; openChapter({ ...resumable, difficulty }, playBattle, startScreen); };
  el.querySelectorAll<HTMLButtonElement>('[data-camp]').forEach(b => b.addEventListener('click', () => {
    const m = b.dataset.camp!;
    const ctrl: [Controller, Controller] = m === 'west' ? ['human', 'ai'] : m === 'east' ? ['ai', 'human'] : ['human', 'human'];
    el.hidden = true;
    void startCampaign(ctrl, playBattle, startScreen, undefined, difficulty, undefined, scenario, options());
  }));
  $('customGo').onclick = () => {
    const pick = (id: string) => ($(id) as HTMLSelectElement).value;
    const ctrl: [Controller, Controller] = [pick('ctl0') as Controller, pick('ctl1') as Controller];
    el.hidden = true;
    void startCampaign(ctrl, playBattle, startScreen, undefined, difficulty, [pick('fac0'), pick('fac1')], scenario, options());
  };
  el.querySelectorAll<HTMLButtonElement>('[data-mode]').forEach(b => b.addEventListener('click', () => {
    const m = b.dataset.mode!;
    control = m === 'west' ? ['human', 'ai'] : m === 'east' ? ['ai', 'human'] : m === 'hotseat' ? ['human', 'human'] : ['ai', 'ai'];
    el.hidden = true;
    void newBattle();
  }));
}

async function newBattle() {
  seed += 1;
  await playBattle(createBattle(BATTLE, seed), control);
}

let battleDone: ((s: BattleState) => void) | null = null;

/** Show the battle screen for a prepared battle; resolves when the player leaves it. */
function playBattle(state: BattleState, ctrl: [Controller, Controller], campaign = state.battleId.startsWith('map-')): Promise<BattleState> {
  return new Promise(res => {
    battleDone = campaign ? res : null;
    void setupBattle(state, ctrl);
    if (!campaign) res(state);
  });
}

// dev builds only: lets a browser test open any prepared battle (a siege, say) on the real battle screen
if (import.meta.env.DEV) (window as unknown as { __playBattle?: typeof playBattle }).__playBattle = playBattle;

async function setupBattle(state: BattleState, ctrl: [Controller, Controller]) {
  music.play('battle');
  st = state;
  control = ctrl;
  $('game').hidden = false;
  $('stage').innerHTML = '';
  view = new BattleView();
  const tex = await loadBattleTextures(st.background, [...new Set(st.stacks.map(s => s.unit))], st.winter);
  await view.init($('stage'), tex, st.background, st.winter);
  view.build(st);
  view.onHover = onHover;
  view.onClick = onClick;
  armed = null;
  retreatArmed = finishArmed = finishing = false;
  busy = true;
  const events = begin(st);
  await view.play(st, events);
  view.banner('Round 1');
  busy = false;
  render();
  void loop();
}

// ------------------------------------------------------------------ turn loop

const isHumanTurn = () => { const s = activeStack(st); return !!s && control[s.side] === 'human' && st.winner === null; };
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms / view.speed));

async function apply(action: Action) {
  const events = act(st, action);
  await view.play(st, events);
}

async function loop() {
  while (st.winner === null && !busy) {
    const s = activeStack(st);
    if (!s) return;
    if (finishing) { fightOut(st); view.sync(st); break; }
    if (control[s.side] === 'human') { render(); return; }
    busy = true;
    render();
    await sleep(450);
    const ab = chooseAbility(st);
    if (ab) await apply(ab);
    await apply(chooseAction(st));
    busy = false;
  }
  render();
  if (st.winner !== null) endScreen();
}

async function submit(action: Action) {
  if (busy || !isHumanTurn()) return;
  busy = true;
  armed = null;
  retreatArmed = finishArmed = false;
  try {
    await apply(action);
  } catch (err) {
    st.log.push(`Can't do that: ${(err as Error).message}.`);
  }
  busy = false;
  render();
  void loop();
}

// ------------------------------------------------------------------ input

function withHex<T>(s: Stack, h: Hex, fn: () => T): T {
  const saved = s.hex;
  s.hex = h;
  try { return fn(); } finally { s.hex = saved; }
}

/** What clicking this hex would do for the active stack. */
function intent(h: Hex, px = 0, py = 0): { action: Action; label: string; detail?: string; cursor?: BattleCursor } | null {
  const s = activeStack(st);
  if (!s) return null;
  const t = stackAt(st, h);
  if (armed === 'rally') {
    return t && t.side === s.side ? { action: { type: 'ability', ability: 'rally', target: t.id }, label: `Rally ${unitOf(t).name}`, cursor: { kind: 'rally' } } : null;
  }
  if (armed === 'pressOn') {
    return t && t.side === s.side && hasActed(st, t) ? { action: { type: 'ability', ability: 'pressOn', target: t.id }, label: `${unitOf(t).name} act again`, cursor: { kind: 'rally' } } : null;
  }
  if (armed === 'slipAway') {
    return slipHexes(st).some(x => same(x, h)) ? { action: { type: 'ability', ability: 'slipAway', hex: h }, label: 'Slip away to here', detail: `${unitOf(s).name} still take their turn`, cursor: { kind: 'move' } } : null;
  }
  if (armed === 'fieldworks') {
    const ok = canDig(st, h) && alive(st).some(o => o.side === s.side && distance(o.hex, h) === 1);
    return ok ? { action: { type: 'ability', ability: 'fieldworks', hex: h }, label: 'Build fieldworks here', cursor: { kind: 'dig' } } : null;
  }
  if (t && t.side !== s.side) {
    if (isShooter(s) && canFire(st, s)) {
      const p = preview(st, s, t, true);
      const long = distance(s.hex, t.hex) > unitOf(s).range;
      const rampart = p.cover && onRampart(st, t.hex);
      const why = rampart ? 'Target is on the rampart: a third of the damage' : p.cover ? `Target is ${isWallHex(st, t.hex) ? 'behind the wall' : 'in cover'}: half damage` : undefined;
      return { action: { type: 'fire', target: t.id }, label: `Fire: about ${p.damage} damage, ${p.killed} fall`, detail: why ?? (long ? 'Long shot: half damage' : undefined), cursor: { kind: 'fire', bow: !has(s, 'musket'), half: !!p.cover || long, third: rampart } };
    }
    if (isShooter(s) && has(s, 'skirmish') && (s.loaded || !has(s, 'musket'))) {
      const spots = [...firePositions(st, s)].map(([k]) => fromKey(k)).filter(f => withHex(s, f, () => canFire(st, s)));
      spots.sort((a, b) => distance(a, s.hex) - distance(b, s.hex));
      if (spots.length) {
        const p = preview(st, s, t, true, spots[0]);
        return { action: { type: 'fire', target: t.id, from: spots[0] }, label: `Skirmish and fire: about ${p.damage} damage, ${p.killed} fall`, cursor: { kind: 'fire', bow: !has(s, 'musket'), half: !!p.cover || distance(spots[0], t.hex) > unitOf(s).range, third: p.cover && onRampart(st, t.hex) } };
      }
    }
    const reach = reachable(st, s);
    const spots = [s.hex, ...neighbors(t.hex)].filter(n => distance(n, t.hex) === 1 && reach.has(key(n)));
    if (!spots.length) return null;
    spots.sort((a, b) => {
      const ca = center(a), cb = center(b);
      return ((ca.x - px) ** 2 + (ca.y - py) ** 2) - ((cb.x - px) ** 2 + (cb.y - py) ** 2);
    });
    const from = spots.find(n => same(n, s.hex)) ?? spots[0];
    const moved = reach.get(key(from))!.cost;
    const p = preview(st, s, t, false, from, moved);
    const back = p.killed < t.count && !t.retaliated && !s.rush ? preview(st, t, s, false, t.hex) : null;
    const cf = center(from), ct = center(t.hex);
    const backText = back ? `They strike back for about ${Math.round(back.damage * (t.count - p.killed) / t.count)}` : 'No strike back';
    return { cursor: { kind: 'melee', angle: (Math.atan2(ct.y - cf.y, ct.x - cf.x) * 180) / Math.PI, half: p.cover }, action: { type: 'attack', target: t.id, from }, label: `${p.cover ? 'Storm the wall' : 'Attack'}: about ${p.damage} damage, ${p.killed} fall`, detail: p.cover ? `Over the wall: half damage. ${backText}` : backText };
  }
  if (!t) {
    const r = reachable(st, s).get(key(h));
    const coverText = onRampart(st, h) ? 'On the rampart: fire does a third of its damage' : isWallHex(st, h) ? 'Behind the wall: cover from fire' : st.works.includes(key(h)) ? 'Fieldworks: cover from fire' : isWoods(st, h) ? 'Woods: cover from fire' : inShallows(st, h) ? 'In the shallows: every hit on a unit here does a quarter more damage' : undefined;
    if (r && r.cost > 0) return { action: { type: 'move', to: h }, label: `Move here`, detail: coverText, cursor: { kind: 'move' } };
  }
  return null;
}

function onHover(h: Hex | null, x: number, y: number) {
  hover = h;
  const tip = $('tip');
  const it = h && isHumanTurn() && !busy ? intent(h, x, y) : null;
  if (it) {
    const rect = (view.app.canvas as HTMLCanvasElement).getBoundingClientRect();
    const field = tip.parentElement!.getBoundingClientRect();
    const k = rect.width / 1600;
    tip.style.left = `${rect.left - field.left + x * k}px`;
    tip.style.top = `${rect.top - field.top + y * k}px`;
    tip.innerHTML = `${it.label}${it.detail ? `<small>${it.detail}</small>` : ''}`;
    tip.hidden = false;
  } else tip.hidden = true;
  const over = h ? stackAt(st, h) : undefined;
  const enemy = over && activeStack(st) && over.side !== activeStack(st)!.side;
  (view.app.canvas as HTMLCanvasElement).style.cursor = !isHumanTurn() || busy ? (busy ? 'wait' : '') : battleCursor(it?.cursor ?? (enemy || armed ? { kind: 'none' } : null));
  renderInfo(over ?? activeStack(st) ?? undefined);
  drawHighlights(it?.action);
}

function onClick(h: Hex, x: number, y: number) {
  if (!isHumanTurn() || busy) return;
  const it = intent(h, x, y);
  if (it) { $('tip').hidden = true; void submit(it.action); }
}

// ------------------------------------------------------------------ rendering

function drawHighlights(pending?: Action) {
  if (!view) return;
  const s = activeStack(st);
  if (!s || st.winner !== null) { view.highlight(st, {}); return; }
  const human = isHumanTurn() && !busy;
  const reach = human && !armed ? [...reachable(st, s).entries()].filter(([, r]) => r.cost > 0).map(([k]) => fromKey(k)) : [];
  const targets = human && !armed ? alive(st).filter(o => o.side !== s.side && intent(o.hex)).map(o => o.hex) : [];
  let pick: Hex[] = [];
  if (human && armed === 'rally') pick = alive(st).filter(o => o.side === s.side).map(o => o.hex);
  if (human && armed === 'pressOn') pick = st.stacks.filter(o => o.side === s.side && hasActed(st, o)).map(o => o.hex);
  if (human && armed === 'slipAway') pick = slipHexes(st);
  if (human && armed === 'fieldworks') pick = st.stacks.length ? allEmptyNearAllies(s.side) : [];
  let path: Hex[] | undefined;
  if (pending && (pending.type === 'move' || pending.type === 'attack' || pending.type === 'fire')) {
    const to = pending.type === 'move' ? pending.to : pending.from;
    if (to) path = reachable(st, s).get(key(to))?.path;
  }
  view.highlight(st, { active: s.hex, reachable: reach, targets, hover, path, pick });
}

function allEmptyNearAllies(side: SideIndex): Hex[] {
  const out = new Map<string, Hex>();
  for (const o of alive(st)) if (o.side === side) for (const n of neighbors(o.hex)) if (canDig(st, n)) out.set(key(n), n);
  return [...out.values()];
}

function heroCard(i: SideIndex) {
  const sd = st.sides[i];
  const s = activeStack(st);
  const el = $(`hero${i}`);
  el.className = `herocard${i === 1 ? ' right' : ''}${s && s.side === i ? ' turn' : ''}`;
  el.style.setProperty('--fc', factionColor(sd.faction));
  const pips = Array.from({ length: sd.hero.commandMax }, (_, k) => `<i class="${k < sd.hero.command ? '' : 'off'}"></i>`).join('');
  const pic = sd.hero.portrait.startsWith('U-') ? poseUrl(sd.hero.portrait, 'ready') : portraitUrl(sd.hero.portrait);
  el.innerHTML = `<img src="${pic}" alt="">
    <div><div class="nm">${sd.hero.name}</div><div class="fx">${sd.name} · ${control[i] === 'human' ? 'You' : 'AI'}</div>
    <div class="fx">Command<span class="pips">${pips}</span></div></div>`;
}

function render() {
  if (!st) return;
  heroCard(0);
  heroCard(1);
  const s = activeStack(st);
  $('round').textContent = st.winner !== null ? 'Battle over' : `Round ${st.round}${s ? ` · ${st.sides[s.side].name} to move` : ''}`;
  // queue
  const ids = [s?.id, ...st.queue].filter(Boolean).slice(0, 11) as string[];
  $('queue').innerHTML = ids.map((id, i) => {
    const o = st.stacks.find(x => x.id === id)!;
    const fc = factionColor(st.sides[o.side].faction);
    return `<div class="q${i === 0 ? ' now' : ''}" style="--fc:${fc}" title="${unitOf(o).name}"><img src="${poseUrl(o.unit, 'ready')}" alt="${unitOf(o).name}"><b>${o.count}</b></div>`;
  }).join('') + (st.queue.length < 10 ? '<span class="sep">Next round</span>' : '');
  // actions
  const human = isHumanTurn() && !busy;
  const canReload = !!s && has(s, 'musket') && !s.loaded && engagedBy(st, s).length === 0;
  $('actions').innerHTML = [
    `<button class="btn" data-a="reload" ${human && canReload ? '' : 'disabled'}>Reload</button>`,
    `<button class="btn" data-a="defend" ${human ? '' : 'disabled'}>Defend</button>`,
    `<button class="btn" data-a="wait" ${human && s && !s.waited ? '' : 'disabled'}>Wait</button>`,
    `<button class="btn warn" data-a="retreat" ${human ? '' : 'disabled'}>${retreatArmed ? 'Click again to retreat' : 'Retreat'}</button>`,
    `<button class="btn" data-a="finish" ${st.winner === null && !finishing ? '' : 'disabled'} title="The AI plays out the rest of the battle at once, for both sides">${finishing ? 'Finishing…' : finishArmed ? 'Click again to finish' : 'Finish battle'}</button>`,
    `<button class="btn" data-a="speed">Speed ${view.speed}×</button>`,
  ].join('');
  // the commands of the side to move, or of the player waiting for the AI
  const orders = human && s ? s.side : Math.max(0, control.indexOf('human'));
  $('abilities').innerHTML = commandsOf(st.sides[orders].faction).map(a => {
    const ok = human && !!s && abilityUsable(st, s.side, a);
    return `<button class="btn cmd${armed === a ? ' armed' : ''}" data-ab="${a}" title="${ABILITIES[a].text}" ${ok ? '' : 'disabled'}>${ABILITIES[a].name} <span class="c">◆${ABILITIES[a].cost}</span></button>`;
  }).join('');
  $('log').innerHTML = st.log.slice(-8).reverse().map(l => `<li>${l}</li>`).join('');
  renderInfo(s ?? undefined);
  drawHighlights();
}

function renderInfo(s?: Stack) {
  if (!s) { $('info').innerHTML = ''; return; }
  const u = unitOf(s);
  const status = [
    has(s, 'musket') ? (s.loaded ? 'Loaded' : 'Needs to reload') : '',
    s.wavering ? 'Wavering' : '', s.rallied > 0 ? 'Rallied' : '', s.rush ? 'Rushing: no strike back' : '', s.defending ? 'Defending' : '',
    isCover(st, s.hex) ? 'In cover' : '', inShallows(st, s.hex) ? 'Wading: takes a quarter more damage' : '', `Morale ${moraleOf(st, s) >= 0 ? '+' : ''}${moraleOf(st, s)}`,
  ].filter(Boolean).join(' · ');
  $('info').innerHTML = `<b>${u.name}</b> · ${s.count} of ${s.startCount} · ${st.sides[s.side].name}
    <div class="stats">Attack ${u.attack} · Defense ${u.defense} · Damage ${u.dmg[0]}–${u.dmg[1]} · Health ${u.hp} · Speed ${u.speed}${u.range ? ` · Range ${u.range}` : ' · Melee'}</div>
    <div class="tr">${u.traits.map(t => TRAITS[t]).join(' · ')}</div><div class="stats">${status}</div>`;
}

document.addEventListener('click', e => {
  const b = (e.target as HTMLElement).closest('button');
  if (!b || !st) return;
  const s = activeStack(st);
  if (b.dataset.a === 'speed') { view.speed = view.speed === 1 ? 2 : view.speed === 2 ? 4 : 1; render(); return; }
  if (b.dataset.a === 'finish') {
    if (st.winner !== null || finishing) return;
    if (!finishArmed) { finishArmed = true; render(); return; }
    finishing = true;
    render();
    void loop(); // does nothing while a move is being shown: the turn loop picks it up after that
    return;
  }
  if (!s || !isHumanTurn() || busy) return;
  if (b.dataset.a === 'reload') void submit({ type: 'reload' });
  if (b.dataset.a === 'defend') void submit({ type: 'defend' });
  if (b.dataset.a === 'wait') void submit({ type: 'wait' });
  if (b.dataset.a === 'retreat') { if (retreatArmed) void submit({ type: 'retreat' }); else { retreatArmed = true; render(); } }
  if (b.dataset.ab) {
    const a = b.dataset.ab as Ability;
    if (!ABILITIES[a].pick) void abilityNow({ type: 'ability', ability: a });
    else { armed = armed === a ? null : a; render(); }
  }
});

async function abilityNow(action: Action) {
  if (busy) return;
  busy = true;
  armed = null;
  try { await apply(action); } catch (err) { st.log.push(`Can't do that: ${(err as Error).message}.`); }
  busy = false;
  render();
  if (finishing) void loop();
}

// ------------------------------------------------------------------ end

function endScreen() {
  const el = $('end');
  const w = st.winner;
  const humanSides = control.map((c, i) => (c === 'human' ? i : -1)).filter(i => i >= 0);
  const won = typeof w === 'number' && humanSides.includes(w);
  music.play(won || humanSides.length !== 1 ? 'victory' : 'defeat');
  const title = w === 'draw' ? 'A Draw' : humanSides.length === 1 ? (won ? 'Victory' : 'Defeat') : `${st.sides[w as number].name} Win`;
  el.style.backgroundImage = `url(${asset(`scenes/${won || humanSides.length !== 1 ? 'K-06' : 'K-07'}.webp`)})`;
  const losses = st.sides.map((sd, i) => {
    const mine = st.stacks.filter(s => s.side === i);
    const lost = mine.reduce((n, s) => n + s.startCount - s.count, 0), total = mine.reduce((n, s) => n + s.startCount, 0);
    return `<li>${sd.name}: lost ${lost} of ${total}</li>`;
  }).join('');
  const buttons = battleDone
    ? `<button class="choice primary" data-end="continue"><b>Continue</b><span>Back to the map</span></button>`
    : `<button class="choice primary" data-end="again"><b>Fight again</b><span>Same sides, new dice</span></button>
       <button class="choice" data-end="menu"><b>Main menu</b><span>Choose sides</span></button>`;
  el.innerHTML = `<div class="card"><h2>${title}</h2><p>The battle lasted ${st.round} round${st.round === 1 ? '' : 's'}.</p><ul>${losses}</ul><div class="choices">${buttons}</div></div>`;
  el.hidden = false;
  el.querySelectorAll<HTMLButtonElement>('[data-end]').forEach(b => b.addEventListener('click', () => {
    el.hidden = true;
    if (b.dataset.end === 'continue') { $('game').hidden = true; const done = battleDone; battleDone = null; done?.(st); return; }
    $('game').hidden = true;
    if (b.dataset.end === 'again') void newBattle(); else startScreen();
  }));
}

// test hook: lets automated playtests drive the game the same way a click would
(window as unknown as { __rc: unknown }).__rc = { get st() { return st; }, submit, chooseAction: () => chooseAction(st), isHumanTurn, get busy() { return busy; } };
void UNITS;
mountMusicControl();
$('game').hidden = true;
initPwa();
startScreen();
