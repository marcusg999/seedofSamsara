/**
 * Procedural surface textures for the game's grounded sets.
 *
 * Painted on a 2D canvas from a seeded stream, so a run is reproducible and
 * nothing is downloaded: the kitchen (`kitchen-set.ts`), the DMT flat and the
 * soldier's ditch all draw from this one toolkit, which is what keeps three
 * different rooms looking like they belong to one game.
 *
 * The maps that tint an existing material are painted near white — values
 * well above mid-grey with darker detail in them — so that multiplying them
 * into a material's own colour adds structure without moving its brightness.
 * The scenes were each tuned for legibility at their existing albedos, and a
 * texture that darkened them would undo that silently.
 */
import { CanvasTexture, RepeatWrapping, SRGBColorSpace, type Vector2 } from 'three';
import type { Rng } from '../rng';

export function canvas2d(size: number, height = size): { ctx: CanvasRenderingContext2D; el: HTMLCanvasElement } {
  const el = document.createElement('canvas');
  el.width = size;
  el.height = height;
  const ctx = el.getContext('2d');
  if (!ctx) {
    throw new Error('2D canvas unavailable for set textures');
  }
  return { ctx, el };
}

export function toTexture(el: HTMLCanvasElement, repeat?: Vector2): CanvasTexture {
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
export function speckle(ctx: CanvasRenderingContext2D, rng: Rng, w: number, h: number, count: number, alpha: number): void {
  for (let i = 0; i < count; i += 1) {
    const v = rng.range(0, 1) > 0.5 ? 255 : 0;
    ctx.fillStyle = `rgba(${String(v)},${String(v)},${String(v)},${String(rng.range(0, alpha))})`;
    ctx.fillRect(rng.range(0, w), rng.range(0, h), rng.range(0.6, 1.8), rng.range(0.6, 1.8));
  }
}


/** Wood grain: warm stripes that wander, with a few knots. */
export function woodGrain(rng: Rng, base: string): HTMLCanvasElement {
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

/** Plaster: almost flat, with the faint unevenness that keeps a wall from looking printed. */
export function plaster(rng: Rng, base: string): HTMLCanvasElement {
  const { ctx, el } = canvas2d(128);
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, 128, 128);
  speckle(ctx, rng, 128, 128, 1400, 0.05);
  return el;
}

/** A tint map: near-white ground with seeded blotches, for multiplying into a colour. */
function tintGround(size: number, rng: Rng, base = 232): { ctx: CanvasRenderingContext2D; el: HTMLCanvasElement } {
  const { ctx, el } = canvas2d(size);
  ctx.fillStyle = `rgb(${String(base)},${String(base)},${String(base)})`;
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 90; i += 1) {
    const v = Math.round(rng.range(base - 34, 255));
    ctx.fillStyle = `rgba(${String(v)},${String(v)},${String(v)},0.35)`;
    ctx.beginPath();
    ctx.ellipse(rng.range(0, size), rng.range(0, size), rng.range(6, 40), rng.range(4, 28), rng.range(0, 3), 0, Math.PI * 2);
    ctx.fill();
  }
  return { ctx, el };
}

/** Field soil: clods, small stones and dry stalks, as a tint map. */
export function soil(rng: Rng): HTMLCanvasElement {
  const { ctx, el } = tintGround(256, rng);
  for (let i = 0; i < 260; i += 1) {
    const v = Math.round(rng.range(120, 200));
    ctx.fillStyle = `rgba(${String(v)},${String(v - 8)},${String(v - 18)},0.55)`;
    ctx.beginPath();
    ctx.ellipse(rng.range(0, 256), rng.range(0, 256), rng.range(1, 3.5), rng.range(0.8, 2.6), rng.range(0, 3), 0, Math.PI * 2);
    ctx.fill();
  }
  for (let i = 0; i < 70; i += 1) {
    ctx.strokeStyle = `rgba(255,248,226,${String(rng.range(0.25, 0.6))})`;
    ctx.lineWidth = rng.range(0.6, 1.4);
    const x = rng.range(0, 256);
    const y = rng.range(0, 256);
    const a = rng.range(0, Math.PI);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(a) * rng.range(5, 14), y + Math.sin(a) * rng.range(5, 14));
    ctx.stroke();
  }
  speckle(ctx, rng, 256, 256, 2400, 0.16);
  return el;
}

/** A cut earth face: horizontal strata, pale roots hanging through it, stones. */
export function cutEarth(rng: Rng): HTMLCanvasElement {
  const { ctx, el } = tintGround(256, rng, 226);
  let y = 0;
  while (y < 256) {
    const band = rng.range(10, 34);
    const v = Math.round(rng.range(190, 246));
    ctx.fillStyle = `rgba(${String(v)},${String(v - 6)},${String(v - 16)},0.5)`;
    ctx.beginPath();
    ctx.moveTo(0, y);
    for (let x = 0; x <= 256; x += 16) {
      ctx.lineTo(x, y + Math.sin(x * 0.05 + y) * 2);
    }
    ctx.lineTo(256, y + band);
    ctx.lineTo(0, y + band);
    ctx.fill();
    y += band;
  }
  for (let i = 0; i < 26; i += 1) {
    ctx.strokeStyle = `rgba(255,246,220,${String(rng.range(0.35, 0.7))})`;
    ctx.lineWidth = rng.range(0.6, 1.6);
    let rx = rng.range(0, 256);
    let ry = rng.range(0, 120);
    ctx.beginPath();
    ctx.moveTo(rx, ry);
    for (let k = 0; k < 6; k += 1) {
      rx += rng.range(-6, 6);
      ry += rng.range(6, 16);
      ctx.lineTo(rx, ry);
    }
    ctx.stroke();
  }
  for (let i = 0; i < 60; i += 1) {
    const v = Math.round(rng.range(150, 210));
    ctx.fillStyle = `rgb(${String(v)},${String(v)},${String(v - 6)})`;
    ctx.beginPath();
    ctx.ellipse(rng.range(0, 256), rng.range(0, 256), rng.range(1.5, 4.5), rng.range(1, 3), rng.range(0, 3), 0, Math.PI * 2);
    ctx.fill();
  }
  speckle(ctx, rng, 256, 256, 1800, 0.14);
  return el;
}

