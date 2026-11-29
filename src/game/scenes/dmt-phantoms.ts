/**
 * Where the phantoms appear in the DMT thread, and how far each one gets.
 *
 * The owner's brief for these: elves, serpents and geometry, woven in, and
 * thickening "as the experience deepens". So the order is the depth:
 *
 * 1. **Geometry**, first and alone. In the room it is a diagram that comes up on
 *    the half-painted wall at about the point the carpet starts to breathe — a
 *    turning solid that flattens into Metatron's cube and back. Every phantom
 *    after it is born out of the same kind of turning solid.
 * 2. **The serpent**, once the room is properly coming apart: a column of
 *    hexagons lying across the carpet that, at the edge of vision, is something
 *    long with a diamond back, and under a direct look is a column of hexagons
 *    again.
 * 3. **The elf**, last and only at the very bottom of the fold: something small
 *    in the doorway, with two bright eyes on you, that is not there when you
 *    look straight at it.
 *
 * In hyperspace the same order runs again at a larger scale. Serpents wind
 * round the player as the place opens; a handful of the small ones arrive once
 * the watchers have noticed you, dart between places faster than the eye can
 * settle, always face you, and slip out of sight when stared at. A player who
 * met the watchers' regard finds the small ones bolder — they hold a direct look
 * for longer — and a player who looked away finds them nearer.
 *
 * Coming back (`dmt.sent-back`), the room runs the fold the other way, so the
 * phantoms leave in reverse: the elf in the doorway is the first thing to go and
 * the diagram on the wall is the last.
 *
 * Sources: `L-DMT-04` (the recurring forms), lore bible § 12.5 (suggestion, not
 * depiction). Nothing here is from `L-FRAN-09`.
 */
import type { Vector3 } from 'three';
import { Vector3 as V3 } from 'three';
import type { SceneContext } from '../scene';
import { phantom, ramp, type Phantom } from '../systems/phantoms';

/** How hard a direct look pushes a phantom back into geometry. 1 is all the way. */
const ROOM_GAZE_DISSOLVE = 0.85;

interface Watched {
  readonly phantom: Phantom;
  /** 0..1, smoothed: how squarely the player is looking at it. */
  gaze: number;
}

function smoothGaze(context: SceneContext, entry: Watched, centre: Vector3, degrees: number, delta: number): void {
  const looking = context.rig.isLookingAt(centre, degrees) ? 1 : 0;
  // Quicker to notice a look than to recover from one, so a glance is enough
  // to send it back into the pattern and it takes a moment to come out again.
  const rate = looking > entry.gaze ? 7 : 1.6;
  entry.gaze += (looking - entry.gaze) * (1 - Math.exp(-rate * delta));
}

export interface RoomPhantoms {
  update(delta: number, elapsed: number, depth: number): void;
  probe(): Record<string, number>;
}

/**
 * The room's phantoms. `depth` is the flat's own fold, 0 for an ordinary room
 * and 1 for one that has given way, so the phantoms can never get ahead of the
 * room they are in — plus, past 1, how long the room has stayed gone, which is
 * where the last of them arrive.
 */
