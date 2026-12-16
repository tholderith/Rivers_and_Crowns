// Pixi rendering of the adventure map: the painted basin, objects, heroes, flags,
// fog of war and path previews, seen through a scrolling, zoomable camera.
// Reads the world state; never changes it.

import { Application, Assets, Container, Graphics, Rectangle, Sprite, Text, Texture, type FederatedPointerEvent } from 'pixi.js';
import { type Tile, type WorldState, type WObject, TILE, isExplored, showsHero, ROSTER, activeHero, isWinter, mapImage, mapWidth, mapHeight } from '../sim/world';
import { asset } from './assets';
import { factionColor, factionOf } from '../data/factions';
import { sfx } from '../audio/sfx';
import { SIZE, SPRITE_BOUNDS, placeObject } from './placement';
import { type Box, type CanopyDef, canopyFor, winterOf } from './canopy';
import { type CrownRow, crownRows, fadeRows, recolourRows } from './canopyMesh';
import { snowTexture } from './snow';
import WALKS from '../data/walk.json';
import { type Facing, GALLOP, LANDING, RIDER_H, RIDE_MS, type Ride, type View, facing, gallopFrame, rideOf } from './ride';

// The map on show: its size in tiles and pixels, and its painting. Set from the world by useMap.
let MAP_W = 40, MAP_H = 26, MW = MAP_W * TILE, MH = MAP_H * TILE;
let MAP_IMAGE = 'L-10';
let BG = 'scenes/L-10-hd.webp';   // the whole painting (the minimap)
let GROUND = BG;                   // what the map is drawn on: the ground under the trees, when the map has a canopy
let CANOPY: CanopyDef | undefined;
function useMap(world: WorldState) {
  MAP_W = mapWidth(world); MAP_H = mapHeight(world); MW = MAP_W * TILE; MH = MAP_H * TILE;
  MAP_IMAGE = mapImage(world);
  BG = `scenes/${MAP_IMAGE}-hd.webp`;
  CANOPY = canopyFor(MAP_IMAGE);
  GROUND = CANOPY?.ground ?? BG;
}
/** Seat colours, used when both players play the same faction. */
const SEAT_COLOUR = ['#2f5aa8', '#7a3b8f'];
/** A player's colour: their faction's, or their seat's when both sides play the same faction. */
function ownerColour(world: WorldState, p: number): string {
  const [a, b] = world.players.map(pl => pl.faction);
  return a === b ? SEAT_COLOUR[p] ?? SEAT_COLOUR[0] : factionColor(world.players[p].faction);
}
/** A lighter tint of a #rrggbb colour, for the dark minimap. */
const lighten = (hex: string, k = 0.25): string => '#' + [1, 3, 5].map(i => {
  const v = parseInt(hex.slice(i, i + 2), 16);
  return Math.round(v + (255 - v) * k).toString(16).padStart(2, '0');
}).join('');
const VISIBLE_TILES = 20; // tiles across the view at the default zoom

export const tileCenter = (t: Tile) => ({ x: t[0] * TILE + TILE / 2, y: t[1] * TILE + TILE / 2 });
const spriteUrl = (s: string) => asset(`sprites/${s}.webp`);
/** A hero's walk frames, side by side in one picture (tools/walk_pack.py), with the scale and anchor that make the
 * walking figure as big as the standing one and stand in the same spot. */
interface Walk { n: number; w: number; h: number; scale: number; ax: number; ay: number }
const walkOf = (heroId: string): Walk | undefined => (WALKS as Record<string, Walk>)[heroId];
const walkUrl = (heroId: string) => asset(`sprites/heroes/${heroId}-walk.webp`);
const rideUrl = (heroId: string) => asset(`sprites/heroes/${heroId}-ride.webp`);
/** Every hero that could appear: the starting heroes and everyone in the hire pools. */
const allHeroIds = (world: WorldState) => {
  const ids = new Set<string>();
  for (const p of world.players) { for (const h of p.heroes) ids.add(h.id); for (const d of ROSTER[p.faction] ?? []) ids.add(d.id); }
  return [...ids];
};

