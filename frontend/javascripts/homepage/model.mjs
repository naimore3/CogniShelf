/* R1 烘焙房间：模型加载与运行时修复的唯一入口。

   GLB 只存几何（Draco 压缩），光照与颜色烘在 models/R1/textures/*.webp 里。
   资源契约（不绕过、不手写）：
     - 贴图 flipY=false、colorSpace=sRGB、toneMapped=false
     - 按 bake_group 共享材质（19 组不重复上传贴图）
     - 不加灯 / 不开 toneMapping / 不开 shadow；提亮用材质 color 乘子（AMBIENT_BOOST）
   加载后就地做三处修复，都不改几何、不改资源文件：
     - applyGlass：窗玻璃/鱼缸/机箱侧透被烘成不透明，拆出三角形换真透明材质
     - fixDouyinSign：抖音立牌竖杆烘成纯黑，重涂同一张贴图的纹素
     - fixWindowAndScreen：窗洞黑带与显示器屏幕，同一手法重涂
*/

import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { DRACOLoader } from "three/addons/loaders/DRACOLoader.js";

const BASE_URL = new URL("../../models/R1/", import.meta.url).href;
const DRACO_URL = new URL("./draco/", import.meta.url).href;

/** 归一化后模型的最大边长（世界单位），便于自转取景。 */
const TARGET_SIZE = 2.6;
/** 各向异性上限，three 上传时会再按设备能力裁剪。 */
const MAX_ANISOTROPY = 8;
/**
 * 等效「环境光」增益：烘焙材质是 unlit 的 MeshBasicMaterial，真正的灯对它
 * 不起作用，且场景契约禁止加灯。把材质 color 乘子设为 >1，片元里 texel*color
 * 即均匀提亮——不改贴图明暗关系。只作用于烘焙材质，玻璃不参与。
 */
const AMBIENT_BOOST = 1.3;

/* ── 1. 加载 ────────────────────────────────────────────────── */

/** 读 manifest → 拉几何与 19 张贴图 → 按 bake_group 绑定共享材质。 */
async function loadRoom() {
  const manifest = await (await fetch(BASE_URL + "manifest.json")).json();

  const draco = new DRACOLoader();
  draco.setDecoderPath(DRACO_URL);
  const loader = new GLTFLoader();
  loader.setDRACOLoader(draco);
  const { scene: root } = await loader.loadAsync(BASE_URL + "R1.glb");
  draco.dispose();

  const materials = new Map();
  const textureLoader = new THREE.TextureLoader();

  await Promise.all(
    manifest.groups.map(async ({ gid, texture: file }) => {
      const texture = await textureLoader.loadAsync(BASE_URL + "textures/" + file);
      texture.flipY = false; // glTF 的 UV 原点在左上
      texture.colorSpace = THREE.SRGBColorSpace; // 烘焙图是 sRGB 编码
      texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping;
      texture.anisotropy = MAX_ANISOTROPY;
      texture.needsUpdate = true;

      const material = new THREE.MeshBasicMaterial({
        map: texture,
        side: THREE.DoubleSide,
        toneMapped: false,
      });
      material.name = "BAKED_" + gid;
      materials.set(gid, material);
    }),
  );

  root.traverse((obj) => {
    if (obj.isMesh) obj.material = materials.get(obj.userData.bake_group);
  });

  return { root, materials };
}

/** 取某个 bake_group 的烘焙 mesh（玻璃拆分出的子 mesh 没有该标识，不会被取到）。 */
function bakedMesh(root, gid) {
  let found = null;
  root.traverse((obj) => {
    if (obj.isMesh && obj.userData.bake_group === gid) found = obj;
  });
  return found;
}

/* ── 2. 贴图重涂工具 ───────────────────────────────────────── */

