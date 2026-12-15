// The tree crowns as Pixi meshes: one mesh per tile row of trees (all its half-tile pieces from the atlas), so
// each row sorts with the objects and heroes in the map's object layer. A small shader fades the crowns
// smoothly, pixel by pixel, round every hero and object (src/render/canopy.ts).

import { Mesh, MeshGeometry, Shader, type TextureSource } from 'pixi.js';
import { type Box, type CanopyDef, FADE, REACH, pieceBox } from './canopy';

/** The most boxes one row of crowns fades around at once (the nearest are kept). */
const MAX_BOXES = 32;

const vertex = /* glsl */ `
in vec2 aPosition;
in vec2 aUV;
out vec2 vUV;
out vec2 vPos;
uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;
void main() {
  mat3 mvp = uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix;
  gl_Position = vec4((mvp * vec3(aPosition, 1.0)).xy, 0.0, 1.0);
  vUV = aUV;
  vPos = aPosition;
}`;

const fragment = /* glsl */ `
in vec2 vUV;
in vec2 vPos;
out vec4 finalColor;
uniform sampler2D uTexture;
uniform vec4 uBoxes[${MAX_BOXES}];
uniform float uCount;
void main() {
  vec4 c = texture(uTexture, vUV);
  float a = 1.0;
  for (int i = 0; i < ${MAX_BOXES}; i++) {
    if (float(i) >= uCount) break;
    vec4 b = uBoxes[i];
    float d = length(max(max(b.xy - vPos, vPos - b.zw), 0.0));
    a = min(a, mix(${FADE.toFixed(3)}, 1.0, smoothstep(0.0, ${REACH.toFixed(1)}, d)));
  }
  finalColor = c * a;
}`;

export interface CrownRow { mesh: Mesh<MeshGeometry, Shader>; z: number; y0: number; y1: number; boxes: Float32Array }

/** One mesh per tile row of trees. Add each to the object layer; its zIndex is set. */
export function crownRows(def: CanopyDef, source: TextureSource): CrownRow[] {
  const byZ = new Map<number, number[][]>();
  for (const p of def.pieces) {
    const list = byZ.get(p[6]) ?? [];
    list.push(p);
    byZ.set(p[6], list);
  }
  const W = source.width, H = source.height;
  const rows: CrownRow[] = [];
  for (const list of byZ.values()) {
    const pos = new Float32Array(list.length * 8), uv = new Float32Array(list.length * 8), idx = new Uint32Array(list.length * 6);
    let y0 = Infinity, y1 = -Infinity, z = 0;
    list.forEach((p, i) => {
      const b = pieceBox(def, p);
      z = b.z; y0 = Math.min(y0, b.y0); y1 = Math.max(y1, b.y1);
      const [ax, ay, w, h] = p;
      pos.set([b.x0, b.y0, b.x1, b.y0, b.x1, b.y1, b.x0, b.y1], i * 8);
      uv.set([ax / W, ay / H, (ax + w) / W, ay / H, (ax + w) / W, (ay + h) / H, ax / W, (ay + h) / H], i * 8);
      idx.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3], i * 6);
    });
    const boxes = new Float32Array(MAX_BOXES * 4);
    const shader = Shader.from({
      gl: { vertex, fragment, name: 'crowns' },
      resources: {
        uTexture: source,
        crown: { uBoxes: { value: boxes, type: 'vec4<f32>', size: MAX_BOXES }, uCount: { value: 0, type: 'f32' } },
      },
    });
    const mesh = new Mesh({ geometry: new MeshGeometry({ positions: pos, uvs: uv, indices: idx }), shader });
    mesh.zIndex = z;
    mesh.eventMode = 'none';
    rows.push({ mesh, z, y0, y1, boxes });
  }
  return rows;
}

/** Tell each row which boxes come within reach of it. Rows behind a thing fade too, so a tree split between
 *  two rows fades evenly round a hero instead of along the line between them. */
export function fadeRows(rows: CrownRow[], things: Box[]) {
  for (const r of rows) {
    const near = things.filter(t => t.y1 > r.y0 - REACH && t.y0 < r.y1 + REACH).slice(0, MAX_BOXES);
    near.forEach((t, i) => r.boxes.set([t.x0, t.y0, t.x1, t.y1], i * 4));
    const u = (r.mesh.shader!.resources.crown as { uniforms: { uCount: number }; update(): void });
    u.uniforms.uCount = near.length;
    u.update();
  }
}

/** Swap the crowns for another atlas cut at the same places (the same woods under snow). */
export function recolourRows(rows: CrownRow[], source: TextureSource) {
  for (const r of rows) r.mesh.shader!.resources.uTexture = source;
}
