/**
 * Light with texture and weight (GAME_BRIEF.md § Platform and art direction:
 * "the Threshold uses a living tunnel shader, light that has texture and
 * weight").
 *
 * One family of forms for the whole Threshold, so the light at the end of the
 * passage and the Being of Light are visibly the same light seen nearer:
 *
 * - `radiantCore`: a sun seen close — a hot core, a corona of fibrous filaments
 *   streaming outward, slow rays, a halo. It is drawn as structure rather than
 *   as a soft sprite scaled up, because a sprite scaled up is one flat value
 *   across the frame, which is a white rectangle, not an overwhelming light.
 * - `lightRibs`: rings of light strung along the passage in a slow helix, with
 *   a pulse that travels toward the end, so the passage has ribs, a direction
 *   and a speed.
 * - `lightStreams`: motes running along helices toward the end, the light
 *   itself moving where the player is going.
 * - `celestialRose`: tiers of petals of light around a core, counter-rotating,
 *   opening toward the viewer — the Being of Light as a place the player is
 *   drawn into rather than a glare in front of them.
 *
 * Every shader here is additive and writes no depth, so they layer with each
 * other and with the scene's own glows in any order.
 */
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  Euler,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  Mesh,
  PlaneGeometry,
  Points,
  Quaternion,
  ShaderMaterial,
  TorusGeometry,
  Vector3,
  type Camera,
} from 'three';
import type { Rng } from '../rng';
import type { ResourceTracker } from '../disposal';
import { NOISE, setU } from './glsl';

// --- radiant core --------------------------------------------------------------

export interface RadiantCore {
  readonly mesh: Mesh;
  readonly material: ShaderMaterial;
  /** Face the camera and advance time. */
  update(elapsed: number, camera: Camera): void;
  setIntensity(value: number): void;
  /** 0 is a contained sun; 1 lets the filaments run right out to the edge of the disc. */
  setReach(value: number): void;
}

