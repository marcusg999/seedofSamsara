import {
  AdditiveBlending,
  Box3,
  BackSide,
  BufferAttribute,
  BufferGeometry,
  CapsuleGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DirectionalLight,
  DoubleSide,
  EdgesGeometry,
  ExtrudeGeometry,
  Group,
  HemisphereLight,
  IcosahedronGeometry,
  InstancedMesh,
  LineBasicMaterial,
  LineSegments,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  PointLight,
  Points,
  Quaternion,
  ShaderMaterial,
  Shape,
  SphereGeometry,
  TorusGeometry,
  Vector2,
  Vector3,
  InstancedBufferAttribute,
  SRGBColorSpace,
  TextureLoader,
  type PerspectiveCamera,
  type Texture,
} from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { SceneContext, SceneDefinition, SceneInstance } from '../scene';
import type { ResourceTracker } from '../disposal';
import type { Rng } from '../rng';
import { Director, ease, type Beat } from '../systems/director';
import { choiceQueue, type ChoiceQueue } from '../systems/choice-queue';
import { moteField, volumetricGlow } from '../systems/forms';
import { radiantCore } from '../systems/radiance';
import { figureOfLight } from '../systems/presence';
import { NOISE, setU } from '../systems/glsl';
import { canvas2d, plaster, speckle, toTexture, woodGrain } from '../systems/set-textures';
import { nightSky } from '../systems/bedroom-set';
import { sculptedHead } from '../systems/sculpted-head';
import { rememberVisit } from './out-of-body';
import { exitOffers } from '../systems/exit-offers';
import { fitModel, instancedFrom, loadModel } from '../systems/models';
import brotherUrl from '../../assets/models/brother.glb?url';
import haulerUrl from '../../assets/models/hauler.glb?url';
import beingUrl from '../../assets/models/being.glb?url';
import otherWorldUrl from '../../assets/records/other-world.jpg';
import brothersUrl from '../../assets/records/brothers.jpg';
import firstLightUrl from '../../assets/records/first-light.jpg';
import theCityUrl from '../../assets/records/the-city.jpg';
import theLivesUrl from '../../assets/records/the-lives.jpg';

/**
 * Where he goes, once thought is how he moves (`L-OBE-08`): four scenes, one
 * per place the vignette offers, each opening on the crossing and ending on the
 * cord's pull (`L-OBE-06`).
 *
 * - `obe.someone-you-love`: his brother, asleep three hundred miles away, and a
 *   detail he could not have known that his brother confirms in the morning
 *   (`L-OBE-07`).
 * - `obe.another-world`: a world under two suns, and others there awake.
 * - `obe.another-time`: the Giza plateau, four and a half thousand years ago,
 *   while the work is still going on.
 * - `obe.the-construct`: up past the sky to the edge that encloses it, the light
 *   inside it that calls souls back down, and out through it (`L-OBE-09`).
 * - `obe.halls-of-amenti`: the Halls of Amenti, where every record is kept and
 *   any of them opens when asked (`L-OBE-10`, `L-OBE-11`).
 *
 * In each, the player's look stays theirs: the rig is aimed once, on the
 * scene's first frame, and the scene carries the position only.
 */

// --- shared -----------------------------------------------------------------------

/** Streaks rushing past: the crossing, which the practice reports as instant and fast. */
function streaks(tracker: ResourceTracker, rng: Rng, color: number): {
  readonly lines: LineSegments;
  update(elapsed: number, camera: PerspectiveCamera, amount: number): void;
} {
  const count = 260;
  const positions = new Float32Array(count * 6);
  const seeds = Array.from({ length: count }, () => ({
    angle: rng.range(0, Math.PI * 2),
    radius: rng.range(0.4, 3.2),
    phase: rng.next(),
    speed: rng.range(0.8, 1.6),
  }));
  const geometry = tracker.track(new BufferGeometry());
  const attribute = new BufferAttribute(positions, 3);
  geometry.setAttribute('position', attribute);
  const material = tracker.track(new LineBasicMaterial({ color, transparent: true, opacity: 0, blending: AdditiveBlending, depthWrite: false }));
  const lines = new LineSegments(geometry, material);
  lines.frustumCulled = false;
  lines.renderOrder = 20;
  const right = new Vector3();
  const up = new Vector3();
  const forward = new Vector3();
  const p = new Vector3();
  return {
    lines,
    update(elapsed, camera, amount) {
      lines.visible = amount > 0.01;
      material.opacity = amount * 0.9;
      if (!lines.visible) {
        return;
      }
      camera.getWorldDirection(forward);
      right.set(1, 0, 0).applyQuaternion(camera.quaternion);
      up.set(0, 1, 0).applyQuaternion(camera.quaternion);
      seeds.forEach((seed, i) => {
        const depth = 14 - ((elapsed * 18 * seed.speed + seed.phase * 14) % 14);
        const length = 0.6 + amount * 2.6;
        p.copy(camera.position)
          .addScaledVector(right, Math.cos(seed.angle) * seed.radius)
          .addScaledVector(up, Math.sin(seed.angle) * seed.radius)
          .addScaledVector(forward, depth);
        positions.set([p.x, p.y, p.z], i * 6);
        p.addScaledVector(forward, length);
        positions.set([p.x, p.y, p.z], i * 6 + 3);
      });
      attribute.needsUpdate = true;
    },
  };
}

