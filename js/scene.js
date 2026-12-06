// js/scene.js — the 3D card tunnel (CONTRACT "js/scene.js", SPEC-v3 §2–§5).
//
// World layout (y up, units ≈ metres):
// - The room is a bowl around the y axis: a lit floor disc of radius FLOOR_R
//   at y = 0, ringed by rows of cards that start tilted back at the floor's
//   edge and lean in over it near the top. The bowl has no roof.
// - The tunnel is a curved half-pipe that feeds the bowl from +z. Its outer
//   wall and ceiling are tiled; the floor and the inner side of the bend are
//   open to the black void, so the vanishing point drifts to the right as
//   the camera flies along it.
// - The camera follows keyframed channels (monotone cubic per channel):
//   tunnel flight → burst into the room → overhead → over the shoulder.
import * as THREE from "three";

const { clamp, damp, lerp, smoothstep, degToRad } = THREE.MathUtils;

const VOID = 0x050505;

// Cards: landscape 16:10 faces with thin gaps. A card group is never scaled
// non-uniformly, so a pulled card keeps the poster's aspect.
const FACE_W = 3.2;
const FACE_H = 2.0;
const GAP = 0.12;

// Room (bowl).
const FLOOR_R = 11;
// Row tilts from vertical: positive leans back (faces up), negative leans in.
const BOWL_TILTS = [55, 35, 15, -3, -20, -34].map(degToRad);

// Tunnel (curved half-pipe).
const TUBE_R = 6.5;
const TUBE_Y = 3.2;
const BEND_R = 110;
const TUNNEL_LEN = 70;
const MOUTH_Z = 14.4;
const ARC_LOW = degToRad(218); // lowest tiled angle on the outer wall
const ARC_ROWS = 6;

// Chapter 03 starts here (flight.js: chapters split at 0.55 / 0.75).
const FLOOR = 0.75;

// Figure walk across the floor during chapter 02: from the right of the
// floor diagonally toward the far wall, then a short turn to face it.
const FIG_START = new THREE.Vector3(5.0, 0, -0.5);
const FIG_REST = new THREE.Vector3(0.5, 0, -5.0);
const WALK_FROM = 0.565;
const WALK_TO = 0.745;
const STRIDE = 1.3; // metres per gait cycle (two steps)

// Room fog is light: wall cards at the resting distance keep their colours.
const FOG_TUNNEL = 0.018;
const FOG_ROOM = 0.006;
const SPOT_INTENSITY = 1000;

// Project-to-slot assignment (deterministic): neighbours never share a project.
const ASSIGN_SEED = 0x5eed7;
const NEIGHBOUR_DIST = 4.0; // centre distance of edge/diagonal neighbours (max ≈ 3.9)
const ECHO_DIST = 9.5; // repeats closer than this are discouraged, more so when nearer

// Camera in the tunnel: offset from the centreline and a yaw bias toward the
// outer wall (puts the vanishing point right of centre, as in the reference).
const CAM_S0 = 2;
const CAM_S1 = TUNNEL_LEN - 3;
const CAM_SIDE = -0.9;
const CAM_Y = 2.6;
const CAM_PITCH = -0.03;
const CAM_BIAS = 0.4;
const TUNNEL_P = 0.5;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Walk progress at scroll progress p: t (time 0..1) and eased distance fraction. */
function walkAt(p) {
  const t = clamp((p - WALK_FROM) / (WALK_TO - WALK_FROM), 0, 1);
  return { t, fraction: 0.5 - 0.5 * Math.cos(Math.PI * t) };
}

/** Where the figure stands at progress p (on the floor, y = 0). */
function figureAt(p, out = new THREE.Vector3()) {
  return out.lerpVectors(FIG_START, FIG_REST, walkAt(p).fraction);
}

/**
 * Camera key [p, x, y, z, yaw, pitch, fovScale] looking at `target` from
 * `distance` away, heading `yaw` (0 looks down -z, + turns left), `down`
 * radians below the horizon.
 */
function lookKey(p, target, yaw, down, distance, fovScale = 1) {
  const back = distance * Math.cos(down);
  return [p, target.x + Math.sin(yaw) * back, target.y + distance * Math.sin(down),
    target.z + Math.cos(yaw) * back, yaw, -down, fovScale];
}

/**
 * A point near the figure at progress p, shifted on the floor plane by
 * `up` metres toward the top of a frame with heading `yaw` and `left` metres
 * toward its left edge, raised to height y. Aiming the overhead past the
 * figure toward the rim puts the figure near the centre with the rim of
 * cards wrapping the top and left of the frame.
 */
function figureTarget(p, yaw, up, left, y) {
  const at = figureAt(p);
  return at.set(at.x - Math.sin(yaw) * up - Math.cos(yaw) * left, y,
    at.z - Math.cos(yaw) * up + Math.sin(yaw) * left);
}

// Room keys: [p, x, y, z, yaw, pitch, fovScale]. Chapter 02: burst out of the
// tunnel, rise and pitch down to an overhead of the figure crossing the lit
// floor with the bowl's rim of cards around the top and left (fov widened a
// little), then swing down behind the figure's left shoulder as it reaches
// the wall. At rest the figure sits right of centre and the pulled card
// floats above-left of it.
const ROOM_KEYS_WIDE = [
  [0.55, -2.2, 3.0, 13.0, -0.18, -0.1, 1],
  [0.6, 0.0, 8.0, 1.6, -1.0, -0.86, 1.12],
  lookKey(0.635, figureTarget(0.635, -1.3, 1.8, 1.8, 0.9), -1.3, 1.08, 9.2, 1.16),
  lookKey(0.667, figureTarget(0.667, -1.12, 1.7, 1.8, 0.9), -1.12, 1.1, 9.0, 1.16),
  lookKey(0.717, figureTarget(0.717, -0.33, 0, 0, 1.25), -0.33, 0.5, 6.2, 1.03),
  [FLOOR, -0.75, 2.2, 0.2, 0.1, -0.015, 1],
  [1, -0.75, 2.2, 0.2, 0.1, -0.015, 1],
];
// Portrait (narrow horizontal FOV): the overhead looks further down the
// frame's long axis, and at rest the camera stands further back, nearly
// straight behind the figure.
const ROOM_KEYS_TALL = [
  [0.55, -0.3, 3.2, 14.5, 0.0, -0.12, 1],
  [0.6, 0.8, 9.4, 2.6, -1.0, -0.86, 1.13],
  lookKey(0.635, figureTarget(0.635, -1.4, 3.3, 1.3, 0.9), -1.4, 1.18, 12.8, 1.19),
  lookKey(0.667, figureTarget(0.667, -1.25, 3.2, 1.3, 0.9), -1.25, 1.2, 12.6, 1.19),
  lookKey(0.717, figureTarget(0.717, -0.2, 0, 0, 1.2), -0.2, 0.5, 7.4, 1.03),
  [FLOOR, 0.1, 2.4, 2.8, 0.0, -0.03, 1],
  [1, 0.1, 2.4, 2.8, 0.0, -0.03, 1],
];