export function radiantCore(
  tracker: ResourceTracker,
  options: { radius: number; color: number; accent: number; seed?: number },
): RadiantCore {
  const geometry = tracker.track(new PlaneGeometry(options.radius * 2, options.radius * 2));
  const material = tracker.track(new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uIntensity: { value: 1 },
      uReach: { value: 0.4 },
      uSeed: { value: options.seed ?? 0 },
      uColor: { value: new Color(options.color) },
      uAccent: { value: new Color(options.accent) },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv * 2.0 - 1.0;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform float uTime;
      uniform float uIntensity;
      uniform float uReach;
      uniform float uSeed;
      uniform vec3 uColor;
      uniform vec3 uAccent;
      varying vec2 vUv;

      ${NOISE}

      void main() {
        float r = length(vUv);
        if (r > 1.0) {
          discard;
        }
        float a = atan(vUv.y, vUv.x);

        // The core: small and very hot, so the eye has somewhere to land.
        float core = exp(-r * r * 90.0) * 2.2 + exp(-r * 14.0) * 0.9;

        // Filaments: noise in angle, streaming outward over time. Sampled on a
        // circle (cos, sin) so the angle wraps without a seam.
        float flow = r * 3.0 - uTime * 0.35;
        float fibres = fbm(vec3(cos(a) * 6.0, sin(a) * 6.0, flow + uSeed), 4);
        float fine = fbm(vec3(cos(a) * 22.0, sin(a) * 22.0, flow * 1.7 + uSeed * 2.0), 3);
        float strands = pow(smoothstep(0.42, 0.82, fibres * 0.65 + fine * 0.45), 1.6);
        float reach = mix(0.35, 0.95, uReach);
        float corona = strands * exp(-r * mix(5.5, 2.2, uReach)) * smoothstep(reach + 0.05, reach - 0.3, r) * 1.6;

        // Slow rays, few and long, turning.
        // Faint: strong spikes read as a stock lens flare. The filaments carry it.
        float rays = pow(abs(sin(a * 7.0 + uTime * 0.05 + fibres * 1.2)), 24.0) * exp(-r * 2.6) * 0.28;

        // A broad halo so the whole disc sits in light, faded to nothing at its rim.
        // Kept low: up close a broad halo is a flat wash across the whole frame.
        float halo = exp(-r * 3.6) * 0.16 * smoothstep(1.0, 0.6, r);

        vec3 colour = uColor * (core + halo) + mix(uColor, uAccent, smoothstep(0.1, 0.7, r)) * (corona + rays);
        float edge = smoothstep(1.0, 0.85, r);
        gl_FragColor = vec4(colour * uIntensity * edge, 1.0);
      }
    `,
  }));
  const mesh = new Mesh(geometry, material);
  mesh.renderOrder = 2;
  return {
    mesh,
    material,
    update(elapsed, camera) {
      setU(material, 'uTime', elapsed);
      mesh.quaternion.copy(camera.quaternion);
    },
    setIntensity(value) {
      setU(material, 'uIntensity', value);
    },
    setReach(value) {
      setU(material, 'uReach', Math.min(1, Math.max(0, value)));
    },
  };
}

// --- ribs ----------------------------------------------------------------------

export interface LightRibs {
  readonly mesh: InstancedMesh;
  readonly material: ShaderMaterial;
  update(elapsed: number): void;
  /** How fast the pulse runs toward the end, and how bright the ribs are. */
  set(values: { flow?: number; intensity?: number; open?: number }): void;
  setColors(near: Color, far: Color): void;
}

/**
 * `count` rings along -Z from `start` to `start - length`, each tilted and
 * displaced a little further round a helix than the last.
 */
export function lightRibs(
  tracker: ResourceTracker,
  options: { count: number; start: number; length: number; radius: number; near: number; far: number },
): LightRibs {
  const geometry = tracker.track(new TorusGeometry(options.radius, 0.022, 6, 96));
  const material = tracker.track(new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    side: DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uFlow: { value: 1 },
      uIntensity: { value: 1 },
      uOpen: { value: 0 },
      uNear: { value: new Color(options.near) },
      uFar: { value: new Color(options.far) },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      attribute float aAlong;
      varying float vAlong;
      varying float vAngle;
      varying float vNear;
      void main() {
        vAlong = aAlong;
        float angle = atan(position.y, position.x);
        vAngle = angle;
        // Each rib breathes and wanders off true: pushed in and out round its
        // circumference by a slow wave of its own, so they read as ribbing
        // grown in the walls, not as vector circles laid over the image.
        vec3 p = position;
        float wobble = sin(angle * 3.0 + aAlong * 31.0 + uTime * 0.7) * 0.09
          + sin(angle * 5.0 - aAlong * 17.0 - uTime * 0.45) * 0.05;
        p.xy *= 1.0 + wobble;
        vec4 view = modelViewMatrix * instanceMatrix * vec4(p, 1.0);
        // The nearest ribs are huge on screen and read as frame furniture; they
        // fade in from a few units ahead instead.
        vNear = smoothstep(2.0, 9.0, -view.z);
        gl_Position = projectionMatrix * view;
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform float uTime;
      uniform float uFlow;
      uniform float uIntensity;
      uniform float uOpen;
      uniform vec3 uNear;
      uniform vec3 uFar;
      varying float vAlong;
      varying float vAngle;
      varying float vNear;
      void main() {
        // A pulse travelling down the passage toward the light.
        float pulse = pow(0.5 + 0.5 * sin(vAlong * 38.0 - uTime * uFlow * 2.6), 6.0);
        // Each rib is broken into arcs that turn, so the rings read as a
        // structure being passed rather than as hoops.
        // Soft-edged, so where an arc ends it fades rather than stepping.
        float arcs = smoothstep(0.05, 0.9, 0.5 + 0.5 * sin(vAngle * 3.0 + vAlong * 20.0 + uTime * 0.4));
        float grain = 0.6 + 0.4 * sin(vAngle * 11.0 + vAlong * 57.0);
        float fade = smoothstep(0.0, 0.08, vAlong) * mix(0.55, 1.0, vAlong);
        vec3 colour = mix(uNear, uFar, pow(vAlong, mix(1.6, 0.8, uOpen)));
        float light = (0.22 + pulse * 1.2) * (0.25 + arcs * 0.75) * grain * fade * vNear * uIntensity;
        gl_FragColor = vec4(colour * light, 1.0);
      }
    `,
  }));
  const mesh = new InstancedMesh(geometry, material, options.count);
  const along = new Float32Array(options.count);
  const matrix = new Matrix4();
  const quaternion = new Quaternion();
  const euler = new Euler();
  const position = new Vector3();
  const scale = new Vector3(1, 1, 1);
  for (let i = 0; i < options.count; i += 1) {
    const t = i / Math.max(1, options.count - 1);
    along[i] = t;
    const turn = t * Math.PI * 6;
    // The helix: each ring's centre walks round the axis and the ring tilts
    // into the direction of the walk, so together they twist.
    position.set(Math.cos(turn) * 0.35, Math.sin(turn) * 0.35, options.start - t * options.length);
    euler.set(Math.sin(turn) * 0.12, Math.cos(turn) * 0.12, turn * 0.5);
    quaternion.setFromEuler(euler);
    // The passage narrows toward the light and flares at the very end.
    const s = 1 - Math.sin(t * Math.PI) * 0.18;
    scale.set(s, s, 1);
    matrix.compose(position, quaternion, scale);
    mesh.setMatrixAt(i, matrix);
  }
  geometry.setAttribute('aAlong', new InstancedBufferAttribute(along, 1));
  mesh.instanceMatrix.needsUpdate = true;
  mesh.frustumCulled = false;
  mesh.renderOrder = 1;
  return {
    mesh,
    material,
    update(elapsed) {
      setU(material, 'uTime', elapsed);
    },
    set(values) {
      if (values.flow !== undefined) {
        setU(material, 'uFlow', values.flow);
      }
      if (values.intensity !== undefined) {
        setU(material, 'uIntensity', values.intensity);
      }
      if (values.open !== undefined) {
        setU(material, 'uOpen', values.open);
      }
    },
    setColors(near, far) {
      setU(material, 'uNear', near);
      setU(material, 'uFar', far);
    },
  };
}