export function roomPhantoms(context: SceneContext, anchors: { readonly doorframe: Vector3 }): RoomPhantoms {
  const rng = context.rng.stream('room-phantoms');

  // On the back wall left of the door, in the half the fresh paint has not
  // reached. Clear of the room's own turning solids, which hang in the middle.
  const glyph: Watched = {
    phantom: phantom(context.resources, rng, { kind: 'glyph', color: 0xffd9a8, accent: 0x9fe8ff, size: 0.03, line: 0.9 }),
    gaze: 0,
  };
  glyph.phantom.group.position.set(-1.25, 0.72, -2.66);
  glyph.phantom.group.scale.setScalar(1.3);
  context.scene.add(glyph.phantom.group);

  // Up the dark right-hand wall, above the lamp, head toward the far corner.
  // The first pass laid it across the carpet, where the carpet's own moving
  // pattern swallowed every line of it and the player's resting gaze sat on it.
  const serpent: Watched = {
    phantom: phantom(context.resources, rng, { kind: 'serpent', color: 0x6fe3c4, accent: 0xffe08a, size: 0.034, line: 1 }),
    gaze: 0,
  };
  const serpentHome = new V3(2.12, 1.45, -1.25);
  serpent.phantom.group.position.copy(serpentHome);
  // Body along local X, head at -X. Tilting it (Z) puts the head low; turning
  // it flat to the wall (Y = -90 degrees) sends the head toward the far wall,
  // where it is in frame, and the tail up toward the near corner. Both earlier
  // orientations put the head out of frame — once up in the ceiling corner,
  // once beside the camera — and two critics in a row saw "a hose".
  serpent.phantom.group.rotation.set(0, -Math.PI / 2, 0.42);
  serpent.phantom.group.scale.setScalar(3.1);
  context.scene.add(serpent.phantom.group);

  // The small ones. The first stands just inside the doorway, beside the
  // pencil marks, in front of the hall's dark plane (the opening is a painted
  // rectangle; the first pass stood it behind that and nothing could see it).
  // The other two only arrive once the room has gone and stays gone — in the
  // far left corner and beside the lamp — so the last beat keeps deepening
  // instead of holding still (blind critic, first pass: "gone is visually the
  // same as given-way").
  const elfSpots: { home: V3; from: number; to: number }[] = [
    // Centred in the opening, clear of the pencil marks it used to stand on.
    { home: new V3(anchors.doorframe.x + 0.46, 0.02, anchors.doorframe.z + 0.02), from: 0.7, to: 0.9 },
    { home: new V3(-1.85, 0.02, -2.05), from: 1.02, to: 1.14 },
    { home: new V3(1.85, 0.02, -1.95), from: 1.1, to: 1.24 },
  ];
  const elves = elfSpots.map((spot) => {
    const entry = {
      phantom: phantom(context.resources, rng, { kind: 'elf', color: 0xffa8e4, accent: 0x9ffff0, size: 0.034, line: 1.6 }),
      gaze: 0,
      hidden: 0,
      ...spot,
    };
    entry.phantom.group.position.copy(spot.home);
    entry.phantom.group.scale.setScalar(1.05);
    context.scene.add(entry.phantom.group);
    return entry;
  });

  // A second serpent, late, along the top of the back wall above the door —
  // the one place in the room that is in frame on a phone held upright.
  const lintelSerpent: Watched = {
    phantom: phantom(context.resources, rng, { kind: 'serpent', color: 0xb59cff, accent: 0xffe08a, size: 0.034, line: 1.2 }),
    gaze: 0,
  };
  lintelSerpent.phantom.group.position.set(0.85, 2.28, -2.62);
  lintelSerpent.phantom.group.rotation.set(0, 0, 0.04);
  lintelSerpent.phantom.group.scale.setScalar(2.4);
  context.scene.add(lintelSerpent.phantom.group);

  const scratch = new V3();

  /**
   * On a frame held upright the doorway elf stood half off the right edge.
   * Pull the right-hand ones toward the middle on a narrow frame, by as much as
   * the frame is narrower than square.
   */
  function narrowShift(home: V3): number {
    const narrowness = Math.max(0, 1 - context.camera.aspect);
    return home.x > 0.5 ? -0.55 * narrowness : home.x < -1 ? 0.6 * narrowness : 0;
  }

  return {
    update(delta, elapsed, depth) {
      // --- geometry ---------------------------------------------------------
      // Comes up with the carpet's breathing, resolves into the diagram on a slow
      // breath of its own, and thins as the room gives way to make room for the
      // others rather than competing with them.
      const glyphPresence = ramp(depth, 0.16, 0.42) * (1 - ramp(depth, 0.86, 1) * 0.45);
      glyph.phantom.setPresence(glyphPresence * 0.9);
      glyph.phantom.setResolve(ramp(depth, 0.22, 0.5) * (0.55 + 0.45 * Math.sin(elapsed * 0.37)));
      glyph.phantom.update(elapsed);

      // --- the serpents -----------------------------------------------------
      serpent.phantom.group.getWorldPosition(scratch);
      smoothGaze(context, serpent, scratch, 12, delta);
      // It surfaces and sinks on its own slow cycle; the look pushes it back.
      const surfacing = 0.5 + 0.5 * Math.sin(elapsed * 0.29 + 1.3);
      serpent.phantom.setPresence(ramp(depth, 0.44, 0.7));
      serpent.phantom.setResolve(
        ramp(depth, 0.5, 0.82) * (0.5 + 0.5 * surfacing) * (1 - serpent.gaze * ROOM_GAZE_DISSOLVE),
      );
      // It moves along itself, a hand's width either way, never going anywhere.
      serpent.phantom.group.position.z = serpentHome.z + Math.sin(elapsed * 0.11) * 0.15;
      serpent.phantom.update(elapsed);

      lintelSerpent.phantom.group.getWorldPosition(scratch);
      smoothGaze(context, lintelSerpent, scratch, 9, delta);
      lintelSerpent.phantom.setPresence(ramp(depth, 1.06, 1.2));
      lintelSerpent.phantom.setResolve(
        ramp(depth, 1.08, 1.26) * (0.55 + 0.45 * Math.sin(elapsed * 0.33)) * (1 - lintelSerpent.gaze * ROOM_GAZE_DISSOLVE),
      );
      lintelSerpent.phantom.group.position.x = 0.85 + Math.sin(elapsed * 0.09) * 0.12;
      lintelSerpent.phantom.update(elapsed);

      // --- the small ones ---------------------------------------------------
      for (const elf of elves) {
        // A tight cone: each sits off the line of a resting gaze, and it is
        // only a direct look that it will not stand.
        scratch.copy(elf.home).setY(0.5);
        smoothGaze(context, elf, scratch, 7, delta);
        // A direct look sends it out of sight; it comes back to peek.
        const ducking = elf.gaze > 0.5;
        elf.hidden += ((ducking ? 1 : 0) - elf.hidden) * (1 - Math.exp(-(ducking ? 9 : 0.8) * delta));
        elf.phantom.group.position.set(
          elf.home.x + narrowShift(elf.home) + elf.hidden * 0.5 * Math.sign(elf.home.x || 1),
          elf.home.y + Math.abs(Math.sin(elapsed * 2.3 + elf.home.x)) * 0.015,
          elf.home.z,
        );
        // Turned to you, and leaning in a little: attending, not standing about.
        elf.phantom.group.lookAt(context.camera.position.x, elf.home.y, context.camera.position.z);
        elf.phantom.group.rotateX(0.14);
        elf.phantom.setPresence(ramp(depth, elf.from, elf.to) * (1 - elf.hidden));
        elf.phantom.setResolve(
          ramp(depth, elf.from + 0.02, elf.to + 0.04) * (1 - elf.gaze * ROOM_GAZE_DISSOLVE),
        );
        elf.phantom.update(elapsed);
      }
    },
    probe() {
      const first = elves[0];
      return {
        glyphPresence: glyph.phantom.state.presence,
        glyphResolve: glyph.phantom.state.resolve,
        serpentPresence: serpent.phantom.state.presence,
        serpentResolve: serpent.phantom.state.resolve,
        secondSerpentPresence: lintelSerpent.phantom.state.presence,
        elfPresence: first?.phantom.state.presence ?? 0,
        elfResolve: first?.phantom.state.resolve ?? 0,
        elves: elves.filter((elf) => elf.phantom.state.presence > 0.05).length,
      };
    },
  };
}

