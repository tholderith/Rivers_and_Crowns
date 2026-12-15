// The campaign: three chapters (scenarios) for any faction, each against a different rival. The player
// always holds the west start. The best hero at the end of a won chapter carries their level, skills and part
// of their army into the next one.
import campaignJson from '../data/campaign.json';
import { FACTION_IDS } from '../data/factions';
import { type ArmyStack, type HeroState, type WorldState, MAX_STACKS, ROSTER, makeHero, maxMove, refreshMove, rerollItem } from './world';
import { type Difficulty, newWorld } from './mapAi';

export interface ChapterDef { name: string; scenario: string; intro: string; won: string }
export interface CampaignDef { id: string; name: string; blurb: string; carryShare: number; chapters: ChapterDef[] }
export const CAMPAIGN = campaignJson as CampaignDef;

/** What a hero brings from one chapter into the next. */
export interface Carry {
  id: string;
  xp: number;
  level: number;
  attack: number;
  defense: number;
  command: number;
  skills: Record<string, number>;
  pendingSkills: [string, string][];
  army: ArmyStack[];
  items?: string[]; // equipment
}

/** A campaign in progress: who plays, at what difficulty, the chapter to play next and what it starts with. */
export interface CampaignState {
  faction: string;
  difficulty: Difficulty;
  chapter: number; // the chapter to play (0-based); CAMPAIGN.chapters.length when the campaign is won
  carry: Carry | null; // brought into `chapter` (null in the first chapter)
}

export const newCampaign = (faction: string, difficulty: Difficulty = 'normal'): CampaignState => {
  if (!FACTION_IDS.includes(faction)) throw new Error(`Unknown faction: ${faction}`);
  return { faction, difficulty, chapter: 0, carry: null };
};

/** The rival of each chapter: the other factions in turn. */
export const rivalsOf = (faction: string): string[] => FACTION_IDS.filter(f => f !== faction).slice(0, CAMPAIGN.chapters.length);
export const chapterRival = (c: CampaignState, chapter = c.chapter): string => rivalsOf(c.faction)[chapter % rivalsOf(c.faction).length];
export const campaignDone = (c: CampaignState) => c.chapter >= CAMPAIGN.chapters.length;

/** Add stacks to an army, joining stacks of the same unit, up to MAX_STACKS (stacks that find no slot are lost). */
export function mergeArmy(army: ArmyStack[], add: ArmyStack[]): ArmyStack[] {
  const out = army.map(a => ({ ...a }));
  for (const a of add) {
    if (a.count <= 0) continue;
    const same = out.find(s => s.unit === a.unit);
    if (same) same.count += a.count;
    else if (out.length < MAX_STACKS) out.push({ ...a });
  }
  return out;
}

/** What player `p`'s best hero (most experience) brings into the next chapter: everything they learned and
 * `CAMPAIGN.carryShare` of each stack, rounded down. Null if the player has no heroes left. */
export function carryFrom(st: WorldState, p = 0): Carry | null {
  const best = [...st.players[p].heroes].sort((a, b) => b.xp - a.xp)[0];
  if (!best) return null;
  return {
    id: best.id, xp: best.xp, level: best.level, attack: best.attack, defense: best.defense, command: best.command,
    skills: { ...best.skills }, pendingSkills: best.pendingSkills.map(x => [...x] as [string, string]),
    ...(best.items?.length ? { items: [...best.items] } : {}),
    army: best.army.map(a => ({ unit: a.unit, count: Math.floor(a.count * CAMPAIGN.carryShare) })).filter(a => a.count > 0),
  };
}

/** Put a carried hero in place of player `p`'s first hero (their army joins the start army). If the carried hero
 * is another of the start heroes, the two swap places. */
export function applyCarry(st: WorldState, p: number, carry: Carry): void {
  const pl = st.players[p];
  const def = ROSTER[pl.faction]?.find(d => d.id === carry.id);
  const first = pl.heroes[0];
  if (!def || !first) return;
  let h: HeroState = first;
  if (first.id !== carry.id) {
    const j = pl.heroes.findIndex(x => x.id === carry.id);
    const oldDef = ROSTER[pl.faction].find(d => d.id === first.id)!;
    if (j > 0) pl.heroes[j] = makeHero(oldDef, pl.heroes[j].tile, pl.heroes[j].army);
    h = makeHero(def, first.tile, first.army);
    pl.heroes[0] = h;
  }
  Object.assign(h, {
    xp: carry.xp, level: carry.level, attack: carry.attack, defense: carry.defense, command: carry.command,
    skills: { ...carry.skills }, pendingSkills: carry.pendingSkills.map(x => [...x] as [string, string]),
  });
  h.army = mergeArmy(h.army, carry.army);
  if (carry.items?.length) {
    h.items = [...carry.items];
    for (const o of st.objects) if (o.item && h.items.includes(o.item)) rerollItem(st, o); // no second one on this map
  }
  refreshMove(h);
  h.mp = maxMove(st, p, h);
  pl.active = 0;
}

/** The world of the campaign's current chapter: the player in the west against the chapter's rival AI. */
export function chapterWorld(c: CampaignState, seed: number): WorldState {
  const ch = CAMPAIGN.chapters[c.chapter];
  if (!ch) throw new Error(`The campaign has no chapter ${c.chapter + 1}`);
  const st = newWorld(seed, ['normal', c.difficulty], [c.faction, chapterRival(c)], ch.scenario);
  st.chapter = c.chapter;
  if (c.carry) applyCarry(st, 0, c.carry);
  return st;
}

/** The campaign after its current chapter was won in `st`: the next chapter, carrying the best hero. */
export const advance = (c: CampaignState, st: WorldState): CampaignState => ({ ...c, chapter: c.chapter + 1, carry: carryFrom(st, 0) });