export async function loadMapTextures(world: WorldState): Promise<Record<string, Texture>> {
  useMap(world);
  const urls = new Set<string>([asset(GROUND)]);
  if (CANOPY) urls.add(asset(CANOPY.atlas));
  for (const o of world.objects) urls.add(spriteUrl(o.sprite));
  for (const p of world.players) urls.add(spriteUrl(factionOf(p.faction).boat.sprite));
  const heroIds = allHeroIds(world);
  for (const id of heroIds) urls.add(spriteUrl(`heroes/${id}`));
  // a hero without a map sprite yet borrows the first faction's heroes (by position in the roster)
  const first = ROSTER[Object.keys(ROSTER)[0]];
  const standIn = (id: string) => `heroes/${first[Math.max(0, Object.values(ROSTER).map(l => l.findIndex(d => d.id === id)).find(i => i >= 0) ?? 0) % first.length].id}`;
  const own = await Promise.all(heroIds.map(async id => { try { await Assets.load(spriteUrl(`heroes/${id}`)); return true; } catch { return false; } }));
  heroIds.forEach((id, i) => { if (!own[i]) { urls.delete(spriteUrl(`heroes/${id}`)); urls.add(spriteUrl(standIn(id))); } });
  const tex = (await Assets.load([...urls])) as Record<string, Texture>;
  heroIds.forEach((id, i) => { if (!own[i]) tex[spriteUrl(`heroes/${id}`)] = tex[spriteUrl(standIn(id))]; });
  // walk strips are optional: without one the hero just bobs
  const strips = heroIds.map(id => (rideOf(id) ? rideUrl(id) : walkOf(id) ? walkUrl(id) : '')).filter(Boolean);
  await Promise.all(strips.map(async u => { try { tex[u] = await Assets.load(u); } catch { /* not there */ } }));
  return tex;
}

/** Where a town's sprite sits: centred on its footprint, feet at the bottom of the entrance row. */
function townPos(o: WObject) {
  return { x: o.tile[0] * TILE, y: (o.tile[1] + 1) * TILE };
}

interface HeroView { sprite: Sprite; idle: Texture; frames: Texture[]; baseScale: number; walk?: Walk; player: number; boat: Texture; boatScale: number;
  /** Riders: the standing picture and the gallop in each view. */
  ride?: Ride & { pics: Record<View, Texture[]> };
  /** Which way the hero last went; it stays facing that way when it stops. */
  facing: Facing }
/** A hero afloat is drawn as its faction's boat, this many tiles wide. */
const BOAT_TILES = 2.3;

export class MapView {
  app = new Application();
  private tex: Record<string, Texture> = {};
  private worldLayer = new Container();
  private objLayer = new Container();
  private crowns: CrownRow[] = []; // tree crowns, one mesh per tile row, sorted with the objects
  private stillBoxes: Box[] = [];   // the objects on show, which the crowns fade around
  private flags = new Graphics();
  private pathG = new Graphics();
  private markG = new Graphics();
  private fog = new Graphics();
  private fx = new Container();
  private spotted = new Container(); // enemy boats the landing watch sees out in the fog, drawn above it
  private ring = new Graphics();
  private heroes = new Map<string, HeroView>();
  private objSprites = new Map<string, Sprite>();
  private objBoxes = new Map<string, Box>();
  private townLabels = new Map<string, Container>();
  private host!: HTMLElement;
  private zoom = 1;
  private minZoom = 0.5;
  private cam = { x: MW / 2, y: MH / 2 }; // world point at the view centre
  private follow: Tile | null = null;
  private miniCanvas: HTMLCanvasElement | null = null;
  private lastWorld: WorldState | null = null;
  private lastViewer = 0;
  private bg!: Sprite;
  private snow = false; // the map is drawn under snow
  onHover: (t: Tile | null) => void = () => {};
  onClick: (t: Tile) => void = () => {};

  async init(host: HTMLElement, world: WorldState, textures: Record<string, Texture>) {
    this.tex = textures;
    this.host = host;
    useMap(world);
    this.cam = { x: MW / 2, y: MH / 2 };
    await this.app.init({ resizeTo: host, background: '#0b1428', antialias: true, resolution: Math.min(window.devicePixelRatio || 1, 2), autoDensity: true });
    host.appendChild(this.app.canvas);
    const bg = this.bg = new Sprite(this.tex[asset(GROUND)]);
    bg.scale.set(MW / bg.texture.width);
    this.objLayer.sortableChildren = true;
    // the route goes over the trees, so it shows in the woods too
    this.worldLayer.addChild(bg, this.objLayer, this.pathG, this.flags, this.markG, this.ring, this.fog, this.spotted, this.fx);
    if (CANOPY) {
      this.crowns = crownRows(CANOPY, this.tex[asset(CANOPY.atlas)].source);
      for (const r of this.crowns) this.objLayer.addChild(r.mesh);
    }
    this.app.stage.addChild(this.worldLayer);

    for (const o of world.objects) {
      const sp = new Sprite(this.tex[spriteUrl(o.sprite)]);
      const { width: tw, height: th } = sp.texture;
      const pl = placeObject(o, SPRITE_BOUNDS[o.sprite] ?? { w: tw, h: th, box: [0, 0, tw, th] });
      sp.anchor.set(pl.anchorX, pl.anchorY);
      sp.scale.set(pl.scale * (o.flip ? -1 : 1), pl.scale);
      sp.position.set(pl.x, pl.y);
      sp.zIndex = pl.z;
      this.objLayer.addChild(sp);
      this.objBoxes.set(o.id, { ...pl.box, z: pl.z });
      this.objSprites.set(o.id, sp);
      if (o.type === 'town') {
        const p = townPos(o);
        const label = new Container();
        const t = new Text({ text: o.name ?? '', style: { fontFamily: 'Cormorant Garamond, Georgia, serif', fontStyle: 'italic', fontWeight: '700', fontSize: 26, fill: 0xf2d68c } });
        t.anchor.set(0.5);
        const bgp = new Graphics().roundRect(-t.width / 2 - 12, -t.height / 2 - 3, t.width + 24, t.height + 6, 8).fill({ color: 0x0b1428, alpha: 0.82 }).stroke({ width: 2, color: 0xd6b25a });
        label.addChild(bgp, t);
        label.position.set(p.x, p.y - sp.height * 0.95 - 4); // above the town, clear of the gate
        label.zIndex = 99999;
        this.objLayer.addChild(label);
        this.townLabels.set(o.id, label);
      }
    }

    if (isWinter(world)) await this.letItSnow(world);
    this.setupInput();
    const ro = new ResizeObserver(() => { this.app.resize(); this.fitZoom(false); this.applyCamera(); });
    ro.observe(host);
    this.fitZoom(true);
    this.app.ticker.add(() => this.tickCamera());
  }