/** Small deterministic PRNG (mulberry32). */
function seededRandom(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Give each wall slot a project so that no two neighbouring cards (edge or
 * diagonal, across rows and across the tunnel/bowl seam) share one, and
 * nearby repeats are spread out with seeded jitter, so the wall shows no
 * stripes or diagonals. Slots are visited in build order; each takes the
 * project with the lowest penalty from the slots already placed around it.
 */
function assignProjects(positions, count) {
  const random = seededRandom(ASSIGN_SEED);
  const result = new Int32Array(positions.length);
  const used = new Float64Array(count);
  const penalty = new Float64Array(count);
  positions.forEach((position, i) => {
    penalty.fill(0);
    for (let j = 0; j < i; j++) {
      const distance = position.distanceTo(positions[j]);
      if (distance < NEIGHBOUR_DIST) penalty[result[j]] += 100;
      else if (distance < ECHO_DIST) penalty[result[j]] += 2.5 * Math.exp(-(distance - NEIGHBOUR_DIST) / 1.8);
    }
    let best = 0;
    let bestScore = Infinity;
    for (let k = 0; k < count; k++) {
      // Keep the projects evenly used; jitter breaks any regular pattern.
      const score = penalty[k] + 0.6 * (used[k] - i / count) + random() * 0.9;
      if (score < bestScore) {
        best = k;
        bestScore = score;
      }
    }
    result[i] = best;
    used[best]++;
  });
  return result;
}

/** Steffen's monotone cubic through (ts, vs): C1, never overshoots a key. */
function monotoneChannel(ts, vs) {
  const n = ts.length;
  const m = new Float64Array(n);
  const slope = (i) => (vs[i + 1] - vs[i]) / (ts[i + 1] - ts[i]);
  for (let i = 1; i < n - 1; i++) {
    const h0 = ts[i] - ts[i - 1];
    const h1 = ts[i + 1] - ts[i];
    const d0 = slope(i - 1);
    const d1 = slope(i);
    const pm = (d0 * h1 + d1 * h0) / (h0 + h1);
    m[i] = (Math.sign(d0) + Math.sign(d1)) * Math.min(Math.abs(d0), Math.abs(d1), 0.5 * Math.abs(pm));
  }
  m[0] = slope(0);
  m[n - 1] = slope(n - 2);
  return (t) => {
    if (t <= ts[0]) return vs[0];
    if (t >= ts[n - 1]) return vs[n - 1];
    let i = 0;
    while (t > ts[i + 1]) i++;
    const h = ts[i + 1] - ts[i];
    const u = (t - ts[i]) / h;
    const u2 = u * u;
    const u3 = u2 * u;
    return (2 * u3 - 3 * u2 + 1) * vs[i] + (u3 - 2 * u2 + u) * h * m[i] +
      (-2 * u3 + 3 * u2) * vs[i + 1] + (u3 - u2) * h * m[i + 1];
  };
}

/** Tunnel centreline frame at arc length s (0 = far end, TUNNEL_LEN = mouth). */
function tunnelFrame(s, outCentre, outForward, outRight) {
  const theta = (TUNNEL_LEN - s) / BEND_R;
  const c = Math.cos(theta);
  const n = Math.sin(theta);
  outCentre.set(BEND_R * (1 - c), TUBE_Y, MOUTH_Z + BEND_R * n);
  outForward.set(-n, 0, -c);
  outRight.set(c, 0, -n);
}

function buildCameraPath(roomKeys) {
  const keys = [];
  const c = new THREE.Vector3();
  const f = new THREE.Vector3();
  const r = new THREE.Vector3();
  const steps = 20;
  for (let i = 0; i <= steps; i++) {
    const p = (i / steps) * TUNNEL_P;
    const s = lerp(CAM_S0, CAM_S1, p / TUNNEL_P);
    tunnelFrame(s, c, f, r);
    const yaw = (TUNNEL_LEN - s) / BEND_R + CAM_BIAS * (1 - smoothstep(p, 0.22, TUNNEL_P));
    keys.push([p, c.x + r.x * CAM_SIDE, CAM_Y, c.z + r.z * CAM_SIDE, yaw, CAM_PITCH, 1]);
  }
  keys.push(...roomKeys);
  const ts = keys.map((k) => k[0]);
  const channel = (j) => monotoneChannel(ts, keys.map((k) => k[j]));
  return { x: channel(1), y: channel(2), z: channel(3), yaw: channel(4), pitch: channel(5), fov: channel(6) };
}

function canvasTexture(width, height, draw) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  draw(canvas.getContext("2d"));
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** Landscape title card for a project without a poster (or a failed load). */
function titleTexture(film) {
  const W = 800;
  const H = 500;
  return canvasTexture(W, H, (ctx) => {
    const accent = new THREE.Color(film.accent || "#d9a441");
    const middle = new THREE.Color("#111014").lerp(accent, 0.35).getStyle();
    const gradient = ctx.createLinearGradient(0, 0, W, H);
    gradient.addColorStop(0, "#100e12");
    gradient.addColorStop(0.5, middle);
    gradient.addColorStop(1, "#100e12");
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, W, H);

    const maxWidth = W * 0.8;
    const words = String(film.title ?? "").split(/\s+/).filter(Boolean);
    if (!words.length) words.push("Untitled");
    let lines = [];
    let fontSize = 84;
    for (; fontSize >= 28; fontSize -= 4) {
      ctx.font = `700 ${fontSize}px "Bodoni Moda", serif`;
      lines = [];
      let line = words[0];
      for (const word of words.slice(1)) {
        const next = `${line} ${word}`;
        if (ctx.measureText(next).width > maxWidth) {
          lines.push(line);
          line = word;
        } else {
          line = next;
        }
      }
      lines.push(line);
      if (lines.length * fontSize * 1.16 <= H * 0.72 &&
          lines.every((text) => ctx.measureText(text).width <= maxWidth)) break;
    }
    const lineHeight = fontSize * 1.16;
    ctx.fillStyle = "#f5f2ea";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    lines.forEach((text, index) => {
      ctx.fillText(text, W / 2, H / 2 + (index - (lines.length - 1) / 2) * lineHeight, maxWidth);
    });
  });
}

