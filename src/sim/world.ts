// The adventure map: heroes, movement points, days and weeks, resources, fog of war,
// mines, pickups and guards. Pure and deterministic like the battle rules. When a hero
// runs into guards, a town or another hero, the world records a pending battle; the
// game plays it with the battle rules and reports the result back with `resolveBattle`.
//
// Several heroes per player (HoMM II style), experience and skills, an independent
// village, a second victory condition (hold the river routes) and save/load.

import worldJson from '../data/world.json';
import lakeJson from '../data/maps/lake.json';
import scenariosJson from '../data/scenarios.json';
import buildingsJson from '../data/buildings.json';
import skillsJson from '../data/skills.json';
import { DEFAULT_FACTIONS, factionOf } from '../data/factions';
import { shuffleMap } from './shuffle';
import { type Field, layField } from './fields';
import communitiesJson from '../data/communities.json';
import { EVENTS, type Effect, ITEMS, ITEM_IDS, PLACES, type SiteChoice, eventsOf, itemSum } from './finds';
import { type ArmySetup, type BattleState, type Hero, type Trait, UNITS, battleInfo, createCustomBattle, fortify } from './battle';

export interface BuildingDef {
  name: string;
  layer: string;
  cost: Partial<Record<Res, number>>;
  text: string;
  dwelling?: string[];
  income?: Partial<Record<Res, number>>;
  needs?: string[];
  branch?: string;
  replaces?: string;
  adds?: string;
  walls?: number;
  move?: number;
  reveal?: number;
  growth?: number;
  built?: boolean;
}
export const BUILDINGS = buildingsJson as unknown as Record<string, { town: string; base: string[]; buildings: Record<string, BuildingDef> }>;

export type Res = 'coin' | 'timber' | 'iron' | 'provisions';
export const RESOURCES: Res[] = ['coin', 'timber', 'iron', 'provisions'];
export type Tile = [number, number];
export interface ArmyStack { unit: string; count: number }

// ------------------------------------------------------------------ skills

export interface SkillDef { name: string; values: number[]; hire?: number[]; text: string[] }
export const SKILLS = (skillsJson as unknown as { skills: Record<string, SkillDef> }).skills;
export const SKILL_IDS = Object.keys(SKILLS);
/** The AI's order of preference for skills it does not hold yet. */
export const SKILL_PRIORITY = (skillsJson as unknown as { priority: string[] }).priority;
export const MAX_SKILLS = 6;
export const MAX_SKILL_LEVEL = 3;

export interface WObject {
  id: string;
  type: 'town' | 'mine' | 'tower' | 'pickup' | 'guard' | 'village' | 'landing' | 'site';
  name?: string;
  faction?: string;
  kind?: string;
  tile: Tile;
  sprite: string;
  owner?: number | null; // villages: the allied player
  income?: Partial<Record<Res, number>>;
  give?: Partial<Record<Res, number>>;
  bonus?: 'command' | 'reveal';
  radius?: number;
  army?: ArmyStack[];
  stock?: Record<string, number>; // towns: units available to recruit this week; village: warriors for the ally
  built?: string[]; // towns: buildings standing
  builtDay?: number; // towns: the day something was last built (one per day)
  hiredDay?: number; // towns: the day a hero was last hired here (one per day)
  gone?: boolean;
  flip?: boolean; // draw the sprite mirrored (landings: the jetty faces the water)
  watch?: string; // landings: the town (by id) that keeps a watch here; its owner sees every boat on the water
  community?: string; // villages: which kind of community (communities.json); none = a plain village
  fixed?: boolean; // stays put when a map is laid out afresh (the guards of a crossing)
  crop?: boolean; // mines: fields, which yield half in winter
  item?: string; // pickups: a piece of equipment lying here (equipment.json); '?' on a map: drawn for each game
  loot?: string[]; // guards: equipment they took from a hero they beat; whoever clears them gets it
  event?: string; // sites: what is found here (events.json), drawn for each game from the site's kind
  used?: boolean; // sites: someone has made the choice here; it is only scenery now
}

/** A hero as defined in world.json (the hire pool). */
export interface HeroDef {
  id: string;
  name: string;
  portrait: string;
  title: string;
  skill: string; // starting specialty
  lean: 'attack' | 'defense' | 'command'; // the stat that tends to rise on level up
  attack: number;
  defense: number;
  command: number;
  move: number;
}

export interface HeroState {
  id: string;
  name: string;
  portrait: string;
  sprite: string; // `heroes/<id>`
  title: string;
  lean: 'attack' | 'defense' | 'command';
  tile: Tile;
  home: Tile;
  mp: number;
  mpMax: number; // includes Logistics, excludes building bonuses
  moveBase: number; // before Logistics
  attack: number;
  defense: number;
  command: number;
  army: ArmyStack[];
  xp: number;
  level: number;
  skills: Record<string, number>; // skill id -> level 1..3
  pendingSkills: [string, string][]; // one pair of choices per level gained; the first is applied next
  afloat?: boolean; // in a boat hired at a landing: moves over water, and steps ashore anywhere
  items?: string[]; // equipment found on the map (equipment.json)
}

export interface PlayerState {
  faction: string;
  name: string;
  resources: Record<Res, number>;
  heroes: HeroState[]; // at most MAX_HEROES
  active: number; // index of the selected hero
  explored: string[]; // "c,r" of tiles this player has seen
  routeDays: number; // consecutive own turns that began holding all the route posts
  guidesUntil: number; // the village guides serve this player up to and including this day (0 = none)
  tradeWeek: number; // old saves: the week the player last traded with the village (now per community: traded)
  traded?: Record<string, number>; // community id -> the week the player last traded there
  boatmenUntil?: number; // hired boatmen serve this player up to and including this day
  contracts?: { from: string; until: number; income: Partial<Record<Res, number>> }[]; // fur contracts paying each day
  scouted?: string[]; // communities whose scouts have mapped the land for this player
}

export type Encounter =
  | { kind: 'guard'; attacker: string; object: string }
  | { kind: 'town'; attacker: string; object: string }
  | { kind: 'hero'; attacker: string; player: number; hero: string };

export type WinReason = 'town' | 'routes' | 'elimination';
/** How hard an AI player plays (see mapAi.ts). Ignored for human players. */
export type Difficulty = 'easy' | 'normal' | 'hard';

export interface WorldState {
  seed: number; // varies the AI's choices between games
  day: number;
  turn: number; // whose turn: player index
  players: PlayerState[];
  objects: WObject[];
  terrain: string[];
  encounter: Encounter | null; // a battle waiting to be fought
  winner: number | null;
  winReason: WinReason | null;
  log: string[];
  logFor?: number[]; // who each log line is for: a player, or -1 for everyone (missing in older saves: everyone)
  difficulty?: Difficulty[]; // per player; missing in older saves (= normal)
  map?: string; // which map (MAPS); missing in older saves (= basin)
  scenario?: string; // which scenario (SCENARIOS): its goals; missing in older saves (= basin)
  chapter?: number; // a chapter of the campaign (src/sim/campaign.ts), counted from 0; missing in a single game
  winterFrom?: number; // the day winter begins (0 or missing: never)
  shuffled?: boolean; // mines, guards and finds were laid out afresh for this game (src/sim/shuffle.ts)
}

export type WorldEvent =
  | { type: 'step'; player: number; hero: string; tile: Tile; afloat?: boolean }
  | { type: 'collect'; player: number; hero: string; object: string; text: string }
  | { type: 'flag'; player: number; hero: string; object: string }
  | { type: 'reveal'; player: number }
  | { type: 'town'; player: number; hero: string; object: string }
  | { type: 'village'; player: number; hero: string; object: string } // any community (a village, fishers, traders)
  | { type: 'site'; player: number; hero: string; object: string } // a place with a choice to make
  | { type: 'encounter'; player: number; encounter: Encounter }
  | { type: 'level'; player: number; hero: string; level: number }
  | { type: 'defeat'; player: number; hero: string }
  | { type: 'day'; day: number; income: Partial<Record<Res, number>>[] }
  | { type: 'turn'; player: number }
  | { type: 'winter' } // the first day of winter
  | { type: 'win'; player: number; how: WinReason };

export const TILE = 48;

// ------------------------------------------------------------------ maps and scenarios

/** A map: its painting, terrain grid, objects and the two start tiles. */
export interface MapDef { name: string; image: string; terrain: string[]; objects: WObject[]; players: { start: Tile }[] }
export const MAPS: Record<string, MapDef> = {
  basin: { ...(worldJson as unknown as MapDef), name: 'The River Basin' },
  lake: { ...(lakeJson as unknown as MapDef), name: 'The Lake Crossing' },
};
/** A scenario: a map, how the sides start and how a game is won. */
export interface Scenario {
  id: string;
  name: string;
  blurb: string;
  map: string;
  /** Heroes each side starts with (default 1): the next ones from the faction's hire pool, at the start tile's side. */
  heroes?: number;
  /** Objects (by id) that start in a side's hands: a village allied, a post held. */
  held?: Record<string, number>;
  /** Holding the route posts wins (default true), and for how many days (default ROUTE_DAYS). */
  routes?: boolean;
  routeDays?: number;
  /** Extra starting resources for each side, by seat. */
  bonus?: Partial<Record<Res, number>>[];
  /** The day winter begins (default WINTER_DAY). */
  winterDay?: number;
}
export const SCENARIOS = scenariosJson as unknown as Scenario[];
export const scenarioOf = (id = 'basin'): Scenario => SCENARIOS.find(s => s.id === id) ?? SCENARIOS[0];
export const mapOf = (st: WorldState): MapDef => MAPS[st.map ?? 'basin'] ?? MAPS.basin;
/** The painting under this world's map (a scenes/ image id; mapMask.json is keyed by it). */
export const mapImage = (st: WorldState): string => mapOf(st).image;
export const mapWidth = (st: WorldState): number => st.terrain[0].length;
export const mapHeight = (st: WorldState): number => st.terrain.length;
/** Days of holding every route post that win this game (0: the routes don't win here). */
export const routeDaysToWin = (st: WorldState): number => { const sc = scenarioOf(st.scenario); return sc.routes === false ? 0 : sc.routeDays ?? ROUTE_DAYS; };
/** Winter begins on this day (week 3) unless the scenario or the player says otherwise. */
export const WINTER_DAY = 15;
export const isWinter = (st: WorldState): boolean => !!st.winterFrom && st.day >= st.winterFrom;
/** What snow leaves of a hero's movement. */
export const SNOW_MOVE = 0.9;
/** Winter furs: contracts signed or running in winter pay this much more. */
export const WINTER_FURS = 1.5;

/** Add a line to the log: for player p alone, or for everyone (-1). */
function note(st: WorldState, p: number, text: string) {
  st.logFor = st.logFor ?? st.log.map(() => -1);
  st.log.push(text);
  st.logFor.push(p);
}
/** The last `n` log lines player p may read, newest first. */
export function logOf(st: WorldState, p: number, n: number): string[] {
  const out: string[] = [];
  for (let i = st.log.length - 1; i >= 0 && out.length < n; i--) if ((st.logFor?.[i] ?? -1) < 0 || st.logFor![i] === p) out.push(st.log[i]);
  return out;
}

const k = (t: Tile) => `${t[0]},${t[1]}`;
const sameTile = (a: Tile, b: Tile) => a[0] === b[0] && a[1] === b[1];
const cheb = (a: Tile, b: Tile) => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]));

