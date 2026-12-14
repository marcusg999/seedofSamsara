/**
 * What is seen with the eyes shut, laid over the view (`scenes/out-of-body.ts`).
 *
 * Three things, each with its own level:
 * - **closed**: the warm dark of the inside of the eyelids, with the room's
 *   light faintly through them;
 * - **pictures**: the images that come at the edge of sleep — a stair going
 *   down, a sea at night, a tree on a hill, a wet street — each forming out of
 *   the dark, drifting, and dissolving before it can be held, which the
 *   protocol asks you to watch without following (`L-OBE-03`). They are
 *   generated illustrations (`src/assets/records/hypnagogia.jpg`, four to an
 *   atlas): drawn from noise alone, they read to a blind critic as mould;
 * - **vibration**: the current the technique turns on. Bands of light sweep
 *   the length of the frame, fast, and the whole field shivers (`L-OBE-04`).
 *
 * A quad held in front of the camera, re-placed every frame, so it fills the
 * view at any aspect. It is drawn last and does not test depth.
 */
import { Mesh, PlaneGeometry, SRGBColorSpace, ShaderMaterial, TextureLoader, Vector3, type PerspectiveCamera, type Texture } from 'three';
import type { ResourceTracker } from '../disposal';
import { NOISE, setU } from './glsl';
import hypnagogiaUrl from '../../assets/records/hypnagogia.jpg';

export interface Eyelids {
  readonly mesh: Mesh;
  set(values: { closed?: number; pictures?: number; vibration?: number }): void;
  update(elapsed: number, camera: PerspectiveCamera): void;
  /** `atlas` is 1 once the pictures have loaded. */
  readonly state: { closed: number; pictures: number; vibration: number; atlas: number };
}

