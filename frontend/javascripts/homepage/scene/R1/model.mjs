import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { DRACOLoader } from "three/addons/loaders/DRACOLoader.js";
import { applyGlass } from "./glass.mjs";
import { fixDouyinSign } from "./douyin-sign.mjs";
import { fixWindowAndScreen } from "./window-screen.mjs";

/**
 * R1 烘焙房间接入（R1-web-package 交付包）。
 *
 * 资源位于 frontend/models/R1/（经 hooks/frontend.py 注入 site/models/R1/）：
 *   room-viewer.js + manifest.json + R1.glb + textures/*.webp + draco/
 * 贴图绑定、flipY、色彩空间、材质共享等全部由 room-viewer.js 契约处理，
 * 不要绕过它手写加载（硬约束见交付包 assets/CODEBUDDY-PROMPT.md 第四节）：
 *   - 不加任何灯（光照已烘进贴图；提亮用材质 color 乘子实现，见 AMBIENT_BOOST）
 *   - 不开 toneMapping / shadow（贴图内已含 Filmic）
 *   - renderer.outputColorSpace = SRGBColorSpace、pixelRatio 上限 2
 *     （这两条由 scene/renderer.mjs 守）
 *
 * room-viewer.js 按「自己所在目录」解析 manifest.json，
 * 因此整个 R1/ 目录必须保持相对结构一起搬运。
 */
const ROOM_VIEWER_URL = new URL(
  "../../../../models/R1/room-viewer.js",
  import.meta.url,
).href;

/**
 * 环境光增益（无差别、无方向的整体提亮系数）。
 *
 * 烘焙材质是 MeshBasicMaterial（unlit），真正的 THREE.AmbientLight
 * 对它不起作用（光照计算只影响 Lambert/Standard 等材质），而且场景
 * 契约禁止加灯（R6）。等效做法：把材质的 color 乘子设为 >1，
 * 片元着色器里 texel * color 即实现均匀提亮——不改贴图本身的
 * 明暗关系，只是把每个像素按同一比例抬高（>1 提亮，1 不变）。
 * 只作用于烘焙 MeshBasicMaterial；拆出来的玻璃 ShaderMaterial
 * 不提亮（透明件提亮会发灰、破坏菲涅尔边缘）。
 */
const AMBIENT_BOOST = 1.3;

/**
 * 给烘焙房间加「环境光」：把每个烘焙 MeshBasicMaterial 的 color
 * 乘子设为 intensity，实现无方向、无差别的整体提亮。
 * @param {object} room createRoom() 返回的房间对象（materials/…）
 * @param {number} intensity 提亮系数，1 为不变，>1 提亮
 */
function applyAmbientLight(room, intensity) {
  if (intensity === 1) return;
  for (const mat of room.materials.values()) {
    if (mat.isMeshBasicMaterial) mat.color.setScalar(intensity);
  }
}

/** 归一化后模型的最大边长（世界单位），便于相机取景。 */
const TARGET_SIZE = 2.6;

/** 各向异性上限，three.js 上传时会再按设备能力裁剪。 */
const MAX_ANISOTROPY = 8;

/**
 * 加载 R1 烘焙房间并归一化到自转展示尺寸。
 * @param {object} [options]
 * @param {boolean} [options.normalize] 是否居中缩放到 TARGET_SIZE（自转展示需要）
 * @returns {Promise<{ model: THREE.Object3D, room: object }>}
 *   model 供挂进场景与自转；room 含 validate()/stats/manifest，供验收与调试。
 */
export async function loadR1Model(options = {}) {
  const { normalize = true } = options;

  const { createRoom } = await import(ROOM_VIEWER_URL);
  const room = await createRoom({
    THREE,
    GLTFLoader,
    DRACOLoader,
    anisotropy: MAX_ANISOTROPY,
  });

  // 玻璃部件（窗玻璃、鱼缸、机箱侧透、屏幕玻璃）换成真正的透明材质。
  // 必须在归一化之前做：拆分不改变几何位置，包围盒不受影响。
  applyGlass(room);

  // 抖音立牌中间竖杆烘焙成了黑色，局部重涂 G2_S04 贴图修回橙色。
  // 只改内存中的纹素，几何、材质、资源文件都不动。
  fixDouyinSign(room);

  // 窗洞透明件烘成黑带、显示器屏幕被烘成外框色，局部重涂 G2_S02 贴图：
  // 窗框还原为同源浅色，屏幕还原为 Blender 原文件的近黑玻璃色。
  fixWindowAndScreen(room);

  // 整体提亮：等效于无方向环境光（见 AMBIENT_BOOST 说明），不改变明暗关系。
  applyAmbientLight(room, AMBIENT_BOOST);

  const model = room.root;
  model.updateMatrixWorld(true);

  if (normalize) {
    // 以包围盒为基准：居中到原点，并缩放到 TARGET_SIZE 尺寸
    const box = new THREE.Box3().setFromObject(model);
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    const maxDim = Math.max(size.x, size.y, size.z) || 1;
    const scale = TARGET_SIZE / maxDim;

    model.scale.setScalar(scale);
    model.position.copy(center).multiplyScalar(-scale);
  }

  return { model, room };
}