/** The garrison a faction's town starts with (from the faction table). */
export const startGarrison = (faction: string): ArmyStack[] => factionOf(faction).garrison;
/** Units a faction's town grows per week (from the faction table). */
const growthOf = (faction: string): Record<string, number> => factionOf(faction).growth;
const TOWN_INCOME: Partial<Record<Res, number>> = { coin: 500 };

export const MAX_HEROES = 3;
export const HIRE_COST = 1500;
export const ROUTE_OBJECTS = ['ford-blockhouse', 'portage-camp', 'post-island'];
export const ROUTE_DAYS = 4;
export const VILLAGE_STOCK: Record<string, number> = { 'U-HD-01': 8, 'U-HD-02': 10 };
export const ALLIANCE_COST: Partial<Record<Res, number>> = { coin: 800, provisions: 10 };
export const GUIDES_COST: Partial<Record<Res, number>> = { coin: 300 };
export const TRADE_DEALS = {
  provisions: { give: { provisions: 10 }, get: { coin: 400 } },
  iron: { give: { coin: 300 }, get: { iron: 4 } },
  timber: { give: { coin: 300 }, get: { timber: 6 } },
} as const satisfies Record<string, { give: Partial<Record<Res, number>>; get: Partial<Record<Res, number>> }>;
export type TradeDeal = keyof typeof TRADE_DEALS;
export type AgreementKind = 'alliance' | 'trade' | 'guides' | 'boatmen' | 'contract' | 'scouts';
export const BOATMEN_COST: Partial<Record<Res, number>> = { coin: 200 };
/** Boatmen: boats are free and each water tile costs this much less, until the week ends. */
export const BOATMEN_SPEED = 3;
export const CONTRACT_COST: Partial<Record<Res, number>> = { coin: 600 };
/** A fur contract pays this every day for CONTRACT_DAYS days. */
export const CONTRACT_INCOME: Partial<Record<Res, number>> = { coin: 150 };
export const CONTRACT_DAYS = 7;
export const SCOUTS_COST: Partial<Record<Res, number>> = { coin: 250 };
/** How far around a community its scouts map the land. */
export const SCOUTS_RADIUS = 16;
/** A kind of independent community (src/data/communities.json): what it offers. */
export interface CommunityDef { name: string; about: string; agreements: AgreementKind[]; trade: TradeDeal[]; stock: Record<string, number> }
export const COMMUNITIES = Object.fromEntries(Object.entries(communitiesJson).filter(([id]) => !id.startsWith('_'))) as unknown as Record<string, CommunityDef>;
/** The kind of a community object (its `community` field; plain villages have none). */
export const communityOf = (o: WObject): CommunityDef => COMMUNITIES[o.community ?? 'village'] ?? COMMUNITIES.village;

export const ROSTER = (worldJson as unknown as { heroes: Record<string, HeroDef[]> }).heroes;

// ------------------------------------------------------------------ setup

const hash01 = (...parts: (string | number)[]): number => {
  let h = 2166136261;
  for (const c of parts.join('|')) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 2246822507) >>> 0;
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
};

export function makeHero(def: HeroDef, tile: Tile, army: ArmyStack[]): HeroState {
  const h: HeroState = {
    id: def.id, name: def.name, portrait: def.portrait, sprite: `heroes/${def.id}`, title: def.title, lean: def.lean,
    tile: [...tile] as Tile, home: [...tile] as Tile, mp: 0, mpMax: 0, moveBase: def.move * 10,
    attack: def.attack, defense: def.defense, command: def.command, army: army.map(a => ({ ...a })),
    xp: 0, level: 1, skills: { [def.skill]: 1 }, pendingSkills: [],
  };
  h.mpMax = maxMoveOf(h);
  h.mp = h.mpMax;
  return h;
}

/** Choices for a new game beyond sides and scenario. */
export interface GameOptions {
  /** Autumn turns to winter (default true). */
  winter?: boolean;
  /** Lay out mines, guards and finds afresh from the seed, within fair limits (default false: as the map was drawn). */
  shuffle?: boolean;
}

/** A piece of equipment no one has found and that isn't lying anywhere on the map (undefined when all are out). */
function unusedItem(st: WorldState, ...salt: (string | number)[]): string | undefined {
  const out = new Set([...st.objects.flatMap(o => [...(o.item && !o.gone ? [o.item] : []), ...(o.loot ?? [])]), ...st.players.flatMap(pl => pl.heroes.flatMap(h => h.items ?? []))]);
  const free = ITEM_IDS.filter(id => !out.has(id));
  return free[Math.floor(hash01(st.seed, 'item', ...salt) * free.length)];
}
/** Put a piece of equipment on the map in place of another (a campaign hero may bring one that lies there). */
export function rerollItem(st: WorldState, o: WObject) {
  o.item = undefined;
  layItem(o, unusedItem(st, o.id, 'again'));
}
function layItem(o: WObject, item: string | undefined) {
  if (!item) { o.gone = true; return; }
  o.item = item;
  o.sprite = ITEMS[item].sprite;
}

/** A new game. `factions` chooses the faction of each start (west, east; default DEFAULT_FACTIONS): the start
 * town, hero, army and resources follow it. Use mapAi's newWorld to also apply the AI difficulty's starting bonus. */
export function createWorld(seed = 1, difficulty?: Difficulty[], factions: readonly string[] = DEFAULT_FACTIONS, scenario = 'basin', options: GameOptions = {}): WorldState {
  const sc = scenarioOf(scenario);
  const wj = MAPS[sc.map];
  if (!wj) throw new Error(`Unknown map: ${sc.map}`);
  const fac = wj.players.map((_, i) => factions[i] ?? DEFAULT_FACTIONS[i]);
  fac.forEach(f => { if (!ROSTER[f] || !BUILDINGS[f]) throw new Error(`Unknown faction: ${f}`); });
  const st: WorldState = {
    seed, day: 1, turn: 0, terrain: [...wj.terrain], encounter: null, winner: null, winReason: null, log: [],
    map: sc.map, scenario: sc.id, winterFrom: options.winter === false ? 0 : sc.winterDay ?? WINTER_DAY,
    ...(difficulty ? { difficulty: [...difficulty] } : {}),
    objects: wj.objects.map(o => {
      const obj: WObject = { ...o, tile: [...o.tile] as Tile, owner: o.owner ?? null, army: o.army?.map(a => ({ ...a })), stock: o.stock ? { ...o.stock } : undefined };
      if (o.type === 'town') {
        if (o.owner != null && fac[o.owner]) { // a start town takes the chosen faction's name and look
          obj.faction = fac[o.owner];
          obj.name = factionOf(obj.faction).town.name;
          obj.sprite = factionOf(obj.faction).town.sprite;
        }
        obj.built = Object.entries(BUILDINGS[obj.faction!].buildings).filter(([, b]) => b.built).map(([id]) => id);
        obj.builtDay = 0;
        obj.hiredDay = 0;
        obj.stock = Object.fromEntries(available(obj).map(u => [u, growthOf(obj.faction!)[u]]));
      }
      return obj;
    }),
    players: wj.players.map((p, i) => ({
      faction: fac[i], name: factionOf(fac[i]).name, resources: { ...factionOf(fac[i]).startResources } as Record<Res, number>, explored: [],
      heroes: [makeHero(ROSTER[fac[i]][0], p.start, factionOf(fac[i]).startArmy)], active: 0,
      routeDays: 0, guidesUntil: 0, tradeWeek: 0, traded: {}, boatmenUntil: 0, contracts: [], scouted: [],
    })),
  };
  // this game's finds: which equipment lies where, and what waits at each place
  const drawn = new Set<string>();
  for (const o of st.objects) {
    if (o.item === '?') { o.item = undefined; layItem(o, unusedItem(st, o.id)); }
    if (o.type === 'site') {
      if (o.kind === '?') { // any kind that doesn't need a shore, each kind once before any comes twice
        const kinds = Object.keys(PLACES).filter(x => x !== 'canoe' && eventsOf(x).some(id => !drawn.has(id)));
        const fresh = kinds.filter(x => !st.objects.some(q => q !== o && q.type === 'site' && q.kind === x));
        const from = fresh.length ? fresh : kinds;
        o.kind = from[Math.floor(hash01(seed, 'place', o.id) * from.length)];
        o.sprite = PLACES[o.kind];
      }
      const pool = eventsOf(o.kind).filter(id => !drawn.has(id));
      o.event = pool[Math.floor(hash01(seed, 'event', o.id) * pool.length)];
      if (o.event) { drawn.add(o.event); o.name = EVENTS[o.event].name; } else o.used = true;
    }
  }
  if (options.shuffle) { shuffleMap(st); st.shuffled = true; }
  // the scenario's setup: more heroes, objects already held, extra resources
  st.players.forEach((pl, i) => {
    for (let n = 1; n < Math.min(MAX_HEROES, sc.heroes ?? 1); n++) {
      const def = ROSTER[pl.faction][n];
      const town = st.objects.find(o => o.type === 'town' && o.owner === i);
      const tile = def && town && freeTileNear(st, town);
      if (tile) pl.heroes.push(makeHero(def, tile, []));
    }
    if (sc.bonus?.[i]) addRes(pl, sc.bonus[i]);
  });
  for (const [id, p] of Object.entries(sc.held ?? {})) { const o = st.objects.find(x => x.id === id); if (o && p < st.players.length) o.owner = p; }
  st.players.forEach((pl, i) => { revealAround(st, i); pl.heroes.forEach(h => { h.mp = maxMove(st, i, h); }); }); // day 1 counts the town's movement buildings too
  return st;
}

// ------------------------------------------------------------------ heroes, skills, experience

/** The selected hero of a player (the current player by default). */
export const activeHero = (st: WorldState, p = st.turn): HeroState | undefined => st.players[p].heroes[st.players[p].active];

/** Find a hero anywhere on the map by id. */
export function heroById(st: WorldState, id: string): { player: number; hero: HeroState; index: number } | undefined {
  for (let player = 0; player < st.players.length; player++) {
    const index = st.players[player].heroes.findIndex(h => h.id === id);
    if (index >= 0) return { player, hero: st.players[player].heroes[index], index };
  }
  return undefined;
}

export const skillLevel = (hero: HeroState, skill: string): number => hero.skills[skill] ?? 0;
/** The numeric effect of a skill at the hero's level (0 if the hero lacks it). */
export const skillValue = (hero: HeroState, skill: string): number => {
  const l = skillLevel(hero, skill);
  return l > 0 ? SKILLS[skill].values[l - 1] : 0;
};

/** The best Diplomacy level among a player's heroes. */
const penDiscount = (pl: PlayerState): number => Math.max(0, ...pl.heroes.map(h => itemSum(h, 'discount')));
const diplomacyLevel = (pl: PlayerState): number => Math.max(0, ...pl.heroes.map(h => skillLevel(h, 'diplomacy')));
/** Discount on village agreements (0..0.6) from Diplomacy and a writing box. */
export const agreementDiscount = (st: WorldState, p: number): number => { const l = diplomacyLevel(st.players[p]); return Math.min(0.6, (l ? SKILLS.diplomacy.values[l - 1] : 0) + penDiscount(st.players[p])); };
/** Discount on hiring heroes (0..0.3) from Diplomacy. */
export const hireDiscount = (st: WorldState, p: number): number => { const l = diplomacyLevel(st.players[p]); return l ? SKILLS.diplomacy.hire![l - 1] : 0; };
/** What it costs this player to hire a hero. */
export const hireCost = (st: WorldState, p: number): number => Math.round(HIRE_COST * (1 - hireDiscount(st, p)));

