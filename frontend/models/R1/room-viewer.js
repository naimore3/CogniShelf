/**
 * room-viewer.js — 烘焙贴图房间的 three.js 接入模块（零构建、单文件、无外部依赖）
 *
 * 设计目的：把「GLB 只存几何 + 外置 WebP 存光照」这条链路的六个坑，全部封在这里，
 * 让调用方（人或 AI）只需要三行代码，不可能踩到 flipY / 色彩空间 / 色调映射 / 共享材质。
 *
 * 六个坑（本模块内部已处理，调用方不需要知道，但别绕过它手写）：
 *   1. 贴图必须 flipY = false        —— glTF 的 UV 原点在左上，three 默认在左下
 *   2. 贴图必须 SRGBColorSpace       —— 烘焙图是 sRGB 编码，线性读会整体发灰
 *   3. 必须 toneMapped = false       —— 否则 Filmic/ACES 会把已烘好的像素再压一遍
 *   4. 必须按 gid 共享材质           —— 否则 19 组变成 19 份贴图上传 + 19 倍显存
 *   5. 蓝色通道别当 alpha 用          —— 本资产无透明通道，alpha 位是垃圾数据
 *   6. 不要重新打光                 —— 光照已经在图里，再加灯只会二次照亮
 *
 * 用法：
 *   import { createRoom } from './assets/room-viewer.js';
 *   const room = await createRoom({ THREE, GLTFLoader, DRACOLoader, scene, renderer });
 *   room.applyCamera(camera);
 *
 * API 见 docs/AI-INTEGRATION.md
 */

const SCHEMA = 'baked-room/1';

function fail(msg) { throw new Error('[room-viewer] ' + msg); }

/** 从 GLB 载入后的对象树里找出烘焙组标识（导出时写在 node.extras.bake_group） */
function gidOf(obj) {
  const ud = obj.userData || {};
  if (ud.bake_group) return String(ud.bake_group);
  // 兼容 Blender 导出把 extras 塞进 userData.meta 的情况
  if (ud.meta && ud.meta.bake_group) return String(ud.meta.bake_group);
  return '';
}

