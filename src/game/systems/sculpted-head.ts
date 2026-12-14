/**
 * A sleeping head, sculpted rather than assembled.
 *
 * Balls with features stuck on read as dolls to a blind critic, from above and
 * at arm's length alike. This displaces one dense sphere by a sum of soft
 * landmarks — the skull longer than it is wide, a brow ridge, eye sockets with
 * the closed lids in them, the bridge and tip of a nose, cheekbones, lips, a
 * jaw that narrows to a chin — so the shading does what a face's shading does.
 * Hair is a second displaced shell, cut at a hairline.
 *
 * Local space: +Z is where the face points, +Y the crown, +X the head's left.
 * The caller turns it to lie however the sleeper lies.
 */
import { Group, Mesh, SphereGeometry, type BufferAttribute, type Material } from 'three';
import type { ResourceTracker } from '../disposal';

interface Bump {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  /** How far the surface moves outward (negative: inward). */
  readonly amount: number;
  /** How wide the landmark is. */
  readonly radius: number;
}

/** A face's landmarks, in units of the head's half-height (about 0.12 m). */
const FACE: readonly Bump[] = [
  // Brow ridge, and the sockets under it with closed lids sitting in them.
  { x: 0, y: 0.22, z: 0.78, amount: 0.05, radius: 0.32 },
  // Shallow: deep sockets read as open, staring eyes. The lids fill them.
  { x: 0.3, y: 0.08, z: 0.74, amount: -0.035, radius: 0.16 },
  { x: -0.3, y: 0.08, z: 0.74, amount: -0.035, radius: 0.16 },
  { x: 0.3, y: 0.05, z: 0.79, amount: 0.035, radius: 0.11 },
  { x: -0.3, y: 0.05, z: 0.79, amount: 0.035, radius: 0.11 },
  // The nose: bridge, then tip.
  { x: 0, y: 0.02, z: 0.86, amount: 0.07, radius: 0.1 },
  { x: 0, y: -0.14, z: 0.86, amount: 0.15, radius: 0.12 },
  { x: 0.08, y: -0.2, z: 0.8, amount: 0.05, radius: 0.07 },
  { x: -0.08, y: -0.2, z: 0.8, amount: 0.05, radius: 0.07 },
  // Cheekbones.
  { x: 0.48, y: -0.08, z: 0.6, amount: 0.05, radius: 0.22 },
  { x: -0.48, y: -0.08, z: 0.6, amount: 0.05, radius: 0.22 },
  // Lips, and the line between them.
  { x: 0, y: -0.36, z: 0.8, amount: 0.05, radius: 0.12 },
  { x: 0, y: -0.43, z: 0.8, amount: -0.025, radius: 0.12 },
  { x: 0, y: -0.48, z: 0.77, amount: 0.04, radius: 0.11 },
  // Chin.
  { x: 0, y: -0.68, z: 0.68, amount: 0.06, radius: 0.16 },
  // Temples in a little.
  { x: 0.7, y: 0.25, z: 0.35, amount: -0.04, radius: 0.25 },
  { x: -0.7, y: 0.25, z: 0.35, amount: -0.04, radius: 0.25 },
];

function bumpAt(nx: number, ny: number, nz: number, bumps: readonly Bump[]): number {
  let d = 0;
  for (const b of bumps) {
    const dx = nx - b.x;
    const dy = ny - b.y;
    const dz = nz - b.z;
    d += b.amount * Math.exp(-(dx * dx + dy * dy + dz * dz) / (b.radius * b.radius));
  }
  return d;
}

export interface SculptedHeadOptions {
  /** Half-height of the head, metres. 0.115 is an adult. */
  readonly size: number;
  readonly skin: Material;
  readonly hair: Material;
  /** Long hair falls further down the back and sides. */
  readonly longHair?: boolean;
}

export function sculptedHead(tracker: ResourceTracker, options: SculptedHeadOptions): Group {
  const head = new Group();
  const s = options.size;

  const geometry = new SphereGeometry(1, 64, 48);
  const p = geometry.getAttribute('position') as BufferAttribute;
  for (let i = 0; i < p.count; i += 1) {
    let x = p.getX(i);
    let y = p.getY(i);
    let z = p.getZ(i);
    // The jaw narrows below the cheekbones; the skull is deep front to back.
    const jaw = y < -0.1 ? 1 - Math.min(0.32, (-0.1 - y) * 0.45) : 1;
    x *= 0.8 * jaw;
    z *= 0.92 * (y < -0.3 && z < 0 ? 0.82 : 1);
    // The face is flatter than the back of the head.
    if (z > 0.55) {
      z = 0.55 + (z - 0.55) * 0.7;
    }
    const n = Math.hypot(x, y, z) || 1;
    const grow = 1 + bumpAt(x / n, y / n, z / n, FACE) * 1.4;
    x *= grow;
    y *= grow;
    z *= grow;
    p.setXYZ(i, x, y, z);
  }
  geometry.scale(s, s, s);
  geometry.computeVertexNormals();
  const face = new Mesh(tracker.track(geometry), options.skin);
  head.add(face);

  // Ears.
  for (const side of [-1, 1]) {
    const ear = new Mesh(tracker.track(new SphereGeometry(1, 16, 12)), options.skin);
    ear.scale.set(s * 0.12, s * 0.3, s * 0.2);
    ear.position.set(side * s * 0.78, s * 0.02, -s * 0.05);
    ear.rotation.y = side * 0.3;
    head.add(ear);
  }
  // The neck going down into the pillow.
  const neck = new Mesh(tracker.track(new SphereGeometry(1, 20, 14)), options.skin);
  neck.scale.set(s * 0.45, s * 0.6, s * 0.45);
  neck.position.set(0, -s * 0.95, -s * 0.12);
  head.add(neck);

  // Hair: a shell over the crown and back, cut at a hairline above the brow
  // and in front of the ears, with a little lift and unevenness.
  const hairGeometry = new SphereGeometry(1.06, 64, 40);
  const h = hairGeometry.getAttribute('position') as BufferAttribute;
  const long = options.longHair === true;
  for (let i = 0; i < h.count; i += 1) {
    const x = h.getX(i);
    const y = h.getY(i);
    const z = h.getZ(i);
    // In front of the hairline (forehead, face) and below it at the back for
    // short hair, the shell tucks inside the head and disappears.
    const hairline = z > 0.42 && y < 0.62 - Math.abs(x) * 0.25;
    const nape = !long && y < -0.35;
    const sides = !long && Math.abs(x) > 0.6 && y < 0.05 && z > -0.2;
    const lift = 1 + 0.06 * Math.sin(x * 11 + z * 7) * Math.sin(y * 9) + (long && y < 0 ? 0.08 : 0);
    const k = hairline || nape || sides ? 0.82 : lift;
    h.setXYZ(i, x * 0.86 * k, y * k + (long && y < -0.2 ? (y + 0.2) * 0.8 : 0), z * 0.96 * k);
  }
  hairGeometry.scale(s, s, s);
  hairGeometry.computeVertexNormals();
  const hair = new Mesh(tracker.track(hairGeometry), options.hair);
  head.add(hair);

  head.traverse((o) => {
    o.castShadow = true;
    o.receiveShadow = true;
  });
  return head;
}