  /** Change the map to winter: the snowy ground and woods, and snow on everything that stands there. */
  private async letItSnow(world: WorldState) {
    if (this.snow) return;
    this.snow = true;
    const w = winterOf(MAP_IMAGE);
    try {
      const tex = await Assets.load([asset(w.ground), ...(CANOPY ? [asset(w.atlas)] : [])]) as Record<string, Texture>;
      this.bg.texture = tex[asset(w.ground)];
      this.bg.scale.set(MW / this.bg.texture.width);
      if (CANOPY) recolourRows(this.crowns, tex[asset(w.atlas)].source);
    } catch { /* no winter painting: the ground stays as it is */ }
    for (const o of world.objects) {
      const sp = this.objSprites.get(o.id);
      if (sp && !o.gone) sp.texture = snowTexture(sp.texture, o.type !== 'guard' && o.type !== 'pickup');
    }
    this.drawMinimap();
  }

  // ------------------------------------------------------------------ camera

  /** Zoom so about VISIBLE_TILES tiles fit across; never zoom out past the whole map. */
  private fitZoom(reset: boolean) {
    const w = this.host.clientWidth || 800, h = this.host.clientHeight || 600;
    this.minZoom = Math.max(w / MW, h / MH);
    const z = Math.max(this.minZoom, w / (VISIBLE_TILES * TILE));
    if (reset || this.zoom < this.minZoom) this.zoom = z;
  }

  private clampCam() {
    const w = this.app.screen.width / this.zoom, h = this.app.screen.height / this.zoom;
    this.cam.x = w >= MW ? MW / 2 : Math.min(MW - w / 2, Math.max(w / 2, this.cam.x));
    this.cam.y = h >= MH ? MH / 2 : Math.min(MH - h / 2, Math.max(h / 2, this.cam.y));
  }

  private applyCamera() {
    this.clampCam();
    this.worldLayer.scale.set(this.zoom);
    this.worldLayer.position.set(this.app.screen.width / 2 - this.cam.x * this.zoom, this.app.screen.height / 2 - this.cam.y * this.zoom);
    this.drawMinimap();
  }

