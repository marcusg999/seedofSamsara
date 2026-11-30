/**
 * The widower's kitchen, built as a set rather than a sketch.
 *
 * The first version of this room was a box: six planes, chairs that were two
 * cuboids each, cups that were open cylinders, and a child's drawing that was a
 * blank orange rectangle. It read, but only just — the opening frame measured a
 * mean luma of 11, a hair above the gate's floor of 10, and the whole flat was
 * 494 triangles. The owner asked for higher-fidelity animation across the game,
 * stylized rather than realistic, and this room is the pilot for that.
 *
 * What changed, and why each is worth its cost:
 *
 * - The back wall is real geometry with a hole in it. The moonlight is a light
 *   OUTSIDE the room that only gets in through the window, so the window's own
 *   cross lands on the floor and the table as a shadow. That one change does
 *   more to make the room feel lit than anything else here.
 * - The pendant is a shadow-casting spotlight, so the table, the chairs and the
 *   two cups put down shadows of their own. The second cup is the whole
 *   characterisation of this man; it now has weight on the table.
 * - Every surface has a deliberate material and a seeded procedural texture:
 *   worn linoleum, wood grain, splashback tiles, plaster. Stylized, not
 *   photographic — a palette chosen for the warm-room/cold-window contrast the
 *   scene already depended on.
 * - Things move a little: the pendant, the dust in the moonlight, a clock that
 *   ticks on real seconds. Secondary motion is most of the difference between a
 *   room and a picture of one.
 * - The child's drawing is a real drawing. It is the only generated image in
 *   the room (Higgsfield, used sparingly at the owner's request), because it is
 *   the one thing procedural code could not have made honestly, and the
 *   vignette's caption is about it.
 *
 * Static geometry is merged per material, so a set with many more pieces costs
 * about the same number of draw calls as the box did. Everything is built from
 * the scene's seeded RNG (CLAUDE.md § Testability) and every GPU resource goes
 * through the tracker.
 */
import {
  AdditiveBlending,
  CanvasTexture,
  CircleGeometry,
  Color,
  CylinderGeometry,
  DirectionalLight,
  DoubleSide,
  Euler,
  Group,
  HemisphereLight,
  LatheGeometry,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  PMREMGenerator,
  PointLight,
  RepeatWrapping,
  ShaderMaterial,
  SphereGeometry,
  SpotLight,
  SRGBColorSpace,
  TextureLoader,
  TorusGeometry,
  Vector2,
  Vector3,
  type BufferGeometry,
  type Material,
  type Texture,
} from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { SceneContext } from '../scene';
import type { Rng } from '../rng';
import { isSoftwareGl } from '../renderer';
import { moteField, volumetricGlow } from './forms';
import { setU } from './glsl';
import drawingUrl from '../../assets/daughter-drawing.jpg';

type Glow = ReturnType<typeof volumetricGlow>;
type Motes = ReturnType<typeof moteField>;

/** The handles the vignette's story logic reaches back into. */
export interface KitchenSet {
  /** The second cup, which one of his choices puts away. */
  readonly cupB: Group;
  readonly bulbGlow: Glow;
  /** The evening beyond the glass. */
  readonly outside: Glow;
  readonly ledGlow: Glow;
  readonly ledMaterial: MeshBasicMaterial;
  /** The one light reused to show what he has fixed his attention on. */
  readonly regardGlow: Glow;
  readonly steam: Motes;
  /** Where each thing he can attend to sits, in room space. */
  readonly anchors: {
    readonly cups: Vector3;
    readonly phone: Vector3;
    readonly chair: Vector3;
    readonly drawing: Vector3;
    readonly window: Vector3;
  };
  /** Advance the set's own motion. Call once per frame. */
  update(delta: number, elapsed: number): void;
}

// --- dimensions --------------------------------------------------------------
// Kept identical to the box this replaces, so the camera's authored path, the
// regard anchors and every caption's sense of where things are still hold.
const W = 5.4;
const D = 6.2;
const H = 2.7;
const HW = W / 2;
const HD = D / 2;
const WIN = { x: 0, y: 1.62, w: 1.5, h: 1.15 };
const WORKTOP = 0.92;
const TABLETOP = 0.785;

// --- procedural textures -----------------------------------------------------

function canvas2d(size: number, height = size): { ctx: CanvasRenderingContext2D; el: HTMLCanvasElement } {
  const el = document.createElement('canvas');
  el.width = size;
  el.height = height;
  const ctx = el.getContext('2d');
  if (!ctx) {
    throw new Error('2D canvas unavailable for kitchen textures');
  }
  return { ctx, el };
}

function toTexture(el: HTMLCanvasElement, repeat?: Vector2): CanvasTexture {
  const texture = new CanvasTexture(el);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 4;
  if (repeat) {
    texture.wrapS = RepeatWrapping;
    texture.wrapT = RepeatWrapping;
    texture.repeat.copy(repeat);
  }
  return texture;
}

/** Sprinkle seeded speckle over a canvas — wear, dust, the grain of a surface. */
function speckle(ctx: CanvasRenderingContext2D, rng: Rng, w: number, h: number, count: number, alpha: number): void {
  for (let i = 0; i < count; i += 1) {
    const v = rng.range(0, 1) > 0.5 ? 255 : 0;
    ctx.fillStyle = `rgba(${String(v)},${String(v)},${String(v)},${String(rng.range(0, alpha))})`;
    ctx.fillRect(rng.range(0, w), rng.range(0, h), rng.range(0.6, 1.8), rng.range(0.6, 1.8));
  }
}

