/**
 * Phantoms: geometry that, for a moment, is somebody.
 *
 * `L-DMT-04` records that the presences people report in this experience recur
 * in a small number of forms — small, rapid, attentive figures; serpentine
 * ones; insectoid ones — and lore bible § 12.5 holds the game to *suggestion*
 * of them rather than depiction: "the geometry resolves towards a silhouette and
 * lets it go". This module is that sentence built.
 *
 * Every phantom is one line drawing with two states. At rest it is plain sacred
 * geometry — the edges of an icosahedron turning in the air, or a column of
 * hexagons twisting along an axis — and it reads as more of the pattern the
 * experience is already full of. Resolved, the very same strokes have moved
 * into a figure: a small capped thing with pointed ears and two bright eyes
 * turned at you, or a serpent whose diamond skin is the hexagon lattice it was a
 * second ago. Points travel stroke-for-stroke between the two, staggered so the
 * figure assembles out of the pattern rather than snapping into it, and the
 * scene decides how far each one gets.
 *
 * What the scene feeds it is depth and gaze. Depth is how far in the player has
 * gone; gaze is whether they are looking straight at it. These are phantoms, so
 * a figure is clearest at the edge of vision and goes back to being geometry
 * under a direct look — which is how glimpsed things behave, and which keeps
 * them from ever standing still long enough to become a character.
 *
 * Nothing here is gore, nothing is a face that could be someone the player
 * knows, and none of it claims to be Franchezzo's astral population
 * (`L-FRAN-09` stays unassigned; lore bible § 12.5).
 *
 * One program for points and one for lines, whatever the kind, so the gate's
 * single render of each DMT scene compiles everything a phantom can draw.
 */
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  Group,
  LineSegments,
  Points,
  ShaderMaterial,
} from 'three';
import type { Rng } from '../rng';
import type { ResourceTracker } from '../disposal';
import { setU } from './glsl';

export type PhantomKind = 'elf' | 'serpent' | 'glyph';

export interface Phantom {
  /** Place, orient and scale this. Elves and glyphs are one unit tall; a serpent is one unit long. */
  readonly group: Group;
  readonly kind: PhantomKind;
  /** 0 is geometry, 1 is the figure. */
  setResolve(value: number): void;
  /** 0 is not there at all. */
  setPresence(value: number): void;
  update(elapsed: number): void;
  /** What the scene last asked of it; read by the test API and by the scene's own gaze logic. */
  readonly state: { readonly resolve: number; readonly presence: number };
}

type Vec3 = readonly [number, number, number];

interface Drawing {
  /** Resolved positions (ignored for the serpent, which the shader computes). */
  shape: number[];
  /** Geometric rest positions. */
  scatter: number[];
  /** Serpent spine coordinates: s along the body 0..1 (head first), angle around it. */
  spine: number[];
  /** 0 is the phantom's colour, 1 its accent. Eyes and skin diamonds are accent. */
  tone: number[];
  seed: number[];
  /** Pairs of vertex indices to draw as line segments. */
  pairs: number[];
}

// --- the geometric rest state --------------------------------------------------

/** The thirty edges of an icosahedron of the given radius, centred on `centre`. */
function icosahedronEdges(radius: number, centre: Vec3): [Vec3, Vec3][] {
  const phi = (1 + Math.sqrt(5)) / 2;
  const raw: Vec3[] = [
    [-1, phi, 0], [1, phi, 0], [-1, -phi, 0], [1, -phi, 0],
    [0, -1, phi], [0, 1, phi], [0, -1, -phi], [0, 1, -phi],
    [phi, 0, -1], [phi, 0, 1], [-phi, 0, -1], [-phi, 0, 1],
  ];
  const scale = radius / Math.sqrt(1 + phi * phi);
  const vertices = raw.map(([x, y, z]): Vec3 => [centre[0] + x * scale, centre[1] + y * scale, centre[2] + z * scale]);
  const edges: [Vec3, Vec3][] = [];
  // Adjacent vertices are exactly the pairs at the edge length; there are thirty.
  const edgeLength = 2 * scale;
  for (let a = 0; a < vertices.length; a += 1) {
    for (let b = a + 1; b < vertices.length; b += 1) {
      const va = vertices[a];
      const vb = vertices[b];
      if (!va || !vb) {
        continue;
      }
      const d = Math.hypot(va[0] - vb[0], va[1] - vb[1], va[2] - vb[2]);
      if (Math.abs(d - edgeLength) < 1e-4) {
        edges.push([va, vb]);
      }
    }
  }
  return edges;
}

