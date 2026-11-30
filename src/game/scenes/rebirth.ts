import { Group, PlaneGeometry, Mesh, MeshBasicMaterial, OctahedronGeometry, ShaderMaterial, TorusGeometry, AdditiveBlending, Color } from 'three';
import type { SceneContext, SceneDefinition, SceneInstance } from '../scene';
import { Director, ease, type Beat } from '../systems/director';
import { airShell, moteField, radianceShell, volumetricGlow } from '../systems/forms';
import { NOISE, setU } from '../systems/glsl';
import { RELEASE_SECONDS, ThresholdPrompt } from './threshold-early';
import { exitOffers } from '../systems/exit-offers';
import { lightRibs, lightStreams, radiantCore } from '../systems/radiance';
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

    // The door, at the far end of the passage: a narrowing of light. Nothing on
    // the other side is shown, because nothing on the other side is remembered.
    const door = volumetricGlow(resources, { radius: 2.6, color: 0xfff2e0, intensity: 1.4, softness: 1.7 });
    door.mesh.position.set(0, 1.5, -40);
    scene.add(door.mesh);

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
     * other side. Everything this scene says, it says to the seed.
     */
    const SEED_AT = { x: 0, y: 1.45, z: -4.2 };
    const seed = radiantCore(resources, { radius: 1.5, color: 0xfff0dc, accent: 0xffb8a8, seed: 7.7 });
    seed.mesh.position.set(SEED_AT.x, SEED_AT.y, SEED_AT.z);
    scene.add(seed.mesh);

    /**
     * The passage it goes into: ribs of warm light, rose near and gold far, in
     * time with a slow heartbeat that is not its own. The Threshold's passage
     * ran toward the light; this one runs toward a body.
     */
    const passage = lightRibs(resources, { count: 44, start: -5.5, length: 34, radius: 2.4, near: 0x9a3a4e, far: 0xffd6ae });
    scene.add(passage.mesh);
    const current = lightStreams(resources, context.rng.stream('rebirth-current'), {
      strands: 5, perStrand: 50, start: -3, length: 36, radius: 1.6, color: 0xffd8b8, accent: 0xff9a9a,
    });
    scene.add(current.points);

    // The door itself: a ring of warm light at the mouth of the passage that the
    // seed goes through. Without it the passage was a few faint rings and a
    // blind critic saw no door at all.
    const doorRing = new Mesh(
      resources.track(new TorusGeometry(2.1, 0.07, 10, 96)),
      resources.track(new MeshBasicMaterial({ color: 0xffd2a8, transparent: true, opacity: 0.9, blending: AdditiveBlending, depthWrite: false })),
    );
    doorRing.position.set(0, 1.45, -13.5);
    scene.add(doorRing);
    const doorHalo = volumetricGlow(resources, { radius: 3.4, color: 0xffb89a, intensity: 0.5, softness: 2.4 });
    doorHalo.mesh.position.set(0, 1.45, -13.6);
    scene.add(doorHalo.mesh);
    // The life ends here: what persists is written down, and the soul is reset.
    // Done once, on scene creation, so the state is settled before the player
    // reads it off the panel below.
    const previous = loadIncarnation();
    const carried: Incarnation = crossRiver(previous, soul, 'death.heart-attack');
    saveIncarnation(carried);

    /**
     * What carries, gathering in: one orb of light for each line of wisdom the
     * soul keeps and one shard for each memory. They orbit the seed and spiral
     * into it over the first beat — the life's own record becoming part of
     * what goes on. Read off the incarnation just written, so the picture and
     * the panel below say the same thing.
     */
    const gathered: { glow: ReturnType<typeof volumetricGlow>; angle: number; radius: number; height: number; speed: number }[] = [];
    const orbRng = context.rng.stream('rebirth-orbs');
    const lines = Math.max(1, carried.wisdom.length);
    for (let index = 0; index < lines; index += 1) {
      const glow = volumetricGlow(resources, { radius: 0.5, color: 0xffd98a, intensity: 1.1, softness: 2.0 });
      scene.add(glow.mesh);
      gathered.push({ glow, angle: (index / lines) * Math.PI * 2, radius: orbRng.range(1.8, 2.6), height: orbRng.range(-0.6, 0.7), speed: orbRng.range(0.35, 0.6) });
    }
    const shardGeometry = resources.track(new OctahedronGeometry(0.2, 0));
    const shardMaterial = resources.track(new MeshBasicMaterial({ color: 0xc9b4ff, transparent: true, opacity: 0.85, blending: AdditiveBlending, depthWrite: false }));
    const shards = carried.memories.slice(0, 9).map((_, index, all) => {
      const mesh = new Mesh(shardGeometry, shardMaterial);
      scene.add(mesh);
      return { mesh, angle: (index / Math.max(1, all.length)) * Math.PI * 2 + 0.4, radius: orbRng.range(1.4, 2.0), height: orbRng.range(-0.8, 0.8) };
    });

    // The mark: if the life left one, it surfaces on the seed during its beat.
    const mark = volumetricGlow(resources, { radius: 0.3, color: 0xff7a5a, intensity: 0, softness: 2.0 });
    mark.mesh.position.set(SEED_AT.x + 0.32, SEED_AT.y + 0.18, SEED_AT.z + 0.4);
    scene.add(mark.mesh);
    const hasMark = carried.birthmark !== undefined;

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
    for (const line of carried.wisdom) {
      const row = document.createElement('li');
      row.textContent = line;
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
    director.onBeat((beat) => {
      if (beat.caption !== undefined) {
        context.captions.show(beat.caption, 8);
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

        setU(air.material, 'uTime', elapsed);
        radiance.update(elapsed);
        motes.drift(delta, elapsed);
        door.update(elapsed, context.camera);
        seed.update(elapsed, context.camera);
        passage.update(elapsed);
        current.update(elapsed);
        mark.update(elapsed, context.camera);

        // What carries gathers in over the first beat and has gone into the
        // seed by its end.
        const gather = beat.id === 'what-carries' ? ease.inOut(t) : 1;
        // The mark comes up during its beat, and stays.
        const marked = !hasMark ? 0 : beat.id === 'the-mark' ? ease.out(t) : beat.id === 'what-carries' ? 0 : 1;
        // Into the passage over the last beat.
        const into = beat.id === 'the-door' ? ease.inOut(t) : beat.id === 'wait' ? 1 : 0;

        const seedZ = SEED_AT.z - into * 10;
        seed.mesh.position.z = seedZ;
        seed.setIntensity(1 + gather * 0.25 + Math.sin(elapsed * 1.15) * 0.06);
        // Condensing as what it carries settles into it: smaller, denser, a seed.
        seed.mesh.scale.setScalar(1 - marked * 0.25 - into * 0.15 - (hasMark ? 0 : (beat.id === 'what-carries' ? 0 : 0.25)));
        doorHalo.update(elapsed, context.camera);
        setU(doorHalo.material, 'uIntensity', 0.5 + into * 1.2);
        doorRing.scale.setScalar(1 + into * 0.15 + Math.sin(elapsed * (72 / 60) * Math.PI * 2) * 0.02);
        seed.setReach(0.35 + gather * 0.25);
        for (const orb of gathered) {
          const r = orb.radius * (1 - gather);
          const a = orb.angle + elapsed * orb.speed;
          orb.glow.mesh.position.set(SEED_AT.x + Math.cos(a) * r, SEED_AT.y + orb.height * (1 - gather), seedZ + Math.sin(a) * r);
          orb.glow.update(elapsed, context.camera);
          setU(orb.glow.material, 'uIntensity', 0.9 * (1 - gather * 0.92));
        }
        for (const shard of shards) {
          const r = shard.radius * (1 - gather);
          const a = shard.angle - elapsed * 0.5;
          shard.mesh.position.set(SEED_AT.x + Math.cos(a) * r, SEED_AT.y + shard.height * (1 - gather), seedZ + Math.sin(a) * r);
          shard.mesh.rotation.set(elapsed * 0.7, elapsed * 0.9, 0);
          shard.mesh.scale.setScalar(Math.max(0.05, 1 - gather * 0.95));
        }
        mark.mesh.position.z = seedZ + 0.4;
        setU(mark.material, 'uIntensity', marked * 1.1);

        // A heartbeat that is not his, slow, arriving with the mark and loudest
        // in the passage. The ribs pulse with it.
        const heartOn = beat.id !== 'what-carries';
        context.audio.heartbeat(heartOn, 72, 0.18 + into * 0.24);
        const beatPhase = (elapsed * (72 / 60)) % 1;
        const throb = Math.pow(1 - beatPhase, 5);
        passage.set({ flow: 0.6 + into * 1.4, intensity: (0.7 + into * 0.6) * (0.85 + throb * 0.3), open: into });
        current.set({ speed: 0.02 + into * 0.05, intensity: 0.3 + into * 0.6 });

        context.rig.target.set(0, 1.5, 1.4 - into * 9.5);
        setU(door.material, 'uIntensity', 1.0 + into * 1.4);
        grade.washAmount = 0.025 + into * 0.05;
        radiance.setIntensity(0.22 + gather * 0.06);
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