function makeFloor() {
  const texture = canvasTexture(512, 512, (ctx) => {
    const gradient = ctx.createRadialGradient(256, 256, 0, 256, 256, 256);
    // Lit to the rim (dimmer toward it), so the floor meets the bottom row of
    // cards instead of a black ring. The disc edge (1.0) sits under that row.
    gradient.addColorStop(0, "#efe5cf");
    gradient.addColorStop(0.5, "#d2c3a3");
    gradient.addColorStop(0.8, "#8c7f66");
    gradient.addColorStop(0.95, "#4f473a");
    gradient.addColorStop(1, "#2a251e");
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 512, 512);
  });
  const material = new THREE.MeshStandardMaterial({ map: texture, roughness: 1, metalness: 0 });
  const mesh = new THREE.Mesh(new THREE.CircleGeometry(FLOOR_R + 0.4, 96), material);
  mesh.rotation.x = -Math.PI / 2;
  mesh.receiveShadow = true;
  return mesh;
}

// ---------------------------------------------------------------------------
// Figure: a person in a dark coat, from primitives, with a walk cycle.
// Local forward is +z. Hips and shoulders are pivots for the stride.
// ---------------------------------------------------------------------------

function makeFigure() {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  // One shared, vertex-coloured Lambert material: the coat/trousers/hair/skin
  // are all very rough, so PBR specular was invisible and cost a heavier
  // shader. Colours are baked per vertex, which lets each rigid piece of the
  // figure (everything that moves together) collapse into a single mesh.
  const material = new THREE.MeshLambertMaterial({ vertexColors: true });
  const COAT = new THREE.Color(0x1c1c1f);
  const TROUSERS = new THREE.Color(0x111114);
  const SHOES = new THREE.Color(0x0a0a0a);
  const HAIR = new THREE.Color(0x221d1a);
  const SKIN = new THREE.Color(0x6e5647);
  const meshes = [];
  const matrix = new THREE.Matrix4();
  const normalMatrix = new THREE.Matrix3();
  const euler = new THREE.Euler();
  const scaleVec = new THREE.Vector3();
  const vec = new THREE.Vector3();
  const quat = new THREE.Quaternion();

  /** A primitive baked into a rigid piece: geometry, colour, offset, scale. */
  function prim(geometry, color, x, y, z, sx = 1, sy = 1, sz = 1, rx = 0) {
    return { geometry, color, x, y, z, sx, sy, sz, rx };
  }

  /** Merge primitives into one indexed, vertex-coloured BufferGeometry. */
  function bake(prims) {
    let vertexCount = 0;
    let indexCount = 0;
    for (const { geometry } of prims) {
      vertexCount += geometry.attributes.position.count;
      indexCount += geometry.index.count;
    }
    const position = new Float32Array(vertexCount * 3);
    const normal = new Float32Array(vertexCount * 3);
    const color = new Float32Array(vertexCount * 3);
    const index = vertexCount > 65535 ? new Uint32Array(indexCount) : new Uint16Array(indexCount);
    let v = 0;
    let i = 0;
    for (const p of prims) {
      matrix.compose(
        vec.set(p.x, p.y, p.z),
        quat.setFromEuler(euler.set(p.rx, 0, 0)),
        scaleVec.set(p.sx, p.sy, p.sz),
      );
      normalMatrix.getNormalMatrix(matrix);
      const pos = p.geometry.attributes.position;
      const nor = p.geometry.attributes.normal;
      for (let k = 0; k < pos.count; k++, v++) {
        vec.fromBufferAttribute(pos, k).applyMatrix4(matrix);
        position.set([vec.x, vec.y, vec.z], v * 3);
        vec.fromBufferAttribute(nor, k).applyMatrix3(normalMatrix).normalize();
        normal.set([vec.x, vec.y, vec.z], v * 3);
        color.set([p.color.r, p.color.g, p.color.b], v * 3);
      }
      const base = v - pos.count;
      for (let k = 0; k < p.geometry.index.count; k++) index[i++] = base + p.geometry.index.getX(k);
    }
    const merged = new THREE.BufferGeometry();
    merged.setAttribute("position", new THREE.BufferAttribute(position, 3));
    merged.setAttribute("normal", new THREE.BufferAttribute(normal, 3));
    merged.setAttribute("color", new THREE.BufferAttribute(color, 3));
    merged.setIndex(new THREE.BufferAttribute(index, 1));
    merged.computeBoundingSphere();
    merged.computeBoundingBox();
    return merged;
  }

  function piece(parent, geometry, x = 0, y = 0, z = 0) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    parent.add(mesh);
    meshes.push(mesh);
    return mesh;
  }

  function pivot(parent, x, y, z) {
    const group = new THREE.Group();
    group.position.set(x, y, z);
    parent.add(group);
    return group;
  }

  // Base primitives. Shared between the left and right limbs.
  const cylinder = (top, bottom, height, radial) => new THREE.CylinderGeometry(top, bottom, height, radial);
  const capsule = (radius, length, caps, radial) => new THREE.CapsuleGeometry(radius, length, caps, radial);
  const sphere = (radius, w, h) => new THREE.SphereGeometry(radius, w, h);

  // Coat skirt + collar are static relative to the body: one mesh. The chest
  // stays separate because it breathes (scale.y).
  const skirt = cylinder(0.215, 0.285, 0.74, 14);
  const collar = cylinder(0.075, 0.095, 0.12, 10);
  piece(body, bake([
    prim(skirt, COAT, 0, 1.02, 0, 1, 1, 0.68),
    prim(collar, COAT, 0, 1.53, -0.005),
  ]));
  const chestGeometry = capsule(0.19, 0.2, 4, 12);
  const chest = piece(body, bake([prim(chestGeometry, COAT, 0, 0, 0, 1.16, 1, 0.66)]), 0, 1.3, 0);

  // Head: skin and hair as one mesh.
  const headPivot = pivot(body, 0, 1.57, 0);
  headPivot.rotation.order = "YXZ";
  piece(headPivot, bake([
    prim(sphere(0.108, 16, 10), SKIN, 0, 0.11, 0.012, 0.92, 1.08, 1),
    prim(sphere(0.117, 16, 10), HAIR, 0, 0.132, -0.018, 0.96, 1, 1.02),
  ]));

  // Limb pieces are identical left/right, so their geometry is built once.
  const thighGeometry = bake([prim(cylinder(0.086, 0.07, 0.46, 10), TROUSERS, 0, -0.23, 0)]);
  const shinGeometry = bake([
    prim(cylinder(0.068, 0.055, 0.42, 10), TROUSERS, 0, -0.21, 0),
    // Rounded shoe (a flattened capsule laid along +z) instead of a hard box.
    // Scale applies before the rotation, so z here is the shoe's height.
    prim(capsule(0.05, 0.14, 2, 8), SHOES, 0, -0.439, 0.055, 1.1, 1, 0.72, Math.PI / 2),
  ]);
  const upperArmGeometry = bake([prim(capsule(0.062, 0.24, 4, 10), COAT, 0, -0.17, 0)]);
  const foreArmGeometry = bake([
    prim(capsule(0.054, 0.21, 4, 10), COAT, 0, -0.14, 0),
    prim(sphere(0.048, 8, 6), SKIN, 0, -0.31, 0.01),
  ]);

  const limbs = [];
  for (const side of [-1, 1]) {
    const hip = pivot(body, side * 0.1, 0.935, 0);
    piece(hip, thighGeometry);
    const knee = pivot(hip, 0, -0.46, 0);
    piece(knee, shinGeometry);

    const shoulder = pivot(body, side * 0.235, 1.41, 0);
    shoulder.rotation.z = side * 0.06;
    piece(shoulder, upperArmGeometry);
    const elbow = pivot(shoulder, 0, -0.33, 0);
    piece(elbow, foreArmGeometry);
    limbs.push({ hip, knee, shoulder, elbow });
  }

  return { root, body, chest, headPivot, limbs, meshes };
}