/** A sky dome: a vertical gradient with a sun glow, driven per frame. */
function skyDome(tracker: ResourceTracker, radius: number): {
  readonly mesh: Mesh;
  set(values: { top?: Color; horizon?: Color; sun?: Vector3; sunColor?: Color; stars?: number; flicker?: number }): void;
  update(elapsed: number): void;
} {
  const material = tracker.track(new ShaderMaterial({
    side: BackSide,
    depthWrite: false,
    uniforms: {
      uTop: { value: new Color(0x0a0a20) },
      uHorizon: { value: new Color(0x302040) },
      uSun: { value: new Vector3(0, 0.1, -1).normalize() },
      uSunColor: { value: new Color(0xffd090) },
      uStars: { value: 0 },
      uTime: { value: 0 },
      uFlicker: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform vec3 uTop;
      uniform vec3 uHorizon;
      uniform vec3 uSun;
      uniform vec3 uSunColor;
      uniform float uStars;
      uniform float uTime;
      uniform float uFlicker;
      varying vec3 vDir;
      ${NOISE}
      void main() {
        vec3 d = normalize(vDir);
        float h = clamp(d.y, -0.2, 1.0);
        vec3 colour = mix(uHorizon, uTop, pow(max(h, 0.0), 0.55));
        float s = max(dot(d, normalize(uSun)), 0.0);
        colour += uSunColor * (pow(s, 600.0) * 3.0 + pow(s, 24.0) * 0.45 + pow(s, 4.0) * 0.12);
        // Stars, which the time-lapse spins.
        // Each a round point at a random place in its cell, with its own
        // brightness: a whole cell lit read as square and triangular confetti.
        vec3 q = d * 160.0;
        vec3 cell = floor(q);
        float pick = fract(sin(dot(cell, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
        vec3 at = vec3(
          fract(sin(dot(cell, vec3(39.3, 11.7, 83.1))) * 24634.6),
          fract(sin(dot(cell, vec3(71.9, 27.1, 19.3))) * 15731.7),
          fract(sin(dot(cell, vec3(23.1, 91.7, 45.3))) * 31337.1)) * 0.6 + 0.2;
        float point = smoothstep(0.16, 0.0, length(fract(q) - at));
        float star = step(0.982, pick) * point * (0.35 + 0.65 * fract(pick * 97.0));
        colour += vec3(0.9, 0.92, 1.0) * star * uStars * smoothstep(0.0, 0.2, h);
        // Days going past, too fast to count.
        colour *= 1.0 + uFlicker * (0.5 + 0.5 * sin(uTime * 23.0));
        gl_FragColor = vec4(colour, 1.0);
      }
    `,
  }));
  const mesh = new Mesh(tracker.track(new SphereGeometry(radius, 48, 24)), material);
  mesh.renderOrder = -10;
  return {
    mesh,
    set(values) {
      const u = material.uniforms;
      if (values.top) {
        (u['uTop']?.value as Color).copy(values.top);
      }
      if (values.horizon) {
        (u['uHorizon']?.value as Color).copy(values.horizon);
      }
      if (values.sun) {
        (u['uSun']?.value as Vector3).copy(values.sun);
      }
      if (values.sunColor) {
        (u['uSunColor']?.value as Color).copy(values.sunColor);
      }
      if (values.stars !== undefined) {
        setU(material, 'uStars', values.stars);
      }
      if (values.flicker !== undefined) {
        setU(material, 'uFlicker', values.flicker);
      }
    },
    update(elapsed) {
      setU(material, 'uTime', elapsed);
    },
  };
}

/** The pull home: the same in every destination, and it always comes. */
function offerReturn(choices: ChoiceQueue): void {
  choices.enqueue(() => ({
    title: 'The cord pulls.',
    body: 'Somewhere a long way off, a body is lying on its back in a bed, and it wants him back.',
    actions: [{ id: 'back', label: 'Let it take him back', exit: 'back' }],
  }));
}

const PULL_CAPTION = 'The cord tugs. Gently, then not gently. The body wants him back.';

/** How long the cord waits on a player who does nothing before it takes him back. */
const HOME_SECONDS = 40;

/**
 * The pull home as an offer from the moment it is certain. Every journey asks
 * one question, then lets a caption play before the cord pulls and the way
 * back is put up; for those seconds nothing was in front of the player, and
 * the gate's walk found each journey holding the player with no way out.
 * So the way home is a timed release from the answer on: the cord takes him
 * back by itself if the player does nothing, and the control comes up when the
 * pull does. Wall-clock throughout (CLAUDE.md § Gotchas).
 */
interface Homeward {
  /** From now on the way home is certain: register the release. */
  promise(now: number): void;
  /** The pull, and its control, come at `when`. Implies `promise`. */
  schedule(when: number, now: number): void;
  /** Withdraw the release while some other control is in front of the player. */
  withdraw(): void;
  update(elapsed: number): void;
  readonly offered: boolean;
}

function homeward(context: SceneContext, choices: ChoiceQueue, owner: string, withControl = true): Homeward {
  const clock = exitOffers.source(`${owner} cord`);
  let pullAt: number | undefined;
  let releaseAt: number | undefined;
  let offered = false;
  let gone = false;
  const promise = (now: number): void => {
    if (releaseAt !== undefined) {
      return;
    }
    releaseAt = now + HOME_SECONDS;
    clock.set([
      {
        kind: 'timed-release',
        exitId: 'back',
        label: `the cord takes him back by itself if he stays ${String(HOME_SECONDS)}s`,
      },
    ]);
  };
  return {
    promise,
    schedule(when, now) {
      promise(now);
      pullAt = when;
      releaseAt = Math.max(releaseAt ?? 0, when + HOME_SECONDS);
    },
    withdraw() {
      releaseAt = undefined;
      clock.clear();
    },
    update(elapsed) {
      if (pullAt !== undefined && !offered && elapsed >= pullAt) {
        offered = true;
        context.captions.show(PULL_CAPTION, 8);
        if (withControl) {
          offerReturn(choices);
        }
      }
      if (releaseAt !== undefined && !gone && elapsed >= releaseAt) {
        gone = true;
        clock.take('back');
      }
    },
    get offered() {
      return offered;
    },
  };
}

function standardGrade(context: SceneContext, values: { drain: number; exposure: number; bloom: number; wash: [number, number, number] }): void {
  const grade = context.post.grade;
  grade.drain = values.drain;
  grade.grain = 0.04;
  grade.vignette = 0.26;
  grade.aberration = 0.0025;
  grade.distortion = 0.025;
  grade.exposure = values.exposure;
  grade.washColor = values.wash;
  grade.washAmount = 0.03;
  grade.smear = 0;
  context.post.setBloom(values.bloom, 0.6, 0.5);
}

function beatApi(director: Director): Pick<SceneInstance, 'beat' | 'advance'> {
  return {
    beat() {
      const state = director.state;
      return { id: state.beat.id, index: state.index, t: state.t, finished: state.finished };
    },
    advance() {
      director.advance();
    },
  };
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function placed<T extends BufferGeometry>(geometry: T, x: number, y: number, z: number, ry = 0): T {
  geometry.rotateY(ry);
  geometry.translate(x, y, z);
  return geometry;
}

// --- someone you love -------------------------------------------------------------------

const SOMEONE_BEATS: readonly Beat[] = [
  { id: 'crossing', seconds: 5, caption: 'He thinks of his brother, and the room goes, and the dark rushes past.' },
  { id: 'his-room', seconds: 11, caption: 'His brother’s flat. The telly is still on. He has fallen asleep on the sofa again.' },
  { id: 'details', seconds: 10, caption: 'The cable box says 2:14. A takeaway carton, a bottle, the remote on the floor.' },
  { id: 'stay', seconds: 1, hold: true },
];

/** The green digits on the cable box: the detail his brother confirms in the morning. */
function cableBoxFace(): HTMLCanvasElement {
  const { ctx, el } = canvas2d(128, 48);
  ctx.fillStyle = '#020604';
  ctx.fillRect(0, 0, 128, 48);
  ctx.font = 'bold 34px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#4dff8a';
  ctx.fillText('2:14', 64, 25);
  return el;
}

/** The telly, left on with nothing on it: a slow blue field. */
function tvMaterial(tracker: ResourceTracker): ShaderMaterial {
  return tracker.track(new ShaderMaterial({
    uniforms: { uTime: { value: 0 } },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform float uTime;
      varying vec2 vUv;
      ${NOISE}
      void main() {
        float n = fbm(vec3(vUv * vec2(6.0, 4.0), uTime * 0.2), 3);
        vec3 c = mix(vec3(0.08, 0.2, 0.55), vec3(0.3, 0.55, 0.95), n);
        c *= 0.85 + 0.15 * sin(vUv.y * 300.0 + uTime * 8.0);
        gl_FragColor = vec4(c * 1.6, 1.0);
      }
    `,
  }));
}

export const obeSomeoneYouLoveScene: SceneDefinition = {
  id: 'obe.someone-you-love',
  title: 'His brother',
  discarnate: true,
  exits: [{ id: 'back', label: 'Let it take him back', to: 'obe.return' }],
  async create(context: SceneContext): Promise<SceneInstance> {
    rememberVisit(context, 'someone');
    const { resources, scene, rng } = context;
    const tex = rng.stream('brother-textures');
    const group = new Group();
    scene.add(group);

    const wall = resources.track(new MeshStandardMaterial({ map: resources.track(toTexture(plaster(tex, '#9a8c78'), new Vector2(3, 2))), roughness: 0.95 }));
    const floor = resources.track(new MeshStandardMaterial({ map: resources.track(toTexture(woodGrain(tex, '#6a503a'), new Vector2(3, 3))), roughness: 0.6 }));
    const sofaMat = resources.track(new MeshStandardMaterial({ color: 0x6a5a52, roughness: 0.9 }));
    // A blue wool throw: in tan, under the telly's light, it read as bare skin.
    const throwMat = resources.track(new MeshStandardMaterial({ color: 0x46587a, roughness: 0.95, side: DoubleSide }));
    const unitMat = resources.track(new MeshStandardMaterial({ color: 0x2e2b28, roughness: 0.5 }));
    // His brother's skin, dark brown like his.
    const skin = resources.track(new MeshStandardMaterial({ color: 0x6a4430, roughness: 0.62 }));
    const hairMat = resources.track(new MeshStandardMaterial({ color: 0x141010, roughness: 0.8 }));
    const shirt = resources.track(new MeshStandardMaterial({ color: 0x3c5068, roughness: 0.9 }));
    const cardboard = resources.track(new MeshStandardMaterial({ color: 0xe8e0d0, roughness: 0.85 }));
    const wire = resources.track(new MeshStandardMaterial({ color: 0x9a9a9a, roughness: 0.4, metalness: 0.8 }));
    const glassGreen = resources.track(new MeshStandardMaterial({ color: 0x2c6a2c, roughness: 0.12, metalness: 0.1, transparent: true, opacity: 0.88 }));
    const rugMat = resources.track(new MeshStandardMaterial({ color: 0x5a3a44, roughness: 0.98 }));

    const add = (geometry: BufferGeometry, material: MeshStandardMaterial | ShaderMaterial | MeshBasicMaterial): Mesh => {
      const mesh = new Mesh(resources.track(geometry), material);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      group.add(mesh);
      return mesh;
    };
    add(new PlaneGeometry(5, 5).rotateX(-Math.PI / 2), floor);
    add(new PlaneGeometry(5, 2.6).translate(0, 1.3, -2.5), wall);
    add(new PlaneGeometry(5, 2.6).rotateY(Math.PI / 2).translate(-2.5, 1.3, 0), wall);
    add(new PlaneGeometry(5, 2.6).rotateY(-Math.PI / 2).translate(2.5, 1.3, 0), wall);
    add(new PlaneGeometry(5, 2.6).rotateY(Math.PI).translate(0, 1.3, 2.5), wall);
    add(new PlaneGeometry(5, 5).rotateX(Math.PI / 2).translate(0, 2.6, 0), wall);
    add(new PlaneGeometry(2.4, 1.6).rotateX(-Math.PI / 2).translate(0, 0.005, -0.7), rugMat);
    // The window on the left wall, with the city in it.
    const city = new Mesh(resources.track(new PlaneGeometry(1.5, 1.2)), resources.track(new MeshBasicMaterial({ map: resources.track(toTexture(nightSky(tex))) })));
    city.rotation.y = Math.PI / 2;
    city.position.set(-2.49, 1.5, 0.4);
    group.add(city);

    // The sofa along the back wall.
    add(placed(new RoundedBoxGeometry(2.2, 0.42, 0.9, 3, 0.08), 0, 0.21, -1.95), sofaMat);
    add(placed(new RoundedBoxGeometry(2.2, 0.55, 0.24, 3, 0.08), 0, 0.64, -2.33), sofaMat);
    for (const x of [-1.04, 1.04]) {
      add(placed(new RoundedBoxGeometry(0.22, 0.64, 0.9, 3, 0.08), x, 0.32, -1.95), sofaMat);
    }
    add(placed(new RoundedBoxGeometry(0.42, 0.14, 0.36, 3, 0.06), -0.8, 0.5, -1.98, 0.1), throwMat);

    // Him, on his side facing the room, knees drawn up under the throw: the
    // procedural stand-in, replaced below by the sculpted mesh when it loads.
    const procedural = group.children.length;
    const throwGeometry = new PlaneGeometry(1.75, 0.95, 48, 24);
    throwGeometry.rotateX(-Math.PI / 2);
    const tp = throwGeometry.getAttribute('position') as BufferAttribute;
    for (let i = 0; i < tp.count; i += 1) {
      const x = tp.getX(i);
      const z = tp.getZ(i);
      // Shoulder, waist, hip, thigh, knees bent forward.
      const shoulder = 0.2 * Math.exp(-Math.pow((x + 0.5) / 0.16, 2) - Math.pow(z / 0.2, 2));
      const hip = 0.24 * Math.exp(-Math.pow((x + 0.02) / 0.2, 2) - Math.pow(z / 0.2, 2));
      const legs = 0.15 * Math.exp(-Math.pow((x - 0.38) / 0.26, 2) - Math.pow((z - 0.12) / 0.17, 2));
      const body = Math.max(shoulder, hip, legs) + 0.07 * Math.exp(-Math.pow(z / 0.22, 2));
      const hang = Math.max(0, Math.abs(z) - 0.42) * 1.6;
      tp.setY(i, 0.43 + body - hang);
    }
    throwGeometry.computeVertexNormals();
    add(placed(throwGeometry, 0.1, 0, -1.92), throwMat);
    // Shoulder and arm out of the throw, the arm hanging over the edge.
    add(new SphereGeometry(1, 20, 12).scale(0.1, 0.1, 0.12).translate(-0.56, 0.6, -1.86), shirt);
    const limb = (from: Vector3, to: Vector3, radius: number, material: MeshStandardMaterial): void => {
      const length = from.distanceTo(to);
      const mesh = add(new CapsuleGeometry(radius, Math.max(0.01, length - radius * 2), 4, 12), material);
      mesh.position.lerpVectors(from, to, 0.5);
      mesh.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), to.clone().sub(from).normalize());
    };
    limb(new Vector3(-0.52, 0.6, -1.74), new Vector3(-0.42, 0.42, -1.48), 0.045, shirt);
    limb(new Vector3(-0.42, 0.42, -1.48), new Vector3(-0.36, 0.12, -1.38), 0.036, skin);
    add(new RoundedBoxGeometry(0.07, 0.11, 0.03, 2, 0.012).translate(-0.34, 0.07, -1.36), skin);
    // His head on the cushion: crown toward the arm of the sofa, face to the room.
    const head = sculptedHead(resources, { size: 0.11, skin, hair: hairMat });
    head.quaternion.setFromRotationMatrix(new Matrix4().makeBasis(new Vector3(0, 1, 0), new Vector3(-1, 0, 0), new Vector3(0, 0, 1)));
    head.position.set(-0.76, 0.66, -1.92);
    group.add(head);
    const headRest = head.quaternion.clone();
    const headTurned = headRest.clone().multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), 0.35));
    const figure = new Group();
    figure.add(...group.children.slice(procedural));
    group.add(figure);
    // Where his face is, for the framing below.
    const faceAt = new Vector3(-0.72, 0.62, -1.9);
    // The sculpted mesh of him under the throw (systems/models.ts): from the
    // primitives a blind critic saw a doll on a sofa. Lying along x with his
    // head to -x and the hanging arm toward the room (+z), as the sofa wants.
    const sculpted = await loadModel(resources, brotherUrl);
    if (sculpted) {
      figure.visible = false;
      group.add(sculpted);
      fitModel(sculpted, new Vector3(1.72, 2, 2), new Vector3(-0.02, 0, -1.7));
      const fitted = new Box3().setFromObject(sculpted);
      const size = fitted.getSize(new Vector3());
      // The body's underside is about a third of the way up the box (the hand
      // hangs below it), and the body lies behind the arm: put it on the seat.
      sculpted.position.y += 0.43 - (fitted.min.y + size.y * 0.35);
      sculpted.position.z += -1.94 - (fitted.min.z + size.z * 0.3);
      const settled = new Box3().setFromObject(sculpted);
      faceAt.set(settled.min.x + (settled.max.x - settled.min.x) * 0.15, settled.min.y + (settled.max.y - settled.min.y) * 0.85, settled.min.z + (settled.max.z - settled.min.z) * 0.25);
    }
    const stirAxis = new Vector3(1, 0, 0);
    const stirRest = sculpted?.quaternion.clone() ?? new Quaternion();
    // A real shift toward the room, and it stays: a twitch that settled back
    // where it began read as nothing at all.
    const stirred = stirRest.clone().premultiply(new Quaternion().setFromAxisAngle(stirAxis, 0.16));

    // The telly on the right wall, facing the sofa across the room.
    add(placed(new RoundedBoxGeometry(0.42, 0.45, 1.4, 2, 0.02), 2.25, 0.225, -0.7), unitMat);
    add(placed(new RoundedBoxGeometry(0.06, 0.7, 1.2, 2, 0.015), 2.42, 1.0, -0.7), unitMat);
    const tv = tvMaterial(resources);
    const screen = new Mesh(resources.track(new PlaneGeometry(1.1, 0.62)), tv);
    screen.rotation.y = -Math.PI / 2;
    screen.position.set(2.385, 1.0, -0.7);
    group.add(screen);
    add(placed(new RoundedBoxGeometry(0.24, 0.07, 0.36, 2, 0.01), 2.2, 0.485, -0.3), unitMat);
    const box = new Mesh(resources.track(new PlaneGeometry(0.2, 0.06)), resources.track(new MeshBasicMaterial({ map: resources.track(toTexture(cableBoxFace())) })));
    box.rotation.y = -Math.PI / 2;
    box.position.set(2.078, 0.485, -0.3);
    group.add(box);
    const boxGlow = volumetricGlow(resources, { radius: 0.16, color: 0x4dff8a, intensity: 0.5, softness: 2.2 });
    boxGlow.mesh.position.set(2.0, 0.49, -0.3);
    group.add(boxGlow.mesh);
    const tvLight = new PointLight(0x6a90ff, 14, 8, 1.6);
    tvLight.position.set(1.9, 1.0, -0.7);
    group.add(tvLight);

    // The coffee table, and what is on it.
    add(placed(new RoundedBoxGeometry(1.1, 0.05, 0.6, 2, 0.01), 0, 0.42, -0.75), unitMat);
    for (const [x, z] of [[-0.5, -0.99], [0.5, -0.99], [-0.5, -0.51], [0.5, -0.51]] as const) {
      add(new CylinderGeometry(0.02, 0.02, 0.4, 8).translate(x, 0.2, z), unitMat);
    }
    // A takeaway carton: tapered, folded at the top, with its wire handle.
    add(new CylinderGeometry(0.075, 0.055, 0.12, 4).rotateY(Math.PI / 4).translate(-0.22, 0.505, -0.78), cardboard);
    add(new TorusGeometry(0.06, 0.004, 6, 16, Math.PI).translate(-0.22, 0.565, -0.78), wire);
    // A bottle: body, shoulder and neck.
    add(new CylinderGeometry(0.032, 0.034, 0.17, 14).translate(0.24, 0.53, -0.7), glassGreen);
    add(new CylinderGeometry(0.012, 0.03, 0.07, 14).translate(0.24, 0.65, -0.7), glassGreen);
    // The remote, on the floor under his hand.
    // Grey, not black on a dark floor, with a row of pale buttons, so it reads.
    const remoteMat = resources.track(new MeshStandardMaterial({ color: 0x5a5a60, roughness: 0.45 }));
    add(placed(new RoundedBoxGeometry(0.055, 0.025, 0.19, 2, 0.008), -0.3, 0.013, -1.2, 0.5), remoteMat);
    for (let b = 0; b < 4; b += 1) {
      add(new SphereGeometry(0.008, 8, 6).translate(-0.3 + Math.sin(0.5) * (b * 0.03 - 0.04), 0.027, -1.2 + Math.cos(0.5) * (b * 0.03 - 0.04)), cardboard);
    }

    const night = new HemisphereLight(0x6a74a4, 0x2a221c, 0.9);
    group.add(night);
    const street = new PointLight(0xffb070, 4, 7, 2);
    street.position.set(-2.2, 1.6, 0.4);
    group.add(street);
    resources.onDispose(() => {
      tvLight.dispose();
      night.dispose();
      street.dispose();
    });

    const warp = streaks(resources, rng.stream('brother-warp'), 0xffd6a8);
    scene.add(warp.lines);

    const director = new Director(SOMEONE_BEATS);
    director.onBeat((beat) => {
      if (beat.caption !== undefined) {
        context.captions.show(beat.caption, 9);
      }
    });
    const choices = choiceQueue(context);

    // The look is set once and stays the player's; the scene moves only where
    // he stands. Each standpoint is placed back along that one look from what
    // the beat is about: his brother's face, then the telly and the cable box.
    const yaw = -0.34;
    const pitch = -0.36;
    const forward = new Vector3(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));
    const boxAt = new Vector3(2.15, 0.7, -0.45);
    const atHim = faceAt.clone().addScaledVector(forward, -3.0);
    const atBox = boxAt.clone().addScaledVector(forward, -2.3);
    const close = faceAt.clone().addScaledVector(forward, -2.4);
    context.rig.setMode('embodied');
    context.rig.position.copy(atHim);
    context.rig.orient(yaw, pitch);
    context.rig.setSway(0.7);
    context.rig.setRoll(0);
    context.rig.setPulse(0);
    standardGrade(context, { drain: 0.3, exposure: 1.55, bloom: 0.7, wash: [0.8, 0.88, 1] });
    context.audio.room(0.08, 400);
    context.audio.drone(0.08, 50, 6);
    context.audio.shimmer(0.18);
    context.audio.heartbeat(false);

    let asked = false;
    const home = homeward(context, choices, 'obe.someone-you-love');
    let spokeAt: number | undefined;
    let back: number | undefined;
    let detailsAt: number | undefined;
    const p = new Vector3();
    return {
      update(_delta, elapsed) {
        director.updateTo(elapsed);
        const { beat, t } = director.state;
        setU(tv, 'uTime', elapsed);
        tvLight.intensity = 13 + Math.sin(elapsed * 3.1) * 2 + Math.sin(elapsed * 7.3) * 1.2;
        boxGlow.update(elapsed, context.camera);
        // The crossing is the dark rushing past, and the flat only at its end:
        // drawn behind the streaks the whole way, it gave the arrival away.
        const crossing = beat.id === 'crossing' ? 1 - ease.in(t) : 0;
        warp.update(elapsed, context.camera, crossing);
        group.visible = beat.id !== 'crossing' || t > 0.82;
        context.post.grade.exposure = 1.55 + crossing * 0.6;

        // Where he stands, beat by beat. The move to the cable box takes a
        // few seconds of wall clock, not most of the beat: on a phone the box
        // is only in the frame once he is there.
        if (beat.id === 'details') {
          detailsAt ??= elapsed;
          context.rig.position.lerpVectors(atHim, atBox, ease.inOut(clamp01((elapsed - detailsAt) / 2.5)));
        } else if (beat.id === 'stay') {
          back ??= elapsed;
          const home = ease.inOut(clamp01((elapsed - back) / 5));
          p.lerpVectors(atBox, atHim, home);
          if (spokeAt !== undefined) {
            p.lerp(close, ease.inOut(clamp01((elapsed - spokeAt) / 4)));
          }
          context.rig.position.copy(p);
        }
        // He turns his face toward the sound of his name.
        if (spokeAt !== undefined) {
          const turn = ease.inOut(clamp01((elapsed - spokeAt - 1.5) / 2));
          head.quaternion.copy(headRest).slerp(headTurned, turn);
          // The mesh cannot turn its head alone: the whole of him stirs, a
          // shrug toward the room, the way a sleeper moves at a voice.
          sculpted?.quaternion.copy(stirRest).slerp(stirred, turn);
        }

        if (beat.id === 'stay' && !asked) {
          asked = true;
          choices.enqueue(() => ({
            title: 'His brother, asleep.',
            body: 'He cannot touch anything here. He is not sure that is all he can do.',
            actions: [
              {
                id: 'name',
                label: 'Say his name',
                onPick: () => {
                  spokeAt = elapsed;
                  context.soul.harmony += 1;
                  context.captions.show('He says his brother’s name. On the sofa his brother stirs, shifts toward the sound with his eyes shut, and says, “Mm?”', 10);
                  home.schedule(elapsed + 8, elapsed);
                  choices.answered();
                },
              },
              {
                id: 'stay',
                label: 'Just stay a minute',
                onPick: () => {
                  context.soul.attachment = clamp01(context.soul.attachment - 0.05);
                  context.captions.show('He stays a minute, the way you would if you could. The telly hums. His brother breathes.', 10);
                  home.schedule(elapsed + 7, elapsed);
                  choices.answered();
                },
              },
            ],
          }));
        }
        home.update(elapsed);
      },
      probe() {
        return { spoke: spokeAt === undefined ? 0 : 1, pulled: home.offered ? 1 : 0, sculpted: sculpted ? 1 : 0 };
      },
      ...beatApi(director),
    };
  },
};

