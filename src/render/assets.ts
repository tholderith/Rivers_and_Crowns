// Every texture the battle needs, loaded once up front.
import { Assets, type Texture } from 'pixi.js';
import { UNITS } from '../sim/battle';
import { FACTIONS, FACTION_IDS } from '../data/factions';
import { ROSTER } from '../sim/world';

export const asset = (p: string): string => `${import.meta.env.BASE_URL}assets/${p}`;
const sprite = (card: string, n: number): string => asset(`sprites/${card}/${card}-${String(n).padStart(2, '0')}.webp`);

export const PROPS = {
  maples: sprite('B-06', 1),
  pines: sprite('B-06', 2),
  thicket: sprite('B-06', 3),
  boulder: sprite('B-06', 4),
  boulders: sprite('B-06', 5),
  fence: sprite('B-06', 7),
  puff: sprite('B-09', 1),
  smokeBank: sprite('B-09', 2),
  cannonBlast: sprite('B-09', 3),
  flash: sprite('B-09', 5),
  dust: sprite('B-09', 6),
  dirt: sprite('B-09', 7),
  iconCover: sprite('I-05', 7),
  iconWavering: sprite('I-05', 9),
  iconRallied: sprite('I-05', 10),
  iconUnloaded: sprite('I-05', 11),
  iconDefend: sprite('I-05', 1),
} as const;

/** Town walls are drawn as one sprite per hex row of wall column 8 (art/incoming/siege-walls/v5/tools/make_walls_v5.py).
 * The walls follow the attackers' (west) edges of the column-8 hexes, so defenders in those hexes stand behind them.
 * Every slice is a 160 x 192 px canvas whose left edge sits WALL_SLICE.dx px from the wall line (between the
 * column's even and odd row centres) and whose top sits WALL_SLICE.dy px above the row centre; the slices join into
 * one continuous structure. */
export const WALL_SLICE = { w: 160, dx: -100, dy: -132 };
const wallSlice = (kind: string, row: number): string => asset(`sprites/B-10/${kind}-r${row}.webp`);
const rowsOf = (kind: string, rows: number[]): Record<number, string> => Object.fromEntries(rows.map(r => [r, wallSlice(kind, r)]));
const ALL_ROWS = [0, 1, 2, 3, 4, 5, 6];
/** Faction -> wall level -> row -> slice url (walls 2 has a gate/entrance slice in row 3). */
export const SIEGE_WALLS: Record<string, Record<number, Record<number, string>>> = Object.fromEntries(
  Object.entries(FACTIONS).filter(([, f]) => f.walls).map(([id, f]) => [id, { 1: rowsOf(`${f.walls}1`, [1, 3, 5]), 2: rowsOf(`${f.walls}2`, ALL_ROWS) }]));
/** The wall art of a faction; one without its own (walls: "" in factions.json) uses the first faction's. */
export const siegeWallsOf = (faction: string) => SIEGE_WALLS[faction] ?? SIEGE_WALLS[Object.keys(SIEGE_WALLS)[0]];

export type Pose = 'ready' | 'attack' | 'reload' | 'defeated';
const POSES: Pose[] = ['ready', 'attack', 'reload', 'defeated'];

// ------------------------------------------------------------------ missing art
// A faction can ship before its art does. Units and portraits whose files are not there use a stand-in from the first
// faction (a unit of the nearest tier), so every screen still works. `probeArt` finds what is missing.

const unitStandIn = new Map<string, string>();
const missingPortraits = new Set<string>();
const loads = (url: string) => new Promise<boolean>(res => {
  if (typeof Image === 'undefined') { res(true); return; }
  const img = new Image();
  img.onload = () => res(true);
  img.onerror = () => res(false);
  img.src = url;
});
const rawPose = (unit: string, pose: Pose): string => sprite(unit, UNITS[unit].poses[pose]);
const portraitPath = (id: string): string => asset(`portraits/${id}/${id}-01.webp`);

/** The same-tier (else nearest-tier) unit of the first faction, which always has art. */
function standInFor(unit: string): string {
  const first = FACTION_IDS[0], tier = UNITS[unit].tier;
  const pool = Object.keys(UNITS).filter(id => UNITS[id].faction === first && !unitStandIn.has(id));
  return pool.sort((a, b) => Math.abs(UNITS[a].tier - tier) - Math.abs(UNITS[b].tier - tier))[0] ?? unit;
}

const probed = new Map<string, Promise<void>>();
/** Check the art of these units (and the hero portraits) once; those with files missing get a stand-in. */
export function probeArt(units: string[] = Object.keys(UNITS)): Promise<void> {
  const jobs = units.filter(u => UNITS[u]).map(u => {
    if (!probed.has(u)) probed.set(u, (async () => {
      const ok = await Promise.all(POSES.map(p => loads(rawPose(u, p))));
      if (ok.includes(false)) unitStandIn.set(u, standInFor(u));
    })());
    return probed.get(u)!;
  });
  const ids = new Set<string>(FACTION_IDS.map(f => FACTIONS[f].townHero.portrait));
  for (const list of Object.values(ROSTER)) for (const h of list) ids.add(h.portrait);
  for (const id of ids) if (id.startsWith('H-') && !probed.has(id)) probed.set(id, loads(portraitPath(id)).then(ok => { if (!ok) missingPortraits.add(id); }));
  return Promise.all([...jobs, ...[...ids].map(i => probed.get(i)).filter(Boolean)]).then(() => undefined);
}
void probeArt();

export const poseUrl = (unit: string, pose: Pose): string => {
  const art = unitStandIn.get(unit) ?? unit;
  return rawPose(art, pose);
};
/** A hero portrait; a hero without one yet shows the first faction's portrait of the same number. */
export const portraitUrl = (id: string): string =>
  missingPortraits.has(id) ? portraitPath(`${FACTIONS[FACTION_IDS[0]].townHero.portrait.slice(0, 4)}-0${Number(id.slice(-1)) || 1}`) : portraitPath(id);

/** Load the textures of one battle: only the units in it, so a faction with missing art cannot break other battles. */
/** A battlefield's painting, or the same ground under snow. */
export const fieldUrl = (background: string, winter = false): string => asset(`scenes/${background}${winter ? '-winter' : ''}.webp`);
export async function loadBattleTextures(background: string, units: string[] = Object.keys(UNITS), winter = false): Promise<Record<string, Texture>> {
  await probeArt(units);
  const urls: string[] = [fieldUrl(background, winter), ...Object.values(PROPS)];
  for (const w of Object.values(SIEGE_WALLS)) for (const lvl of Object.values(w)) urls.push(...Object.values(lvl));
  for (const id of new Set(units)) for (const p of POSES) urls.push(poseUrl(id, p));
  const loaded = await Assets.load([...new Set(urls)]);
  return loaded as Record<string, Texture>;
}
