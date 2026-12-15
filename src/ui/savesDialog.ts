// The Saved games screen: three named slots to save to, load from, export and delete, and a box to import a save.
// Opened from the title screen (load) and from the map (save and load).

import { type SavedGame, MAX_NAME, cleanName, clearSlot, describeSave, exportSave, importSave, readAutosave, readSlots, writeSlot } from './saves';
import { sfx } from '../audio/sfx';

interface SavesOptions {
  /** The game being played, to save (absent on the title screen). */
  current?: { name: string; make: (name: string) => SavedGame };
  saved?: () => void; // after a slot was written
  load: (s: SavedGame) => void;
}

const $ = (id: string) => document.getElementById(id)!;
const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const when = (t?: number) => (t ? new Date(t).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : '');

export function openSaves(o: SavesOptions) {
  const el = $('saves');
  let armed = ''; // an overwrite or delete waiting for its second click
  let note = '';
  let panel: { kind: 'export'; name: string; text: string } | { kind: 'import' } | null = null;

  const close = () => { el.hidden = true; el.innerHTML = ''; removeEventListener('keydown', onKey, true); };
  const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); if (panel) { panel = null; draw(); } else close(); } };
  /** The first click on a button that destroys a save asks for a second one. */
  const confirmed = (what: string): boolean => { if (armed === what) { armed = ''; return true; } armed = what; note = ''; draw(); return false; };
  const store = (n: number, s: SavedGame): boolean => {
    try { writeSlot(localStorage, n, s); return true; } catch { note = 'This browser has no room for the save, or blocks saving.'; return false; }
  };

  function draw() {
    const slots = readSlots(localStorage);
    const typed = el.querySelector<HTMLInputElement>('#saveName')?.value;
    const row = (s: SavedGame | null, n: number) => `<div class="saverow"><i>${n + 1}</i>
      <div>${s ? `<b>${esc(s.name ?? 'Saved game')}</b><span>${esc(describeSave(s))}</span><small>${when(s.savedAt)}</small>` : '<span>Empty slot</span>'}</div>
      <div class="savebtns">
        ${o.current ? `<button class="btn${s ? '' : ' cmd'}" data-save="${n}">${armed === `save${n}` ? 'Click again to replace' : s ? 'Save over' : 'Save here'}</button>` : ''}
        ${s ? `<button class="btn cmd" data-load="${n}">${armed === `load${n}` ? 'Click again to leave this game' : 'Load'}</button><button class="btn" data-export="${n}">Export</button>
        <button class="btn warn" data-del="${n}">${armed === `del${n}` ? 'Click again to delete' : 'Delete'}</button>` : ''}
      </div></div>`;
    const body = panel?.kind === 'export' ? `<h3 class="sidehead">Export: ${esc(panel.name)}</h3>
        <p>Copy this text, then choose Import in the other browser or the installed app and paste it there.</p>
        <textarea id="saveText" rows="6" readonly aria-label="The saved game as text">${panel.text}</textarea>
        <div class="savebtns"><button class="btn cmd" id="saveCopy">Copy text</button><button class="btn" id="saveFile">Download as a file</button><button class="btn" id="saveBack">Back</button></div>`
      : panel?.kind === 'import' ? `<h3 class="sidehead">Import a saved game</h3>
        <p>Paste the text of an exported game, or choose its file.</p>
        <textarea id="saveText" rows="6" placeholder="RC1:…" aria-label="The text of an exported game"></textarea>
        <div class="savebtns"><button class="btn cmd" id="importGo">Import</button><label class="btn">Choose a file<input type="file" id="importFile" accept=".txt,.rcsave,text/plain" hidden></label><button class="btn" id="saveBack">Back</button></div>`
      : `${o.current ? `<label class="savename">Name <input id="saveName" maxlength="${MAX_NAME}" value="${esc(typed ?? o.current.name)}"></label>` : ''}
        ${slots.map(row).join('')}
        ${!o.current && readAutosave(localStorage) && slots.some(Boolean) ? '<p>Loading a game takes the place of the one behind Continue.</p>' : ''}
        <div class="savebtns"><button class="btn" id="importOpen">Import a saved game</button></div>`;
    el.innerHTML = `<div class="card dlgcard" role="dialog" aria-label="Saved games"><div class="townhead"><h2>Saved games</h2><button class="btn" id="savesClose">Close</button></div>
      ${body}<p class="savenote" role="status">${esc(note)}</p></div>`;
    wire(slots);
  }

  function wire(slots: (SavedGame | null)[]) {
    const on = (sel: string, fn: (n: number) => void) => el.querySelectorAll<HTMLButtonElement>(sel).forEach(b => { b.onclick = () => { sfx.click(); fn(Number(Object.values(b.dataset)[0] ?? 0)); }; });
    on('#savesClose', close);
    on('[data-save]', n => {
      if (slots[n] && !confirmed(`save${n}`)) return;
      const name = cleanName($('saveName') instanceof HTMLInputElement ? ($('saveName') as HTMLInputElement).value : '') || o.current!.name;
      if (store(n, o.current!.make(name))) { note = `Saved in slot ${n + 1}.`; o.saved?.(); }
      draw();
    });
    on('[data-load]', n => {
      if (o.current && !confirmed(`load${n}`)) return;
      const s = slots[n]!;
      close();
      o.load(s);
    });
    on('[data-del]', n => { if (!confirmed(`del${n}`)) return; clearSlot(localStorage, n); note = `Slot ${n + 1} is empty.`; draw(); });
    on('[data-export]', n => void exportSave(slots[n]!).then(text => { panel = { kind: 'export', name: slots[n]!.name ?? 'Saved game', text }; note = ''; armed = ''; draw(); ($('saveText') as HTMLTextAreaElement).select(); }));
    on('#importOpen', () => { panel = { kind: 'import' }; note = ''; armed = ''; draw(); $('saveText').focus(); });
    on('#saveBack', () => { panel = null; note = ''; draw(); });
    on('#saveCopy', () => {
      const box = $('saveText') as HTMLTextAreaElement;
      const status = (t: string) => { el.querySelector('.savenote')!.textContent = t; };
      box.select();
      // a page inside a frame may not be allowed the clipboard: the older way needs only the selection
      const old = () => status(document.execCommand('copy') ? 'Copied.' : 'Press Ctrl+C (or Cmd+C) to copy the selected text.');
      if (navigator.clipboard) navigator.clipboard.writeText(box.value).then(() => status('Copied.'), old); else old();
    });
    on('#saveFile', () => {
      if (panel?.kind !== 'export') return;
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([panel.text], { type: 'text/plain' }));
      a.download = `rivers-and-crowns ${panel.name.replace(/[^\w ,-]/g, '')}.txt`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
    });
    const bring = async (text: string) => {
      try {
        const s = await importSave(text);
        const n = readSlots(localStorage).findIndex(x => !x);
        if (n < 0) throw new Error('All three slots are full. Delete one first, then import again.');
        if (store(n, s)) { note = `Imported into slot ${n + 1}.`; panel = null; }
        draw();
      } catch (err) { el.querySelector('.savenote')!.textContent = (err as Error).message; }
    };
    on('#importGo', () => void bring(($('saveText') as HTMLTextAreaElement).value));
    const file = el.querySelector<HTMLInputElement>('#importFile');
    if (file) file.onchange = () => { const f = file.files?.[0]; if (f) void f.text().then(bring); };
  }

  addEventListener('keydown', onKey, true);
  draw();
  el.hidden = false;
  el.querySelector<HTMLButtonElement>('#savesClose')?.focus();
}