function lerp3(a: Vec3, b: Vec3, t: number): Vec3 {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

/** Resample a polyline to `count` evenly spaced points (closed loops return to the start). */
function resample(points: readonly Vec3[], count: number, closed: boolean): Vec3[] {
  const path = closed && points.length > 0 ? [...points, points[0] as Vec3] : [...points];
  const lengths: number[] = [0];
  for (let i = 1; i < path.length; i += 1) {
    const a = path[i - 1] as Vec3;
    const b = path[i] as Vec3;
    lengths.push((lengths[i - 1] ?? 0) + Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]));
  }
  const total = lengths[lengths.length - 1] ?? 0;
  const out: Vec3[] = [];
  const steps = closed ? count : Math.max(1, count - 1);
  let segment = 1;
  for (let i = 0; i < count; i += 1) {
    const target = (i / steps) * total;
    while (segment < path.length - 1 && (lengths[segment] ?? 0) < target) {
      segment += 1;
    }
    const start = lengths[segment - 1] ?? 0;
    const end = lengths[segment] ?? start;
    const t = end > start ? (target - start) / (end - start) : 0;
    out.push(lerp3(path[segment - 1] as Vec3, path[segment] as Vec3, t));
  }
  return out;
}

function ellipse(cx: number, cy: number, rx: number, ry: number, z: number, n: number): Vec3[] {
  const out: Vec3[] = [];
  for (let i = 0; i < n; i += 1) {
    const a = (i / n) * Math.PI * 2;
    out.push([cx + Math.cos(a) * rx, cy + Math.sin(a) * ry, z]);
  }
  return out;
}

// --- the figures ---------------------------------------------------------------

interface Stroke {
  points: Vec3[];
  closed: boolean;
  count: number;
  tone: number;
}

/**
 * A small attentive figure, one unit tall, facing +Z. Tall and narrow — about
 * one to six — with a low, swept-back crown of points, two bright almond eyes
 * and nothing else on the face, a long faceted robe, long thin arms, one held
 * out toward you.
 *
 * The first pass was a round head under a floppy cap on a bell with stick
 * limbs, and the blind critic read it at once as a garden gnome: "cute, not
 * uncanny". Proportion did most of that, so proportion is what changed. Still
 * deliberately not a person: no mouth, no hair, nothing that could be anyone.
 */
function elfStrokes(): Stroke[] {
  const head: Vec3[] = ellipse(0, 0.84, 0.062, 0.082, 0, 16);
  // Swept back and low, like ears as much as a crown. Taller spikes made the
  // round-two critic think of a jester, and with a raised arm, of a statue.
  const crown: Vec3[] = [
    [-0.055, 0.88, 0], [-0.15, 0.95, -0.03], [-0.03, 0.92, 0.01], [0, 0.99, 0.0],
    [0.03, 0.92, 0.01], [0.15, 0.95, -0.03], [0.055, 0.88, 0],
  ];
  const eyeL: Vec3[] = [[-0.05, 0.842, 0.03], [-0.03, 0.856, 0.03], [-0.012, 0.842, 0.03], [-0.03, 0.83, 0.03]];
  const eyeR: Vec3[] = eyeL.map(([x, y, z]): Vec3 => [-x, y, z]);
  const robe: Vec3[] = [
    [0, 0.75, 0.02], [0.07, 0.71, 0.03], [0.05, 0.5, 0.04], [0.038, 0.42, 0.04],
    [0.095, 0.1, 0.03], [0.045, 0.055, 0.05], [0, 0.085, 0.06], [-0.045, 0.055, 0.05],
    [-0.095, 0.1, 0.03], [-0.038, 0.42, 0.04], [-0.05, 0.5, 0.04], [-0.07, 0.71, 0.03],
  ];
  // Facets: a spine down the robe and a lozenge across the chest.
  const spine: Vec3[] = [[0, 0.75, 0.04], [0, 0.42, 0.06], [0, 0.085, 0.06]];
  const lozenge: Vec3[] = [[0, 0.7, 0.05], [0.04, 0.58, 0.06], [0, 0.47, 0.06], [-0.04, 0.58, 0.06]];
  const hem: Vec3[] = [[-0.07, 0.24, 0.04], [0, 0.3, 0.06], [0.07, 0.24, 0.04]];
  const armL: Vec3[] = [[-0.07, 0.71, 0.03], [-0.115, 0.52, 0.05], [-0.1, 0.33, 0.07], [-0.12, 0.27, 0.08]];
  // Held out toward you at the height of the chest, long fingers open — an
  // offer, or a beckoning. Raised to the eyes it read as a friendly wave.
  const armR: Vec3[] = [[0.07, 0.71, 0.03], [0.13, 0.57, 0.08], [0.15, 0.5, 0.16], [0.17, 0.47, 0.22]];
  const feet: Vec3[] = [[-0.03, 0.055, 0.05], [-0.04, 0, 0.06], [0, 0.03, 0.06], [0.04, 0, 0.06], [0.03, 0.055, 0.05]];
  return [
    { points: head, closed: true, count: 20, tone: 0.15 },
    { points: crown, closed: false, count: 26, tone: 0.6 },
    { points: eyeL, closed: true, count: 6, tone: 1 },
    { points: eyeR, closed: true, count: 6, tone: 1 },
    { points: robe, closed: true, count: 34, tone: 0.3 },
    { points: spine, closed: false, count: 10, tone: 0.7 },
    { points: lozenge, closed: true, count: 10, tone: 0.75 },
    { points: hem, closed: false, count: 6, tone: 0.6 },
    { points: armL, closed: false, count: 10, tone: 0.25 },
    { points: armR, closed: false, count: 10, tone: 0.25 },
    { points: feet, closed: false, count: 7, tone: 0.25 },
  ];
}