// --- another world -----------------------------------------------------------------------

const WORLD_BEATS: readonly Beat[] = [
  { id: 'crossing', seconds: 9, caption: 'Up through the roof, the cloud, the black. Then further than that.' },
  { id: 'arrival', seconds: 11, caption: 'Not here. Not anywhere he has a name for. Two suns going down over a sea that gives off its own light.' },
  { id: 'the-others', seconds: 11, caption: 'He is not the only one awake. Shapes of light along the shore turn, all together, toward him.' },
  { id: 'stay', seconds: 1, hold: true },
];

/** A bundled picture as a texture, or undefined if it cannot be had. */
function loadPicture(tracker: ResourceTracker, url: string): Promise<Texture | undefined> {
  return new Promise((resolve) => {
    new TextureLoader().load(
      url,
      (texture: Texture) => {
        texture.colorSpace = SRGBColorSpace;
        tracker.track(texture);
        resolve(texture);
      },
      undefined,
      () => {
        resolve(undefined);
      },
    );
  });
}

/** Slate roof tiles under the moon, for the roof he rises through. */
function roofTiles(rng: Rng): HTMLCanvasElement {
  const { ctx, el } = canvas2d(256, 256);
  ctx.fillStyle = '#15161c';
  ctx.fillRect(0, 0, 256, 256);
  for (let row = 0; row < 16; row += 1) {
    for (let col = 0; col < 9; col += 1) {
      const v = Math.round(rng.range(34, 60));
      ctx.fillStyle = `rgb(${String(v)},${String(v + 2)},${String(v + 10)})`;
      ctx.fillRect(col * 30 + (row % 2) * 15 - 15 + 1, row * 16 + 1, 28, 14);
      ctx.fillStyle = 'rgba(160,180,230,0.18)';
      ctx.fillRect(col * 30 + (row % 2) * 15 - 15 + 1, row * 16 + 13, 28, 2);
    }
  }
  return el;
}

/**
 * The beings on the shore: the generated figure (`being.glb`) drawn four
 * times in a light of its own, with a rim where it turns from the view, so a
 * turn of the body reads. Primitive glows read as pawns, lamps and candles.
 */
function beingMaterial(tracker: ResourceTracker, height: number): ShaderMaterial {
  return tracker.track(new ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uHeight: { value: height } },
    vertexShader: /* glsl */ `
      varying vec3 vNormal;
      varying vec3 vView;
      varying float vY;
      void main() {
        vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.0);
        vNormal = normalize(mat3(modelMatrix * instanceMatrix) * normal);
        vView = normalize(cameraPosition - w.xyz);
        vY = position.y;
        gl_Position = projectionMatrix * viewMatrix * w;
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform float uTime;
      uniform float uHeight;
      varying vec3 vNormal;
      varying vec3 vView;
      varying float vY;
      void main() {
        vec3 n = normalize(vNormal);
        float facing = abs(dot(n, normalize(vView)));
        float rim = pow(1.0 - facing, 2.4);
        // Lit from the suns behind them and from the sea below: enough shape
        // that a face, a shoulder and a turn can be read.
        float key = max(dot(n, normalize(vec3(-0.2, 0.55, -0.8))), 0.0);
        float under = max(dot(n, vec3(0.0, -0.6, 0.8)), 0.0);
        float y = clamp(vY / uHeight, 0.0, 1.0);
        vec3 core = mix(vec3(0.78, 0.82, 1.0), vec3(1.0, 0.93, 0.82), y);
        float shimmer = 0.88 + 0.12 * sin(vY * 16.0 - uTime * 2.2);
        vec3 c = core * (0.42 + 0.38 * facing + 0.35 * key) * shimmer
          + vec3(0.35, 0.95, 0.9) * under * 0.25
          + vec3(0.8, 0.95, 1.0) * rim * 1.5;
        gl_FragColor = vec4(c, 1.0);
      }
    `,
  }));
}