const maxMoveOf = (h: HeroState) => Math.round(h.moveBase * (1 + skillValue(h, 'logistics')));
/** Reset a hero's movement allowance to full (after its skills changed outside the game, as a campaign carry does). */
export function refreshMove(h: HeroState) { h.mpMax = maxMoveOf(h); h.mp = h.mpMax; }
export const sightOf = (h: HeroState) => 8 + itemSum(h, 'sight') + (skillLevel(h, 'scouting') ? SKILLS.scouting.values[skillLevel(h, 'scouting') - 1] : 0);
/** Movement a hero gets at the start of its player's turn. */
export const maxMove = (st: WorldState, p: number, h: HeroState) =>
  Math.round((h.mpMax + itemSum(h, 'move') + moveBonus(st, p)) * (isWinter(st) && !itemSum(h, 'snow') ? SNOW_MOVE : 1));
/** A hero's own stat with what its equipment adds. */
export const heroStat = (h: HeroState, stat: 'attack' | 'defense' | 'command'): number => h[stat] + itemSum(h, stat as Effect);

/** Experience needed to reach a level: 0, 1000, 2000, 3200, 4600, 6200, 8000, 10000, then +20% a step. */
const LEVEL_XP = [0, 1000, 2000, 3200, 4600, 6200, 8000, 10000];
export function xpForLevel(level: number): number {
  if (level <= LEVEL_XP.length) return LEVEL_XP[Math.max(1, level) - 1];
  let x = LEVEL_XP[LEVEL_XP.length - 1];
  for (let l = LEVEL_XP.length; l < level; l++) x = Math.round((x * 1.2) / 50) * 50;
  return x;
}
export function levelForXp(xp: number): number {
  let l = 1;
  while (l < 60 && xp >= xpForLevel(l + 1)) l++;
  return l;
}

/** Hit points of the figures in an army (what a battle is worth in experience). */
export const armyHp = (army: ArmyStack[]) => army.reduce((n, a) => n + a.count * UNITS[a.unit].hp, 0);

/** The two skills offered for a level-up: new ones or upgrades of held ones, chosen from the seed. */
function offerSkills(st: WorldState, hero: HeroState, level: number): [string, string] | null {
  const held = Object.keys(hero.skills).length;
  const cands = SKILL_IDS.filter(id => (hero.skills[id] ? hero.skills[id] < MAX_SKILL_LEVEL : held < MAX_SKILLS));
  if (!cands.length) return null;
  const first = cands.splice(Math.floor(hash01(st.seed, hero.id, level, 'skill-a') * cands.length), 1)[0];
  const second = cands.length ? cands[Math.floor(hash01(st.seed, hero.id, level, 'skill-b') * cands.length)] : first;
  return [first, second];
}

function levelUp(st: WorldState, p: number, hero: HeroState, events: WorldEvent[]) {
  hero.level += 1;
  // the stat comes from the hero's leaning half the time, else one of the others
  const stats = ['attack', 'defense', 'command'] as const;
  const others = stats.filter(s => s !== hero.lean);
  const r = hash01(st.seed, hero.id, hero.level, 'stat');
  const stat = r < 0.5 ? hero.lean : r < 0.75 ? others[0] : others[1];
  hero[stat] += 1;
  const pair = offerSkills(st, hero, hero.level);
  if (pair) hero.pendingSkills.push(pair);
  note(st, p, `${hero.name} reaches level ${hero.level} (+1 ${stat}).`);
  events.push({ type: 'level', player: p, hero: hero.id, level: hero.level });
}

/** Give a hero experience and handle any level-ups it earns. */
export function grantXp(st: WorldState, p: number, hero: HeroState, xp: number, events: WorldEvent[] = []): WorldEvent[] {
  if (xp <= 0) return events;
  hero.xp += Math.round(xp);
  while (hero.level < levelForXp(hero.xp)) levelUp(st, p, hero, events);
  return events;
}

export const canTake = (hero: HeroState, skill: string) => !!SKILLS[skill] && (hero.skills[skill] ? hero.skills[skill] < MAX_SKILL_LEVEL : Object.keys(hero.skills).length < MAX_SKILLS);

/** Apply the hero's first pending pair of skills by picking one of them. A pair whose choices can no longer be taken is dropped (returns false). */
export function chooseSkill(st: WorldState, heroId: string, skill: string): boolean {
  const f = heroById(st, heroId);
  if (!f) return false;
  const hero = f.hero, pair = hero.pendingSkills[0];
  if (!pair || !pair.includes(skill)) return false;
  hero.pendingSkills.shift();
  if (!canTake(hero, skill)) return false;
  hero.skills[skill] = (hero.skills[skill] ?? 0) + 1;
  if (skill === 'logistics') { const mx = maxMoveOf(hero); hero.mp += mx - hero.mpMax; hero.mpMax = mx; }
  note(st, f.player, `${hero.name} learns ${SKILLS[skill].name} (level ${hero.skills[skill]}).`);
  if (skill === 'scouting') revealAround(st, f.player);
  return true;
}

/** Fields of a hero for a battle's `ArmySetup`, including its skill bonuses. */
export function battleHero(st: WorldState, heroId: string): Omit<Hero, 'commandMax'> {
  const f = heroById(st, heroId);
  if (!f) throw new Error(`no such hero: ${heroId}`);
  const h = f.hero;
  return {
    name: h.name, portrait: h.portrait, attack: heroStat(h, 'attack'), defense: heroStat(h, 'defense'), command: heroStat(h, 'command'),
    morale: skillValue(h, 'leadership') + itemSum(h, 'morale'), rangedBonus: skillValue(h, 'marksmanship') + itemSum(h, 'ranged'),
    meleeBonus: skillValue(h, 'tactics') + itemSum(h, 'melee'),
  };
}

/** Heroes this player can hire: their faction's pool minus those on the map. */
export function heroPool(st: WorldState, player: number): HeroDef[] {
  const pl = st.players[player];
  return (ROSTER[pl.faction] ?? []).filter(d => !pl.heroes.some(h => h.id === d.id));
}

/** Select the hero (by index or id) that `moveHero`, `findPath` and `transfer` act on. */
export function selectHero(st: WorldState, which: number | string): boolean {
  const pl = st.players[st.turn];
  const i = typeof which === 'string' ? pl.heroes.findIndex(h => h.id === which) : which;
  if (!Number.isInteger(i) || i < 0 || i >= pl.heroes.length) return false;
  pl.active = i;
  return true;
}

/** A free land tile near a town gate for a new hero, or null. */
function freeTileNear(st: WorldState, town: WObject): Tile | null {
  const cands: Tile[] = [];
  for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
    const t: Tile = [town.tile[0] + dx, town.tile[1] + dy];
    if (!dx && !dy) continue;
    if (!inMap(st, t) || !'.f'.includes(terrainAt(st, t)) || inFootprint(town, t) || footprintTown(st, t)) continue;
    if (objectOn(st, t) || heroAt(st, t) || guardsNear(st, t).length) continue;
    cands.push(t);
  }
  // keep clear of other heroes so the newcomer doesn't stand on top of them
  const crowded = (t: Tile) => st.players.some(pl => pl.heroes.some(h => cheb(h.tile, t) <= 1));
  const rank = (t: Tile) => (crowded(t) ? 1000 : 0) + cheb(t, town.tile) * 100 - (t[1] - town.tile[1]) * 10 + Math.abs(t[0] - town.tile[0]);
  cands.sort((a, b) => rank(a) - rank(b));
  return cands[0] ?? null;
}

/** Hire a hero from the pool at one of your towns: coin, one hire per town per day, at most MAX_HEROES on the map. */
export function hireHero(st: WorldState, townId: string, heroId: string): boolean {
  const p = st.turn, pl = st.players[p];
  const town = st.objects.find(o => o.id === townId);
  if (!town || town.type !== 'town' || town.owner !== p || st.winner !== null) return false;
  if (pl.heroes.length >= MAX_HEROES || town.hiredDay === st.day) return false;
  const def = heroPool(st, p).find(d => d.id === heroId);
  const cost = hireCost(st, p);
  if (!def || pl.resources.coin < cost) return false;
  const tile = freeTileNear(st, town);
  if (!tile) return false;
  const tiers = Object.keys(growthOf(pl.faction)).filter(u => UNITS[u].tier <= 2).sort((a, b) => UNITS[a].tier - UNITS[b].tier);
  const hero = makeHero(def, tile, [{ unit: tiers[0], count: 8 }, { unit: tiers[1], count: 4 }]);
  hero.mp = maxMove(st, p, hero);
  pl.resources.coin -= cost;
  town.hiredDay = st.day;
  pl.heroes.push(hero);
  revealAround(st, p);
  note(st, p, `${pl.name} hire ${hero.name} at ${town.name}.`);
  return true;
}

/** Remove a defeated hero: its army is lost and it returns to the faction's hire pool. */
function removeHero(st: WorldState, p: number, heroId: string, events: WorldEvent[]) {
  const pl = st.players[p];
  const i = pl.heroes.findIndex(h => h.id === heroId);
  if (i < 0) return;
  const [h] = pl.heroes.splice(i, 1);
  if (i < pl.active) pl.active -= 1;
  else if (i === pl.active) pl.active = 0;
  pl.active = Math.max(0, Math.min(pl.active, pl.heroes.length - 1));
  note(st, -1, `${h.name} is beaten and leaves the field; the hero may be hired again.`);
  events.push({ type: 'defeat', player: p, hero: h.id });
  if (!pl.heroes.length && !st.objects.some(o => o.type === 'town' && !o.gone && o.owner === p) && st.winner === null) {
    st.winner = (p + 1) % st.players.length;
    st.winReason = 'elimination';
    events.push({ type: 'win', player: st.winner, how: 'elimination' });
  }
}

// ------------------------------------------------------------------ terrain and movement

export const terrainAt = (st: WorldState, t: Tile): string => st.terrain[t[1]]?.[t[0]] ?? '~';
export const inMap = (st: WorldState, t: Tile) => t[0] >= 0 && t[1] >= 0 && t[0] < mapWidth(st) && t[1] < mapHeight(st);

export interface MoveMods { pathfinding: number; guides: boolean; boatmen?: boolean; ford?: boolean }
/** The movement modifiers of a hero: its Pathfinding skill and equipment, the village guides and hired boatmen. */
export function moveMods(st: WorldState, p: number, hero: HeroState): MoveMods {
  return { pathfinding: 1 - (1 - skillValue(hero, 'pathfinding')) * (1 - Math.min(1, itemSum(hero, 'woods'))), ford: itemSum(hero, 'ford') > 0, guides: st.day <= st.players[p].guidesUntil, boatmen: st.day <= (st.players[p].boatmenUntil ?? 0) };
}
/** What a boat costs player p at a landing now (nothing while hired boatmen serve it). */
export const boatFee = (st: WorldState, p: number) => (st.day <= (st.players[p].boatmenUntil ?? 0) ? 0 : factionOf(st.players[p].faction).boat.fee);

