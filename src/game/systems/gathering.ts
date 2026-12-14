/**
 * What the soul carries, coming home to it (`light.rebirth`).
 *
 * Each thing carried is its own light: it waits at the edge of the view, then
 * streaks in along a curve with a trail behind it, lands with a pulse and a
 * ring, and stays as a fleck circling the seed. A blind critic watching the
 * earlier version — orbs that spiralled inward together and shrank away — saw
 * one star that "appears and then vanishes"; nothing was ever seen arriving.
 * So arriving is the event here: one at a time, from somewhere visible, to
 * somewhere visible, and still there afterwards.
 *
 * Paced by the scene's wall clock (`elapsed`), never by accumulated deltas
 * (CLAUDE.md § Gotchas).
 */
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  Group,
  Mesh,
  MeshBasicMaterial,
  Points,
  RingGeometry,
  ShaderMaterial,
  Vector3,
  type Camera,
} from 'three';
import type { ResourceTracker } from '../disposal';
import { volumetricGlow } from './forms';
import { setU } from './glsl';

export interface CarriedLight {
  readonly color: number;
  /** Where it waits, in the scene's space, before it comes in. */
  readonly from: Vector3;
  /** Scene seconds at which it sets off. Mutable: a skipped beat sends it early. */
  leaveAt: number;
  /** Radius of the halo while it travels. */
  readonly size: number;
  /** Where it settles on the seed: a circle of this radius, at this angle. */
  readonly orbitRadius: number;
  readonly orbitAngle: number;
  /** Radians a second round the seed once it has arrived; 0 holds it still. */
  readonly orbitSpeed: number;
}

export interface Gathering {
  readonly group: Group;
  /**
   * Move everything for this frame. `target` is the seed's centre now and
   * `scale` its size, so the flecks stay on it as it moves. Returns how hard
   * the latest arrival is still landing, 0..1.
   */
  update(elapsed: number, camera: Camera, target: Vector3, scale: number): number;
  /** Send everything still waiting, one after another from `now`. */
  hurry(now: number): void;
  readonly state: { waiting: number; travelling: number; arrived: number };
}

const TRAVEL = 2.6;
const TRAIL = 18;
const TRAIL_STEP = 0.045;
const FADE_IN = 1.4;

