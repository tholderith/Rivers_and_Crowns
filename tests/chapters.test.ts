import { writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CAMPAIGN, advance, applyCarry, carryFrom, chapterRival, chapterWorld, campaignDone, mergeArmy, newCampaign, rivalsOf } from '../src/sim/campaign';
import { FACTION_IDS, factionOf } from '../src/data/factions';
import { MAX_STACKS, deserializeWorld, endTurn, grantXp, scenarioOf, serializeWorld } from '../src/sim/world';
import { aiTurn } from './campaign.test';

describe('campaign chapters', () => {
  it('has three chapters on real scenarios, each against a different rival', () => {
    expect(CAMPAIGN.chapters).toHaveLength(3);
    for (const ch of CAMPAIGN.chapters) expect(scenarioOf(ch.scenario).id).toBe(ch.scenario);
    for (const f of FACTION_IDS) {
      const r = rivalsOf(f);
      expect(r).toHaveLength(3);
      expect(new Set(r).size).toBe(3);
      expect(r).not.toContain(f);
    }
  });

  it('carries equipment on, and leaves no second piece of it on the next map', () => {
    for (let seed = 1; seed <= 12; seed++) {
      const c = newCampaign('french');
      const w = chapterWorld(c, seed);
      const lying = chapterWorld({ ...c, chapter: 1 }, seed).objects.find(o => o.item)!.item!;
      w.players[0].heroes[0].items = [lying, 'boots'];
      const next = chapterWorld(advance(c, w), seed);
      expect(next.players[0].heroes[0].items).toEqual([lying, 'boots']);
      const left = next.objects.map(o => o.item).filter(Boolean);
      expect(left).not.toContain(lying);
      expect(left).not.toContain('boots');
      expect(new Set(left).size).toBe(left.length);
    }
  });

  it('starts each chapter with the player in the west against that chapter\'s rival', () => {
    for (const f of FACTION_IDS) {
      const c = newCampaign(f, 'hard');
      for (let ch = 0; ch < 3; ch++) {
        const w = chapterWorld({ ...c, chapter: ch }, 7);
        expect(w.players[0].faction).toBe(f);
        expect(w.players[1].faction).toBe(chapterRival(c, ch));
        expect(w.scenario).toBe(CAMPAIGN.chapters[ch].scenario);
        expect(w.chapter).toBe(ch);
        expect(w.difficulty).toEqual(['normal', 'hard']);
      }
    }
  });

  it('carries the best hero\'s level, skills, stats and half of each stack', () => {
    const c = newCampaign('wabanaki');
    const w = chapterWorld(c, 3);
    const h = w.players[0].heroes[0];
    grantXp(w, 0, h, 2500);
    h.skills.logistics = 2;
    h.army = [{ unit: h.army[0].unit, count: 21 }, { unit: h.army[1]?.unit ?? h.army[0].unit, count: 1 }];
    const next = advance(c, w);
    expect(next.chapter).toBe(1);
    expect(next.carry).toMatchObject({ id: h.id, level: h.level, xp: h.xp, attack: h.attack, defense: h.defense, command: h.command });
    expect(next.carry!.skills.logistics).toBe(2);
    expect(next.carry!.army).toEqual([{ unit: h.army[0].unit, count: 10 }]); // a stack of 1 halves to nothing
    const w2 = chapterWorld(next, 4);
    const h2 = w2.players[0].heroes[0];
    expect(h2.id).toBe(h.id);
    expect(h2.level).toBe(h.level);
    expect(h2.skills.logistics).toBe(2);
    expect(h2.mpMax).toBeGreaterThan(h2.moveBase); // Logistics counts at once
    expect(h2.mp).toBeGreaterThanOrEqual(h2.mpMax);
    const start = factionOf('wabanaki').startArmy.find(a => a.unit === h.army[0].unit)?.count ?? 0;
    expect(h2.army.find(a => a.unit === h.army[0].unit)!.count).toBe(start + 10);
    // and the chapter survives a save
    expect(deserializeWorld(serializeWorld(w2)).players[0].heroes[0].level).toBe(h.level);
  });

  it('swaps places when the best hero was hired, so no hero is there twice', () => {
    const c = newCampaign('french');
    const w = chapterWorld({ ...c, chapter: 2 }, 5); // the treaty: two heroes a side
    const second = w.players[0].heroes[1];
    grantXp(w, 0, second, 5000);
    const w3 = chapterWorld({ ...c, chapter: 2, carry: carryFrom(w, 0) }, 6);
    const ids = w3.players[0].heroes.map(x => x.id);
    expect(ids[0]).toBe(second.id);
    expect(new Set(ids).size).toBe(ids.length);
    applyCarry(w3, 0, { ...carryFrom(w3, 0)!, id: 'nobody' }); // an unknown hero changes nothing
    expect(w3.players[0].heroes[0].id).toBe(second.id);
  });

  it('merges armies by unit and keeps to the stack limit', () => {
    const full = Array.from({ length: MAX_STACKS }, (_, i) => ({ unit: `u${i}`, count: 1 }));
    expect(mergeArmy(full, [{ unit: 'u0', count: 4 }, { unit: 'new', count: 9 }])).toEqual([{ unit: 'u0', count: 5 }, ...full.slice(1)]);
    expect(mergeArmy([], [{ unit: 'a', count: 0 }])).toEqual([]);
  });

  it('is done after the third chapter', () => {
    let c = newCampaign('english');
    for (let i = 0; i < 3; i++) { expect(campaignDone(c)).toBe(false); c = advance(c, chapterWorld(c, i + 1)); }
    expect(campaignDone(c)).toBe(true);
    expect(() => chapterWorld(c, 1)).toThrow();
    expect(() => newCampaign('dutch')).toThrow();
  });
});

// CHAPTERS=1 GAMES=4 [OUT=file]: the AI plays the whole campaign for every faction, carrying heroes between chapters
describe.skipIf(!process.env.CHAPTERS)('campaign playthrough', () => {
  it('AI vs AI campaigns', async () => {
    const lines: string[] = [];
    let won = 0, played = 0;
    for (const f of FACTION_IDS) {
      for (let g = 0; g < Number(process.env.GAMES ?? 2); g++) {
        let c = newCampaign(f);
        const row: string[] = [];
        for (let tries = 0; !campaignDone(c) && tries < 6; tries++) {
          const w = chapterWorld(c, 1000 * g + 10 * tries + c.chapter + 1);
          let seed = g * 100 + tries;
          for (let t = 0; t < 400 && w.winner === null; t++) { await aiTurn(w, () => seed++); endTurn(w); }
          const carried = c.carry ? `L${c.carry.level}` : 'new';
          row.push(`ch${c.chapter + 1} vs ${chapterRival(c)} (${carried}): ${w.winner === 0 ? 'won' : w.winner === 1 ? 'lost' : 'stalemate'} day ${w.day}`);
          if (w.winner === 0) c = advance(c, w);
        }
        played++;
        if (campaignDone(c)) won++;
        lines.push(`${f} game ${g + 1}: ${row.join('; ')}${campaignDone(c) ? ' -> campaign won' : ''}`);
      }
    }
    lines.push(`campaigns won ${won}/${played}`);
    if (process.env.OUT) writeFileSync(process.env.OUT, lines.join('\n') + '\n');
    expect(played).toBeGreaterThan(0);
  }, 3_600_000);
});