/** Movement cost (in tenths of a point) to step onto a tile. In winter the fords are frozen: they cost no more than open ground. */
export function stepCost(st: WorldState, faction: string, to: Tile, diagonal: boolean, mods?: MoveMods): number {
  const t = terrainAt(st, to);
  const m = factionOf(faction).move;
  let c = t === '.' ? m.grass : t === 'f' ? (mods?.guides ? Math.min(m.forest, m.grass) : m.forest) : t === 'F' ? (mods?.ford || isWinter(st) ? Math.min(m.ford, m.grass) : m.ford) : t === 'P' ? (mods?.ford ? Math.min(m.portage, m.grass) : m.portage) : Infinity;
  if (mods?.pathfinding && (t === 'f' || t === 'F')) c = Math.round(m.grass + (c - m.grass) * (1 - mods.pathfinding));
  if (diagonal) c = Math.round(c * 1.4);
  return c;
}

/** Water a boat can cross. Frozen fords carry no boats: a boat lands on the ice as on any shore. */
const WATER = (st: WorldState, t: string) => t === '~' || (t === 'F' && !isWinter(st));
/** A landing (where boats are hired) on this tile, if any. */
export const landingAt = (st: WorldState, t: Tile) => st.objects.find(o => o.type === 'landing' && !o.gone && sameTile(o.tile, t));
/** One step with boats: its cost and whether the hero is afloat after it (Infinity when it can't be taken).
 * Afloat, a hero moves over water and fords at the boat's rate, carries a canoe over portages, and steps
 * ashore onto any other passable ground. On land, a hero boards only from a landing, onto open water. */
export function boatStep(st: WorldState, faction: string, to: Tile, diagonal: boolean, afloat: boolean, fromLanding: boolean, mods?: MoveMods): { cost: number; afloat: boolean } {
  const t = terrainAt(st, to);
  const boat = factionOf(faction).boat;
  const d = (c: number) => (diagonal ? Math.round(c * 1.4) : c);
  const water = boat.water - (mods?.boatmen ? BOATMEN_SPEED : 0);
  if (afloat) {
    if (WATER(st, t)) return { cost: d(water), afloat: true };
    if (t === 'P' && boat.carried) return { cost: stepCost(st, faction, to, diagonal, mods), afloat: true };
    return { cost: stepCost(st, faction, to, diagonal, mods), afloat: false };
  }
  if (t === '~' && fromLanding) return { cost: boat.board + d(water), afloat: true };
  return { cost: stepCost(st, faction, to, diagonal, mods), afloat: false };
}

/** The tiles a town covers: 6 wide x 4 tall, the entrance (the town's own tile) at the bottom centre, excluded. */
export function townFootprint(o: WObject): Tile[] {
  const out: Tile[] = [];
  for (let r = o.tile[1] - 3; r <= o.tile[1]; r++) for (let c = o.tile[0] - 3; c <= o.tile[0] + 2; c++) {
    if (c !== o.tile[0] || r !== o.tile[1]) out.push([c, r]);
  }
  return out;
}
const inFootprint = (o: WObject, t: Tile) => t[0] >= o.tile[0] - 3 && t[0] <= o.tile[0] + 2 && t[1] >= o.tile[1] - 3 && t[1] <= o.tile[1] && !sameTile(o.tile, t);
const towns = (st: WorldState) => st.objects.filter(o => o.type === 'town' && !o.gone);
/** The town whose footprint (not entrance) covers this tile. */
const footprintTown = (st: WorldState, t: Tile) => towns(st).find(o => inFootprint(o, t));
/** The object standing exactly on this tile (a town's entrance counts, its footprint does not). */
const objectOn = (st: WorldState, t: Tile) => st.objects.find(o => !o.gone && o.type !== 'landing' && sameTile(o.tile, t));
/** The object at a tile; any tile of a town's footprint returns the town (for tooltips). */
export const objectAt = (st: WorldState, t: Tile) => objectOn(st, t) ?? footprintTown(st, t) ?? landingAt(st, t);
/** The hero standing on a tile (any player's), other than `except`. */
const heroAt = (st: WorldState, t: Tile, except?: HeroState): { player: number; hero: HeroState } | undefined => {
  for (let player = 0; player < st.players.length; player++) {
    const hero = st.players[player].heroes.find(h => h !== except && sameTile(h.tile, t));
    if (hero) return { player, hero };
  }
  return undefined;
};
/** Guards standing next to this tile; stepping here starts a fight. */
export const guardsNear = (st: WorldState, t: Tile) => st.objects.filter(o => o.type === 'guard' && !o.gone && cheb(o.tile, t) <= 1);

/** A binary min-heap of items by priority (path searches). */
class MinHeap<T> {
  private p: number[] = [];
  private v: T[] = [];
  get size() { return this.p.length; }
  push(pri: number, val: T) {
    let i = this.p.length;
    this.p.push(pri); this.v.push(val);
    while (i > 0) {
      const up = (i - 1) >> 1;
      if (this.p[up] <= pri) break;
      this.p[i] = this.p[up]; this.v[i] = this.v[up]; i = up;
    }
    this.p[i] = pri; this.v[i] = val;
  }
  pop(): [number, T] {
    const top: [number, T] = [this.p[0], this.v[0]];
    const lp = this.p.pop()!, lv = this.v.pop()!;
    const n = this.p.length;
    if (n) {
      let i = 0;
      for (;;) {
        const l = 2 * i + 1, r = l + 1;
        let m = i, mp = lp;
        if (l < n && this.p[l] < mp) { m = l; mp = this.p[l]; }
        if (r < n && this.p[r] < mp) { m = r; mp = this.p[r]; }
        if (m === i) break;
        this.p[i] = this.p[m]; this.v[i] = this.v[m]; i = m;
      }
      this.p[i] = lp; this.v[i] = lv;
    }
    return top;
  }
}

/** Cheapest path for a player's active hero to a tile, or null. Objects, other heroes (yours too) and guard zones can only be the last step.
 * With `throughOwn` your own heroes are ignored (the map AI uses it to find which of them blocks a crossing; moveHero still stops before one). */
export function findPath(st: WorldState, p: number, goal: Tile, throughOwn = false): { path: Tile[]; cost: number[] } | null {
  const hero = activeHero(st, p);
  if (!hero || !inMap(st, goal)) return null;
  const mods = moveMods(st, p, hero);
  const fpTown = footprintTown(st, goal);
  if (fpTown) goal = fpTown.tile; // aiming at the body of a town means heading for its gate
  if (sameTile(goal, hero.tile)) return null;
  const faction = st.players[p].faction;
  // boats: a hero can board at a landing only if it can pay for the boat
  const canBoard = st.players[p].resources.coin >= boatFee(st, p);
  // search states are a tile and whether the hero is afloat there
  const sk = (t: Tile, a: boolean) => `${t[0]},${t[1]},${a ? 1 : 0}`;
  const startA = !!hero.afloat;
  const dist = new Map<string, number>([[sk(hero.tile, startA), 0]]);
  const prev = new Map<string, [Tile, boolean]>();
  const open = new MinHeap<[Tile, boolean]>();
  open.push(0, [hero.tile, startA]);
  // per-search lookups: scanning every object at every node is what made searches slow
  const objAt = new Map<string, WObject>(), zoneAt = new Set<string>(), body = new Set<string>(), heroTiles = new Set<string>(), landings = new Set<string>();
  for (const o of st.objects) {
    if (o.gone) continue;
    if (o.type === 'landing') { landings.add(k(o.tile)); continue; }
    if (!objAt.has(k(o.tile))) objAt.set(k(o.tile), o);
    if (o.type === 'town') for (const f of townFootprint(o)) body.add(k(f));
    if (o.type === 'guard') for (let y = -1; y <= 1; y++) for (let x = -1; x <= 1; x++) zoneAt.add(k([o.tile[0] + x, o.tile[1] + y]));
  }
  st.players.forEach((pl, q) => { if (!(throughOwn && q === p)) for (const h of pl.heroes) if (h !== hero) heroTiles.add(k(h.tile)); });
  // stepping ashore ends the day's move: it costs whatever movement is left today
  const perDay = Math.max(1, maxMove(st, p, hero));
  const dayEnd = (d: number) => (d <= hero.mp ? hero.mp : hero.mp + Math.ceil((d - hero.mp) / perDay) * perDay);
  let end: string | null = null;
  while (open.size) {
    const [d0, [cur, afloat]] = open.pop();
    const ck = sk(cur, afloat);
    if (d0 > dist.get(ck)!) continue; // a stale entry: this state was reached more cheaply since
    if (sameTile(cur, goal)) { end = ck; break; }
    const start = sameTile(cur, hero.tile) && afloat === startA;
    if (!start && (objAt.has(k(cur)) || heroTiles.has(k(cur)))) continue;
    // inside a guard's zone you can only step onto the guard itself (to attack it)
    const zone = !start && zoneAt.has(k(cur));
    const fromLanding = !afloat && canBoard && landings.has(k(cur));
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
      if (!dx && !dy) continue;
      const n: Tile = [cur[0] + dx, cur[1] + dy];
      if (!inMap(st, n) || body.has(k(n))) continue;
      if (zone && !(sameTile(n, goal) && objAt.get(k(n))?.type === 'guard')) continue;
      const step = boatStep(st, faction, n, !!(dx && dy), afloat, fromLanding, mods);
      if (!isFinite(step.cost)) continue;
      // stepping ashore onto an object or a hero leaves the hero in its boat beside it
      const na = step.afloat || (afloat && (objAt.has(k(n)) || heroTiles.has(k(n))));
      const nk = sk(n, na);
      // from a boat, stepping ashore, or visiting or fighting whatever stands on the shore, ends the day
      const nd = afloat && (!na || objAt.has(k(n)) || heroTiles.has(k(n))) ? dayEnd(dist.get(ck)! + step.cost) : dist.get(ck)! + step.cost;
      if (nd < (dist.get(nk) ?? Infinity)) { dist.set(nk, nd); prev.set(nk, [cur, afloat]); open.push(nd, [n, na]); }
    }
  }
  if (!end) return null;
  const path: Tile[] = [], cost: number[] = [];
  for (let s: [Tile, boolean] | undefined = [goal, end.endsWith(',1')]; s && sk(...s) !== sk(hero.tile, startA); s = prev.get(sk(...s))) {
    path.unshift(s[0]);
    cost.unshift(dist.get(sk(...s))!);
  }
  return { path, cost };
}

/** Why player p's active hero can't reach tile t (when findPath finds no way), in a few words for the map tooltip.
 * Returns '' when it can. */
export function whyUnreachable(st: WorldState, p: number, t: Tile): string {
  const hero = activeHero(st, p);
  if (!hero) return 'No hero selected';
  if (!inMap(st, t)) return '';
  if (sameTile(t, hero.tile)) return '';
  if (findPath(st, p, t)) return '';
  const ter = terrainAt(st, t);
  if (ter === '~') return hero.afloat ? 'No way there by water' : 'Deep water: hire a boat at a landing, or cross at a ford or a portage';
  if (ter === '^') return 'Bare rock: no way over it';
  if (!isFinite(stepCost(st, st.players[p].faction, t, false))) return 'Impassable ground';
  if (findPath(st, p, t, true)) return 'One of your own heroes blocks the way: move it aside first';
  // would the way be open without the neutral guards? (a guard's zone can only be entered to attack it)
  const objects = st.objects;
  st.objects = objects.filter(o => o.type !== 'guard');
  const pastGuards = findPath(st, p, t);
  st.objects = objects;
  if (pastGuards) {
    const g = objects.find(o => o.type === 'guard' && !o.gone && pastGuards.path.some(s => cheb(s, o.tile) <= 1));
    return `${g ? `The ${g.name}` : 'Guards'} bar the way: defeat them first`;
  }
  const foe = st.players.some((pl, q) => q !== p && pl.heroes.some(h => sameTile(h.tile, t)));
  if (foe) return 'An enemy hero stands there';
  return 'No way there from here';
}

