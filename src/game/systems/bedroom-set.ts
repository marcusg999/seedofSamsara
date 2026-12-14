/**
 * The bedroom the out-of-body vignette is set in (`scenes/out-of-body.ts`):
 * a bed against the back wall, a window opposite with the night outside it, a
 * dresser with a clock on it, a wardrobe, a nightstand, his phone, and a door.
 *
 * Built so that one set serves three views of the same room. In `obe.protocol`
 * the player lies in the bed, head on the pillow, looking down the length of
 * their own body under the duvet to the window. In `obe.outside` they stand
 * beside the bed and see that body asleep. In `obe.return` it is morning in the
 * same room. So the sleeper is built here, as part of the set, and a scene
 * chooses whether the head and arm are drawn (from inside the body you do not
 * see your own face).
 *
 * The room's clock is the one piece of story machinery: it reads real minutes
 * and the protocol scene runs it forward through the ninety minutes of sleep the
 * technique begins with (`L-OBE-02`).
 */
import {
  AdditiveBlending,
  Box3,
  type BufferAttribute,
  CanvasTexture,
  CapsuleGeometry,
  CatmullRomCurve3,
  Color,
  CylinderGeometry,
  DirectionalLight,
  DoubleSide,
  Euler,
  Group,
  HemisphereLight,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  MeshStandardMaterial,
  Plane,
  PlaneGeometry,
  PointLight,
  Raycaster,
  ShaderMaterial,
  SphereGeometry,
  SRGBColorSpace,
  TubeGeometry,
  Vector2,
  Vector3,
  type BufferGeometry,
  type Material,
  type Object3D,
} from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { SceneContext } from '../scene';
import type { Rng } from '../rng';
import { isSoftwareGl } from '../renderer';
import { canvas2d, canvasCloth, plaster, speckle, toTexture, woodGrain } from './set-textures';
import { volumetricGlow } from './forms';
import { setU } from './glsl';
import { sculptedHead } from './sculpted-head';

// --- dimensions ------------------------------------------------------------------

// Wide enough for the bed and a nightstand beside it, with room to walk round.
export const ROOM = { W: 5.2, D: 4.4, H: 2.5 } as const;
const HW = ROOM.W / 2;
const HD = ROOM.D / 2;
/** The top of the mattress. */
export const MATTRESS = 0.56;
/** Where the bed's head and foot are along z. The head is against the back wall. */
const BED_HEAD = HD - 0.06;
const BED_FOOT = BED_HEAD - 2.08;
// A very wide bed, twice the area of a double (the owner's direction): the
// two of them lie together in the middle of it.
const BED_HALF = 1.48;
/** The window, in the far wall (-z). */
const WIN = { x: 0.35, y: 1.42, w: 1.15, h: 1.25 } as const;

/** The eye of someone lying on their back with their head on the pillow. */
/** His side of the bed (left, looking down it from the pillows) and hers. */
export const HIS_X = -0.37;
export const HER_X = 0.37;
/** His eye, lying on his back with his head on the pillow. */
export const PILLOW_EYE = new Vector3(HIS_X, MATTRESS + 0.36, BED_HEAD - 0.34);
/** The middle of the bed, for views that look down at both of them. */
export const BED_CENTRE = new Vector3(0, MATTRESS + 0.1, (BED_HEAD + BED_FOOT) / 2 + 0.25);

function rounded(w: number, h: number, d: number, radius = 0.012): BufferGeometry {
  return new RoundedBoxGeometry(w, h, d, 2, Math.min(radius, w / 2, h / 2, d / 2));
}

function placed(geometry: BufferGeometry, x: number, y: number, z: number, ry = 0, rx = 0, rz = 0): BufferGeometry {
  const m = new Matrix4().makeRotationFromEuler(new Euler(rx, ry, rz, 'YXZ'));
  m.setPosition(x, y, z);
  geometry.applyMatrix4(m);
  return geometry;
}

// --- textures --------------------------------------------------------------------

/** Night over the rooftops: deep blue, a scatter of stars, a few windows still lit. */
export function nightSky(rng: Rng): HTMLCanvasElement {
  const { ctx, el } = canvas2d(512, 512);
  const sky = ctx.createLinearGradient(0, 0, 0, 512);
  sky.addColorStop(0, '#060a1c');
  sky.addColorStop(0.62, '#13203f');
  sky.addColorStop(1, '#2a3554');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 160; i += 1) {
    const a = rng.range(0.25, 0.95);
    ctx.fillStyle = `rgba(230, 236, 255, ${String(a)})`;
    const s = rng.range(0.6, 1.8);
    ctx.fillRect(rng.range(0, 512), rng.range(0, 300), s, s);
  }
  // The moon, low and to the left.
  const moon = ctx.createRadialGradient(150, 170, 4, 150, 170, 70);
  // A soft limb and a wide glow: a hard-edged core, magnified by the window,
  // read to a blind critic as a white square.
  moon.addColorStop(0, 'rgba(250, 248, 236, 1)');
  moon.addColorStop(0.22, 'rgba(236, 238, 246, 0.9)');
  moon.addColorStop(0.4, 'rgba(160, 182, 230, 0.3)');
  moon.addColorStop(1, 'rgba(60, 80, 140, 0)');
  ctx.fillStyle = moon;
  ctx.beginPath();
  ctx.arc(150, 170, 70, 0, Math.PI * 2);
  ctx.fill();
  // Rooftops and a few lit windows.
  ctx.fillStyle = '#05060c';
  let x = 0;
  while (x < 512) {
    const w = rng.range(40, 110);
    const h = rng.range(70, 170);
    ctx.fillRect(x, 512 - h, w + 1, h);
    if (rng.next() < 0.5) {
      // A chimney.
      ctx.fillRect(x + w * 0.3, 512 - h - 14, 10, 14);
    }
    for (let k = 0; k < 4; k += 1) {
      if (rng.next() < 0.3) {
        ctx.fillStyle = rng.next() < 0.5 ? '#e8b866' : '#c9d6ea';
        ctx.fillRect(x + rng.range(6, w - 16), 512 - h + rng.range(12, h - 20), 9, 12);
        ctx.fillStyle = '#05060c';
      }
    }
    x += w;
  }
  return el;
}

/** First light over the same rooftops: pale, warm at the horizon, no moon, no stars. */
function dawnSky(rng: Rng): HTMLCanvasElement {
  const { ctx, el } = canvas2d(512, 512);
  const sky = ctx.createLinearGradient(0, 0, 0, 512);
  sky.addColorStop(0, '#8fa6c8');
  sky.addColorStop(0.55, '#e6c4a8');
  sky.addColorStop(0.8, '#f6d2a0');
  sky.addColorStop(1, '#f9e2c0');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, 512, 512);
  ctx.fillStyle = '#2a2430';
  let x = 0;
  while (x < 512) {
    const w = rng.range(40, 110);
    const h = rng.range(70, 170);
    ctx.fillRect(x, 512 - h, w + 1, h);
    x += w;
  }
  return el;
}