// ---------------------------------------------------------------------------

export function createScene({ canvas, films, reducedMotion, isTouch }) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance" });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  // The figure is the only caster: refresh its shadow only when it moves.
  renderer.shadowMap.autoUpdate = false;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(VOID);
  scene.fog = new THREE.FogExp2(VOID, FOG_TUNNEL);
  const camera = new THREE.PerspectiveCamera(55, 1, 0.1, 140);
  camera.rotation.order = "YXZ";
  const restingCamera = camera.clone();
  const paths = { wide: buildCameraPath(ROOM_KEYS_WIDE), tall: buildCameraPath(ROOM_KEYS_TALL) };
  let path = paths.wide;

  // Floor, light, figure.
  const floor = makeFloor();
  const spot = new THREE.SpotLight(0xf3e6c8, SPOT_INTENSITY, 0, 0.82, 0.9, 2);
  spot.position.set(5.5, 14, 3.5);
  spot.target.position.set(0.3, 0, -3.4);
  spot.castShadow = true;
  const shadowSize = isTouch ? 512 : 1024;
  spot.shadow.mapSize.set(shadowSize, shadowSize);
  spot.shadow.focus = 1;
  spot.shadow.camera.near = 6;
  spot.shadow.camera.far = 30;
  spot.shadow.bias = -0.0005;
  spot.shadow.radius = 4;
  spot.shadow.intensity = 0.9;
  const ambient = new THREE.AmbientLight(0x22222a, 0.5);
  const figure = makeFigure();
  scene.add(floor, spot, spot.target, ambient, figure.root);

  // Cards ------------------------------------------------------------------
  const cards = [];
  const faces = [];
  const cardByFace = new Map();
  const faceGeometry = new THREE.PlaneGeometry(FACE_W, FACE_H);
  const placeholder = new THREE.Color(0x15151a);
  const white = new THREE.Color(0xffffff);
  const normal = new THREE.Vector3(0, 0, 1);
  const textureEntries = films.map(() => ({
    material: new THREE.MeshBasicMaterial({ color: placeholder }),
    loading: null,
  }));
  const textureLoader = new THREE.TextureLoader();
  const anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  let wallBrightness = 1;
  let disposed = false;

  // Slots are laid out first; projects are assigned once every slot (and so
  // every neighbour) is known.
  const slots = [];
  const basis = new THREE.Matrix4();
  function addCard(position, xAxis, yAxis, zAxis, scale) {
    slots.push({
      position: position.clone(),
      quaternion: new THREE.Quaternion().setFromRotationMatrix(basis.makeBasis(xAxis, yAxis, zAxis)),
      scale,
    });
  }

  function buildCards() {
    const assignment = assignProjects(slots.map(({ position }) => position), films.length);
    // The wall is static. Keep a batch per poster and use the individual
    // meshes only for picking and for cards that are pulled out.
    const counts = films.map(() => 0);
    for (const index of assignment) counts[index]++;
    textureEntries.forEach((entry, index) => {
      if (!counts[index]) return;
      entry.batch = new THREE.InstancedMesh(faceGeometry, entry.material, counts[index]);
      entry.batch.frustumCulled = false;
      scene.add(entry.batch);
    });
    const nextInstance = films.map(() => 0);
    slots.forEach(({ position, quaternion, scale }, slot) => {
      const filmIndex = assignment[slot];
      const mesh = new THREE.Group();
      mesh.position.copy(position);
      mesh.quaternion.copy(quaternion);
      mesh.scale.setScalar(scale);
      const face = new THREE.Mesh(faceGeometry, textureEntries[filmIndex].material);
      face.matrixAutoUpdate = false;
      face.visible = false;
      mesh.add(face);
      scene.add(mesh);
      mesh.updateMatrixWorld(true);
      const instance = nextInstance[filmIndex]++;
      textureEntries[filmIndex].batch.setMatrixAt(instance, mesh.matrixWorld);
      const card = {
        mesh, face, instance, homeMatrix: mesh.matrixWorld.clone(), film: films[filmIndex], filmIndex, slot,
        home: { position: mesh.position.clone(), quaternion: mesh.quaternion.clone(), scale: mesh.scale.clone() },
      };
      cards.push(card);
      faces.push(face);
      cardByFace.set(face, card);
    });
  }

  {
    const position = new THREE.Vector3();
    const xAxis = new THREE.Vector3();
    const yAxis = new THREE.Vector3();
    const zAxis = new THREE.Vector3();
    const radial = new THREE.Vector3();
    const up = new THREE.Vector3(0, 1, 0);
    const centre = new THREE.Vector3();
    const forward = new THREE.Vector3();
    const right = new THREE.Vector3();

    // Tunnel: one line of cards per angle on the arc; each line has its own
    // count so the gaps stay thin on both sides of the bend.
    const rowAngle = (FACE_H + GAP) / TUBE_R;
    for (let row = 0; row < ARC_ROWS; row++) {
      const alpha = ARC_LOW - (row + 0.5) * rowAngle;
      const side = TUBE_R * Math.cos(alpha); // along "right"
      const height = TUBE_R * Math.sin(alpha);
      const length = TUNNEL_LEN * (BEND_R - side) / BEND_R;
      const count = Math.max(1, Math.round(length / (FACE_W + GAP)));
      const scale = (length / count - GAP) / FACE_W;
      const stagger = (row % 2) * 0.5;
      for (let k = 0; k < count; k++) {
        const s = ((k + 0.25 + stagger * 0.5) / count) * TUNNEL_LEN;
        tunnelFrame(s, centre, forward, right);
        position.copy(centre).addScaledVector(right, side).addScaledVector(up, height);
        // Card up points toward decreasing alpha; the face looks at the axis.
        yAxis.copy(right).multiplyScalar(Math.sin(alpha)).addScaledVector(up, -Math.cos(alpha));
        zAxis.copy(right).multiplyScalar(-Math.cos(alpha)).addScaledVector(up, -Math.sin(alpha));
        xAxis.crossVectors(yAxis, zAxis);
        addCard(position, xAxis, yAxis, zAxis, Math.min(scale, 1.03));
      }
    }

    // Bowl: march up the profile one row at a time.
    let r = FLOOR_R;
    let y = 0.02;
    BOWL_TILTS.forEach((tilt, row) => {
      const out = Math.sin(tilt);
      const rise = Math.cos(tilt);
      // Size the row for its narrowest edge so neighbours never overlap.
      const rTop = r + out * FACE_H;
      const rMin = Math.min(r, rTop);
      const count = Math.floor((2 * Math.PI * rMin) / (FACE_W + GAP));
      const scale = (2 * rMin * Math.tan(Math.PI / count) - GAP) / FACE_W;
      const half = (scale * FACE_H) / 2;
      const rc = r + out * half;
      const yc = y + rise * half;
      const offset = (row % 2) * 0.5 + 0.25;
      for (let i = 0; i < count; i++) {
        const beta = ((i + offset) / count) * Math.PI * 2;
        radial.set(Math.cos(beta), 0, Math.sin(beta));
        position.copy(radial).multiplyScalar(rc).setY(yc);
        // The tunnel mouth (+z) cuts through the lower rows.
        if (position.z > 0 && Math.abs(position.x) < TUBE_R + 1.4 && yc < TUBE_Y + TUBE_R + 0.4) continue;
        yAxis.copy(radial).multiplyScalar(out).addScaledVector(up, rise);
        zAxis.copy(radial).multiplyScalar(-rise).addScaledVector(up, out);
        xAxis.crossVectors(yAxis, zAxis);
        addCard(position, xAxis, yAxis, zAxis, scale);
      }
      r += out * (2 * half + GAP);
      y += rise * (2 * half + GAP);
    });
  }
  buildCards();

  const hiddenInstance = new THREE.Matrix4().makeScale(0, 0, 0);
  const liftedCards = new Set();
  function setCardLifted(card, lifted) {
    const { batch } = textureEntries[card.filmIndex];
    batch.setMatrixAt(card.instance, lifted ? hiddenInstance : card.homeMatrix);
    batch.instanceMatrix.needsUpdate = true;
    card.face.visible = lifted;
    if (lifted) liftedCards.add(card);
    else liftedCards.delete(card);
    invalidate();
  }

  const hoverOverlay = new THREE.Mesh(faceGeometry, new THREE.MeshBasicMaterial({
    color: 0xffffff, transparent: true, opacity: 0, depthWrite: false,
  }));
  hoverOverlay.position.z = 0.003;
  let hovered = null;

  function tintMaterial(material, brightness) {
    material.color.copy(material.map ? white : placeholder).multiplyScalar(brightness);
  }

  /**
   * Dim the whole wall uniformly. Every card of a project shares one
   * material, so the dim is applied to all shared materials — including the
   * pulled card's project, so none of its other wall copies stays bright.
   * The pulled card itself is unaffected: pull.js swaps it onto its own
   * material clone (kept at full brightness) before the dim tween runs.
   * `exceptCard` is accepted for the contract but not needed.
   */
  function setDim(amount) {
    invalidate();
    wallBrightness = lerp(1, 0.35, clamp(amount, 0, 1));
    for (const { material } of textureEntries) tintMaterial(material, wallBrightness);
  }

  function ensureTexture(card) {
    const entry = textureEntries[card.filmIndex];
    if (entry.loading) return entry.loading;

    function applyTexture(texture) {
      if (disposed) {
        texture.dispose();
        return;
      }
      texture.anisotropy = anisotropy;
      texture.colorSpace = THREE.SRGBColorSpace;
      // Cover-crop to the 16:10 face. Website shots keep their top edge.
      const image = texture.image;
      const ratio = (image.width / image.height) / (FACE_W / FACE_H);
      if (ratio > 1) {
        texture.repeat.x = 1 / ratio;
        texture.offset.x = (1 - texture.repeat.x) / 2;
      } else if (ratio < 1) {
        texture.repeat.y = ratio;
        texture.offset.y = 1 - ratio;
      }
      entry.material.map = texture;
      entry.material.needsUpdate = true;
      tintMaterial(entry.material, wallBrightness);
      invalidate();
    }

    entry.loading = new Promise((resolve, reject) => {
      const finish = (texture) => {
        clearTimeout(timeout);
        try {
          applyTexture(texture);
          resolve();
        } catch (error) {
          reject(error);
        }
      };
      const fallback = () => {
        try {
          finish(titleTexture(card.film));
        } catch (error) {
          reject(error);
        }
      };
      // A stalled image must not hold the entire portfolio at the loader.
      const timeout = setTimeout(fallback, 8000);
      if (!card.film.poster) {
        fallback();
        return;
      }
      textureLoader.load(card.film.poster, (texture) => {
        if (entry.material.map) texture.dispose(); // a title fallback already won
        else finish(texture);
      }, undefined, () => {
        if (!entry.material.map) fallback();
      });
    });
    return entry.loading;
  }

  async function prepare(onProgress) {
    let ready = 0;
    await Promise.all(textureEntries.map(async (_, index) => {
      const card = cards.find((item) => item.filmIndex === index);
      if (card) await ensureTexture(card);
      onProgress(++ready / textureEntries.length);
    }));
    // Wait for a frame with all of the textures uploaded.
    await new Promise((resolve) => {
      const complete = () => {
        frameHooks.delete(complete);
        resolve();
      };
      frameHooks.add(complete);
      invalidate();
    });
  }

  // State ------------------------------------------------------------------
  const pointer = new THREE.Vector2();
  const raycaster = new THREE.Raycaster();
  const hits = [];
  const headTarget = new THREE.Vector3();
  const projected = new THREE.Vector3();
  const faceDirection = new THREE.Vector3();
  const corner = new THREE.Vector3();
  const walkDirection = new THREE.Vector3().subVectors(FIG_REST, FIG_START);
  const walkLength = walkDirection.length();
  const walkYaw = Math.atan2(walkDirection.x, walkDirection.z);
  // Face the wall (-z) at rest, turning the short way round.
  const restYaw = walkYaw + Math.atan2(Math.sin(Math.PI - walkYaw), Math.cos(Math.PI - walkYaw));
  const frameHooks = new Set();
  const debug = window.__tunnelDebug ??= {};
  let parallaxEnabled = !isTouch && !reducedMotion;
  let aimingHead = false;
  let progress = reducedMotion ? 1 : 0;
  let previousProgress = progress;
  let velocity = 0;
  let offsetX = 0;
  let offsetY = 0;
  let mobile = false;
  let baseFov = 55;
  let lastTime;
  let pendingFrame = 0;
  function invalidate() {
    if (!disposed && !pendingFrame) pendingFrame = requestAnimationFrame(frame);
  }
  let fpsTime = 0;
  let fpsFrames = 0;
  const shadowPose = { x: NaN, z: NaN, phase: NaN, head: NaN, amp: NaN };

  function positionCamera(view, p, dx, dy, roll) {
    view.position.set(path.x(p), path.y(p), path.z(p));
    view.rotation.set(path.pitch(p) + dy, path.yaw(p) + dx, roll, "YXZ");
    // The overhead widens the view a little; at rest the scale is exactly 1.
    const fov = baseFov * path.fov(p);
    if (Math.abs(view.fov - fov) > 1e-4) {
      view.fov = fov;
      view.updateProjectionMatrix();
    }
    view.updateMatrixWorld();
  }

  function setProgress(p) {
    const next = reducedMotion ? 1 : clamp(p, 0, 1);
    if (next !== progress) invalidate();
    progress = next;
    positionCamera(camera, progress, offsetX, offsetY, clamp(velocity * -0.016, -0.01, 0.01));

  }

  function updateFigure(dt) {
    scene.fog.density = lerp(FOG_TUNNEL, FOG_ROOM, smoothstep(progress, 0.42, 0.6));

    const { t, fraction } = walkAt(progress);
    const travelled = fraction * walkLength;
    const amp = reducedMotion ? 0 : smoothstep(t, 0, 0.1) * (1 - smoothstep(t, 0.86, 1));
    const phase = (travelled / STRIDE) * Math.PI * 2;
    const root = figure.root;
    figureAt(progress, root.position);
    root.rotation.y = lerp(walkYaw, restYaw, smoothstep(t, 0.8, 1));

    // Gait: legs swing opposite, knees fold in the swing phase, arms counter.
    const sinPhase = Math.sin(phase);
    for (let i = 0; i < 2; i++) {
      const limb = figure.limbs[i];
      const sign = i === 0 ? 1 : -1;
      const legPhase = phase + (i === 0 ? 0 : Math.PI);
      limb.hip.rotation.x = -0.46 * amp * sign * sinPhase;
      limb.knee.rotation.x = amp * (0.06 + 0.62 * Math.max(0, Math.cos(legPhase)) ** 1.6);
      limb.shoulder.rotation.x = 0.36 * amp * sign * sinPhase;
      limb.elbow.rotation.x = -0.12 - 0.22 * amp * Math.max(0, -sign * sinPhase);
    }
    const body = figure.body;
    body.position.y = -0.055 * amp * sinPhase * sinPhase;
    body.rotation.x = 0.05 * amp;
    body.rotation.y = 0.07 * amp * sinPhase;

    // Tie the subtle body movement to scroll so a resting scene can sleep.
    const idle = reducedMotion ? 0 : 1 - amp;
    const breath = Math.sin(travelled);
    body.rotation.z = 0.01 * idle * breath;
    figure.chest.scale.y = 1 + 0.015 * idle * breath;

    // Head turns toward the pulled card (relative to the body's facing).
    let headYaw = 0;
    let headPitch = 0;
    if (aimingHead) {
      const dx = headTarget.x - root.position.x;
      const dz = headTarget.z - root.position.z;
      const yaw = Math.atan2(dx, dz) - root.rotation.y;
      headYaw = clamp(Math.atan2(Math.sin(yaw), Math.cos(yaw)), -1.1, 1.1);
      headPitch = -clamp(Math.atan2(headTarget.y - 1.7, Math.hypot(dx, dz)), -0.2, 0.35);
    }
    const head = figure.headPivot.rotation;
    if (reducedMotion) {
      head.y = 0;
      head.x = 0;
    } else {
      head.y = damp(head.y, headYaw, 6, dt);
      head.x = damp(head.x, headPitch, 6, dt);
    }

    if (Math.abs(root.position.x - shadowPose.x) > 1e-3 || Math.abs(root.position.z - shadowPose.z) > 1e-3 ||
        Math.abs(phase - shadowPose.phase) > 0.02 || Math.abs(amp - shadowPose.amp) > 0.01 ||
        Math.abs(head.y - shadowPose.head) > 0.03 || Number.isNaN(shadowPose.x)) {
      shadowPose.x = root.position.x;
      shadowPose.z = root.position.z;
      shadowPose.phase = phase;
      shadowPose.amp = amp;
      shadowPose.head = head.y;
      renderer.shadowMap.needsUpdate = true;
    }
  }

  function setHovered(card) {
    if (hovered === card) return;
    invalidate();
    hovered = card;
    if (card && hoverOverlay.parent !== card.mesh) {
      hoverOverlay.material.opacity = 0;
      card.mesh.add(hoverOverlay);
    }
    if (reducedMotion) {
      hoverOverlay.material.opacity = card ? 0.16 : 0;
      if (!card) hoverOverlay.removeFromParent();
    }
  }

  function setPointer(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    pointer.set((clientX - rect.left) / rect.width * 2 - 1, 1 - (clientY - rect.top) / rect.height * 2);
    raycaster.setFromCamera(pointer, camera);
  }

  function raycastCard(clientX, clientY) {
    setPointer(clientX, clientY);
    // The pull tween can move a card between renders.
    for (const card of liftedCards) card.mesh.updateWorldMatrix(false, true);
    hits.length = 0;
    raycaster.intersectObjects(faces, false, hits);
    if (!hits.length) return null;
    const { distance, object } = hits[0];
    // The figure stands in front of the wall: a click on it pulls nothing.
    hits.length = 0;
    raycaster.intersectObjects(figure.meshes, false, hits);
    const blocked = hits.length > 0 && hits[0].distance < distance;
    hits.length = 0;
    return blocked ? null : cardByFace.get(object);
  }

  function cardInView(view, position, quaternion) {
    faceDirection.copy(normal).applyQuaternion(quaternion);
    const toCard = projected.copy(position).sub(view.position);
    if (faceDirection.dot(toCard) >= 0) return false;
    projected.copy(position).project(view);
    return projected.z > -1 && projected.z < 1;
  }

  function nearestCardForFilm(filmId) {
    let best = null;
    let bestScore = Infinity;
    for (const card of cards) {
      if (card.film.id !== filmId) continue;
      const inFront = cardInView(restingCamera, card.home.position, card.home.quaternion);
      const offscreen = inFront ? Math.max(0, Math.abs(projected.x) - 0.92, Math.abs(projected.y) - 0.92) : 10;
      // Prefer cards near where the pulled card will float (upper left).
      const aim = inFront ? Math.hypot(projected.x + 0.35, projected.y - 0.2) : 2;
      const score = card.home.position.distanceTo(restingCamera.position) + 30 * offscreen + 4 * aim;
      if (score < bestScore) {
        best = card;
        bestScore = score;
      }
    }
    return best;
  }

  function highlightedCard() {
    let best = null;
    let bestScore = Infinity;
    for (const card of cards) {
      if (!cardInView(camera, card.mesh.position, card.mesh.quaternion)) continue;
      if (Math.abs(projected.x) > 1 || Math.abs(projected.y) > 1) continue;
      const score = projected.x ** 2 + projected.y ** 2;
      if (score < bestScore) {
        best = card;
        bestScore = score;
      }
    }
    return best;
  }

  /** World transform for the pulled card: in front of the camera, upper left. */
  function pullTarget() {
    const distance = 6.5;
    const halfHeight = distance * Math.tan(degToRad(camera.fov / 2));
    const halfWidth = halfHeight * camera.aspect;
    const position = new THREE.Vector3(
      mobile ? 0 : -0.36 * halfWidth,
      mobile ? 0.3 * halfHeight : 0.12 * halfHeight,
      -distance,
    );
    camera.updateMatrixWorld();
    return { position: camera.localToWorld(position), quaternion: camera.quaternion.clone() };
  }

  /**
   * On-screen rectangle (CSS px, viewport coordinates) of a card's poster face
   * as it is right now: the bounding box of its four projected corners.
   * Returns null if any corner is behind the camera.
   */
  function cardScreenRect(card, out = {}) {
    const mesh = card.mesh;
    mesh.updateWorldMatrix(true, false);
    camera.updateMatrixWorld();
    const rect = canvas.getBoundingClientRect();
    let left = Infinity;
    let top = Infinity;
    let right = -Infinity;
    let bottom = -Infinity;
    for (let i = 0; i < 4; i++) {
      corner.set((i & 1 ? 0.5 : -0.5) * FACE_W, (i & 2 ? -0.5 : 0.5) * FACE_H, 0)
        .applyMatrix4(mesh.matrixWorld)
        .applyMatrix4(camera.matrixWorldInverse);
      if (corner.z > -camera.near) return null;
      corner.applyMatrix4(camera.projectionMatrix);
      const x = rect.left + (corner.x + 1) / 2 * rect.width;
      const y = rect.top + (1 - corner.y) / 2 * rect.height;
      if (x < left) left = x;
      if (x > right) right = x;
      if (y < top) top = y;
      if (y > bottom) bottom = y;
    }
    out.left = left;
    out.top = top;
    out.width = right - left;
    out.height = bottom - top;
    return out;
  }

  const pointerAim = new THREE.Vector2();
  function setParallaxEnabled(enabled) {
    parallaxEnabled = enabled && !isTouch && !reducedMotion;
    if (!parallaxEnabled) pointerAim.set(0, 0);
    invalidate();
  }

  function handlePointer(event) {
    if (!parallaxEnabled || event.pointerType === "touch") return;
    invalidate();
    pointerAim.set(event.clientX / window.innerWidth * 2 - 1, 1 - event.clientY / window.innerHeight * 2);
  }

  function resetPointer() {
    pointerAim.set(0, 0);
    invalidate();
  }

  function resize() {
    mobile = window.innerWidth < 600;
    path = window.innerWidth < window.innerHeight ? paths.tall : paths.wide;
    baseFov = mobile ? 62 : 55;
    camera.fov = restingCamera.fov = baseFov;
    camera.aspect = restingCamera.aspect = window.innerWidth / Math.max(1, window.innerHeight);
    camera.updateProjectionMatrix();
    restingCamera.updateProjectionMatrix();
    positionCamera(restingCamera, 1, 0, 0, 0);
    positionCamera(camera, progress, offsetX, offsetY, 0);
    const width = window.innerWidth;
    const height = window.innerHeight;
    const pixelBudget = isTouch ? 850_000 : 2_100_000;
    const ratio = Math.min(window.devicePixelRatio || 1, isTouch ? 1.5 : 1.75,
      Math.sqrt(pixelBudget / Math.max(1, width * height)));
    renderer.setDrawingBufferSize(width, height, ratio);
    invalidate();
  }

  function frame(timestamp) {
    pendingFrame = 0;
    const time = timestamp / 1000;
    const elapsed = lastTime === undefined ? 1 / 60 : time - lastTime;
    const dt = Math.min(elapsed, 0.05);
    const oldHeadX = figure.headPivot.rotation.x;
    const oldHeadY = figure.headPivot.rotation.y;
    lastTime = time;
    fpsTime += elapsed;
    fpsFrames += elapsed > 0 ? 1 : 0;
    if (fpsTime >= 0.5) {
      debug.fps = Math.round(fpsFrames / fpsTime);
      fpsTime = fpsFrames = 0;
    }

    if (!reducedMotion) {
      const measuredVelocity = elapsed > 0 ? (progress - previousProgress) / elapsed : 0;
      velocity = damp(velocity, clamp(measuredVelocity, -3, 3), 6, dt);
      offsetX = damp(offsetX, pointerAim.x * -0.06, 5, dt);
      offsetY = damp(offsetY, pointerAim.y * 0.035, 5, dt);
      positionCamera(camera, progress, offsetX, offsetY, clamp(velocity * -0.016, -0.01, 0.01));
      if (hoverOverlay.parent) {
        const target = hovered ? 0.16 : 0;
        hoverOverlay.material.opacity = damp(hoverOverlay.material.opacity, target, 14, dt);
        if (!hovered && hoverOverlay.material.opacity < 0.001) hoverOverlay.removeFromParent();
      }
    }
    previousProgress = progress;

    updateFigure(dt);
    for (const cb of frameHooks) cb(dt);
    renderer.render(scene, camera);
    debug.drawCalls = renderer.info.render.calls;
    const hoverTarget = hovered ? 0.16 : 0;
    const cameraMoving = Math.abs(velocity) > 0.001 ||
      Math.abs(offsetX + pointerAim.x * 0.06) > 0.0001 ||
      Math.abs(offsetY - pointerAim.y * 0.035) > 0.0001;
    const hoverMoving = hoverOverlay.parent && Math.abs(hoverOverlay.material.opacity - hoverTarget) > 0.001;
    const headMoving = Math.abs(figure.headPivot.rotation.x - oldHeadX) > 0.0001 ||
      Math.abs(figure.headPivot.rotation.y - oldHeadY) > 0.0001;
    if (!reducedMotion && (cameraMoving || hoverMoving || headMoving)) invalidate();
    if (!pendingFrame) {
      lastTime = undefined;
      fpsTime = fpsFrames = 0;
    }
  }

  function restoreContext() {
    renderer.shadowMap.needsUpdate = true;
    invalidate();
  }

  function dispose() {
    disposed = true;
    cancelAnimationFrame(pendingFrame);
    canvas.removeEventListener("webglcontextrestored", restoreContext);
    for (const { batch } of textureEntries) batch?.dispose();
    window.removeEventListener("resize", resize);
    window.removeEventListener("pointermove", handlePointer);
    document.documentElement.removeEventListener("pointerleave", resetPointer);
    frameHooks.clear();
    hoverOverlay.removeFromParent();
    const geometries = new Set([faceGeometry]);
    const materials = new Set([hoverOverlay.material, ...textureEntries.map(({ material }) => material)]);
    scene.traverse((object) => {
      if (object.isMesh) {
        geometries.add(object.geometry);
        materials.add(object.material);
      }
    });
    for (const geometry of geometries) geometry.dispose();
    for (const material of materials) material.dispose();
    for (const { material } of textureEntries) material.map?.dispose();
    floor.material.map.dispose();
    spot.shadow.dispose();
    renderer.dispose();
  }

  debug.fps = 0;
  canvas.addEventListener("webglcontextrestored", restoreContext);
  window.addEventListener("resize", resize);
  if (!isTouch && !reducedMotion) {
    window.addEventListener("pointermove", handlePointer);
    document.documentElement.addEventListener("pointerleave", resetPointer);
  }
  resize();
  setProgress(progress);

  return {
    renderer, scene, camera, cards, invalidate, setCardLifted, setProgress, raycastCard, setHovered, setDim,
    figureLookAt(target) {
      invalidate();
      aimingHead = target != null;
      if (target) headTarget.copy(target);
    },
    prepare, ensureTexture, nearestCardForFilm, highlightedCard, pullTarget, cardScreenRect,
    onFrame(cb) { frameHooks.add(cb); },
    offFrame(cb) { frameHooks.delete(cb); },
    setParallaxEnabled, resize, dispose,
  };
}
