// The faction table (factions.json), typed, with fallbacks for factions that lack some art.
import json from './factions.json';

export interface FactionStack { unit: string; count: number }
export interface FactionDef {
  name: string;
  /** Hex colour for the battle tint and the UI. */
  color: string;
  /** Music track ids (files in public/assets/music). */
  music: { map: string; town: string };
  /** Siege wall sprite prefix (sprites/B-10/<prefix>1-r1.webp ...). */
  walls: string;
  /** Battlefield painting used when this faction's town is besieged. */
  siegeBackground: string;
  /** The faction's start town: name and map sprite. */
  town: { name: string; sprite: string };
  /** Commands the garrison when no hero is home. */
  townHero: { name: string; portrait: string };
  /** Optional: this building in a besieged town adds one of this unit to its defence. */
  townGun?: { building: string; unit: string };
  /** The battle command only this faction's heroes give (ABILITIES in sim/battle.ts). */
  command?: 'pressOn' | 'rush' | 'makeReady' | 'slipAway';
  garrison: FactionStack[];
  growth: Record<string, number>;
  /** Optional seasonal camps: weekly growth rises by `per` for each mine or route post the owner holds, up to `max`. */
  campGrowth?: { per: number; max: number };
  /** Buildings the AI raises, in order. */
  aiBuild: string[];
  /** Map movement cost in tenths of a point per step. */
  move: { grass: number; forest: number; ford: number; portage: number };
  /** Boats hired at a landing: cost per water tile, the movement spent boarding, the coin fee, and
   * whether the boat is carried over portages (a canoe) instead of being left at the shore. */
  boat: { name: string; sprite: string; water: number; board: number; fee: number; carried: boolean };
  startArmy: FactionStack[];
  startResources: Record<string, number>;
}

const table = json as unknown as { default: string[]; factions: Record<string, FactionDef> };
export const FACTIONS: Record<string, FactionDef> = table.factions;
export const FACTION_IDS: string[] = Object.keys(FACTIONS);
/** West and east start factions when nothing is chosen. */
export const DEFAULT_FACTIONS: [string, string] = [table.default[0], table.default[1]];

/** A faction's definition; an unknown id (e.g. neutral) gets the first faction's, so lookups never crash. */
export const factionOf = (id: string | undefined | null): FactionDef => FACTIONS[id ?? ''] ?? FACTIONS[FACTION_IDS[0]];
export const factionName = (id: string): string => FACTIONS[id]?.name ?? id;
/** CSS colour of a faction; neutral and unknown ids get a muted brown. */
export const factionColor = (id: string): string => FACTIONS[id]?.color ?? '#7a6a4a';