// ------------------------------------------------------------------ fog

function revealAround(st: WorldState, p: number, radius = 8, center?: Tile) {
  const pl = st.players[p];
  const set = new Set(pl.explored);
  const points: { c: Tile; r: number }[] = center ? [{ c: center, r: radius }] : [
    ...pl.heroes.map(h => ({ c: h.tile, r: sightOf(h) })),
    ...st.objects.filter(o => o.owner === p && !o.gone).map(o => ({ c: o.tile, r: o.type === 'town' ? Math.max(9, ...townDefs(o).map(b => b.reveal ?? 0)) : o.type === 'village' ? 10 : 4 })),
  ];
  for (const { c, r } of points) {
    for (let y = c[1] - r; y <= c[1] + r; y++) for (let x = c[0] - r; x <= c[0] + r; x++) {
      if (inMap(st, [x, y]) && (x - c[0]) ** 2 + (y - c[1]) ** 2 <= r * r + r) set.add(`${x},${y}`);
    }
  }
  pl.explored = [...set];
}

export const isExplored = (st: WorldState, p: number, t: Tile) => st.players[p].explored.includes(k(t));
/** Whether player p holds a town that keeps a landing watch (a landing whose `watch` names the town): a watch
 * sees every boat out on the water, so a canoe crossing the lake can't reach the far shore unseen. */
export const keepsLandingWatch = (st: WorldState, p: number) =>
  st.objects.some(o => o.type === 'landing' && !o.gone && o.watch && st.objects.some(t => t.id === o.watch && !t.gone && t.owner === p));
/** Whether player p's map shows this hero: its own, on explored ground, or afloat in sight of p's landing watch. */
export const showsHero = (st: WorldState, p: number, owner: number, h: HeroState) =>
  owner === p || isExplored(st, p, h.tile) || (!!h.afloat && keepsLandingWatch(st, p));

// ------------------------------------------------------------------ actions

function addRes(pl: PlayerState, give: Partial<Record<Res, number>>) {
  for (const r of RESOURCES) pl.resources[r] += give[r] ?? 0;
}
const resText = (g: Partial<Record<Res, number>>) => RESOURCES.filter(r => g[r]).map(r => `${g[r]} ${r}`).join(', ');

/** Walk the active hero along a path as far as its movement allows, handling whatever it meets. */
export function moveHero(st: WorldState, path: Tile[]): WorldEvent[] {
  const p = st.turn, pl = st.players[p], hero = pl.heroes[pl.active];
  const events: WorldEvent[] = [];
  if (!hero || st.encounter || st.winner !== null) return events;
  const mods = moveMods(st, p, hero);
  const boat = factionOf(pl.faction).boat, fee = boatFee(st, p);
  for (const t of path) {
    const diag = Math.abs(t[0] - hero.tile[0]) + Math.abs(t[1] - hero.tile[1]) === 2;
    const fromLanding = !hero.afloat && !!landingAt(st, hero.tile) && pl.resources.coin >= fee;
    const step = boatStep(st, pl.faction, t, diag, !!hero.afloat, fromLanding, mods);
    const c = step.cost;
    if (c > hero.mp || footprintTown(st, t)) break;
    const obj = objectOn(st, t);
    const other = heroAt(st, t, hero);
    // from a boat, whatever happens at the shore (a visit or a fight) takes the rest of the day
    if (hero.afloat && (obj || other || (!step.afloat && guardsNear(st, t).length))) hero.mp = c;
    if (other) {
      if (other.player === p) break; // your own hero: stop before it
      hero.mp -= c;
      // a hero at its own town's gate stands with the town: attacking it is storming the town (shelteringTown)
      const shelter = shelteringTown(st, other.player, other.hero);
      st.encounter = shelter ? { kind: 'town', attacker: hero.id, object: shelter.id } : { kind: 'hero', attacker: hero.id, player: other.player, hero: other.hero.id };
      events.push({ type: 'encounter', player: p, encounter: st.encounter });
      break;
    }
    if (obj && obj.type === 'guard') { hero.mp -= c; st.encounter = { kind: 'guard', attacker: hero.id, object: obj.id }; events.push({ type: 'encounter', player: p, encounter: st.encounter }); break; }
    if (obj && obj.type === 'town' && obj.owner !== p) { hero.mp -= c; st.encounter = { kind: 'town', attacker: hero.id, object: obj.id }; events.push({ type: 'encounter', player: p, encounter: st.encounter }); break; }
    hero.mp -= c;
    if (obj) { visit(st, p, hero, obj, events); break; } // visiting an object ends the walk next to it
    if (step.afloat && !hero.afloat) {
      pl.resources.coin -= fee;
      note(st, p, `${hero.name} ${fee ? `hires a ${boat.name} at the landing (${fee} coin)` : `takes a ${boat.name} with the hired boatmen`}.`);
    }
    const ashore = !!hero.afloat && !step.afloat;
    hero.afloat = step.afloat;
    hero.tile = t;
    events.push({ type: 'step', player: p, hero: hero.id, tile: t, afloat: step.afloat });
    if (ashore) hero.mp = 0; // landing takes the rest of the day
    revealAround(st, p);
    const g = guardsNear(st, t)[0];
    if (g) { st.encounter = { kind: 'guard', attacker: hero.id, object: g.id }; events.push({ type: 'encounter', player: p, encounter: st.encounter }); break; }
    if (ashore) break;
  }
  return events;
}

/** Give a hero a piece of equipment; what it adds to movement and sight counts from now. */
export function takeItem(st: WorldState, p: number, hero: HeroState, item: string) {
  const before = maxMove(st, p, hero);
  hero.items = [...(hero.items ?? []), item];
  hero.mp += Math.max(0, maxMove(st, p, hero) - before);
  revealAround(st, p);
}

/** Hand a piece of equipment from one of the current player's heroes to another standing next to it. */
export function swapItem(st: WorldState, from: string, to: string, item: string): boolean {
  const p = st.turn, pl = st.players[p];
  const a = pl.heroes.find(h => h.id === from), b = pl.heroes.find(h => h.id === to);
  const i = a?.items?.indexOf(item) ?? -1;
  if (!a || !b || a === b || i < 0 || cheb(a.tile, b.tile) > 1) return false;
  a.items = a.items!.filter((_, j) => j !== i);
  // no marching twice on one pair of boots: the giver loses the movement, the taker gains it tomorrow
  a.mp = Math.min(a.mp, maxMove(st, p, a));
  b.items = [...(b.items ?? []), item];
  revealAround(st, p);
  return true;
}

// ------------------------------------------------------------------ places with a choice

/** One choice at a place, as it stands for a hero now. */
export interface SiteOption { choice: SiteChoice; available: boolean; reason: string; item?: string; troops?: ArmyStack }

/** What a hero can choose at a place, or null when there is nothing (left) to choose. */
export function siteOffer(st: WorldState, siteId: string, p: number, hero: HeroState): SiteOption[] | null {
  const o = st.objects.find(x => x.id === siteId && x.type === 'site' && !x.gone);
  const ev = o?.event ? EVENTS[o.event] : undefined;
  if (!o || !ev || o.used) return null;
  const pl = st.players[p];
  const here = cheb(hero.tile, o.tile) <= 1;
  return ev.choices.map(choice => {
    const out: SiteOption = { choice, available: false, reason: '' };
    if (choice.item) out.item = unusedItem(st, siteId);
    if (choice.troops) {
      const unit = Object.keys(growthOf(pl.faction)).find(u => UNITS[u].tier === choice.troops!.tier);
      if (unit) out.troops = { unit, count: choice.troops.count };
    }
    out.reason = !here ? 'No hero here'
      : choice.cost && !canPay(pl, choice.cost) ? 'Cannot afford it'
      : choice.item && !out.item ? 'Nothing left to find'
      : choice.troops && (!out.troops || (hero.army.length >= MAX_STACKS && !hero.army.some(a => a.unit === out.troops!.unit))) ? 'No room in the army' : '';
    out.available = !out.reason;
    return out;
  });
}

/** Make a choice at a place with the current player's hero standing by it. The first choice settles the place for good. */
export function chooseAtSite(st: WorldState, siteId: string, heroId: string, index: number): { text: string; events: WorldEvent[] } | null {
  const p = st.turn, pl = st.players[p];
  const hero = pl.heroes.find(h => h.id === heroId);
  const opt = hero && siteOffer(st, siteId, p, hero)?.[index];
  if (!hero || !opt?.available || st.winner !== null || st.encounter) return null;
  const o = st.objects.find(x => x.id === siteId)!, c = opt.choice;
  const events: WorldEvent[] = [], got: string[] = [];
  if (c.cost) pay(pl, c.cost);
  if (c.give) { addRes(pl, c.give); got.push(resText(c.give)); }
  if (c.troops && opt.troops) {
    const slot = hero.army.find(a => a.unit === opt.troops!.unit);
    if (slot) slot.count += opt.troops.count; else hero.army.push({ ...opt.troops });
    got.push(`${opt.troops.count} ${UNITS[opt.troops.unit].name} join`);
  }
  if (opt.item && c.item) { takeItem(st, p, hero, opt.item); got.push(`${ITEMS[opt.item].name}: ${ITEMS[opt.item].text.toLowerCase()}`); }
  if (c.reveal === 'foe') {
    const foe = st.objects.find(x => x.type === 'town' && !x.gone && x.owner != null && x.owner !== p);
    if (foe) { revealAround(st, p, 9, foe.tile); got.push(`the land round ${foe.name} is on your map`); }
  } else if (c.reveal) { revealAround(st, p, c.reveal, o.tile); got.push('the land around is on your map'); }
  if (c.rest) { hero.mp = maxMove(st, p, hero); got.push('rested, with a full day ahead'); }
  if (c.day) hero.mp = 0;
  if (c.xp) { got.push(`${c.xp} experience`); grantXp(st, p, hero, c.xp, events); }
  o.used = true;
  const text = `${got.join('; ')}.`;
  note(st, p, `${hero.name}, ${EVENTS[o.event!].name.toLowerCase()}: ${text}`);
  return { text: text[0].toUpperCase() + text.slice(1), events };
}

function visit(st: WorldState, p: number, hero: HeroState, o: WObject, events: WorldEvent[]) {
  const pl = st.players[p];
  if (o.type === 'pickup') {
    o.gone = true;
    if (o.give) addRes(pl, o.give);
    let text = o.give ? `Found ${resText(o.give)}.` : '';
    if (o.item) { takeItem(st, p, hero, o.item); text += ` Found the ${ITEMS[o.item].name.toLowerCase()}. ${ITEMS[o.item].text}.`; }
    if (o.bonus === 'command') { hero.command += 1; text += ' The dispatches carry new orders: +1 Command.'; }
    if (o.bonus === 'reveal') { revealAround(st, p, 60, [Math.floor(mapWidth(st) / 2), Math.floor(mapHeight(st) / 2)]); text += ' The chart reveals the whole map.'; events.push({ type: 'reveal', player: p }); }
    note(st, p, `${hero.name}: ${text.trim()}`);
    events.push({ type: 'collect', player: p, hero: hero.id, object: o.id, text: text.trim() });
  } else if (o.type === 'mine') {
    if (o.owner !== p) {
      const before = o.owner;
      o.owner = p;
      note(st, before != null || ROUTE_OBJECTS.includes(o.id) ? -1 : p, `${pl.name} take the ${o.name} (+${resText(o.income ?? {})} a day).`);
      events.push({ type: 'flag', player: p, hero: hero.id, object: o.id });
      revealAround(st, p);
    }
  } else if (o.type === 'tower') {
    revealAround(st, p, o.radius ?? 10, o.tile);
    note(st, p, `${hero.name} climbs the ${o.name} and surveys the land.`);
    events.push({ type: 'reveal', player: p });
  } else if (o.type === 'town') {
    events.push({ type: 'town', player: p, hero: hero.id, object: o.id });
  } else if (o.type === 'village') {
    note(st, p, `${hero.name} reaches ${o.name}.`);
    events.push({ type: 'village', player: p, hero: hero.id, object: o.id });
  } else if (o.type === 'site') {
    if (!o.used) events.push({ type: 'site', player: p, hero: hero.id, object: o.id });
  }
}

