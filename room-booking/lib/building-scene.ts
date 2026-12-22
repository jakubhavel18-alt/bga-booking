import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import building from "@/lib/building.json";
import { sunPosition } from "@/lib/sun";

// 3D model budovy. Zdi, okna a schody jsou z půdorysu (building.json),
// místnosti z databáze. Kreslí se jen když se něco hýbe, ať nežere baterii.

export type SceneStatus = "free" | "short" | "busy" | "mine" | "locked";

export interface SceneRoom {
  id: string;
  floor: number;
  // Střed a rozměr v procentech půdorysu, stejně jako ve 2D.
  x: number;
  y: number;
  w: number;
  h: number;
  desk: boolean;
  seats: number;
}

export interface SceneState {
  // null = celá budova
  floor: number | null;
  at: number;
  focusId: string | null;
  status: Record<string, { status: SceneStatus; dim: boolean }>;
}

export interface ScreenPoint {
  x: number;
  y: number;
  visible: boolean;
}

const WALL = 13;
const GAP = 78;
const CENTER_X = 91.2;
const CENTER_Z = -85.4;
const ELEVATION = 0.62;
const START_YAW = 0.62;
const GROUND_SHADOW = 0.16;

const COLORS: Record<SceneStatus, number> = {
  free: 0x1fae7c,
  short: 0x9ad3bd,
  busy: 0x9a9da5,
  mine: 0xe31e24,
  locked: 0xcfd0d2,
};
const DAY = new THREE.Color(0xe9e7df);
const DUSK = new THREE.Color(0xe6cdb6);
const NIGHT = new THREE.Color(0x2c3654);

const reduced = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

function boxAt(x0: number, z0: number, x1: number, z1: number, y0: number, y1: number) {
  const g = new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0);
  g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  return g;
}

type Fade = { material: THREE.Material; base: number };

interface Floor {
  group: THREE.Group;
  fades: Fade[];
  y: number;
  opacity: number;
}

interface RoomNode {
  data: SceneRoom;
  pad: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  people: THREE.Mesh | null;
  color: THREE.Color;
  glow: number;
  presence: number;
  hit: THREE.Mesh;
  anchor: THREE.Vector3;
}

