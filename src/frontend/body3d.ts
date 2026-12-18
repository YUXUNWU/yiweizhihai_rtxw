// 3D 人体示意图：半透明磨砂质感人体 + 穴位投影到真实体表
// 坐标来自 src/shared/data.json 的示意标注（viewBox 0 0 200 420），非解剖精确定位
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

interface Marker {
  disc: THREE.Mesh;
  normal: THREE.Vector3;
  baseOpacity: number;
}

const FACE = new THREE.Vector3(0, 0, 1);

/** 磨砂玻璃质感：菲涅尔边缘发光，正面半透明 */
function glassMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uBase: { value: new THREE.Color(0x5fa8a6) },
      uRim: { value: new THREE.Color(0xf4ffff) },
      uOpacity: { value: 0.22 },
    },
    vertexShader: `
      varying vec3 vNormal; varying vec3 vView; varying float vY;
      void main() {
        vNormal = normalize(normalMatrix * normal);
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vView = normalize(-mv.xyz);
        vY = position.y;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      uniform vec3 uBase; uniform vec3 uRim; uniform float uOpacity;
      varying vec3 vNormal; varying vec3 vView; varying float vY;
      void main() {
        float f = pow(1.0 - abs(dot(normalize(vNormal), normalize(vView))), 2.0);
        float grad = 0.82 + 0.18 * smoothstep(-2.8, 2.5, vY);
        gl_FragColor = vec4(mix(uBase * grad, uRim, f), uOpacity + f * 0.55);
      }`,
    transparent: true,
    depthWrite: false,
    side: THREE.FrontSide,
  });
}

/** 两端圆润的胶囊段，避免球+圆柱拼接的关节感 */
function capsule(group: THREE.Group, a: THREE.Vector3, b: THREE.Vector3, r: number, mat: THREE.Material): THREE.Mesh {
  const dir = b.clone().sub(a);
  const len = dir.length();
  const mesh = new THREE.Mesh(new THREE.CapsuleGeometry(r, Math.max(0.02, len - r * 2), 6, 16), mat);
  mesh.position.copy(a).add(b).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  group.add(mesh);
  return mesh;
}

function sphere(group: THREE.Group, pos: [number, number, number], scale: [number, number, number], mat: THREE.Material): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 20), mat);
  m.position.set(...pos);
  m.scale.set(...scale);
  group.add(m);
  return m;
}

/** 生成平滑对称人体，返回场景节点与网格列表（后者用于体表射线投影） */
function buildBody(mat: THREE.Material): { group: THREE.Group; meshes: THREE.Mesh[] } {
  const g = new THREE.Group();
  const meshes: THREE.Mesh[] = [];
  const add = (m: THREE.Mesh) => { meshes.push(m); return m; };

  // 躯干：旋转体轮廓，从颈到骨盆一次成型，再压扁前后径
  const profile: [number, number][] = [
    [0.13, 1.92], [0.27, 1.78], [0.45, 1.62], [0.54, 1.42], [0.55, 1.16],
    [0.5, 0.86], [0.43, 0.56], [0.4, 0.28], [0.45, 0.02], [0.44, -0.22],
    [0.33, -0.45], [0.02, -0.56],
  ];
  const torso = new THREE.Mesh(new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), 48), mat);
  torso.scale.z = 0.66;
  g.add(torso); add(torso);

  add(sphere(g, [0, 2.3, 0], [0.3, 0.38, 0.29], mat));      // 头
  add(capsule(g, new THREE.Vector3(0, 1.72, 0), new THREE.Vector3(0, 2.02, 0), 0.14, mat)); // 颈

  for (const s of [-1, 1]) {
    add(capsule(g, new THREE.Vector3(s * 0.5, 1.5, 0), new THREE.Vector3(s * 0.73, 0.66, 0.02), 0.135, mat));
    add(capsule(g, new THREE.Vector3(s * 0.73, 0.66, 0.02), new THREE.Vector3(s * 0.84, -0.22, 0.06), 0.105, mat));
    add(sphere(g, [s * 0.85, -0.3, 0.08], [0.09, 0.13, 0.09], mat));  // 手
    add(capsule(g, new THREE.Vector3(s * 0.23, -0.45, 0), new THREE.Vector3(s * 0.29, -1.52, 0.015), 0.17, mat));
    add(capsule(g, new THREE.Vector3(s * 0.29, -1.52, 0.015), new THREE.Vector3(s * 0.31, -2.58, 0), 0.115, mat));
    add(sphere(g, [s * 0.31, -2.72, 0.13], [0.13, 0.09, 0.24], mat)); // 足
  }
  return { group: g, meshes };
}

