// Saved games: slots, the text export, and what an import refuses.
import { describe, expect, it } from 'vitest';
import { type Store, SLOTS, checkSave, clearSlot, cleanName, describeSave, exportSave, importSave, makeSave, readAutosave, readSlots, suggestName, writeAutosave, writeSlot } from '../src/ui/saves';
import { encounterBattle, deserializeWorld, endTurn, resolveBattle, serializeWorld } from '../src/sim/world';
import { aiTurn, newWorld } from '../src/sim/mapAi';
import { begin } from '../src/sim/battle';
import { fightOut } from '../src/sim/ai';
import { chapterWorld, newCampaign } from '../src/sim/campaign';

const memory = (): Store => {
  const m = new Map<string, string>();
  return { getItem: k => m.get(k) ?? null, setItem: (k, v) => { m.set(k, v); }, removeItem: k => { m.delete(k); } };
};
const game = (scenario = 'basin') => newWorld(5, ['normal', 'hard'], ['english', 'wabanaki'], scenario);

describe('saved games', () => {
  it('keeps the autosave and three named slots apart', () => {
    const store = memory(), w = game();
    expect(readSlots(store)).toEqual(Array(SLOTS).fill(null));
    writeAutosave(store, makeSave(w, ['human', 'ai'], null));
    writeSlot(store, 1, makeSave(w, ['human', 'ai'], null, 'Before the ford'));
    expect(readSlots(store).map(s => s?.name)).toEqual([undefined, 'Before the ford', undefined]);
    expect(readAutosave(store)!.name).toBeUndefined();
    expect(deserializeWorld(readSlots(store)[1]!.world)).toEqual(w);
    clearSlot(store, 1);
    expect(readSlots(store)[1]).toBeNull();
    expect(readAutosave(store)).not.toBeNull();
  });

  it('still reads an autosave from before slots existed', () => {
    const store = memory();
    store.setItem('rivers-and-crowns-save', JSON.stringify({ ctrl: ['human', 'ai'], world: serializeWorld(game('lake')) }));
    expect(describeSave(readAutosave(store)!)).toBe('The Lake Crossing · English Colony vs Hard AI · week 1, day 1');
  });

  it('carries the campaign with a chapter, and only with its own chapter', async () => {
    const c = newCampaign('french', 'hard'), w = chapterWorld(c, 3);
    expect((await importSave(await exportSave(makeSave(w, ['human', 'ai'], c)))).campaign).toEqual(c);
    expect(makeSave(w, ['human', 'ai'], { ...c, chapter: 1 }).campaign).toBeUndefined();
    expect(makeSave(game(), ['human', 'ai'], c).campaign).toBeUndefined();
  });

  it('exports to text and back, whatever line breaks the text picks up on the way', async () => {
    const s = makeSave(game(), ['human', 'human'], null, 'Élise at the ford');
    const text = await exportSave(s);
    expect(await importSave(` ${text.replace(/(.{70})/g, '$1\r\n')}\n`)).toEqual(s);
  });

  it('refuses text that is not a whole saved game', async () => {
    const text = await exportSave(makeSave(game(), ['human', 'ai'], null));
    await expect(importSave('hello')).rejects.toThrow('should start with RC1:');
    await expect(importSave(text.slice(0, 400))).rejects.toThrow('cut short or damaged');
    expect(() => checkSave({ ctrl: ['human', 'ai'] })).toThrow('no game in it');
  });

  it('keeps finds and the season, and refuses equipment or an event it does not know', async () => {
    const w = game();
    w.players[0].heroes[0].items = ['boots'];
    const s = makeSave(w, ['human', 'ai'], null);
    expect(await importSave(await exportSave(s))).toEqual(s);
    w.players[0].heroes[0].items = ['excalibur'];
    expect(() => checkSave(makeSave(w, ['human', 'ai'], null))).toThrow('a find this game does not know');
    w.players[0].heroes[0].items = [];
    w.objects.find(o => o.type === 'site')!.event = 'dragon';
    expect(() => checkSave(makeSave(w, ['human', 'ai'], null))).toThrow('a find this game does not know');
  });

  it('refuses an unknown unit or faction, and any markup in the game\'s text', () => {
    const tampered = (change: (w: ReturnType<typeof game>) => void) => { const w = game(); change(w); return () => checkSave(makeSave(w, ['human', 'ai'], null)); };
    expect(tampered(w => { w.players[0].heroes[0].army[0].unit = 'U-XX-01'; })).toThrow('a unit this game does not know');
    expect(tampered(w => { w.players[1].faction = 'spanish'; })).toThrow('a faction this game does not know');
    expect(tampered(w => { w.players[0].heroes[0].name = '<img src=x onerror=alert(1)>'; })).toThrow('did not write');
    expect(tampered(w => { w.log.push('a" onclick="x'); })).toThrow('did not write');
    expect(cleanName('  <b>My "best"  game</b> ')).toBe('bMy best game/b');
  });

  it('accepts a game at any point of real play: nothing the game writes looks like markup', async () => {
    for (const [factions, scenario] of [[['french', 'haudenosaunee'], 'basin'], [['english', 'wabanaki'], 'lake']] as const) {
      const w = newWorld(9, ['normal', 'normal'], factions, scenario);
      let seed = 1;
      for (let t = 0; t < 40 && w.winner === null; t++) {
        expect(() => checkSave(makeSave(w, ['human', 'ai'], null, suggestName(w)))).not.toThrow();
        await aiTurn(w, { fight: () => {
          const st = encounterBattle(w, 't', seed++);
          begin(st);
          fightOut(st);
          const left = (side: number) => st.stacks.filter(s => s.side === side).map(s => s.count);
          resolveBattle(w, st.winner === 0, left(0), left(1));
        } });
        endTurn(w);
      }
      expect(w.day).toBeGreaterThan(5);
    }
  }, 60_000);
});