/** Burlap: a coarse open weave, as a tint map. */
export function burlap(rng: Rng): HTMLCanvasElement {
  const { ctx, el } = canvas2d(128);
  ctx.fillStyle = 'rgb(236,232,222)';
  ctx.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 128; i += 4) {
    ctx.fillStyle = `rgba(150,140,120,${String(rng.range(0.25, 0.45))})`;
    ctx.fillRect(0, i, 128, 1.4);
    ctx.fillStyle = `rgba(150,140,120,${String(rng.range(0.25, 0.45))})`;
    ctx.fillRect(i, 0, 1.4, 128);
  }
  speckle(ctx, rng, 128, 128, 700, 0.18);
  return el;
}

/** Canvas webbing and cloth: fine twill and a few darker stains. */
export function canvasCloth(rng: Rng): HTMLCanvasElement {
  const { ctx, el } = tintGround(128, rng, 236);
  for (let i = -128; i < 128; i += 3) {
    ctx.strokeStyle = 'rgba(160,156,140,0.18)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + 128, 128);
    ctx.stroke();
  }
  for (let i = 0; i < 6; i += 1) {
    ctx.fillStyle = 'rgba(140,128,104,0.22)';
    ctx.beginPath();
    ctx.ellipse(rng.range(0, 128), rng.range(0, 128), rng.range(6, 18), rng.range(4, 12), rng.range(0, 3), 0, Math.PI * 2);
    ctx.fill();
  }
  return el;
}

/** Painted metal, chipped through to bare metal at the edges and scuffed. */
export function chippedPaint(rng: Rng): HTMLCanvasElement {
  const { ctx, el } = tintGround(128, rng, 228);
  for (let i = 0; i < 70; i += 1) {
    ctx.fillStyle = `rgba(255,255,255,${String(rng.range(0.45, 0.9))})`;
    ctx.beginPath();
    ctx.ellipse(rng.range(0, 128), rng.range(0, 128), rng.range(0.8, 3.2), rng.range(0.6, 2.2), rng.range(0, 3), 0, Math.PI * 2);
    ctx.fill();
  }
  speckle(ctx, rng, 128, 128, 900, 0.2);
  return el;
}

/** Leaves, as a tint map for a canopy: dappled clusters with light between. */
export function foliage(rng: Rng): HTMLCanvasElement {
  const { ctx, el } = canvas2d(128);
  ctx.fillStyle = 'rgb(205,205,205)';
  ctx.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 420; i += 1) {
    const v = Math.round(rng.range(185, 255));
    ctx.fillStyle = `rgba(${String(v)},${String(v)},${String(v)},0.7)`;
    ctx.beginPath();
    ctx.ellipse(rng.range(0, 128), rng.range(0, 128), rng.range(2, 5), rng.range(1, 2.6), rng.range(0, 3), 0, Math.PI * 2);
    ctx.fill();
  }
  return el;
}

/** A roller-painted wall: faint vertical laps of the roller, and drips near the bottom. */
export function rolledPaint(rng: Rng): HTMLCanvasElement {
  const { ctx, el } = tintGround(256, rng, 238);
  for (let x = 0; x < 256; x += 22) {
    ctx.fillStyle = `rgba(255,255,255,${String(rng.range(0.08, 0.2))})`;
    ctx.fillRect(x + rng.range(-3, 3), 0, rng.range(10, 18), 256);
  }
  speckle(ctx, rng, 256, 256, 900, 0.06);
  return el;
}

/** Book spines on a shelf: a row of rectangles in faded cloth colours. */
export function bookSpines(rng: Rng): HTMLCanvasElement {
  const { ctx, el } = canvas2d(256, 64);
  const colours = ['#6b3a33', '#3f5163', '#7a6a42', '#2f4a3a', '#8a5c3a', '#56415e', '#a08a64', '#3a3a44'];
  let x = 0;
  while (x < 256) {
    const w = rng.range(5, 13);
    const h = rng.range(44, 64);
    ctx.fillStyle = rng.pick(colours);
    ctx.fillRect(x, 64 - h, w - 1, h);
    ctx.fillStyle = 'rgba(255,240,210,0.25)';
    ctx.fillRect(x + 1, 64 - h + 6, w - 3, 2);
    x += w;
  }
  return el;
}

/**
 * The evening outside: a dusk gradient over a row of other flats, some of their
 * windows lit. Other people's evenings, going on — which is what this room's
 * window has always shown him.
 */
export function dusk(rng: Rng): HTMLCanvasElement {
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
