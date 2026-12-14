import { PointLight, Vector3 } from 'three';
import type { SceneContext, SceneDefinition, SceneInstance } from '../scene';
import { Director, ease, type Beat } from '../systems/director';
import { choiceQueue } from '../systems/choice-queue';
import { moteField } from '../systems/forms';
import { recordUnlock } from '../systems/incarnation';
import { BED_CENTRE, buildBedroom } from '../systems/bedroom-set';
import { eyelids } from '../systems/eyelids';
import { exitOffers } from '../systems/exit-offers';
import { loadModel } from '../systems/models';
import coupleUrl from '../../assets/models/couple.glb?url';

/**
 * The special vignette: leaving the body on purpose, and coming back.
 *
 * Not a death. A man who has practised this goes to bed meaning to do it, and
 * the vignette walks the protocol the practice teaches (`L-OBE-01`..`L-OBE-05`):
 * ninety minutes of undisturbed sleep first; then coming up out of it without
 * moving, so the body stays asleep while he does not; the images at the edge of
 * sleep, watched and not followed; the weight of the body gone still around him;
 * the vibrations, let build; and then the turn — he rolls the other body, the
 * way you would turn over in bed, and it comes away from this one. He floats to
 * the ceiling, turns over, and sees two people asleep: her, and himself.
 *
 * From there, thought is travel (`L-OBE-08`). Five places are offered, each its
 * own scene in `out-of-body-journeys.ts`, and every one of them ends the same
 * way the practice says they do: the cord pulls, and he is back in the bed
 * (`L-OBE-06`). What he saw comes with him into the morning.
 *
 * Nothing in the vignette names a teacher, a book or a lecture; the research it
 * is built on is cited in research/lore-bible.md § 14, where it belongs.
 *
 * The player's look is the player's (`systems/camera-rig.ts`): the rig is only
 * ever aimed on a scene's first frame. That is why "he turns over and looks
 * down" is a scene change: `obe.protocol` ends with him against the ceiling,
 * still facing the window, and `obe.outside` opens on the turn.
 */

/** The shard each destination leaves, so the morning knows where he went. */
export const WENT = {
  someone: 'obe.went.someone-you-love',
  world: 'obe.went.another-world',
  time: 'obe.went.another-time',
  construct: 'obe.went.the-construct',
  halls: 'obe.went.halls-of-amenti',
} as const;

export type Destination = keyof typeof WENT;

/** Remember where he went tonight; the newest visit replaces any earlier one. */
export function rememberVisit(context: SceneContext, where: Destination): void {
  const shards = context.soul.shards.filter((shard) => !shard.startsWith('obe.went.'));
  shards.push(WENT[where]);
  context.soul.shards = shards;
}

