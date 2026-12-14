import { Color } from 'three';
import { setU } from '../systems/glsl';
import type { SceneContext, SceneDefinition, SceneInstance } from '../scene';
import { GRAMMAR } from '../systems/palette';
import { airShell, moteField, volumetricGlow } from '../systems/forms';
import { Overlay } from '../systems/overlay';

/**
 * Content notes, then the one death this slice offers.
 *
 * Content notes appear before play (CLAUDE.md § Content rules), and they are the
 * first thing the game says, so they are plain and specific rather than a wall of
 * boilerplate. The field behind them is already the game's register: dark, slow,
 * a little alive.
 */

function quietField(context: SceneContext, grammarName: 'living' | 'dying'): {
  update: (delta: number, elapsed: number) => void;
} {
  const grammar = GRAMMAR[grammarName];
  const air = airShell(context.resources, {
    radius: 60,
    ground: grammar.ground,
    glow: 0x4a4270,
    density: 1,
  });
  context.scene.add(air.mesh);

  // Enough, and bright enough, to be a field the eye can rest in. The previous
  // values rendered as pure black with no lit pixel anywhere in frame.
  const motes = moteField(context.resources, context.rng.stream('motes'), {
    count: 1400,
    radius: 11,
    color: grammar.glow,
    size: 0.3,
  });
  context.scene.add(motes.points);

  // A slow body of light off to one side. Without it the field has no lit pixel
  // anywhere and the front matter is text on black — which is both a failed
  // visibility check and an undesigned first impression.
  const presence = volumetricGlow(context.resources, {
    radius: 7.5,
    color: grammar.glow,
    intensity: 1.5,
    softness: 2.2,
  });
  presence.mesh.position.set(4.2, -0.8, -9);
  context.scene.add(presence.mesh);

  const far = volumetricGlow(context.resources, {
    radius: 11,
    color: 0x8f7bf0,
    intensity: 0.9,
    softness: 2.6,
  });
  far.mesh.position.set(-6.5, 1.8, -13);
  context.scene.add(far.mesh);

  context.camera.position.set(0, 0, 0);
  context.rig.setMode('embodied');
  context.rig.orient(0, 0.04);
  context.rig.setSway(0.35);
  context.rig.setPulse(0);
  context.rig.setRoll(0);
  context.rig.position.set(0, 0, 0);

  context.post.setBloom(grammar.bloom * 0.8, 0.6, 0.7);
  const grade = context.post.grade;
  grade.drain = grammar.drain;
  grade.grain = grammar.grain;
  grade.vignette = 0.5;
  grade.aberration = 0.0014;
  grade.distortion = 0.025;
  grade.exposure = 1.15;
  grade.washAmount = 0;
  grade.smear = 0;

  return {
    update(delta, elapsed) {
      setU(air.material, 'uTime', elapsed);
      motes.drift(delta, elapsed);
      motes.points.rotation.y = elapsed * 0.012;
      presence.update(elapsed, context.camera);
      far.update(elapsed, context.camera);
    },
  };
}

