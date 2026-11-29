/**
 * A person, posed, drawn in light.
 *
 * The game's other figures of light (`presence.ts`) are deliberately generic —
 * a column that resolves out of glow — which is right for the loved ones and
 * wrong for the life review. The review is two particular people in one
 * particular evening, and four rounds of blind criticism found the same thing
 * each time: two "pawns", "mannequins", "perfume bottles" with no posture, so
 * nothing on screen said waiting, or turning away, and the captions carried it
 * all. Posture is most of what a body says at a distance, so these are built
 * from a pose: capsules between joints, merged into one mesh, and lit as light
 * rather than as flesh — a bright rim where the body turns away from the eye, a
 * faint fill, and a pool of light where the one lamp near it falls.
 *
 * Poses face +Z with the figure's origin on the floor beneath it.
 */
import {
  AdditiveBlending,
  CapsuleGeometry,
  Color,
  Group,
  Mesh,
  Quaternion,
  ShaderMaterial,
  SphereGeometry,
  Vector3,
  type BufferGeometry,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { ResourceTracker } from '../disposal';
import { setU } from './glsl';

type Joint = readonly [number, number, number];
interface Bone {
  readonly from: Joint;
  readonly to: Joint;
  readonly radius: number;
}
export interface Pose {
  readonly bones: readonly Bone[];
  readonly head: { readonly at: Joint; readonly radius: number };
}

const mirror = (j: Joint): Joint => [-j[0], j[1], j[2]];
const limb = (from: Joint, to: Joint, radius: number, both = true): Bone[] =>
  both ? [{ from, to, radius }, { from: mirror(from), to: mirror(to), radius }] : [{ from, to, radius }];

/**
 * Sitting on the floor with her knees drawn up, the phone held up in both
 * hands close to her face, which it lights. Waiting up, watching it.
 */
export const WAITING: Pose = {
  bones: [
    { from: [0, 0.16, -0.02], to: [0, 0.6, -0.05], radius: 0.12 },
    { from: [0, 0.6, -0.05], to: [0, 0.71, 0.0], radius: 0.05 },
    ...limb([-0.09, 0.15, 0], [-0.11, 0.5, 0.3], 0.068),
    ...limb([-0.11, 0.5, 0.3], [-0.1, 0.06, 0.44], 0.05),
    ...limb([-0.16, 0.63, -0.03], [-0.19, 0.5, 0.17], 0.046),
    ...limb([-0.19, 0.5, 0.17], [-0.05, 0.74, 0.25], 0.04),
  ],
  head: { at: [0, 0.84, 0.06], radius: 0.1 },
};

/**
 * Sitting at a desk, turned in on himself: leaning forward, one elbow on the
 * desk and his forehead in that hand, the other hand flat on the desk beside a
 * phone that is face down.
 */
export const TURNED_AWAY: Pose = {
  bones: [
    { from: [0, 0.5, -0.02], to: [0, 0.93, 0.08], radius: 0.13 },
    { from: [0, 0.93, 0.08], to: [0, 1.02, 0.15], radius: 0.055 },
    ...limb([-0.1, 0.5, 0], [-0.11, 0.52, 0.42], 0.075),
    ...limb([-0.11, 0.52, 0.42], [-0.11, 0.05, 0.46], 0.055),
    ...limb([-0.18, 0.97, 0.05], [-0.25, 0.76, 0.27], 0.05, false),
    ...limb([-0.25, 0.76, 0.27], [-0.13, 0.76, 0.48], 0.044, false),
    ...limb([0.18, 0.97, 0.05], [0.23, 0.79, 0.33], 0.05, false),
    ...limb([0.23, 0.79, 0.33], [0.06, 1.06, 0.3], 0.044, false),
  ],
  head: { at: [0, 1.11, 0.21], radius: 0.105 },
};

export interface PosedFigure {
  readonly group: Group;
  update(elapsed: number): void;
  setPresence(value: number): void;
  /** Where the nearest lamp is, in world space, and how strong. */
  setLamp(at: Vector3, strength: number): void;
}

export function posedFigure(
  tracker: ResourceTracker,
  options: { pose: Pose; color: number; rim: number },
): PosedFigure {
  const pieces: BufferGeometry[] = [];
  const up = new Vector3(0, 1, 0);
  const a = new Vector3();
  const b = new Vector3();
  const direction = new Vector3();
  const quaternion = new Quaternion();
  for (const bone of options.pose.bones) {
    a.set(...bone.from);
    b.set(...bone.to);
    direction.subVectors(b, a);
    const length = Math.max(0.001, direction.length());
    // CapsuleGeometry's length is the straight part between the two caps.
    const capsule = new CapsuleGeometry(bone.radius, Math.max(0.001, length - bone.radius * 0.6), 4, 10);
    quaternion.setFromUnitVectors(up, direction.normalize());
    capsule.applyQuaternion(quaternion);
    capsule.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
    pieces.push(capsule.toNonIndexed());
    capsule.dispose();
  }
  const head = new SphereGeometry(options.pose.head.radius, 16, 12);
  head.translate(...options.pose.head.at);
  pieces.push(head.toNonIndexed());
  head.dispose();
  for (const piece of pieces) {
    // Only what the shader reads, so every piece has identical attributes.
    piece.deleteAttribute('uv');
  }
  // Every piece was built the same way with the same attributes, so the merge
  // succeeds (three types its result as non-null).
  const merged = mergeGeometries(pieces, false);
  for (const piece of pieces) {
    piece.dispose();
  }
  const geometry = tracker.track(merged);

  const material = tracker.track(new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uPresence: { value: 1 },
      uColor: { value: new Color(options.color) },
      uRim: { value: new Color(options.rim) },
      uLamp: { value: new Vector3(0, -100, 0) },
      uLampStrength: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vNormal;
      varying vec3 vWorld;
      void main() {
        vec4 world = modelMatrix * vec4(position, 1.0);
        vWorld = world.xyz;
        vNormal = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * world;
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform float uTime;
      uniform float uPresence;
      uniform vec3 uColor;
      uniform vec3 uRim;
      uniform vec3 uLamp;
      uniform float uLampStrength;
      varying vec3 vNormal;
      varying vec3 vWorld;
      void main() {
        vec3 toEye = normalize(cameraPosition - vWorld);
        float facing = abs(dot(normalize(vNormal), toEye));
        // The silhouette carries the pose: brightest where the body turns away.
        float rim = pow(1.0 - facing, 2.4);
        // Lit by the one lamp near it, on the side that faces the lamp.
        vec3 toLamp = uLamp - vWorld;
        float near = exp(-length(toLamp) * 3.2);
        float lit = max(0.0, dot(normalize(vNormal), normalize(toLamp))) * near * uLampStrength;
        float breath = 0.94 + 0.06 * sin(uTime * 0.9);
        vec3 colour = uColor * (0.1 + lit * 2.2) + uRim * rim * 0.95;
        gl_FragColor = vec4(colour * uPresence * breath, 1.0);
      }
    `,
  }));
  const mesh = new Mesh(geometry, material);
  mesh.renderOrder = 2;
  const group = new Group();
  group.add(mesh);
  return {
    group,
    update(elapsed) {
      setU(material, 'uTime', elapsed);
    },
    setPresence(value) {
      setU(material, 'uPresence', value);
    },
    setLamp(at, strength) {
      setU(material, 'uLamp', at);
      setU(material, 'uLampStrength', strength);
    },
  };
}