function lastVisit(context: SceneContext): Destination | undefined {
  for (let i = context.soul.shards.length - 1; i >= 0; i -= 1) {
    const shard = context.soul.shards[i];
    for (const [key, value] of Object.entries(WENT)) {
      if (shard === value) {
        return key as Destination;
      }
    }
  }
  return undefined;
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

/** Breathing at about twelve a minute, on the wall clock. */
function breath(elapsed: number, phase = 0): number {
  return 0.5 + 0.5 * Math.sin((elapsed / 5) * Math.PI * 2 + phase);
}

// --- obe.protocol -------------------------------------------------------------

/**
 * About ninety seconds of authored time, and then the turn waits for the
 * player: rolling out is the one thing in the protocol only he can do.
 */
const PROTOCOL_BEATS: readonly Beat[] = [
  { id: 'lying-down', seconds: 9, caption: 'Eleven o’clock. First the body has to sleep: ninety minutes of it, undisturbed.' },
  { id: 'ninety-minutes', seconds: 14 },
  { id: 'awake', seconds: 11, caption: 'He comes up out of it and does not move. Not a finger. The body stays asleep. He does not.' },
  { id: 'pictures', seconds: 13, caption: 'Behind his eyelids the pictures start. He watches them and does not follow.' },
  { id: 'heavy', seconds: 11, caption: 'Then the weight. He could not move now if he tried, and he does not try.' },
  { id: 'vibrations', seconds: 14, caption: 'The vibrations come up out of his chest like a current. He lets them build until they are everywhere.' },
  { id: 'the-roll', seconds: 1, hold: true },
];

/** Where the clock reads at the start and at waking: 23:04, and ninety-eight minutes later. */
const BEDTIME = 23 * 60 + 4;
const WAKING = BEDTIME + 98;

/** Seconds the roll takes, from the pick to the ceiling. */
/**
 * The yaw for lying in bed looking down his body: `preferred`, turned toward
 * her, unless that loses the bedside clock off the edge of a narrow screen.
 * The clock running on is a beat of the protocol, and a phone held upright
 * shows about fifteen degrees either side (CLAUDE.md § Gotchas), so the view
 * turns just far enough to keep it in.
 */
function restingYaw(context: SceneContext, clock: Vector3, eye: Vector3, preferred: number): number {
  const halfWide = Math.atan(Math.tan((context.camera.fov * Math.PI) / 360) * context.camera.aspect);
  const toClock = Math.atan2(-(clock.x - eye.x), -(clock.z - eye.z));
  // Well inside the edge: at 0.8 the lamp beside the clock was cut in half.
  const margin = halfWide * 0.62;
  const off = toClock - preferred;
  if (Math.abs(off) <= margin) {
    return preferred;
  }
  return toClock - Math.sign(off) * margin;
}

/**
 * The two of them in the bed as the sculpted mesh, seen from inside him: the
 * same bed, the same duvet and the same two bodies as the view from the
 * ceiling. Built from primitives, the view down his own body read to a blind
 * critic as snow dunes, and nothing like the bed seen from above. His head is
 * cut away, since the eye is inside it. If the mesh fails to load, the
 * procedural sleepers stay.
 */
async function sleepersFromInside(context: SceneContext, room: ReturnType<typeof buildBedroom>): Promise<boolean> {
  const sleepers = await loadModel(context.resources, coupleUrl);
  if (!sleepers) {
    return false;
  }
  room.useGeneratedSleepers(sleepers);
  room.clipHisHead(true);
  return true;
}

/**
 * A faint light off the pillow round his head. Lying in the dark, the near
 * duvet faced away from every light in the room and filled the bottom of the
 * frame as a black lump; the eye adjusts more than that.
 */
function pillowFill(context: SceneContext, eye: Vector3): PointLight {
  // High above the pillow, so it fills evenly: close over it, it blew the
  // sheet beside his head out to a flat white plane.
  const light = new PointLight(0x8a9ac0, 0.3, 2.4, 2);
  light.position.copy(eye).add(new Vector3(0, 0.6, -0.3));
  context.scene.add(light);
  return light;
}

const ROLL_SECONDS = 4;
/**
 * After the roll he is carried up and, if the player does nothing, turns over
 * and looks down by himself this long after rolling. Without it nothing was
 * offered during the rise, and the gate's walk found a scene holding the
 * player with no way out in front of them.
 */
const LOOK_DOWN_SECONDS = 40;

export const obeProtocolScene: SceneDefinition = {
  id: 'obe.protocol',
  title: 'Journeys out of the body',
  exits: [{ id: 'out', label: 'Turn over and look down', to: 'obe.outside' }],
  async create(context: SceneContext): Promise<SceneInstance> {
    const room = buildBedroom(context);
    context.scene.add(room.group);
    room.showHim(false);
    room.showHer(true);
    room.setClock(BEDTIME);
    const sculpted = await sleepersFromInside(context, room);
    const eye = room.anchors.eye;
    const lids = eyelids(context.resources);
    context.scene.add(lids.mesh);

    const director = new Director(PROTOCOL_BEATS);
    director.onBeat((beat) => {
      if (beat.caption !== undefined) {
        context.captions.show(beat.caption, 9);
      }
    });
    const choices = choiceQueue(context);

    context.rig.setMode('embodied');
    context.rig.position.copy(eye);
    // Down the length of his own body under the duvet to the window, turned a
    // little toward her: square on, she was out of the frame and he seemed to
    // be alone in the bed.
    const restYaw = restingYaw(context, room.anchors.clock, eye, -0.3);
    context.rig.orient(restYaw, -0.25);
    pillowFill(context, eye);
    context.rig.setSway(0.25);
    context.rig.setRoll(0);
    context.rig.setPulse(0);

    const grade = context.post.grade;
    grade.drain = 0.3;
    grade.grain = 0.07;
    grade.vignette = 0.42;
    grade.aberration = 0.001;
    grade.distortion = 0.015;
    grade.exposure = 1.5;
    grade.washColor = [0.85, 0.9, 1];
    grade.washAmount = 0;
    grade.smear = 0;
    context.post.setBloom(0.55, 0.6, 0.55);

    context.audio.room(0.14, 520);
    context.audio.drone(0.06, 44, 4);
    context.audio.heartbeat(false);

    let asked = false;
    let side: -1 | 1 | undefined;
    let rolledAt: number | undefined;
    let offered = false;
    let rise = 0;
    let vibration = 0;
    const start = new Vector3().copy(eye);
    const ceiling = new Vector3();
    // The moonlight on the bed, thrown back up: the only light the ceiling
    // gets at night. Without it, the last seconds of the rise, facing the
    // plaster from a hand's breadth away, were a black frame.
    const bounce = new PointLight(0x8f9cc0, 0, 6, 2);
    context.scene.add(bounce);

    function roll(which: -1 | 1, now: number): void {
      if (side !== undefined) {
        return;
      }
      side = which;
      rolledAt = now;
      // Left is off the edge of the bed; right is toward her, and through.
      // A few inches under the plaster, so it is in the near field.
      ceiling.set(eye.x + which * 0.32, 2.46, eye.z - 0.55);
      context.captions.show(
        which < 0
          ? 'He rolls to his left, out over the edge of the bed, and does not land. He keeps going, up.'
          : 'He rolls to his right, toward her, through her without touching, and up.',
        9,
      );
      context.soul.will = clamp01(context.soul.will + 0.1);
      choices.answered();
      release.set([
        {
          kind: 'timed-release',
          exitId: 'out',
          label: `he turns over and looks down by himself ${String(LOOK_DOWN_SECONDS)}s after the roll`,
        },
      ]);
    }

    const release = exitOffers.source('obe.protocol rise');
    let released = false;

    let now = 0;
    return {
      update(delta, elapsed) {
        now = elapsed;
        // Wall-clock, never accumulated deltas (CLAUDE.md § Gotchas).
        if (rolledAt !== undefined && !released && elapsed - rolledAt >= LOOK_DOWN_SECONDS) {
          released = true;
          release.take('out');
        }
        director.updateTo(elapsed);
        const { beat, t } = director.state;
        room.update(delta, elapsed);
        room.breathe(breath(elapsed));

        // The clock: still for the first beat, then the ninety minutes run.
        // Most of it run off early in the beat: eased over the whole beat, the
        // frame a player sees mid-beat read twenty minutes, not ninety.
        const sleeping = beat.id === 'ninety-minutes' ? ease.out(clamp01(t * 1.6)) : beat.id === 'lying-down' ? 0 : 1;
        room.setClock(BEDTIME + (WAKING - BEDTIME) * sleeping);

        // The eyes: shut for the sleep (the room glimmering through as the
        // night turns), open on waking, shut again for the pictures, open for
        // the weight, shut for the vibrations.
        const closed = beat.id === 'lying-down'
          ? ease.inOut(clamp01((t - 0.5) * 2)) * 0.7
          : beat.id === 'ninety-minutes'
            ? 0.7 - Math.sin(t * Math.PI) * 0.25
            : beat.id === 'awake'
              ? 0.7 * (1 - ease.out(clamp01(t * 3)))
              : beat.id === 'pictures'
                ? ease.inOut(clamp01(t * 2.5))
                : beat.id === 'heavy'
                  ? 0.92 * (1 - ease.out(clamp01(t * 3))) + 0.12
                  : beat.id === 'vibrations'
                    ? 0.12 + ease.inOut(clamp01(t * 2)) * 0.6
                    : 0.72;
        const pictures = beat.id === 'pictures' ? ease.inOut(clamp01(t * 1.6)) : beat.id === 'heavy' ? 0.25 * (1 - t) : 0;
        vibration = beat.id === 'vibrations' ? ease.in(clamp01(t * 1.3)) : beat.id === 'the-roll' ? 1 : 0;
        if (rolledAt !== undefined) {
          rise = clamp01((elapsed - rolledAt) / ROLL_SECONDS);
          vibration *= 1 - ease.out(clamp01(rise * 2.5));
        }
        const out = ease.inOut(rise);
        // From the ceiling the light fitting is a black disc in his face.
        room.showFitting(rise < 0.6);
        lids.set({ closed: closed * (1 - out), pictures, vibration });
        lids.update(elapsed, context.camera);

        // The weight: the frame closing in, the pillow taking him a little deeper.
        const weight = beat.id === 'heavy' ? ease.inOut(t) : beat.id === 'vibrations' || beat.id === 'the-roll' ? 1 : 0;
        // Heavy, the frame closes in like a tunnel; the vibrations open it a
        // little again, and are not swallowed in the dark.
        const tunnel = beat.id === 'heavy' ? ease.inOut(t) * 1.25 : weight * 0.55;
        grade.vignette = 0.42 + tunnel * (1 - out);
        grade.exposure = 1.5 - weight * (beat.id === 'heavy' ? 0.35 : 0.12) * (1 - out);
        grade.aberration = 0.001 + vibration * 0.008;
        grade.distortion = 0.015 + vibration * 0.05 + weight * 0.04 * (1 - out);

        // The vibration shakes the view itself: small, fast, everywhere.
        const shake = vibration * 0.006 * (1 - out);
        const jitter = new Vector3(
          Math.sin(elapsed * 71.3) * shake,
          Math.sin(elapsed * 83.1 + 1.3) * shake - weight * 0.1 * (1 - out),
          Math.sin(elapsed * 67.7 + 2.1) * shake,
        );

        // The roll and the rise: turned over in the air, carried up to the ceiling.
        if (side !== undefined) {
          context.rig.position.lerpVectors(start, ceiling, out).add(jitter);
          // Turned over sideways, and up: by the top he is pressed to the
          // plaster, a sliver of it right over the top edge of the frame, and
          // looking down along the room at the bed below. Facing the ceiling
          // squarely, the frame held a few inches of blank plaster and read as
          // black; with the ceiling out ahead as a plane, he read as standing
          // on a ladder; and a roll past a quarter turn read on a phone as a
          // broken frame. The lens opens as he rises, which is what lets the
          // ceiling and the bed share the frame.
          context.rig.setRoll(side * Math.sin(out * Math.PI) * 0.9);
          context.rig.orient(restYaw, -0.25 - out * 0.45);
          context.rig.setFov(60 + out * 34);
          if (sculpted) {
            // Out of his head: it is there again, on the pillow below.
            room.clipHisHead(rise < 0.2);
          }
          bounce.position.set(ceiling.x, 1.3, ceiling.z - 0.9);
          bounce.intensity = out * 2.4;
          grade.exposure = 1.5 + Math.sin(out * Math.PI) * 0.7;
          // No smear: on a slow frame it left the room printed two and three
          // times over, which read as a rendering fault, not as movement.
          grade.smear = 0;
          grade.drain = 0.3 + out * 0.25;
        } else {
          context.rig.position.copy(eye).add(jitter);
          // The colour goes out of the room as the weight comes on.
          grade.drain = 0.3 + (beat.id === 'heavy' ? ease.inOut(t) * 0.45 : 0);
        }

        context.audio.drone(0.06 + weight * 0.08 + vibration * 0.12, 44 - weight * 8, 4 + vibration * 10);
        context.audio.ring(vibration * 0.16, 140 + vibration * 60);
        context.audio.shimmer(out * 0.25);

        if (beat.id === 'the-roll' && !asked) {
          asked = true;
          choices.enqueue(() => ({
            title: 'Roll out.',
            body:
              'Not the body. He leaves that exactly where it is. He rolls the other one, the '
              + 'way you would turn over in bed, and lets it keep going.',
            actions: [
              { id: 'left', label: 'Roll to the left', onPick: () => { roll(-1, now); } },
              { id: 'right', label: 'Roll to the right', onPick: () => { roll(1, now); } },
            ],
            hint: 'Either way works. The practice says only: do not use the body to do it.',
          }));
        }

        if (rise >= 1 && !offered) {
          offered = true;
          context.captions.show('He is lying against the ceiling. Below him, someone is breathing.', 9);
          choices.enqueue(() => ({
            title: 'He is out.',
            body: 'The plaster is an inch from his face. Behind him, down there, is the bed.',
            actions: [{ id: 'out', label: 'Turn over and look down', exit: 'out' }],
          }));
        }
      },
      probe() {
        return {
          closed: lids.state.closed,
          pictures: lids.state.pictures,
          vibration: lids.state.vibration,
          atlas: lids.state.atlas,
          rolled: side === undefined ? 0 : 1,
          side: side ?? 0,
          rise,
          generated: sculpted ? 1 : 0,
        };
      },
      beat() {
        const state = director.state;
        return { id: state.beat.id, index: state.index, t: state.t, finished: state.finished };
      },
      advance() {
        director.advance();
      },
    };
  },
};

// --- obe.outside --------------------------------------------------------------

const OUTSIDE_BEATS: readonly Beat[] = [
  { id: 'turned', seconds: 9, caption: 'He turns over in the air and looks down. There are two people asleep in the bed.' },
  { id: 'two', seconds: 10, caption: 'One of them is her. The other one is him.' },
  { id: 'the-cord', seconds: 10, caption: 'A thread of light runs up out of the sleeping chest. Out of his chest. Up to him.' },
  { id: 'thought', seconds: 8, caption: 'Out here, to think of a place is to be there.' },
  { id: 'where', seconds: 1, hold: true },
];

export const obeOutsideScene: SceneDefinition = {
  id: 'obe.outside',
  title: 'Two people asleep',
  discarnate: true,
  exits: [
    { id: 'someone', label: 'His brother, three hundred miles away', to: 'obe.someone-you-love' },
    { id: 'world', label: 'Another world', to: 'obe.another-world' },
    { id: 'time', label: 'Another time', to: 'obe.another-time' },
    { id: 'construct', label: 'Out past the edge of everything', to: 'obe.the-construct' },
    { id: 'halls', label: 'The Halls of Amenti, where everything is kept', to: 'obe.halls-of-amenti' },
  ],
  async create(context: SceneContext): Promise<SceneInstance> {
    const room = buildBedroom(context);
    context.scene.add(room.group);
    room.showHim(true);
    room.showHer(true);
    room.showFitting(false);
    room.setClock(WAKING + 3);
    // Seen from outside, the two of them are the sculpted mesh made for this
    // scene: from up here the procedural sleepers read as dolls. If it fails
    // to load, the procedural ones stay.
    const sleepers = await loadModel(context.resources, coupleUrl);
    if (sleepers) {
      room.useGeneratedSleepers(sleepers);
    }

    // The room as it is with no eyes: the same, and lit from everywhere a little.
    // Few, small, and kept low over the bed: a cloud of them round the camera
    // bloomed into a white blob over the whole view.
    const motes = moteField(context.resources, context.rng.stream('obe-room'), {
      count: 160,
      radius: 1.0,
      color: 0xbcd0ff,
      size: 0.012,
    });
    motes.points.position.copy(BED_CENTRE).add(new Vector3(0, 0.5, 0.2));
    context.scene.add(motes.points);

    const director = new Director(OUTSIDE_BEATS);
    director.onBeat((beat) => {
      if (beat.caption !== undefined) {
        context.captions.show(beat.caption, 9);
      }
    });
    const choices = choiceQueue(context);

    /**
     * Against the ceiling, looking almost straight down at the bed, the turn
     * already made. From lower and further back, along the bed, the blind
     * critic read the two of them as sitting up against the headboard; from
     * above, lying down is the only reading. The pillows are at the top of
     * the frame on every screen: a phone view turned a quarter read as a
     * broken, sideways image. A phone held upright is too narrow to hold both
     * of them at this height, so its lens is widened until both pillows fit
     * across it (CLAUDE.md § Gotchas: framing from the live camera).
     */
    const upright = context.camera.aspect < 1;
    const yaw = Math.PI;
    const pitch = upright ? -1.4 : -1.25;
    // Low enough on a wide screen that the frame holds the bed and not the
    // furniture round it, whose tops from above read as broken geometry.
    const eyeHeight = upright ? 2.36 : 2.0;
    const target = new Vector3(upright ? -0.02 : 0.02, 0.75, upright ? 0.95 : 1.1);
    const back = (eyeHeight - target.y) / Math.tan(-pitch);
    const forward = new Vector3(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));
    const level = new Vector3(forward.x, 0, forward.z).normalize();
    const eye = target.clone().addScaledVector(level, -back);
    eye.y = eyeHeight;
    const distance = eye.distanceTo(target);
    // On a phone, both heads, with a margin, across the narrow side.
    const lens = upright ? Math.min(92, (2 * Math.atan(1.0 / distance / context.camera.aspect) * 180) / Math.PI) : 60;
    context.rig.setFov(lens);
    context.rig.setMode('embodied');
    context.rig.position.copy(eye);
    context.rig.orient(yaw, pitch);
    context.rig.setSway(0.4);
    context.rig.setRoll(0);
    context.rig.setPulse(0);
    // His own light, which shows the soul's state, is kept in the lower corner
    // of the view over his own legs: in its usual place, below and ahead of
    // the eye, a downward look put it on the bed over the two of them, and at
    // the middle of the bottom edge it washed out the duvet under the caption.
    // The cord runs up to it.
    const right = new Vector3().crossVectors(forward, new Vector3(0, 1, 0)).normalize();
    const screenUp = new Vector3().crossVectors(right, forward).normalize();
    // Near the eye, so it is big, soft and cut by the frame's edge: further
    // out, it sat on the duvet like a lamp left lying on the blanket.
    const reach = 0.55;
    const tanHalf = Math.tan((lens * Math.PI) / 360);
    const anchor = eye.clone()
      .addScaledVector(forward, reach)
      .addScaledVector(screenUp, -tanHalf * reach * (upright ? 0.8 : 0.85))
      .addScaledVector(right, tanHalf * context.camera.aspect * reach * (upright ? 0.75 : 0.9));
    const cordEnd = anchor.clone();

    const grade = context.post.grade;
    grade.drain = 0.5;
    grade.grain = 0.05;
    grade.vignette = 0.3;
    grade.aberration = 0.003;
    grade.distortion = 0.03;
    grade.exposure = 1.3;
    grade.washColor = [0.8, 0.88, 1];
    grade.washAmount = 0.05;
    grade.smear = 0;
    // Restrained: his own glow rides below the eye and a downward look finds
    // it, and at full bloom it washed out the two of them in the bed.
    context.post.setBloom(0.5, 0.5, 0.72);

    context.audio.room(0.05, 300);
    context.audio.drone(0.12, 52, 9);
    context.audio.shimmer(0.22);
    context.audio.ring(0.04, 2400);
    context.audio.heartbeat(false);

    let asked = false;
    return {
      update(delta, elapsed) {
        director.updateTo(elapsed);
        const { beat, t } = director.state;
        room.update(delta, elapsed);
        room.breathe(breath(elapsed));
        motes.drift(delta, elapsed);

        // Not there until the beat that names it.
        const cord = beat.id === 'turned' || beat.id === 'two' ? 0 : beat.id === 'the-cord' ? 0.3 + ease.inOut(t) * 0.7 : 1;
        room.setCord(cordEnd, cord);

        if (beat.id === 'where' && !asked) {
          asked = true;
          choices.enqueue(() => ({
            title: 'Where?',
            body: 'He only has to think of it. The cord will bring him back; it always does.',
            actions: [
              { id: 'someone', label: 'His brother, three hundred miles away', exit: 'someone' },
              { id: 'world', label: 'Another world', exit: 'world' },
              { id: 'time', label: 'Another time', exit: 'time' },
              { id: 'construct', label: 'Out past the edge of everything', exit: 'construct' },
              { id: 'halls', label: 'The Halls of Amenti, where everything is kept', exit: 'halls' },
            ],
          }));
        }
      },
      probe() {
        const chest = room.anchors.chest;
        return { pitch, distance, generated: sleepers ? 1 : 0, chestX: chest.x, chestY: chest.y, chestZ: chest.z };
      },
      spiritAnchor() {
        return anchor;
      },
      beat() {
        const state = director.state;
        return { id: state.beat.id, index: state.index, t: state.t, finished: state.finished };
      },
      advance() {
        director.advance();
      },
    };
  },
};