/** Old two-tone linoleum: the floor of every rented kitchen of a certain age. */
function linoleum(rng: Rng): HTMLCanvasElement {
  const { ctx, el } = canvas2d(256);
  const cells = 4;
  const s = 256 / cells;
  for (let y = 0; y < cells; y += 1) {
    for (let x = 0; x < cells; x += 1) {
      ctx.fillStyle = (x + y) % 2 === 0 ? '#a99b82' : '#5b6a64';
      ctx.fillRect(x * s, y * s, s, s);
    }
  }
  speckle(ctx, rng, 256, 256, 2600, 0.12);
  // Traffic wear: a soft paler band where feet have gone for decades.
  const wear = ctx.createRadialGradient(128, 128, 10, 128, 128, 180);
  wear.addColorStop(0, 'rgba(255,240,220,0.10)');
  wear.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = wear;
  ctx.fillRect(0, 0, 256, 256);
  return el;
}

/** Wood grain: warm stripes that wander, with a few knots. */
function woodGrain(rng: Rng, base: string): HTMLCanvasElement {
  const { ctx, el } = canvas2d(256);
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 70; i += 1) {
    const y0 = rng.range(0, 256);
    ctx.strokeStyle = `rgba(30,16,8,${String(rng.range(0.05, 0.22))})`;
    ctx.lineWidth = rng.range(0.5, 2.4);
    ctx.beginPath();
    ctx.moveTo(0, y0);
    for (let x = 0; x <= 256; x += 16) {
      ctx.lineTo(x, y0 + Math.sin(x * 0.03 + i) * rng.range(1, 4));
    }
    ctx.stroke();
  }
  for (let k = 0; k < 3; k += 1) {
    ctx.fillStyle = 'rgba(40,20,10,0.35)';
    ctx.beginPath();
    ctx.ellipse(rng.range(20, 236), rng.range(20, 236), rng.range(3, 7), rng.range(1.5, 3), 0, 0, Math.PI * 2);
    ctx.fill();
  }
  speckle(ctx, rng, 256, 256, 600, 0.08);
  return el;
}

/** Square splashback tiles, a little uneven, with grout gone grey. */
function tiles(rng: Rng): HTMLCanvasElement {
  const { ctx, el } = canvas2d(128);
  ctx.fillStyle = '#8f8a7e';
  ctx.fillRect(0, 0, 128, 128);
  const n = 4;
  const s = 128 / n;
  for (let y = 0; y < n; y += 1) {
    for (let x = 0; x < n; x += 1) {
      const tone = Math.round(rng.range(212, 232));
      ctx.fillStyle = `rgb(${String(tone)},${String(tone - 6)},${String(tone - 14)})`;
      ctx.fillRect(x * s + 1.5, y * s + 1.5, s - 3, s - 3);
    }
  }
  speckle(ctx, rng, 128, 128, 300, 0.06);
  return el;
}

/** Plaster: almost flat, with the faint unevenness that keeps a wall from looking printed. */
function plaster(rng: Rng, base: string): HTMLCanvasElement {
  const { ctx, el } = canvas2d(128);
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, 128, 128);
  speckle(ctx, rng, 128, 128, 1400, 0.05);
  return el;
}

/** A rag rug, in the colours of somebody else's taste a long time ago. */
function rug(rng: Rng): HTMLCanvasElement {
  const { ctx, el } = canvas2d(256, 192);
  const bands = ['#6e3b2e', '#a5754a', '#3f4a5c', '#8a6a3a', '#5a2f2a'];
  for (let y = 0; y < 192; y += 6) {
    ctx.fillStyle = bands[Math.floor(rng.range(0, bands.length))] ?? '#6e3b2e';
    ctx.fillRect(0, y, 256, 6);
  }
  speckle(ctx, rng, 256, 192, 3000, 0.16);
  ctx.strokeStyle = 'rgba(20,10,6,0.6)';
  ctx.lineWidth = 6;
  ctx.strokeRect(3, 3, 250, 186);
  return el;
}

