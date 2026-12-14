import { Group, PlaneGeometry, Mesh, MeshBasicMaterial, ShaderMaterial, TorusGeometry, AdditiveBlending, Color, Vector3 } from 'three';
import type { SceneContext, SceneDefinition, SceneInstance } from '../scene';
import { Director, ease, type Beat } from '../systems/director';
import { airShell, moteField, radianceShell, volumetricGlow } from '../systems/forms';
import { NOISE, setU } from '../systems/glsl';
import { RELEASE_SECONDS, ThresholdPrompt } from './threshold-early';
import { exitOffers } from '../systems/exit-offers';
import { celestialRose, lightRibs, lightStreams, radiantCore } from '../systems/radiance';
import { gathering, type CarriedLight } from '../systems/gathering';
import {
  crossRiver,
  loadIncarnation,
  saveIncarnation,
  type Incarnation,
} from '../systems/incarnation';

/**
 * The River of Forgetting, and rebirth — the two scenes that close the loop.
 *
 * GAME_BRIEF.md § The Life Market: "the soul walks to the River of Forgetting,
 * and the cart's contents become the opening conditions of the next run." And
 * § Systems: "each run is a life. Wisdom and unlocked memories persist across
 * runs; specifics fade."
 *
 * That split is the loop. Until now the game had no way to end a life — the cart
 * was weighed and then nothing happened to it. The river takes the particulars
 * and the rebirth writes what is left into the next life, which is the first
 * time anything in this game has outlived a run.
 *
 * Source: the Myth of Er, where the souls camp on the plain of Forgetfulness and
 * drink from the river of Carelessness (`L-ER-04`). The fading of particulars
 * while something of the shape remains is also the reported pattern in the
 * past-life cases (`L-PAST-01`), and a death wound carried as a birthmark is
 * `L-PAST-02` — the one specific the river does not take.
 */

// --- the river -----------------------------------------------------------------

function riverSurface(context: SceneContext): { mesh: Mesh; material: ShaderMaterial } {
  const geometry = context.resources.track(new PlaneGeometry(320, 320, 1, 1));
  const material = context.resources.track(
    new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uNear: { value: new Color(0x8fd8ff) },
        uFar: { value: new Color(0xd8c8ff) },
        uCrossing: { value: 0 },
      },
      vertexShader: /* glsl */ `
        varying vec3 vWorld;
        void main() {
          vec4 world = modelMatrix * vec4(position, 1.0);
          vWorld = world.xyz;
          gl_Position = projectionMatrix * viewMatrix * world;
        }
      `,
      fragmentShader: /* glsl */ `
        precision highp float;
        uniform float uTime;
        uniform vec3 uNear;
        uniform vec3 uFar;
        uniform float uCrossing;
        varying vec3 vWorld;

        ${NOISE}

        void main() {
          // Current running across the crossing, not along it: the river moves
          // past you while you go through it.
          float flow = fbm(vec3(vWorld.x * 0.03, vWorld.z * 0.05 - uTime * 0.09, uTime * 0.03), 4);
          float ripple = sin(vWorld.x * 0.22 + flow * 6.0 - uTime * 0.8) * 0.5 + 0.5;
          ripple = pow(ripple, 2.4);

          float toward = smoothstep(0.0, -70.0, vWorld.z);
          vec3 color = mix(uNear, uFar, toward);

          float fade = 1.0 - smoothstep(50.0, 150.0, length(vWorld.xz));
          float density = (ripple * 0.45 + flow * 0.3) * fade;

          // As the soul crosses, the surface brightens under it.
          density *= 0.7 + uCrossing * 0.7;

          gl_FragColor = vec4(color * (0.5 + ripple) * (0.8 + uCrossing * 0.6), density);
        }
      `,
    }),
  );
  const mesh = new Mesh(geometry, material);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = -1.3;
  return { mesh, material };
}

