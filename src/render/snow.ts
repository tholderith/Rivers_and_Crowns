// Snow on sprites, worked out from the autumn art when winter comes: grass and leaves turn to snow by their
// colour, autumn trees fade to russet with snow on the bright parts, and snow lies along the top edges of roofs,
// walls and rocks, under their outline. So winter needs no second set of sprites.

import { Texture } from 'pixi.js';

const SNOW = [245, 249, 255], SHADE = [143, 166, 201];
const clamp = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);

/** Put snow on one picture's pixels (RGBA), in place. `cap`: snow also lies along its top edges (not on animals). */
export function snowPixels(px: Uint8ClampedArray, w: number, h: number, cap: boolean) {
  const run = new Uint16Array(w);
  const line = 2, depth = Math.max(2, Math.round(h / 60)); // the outline it lies under, and how deep it lies
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4, al = px[i + 3];
    run[x] = al > 190 ? run[x] + 1 : 0;
    if (!al) continue;
    const r = px[i] / 255, g = px[i + 1] / 255, b = px[i + 2] / 255;
    const mx = Math.max(r, g, b), d = mx - Math.min(r, g, b), sat = mx ? d / mx : 0;
    const hue = !d ? 0 : 60 * (mx === r ? (((g - b) / d) + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4);
    const lum = 0.3 * r + 0.59 * g + 0.11 * b;
    const t = clamp((lum - 0.12) / 0.42);
    const green = clamp((hue - 40) / 8) * clamp((175 - hue) / 10) * clamp((sat - 0.22) / 0.12) * (0.25 + 0.75 * clamp((lum - 0.16) / 0.12));
    const leaf = hue < 46 || hue > 350 ? 0.85 * clamp((sat - 0.78) / 0.08) * clamp((mx - 0.5) / 0.15) : 0;
    const dust = clamp((lum - 0.42) / 0.16), fade = 0.5 + lum * 1.2;
    const wob = 1 + 0.5 * Math.sin(x * 0.35) + 0.35 * Math.sin(x * 0.11 + 2);
    const lies = cap && run[x] > line && run[x] <= line + depth * wob;
    const under = cap && run[x] > line && !lies && run[x] <= line + depth * wob + 1;
    for (let c = 0; c < 3; c++) {
      const white = SHADE[c] + (SNOW[c] - SHADE[c]) * t;
      let v = px[i + c] * (1 - green) + white * green;
      if (leaf) v = v * (1 - leaf) + ([128, 92, 71][c] * fade * (1 - dust) + white * dust) * leaf;
      if (lies) v = SNOW[c] * 0.97;
      else if (under) v = (v + SHADE[c]) / 2;
      px[i + c] = v * 0.94 + [158, 173, 204][c] * 0.06; // a little of the cold light
    }
  }
}

const made = new WeakMap<Texture, Texture>();
/** A texture's winter version (made once). Falls back to the texture itself where the pixels can't be read. */
export function snowTexture(tex: Texture, cap = true): Texture {
  const had = made.get(tex);
  if (had) return had;
  let out = tex;
  try {
    const { width: w, height: h } = tex.source;
    const cv = document.createElement('canvas');
    cv.width = w; cv.height = h;
    const g = cv.getContext('2d', { willReadFrequently: true })!;
    g.drawImage(tex.source.resource as CanvasImageSource, 0, 0);
    const img = g.getImageData(0, 0, w, h);
    snowPixels(img.data, w, h, cap);
    g.putImageData(img, 0, 0);
    out = Texture.from(cv);
  } catch { /* leave it in autumn */ }
  made.set(tex, out);
  return out;
}
