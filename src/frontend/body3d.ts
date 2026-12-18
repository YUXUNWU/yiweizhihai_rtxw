// 可旋转的 3D 人体示意图：程序化生成人体轮廓，把穴位按前后深度贴到体表
// 坐标仍是 src/shared/data.json 的示意坐标（viewBox 0 0 200 420），非解剖精确定位
import * as THREE from 'three';
import type { Acupoint, Meridian } from './types';
import type { PointOptions } from './body';

type View = 'front' | 'back';

export interface Body3D {
  update(points: Acupoint[], view: View, opts: PointOptions): number;
  setView(view: View): void;
  setZoom(zoom: number): void;
  dispose(): void;
}

const BODY_COLOR = 0xe9dcc4;

function limb(group: THREE.Group, a: THREE.Vector3, b: THREE.Vector3, ra: number, rb: number, mat: THREE.Material): void {
  const dir = b.clone().sub(a);
  const len = dir.length();
  const cyl = new THREE.Mesh(new THREE.CylinderGeometry(rb, ra, len, 14, 1), mat);
  cyl.position.copy(a).add(b).multiplyScalar(0.5);
  cyl.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
  group.add(cyl);
  for (const [p, r] of [[a, ra], [b, rb]] as const) {
    const joint = new THREE.Mesh(new THREE.SphereGeometry(r, 14, 10), mat);
    joint.position.copy(p);
    group.add(joint);
  }
}

function ellipsoid(group: THREE.Group, pos: [number, number, number], scale: [number, number, number], mat: THREE.Material): void {
  const m = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 16), mat);
  m.position.set(...pos);
  m.scale.set(...scale);
  group.add(m);
}

/** 生成对称人体，返回可整体旋转的 Group */
function buildBody(mat: THREE.Material): THREE.Group {
  const g = new THREE.Group();
  ellipsoid(g, [0, 2.24, 0], [0.31, 0.4, 0.3], mat);          // 头
  ellipsoid(g, [0, 1.82, 0], [0.15, 0.2, 0.15], mat);         // 颈
  ellipsoid(g, [0, 1.22, 0], [0.56, 0.62, 0.33], mat);        // 胸
  ellipsoid(g, [0, 0.5, 0], [0.46, 0.42, 0.29], mat);         // 上腹
  ellipsoid(g, [0, -0.14, 0], [0.44, 0.35, 0.29], mat);       // 骨盆

  for (const s of [-1, 1]) {
    limb(g, new THREE.Vector3(s * 0.54, 1.48, 0), new THREE.Vector3(s * 0.76, 0.62, 0.02), 0.15, 0.12, mat);
    limb(g, new THREE.Vector3(s * 0.76, 0.62, 0.02), new THREE.Vector3(s * 0.87, -0.2, 0.06), 0.12, 0.085, mat);
    limb(g, new THREE.Vector3(s * 0.24, -0.34, 0), new THREE.Vector3(s * 0.3, -1.5, 0.015), 0.19, 0.13, mat);
    limb(g, new THREE.Vector3(s * 0.3, -1.5, 0.015), new THREE.Vector3(s * 0.32, -2.6, 0), 0.13, 0.075, mat);
    ellipsoid(g, [s * 0.32, -2.76, 0.12], [0.13, 0.09, 0.25], mat); // 足
  }
  return g;
}

/** 把示意坐标映射到体表深度：前 view 为正 z，后 view 为负 z，随横向位置收拢 */
function surfaceZ(px: number, py: number, front: boolean): number {
  const ax = Math.abs(px);
  let base = 0.3;
  if (py > 1.7) base = 0.27;
  else if (py > -0.35) base = 0.36;
  else if (py > -2.55) base = 0.3;
  else base = 0.22;
  if (ax > 0.6) base = 0.24; // 手臂
  const curve = Math.max(0.22, 1 - (ax / 0.95) ** 2);
  return (front ? 1 : -1) * (base * curve + 0.04);
}

/**
 * 创建 3D 人体视图。WebGL 不可用时返回 null，调用方回退到 2D SVG。
 */
