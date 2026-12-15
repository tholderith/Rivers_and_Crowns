// What can be found on the map: hero equipment and short events with a choice. The definitions and the sums over
// what a hero carries; the world rules that use them are in world.ts. Pure: no DOM, no dice of its own.

import equipmentJson from '../data/equipment.json';
import eventsJson from '../data/events.json';
import type { Res } from './world';

export type Effect =
  | 'attack' | 'defense' | 'command' | 'morale' | 'ranged' | 'melee' | 'surgery'
  | 'move' | 'sight' | 'woods' | 'ford' | 'snow' | 'discount' | 'coin' | 'timber';

export interface ItemDef { name: string; sprite: string; effect: Partial<Record<Effect, number>>; text: string }

const entries = <T>(json: object) => Object.fromEntries(Object.entries(json).filter(([k]) => !k.startsWith('_'))) as Record<string, T>;
export const ITEMS = entries<ItemDef>(equipmentJson);
export const ITEM_IDS = Object.keys(ITEMS);

/** Everything a hero carries that adds to one effect, added up. */
export const itemSum = (h: { items?: string[] }, effect: Effect): number =>
  (h.items ?? []).reduce((n, id) => n + (ITEMS[id]?.effect[effect] ?? 0), 0);

export interface SiteChoice {
  label: string;
  cost?: Partial<Record<Res, number>>;
  day?: boolean; // takes the rest of the hero's day
  give?: Partial<Record<Res, number>>;
  xp?: number;
  item?: boolean; // a piece of equipment no one has found yet
  troops?: { tier: number; count: number }; // of the hero's own faction
  reveal?: number | 'foe'; // tiles around the place, or the rival town and its surroundings
  rest?: boolean; // the hero's movement for today back
}
export interface SiteEvent { kind: string; name: string; text: string; choices: SiteChoice[] }
export const EVENTS = entries<SiteEvent>(eventsJson);
/** The map sprite of each kind of place. */
export const PLACES = (eventsJson as unknown as { _places: Record<string, string> })._places;
/** The events that can be drawn for a kind of place. */
export const eventsOf = (kind: string | undefined): string[] => Object.keys(EVENTS).filter(id => EVENTS[id].kind === kind);