/** The defender of the pending battle (the attacker is the hero named by `attacker`). */
export function encounterArmies(st: WorldState): { defenderName: string; defenderFaction: string; army: ArmyStack[]; heroDefender?: number; defenderHero?: string; attacker: string; terrain: string } {
  const e = st.encounter!;
  const pl = st.players[st.turn];
  const hero = pl.heroes.find(h => h.id === e.attacker) ?? pl.heroes[pl.active];
  if (e.kind === 'hero') {
    const d = st.players[e.player];
    const dh = d.heroes.find(h => h.id === e.hero) ?? d.heroes[d.active];
    return { defenderName: d.name, defenderFaction: d.faction, army: dh.army, heroDefender: e.player, defenderHero: dh.id, attacker: hero.id, terrain: terrainAt(st, dh.tile) };
  }
  const o = st.objects.find(x => x.id === e.object)!;
  if (e.kind === 'town') {
    const army = garrisonOf(o).map(a => ({ ...a }));
    const gun = factionOf(o.faction).townGun; // a building that puts a cannon on the walls
    if (gun && o.built?.includes(gun.building) && !army.some(a => a.unit === gun.unit)) army.push({ unit: gun.unit, count: 1 });
    return { defenderName: o.name!, defenderFaction: o.faction!, army, attacker: hero.id, terrain: '.' };
  }
  return { defenderName: o.name!, defenderFaction: 'neutral', army: o.army!, attacker: hero.id, terrain: terrainAt(st, o.tile) || terrainAt(st, hero.tile) };
}

/** Report the result of the pending battle. Survivors are counts in army order. Winners earn experience, and Surgery returns some of the fallen. */
export function resolveBattle(st: WorldState, attackerWon: boolean, attackerSurvivors: number[], defenderSurvivors: number[]): WorldEvent[] {
  const e = st.encounter;
  if (!e) return [];
  const p = st.turn, pl = st.players[p];
  const events: WorldEvent[] = [];
  const att = pl.heroes.find(h => h.id === e.attacker) ?? pl.heroes[pl.active];
  if (!att) { st.encounter = null; return events; }
  const def = encounterArmies(st);
  const defHero = e.kind === 'hero' ? st.players[e.player].heroes.find(h => h.id === def.defenderHero) : undefined;
  const attBefore = att.army.map(a => ({ ...a }));
  const defBefore = def.army.map(a => ({ ...a }));
  // experience: the hit points of the figures the winner killed (a won attack clears the defenders)
  const fallen = (before: ArmyStack[], counts: number[]) => armyHp(before.map((a, i) => ({ unit: a.unit, count: Math.max(0, a.count - (counts[i] ?? a.count)) })));
  const apply = (army: ArmyStack[], counts: number[]) => army.forEach((a, i) => { a.count = counts[i] ?? a.count; });
  /** Surgery: some of the winner's fallen figures return. */
  const surgery = (hero: HeroState, before: ArmyStack[]) => {
    const pct = Math.min(0.75, skillValue(hero, 'surgery') + itemSum(hero, 'surgery'));
    if (!pct) return;
    hero.army.forEach((a, i) => { a.count += Math.round((before[i].count - a.count) * pct); });
  };
  apply(att.army, attackerSurvivors);
  const xpAtt = attackerWon ? armyHp(defBefore) : 0;
  const xpDef = !attackerWon && defHero ? fallen(attBefore, attackerSurvivors) : 0;
  if (attackerWon) surgery(att, attBefore);
  att.army = att.army.filter(a => a.count > 0);
  if (e.kind === 'guard') {
    const o = st.objects.find(x => x.id === e.object)!;
    if (attackerWon) {
      o.gone = true;
      note(st, p, `${att.name} clears the ${o.name}.`);
      for (const it of o.loot ?? []) { takeItem(st, p, att, it); note(st, p, `${att.name} recovers the ${ITEMS[it]?.name.toLowerCase()}.`); }
      o.loot = undefined;
    } else {
      // the guards keep what the beaten hero carried, for whoever clears them
      if (att.items?.length) { o.loot = [...(o.loot ?? []), ...att.items]; att.items = []; }
      apply(o.army!, defenderSurvivors); o.army = o.army!.filter(a => a.count > 0); if (!o.army.length) o.gone = true; }
  } else if (e.kind === 'town') {
    const o = st.objects.find(x => x.id === e.object)!;
    if (attackerWon) {
      o.owner = p;
      o.army = [];
      note(st, -1, `${pl.name} capture ${o.name}!`);
      st.winner = p;
      st.winReason = 'town';
      events.push({ type: 'win', player: p, how: 'town' });
    } else {
      o.army = garrisonOf(o).map((a, i) => ({ ...a, count: defenderSurvivors[i] ?? a.count })).filter(a => a.count > 0);
      const heir = o.owner != null ? st.players[o.owner].heroes[0] : undefined; // the town's people bring the spoils to their hero
      if (heir) for (const it of att.items ?? []) takeItem(st, o.owner!, heir, it);
      att.items = [];
    }
  } else if (defHero) {
    // the winner takes the loser's equipment
    const [won, lost, q] = attackerWon ? [att, defHero, p] : [defHero, att, e.player];
    const spoils = lost.items ?? [];
    lost.items = [];
    for (const it of spoils) takeItem(st, q, won, it);
    if (spoils.length) note(st, -1, `${won.name} takes ${lost.name}'s ${spoils.map(i => ITEMS[i]?.name.toLowerCase()).join(', ')}.`);
    if (attackerWon) removeHero(st, e.player, defHero.id, events);
    else {
      apply(defHero.army, defenderSurvivors);
      surgery(defHero, defBefore);
      defHero.army = defHero.army.filter(a => a.count > 0);
    }
  }
  if (attackerWon) grantXp(st, p, att, xpAtt, events);
  else if (defHero && xpDef > 0) grantXp(st, e.kind === 'hero' ? e.player : p, defHero, xpDef, events);
  if (!attackerWon) removeHero(st, p, att.id, events);
  st.encounter = null;
  return events;
}

// ------------------------------------------------------------------ recruiting (until the full town screen)

const TIER_COST = [0, 30, 60, 110, 200, 500];
export const unitCost = (unit: string) => TIER_COST[UNITS[unit].tier];

/** Building definitions standing in a town. */
export function townDefs(o: WObject): BuildingDef[] {
  const defs = BUILDINGS[o.faction ?? '']?.buildings ?? {};
  return (o.built ?? []).map(id => defs[id]).filter(Boolean);
}

/** Units a town can raise: its base unit plus whatever its dwellings allow. */
export function available(o: WObject): string[] {
  const set = new Set(BUILDINGS[o.faction!].base);
  for (const b of townDefs(o)) for (const u of b.dwelling ?? []) set.add(u);
  return [...set];
}

export function wallsOf(o: WObject): number {
  return Math.max(0, ...townDefs(o).map(b => b.walls ?? 0));
}

/** Why a building can't be built right now ('' if it can). */
export function cannotBuild(st: WorldState, townId: string, id: string): string {
  const o = st.objects.find(x => x.id === townId)!;
  const def = BUILDINGS[o.faction!].buildings[id];
  const pl = st.players[st.turn];
  if (o.owner !== st.turn) return 'Not your town';
  if (o.built!.includes(id)) return 'Built';
  const missing = (def.needs ?? []).filter(n => !o.built!.includes(n));
  if (missing.length) return `Needs ${missing.map(n => BUILDINGS[o.faction!].buildings[n].name).join(', ')}`;
  if (def.branch) {
    const rival = o.built!.find(b => b !== id && BUILDINGS[o.faction!].buildings[b].branch === def.branch);
    if (rival) return `${BUILDINGS[o.faction!].buildings[rival].name} was chosen instead`;
  }
  if (o.builtDay === st.day) return 'Already built today';
  const short = RESOURCES.filter(r => (def.cost[r] ?? 0) > pl.resources[r]);
  if (short.length) return `Not enough ${short.join(', ')}`;
  return '';
}

export function build(st: WorldState, townId: string, id: string): boolean {
  if (cannotBuild(st, townId, id)) return false;
  const o = st.objects.find(x => x.id === townId)!;
  const def = BUILDINGS[o.faction!].buildings[id];
  const pl = st.players[st.turn];
  for (const r of RESOURCES) pl.resources[r] -= def.cost[r] ?? 0;
  o.built!.push(id);
  o.builtDay = st.day;
  for (const u of def.dwelling ?? []) if (!(u in o.stock!)) o.stock![u] = growthOf(o.faction!)[u];
  if (def.reveal) revealAround(st, st.turn);
  note(st, st.turn, `${pl.name} build the ${def.name} at ${o.name}.`);
  return true;
}

/** Extra hero movement a player gets from buildings in their towns. */
export function moveBonus(st: WorldState, p: number): number {
  return st.objects.filter(o => o.type === 'town' && o.owner === p).reduce((n, o) => n + townDefs(o).reduce((m, b) => m + (b.move ?? 0), 0), 0);
}

/** The town garrison, initialised from the starting garrison the first time it is touched. */
export function garrisonOf(o: WObject): ArmyStack[] {
  if (!o.army) o.army = startGarrison(o.faction!).map(a => ({ ...a }));
  return o.army;
}
export const MAX_STACKS = 7;

/** The town of this player whose gate the given hero (default: the active one) is standing at, if any. */
export function townHere(st: WorldState, p: number, hero: HeroState | undefined = activeHero(st, p)): WObject | undefined {
  if (!hero) return undefined;
  return st.objects.find(o => o.type === 'town' && o.owner === p && cheb(o.tile, hero.tile) <= 1);
}

/** The town a hero shelters in: its own player's town, when it stands at the gate. An enemy can't fight such a hero
 * on its own; it has to storm the town, and the garrison fights behind the walls. (Without this the AI, handing its
 * troops to a threatened garrison, was then beaten at the gate in the field and lost its only army.) */
export const shelteringTown = (st: WorldState, p: number, hero: HeroState): WObject | undefined => townHere(st, p, hero);

/** A hero of the player standing next to a tile: the one asked for, else the active one, else the first. */
export function heroNear(st: WorldState, p: number, t: Tile, heroId?: string): HeroState | undefined {
  const pl = st.players[p];
  const near = pl.heroes.filter(h => cheb(h.tile, t) <= 1);
  if (heroId) return near.find(h => h.id === heroId);
  return near.find(h => h === pl.heroes[pl.active]) ?? near[0];
}