export const obeAnotherWorldScene: SceneDefinition = {
  id: 'obe.another-world',
  title: 'Another world',
  discarnate: true,
  exits: [{ id: 'back', label: 'Let it take him back', to: 'obe.return' }],
  async create(context: SceneContext): Promise<SceneInstance> {
    rememberVisit(context, 'world');
    const { resources, scene, rng } = context;

    const sky = skyDome(resources, 400);
    scene.add(sky.mesh);
    // Everything of the place itself, hidden while he is still on his way.
    const world = new Group();
    scene.add(world);

    // The far world is a painting (generated: research/lore-bible.md § 14):
    // the two suns going down together, the ringed planet, the glowing sea
    // and the spires on the headlands. Built from primitives the suns read as
    // a star, the planet as a sticker and the spires as paper. It hangs at a
    // fixed distance from the eye with its horizon at eye level, as a sky
    // does, and the near shore is real geometry in front of it.
    const picture = await loadPicture(resources, otherWorldUrl);
    const BACK = { distance: 300, width: 900, height: 900 * (877 / 2048), horizonFromTop: 0.64 };
    const backdrop = new Mesh(resources.track(new PlaneGeometry(BACK.width, BACK.height)), resources.track(new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { uMap: { value: picture ?? null }, uHas: { value: picture ? 1 : 0 } },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
      `,
      fragmentShader: /* glsl */ `
        precision highp float;
        uniform sampler2D uMap;
        uniform float uHas;
        varying vec2 vUv;
        void main() {
          vec3 c = texture2D(uMap, vUv).rgb;
          // Its sides and top go into the sky dome rather than ending.
          float edge = smoothstep(0.0, 0.1, vUv.x) * smoothstep(1.0, 0.9, vUv.x) * smoothstep(1.0, 0.88, vUv.y);
          gl_FragColor = vec4(c, edge * uHas);
        }
      `,
    })));
    backdrop.renderOrder = -5;
    world.add(backdrop);

    // The strand: dark sand, wet toward the water, holding the sea's light and
    // the path of the two suns.
    const strandMaterial = resources.track(new ShaderMaterial({
      uniforms: { uTime: { value: 0 } },
      vertexShader: /* glsl */ `
        varying vec3 vWorld;
        void main() { vec4 w = modelMatrix * vec4(position, 1.0); vWorld = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }
      `,
      fragmentShader: /* glsl */ `
        precision highp float;
        uniform float uTime;
        varying vec3 vWorld;
        ${NOISE}
        void main() {
          float grain = fbm(vec3(vWorld.xz * 1.7, 0.0), 3);
          float ripple = fbm(vec3(vWorld.x * 0.18, vWorld.z * 0.7, 3.0), 3);
          vec3 sand = mix(vec3(0.07, 0.045, 0.07), vec3(0.2, 0.12, 0.14), grain * 0.6 + ripple * 0.4);
          float wet = smoothstep(-6.0, -21.0, vWorld.z);
          float spread = 1.6 + max(0.0, -vWorld.z - 4.0) * 0.07;
          float path = exp(-pow((vWorld.x - 0.4) / spread, 2.0));
          vec3 mirror = vec3(0.06, 0.42, 0.48) * (0.6 + 0.4 * ripple) + vec3(1.0, 0.52, 0.2) * path * (0.5 + 0.5 * ripple);
          float wash = smoothstep(0.58, 0.85, fbm(vec3(vWorld.xz * vec2(0.07, 0.35), uTime * 0.12), 3)) * wet;
          vec3 c = mix(sand, sand * 0.4 + mirror * 0.55, wet);
          c += vec3(0.2, 0.95, 0.85) * wash * 0.4;
          gl_FragColor = vec4(c, 1.0);
        }
      `,
    }));
    const strand = new Mesh(resources.track(new PlaneGeometry(260, 72)), strandMaterial);
    strand.rotation.x = -Math.PI / 2;
    strand.position.set(0, 0, 7);
    world.add(strand);

    // The near sea, glowing, going clear into the painted one beyond it.
    const nearSea = new Mesh(resources.track(new PlaneGeometry(400, 110)), resources.track(new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { uTime: { value: 0 } },
      vertexShader: /* glsl */ `
        varying vec3 vWorld;
        void main() { vec4 w = modelMatrix * vec4(position, 1.0); vWorld = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }
      `,
      fragmentShader: /* glsl */ `
        precision highp float;
        uniform float uTime;
        varying vec3 vWorld;
        ${NOISE}
        void main() {
          float n = fbm(vec3(vWorld.xz * vec2(0.05, 0.12), uTime * 0.08), 4);
          float glints = pow(fbm(vec3(vWorld.xz * vec2(0.3, 0.9), uTime * 0.35), 3), 5.0) * 5.0;
          float path = exp(-pow((vWorld.x - 0.4) / (3.0 - vWorld.z * 0.06), 2.0));
          vec3 c = mix(vec3(0.02, 0.2, 0.26), vec3(0.15, 0.75, 0.72), n) * (0.55 + glints) + vec3(1.0, 0.55, 0.22) * path * glints * 0.6;
          float a = smoothstep(-130.0, -40.0, vWorld.z) * smoothstep(-22.0, -27.0, vWorld.z) * 0.92;
          gl_FragColor = vec4(c, a);
        }
      `,
    })));
    nearSea.rotation.x = -Math.PI / 2;
    nearSea.position.set(0, 0.02, -78);
    world.add(nearSea);
    // The surf: crests of light rolling in to the strand.
    const surfMaterial = resources.track(new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      uniforms: { uTime: { value: 0 } },
      vertexShader: /* glsl */ `
        varying vec3 vWorld;
        void main() { vec4 w = modelMatrix * vec4(position, 1.0); vWorld = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }
      `,
      fragmentShader: /* glsl */ `
        precision highp float;
        uniform float uTime;
        varying vec3 vWorld;
        ${NOISE}
        void main() {
          float bend = fbm(vec3(vWorld.x * 0.05, 1.0, uTime * 0.05), 3) * 6.0;
          float z = vWorld.z + bend;
          float crest = pow(0.5 + 0.5 * sin(z * 0.7 + uTime * 0.9), 14.0);
          float lace = smoothstep(0.35, 0.75, fbm(vec3(vWorld.x * 0.6, z * 1.5, uTime * 0.4), 3));
          float band = smoothstep(-34.0, -27.0, vWorld.z) * smoothstep(-17.0, -22.0, vWorld.z);
          gl_FragColor = vec4(vec3(0.25, 1.0, 0.88) * crest * (0.4 + 0.8 * lace) * band * 0.9, 1.0);
        }
      `,
    }));
    const surf = new Mesh(resources.track(new PlaneGeometry(260, 20)), surfMaterial);
    surf.rotation.x = -Math.PI / 2;
    surf.position.set(0, 0.06, -25);
    world.add(surf);

    // Dark rocks along the strand, as there are in the painting's foreground.
    const rockMaterial = resources.track(new MeshStandardMaterial({ color: 0x2a1c24, roughness: 0.75 }));
    const rocks = new InstancedMesh(resources.track(new IcosahedronGeometry(1, 1)), rockMaterial, 18);
    const rockRng = rng.stream('world-rocks');
    const rm = new Matrix4();
    const rq = new Quaternion();
    for (let i = 0; i < 18; i += 1) {
      const side = i % 2 === 0 ? -1 : 1;
      const size = rockRng.range(0.4, 1.6);
      rq.setFromAxisAngle(new Vector3(rockRng.range(-1, 1), 1, rockRng.range(-1, 1)).normalize(), rockRng.range(0, 6));
      rm.compose(new Vector3(side * rockRng.range(4.5, 40), -size * 0.35, rockRng.range(-19, 12)), rq, new Vector3(size * rockRng.range(1, 1.8), size * rockRng.range(0.5, 0.9), size));
      rocks.setMatrixAt(i, rm);
    }
    rocks.instanceMatrix.needsUpdate = true;
    rocks.castShadow = true;
    world.add(rocks);

    // The others, standing at the water's edge and looking out to sea.
    const BEING_HEIGHT = 2.2;
    const stand = [
      new Vector3(-2.7, 0, -6.6),
      new Vector3(-0.95, 0, -5.4),
      new Vector3(0.95, 0, -5.9),
      new Vector3(2.8, 0, -6.9),
    ];
    const beingModel = await loadModel(resources, beingUrl);
    const beingLight = beingMaterial(resources, BEING_HEIGHT);
    // The mesh faces +z; turned half round it looks out to sea.
    const crowd = beingModel ? instancedFrom(resources, beingModel, stand.length, BEING_HEIGHT, 0) : [];
    for (const part of crowd) {
      part.material = beingLight;
      part.castShadow = false;
      world.add(part);
    }
    const fallback = crowd.length > 0 ? [] : stand.map((at, i) => {
      const figure = figureOfLight(resources, { height: BEING_HEIGHT, color: 0xf6e8ff, accent: 0x9fe6ff, seed: 3.1 + i * 1.7 });
      figure.group.position.copy(at);
      world.add(figure.group);
      return figure;
    });
    const pools = stand.map((at) => {
      const glow = volumetricGlow(resources, { radius: 1.6, color: 0xbfe8ff, intensity: 0.45, softness: 2.2 });
      glow.mesh.position.copy(at).add(new Vector3(0, 0.25, 0));
      world.add(glow.mesh);
      return glow;
    });
    const placing = new Matrix4();
    const turning = new Quaternion();
    const up = new Vector3(0, 1, 0);

    const light = new DirectionalLight(0xffa878, 2.0);
    light.position.set(0, 14, -100);
    const fill = new HemisphereLight(0x9a70d0, 0x2a9a9a, 0.9);
    world.add(light, fill);
    resources.onDispose(() => {
      light.dispose();
      fill.dispose();
    });

    // --- the way there: the roof, the cloud, the black --------------------------
    const roof = new Mesh(resources.track(new PlaneGeometry(70, 70)), resources.track(new MeshBasicMaterial({ map: resources.track(toTexture(roofTiles(rng.stream('world-roof')), new Vector2(6, 6))) })));
    roof.rotation.x = -Math.PI / 2;
    scene.add(roof);
    const cloudMaterial = resources.track(new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: DoubleSide,
      uniforms: { uTime: { value: 0 } },
      vertexShader: /* glsl */ `
        varying vec3 vWorld;
        void main() { vec4 w = modelMatrix * vec4(position, 1.0); vWorld = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }
      `,
      fragmentShader: /* glsl */ `
        precision highp float;
        uniform float uTime;
        varying vec3 vWorld;
        ${NOISE}
        void main() {
          float n = fbm(vec3(vWorld.xz * 0.012 + vec2(uTime * 0.02, 0.0), uTime * 0.03), 5);
          float a = smoothstep(0.38, 0.66, n);
          vec3 c = mix(vec3(0.16, 0.18, 0.26), vec3(0.62, 0.68, 0.82), smoothstep(0.45, 0.8, n));
          gl_FragColor = vec4(c, a * 0.96);
        }
      `,
    }));
    const clouds = new Mesh(resources.track(new PlaneGeometry(3000, 3000)), cloudMaterial);
    clouds.rotation.x = -Math.PI / 2;
    scene.add(clouds);

    const warp = streaks(resources, rng.stream('world-warp'), 0xd8e4ff);
    scene.add(warp.lines);
    const director = new Director(WORLD_BEATS);
    director.onBeat((beat) => {
      if (beat.caption !== undefined) {
        context.captions.show(beat.caption, 10);
      }
    });
    const choices = choiceQueue(context);

    // On the strand behind them, at the height of someone standing on a dune,
    // looking out over them to the suns; then down among them.
    const high = new Vector3(0, 3.1, 15);
    const low = new Vector3(0, 1.8, 2.6);
    context.rig.setMode('embodied');
    context.rig.position.copy(high);
    context.rig.orient(0, -0.075);
    context.rig.setSway(0.6);
    context.rig.setRoll(0);
    context.rig.setPulse(0);
    const WASH: [number, number, number] = [1, 0.9, 1];
    standardGrade(context, { drain: 0, exposure: 1.0, bloom: 0.5, wash: WASH });
    context.audio.room(0.04, 2000);
    context.audio.drone(0.14, 62, 14);
    context.audio.shimmer(0.38);
    context.audio.heartbeat(false);

    const night = { top: new Color(0x0a1028), horizon: new Color(0x26325c) };
    const black = new Color(0x000000);
    const here = { top: new Color(0x241040), horizon: new Color(0xd0607a) };
    const top = new Color();
    const horizon = new Color();
    const suns = new Vector3(0, 0.03, -1).normalize();
    const sunColour = new Color(0xffb070);

    let asked = false;
    let descending: number | undefined;
    const home = homeward(context, choices, 'obe.another-world');
    let turnedAll = 0;
    return {
      update(_delta, elapsed) {
        director.updateTo(elapsed);
        const { beat, t } = director.state;
        const camera = context.camera;
        sky.update(elapsed);
        setU(strandMaterial, 'uTime', elapsed);
        setU(nearSea.material, 'uTime', elapsed);
        setU(surfMaterial, 'uTime', elapsed);
        setU(cloudMaterial, 'uTime', elapsed);
        setU(beingLight, 'uTime', elapsed);
        backdrop.position.set(camera.position.x, camera.position.y + (BACK.horizonFromTop - 0.5) * BACK.height, camera.position.z - BACK.distance);

        // The way there, by the share of the crossing gone.
        const grade = context.post.grade;
        if (beat.id === 'crossing') {
          const roofGone = ease.in(clamp01(t / 0.28));
          roof.visible = t < 0.34;
          roof.position.set(camera.position.x, camera.position.y - 0.7 - roofGone * 70, camera.position.z);
          const cloudAt = camera.position.y + 9 - ease.inOut(clamp01((t - 0.12) / 0.36)) * 110;
          clouds.visible = t < 0.62;
          clouds.position.set(camera.position.x, cloudAt, camera.position.z);
          // Inside the cloud the whole view goes to grey.
          const inside = clamp01(1 - Math.abs(cloudAt - camera.position.y) / 7);
          const dark = ease.inOut(clamp01((t - 0.3) / 0.22));
          top.copy(night.top).lerp(black, dark);
          horizon.copy(night.horizon).lerp(black, dark);
          sky.set({ top, horizon, sun: suns, sunColor: black, stars: dark, flicker: 0 });
          const rush = clamp01((t - 0.48) / 0.2) * (1 - clamp01((t - 0.9) / 0.08));
          warp.update(elapsed, camera, rush);
          const arriving = clamp01((t - 0.86) / 0.14);
          world.visible = t >= 0.9;
          grade.washColor = inside > arriving ? [0.72, 0.76, 0.86] : [1, 0.96, 1];
          grade.washAmount = Math.max(inside * 0.85, Math.sin(arriving * Math.PI) * 0.8);
          grade.exposure = 1.0 + Math.sin(arriving * Math.PI) * 1.2;
        } else {
          roof.visible = false;
          clouds.visible = false;
          world.visible = true;
          warp.update(elapsed, camera, 0);
          top.copy(here.top);
          horizon.copy(here.horizon);
          sky.set({ top, horizon, sun: suns, sunColor: sunColour, stars: 0.3, flicker: 0 });
          grade.washColor = WASH;
          grade.washAmount = 0.03;
          grade.exposure = 1.0;
        }

        // They look out to sea; as he arrives among them they turn, one after
        // another, all the way round to him.
        const turnT = beat.id === 'the-others' ? clamp01(t * 1.25) : beat.id === 'stay' ? 1 : 0;
        turnedAll = turnT;
        stand.forEach((at, i) => {
          const own = ease.inOut(clamp01((turnT - i * 0.1) / 0.6));
          const yaw = Math.PI * (1 - own) + Math.sin(elapsed * 0.4 + i) * 0.04;
          const bob = Math.sin(elapsed * 0.9 + i * 1.3) * 0.04;
          if (crowd.length > 0) {
            turning.setFromAxisAngle(up, yaw);
            placing.compose(new Vector3(at.x, at.y + bob, at.z), turning, new Vector3(1, 1, 1));
            for (const part of crowd) {
              part.setMatrixAt(i, placing);
            }
          }
          const figure = fallback[i];
          if (figure) {
            figure.group.rotation.y = yaw;
            setU(figure.material, 'uTime', elapsed);
          }
          pools[i]?.update(elapsed, camera);
        });
        for (const part of crowd) {
          part.instanceMatrix.needsUpdate = true;
        }
        if (descending !== undefined) {
          const d = ease.inOut(clamp01((elapsed - descending) / 6));
          context.rig.position.lerpVectors(high, low, d);
        }

        if (beat.id === 'stay' && !asked) {
          asked = true;
          choices.enqueue(() => ({
            title: 'They have seen him.',
            body: 'They do not seem surprised. They seem to have been expecting someone.',
            actions: [
              {
                id: 'down',
                label: 'Go down to them',
                onPick: () => {
                  descending = elapsed;
                  context.soul.harmony += 1;
                  context.captions.show('He goes down. They make room for him the way you would for someone late to a table.', 10);
                  home.schedule(elapsed + 9, elapsed);
                  choices.answered();
                },
              },
              {
                id: 'look',
                label: 'Stay up here and look',
                onPick: () => {
                  context.captions.show('He stays up in the light of the two suns and looks until it is enough.', 10);
                  home.schedule(elapsed + 8, elapsed);
                  choices.answered();
                },
              },
            ],
          }));
        }
        home.update(elapsed);
      },
      probe() {
        return {
          turned: director.state.beat.id === 'stay' ? 1 : 0,
          turning: turnedAll,
          pulled: home.offered ? 1 : 0,
          backdrop: picture ? 1 : 0,
          beings: crowd.length > 0 ? stand.length : 0,
        };
      },
      ...beatApi(director),
    };
  },
};

// --- another time ------------------------------------------------------------------------

const TIME_BEATS: readonly Beat[] = [
  { id: 'crossing', seconds: 8, caption: 'He thinks of then, and the sun starts going round, faster, until the days are a flicker.' },
  { id: 'arrival', seconds: 11, caption: 'It stops. Sand, a low red sun, and men hauling a block of stone up a ramp toward a building that is not finished yet.' },
  { id: 'the-work', seconds: 10, caption: 'Nobody sees him. The rope creaks. Somebody is singing to keep the pull together.' },
  { id: 'stay', seconds: 1, hold: true },
];

/** Limestone blocks in courses, each a little different, with dark joints. */
function masonry(rng: Rng): HTMLCanvasElement {
  const { ctx, el } = canvas2d(512, 128);
  ctx.fillStyle = '#5a4630';
  ctx.fillRect(0, 0, 512, 128);
  // Big, uneven blocks: small regular ones read as a garden wall.
  for (let row = 0; row < 3; row += 1) {
    const offset = row % 2 === 0 ? 0 : 22;
    for (let col = -1; col < 12; col += 1) {
      const v = rng.range(-22, 18);
      const w = 42 + rng.range(-5, 5);
      ctx.fillStyle = `rgb(${String(Math.round(204 + v))},${String(Math.round(166 + v))},${String(Math.round(112 + v * 0.8))})`;
      ctx.fillRect(col * 43 + offset + 1.5, row * 43 + 1.5, w - 3, 40);
    }
  }
  speckle(ctx, rng, 512, 128, 4000, 0.08);
  return el;
}

/** The ramp's face: packed mud and rubble, with a timber laid across it every few metres. */
function rampFace(rng: Rng): HTMLCanvasElement {
  const { ctx, el } = canvas2d(128, 128);
  ctx.fillStyle = '#c99a62';
  ctx.fillRect(0, 0, 128, 128);
  speckle(ctx, rng, 128, 128, 2600, 0.12);
  ctx.fillStyle = '#6a4a2a';
  ctx.fillRect(56, 0, 12, 128);
  ctx.fillStyle = 'rgba(255,220,170,0.25)';
  ctx.fillRect(56, 0, 2, 128);
  return el;
}

export const obeAnotherTimeScene: SceneDefinition = {
  id: 'obe.another-time',
  title: 'Another time',
  discarnate: true,
  exits: [{ id: 'back', label: 'Let it take him back', to: 'obe.return' }],
  async create(context: SceneContext): Promise<SceneInstance> {
    rememberVisit(context, 'time');
    const { resources, scene, rng } = context;

    const sky = skyDome(resources, 500);
    scene.add(sky.mesh);
    const sand = resources.track(new MeshStandardMaterial({ color: 0xd9b27a, roughness: 0.95 }));
    // Dressed blocks in courses, and a packed-earth ramp crossed by timbers: in
    // flat colour the courses were boxes and the ramp a plank.
    const tex = rng.stream('giza-textures');
    const stone = resources.track(new MeshStandardMaterial({ map: resources.track(toTexture(masonry(tex), new Vector2(2, 1))), roughness: 0.9 }));
    const rampSurface = resources.track(new MeshStandardMaterial({ map: resources.track(toTexture(rampFace(tex), new Vector2(12, 1))), roughness: 0.95 }));
    // Mud brick for the embankment the ramp is built on.
    const brickCanvas = masonry(tex);
    const mudBrick = resources.track(new MeshStandardMaterial({ color: 0xb48a62, map: resources.track(toTexture(brickCanvas, new Vector2(1 / 12, 1 / 4))), roughness: 0.95 }));
    const mudBlock = resources.track(new MeshStandardMaterial({ color: 0xb48a62, map: resources.track(toTexture(brickCanvas, new Vector2(2, 6))), roughness: 0.95 }));
    // Polished white limestone catching the sunset: lit only from behind it
    // went blue-grey, which is not what a cased pyramid looks like at dusk.
    const casing = resources.track(new MeshStandardMaterial({ color: 0xf6ead4, roughness: 0.3, emissive: 0x8a5a30, emissiveIntensity: 0.55 }));
    const people = resources.track(new MeshStandardMaterial({ color: 0x5a3622, roughness: 0.7 }));
    const linen = resources.track(new MeshStandardMaterial({ color: 0xe8e0cc, roughness: 0.9 }));
    const palm = resources.track(new MeshStandardMaterial({ color: 0x3e4a22, roughness: 0.9 }));
    const trunk = resources.track(new MeshStandardMaterial({ color: 0x5a4430, roughness: 0.95 }));

    // The desert, with low dunes.
    const desertGeometry = new PlaneGeometry(1400, 1400, 120, 120);
    desertGeometry.rotateX(-Math.PI / 2);
    const dp = desertGeometry.getAttribute('position') as BufferAttribute;
    for (let i = 0; i < dp.count; i += 1) {
      const x = dp.getX(i);
      const z = dp.getZ(i);
      const far = Math.min(1, Math.hypot(x, z) / 300);
      dp.setY(i, (Math.sin(x * 0.012) * Math.cos(z * 0.009) * 6 + Math.sin(x * 0.03 + z * 0.02) * 2) * far);
    }
    desertGeometry.computeVertexNormals();
    const desert = new Mesh(resources.track(desertGeometry), sand);
    desert.receiveShadow = true;
    scene.add(desert);

    // The river beyond, a band of dark water with palms along it.
    const river = new Mesh(resources.track(new PlaneGeometry(1400, 60)), resources.track(new MeshStandardMaterial({ color: 0x2a4a5a, roughness: 0.12, metalness: 0.3 })));
    river.rotation.x = -Math.PI / 2;
    river.position.set(0, 0.4, 240);
    scene.add(river);
    const palmCount = 60;
    const trunks = new InstancedMesh(resources.track(new CylinderGeometry(0.25, 0.35, 9, 6).translate(0, 4.5, 0)), trunk, palmCount);
    const crowns = new InstancedMesh(resources.track(new ConeGeometry(4, 2.2, 7).translate(0, 9.6, 0)), palm, palmCount);
    const pm = new Matrix4();
    const pr = rng.stream('palms');
    for (let i = 0; i < palmCount; i += 1) {
      pm.makeRotationY(pr.range(0, 6)).setPosition(pr.range(-500, 500), 0, 215 + pr.range(-8, 8));
      trunks.setMatrixAt(i, pm);
      crowns.setMatrixAt(i, pm);
    }
    trunks.instanceMatrix.needsUpdate = true;
    crowns.instanceMatrix.needsUpdate = true;
    scene.add(trunks, crowns);

    // The finished one, cased white, and the one still being built: stepped,
    // flat on top, with a ramp up its face.
    const finished = new Mesh(resources.track(new ConeGeometry(110, 140, 4, 1)), casing);
    finished.rotation.y = Math.PI / 4;
    finished.position.set(-150, 70, -420);
    finished.castShadow = true;
    scene.add(finished);
    const steps = new Group();
    for (let k = 0; k < 12; k += 1) {
      const w = 150 - k * 9.5;
      const course = new Mesh(resources.track(new RoundedBoxGeometry(w, 6.2, w, 1, 0.4)), stone);
      course.position.y = 3.1 + k * 6.2;
      course.castShadow = true;
      course.receiveShadow = true;
      steps.add(course);
    }
    steps.position.set(60, 0, -170);
    scene.add(steps);
    // The ramp runs ACROSS the view along the front of the unfinished one, on
    // an embankment of mud brick that stands on the ground, up to a landing
    // against its face. Run straight away from the view, it was a plank
    // leaning out into the sky, and every man on it was seen from behind.
    const rampRun = 112;
    const rampRise = 44;
    const rampAngle = Math.atan2(rampRise, rampRun);
    const rampLength = Math.hypot(rampRun, rampRise);
    const RAMP_Z = -84;
    const topX = 35;
    const ramp = new Mesh(resources.track(new RoundedBoxGeometry(rampLength, 3, 16, 1, 0.5)), rampSurface);
    ramp.rotation.z = -rampAngle;
    ramp.position.set(topX + (rampLength / 2) * Math.cos(rampAngle), rampRise - 1.5 - (rampLength / 2) * Math.sin(rampAngle), RAMP_Z);
    ramp.castShadow = true;
    ramp.receiveShadow = true;
    scene.add(ramp);
    // The ends of the ramp's walking surface, taken from the ramp itself: a
    // line drawn between two guessed points ran up to half a metre under the
    // surface, and the men stood in it to the knees and the block to its top.
    ramp.updateMatrixWorld(true);
    const rampBottom = new Vector3(rampLength / 2, 1.5, 0).applyMatrix4(ramp.matrixWorld);
    const rampTop = new Vector3(-rampLength / 2, 1.5, 0).applyMatrix4(ramp.matrixWorld);
    const bank = new Shape();
    bank.moveTo(rampBottom.x, 0);
    bank.lineTo(rampTop.x, rampTop.y - 1.6);
    bank.lineTo(rampTop.x, 0);
    bank.closePath();
    const embankment = new Mesh(resources.track(new ExtrudeGeometry(bank, { depth: 15.4, bevelEnabled: false }).translate(0, 0, RAMP_Z - 7.7)), mudBrick);
    embankment.castShadow = true;
    embankment.receiveShadow = true;
    scene.add(embankment);
    const landing = new Mesh(resources.track(new RoundedBoxGeometry(18, rampTop.y - 0.2, 46, 1, 0.4)), mudBlock);
    landing.position.set(rampTop.x - 8, (rampTop.y - 0.2) / 2, RAMP_Z - 22);
    landing.castShadow = true;
    landing.receiveShadow = true;
    scene.add(landing);

    // A crew hauling a block on a sledge up the ramp: two lines of men, upright
    // and leaning into the rope, each placed on the ramp's surface rather than
    // tilted with it (tilted with it, they lay down and read as bottles).
    const up = new Vector3().subVectors(rampTop, rampBottom).normalize();
    const crew = new Group();
    const sledgeGroup = new Group();
    const block = new Mesh(resources.track(new RoundedBoxGeometry(2.0, 1.6, 2.4, 1, 0.1)), stone);
    block.position.set(0, 1.0, 0);
    sledgeGroup.add(block);
    const sledge = new Mesh(resources.track(new RoundedBoxGeometry(3.0, 0.25, 2.6, 1, 0.08)), trunk);
    sledge.position.set(0, 0.12, 0);
    sledgeGroup.add(sledge);
    // Tilted with the ramp, as the ramp itself is: up toward -x.
    sledgeGroup.rotation.set(0, 0, -rampAngle);
    crew.add(sledgeGroup);
    const legGeometry = resources.track(new CapsuleGeometry(0.09, 0.7, 4, 8));
    const torsoGeometry = resources.track(new CapsuleGeometry(0.17, 0.45, 4, 10));
    const headGeometry = resources.track(new SphereGeometry(0.13, 12, 10));
    const armGeometry = resources.track(new CapsuleGeometry(0.06, 0.55, 4, 8));
    const kiltGeometry = resources.track(new CylinderGeometry(0.2, 0.3, 0.4, 10));
    const haulers: Group[] = [];
    const ropeLength = 14;
    for (let r = 0; r < 2; r += 1) {
      for (let k = 0; k < 12; k += 1) {
        const man = new Group();
        // Legs apart, braced; torso leaning forward up the slope; arms out to the rope.
        const back = new Mesh(legGeometry, people);
        back.position.set(0, 0.45, 0.22);
        back.rotation.x = -0.35;
        const front = new Mesh(legGeometry, people);
        front.position.set(0, 0.45, -0.2);
        front.rotation.x = 0.25;
        const kilt = new Mesh(kiltGeometry, linen);
        kilt.position.set(0, 0.92, 0);
        const torso = new Mesh(torsoGeometry, people);
        torso.position.set(0, 1.32, -0.12);
        torso.rotation.x = -0.45;
        const skull = new Mesh(headGeometry, people);
        skull.position.set(0, 1.78, -0.34);
        const arm = new Mesh(armGeometry, people);
        arm.position.set((r - 0.5) * -0.22, 1.36, -0.42);
        arm.rotation.x = -1.2;
        man.add(back, front, kilt, torso, skull, arm);
        // Not ranks: each a little out of line, his own distance from the next.
        man.userData['side'] = (r - 0.5) * 1.9 + Math.sin(k * 7.1 + r * 3.0) * 0.14;
        man.userData['ahead'] = 2.4 + k * 0.95 + Math.sin(k * 3.7 + r) * 0.18;
        crew.add(man);
        haulers.push(man);
      }
    }
    // The ropes, from the sledge up the slope between the two lines.
    const ropes = [-0.95, 0.95].map((x) => {
      const rope = new Mesh(resources.track(new CylinderGeometry(0.045, 0.045, ropeLength, 6)), linen);
      rope.userData['side'] = x;
      crew.add(rope);
      return rope;
    });
    scene.add(crew);
    // The men themselves are a sculpted mesh of one hauler leaning into his
    // rope (systems/models.ts), drawn once per man: from capsules a blind
    // critic saw pawns. It faces +z; a quarter turn faces it up the ramp (-x).
    // Each man a little different in height, build, colour and stance, so the
    // crew is not a row of clones.
    const haulerModel = await loadModel(resources, haulerUrl);
    const crowd = haulerModel ? instancedFrom(resources, haulerModel, haulers.length, 1.72, -Math.PI / 2) : [];
    const variety = haulers.map((_, i) => ({
      scale: 0.92 + 0.15 * (0.5 + 0.5 * Math.sin(i * 12.9898)),
      yaw: Math.sin(i * 4.1) * 0.12,
      tone: new Color().setHSL(0.07, 0.25 + 0.2 * (0.5 + 0.5 * Math.sin(i * 2.7)), 0.82 + 0.2 * (0.5 + 0.5 * Math.sin(i * 5.3))),
    }));
    if (crowd.length > 0) {
      for (const man of haulers) {
        man.visible = false;
      }
      for (const part of crowd) {
        variety.forEach((v, i) => {
          part.setColorAt(i, v.tone);
        });
        if (part.instanceColor) {
          part.instanceColor.needsUpdate = true;
        }
      }
      scene.add(...crowd);
    }
    const placing = new Matrix4();
    const placingTurn = new Quaternion();
    const placingScale = new Vector3();
    const upright = new Vector3(0, 1, 0);

    const sun = new DirectionalLight(0xffb070, 3);
    sun.position.set(-300, 60, -400);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    sun.shadow.camera.left = -260;
    sun.shadow.camera.right = 260;
    sun.shadow.camera.top = 260;
    sun.shadow.camera.bottom = -260;
    sun.shadow.camera.far = 1200;
    scene.add(sun);
    // The sky's afterglow on everything the low sun cannot reach, warm from
    // the sand: without it the ramp and the men on it went to black.
    const fill = new HemisphereLight(0xe0a070, 0xa06a40, 1.5);
    scene.add(fill);
    // The glow off the western sky lighting the men's faces and backs from
    // where he hangs: with the sun behind them they were black slivers.
    const afterglow = new DirectionalLight(0xffc49a, 1.6);
    afterglow.position.lerpVectors(rampBottom, rampTop, 0.45).add(new Vector3(20, 50, 80));
    afterglow.target.position.lerpVectors(rampBottom, rampTop, 0.45);
    scene.add(afterglow, afterglow.target);
    resources.onDispose(() => {
      sun.dispose();
      fill.dispose();
      afterglow.dispose();
    });

    const director = new Director(TIME_BEATS);
    director.onBeat((beat) => {
      if (beat.caption !== undefined) {
        context.captions.show(beat.caption, 10);
      }
    });
    const choices = choiceQueue(context);

    // Floating off the side of the ramp, looking up it at the crew and the
    // unfinished courses, the finished one behind against the sunset.
    // Placed off the crew itself: about twenty metres from it, off the side of
    // the ramp and a little above, so the men read as men.
    // The middle of the two lines, not the sledge: the men walk eight or nine
    // metres up the slope ahead of what they drag, and a view aimed at the
    // sledge put them small and far behind it.
    const crewMid = (amount: number, into: Vector3): Vector3 => into.lerpVectors(rampBottom, rampTop, 0.32 + amount * 0.3).addScaledVector(up, 5.5).add(new Vector3(0, 0.9, 0));
    const crewAt = crewMid(0, new Vector3());
    // Wide first, aimed at the crew, with the stepped courses behind them and
    // the finished one against the sunset; then, while the work is described,
    // carried in along that same line until the men are near enough to read.
    // In front of the ramp and a little above the men, so they are seen side
    // on, leaning into the ropes with the block behind them and the courses
    // and the finished one beyond.
    const offset = new Vector3(8, 1.5, 44);
    const watch = crewAt.clone().add(offset);
    // How far back along the offset he hangs: all of it, then near enough to
    // see faces, then among them. He follows the crew up the slope, so the
    // men stay where the look is.
    const WATCH = 1;
    const CLOSE = 0.34;
    const AMONG = 0.16;
    context.rig.setMode('embodied');
    context.rig.position.copy(watch);
    // Facing up the ramp past the crew to the courses and the finished one beyond.
    context.rig.orient(Math.atan2(offset.x, offset.z), -Math.atan2(offset.y, Math.hypot(offset.x, offset.z)));
    context.rig.setSway(0.6);
    context.rig.setRoll(0);
    context.rig.setPulse(0);
    standardGrade(context, { drain: 0.05, exposure: 1.3, bloom: 0.6, wash: [1, 0.85, 0.65] });
    context.audio.room(0.1, 1600);
    context.audio.drone(0.1, 55, 5);
    context.audio.shimmer(0.12);
    context.audio.heartbeat(false);

    const dusk = { top: new Color(0x1c2a5a), horizon: new Color(0xf08a40) };
    // Days kept in their colours: a bright noon washed the whole frame white.
    const noon = { top: new Color(0x2a5aa0), horizon: new Color(0x8aa8c8) };
    const night = { top: new Color(0x02030a), horizon: new Color(0x0a0e1e) };
    const top = new Color();
    const horizon = new Color();
    const sunDir = new Vector3();

    let asked = false;
    let moving: number | undefined;
    const home = homeward(context, choices, 'obe.another-time');
    let haul = 0;
    const standing = new Vector3();
    return {
      update(delta, elapsed) {
        director.updateTo(elapsed);
        const { beat, t } = director.state;
        sky.update(elapsed);
        // The days going past, slowing to one evening.
        const spinning = beat.id === 'crossing' ? 1 - ease.out(t) : 0;
        const dayAngle = beat.id === 'crossing' ? (1 - Math.pow(1 - t, 3)) * Math.PI * 14 : Math.PI * 14;
        const sunUp = Math.sin(dayAngle * 0.5 + 0.12);
        sunDir.set(-0.45, Math.max(-0.4, sunUp) * 0.9 + 0.04, -0.9).normalize();
        if (spinning > 0.02) {
          const day = clamp01(sunUp * 1.5 + 0.3);
          top.copy(night.top).lerp(noon.top, day);
          horizon.copy(night.horizon).lerp(noon.horizon, day);
        } else {
          top.copy(dusk.top);
          horizon.copy(dusk.horizon);
          sunDir.set(-0.45, 0.06, -0.9).normalize();
        }
        sky.set({ top, horizon, sun: sunDir, sunColor: new Color(0xffc070), stars: spinning > 0.02 ? 1 - clamp01(sunUp + 0.6) : 0, flicker: spinning * 0.6 });
        sun.position.copy(sunDir).multiplyScalar(500);
        sun.intensity = 0.4 + clamp01(sunDir.y * 6) * 2.6;

        // The pull, slow and steady, a step every few seconds.
        haul = Math.min(1, haul + delta * 0.008);
        // The sledge, on the ramp, and each man on the ramp ahead of it: upright,
        // facing up the slope, stepping in time.
        const at = new Vector3().lerpVectors(rampBottom, rampTop, 0.32 + haul * 0.3);
        sledgeGroup.position.copy(at);
        haulers.forEach((man, i) => {
          const ahead = man.userData['ahead'] as number;
          const side = man.userData['side'] as number;
          man.position.copy(at).addScaledVector(up, ahead).add(new Vector3(0, Math.abs(Math.sin(elapsed * 2.2 + i * 0.7)) * 0.05, side));
          man.rotation.set(0, -Math.PI / 2, 0);
          if (crowd.length > 0) {
            const v = variety[i];
            placingTurn.setFromAxisAngle(upright, v?.yaw ?? 0);
            placingScale.setScalar(v?.scale ?? 1);
            placing.compose(man.position, placingTurn, placingScale);
            for (const part of crowd) {
              part.setMatrixAt(i, placing);
            }
          }
        });
        for (const part of crowd) {
          part.instanceMatrix.needsUpdate = true;
        }
        for (const rope of ropes) {
          const side = rope.userData['side'] as number;
          rope.position.copy(at).addScaledVector(up, 2 + ropeLength / 2).add(new Vector3(0, 1.08, side * 0.85));
          rope.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), up);
        }
        let back = WATCH;
        if (beat.id === 'the-work') {
          back = WATCH + (CLOSE - WATCH) * ease.inOut(t);
        } else if (moving !== undefined) {
          back = CLOSE + (AMONG - CLOSE) * ease.inOut(clamp01((elapsed - moving) / 6));
        } else if (beat.id === 'stay') {
          back = CLOSE;
        }
        context.rig.position.copy(crewMid(haul, standing)).addScaledVector(offset, back);

        if (beat.id === 'stay' && !asked) {
          asked = true;
          choices.enqueue(() => ({
            title: 'Four and a half thousand years ago.',
            body: 'The singing has a count in it. He finds he can follow it.',
            actions: [
              {
                id: 'among',
                label: 'Go among them',
                onPick: () => {
                  moving = elapsed;
                  context.captions.show('He goes down among them. Up close they are just men at work: tired, joking, keeping time.', 10);
                  home.schedule(elapsed + 8, elapsed);
                  choices.answered();
                },
              },
              {
                id: 'watch',
                label: 'Watch from up here',
                onPick: () => {
                  context.captions.show('He watches the block go up another length of the ramp, the way it will go up tomorrow, and for years.', 10);
                  home.schedule(elapsed + 7, elapsed);
                  choices.answered();
                },
              },
            ],
          }));
        }
        home.update(elapsed);
      },
      probe() {
        return { spinning: director.state.beat.id === 'crossing' ? 1 : 0, haul, pulled: home.offered ? 1 : 0, crowd: crowd.length > 0 ? haulers.length : 0 };
      },
      ...beatApi(director),
    };
  },
};

// --- the construct ---------------------------------------------------------------------

const CONSTRUCT_BEATS: readonly Beat[] = [
  { id: 'rising', seconds: 8, caption: 'Up through the roof and the cloud, the blue going thin and then black.' },
  { id: 'the-lattice', seconds: 11, caption: 'And then the edge. It was always there: a lattice, all the way round the world, faint as frost on glass.' },
  { id: 'the-light', seconds: 11, caption: 'Inside it, close to the world, a light. Warm, and calling. Lights go into it, and come back down as new ones.' },
  { id: 'choose', seconds: 1, hold: true },
];

export const obeTheConstructScene: SceneDefinition = {
  id: 'obe.the-construct',
  title: 'The construct',
  discarnate: true,
  exits: [{ id: 'back', label: 'Let it take him back', to: 'obe.return' }],
  create(context: SceneContext): SceneInstance {
    rememberVisit(context, 'construct');
    const { resources, scene, rng } = context;
    const EARTH = new Vector3(0, -10, -36);
    const R = 12;

    // Deep space, and beyond the lattice the field of everything else, which
    // only shows once he is out.
    const sky = skyDome(resources, 600);
    sky.set({ top: new Color(0x010104), horizon: new Color(0x02020a), stars: 1, sun: new Vector3(1, 0.2, -0.3).normalize(), sunColor: new Color(0xfff4e0) });
    scene.add(sky.mesh);
    // Outside: lights in every colour, near and far, more than can be counted.
    const beyondFields = [0xffffff, 0x9fe6ff, 0xffa8f0, 0xfff0a0, 0xb8ffb0].map((color, i) =>
      moteField(resources, rng.stream(`beyond-${String(i)}`), { count: 2200, radius: 120 + i * 40, color, size: 2.6 }));
    for (const field of beyondFields) {
      scene.add(field.points);
    }
    const hues = [0x9fe6ff, 0xffa8f0, 0xb8ffb0, 0xfff0a0].map((color, i) => {
      const glow = volumetricGlow(resources, { radius: 90, color, intensity: 0, softness: 2.6 });
      glow.mesh.position.set(Math.cos(i * 1.7) * 220, Math.sin(i * 2.3) * 90, -260 + Math.sin(i) * 120);
      scene.add(glow.mesh);
      return glow;
    });

    // The world.
    const earthMaterial = resources.track(new ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uSun: { value: new Vector3(1, 0.3, 0.4).normalize() } },
      vertexShader: /* glsl */ `
        varying vec3 vNormal;
        varying vec3 vLocal;
        varying vec3 vView;
        void main() {
          vLocal = normalize(position);
          vec4 w = modelMatrix * vec4(position, 1.0);
          vNormal = normalize(mat3(modelMatrix) * normal);
          vView = normalize(cameraPosition - w.xyz);
          gl_Position = projectionMatrix * viewMatrix * w;
        }
      `,
      fragmentShader: /* glsl */ `
        precision highp float;
        uniform float uTime;
        uniform vec3 uSun;
        varying vec3 vNormal;
        varying vec3 vLocal;
        varying vec3 vView;
        ${NOISE}
        void main() {
          float shape = fbm(vLocal * 2.1, 6) + (fbm(vLocal * 9.0, 4) - 0.5) * 0.12;
          float land = smoothstep(0.525, 0.535, shape);
          float coast = smoothstep(0.51, 0.525, shape) * (1.0 - land);
          vec3 terrain = mix(vec3(0.14, 0.3, 0.1), vec3(0.55, 0.45, 0.3), smoothstep(0.4, 0.65, fbm(vLocal * 12.0, 4)));
          terrain = mix(terrain, vec3(0.92), smoothstep(0.82, 0.9, abs(vLocal.y)));
          vec3 ground = mix(vec3(0.02, 0.09, 0.3), terrain, land) + vec3(0.05, 0.2, 0.3) * coast;
          float cloud = smoothstep(0.56, 0.6, fbm(vLocal * 4.2 + vec3(uTime * 0.01, 0.0, 0.0), 6)) * 0.9;
          vec3 colour = mix(ground, vec3(0.95), cloud * 0.85);
          // A clear terminator between day and night.
          float lit = smoothstep(-0.08, 0.22, dot(normalize(vNormal), uSun));
          colour *= lit;
          // City lights on the night side.
          colour += vec3(1.0, 0.75, 0.4) * land * (1.0 - lit) * step(0.72, fbm(vLocal * 30.0, 2)) * 0.6;
          float rim = pow(1.0 - max(dot(normalize(vNormal), normalize(vView)), 0.0), 3.0);
          colour += vec3(0.35, 0.6, 1.0) * rim * (0.3 + lit);
          gl_FragColor = vec4(colour, 1.0);
        }
      `,
    }));
    const earth = new Mesh(resources.track(new SphereGeometry(R, 96, 64)), earthMaterial);
    earth.position.copy(EARTH);
    scene.add(earth);
    const atmosphere = volumetricGlow(resources, { radius: R * 1.15, color: 0x6aa8ff, intensity: 0.18, softness: 2.4 });
    atmosphere.mesh.position.copy(EARTH);
    scene.add(atmosphere.mesh);

    // The lattice: a geodesic cage round it, lines faint as frost.
    const latticeMaterial = resources.track(new LineBasicMaterial({ color: 0xbfe0ff, transparent: true, opacity: 0, blending: AdditiveBlending, depthWrite: false }));
    const lattice = new LineSegments(resources.track(new EdgesGeometry(resources.track(new IcosahedronGeometry(R * 2.1, 3)))), latticeMaterial);
    lattice.position.copy(EARTH);
    scene.add(lattice);

    // The light inside it, and the stream of lights going into it from below
    // and coming back down.
    // Between the world and the lattice, up and to one side of it: amber, not
    // white, so it does not read as the sun.
    const LIGHT_AT = EARTH.clone().add(new Vector3(-13, 9, 9));
    const lure = radiantCore(resources, { radius: 8, color: 0xffcf8a, accent: 0xffa040, seed: 4.4 });
    lure.mesh.position.copy(LIGHT_AT);
    scene.add(lure.mesh);
    const flowCount = 260;
    const flowGeometry = resources.track(new BufferGeometry());
    const flowPositions = new Float32Array(flowCount * 3);
    const flowAttribute = new BufferAttribute(flowPositions, 3);
    flowGeometry.setAttribute('position', flowAttribute);
    // From the side of the world that faces him, under the light.
    const flowSeeds = Array.from({ length: flowCount }, () => ({ phase: rng.next(), lat: rng.range(-0.2, 0.95), lon: rng.range(0.8, 2.9), up: rng.next() < 0.55 }));
    // Gold going up into it; pale blue coming back down as new ones.
    flowGeometry.setAttribute('aUp', new BufferAttribute(new Float32Array(flowSeeds.map((seed) => (seed.up ? 1 : 0))), 1));
    const flowMaterial = resources.track(new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      vertexShader: /* glsl */ `
        attribute float aUp;
        varying float vUp;
        void main() {
          vUp = aUp;
          vec4 v = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = min(14.0, 240.0 / max(1.0, -v.z));
          gl_Position = projectionMatrix * v;
        }
      `,
      fragmentShader: /* glsl */ `
        precision highp float;
        varying float vUp;
        void main() {
          float r = length(gl_PointCoord - 0.5) * 2.0;
          vec3 c = mix(vec3(0.7, 0.85, 1.0), vec3(1.0, 0.8, 0.45), vUp);
          gl_FragColor = vec4(c * 1.4, pow(max(0.0, 1.0 - r), 2.2));
        }
      `,
    }));
    const flowPoints = new Points(flowGeometry, flowMaterial);
    flowPoints.frustumCulled = false;
    scene.add(flowPoints);

    const director = new Director(CONSTRUCT_BEATS);
    director.onBeat((beat) => {
      if (beat.caption !== undefined) {
        context.captions.show(beat.caption, 10);
      }
    });
    const choices = choiceQueue(context);

    // Looking back at the world. He starts just above it and is carried
    // outward, backwards, so the world stays in front of him; once he goes
    // through, the near side of the lattice is between him and it.
    // Placed from the live camera: on a screen narrower than 16:9 everything
    // is seen from further back, so the world, the light and the lattice stay
    // in frame together. On a phone the world filled the screen and nothing
    // else was in it.
    const halfWide = Math.atan(Math.tan((context.camera.fov * Math.PI) / 360) * context.camera.aspect);
    const halfWideDesk = Math.atan(Math.tan((context.camera.fov * Math.PI) / 360) * (16 / 9));
    const back = Math.max(1, Math.tan(halfWideDesk) / Math.tan(halfWide));
    const startAt = EARTH.clone().add(new Vector3(0, R * 0.95, R * 1.35).multiplyScalar(Math.sqrt(back)));
    const insideAt = EARTH.clone().add(new Vector3(0, R * 0.7, R * 1.9).multiplyScalar(back));
    const outsideAt = EARTH.clone().add(new Vector3(0, R * 1.1, R * 4.2).multiplyScalar(back));
    const towardLight = LIGHT_AT.clone().add(new Vector3(3, -1, 9));
    context.rig.setMode('embodied');
    context.rig.position.copy(startAt);
    context.rig.orient(0, -0.4);
    context.rig.setSway(0.5);
    context.rig.setRoll(0);
    context.rig.setPulse(0);
    standardGrade(context, { drain: 0, exposure: 1.15, bloom: 0.7, wash: [0.9, 0.95, 1] });
    context.audio.room(0.02, 300);
    context.audio.drone(0.12, 40, 6);
    context.audio.shimmer(0.2);
    context.audio.ring(0.03, 3100);
    context.audio.heartbeat(false);

    let asked = false;
    let chose: 'light' | 'through' | undefined;
    let choseAt = 0;
    let through = 0;
    const home = homeward(context, choices, 'obe.the-construct');
    let outside = false;
    const p = new Vector3();
    return {
      update(delta, elapsed) {
        director.updateTo(elapsed);
        const { beat, t } = director.state;
        sky.update(elapsed);
        for (const field of beyondFields) {
          field.drift(delta, elapsed);
        }
        setU(earthMaterial, 'uTime', elapsed);
        atmosphere.update(elapsed, context.camera);
        lure.update(elapsed, context.camera);
        earth.rotation.y = elapsed * 0.01;

        // Out from the world to where the lattice can be seen.
        const rise = beat.id === 'rising' ? ease.inOut(t) : 1;
        const seen = beat.id === 'the-lattice' ? ease.inOut(t) : beat.id === 'rising' ? 0 : 1;
        latticeMaterial.opacity = 0.05 + seen * 0.4 + through * 0.3;
        lattice.rotation.y = elapsed * 0.004;
        const calling = beat.id === 'the-light' ? ease.inOut(t) : beat.id === 'rising' || beat.id === 'the-lattice' ? 0.25 : 1;
        lure.setIntensity(0.6 + calling * 1.0 + Math.sin(elapsed * 1.6) * 0.18 * calling);

        // Lights going up into it and coming back down.
        flowSeeds.forEach((seed, i) => {
          const a = (elapsed * 0.05 + seed.phase) % 1;
          const from = p.set(Math.cos(seed.lon) * Math.sqrt(1 - seed.lat * seed.lat), seed.lat, Math.sin(seed.lon) * Math.sqrt(1 - seed.lat * seed.lat)).multiplyScalar(R * 1.02).add(EARTH);
          const s = seed.up ? a : 1 - a;
          const x = from.x + (LIGHT_AT.x - from.x) * s;
          const y = from.y + (LIGHT_AT.y - from.y) * s + Math.sin(s * Math.PI) * 3;
          const z = from.z + (LIGHT_AT.z - from.z) * s;
          flowPositions.set([x, y, z], i * 3);
        });
        flowAttribute.needsUpdate = true;

        // Where he is.
        if (chose === undefined) {
          context.rig.position.lerpVectors(startAt, insideAt, rise);
        } else {
          const since = elapsed - choseAt;
          if (chose === 'light') {
            // Drawn toward it, and then turning away, out.
            const toward = Math.sin(clamp01(since / 6) * Math.PI) * 0.6;
            through = ease.inOut(clamp01((since - 5) / 7));
            p.lerpVectors(insideAt, towardLight, toward);
            context.rig.position.lerpVectors(p, outsideAt, through);
          } else {
            through = ease.inOut(clamp01(since / 7));
            context.rig.position.lerpVectors(insideAt, outsideAt, through);
          }
        }
        // Outside: everything else comes up.
        for (const field of beyondFields) {
          setU(field.points.material as ShaderMaterial, 'uOpacity', 0.1 + through * 0.9);
        }
        for (const hue of hues) {
          hue.update(elapsed, context.camera);
          setU(hue.material, 'uIntensity', through * 0.6);
        }

        if (beat.id === 'choose' && !asked) {
          asked = true;
          choices.enqueue(() => ({
            title: 'The light, or the edge.',
            body: 'The light knows his name. The lattice has places where it is thin.',
            actions: [
              {
                id: 'light',
                label: 'Go toward the light',
                onPick: () => {
                  chose = 'light';
                  choseAt = elapsed;
                  home.promise(elapsed);
                  context.captions.show('It shows him faces he loves and calls him by name, and something in him says: not this one. He turns, and finds a thin place, and goes through.', 12);
                  choices.answered();
                },
              },
              {
                id: 'through',
                label: 'Go through the lattice',
                onPick: () => {
                  chose = 'through';
                  choseAt = elapsed;
                  home.promise(elapsed);
                  context.soul.will = clamp01(context.soul.will + 0.1);
                  context.captions.show('He finds a place where the lattice is thin, and goes through it like breath through a curtain.', 10);
                  choices.answered();
                },
              },
            ],
          }));
        }
        if (chose !== undefined && through > 0.85 && !outside) {
          outside = true;
          context.captions.show('Outside, it goes on. More of everything than there was room for inside, and nobody keeping anyone.', 9);
          home.schedule(elapsed + 9, elapsed);
        }
        home.update(elapsed);
      },
      probe() {
        return { through, lattice: latticeMaterial.opacity, pulled: home.offered ? 1 : 0 };
      },
      ...beatApi(director),
    };
  },
};

// --- the halls of amenti ------------------------------------------------------------------

const HALLS_BEATS: readonly Beat[] = [
  { id: 'descent', seconds: 7, caption: 'He thinks of the place where everything is kept. The way there is down, under the world.' },
  { id: 'the-hall', seconds: 11, caption: 'The Halls of Amenti. Columns going on further than he can see, and between them, rising into the dark, the records.' },
  { id: 'the-records', seconds: 10, caption: 'Every life. Every moment there has been. Every thought anyone ever had. Kept here, in light, and none of it locked.' },
  { id: 'look', seconds: 1, hold: true },
];

interface Record {
  readonly id: 'own' | 'began' | 'city' | 'lives';
  readonly label: string;
  readonly url: string;
  readonly caption: string;
}

const RECORDS: readonly Record[] = [
  {
    id: 'own',
    label: 'His own record',
    url: brothersUrl,
    caption: 'His own record. Two boys running along the edge of the sea, a red kite. He had forgotten the kite. The record has not.',
  },
  {
    id: 'began',
    label: 'How it all began',
    url: firstLightUrl,
    caption: 'How it began. Not a bang: a light folding open, and the threads of it becoming everything.',
  },
  {
    id: 'city',
    label: 'The city that went under the sea',
    url: theCityUrl,
    caption: 'A city of white stone going under the sea, and the people who knew it was coming leaving in small boats.',
  },
  {
    id: 'lives',
    label: 'Every life he has lived',
    url: theLivesUrl,
    caption: 'Every life he has lived, walking in a line. A shepherd, a sailor, a woman in a long dress, a soldier, a child. All of them him.',
  },
];

/** A record opening: a sliver of light that unfolds into the picture, which slowly drifts. */
function recordPanel(tracker: ResourceTracker): {
  readonly mesh: Mesh;
  show(texture: Texture | undefined, at: number): void;
  update(elapsed: number): void;
  readonly state: { open: number };
} {
  const material = tracker.track(new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    uniforms: {
      uMap: { value: null },
      uOpen: { value: 0 },
      uTime: { value: 0 },
      uHas: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform sampler2D uMap;
      uniform float uOpen;
      uniform float uTime;
      uniform float uHas;
      varying vec2 vUv;
      ${NOISE}
      void main() {
        // Unfolds from a horizontal line of light outward.
        float band = abs(vUv.y - 0.5) * 2.0;
        float unfolded = smoothstep(band - 0.05, band + 0.02, uOpen * 1.05);
        // The picture drifts, slowly, as a memory does.
        vec2 uv = (vUv - 0.5) * (0.92 - 0.04 * sin(uTime * 0.05)) + 0.5 + vec2(sin(uTime * 0.04) * 0.02, cos(uTime * 0.03) * 0.012);
        vec3 picture = texture2D(uMap, uv).rgb * uHas;
        // It comes up through a shimmer, from the light into the picture.
        float grain = fbm(vec3(vUv * 6.0, uTime * 0.2), 3);
        float reveal = smoothstep(grain - 0.15, grain + 0.15, uOpen * 1.3 - 0.3);
        vec3 light = vec3(1.0, 0.92, 0.7);
        vec3 colour = mix(light * 1.4, picture * 1.15, reveal);
        // A gold edge.
        vec2 e = min(vUv, 1.0 - vUv);
        float edge = 1.0 - smoothstep(0.0, 0.012, min(e.x, e.y * 1.78));
        colour += vec3(1.0, 0.8, 0.45) * edge * 1.5;
        float vignette = smoothstep(0.0, 0.08, min(e.x, e.y * 1.78));
        gl_FragColor = vec4(colour, unfolded * (0.25 + 0.75 * vignette + edge));
      }
    `,
  }));
  const mesh = new Mesh(tracker.track(new PlaneGeometry(1.78, 1)), material);
  mesh.renderOrder = 30;
  mesh.visible = false;
  const state = { open: 0 };
  let since: number | undefined;
  return {
    mesh,
    state,
    show(texture, at) {
      setU(material, 'uMap', texture ?? null);
      setU(material, 'uHas', texture ? 1 : 0);
      since = at;
      mesh.visible = true;
    },
    update(elapsed) {
      setU(material, 'uTime', elapsed);
      state.open = since === undefined ? 0 : ease.out(clamp01((elapsed - since) / 3.2));
      setU(material, 'uOpen', state.open);
    },
  };
}

