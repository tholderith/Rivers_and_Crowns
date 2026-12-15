// Saved games in this browser: the autosave behind Continue, three named slots, and a save as a piece of text
// that can be carried to another browser (from the web page to the installed app, say). No DOM here.

import { type WorldState, dayOfWeek, deserializeWorld, scenarioOf, serializeWorld, weekOf } from '../sim/world';
import { type CampaignState, CAMPAIGN } from '../sim/campaign';
import { DIFFICULTIES, DIFFICULTY_NAME, difficultyOf } from '../sim/mapAi';
import { UNITS } from '../sim/battle';
import { EVENTS, ITEMS } from '../sim/finds';
import { FACTION_IDS } from '../data/factions';

export type Ctrl = 'human' | 'ai';
export const AUTOSAVE_KEY = 'rivers-and-crowns-save';
export const SLOTS = 3;
export const MAX_NAME = 40;
const slotKey = (n: number) => `rivers-and-crowns-slot-${n + 1}`;

export interface SavedGame {
  name?: string; // what the player called it (slots only)
  savedAt?: number;
  ctrl: [Ctrl, Ctrl];
  world: string; // serializeWorld
  campaign?: CampaignState; // a campaign chapter carries its campaign along
}

/** The parts of localStorage used here, so tests can pass their own. */
export type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export const makeSave = (world: WorldState, ctrl: [Ctrl, Ctrl], campaign: CampaignState | null, name?: string): SavedGame => ({
  ...(name ? { name } : {}), savedAt: Date.now(), ctrl: [...ctrl], world: serializeWorld(world),
  ...(campaign && world.chapter != null && campaign.chapter === world.chapter ? { campaign } : {}),
});

/** One line on a saved game: scenario, sides and date. */
export function describeSave(s: SavedGame): string {
  const w = deserializeWorld(s.world);
  const { ctrl } = s;
  const human = ctrl.indexOf('human'), ai = ctrl.indexOf('ai');
  const who = human >= 0 && ai < 0 ? 'Hotseat' : w.players[Math.max(0, human)].name;
  return `${w.chapter != null ? `Chapter ${w.chapter + 1} · ` : ''}${scenarioOf(w.scenario).name} · ${who}${human >= 0 && ai >= 0 ? ` vs ${DIFFICULTY_NAME[difficultyOf(w, ai)]} AI` : ''} · week ${weekOf(w.day)}, day ${dayOfWeek(w.day)}`;
}