/**
 * Metatron's cube, one unit across, facing +Z: thirteen circles' centres and
 * every line between them. The one phantom that is only geometry at both ends —
 * it resolves from a turning solid into a flat diagram, which is the room's
 * first sign that it is being drawn rather than built.
 */
function glyphStrokes(): Stroke[] {
  const centres: Vec3[] = [[0, 0.5, 0]];
  for (let ring = 1; ring <= 2; ring += 1) {
    for (let i = 0; i < 6; i += 1) {
      const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
      const r = ring * 0.21;
      centres.push([Math.cos(a) * r, 0.5 + Math.sin(a) * r, 0]);
    }
  }
  const strokes: Stroke[] = [];
  for (const [cx, cy] of centres) {
    strokes.push({ points: ellipse(cx, cy, 0.105, 0.105, 0, 16), closed: true, count: 16, tone: 0.2 });
  }
  for (let a = 0; a < centres.length; a += 1) {
    for (let b = a + 1; b < centres.length; b += 1) {
      const ca = centres[a];
      const cb = centres[b];
      if (ca && cb) {
        strokes.push({ points: [ca, cb], closed: false, count: 3, tone: 0.6 });
      }
    }
  }
  return strokes;
}

/** Draw strokes over an icosahedron: the shared machinery for elf and glyph. */
function strokeDrawing(strokes: readonly Stroke[], rng: Rng): Drawing {
  const drawing: Drawing = { shape: [], scatter: [], spine: [], tone: [], seed: [], pairs: [] };
  const edges = icosahedronEdges(0.5, [0, 0.5, 0]);
  const total = strokes.reduce((sum, stroke) => sum + stroke.count, 0);
  let index = 0;
  for (const stroke of strokes) {
    const points = resample(stroke.points, stroke.count, stroke.closed);
    const first = index;
    // Each stroke assembles out of its own stretch of the solid, so the figure
    // comes together piece by piece rather than in one uniform dissolve.
    const strokeSeed = rng.next();
    points.forEach((point, i) => {
      // Consecutive vertices land on the same edge, so the rest state draws
      // the icosahedron's edges with the very segments that later draw the figure.
      const along = ((index + 0.5) / total) * edges.length;
      const edge = edges[Math.min(edges.length - 1, Math.floor(along))];
      const rest = edge ? lerp3(edge[0], edge[1], along - Math.floor(along)) : point;
      drawing.shape.push(...point);
      drawing.scatter.push(...rest);
      drawing.spine.push(0, 0);
      drawing.tone.push(stroke.tone);
      drawing.seed.push(strokeSeed * 0.7 + (i / points.length) * 0.3);
      if (i > 0) {
        drawing.pairs.push(index - 1, index);
      }
      index += 1;
    });
    if (stroke.closed && points.length > 2) {
      drawing.pairs.push(index - 1, first);
    }
  }
  return drawing;
}

