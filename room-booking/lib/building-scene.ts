import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import building from "@/lib/building.json";
import { INTERIOR, type Finish } from "@/lib/building-interior";
import { sunPosition } from "@/lib/sun";

// 3D model budovy. Zdi a okna jsou z půdorysu (building.json), schody a
// vybavení z building-interior.ts, místnosti z databáze. Kreslí se jen když se něco hýbe, ať nežere baterii.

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
  // Patro, na které někdo ukazuje. Trochu se nadzvedne.
  hoverFloor: number | null;
  status: Record<string, { status: SceneStatus; dim: boolean }>;
}

export interface ScreenPoint {
  x: number;
  y: number;
  visible: boolean;
}

const WALL = 13;
const CENTER_X = 91.2;
const CENTER_Z = -85.4;
const START_YAW = 0.62;
const WOOD = 0xd3ab82;
const GROUND_SHADOW = 0.16;

const COLORS: Record<SceneStatus, number> = {
  free: 0x1fa577,
  short: 0x8fcdb5,
  busy: 0x8b8f99,
  mine: 0xe31e24,
  locked: 0xcfd0d2,
};
const FLOOR = new THREE.Color(0xeee6d8);
const DAY = new THREE.Color(0xe6e6e1);
const DUSK = new THREE.Color(0xe3d3c8);
const NIGHT = new THREE.Color(0x222a40);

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
  // Posun do strany z pohledu kamery.
  side: number;
  opacity: number;
}

interface RoomNode {
  data: SceneRoom;
  pad: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  rim: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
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
    const interior = INTERIOR[index];
    const furniture: Record<Finish, THREE.BufferGeometry[]> = {
      white: solid,
      wood: [],
      dark: [],
      fabric: [],
      metal: [],
      floor: [],
    };
    for (const { x, from, to, y0, y1, steps } of interior.flights) {
      for (let i = 0; i < steps; i++) {
        const za = Z(from + ((to - from) * i) / steps);
        const zb = Z(from + ((to - from) * (i + 1)) / steps);
        const top = y0 + ((y1 - y0) * (i + 1)) / steps;
        solid.push(boxAt(X(x[0]), Math.min(za, zb), X(x[1]), Math.max(za, zb), Math.min(0, y0), top));
        // Dřevěný stupeň se světlou hranou, aby byly schody vidět i shora.
        furniture.wood.push(
          boxAt(X(x[0]) + 0.8, Math.min(za, zb) + 0.55, X(x[1]) - 0.8, Math.max(za, zb) - 0.55, top, top + 0.22)
        );
      }
    }
    for (const [x0, z0, x1, z1, y0, y1, finish] of interior.boxes)
      furniture[finish].push(boxAt(X(x0), Z(z0), X(x1), Z(z1), y0, y1));
    const slabs = plan.slabs.map((outline, i) => {
      const points = i === interior.stairSlab.index ? interior.stairSlab.shape : outline;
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
    add(slabs, { color: FLOOR });
    add(solid, { color: 0xffffff });
    add(caps, { color: 0x16233d });
    add(furniture.wood, { color: WOOD });
    add(furniture.floor, { color: FLOOR });
    add(furniture.dark, { color: 0x3a4154 });
    add(furniture.fabric, { color: 0x8a9cbd });
    add(furniture.metal, { color: 0xa9adb5, roughness: 0.4 });
    const glassMaterial = add(
      glass,
      { color: 0x9fc4dc, opacity: 0.45, transparent: true, roughness: 0.15, emissive: lampColor, emissiveIntensity: 0 },
      false
    );
    if (glassMaterial) glasses.push({ material: glassMaterial, fade: fades[fades.length - 1] });

    const floor: Floor = { group, fades, y: index * (WALL + 2), side: 0, opacity: 1 };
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
    // Obrys nese stav naplno, plocha je jen jemně zabarvená.
    const [rx0, rx1, rz0, rz1] = [cx - w / 2, cx + w / 2, cz - d / 2, cz + d / 2];
    const line = data.desk ? 0.7 : 1.2;
    const rim = new THREE.Mesh(
      mergeGeometries([
        boxAt(rx0, rz0, rx1, rz0 + line, 0, 1.3),
        boxAt(rx0, rz1 - line, rx1, rz1, 0, 1.3),
        boxAt(rx0, rz0 + line, rx0 + line, rz1 - line, 0, 1.3),
        boxAt(rx1 - line, rz0 + line, rx1, rz1 - line, 0, 1.3),
      ]),
      material.clone()
    );
    floor.group.add(pad, rim);
    floor.fades.push({ material, base: 1 }, { material: rim.material, base: 1 });

    const wood: THREE.BufferGeometry[] = [];
    const seats: THREE.BufferGeometry[] = [];
    const bodies: THREE.BufferGeometry[] = [];
    const person = (x: number, z: number) => {
      const body = new THREE.CapsuleGeometry(1.15, 2.2, 3, 10);
      body.translate(x, 3.4, z);
      const head = new THREE.SphereGeometry(1.05, 12, 10);
      head.translate(x, 6.9, z);
      bodies.push(body, head);
    };
    const chair = (x: number, z: number) =>
      seats.push(boxAt(x - 1.1, z - 1.1, x + 1.1, z + 1.1, 0.9, 2.4));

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
    mesh(wood, { color: WOOD });
    mesh(seats, { color: 0xf7f5f0 });
    const people = bodies.length ? mesh(bodies, { color: 0x2b3245 }) : null;

    const hit = new THREE.Mesh(
      boxAt(cx - w / 2, cz - d / 2, cx + w / 2, cz + d / 2, 0, 8),
      new THREE.MeshBasicMaterial({ visible: false })
    );
    hit.userData.id = data.id;
    floor.group.add(hit);

    return { data, pad, rim, people, color, glow: 0, presence: 0, hit, anchor: new THREE.Vector3(cx, 9, cz) };
  });