const RIVER_BEATS: readonly Beat[] = [
  { id: 'the-bank', seconds: 14, caption: 'The water does not look deep.' },
  { id: 'wading', seconds: 20 },
  { id: 'letting-go', seconds: 22, caption: 'The particulars go first. You do not notice them going.' },
  { id: 'far-side', seconds: 16, caption: 'What is left is not nothing.' },
  { id: 'wait', seconds: 1, hold: true },
];

export const riverOfForgettingScene: SceneDefinition = {
  id: 'light.river-of-forgetting',
  title: 'The River of Forgetting',
  discarnate: true,
  exits: [{ id: 'onward', label: 'The far bank', to: 'light.rebirth' }],
  create(context: SceneContext): SceneInstance {
    const { resources, scene, soul } = context;

    const air = airShell(resources, { radius: 130, ground: 0x101a28, glow: 0x5a7fa8, density: 0.6 });
    scene.add(air.mesh);

    const radiance = radianceShell(resources, { radius: 115, color: 0xd8ecff, accent: 0x7f9fd8 });
    radiance.setFocus(0, 0.2, -1);
    radiance.setIntensity(0.22);
    scene.add(radiance.mesh);

    const river = riverSurface(context);
    scene.add(river.mesh);

    // Everything the soul chose, carried into the water as lights. They go out
    // one at a time, which is what "specifics fade" has to look like.
    const carried = new Group();
    scene.add(carried);
    const lights = soul.cart.map((item, index) => {
      const spread = (index - (soul.cart.length - 1) / 2) * 1.2;
      const glow = volumetricGlow(resources, {
        radius: 0.4,
        color: item.karmaCost < 0 ? 0xffb48a : 0xffe6b0,
        intensity: 1.1,
        softness: 2.3,
      });
      glow.mesh.position.set(spread, 0.5, -3.4);
      carried.add(glow.mesh);
      // Later items go out later, so the fading reads as a sequence.
      return { glow, order: soul.cart.length > 1 ? index / (soul.cart.length - 1) : 0 };
    });

    const motes = moteField(resources, context.rng.stream('river'), {
      count: 1300,
      radius: 15,
      color: 0xd8ecff,
      size: 0.16,
    });
    scene.add(motes.points);

    /**
     * The way across. The river declared one exit and never offered it, so the
     * scene held at the far bank — the second of the two scenes an audit found
     * doing this, alongside light.council.
     */
    let onward: ThresholdPrompt | undefined;
    let onwardAt: number | undefined;
    let leaving = false;
    /**
     * The scene's own clock, registered as a timed release the moment it starts
     * (`systems/exit-offers.ts`). The prompt's own `releaseAfter` is not what is
     * running here, so without this the registry — and the gate — would see a
     * scene that only ever offered a button nobody has to click.
     */
    const clock = exitOffers.source('light.river-of-forgetting clock');
    context.resources.onDispose(() => {
      onward?.dispose();
      onward = undefined;
    });

    const director = new Director(RIVER_BEATS);
    director.onBeat((beat) => {
      if (beat.caption !== undefined) {
        context.captions.show(beat.caption, 8);
      }
    });

    context.rig.setMode('drifting');
    context.rig.position.set(0, 1.5, 6);
    context.rig.target.set(0, 1.5, 6);
    context.rig.orient(0, -0.04);
    context.rig.setSway(0.3);
    context.rig.setRoll(0);
    context.rig.setPulse(0);

    const grade = context.post.grade;
    grade.drain = 0.08;
    grade.grain = 0.05;
    grade.vignette = 0.32;
    grade.aberration = 0.0022;
    grade.distortion = 0.026;
    grade.exposure = 1.14;
    grade.washColor = [0.95, 0.99, 1];
    grade.washAmount = 0.02;
    grade.smear = 0;
    context.post.setBloom(0.82, 0.74, 0.66);

    context.audio.drone(0.19, 54, 8);
    context.audio.shimmer(0.24);
    context.audio.room(0.07, 700);
    context.audio.heartbeat(false);

    return {
      update(delta, elapsed) {
        director.updateTo(elapsed);
        const { beat, t } = director.state;

        setU(air.material, 'uTime', elapsed);
        setU(river.material, 'uTime', elapsed);
        radiance.update(elapsed);
        motes.drift(delta, elapsed);

        const crossing = beat.id === 'the-bank'
          ? ease.out(t) * 0.15
          : beat.id === 'wading'
            ? 0.15 + t * 0.3
            : beat.id === 'letting-go'
              ? 0.45 + ease.inOut(t) * 0.4
              : 0.85 + (beat.id === 'far-side' ? t * 0.15 : 0.15);

        setU(river.material, 'uCrossing', crossing);
        context.rig.target.set(0, 1.5 - crossing * 0.35, 6 - crossing * 14);

        // The lights go out in order as the crossing deepens.
        for (const light of lights) {
          light.glow.update(elapsed, context.camera);
          const gone = Math.max(0, Math.min(1, (crossing - 0.25 - light.order * 0.35) / 0.3));
          setU(light.glow.material, 'uIntensity', 1.1 * (1 - gone));
          light.glow.mesh.position.y = 0.5 - gone * 0.5;
        }

        grade.washAmount = 0.02 + crossing * 0.05;
        radiance.setIntensity(0.22 + crossing * 0.16);

        if (beat.id === 'wait' && onward === undefined) {
          // One exit, so `settle` rather than a question: there is nothing to
          // decide at the far bank, only somewhere to go.
          onward = new ThresholdPrompt();
          onward.settle(
            'The water took the particulars. What is left is the shape you will be born in.',
            'nothing decided here · the river keeps what it keeps',
            { label: 'The far bank', exit: 'onward' },
          );
          onwardAt = elapsed;
          clock.set([
            {
              kind: 'timed-release',
              exitId: 'onward',
              label: `the river crosses by itself ${String(RELEASE_SECONDS)}s after the far bank`,
            },
          ]);
        }
        // `settle` marks the prompt answered, so the widget's own release will
        // not fire after it — the clock is kept here instead. Wall-clock, never
        // an accumulated delta (CLAUDE.md § Gotchas).
        if (onwardAt !== undefined && !leaving && elapsed - onwardAt >= RELEASE_SECONDS) {
          leaving = true;
          clock.take('onward');
        }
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

// --- rebirth -------------------------------------------------------------------

const REBIRTH_BEATS: readonly Beat[] = [
  { id: 'what-carries', seconds: 18 },
  { id: 'the-mark', seconds: 16 },
  { id: 'the-door', seconds: 16, caption: 'You will not remember choosing any of this.' },
  { id: 'wait', seconds: 1, hold: true },
];

export const rebirthScene: SceneDefinition = {
  id: 'light.rebirth',
  title: 'Rebirth',
  discarnate: true,
  exits: [{ id: 'next-life', label: 'Into the body', to: 'light.birth' }],
  create(context: SceneContext): SceneInstance {
    const { resources, scene, soul } = context;

    const air = airShell(resources, { radius: 120, ground: 0x1c1526, glow: 0x8f6fb0, density: 0.6 });
    scene.add(air.mesh);

    const radiance = radianceShell(resources, { radius: 110, color: 0xffeedd, accent: 0xc89cff });
    radiance.setFocus(0, 0.1, -1);
    radiance.setIntensity(0.26);
    scene.add(radiance.mesh);

    // The life ends here: what persists is written down, and the soul is reset.
    // Done once, on scene creation, so the state is settled before the player
    // reads it off the panel below — and before the picture is built from it.
    const previous = loadIncarnation();
    const carried: Incarnation = crossRiver(previous, soul, 'death.heart-attack');
    saveIncarnation(carried);
    const hasMark = carried.birthmark !== undefined;

    const motes = moteField(resources, context.rng.stream('rebirth'), {
      count: 900,
      radius: 13,
      color: 0xffe0c0,
      size: 0.12,
    });
    scene.add(motes.points);

    /**
     * The soul, as what the game is named for: a seed of light, small and very
     * bright, the same radiant the Threshold was made of, seen now from the
     * other side. It starts alone, low in the view, with no door anywhere: a
     * blind critic saw the seed sitting inside the door ring from the first
     * frame and read soul and door as one object. The door, when it comes, is
     * high and far, so the two are never on the same line of sight until the
     * seed has travelled to it.
     */
    const SEED_AT = new Vector3(0, 0.7, -3);
    const seed = radiantCore(resources, { radius: 1.05, color: 0xfff0dc, accent: 0xffb8a8, seed: 7.7 });
    seed.mesh.position.copy(SEED_AT);
    scene.add(seed.mesh);

    /**
     * The door, far off down a passage that is not there yet. It opens during
     * the mark's beat, small and distant, and the seed travels to it in the
     * last. Its face is a turning rose of petals rather than an empty ring.
     */
    const DOOR_Z = -24;
    const DOOR_Y = 2.9;
    const door = volumetricGlow(resources, { radius: 2.6, color: 0xfff2e0, intensity: 0, softness: 1.7 });
    door.mesh.position.set(0, DOOR_Y, DOOR_Z - 1.5);
    scene.add(door.mesh);
    const doorRing = new Mesh(
      resources.track(new TorusGeometry(2.4, 0.11, 10, 96)),
      resources.track(new MeshBasicMaterial({ color: 0xffd2a8, transparent: true, opacity: 0, blending: AdditiveBlending, depthWrite: false })),
    );
    doorRing.position.set(0, DOOR_Y, DOOR_Z);
    scene.add(doorRing);
    const doorHalo = volumetricGlow(resources, { radius: 3.8, color: 0xffb89a, intensity: 0, softness: 2.4 });
    doorHalo.mesh.position.set(0, DOOR_Y, DOOR_Z - 0.1);
    scene.add(doorHalo.mesh);
    const doorRose = celestialRose(resources, context.rng.stream('rebirth-rose'), {
      tiers: 4, color: 0xffe6c8, accent: 0xff9ab8, deep: 3,
    });
    doorRose.mesh.position.set(0, DOOR_Y, DOOR_Z - 0.3);
    doorRose.mesh.scale.setScalar(0.1);
    doorRose.setIntensity(0);
    scene.add(doorRose.mesh);

    /**
     * The passage between them: ribs of warm light, rose near and gold far, in
     * time with a slow heartbeat that is not its own, and a current running
     * from the seed to the door. Both come up with the door.
     */
    const passage = lightRibs(resources, { count: 30, start: -5, length: DOOR_Z * -1 - 5, radius: 2.4, near: 0x9a3a4e, far: 0xffd6ae });
    scene.add(passage.mesh);
    const current = lightStreams(resources, context.rng.stream('rebirth-current'), {
      strands: 5, perStrand: 40, start: -3, length: -DOOR_Z - 3, radius: 1.6, color: 0xffd8b8, accent: 0xff9a9a,
    });
    scene.add(current.points);
    // Both are built along -Z from the origin; tilt them so they run from the
    // seed up to the door.
    const rise = Math.atan2(DOOR_Y - SEED_AT.y, SEED_AT.z - DOOR_Z);
    for (const object of [passage.mesh, current.points]) {
      object.rotation.x = rise;
      object.position.y = SEED_AT.y + SEED_AT.z * Math.sin(rise);
    }

    /**
     * What carries, coming home: one light for each thing, each its own colour
     * — amber for what was chosen at the market, gold for wisdom, violet for
     * memories, pale for the plain fact of having been here, which every life
     * carries — waiting round the edge of the view and coming in one at a
     * time. The mark comes last, on its own beat. Read off the incarnation
     * just written, so the picture and the panel say the same thing.
     *
     * Placed from the live camera, inside the frustum at any aspect: a phone
     * held upright shows about fifteen degrees either side (CLAUDE.md §
     * Gotchas), and a fixed spread put a light half off a phone's edge. The
     * top of the ellipse is left empty, where the panel sits.
     */
    // The rig drifts to z 1.4 below; measured from there, or the lights sat
    // on the bottom edge of the frame.
    const waitDepth = 1.4 - (SEED_AT.z + 0.6);
    const halfH = Math.tan((context.camera.fov * Math.PI) / 360) * waitDepth;
    const halfW = halfH * context.camera.aspect;
    const rx = Math.min(0.74 * halfW, halfH * 1.05);
    const ry = 0.52 * halfH;
    const centreY = 1.5 - 0.22 * halfH;
    const kinds: { color: number; size: number }[] = [{ color: 0xf4ecff, size: 0.3 }];
    for (let k = 0; k < carried.opening.items.length; k += 1) {
      kinds.push({ color: 0xffa860, size: 0.32 });
    }
    for (let k = 0; k < carried.wisdom.length; k += 1) {
      kinds.push({ color: 0xffe08a, size: 0.36 });
    }
    for (let k = 0; k < Math.min(6, carried.memories.length); k += 1) {
      kinds.push({ color: 0xb89cff, size: 0.27 });
    }
    const gatherKinds = kinds.slice(0, 12);
    const n = gatherKinds.length;
    const gap = n > 1 ? Math.min(2.4, 10 / (n - 1)) : 0;
    const lights: CarriedLight[] = gatherKinds.map((kind, index) => {
      const angle = ((160 + ((index + 0.5) / n) * 220) * Math.PI) / 180;
      return {
        color: kind.color,
        size: kind.size,
        from: new Vector3(Math.cos(angle) * rx, centreY + Math.sin(angle) * ry, SEED_AT.z + 0.6),
        leaveAt: 3 + index * gap,
        orbitRadius: 0.62 + (index % 3) * 0.1,
        orbitAngle: (index / n) * Math.PI * 2,
        orbitSpeed: 0.5 + (index % 2) * 0.2,
      };
    });
    if (hasMark) {
      // The mark: from below, on its own beat, and it settles on the seed
      // rather than circling it — the one specific the river did not take.
      lights.push({
        color: 0xff5a3c,
        size: 0.34,
        from: new Vector3(-rx * 0.25, centreY - ry * 1.05, SEED_AT.z + 0.6),
        leaveAt: Infinity,
        orbitRadius: 0.36,
        orbitAngle: 0.6,
        orbitSpeed: 0,
      });
    }
    const homecoming = gathering(resources, lights);
    scene.add(homecoming.group);
    const scratch = new Vector3();
    // Just through the door: where the seed ends up.
    const doorPoint = new Vector3(0, DOOR_Y, DOOR_Z - 0.6);

    const panel = document.createElement('div');
    // Compact, at the foot of the frame: it used to cover the whole scene, and
    // the scene is where this is now said.
    panel.className = 'market market--checkout market--rebirth';
    panel.setAttribute('role', 'region');
    panel.setAttribute('aria-label', 'Rebirth');

    const title = document.createElement('h1');
    title.className = 'market__title';
    title.textContent = carried.lives === 1 ? 'One life, behind you' : `${String(carried.lives)} lives, behind you`;

    const kept = document.createElement('ul');
    kept.className = 'market__manifest';
    // The newest three lines of wisdom, and one whole sentence for the rest.
    // Wisdom accumulates across lives, and listing all of it ran the panel
    // past its edge by the second life: a line cut off mid-sentence on a
    // phone, and the button that leaves the scene pushed out of sight.
    const SHOWN_WISDOM = 3;
    const earlier = Math.max(0, carried.wisdom.length - SHOWN_WISDOM);
    for (const line of carried.wisdom.slice(earlier)) {
      const row = document.createElement('li');
      row.textContent = line;
      kept.append(row);
    }
    if (earlier > 0) {
      const row = document.createElement('li');
      row.className = 'market__manifest-more';
      row.textContent = earlier === 1
        ? 'And one more thing, kept from before.'
        : `And ${String(earlier)} more things, kept from before.`;
      kept.append(row);
    }
    if (carried.birthmark !== undefined) {
      const row = document.createElement('li');
      row.textContent = carried.birthmark;
      kept.append(row);
    }
    if (carried.memories.length > 0) {
      const row = document.createElement('li');
      row.textContent = `${String(carried.memories.length)} memory shard${carried.memories.length === 1 ? '' : 's'}, kept.`;
      kept.append(row);
    }

    const note = document.createElement('p');
    note.className = 'market__verdict';
    note.textContent = carried.opening.items.length > 0
      ? `The ${String(carried.opening.items.length)} things you chose are the conditions you wake into. Their names are already going.`
      : hasMark
        ? 'You chose nothing. Only the mark goes with you, and the fact of having been here.'
        : 'You chose nothing, so nothing goes with you but the fact of having been here.';

    // This panel is this scene's own, not a `ThresholdPrompt` or an `Overlay`,
    // so it registers its own offer (`systems/exit-offers.ts`).
    const offers = exitOffers.source('light.rebirth panel');
    const nav = document.createElement('div');
    nav.className = 'market__nav';
    const next = document.createElement('button');
    next.type = 'button';
    next.className = 'overlay__button';
    next.textContent = 'Into the body';
    next.dataset['exit'] = 'next-life';
    next.addEventListener('click', () => {
      // On into the passage. The cart is still on the soul here and is spent at
      // the other end: `light.birth` reads it for the circumstance it bought and
      // then applies it as the next run's opening conditions, so the child is
      // born already under them (`scenes/birth.ts`).
      offers.take('next-life');
    });
    nav.append(next);

    panel.append(title, kept, note, nav);
    document.body.appendChild(panel);
    offers.set([{ kind: 'control', exitId: 'next-life', label: 'Into the body', control: next }]);
    resources.onDispose(() => {
      offers.clear();
      panel.remove();
    });

    const director = new Director(REBIRTH_BEATS);
    let hurried = false;
    director.onBeat((beat) => {
      if (beat.caption !== undefined) {
        context.captions.show(beat.caption, 8);
      } else if (beat.id === 'what-carries') {
        context.captions.show('What you carry comes to you.', 8);
      } else if (beat.id === 'the-mark' && hasMark) {
        context.captions.show('And the mark. The river does not take that.', 8);
      }
      // Anything still waiting when its beat is over comes in now, one after
      // another, so a skipped beat never leaves a light behind; the mark sets
      // off when its own beat begins.
      if (beat.id !== 'what-carries') {
        hurried = true;
      }
    });

    context.rig.setMode('drifting');
    context.rig.position.set(0, 1.5, 3);
    context.rig.target.set(0, 1.5, 1.4);
    context.rig.orient(0, 0);
    context.rig.setSway(0.26);
    context.rig.setRoll(0);
    context.rig.setPulse(0);

    const grade = context.post.grade;
    grade.drain = 0.04;
    grade.grain = 0.04;
    grade.vignette = 0.3;
    grade.aberration = 0.002;
    grade.distortion = 0.022;
    grade.exposure = 1.12;
    grade.washColor = [1, 0.97, 0.92];
    grade.washAmount = 0.025;
    grade.smear = 0;
    context.post.setBloom(0.85, 0.76, 0.66);

    context.audio.drone(0.2, 64, 13);
    context.audio.shimmer(0.3);
    context.audio.heartbeat(false);

    return {
      update(delta, elapsed) {
        director.updateTo(elapsed);
        const { beat, t } = director.state;
        if (hurried) {
          hurried = false;
          homecoming.hurry(elapsed + 0.4);
        }

        setU(air.material, 'uTime', elapsed);
        radiance.update(elapsed);
        motes.drift(delta, elapsed);

        // The door comes up over the mark's beat; the seed goes into it over
        // the last.
        const reveal = beat.id === 'what-carries' ? 0 : beat.id === 'the-mark' ? ease.inOut(Math.min(1, t * 1.6)) : 1;
        const into = beat.id === 'the-door' ? ease.inOut(t) : beat.id === 'wait' ? 1 : 0;

        // Gathering: the seed grows a little brighter and larger with each
        // thing that reaches it, and flares as each one lands.
        const total = Math.max(1, lights.length);
        const filled = homecoming.state.arrived / total;
        const seedPosition = scratch.lerpVectors(SEED_AT, doorPoint, into);
        seed.mesh.position.copy(seedPosition);
        const seedScale = (0.72 + filled * 0.26) * (1 - into * 0.2);
        seed.mesh.scale.setScalar(seedScale);
        const pulse = homecoming.update(elapsed, context.camera, seedPosition, seedScale);
        seed.setIntensity(0.95 + filled * 0.3 + pulse * 0.7 + Math.sin(elapsed * 1.15) * 0.05);
        // Short rays: long blades read as a stock lens flare to a blind critic.
        seed.setReach(0.16 + filled * 0.12 + pulse * 0.18);
        seed.update(elapsed, context.camera);

        // A heartbeat that is not its own, slow, arriving with the door and
        // loudest in the passage. The ribs and the door pulse with it.
        context.audio.heartbeat(reveal > 0, 72, 0.18 + into * 0.24);
        const beatPhase = (elapsed * (72 / 60)) % 1;
        const throb = Math.pow(1 - beatPhase, 5);
        passage.set({ flow: 0.6 + into * 1.4, intensity: reveal * (0.55 + into * 0.6) * (0.85 + throb * 0.3), open: into });
        current.set({ speed: 0.02 + into * 0.05, intensity: reveal * (0.25 + into * 0.6) });
        passage.update(elapsed);
        current.update(elapsed);

        const ringMaterial = doorRing.material;
        ringMaterial.opacity = 0.9 * reveal;
        doorRing.scale.setScalar((0.3 + reveal * 0.7) * (1 + throb * 0.03));
        doorRing.rotation.z = elapsed * 0.05;
        doorRose.setOpen(0.3 + reveal * 0.4 + into * 0.4);
        doorRose.setIntensity(reveal * (0.45 + into * 0.3) * (0.9 + throb * 0.2));
        doorRose.mesh.rotation.z = -elapsed * 0.08;
        doorRose.update(elapsed);
        door.update(elapsed, context.camera);
        setU(door.material, 'uIntensity', reveal * (1.1 + into * 1.4));
        doorHalo.update(elapsed, context.camera);
        setU(doorHalo.material, 'uIntensity', reveal * (0.6 + into * 1.0));

        // In the passage the panel folds down to its button, so the white-out
        // reaches the top of the frame: its backing cut the climax off flat.
        panel.classList.toggle('market--passing', into > 0);
        // And the white warms toward the colour of the inside of a body.
        grade.washColor = [1, 0.97 - into * 0.1, 0.92 - into * 0.14];

        // The view follows the seed down the passage and through the door.
        context.rig.target.set(0, 1.5 + (DOOR_Y - 1.5) * into, 1.4 + (DOOR_Z + 5.5 - 1.4) * into);
        grade.washAmount = 0.025 + into * 0.05;
        radiance.setIntensity(0.22 + filled * 0.06);
      },
      probe() {
        return {
          waiting: homecoming.state.waiting,
          travelling: homecoming.state.travelling,
          arrived: homecoming.state.arrived,
          lights: lights.length,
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