/** 把烘焙贴图读成可写的 2D canvas，并提供 UV → 纹素采样。 */
function readTexture(texture) {
  const { image } = texture;
  const canvas = document.createElement("canvas");
  canvas.width = image.width;
  canvas.height = image.height;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  context.drawImage(image, 0, 0);
  const { data } = context.getImageData(0, 0, canvas.width, canvas.height);

  // 这张贴图 flipY=false：图像第 v*H 行对应 UV 的 v；flipY=true 时是 (1-v)*H。
  // 若一律按 (1-v) 换算会把纹理涂到镜像位置，误伤别的物体。
  const yOf = (v) => (texture.flipY ? 1 - v : v);

  return {
    canvas,
    context,
    row: (v) => yOf(v) * canvas.height,
    sample(u, v) {
      // 与贴图的 ClampToEdgeWrapping 一致：UV 越界时取边缘纹素
      const x = Math.round(Math.min(1, Math.max(0, u)) * (canvas.width - 1));
      const y = Math.round(Math.min(1, Math.max(0, yOf(v))) * (canvas.height - 1));
      const i = (y * canvas.width + x) * 4;
      return [data[i], data[i + 1], data[i + 2]];
    },
  };
}

/** 逐三角形回调：(顶点坐标, UV, 重心坐标)。 */
function eachTriangle(mesh, visit) {
  const { position, uv } = mesh.geometry.attributes;
  const index = mesh.geometry.index.array;
  for (let t = 0; t < index.length; t += 3) {
    const corners = [index[t], index[t + 1], index[t + 2]];
    const points = corners.map((i) => [
      position.array[i * 3],
      position.array[i * 3 + 1],
      position.array[i * 3 + 2],
    ]);
    const uvs = corners.map((i) => [uv.array[i * 2], uv.array[i * 2 + 1]]);
    const center = [0, 1, 2].map(
      (axis) => (points[0][axis] + points[1][axis] + points[2][axis]) / 3,
    );
    visit(points, uvs, center);
  }
}

const uvCenter = (uvs) =>
  [0, 1].map((axis) => (uvs[0][axis] + uvs[1][axis] + uvs[2][axis]) / 3);

/** 三角形重心与三条边中点的 UV，用来判断这一面被烘成了什么颜色。 */
function probePoints(uvs) {
  const edge = (a, b) => [(uvs[a][0] + uvs[b][0]) / 2, (uvs[a][1] + uvs[b][1]) / 2];
  return [uvCenter(uvs), edge(0, 1), edge(1, 2), edge(0, 2)];
}

/** 把一批三角形对应的 UV 多边形涂成同一颜色（2px 描边盖住线性过滤的溢出）。 */
function paint(image, triangles, color) {
  const { canvas, context, row } = image;
  context.fillStyle = color;
  context.strokeStyle = color;
  context.lineWidth = 2;
  for (const uvs of triangles) {
    context.beginPath();
    context.moveTo(uvs[0][0] * canvas.width, row(uvs[0][1]));
    context.lineTo(uvs[1][0] * canvas.width, row(uvs[1][1]));
    context.lineTo(uvs[2][0] * canvas.width, row(uvs[2][1]));
    context.closePath();
    context.fill();
    context.stroke();
  }
}

/** 一批纹素样本的逐通道中位数颜色：目标色与受损部位同源，不写死。 */
function medianColor(samples) {
  const channel = (index) => {
    const values = samples.map((color) => color[index]).sort((a, b) => a - b);
    return values[Math.floor(values.length / 2)];
  };
  return (
    "#" +
    [0, 1, 2].map((index) => channel(index).toString(16).padStart(2, "0")).join("")
  );
}

const luminance = ([r, g, b]) => 0.299 * r + 0.587 * g + 0.114 * b;
/** 明显的橙红纹素（排除白盘、黑杆与背景）。 */
const isOrange = ([r, g, b]) => luminance([r, g, b]) > 70 && r - g > 35 && g > b * 0.9;

const BOX_EPS = 0.02;
function inBox(point, box) {
  return [0, 1, 2].every(
    (axis) => point[axis] >= box.min[axis] - BOX_EPS && point[axis] <= box.max[axis] + BOX_EPS,
  );
}

