/**
 * A nuclear detonation on the horizon, seen from a ditch (`death.soldier`).
 *
 * The owner's direction: the explosion happens on the horizon, the cloud
 * comes toward the ditch, and the men pass over. So this is built to be read
 * from one place, very far off and then very near:
 *
 * - a **fireball** that flares white and cools through yellow and orange to a
 *   dull red inside the rising cloud;
 * - a **stem** climbing out of it and a toroidal **cap** that rises, spreads
 *   and rolls over itself, its underside lit by the fire for the first seconds;
 * - a **base surge**, a wall of dust expanding along the ground from the foot
 *   of the stem, that reaches the ditch at exactly `arrival` seconds — the same
 *   moment `systems/overpressure.ts` lands the pressure and the sound — fills
 *   the view, and then thins.
 *
 * Everything is placed in the vertex shader from `uAge` (seconds since the
 * light, wall clock), so the cloud's pace is a property of the scene and not
 * of the frame rate (CLAUDE.md § Gotchas). One draw call: camera-facing puffs,
 * each a soft eroded disc of smoke.
 *
 * Content: a cloud has no hands. Nobody responsible is ever in frame
 * (CLAUDE.md § Content rules) — only what arrives.
 */
import {
  Color,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  PlaneGeometry,
  ShaderMaterial,
  type Vector3,
} from 'three';
import type { ResourceTracker } from '../disposal';
import type { Rng } from '../rng';
import { NOISE, setU } from './glsl';

export interface MushroomCloud {
  readonly mesh: InstancedMesh;
  /** `age` is seconds since the light; undefined before it. */
  update(age: number | undefined, elapsed: number): void;
  readonly state: { age: number; capHeight: number; surgeRadius: number };
}

const ROLE = { fire: 0, stem: 1, cap: 2, surge: 3 } as const;