/** Buy units from a town's weekly stock into its garrison. The hero need not be there. */
export function recruit(st: WorldState, townId: string, unit: string, n: number): boolean {
  const p = st.turn, pl = st.players[p];
  const town = st.objects.find(o => o.id === townId);
  if (!town || town.type !== 'town' || town.owner !== p || !town.stock || !Number.isInteger(n) || n <= 0) return false;
  const have = town.stock[unit] ?? 0, cost = unitCost(unit) * n;
  if (n > have || cost > pl.resources.coin) return false;
  const garrison = garrisonOf(town);
  const slot = garrison.find(a => a.unit === unit);
  if (!slot && garrison.length >= MAX_STACKS) return false;
  town.stock[unit] = have - n;
  pl.resources.coin -= cost;
  if (slot) slot.count += n; else garrison.push({ unit, count: n });
  note(st, p, `${pl.name} recruit ${n} ${UNITS[unit].name} at ${town.name}.`);
  return true;
}

/** Move troops between a town's garrison and a hero's army. Needs the hero at the gate (the active one unless `heroId` names another). */
export function transfer(st: WorldState, townId: string, from: 'garrison' | 'hero', index: number, count: number, heroId?: string): boolean {
  const p = st.turn;
  const town = st.objects.find(o => o.id === townId);
  if (!town || town.type !== 'town' || town.owner !== p) return false;
  const hero = heroNear(st, p, town.tile, heroId);
  if (!hero) return false;
  const garrison = garrisonOf(town);
  const src = from === 'garrison' ? garrison : hero.army;
  const dst = from === 'garrison' ? hero.army : garrison;
  const stack = src[index];
  if (!stack || !Number.isInteger(count) || count <= 0 || count > stack.count) return false;
  const slot = dst.find(a => a.unit === stack.unit);
  if (!slot && dst.length >= MAX_STACKS) return false;
  if (from === 'hero' && src.reduce((n, a) => n + a.count, 0) - count <= 0) return false; // the hero keeps an army
  if (slot) slot.count += count; else dst.push({ unit: stack.unit, count });
  stack.count -= count;
  if (stack.count === 0) src.splice(index, 1);
  return true;
}

/**
 * Move figures from one of your heroes to another standing on an adjacent tile: `count` figures of
 * `from`'s stack number `index` join `to`'s army (merging with the same unit). `from` keeps at least
 * one stack. To pass troops the other way, call it with the heroes reversed.
 */
export function swapArmies(st: WorldState, from: string, to: string, index: number, count: number): boolean {
  const pl = st.players[st.turn];
  const a = pl.heroes.find(h => h.id === from), b = pl.heroes.find(h => h.id === to);
  if (!a || !b || a === b || cheb(a.tile, b.tile) > 1) return false;
  const stack = a.army[index];
  if (!stack || !Number.isInteger(count) || count <= 0 || count > stack.count) return false;
  if (count === stack.count && a.army.length <= 1) return false; // each hero keeps a stack
  const slot = b.army.find(x => x.unit === stack.unit);
  if (!slot && b.army.length >= MAX_STACKS) return false;
  if (slot) slot.count += count; else b.army.push({ unit: stack.unit, count });
  stack.count -= count;
  if (stack.count === 0) a.army.splice(index, 1);
  return true;
}

// ------------------------------------------------------------------ the independent village

const villageOf = (st: WorldState, id: string) => st.objects.find(o => o.id === id && o.type === 'village' && !o.gone);
export const scaleCost = (cost: Partial<Record<Res, number>>, discount: number) => Object.fromEntries(RESOURCES.filter(r => cost[r]).map(r => [r, Math.round(cost[r]! * (1 - discount))])) as Partial<Record<Res, number>>;
export const canPay = (pl: PlayerState, cost: Partial<Record<Res, number>>) => RESOURCES.every(r => pl.resources[r] >= (cost[r] ?? 0));
const pay = (pl: PlayerState, cost: Partial<Record<Res, number>>) => { for (const r of RESOURCES) pl.resources[r] -= cost[r] ?? 0; };

/** One agreement a community offers a player now: its cost, whether it can be signed, and why not. */
export interface AgreementOffer { cost: Partial<Record<Res, number>>; available: boolean; reason: string }
export interface VillageOffer {
  kind: CommunityDef;
  ally: number | null; // the allied player, if any
  heroHere: boolean; // one of the player's heroes is at the village
  discount: number; // Diplomacy discount on agreements
  alliance?: AgreementOffer;
  guides?: AgreementOffer & { activeUntil: number };
  boatmen?: AgreementOffer & { activeUntil: number };
  contract?: AgreementOffer & { income: Partial<Record<Res, number>>; days: number; activeUntil: number };
  scouts?: AgreementOffer;
  trade?: { available: boolean; reason: string; deals: { id: TradeDeal; give: Partial<Record<Res, number>>; get: Partial<Record<Res, number>>; affordable: boolean }[] };
  stock: Record<string, number>; // warriors the ally can recruit now (empty for anyone else)
}

/** What a player can do at a community right now, and what it costs. */
export function villageOffer(st: WorldState, villageId: string, player: number): VillageOffer | null {
  const v = villageOf(st, villageId);
  if (!v) return null;
  const kind = communityOf(v), has = (a: AgreementKind) => kind.agreements.includes(a);
  const pl = st.players[player];
  const here = pl.heroes.some(h => cheb(h.tile, v.tile) <= 1);
  const discount = agreementDiscount(st, player);
  const ally = v.owner ?? null;
  const week = weekOf(st.day);
  const where = `the ${kind.name}`;
  const need = (cost: Partial<Record<Res, number>>) => (!here ? `No hero at ${where}` : !canPay(pl, cost) ? 'Cannot afford it' : '');
  const offer = (cost: Partial<Record<Res, number>>, block = ''): AgreementOffer => { const reason = block || need(cost); return { cost, available: !reason, reason }; };
  const out: VillageOffer = { kind, ally, heroHere: here, discount, stock: ally === player ? { ...v.stock } : {} };
  if (has('alliance')) out.alliance = offer(scaleCost(ALLIANCE_COST, discount), ally === player ? 'Already allied' : ally !== null ? 'Allied to another power' : '');
  if (has('guides')) out.guides = { ...offer(scaleCost(GUIDES_COST, discount), st.day <= pl.guidesUntil ? 'Guides already hired this week' : ''), activeUntil: pl.guidesUntil };
  if (has('boatmen')) out.boatmen = { ...offer(scaleCost(BOATMEN_COST, discount), st.day <= (pl.boatmenUntil ?? 0) ? 'Boatmen already hired this week' : ''), activeUntil: pl.boatmenUntil ?? 0 };
  if (has('contract')) {
    const mine = (pl.contracts ?? []).find(c => c.from === v.id && st.day <= c.until);
    out.contract = { ...offer(scaleCost(CONTRACT_COST, discount), mine ? 'A contract is already running' : ''), income: { ...CONTRACT_INCOME }, days: CONTRACT_DAYS, activeUntil: mine?.until ?? 0 };
  }
  if (has('scouts')) out.scouts = offer(scaleCost(SCOUTS_COST, discount), (pl.scouted ?? []).includes(v.id) ? 'Their scouts have mapped the land for you' : '');
  if (has('trade')) {
    const traded = (pl.traded ?? {})[v.id] === week || (!kind.agreements.includes('boatmen') && !v.community && pl.tradeWeek === week && !pl.traded);
    const reason = !here ? `No hero at ${where}` : traded ? 'Already traded this week' : '';
    out.trade = { available: !reason, reason, deals: kind.trade.map(id => ({ id, give: { ...TRADE_DEALS[id].give }, get: { ...TRADE_DEALS[id].get }, affordable: canPay(pl, TRADE_DEALS[id].give) })) };
  }
  return out;
}

/**
 * Sign an agreement with a community for the current player (a hero must be at it). What each kind offers is in
 * communities.json: 'alliance' (one ally at a time), 'guides' (open-ground cost in forest until the week ends),
 * 'boatmen' (free, faster boats until the week ends), 'contract' (coin each day for a week), 'scouts' (the land
 * around it mapped, once) and 'trade' (once a week at each community; `deal` picks one of its deals).
 */
export function signAgreement(st: WorldState, villageId: string, kind: AgreementKind, deal?: TradeDeal): boolean {
  const p = st.turn, pl = st.players[p];
  const v = villageOf(st, villageId);
  const offer = v && villageOffer(st, villageId, p);
  if (!v || !offer || st.winner !== null) return false;
  const take = (o: AgreementOffer | undefined) => { if (!o?.available) return false; pay(pl, o.cost); return true; };
  if (kind === 'alliance') {
    if (!take(offer.alliance)) return false;
    v.owner = p;
    revealAround(st, p);
    note(st, p, `${pl.name} sign an alliance with ${v.name}.`);
    return true;
  }
  if (kind === 'guides') {
    if (!take(offer.guides)) return false;
    pl.guidesUntil = weekOf(st.day) * 7;
    note(st, p, `${pl.name} hire guides from ${v.name} until the week's end.`);
    return true;
  }
  if (kind === 'boatmen') {
    if (!take(offer.boatmen)) return false;
    pl.boatmenUntil = weekOf(st.day) * 7;
    note(st, p, `${pl.name} hire boatmen from ${v.name} until the week's end.`);
    return true;
  }
  if (kind === 'contract') {
    if (!take(offer.contract)) return false;
    pl.contracts = [...(pl.contracts ?? []).filter(c => st.day <= c.until), { from: v.id, until: st.day + CONTRACT_DAYS, income: { ...CONTRACT_INCOME } }];
    note(st, p, `${pl.name} sign a fur contract with ${v.name}: ${resText(CONTRACT_INCOME)} a day for ${CONTRACT_DAYS} days.`);
    return true;
  }
  if (kind === 'scouts') {
    if (!take(offer.scouts)) return false;
    pl.scouted = [...(pl.scouted ?? []), v.id];
    revealAround(st, p, SCOUTS_RADIUS, v.tile);
    note(st, p, `Scouts from ${v.name} map the land for ${pl.name}.`);
    return true;
  }
  if (kind === 'trade') {
    const id = deal ?? offer.kind.trade[0];
    const d = TRADE_DEALS[id];
    if (!d || !offer.trade?.available || !offer.kind.trade.includes(id) || !canPay(pl, d.give)) return false;
    pay(pl, d.give);
    addRes(pl, d.get);
    pl.traded = { ...(pl.traded ?? {}), [v.id]: weekOf(st.day) };
    pl.tradeWeek = weekOf(st.day);
    note(st, p, `${pl.name} trade with ${v.name}: ${resText(d.give)} for ${resText(d.get)}.`);
    return true;
  }
  return false;
}

/** The allied player buys warriors from the village's weekly stock into a hero's army (the given hero, else the active one if it is there, else any hero there). */
export function recruitAtVillage(st: WorldState, villageId: string, unit: string, n: number, heroId?: string): boolean {
  const p = st.turn, pl = st.players[p];
  const v = villageOf(st, villageId);
  if (!v || v.owner !== p || !v.stock || !Number.isInteger(n) || n <= 0) return false;
  const hero = heroNear(st, p, v.tile, heroId);
  if (!hero) return false;
  const have = v.stock[unit] ?? 0, cost = unitCost(unit) * n;
  if (n > have || cost > pl.resources.coin) return false;
  const slot = hero.army.find(a => a.unit === unit);
  if (!slot && hero.army.length >= MAX_STACKS) return false;
  v.stock[unit] = have - n;
  pl.resources.coin -= cost;
  if (slot) slot.count += n; else hero.army.push({ unit, count: n });
  note(st, p, `${pl.name} recruit ${n} ${UNITS[unit].name} at ${v.name}.`);
  return true;
}