export function createBuildingScene(
  canvas: HTMLCanvasElement,
  rooms: SceneRoom[],
  onFrame: (project: (id: string) => ScreenPoint, floorPoint: (floor: number) => ScreenPoint) => void
) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  const scene = new THREE.Scene();
  const background = DAY.clone();
  scene.background = background;
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 2000);
  const world = new THREE.Group();
  scene.add(world);

  const sky = new THREE.HemisphereLight(0xffffff, 0xe6ddd0, 1.6);
  const sun = new THREE.DirectionalLight(0xffffff, 2.4);
  sun.castShadow = true;
  sun.shadow.mapSize.set(4096, 4096);
  sun.shadow.normalBias = 0.6;
  sun.shadow.radius = 5;
  Object.assign(sun.shadow.camera, { left: -300, right: 300, top: 300, bottom: -300, near: 1, far: 1100 });
  // Slunce se točí s budovou, jinak by se stíny při otáčení klouzaly.
  world.add(sky, sun, sun.target);

  const lampColor = new THREE.Color(0xffc46b);
  const glasses: { material: THREE.MeshStandardMaterial; fade: Fade }[] = [];

  const floors: Floor[] = building.map((plan, index) => {
    const group = new THREE.Group();
    world.add(group);
    const [ox, oz] = plan.origin;
    const X = (v: number) => v - ox - CENTER_X;
    const Z = (v: number) => v - oz - CENTER_Z;
    const solid: THREE.BufferGeometry[] = [];
    const caps: THREE.BufferGeometry[] = [];
    const glass: THREE.BufferGeometry[] = [];
    for (const wall of plan.walls) {
      const [a, b, c, d] = wall.slice(0, 4) as number[];
      const [x0, z0, x1, z1] = [X(a), Z(b), X(c), Z(d)];
      if (wall[4] === "g") {
        solid.push(boxAt(x0, z0, x1, z1, -1.5, 4), boxAt(x0, z0, x1, z1, 11, WALL));
        const thinX = x1 - x0 < z1 - z0;
        const inset = (thinX ? x1 - x0 : z1 - z0) * 0.35;
        glass.push(
          thinX
            ? boxAt(x0 + inset, z0, x1 - inset, z1, 4, 11)
            : boxAt(x0, z0 + inset, x1, z1 - inset, 4, 11)
        );
      } else {
        solid.push(boxAt(x0, z0, x1, z1, -1.5, WALL));
      }
      caps.push(boxAt(x0, z0, x1, z1, WALL, WALL + 0.5));
    }
    for (const [a, b, c, d] of plan.stairs) {
      const [x0, z0, x1, z1] = [X(a), Z(b), X(c), Z(d)];
      if (index === building.length - 1) continue;
      const alongZ = z1 - z0 > x1 - x0;
      const steps = 8;
      for (let i = 0; i < steps; i++) {
        const top = ((i + 1) / steps) * 8;
        const f0 = i / steps;
        const f1 = (i + 1) / steps;
        solid.push(
          alongZ
            ? boxAt(x0 + 0.4, z1 - (z1 - z0) * f1, x1 - 0.4, z1 - (z1 - z0) * f0, 0, top)
            : boxAt(x0 + (x1 - x0) * f0, z0 + 0.4, x0 + (x1 - x0) * f1, z1 - 0.4, 0, top)
        );
      }
    }
    const slabs = plan.slabs.map((points) => {
      const shape = new THREE.Shape(points.map(([x, z]) => new THREE.Vector2(X(x), -Z(z))));
      const g = new THREE.ExtrudeGeometry(shape, { depth: 1.5, bevelEnabled: false });
      g.rotateX(-Math.PI / 2);
      g.translate(0, -1.5, 0);
      return g;
    });

    const fades: Fade[] = [];
    const add = (
      geometries: THREE.BufferGeometry[],
      params: THREE.MeshStandardMaterialParameters,
      cast = true
    ) => {
      if (!geometries.length) return null;
      const flat = geometries.map((g) => (g.index ? g.toNonIndexed() : g));
      const material = new THREE.MeshStandardMaterial({ roughness: 0.9, ...params });
      const mesh = new THREE.Mesh(mergeGeometries(flat), material);
      mesh.castShadow = cast;
      mesh.receiveShadow = true;
      geometries.forEach((g) => g.dispose());
      flat.forEach((g) => g.dispose());
      group.add(mesh);
      fades.push({ material, base: params.opacity ?? 1 });
      return material;
    };
    add(slabs, { color: 0xefece4 });
    add(solid, { color: 0xffffff });
    add(caps, { color: 0x16233d });
    const glassMaterial = add(
      glass,
      { color: 0x9fc4dc, opacity: 0.45, transparent: true, roughness: 0.15, emissive: lampColor, emissiveIntensity: 0 },
      false
    );
    if (glassMaterial) glasses.push({ material: glassMaterial, fade: fades[fades.length - 1] });

    const floor: Floor = { group, fades, y: index * (WALL + 2), opacity: 1 };
    if (glassMaterial) glassMaterial.userData.floor = floor;
    return floor;
  });

  // Místnosti: barevná podlaha, nábytek podle kapacity a postavy, když je
  // obsazeno. Počet postav je jen znázornění, skutečný počet lidí appka nezná.
  const nodes: RoomNode[] = rooms.map((data) => {
    const floor = floors[data.floor];
    const plan = building[data.floor];
    const cx = (data.x / 100) * plan.size[0] - plan.origin[0] - CENTER_X;
    const cz = (data.y / 100) * plan.size[1] - plan.origin[1] - CENTER_Z;
    const w = (data.w / 100) * plan.size[0] - 1;
    const d = (data.h / 100) * plan.size[1] - 1;

    const color = new THREE.Color(COLORS.locked);
    const material = new THREE.MeshStandardMaterial({
      color,
      roughness: 0.7,
      emissive: color,
      emissiveIntensity: 0.2,
    });
    const pad = new THREE.Mesh(
      boxAt(cx - w / 2, cz - d / 2, cx + w / 2, cz + d / 2, 0.05, 0.9),
      material
    );
    pad.receiveShadow = true;
    floor.group.add(pad);
    floor.fades.push({ material, base: 1 });

    const wood: THREE.BufferGeometry[] = [];
    const bodies: THREE.BufferGeometry[] = [];
    const person = (x: number, z: number) => {
      const body = new THREE.CapsuleGeometry(1.15, 2.2, 3, 10);
      body.translate(x, 3.4, z);
      const head = new THREE.SphereGeometry(1.05, 12, 10);
      head.translate(x, 6.9, z);
      bodies.push(body, head);
    };
    const chair = (x: number, z: number) =>
      wood.push(boxAt(x - 1.1, z - 1.1, x + 1.1, z + 1.1, 0.9, 2.4));

    if (data.desk) {
      const long = Math.min(9, Math.max(w, d) * 0.7);
      const deep = Math.min(4.5, Math.min(w, d) * 0.42);
      const sideways = w >= d;
      const [tw, td] = sideways ? [long, deep] : [deep, long];
      const [sx, sz] = sideways ? [cx, cz + td / 2 + 1.6] : [cx - tw / 2 - 1.6, cz];
      wood.push(boxAt(cx - tw / 2, cz - td / 2, cx + tw / 2, cz + td / 2, 3.4, 4));
      wood.push(boxAt(cx - tw / 2, cz - td / 2, cx - tw / 2 + 0.6, cz + td / 2, 0.9, 3.4));
      wood.push(boxAt(cx + tw / 2 - 0.6, cz - td / 2, cx + tw / 2, cz + td / 2, 0.9, 3.4));
      chair(sx, sz);
      person(sx, sz);
    } else if (data.seats > 12) {
      // Sál: řady židlí proti čelní stěně.
      const cols = Math.ceil(Math.sqrt((data.seats * w) / d));
      const rows = Math.ceil(data.seats / cols);
      for (let i = 0; i < data.seats; i++) {
        const x = cx - w * 0.36 + (w * 0.72 * (i % cols)) / Math.max(1, cols - 1);
        const z = cz - d * 0.2 + (d * 0.56 * Math.floor(i / cols)) / Math.max(1, rows - 1);
        chair(x, z);
        if ((i * 7) % 3 !== 0) person(x, z);
      }
      wood.push(boxAt(cx - 5, cz - d * 0.4, cx + 5, cz - d * 0.4 + 2.5, 0.9, 4.2));
    } else {
      const sideways = w >= d;
      const long = Math.min(Math.max(w, d) * 0.55, 8 + data.seats * 2.2);
      const deep = Math.min(Math.min(w, d) * 0.3, 8);
      const [tw, td] = sideways ? [long, deep] : [deep, long];
      wood.push(boxAt(cx - tw / 2, cz - td / 2, cx + tw / 2, cz + td / 2, 3.2, 4));
      wood.push(boxAt(cx - tw / 6, cz - td / 6, cx + tw / 6, cz + td / 6, 0.9, 3.2));
      const perSide = Math.ceil(data.seats / 2);
      for (let i = 0; i < data.seats; i++) {
        const side = i % 2 ? 1 : -1;
        const along = -long / 2 + (long * (Math.floor(i / 2) + 0.5)) / perSide;
        const off = side * (deep / 2 + 2);
        const [x, z] = sideways ? [cx + along, cz + off] : [cx + off, cz + along];
        chair(x, z);
        person(x, z);
      }
    }
    const mesh = (parts: THREE.BufferGeometry[], params: THREE.MeshStandardMaterialParameters) => {
      const flat = parts.map((g) => (g.index ? g.toNonIndexed() : g));
      const m = new THREE.MeshStandardMaterial({ roughness: 0.8, ...params });
      const result = new THREE.Mesh(mergeGeometries(flat), m);
      parts.forEach((g) => g.dispose());
      flat.forEach((g) => g.dispose());
      result.castShadow = true;
      result.receiveShadow = true;
      floor.group.add(result);
      floor.fades.push({ material: m, base: 1 });
      return result;
    };
    mesh(wood, { color: 0xffffff });
    const people = bodies.length ? mesh(bodies, { color: 0x2b3245 }) : null;

    const hit = new THREE.Mesh(
      boxAt(cx - w / 2, cz - d / 2, cx + w / 2, cz + d / 2, 0, 8),
      new THREE.MeshBasicMaterial({ visible: false })
    );
    hit.userData.id = data.id;
    floor.group.add(hit);

    return { data, pad, people, color, glow: 0, presence: 0, hit, anchor: new THREE.Vector3(cx, 9, cz) };
  });

  // Podstavec, na který dopadá stín celé budovy.
  const ground = new THREE.Mesh(new THREE.CircleGeometry(460, 48), new THREE.ShadowMaterial({ opacity: GROUND_SHADOW }));
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -1.6;
  ground.receiveShadow = true;
  world.add(ground);

  let state: SceneState = { floor: null, at: Date.now(), focusId: null, status: {} };
  let width = 1;
  let height = 1;
  let yaw = START_YAW;
  let turn = 0;
  let velocity = 0;
  let dragging = false;
  let view = 175;
  let lookY = 15;
  let grounded = 1;
  let sunAngle = sunPosition(state.at);
  let settled = false;
  let frame = 0;
  let last = 0;
  let disposed = false;

  const targetY = (i: number) => {
    if (state.floor === null) return i * GAP;
    if (i === state.floor) return i * GAP;
    return i * GAP + (i > state.floor ? 70 : -40);
  };
  const targetOpacity = (i: number) => (state.floor === null || i === state.floor ? 1 : 0);

  function layout(dt: number): boolean {
    // Exponenciální dojezd: nezávisí na počtu snímků za sekundu.
    const k = !settled || reduced() ? 1 : 1 - Math.exp(-dt * 6.5);
    let moving = false;
    const step = (from: number, to: number, eps: number) => {
      if (Math.abs(to - from) < eps) return to;
      moving = true;
      return from + (to - from) * k;
    };

    floors.forEach((f, i) => {
      f.y = step(f.y, targetY(i), 0.05);
      f.opacity = step(f.opacity, targetOpacity(i), 0.005);
      f.group.position.y = f.y;
      f.group.visible = f.opacity > 0.02;
      for (const { material, base } of f.fades) {
        const opacity = base * f.opacity;
        const transparent = opacity < 0.995;
        if (material.transparent !== transparent) {
          material.transparent = transparent;
          material.needsUpdate = true;
        }
        material.opacity = opacity;
      }
    });

    for (const n of nodes) {
      const s = state.status[n.data.id] ?? { status: "locked" as const, dim: false };
      const focused = state.focusId === n.data.id;
      const target = new THREE.Color(COLORS[s.status]);
      if (s.dim && !focused) target.lerp(new THREE.Color(0xe6e4dc), 0.72);
      const away =
        Math.abs(target.r - n.color.r) + Math.abs(target.g - n.color.g) + Math.abs(target.b - n.color.b);
      if (away > 0.004) {
        n.color.lerp(target, k);
        moving = true;
      } else n.color.copy(target);
      n.glow = step(n.glow, focused ? 1 : 0, 0.005);
      n.presence = step(n.presence, s.status === "busy" || s.status === "mine" ? 1 : 0, 0.005);
      n.pad.material.color.copy(n.color);
      n.pad.material.emissive.copy(n.color);
      n.pad.material.emissiveIntensity = (s.dim ? 0.1 : 0.32) + n.glow * 0.5;
      n.pad.scale.y = 1 + n.glow * 2.2;
      if (n.people) {
        n.people.visible = n.presence > 0.02;
        n.people.scale.y = Math.max(0.01, n.presence);
      }
    }

    // Samotné patro je vytažené do vzduchu, stín na zemi by jen mátl.
    grounded = step(grounded, state.floor === null ? 1 : 0, 0.005);
    ground.material.opacity = GROUND_SHADOW * grounded;

    // Slunce podle vybraného času.
    const want = sunPosition(state.at);
    sunAngle = {
      altitude: step(sunAngle.altitude, want.altitude, 0.002),
      azimuth: step(sunAngle.azimuth, want.azimuth, 0.002),
    };
    const day = THREE.MathUtils.smoothstep(sunAngle.altitude, -0.14, 0.1);
    // I nízké zimní slunce svítí shora aspoň trochu, jinak by byl model ve stínu.
    const low = Math.max(0.5, sunAngle.altitude);
    const flat = Math.cos(low);
    sun.position.set(
      Math.sin(sunAngle.azimuth) * flat * 420,
      Math.sin(low) * 420 + 70,
      -Math.cos(sunAngle.azimuth) * flat * 420
    );
    sun.target.position.set(0, 70, 0);
    sun.intensity = 0.5 + day * 1.7;
    sun.color.set(0xffc58f).lerp(new THREE.Color(0xffffff), THREE.MathUtils.smoothstep(sunAngle.altitude, 0.05, 0.5));
    sky.intensity = 1.5 + day * 0.9;
    sky.color.set(0xa9b8e6).lerp(new THREE.Color(0xffffff), day);
    background.copy(NIGHT).lerp(DUSK, THREE.MathUtils.smoothstep(sunAngle.altitude, -0.12, 0.05));
    background.lerp(DAY, THREE.MathUtils.smoothstep(sunAngle.altitude, 0.05, 0.3));
    // Po setmění se v oknech rozsvítí.
    for (const g of glasses) {
      g.material.emissiveIntensity = (1 - day) * 1.5;
      g.fade.base = 0.45 + (1 - day) * 0.5;
      g.material.opacity = g.fade.base * g.material.userData.floor.opacity;
    }

    // Otáčení má setrvačnost a dojede do nejbližšího rohového pohledu, ze
    // kterého je vidět dovnitř. Zepředu naplocho by model nic neukázal.
    if (!dragging) {
      if (Math.abs(velocity) > 0.004 && !reduced()) {
        turn += velocity * dt * 60;
        velocity *= Math.exp(-dt * 4);
        moving = true;
      } else {
        velocity = 0;
        const quarter = Math.PI / 2;
        turn = step(turn, Math.round(turn / quarter) * quarter, 0.002);
      }
    }
    yaw = START_YAW + turn;

    const aspect = width / height;
    const whole = state.floor === null;
    // Polovina výšky záběru: musí se vejít do výšky i do šířky.
    const wide = 134 / aspect;
    view = step(view, whole ? Math.max(163, wide) : Math.max(88, wide), 0.1);
    lookY = step(lookY, whole ? GAP + 6 : (state.floor as number) * GAP + 4, 0.05);
    return moving;
  }

  const probe = new THREE.Vector3();
  function toScreen(v: THREE.Vector3, visible: boolean): ScreenPoint {
    v.project(camera);
    return { x: ((v.x + 1) / 2) * width, y: ((1 - v.y) / 2) * height, visible };
  }

  function draw(now: number) {
    frame = 0;
    if (disposed) return;
    const dt = Math.min(0.05, last ? (now - last) / 1000 : 0.016);
    const moving = layout(dt);
    settled = true;
    last = moving || dragging ? now : 0;

    const aspect = width / height;
    camera.left = -view * aspect;
    camera.right = view * aspect;
    camera.top = view;
    camera.bottom = -view;
    camera.updateProjectionMatrix();
    camera.position.set(
      Math.sin(yaw) * Math.cos(ELEVATION) * 700,
      Math.sin(ELEVATION) * 700 + lookY,
      Math.cos(yaw) * Math.cos(ELEVATION) * 700
    );
    camera.lookAt(0, lookY, 0);
    camera.updateMatrixWorld();
    renderer.render(scene, camera);
    onFrame(
      (id) => {
        const n = nodes.find((r) => r.data.id === id);
        if (!n) return { x: 0, y: 0, visible: false };
        const f = floors[n.data.floor];
        probe.copy(n.anchor);
        probe.y += f.y;
        return toScreen(probe, f.opacity > 0.6);
      },
      (i) => {
        // Štítek patra visí u levého rohu desky v aktuálním natočení.
        const side = 116;
        probe.set(-Math.cos(yaw) * side, floors[i].y, Math.sin(yaw) * side);
        return toScreen(probe, floors[i].opacity > 0.6);
      }
    );
    if (moving) invalidate();
  }

  function invalidate() {
    if (!frame && !disposed) frame = requestAnimationFrame(draw);
  }

  const ray = new THREE.Raycaster();
  return {
    update(next: SceneState) {
      state = next;
      invalidate();
    },
    resize(w: number, h: number) {
      width = Math.max(1, w);
      height = Math.max(1, h);
      renderer.setSize(width, height, false);
      invalidate();
    },
    drag(dx: number) {
      dragging = true;
      velocity = -dx * 0.008;
      turn += velocity;
      invalidate();
    },
    release() {
      dragging = false;
      last = 0;
      invalidate();
    },
    pick(x: number, y: number): string | null {
      ray.setFromCamera(new THREE.Vector2((x / width) * 2 - 1, 1 - (y / height) * 2), camera);
      const targets = nodes.filter((n) => floors[n.data.floor].opacity > 0.6).map((n) => n.hit);
      return ray.intersectObjects(targets, false)[0]?.object.userData.id ?? null;
    },
    dispose() {
      disposed = true;
      cancelAnimationFrame(frame);
      scene.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          o.geometry.dispose();
          (o.material as THREE.Material).dispose();
        }
      });
      sun.shadow.dispose();
      renderer.dispose();
    },
  };
}