export const contentNotesScene: SceneDefinition = {
  id: 'content-notes',
  title: 'Before you begin',
  exits: [{ id: 'begin', label: 'Begin', to: 'vignette-select' }],
  create(context: SceneContext): SceneInstance {
    const field = quietField(context, 'dying');
    let overlay: Overlay | undefined;

    // The notes describe what the slice actually contains, not every vignette
    // the finished game plans. Promising content that is not here would be the
    // same failure as hiding content that is.
    overlay = new Overlay({
      title: 'Seed of Samsara',
      body:
        'This is a game about dying and what might come after. It is quiet, slow, and '
        + 'meant to be played with sound on. This slice contains three deaths — and one of '
        + 'them you survive.',
      list: [
        'A death from a heart attack, shown from inside the body.',
        // Vignette 6's note. Specific about what the vignette contains, and
        // specific about what it refuses, because for this one the refusals are
        // the thing a player may actually want to know before they start
        // (CLAUDE.md § Content rules).
        'A soldier is shot and dies in a war, shown from inside his own perception. There is no wound and '
          + 'no blood, and his body is never shown. Whoever fired is never seen, named or placed; no weapon '
          + 'is fired on screen; no war, country or side is named; and the vignette passes no verdict.',
        'Death is conveyed through perception — time slowing, sound dropping away, colour draining. There is no gore.',
        'A psychedelic experience, shown from inside it, in which you may be sent back. '
          + 'The experience only: nothing is obtained, prepared or taken on screen or in text, and no '
          + 'substance, quantity or method is named.',
        'A life review in which you feel a moment of your life as another person felt it.',
        // The special vignette. Sleep paralysis frightens some people; say so,
        // and say what the vignette does not contain.
        'Leaving the body during sleep: sleep paralysis, heaviness, vibration and a roaring sound, shown '
          + 'from inside. No threatening presence appears. He travels and comes back unharmed.',
        // The birth at the end of the loop. The notes say what it contains and,
        // as with vignette 6, what it refuses — the refusals are the part a
        // player may actually want to know in advance (CLAUDE.md § Content rules).
        'A birth, at the end of a run, experienced from the inside by the child being born: '
          + 'enclosure, pressure, and arriving in a room. It is perception only — no anatomy, no '
          + 'nudity, nothing clinical or explicit, and no body is shown. The mother is present as '
          + 'warmth, a heartbeat, a voice and a blurred face.',
        'Low, slow light. Bloom, a brief vertical smear at the moment of death, and in one vignette '
          + 'fast-moving geometric pattern and strong colour.',
      ],
      actions: [
        {
          id: 'begin',
          label: 'Begin',
          exit: 'begin',
          onPick: () => {
            // The audio context starts on this gesture, which is the first one
            // the player makes (CLAUDE.md § Gotchas).
            context.audio.start();
          },
        },
      ],
      hint: 'Drag, or use the arrow keys, to look around. There is nothing to fail.',
    });
    overlay.focusFirst();

    context.resources.onDispose(() => {
      overlay?.dispose();
      overlay = undefined;
    });

    return {
      update(delta, elapsed) {
        field.update(delta, elapsed);
      },
    };
  },
};

export const vignetteSelectScene: SceneDefinition = {
  id: 'vignette-select',
  title: 'Choose a death',
  exits: [
    { id: 'heart-attack', label: 'The heart attack', to: 'death.heart-attack' },
    // Vignette 6. Named for the place and the person rather than for the war,
    // because there is no war to name (CLAUDE.md § Content rules).
    { id: 'soldier', label: 'The ditch at the edge of the orchard', to: 'death.soldier' },
    // Vignette 7, the edge case: the one death the player can survive
    // (GAME_BRIEF.md § Act 1).
    { id: 'dmt', label: 'Smoke DMT', to: 'death.dmt' },
    // The special vignette: not a death at all.
    { id: 'out-of-body', label: 'Leave the body on purpose', to: 'obe.protocol' },
  ],
  create(context: SceneContext): SceneInstance {
    const field = quietField(context, 'living');
    let overlay: Overlay | undefined;

    context.audio.room(0.2, 420);
    context.audio.drone(0.1, 48);

    overlay = new Overlay({
      // Four ways across, and the owner's word that the fourth is the last:
      // nothing here promises vignettes that will not come.
      title: 'Choose how you go.',
      body:
        'An ordinary evening, and a heart that stops. A fourth morning in a ditch at the edge '
        + 'of somebody’s orchard. The edge case: the one death you can come back from. And the '
        + 'last, which you go into on purpose: a man who goes to bed meaning to leave his body, '
        + 'and does — the way those who practise it say anyone can, to see while living what '
        + 'dying is.',
      actions: [
        {
          id: 'heart-attack',
          label: 'The heart attack',
          exit: 'heart-attack',
          onPick: () => {
            context.audio.start();
          },
        },
        {
          id: 'soldier',
          label: 'The ditch at the edge of the orchard',
          exit: 'soldier',
          onPick: () => {
            context.audio.start();
          },
        },
        {
          id: 'dmt',
          label: 'Smoke DMT',
          exit: 'dmt',
          onPick: () => {
            context.audio.start();
          },
        },
        {
          id: 'out-of-body',
          label: 'Leave the body on purpose',
          exit: 'out-of-body',
          onPick: () => {
            context.audio.start();
          },
        },
      ],
    });
    overlay.focusFirst();

    context.resources.onDispose(() => {
      overlay?.dispose();
      overlay = undefined;
    });

    return {
      update(delta, elapsed) {
        field.update(delta, elapsed);
      },
    };
  },
};

/** Shared by both front-matter scenes; exported for the colour tests. */
export const FRONT_MATTER_GROUND = new Color(GRAMMAR.dying.ground);