// --- streams -------------------------------------------------------------------

export interface LightStreams {
  readonly points: Points;
  readonly material: ShaderMaterial;
  update(elapsed: number): void;
  set(values: { speed?: number; intensity?: number }): void;
}

/**
 * Motes running along `strands` helices toward -Z, positioned entirely in the
 * shader from a seed and the clock, so nothing is uploaded per frame.
 */
export function lightStreams(
  tracker: ResourceTracker,
  rng: Rng,
  options: { strands: number; perStrand: number; start: number; length: number; radius: number; color: number; accent: number },
): LightStreams {
  const count = options.strands * options.perStrand;
  const seeds = new Float32Array(count * 3);
  for (let s = 0; s < options.strands; s += 1) {
    for (let i = 0; i < options.perStrand; i += 1) {
      const k = (s * options.perStrand + i) * 3;
      seeds[k] = s / options.strands; // which strand
      seeds[k + 1] = rng.next(); // where along it
      seeds[k + 2] = rng.next(); // its own wobble and size
    }
  }
  const geometry = tracker.track(new BufferGeometry());
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(count * 3), 3));
  geometry.setAttribute('aSeed', new BufferAttribute(seeds, 3));
  const material = tracker.track(new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uSpeed: { value: 0.04 },
      uIntensity: { value: 1 },
      uStart: { value: options.start },
      uLength: { value: options.length },
      uRadius: { value: options.radius },
      uColor: { value: new Color(options.color) },
      uAccent: { value: new Color(options.accent) },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform float uSpeed;
      uniform float uStart;
      uniform float uLength;
      uniform float uRadius;
      attribute vec3 aSeed;
      varying float vAlong;
      varying float vTone;
      void main() {
        float along = fract(aSeed.y + uTime * uSpeed * (0.8 + aSeed.z * 0.4));
        float angle = aSeed.x * 6.2831853 + along * 18.0;
        float r = uRadius * (0.86 + 0.1 * sin(aSeed.z * 40.0 + uTime));
        vec3 p = vec3(cos(angle) * r, sin(angle) * r, uStart - along * uLength);
        vAlong = along;
        vTone = aSeed.z;
        vec4 view = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * view;
        gl_PointSize = (0.04 + aSeed.z * 0.05) * (300.0 / max(0.0001, -view.z));
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform float uIntensity;
      uniform vec3 uColor;
      uniform vec3 uAccent;
      varying float vAlong;
      varying float vTone;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        float core = smoothstep(0.5, 0.0, d);
        float fade = smoothstep(0.0, 0.06, vAlong) * smoothstep(1.0, 0.85, vAlong);
        vec3 colour = mix(uAccent, uColor, vAlong * 0.7 + vTone * 0.3);
        gl_FragColor = vec4(colour * core * core * fade * uIntensity, 1.0);
      }
    `,
  }));
  const points = new Points(geometry, material);
  points.frustumCulled = false;
  points.renderOrder = 3;
  return {
    points,
    material,
    update(elapsed) {
      setU(material, 'uTime', elapsed);
    },
    set(values) {
      if (values.speed !== undefined) {
        setU(material, 'uSpeed', values.speed);
      }
      if (values.intensity !== undefined) {
        setU(material, 'uIntensity', values.intensity);
      }
    },
  };
}

// --- the rose ------------------------------------------------------------------

export interface CelestialRose {
  readonly mesh: InstancedMesh;
  readonly material: ShaderMaterial;
  update(elapsed: number): void;
  /** 0 is a bud held at a distance; 1 is wide open around the viewer. */
  setOpen(value: number): void;
  setIntensity(value: number): void;
}

/**
 * Tiers of petals of light around the origin, facing +Z, opening toward the
 * viewer like a bowl: the innermost tier is deepest and smallest, each tier
 * out is wider, nearer and tilted further toward the player.
 */
export function celestialRose(
  tracker: ResourceTracker,
  rng: Rng,
  options: { tiers: number; color: number; accent: number; deep: number },
): CelestialRose {
  const perTier = (tier: number): number => 8 + tier * 6;
  let count = 0;
  for (let tier = 0; tier < options.tiers; tier += 1) {
    count += perTier(tier);
  }
  // A petal: long and pointed, its base at the origin and its tip at +Y.
  const geometry = tracker.track(new PlaneGeometry(1, 1, 1, 6));
  geometry.translate(0, 0.5, 0);
  const tierOf = new Float32Array(count);
  const phase = new Float32Array(count);
  const angleOf = new Float32Array(count);
  let index = 0;
  for (let tier = 0; tier < options.tiers; tier += 1) {
    const n = perTier(tier);
    const offset = rng.range(0, Math.PI * 2);
    for (let i = 0; i < n; i += 1) {
      tierOf[index] = tier / Math.max(1, options.tiers - 1);
      phase[index] = rng.next();
      angleOf[index] = offset + (i / n) * Math.PI * 2;
      index += 1;
    }
  }
  geometry.setAttribute('aTier', new InstancedBufferAttribute(tierOf, 1));
  geometry.setAttribute('aPhase', new InstancedBufferAttribute(phase, 1));
  geometry.setAttribute('aAngle', new InstancedBufferAttribute(angleOf, 1));

  const material = tracker.track(new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    side: DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uOpen: { value: 0 },
      uIntensity: { value: 1 },
      uDeep: { value: options.deep },
      uColor: { value: new Color(options.color) },
      uAccent: { value: new Color(options.accent) },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform float uOpen;
      uniform float uDeep;
      attribute float aTier;
      attribute float aPhase;
      attribute float aAngle;
      varying vec2 vUv;
      varying float vTier;
      varying float vPhase;

      mat3 rotX(float a) { float c = cos(a), s = sin(a); return mat3(1.0, 0.0, 0.0, 0.0, c, s, 0.0, -s, c); }
      mat3 rotZ(float a) { float c = cos(a), s = sin(a); return mat3(c, s, 0.0, -s, c, 0.0, 0.0, 0.0, 1.0); }

      void main() {
        vUv = uv;
        vTier = aTier;
        vPhase = aPhase;
        // Petal size and the ring it sits on grow tier by tier, and open with uOpen.
        float open = mix(0.35, 1.0, uOpen);
        // Each petal its own length, so the tiers read as grown, not stamped.
        float petalLength = mix(2.2, 9.0, aTier) * open * (0.6 + aPhase * 0.8);
        // Wide enough that neighbours in a tier overlap, so each tier reads as
        // one continuous band of light — a rose — rather than separate leaves.
        float width = petalLength * mix(0.42, 0.34, aTier);
        vec3 p = vec3(position.x * width, position.y * petalLength, 0.0);
        // Cupped: the petal curls toward the viewer along its length.
        p.z += position.y * position.y * petalLength * 0.18;
        // Tilt up out of the plane toward the viewer, more for outer tiers and
        // more as it opens — a bowl, not a disc.
        float tilt = mix(1.25, 0.55, aTier) * mix(1.15, 0.85, uOpen) + sin(uTime * 0.5 + aPhase * 6.28) * 0.04;
        p = rotX(-tilt) * p;
        // Out to its ring, round to its angle, and turning: alternate tiers
        // turn opposite ways, slowly.
        float ring = mix(0.6, 13.0, aTier) * open;
        p.y += ring;
        float dir = mod(floor(aTier * 10.0 + 0.5), 2.0) < 0.5 ? 1.0 : -1.0;
        p = rotZ(aAngle + dir * uTime * mix(0.05, 0.015, aTier)) * p;
        // Deeper toward the centre.
        p.z += -uDeep * (1.0 - aTier) * open;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform float uTime;
      uniform float uIntensity;
      uniform vec3 uColor;
      uniform vec3 uAccent;
      varying vec2 vUv;
      varying float vTier;
      varying float vPhase;
      void main() {
        // A pointed petal: widest a third of the way up, closing to a tip.
        float x = abs(vUv.x - 0.5) * 2.0;
        float y = vUv.y;
        // Broad and round-topped, like a rose petal: a pointed tip made the outer
        // tier a ring of thorns.
        float outline = pow(max(0.0, sin(y * 2.9 + 0.12)), 0.55) * (1.0 - y * 0.15);
        if (x > outline) {
          discard;
        }
        // A soft edge, so overlaps blend into bands instead of leaving bright
        // crescents where two rims cross.
        float edge = smoothstep(outline, outline * 0.15, x) * smoothstep(1.0, 0.7, y);
        // No veins: with a spine and ribs they read literally as leaves. Light
        // in them is a soft sheen that moves.
        float sheen = 0.5 + 0.5 * sin(x * 3.0 + y * 4.0 + vPhase * 6.28 + uTime * 0.3);
        // Light runs up each petal from its base, on its own phase.
        float run = pow(0.5 + 0.5 * sin(y * 7.0 - uTime * 1.3 - vPhase * 6.28), 5.0) * 0.6;
        // No outline at all: a drawn edge made each petal a flat card — a seed,
        // a fingernail. They are light-forms, edgeless and of varied size.
        float rim = 0.0;
        // Brightest at the base, where the light comes from.
        float body = 0.1 + sheen * 0.25 + run + (1.0 - y) * 0.4;
        vec3 colour = mix(uColor, uAccent, smoothstep(0.2, 1.0, y) * (0.4 + vTier * 0.6));
        float base = smoothstep(0.0, 0.12, y);
        float light = (body * edge + rim) * base * mix(1.0, 0.55, vTier) * (0.6 + vPhase * 0.7) * uIntensity;
        gl_FragColor = vec4(colour * light, 1.0);
      }
    `,
  }));
  const mesh = new InstancedMesh(geometry, material, count);
  // The petals are placed entirely in the shader; the instance matrices stay
  // identity, so nothing needs computing on the CPU at all.
  const identity = new Matrix4();
  for (let i = 0; i < count; i += 1) {
    mesh.setMatrixAt(i, identity);
  }
  mesh.instanceMatrix.needsUpdate = true;
  mesh.frustumCulled = false;
  mesh.renderOrder = 1;
  return {
    mesh,
    material,
    update(elapsed) {
      setU(material, 'uTime', elapsed);
    },
    setOpen(value) {
      // Past 1 it keeps opening, out round the viewer.
      setU(material, 'uOpen', Math.min(1.4, Math.max(0, value)));
    },
    setIntensity(value) {
      setU(material, 'uIntensity', value);
    },
  };
}