/**
 * A serpent, one unit long along X with the head at -X. Rings of vertices down
 * the body; the shader bends them along a travelling wave. At rest each ring is
 * a hexagon on a straight axis, twisting — a column of geometry — and the
 * diagonals between rings are the same lines whether they are reading as a
 * lattice or as scales.
 */
function serpentDrawing(rng: Rng): Drawing {
  const drawing: Drawing = { shape: [], scatter: [], spine: [], tone: [], seed: [], pairs: [] };
  const rings = 44;
  const around = 6;
  // Rings crowd toward the head. With them evenly spaced the whole head was
  // three rings — a blunt polyhedron on a tube — and round two of the blind
  // critic read it as "a worm, a sock, sausage casing". The head is where an
  // animal is recognised, so that is where the vertices go.
  const ringAt = (r: number): number => Math.pow(r / (rings - 1), 1.5);
  let eyeRing = 0;
  for (let r = 0; r < rings; r += 1) {
    if (Math.abs(ringAt(r) - 0.045) < Math.abs(ringAt(eyeRing) - 0.045)) {
      eyeRing = r;
    }
  }
  for (let r = 0; r < rings; r += 1) {
    const s = ringAt(r);
    const ringSeed = rng.next();
    for (let m = 0; m < around; m += 1) {
      const theta = (m / around) * Math.PI * 2;
      const x = s - 0.5;
      const hex = 0.05;
      drawing.scatter.push(x, Math.cos(theta) * hex, Math.sin(theta) * hex);
      drawing.shape.push(x, 0, 0);
      drawing.spine.push(s, theta);
      // Diamonds down the back, a bright band every fourth ring, and two eyes
      // on the widest part of the head, either side of its crown. Tone 1 is
      // reserved for eyes: the shader draws those glints far larger.
      const eye = r === eyeRing && (m === 1 || m === around - 1);
      drawing.tone.push(eye ? 1 : r % 4 === 0 && r > eyeRing + 2 ? 0.95 : (r + m) % 2 === 0 ? 0.6 : 0.12);
      // Head first: it assembles from the head down the body, and lets go the same way.
      drawing.seed.push(s * 0.75 + ringSeed * 0.25);
      const here = r * around + m;
      if (r < rings - 1) {
        // The two diagonals make the diamond lattice.
        drawing.pairs.push(here, (r + 1) * around + ((m + 1) % around));
        drawing.pairs.push(here, (r + 1) * around + ((m + around - 1) % around));
      }
      // Ring outlines on the bands only. Outlining every head ring as well
      // stacked so much additive light at the head that it bloomed into a
      // round glowing ball, and round three read the result as tadpoles —
      // worse, as sperm. The wedge is drawn by the diagonals alone.
      if (r % 4 === 0 && r > eyeRing + 2) {
        drawing.pairs.push(here, r * around + ((m + 1) % around));
      }
    }
  }
  // The tongue: three points, a forked tip, flicking. Spine `s` below zero
  // tells the shader these are tongue, not body; the angle is the fork side.
  const base = drawing.shape.length / 3;
  for (const [s, side] of [[-0.001, 0], [-0.03, 0], [-0.05, 1], [-0.05, -1]] as const) {
    drawing.scatter.push(-0.5, 0, 0);
    drawing.shape.push(-0.5, 0, 0);
    drawing.spine.push(s, side);
    drawing.tone.push(0.9);
    drawing.seed.push(0.02);
  }
  drawing.pairs.push(base, base + 1, base + 1, base + 2, base + 1, base + 3);
  return drawing;
}

// --- the shader ----------------------------------------------------------------