/** 示意坐标 → 三维高度 */
const mapY = (y: number) => (210 - y) / 210 * 2.6;

/** 射线未命中体表时的兜底深度 */
function fallbackZ(px: number, py: number, front: boolean): number {
  const ax = Math.abs(px);
  let base = 0.3;
  if (py > 1.7) base = 0.26;
  else if (py > -0.4) base = 0.34;
  else if (py > -2.5) base = 0.28;
  if (ax > 0.6) base = 0.2;
  return (front ? 1 : -1) * (base * Math.max(0.25, 1 - (ax / 0.95) ** 2) + 0.03);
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

  const root = new THREE.Group();
  scene.add(root);
  const glass = glassMaterial();
  const { group: bodyGroup, meshes: bodyMeshes } = buildBody(glass);
  root.add(bodyGroup);
  root.updateMatrixWorld(true);

  const pedestal = new THREE.Mesh(
    new THREE.TorusGeometry(1.12, 0.008, 8, 72),
    new THREE.MeshBasicMaterial({ color: 0x7fb8b4, transparent: true, opacity: 0.42 }),
  );
  pedestal.rotation.x = Math.PI / 2;
  pedestal.position.y = -2.86;
  root.add(pedestal);

  let markerGroup = new THREE.Group();
  root.add(markerGroup);
  const markers: Marker[] = [];
  let hitMeshes: THREE.Mesh[] = [];
  let onSelect: (id: string) => void = () => {};
  let targetY = 0, targetX = 0, rotY = 0, rotX = 0, camZ = 9, alive = true, raf = 0;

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
    rotY += (targetY - rotY) * 0.12;
    rotX += (targetX - rotX) * 0.12;
    root.rotation.set(rotX, rotY, 0);
    root.updateMatrixWorld(true);
    camera.position.z = camZ;
    camera.updateMatrixWorld(true);

    // 背向观察者的穴位自动变淡，透明体表下依然有清晰的前后层次
    const camDir = new THREE.Vector3();
    camera.getWorldDirection(camDir);
    for (const m of markers) {
      const n = m.normal.clone().transformDirection(root.matrixWorld);
      const facing = n.dot(camDir.clone().negate());
      (m.disc.material as THREE.MeshBasicMaterial).opacity = m.baseOpacity * (0.22 + 0.78 * Math.max(0, facing));
    }
    renderer.render(scene, camera);
    raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);

  let downX = 0, downY = 0, lastX = 0, lastY = 0, dragging = false;
  const el = renderer.domElement;
  el.addEventListener('pointerdown', (e) => {
    downX = lastX = e.clientX; downY = lastY = e.clientY; dragging = true;
    el.setPointerCapture(e.pointerId);
  });
  el.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    targetY += (e.clientX - lastX) * 0.009;
    targetX = Math.max(-0.35, Math.min(0.35, targetX + (e.clientY - lastY) * 0.005));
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

  const clearMarkers = () => {
    markerGroup.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.geometry.dispose();
        (o.material as THREE.Material).dispose();
      }
    });
    root.remove(markerGroup);
    markerGroup = new THREE.Group();
    root.add(markerGroup);
    markers.length = 0;
    hitMeshes = [];
  };

  const raycaster = new THREE.Raycaster();
  /** 沿视线射线找到体表交点，让穴位真正贴在模型上 */
  const surfacePoint = (x: number, y: number, front: boolean): { pos: THREE.Vector3; normal: THREE.Vector3 } => {
    const dir = new THREE.Vector3(0, 0, front ? -1 : 1);
    raycaster.set(new THREE.Vector3(x, y, front ? 6 : -6), dir);
    const hit = raycaster.intersectObjects(bodyMeshes, false)[0];
    if (!hit) return { pos: new THREE.Vector3(x, y, fallbackZ(x, y, front)), normal: new THREE.Vector3(0, 0, front ? 1 : -1) };
    const normal = hit.face ? hit.face.normal.clone().transformDirection(hit.object.matrixWorld).normalize() : dir.clone().negate();
    return { pos: hit.point.clone().addScaledVector(normal, 0.012), normal };
  };

  return {
    update(acupoints, _view, opts) {
      clearMarkers();
      onSelect = opts.onSelect;
      const colors = new Map(opts.meridians.map((m) => [m.id, m.color]));
      const hi = new Set(opts.highlight);
      const fav = new Set(opts.favorites);
      let count = 0;

      for (const a of acupoints) {
        const px = (a.x - 100) / 100 * 0.95;
        const py = mapY(a.y);
        const xs = a.side === 'mid' ? [px] : [px, -px];
        const dim = Boolean(opts.filterMeridian && a.meridian_id !== opts.filterMeridian);
        const faded = hi.size > 0 && !hi.has(a.id);
        const active = hi.has(a.id);
        const baseOpacity = dim ? 0.12 : faded ? 0.3 : 1;
        const color = new THREE.Color(colors.get(a.meridian_id) ?? '#888888');

        for (const x of xs) {
          const { pos, normal } = surfacePoint(x, py, a.view === 'front');
          const orient = new THREE.Quaternion().setFromUnitVectors(FACE, normal);

          // 贴在体表的圆形标记 + 中心亮点，替代悬浮小球
          const disc = new THREE.Mesh(
            new THREE.CircleGeometry(active ? 0.055 : 0.04, 20),
            new THREE.MeshBasicMaterial({ color, transparent: true, opacity: baseOpacity, depthWrite: false, side: THREE.DoubleSide }),
          );
          disc.position.copy(pos);
          disc.quaternion.copy(orient);
          markerGroup.add(disc);
          markers.push({ disc, normal, baseOpacity });

          const core = new THREE.Mesh(
            new THREE.SphereGeometry(0.016, 10, 8),
            new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: baseOpacity, depthWrite: false }),
          );
          core.position.copy(pos).addScaledVector(normal, 0.008);
          markerGroup.add(core);

          if (active && !dim) {
            const halo = new THREE.Mesh(
              new THREE.RingGeometry(0.075, 0.094, 28),
              new THREE.MeshBasicMaterial({ color: 0xe0545c, transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide }),
            );
            halo.position.copy(pos).addScaledVector(normal, 0.004);
            halo.quaternion.copy(orient);
            markerGroup.add(halo);
          }
          if (fav.has(a.id) && !dim) {
            const star = new THREE.Mesh(
              new THREE.RingGeometry(0.056, 0.068, 20),
              new THREE.MeshBasicMaterial({ color: 0xe8b84b, transparent: true, opacity: 0.9, depthWrite: false, side: THREE.DoubleSide }),
            );
            star.position.copy(pos).addScaledVector(normal, 0.006);
            star.quaternion.copy(orient);
            markerGroup.add(star);
          }

          // 透明命中区，保证小圆点也容易点中
          const hit = new THREE.Mesh(
            new THREE.SphereGeometry(0.075, 8, 6),
            new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }),
          );
          hit.position.copy(pos);
          hit.userData.id = a.id;
          markerGroup.add(hit);
          if (!dim) hitMeshes.push(hit);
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
      clearMarkers();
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