export const obeHallsOfAmentiScene: SceneDefinition = {
  id: 'obe.halls-of-amenti',
  title: 'The Halls of Amenti',
  discarnate: true,
  exits: [{ id: 'back', label: 'Let it take him back', to: 'obe.return' }],
  create(context: SceneContext): SceneInstance {
    rememberVisit(context, 'halls');
    const { resources, scene, rng } = context;

    // The records, loaded up front: each a picture that opens out of the light.
    const textures = new Map<Record['id'], Texture>();
    for (const record of RECORDS) {
      new TextureLoader().load(
        record.url,
        (texture: Texture) => {
          texture.colorSpace = SRGBColorSpace;
          resources.track(texture);
          textures.set(record.id, texture);
        },
        undefined,
        // Bundled, so this should not fire; a record that fails opens as light.
        () => undefined,
      );
    }

    const dark = resources.track(new MeshStandardMaterial({ color: 0x0b0a0d, roughness: 0.18, metalness: 0.6 }));
    const column = resources.track(new MeshStandardMaterial({ color: 0x1a1714, roughness: 0.45, metalness: 0.2 }));
    const gold = resources.track(new MeshStandardMaterial({ color: 0xc9a24a, roughness: 0.3, metalness: 0.9, emissive: 0x5a3c10, emissiveIntensity: 0.6 }));

    // A floor of polished dark stone with lines of light set into it.
    const floor = new Mesh(resources.track(new PlaneGeometry(60, 400)), dark);
    floor.rotation.x = -Math.PI / 2;
    floor.position.z = -150;
    scene.add(floor);
    const inlay = new Mesh(resources.track(new PlaneGeometry(60, 400)), resources.track(new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      uniforms: { uTime: { value: 0 } },
      vertexShader: /* glsl */ `
        varying vec3 vWorld;
        void main() { vec4 w = modelMatrix * vec4(position, 1.0); vWorld = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }
      `,
      fragmentShader: /* glsl */ `
        precision highp float;
        uniform float uTime;
        varying vec3 vWorld;
        void main() {
          // Two lines down the length of the hall and a rung every few metres,
          // light running along them away from him.
          float side = 1.0 - smoothstep(0.02, 0.06, abs(abs(vWorld.x) - 3.0));
          float rung = (1.0 - smoothstep(0.02, 0.05, abs(fract(vWorld.z / 6.0) - 0.5))) * step(abs(vWorld.x), 3.0);
          float run = 0.5 + 0.5 * sin(vWorld.z * 0.4 + uTime * 2.0);
          float fade = exp(-abs(vWorld.z) * 0.012);
          gl_FragColor = vec4(vec3(1.0, 0.78, 0.4) * (side * (0.6 + 0.6 * run) + rung * 0.35) * fade, 1.0);
        }
      `,
    })));
    inlay.rotation.x = -Math.PI / 2;
    inlay.position.set(0, 0.01, -150);
    scene.add(inlay);
    const inlayMaterial = inlay.material;

    // The colonnade: two rows of columns going on further than he can see, with
    // gold at their heads.
    const rows = 40;
    const shafts = new InstancedMesh(resources.track(new CylinderGeometry(0.9, 1.05, 26, 16).translate(0, 13, 0)), column, rows * 2);
    const capitals = new InstancedMesh(resources.track(new CylinderGeometry(1.6, 0.95, 1.8, 16).translate(0, 26.9, 0)), gold, rows * 2);
    const bases = new InstancedMesh(resources.track(new CylinderGeometry(1.3, 1.4, 0.8, 16).translate(0, 0.4, 0)), gold, rows * 2);
    const cm = new Matrix4();
    for (let k = 0; k < rows; k += 1) {
      for (const [i, x] of [[0, -9], [1, 9]] as const) {
        cm.makeTranslation(x, 0, 10 - k * 9);
        shafts.setMatrixAt(k * 2 + i, cm);
        capitals.setMatrixAt(k * 2 + i, cm);
        bases.setMatrixAt(k * 2 + i, cm);
      }
    }
    for (const mesh of [shafts, capitals, bases]) {
      mesh.instanceMatrix.needsUpdate = true;
      scene.add(mesh);
    }

    // The records: tablets of light rising in slow spirals between the columns
    // and beyond them, more than could ever be counted.
    const recordCount = 1400;
    const tabletMaterial = resources.track(new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      side: DoubleSide,
      uniforms: { uTime: { value: 0 } },
      vertexShader: /* glsl */ `
        attribute float aSeed;
        varying vec2 vUv;
        varying float vSeed;
        varying float vFade;
        uniform float uTime;
        void main() {
          vUv = uv;
          vSeed = aSeed;
          vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.0);
          // Each rises slowly and turns, and wraps from the floor to the dark.
          float rise = mod(uTime * (0.15 + aSeed * 0.25) + aSeed * 80.0, 80.0);
          w.y += rise;
          vFade = smoothstep(0.0, 6.0, rise) * (1.0 - smoothstep(55.0, 80.0, rise));
          gl_Position = projectionMatrix * viewMatrix * w;
        }
      `,
      fragmentShader: /* glsl */ `
        precision highp float;
        varying vec2 vUv;
        varying float vSeed;
        varying float vFade;
        void main() {
          vec2 e = min(vUv, 1.0 - vUv);
          float body = smoothstep(0.0, 0.2, min(e.x, e.y));
          float lines = step(0.5, fract(vUv.y * 9.0)) * step(0.2, vUv.x) * step(vUv.x, 0.8) * 0.35;
          vec3 tint = mix(vec3(0.35, 1.0, 0.7), vec3(1.0, 0.85, 0.45), vSeed);
          gl_FragColor = vec4(tint * (0.5 + body * 0.6 + lines), (0.25 + body * 0.5) * vFade);
        }
      `,
    }));
    const tabletGeometry = resources.track(new PlaneGeometry(0.7, 0.95));
    const seeds = new Float32Array(recordCount);
    const tablets = new InstancedMesh(tabletGeometry, tabletMaterial, recordCount);
    const tq = new Quaternion();
    const tr = rng.stream('records');
    for (let i = 0; i < recordCount; i += 1) {
      seeds[i] = tr.next();
      // Between and beyond the columns, never in the aisle he looks down.
      const side = tr.next() < 0.5 ? -1 : 1;
      const x = side * tr.range(5.5, 26);
      const z = tr.range(-330, 8);
      tq.setFromAxisAngle(new Vector3(0, 1, 0), tr.range(0, Math.PI * 2));
      cm.compose(new Vector3(x, tr.range(-10, 4), z), tq, new Vector3(1, 1, 1));
      tablets.setMatrixAt(i, cm);
    }
    tabletGeometry.setAttribute('aSeed', new InstancedBufferAttribute(seeds, 1));
    tablets.instanceMatrix.needsUpdate = true;
    tablets.frustumCulled = false;
    scene.add(tablets);

    // At the far end of the aisle, the flame: cold, white-gold, taller than the columns.
    const flame = volumetricGlow(resources, { radius: 18, color: 0xfff2d0, intensity: 1.2, softness: 1.8 });
    flame.mesh.position.set(0, 16, -170);
    scene.add(flame.mesh);
    const flameCore = radiantCore(resources, { radius: 9, color: 0xffffff, accent: 0xb8ffe0, seed: 2.2 });
    flameCore.mesh.position.set(0, 12, -168);
    scene.add(flameCore.mesh);
    const embers = moteField(resources, rng.stream('halls-embers'), { count: 900, radius: 30, color: 0xffe0a0, size: 0.14 });
    embers.points.position.set(0, 14, -120);
    scene.add(embers.points);

    // The keepers, standing along the aisle, very still.
    const keepers = [-1, 1].flatMap((side) => [0, 1, 2].map((k) => {
      const figure = figureOfLight(resources, { height: 3.2, color: 0xfff4dc, accent: 0x9fffd8, seed: 7.1 + k + side });
      figure.group.position.set(side * 5.2, 0, -24 - k * 36);
      figure.group.rotation.y = side > 0 ? -Math.PI / 2 : Math.PI / 2;
      scene.add(figure.group);
      return figure;
    }));

    const fill = new HemisphereLight(0xb8a070, 0x050403, 0.5);
    scene.add(fill);
    const flameLight = new PointLight(0xfff0c8, 60, 220, 1.4);
    flameLight.position.set(0, 14, -160);
    scene.add(flameLight);
    resources.onDispose(() => {
      fill.dispose();
      flameLight.dispose();
    });

    const warp = streaks(resources, rng.stream('halls-warp'), 0xffd890);
    scene.add(warp.lines);
    const panel = recordPanel(resources);
    scene.add(panel.mesh);

    const director = new Director(HALLS_BEATS);
    director.onBeat((beat) => {
      if (beat.caption !== undefined) {
        context.captions.show(beat.caption, 10);
      }
    });
    const choices = choiceQueue(context);

    // In the aisle, a little above the floor, looking down it to the flame.
    const eye = new Vector3(0, 3.6, 14);
    const deeper = new Vector3(0, 3.6, -16);
    context.rig.setMode('embodied');
    context.rig.position.copy(eye);
    context.rig.orient(0, 0.02);
    context.rig.setSway(0.5);
    context.rig.setRoll(0);
    context.rig.setPulse(0);
    standardGrade(context, { drain: 0.05, exposure: 1.3, bloom: 0.95, wash: [1, 0.92, 0.78] });
    context.audio.room(0.06, 500);
    context.audio.drone(0.16, 41, 7);
    context.audio.shimmer(0.26);
    context.audio.ring(0.02, 1800);
    context.audio.heartbeat(false);

    const seen = new Set<Record['id']>();
    // While a record is open nothing else is on screen, so the cord's release
    // stands in for the way out until the next question comes up with it.
    const home = homeward(context, choices, 'obe.halls-of-amenti', false);
    let asked = false;
    let opened: number | undefined;
    const forward = new Vector3();
    const open = (record: Record, now: number): void => {
      seen.add(record.id);
      opened = now;
      // Held in front of him, filling most of the view at any aspect.
      context.camera.getWorldDirection(forward);
      const distance = 2.4;
      const halfH = Math.tan((context.camera.fov * Math.PI) / 360) * distance;
      const halfW = halfH * context.camera.aspect;
      const scale = Math.min(halfW * 2 * 0.86 / 1.78, halfH * 2 * 0.62);
      panel.mesh.position.copy(context.camera.position).addScaledVector(forward, distance).add(new Vector3(0, halfH * 0.12, 0));
      panel.mesh.quaternion.copy(context.camera.quaternion);
      panel.mesh.scale.setScalar(scale);
      panel.show(textures.get(record.id), now);
      context.captions.show(record.caption, 12);
      if (record.id === 'own') {
        context.soul.harmony += 1;
      }
      home.promise(now);
      choices.answered();
    };
    const offerRecords = (now: () => number): void => {
      const remaining = RECORDS.filter((record) => !seen.has(record.id));
      choices.enqueue(() => ({
        title: seen.size === 0 ? 'Whatever he asks for, it opens.' : 'There is no end to it.',
        body: seen.size === 0
          ? 'He does not have to find anything. He only has to want to see it.'
          : 'He could stay for a thousand years and not reach the end of one aisle. The cord has begun to pull.',
        actions: [
          ...remaining.map((record) => ({
            id: record.id,
            label: record.label,
            onPick: () => {
              open(record, now());
            },
          })),
          ...(seen.size > 0 ? [{ id: 'back', label: 'Let it take him back', exit: 'back' }] : []),
        ],
      }));
    };

    let now = 0;
    let movedFrom: number | undefined;
    return {
      update(delta, elapsed) {
        now = elapsed;
        director.updateTo(elapsed);
        const { beat, t } = director.state;
        setU(inlayMaterial, 'uTime', elapsed);
        setU(tabletMaterial, 'uTime', elapsed);
        flame.update(elapsed, context.camera);
        flameCore.update(elapsed, context.camera);
        flameCore.setIntensity(1.1 + Math.sin(elapsed * 0.9) * 0.15);
        embers.drift(delta, elapsed);
        for (const keeper of keepers) {
          setU(keeper.material, 'uTime', elapsed);
          setU(keeper.material, 'uResolve', 0.75);
        }
        const descending = beat.id === 'descent' ? 1 - ease.in(t) : 0;
        warp.update(elapsed, context.camera, descending);
        context.post.grade.exposure = 1.3 + descending * 0.5;
        // Drawn slowly down the aisle while the hall is shown.
        if (beat.id === 'the-hall' || beat.id === 'the-records') {
          movedFrom ??= elapsed;
          context.rig.position.lerpVectors(eye, deeper, ease.inOut(clamp01((elapsed - movedFrom) / 21)));
        }
        panel.update(elapsed);
        home.update(elapsed);

        if (beat.id === 'look' && !asked) {
          asked = true;
          offerRecords(() => now);
        }
        // Each record is given time to be looked at before the next question.
        if (opened !== undefined && elapsed - opened > 11) {
          opened = undefined;
          home.withdraw();
          offerRecords(() => now);
        }
      },
      probe() {
        return { open: panel.state.open, seen: seen.size, loaded: textures.size };
      },
      ...beatApi(director),
    };
  },
};