/** A clock face: ticks, no numerals. At this distance numerals would be noise. */
function clockFace(): HTMLCanvasElement {
  const { ctx, el } = canvas2d(128);
  ctx.fillStyle = '#efe6d2';
  ctx.beginPath();
  ctx.arc(64, 64, 62, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#2a241e';
  for (let i = 0; i < 60; i += 1) {
    const a = (i / 60) * Math.PI * 2;
    const major = i % 5 === 0;
    ctx.lineWidth = major ? 3 : 1;
    const r0 = major ? 48 : 54;
    ctx.beginPath();
    ctx.moveTo(64 + Math.sin(a) * r0, 64 - Math.cos(a) * r0);
    ctx.lineTo(64 + Math.sin(a) * 58, 64 - Math.cos(a) * 58);
    ctx.stroke();
  }
  return el;
}

/**
 * The evening outside: a dusk gradient over a row of other flats, some of their
 * windows lit. Other people's evenings, going on — which is what this room's
 * window has always shown him.
 */
function dusk(rng: Rng): HTMLCanvasElement {
  const { ctx, el } = canvas2d(512, 384);
  const sky = ctx.createLinearGradient(0, 0, 0, 384);
  sky.addColorStop(0, '#1d2c4a');
  sky.addColorStop(0.55, '#3d5c80');
  sky.addColorStop(1, '#7d97ad');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, 512, 384);
  // A few stars, high up where the gradient is darkest.
  for (let i = 0; i < 40; i += 1) {
    ctx.fillStyle = `rgba(230,236,255,${String(rng.range(0.2, 0.7))})`;
    ctx.fillRect(rng.range(0, 512), rng.range(0, 120), 1.2, 1.2);
  }
  let x = 0;
  while (x < 512) {
    const bw = rng.range(50, 120);
    const bh = rng.range(110, 240);
    ctx.fillStyle = '#141a26';
    ctx.fillRect(x, 384 - bh, bw, bh);
    for (let wy = 384 - bh + 14; wy < 374; wy += 20) {
      for (let wx = x + 8; wx < x + bw - 12; wx += 18) {
        if (rng.range(0, 1) < 0.32) {
          const warm = rng.range(0, 1) < 0.8;
          ctx.fillStyle = warm ? `rgba(255,${String(Math.round(rng.range(180, 215)))},120,0.9)` : 'rgba(170,200,255,0.75)';
          ctx.fillRect(wx, wy, 8, 10);
        }
      }
    }
    x += bw + rng.range(4, 20);
  }
  return el;
}

// --- geometry helpers --------------------------------------------------------

function rounded(w: number, h: number, d: number, radius = 0.012): BufferGeometry {
  return new RoundedBoxGeometry(w, h, d, 2, Math.min(radius, w / 2, h / 2, d / 2));
}

function placed(geometry: BufferGeometry, x: number, y: number, z: number, ry = 0, rx = 0, rz = 0): BufferGeometry {
  const m = new Matrix4().makeRotationFromEuler(new Euler(rx, ry, rz, 'YXZ'));
  m.setPosition(x, y, z);
  geometry.applyMatrix4(m);
  return geometry;
}

// --- the set -----------------------------------------------------------------

