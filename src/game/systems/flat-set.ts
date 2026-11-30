/**
 * Furnishing for the flat in `death.dmt` and `dmt.sent-back`.
 *
 * The room's shell, its carpet shader, its doorframe with the pencil marks, its
 * window and its lamp stay in `scenes/dmt.ts`, because the fold acts on them.
 * This adds what makes it somebody's room rather than a box: skirting, a
 * radiator and a curtain at the window, a low bookshelf of faded spines, an
 * armchair with a throw over it, a plant, a picture, and the job he was in the
 * middle of — dust sheet, paint tin, a second roller drying on the tray. The
 * half-painted wall was always the room's story; now the evidence of the
 * evening is on the floor in front of it.
 *
 * Kept clear of the places the phantoms use (`dmt-phantoms.ts`): nothing tall
 * stands against the back wall's left half, the right wall above head height,
 * the doorway, or the two far corners, so every phantom still has dark to be
 * drawn on.
 *
 * Content rule (CLAUDE.md): nothing here belongs to any substance, and nothing
 * on the shelf or the floor implies one.
 */
import {
  BoxGeometry,
  CylinderGeometry,
  Group,
  Mesh,
  MeshStandardMaterial,
  PlaneGeometry,
  SphereGeometry,
  Vector2,
} from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { ResourceTracker } from '../disposal';
import type { Rng } from '../rng';
import { bookSpines, canvasCloth, plaster, toTexture, woodGrain } from './set-textures';

export interface FlatShape {
  readonly width: number;
  readonly depth: number;
  readonly height: number;
  /** Where the fresh coat on the back wall stops. */
  readonly paintedHeight: number;
  /** The floor lamp's bulb. */
  readonly lamp: readonly [number, number, number];
}

function standard(tracker: ResourceTracker, color: number, roughness: number, extra: Partial<MeshStandardMaterial> = {}): MeshStandardMaterial {
  const material = tracker.track(new MeshStandardMaterial({ color, roughness, metalness: 0 }));
  Object.assign(material, extra);
  return material;
}