export function createBody3D(container: HTMLElement): Body3D | null {
  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' });
  } catch {
    return null;
  }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setClearColor(0x000000, 0);
  renderer.domElement.className = 'body-canvas';
  renderer.domElement.style.touchAction = 'none';
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 100);
  camera.position.set(0, 0, 9);
  scene.add(new THREE.HemisphereLight(0xfff6e6, 0x9c8b74, 2.1));
  const key = new THREE.DirectionalLight(0xffffff, 1.5);
  key.position.set(2.5, 4, 6);
  scene.add(key);
  const rim = new THREE.DirectionalLight(0xffd9b0, 0.75);
  rim.position.set(-3, 1, -5);
  scene.add(rim);

  const root = new THREE.Group();
  scene.add(root);
  const skin = new THREE.MeshStandardMaterial({ color: BODY_COLOR, roughness: 0.82, metalness: 0.02 });
  root.add(buildBody(skin));

  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(1.15, 0.012, 8, 64),
    new THREE.MeshBasicMaterial({ color: 0xb9a486, transparent: true, opacity: 0.5 }),
  );
  ring.rotation.x = Math.PI / 2;
  ring.position.y = -2.92;
  root.add(ring);

  let pointsGroup = new THREE.Group();
  root.add(pointsGroup);
  let hitMeshes: THREE.Mesh[] = [];
  let halos: { mesh: THREE.Mesh; base: number }[] = [];
  let onSelect: (id: string) => void = () => {};
  let targetY = 0, targetX = 0, rotY = 0, rotX = 0;
  let camZ = 9, alive = true;
  let raf = 0;

  const resize = () => {
    const w = container.clientWidth || 320;
    const h = Math.max(380, Math.min(container.clientWidth * 1.9, window.innerHeight * 0.7));
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  };
  resize();
  const ro = new ResizeObserver(resize);
  ro.observe(container);

  const tick = () => {
    if (!alive) return;
    rotY += (targetY - rotY) * 0.14;
    rotX += (targetX - rotX) * 0.14;
    root.rotation.set(rotX, rotY, 0);
    camera.position.z = camZ;
    const t = performance.now() / 1000;
    for (const h of halos) h.mesh.scale.setScalar(h.base * (1 + 0.18 * Math.sin(t * 3.6)));
    renderer.render(scene, camera);
    raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);

  // 拖拽旋转（区分点击与拖动）
  let downX = 0, downY = 0, lastX = 0, lastY = 0, dragging = false;
  const el = renderer.domElement;
  el.addEventListener('pointerdown', (e) => {
    downX = lastX = e.clientX; downY = lastY = e.clientY; dragging = true;
    el.setPointerCapture(e.pointerId);
  });
  el.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    targetY += (e.clientX - lastX) * 0.009;
    targetX = Math.max(-0.38, Math.min(0.38, targetX + (e.clientY - lastY) * 0.006));
    lastX = e.clientX; lastY = e.clientY;
  });
  el.addEventListener('pointerup', (e) => {
    dragging = false;
    if (Math.hypot(e.clientX - downX, e.clientY - downY) > 6) return;
    const rect = el.getBoundingClientRect();
    const pointer = new THREE.Vector2(
      ((e.clientX - rect.left) / rect.width) * 2 - 1,
      -((e.clientY - rect.top) / rect.height) * 2 + 1,
    );
    const ray = new THREE.Raycaster();
    ray.setFromCamera(pointer, camera);
    const hit = ray.intersectObjects(hitMeshes, false)[0];
    if (hit?.object.userData.id) onSelect(hit.object.userData.id as string);
  });
  el.addEventListener('pointercancel', () => { dragging = false; });
  el.addEventListener('wheel', (e) => {
    e.preventDefault();
    camZ = Math.max(6, Math.min(13, camZ + Math.sign(e.deltaY) * 0.6));
  }, { passive: false });

  const clearPoints = () => {
    pointsGroup.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.geometry.dispose();
        (o.material as THREE.Material).dispose();
      }
    });
    root.remove(pointsGroup);
    pointsGroup = new THREE.Group();
    root.add(pointsGroup);
    hitMeshes = [];
    halos = [];
  };

  return {
    update(acupoints, view, opts) {
      clearPoints();
      onSelect = opts.onSelect;
      const colors = new Map(opts.meridians.map((m) => [m.id, m.color]));
      const hi = new Set(opts.highlight);
      const fav = new Set(opts.favorites);
      let count = 0;

      for (const a of acupoints) {
        const px = (a.x - 100) / 100 * 0.95;
        const py = (210 - a.y) / 210 * 2.6;
        const xs = a.side === 'mid' ? [px] : [px, -px];
        const dim = Boolean(opts.filterMeridian && a.meridian_id !== opts.filterMeridian);
        const faded = hi.size > 0 && !hi.has(a.id);
        const active = hi.has(a.id);
        const opacity = dim ? 0.12 : faded ? 0.34 : 1;
        const color = new THREE.Color(colors.get(a.meridian_id) ?? '#888888');

        for (const x of xs) {
          const z = surfaceZ(x, py, a.view === 'front');
          const material = new THREE.MeshBasicMaterial({ color, transparent: opacity < 1, opacity, depthWrite: opacity === 1 });
          const dot = new THREE.Mesh(new THREE.SphereGeometry(active ? 0.058 : 0.043, 12, 10), material);
          dot.position.set(x, py, z);
          dot.userData.id = a.id;
          pointsGroup.add(dot);
          if (!dim) hitMeshes.push(dot);

          if (active && !dim) {
            const halo = new THREE.Mesh(
              new THREE.SphereGeometry(0.1, 12, 10),
              new THREE.MeshBasicMaterial({ color: 0xd0475c, transparent: true, opacity: 0.32, depthWrite: false }),
            );
            halo.position.copy(dot.position);
            pointsGroup.add(halo);
            halos.push({ mesh: halo, base: 1 });
          }
          if (fav.has(a.id) && !dim) {
            const star = new THREE.Mesh(
              new THREE.SphereGeometry(0.077, 10, 8),
              new THREE.MeshBasicMaterial({ color: 0xd9a441, wireframe: true, transparent: true, opacity: 0.75 }),
            );
            star.position.copy(dot.position);
            pointsGroup.add(star);
          }
          count++;
        }
      }
      return count;
    },
    setView(v) {
      targetY = v === 'front' ? 0 : Math.PI;
      targetX = 0;
    },
    setZoom(z) {
      camZ = 9 - (Math.max(1, Math.min(2, z)) - 1) * 3;
    },
    dispose() {
      alive = false;
      cancelAnimationFrame(raf);
      ro.disconnect();
      clearPoints();
      scene.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          o.geometry.dispose();
          (o.material as THREE.Material).dispose();
        }
      });
      renderer.dispose();
      renderer.domElement.remove();
    },
  };
}