/** The duvet's cover: a soft woven check, painted near white so colour comes from the material. */
function duvetCover(rng: Rng): HTMLCanvasElement {
  // A soft cotton weave and a few wide quilting seams, painted near white: the
  // fine grid it had read as graph paper to a blind critic.
  const { ctx, el } = canvas2d(256);
  ctx.fillStyle = '#f2f2f2';
  ctx.fillRect(0, 0, 256, 256);
  speckle(ctx, rng, 256, 256, 2200, 0.045);
  ctx.strokeStyle = 'rgba(120, 130, 150, 0.12)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, 128);
  ctx.lineTo(256, 128);
  ctx.stroke();
  return el;
}

/** A clock face: red seven-segment digits on black. Redrawn when the minute changes. */
function drawClock(ctx: CanvasRenderingContext2D, minutes: number): void {
  const h = Math.floor(minutes / 60) % 24;
  const m = Math.floor(minutes) % 60;
  ctx.fillStyle = '#070303';
  ctx.fillRect(0, 0, 256, 96);
  ctx.font = 'bold 70px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  // The unlit segments, faintly, which is what makes it read as an LED clock.
  ctx.fillStyle = 'rgba(255, 40, 30, 0.1)';
  ctx.fillText('88:88', 128, 50);
  ctx.fillStyle = '#ff3b2a';
  ctx.fillText(`${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`, 128, 50);
}

// --- the sleeper ------------------------------------------------------------------

/**
 * The height of a body on its back under a duvet, from the top of the head
 * (u = 0) to the feet (u = 1): shoulders, chest, a dip at the waist, hips,
 * knees a little raised, the shins, the feet pointing up.
 */
function bodyHeight(u: number): number {
  const keys: readonly (readonly [number, number])[] = [
    [0.1, 0.04], [0.16, 0.13], [0.24, 0.15], [0.36, 0.12], [0.48, 0.15], [0.6, 0.12],
    [0.72, 0.17], [0.86, 0.1], [0.94, 0.12], [1.0, 0.05],
  ];
  let previous = keys[0] ?? [0, 0];
  if (u <= previous[0]) {
    return 0;
  }
  for (const key of keys) {
    if (u <= key[0]) {
      const f = (u - previous[0]) / Math.max(1e-6, key[0] - previous[0]);
      return previous[1] + (key[1] - previous[1]) * f * f * (3 - 2 * f);
    }
    previous = key;
  }
  return 0;
}

function bodyWidth(u: number): number {
  if (u < 0.16) {
    return 0.3;
  }
  if (u < 0.3) {
    return 0.52;
  }
  if (u < 0.42) {
    return 0.44;
  }
  if (u < 0.56) {
    return 0.48;
  }
  return 0.4 - (u - 0.56) * 0.12;
}

/** Her, on her side facing away from him: shoulder and hip high, knees drawn up. */
function sideHeight(u: number): number {
  const keys: readonly (readonly [number, number])[] = [
    [0.12, 0.04], [0.18, 0.2], [0.26, 0.21], [0.38, 0.14], [0.5, 0.23], [0.62, 0.17],
    [0.74, 0.15], [0.88, 0.11], [0.96, 0.09], [1.0, 0.05],
  ];
  let previous = keys[0] ?? [0, 0];
  if (u <= previous[0]) {
    return 0;
  }
  for (const key of keys) {
    if (u <= key[0]) {
      const f = (u - previous[0]) / Math.max(1e-6, key[0] - previous[0]);
      return previous[1] + (key[1] - previous[1]) * f * f * (3 - 2 * f);
    }
    previous = key;
  }
  return 0;
}

/** The body's length along the bed, head to heel. */
const BODY_TOP = BED_HEAD - 0.12;
const BODY_LENGTH = 1.78;
/** Where the duvet is turned down, across the chest. */
const TURN_DOWN = BODY_TOP - 0.42;

/** The duvet, draped over the bed and the body in it. */
/**
 * The top of the duvet at (x, z): flat over the mattress, risen over the two of
 * them in soft swells rather than hard humps, and hanging down over the edges.
 * Shared by the duvet and by its turned-down hem, so the hem lies on the shapes.
 */
function duvetHeight(x: number, z: number, bodies = true): number {
  const u = (BODY_TOP - z) / BODY_LENGTH;
  // Two of them under the one duvet: him on his back on the left, her on her
  // side on the right, a little shorter, her knees drawn toward the edge.
  const hisAcross = (x - HIS_X) / Math.max(0.05, bodyWidth(u) / 2);
  // Toward the foot the one ridge parts into two feet: kept as one, the toes
  // made a single tent peak and the body read as a heightmap.
  const feet = Math.min(1, Math.max(0, (u - 0.8) / 0.1));
  const twoFeet = 0.8 * (Math.exp(-Math.pow((x - HIS_X - 0.1) / 0.11, 2)) + Math.exp(-Math.pow((x - HIS_X + 0.1) / 0.11, 2)));
  const his = bodyHeight(u) * (Math.exp(-hisAcross * hisAcross * 0.9) * (1 - feet) + twoFeet * feet);
  const uHer = (BODY_TOP - 0.06 - z) / (BODY_LENGTH * 0.92);
  const herX = HER_X + Math.max(0, uHer - 0.5) * 0.18;
  const herAcross = (x - herX) / 0.21;
  const hers = sideHeight(uHer) * Math.exp(-herAcross * herAcross * 0.8);
  // Blended rather than max'd, so where they lie close the duvet bridges them.
  // Without them (the spread round the generated pair) the cloth still lies
  // in loose folds, not as a board.
  const lift = bodies ? Math.max(his, hers) * 0.85 + (his + hers) * 0.15 : spreadLift(x, z);
  let y = MATTRESS + 0.06 + lift;
  // Over the edges of the mattress the duvet hangs down.
  const overSide = Math.abs(x) - BED_HALF;
  if (overSide > 0) {
    y -= Math.min(0.42, overSide * 2.6);
  }
  const overFoot = BED_FOOT - z;
  if (overFoot > 0) {
    y -= Math.min(0.42, overFoot * 2.6);
  }
  // A slow ripple in the fabric so it is not a moulding.
  return y + Math.sin(x * 7 + z * 2.4) * 0.003 + Math.sin(z * 9 - x * 2) * 0.002;
}

/**
 * The cloth round the generated pair: one blanket with theirs, not a sheet
 * beside it. It rises in soft folds to meet the edges of their duvet, so those
 * edges sink into it, and lies in loose folds out to the sides of the bed.
 * Flat, it read as bare mattress with a narrow blanket laid down the middle.
 */
function spreadLift(x: number, z: number): number {
  const across = Math.abs(x);
  // Up toward their edges (about 0.8 out from the middle), down again under
  // them so it never comes up through the hollow between the two of them.
  const toThem = smooth(1.5, 0.78, across) * smooth(0.35, 0.62, across);
  const nearFoot = smooth(BED_FOOT + 0.5, BED_FOOT + 0.05, z);
  const rise = 0.15 * toThem * (1 - nearFoot * 0.5);
  // Folds running out from them to the edges, deeper near them.
  const folds = (Math.sin(z * 7.3 + across * 2.1) * 0.6 + Math.sin(z * 3.1 - across * 4.3) * 0.4) * (0.008 + 0.022 * toThem);
  return 0.015 + rise + folds;
}