export function mushroomCloud(
  tracker: ResourceTracker,
  rng: Rng,
  options: {
    /** Ground zero, in the scene's space. */
    readonly at: Vector3;
    /** Distance from ground zero to the viewer, so the surge arrives on time. */
    readonly reach: number;
    /** Seconds from the light until the surge reaches the viewer. */
    readonly arrival: number;
    /** Bearing from ground zero to the viewer, as the angle in the xz plane (cos, sin). */
    readonly toward: number;
  },
): MushroomCloud {
  const counts: [number, number][] = [
    [ROLE.fire, 46],
    [ROLE.stem, 120],
    [ROLE.cap, 300],
    [ROLE.surge, 260],
  ];
  const total = counts.reduce((sum, [, n]) => sum + n, 0);
  const role = new Float32Array(total);
  const a = new Float32Array(total);
  const b = new Float32Array(total);
  const seed = new Float32Array(total);
  let i = 0;
  for (const [kind, n] of counts) {
    for (let k = 0; k < n; k += 1) {
      role[i] = kind;
      a[i] = rng.next();
      b[i] = rng.next();
      seed[i] = rng.next();
      i += 1;
    }
  }
  const geometry = tracker.track(new PlaneGeometry(1, 1));
  geometry.setAttribute('aRole', new InstancedBufferAttribute(role, 1));
  geometry.setAttribute('aA', new InstancedBufferAttribute(a, 1));
  geometry.setAttribute('aB', new InstancedBufferAttribute(b, 1));
  geometry.setAttribute('aSeed', new InstancedBufferAttribute(seed, 1));

  const speed = options.reach / options.arrival;
  const material = tracker.track(new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uAge: { value: 0 },
      uTime: { value: 0 },
      uCentre: { value: options.at.clone() },
      uSpeed: { value: speed },
      uReach: { value: options.reach },
      uToward: { value: options.toward },
      // Lit by the dawn behind and the fire inside: warm and pale on top,
      // brown underneath. Dark smoke against a dim sky read as a chimney.
      uSmoke: { value: new Color(0xd2b8a0) },
      uShade: { value: new Color(0x6a5448) },
      uFire: { value: new Color(0xffd08a) },
      uEmber: { value: new Color(0xd2502a) },
      // Dark against the dawn it runs out of: a lighter wall matched the drained
      // haze and a blind critic saw nothing arrive at all.
      uDust: { value: new Color(0x3a2e26) },
    },
    vertexShader: /* glsl */ `
      uniform float uAge;
      uniform float uTime;
      uniform vec3 uCentre;
      uniform float uSpeed;
      uniform float uReach;
      uniform float uToward;
      attribute float aRole;
      attribute float aA;
      attribute float aB;
      attribute float aSeed;
      varying vec2 vUv;
      varying float vSeed;
      varying float vFire;
      varying float vLit;
      varying float vAlpha;
      varying float vDust;

      const float TAU = 6.2831853;

      void main() {
        vUv = uv;
        vSeed = aSeed;
        float t = uAge;
        // How the cloud grows: the cap climbs fast and slows; it spreads as it climbs.
        float climb = 1.0 - exp(-t / 7.0);
        // Sized so that from the ditch the whole mushroom sits in the upper
        // third of the frame: taller and the cap left the top of the view.
        float capH = 5.0 + 28.0 * climb;
        float capR = 7.0 + 16.0 * (1.0 - exp(-t / 10.0));
        float tube = 5.0 + 6.0 * climb;
        float cool = exp(-t / 4.5);
        vec3 p = uCentre;
        float size = 10.0;
        vFire = 0.0;
        vLit = 0.6;
        vAlpha = 1.0;
        vDust = 0.0;
        float spin = aA * TAU;

        if (aRole < 0.5) {
          // Fireball: a ball at first, carried up into the base of the cap.
          vec3 dir = normalize(vec3(cos(spin) * sin(aB * 3.1416), cos(aB * 3.1416), sin(spin) * sin(aB * 3.1416)));
          float r = (4.0 + 9.0 * min(1.0, t / 2.0)) * (0.5 + 0.5 * aSeed);
          p += dir * r + vec3(0.0, mix(7.0, capH * 0.9, climb), 0.0);
          size = 10.0 + 8.0 * min(1.0, t / 2.0);
          vFire = 0.35 + 0.65 * cool;
          vAlpha = smoothstep(24.0, 8.0, t) * 0.95;
          vLit = 1.0;
        } else if (aRole < 1.5) {
          // Stem: a twisting column from the ground into the cap.
          float h = aB * capH * 0.94;
          float r = (2.5 + 2.2 * aSeed) * (1.0 + 0.6 * (1.0 - aB)) * (0.55 + 0.45 * climb);
          float swirl = spin + t * 0.35 + aB * 4.0;
          p += vec3(cos(swirl) * r, h, sin(swirl) * r);
          size = 5.5 + 4.5 * aSeed;
          vFire = cool * smoothstep(0.55, 0.95, aB) * 0.8;
          vLit = 0.35 + 0.4 * aB;
          vAlpha = smoothstep(0.0, 1.5, t) * 0.9;
        } else if (aRole < 2.5) {
          // Cap: a torus rolling over itself — up the inside, out over the top.
          float around = spin;
          float roll = aB * TAU + t * 0.45;
          vec3 ring = vec3(cos(around), 0.0, sin(around));
          vec3 q = ring * (capR + cos(roll) * tube) + vec3(0.0, capH + sin(roll) * tube * 0.75, 0.0);
          p += q;
          size = 9.0 + 7.0 * aSeed + 4.0 * climb;
          // Lit from below by the fire for the first seconds; the top catches the sky.
          vFire = cool * smoothstep(0.2, -0.8, sin(roll)) * 0.9;
          vLit = 0.4 + 0.45 * smoothstep(-0.6, 1.0, sin(roll));
          vAlpha = smoothstep(0.3, 2.2, t) * 0.92;
        } else {
          // Base surge: a wall of dust running out along the ground. It reaches
          // the viewer at exactly uReach / uSpeed seconds, swallows the view,
          // and thins over the next few seconds.
          float r = max(0.0, uSpeed * t - aSeed * 10.0);
          // Concentrated on the arc facing the viewer: spread round a full
          // circle, only a handful of puffs ever fell in the corridor of sky the
          // ditch can see, and the wall arrived as one dark slab.
          float arc = uToward + (aA - 0.5) * 1.7;
          vec3 ring = vec3(cos(arc), 0.0, sin(arc));
          // A wall, not a skirt: tall enough to be seen coming down the rows
          // over the trees, and to fill the view when it arrives.
          float h = aB * (8.0 + 16.0 * aSeed);
          p += ring * r + vec3(0.0, h, 0.0);
          size = 14.0 + 14.0 * aSeed + r * 0.02;
          vDust = 1.0;
          vLit = 0.15 + 0.25 * aB;
          float passed = t - uReach / uSpeed;
          vAlpha = smoothstep(0.0, 0.6, t) * (1.0 - smoothstep(0.5, 6.0, passed)) * 0.97;
        }

        // Every puff boils slowly in place.
        p += vec3(sin(uTime * 0.3 + aSeed * 40.0), cos(uTime * 0.25 + aSeed * 31.0), 0.0) * 0.8;
        vec4 view = viewMatrix * vec4(p, 1.0);
        view.xy += position.xy * size;
        gl_Position = projectionMatrix * view;
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform float uAge;
      uniform float uTime;
      uniform vec3 uSmoke;
      uniform vec3 uShade;
      uniform vec3 uFire;
      uniform vec3 uEmber;
      uniform vec3 uDust;
      varying vec2 vUv;
      varying float vSeed;
      varying float vFire;
      varying float vLit;
      varying float vAlpha;
      varying float vDust;

      ${NOISE}

      void main() {
        vec2 c = vUv - 0.5;
        float d = length(c) * 2.0;
        if (d > 1.0) {
          discard;
        }
        // A soft disc eroded by billowing noise, so puffs merge into a cloud.
        float billow = fbm(vec3(c * 3.2 + vSeed * 17.0, uTime * 0.05 + vSeed), 4);
        float alpha = smoothstep(1.0, 0.25, d + (billow - 0.5) * 0.7) * vAlpha;
        if (alpha < 0.01) {
          discard;
        }
        vec3 smoke = mix(uShade, uSmoke, vLit + (billow - 0.5) * 0.3);
        smoke = mix(smoke, uDust, vDust * 0.85);
        // The fire cools from white-yellow through orange to dull red.
        // Bright enough to bloom and to survive the colour going out of the
        // world: a white-hot core, not an orange smudge.
        vec3 fire = mix(uEmber, uFire, clamp(vFire * 1.3, 0.0, 1.0)) * (2.0 + vFire * 5.0);
        vec3 colour = mix(smoke, fire, clamp(vFire, 0.0, 1.0));
        gl_FragColor = vec4(colour, alpha);
      }
    `,
  }));
  const mesh = new InstancedMesh(geometry, material, total);
  const identity = new Matrix4();
  for (let k = 0; k < total; k += 1) {
    mesh.setMatrixAt(k, identity);
  }
  mesh.instanceMatrix.needsUpdate = true;
  mesh.frustumCulled = false;
  mesh.renderOrder = 5;
  mesh.visible = false;

  const state = { age: 0, capHeight: 0, surgeRadius: 0 };
  return {
    mesh,
    state,
    update(age, elapsed) {
      setU(material, 'uTime', elapsed);
      if (age === undefined) {
        mesh.visible = false;
        return;
      }
      mesh.visible = true;
      setU(material, 'uAge', age);
      state.age = age;
      state.capHeight = 5 + 28 * (1 - Math.exp(-age / 7));
      state.surgeRadius = speed * age;
    },
  };
}
