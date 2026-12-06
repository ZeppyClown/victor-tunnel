// The flight turns across the floor toward the same tiled wall that lines
// the tunnel. The last rings continue behind the floor's sightline.
import * as THREE from "three";

const VOID = 0x050505;
const RADIUS = 14;
const AXIS_Y = 2;
const COLUMNS = 19;
const ROWS = 18;
const START_Z = -30;
const ROW_PITCH = 3.775;
const CARD_RADIUS = RADIUS - 0.22;
const GAP = 0.16;
const CARD_WIDTH = ROW_PITCH - GAP;
// Width runs along Z, so posters face upright from the gallery floor.
const CARD_HEIGHT = 2 * CARD_RADIUS * Math.tan(Math.PI / COLUMNS) - GAP;
// The pull animation fits a lifted card using these local face dimensions.
// Scale the group at home so the fit includes the larger wall footprint.
const FACE_WIDTH = 2.2;
const FACE_HEIGHT = 2.8;
const FLOOR_RADIUS = 17;
const ARRIVAL = 0.55;
const FLOOR = 0.75;
const REST_Z = 22;
const REST_Y = 1.6;
const REST_YAW = Math.atan2(1, 0.16);
const REST_PITCH = 0.17;
const SPOT_INTENSITY = 900;
const FLIGHT_FOG = 0.041;
const GALLERY_FOG = 0.028;
const { clamp, damp, lerp, smoothstep } = THREE.MathUtils;

function canvasTexture(width, height, draw) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  draw(canvas.getContext("2d"));
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function titleTexture(film) {
  return canvasTexture(440, 560, (ctx) => {
    const accent = new THREE.Color(film.accent || "#d9a441");
    const middle = new THREE.Color("#111014").lerp(accent, 0.35).getStyle();
    const gradient = ctx.createLinearGradient(0, 0, 0, 560);
    gradient.addColorStop(0, "#100e12");
    gradient.addColorStop(0.5, middle);
    gradient.addColorStop(1, "#100e12");
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 440, 560);

    const words = (film.title ?? "").split(/\s+/);
    let lines;
    let fontSize = 76;
    for (; fontSize >= 24; fontSize -= 4) {
      ctx.font = `700 ${fontSize}px "Bodoni Moda"`;
      lines = [];
      let line = words[0];
      for (const word of words.slice(1)) {
        const next = `${line} ${word}`;
        if (ctx.measureText(next).width > 360) {
          lines.push(line);
          line = word;
        } else {
          line = next;
        }
      }
      lines.push(line);
      if (lines.length * fontSize * 1.16 <= 440 &&
          lines.every((text) => ctx.measureText(text).width <= 360)) break;
    }

    const lineHeight = Math.max(24, fontSize) * 1.16;
    ctx.fillStyle = "#f5f2ea";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    lines.forEach((line, index) => {
      ctx.fillText(line, 220, 280 + (index - (lines.length - 1) / 2) * lineHeight, 360);
    });
  });
}

function makeFloor() {
  const texture = canvasTexture(512, 512, (ctx) => {
    const gradient = ctx.createRadialGradient(256, 256, 0, 256, 256, 256);
    gradient.addColorStop(0, "#d9c39a");
    gradient.addColorStop(0.6, "#8a7a5c");
    gradient.addColorStop(1, "transparent");
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, 512, 512);
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 512, 512);
  });
  const material = new THREE.MeshStandardMaterial({
    map: texture, roughness: 1, metalness: 0, transparent: true, depthWrite: false, opacity: 0,
  });
  const mesh = new THREE.Mesh(new THREE.CircleGeometry(FLOOR_RADIUS, 72), material);
  mesh.position.set(3.3, 0, 23.0);
  mesh.rotation.x = -Math.PI / 2;
  mesh.receiveShadow = true;
  return mesh;
}