export function furnishFlat(tracker: ResourceTracker, rng: Rng, group: Group, shape: FlatShape): void {
  const { width, depth } = shape;
  const left = -width / 2;
  const right = width / 2;
  const back = -depth / 2;
  const box = (w: number, h: number, d: number): BoxGeometry => tracker.track(new BoxGeometry(w, h, d));
  // Upholstery is soft: rounded, or it reads as stacked crates.
  const soft = (w: number, h: number, d: number, r = 0.05): RoundedBoxGeometry => tracker.track(new RoundedBoxGeometry(w, h, d, 3, r));
  const add = (mesh: Mesh, x: number, y: number, z: number, ry = 0): Mesh => {
    mesh.position.set(x, y, z);
    mesh.rotation.y = ry;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  };

  const wood = standard(tracker, 0xc9a77e, 0.7, { map: tracker.track(toTexture(woodGrain(rng, '#8a6444'))) });
  const paintedWood = standard(tracker, 0xd9d2c4, 0.6);
  const fabric = standard(tracker, 0x6e4c5a, 0.95, { map: tracker.track(toTexture(canvasCloth(rng), new Vector2(2, 2))) });
  const throwCloth = standard(tracker, 0xb79a5e, 0.95, { map: tracker.track(toTexture(canvasCloth(rng), new Vector2(3, 3))) });
  const sheet = standard(tracker, 0xd8d0c0, 0.98, { map: tracker.track(toTexture(plaster(rng, '#e6e0d2'), new Vector2(3, 3))) });
  const metal = standard(tracker, 0xb9b4aa, 0.45, { metalness: 0.5 });
  const leaf = standard(tracker, 0x4f7a4a, 0.85);
  const pot = standard(tracker, 0xa8604a, 0.9);

  // --- skirting round the room ---------------------------------------------
  // The back run is split at the doorway (jambs at x 0.62 and 1.62). One
  // piece straight across it z-fought the hall's dark plane and drew a
  // flickering sawtooth along the threshold in every frame.
  for (const [w, x, z, ry] of [
    [depth, left + 0.012, 0, Math.PI / 2],
    [depth, right - 0.012, 0, Math.PI / 2],
    [0.62 - left - 0.04, (left + 0.58) / 2, back + 0.02, 0],
    [right - 1.66, (1.66 + right) / 2, back + 0.02, 0],
  ] as const) {
    add(new Mesh(box(w, 0.1, 0.02), paintedWood), x, 0.05, z, ry);
  }

  // --- the window: radiator under it, a curtain drawn to one side -----------
  const radiator = new Group();
  for (let i = 0; i < 9; i += 1) {
    const fin = new Mesh(box(0.05, 0.55, 0.06), paintedWood);
    fin.position.set(0, 0, -0.42 + i * 0.105);
    fin.castShadow = true;
    radiator.add(fin);
  }
  radiator.position.set(left + 0.07, 0.42, -0.5);
  group.add(radiator);
  const curtain = new Mesh(box(0.04, 1.75, 0.36), fabric);
  add(curtain, left + 0.06, 1.42, 0.25);

  // --- a low bookshelf along the left wall, behind him -----------------------
  // Far end of the left wall, between the window and the corner: in view.
  const shelfX = left + 0.17;
  const shelfZ = -1.85;
  add(new Mesh(box(0.3, 0.02, 1.0), wood), shelfX, 0.82, shelfZ);
  add(new Mesh(box(0.3, 0.02, 1.0), wood), shelfX, 0.42, shelfZ);
  add(new Mesh(box(0.3, 0.02, 1.0), wood), shelfX, 0.03, shelfZ);
  add(new Mesh(box(0.3, 0.82, 0.02), wood), shelfX, 0.42, shelfZ - 0.5);
  add(new Mesh(box(0.3, 0.82, 0.02), wood), shelfX, 0.42, shelfZ + 0.5);
  const spines = standard(tracker, 0xffffff, 0.9, { map: tracker.track(toTexture(bookSpines(rng))) });
  for (const y of [0.24, 0.63]) {
    const row = new Mesh(tracker.track(new PlaneGeometry(0.96, 0.34)), spines);
    row.position.set(shelfX + 0.1, y, shelfZ);
    row.rotation.y = Math.PI / 2;
    group.add(row);
  }

  // --- an armchair against the right wall by the lamp, a throw over its arm ---
  // His reading corner. Low, so the wall above it stays dark for the serpent.
  const chair = new Group();
  const seat = new Mesh(soft(0.7, 0.16, 0.64), fabric);
  seat.position.set(0, 0.32, 0);
  const backrest = new Mesh(soft(0.72, 0.56, 0.16, 0.07), fabric);
  backrest.position.set(0, 0.62, 0.3);
  const armL = new Mesh(soft(0.13, 0.3, 0.66, 0.06), fabric);
  armL.position.set(-0.36, 0.45, 0);
  const armR = new Mesh(soft(0.13, 0.3, 0.66, 0.06), fabric);
  armR.position.set(0.36, 0.45, 0);
  const base = new Mesh(soft(0.74, 0.24, 0.68, 0.04), fabric);
  base.position.set(0, 0.12, 0.01);
  const throwOver = new Mesh(soft(0.18, 0.4, 0.5, 0.05), throwCloth);
  throwOver.position.set(0.37, 0.5, 0.04);
  for (const part of [seat, backrest, armL, armR, base, throwOver]) {
    part.castShadow = true;
    part.receiveShadow = true;
    chair.add(part);
  }
  chair.position.set(right - 0.45, 0, -1.45);
  chair.rotation.y = -Math.PI / 2 + 0.25;
  group.add(chair);

  // --- a plant by the window ---------------------------------------------------
  add(new Mesh(tracker.track(new CylinderGeometry(0.13, 0.1, 0.24, 14)), pot), left + 0.3, 0.12, -1.12);
  for (let i = 0; i < 7; i += 1) {
    const blade = new Mesh(tracker.track(new SphereGeometry(0.1, 8, 6)), leaf);
    blade.scale.set(0.45, 1.8, 0.25);
    blade.position.set(left + 0.3 + rng.range(-0.08, 0.08), 0.42 + rng.range(-0.05, 0.12), -1.12 + rng.range(-0.08, 0.08));
    blade.rotation.set(rng.range(-0.5, 0.5), rng.range(0, 3), rng.range(-0.5, 0.5));
    blade.castShadow = true;
    group.add(blade);
  }

  // --- a picture on the left wall, beyond the window -----------------------------
  const frame = new Mesh(box(0.03, 0.44, 0.58), wood);
  add(frame, left + 0.02, 1.72, -1.85);
  const picture = new Mesh(tracker.track(new PlaneGeometry(0.48, 0.34)), standard(tracker, 0x5c7088, 0.8));
  picture.position.set(left + 0.04, 1.72, -1.85);
  picture.rotation.y = Math.PI / 2;
  group.add(picture);

  // --- the job he was in the middle of ------------------------------------------
  // A dust sheet along the foot of the half-painted wall, the tin with its lid
  // off beside the tray, and a second roller resting on the sheet. All of it
  // low, under where the diagram comes up on the wall.
  const dust = new Mesh(tracker.track(new PlaneGeometry(2.6, 0.9, 8, 3)), sheet);
  const positions = dust.geometry.getAttribute('position');
  for (let i = 0; i < positions.count; i += 1) {
    positions.setZ(i, rng.range(0, 0.03));
  }
  positions.needsUpdate = true;
  dust.geometry.computeVertexNormals();
  dust.rotation.x = -Math.PI / 2;
  // Toward the middle of the back wall, which is the part of the room a phone
  // held upright actually shows.
  dust.position.set(-0.55, 0.012, back + 0.55);
  dust.receiveShadow = true;
  group.add(dust);
  const freshGreen = standard(tracker, 0x4e6a5e, 0.5);
  const tin = add(new Mesh(tracker.track(new CylinderGeometry(0.1, 0.1, 0.19, 18)), metal), -0.05, 0.105, back + 0.5);
  // The paint in it, and a run down its side.
  const surface = new Mesh(tracker.track(new CylinderGeometry(0.092, 0.092, 0.005, 18)), freshGreen);
  surface.position.set(0, 0.093, 0);
  tin.add(surface);
  const run = new Mesh(box(0.018, 0.12, 0.004), freshGreen);
  run.position.set(0.05, 0.04, 0.088);
  tin.add(run);
  const lid = new Mesh(tracker.track(new CylinderGeometry(0.105, 0.105, 0.01, 18)), metal);
  lid.rotation.z = 0.6;
  add(lid, 0.2, 0.06, back + 0.78);
  const handle = new Mesh(tracker.track(new CylinderGeometry(0.012, 0.012, 0.3, 6)), wood);
  handle.rotation.z = Math.PI / 2 - 0.1;
  add(handle, -0.75, 0.06, back + 0.66);
  const wetRoller = new Mesh(tracker.track(new CylinderGeometry(0.045, 0.045, 0.22, 14)), freshGreen);
  wetRoller.rotation.z = Math.PI / 2;
  add(wetRoller, -0.95, 0.06, back + 0.66);

  // The edge of the job: where the fresh coat stops, wet and glossy, with a
  // few drips run down from it, and masking tape along the skirting.
  // The fresh coat does not stop on a ruled line: the roller's last passes
  // reach different heights, each a vertical strip with a ragged top. A
  // straight edge with a strip under it read as a chalkboard on a ledge.
  for (let x = left + 0.12; x < 0.5; x += rng.range(0.16, 0.24)) {
    const reach = rng.range(0.08, 0.5);
    const pass = new Mesh(tracker.track(new PlaneGeometry(rng.range(0.17, 0.24), reach + 0.1)), freshGreen);
    pass.position.set(x, shape.paintedHeight - 0.05 + reach / 2, back + 0.012);
    group.add(pass);
  }
  for (let i = 0; i < 9; i += 1) {
    const drip = new Mesh(box(0.012, rng.range(0.06, 0.22), 0.003), freshGreen);
    const h = drip.geometry.parameters.height;
    drip.position.set(rng.range(left + 0.2, 0.45), shape.paintedHeight - h / 2, back + 0.014);
    group.add(drip);
  }
  const tape = standard(tracker, 0xe2cf8a, 0.8);
  add(new Mesh(box(0.62 - left - 0.04, 0.03, 0.004), tape), (left + 0.58) / 2, 0.115, back + 0.032);

  // A stepladder against the wall just left of the door, a jacket thrown over
  // it, a mug on the floor: in the middle of the frame, so a phone held
  // upright shows the job too.
  const ladder = new Group();
  for (const side of [-0.2, 0.2]) {
    const rail = new Mesh(box(0.04, 1.6, 0.04), wood);
    rail.position.set(side, 0.8, 0);
    rail.rotation.x = 0.12;
    rail.castShadow = true;
    ladder.add(rail);
  }
  for (let r = 0; r < 4; r += 1) {
    const step = new Mesh(box(0.42, 0.03, 0.12), wood);
    step.position.set(0, 0.32 + r * 0.36, -0.04 - r * 0.042);
    step.castShadow = true;
    ladder.add(step);
  }
  ladder.position.set(0.28, 0, back + 0.25);
  group.add(ladder);
  const jacket = new Mesh(soft(0.46, 0.5, 0.1, 0.04), standard(tracker, 0x3a4558, 0.95));
  jacket.rotation.set(0.12, 0, 0.08);
  add(jacket, 0.3, 1.18, back + 0.33);
  add(new Mesh(tracker.track(new CylinderGeometry(0.045, 0.04, 0.1, 14)), standard(tracker, 0xd9d0c0, 0.5)), 0.05, 0.05, back + 0.95);
  const phone = new Mesh(box(0.075, 0.01, 0.15), standard(tracker, 0x1a1a1e, 0.3));
  phone.rotation.y = 0.5;
  add(phone, -0.25, 0.006, back + 1.05);

  // A pendant shade hanging from the ceiling, unlit, so there is a ceiling.
  const shadeCord = new Mesh(tracker.track(new CylinderGeometry(0.006, 0.006, 0.5, 4)), metal);
  shadeCord.position.set(0.2, shape.height - 0.25, -0.9);
  group.add(shadeCord);
  const shade = new Mesh(tracker.track(new CylinderGeometry(0.08, 0.2, 0.18, 18, 1, true)), standard(tracker, 0xd8cdb8, 0.8, { side: 2 }));
  shade.position.set(0.2, shape.height - 0.56, -0.9);
  group.add(shade);

  // The lamp on the floor is a lamp: a base and a shade round its bulb.
  const lampShade = new Mesh(tracker.track(new CylinderGeometry(0.11, 0.16, 0.2, 18, 1, true)), standard(tracker, 0xe8d8b8, 0.8, { side: 2, transparent: true, opacity: 0.85 }));
  lampShade.position.set(shape.lamp[0], shape.lamp[1] + 0.06, shape.lamp[2]);
  group.add(lampShade);
  add(new Mesh(tracker.track(new CylinderGeometry(0.07, 0.09, 0.16, 14)), standard(tracker, 0x6a5a48, 0.6)), shape.lamp[0], 0.08, shape.lamp[2]);

  // A light switch by the door, at hand height.
  add(new Mesh(box(0.08, 0.12, 0.015), paintedWood), 1.82, 1.2, back + 0.02);
  // A cushion on the carpet beside him, where he put it down.
  const cushion = new Mesh(soft(0.34, 0.1, 0.34, 0.04), throwCloth);
  cushion.rotation.y = 0.4;
  add(cushion, 0.95, 0.05, -0.55, 0.4);

}