export function eyelids(tracker: ResourceTracker): Eyelids {
  const material = tracker.track(new ShaderMaterial({
    transparent: true,
    depthTest: false,
    depthWrite: false,
    uniforms: {
      uTime: { value: 0 },
      uClosed: { value: 0 },
      uPictures: { value: 0 },
      uVibration: { value: 0 },
      uAspect: { value: 1 },
      uAtlas: { value: null },
      uLoaded: { value: 0 },
      uPictureStart: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform float uTime;
      uniform float uClosed;
      uniform float uPictures;
      uniform float uVibration;
      uniform float uAspect;
      uniform sampler2D uAtlas;
      uniform float uLoaded;
      uniform float uPictureStart;
      varying vec2 vUv;

      ${NOISE}

      void main() {
        vec2 p = (vUv - 0.5) * vec2(uAspect, 1.0);
        float r = length(p);

        // The inside of the eyelids: dark red-brown, a little lighter where the
        // room's light comes through.
        vec3 lid = vec3(0.07, 0.025, 0.03) + vec3(0.05, 0.015, 0.01) * smoothstep(0.9, 0.0, r);
        vec3 colour = lid;
        float alpha = uClosed;

        // The pictures: one at a time, each forming out of the dark through a
        // drifting noise, held a moment, and coming apart the same way, while
        // it slowly falls away from him. Specks of colour hang over them.
        // The clock starts when the pictures do, so the first one is already
        // forming as the beat begins, and they come in a fixed order: the
        // tree, the sea, the stair, the street.
        float cycle = max(0.0, uTime - uPictureStart) / 7.0 + 0.12;
        float slot = mod(floor(cycle), 4.0);
        float which = slot < 0.5 ? 2.0 : slot < 1.5 ? 1.0 : slot < 2.5 ? 0.0 : 3.0;
        float phase = fract(cycle);
        // Held for most of its turn: forming and fading over a third each, a
        // picture was only whole for a moment and most frames held nothing.
        float life = smoothstep(0.0, 0.18, phase) * (1.0 - smoothstep(0.82, 1.0, phase));
        vec2 local = p / (1.15 + phase * 0.35) + vec2(0.5);
        local += vec2(sin(uTime * 0.21 + which), cos(uTime * 0.17 + which * 2.0)) * 0.015;
        vec2 cell = vec2(mod(which, 2.0), 1.0 - floor(which / 2.0)) * 0.5;
        vec3 image = texture2D(uAtlas, cell + clamp(local, 0.01, 0.99) * 0.5).rgb * uLoaded;
        // Kept to a soft oval in the middle of the dark, with ragged edges.
        float frame = smoothstep(0.86, 0.3, length(p * vec2(0.72, 1.0)) + (fbm(vec3(p * 2.5, uTime * 0.09), 3) - 0.5) * 0.35);
        float form = smoothstep(0.0, 0.25, life - fbm(vec3(p * 3.5 + which, uTime * 0.05), 3) * 0.6 + 0.2);
        float specks = smoothstep(0.66, 0.82, fbm(vec3(p * 9.0 + 3.1, uTime * 0.11), 3));
        vec3 speckTint = mix(vec3(0.42, 0.25, 0.85), vec3(0.95, 0.72, 0.32), smoothstep(0.3, 0.7, fbm(vec3(p * 1.7 - 2.0, uTime * 0.05), 3)));
        vec3 pictures = image * 1.7 * frame * form + speckTint * specks * 0.12;
        colour += pictures * uPictures;

        // The vibration: a current rising through him from the chest (low in
        // the frame), drawn as fine filaments of light streaming upward and
        // writhing, with a shiver over the whole field. Concentric rings read
        // as a sonar icon to a blind critic, horizontal bands as scanlines.
        vec2 chest = vec2(0.0, -0.5);
        float d = length(p - chest);
        float bend = fbm(vec3(p * vec2(1.5, 0.8), uTime * 0.35), 2) * 1.6;
        float ridge = 1.0 - abs(fbm(vec3(p.x * 7.0 + bend, p.y * 1.1 - uTime * 2.2, uTime * 0.5), 3) * 2.0 - 1.0);
        float filaments = pow(clamp(ridge, 0.0, 1.0), 9.0);
        float ridge2 = 1.0 - abs(fbm(vec3(p.x * 15.0 - bend * 1.3, p.y * 2.0 - uTime * 3.4, uTime * 0.7 + 4.0), 2) * 2.0 - 1.0);
        float fine = pow(clamp(ridge2, 0.0, 1.0), 14.0);
        // Out of the chest and up: a cone that widens as it rises, with a
        // bright source where it starts. Spread evenly over the frame the
        // filaments read to a blind critic as aurora curtains, from nowhere,
        // and so did a cone wide enough to fill the frame by the top.
        float rise = max(0.0, p.y - chest.y);
        float cone = smoothstep(0.06 + rise * 0.32, 0.0, abs(p.x - chest.x));
        float reach = cone * smoothstep(1.15, 0.05, rise);
        float surge = 0.75 + 0.25 * sin(uTime * 5.3 + p.y * 3.0);
        float shiver = fbm(vec3(p * 40.0, uTime * 9.0), 2);
        vec3 current = vec3(0.62, 0.76, 1.0) * (filaments * 1.7 + fine * 0.9) * reach * surge
          + vec3(0.35, 0.4, 0.6) * shiver * 0.45 * reach;
        float source = exp(-d * d * 14.0);
        current += vec3(0.7, 0.82, 1.0) * source * (0.8 + 0.3 * sin(uTime * 7.0));
        colour += current * uVibration;
        alpha = max(alpha, uVibration * (((filaments * 0.55 + fine * 0.3) * surge + 0.1) * reach + source * 0.5));

        gl_FragColor = vec4(colour, clamp(alpha, 0.0, 1.0));
      }
    `,
  }));
  const state = { closed: 0, pictures: 0, vibration: 0, atlas: 0 };
  new TextureLoader().load(
    hypnagogiaUrl,
    (texture: Texture) => {
      texture.colorSpace = SRGBColorSpace;
      tracker.track(texture);
      setU(material, 'uAtlas', texture);
      setU(material, 'uLoaded', 1);
      state.atlas = 1;
    },
    undefined,
    // Bundled, so this should not fire; without it only the specks remain.
    () => undefined,
  );
  const mesh = new Mesh(tracker.track(new PlaneGeometry(1, 1)), material);
  mesh.renderOrder = 999;
  mesh.frustumCulled = false;
  const forward = new Vector3();
  let pictureStart: number | undefined;
  return {
    mesh,
    state,
    set(values) {
      if (values.closed !== undefined) {
        state.closed = values.closed;
        setU(material, 'uClosed', values.closed);
      }
      if (values.pictures !== undefined) {
        state.pictures = values.pictures;
        setU(material, 'uPictures', values.pictures);
      }
      if (values.vibration !== undefined) {
        state.vibration = values.vibration;
        setU(material, 'uVibration', values.vibration);
      }
    },
    update(elapsed, camera) {
      setU(material, 'uTime', elapsed);
      if (state.pictures <= 0.002) {
        pictureStart = undefined;
      } else if (pictureStart === undefined) {
        pictureStart = elapsed;
        setU(material, 'uPictureStart', elapsed);
      }
      setU(material, 'uAspect', camera.aspect);
      mesh.visible = state.closed > 0.002 || state.pictures > 0.002 || state.vibration > 0.002;
      // Held just past the near plane, sized to overfill the frustum there.
      const distance = Math.max(camera.near * 4, 0.12);
      const height = 2 * distance * Math.tan((camera.fov * Math.PI) / 360) * 1.15;
      camera.getWorldDirection(forward);
      mesh.position.copy(camera.position).addScaledVector(forward, distance);
      mesh.quaternion.copy(camera.quaternion);
      mesh.scale.set(height * camera.aspect, height, 1);
    },
  };
}