export interface HyperspacePhantoms {
  /**
   * `depth` is how far in the player is, 0..1. `met` is the answer to "meet it
   * or look away", undefined until given.
   */
  update(delta: number, elapsed: number, depth: number, met: boolean | undefined): void;
  probe(): Record<string, number>;
}

interface Darter extends Watched {
  angle: number;
  height: number;
  radius: number;
  /** Where it is going, in the same terms. */
  toAngle: number;
  toHeight: number;
  toRadius: number;
  /** Wall-clock second at which it next moves of its own accord. */
  nextMove: number;
  /** Wall-clock second of its last move, so a held look sends it off once, not every frame. */
  lastMove: number;
  gap: [number, number];
}

interface Coil extends Watched {
  angle: number;
  speed: number;
  radius: number;
  height: number;
  tilt: number;
  phase: number;
}

/** Jewel tones, all inside the hyperspace grammar's gold-and-teal register. */
const ELF_TONES: readonly [number, number][] = [
  [0xffd27a, 0x3fe3cd],
  [0xff9fd8, 0xfff0a8],
  [0x8fe8ff, 0xffd27a],
  [0xc8a8ff, 0x9ffff0],
  [0xffe7b0, 0xff9fd8],
  [0x7fffd0, 0xffc8f0],
];

export function hyperspacePhantoms(context: SceneContext, grammar: { glow: number; accent: number }): HyperspacePhantoms {
  const rng = context.rng.stream('hyper-phantoms');

  const coils: Coil[] = [0, 1].map((index) => {
    const entry: Coil = {
      phantom: phantom(context.resources, rng, {
        kind: 'serpent',
        color: index === 0 ? grammar.accent : 0xb59cff,
        accent: grammar.glow,
        size: 0.075,
        line: 1.4,
      }),
      gaze: 0,
      angle: index * Math.PI + rng.range(-0.4, 0.4),
      speed: rng.range(0.05, 0.09) * (index === 0 ? 1 : -1),
      radius: rng.range(6, 7.5),
      // One above the eye line and one below, so they wind round the player on
      // different levels. At random heights the two could end up side by side,
      // heads level, both nosing toward the bright solid in the middle — which
      // round three of the blind critic read as sperm reaching an egg.
      height: index === 0 ? rng.range(1.2, 1.6) : rng.range(-1.9, -1.4),
      tilt: rng.range(-0.35, 0.35),
      phase: rng.range(0, Math.PI * 2),
    };
    entry.phantom.group.scale.setScalar(rng.range(7, 9));
    context.scene.add(entry.phantom.group);
    return entry;
  });

  const darters: Darter[] = ELF_TONES.map(([color, accent]) => {
    const angle = rng.range(0, Math.PI * 2);
    const height = rng.range(-1.1, 1.1);
    const radius = rng.range(3.4, 5.2);
    const entry: Darter = {
      // Brighter than the room's: the climax should not read quieter than the doorway.
      phantom: phantom(context.resources, rng, { kind: 'elf', color, accent, size: 0.045, line: 1.7 }),
      gaze: 0,
      angle,
      height,
      radius,
      toAngle: angle,
      toHeight: height,
      toRadius: radius,
      nextMove: rng.range(0.5, 2),
      lastMove: 0,
      gap: [rng.range(0.7, 1.1), rng.range(1.6, 2.6)],
    };
    entry.phantom.group.scale.setScalar(rng.range(1.15, 1.5));
    context.scene.add(entry.phantom.group);
    return entry;
  });

  const look = new V3();
  const scratch = new V3();

  /** Half the horizontal field of view, in radians, for the frame as it is now. */
  function halfWidth(): number {
    const camera = context.camera;
    return Math.atan(Math.tan((camera.fov * Math.PI) / 360) * camera.aspect);
  }

  /**
   * A new place to be: the edge of where the player is looking, measured
   * against the frame actually on screen. Not the centre, which is the one
   * place a phantom will not stand, and not outside the frame either. The
   * first pass sent them more than fifty degrees off the gaze, off a 16:9
   * screen entirely; the second used a fixed 22–41 degree band, which on a
   * phone held upright — about fifteen degrees either side — is still off it,
   * and round two of the blind critic found no elves in any phone frame of
   * hyperspace. Now the band is a fraction of the frame's own half-width, and
   * on a narrow frame they spread up and down instead.
   */
  function relocate(entry: Darter, elapsed: number, closer: boolean): void {
    context.rig.lookDirection(look);
    const lookAngle = Math.atan2(-look.z, look.x);
    const half = halfWidth();
    const narrow = half < 0.5;
    // Keep clear of where the others are going, in both directions, so they
    // never stack into a column (round two: "they overlap like a totem" — on a
    // phone the band is narrow and an angle-only check let them pile up).
    const radius = closer ? rng.range(2.6, 3.8) : rng.range(3.4, 5.4);
    // Vertical room is the frame's half-height at that distance, most of it.
    const reach = Math.tan((context.camera.fov * Math.PI) / 360) * radius * (narrow ? 0.7 : 0.45);
    let angle = lookAngle + half * 0.6;
    let height = 0;
    for (let tries = 0; tries < 10; tries += 1) {
      const side = rng.chance(0.5) ? 1 : -1;
      angle = lookAngle + side * half * rng.range(0.45, 0.85);
      height = rng.range(-reach, reach);
      const crowded = darters.some((other) => other !== entry
        && Math.abs(Math.atan2(Math.sin(other.toAngle - angle), Math.cos(other.toAngle - angle))) < half * 0.22
        // Wider than a whole figure, so one can never stand on another's head.
        && Math.abs(other.toHeight - height) < 1.8);
      if (!crowded) {
        break;
      }
    }
    entry.toAngle = angle;
    entry.toRadius = radius;
    entry.toHeight = height;
    entry.nextMove = elapsed + rng.range(entry.gap[0], entry.gap[1]);
    entry.lastMove = elapsed;
  }

  return {
    update(delta, elapsed, depth, met) {
      const centre = context.rig.position;

      // --- serpents: from about a fifth of the way in -----------------------
      const coilPresence = ramp(depth, 0.12, 0.42);
      context.rig.lookDirection(look);
      const lookAngle = Math.atan2(-look.z, look.x);
      const half = halfWidth();
      coils.forEach((coil, index) => {
        if (index === 0) {
          // The first one keeps to the edge of whatever is in view, swimming to
          // and fro across it — so a phone, with fifteen degrees either side,
          // still has a serpent in it (round three found none at that beat).
          const sweep = elapsed * 0.07 + coil.phase;
          coil.angle = lookAngle + half * 0.7 * Math.sin(sweep);
          coil.speed = Math.cos(sweep) >= 0 ? 0.07 : -0.07;
        } else {
          coil.angle += coil.speed * delta;
        }
        coil.phantom.group.position.set(
          centre.x + Math.cos(coil.angle) * coil.radius,
          centre.y + coil.height + Math.sin(elapsed * 0.2 + coil.phase) * 0.5,
          centre.z - Math.sin(coil.angle) * coil.radius - 1.2,
        );
        // Swimming round the player: the body lies along the direction of travel,
        // head first (the serpent's head is local -X).
        const heading = coil.speed > 0 ? coil.angle + Math.PI / 2 : coil.angle - Math.PI / 2;
        // Rolled steeply and changing, so the body reads as coiling through
        // the space rather than as an arrow aimed across it.
        coil.phantom.group.rotation.set(coil.tilt, heading + Math.PI, Math.sin(elapsed * 0.13 + coil.phase) * 0.6);
        coil.phantom.group.getWorldPosition(scratch);
        smoothGaze(context, coil, scratch, 22, delta);
        const surfacing = 0.5 + 0.5 * Math.sin(elapsed * 0.23 + coil.phase);
        coil.phantom.setPresence(coilPresence * 0.9);
        coil.phantom.setResolve(ramp(depth, 0.2, 0.6) * (0.6 + 0.4 * surfacing) * (1 - coil.gaze * 0.5));
        coil.phantom.update(elapsed);
      });

      // --- the small ones: once something has noticed you -------------------
      // From the moment something notices you, so the count only ever rises
      // across the entrance to hyperspace (critic: the first pass dipped there).
      const darterPresence = ramp(depth, 0.25, 0.95);
      // Met: bolder, they hold a look. Looked away: nearer, and they dart more.
      const dissolve = met === true ? 0.45 : 0.9;
      const closer = met === false;
      darters.forEach((entry, index) => {
        if (darterPresence <= 0) {
          entry.nextMove = elapsed + index * 0.3 + 0.5;
          return;
        }
        // Stared at, an unmet one is gone the moment the look lands; a met one
        // stays and lets itself be seen.
        const shy = entry.gaze > 0.55 && met !== true && elapsed - entry.lastMove > 0.6;
        if (elapsed >= entry.nextMove || shy) {
          relocate(entry, elapsed, closer);
        }
        // Rapid: most of a move happens in the first quarter second.
        const quick = 1 - Math.exp(-7.5 * delta);
        const turn = Math.atan2(Math.sin(entry.toAngle - entry.angle), Math.cos(entry.toAngle - entry.angle));
        entry.angle += turn * quick;
        entry.height += (entry.toHeight - entry.height) * quick;
        entry.radius += (entry.toRadius - entry.radius) * quick;
        // The faster it is moving, the less of it holds together.
        const moving = Math.min(1, Math.abs(turn) * 1.6);

        entry.phantom.group.position.set(
          centre.x + Math.cos(entry.angle) * entry.radius,
          centre.y + entry.height + Math.sin(elapsed * 3.1 + index) * 0.05,
          centre.z - Math.sin(entry.angle) * entry.radius - 1.2,
        );
        // Always turned to face you. They are attending, not milling about.
        entry.phantom.group.lookAt(context.camera.position);
        entry.phantom.group.rotateX(0.14);
        entry.phantom.group.getWorldPosition(scratch).setY(scratch.y + 0.35 * entry.phantom.group.scale.y);
        // The cone scales with the frame, or on a phone every place in it would
        // count as being stared at.
        smoothGaze(context, entry, scratch, Math.min(11, (halfWidth() * 180) / Math.PI * 0.35), delta);

        // Staggered arrivals, so they come one and two at a time.
        const arrival = ramp(darterPresence, index * 0.12, index * 0.12 + 0.45);
        entry.phantom.setPresence(arrival * (1 - entry.gaze * dissolve * 0.6));
        entry.phantom.setResolve(arrival * (1 - moving * 0.7) * (1 - entry.gaze * dissolve));
        entry.phantom.update(elapsed);
      });
    },
    probe() {
      const sum = (list: readonly Watched[], pick: (p: Phantom) => number): number =>
        list.reduce((best, entry) => Math.max(best, pick(entry.phantom)), 0);
      return {
        serpentPresence: sum(coils, (p) => p.state.presence),
        serpentResolve: sum(coils, (p) => p.state.resolve),
        elfPresence: sum(darters, (p) => p.state.presence),
        elfResolve: sum(darters, (p) => p.state.resolve),
        elves: darters.filter((entry) => entry.phantom.state.presence > 0.05).length,
      };
    },
  };
}