// ------------------------------------------------------------------ the river routes

const holdsRoutes = (st: WorldState, p: number) => ROUTE_OBJECTS.every(id => st.objects.find(o => o.id === id)?.owner === p);
/** Consecutive own turns that began with this player holding both route outposts and the Island Trading Post. ROUTE_DAYS of them wins. */
export const routeHold = (st: WorldState, player: number): number => st.players[player].routeDays;

export function endTurn(st: WorldState): WorldEvent[] {
  const events: WorldEvent[] = [];
  if (st.winner !== null || st.encounter) return events;
  st.turn = (st.turn + 1) % st.players.length;
  if (st.turn === 0) {
    st.day += 1;
    const income = st.players.map((pl, i) => {
      const got: Partial<Record<Res, number>> = {};
      for (const o of st.objects) if (o.owner === i) for (const r of RESOURCES) {
        let v = (o.type === 'town' ? TOWN_INCOME[r] : o.income?.[r]) ?? 0;
        if (o.type === 'town') v += townDefs(o).reduce((n, b) => n + (b.income?.[r] ?? 0), 0);
        if (o.crop && isWinter(st)) v = Math.floor(v / 2); // the fields lie under snow
        if (v) got[r] = (got[r] ?? 0) + v;
      }
      // fur contracts pay every day they run
      for (const c of pl.contracts ?? []) if (st.day <= c.until) for (const r of RESOURCES) if (c.income[r]) got[r] = (got[r] ?? 0) + Math.round(c.income[r]! * (isWinter(st) ? WINTER_FURS : 1));
      for (const h of pl.heroes) for (const r of ['coin', 'timber'] as const) { const v = itemSum(h, r); if (v) got[r] = (got[r] ?? 0) + v; }
      pl.contracts = (pl.contracts ?? []).filter(c => st.day < c.until);
      addRes(pl, got);
      return got;
    });
    events.push({ type: 'day', day: st.day, income });
    if (st.winterFrom && st.day === st.winterFrom) {
      note(st, -1, 'The first snow of winter: the fords are frozen and easy to cross, and every march is slower.');
      events.push({ type: 'winter' });
      // a boat lying on a ford is caught in the ice: its hero is ashore
      for (const pl of st.players) for (const h of pl.heroes) if (h.afloat && terrainAt(st, h.tile) === 'F') h.afloat = false;
    }
    if (dayOfWeek(st.day) === 1) {
      for (const o of st.objects) if (o.type === 'town' && o.stock) {
        const camp = factionOf(o.faction).campGrowth;
        const held = camp && o.owner != null ? st.objects.filter(h => h.owner === o.owner && (h.type === 'mine' || ROUTE_OBJECTS.includes(h.id))).length : 0;
        const bonus = 1 + townDefs(o).reduce((n, b) => n + (b.growth ?? 0), 0) + (camp ? Math.min(camp.max, camp.per * held) : 0);
        for (const u of available(o)) o.stock[u] = (o.stock[u] ?? 0) + Math.round(growthOf(o.faction!)[u] * bonus);
      } else if (o.type === 'village') o.stock = { ...communityOf(o).stock };
      note(st, -1, `Week ${weekOf(st.day)} begins: new recruits gather in the towns.`);
    }
  }
  const pl = st.players[st.turn];
  for (const h of pl.heroes) h.mp = maxMove(st, st.turn, h);
  revealAround(st, st.turn);
  events.push({ type: 'turn', player: st.turn });
  // the river routes: count this turn if all three posts are held, else start again
  const toWin = routeDaysToWin(st);
  pl.routeDays = toWin && holdsRoutes(st, st.turn) ? pl.routeDays + 1 : 0;
  if (toWin && pl.routeDays >= toWin) {
    st.winner = st.turn;
    st.winReason = 'routes';
    note(st, -1, `${pl.name} have held the river routes for ${toWin} days and win!`);
    events.push({ type: 'win', player: st.turn, how: 'routes' });
  } else if (!pl.heroes.length && !st.objects.some(o => o.type === 'town' && !o.gone && o.owner === st.turn)) {
    st.winner = (st.turn + 1) % st.players.length;
    st.winReason = 'elimination';
    events.push({ type: 'win', player: st.winner, how: 'elimination' });
  }
  return events;
}

export const weekOf = (day: number) => Math.floor((day - 1) / 7) + 1;
export const dayOfWeek = (day: number) => ((day - 1) % 7) + 1;

/** What a trait is worth, as a multiple of a figure's power. Fitted on 1,400 army pairs fought out by the battle AI
 * (tests/power.test.ts, POWER=1 POWER_DUMP=...), half used to fit and half to check, then rounded. Traits not listed
 * (drilled, inspire, ambush, heavy) came out near 1 or unstable between the halves. `musket` and `bayonet` count
 * only for shooters: a musket shooter fires every other turn, a bow every turn, and a shooter without a bayonet
 * fights at half strength in melee. */
const TRAIT_WORTH: Partial<Record<Trait, number>> = { rapid: 1.25, skirmish: 1.15, charge: 1.15, platoon: 1.1 /* a guess: refit in tests/power.test.ts once units carry it */, colours: 0.85, woodland: 1.1, grapeshot: 1.45 };
const SHOOTER_TRAIT_WORTH: Partial<Record<Trait, number>> = { musket: 1.1, bayonet: 1.15 };
/** Speed's worth: (speed / 5) to this power. */
const SPEED_WORTH = 0.15;

/** What one figure of a unit is worth in a fight: sqrt(hp x damage) as in Lanchester's law (it matters both for
 * what it deals and for how long it lasts), with hp raised by defence and damage by attack (+5% a point over 5),
 * times what its traits and speed are worth (TRAIT_WORTH). The traits make it fair between the factions: the old
 * figure (a fifth more for every shooter, nothing for traits) rated French armies about 3% too strong against
 * Haudenosaunee ones, and missed that bows never reload and Club Warriors charge. */
export function figurePower(unit: string): number {
  const u = UNITS[unit];
  const hp = u.hp * (1 + 0.05 * (u.defense - 5));
  const dmg = (u.dmg[0] + u.dmg[1]) / 2 * (1 + 0.05 * (u.attack - 5));
  let worth = (u.speed / 5) ** SPEED_WORTH;
  for (const t of u.traits) worth *= (TRAIT_WORTH[t] ?? 1) * (u.range > 0 ? SHOOTER_TRAIT_WORTH[t] ?? 1 : 1);
  return Math.sqrt(hp * dmg) * worth;
}

/** How strong an army is in battle terms: the sum of count x figurePower, scaled so one Habitant Militia is about
 * 10. Calibrated against battles fought out by the battle AI (tests/power.test.ts, POWER=1): on 700 fresh army pairs
 * the stronger army by this measure wins 98% of the time, with no lean between French and Haudenosaunee armies
 * (bias 0.002). A ratio of 1.0 is an even fight; 1.08 wins about 70% of the time, 1.10 75%, 1.13 80%, 1.21 90%.
 * Additive over stacks, so garrisons and field armies can be added up and shared out. */
export function armyPower(army: ArmyStack[]): number {
  return 3 * army.reduce((n, a) => n + a.count * figurePower(a.unit), 0);
}

// ------------------------------------------------------------------ save and load

export const SAVE_VERSION = 1;

/** The whole world as JSON text. Everything in the state is plain data, so it round-trips exactly. */
export function serializeWorld(st: WorldState): string {
  return JSON.stringify({ version: SAVE_VERSION, state: st });
}

/** Rebuild a world from `serializeWorld` output. Throws a clear error for bad or unknown-version saves. */
export function deserializeWorld(json: string): WorldState {
  let data: { version?: unknown; state?: WorldState };
  try { data = JSON.parse(json); } catch { throw new Error('Save file is not valid JSON.'); }
  if (!data || typeof data !== 'object') throw new Error('Save file is not a saved game.');
  if (data.version !== SAVE_VERSION) throw new Error(`Unsupported save version ${String(data.version)} (this game reads version ${SAVE_VERSION}).`);
  const s = data.state;
  if (!s || !Array.isArray(s.players) || !Array.isArray(s.objects) || !Array.isArray(s.terrain) || typeof s.day !== 'number') throw new Error('Save file is damaged: the game state is incomplete.');
  return s;
}

// ------------------------------------------------------------------ the battle for the pending encounter

/** Woods and rocks of each battlefield painting: the towns' own, and for the others the first layouts, which the
 * balance reports still use (a fight on the map lays its field out from its seed, in fields.ts). */
export const BATTLEFIELDS: Record<string, { woods: string[]; rocks: string[] }> = {
  'B-01': { woods: battleInfo('forest-edge').woods, rocks: battleInfo('forest-edge').rocks },
  'B-02': { woods: ['0,0', '1,0', '9,0', '10,0', '0,6', '10,6', '4,3'], rocks: ['5,1', '6,5'] },
  'B-03': { woods: ['2,1', '3,4', '7,2', '8,5', '5,0', '5,6', '1,5', '9,1', '6,3'], rocks: ['4,2', '6,5'] },
  'B-04': { woods: ['0,0', '0,6'], rocks: ['5,3'] },
  'B-05': { woods: ['0,0', '0,6', '10,0'], rocks: ['5,3'] },
  'B-11': { woods: ['0,0', '0,6'], rocks: ['5,3'] },
  'B-12': { woods: ['0,0', '0,6'], rocks: ['5,3'] },
};
/** Who commands a town's garrison when no hero is home. */
export const townHeroOf = (faction: string): { name: string; portrait: string } => factionOf(faction).townHero;

/**
 * The battle for the pending encounter, set up the same way for a human, the AI and the AI-vs-AI tests:
 * the battlefield for the terrain (or the town's own), the defending hero or town command, and a town's walls.
 */
export function encounterBattle(st: WorldState, id: string, seed: number): BattleState {
  const e = st.encounter!;
  const d = encounterArmies(st);
  const att = st.players[st.turn];
  const attacker = heroById(st, d.attacker)!.hero;
  const left: ArmySetup = { faction: att.faction, name: att.name, hero: battleHero(st, d.attacker), army: attacker.army };
  let rightHero: ArmySetup['hero'] = { name: d.defenderName, portrait: d.army[0]?.unit ?? '', attack: 0, defense: 0, command: 0 };
  const town = e.kind === 'town' ? st.objects.find(x => x.id === e.object)! : null;
  if (e.kind === 'hero' && d.defenderHero) rightHero = battleHero(st, d.defenderHero);
  else if (town) rightHero = { ...townHeroOf(town.faction!), attack: 1, defense: 2, command: 3 };
  const bg = town ? factionOf(d.defenderFaction).siegeBackground
    : d.terrain === 'f' ? 'B-03' : d.terrain === 'F' || d.terrain === 'P' ? 'B-02' : 'B-01';
  const right: ArmySetup = { faction: d.defenderFaction, name: d.defenderName, hero: rightHero, army: d.army };
  const field: Field = town ? { background: bg, ...BATTLEFIELDS[bg] } : layField(bg, seed, isWinter(st));
  const bst = createCustomBattle(id, seed, left, right, bg, field.woods, field.rocks, field);
  if (isWinter(st)) bst.winter = true;
  if (town) fortify(bst, d.defenderFaction, wallsOf(town));
  return bst;
}