  // Popsaná místa, která se nerezervují (kuchyňka, posezení).
  const spots = new Map(
    INTERIOR.flatMap((interior, floor) =>
      interior.spots.map((s) => {
        const [ox, oz] = building[floor].origin;
        return [
          s.id,
          { floor, anchor: new THREE.Vector3(s.x - ox - CENTER_X, 7, s.z - oz - CENTER_Z) },
        ] as const;
      })
    )
  );

  // Podstavec, na který dopadá stín celé budovy.
  const ground = new THREE.Mesh(new THREE.CircleGeometry(460, 48), new THREE.ShadowMaterial({ opacity: GROUND_SHADOW }));
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -1.6;
  ground.receiveShadow = true;
  world.add(ground);

  let state: SceneState = { floor: null, at: Date.now(), focusId: null, hoverFloor: null, status: {} };
  let width = 1;
  let height = 1;
  let yaw = START_YAW;
  let turn = 0;
  let velocity = 0;
  let dragging = false;
  let view = 150;
  let lookY = 15;
  let elevation = 0.62;
  let grounded = 1;
  let sunAngle = sunPosition(state.at);
  let settled = false;
  let frame = 0;
  let last = 0;
  let disposed = false;

  // Na širokém plátně se patra rozestoupí i do strany, ať vyplní místo.
  const spread = () => THREE.MathUtils.clamp((width / height - 1) / 0.55, 0, 1);
  const gap = () => 66 - spread() * 14;
  const targetY = (i: number) => {
    const y = i * gap();
    if (state.floor === null) return y + (state.hoverFloor === i ? 5 : 0);
    if (i === state.floor) return y;
    return y + (i > state.floor ? 70 : -40);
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
      f.side = step(f.side, state.floor === null ? (i - 1) * spread() * 72 : 0, 0.05);
      f.group.position.set(Math.cos(yaw) * f.side, f.y, -Math.sin(yaw) * f.side);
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
      n.rim.material.color.copy(n.color);
      n.rim.material.emissive.copy(n.color);
      n.rim.material.emissiveIntensity = (s.dim ? 0.1 : 0.35) + n.glow * 0.4;
      n.pad.material.color.copy(n.color).lerp(FLOOR, 0.36 - n.glow * 0.3);
      n.pad.material.emissive.copy(n.color);
      n.pad.material.emissiveIntensity = (s.dim ? 0.05 : 0.16) + n.glow * 0.35;
      n.rim.scale.y = 1 + n.glow * 1.6;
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
    const day = THREE.MathUtils.smoothstep(sunAngle.altitude, -0.2, 0.02);
    // I nízké zimní slunce svítí shora aspoň trochu, jinak by byl model ve stínu.
    const low = Math.max(0.5, sunAngle.altitude);
    const flat = Math.cos(low);
    sun.position.set(
      Math.sin(sunAngle.azimuth) * flat * 420,
      Math.sin(low) * 420 + 70,
      -Math.cos(sunAngle.azimuth) * flat * 420
    );
    sun.target.position.set(0, 70, 0);
    sun.intensity = 0.5 + day * 1.45;
    sun.color.set(0xffc58f).lerp(new THREE.Color(0xffffff), THREE.MathUtils.smoothstep(sunAngle.altitude, 0.05, 0.5));
    sky.intensity = 1.5 + day * 0.9;
    sky.color.set(0xa9b8e6).lerp(new THREE.Color(0xffffff), day);
    background.copy(NIGHT).lerp(DUSK, THREE.MathUtils.smoothstep(sunAngle.altitude, -0.2, -0.1));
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
    // Polovina výšky záběru: musí se vejít do výšky i do šířky. Samotné patro
    // je vidět víc shora, ať vyplní plátno a jde číst jako půdorys.
    const s = spread();
    const tall = whole ? 92 + gap() * 0.814 : 104;
    const wide = (whole ? 128 + s * 72 : 128) / aspect;
    view = step(view, Math.max(tall, wide), 0.1);
    lookY = step(lookY, (whole ? gap() : (state.floor as number) * gap()) + 5, 0.05);
    elevation = step(elevation, whole ? 0.62 : 0.86, 0.001);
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
    // Vlevo zůstává místo na seznam pater.
    const room = view * aspect * 0.07;
    camera.left = -view * aspect - room;
    camera.right = view * aspect - room;
    camera.top = view;
    camera.bottom = -view;
    camera.updateProjectionMatrix();
    camera.position.set(
      Math.sin(yaw) * Math.cos(elevation) * 700,
      Math.sin(elevation) * 700 + lookY,
      Math.cos(yaw) * Math.cos(elevation) * 700
    );
    camera.lookAt(0, lookY, 0);
    camera.updateMatrixWorld();
    renderer.render(scene, camera);
    onFrame(
      (id) => {
        const n = nodes.find((r) => r.data.id === id);
        const spot = spots.get(id);
        if (!n && !spot) return { x: 0, y: 0, visible: false };
        const f = floors[n ? n.data.floor : (spot as { floor: number }).floor];
        probe.copy(n ? n.anchor : (spot as { anchor: THREE.Vector3 }).anchor);
        probe.add(f.group.position);
        return toScreen(probe, f.opacity > 0.6);
      },
      (i) => {
        // Kousek pod rohem patra, kde je vlevo volné místo.
        probe.set(0, floors[i].y - 32, 0);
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
    // Místnost pod kurzorem, jinak aspoň patro. Zeď před místností nevadí,
    // ale skrz horní patro se do spodního nekliká.
    pick(x: number, y: number): { room: string | null; floor: number | null } {
      ray.setFromCamera(new THREE.Vector2((x / width) * 2 - 1, 1 - (y / height) * 2), camera);
      const seen = floors.filter((f) => f.opacity > 0.6).map((f) => f.group);
      const hits = ray.intersectObjects(seen, true);
      if (!hits.length) return { room: null, floor: null };
      const group = hits[0].object.parent;
      const inRoom = hits.find((h) => h.object.parent === group && h.object.userData.id);
      return {
        room: inRoom?.object.userData.id ?? null,
        floor: floors.findIndex((f) => f.group === group),
      };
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
