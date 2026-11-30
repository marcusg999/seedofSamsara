/**
 * Forms for the life review (`light.life-review`).
 *
 * The review's staging is an argument made of distance — two places with the
 * dark between them, and the rest of the life standing further off at once
 * (`L-THRESH-07`: panoramic, simultaneous). These three forms make that
 * argument visible without a word:
 *
 * - `lifeThread`: one thread of light running through every moment of the
 *   life, the evening included. A life present all at once is still one life;
 *   the thread is what says the scattered places belong together.
 * - `crossing`: what passed between the two of them, as a thread of light
 *   leaving his place for hers. Whether it reaches is the player's own record:
 *   if this life closed its unfinished thing, it crosses and lands; if not, it
 *   frays out in the middle of the dark, and the gap is the distance it did not
 *   cross.
 * - `feltWaves`: "This is what she felt." Rings of her light rolling out from
 *   where she was, across the dark and past the player — the switch of vantage
 *   arriving as something that travels to you.
 *
 * All additive, depth-write off, nothing per-frame on the CPU beyond uniforms.
 */
import {
  AdditiveBlending,
  Group,
  BufferAttribute,
  BufferGeometry,
  CatmullRomCurve3,
  Color,
  DoubleSide,
  Mesh,
  PlaneGeometry,
  Points,
  ShaderMaterial,
  TubeGeometry,
  Vector3,
} from 'three';
import type { ResourceTracker } from '../disposal';
import { setU } from './glsl';

const THREAD_VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

// --- the thread of the life ----------------------------------------------------

export interface LifeThread {
  readonly mesh: Mesh;
  update(elapsed: number): void;
  setIntensity(value: number): void;
}