const VERTEX = /* glsl */ `
  uniform float uTime;
  uniform float uResolve;
  uniform float uPresence;
  uniform float uSize;
  uniform float uSerpent;
  attribute vec3 aShape;
  attribute vec2 aSpine;
  attribute float aTone;
  attribute float aSeed;
  varying float vTone;
  varying float vAlpha;

  // The body's centre line: under two full waves, a clear S rather than a
  // ripple, growing down the body from a steady head the way a swimming thing
  // carries its head level and lets its tail do the work.
  vec3 spineAt(float s) {
    float phase = s * 11.0 - uTime * 1.5;
    float sway = 0.2 + 0.8 * smoothstep(0.0, 0.45, s);
    return vec3(s - 0.5, sin(phase) * 0.08 * sway, cos(phase * 0.6 + 1.1) * 0.05 * sway);
  }

  vec3 serpentAt(vec2 spine) {
    float s = spine.x;
    if (s < 0.0) {
      // The tongue, out of the tip of the snout: it flicks out, forks, and is
      // drawn back, a few times a second and then not for a while.
      float flick = smoothstep(0.2, 0.9, sin(uTime * 2.6)) * smoothstep(-0.3, 0.4, sin(uTime * 0.7));
      float len = -s * flick;
      float fork = spine.y * max(0.0, -s - 0.03) * 0.9 * flick;
      return spineAt(0.0) + vec3(-len, 0.0, fork);
    }
    // A pointed snout, a wedge head about three times the neck and flattened
    // top to bottom, a pinched neck, a body that fills out behind it and a tail
    // that runs to a point.
    // The head is a wedge: widening in a straight line from the snout to the
    // jaw hinge, then cut in sharply to the neck. A bell curve here made a
    // round bulb — "a sperm, a bulb on a tube" — not a head.
    float head = (s / 0.075) * (1.0 - smoothstep(0.075, 0.1, s)) * step(s, 0.1);
    float neck = exp(-pow((s - 0.115) / 0.022, 2.0));
    float body = mix(0.55, 1.0, smoothstep(0.1, 0.3, s)) * (1.0 - 0.9 * smoothstep(0.42, 1.0, s));
    float radius = 0.022 * max(body * (1.0 - neck * 0.45), 0.25 + head * 2.6);
    // Flat top to bottom, wide side to side, the way a viper's head is.
    vec3 around = vec3(0.0, cos(spine.y) * (1.0 - head * 0.6), sin(spine.y));
    return spineAt(s) + around * radius;
  }

  void main() {
    // Staggered: each vertex makes its own way between the two states.
    float local = smoothstep(aSeed * 0.55, aSeed * 0.55 + 0.45, uResolve);

    // The rest state is never still. The solid turns; the hexagon column twists.
    vec3 rest = position;
    if (uSerpent > 0.5) {
      float twist = uTime * 0.5 + aSpine.x * 3.0;
      float c = cos(twist);
      float sn = sin(twist);
      rest = vec3(position.x, position.y * c - position.z * sn, position.y * sn + position.z * c);
    } else {
      float turn = uTime * 0.35;
      vec3 p = position - vec3(0.0, 0.5, 0.0);
      float c = cos(turn);
      float sn = sin(turn);
      rest = vec3(p.x * c + p.z * sn, p.y, -p.x * sn + p.z * c) + vec3(0.0, 0.5, 0.0);
    }
    vec3 figure = uSerpent > 0.5 ? serpentAt(aSpine) : aShape;
    vec3 moved = mix(rest, figure, local);

    vec4 viewPosition = modelViewMatrix * vec4(moved, 1.0);
    gl_Position = projectionMatrix * viewPosition;
    float eyes = aTone > 0.99 ? 2.6 : 1.0;
    gl_PointSize = uSize * (300.0 / max(0.0001, -viewPosition.z)) * (0.7 + 0.6 * aTone * local) * mix(1.0, eyes, local);

    vTone = aTone * (0.35 + 0.65 * local);
    // Flicker, so it never quite holds: a glimpse, not a sighting.
    float flicker = 0.78 + 0.22 * sin(uTime * 6.3 + aSeed * 41.0);
    vAlpha = uPresence * flicker * (0.4 + 0.6 * local);
    // A serpent's vertices crowd at the head, and every one of them glinting
    // adds up to a bright bulb there. Only its eyes and its bands glint; the
    // rest of it is line.
    if (uSerpent > 0.5 && aTone < 0.9) {
      vAlpha *= mix(1.0, 0.3, local);
    }
  }
`;