function makeFigure() {
  const group = new THREE.Group();
  const coat = new THREE.MeshStandardMaterial({ color: 0x1a1a1a, roughness: 1, flatShading: true });
  const trousers = new THREE.MeshStandardMaterial({ color: 0x121216, roughness: 1, flatShading: true });
  const hair = new THREE.MeshStandardMaterial({ color: 0x25211f, roughness: 1, flatShading: true });

  function part(parent, geometry, material, x, y, z, sx = 1, sy = 1, sz = 1) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    mesh.scale.set(sx, sy, sz);
    mesh.castShadow = true;
    parent.add(mesh);
    return mesh;
  }

  part(group, new THREE.CylinderGeometry(0.21, 0.25, 0.65, 9), coat,
    0, 0.91, 0, 1, 1, 0.63);
  part(group, new THREE.CapsuleGeometry(0.212, 0.14, 3, 9), coat,
    0, 1.26, 0, 1.08, 1, 0.62);
  part(group, new THREE.CylinderGeometry(0.104, 0.134, 0.105, 8), coat, 0, 1.47, 0);
  const headPivot = new THREE.Group();
  headPivot.position.set(0, 1.51, 0);
  group.add(headPivot);
  part(headPivot, new THREE.SphereGeometry(0.137, 10, 7), hair, 0, 0.139, 0.022, 0.94, 1.1, 1.09);

  const limbs = [];
  for (const side of [-1, 1]) {
    const leg = new THREE.Group();
    leg.position.set(side * 0.107, 0.68, 0);
    group.add(leg);
    part(leg, new THREE.CylinderGeometry(0.081, 0.058, 0.56, 7), trousers, 0, -0.30, 0);
    part(leg, new THREE.BoxGeometry(0.135, 0.108, 0.23), trousers, 0, -0.624, 0.048);
    const arm = new THREE.Group();
    arm.position.set(side * 0.206, 1.365, 0);
    arm.rotation.z = side * 0.11;
    group.add(arm);
    part(arm, new THREE.CapsuleGeometry(0.066, 0.38, 3, 7), coat, 0, -0.22, 0);
    limbs.push({ leg, arm });
  }

  group.visible = false;
  return { group, headPivot, limbs };
}