/* ── 3. 玻璃透明化 ─────────────────────────────────────────── */

/**
 * G2_S02 合并几何里玻璃部件的三角形区间（Draco 解码后的三角形索引）。
 * 范围由「顶点焊接求连通分量 + uv_group_probe.json 逐物体包围盒换算」推导而来，
 * 换 GLB / 换 Draco 解码器后需重新推导。
 * 刻意不含 Monitor_Frame：它承载的正是屏幕画面，换透明后屏幕会「熄灭」。
 */
const GLASS_PARTS = {
  G2_S02: [
    { name: "WIN_Glass_Pane", start: 512, count: 216 },
    { name: "STL_Water", start: 2604, count: 430 },
    { name: "STL_Bowl", start: 4465, count: 864 },
    { name: "PC_Glass_Front", start: 10904, count: 108 },
    { name: "PC_Glass", start: 11012, count: 108 },
  ],
};

/**
 * 透明玻璃材质（菲涅尔边缘）：中心几乎全透、掠射角边缘变亮变实，不依赖灯光。
 * depthWrite=false 避免玻璃之间/玻璃与室内物体的深度遮挡异常。
 */
function createGlassMaterial() {
  const material = new THREE.ShaderMaterial({
    name: "BAKED_GLASS",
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
  return material;
}

/** 把 [start,start+count) 的三角形原位复制成独立几何（顶点逐字节复用，形状不变）。 */
function extractTriangles(geometry, start, count) {
  const index = geometry.index.array;
  const remap = new Map(); // 原顶点索引 → 新几何顶点索引
  const indices = [];
  for (let i = start * 3; i < (start + count) * 3; i += 1) {
    const vertex = index[i];
    if (!remap.has(vertex)) remap.set(vertex, remap.size);
    indices.push(remap.get(vertex));
  }

  const extracted = new THREE.BufferGeometry();
  for (const [name, attribute] of Object.entries(geometry.attributes)) {
    const { itemSize, array } = attribute;
    const data = new array.constructor(remap.size * itemSize);
    let cursor = 0;
    for (const vertex of remap.keys()) {
      for (let c = 0; c < itemSize; c += 1) data[cursor++] = array[vertex * itemSize + c];
    }
    extracted.setAttribute(name, new THREE.BufferAttribute(data, itemSize));
  }
  extracted.setIndex(indices);
  extracted.computeBoundingSphere();
  return extracted;
}

/** 把玻璃部件从烘焙组里拆出来挂上透明材质，并把原几何里的玻璃三角形剔除。 */
function applyGlass(root) {
  const glassMaterial = createGlassMaterial();

  root.traverse((obj) => {
    const parts = obj.isMesh && GLASS_PARTS[obj.userData.bake_group];
    if (!parts) return;

    const geometry = obj.geometry;
    const index = geometry.index.array;
    const total = index.length / 3;
    const removed = new Uint8Array(total);

    for (const part of parts) {
      removed.fill(1, part.start, part.start + part.count);
      const glass = new THREE.Mesh(
        extractTriangles(geometry, part.start, part.count),
        glassMaterial,
      );
      glass.name = "GLASS_" + part.name;
      obj.add(glass); // 挂在原 mesh 下，继承同一变换
    }

    const rest = [];
    for (let t = 0; t < total; t += 1) {
      if (removed[t]) continue;
      rest.push(index[t * 3], index[t * 3 + 1], index[t * 3 + 2]);
    }
    geometry.setIndex(rest);
    geometry.computeBoundingSphere();
  });
}

/* ── 4. 烘焙贴图局部重涂 ───────────────────────────────────── */

/** 抖音立牌：中间竖杆烘成了纯黑。三块 TP_Douyin_* 物体的包围盒并集（GLB 局部坐标）。 */
const SIGN_BOX = { min: [4.04, 3.01, -2.99], max: [4.17, 3.49, -2.51] };
const SIGN_DARK_LUM = 50;

function fixDouyinSign(mesh) {
  const texture = mesh.material.map;
  const image = readTexture(texture);
  const dark = [];
  const donors = [];

  eachTriangle(mesh, (points, uvs) => {
    if (!points.every((point) => inBox(point, SIGN_BOX))) return;
    const colors = probePoints(uvs).map(([u, v]) => image.sample(u, v));
    if (luminance(colors[0]) < SIGN_DARK_LUM) dark.push(uvs);
    donors.push(...colors.filter((color) => isOrange(color)));
  });

  paint(image, dark, medianColor(donors));
  texture.image = image.canvas;
  texture.needsUpdate = true;
}

/** 窗洞范围（WIN_Guide_Rail + 百叶帘 + 窗框内侧的并集，GLB 局部坐标）。 */
const WINDOW_BOX = { min: [4.49, 0.8, 0.43], max: [4.73, 3.8, 2.73] };
/** 窗框亮面供体（WIN_Frame 靠墙侧外圈）。 */
const FRAME_DONOR_BOX = { min: [4.74, 0.65, 0.28], max: [4.97, 3.95, 2.89] };
/** 屏幕玻璃面 z 区间（Monitor_Frame 正面）。 */
const SCREEN_Z = { min: -3.56, max: -3.5 };
/** MAT_Monitor_Screen_ScreenGlass 的线性色转 sRGB。 */
const SCREEN_COLOR = "#2e3237";
const WINDOW_DARK_LUM = 12;

/** 屏幕玻璃面：正面深度 + 覆盖整块屏幕的大三角形（排除外框窄边条）。 */
function isScreenFace(points, center) {
  if (center[2] < SCREEN_Z.min || center[2] > SCREEN_Z.max) return false;
  const [xs, ys] = [0, 1].map((axis) => points.map((point) => point[axis]));
  return Math.max(...xs) - Math.min(...xs) > 2 && Math.max(...ys) - Math.min(...ys) > 1;
}

function fixWindowAndScreen(mesh) {
  const texture = mesh.material.map;
  const image = readTexture(texture);
  const donors = [];
  const windowDark = [];
  const screenFaces = [];

  eachTriangle(mesh, (points, uvs, center) => {
    const color = image.sample(...uvCenter(uvs));
    const light = luminance(color);

    if (inBox(center, FRAME_DONOR_BOX) && light > 140) donors.push(color);
    if (inBox(center, WINDOW_BOX) && light < WINDOW_DARK_LUM) windowDark.push(uvs);
    if (isScreenFace(points, center) && light > 60) screenFaces.push(uvs);
  });

  paint(image, windowDark, medianColor(donors)); // 窗洞重涂成同源窗框色
  paint(image, screenFaces, SCREEN_COLOR); // 屏幕还原为近黑玻璃色
  texture.image = image.canvas;
  texture.needsUpdate = true;
}

/* ── 5. 装配 ───────────────────────────────────────────────── */

/** 以包围盒为准居中并缩放到 TARGET_SIZE，供自转展示。 */
function normalize(object) {
  const box = new THREE.Box3().setFromObject(object);
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  const scale = TARGET_SIZE / Math.max(size.x, size.y, size.z);

  object.scale.setScalar(scale);
  object.position.copy(center).multiplyScalar(-scale);
  return object;
}

/**
 * 加载 R1 房间并完成全部修复，返回可直接挂进场景的模型。
 * @returns {Promise<THREE.Object3D>}
 */
export async function loadModel() {
  const { root, materials } = await loadRoom();

  applyGlass(root); // 必须在归一化前做：拆分不改变几何位置，包围盒不受影响
  fixDouyinSign(bakedMesh(root, "G2_S04"));
  fixWindowAndScreen(bakedMesh(root, "G2_S02"));

  for (const material of materials.values()) {
    material.color.setScalar(AMBIENT_BOOST);
  }

  root.updateMatrixWorld(true);
  return normalize(root);
}