/** A tube through `points` in order, with light flowing along it. */
export function lifeThread(
  tracker: ResourceTracker,
  options: { points: readonly Vector3[]; radius: number; color: number; accent: number },
): LifeThread {
  const curve = new CatmullRomCurve3([...options.points], false, 'centripetal');
  const geometry = tracker.track(new TubeGeometry(curve, 360, options.radius, 6, false));
  const material = tracker.track(new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uIntensity: { value: 1 },
      uColor: { value: new Color(options.color) },
      uAccent: { value: new Color(options.accent) },
    },
    vertexShader: THREAD_VERTEX,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform float uTime;
      uniform float uIntensity;
      uniform vec3 uColor;
      uniform vec3 uAccent;
      varying vec2 vUv;
      void main() {
        // Light travelling the length of the life in both directions at once,
        // slowly: nothing in it is first.
        float along = vUv.x;
        float a = pow(0.5 + 0.5 * sin(along * 90.0 - uTime * 0.9), 8.0);
        float b = pow(0.5 + 0.5 * sin(along * 53.0 + uTime * 0.6), 10.0);
        // Brighter on the side facing out of the tube's core, so it reads round.
        float round = 0.55 + 0.45 * sin(vUv.y * 6.2831853);
        float ends = smoothstep(0.0, 0.03, along) * smoothstep(1.0, 0.97, along);
        vec3 colour = mix(uColor, uAccent, b);
        float light = (0.16 + a * 0.8 + b * 0.5) * round * ends * uIntensity;
        gl_FragColor = vec4(colour * light, 1.0);
      }
    `,
  }));
  const mesh = new Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 2;
  return {
    mesh,
    update(elapsed) {
      setU(material, 'uTime', elapsed);
    },
    setIntensity(value) {
      setU(material, 'uIntensity', value);
    },
  };
}

// --- the crossing ----------------------------------------------------------------

export interface Crossing {
  readonly group: Group;
  update(elapsed: number): void;
  /** How far along it the light has got, 0..1. */
  setProgress(value: number): void;
  setIntensity(value: number): void;
}

/**
 * What passed between them, as a trail of light leaving `from` for `to`,
 * rising `lift` and bowing `side` out sideways so it is seen crossing the dark
 * rather than running straight away from the eye.
 *
 * Built from motes, not a tube. As a tube it read as "a laser pointer, a debug
 * line" (blind critic), and a solid bar that stops reads as a bar, not as
 * something failing. As a trail it thins toward its end; where it cannot reach,
 * its last stretch flickers apart and sheds large motes that fall away, and the
 * dark from there to her side is left empty.
 */
export function crossing(
  tracker: ResourceTracker,
  options: { from: Vector3; to: Vector3; lift: number; side: number; color: number; reach: number },
): Crossing {
  const middle = options.from.clone().lerp(options.to, 0.5);
  middle.y += options.lift;
  middle.z += options.side;
  const curve = new CatmullRomCurve3([options.from.clone(), middle, options.to.clone()], false, 'centripetal');
  const group = new Group();

  const count = 320;
  const trailPositions = new Float32Array(count * 3);
  const along = new Float32Array(count);
  const point = new Vector3();
  for (let i = 0; i < count; i += 1) {
    const t = i / (count - 1);
    curve.getPoint(t, point);
    trailPositions[i * 3] = point.x;
    trailPositions[i * 3 + 1] = point.y;
    trailPositions[i * 3 + 2] = point.z;
    along[i] = t;
  }
  const trailGeometry = tracker.track(new BufferGeometry());
  trailGeometry.setAttribute('position', new BufferAttribute(trailPositions, 3));
  trailGeometry.setAttribute('aAlong', new BufferAttribute(along, 1));
  const trailMaterial = tracker.track(new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uProgress: { value: 0 },
      uReach: { value: options.reach },
      uIntensity: { value: 1 },
      uColor: { value: new Color(options.color) },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform float uProgress;
      uniform float uReach;
      attribute float aAlong;
      varying float vLight;
      void main() {
        float head = min(uProgress, uReach);
        float shown = step(aAlong, head);
        // Thinning as it goes, with a brighter front where it has got to.
        float taper = mix(1.0, 0.35, aAlong / max(0.001, uReach));
        float front = exp(-pow((head - aAlong) / 0.03, 2.0));
        // The last stretch before it gives out flickers apart.
        float fraying = smoothstep(uReach - 0.16, uReach, aAlong) * step(uReach, 0.999);
        float flicker = step(0.45, fract(sin(aAlong * 913.0 + floor(uTime * 9.0) * 1.7) * 43758.5));
        float kept = mix(1.0, flicker, fraying);
        vLight = shown * kept * (0.55 + front * 1.4);
        vec4 view = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * view;
        gl_PointSize = (0.034 * taper + front * 0.03) * (300.0 / max(0.0001, -view.z));
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform float uIntensity;
      uniform vec3 uColor;
      varying float vLight;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        float core = smoothstep(0.5, 0.0, d);
        gl_FragColor = vec4(uColor * core * core * vLight * uIntensity, 1.0);
      }
    `,
  }));
  const trail = new Points(trailGeometry, trailMaterial);
  trail.frustumCulled = false;
  trail.renderOrder = 3;
  group.add(trail);

  // The motes it sheds where it gives out, only when it does.
  const moteCount = options.reach < 0.999 ? 140 : 0;
  const positions = new Float32Array(Math.max(1, moteCount) * 3);
  const seeds = new Float32Array(Math.max(1, moteCount));
  for (let i = 0; i < moteCount; i += 1) {
    const t = Math.min(1, Math.max(0, options.reach - 0.12 + ((i * 0.381966) % 1) * 0.14));
    curve.getPoint(t, point);
    positions[i * 3] = point.x;
    positions[i * 3 + 1] = point.y;
    positions[i * 3 + 2] = point.z;
    seeds[i] = ((i * 0.618034) % 1 + 1) % 1;
  }
  const moteGeometry = tracker.track(new BufferGeometry());
  moteGeometry.setAttribute('position', new BufferAttribute(positions, 3));
  moteGeometry.setAttribute('aSeed', new BufferAttribute(seeds, 1));
  const moteMaterial = tracker.track(new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uShow: { value: 0 },
      uColor: { value: new Color(options.color) },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      attribute float aSeed;
      varying float vLife;
      void main() {
        float life = fract(uTime * 0.2 + aSeed);
        vLife = life;
        vec3 p = position;
        // Falling away below the line and drifting off it, going out as they go.
        // Straight down, like something dropped: drifting sideways they traced
        // squiggles a critic read as a tadpole wandering off.
        p.y -= life * life * 2.2;
        p.x += sin(aSeed * 40.0) * 0.03 * life;
        p.z += cos(aSeed * 31.0) * 0.03 * life;
        vec4 view = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * view;
        // Large enough to survive a still frame.
        gl_PointSize = (0.1 + aSeed * 0.06) * (300.0 / max(0.0001, -view.z));
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform float uShow;
      uniform vec3 uColor;
      varying float vLife;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        float core = smoothstep(0.5, 0.0, d);
        float alpha = (1.0 - vLife) * smoothstep(0.0, 0.06, vLife) * uShow;
        gl_FragColor = vec4(uColor * core * core * alpha * 1.3, 1.0);
      }
    `,
  }));
  const motes = new Points(moteGeometry, moteMaterial);
  motes.frustumCulled = false;
  motes.renderOrder = 3;
  motes.visible = moteCount > 0;
  group.add(motes);

  return {
    group,
    update(elapsed) {
      setU(trailMaterial, 'uTime', elapsed);
      setU(moteMaterial, 'uTime', elapsed);
    },
    setProgress(value) {
      const progress = Math.min(1, Math.max(0, value));
      setU(trailMaterial, 'uProgress', progress);
      // The shedding starts once the light has got as far as it is going to.
      setU(moteMaterial, 'uShow', Math.min(1, Math.max(0, (progress - options.reach + 0.03) * 15)));
    },
    setIntensity(value) {
      setU(trailMaterial, 'uIntensity', value);
    },
  };
}

// --- what she felt -----------------------------------------------------------------

export interface FeltWaves {
  readonly mesh: Mesh;
  /** `strength` 0 is nothing; the rings roll out on wall-clock time while it is up. */
  update(elapsed: number, strength: number): void;
}

/**
 * Rings of her light spreading out from where she was, flat across the dark at
 * the height of the floors, each with a bright front and dark water behind it,
 * and passing under and past the player.
 *
 * The first version was spherical shells, and from inside them they were a
 * lavender fog lifting over the whole frame (blind critic: "reads as fog or an
 * exposure change, and it flattens the image"). Discrete rings on a plane are
 * read as something travelling, and they never cover the frame.
 */
export function feltWaves(
  tracker: ResourceTracker,
  options: { centre: Vector3; reach: number; color: number; spacing: number; speed: number },
): FeltWaves {
  const geometry = tracker.track(new PlaneGeometry(options.reach * 2, options.reach * 2, 1, 1));
  geometry.rotateX(-Math.PI / 2);
  const material = tracker.track(new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    side: DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uStrength: { value: 0 },
      uReach: { value: options.reach },
      uSpacing: { value: options.spacing },
      uSpeed: { value: options.speed },
      uColor: { value: new Color(options.color) },
    },
    vertexShader: /* glsl */ `
      varying vec2 vXZ;
      void main() {
        vXZ = position.xz;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform float uTime;
      uniform float uStrength;
      uniform float uReach;
      uniform float uSpacing;
      uniform float uSpeed;
      uniform vec3 uColor;
      varying vec2 vXZ;
      void main() {
        float d = length(vXZ);
        // Fronts moving outward: a sharp leading edge, a soft tail behind it.
        float phase = fract((d - uTime * uSpeed) / uSpacing);
        // A thin bright front and a faint fading wake: bands of light over the
        // dark, never shaded slabs (critic: "amphitheatre terraces").
        float front = smoothstep(0.965, 0.995, phase) * (1.0 - smoothstep(0.995, 1.0, phase)) * 2.2
          + smoothstep(0.6, 0.995, phase) * 0.08;
        float near = smoothstep(0.4, 1.4, d);
        // Gone well before the horizon, where thin rings alias into scanlines.
        float far = 1.0 - smoothstep(uReach * 0.25, uReach * 0.55, d);
        gl_FragColor = vec4(uColor * front * near * far * uStrength, 1.0);
      }
    `,
  }));
  const mesh = new Mesh(geometry, material);
  mesh.position.copy(options.centre);
  mesh.frustumCulled = false;
  mesh.renderOrder = 4;
  mesh.visible = false;
  return {
    mesh,
    update(elapsed, strength) {
      setU(material, 'uTime', elapsed);
      setU(material, 'uStrength', strength);
      mesh.visible = strength > 0.002;
    },
  };
}