// --- obe.return -----------------------------------------------------------------

const RETURN_BEATS: readonly Beat[] = [
  { id: 'back', seconds: 4, caption: 'Back. All at once, like missing a step in the dark.' },
  { id: 'morning', seconds: 14 },
  { id: 'kept', seconds: 12 },
  { id: 'onward', seconds: 1, hold: true },
];

/** What comes back with him, by where he went. */
const MORNING: Record<Destination | 'none', { readonly caption: string; readonly kept: string }> = {
  someone: {
    caption: 'At ten past six his phone lights up. His brother: “Fell asleep on the sofa with the telly on. Dreamt you were stood in the room. 2:14, I looked.”',
    kept: 'He did not tell him about the clock on the cable box. He did not have to.',
  },
  world: {
    caption: 'There is one sun coming up behind the curtains. For a moment that looks wrong. There should be two.',
    kept: 'He lies there and lets the room be the size it is.',
  },
  time: {
    caption: 'There is no sand on him. He checks anyway: the sheets, his hands, the floor by the bed.',
    kept: 'Four and a half thousand years, and it took less time than the kettle will.',
  },
  halls: {
    caption: 'He wakes knowing more than he did when he lay down, and cannot have said what. It is going already, the way a dream goes.',
    kept: 'Not all of it. Somewhere a boy is holding the string of a red kite. He will ring his brother today.',
  },
  construct: {
    caption: 'The ceiling is where it was. He knows now it is not the only one.',
    kept: 'Beside him she turns over, and he does not wake her to tell her. Not yet.',
  },
  none: {
    caption: 'The ceiling is where it was, and so is he.',
    kept: 'He lies there and lets the morning come.',
  },
};