const POINT_FRAGMENT = /* glsl */ `
  precision highp float;
  uniform vec3 uColor;
  uniform vec3 uAccent;
  varying float vTone;
  varying float vAlpha;

  void main() {
    vec2 centred = gl_PointCoord - 0.5;
    float d = length(centred);
    float core = smoothstep(0.5, 0.0, d);
    vec3 colour = mix(uColor, uAccent, vTone);
    gl_FragColor = vec4(colour * core * core, core * vAlpha);
    gl_FragColor.rgb *= vAlpha;
  }
`;

const LINE_FRAGMENT = /* glsl */ `
  precision highp float;
  uniform vec3 uColor;
  uniform vec3 uAccent;
  uniform float uLine;
  varying float vTone;
  varying float vAlpha;

  void main() {
    vec3 colour = mix(uColor, uAccent, vTone * 0.7);
    gl_FragColor = vec4(colour * vAlpha * uLine, vAlpha * uLine);
  }
`;

export interface PhantomOptions {
  kind: PhantomKind;
  color: number;
  accent: number;
  /** World-space glint size. */
  size?: number;
  /** Line brightness relative to the glints. */
  line?: number;
}

export function phantom(tracker: ResourceTracker, rng: Rng, options: PhantomOptions): Phantom {
  const drawing = options.kind === 'serpent'
    ? serpentDrawing(rng)
    : strokeDrawing(options.kind === 'elf' ? elfStrokes() : glyphStrokes(), rng);

  const position = new BufferAttribute(new Float32Array(drawing.scatter), 3);
  const shape = new BufferAttribute(new Float32Array(drawing.shape), 3);
  const spine = new BufferAttribute(new Float32Array(drawing.spine), 2);
  const tone = new BufferAttribute(new Float32Array(drawing.tone), 1);
  const seed = new BufferAttribute(new Float32Array(drawing.seed), 1);

  const build = (): BufferGeometry => {
    const geometry = tracker.track(new BufferGeometry());
    geometry.setAttribute('position', position);
    geometry.setAttribute('aShape', shape);
    geometry.setAttribute('aSpine', spine);
    geometry.setAttribute('aTone', tone);
    geometry.setAttribute('aSeed', seed);
    // The serpent's resolved body lives in the shader, so the rest-state bounds
    // would cull it wrongly at the edge of the frustum; these are tiny, so
    // never cull them.
    return geometry;
  };

  const uniforms = {
    uTime: { value: 0 },
    uResolve: { value: 0 },
    uPresence: { value: 0 },
    uSize: { value: options.size ?? 0.03 },
    uSerpent: { value: options.kind === 'serpent' ? 1 : 0 },
    uColor: { value: new Color(options.color) },
    uAccent: { value: new Color(options.accent) },
    uLine: { value: options.line ?? 0.55 },
  };

  const pointMaterial = tracker.track(new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    uniforms,
    vertexShader: VERTEX,
    fragmentShader: POINT_FRAGMENT,
  }));
  const lineMaterial = tracker.track(new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    uniforms,
    vertexShader: VERTEX,
    fragmentShader: LINE_FRAGMENT,
  }));

  const pointGeometry = build();
  const lineGeometry = build();
  lineGeometry.setIndex(drawing.pairs);

  const points = new Points(pointGeometry, pointMaterial);
  const lines = new LineSegments(lineGeometry, lineMaterial);
  points.frustumCulled = false;
  lines.frustumCulled = false;
  // Drawn after the room's own transparent surfaces, so a phantom passing in
  // front of a glow is not hidden behind it.
  points.renderOrder = 4;
  lines.renderOrder = 4;

  const group = new Group();
  group.add(lines, points);
  group.visible = false;

  const state = { resolve: 0, presence: 0 };

  return {
    group,
    kind: options.kind,
    state,
    setResolve(value) {
      state.resolve = Math.min(1, Math.max(0, value));
      setU(pointMaterial, 'uResolve', state.resolve);
    },
    setPresence(value) {
      state.presence = Math.min(1, Math.max(0, value));
      setU(pointMaterial, 'uPresence', state.presence);
      // Not drawn at all when it is not there, so an absent phantom costs nothing.
      group.visible = state.presence > 0.002;
    },
    update(elapsed) {
      setU(pointMaterial, 'uTime', elapsed);
    },
  };
}

/** Smooth 0..1 ramp between two edges, for depth curves. */
export function ramp(value: number, from: number, to: number): number {
  const t = Math.min(1, Math.max(0, (value - from) / (to - from)));
  return t * t * (3 - 2 * t);
}