/** What a new save is called unless the player types something else. */
export const suggestName = (w: WorldState): string => `${scenarioOf(w.scenario).name}, week ${weekOf(w.day)} day ${dayOfWeek(w.day)}`;
export const cleanName = (name: string): string => name.replace(/[<>"&]/g, '').replace(/\s+/g, ' ').trim().slice(0, MAX_NAME);

/**
 * Check a saved game that may come from anywhere, and return only the fields we know. Throws an error the player can
 * read. The game puts names and log lines from the state straight into the page, so text with markup in it is refused.
 */
export function checkSave(data: unknown): SavedGame {
  const bad = (why: string) => new Error(`This is not a saved game that can be loaded: ${why}.`);
  const s = data as Partial<SavedGame> | null;
  if (!s || typeof s !== 'object' || typeof s.world !== 'string') throw bad('it has no game in it');
  if (!Array.isArray(s.ctrl) || s.ctrl.length !== 2 || s.ctrl.some(c => c !== 'human' && c !== 'ai')) throw bad('the players are missing');
  const w = deserializeWorld(s.world);
  if (w.players.length !== 2 || w.players.some(p => !FACTION_IDS.includes(p.faction) || !Array.isArray(p.heroes))) throw bad('it has a faction this game does not know');
  if (w.winner != null || w.encounter) throw bad('the game in it is already over');
  const armies = [...w.players.flatMap(p => p.heroes.map(h => h.army)), ...w.objects.flatMap(o => (o.army ? [o.army] : []))];
  if (armies.some(a => !Array.isArray(a) || a.some(x => !UNITS[x.unit] || !Number.isFinite(x.count)))) throw bad('it has a unit this game does not know');
  const items = [...w.players.flatMap(p => p.heroes.flatMap(h => h.items ?? [])), ...w.objects.flatMap(o => [...(o.item ? [o.item] : []), ...(o.loot ?? [])]), ...(s.campaign?.carry?.items ?? [])];
  if (items.some(i => !ITEMS[i]) || w.objects.some(o => o.event && !EVENTS[o.event])) throw bad('it has a find this game does not know');
  if (hasMarkup(w)) throw bad('it has text in it that the game did not write');
  const c = s.campaign;
  const campaign = c && typeof c === 'object' && c.chapter === w.chapter && c.chapter < CAMPAIGN.chapters.length
    && FACTION_IDS.includes(c.faction) && DIFFICULTIES.includes(c.difficulty) && !hasMarkup(c) ? c : undefined;
  const name = typeof s.name === 'string' ? cleanName(s.name) : '';
  return {
    ...(name ? { name } : {}), ...(typeof s.savedAt === 'number' ? { savedAt: s.savedAt } : {}),
    ctrl: [s.ctrl[0], s.ctrl[1]], world: s.world, ...(campaign ? { campaign } : {}),
  };
}

function hasMarkup(x: unknown): boolean {
  if (typeof x === 'string') return /[<>"]/.test(x);
  if (Array.isArray(x)) return x.some(hasMarkup);
  return !!x && typeof x === 'object' && Object.entries(x).some(([k, v]) => hasMarkup(k) || hasMarkup(v));
}

// ------------------------------------------------------------------ this browser

function read(store: Store, key: string): SavedGame | null {
  try {
    const raw = store.getItem(key);
    return raw ? checkSave(JSON.parse(raw)) : null;
  } catch { return null; }
}
export const readAutosave = (store: Store): SavedGame | null => read(store, AUTOSAVE_KEY);
export const writeAutosave = (store: Store, s: SavedGame) => store.setItem(AUTOSAVE_KEY, JSON.stringify(s));
export const readSlots = (store: Store): (SavedGame | null)[] => Array.from({ length: SLOTS }, (_, n) => read(store, slotKey(n)));
export const writeSlot = (store: Store, n: number, s: SavedGame) => store.setItem(slotKey(n), JSON.stringify(s));
export const clearSlot = (store: Store, n: number) => store.removeItem(slotKey(n));

// ------------------------------------------------------------------ as text

const PREFIX = 'RC1:';

async function pipe(bytes: Uint8Array<ArrayBuffer>, through: CompressionStream | DecompressionStream): Promise<Uint8Array<ArrayBuffer>> {
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(through)).arrayBuffer());
}

/** A saved game as one line of text (compressed). */
export async function exportSave(s: SavedGame): Promise<string> {
  const packed = await pipe(new TextEncoder().encode(JSON.stringify(s)), new CompressionStream('gzip'));
  let bin = '';
  for (let i = 0; i < packed.length; i += 0x8000) bin += String.fromCharCode(...packed.subarray(i, i + 0x8000));
  return PREFIX + btoa(bin);
}

/** Read text made by `exportSave`. Throws an error the player can read. */
export async function importSave(text: string): Promise<SavedGame> {
  const t = text.replace(/\s+/g, '');
  if (!t.startsWith(PREFIX)) throw new Error(`This is not a saved game: the text should start with ${PREFIX}`);
  let data: unknown;
  try {
    const bytes = Uint8Array.from(atob(t.slice(PREFIX.length)), c => c.charCodeAt(0));
    data = JSON.parse(new TextDecoder().decode(await pipe(bytes, new DecompressionStream('gzip'))));
  } catch { throw new Error('The saved game is cut short or damaged. Copy all of it and try again.'); }
  return checkSave(data);
}