export function gathering(tracker: ResourceTracker, lights: readonly CarriedLight[]): Gathering {
  const group = new Group();

  const heads = lights.map((light) => {
    const glow = volumetricGlow(tracker, { radius: light.size, color: light.color, intensity: 0, softness: 1.8 });
    group.add(glow.mesh);
    return glow;
  });

  // Trails: one point cloud for all of them, positions written each frame.
  const count = lights.length * TRAIL;
  const positions = new Float32Array(count * 3);
  const colours = new Float32Array(count * 3);
  const alphas = new Float32Array(count);
  const sizes = new Float32Array(count);
  const colour = new Color();
  lights.forEach((light, index) => {
    colour.set(light.color);
    for (let k = 0; k < TRAIL; k += 1) {
      const i = index * TRAIL + k;
      colours.set([colour.r, colour.g, colour.b], i * 3);
      sizes[i] = light.size * 1.6 * (1 - (k / TRAIL) * 0.75);
    }
  });
  const geometry = tracker.track(new BufferGeometry());
  const positionAttribute = new BufferAttribute(positions, 3);
  const alphaAttribute = new BufferAttribute(alphas, 1);
  geometry.setAttribute('position', positionAttribute);
  geometry.setAttribute('aColor', new BufferAttribute(colours, 3));
  geometry.setAttribute('aAlpha', alphaAttribute);
  geometry.setAttribute('aSize', new BufferAttribute(sizes, 1));
  const material = tracker.track(new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    vertexShader: /* glsl */ `
      attribute vec3 aColor;
      attribute float aAlpha;
      attribute float aSize;
      varying vec3 vColor;
      varying float vAlpha;
      void main() {
        vec4 view = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = aSize * 300.0 / max(0.0001, -view.z);
        vColor = aColor;
        vAlpha = aAlpha;
        gl_Position = projectionMatrix * view;
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      varying vec3 vColor;
      varying float vAlpha;
      void main() {
        float r = length(gl_PointCoord - 0.5) * 2.0;
        float density = (pow(max(0.0, 1.0 - r), 2.0) * 0.6 + pow(max(0.0, 1.0 - r), 6.0)) * vAlpha;
        gl_FragColor = vec4(vColor * density * 1.6, density);
      }
    `,
  }));
  const trails = new Points(geometry, material);
  trails.frustumCulled = false;
  trails.renderOrder = 4;
  group.add(trails);

  // The ring each arrival sends out from the seed.
  const ringMaterial = tracker.track(new MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0,
    blending: AdditiveBlending,
    depthWrite: false,
    side: DoubleSide,
  }));
  const ring = new Mesh(tracker.track(new RingGeometry(0.975, 1, 64)), ringMaterial);
  ring.renderOrder = 4;
  group.add(ring);

  const scratch = new Vector3();
  const control = new Vector3();
  const destination = new Vector3();
  const side = new Vector3();

  /** Where light `index` settles, for a seed at `target` of size `scale`. */
  const restAt = (index: number, elapsed: number, target: Vector3, scale: number, out: Vector3): Vector3 => {
    const light = lights[index];
    if (light === undefined) {
      return out.copy(target);
    }
    const angle = light.orbitAngle + elapsed * light.orbitSpeed;
    const r = light.orbitRadius * scale;
    return out.set(
      target.x + Math.cos(angle) * r,
      target.y + Math.sin(angle) * r * 0.8,
      target.z + Math.sin(angle) * r * 0.5 + 0.25 * scale,
    );
  };

  /** A point on light `index`'s way in, `s` from 0 (waiting) to 1 (arrived). */
  const along = (index: number, s: number, elapsed: number, target: Vector3, scale: number, out: Vector3): Vector3 => {
    const light = lights[index];
    if (light === undefined) {
      return out.copy(target);
    }
    restAt(index, elapsed, target, scale, destination);
    // A curve that swings round the seed rather than a straight dart at it:
    // the control point sits off to one side of the line, alternately.
    side.subVectors(destination, light.from).cross(scratch.set(0, 0, 1)).normalize();
    const swing = light.from.distanceTo(destination) * 0.35 * (index % 2 === 0 ? 1 : -1);
    control.lerpVectors(light.from, destination, 0.5).addScaledVector(side, swing);
    const u = 1 - s;
    return out
      .copy(light.from).multiplyScalar(u * u)
      .addScaledVector(control, 2 * u * s)
      .addScaledVector(destination, s * s);
  };

  /** Progress along the way in at time `t`: slow to leave, fast to land. */
  const progress = (light: CarriedLight, t: number): number => {
    const x = Math.min(1, Math.max(0, (t - light.leaveAt) / TRAVEL));
    return x * x * (2.2 - 1.2 * x);
  };

  const state = { waiting: lights.length, travelling: 0, arrived: 0 };
  let ringColour = 0xffffff;

  return {
    group,
    state,
    hurry(now) {
      let next = now;
      for (const light of lights) {
        if (light.leaveAt > next) {
          light.leaveAt = next;
          next += 0.6;
        } else if (light.leaveAt > now) {
          next = light.leaveAt + 0.6;
        }
      }
    },
    update(elapsed, camera, target, scale) {
      let pulse = 0;
      let latest = -Infinity;
      state.waiting = 0;
      state.travelling = 0;
      state.arrived = 0;
      const appear = Math.min(1, elapsed / FADE_IN);
      lights.forEach((light, index) => {
        const head = heads[index];
        if (head === undefined) {
          return;
        }
        const s = progress(light, elapsed);
        const arriveAt = light.leaveAt + TRAVEL;
        if (s <= 0) {
          state.waiting += 1;
          // Waiting where it can be seen, breathing a little.
          head.mesh.position.copy(light.from).add(scratch.set(
            Math.sin(elapsed * 0.7 + index * 1.9) * 0.08,
            Math.cos(elapsed * 0.9 + index * 2.3) * 0.1,
            0,
          ));
          head.mesh.scale.setScalar(1);
          setU(head.material, 'uIntensity', 1.25 * appear * (0.85 + 0.15 * Math.sin(elapsed * 1.3 + index)));
        } else if (s < 1) {
          state.travelling += 1;
          along(index, s, elapsed, target, scale, head.mesh.position);
          head.mesh.scale.setScalar(1 - s * 0.35);
          setU(head.material, 'uIntensity', 1.5);
        } else {
          state.arrived += 1;
          restAt(index, elapsed, target, scale, head.mesh.position);
          // Settles small: a fleck the seed carries now, not a light of its own.
          const settled = Math.min(1, (elapsed - arriveAt) / 0.6);
          head.mesh.scale.setScalar(0.65 - settled * 0.25);
          setU(head.material, 'uIntensity', 1.4 - settled * 0.5);
          if (arriveAt > latest) {
            latest = arriveAt;
            ringColour = light.color;
          }
        }
        head.update(elapsed, camera);

        // The trail: the same curve, a little further back in time per point.
        for (let k = 0; k < TRAIL; k += 1) {
          const i = index * TRAIL + k;
          const back = progress(light, elapsed - k * TRAIL_STEP);
          const live = s > 0 && s < 1 ? 1 : s >= 1 ? Math.max(0, 1 - (elapsed - arriveAt) / 0.5) : 0;
          along(index, back, elapsed, target, scale, scratch);
          positions[i * 3] = scratch.x;
          positions[i * 3 + 1] = scratch.y;
          positions[i * 3 + 2] = scratch.z;
          alphas[i] = back > 0 ? live * Math.pow(1 - k / TRAIL, 1.4) * 0.9 : 0;
        }
      });
      positionAttribute.needsUpdate = true;
      alphaAttribute.needsUpdate = true;

      if (latest > -Infinity) {
        const since = elapsed - latest;
        pulse = Math.exp(-since * 2.2);
        ringMaterial.color.set(ringColour);
        // Thin, quick and gone: held thick and slow, it read as a door.
        ringMaterial.opacity = 0.55 * Math.exp(-since * 3);
        ring.scale.setScalar(scale * (0.5 + since * 3.2));
      } else {
        ringMaterial.opacity = 0;
      }
      ring.position.copy(target);
      ring.lookAt(camera.position);
      return pulse;
    },
  };
}