export function buildKitchen(context: SceneContext, room: Group): KitchenSet {
  const { resources, rng, renderer, scene } = context;
  const texRng = rng.stream('kitchen-textures');
  const soft = isSoftwareGl(renderer);

  // --- materials ---------------------------------------------------------
  // A tier may change sizes and counts, never which shaders exist (see
  // `isSoftwareGl`). Every material below compiles on every renderer.
  const mat = {
    wall: resources.track(new MeshStandardMaterial({
      map: resources.track(toTexture(plaster(texRng, '#6d5f58'), new Vector2(3, 2))),
      roughness: 0.95,
    })),
    wainscot: resources.track(new MeshStandardMaterial({
      map: resources.track(toTexture(plaster(texRng, '#4f5d55'), new Vector2(3, 1))),
      roughness: 0.85,
    })),
    trim: resources.track(new MeshStandardMaterial({ color: 0xd6cbb6, roughness: 0.6 })),
    floor: resources.track(new MeshStandardMaterial({
      map: resources.track(toTexture(linoleum(texRng), new Vector2(5, 6))),
      roughness: 0.62,
    })),
    wood: resources.track(new MeshStandardMaterial({
      map: resources.track(toTexture(woodGrain(texRng, '#5a4433'), new Vector2(1, 1))),
      roughness: 0.7,
    })),
    darkWood: resources.track(new MeshStandardMaterial({
      map: resources.track(toTexture(woodGrain(texRng, '#4a3122'), new Vector2(1, 1))),
      roughness: 0.66,
    })),
    cabinet: resources.track(new MeshStandardMaterial({ color: 0x8c8a6e, roughness: 0.55 })),
    worktop: resources.track(new MeshStandardMaterial({ color: 0xc9bea6, roughness: 0.45 })),
    tile: resources.track(new MeshStandardMaterial({
      map: resources.track(toTexture(tiles(texRng), new Vector2(6, 2))),
      roughness: 0.3,
    })),
    chrome: resources.track(new MeshStandardMaterial({ color: 0xcfd4d8, roughness: 0.22, metalness: 0.92 })),
    brass: resources.track(new MeshStandardMaterial({ color: 0xb8924a, roughness: 0.35, metalness: 0.85 })),
    ceramic: resources.track(new MeshStandardMaterial({
      color: 0xe6dccb,
      roughness: 0.32,
      // A touch of self-lit warmth: the second cup is the whole
      // characterisation and must not disappear into the table's shadow.
      emissive: 0x3a2a1c,
      emissiveIntensity: 0.6,
    })),
    plastic: resources.track(new MeshStandardMaterial({ color: 0x24201f, roughness: 0.5, metalness: 0.05 })),
    rug: resources.track(new MeshStandardMaterial({
      map: resources.track(toTexture(rug(texRng))),
      roughness: 0.98,
    })),
    leaf: resources.track(new MeshStandardMaterial({ color: 0x3f6b3a, roughness: 0.7 })),
    pot: resources.track(new MeshStandardMaterial({ color: 0xa4573a, roughness: 0.8 })),
    shade: resources.track(new MeshStandardMaterial({ color: 0x2d3a34, roughness: 0.5, side: DoubleSide })),
  };

  // Static pieces are gathered per material and merged at the end: one draw
  // call per material, whatever the piece count.
  const statics = new Map<Material, BufferGeometry[]>();
  const add = (material: Material, geometry: BufferGeometry): void => {
    const list = statics.get(material) ?? [];
    list.push(geometry.index ? geometry.toNonIndexed() : geometry);
    statics.set(material, list);
  };

  // --- shell -------------------------------------------------------------
  add(mat.floor, placed(new PlaneGeometry(W, D), 0, 0, 0, 0, -Math.PI / 2));
  add(mat.wall, placed(new PlaneGeometry(W, D), 0, H, 0, 0, Math.PI / 2));
  // Side and front walls, with a wainscot band below the chair rail.
  const RAIL = 0.95;
  for (const [x, ry] of [[-HW, Math.PI / 2], [HW, -Math.PI / 2]] as const) {
    add(mat.wall, placed(new PlaneGeometry(D, H - RAIL), x, RAIL + (H - RAIL) / 2, 0, ry));
    add(mat.wainscot, placed(new PlaneGeometry(D, RAIL), x, RAIL / 2, 0, ry));
  }
  add(mat.wall, placed(new PlaneGeometry(W, H - RAIL), 0, RAIL + (H - RAIL) / 2, HD, Math.PI));
  add(mat.wainscot, placed(new PlaneGeometry(W, RAIL), 0, RAIL / 2, HD, Math.PI));
  // The back wall is solid geometry with a hole where the window is, so the
  // moonlight can only come in through the glass and the frame's cross is cast
  // across the room.
  const wx0 = WIN.x - WIN.w / 2;
  const wx1 = WIN.x + WIN.w / 2;
  const wy0 = WIN.y - WIN.h / 2;
  const wy1 = WIN.y + WIN.h / 2;
  const t = 0.12;
  const zb = -HD - t / 2;
  add(mat.wall, placed(new RoundedBoxGeometry(wx0 + HW, H, t, 1, 0.001), (-HW + wx0) / 2, H / 2, zb));
  add(mat.wall, placed(new RoundedBoxGeometry(HW - wx1, H, t, 1, 0.001), (wx1 + HW) / 2, H / 2, zb));
  add(mat.wall, placed(new RoundedBoxGeometry(WIN.w, wy0, t, 1, 0.001), WIN.x, wy0 / 2, zb));
  add(mat.wall, placed(new RoundedBoxGeometry(WIN.w, H - wy1, t, 1, 0.001), WIN.x, (wy1 + H) / 2, zb));
  // Skirting and chair rail, which is most of what makes a wall read as a wall.
  for (const [x, z, len, ry] of [
    [-HW + 0.012, 0, D, Math.PI / 2],
    [HW - 0.012, 0, D, Math.PI / 2],
    [0, HD - 0.012, W, 0],
  ] as const) {
    add(mat.trim, placed(rounded(len, 0.1, 0.022), x, 0.05, z, ry));
    add(mat.trim, placed(rounded(len, 0.035, 0.03), x, RAIL, z, ry));
  }

  // --- the window --------------------------------------------------------
  const fd = 0.14;
  const zf = -HD - 0.02;
  add(mat.trim, placed(rounded(WIN.w + 0.12, 0.07, fd), WIN.x, wy1 + 0.025, zf));
  add(mat.trim, placed(rounded(WIN.w + 0.12, 0.07, fd), WIN.x, wy0 - 0.025, zf));
  add(mat.trim, placed(rounded(0.07, WIN.h + 0.12, fd), wx0 - 0.025, WIN.y, zf));
  add(mat.trim, placed(rounded(0.07, WIN.h + 0.12, fd), wx1 + 0.025, WIN.y, zf));
  add(mat.trim, placed(rounded(0.04, WIN.h, 0.06), WIN.x, WIN.y, zf));
  add(mat.trim, placed(rounded(WIN.w, 0.04, 0.06), WIN.x, WIN.y, zf));
  add(mat.trim, placed(rounded(WIN.w + 0.3, 0.04, 0.22), WIN.x, wy0 - 0.07, -HD + 0.06));

  const glass = new Mesh(
    resources.track(new PlaneGeometry(WIN.w, WIN.h)),
    resources.track(new MeshStandardMaterial({
      color: 0x9cb8d0,
      roughness: 0.06,
      metalness: 0,
      transparent: true,
      opacity: 0.14,
      depthWrite: false,
    })),
  );
  glass.position.set(WIN.x, WIN.y, zf);
  // Glass lets the moonlight through, so it must not cast a shadow of itself.
  glass.castShadow = false;
  room.add(glass);

  const skyMaterial = resources.track(new MeshBasicMaterial({ map: resources.track(toTexture(dusk(texRng))) }));
  const sky = new Mesh(resources.track(new PlaneGeometry(3.4, 2.55)), skyMaterial);
  sky.position.set(WIN.x, WIN.y - 0.1, -HD - 1.1);
  room.add(sky);

  const outside = volumetricGlow(resources, { radius: 1.3, color: 0x7ea8cc, intensity: 0.35, softness: 2.4 });
  outside.mesh.position.set(WIN.x, WIN.y, -HD - 0.55);
  room.add(outside.mesh);

  // A plant on the sill, which somebody waters.
  add(mat.pot, placed(new CylinderGeometry(0.06, 0.045, 0.1, 14), -0.48, wy0 - 0.0, -HD + 0.08));
  const leafRng = rng.stream('kitchen-plant');
  for (let i = 0; i < 7; i += 1) {
    const a = (i / 7) * Math.PI * 2;
    add(mat.leaf, placed(
      new CylinderGeometry(0.0, 0.022, leafRng.range(0.14, 0.22), 5),
      -0.48 + Math.cos(a) * 0.025, wy0 + 0.13, -HD + 0.08 + Math.sin(a) * 0.025,
      a, Math.cos(a) * 0.45, Math.sin(a) * 0.45,
    ));
  }

  // --- counter, splashback -----------------------------------------------
  const cz = -HD + 0.42;
  const cw = W - 0.6;
  add(mat.cabinet, placed(rounded(cw, 0.82, 0.58, 0.01), 0, 0.47, cz));
  add(mat.plastic, placed(rounded(cw - 0.04, 0.08, 0.5, 0.005), 0, 0.04, cz + 0.02));
  add(mat.worktop, placed(rounded(cw + 0.06, 0.04, 0.64, 0.012), 0, WORKTOP - 0.02, cz + 0.02));
  const doors = 8;
  for (let i = 0; i < doors; i += 1) {
    const dx = -cw / 2 + cw / doors * (i + 0.5);
    add(mat.cabinet, placed(rounded(cw / doors - 0.04, 0.68, 0.025, 0.008), dx, 0.47, cz + 0.3));
    add(mat.brass, placed(new CylinderGeometry(0.008, 0.008, 0.09, 8), dx + (i % 2 === 0 ? 0.2 : -0.2), 0.68, cz + 0.33));
  }
  for (const [x0, x1] of [[-cw / 2, wx0 - 0.12], [wx1 + 0.12, cw / 2]] as const) {
    add(mat.tile, placed(new PlaneGeometry(x1 - x0, 0.58), (x0 + x1) / 2, WORKTOP + 0.29, -HD + 0.004));
  }

  // --- table, chairs, rug ------------------------------------------------
  add(mat.rug, placed(new PlaneGeometry(2.1, 1.5), 0.1, 0.004, 0.75, 0, -Math.PI / 2));
  add(mat.wood, placed(rounded(1.5, 0.05, 0.95, 0.015), 0.1, TABLETOP - 0.025, 0.75));
  add(mat.darkWood, placed(rounded(1.36, 0.07, 0.82, 0.008), 0.1, TABLETOP - 0.085, 0.75));
  for (const [x, z] of [[-0.52, 0.38], [0.72, 0.38], [-0.52, 1.12], [0.72, 1.12]] as const) {
    add(mat.darkWood, placed(new CylinderGeometry(0.03, 0.02, TABLETOP - 0.05, 10), x + 0.1, (TABLETOP - 0.05) / 2, z));
  }
  for (const [x, z, facing] of [[-0.55, 0.75, Math.PI / 2], [0.78, 0.75, -Math.PI / 2]] as const) {
    const pieces: BufferGeometry[] = [
      placed(rounded(0.44, 0.045, 0.42, 0.012), 0, 0.46, 0),
      placed(rounded(0.42, 0.06, 0.03, 0.01), 0, 0.93, -0.2),
    ];
    for (const [lx, lz] of [[-0.18, -0.18], [0.18, -0.18], [-0.18, 0.18], [0.18, 0.18]] as const) {
      pieces.push(placed(new CylinderGeometry(0.016, 0.012, 0.44, 8), lx, 0.22, lz));
    }
    for (const lx of [-0.19, 0.19]) {
      pieces.push(placed(new CylinderGeometry(0.017, 0.017, 0.48, 8), lx, 0.7, -0.2));
    }
    for (const lx of [-0.09, 0, 0.09]) {
      pieces.push(placed(new CylinderGeometry(0.008, 0.008, 0.42, 6), lx, 0.7, -0.2));
    }
    for (const piece of pieces) {
      add(mat.wood, placed(piece, x, 0, z, facing));
    }
  }

  // --- the child's drawing -----------------------------------------------
  const drawingMaterial = resources.track(new MeshStandardMaterial({ color: 0xd8cfbe, roughness: 0.92 }));
  new TextureLoader().load(
    drawingUrl,
    (texture: Texture) => {
      texture.colorSpace = SRGBColorSpace;
      resources.track(texture);
      drawingMaterial.map = texture;
      drawingMaterial.color = new Color(0xffffff);
      drawingMaterial.needsUpdate = true;
    },
    undefined,
    // A missing drawing leaves aged paper on the wall rather than an error:
    // the room still reads, and the asset is bundled, so this should not fire.
    () => undefined,
  );
  const drawingPos = new Vector3(-1.86, 1.42, -HD + 0.012);
  const drawing = new Mesh(resources.track(new PlaneGeometry(0.36, 0.45)), drawingMaterial);
  drawing.position.copy(drawingPos);
  drawing.rotation.z = 0.04;
  drawing.receiveShadow = true;
  room.add(drawing);
  const tapeMaterial = resources.track(new MeshStandardMaterial({ color: 0xe8e0c8, roughness: 0.9, transparent: true, opacity: 0.7 }));
  const tapeGeometry = resources.track(new PlaneGeometry(0.06, 0.022));
  for (const dx of [-0.12, 0.12]) {
    const tape = new Mesh(tapeGeometry, tapeMaterial);
    tape.position.set(drawingPos.x + dx * 1.2, drawingPos.y + 0.215, drawingPos.z + 0.002);
    tape.rotation.z = dx > 0 ? -0.3 : 0.3;
    room.add(tape);
  }

  // --- the kettle, which outlasts him ------------------------------------
  const kettle = new Group();
  const kettleProfile = [
    [0.0, 0.0], [0.1, 0.0], [0.118, 0.03], [0.122, 0.08], [0.11, 0.15],
    [0.08, 0.19], [0.05, 0.2], [0.05, 0.215], [0.012, 0.225], [0.0, 0.235],
  ].map(([r, y]) => new Vector2(r, y));
  kettle.add(new Mesh(resources.track(new LatheGeometry(kettleProfile, 28)), mat.chrome));
  const spout = new Mesh(resources.track(new CylinderGeometry(0.012, 0.024, 0.14, 12)), mat.chrome);
  spout.position.set(0.13, 0.12, 0);
  spout.rotation.z = -0.9;
  kettle.add(spout);
  const handle = new Mesh(resources.track(new TorusGeometry(0.075, 0.013, 8, 18, Math.PI)), mat.plastic);
  handle.position.set(0, 0.2, 0);
  kettle.add(handle);
  const kettlePos = new Vector3(-1.1, WORKTOP, -HD + 0.42);
  kettle.position.copy(kettlePos);
  kettle.rotation.y = 0.5;
  kettle.traverse((o) => { o.castShadow = true; });
  room.add(kettle);

  const steam = moteField(resources, rng.stream('steam'), {
    count: 110,
    radius: 0.3,
    color: 0xd8d2c8,
    size: 0.024,
  });
  steam.points.position.set(kettlePos.x + 0.16, kettlePos.y + 0.36, kettlePos.z);
  room.add(steam.points);

  // --- two cups. The second one is the whole characterisation ------------
  const mugProfile = [
    [0.0, 0.0], [0.04, 0.0], [0.046, 0.006], [0.047, 0.088], [0.043, 0.09],
    [0.041, 0.012], [0.0, 0.012],
  ].map(([r, y]) => new Vector2(r, y));
  const mugBody = resources.track(new LatheGeometry(mugProfile, 24));
  const mugHandle = resources.track(new TorusGeometry(0.024, 0.006, 6, 14, Math.PI));
  const makeMug = (x: number, z: number, turn: number): Group => {
    const mug = new Group();
    mug.add(new Mesh(mugBody, mat.ceramic));
    const h = new Mesh(mugHandle, mat.ceramic);
    h.position.set(0.046, 0.045, 0);
    h.rotation.z = -Math.PI / 2;
    mug.add(h);
    mug.position.set(x, TABLETOP, z);
    mug.rotation.y = turn;
    mug.traverse((o) => { o.castShadow = true; o.receiveShadow = true; });
    room.add(mug);
    return mug;
  };
  makeMug(-0.26, 0.66, 2.4);
  const cupB = makeMug(0.46, 0.84, 0.5);

  // --- the answering machine, with her message still on it ---------------
  // Read as a shape and a red dot. Nothing is written on it and it is never the
  // subject of the frame (see the scene for why it is here at all).
  const machinePos = new Vector3(0.86, WORKTOP, -HD + 0.5);
  const machine = new Group();
  machine.add(new Mesh(resources.track(rounded(0.21, 0.055, 0.14, 0.01)), mat.plastic));
  const handset = new Mesh(resources.track(rounded(0.18, 0.035, 0.052, 0.015)), mat.plastic);
  handset.position.set(0, 0.045, -0.02);
  machine.add(handset);
  machine.children[0]?.position.set(0, 0.0275, 0);
  machine.position.copy(machinePos);
  machine.rotation.y = -0.22;
  machine.traverse((o) => { o.castShadow = true; });
  room.add(machine);
  const ledMaterial = resources.track(new MeshBasicMaterial({ color: 0xff4a32 }));
  const led = new Mesh(resources.track(new SphereGeometry(0.02, 12, 8)), ledMaterial);
  led.position.set(machinePos.x + 0.07, machinePos.y + 0.06, machinePos.z + 0.08);
  room.add(led);
  const ledGlow = volumetricGlow(resources, { radius: 0.08, color: 0xff5c3c, intensity: 0.9, softness: 2.2 });
  ledGlow.mesh.position.copy(led.position);
  room.add(ledGlow.mesh);

  // --- the clock, ticking on real seconds --------------------------------
  const clock = new Group();
  clock.position.set(1.55, 2.02, -HD + 0.025);
  const face = new Mesh(
    resources.track(new CircleGeometry(0.16, 40)),
    resources.track(new MeshStandardMaterial({ map: resources.track(toTexture(clockFace())), roughness: 0.4 })),
  );
  clock.add(face);
  const rim = new Mesh(resources.track(new TorusGeometry(0.165, 0.014, 8, 40)), mat.darkWood);
  clock.add(rim);
  const handGeometry = (len: number, w: number): BufferGeometry => {
    const g = new PlaneGeometry(w, len);
    g.translate(0, len / 2 - 0.02, 0.004);
    return resources.track(g);
  };
  const handMaterial = resources.track(new MeshBasicMaterial({ color: 0x1e1a16 }));
  const hourHand = new Mesh(handGeometry(0.08, 0.012), handMaterial);
  const minuteHand = new Mesh(handGeometry(0.12, 0.008), handMaterial);
  const secondHand = new Mesh(handGeometry(0.13, 0.003), resources.track(new MeshBasicMaterial({ color: 0xa8322a })));
  secondHand.position.z = 0.002;
  clock.add(hourHand, minuteHand, secondHand);
  room.add(clock);

  // --- light -------------------------------------------------------------
  // A tier may shrink shadow maps; it never removes a shadow, because that
  // would change the programs the gate compiles.
  const shadowSize = soft ? 512 : 1024;

  // The pendant: cord, shade, bulb, and a spotlight that casts the room's warm
  // shadows. It sways a little, and its shadows sway with it.
  const pendant = new Group();
  pendant.position.set(0.1, H, 0.75);
  room.add(pendant);
  const cord = new Mesh(resources.track(new CylinderGeometry(0.004, 0.004, 0.45, 6)), mat.plastic);
  cord.position.y = -0.225;
  pendant.add(cord);
  const shadeProfile = [[0.03, 0.0], [0.05, -0.01], [0.17, -0.17], [0.172, -0.18]].map(([r, y]) => new Vector2(r, y));
  const shade = new Mesh(resources.track(new LatheGeometry(shadeProfile, 32)), mat.shade);
  shade.position.y = -0.45;
  shade.castShadow = false;
  pendant.add(shade);
  const bulbY = -0.6;
  const bulbMaterial = resources.track(new MeshBasicMaterial({ color: 0xffe2b4 }));
  const bulb = new Mesh(resources.track(new SphereGeometry(0.045, 16, 12)), bulbMaterial);
  bulb.position.y = bulbY;
  pendant.add(bulb);
  const bulbGlow = volumetricGlow(resources, { radius: 0.3, color: 0xffcf96, intensity: 0.6, softness: 2.6 });
  bulbGlow.mesh.position.set(0, bulbY, 0);
  pendant.add(bulbGlow.mesh);

  const spot = new SpotLight(0xffc488, 17, 9, 0.85, 0.7, 2);
  spot.position.set(0, bulbY + 0.02, 0);
  spot.target.position.set(0, -H, 0);
  spot.castShadow = true;
  spot.shadow.mapSize.set(shadowSize, shadowSize);
  spot.shadow.camera.near = 0.1;
  spot.shadow.camera.far = 6;
  spot.shadow.bias = -0.0006;
  spot.shadow.normalBias = 0.02;
  spot.shadow.radius = 3;
  pendant.add(spot, spot.target);

  // Fill from the bulb in every direction the shade does not cover — no shadow,
  // so it costs nothing beyond the lighting itself.
  const fill = new PointLight(0xffc78a, 2.2, 8, 2);
  fill.position.set(0.1, H + bulbY + 0.1, 0.75);
  room.add(fill);

  const counterLight = new PointLight(0xffb570, 1.1, 4.5, 2);
  counterLight.position.set(-1.1, 1.3, -HD + 0.75);
  room.add(counterLight);

  const bounce = new HemisphereLight(0x6d7f99, 0x4a3328, 0.65);
  room.add(bounce);

  // The moon, outside. Only the window lets it in.
  // Steep enough that the window's pool lands across the worktop and down the
  // cabinet fronts — the middle of the opening frame — rather than under the
  // table where nothing can see it. The first pass aimed it there, and the warm
  // pendant out-lit it fifteen to one on the table, so it read as nothing.
  const moon = new DirectionalLight(0x9ab8e8, 9);
  moon.position.set(-0.3, 7.44, -9.4);
  moon.target.position.set(0.1, 0.4, -1.4);
  moon.castShadow = true;
  moon.shadow.mapSize.set(shadowSize, shadowSize);
  moon.shadow.camera.left = -3.4;
  moon.shadow.camera.right = 3.4;
  moon.shadow.camera.top = 3.4;
  moon.shadow.camera.bottom = -3.4;
  moon.shadow.camera.near = 1;
  moon.shadow.camera.far = 22;
  moon.shadow.bias = -0.0005;
  moon.shadow.normalBias = 0.03;
  moon.shadow.radius = 2;
  room.add(moon, moon.target);

  resources.onDispose(() => {
    spot.dispose();
    fill.dispose();
    counterLight.dispose();
    bounce.dispose();
    moon.dispose();
  });

  // A faint room environment, so the chrome kettle has something to reflect.
  // Kept low: it is there to give metal a material, not to flatten the
  // warm-room/cold-window contrast the scene is built on.
  const pmrem = new PMREMGenerator(renderer);
  const roomEnvironment = new RoomEnvironment();
  const envTarget = pmrem.fromScene(roomEnvironment, 0.04);
  roomEnvironment.dispose();
  pmrem.dispose();
  resources.track(envTarget);
  const previousEnvironment = scene.environment;
  const previousEnvironmentIntensity = scene.environmentIntensity;
  scene.environment = envTarget.texture;
  scene.environmentIntensity = 0.22;
  resources.onDispose(() => {
    // The next scene must not inherit this kitchen's reflections.
    scene.environment = previousEnvironment;
    scene.environmentIntensity = previousEnvironmentIntensity;
  });

  // --- light with volume -------------------------------------------------
  // The moonlight's shaft, as stacked slices across the beam: each slice is the
  // window's own shape — four panes and the cross between them — so the shaft
  // carries the frame into the room the way the shadow does on the floor. Read
  // together from in front, additive slices are a volume; no post pass is added.
  const shaftDir = new Vector3().subVectors(moon.target.position, moon.position).normalize();
  const shaftMaterial = resources.track(new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    side: DoubleSide,
    uniforms: {
      uColor: { value: new Color(0x9fbbe0) },
      uStrength: { value: 0 },
      uFade: { value: 0 },
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uStrength;
      uniform float uFade;
      uniform float uTime;
      varying vec2 vUv;
      void main() {
        vec2 p = vUv - 0.5;
        // The window: a soft-edged rectangle with the cross taken out of it.
        float edge = 1.0 - smoothstep(0.38, 0.5, max(abs(p.x), abs(p.y)));
        float cross = smoothstep(0.008, 0.03, abs(p.x)) * smoothstep(0.008, 0.03, abs(p.y));
        float drift = 0.85 + 0.15 * sin(uTime * 0.4 + p.y * 9.0 + p.x * 4.0);
        float a = edge * cross * uStrength * uFade * drift;
        gl_FragColor = vec4(uColor * a, a);
      }
    `,
  }));
  const slices = 9;
  const shaftLength = 3.4;
  const sliceGeometry = resources.track(new PlaneGeometry(WIN.w, WIN.h));
  const sliceMaterials: ShaderMaterial[] = [];
  for (let i = 0; i < slices; i += 1) {
    const u = (i + 0.5) / slices;
    const material = i === 0 ? shaftMaterial : resources.track(shaftMaterial.clone());
    setU(material, 'uStrength', 0.05);
    setU(material, 'uFade', Math.pow(1 - u, 1.4));
    sliceMaterials.push(material);
    const slice = new Mesh(sliceGeometry, material);
    slice.position.set(WIN.x, WIN.y, zf).addScaledVector(shaftDir, u * shaftLength);
    slice.lookAt(slice.position.clone().add(shaftDir));
    slice.scale.setScalar(1 + u * 0.25);
    slice.castShadow = false;
    slice.receiveShadow = false;
    room.add(slice);
  }

  // Dust turning slowly in the shaft.
  const dust = moteField(resources, rng.stream('kitchen-dust'), {
    count: soft ? 140 : 260,
    radius: 1.0,
    color: 0xc6d4ea,
    size: 0.012,
  });
  dust.points.position.set(WIN.x, WIN.y, zf).addScaledVector(shaftDir, shaftLength * 0.45);
  room.add(dust.points);

  /** Where attention can land, in room space. */
  const anchors = {
    cups: new Vector3(0.46, TABLETOP + 0.1, 0.84),
    phone: led.position.clone(),
    // The chair's back, not its seat: the seat is tucked under the table top
    // and a glow there is drawn behind it, which looks like nothing at all.
    chair: new Vector3(0.98, 0.92, 0.75),
    drawing: new Vector3(drawingPos.x, drawingPos.y, drawingPos.z + 0.09),
    window: new Vector3(WIN.x, WIN.y, -HD + 0.18),
  };

  const regardGlow = volumetricGlow(resources, { radius: 0.34, color: 0xffd9a4, intensity: 0, softness: 2.5 });
  regardGlow.mesh.visible = false;
  room.add(regardGlow.mesh);

  // --- merge the statics -------------------------------------------------
  for (const [material, list] of statics) {
    // Every piece is non-indexed with position, normal and uv, so they always
    // agree; a mismatch would make three log an error the gate fails on.
    const merged = mergeGeometries(list, false);
    for (const g of list) {
      g.dispose();
    }
    const mesh = new Mesh(resources.track(merged), material);
    mesh.castShadow = material !== mat.floor && material !== mat.rug;
    mesh.receiveShadow = true;
    room.add(mesh);
  }

  // The clock reads ten to seven when he comes in: the evening, not the night.
  const startSeconds = 18 * 3600 + 50 * 60 + 12;

  return {
    cupB,
    bulbGlow,
    outside,
    ledGlow,
    ledMaterial,
    regardGlow,
    steam,
    anchors,
    update(delta, elapsed) {
      // Real seconds, one tick at a time, because a clock that sweeps is a
      // different clock and this kitchen has the kind that ticks.
      const now = startSeconds + Math.floor(elapsed);
      secondHand.rotation.z = -((now % 60) / 60) * Math.PI * 2;
      minuteHand.rotation.z = -((now % 3600) / 3600) * Math.PI * 2;
      hourHand.rotation.z = -((now % 43200) / 43200) * Math.PI * 2;

      // Barely moving. Enough that the room is not a photograph.
      pendant.rotation.z = Math.sin(elapsed * 0.55) * 0.01;
      pendant.rotation.x = Math.sin(elapsed * 0.41 + 1.3) * 0.007;

      dust.drift(delta * 0.35, elapsed);
      for (const material of sliceMaterials) {
        setU(material, 'uTime', elapsed);
      }
    },
  };
}