export function createScene({ canvas, films, reducedMotion, isTouch }) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  // The figure is the only caster. Refresh its shadow while it moves.
  renderer.shadowMap.autoUpdate = false;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(VOID);
  scene.fog = new THREE.FogExp2(VOID, FLIGHT_FOG);
  const camera = new THREE.PerspectiveCamera(55, 1, 0.1, 120);
  const restingCamera = camera.clone();

  const tube = new THREE.Mesh(
    new THREE.CylinderGeometry(RADIUS, RADIUS, ROWS * ROW_PITCH, 100, 1, true),
    new THREE.MeshBasicMaterial({ color: VOID, side: THREE.BackSide }),
  );
  tube.rotation.x = Math.PI / 2;
  tube.position.set(0, AXIS_Y, START_Z + ROWS * ROW_PITCH / 2);
  scene.add(tube);

  const floor = makeFloor();
  floor.visible = false;
  const spot = new THREE.SpotLight(0xe8d9b0, 0, 0, 0.55, 1);
  spot.position.copy(floor.position).setY(18);
  spot.target.position.copy(floor.position);
  spot.castShadow = true;
  spot.shadow.mapSize.set(512, 512);
  spot.shadow.camera.near = 9;
  spot.shadow.camera.far = 30;
  spot.shadow.normalBias = 0.025;
  spot.shadow.radius = 2.5;
  const ambient = new THREE.AmbientLight(0x1a1a22, 0.22);
  const entrance = new THREE.PointLight(0x2a2a44, 40);
  entrance.position.set(0, AXIS_Y, -26);
  const figure = makeFigure();
  scene.add(floor, spot, spot.target, ambient, entrance, figure.group);

  const cards = [];
  const faces = [];
  const cardByFace = new Map();
  const faceGeometry = new THREE.PlaneGeometry(FACE_WIDTH, FACE_HEIGHT);
  const edgeGeometry = new THREE.PlaneGeometry(FACE_WIDTH + 0.04, FACE_HEIGHT + 0.04);
  const edgeMaterial = new THREE.MeshBasicMaterial({ color: VOID });
  const placeholder = new THREE.Color(0x141419);
  const white = new THREE.Color(0xffffff);
  const normal = new THREE.Vector3(0, 0, 1);
  const textureEntries = films.map(() => ({
    material: new THREE.MeshBasicMaterial({ color: placeholder }),
    requested: false,
  }));
  const textureLoader = new THREE.TextureLoader();
  const anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
  let wallBrightness = 1;
  let texturesToRequest = textureEntries.length;
  let disposed = false;
  let displayFont;

  for (let row = 0; row < ROWS; row++) {
    const z = START_Z + (row + 0.5) * ROW_PITCH;
    for (let column = 0; column < COLUMNS; column++) {
      const slot = row * COLUMNS + column;
      const filmIndex = slot % films.length;
      const angle = column * 2 * Math.PI / COLUMNS;
      const x = Math.cos(angle);
      const y = Math.sin(angle);
      const mesh = new THREE.Group();
      mesh.position.set(CARD_RADIUS * x, AXIS_Y + CARD_RADIUS * y, z);
      // Local vertical follows the circular perimeter and horizontal runs along Z.
      mesh.up.set(-y, x, 0);
      if (mesh.up.y < 0) mesh.up.negate();
      mesh.lookAt(-x, AXIS_Y - y, z);
      mesh.scale.set(CARD_WIDTH / FACE_WIDTH, CARD_HEIGHT / FACE_HEIGHT, 1);
      const face = new THREE.Mesh(faceGeometry, textureEntries[filmIndex].material);
      const edge = new THREE.Mesh(edgeGeometry, edgeMaterial);
      edge.position.z = -0.01;
      mesh.add(face, edge);
      scene.add(mesh);

      const card = {
        mesh, film: films[filmIndex], filmIndex, slot,
        home: { position: mesh.position.clone(), quaternion: mesh.quaternion.clone(), scale: mesh.scale.clone() },
      };
      cards.push(card);
      faces.push(face);
      cardByFace.set(face, card);
    }
  }

  const hoverOverlay = new THREE.Mesh(faceGeometry, new THREE.MeshBasicMaterial({
    color: 0xffffff, transparent: true, opacity: 0, depthWrite: false,
  }));
  hoverOverlay.position.z = 0.003;
  let hovered = null;

  function tintMaterial(material, brightness) {
    material.color.copy(material.map ? white : placeholder).multiplyScalar(brightness);
  }

  function tintFace(card) {
    const material = faces[card.slot].material;
    if (material !== textureEntries[card.filmIndex].material) tintMaterial(material, 1);
  }

  function setDim(amount, exceptCard) {
    wallBrightness = lerp(1, 0.35, clamp(amount, 0, 1));
    for (const { material } of textureEntries) tintMaterial(material, wallBrightness);
    // pull.js owns the clones. Its frame hook also keeps both faces bright
    // during a swap and copies newly loaded maps from the shared materials.
    if (exceptCard) tintFace(exceptCard);
  }

  function ensureTexture(card) {
    const entry = textureEntries[card.filmIndex];
    if (entry.requested) return;
    entry.requested = true;
    texturesToRequest--;

    function finish(texture) {
      if (disposed) {
        texture.dispose();
        return;
      }
      texture.anisotropy = anisotropy;
      texture.colorSpace = THREE.SRGBColorSpace;
      const image = texture.image;
      const ratio = (image.width / image.height) / (CARD_WIDTH / CARD_HEIGHT);
      if (ratio > 1) {
        texture.repeat.x = 1 / ratio;
        texture.offset.x = (1 - texture.repeat.x) / 2;
      } else {
        texture.repeat.y = ratio;
        // covers are tall (~1:2) with the title at the top: anchor the crop to the top edge
        texture.offset.y = 1 - ratio;
      }
      entry.material.map = texture;
      entry.material.needsUpdate = true;
      tintMaterial(entry.material, wallBrightness);
    }

    function fallback() {
      if (disposed) return;
      displayFont ??= document.fonts.load('700 64px "Bodoni Moda"').catch(() => undefined);
      displayFont.then(() => {
        if (!disposed) finish(titleTexture(card.film));
      });
    }

    if (card.film.poster) {
      textureLoader.load(card.film.poster, finish, undefined, fallback);
    } else {
      fallback();
    }
  }

  const pointer = new THREE.Vector2();
  const raycaster = new THREE.Raycaster();
  const hits = [];
  const look = new THREE.Vector3();
  const headTarget = new THREE.Vector3();
  const projected = new THREE.Vector3();
  const faceDirection = new THREE.Vector3();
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
  let lastTime;
  let fpsTime = 0;
  let fpsFrames = 0;
  let shadowArrival = -1;
  let shadowHeadYaw = 0;

  function positionCamera(view, p, dx, dy, roll) {
    const arrival = clamp((p - ARRIVAL) / (FLOOR - ARRIVAL), 0, 1);
    // Match the incoming speed approximately and finish with zero velocity.
    const travel = arrival + arrival ** 2 * (1 - arrival);
    const turn = smoothstep(arrival, 0.02, 0.62);
    const yaw = turn * REST_YAW;
    const pitch = turn * REST_PITCH;
    const z = p < ARRIVAL ? lerp(-26, 8, p / ARRIVAL) : lerp(8, REST_Z, travel);
    view.position.set(0, lerp(AXIS_Y, REST_Y, travel), z);
    look.set(
      Math.sin(yaw) * Math.cos(pitch) * 10 + Math.cos(yaw) * dx,
      Math.sin(pitch) * 10 + dy,
      Math.cos(yaw) * Math.cos(pitch) * 10 - Math.sin(yaw) * dx,
    ).add(view.position);
    view.lookAt(look);
    view.rotateZ(roll);
    view.updateMatrixWorld();
  }

  function setProgress(p) {
    progress = reducedMotion ? 1 : clamp(p, 0, 1);
    positionCamera(camera, progress, offsetX, offsetY, clamp(velocity * -0.016, -0.01, 0.01));
    updateFigure(lastTime ?? 0, 0);
    if (!texturesToRequest) return;
    for (const card of cards) {
      if (card.home.position.distanceToSquared(camera.position) <= 30 ** 2) ensureTexture(card);
      if (!texturesToRequest) break;
    }
  }

  function updateFigure(time, dt) {
    const arrival = clamp((progress - ARRIVAL) / (FLOOR - ARRIVAL), 0, 1);
    floor.visible = figure.group.visible = arrival > 0;
    // Cover the lower tunnel as the floor arrives. Bring the light up
    // throughout the rest of the arrival.
    floor.material.opacity = smoothstep(arrival, 0, 0.5);
    spot.intensity = SPOT_INTENSITY * smoothstep(arrival, 0, 1);
    scene.fog.density = lerp(FLIGHT_FOG, GALLERY_FOG, smoothstep(arrival, 0, 0.6));
    if (arrival === 0) return;

    const walk = 1 - (1 - arrival) ** 3;
    const stride = Math.sin(walk * 14 * Math.PI) * Math.sin(arrival * Math.PI);
    const bob = 0.03 * Math.sin(walk * 28 * Math.PI) * Math.sin(arrival * Math.PI);
    figure.group.position.set(
      lerp(2.1, Math.sin(REST_YAW) * 6, walk),
      reducedMotion ? 0 : bob,
      lerp(13.5, REST_Z + Math.cos(REST_YAW) * 6, walk),
    );
    figure.group.rotation.y = lerp(0.22, REST_YAW, walk);
    if (!reducedMotion) {
      figure.group.rotation.x = 0.07 * Math.sin(arrival * Math.PI);
      figure.group.rotation.z = 0.01 * Math.sin(time * Math.PI / 2) * walk;
      for (let i = 0; i < figure.limbs.length; i++) {
        const swing = stride * (i === 0 ? 1 : -1);
        figure.limbs[i].leg.rotation.x = 0.4 * swing;
        figure.limbs[i].arm.rotation.x = -0.32 * swing;
      }
    }
    const headYaw = aimingHead
      ? Math.atan2(headTarget.x - figure.group.position.x, headTarget.z - figure.group.position.z) - figure.group.rotation.y
      : 0;
    if (!reducedMotion) {
      const targetYaw = clamp(Math.atan2(Math.sin(headYaw), Math.cos(headYaw)), -1.15, 1.15);
      figure.headPivot.rotation.y = damp(figure.headPivot.rotation.y, targetYaw, 7, dt);
    }
    const headRotation = figure.headPivot.rotation.y;
    if (arrival !== shadowArrival || Math.abs(headRotation - shadowHeadYaw) > 0.035) {
      shadowArrival = arrival;
      shadowHeadYaw = headRotation;
      renderer.shadowMap.needsUpdate = true;
    }
  }

  function setHovered(card) {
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

  function floorOccludes(origin, direction, distance) {
    if (!floor.visible || direction.y >= 0) return false;
    const floorDistance = -origin.y / direction.y;
    if (floorDistance >= distance) return false;
    const x = origin.x + direction.x * floorDistance - floor.position.x;
    const z = origin.z + direction.z * floorDistance - floor.position.z;
    return x * x + z * z < FLOOR_RADIUS ** 2;
  }

  function raycastCard(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    pointer.set((clientX - rect.left) / rect.width * 2 - 1, 1 - (clientY - rect.top) / rect.height * 2);
    raycaster.setFromCamera(pointer, camera);
    // The pull tween can change a card between renders.
    for (const card of cards) card.mesh.updateWorldMatrix(false, true);
    hits.length = 0;
    raycaster.intersectObjects(faces, false, hits);
    if (!hits.length) return null;
    const { origin, direction } = raycaster.ray;
    if (floorOccludes(origin, direction, hits[0].distance)) return null;
    return cardByFace.get(hits[0].object);
  }

  function cardInView(view, position, quaternion) {
    faceDirection.copy(normal).applyQuaternion(quaternion);
    const toCard = projected.copy(position).sub(view.position);
    if (faceDirection.dot(toCard) >= 0 || floorOccludes(view.position, toCard, 1)) return false;
    projected.copy(position).project(view);
    return projected.z > -1 && projected.z < 1;
  }

  function nearestCardForFilm(filmId) {
    let best = null;
    let bestScore = Infinity;
    for (const card of cards) {
      if (card.film.id !== filmId) continue;
      const inFront = cardInView(restingCamera, card.home.position, card.home.quaternion);
      const offscreen = inFront ? Math.max(0, Math.abs(projected.x) - 1, Math.abs(projected.y) - 1) : 10;
      const score = card.home.position.distanceTo(restingCamera.position) + 25 * offscreen;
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

  function pullTarget() {
    const distance = 6.5;
    const halfWidth = distance * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.aspect;
    const position = new THREE.Vector3(mobile ? 0 : -0.48 * halfWidth, mobile ? 0.5 : 0, -distance);
    return { position: camera.localToWorld(position), quaternion: camera.quaternion.clone() };
  }

  function setParallaxEnabled(enabled) {
    parallaxEnabled = enabled && !isTouch && !reducedMotion;
    if (!parallaxEnabled) pointerAim.set(0, 0);
  }

  const pointerAim = new THREE.Vector2();
  function handlePointer(event) {
    if (!parallaxEnabled || event.pointerType === "touch") return;
    pointerAim.set(event.clientX / window.innerWidth * 2 - 1, 1 - event.clientY / window.innerHeight * 2);
  }

  function resetPointer() {
    pointerAim.set(0, 0);
  }

  function resize() {
    mobile = window.innerWidth < 600;
    camera.fov = restingCamera.fov = mobile ? 62 : 55;
    camera.aspect = restingCamera.aspect = window.innerWidth / Math.max(1, window.innerHeight);
    camera.updateProjectionMatrix();
    restingCamera.updateProjectionMatrix();
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    renderer.setSize(window.innerWidth, window.innerHeight, false);
  }

  function frame(timestamp) {
    const time = timestamp / 1000;
    const elapsed = lastTime === undefined ? 0 : time - lastTime;
    const dt = Math.min(elapsed, 0.05);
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
      offsetX = damp(offsetX, pointerAim.x * 1.2, 5, dt);
      offsetY = damp(offsetY, pointerAim.y * 0.6, 5, dt);
      positionCamera(camera, progress, offsetX, offsetY, clamp(velocity * -0.016, -0.01, 0.01));
      if (hoverOverlay.parent) {
        const target = hovered ? 0.16 : 0;
        hoverOverlay.material.opacity = damp(hoverOverlay.material.opacity, target, 14, dt);
        if (!hovered && hoverOverlay.material.opacity < 0.001) hoverOverlay.removeFromParent();
      }
    }
    previousProgress = progress;

    updateFigure(time, dt);
    for (const cb of frameHooks) cb(dt);
    renderer.render(scene, camera);
  }

  function dispose() {
    disposed = true;
    renderer.setAnimationLoop(null);
    window.removeEventListener("resize", resize);
    window.removeEventListener("pointermove", handlePointer);
    document.documentElement.removeEventListener("pointerleave", resetPointer);
    frameHooks.clear();
    hoverOverlay.removeFromParent();
    const geometries = new Set([faceGeometry, edgeGeometry]);
    const materials = new Set([edgeMaterial, hoverOverlay.material, ...textureEntries.map(({ material }) => material)]);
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
  window.addEventListener("resize", resize);
  if (!isTouch && !reducedMotion) {
    window.addEventListener("pointermove", handlePointer);
    document.documentElement.addEventListener("pointerleave", resetPointer);
  }
  resize();
  positionCamera(restingCamera, 1, 0, 0, 0);
  setProgress(progress);
  renderer.setAnimationLoop(frame);

  return {
    renderer, scene, camera, cards, setProgress, raycastCard, setHovered, setDim,
    figureLookAt(target) {
      aimingHead = target !== null;
      if (target) headTarget.copy(target);
    },
    ensureTexture, nearestCardForFilm, highlightedCard, pullTarget,
    onFrame(cb) { frameHooks.add(cb); },
    offFrame(cb) { frameHooks.delete(cb); },
    setParallaxEnabled, resize, dispose,
  };
}