  /** Ease the camera toward the tile it is following. */
  private tickCamera() {
    if (!this.follow) return;
    const c = tileCenter(this.follow);
    const dx = c.x - this.cam.x, dy = c.y - this.cam.y;
    if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) { this.follow = null; return; }
    this.cam.x += dx * 0.15;
    this.cam.y += dy * 0.15;
    this.applyCamera();
  }

  /** Centre the view on a tile (smoothly unless `instant`). */
  centerOn(t: Tile, instant = false) {
    if (instant) { const c = tileCenter(t); this.cam.x = c.x; this.cam.y = c.y; this.follow = null; this.applyCamera(); }
    else this.follow = t;
  }

  /** Keep a moving point inside the middle of the view. */
  private keepInView(x: number, y: number) {
    const w = this.app.screen.width / this.zoom, h = this.app.screen.height / this.zoom;
    const mx = w * 0.3, my = h * 0.3;
    let moved = false;
    if (x < this.cam.x - mx) { this.cam.x = x + mx; moved = true; }
    if (x > this.cam.x + mx) { this.cam.x = x - mx; moved = true; }
    if (y < this.cam.y - my) { this.cam.y = y + my; moved = true; }
    if (y > this.cam.y + my) { this.cam.y = y - my; moved = true; }
    if (moved) this.applyCamera();
  }

  private setupInput() {
    const stage = this.app.stage;
    stage.eventMode = 'static';
    stage.hitArea = { contains: () => true };
    const toTile = (e: FederatedPointerEvent): Tile => {
      const p = this.worldLayer.toLocal(e.global);
      return [Math.floor(p.x / TILE), Math.floor(p.y / TILE)];
    };
    let drag: { x: number; y: number; cx: number; cy: number; moved: boolean } | null = null;
    stage.on('pointerdown', e => { drag = { x: e.global.x, y: e.global.y, cx: this.cam.x, cy: this.cam.y, moved: false }; });
    stage.on('pointermove', e => {
      if (drag && (e.buttons & 1 || e.pointerType === 'touch')) {
        const dx = e.global.x - drag.x, dy = e.global.y - drag.y;
        if (drag.moved || Math.hypot(dx, dy) > 8) {
          drag.moved = true;
          this.follow = null;
          this.cam.x = drag.cx - dx / this.zoom;
          this.cam.y = drag.cy - dy / this.zoom;
          this.applyCamera();
          this.onHover(null);
          return;
        }
      }
      this.onHover(toTile(e));
    });
    stage.on('pointerup', e => { const d = drag; drag = null; if (d && !d.moved) this.onClick(toTile(e)); });
    stage.on('pointerupoutside', () => { drag = null; });
    stage.on('pointerleave', () => this.onHover(null));
    // scroll / two-finger trackpad swipe pans; pinch (ctrlKey) or Ctrl+wheel zooms
    this.app.canvas.addEventListener('wheel', ev => {
      ev.preventDefault();
      this.follow = null;
      if (ev.ctrlKey || ev.metaKey) {
        const r = this.app.canvas.getBoundingClientRect();
        this.zoomBy(Math.exp(-ev.deltaY * 0.01), ev.clientX - r.left, ev.clientY - r.top);
        return;
      }
      const k = ev.deltaMode === 1 ? 30 : 1; // line-based wheels report lines, not pixels
      this.cam.x += (ev.deltaX * k) / this.zoom;
      this.cam.y += (ev.deltaY * k) / this.zoom;
      this.applyCamera();
    }, { passive: false });
    // arrow keys / WASD scroll the map
    addEventListener('keydown', ev => {
      if (!this.host.isConnected || this.host.closest('[hidden]')) return;
      if ((ev.target as HTMLElement)?.closest('input, textarea')) return;
      const step = TILE * 3;
      const k = ev.key.toLowerCase();
      const d = k === 'arrowleft' || k === 'a' ? [-step, 0] : k === 'arrowright' || k === 'd' ? [step, 0] : k === 'arrowup' || k === 'w' ? [0, -step] : k === 'arrowdown' || k === 's' ? [0, step] : null;
      if (!d) return;
      ev.preventDefault();
      this.follow = null;
      this.cam.x += d[0]; this.cam.y += d[1];
      this.applyCamera();
    });
  }

  /** Screen position (CSS pixels, relative to the canvas) of a tile's top centre. */
  tileToScreen(t: Tile): { x: number; y: number } {
    const p = this.worldLayer.toGlobal({ x: t[0] * TILE + TILE / 2, y: t[1] * TILE });
    return { x: p.x, y: p.y };
  }

  /** Zoom by a factor around a screen point (default: the view centre). */
  zoomBy(f: number, sx = this.app.screen.width / 2, sy = this.app.screen.height / 2) {
    const before = this.zoom;
    this.zoom = Math.min(2.6, Math.max(this.minZoom, this.zoom * f));
    const ox = sx - this.app.screen.width / 2, oy = sy - this.app.screen.height / 2;
    this.cam.x += ox / before - ox / this.zoom;
    this.cam.y += oy / before - oy / this.zoom;
    this.applyCamera();
  }

  /** Back to the standard zoom, centred on a tile. */
  resetView(t: Tile) {
    this.fitZoom(true);
    this.centerOn(t, true);
  }

  // ------------------------------------------------------------------ minimap

  attachMinimap(canvas: HTMLCanvasElement) {
    this.miniCanvas = canvas;
    const jump = (ev: PointerEvent) => {
      const r = canvas.getBoundingClientRect();
      this.follow = null;
      this.cam.x = ((ev.clientX - r.left) / r.width) * MW;
      this.cam.y = ((ev.clientY - r.top) / r.height) * MH;
      this.applyCamera();
    };
    canvas.onpointerdown = ev => { jump(ev); canvas.setPointerCapture(ev.pointerId); };
    canvas.onpointermove = ev => { if (ev.buttons & 1) jump(ev); };
    this.drawMinimap();
  }

  private miniBg: HTMLImageElement | null = null;
  private miniSrc = '';

  private drawMinimap() {
    const cv = this.miniCanvas, world = this.lastWorld;
    if (!cv || !world) return;
    const g = cv.getContext('2d')!;
    const W = cv.width, H = cv.height, sx = W / MAP_W, sy = H / MAP_H;
    const src = asset(this.snow ? winterOf(MAP_IMAGE).small : BG);
    if (!this.miniBg || this.miniSrc !== src) { this.miniBg = new Image(); this.miniBg.src = this.miniSrc = src; this.miniBg.onload = () => this.drawMinimap(); }
    g.fillStyle = '#05080f';
    g.fillRect(0, 0, W, H);
    if (this.miniBg.complete && this.miniBg.naturalWidth) g.drawImage(this.miniBg, 0, 0, W, (this.miniBg.naturalHeight / this.miniBg.naturalWidth) * W);
    g.fillStyle = 'rgba(5,8,15,0.92)';
    for (let y = 0; y < MAP_H; y++) for (let x = 0; x < MAP_W; x++) if (!isExplored(world, this.lastViewer, [x, y])) g.fillRect(x * sx, y * sy, sx + 0.5, sy + 0.5);
    for (const o of world.objects) {
      if (o.gone || !isExplored(world, this.lastViewer, o.tile)) continue;
      const colour = o.owner != null ? lighten(ownerColour(world, o.owner)) : o.type === 'guard' ? '#e0705a' : null;
      if (!colour) continue;
      const big = o.type === 'town';
      g.fillStyle = colour;
      g.fillRect((o.tile[0] - (big ? 3 : 0.4)) * sx, (o.tile[1] - (big ? 3 : 0.4)) * sy, (big ? 6 : 1.2) * sx, (big ? 4 : 1.2) * sy);
    }
    world.players.forEach((p, i) => p.heroes.forEach(h => {
      if (!showsHero(world, this.lastViewer, i, h)) return;
      g.fillStyle = i === 0 ? '#9cc0ff' : '#e0a8ff';
      g.strokeStyle = '#0b1428';
      g.beginPath(); g.arc((h.tile[0] + 0.5) * sx, (h.tile[1] + 0.5) * sy, Math.max(2.5, sx * 0.8), 0, 7); g.fill(); g.stroke();
    }));
    // the camera's view
    const vw = this.app.screen.width / this.zoom, vh = this.app.screen.height / this.zoom;
    g.strokeStyle = '#f2d68c';
    g.lineWidth = 1.5;
    g.strokeRect(((this.cam.x - vw / 2) / MW) * W, ((this.cam.y - vh / 2) / MH) * H, (vw / MW) * W, (vh / MH) * H);
  }

  // ------------------------------------------------------------------ state

  /** Redraw everything from the world state, as seen by `viewer`. */
  sync(world: WorldState, viewer: number) {
    this.lastWorld = world;
    this.lastViewer = viewer;
    if (isWinter(world)) void this.letItSnow(world);
    for (const o of world.objects) {
      const sp = this.objSprites.get(o.id)!;
      sp.visible = !o.gone;
      const lab = this.townLabels.get(o.id);
      if (lab) lab.visible = isExplored(world, viewer, o.tile);
    }
    this.stillBoxes = world.objects.filter(o => !o.gone).map(o => this.objBoxes.get(o.id)!).filter(Boolean);
    const alive = new Set<string>();
    world.players.forEach((p, i) => p.heroes.forEach(h => {
      alive.add(h.id);
      const hv = this.heroView(h.id, i);
      hv.sprite.visible = showsHero(world, viewer, i, h);
      // a boat seen by the watch on fogged water sits above the fog; everything else sorts with the objects
      const layer = hv.sprite.visible && i !== viewer && !isExplored(world, viewer, h.tile) ? this.spotted : this.objLayer;
      if (hv.sprite.parent !== layer) layer.addChild(hv.sprite);
      const c = tileCenter(h.tile);
      hv.sprite.position.set(c.x, c.y + TILE * 0.42);
      hv.sprite.zIndex = c.y + 1;
      this.pose(hv, !!h.afloat);
      hv.sprite.rotation = 0;
    }));
    for (const [id, hv] of this.heroes) if (!alive.has(id)) { hv.sprite.destroy(); this.heroes.delete(id); }
    this.fadeCrowns();
    const f = this.flags;
    f.clear();
    for (const o of world.objects) {
      if (o.gone || o.owner == null || (o.type !== 'mine' && o.type !== 'town')) continue;
      const town = o.type === 'town';
      const base = town ? townPos(o) : tileCenter(o.tile);
      const x = base.x + TILE * (town ? 2.4 : 0.75), y = base.y - TILE * (town ? 4.2 : 0.9);
      const h = town ? 44 : 30;
      f.rect(x, y, 3, h).fill({ color: 0xe9e4d6 });
      f.poly([x + 3, y, x + (town ? 34 : 22), y + 8, x + 3, y + (town ? 17 : 12)]).fill({ color: parseInt(ownerColour(world, o.owner).slice(1), 16) }).stroke({ width: 1, color: 0x0b1428 });
    }
    const cur = activeHero(world);
    this.ring.clear();
    if (cur && world.turn === viewer) {
      const c = tileCenter(cur.tile);
      this.ring.ellipse(c.x, c.y + TILE * 0.38, TILE * 0.55, TILE * 0.22).stroke({ width: 3, color: 0xf2d68c });
    }
    const g = this.fog;
    g.clear();
    for (let y = 0; y < MAP_H; y++) for (let x = 0; x < MAP_W; x++) {
      if (isExplored(world, viewer, [x, y])) continue;
      const edge = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => isExplored(world, viewer, [x + dx, y + dy]));
      g.rect(x * TILE, y * TILE, TILE, TILE).fill({ color: 0x05080f, alpha: edge ? 0.72 : 0.97 });
    }
    this.drawMinimap();
  }

  /** Outline what a click will act on: a tile, or a whole area such as a town's footprint. */
  markTarget(tiles: Tile[] | null, color = 0xf2d68c, focus?: Tile) {
    const g = this.markG;
    g.clear();
    if (!tiles || !tiles.length) return;
    const xs = tiles.map(t => t[0]), ys = tiles.map(t => t[1]);
    const x0 = Math.min(...xs) * TILE, y0 = Math.min(...ys) * TILE;
    const w = (Math.max(...xs) + 1) * TILE - x0, h = (Math.max(...ys) + 1) * TILE - y0;
    if (tiles.length > 1) g.roundRect(x0 + 2, y0 + 2, w - 4, h - 4, 12).stroke({ width: 2, color, alpha: 0.7 });
    // the spot itself: a ring on the ground (for a town, its gate)
    const f = focus ?? tiles[0], c = tileCenter(f);
    g.ellipse(c.x, c.y + TILE * 0.3, TILE * 0.62, TILE * 0.3).fill({ color, alpha: 0.22 }).stroke({ width: 5, color: 0x0b1428, alpha: 0.6 })
      .ellipse(c.x, c.y + TILE * 0.3, TILE * 0.62, TILE * 0.3).stroke({ width: 3, color, alpha: 1 });
  }

  /** Path preview: green steps within today's movement, red beyond. */
  showPath(path: Tile[] | null, cost: number[] | null, mp: number) {
    const g = this.pathG;
    g.clear();
    if (!path || !cost) return;
    let prev: { x: number; y: number } | null = null;
    path.forEach((t, i) => {
      const c = tileCenter(t);
      const ok = cost[i] <= mp;
      const last = i === path.length - 1;
      if (prev) {
        // a small arrow pointing along the route, HoMM style
        const a = Math.atan2(c.y - prev.y, c.x - prev.x);
        const tip = { x: c.x - Math.cos(a) * 6, y: c.y - Math.sin(a) * 6 };
        g.moveTo(tip.x - Math.cos(a - 0.6) * 12, tip.y - Math.sin(a - 0.6) * 12).lineTo(tip.x, tip.y).lineTo(tip.x - Math.cos(a + 0.6) * 12, tip.y - Math.sin(a + 0.6) * 12)
          .stroke({ width: 5, color: 0x0b1428, alpha: 0.7 })
          .moveTo(tip.x - Math.cos(a - 0.6) * 12, tip.y - Math.sin(a - 0.6) * 12).lineTo(tip.x, tip.y).lineTo(tip.x - Math.cos(a + 0.6) * 12, tip.y - Math.sin(a + 0.6) * 12)
          .stroke({ width: 3, color: ok ? 0x5ce05a : 0xe0503a });
      }
      if (last) g.circle(c.x, c.y, 9).fill({ color: ok ? 0x5ce05a : 0xe0503a }).stroke({ width: 2, color: 0x0b1428 });
      prev = c;
    });
  }

  /** The sprite for a hero, made the first time the hero is seen (hired heroes appear mid-game). */
  /** Show a hero standing (idle sprite) or afloat (its boat), facing right (1) or left (-1). */
  private pose(hv: HeroView, afloat: boolean) {
    const sp = hv.sprite, { view, dir } = hv.facing;
    if (afloat) {
      sp.texture = hv.boat;
      sp.anchor.set(0.5, 0.7);
      sp.scale.set(hv.boatScale * dir, hv.boatScale);
    } else if (hv.ride) {
      this.ridePic(hv, hv.ride.pics[view][0]);
    } else {
      sp.texture = hv.idle;
      sp.anchor.set(0.5, 0.92);
      sp.scale.set(hv.baseScale * dir, hv.baseScale);
    }
  }

  /** Put one picture of a rider on show, standing on the ground line and facing its way. */
  private ridePic(hv: HeroView, pic: Texture) {
    const sp = hv.sprite, ride = hv.ride!, k = RIDER_H / ride.figure;
    sp.texture = pic;
    sp.anchor.set(ride.ax, ride.ay);
    sp.scale.set(k * hv.facing.dir, k);
  }

  /** Fade the crowns in front of every hero on show (and, from sync, every object). */
  private fadeCrowns() {
    if (!this.crowns.length) return;
    const heroes: Box[] = [];
    for (const hv of this.heroes.values()) {
      const sp = hv.sprite;
      if (!sp.visible || sp.parent !== this.objLayer) continue;
      const w = Math.abs(sp.scale.x) * sp.texture.width, h = sp.scale.y * sp.texture.height;
      const x0 = sp.x - sp.anchor.x * w, y0 = sp.y - sp.anchor.y * h;
      // a rider's cell is as wide as the horse at full stretch: the trees fade round the horse itself
      if (hv.ride && sp.texture !== hv.boat) heroes.push({ x0: sp.x - TILE * 0.8, y0: sp.y - RIDER_H, x1: sp.x + TILE * 0.8, y1: sp.y, z: sp.zIndex });
      else heroes.push({ x0, y0, x1: x0 + w, y1: y0 + h, z: sp.zIndex });
    }
    fadeRows(this.crowns, [...heroes, ...this.stillBoxes]);
  }

  private heroView(id: string, player: number): HeroView {
    let hv = this.heroes.get(id);
    if (hv) return hv;
    const boat = this.tex[spriteUrl(factionOf(this.lastWorld?.players[player]?.faction ?? '').boat.sprite)];
    const idle = this.tex[spriteUrl(`heroes/${id}`)];
    const walk = walkOf(id), strip = walk && this.tex[walkUrl(id)];
    const frames = walk && strip ? Array.from({ length: walk.n }, (_, i) => new Texture({ source: strip.source, frame: new Rectangle(i * walk.w, 0, walk.w, walk.h) })) : [];
    const cut = rideOf(id), sheet = cut && this.tex[rideUrl(id)];
    const ride = cut && sheet ? { ...cut, pics: Object.fromEntries(Object.entries(cut.views).map(([v, row]) => [v, Array.from({ length: GALLOP + 1 }, (_, i) =>
      new Texture({ source: sheet.source, frame: new Rectangle(i * cut.w, row * cut.h, cut.w, cut.h) }))])) as Record<View, Texture[]> } : undefined;
    const sp = new Sprite(idle);
    sp.anchor.set(0.5, 0.92);
    const baseScale = (TILE * SIZE.hero) / Math.max(idle.width, idle.height);
    sp.scale.set(baseScale);
    this.objLayer.addChild(sp);
    hv = { sprite: sp, idle, frames, baseScale, walk, player, ride, facing: { view: 'se', dir: player === 1 ? -1 : 1 },
      boat, boatScale: boat ? (TILE * BOAT_TILES) / boat.width : baseScale };
    this.heroes.set(id, hv);
    return hv;
  }

  // ------------------------------------------------------------------ animation

  private tween(ms: number, step: (t: number) => void): Promise<void> {
    return new Promise(res => {
      let t0 = -1;
      const tick = () => {
        const now = performance.now();
        if (t0 < 0) t0 = now;
        const t = Math.min(1, (now - t0) / ms);
        step(t);
        if (t >= 1) { this.app.ticker.remove(tick); res(); }
      };
      this.app.ticker.add(tick);
    });
  }

  /** Move a hero along tiles in one unbroken motion. Riders gallop, the frames following the ground they cover and
   *  the horse turning with the path; heroes on foot walk with a gait bob and a lean. Steps taken afloat
   *  (afloat[i]) show the boat instead, rocking gently, with a splash. */
  async walk(heroId: string, from: Tile, steps: Tile[], afloat: boolean[] = []) {
    const hv = this.heroes.get(heroId);
    if (!hv || !steps.length) return;
    const sp = hv.sprite;
    const riding = (i: number) => !!hv.ride && !afloat[i];
    // when each leg of the way starts and how long it takes
    let at = 0;
    const legs = steps.map((t, i) => {
      const f = i ? steps[i - 1] : from, a = tileCenter(f), b = tileCenter(t);
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      const ms = riding(i) ? (RIDE_MS * len) / TILE : 230;
      const leg = { a, b, f, t, ms, t0: at, len };
      at += ms;
      return leg;
    });
    this.ring.visible = false;
    this.keepInView(legs[0].a.x, legs[0].a.y);
    let on = -1, covered = 0, landed = -1;
    await this.tween(at, k => {
      const now = k * at;
      while (on + 1 < legs.length && now >= legs[on + 1].t0) {
        if (on >= 0) covered += legs[on].len;
        on++;
        const { a, f, t } = legs[on], boat = !!afloat[on];
        hv.facing = facing(f, t, hv.facing.dir);
        if (boat) { this.pose(hv, true); this.splash(a.x, a.y + TILE * 0.3); sfx.step(); }
        else if (!riding(on)) {
          const walk = hv.frames.length ? hv.walk : undefined, sc = hv.baseScale * (walk?.scale ?? 1);
          if (!walk) sp.texture = hv.idle;
          sp.scale.set(sc * hv.facing.dir, sc);
          sp.anchor.set(walk?.ax ?? 0.5, walk?.ay ?? 0.92);
          this.dust(a.x, a.y + TILE * 0.4);
          sfx.step();
        }
      }
      const { a, b, ms, t0, len } = legs[on];
      const part = Math.min(1, (now - t0) / ms);
      const x = a.x + (b.x - a.x) * part, y = a.y + (b.y - a.y) * part;
      const phase = now / 115;
      if (riding(on)) {
        const gone = covered + len * part, f = gallopFrame(gone);
        this.ridePic(hv, hv.ride!.pics[hv.facing.view][f + 1]);
        sp.position.set(x, y + TILE * 0.42);
        sp.rotation = 0;
        if (f !== landed) {
          if (LANDING.includes(f)) { this.dust(x - (b.x - a.x) * 0.2, y + TILE * 0.4, 0.75); sfx.hoof(); }
          landed = f;
        }
      } else if (afloat[on]) {
        sp.position.set(x, y + TILE * 0.42 + Math.sin(phase * Math.PI * 0.5) * 2);
        sp.rotation = Math.sin(phase * Math.PI * 0.5) * 0.02;
      } else {
        sp.position.set(x, y + TILE * 0.42 - Math.abs(Math.sin(phase * Math.PI)) * 5);
        sp.rotation = Math.sin(phase * Math.PI) * 0.035 * hv.facing.dir;
        if (hv.frames.length) sp.texture = hv.frames[Math.floor(now / 95) % hv.frames.length];
      }
      sp.zIndex = y + 1;
      this.fadeCrowns();
      this.keepInView(x, y);
    });
    this.ring.visible = true;
    this.pose(hv, !!afloat[steps.length - 1]);
    sp.rotation = 0;
    const end = tileCenter(steps[steps.length - 1]);
    sp.position.set(end.x, end.y + TILE * 0.42);
    this.fadeCrowns();
  }

  /** White water at the bow of a boat. */
  private splash(x: number, y: number) {
    const g = new Graphics();
    for (let i = 0; i < 3; i++) g.ellipse((i - 1) * 9, 0, 6 + i * 2, 2.5).fill({ color: 0xe8f4ff, alpha: 0.7 });
    g.position.set(x, y);
    this.fx.addChild(g);
    void this.tween(600, k => { g.alpha = 1 - k; g.scale.set(1 + k * 1.2, 1 + k * 0.4); }).then(() => g.destroy());
  }

  /** Dust under a foot or a hoof; loose snow in winter. */
  private dust(x: number, y: number, size = 1) {
    const g = new Graphics();
    for (let i = 0; i < 3; i++) g.circle((i - 1) * 7 * size, -i * 2, (5 + i) * size).fill({ color: this.snow ? 0xf4f8ff : 0xd8c49a, alpha: this.snow ? 0.75 : 0.55 });
    g.position.set(x, y);
    this.fx.addChild(g);
    void this.tween(520, k => { g.alpha = 1 - k; g.scale.set(1 + k * 0.8); g.y = y - k * 8; }).then(() => g.destroy());
  }

  float(text: string, t: Tile, color = 0xffe7a0) {
    const c = tileCenter(t);
    const tx = new Text({ text, style: { fontFamily: 'Alegreya, Georgia, serif', fontSize: 24, fontWeight: '700', fill: color, stroke: { color: 0x0b1428, width: 5 } } });
    tx.anchor.set(0.5);
    tx.position.set(c.x, c.y - 40);
    this.fx.addChild(tx);
    void this.tween(1400, k => { tx.y = c.y - 40 - 40 * k; tx.alpha = k < 0.7 ? 1 : 1 - (k - 0.7) / 0.3; }).then(() => tx.destroy());
  }
}
