import * as THREE from "three";

/**
 * 玻璃部件替换（R1 烘焙房间）。
 *
 * 背景：交付包 GLB 把每个烘焙组合并成 1 个 mesh（材质与光照已烘进贴图），
 * 玻璃物体也被烘成了不透明表面（烘焙前 Blender 里专门把玻璃改成了
 * 不透明瓷白/湖水色，见 python/Room1/r1_floor_bowl_fix.py 的说明），
 * 所以窗户、鱼缸、机箱侧透在网页里看起来是实心的。
 *
 * 本模块在运行时把「应为透明玻璃」的三角形从烘焙组里拆出来，
 * 换成一块真正的透明玻璃材质；几何顶点原位复用（逐顶点重映射），
 * 物体的形状、位置、尺寸完全不变。
 *
 * 玻璃物体清单（权威依据：uv_group_probe.json 的逐物体材质名）：
 *   Monitor_Frame    MAT_Monitor_Screen_ScreenGlass   （默认不换，见下方说明）
 *   PC_Glass         MAT_PC_Case_PC_Glass_ClearGlass
 *   PC_Glass_Front   MAT_PC_Case_PC_Glass_Front_ClearGlass
 *   STL_Bowl         MAT_Stool_Fishbowl_STL_Bowl_ClearGlass   （鱼缸）
 *   STL_Water        MAT_Stool_Fishbowl_STL_Water_SoftWater
 *   WIN_Glass_Pane   MAT_Window_Clear_Transparent              （窗户）
 *
 * 三角形范围的推导（勿手改）：
 *   GLB 经 Draco 编码后不再保留「合并时的物体顺序」，
 *   所以范围是先在浏览器里按位置焊接顶点求连通分量，再用
 *   uv_group_probe.json 的逐物体世界包围盒换算到 GLB 局部坐标
 *   （Blender (x,y,z) → glTF (x, z, -y)）逐一比对得到：
 *   每段范围的三角形数与包围盒都与对应 Blender 物体吻合（误差 < 0.01）。
 *   6 段合计 1946 个三角形（默认启用 5 段共 1726 个）；运行时还会按 box 再做一次自检，
 *   万一将来换 GLB / Draco 解码器导致顺序变化，会跳过替换而不是错拆几何。
 *
 * 刻意不换的「疑似玻璃」（眼睛验收后确认，避免渲染异常）：
 *   - MONITOR 的屏幕玻璃 Monitor_Frame：其烘焙表面承载的正是屏幕画面，
 *     换透明后只剩后面的黑色显示层，屏幕会「熄灭」。故默认 enabled:false，
 *     想强制统一替换把该行改成 enabled:true 即可。
 *   - WIN_Blind_* / WIN_Cord* / WIN_Guide_Rail：材质同为 Clear_Transparent，
 *     但它们是百叶窗的帘片/吊绳/导轨等结构件，整体换玻璃会让窗户「消失」；
 *   - SL_*_Bulb_Glass：材质是 WarmGlow（自发光灯泡），换玻璃会丢掉灯串暖光。
 */

/**
 * gid → 玻璃部件。start/count 是 G2_S02 合并几何的三角形索引（Draco 解码后），
 * box 是对应 Blender 物体包围盒换算到 GLB 局部坐标后的 min/max，用于自检。
 */
const GLASS_PARTS = {
  G2_S02: [
    {
      name: "WIN_Glass_Pane", start: 512, count: 216,
      box: { min: [4.645, 0.8054, 0.443], max: [4.725, 3.7854, 2.723] },
    },
    {
      name: "STL_Water", start: 2604, count: 430,
      box: { min: [-3.971, -2.4371, -1.0991], max: [-2.757, -1.5034, 0.1149] },
    },
    {
      name: "STL_Bowl", start: 4465, count: 864,
      box: { min: [-4.0357, -2.5292, -1.1637], max: [-2.6924, -1.3135, 0.1796] },
    },
    {
      name: "PC_Glass_Front", start: 10904, count: 108,
      box: { min: [3.405, -0.307, -1.797], max: [4.345, 1.283, -1.782] },
    },
    {
      name: "PC_Glass", start: 11012, count: 108,
      box: { min: [3.365, -0.242, -4.13], max: [3.415, 1.218, -1.93] },
    },
    {
      name: "Monitor_Frame", start: 15088, count: 220, enabled: false,
      box: { min: [-0.2341, 0.7186, -3.7383], max: [2.8941, 2.7244, -3.4496] },
    },
  ],
};

/** 包围盒自检容差（GLB 局部坐标单位）。 */
const BOX_TOLERANCE = 0.05;

/**
 * 透明玻璃材质（菲涅尔边缘）：中心几乎全透、掠射角边缘变亮变实，
 * 让玻璃有「边缘感」而不依赖任何灯光（场景无灯是交付包硬约束）。
 * depthWrite=false 避免玻璃之间/玻璃与室内物体的深度遮挡异常；
 * 材质名保持 BAKED_ 前缀，room.validate() 的「缺材质」检查才不会误报。
 */