function smooth(edge0: number, edge1: number, value: number): number {
  const t = Math.min(1, Math.max(0, (value - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/** The duvet, draped over the bed and the two bodies in it. */
function duvetGeometry(bodies = true): BufferGeometry {
  const width = BED_HALF * 2 + 0.34;
  const length = TURN_DOWN - (BED_FOOT - 0.18);
  const geometry = new PlaneGeometry(width, length, 64, 90);
  geometry.rotateX(-Math.PI / 2);
  const zMid = (TURN_DOWN + BED_FOOT - 0.18) / 2;
  geometry.translate(0, 0, zMid);
  const positions = geometry.getAttribute('position') as BufferAttribute;
  for (let i = 0; i < positions.count; i += 1) {
    positions.setY(i, duvetHeight(positions.getX(i), positions.getZ(i), bodies));
  }
  geometry.computeVertexNormals();
  return geometry;
}

/** The turned-down hem across their chests, lying on the shapes under it. */
function hemGeometry(bodies = true): BufferGeometry {
  const points: Vector3[] = [];
  const half = BED_HALF + 0.17;
  for (let k = 0; k <= 40; k += 1) {
    const x = -half + (k / 40) * half * 2;
    points.push(new Vector3(x, duvetHeight(x, TURN_DOWN, bodies) + 0.025, TURN_DOWN + 0.02));
  }
  return new TubeGeometry(new CatmullRomCurve3(points), 80, 0.045, 10, false);
}

export interface BedroomSet {
  readonly group: Group;
  /** Show his head and pillow (seen from outside his body), or not (seen from inside it). */
  showHim(visible: boolean): void;
  /** Show her, asleep on her side of the bed, or not (she is up). */
  showHer(visible: boolean): void;
  /** Breathing: 0..1 at the top of a breath. */
  breathe(amount: number): void;
  /** The clock, in minutes after midnight (may exceed 24h; wraps). */
  setClock(minutes: number): void;
  /** 0 is deep night, 1 is first daylight at the window. */
  setDawn(amount: number): void;
  /**
   * Put the generated sleepers (a sculpted mesh of the two of them under the
   * duvet, `systems/models.ts`) in the bed in place of the procedural ones.
   * Used only for views from outside his body.
   */
  useGeneratedSleepers(model: Object3D): void;
  /**
   * Cut the generated bed away round his head, for the views from inside his
   * body: the eye would otherwise be inside his own face. Her side is kept.
   */
  clipHisHead(on: boolean): void;
  /** The ceiling light: hidden for views from up against the ceiling. */
  showFitting(visible: boolean): void;
  /** The phone on the nightstand: 0 dark, 1 lit with a message. */
  setPhone(amount: number): void;
  /** The cord, from the sleeper to `toward`, or hidden when undefined. */
  setCord(toward: Vector3 | undefined, strength: number): void;
  readonly anchors: {
    readonly chest: Vector3;
    readonly head: Vector3;
    readonly herHead: Vector3;
    readonly clock: Vector3;
    readonly phone: Vector3;
    readonly window: Vector3;
    /** His eye, lying with his head on the pillow: in the generated man's head once there is one. */
    readonly eye: Vector3;
  };
  update(delta: number, elapsed: number): void;
}

export function buildBedroom(context: SceneContext): BedroomSet {
  const { resources, rng, renderer } = context;
  const texRng = rng.stream('bedroom-textures');
  const soft = isSoftwareGl(renderer);
  const shadowSize = soft ? 512 : 1024;
  const group = new Group();

  const mat = {
    wall: resources.track(new MeshStandardMaterial({
      map: resources.track(toTexture(plaster(texRng, '#7b8193'), new Vector2(3, 2))),
      roughness: 0.95,
    })),
    ceiling: resources.track(new MeshStandardMaterial({ color: 0xc9c6c0, roughness: 0.98 })),
    floor: resources.track(new MeshStandardMaterial({
      map: resources.track(toTexture(woodGrain(texRng, '#6e553e'), new Vector2(4, 5))),
      roughness: 0.6,
    })),
    trim: resources.track(new MeshStandardMaterial({ color: 0xdedad2, roughness: 0.55 })),
    wood: resources.track(new MeshStandardMaterial({
      map: resources.track(toTexture(woodGrain(texRng, '#5a4231'), new Vector2(1, 1))),
      roughness: 0.62,
    })),
    paint: resources.track(new MeshStandardMaterial({ color: 0xb9b4a6, roughness: 0.5 })),
    sheet: resources.track(new MeshStandardMaterial({ color: 0xe8e4dc, roughness: 0.85 })),
    // The pillows on their own material, so they merge into their own mesh and
    // can step aside for the generated sleepers, which bring their own.
    // Pale grey-blue rather than white: from the ceiling, under the moon, white
    // pillows bloomed into two lamps either side of them.
    pillow: resources.track(new MeshStandardMaterial({ color: 0x9aa2b4, roughness: 0.9 })),
    duvet: resources.track(new MeshStandardMaterial({
      color: 0x8c9bb8,
      roughness: 0.88,
      side: DoubleSide,
      map: resources.track(toTexture(duvetCover(texRng), new Vector2(2, 2))),
    })),
    rug: resources.track(new MeshStandardMaterial({
      map: resources.track(toTexture(canvasCloth(texRng), new Vector2(2, 2))),
      color: 0x8a5a48,
      roughness: 0.98,
    })),
    cloth: resources.track(new MeshStandardMaterial({ color: 0x55606e, roughness: 0.92 })),
    // His skin: dark brown. Hers, lighter, is its own material.
    skin: resources.track(new MeshStandardMaterial({ color: 0x6a4430, roughness: 0.62 })),
    herSkin: resources.track(new MeshStandardMaterial({ color: 0xd8b49c, roughness: 0.68 })),
    hair: resources.track(new MeshStandardMaterial({ color: 0x141010, roughness: 0.8 })),
    herHair: resources.track(new MeshStandardMaterial({ color: 0x6b3a22, roughness: 0.6 })),
    nightdress: resources.track(new MeshStandardMaterial({ color: 0xb9a4b4, roughness: 0.8 })),
    crease: resources.track(new MeshStandardMaterial({ color: 0x7a5442, roughness: 0.8 })),
    plastic: resources.track(new MeshStandardMaterial({ color: 0x1c1b1f, roughness: 0.45 })),
    // With no highlight at all: glossy, the light by his pillow reflected in
    // it and sat in the middle of the morning window as a disc a blind critic
    // took for the moon.
    glass: resources.track(new MeshLambertMaterial({ color: 0x9fb4c8, transparent: true, opacity: 0.2 })),
    frame: resources.track(new MeshStandardMaterial({ color: 0x2b2622, roughness: 0.5 })),
  };

  const statics = new Map<Material, BufferGeometry[]>();
  const sleeperStatics: Mesh[] = [];
  const add = (material: Material, geometry: BufferGeometry): void => {
    const list = statics.get(material) ?? [];
    list.push(geometry.index ? geometry.toNonIndexed() : geometry);
    statics.set(material, list);
  };

  // --- shell -----------------------------------------------------------------------
  add(mat.floor, placed(new PlaneGeometry(ROOM.W, ROOM.D), 0, 0, 0, 0, -Math.PI / 2));
  add(mat.ceiling, placed(new PlaneGeometry(ROOM.W, ROOM.D), 0, ROOM.H, 0, 0, Math.PI / 2));
  add(mat.wall, placed(new PlaneGeometry(ROOM.D, ROOM.H), -HW, ROOM.H / 2, 0, Math.PI / 2));
  add(mat.wall, placed(new PlaneGeometry(ROOM.D, ROOM.H), HW, ROOM.H / 2, 0, -Math.PI / 2));
  add(mat.wall, placed(new PlaneGeometry(ROOM.W, ROOM.H), 0, ROOM.H / 2, HD, Math.PI));
  // The far wall, with a hole for the window so the moonlight comes in only through the glass.
  const wx0 = WIN.x - WIN.w / 2;
  const wx1 = WIN.x + WIN.w / 2;
  const wy0 = WIN.y - WIN.h / 2;
  const wy1 = WIN.y + WIN.h / 2;
  const t = 0.12;
  const zb = -HD - t / 2;
  add(mat.wall, placed(rounded(wx0 + HW, ROOM.H, t, 0.001), (-HW + wx0) / 2, ROOM.H / 2, zb));
  add(mat.wall, placed(rounded(HW - wx1, ROOM.H, t, 0.001), (wx1 + HW) / 2, ROOM.H / 2, zb));
  add(mat.wall, placed(rounded(WIN.w, wy0, t, 0.001), WIN.x, wy0 / 2, zb));
  add(mat.wall, placed(rounded(WIN.w, ROOM.H - wy1, t, 0.001), WIN.x, (wy1 + ROOM.H) / 2, zb));
  // Skirting all round.
  for (const [x, z, len, ry] of [
    [-HW + 0.012, 0, ROOM.D, Math.PI / 2],
    [HW - 0.012, 0, ROOM.D, Math.PI / 2],
    [0, HD - 0.012, ROOM.W, 0],
    [0, -HD + 0.012, ROOM.W, 0],
  ] as const) {
    add(mat.trim, placed(rounded(len, 0.09, 0.02), x, 0.045, z, ry));
  }

  // --- the window --------------------------------------------------------------------
  const zf = -HD - 0.02;
  add(mat.trim, placed(rounded(WIN.w + 0.12, 0.07, 0.14), WIN.x, wy1 + 0.025, zf));
  add(mat.trim, placed(rounded(WIN.w + 0.12, 0.07, 0.14), WIN.x, wy0 - 0.025, zf));
  add(mat.trim, placed(rounded(0.07, WIN.h + 0.12, 0.14), wx0 - 0.025, WIN.y, zf));
  add(mat.trim, placed(rounded(0.07, WIN.h + 0.12, 0.14), wx1 + 0.025, WIN.y, zf));
  // The middle bar dark, like the frame's edge from inside: painted white,
  // the moon grazed its side and it glowed like a strip light in every view.
  add(mat.frame, placed(rounded(0.04, WIN.h, 0.06), WIN.x, WIN.y, zf));
  add(mat.trim, placed(rounded(WIN.w + 0.3, 0.04, 0.2), WIN.x, wy0 - 0.07, -HD + 0.06));
  const glass = new Mesh(resources.track(new PlaneGeometry(WIN.w, WIN.h)), mat.glass);
  glass.position.set(WIN.x, WIN.y, zf);
  group.add(glass);
  const skyMaterial = resources.track(new MeshBasicMaterial({ map: resources.track(toTexture(nightSky(texRng))) }));
  const sky = new Mesh(resources.track(new PlaneGeometry(3.6, 2.7)), skyMaterial);
  sky.position.set(WIN.x, WIN.y - 0.1, -HD - 1.3);
  group.add(sky);
  // The morning's sky, in front of the night's, faded in by `setDawn`: tinting
  // the night sky left the moon and stars in a window meant to be dawn.
  const dawnMaterial = resources.track(new MeshBasicMaterial({
    map: resources.track(toTexture(dawnSky(texRng))),
    // Below white, so the morning grade leaves a sky and rooftops in the
    // window rather than a lightbox.
    color: 0xc4a88e,
    transparent: true,
    opacity: 0,
  }));
  const dawnPlane = new Mesh(resources.track(new PlaneGeometry(3.6, 2.7)), dawnMaterial);
  dawnPlane.position.set(WIN.x, WIN.y - 0.1, -HD - 1.29);
  group.add(dawnPlane);
  // Curtains, half drawn, either side.
  for (const side of [-1, 1] as const) {
    const curtain = new PlaneGeometry(0.46, 1.9, 12, 1);
    const p = curtain.getAttribute('position') as BufferAttribute;
    for (let i = 0; i < p.count; i += 1) {
      p.setZ(i, Math.sin(p.getX(i) * 26) * 0.03);
    }
    curtain.computeVertexNormals();
    add(mat.cloth, placed(curtain, WIN.x + side * (WIN.w / 2 + 0.12), WIN.y - 0.22, -HD + 0.08));
  }
  add(mat.frame, placed(new CylinderGeometry(0.012, 0.012, WIN.w + 1.2, 8), WIN.x, WIN.y + WIN.h / 2 + 0.12, -HD + 0.09, 0, 0, Math.PI / 2));

  // --- the bed -------------------------------------------------------------------------
  const bedMid = (BED_HEAD + BED_FOOT) / 2;
  const bedLen = BED_HEAD - BED_FOOT;
  add(mat.wood, placed(rounded(BED_HALF * 2 + 0.08, 0.3, bedLen + 0.04, 0.02), 0, 0.17, bedMid));
  add(mat.wood, placed(rounded(BED_HALF * 2 + 0.12, 1.0, 0.07, 0.025), 0, 0.5, BED_HEAD + 0.02));
  // Standing above the mattress, so the end of the bed shows from the pillow:
  // below it, the duvet ran off into the room with no edge to the bed.
  add(mat.wood, placed(rounded(BED_HALF * 2 + 0.12, 0.78, 0.06, 0.02), 0, 0.39, BED_FOOT - 0.02));
  for (const [x, z] of [[-BED_HALF, BED_FOOT], [BED_HALF, BED_FOOT], [-BED_HALF, BED_HEAD], [BED_HALF, BED_HEAD]] as const) {
    add(mat.wood, placed(new CylinderGeometry(0.035, 0.03, 0.12, 10), x, 0.06, z));
  }
  add(mat.sheet, placed(rounded(BED_HALF * 2, 0.24, bedLen - 0.04, 0.06), 0, MATTRESS - 0.12, bedMid));
  // Their two pillows in the middle, and the spare ones out toward the edges
  // of a bed this wide.
  // His own is a mesh of its own: from his eye, lying on it, it was a strip
  // clipped by the bottom of the frame, so it goes when he does.
  let hisPillow: Mesh | undefined;
  let generated = false;
  for (const px of [-1.08, -0.34, 0.34, 1.08]) {
    const pillow = new SphereGeometry(1, 20, 12);
    pillow.scale(0.34, 0.11, 0.22);
    placed(pillow, px, MATTRESS + 0.09, BED_HEAD - 0.24);
    if (px === -0.34) {
      hisPillow = new Mesh(resources.track(pillow), mat.pillow);
      hisPillow.receiveShadow = true;
      group.add(hisPillow);
    } else {
      add(mat.pillow, pillow);
    }
  }
  const duvet = new Mesh(resources.track(duvetGeometry()), mat.duvet);
  // Neither casts nor receives: lit by the moon at a grazing angle, the shadow
  // map stepped across the soft swells in hard contour bands, like a relief
  // map. Rendered with the moon's shadow off, the same view was smooth.
  duvet.castShadow = false;
  duvet.receiveShadow = false;
  group.add(duvet);
  // The turned-down top edge, in the duvet's own fabric: in the sheet's white
  // it caught the moon and bloomed into a tube of light across their chests.
  add(mat.duvet, hemGeometry());

  // His head, shoulders and arm — drawn only from outside his body (from inside
  // it you do not see your own face) — and hers, always.
  const him = new Group();
  const headCentre = new Vector3(HIS_X + 0.02, MATTRESS + 0.24, BED_HEAD - 0.3);
  // Sculpted, on his back: face up, crown toward the headboard.
  const hisHead = sculptedHead(resources, { size: 0.112, skin: mat.skin, hair: mat.hair });
  hisHead.rotation.set(Math.PI / 2, Math.PI, 0);
  hisHead.position.copy(headCentre);
  him.add(hisHead);
  const shoulders = new Mesh(resources.track(new SphereGeometry(1, 20, 12)), mat.cloth);
  shoulders.scale.set(0.24, 0.1, 0.12);
  shoulders.position.set(HIS_X, MATTRESS + 0.1, TURN_DOWN + 0.13);
  him.add(shoulders);
  // One arm out of the duvet, lying relaxed along his side and across his
  // stomach, the hand open: limbs built between joints, resting on the cover.
  const limb = (from: Vector3, to: Vector3, radius: number, material: Material): void => {
    const length = from.distanceTo(to);
    const mesh = new Mesh(resources.track(new CapsuleGeometry(radius, Math.max(0.01, length - radius * 2), 4, 12)), material);
    mesh.position.lerpVectors(from, to, 0.5);
    mesh.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), to.clone().sub(from).normalize());
    him.add(mesh);
  };
  const onCover = (x: number, z: number, lift: number): Vector3 => new Vector3(x, duvetHeight(x, z) + lift, z);
  const shoulderJoint = onCover(HIS_X - 0.21, TURN_DOWN + 0.02, 0.03);
  const elbow = onCover(HIS_X - 0.27, TURN_DOWN - 0.27, 0.035);
  const wrist = onCover(HIS_X - 0.08, TURN_DOWN - 0.46, 0.03);
  limb(shoulderJoint, elbow, 0.042, mat.cloth);
  limb(elbow, wrist, 0.033, mat.skin);
  const hand = new Mesh(resources.track(new RoundedBoxGeometry(0.075, 0.024, 0.1, 2, 0.011)), mat.skin);
  hand.position.copy(onCover(HIS_X + 0.0, TURN_DOWN - 0.52, 0.025));
  hand.rotation.y = -0.9;
  him.add(hand);

  // Her: on her side, facing away from him toward the window side, so from
  // above she is a cheek, an ear and a profile, and her hair spread across the
  // pillow toward him.
  const her = new Group();
  const herHead = new Vector3(HER_X + 0.06, MATTRESS + 0.22, BED_HEAD - 0.32);
  const herSculpt = sculptedHead(resources, { size: 0.106, skin: mat.herSkin, hair: mat.herHair, longHair: true });
  // Face toward +x, crown toward the headboard (+z), left ear up.
  herSculpt.quaternion.setFromRotationMatrix(new Matrix4().makeBasis(
    new Vector3(0, 1, 0),
    new Vector3(0, 0, 1),
    new Vector3(1, 0, 0),
  ));
  herSculpt.position.copy(herHead);
  her.add(herSculpt);
  const swathe = new Mesh(resources.track(new SphereGeometry(1, 24, 12)), mat.herHair);
  swathe.scale.set(0.15, 0.02, 0.1);
  swathe.rotation.y = 0.2;
  swathe.position.set(herHead.x - 0.16, herHead.y - 0.07, herHead.z + 0.05);
  her.add(swathe);
  const herShoulder = new Mesh(resources.track(new SphereGeometry(1, 20, 12)), mat.herSkin);
  herShoulder.scale.set(0.1, 0.13, 0.11);
  herShoulder.position.set(HER_X + 0.02, MATTRESS + 0.2, TURN_DOWN + 0.1);
  her.add(herShoulder);
  const strap = new Mesh(resources.track(new SphereGeometry(1, 20, 12)), mat.nightdress);
  strap.scale.set(0.11, 0.135, 0.07);
  strap.position.set(HER_X + 0.02, MATTRESS + 0.195, TURN_DOWN + 0.04);
  her.add(strap);

  for (const one of [him, her]) {
    one.traverse((o) => {
      o.castShadow = true;
      o.receiveShadow = true;
    });
    group.add(one);
  }

  // --- furniture -------------------------------------------------------------------------
  // The nightstand, with a glass of water and the phone.
  const nsX = BED_HALF + 0.36;
  const nsZ = BED_HEAD - 0.26;
  add(mat.wood, placed(rounded(0.46, 0.5, 0.4, 0.015), nsX, 0.25, nsZ));
  add(mat.paint, placed(rounded(0.4, 0.015, 0.02, 0.004), nsX, 0.36, nsZ - 0.2));
  add(mat.glass, placed(new CylinderGeometry(0.035, 0.03, 0.11, 14, 1, true), nsX + 0.12, 0.555, nsZ + 0.04));
  // His phone, on the duvet by his left hand where he fell asleep with it:
  // in sight from the pillow, which the morning needs.
  const phonePos = new Vector3(HIS_X - 0.36, duvetHeight(HIS_X - 0.36, TURN_DOWN - 0.5) + 0.012, TURN_DOWN - 0.5);
  // One group, so it can be laid on whatever duvet is there: the generated
  // bed's surface is not the procedural one's.
  const phone = new Group();
  phone.position.copy(phonePos);
  group.add(phone);
  const phoneBody = new Mesh(resources.track(placed(rounded(0.075, 0.009, 0.15, 0.008), 0, -0.005, 0, 0.3)), mat.plastic);
  phone.add(phoneBody);
  const phoneScreenMaterial = resources.track(new MeshBasicMaterial({ color: 0x000000 }));
  const phoneScreen = new Mesh(resources.track(new PlaneGeometry(0.064, 0.135)), phoneScreenMaterial);
  phoneScreen.rotation.set(-Math.PI / 2, 0, 0.3);
  phoneScreen.position.set(0, 0.0051, 0);
  phone.add(phoneScreen);
  const phoneGlow = volumetricGlow(resources, { radius: 0.22, color: 0xbcd8ff, intensity: 0, softness: 2.4 });
  phoneGlow.mesh.position.set(0, 0.06, 0);
  phone.add(phoneGlow.mesh);

  // The dresser on the far wall, left of the window, with the clock and a photo.
  const drX = -1.12;
  const drZ = -HD + 0.24;
  add(mat.wood, placed(rounded(1.0, 0.86, 0.46, 0.015), drX, 0.43, drZ));
  for (let k = 0; k < 3; k += 1) {
    add(mat.paint, placed(rounded(0.92, 0.24, 0.02, 0.006), drX, 0.16 + k * 0.27, drZ + 0.235));
    add(mat.frame, placed(new SphereGeometry(0.016, 8, 6), drX, 0.16 + k * 0.27, drZ + 0.25));
  }
  const clockPos = new Vector3(drX + 0.22, 0.93, drZ + 0.08);
  add(mat.plastic, placed(rounded(0.2, 0.08, 0.08, 0.012), clockPos.x, clockPos.y, clockPos.z, 0.08));
  const clockCanvas = canvas2d(256, 96);
  drawClock(clockCanvas.ctx, 0);
  const clockTexture = resources.track(new CanvasTexture(clockCanvas.el));
  clockTexture.colorSpace = SRGBColorSpace;
  const clockFace = new Mesh(resources.track(new PlaneGeometry(0.17, 0.064)), resources.track(new MeshBasicMaterial({ map: clockTexture })));
  clockFace.position.set(clockPos.x + 0.003, clockPos.y, clockPos.z + 0.041);
  clockFace.rotation.y = 0.08;
  group.add(clockFace);
  const clockGlow = volumetricGlow(resources, { radius: 0.16, color: 0xff4a32, intensity: 0.35, softness: 2.4 });
  clockGlow.mesh.position.set(clockPos.x, clockPos.y, clockPos.z + 0.08);
  group.add(clockGlow.mesh);
  // A framed photograph and a small lamp, off.
  add(mat.frame, placed(rounded(0.16, 0.2, 0.015, 0.004), drX - 0.24, 0.97, drZ - 0.05, 0.15, -0.12));
  add(mat.paint, placed(new CylinderGeometry(0.06, 0.08, 0.04, 14), drX - 0.02, 0.88, drZ - 0.06));
  add(mat.paint, placed(new CylinderGeometry(0.012, 0.012, 0.26, 8), drX - 0.02, 1.01, drZ - 0.06));
  add(mat.sheet, placed(new CylinderGeometry(0.07, 0.12, 0.16, 18, 1, true), drX - 0.02, 1.18, drZ - 0.06));

  // A wardrobe on the left wall.
  add(mat.wood, placed(rounded(0.62, 2.0, 1.1, 0.02), -HW + 0.32, 1.0, -0.6));
  add(mat.frame, placed(rounded(0.01, 1.8, 0.006, 0.002), -HW + 0.633, 1.02, -0.6));
  for (const dz of [-0.06, 0.06]) {
    add(mat.paint, placed(new CylinderGeometry(0.008, 0.008, 0.16, 8), -HW + 0.645, 1.05, -0.6 + dz));
  }

  // The door, on the right. (A chair stood before it with yesterday's clothes
  // on its back; at this size and in this light every blind critic read it
  // as a broken carton, so it went.)
  const doorZ = -1.25;
  add(mat.wood, placed(rounded(0.04, 2.02, 0.82, 0.008), HW - 0.022, 1.01, doorZ));
  for (const [y, h, zz, w] of [[2.07, 0.07, doorZ, 0.98], [1.03, 2.06, doorZ - 0.45, 0.07], [1.03, 2.06, doorZ + 0.45, 0.07]] as const) {
    add(mat.trim, placed(rounded(0.05, h, w, 0.008), HW - 0.025, y, zz));
  }
  add(mat.paint, placed(new SphereGeometry(0.028, 12, 8), HW - 0.07, 1.0, doorZ - 0.3));

  // A rug at the foot of the bed, and a ceiling light, off.
  add(mat.rug, placed(new PlaneGeometry(1.8, 1.1), 0, 0.004, BED_FOOT - 0.75, 0, -Math.PI / 2));
  // The ceiling light, off. Its own mesh, casting no shadow: merged with the
  // statics it threw a black dome onto the wall above the bed.
  const fitting = new Mesh(resources.track(new SphereGeometry(0.2, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2)), mat.sheet);
  fitting.rotation.x = Math.PI;
  fitting.position.set(0, ROOM.H - 0.02, 0.2);
  group.add(fitting);

  // --- merge the statics ---------------------------------------------------------
  for (const [material, list] of statics) {
    const merged = mergeGeometries(list, false);
    for (const g of list) {
      g.dispose();
    }
    const mesh = new Mesh(resources.track(merged), material);
    mesh.castShadow = material !== mat.floor && material !== mat.rug && material !== mat.ceiling;
    mesh.receiveShadow = true;
    group.add(mesh);
    if (material === mat.duvet || material === mat.sheet || material === mat.pillow) {
      // The duvet's hem, the mattress and the spare pillows: the generated
      // bed brings its own.
      sleeperStatics.push(mesh);
    }
  }

  // --- light ------------------------------------------------------------------------
  // The moon through the window, the only strong light: it lies across the bed.
  const moon = new DirectionalLight(0xa8c2ff, 6.5);
  moon.position.set(WIN.x - 0.6, 5.2, -9);
  moon.target.position.set(0, 0.5, 0.6);
  moon.castShadow = true;
  moon.shadow.mapSize.set(shadowSize, shadowSize);
  moon.shadow.camera.left = -3;
  moon.shadow.camera.right = 3;
  moon.shadow.camera.top = 3;
  moon.shadow.camera.bottom = -3;
  moon.shadow.camera.near = 1;
  moon.shadow.camera.far = 20;
  moon.shadow.bias = -0.0005;
  // Without it the skirting's top showed shadow acne as a dashed line.
  moon.shadow.normalBias = 0.02;
  moon.shadow.normalBias = 0.03;
  moon.shadow.radius = 2;
  group.add(moon, moon.target);
  // The city's glow and the hall light under the door: enough to see the room by.
  const night = new HemisphereLight(0x6a7aa4, 0x3a3028, 0.95);
  const nightSky0 = new Color(0x6a7aa4);
  const dawnSky0 = new Color(0xc8b8b0);
  const nightGround0 = new Color(0x3a3028);
  const dawnGround0 = new Color(0x6a5040);
  group.add(night);
  const glowIn = new PointLight(0x8094c8, 3.2, 7, 2);
  glowIn.position.set(WIN.x, 1.6, -HD + 0.4);
  group.add(glowIn);
  // A street lamp outside, orange, low: it comes in at the window and lies
  // along the foot of the bed.
  const streetLamp = new PointLight(0xffa860, 5, 9, 2);
  streetLamp.position.set(WIN.x + 0.8, 1.2, -HD - 1.2);
  group.add(streetLamp);
  const clockLight = new PointLight(0xff3a22, 0.12, 1.4, 2);
  clockLight.position.set(clockPos.x, clockPos.y + 0.05, clockPos.z + 0.2);
  group.add(clockLight);
  // Morning: a warm low sun through the same window, brought up by `setDawn`.
  const sun = new DirectionalLight(0xffc995, 0);
  sun.position.set(WIN.x + 2.5, 3.2, -9);
  sun.target.position.set(0, 0.6, 0.9);
  group.add(sun, sun.target);
  const nightTint = new Color(0xffffff);
  const moonNight = new Color(0xa8c2ff);
  // Gold, but not so deep that the navy duvet under it turns beige.
  const moonDawn = new Color(0xffd6b0);
  resources.onDispose(() => {
    moon.dispose();
    night.dispose();
    glowIn.dispose();
    streetLamp.dispose();
    clockLight.dispose();
    sun.dispose();
  });

  // --- the cord --------------------------------------------------------------------
  const cordMaterial = resources.track(new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    uniforms: { uTime: { value: 0 }, uStrength: { value: 0 } },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying float vFacing;
      void main() {
        vUv = uv;
        vec4 view = modelViewMatrix * vec4(position, 1.0);
        // How squarely this bit of the tube faces the eye: 1 down its middle,
        // 0 at its silhouette, so it fades out sideways like a filament.
        vFacing = abs(dot(normalize(normalMatrix * normal), normalize(-view.xyz)));
        gl_Position = projectionMatrix * view;
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform float uTime;
      uniform float uStrength;
      varying vec2 vUv;
      varying float vFacing;
      void main() {
        // Light running along it, away from the body, like a pulse in a vein,
        // and a flicker so it is never a solid rod. Bright around the tube's
        // own circumference (not toward the eye) it read to a blind critic as
        // a glass rod with a specular cap.
        // Gentle: a sharp pulse beaded it into a string of lumps.
        float pulse = pow(0.5 + 0.5 * sin(vUv.x * 18.0 - uTime * 3.0), 3.0);
        float flicker = 0.88 + 0.12 * sin(vUv.x * 113.0 + uTime * 9.0) * sin(vUv.x * 37.0 - uTime * 5.0);
        float core = pow(vFacing, 3.0);
        float ends = smoothstep(0.0, 0.01, vUv.x) * smoothstep(1.0, 0.9, vUv.x);
        float a = (0.6 + 0.4 * pulse) * core * flicker * ends * uStrength;
        gl_FragColor = vec4(vec3(0.82, 0.88, 1.0) * (1.0 + pulse), a);
      }
    `,
  }));
  let cord: Mesh | undefined;
  const chest = new Vector3(HIS_X, duvetHeight(HIS_X, TURN_DOWN - 0.12) + 0.02, TURN_DOWN - 0.12);
  const eye = PILLOW_EYE.clone();
  const headCut = [new Plane(new Vector3(0, 0, -1), 0), new Plane(new Vector3(1, 0, 0), 0)];
  const generatedMaterials: Material[] = [];
  // Where it leaves him: a small light on his chest.
  const cordRoot = volumetricGlow(resources, { radius: 0.12, color: 0xd8e4ff, intensity: 0, softness: 2.2 });
  cordRoot.mesh.position.copy(chest);
  group.add(cordRoot.mesh);
  const cordEnd = new Vector3();

  return {
    group,
    showHim(visible) {
      // From inside his body he does not see his own head, nor the pillow
      // under it (which the near plane cut into a strip). His arm stays out
      // of it too: from his eye, the primitive limb read as a black stick.
      him.visible = visible && !generated;
      if (hisPillow) {
        hisPillow.visible = visible;
      }
    },
    showHer(visible) {
      her.visible = visible;
    },
    showFitting(visible) {
      fitting.visible = visible;
    },
    useGeneratedSleepers(model) {
      generated = true;
      him.visible = false;
      her.visible = false;
      duvet.visible = false;
      for (const mesh of sleeperStatics) {
        mesh.visible = false;
      }
      if (hisPillow) {
        hisPillow.visible = false;
      }
      // The mesh is the whole bed: mattress, pillows, the two of them lying
      // flat, and one duvet over all of it to the edges. It replaces the
      // procedural mattress, pillows and duvet; the frame and headboard stay.
      // Its own meshes are baked into its root's space first, so the bed can
      // be reshaped in one coordinate system.
      model.updateMatrixWorld(true);
      const toRoot = model.matrixWorld.clone().invert();
      const parts: Mesh[] = [];
      model.traverse((object) => {
        if (object instanceof Mesh) {
          parts.push(object as Mesh);
        }
      });
      for (const part of parts) {
        for (const material of Array.isArray(part.material) ? part.material : [part.material]) {
          generatedMaterials.push(material);
        }
        part.geometry.applyMatrix4(new Matrix4().multiplyMatrices(toRoot, part.matrixWorld));
        model.add(part);
        part.position.set(0, 0, 0);
        part.quaternion.identity();
        part.scale.set(1, 1, 1);
        // Like the procedural duvet, it takes no shadow: the window wall's
        // shadow lay over all but a patch of it, and the duvet read as a
        // black hole in the bed.
        part.castShadow = false;
        part.receiveShadow = false;
      }
      const bounds = new Box3();
      for (const part of parts) {
        part.geometry.computeBoundingBox();
        if (part.geometry.boundingBox) {
          bounds.union(part.geometry.boundingBox);
        }
      }
      const size = bounds.getSize(new Vector3());
      const centre = bounds.getCenter(new Vector3());
      // Life size along the bed, so the two of them are people, not giants.
      const bedLength = BED_HEAD - BED_FOOT;
      const lifeSize = (bedLength + 0.06) / size.z;
      // Across, the owner's bed is far wider than the mesh's. The middle,
      // where the two of them lie, keeps life size; only the duvet's outer
      // margins stretch to reach the edges. Stretched evenly, the people
      // came out half as wide again as they are tall.
      const half = size.x / 2;
      const inner = half * 0.69;
      const reachHalf = BED_HALF + 0.05;
      const outerScale = (reachHalf - inner * lifeSize) / (half - inner);
      for (const part of parts) {
        const position = part.geometry.getAttribute('position');
        const normal = part.geometry.getAttribute('normal') as BufferAttribute | undefined;
        for (let i = 0; i < position.count; i += 1) {
          const u = position.getX(i) - centre.x;
          const across = Math.abs(u) <= inner ? lifeSize : outerScale;
          const x = Math.abs(u) <= inner ? u * lifeSize : Math.sign(u) * (inner * lifeSize + (Math.abs(u) - inner) * outerScale);
          position.setXYZ(i, x, (position.getY(i) - bounds.min.y) * lifeSize, (position.getZ(i) - centre.z) * lifeSize);
          if (normal) {
            // Normals take the inverse of the stretch.
            const nx = normal.getX(i) / across;
            const ny = normal.getY(i) / lifeSize;
            const nz = normal.getZ(i) / lifeSize;
            const length = Math.hypot(nx, ny, nz) || 1;
            normal.setXYZ(i, nx / length, ny / length, nz / length);
          }
        }
        position.needsUpdate = true;
        if (normal) {
          normal.needsUpdate = true;
        }
        part.geometry.computeBoundingBox();
        part.geometry.computeBoundingSphere();
      }
      // The mesh lies heads toward -z with him on the left (-x). Mirrored
      // along the bed, the heads come to the headboard and he stays on his
      // own side, under the cord's anchor and the eye the protocol used.
      model.position.set(0, 0.32, (BED_HEAD + BED_FOOT) / 2 - 0.01);
      model.quaternion.identity();
      model.scale.set(1, 1, -1);
      group.add(model);
      model.updateMatrixWorld(true);
      // His chest on the mesh: a quarter of the way across from his edge, a
      // fifth of the way down from the heads, on whatever surface is there.
      // Searched for rather than guessed: a fixed fraction of the mesh's box
      // put the cord's light on the blanket over his stomach. His chest is
      // the highest point on his half of the bed in the band below the heads
      // (a band starting nearer the heads found his chin).
      const box = new Box3().setFromObject(model);
      const width = box.max.x - box.min.x;
      const depth = box.max.z - box.min.z;
      const caster = new Raycaster();
      const down = new Vector3(0, -1, 0);
      let best: Vector3 | undefined;
      for (let i = 0; i <= 12; i += 1) {
        for (let j = 0; j <= 6; j += 1) {
          const probeX = box.min.x + width * (0.08 + (i / 12) * 0.36);
          const probeZ = box.max.z - depth * (0.3 + (j / 6) * 0.1);
          caster.set(new Vector3(probeX, box.max.y + 1, probeZ), down);
          const hit = caster.intersectObject(model, true)[0];
          if (hit && (!best || hit.point.y > best.y)) {
            best = hit.point.clone();
          }
        }
      }
      chest.copy(best ?? new Vector3(box.min.x + width * 0.25, box.max.y - 0.2, box.max.z - depth * 0.24));
      chest.y += 0.01;
      // The phone, on the duvet by his hand as before, on this duvet's surface.
      caster.set(new Vector3(phonePos.x, box.max.y + 1, phonePos.z), down);
      const under = caster.intersectObject(model, true)[0];
      if (under) {
        phonePos.y = under.point.y + 0.012;
        phone.position.copy(phonePos);
      }
      // His eye: above and beyond his chest toward the pillow, where his head
      // lies. The head itself is cut away (`clipHisHead`) for the views from
      // inside him, so the eye sits where a sleeper's eyes would be, looking
      // down the length of his own body.
      eye.set(chest.x, chest.y + 0.17, chest.z + 0.4);
      headCut[0]?.set(new Vector3(0, 0, -1), eye.z - 0.14);
      headCut[1]?.set(new Vector3(1, 0, 0), -(chest.x + 0.45));
      cordRoot.mesh.position.copy(chest);
      if (cord) {
        // Rebuilt from the new root on the next setCord.
        cordEnd.set(Number.NaN, 0, 0);
      }
    },
    clipHisHead(on) {
      // Clipped only where both planes agree: toward the pillow from just in
      // front of his eye, and on his half of the bed.
      context.renderer.localClippingEnabled = true;
      for (const material of generatedMaterials) {
        material.clippingPlanes = on ? headCut : null;
        material.clipIntersection = true;
      }
    },
    breathe(amount) {
      duvet.scale.y = 1 + amount * 0.012;
      duvet.position.y = -MATTRESS * amount * 0.012;
      shoulders.position.y = MATTRESS + 0.1 + amount * 0.006;
      herShoulder.position.y = MATTRESS + 0.2 + amount * 0.005;
    },
    setClock(minutes) {
      drawClock(clockCanvas.ctx, ((minutes % 1440) + 1440) % 1440);
      clockTexture.needsUpdate = true;
    },
    setDawn(amount) {
      // The low sun comes through the same window the moon did, so the
      // light that throws the window's shape across the room is turned gold
      // rather than put out: with the moon dimmed and an unshadowed sun in
      // its place, the morning was even and flat, like a lamp switched on.
      sun.intensity = amount * 2.2;
      moon.intensity = 6.5 * (1 - amount * 0.4);
      moon.color.copy(moonNight).lerp(moonDawn, amount);
      // Dawn fills the room, not only the glass: with the fill held at night
      // levels the room stayed blue while the window went gold.
      night.intensity = 0.95 + amount * 0.55;
      night.color.copy(nightSky0).lerp(dawnSky0, amount);
      night.groundColor.copy(nightGround0).lerp(dawnGround0, amount);
      streetLamp.intensity = 5 * (1 - amount);
      skyMaterial.color.copy(nightTint);
      dawnMaterial.opacity = Math.min(1, amount * 1.4);
      setU(clockGlow.material, 'uIntensity', 0.35 * (1 - amount * 0.6));
    },
    setPhone(amount) {
      // Dark, it is still a phone: a faint lock screen, not a black slab.
      phoneScreenMaterial.color.setRGB(0.1 + 0.45 * amount, 0.12 + 0.58 * amount, 0.18 + 0.77 * amount);
      setU(phoneGlow.material, 'uIntensity', amount * 0.9);
    },
    setCord(toward, strength) {
      if (toward === undefined) {
        if (cord) {
          cord.visible = false;
        }
        return;
      }
      if (!cord || !cordEnd.equals(toward)) {
        cordEnd.copy(toward);
        // Straight up out of his chest first, then bending over toward him:
        // drawn as a line straight to him it read as a stick on the duvet.
        // Risen only a hand's breadth before it bends: a tall first rise was
        // seen from the ceiling against the headboard, and read as a beam of
        // light falling on the wall rather than a thread out of his chest.
        const rise = chest.clone().add(new Vector3(0, 0.22, 0));
        const bend = rise.clone().lerp(toward, 0.4).add(new Vector3(0, 0.12, 0));
        // A slight sway across its length, so it hangs like a thread rather
        // than running ruler-straight.
        const across = new Vector3().subVectors(toward, rise).cross(new Vector3(0, 1, 0)).normalize();
        const sway = (at: number, amount: number): Vector3 => rise.clone().lerp(toward, at).add(new Vector3(0, 0.12 * (1 - at), 0)).addScaledVector(across, amount);
        const curve = new CatmullRomCurve3([chest.clone(), chest.clone().add(new Vector3(0, 0.1, 0)), rise, sway(0.25, 0.03), bend, sway(0.65, -0.035), toward.clone()]);
        const geometry = new TubeGeometry(curve, 96, 0.016, 10, false);
        // Thin out of his chest, thicker toward where he now is: one gauge all
        // along, read from above, gave no sense of which end was coming nearer.
        const position = geometry.getAttribute('position');
        const normal = geometry.getAttribute('normal');
        for (let i = 0; i < position.count; i += 1) {
          const along = Math.floor(i / 11) / 96;
          const extra = -0.006 + along * along * 0.014;
          position.setXYZ(i, position.getX(i) + normal.getX(i) * extra, position.getY(i) + normal.getY(i) * extra, position.getZ(i) + normal.getZ(i) * extra);
        }
        position.needsUpdate = true;
        if (cord) {
          cord.geometry.dispose();
          cord.geometry = geometry;
        } else {
          cord = new Mesh(geometry, cordMaterial);
          cord.renderOrder = 6;
          resources.onDispose(() => {
            cord?.geometry.dispose();
          });
          group.add(cord);
        }
      }
      cord.visible = true;
      setU(cordMaterial, 'uStrength', strength);
      // Small: brighter, it was a white hotspot over his chest that hid the
      // thread it was meant to start.
      setU(cordRoot.material, 'uIntensity', strength * 0.08);
    },
    anchors: {
      chest,
      head: headCentre,
      herHead,
      clock: clockPos,
      phone: phonePos,
      window: new Vector3(WIN.x, WIN.y, -HD),
      eye,
    },
    update(_delta, elapsed) {
      setU(cordMaterial, 'uTime', elapsed);
      cordRoot.update(elapsed, context.camera);
      clockGlow.update(elapsed, context.camera);
      phoneGlow.update(elapsed, context.camera);
    },
  };
}