const RETURN_MEMORY = 'obe.the-way-out';
const RETURN_WISDOM = 'That the body is somewhere you live, not something you are.';

export const obeReturnScene: SceneDefinition = {
  id: 'obe.return',
  title: 'Back in the body',
  exits: [{ id: 'live-on', label: 'Back into the life', to: 'vignette-select' }],
  async create(context: SceneContext): Promise<SceneInstance> {
    const room = buildBedroom(context);
    context.scene.add(room.group);
    room.showHim(false);
    room.showHer(true);
    const sculpted = await sleepersFromInside(context, room);
    const eye = room.anchors.eye;
    // Falling in from above, the head is still there to fall into; it is cut
    // away as he arrives.
    room.clipHisHead(false);
    const went = lastVisit(context) ?? 'none';
    const morning = MORNING[went];

    const director = new Director(RETURN_BEATS);
    const choices = choiceQueue(context);

    context.rig.setMode('embodied');
    context.rig.position.copy(eye).add(new Vector3(0, 1.4, -0.4));
    // Toward her as the protocol looked, and a little higher: at -0.3, once the
    // morning lit it, the bottom sheet showed as a pale strip under the
    // duvet's edge along the bottom of the frame.
    context.rig.orient(restingYaw(context, room.anchors.clock, eye, -0.3), -0.2);
    pillowFill(context, eye);
    context.rig.setSway(0.3);
    context.rig.setRoll(0);
    context.rig.setPulse(0);

    const grade = context.post.grade;
    grade.drain = 0.2;
    grade.grain = 0.06;
    grade.vignette = 0.36;
    grade.aberration = 0.002;
    grade.distortion = 0.02;
    grade.exposure = 1.45;
    grade.washColor = [1, 0.92, 0.82];
    grade.washAmount = 0;
    grade.smear = 0;
    context.post.setBloom(0.6, 0.6, 0.55);

    context.audio.room(0.16, 900);
    context.audio.drone(0.05, 48, 3);
    context.audio.heartbeat(true, 96, 0.4);

    let recorded = false;
    let asked = false;
    let captioned = '';
    const show = (id: string, text: string): void => {
      if (captioned !== id) {
        captioned = id;
        context.captions.show(text, 11);
      }
    };
    return {
      update(delta, elapsed) {
        director.updateTo(elapsed);
        const { beat, t } = director.state;
        room.update(delta, elapsed);
        room.breathe(breath(elapsed, 1.7));

        // Falling back in: from the ceiling to the pillow in a second and a
        // half, then the jolt the body gives as it takes him back.
        const fall = beat.id === 'back' ? ease.in(clamp01(t * 2.6)) : 1;
        context.rig.position.lerpVectors(
          new Vector3().copy(eye).add(new Vector3(0, 1.4, -0.4)),
          eye,
          fall,
        );
        if (sculpted) {
          room.clipHisHead(fall > 0.85);
        }
        const jolt = beat.id === 'back' ? Math.max(0, 1 - Math.abs(t * 4 - 1.8)) : 0;
        context.rig.setPulse(jolt);

        // Morning.
        const dawn = beat.id === 'back' ? 0.15 : beat.id === 'morning' ? 0.15 + ease.inOut(t) * 0.85 : 1;
        // Lower as the light comes up, or the navy duvet washes out to grey.
        grade.exposure = 1.45 - dawn * 0.25 + jolt * 0.8;
        room.setDawn(dawn);
        room.setClock(6 * 60 + 2 + dawn * 10);
        grade.washAmount = dawn * 0.06;
        context.audio.heartbeat(true, 96 - dawn * 30, 0.4 - dawn * 0.25);
        room.setPhone(went === 'someone' && beat.id !== 'back' ? Math.min(1, dawn * 1.4) : 0);

        if (beat.id === 'morning') {
          show('morning', morning.caption);
        } else if (beat.id === 'kept') {
          show('kept', morning.kept);
        }

        // He went, and he came back: kept whatever he decides next.
        if (!recorded && beat.id !== 'back') {
          recorded = true;
          context.soul.harmony += 1;
          context.soul.will = 1;
          context.soul.attachment = clamp01(Math.min(context.soul.attachment, 0.1));
          if (!context.soul.shards.includes(RETURN_MEMORY)) {
            context.soul.shards.push(RETURN_MEMORY);
          }
          recordUnlock(RETURN_MEMORY, RETURN_WISDOM);
        }

        if (beat.id === 'onward' && !asked) {
          asked = true;
          choices.enqueue(() => ({
            title: 'Morning.',
            body: 'The body gets up, the way it does every day. He knows now what is getting it up.',
            actions: [{ id: 'live-on', label: 'Back into the life', exit: 'live-on' }],
          }));
        }
      },
      probe() {
        return { dawn: beatDawn(director.state.beat.id), went: went === 'none' ? 0 : Object.keys(WENT).indexOf(went) + 1, generated: sculpted ? 1 : 0 };
      },
      beat() {
        const state = director.state;
        return { id: state.beat.id, index: state.index, t: state.t, finished: state.finished };
      },
      advance() {
        director.advance();
      },
    };
  },
};

function beatDawn(id: string): number {
  return id === 'back' ? 0 : id === 'morning' ? 0.5 : 1;
}