function createGlassMaterial() {
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uTint: { value: new THREE.Color(0.72, 0.88, 0.93) },
      uEdge: { value: new THREE.Color(0.93, 0.98, 1.0) },
    },
    vertexShader: /* glsl */ `
      varying vec3 vN;
      varying vec3 vV;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vN = normalize(normalMatrix * normal);
        vV = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uTint;
      uniform vec3 uEdge;
      varying vec3 vN;
      varying vec3 vV;
      void main() {
        float ndv = abs(dot(normalize(vN), normalize(vV)));
        float fresnel = pow(1.0 - ndv, 2.0);
        vec3 col = mix(uTint, uEdge, fresnel * 0.6);
        float alpha = mix(0.10, 0.55, fresnel);
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
  mat.name = "BAKED_GLASS";
  return mat;
}

/** 计算一段三角形的局部空间包围盒。 */
function rangeBox(geo, start, count) {
  const idx = geo.getIndex().array;
  const pos = geo.attributes.position.array;
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let t = start; t < start + count; t++) {
    for (let j = 0; j < 3; j++) {
      const v = idx[t * 3 + j];
      for (let a = 0; a < 3; a++) {
        const x = pos[v * 3 + a];
        if (x < min[a]) min[a] = x;
        if (x > max[a]) max[a] = x;
      }
    }
  }
  return { min, max };
}

/** 自检：范围对应的几何必须与 Blender 里该玻璃物体的包围盒一致。 */
function rangeMatches(box, expected) {
  for (let a = 0; a < 3; a++) {
    if (Math.abs(box.min[a] - expected.min[a]) > BOX_TOLERANCE) return false;
    if (Math.abs(box.max[a] - expected.max[a]) > BOX_TOLERANCE) return false;
  }
  return true;
}

/**
 * 从合并几何里拆出一个玻璃部件：把 [start,start+count) 的三角形顶点
 * 原位复制进新的紧凑 BufferGeometry（属性逐顶点拷贝重映射，
 * 浮点值与原几何完全一致，形状/位置/尺寸不变）。
 */
function extractGlassGeometry(geo, start, count) {
  const idx = geo.getIndex().array;
  const vertMap = new Map(); // 原顶点索引 → 玻璃几何内的顶点索引
  const glassIdx = [];
  for (let i = start * 3; i < (start + count) * 3; i++) {
    const v = idx[i];
    let m = vertMap.get(v);
    if (m === undefined) {
      m = vertMap.size;
      vertMap.set(v, m);
    }
    glassIdx.push(m);
  }

  const glassGeo = new THREE.BufferGeometry();
  for (const [name, attr] of Object.entries(geo.attributes)) {
    const itemSize = attr.itemSize;
    const src = attr.array;
    const out = new src.constructor(vertMap.size * itemSize);
    let k = 0;
    for (const v of vertMap.keys()) {
      for (let c = 0; c < itemSize; c++) out[k++] = src[v * itemSize + c];
    }
    glassGeo.setAttribute(name, new THREE.BufferAttribute(out, itemSize));
  }
  glassGeo.setIndex(glassIdx);
  glassGeo.computeBoundingSphere();
  return glassGeo;
}

/**
 * 把玻璃部件从烘焙组里拆出来并挂上透明玻璃材质。
 * @param {object} room createRoom() 返回的房间对象（root/records/…）
 * @returns {{ parts: Array<{gid,name,triangles}>, triangles: number, meshes: THREE.Mesh[] }}
 */
export function applyGlass(room) {
  const stats = { parts: [], triangles: 0, meshes: [] };
  const glassMat = createGlassMaterial();

  room.root.traverse((obj) => {
    if (!obj.isMesh) return;
    const gid = obj.userData.bake_group;
    const parts = gid && GLASS_PARTS[gid]?.filter((p) => p.enabled !== false);
    if (!parts?.length) return;

    const geo = obj.geometry;
    const index = geo.getIndex();
    if (!index) {
      console.warn("[homepage] 玻璃拆分需要索引几何，跳过：", obj.name);
      return;
    }
    const idx = index.array;
    const triTotal = idx.length / 3;

    // 只对自检通过的范围动手，避免范围失效时误删非玻璃几何。
    const active = parts.filter((p) => {
      if (p.start + p.count > triTotal) return false;
      const ok = rangeMatches(rangeBox(geo, p.start, p.count), p.box);
      if (!ok) console.warn("[homepage] 玻璃范围自检不通过，跳过：", gid, p.name);
      return ok;
    });
    if (!active.length) return;

    const isGlass = new Uint8Array(triTotal);
    for (const p of active) isGlass.fill(1, p.start, p.start + p.count);
    const removed = active.reduce((s, p) => s + p.count, 0);

    // 每个部件独立成 mesh（挂在原 mesh 下，继承同一变换）
    for (const p of active) {
      const glassGeo = extractGlassGeometry(geo, p.start, p.count);
      const glassMesh = new THREE.Mesh(glassGeo, glassMat);
      glassMesh.name = `GLASS_${p.name}`;
      glassMesh.castShadow = false;
      glassMesh.receiveShadow = false;
      obj.add(glassMesh);
      stats.parts.push({ gid, name: p.name, triangles: p.count });
      stats.triangles += p.count;
      stats.meshes.push(glassMesh);
    }

    // 不透明几何：一次剔除全部玻璃三角形（重建 index）
    const rest = new idx.constructor(idx.length - removed * 3);
    let w = 0;
    for (let t = 0; t < triTotal; t++) {
      if (isGlass[t]) continue;
      rest[w++] = idx[t * 3];
      rest[w++] = idx[t * 3 + 1];
      rest[w++] = idx[t * 3 + 2];
    }
    geo.setIndex(new THREE.BufferAttribute(rest, 1));
    geo.boundingSphere = null;
    geo.boundingBox = null;
    geo.computeBoundingSphere();
  });

  room.glass = stats;
  room.glassMeshes = stats.meshes;
  return stats;
}