export async function createRoom(opts = {}) {
  const {
    THREE, GLTFLoader, DRACOLoader,
    scene = null,
    renderer = null,
    camera = null,
    anisotropy = 8,
    maxEdge = 0,
    side = 'double',
  } = opts;

  if (!THREE) fail('必须通过 opts.THREE 传入 three 命名空间（避免与宿主版本冲突）');
  if (!GLTFLoader) fail('必须通过 opts.GLTFLoader 传入 GLTFLoader');

  const baseUrl = opts.baseUrl || new URL('./', import.meta.url).href;
  const manifestUrl = opts.manifestUrl || (baseUrl + 'manifest.json');
  const dracoPath = opts.dracoPath || (baseUrl + 'draco/');

  // ── 1. manifest ────────────────────────────────────────────────
  const mres = await fetch(manifestUrl);
  if (!mres.ok) fail(`读不到 manifest：${manifestUrl}（HTTP ${mres.status}）`);
  const manifest = await mres.json();
  if (manifest.schema !== SCHEMA) {
    console.warn(`[room-viewer] manifest schema 是 ${manifest.schema}，期望 ${SCHEMA}，仍尝试继续`);
  }

  const texUrl = (g) => (opts.textureDir || (baseUrl + 'textures/')) + g.texture;

  // ── 2. 几何（Draco）───────────────────────────────────────────
  const loader = new GLTFLoader();
  if (manifest.compression === 'draco') {
    if (!DRACOLoader) fail('该 GLB 用了 Draco 压缩，必须传入 DRACOLoader');
    const draco = new DRACOLoader();
    draco.setDecoderPath(dracoPath);
    loader.setDRACOLoader(draco);
  }
  const gltf = await loader.loadAsync(baseUrl + (manifest.glb || 'R1.glb'));
  const root = gltf.scene || gltf.scenes[0];
  if (!root) fail('GLB 里没有 scene');

  // ── 3. 贴图 ───────────────────────────────────────────────────
  const texLoader = new THREE.TextureLoader();
  const maxAniso = renderer && renderer.capabilities
    ? renderer.capabilities.getMaxAnisotropy() : 0;
  const aniso = maxAniso ? Math.min(anisotropy, maxAniso) : anisotropy;

  const textures = new Map();
  const records = [];

  function loadTexture(g) {
    if (textures.has(g.gid)) return Promise.resolve(textures.get(g.gid));
    return texLoader.loadAsync(texUrl(g)).then((t) => {
      t.flipY = false;                                  // 坑 1
      t.colorSpace = THREE.SRGBColorSpace;              // 坑 2
      t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;    // 图集边缘不重复采样
      t.minFilter = THREE.LinearMipmapLinearFilter;
      t.magFilter = THREE.LinearFilter;
      t.generateMipmaps = true;
      t.anisotropy = aniso;
      t.needsUpdate = true;
      textures.set(g.gid, t);
      return t;
    });
  }

  // 先把所有贴图并行拉下来（19 张并发，浏览器会自动排队）
  await Promise.all(manifest.groups.map(loadTexture));

  // ── 4. 材质：按 gid 共享（坑 4）────────────────────────────────
  const materialSide = side === 'front' ? THREE.FrontSide
    : side === 'back' ? THREE.BackSide : THREE.DoubleSide;

  const materials = new Map();
  function materialFor(gid) {
    if (materials.has(gid)) return materials.get(gid);
    const mat = new THREE.MeshBasicMaterial({
      map: textures.get(gid),
      side: materialSide,
      transparent: false,   // 坑 5：无 alpha 通道
      toneMapped: false,    // 坑 3
    });
    mat.name = 'BAKED_' + gid;
    materials.set(gid, mat);
    return mat;
  }

  const missing = [];
  root.traverse((obj) => {
    if (!obj.isMesh) return;
    const gid = gidOf(obj);
    if (!gid || !textures.has(gid)) { missing.push(obj.name || '(unnamed)'); return; }
    obj.material = materialFor(gid);
    // 不要 castShadow / receiveShadow：贴图里已经有阴影
    obj.castShadow = false;
    obj.receiveShadow = false;
  });

  if (missing.length) {
    console.warn(`[room-viewer] ${missing.length} 个 mesh 找不到 bake_group 或贴图，已跳过：`, missing.slice(0, 5));
  }

  // ── 5. 按组的统计 ─────────────────────────────────────────────
  const byGid = new Map();
  root.traverse((obj) => {
    if (!obj.isMesh) return;
    const gid = gidOf(obj);
    if (!gid) return;
    const tri = obj.geometry.index ? obj.geometry.index.count / 3
      : obj.geometry.attributes.position.count / 3;
    const r = byGid.get(gid) || { gid, meshes: 0, triangles: 0 };
    r.meshes += 1;
    r.triangles += tri;
    byGid.set(gid, r);
  });
  for (const [gid, r] of byGid) {
    records.push({
      gid,
      name: manifest.groups.find((g) => g.gid === gid)?.name || gid,
      material: materials.get(gid),
      meshes: r.meshes,
      triangles: Math.round(r.triangles),
    });
  }

  // ── 6. 可选：降档（移动端）──────────────────────────────────
  let downscaleInfo = null;
  if (maxEdge > 0) {
    let savedPx = 0;
    for (const [gid, t] of textures) {
      const w = t.image.width, h = t.image.height;
      if (Math.max(w, h) <= maxEdge) continue;
      const s = maxEdge / Math.max(w, h);
      const bmp = await createImageBitmap(t.image, {
        resizeWidth: Math.round(w * s),
        resizeHeight: Math.round(h * s),
        resizeQuality: 'high',
        colorSpaceConversion: 'none',
      });
      t.image.close?.();
      t.image = bmp;
      t.needsUpdate = true;
      savedPx += w * h - bmp.width * bmp.height;
    }
    downscaleInfo = { maxEdge, savedPx };
  }

  // ── 7. 挂到场景 + 相机 ────────────────────────────────────────
  if (scene) scene.add(root);
  if (camera && manifest.scene) applyCamera(camera);

  function applyCamera(cam) {
    const s = manifest.scene;
    if (!s) return cam;
    if (s.position) cam.position.fromArray(s.position);
    if (s.up) cam.up.fromArray(s.up);
    if (s.fov) { cam.fov = s.fov; cam.updateProjectionMatrix(); }
    if (s.target && cam.lookAt) {
      cam.lookAt(new THREE.Vector3().fromArray(s.target));
    }
    return cam;
  }

  // texturePx 必须按「实际生效的贴图尺寸」重算：maxEdge 降档后 image 已换成缩略位图，
  // 若继续读 manifest 会一直报未降档的数字（实测 maxedge=1024 仍报 141.3 MB）。
  let livePx = 0;
  for (const [, t] of textures) {
    const img = t.image;
    if (img) livePx += (img.width || 0) * (img.height || 0);
  }
  const MIP_FACTOR = 4 / 3; // RGBA8 + 完整 mip 链 ≈ 1.333×
  const stats = {
    groups: records.length,
    meshes: records.reduce((s, r) => s + r.meshes, 0),
    triangles: records.reduce((s, r) => s + r.triangles, 0),
    textures: textures.size,
    texturePx: livePx,
    texturePxDeclared: manifest.stats ? manifest.stats.texturePx : 0,
    vramMB: Math.round((livePx * 4 * MIP_FACTOR) / 1048576 * 10) / 10,
    downscaled: downscaleInfo,
  };

  return {
    root,
    records,
    textures,
    materials,
    manifest,
    stats,
    camera: manifest.scene,
    applyCamera,
    /** 契约自检：分组齐全 / 贴图齐全 / 无缺材质 */
    validate() {
      const problems = [];
      for (const g of manifest.groups) {
        if (!textures.has(g.gid)) problems.push(`缺贴图 ${g.gid}`);
      }
      let unbound = 0;
      root.traverse((o) => {
        if (o.isMesh && !(o.material && o.material.name && o.material.name.startsWith('BAKED_'))) unbound++;
      });
      if (unbound) problems.push(`${unbound} 个 mesh 未绑定烘焙材质`);
      return { ok: problems.length === 0, problems };
    },
    dispose() {
      for (const t of textures.values()) { t.dispose(); t.image?.close?.(); }
      for (const m of materials.values()) m.dispose();
      if (root.parent) root.parent.remove(root);
      root.traverse((o) => { if (o.isMesh) o.geometry?.dispose?.(); });
      textures.clear();
      materials.clear();
    },
  };
}

export default { createRoom };
