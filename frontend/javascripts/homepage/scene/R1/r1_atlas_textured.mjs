import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { DRACOLoader } from "three/addons/loaders/DRACOLoader.js";

/**
 * R1 / Room1_gray_baking 的 19 组烘焙贴图图集方案。
 * 约束：GLB 为单 mesh、无材质、无顶点色；TEXCOORD_0 已做过 V 翻转；
 * 所有 PNG 以 flipY=false 进入 WebGL；不重算 UV / 法线。
 */

export const GROUP_TABLE = [
  {
    key: "G1_S01",
    bake: "BAKE_G1_S01_1024px_v1.png",
    layout: "UV_G1_S01_Foundation_Blockout_plus2_layout.png",
    size: 1024,
    components: "Base_Foundation_Mid, Base_Island_Bottom, GEO-WoodFloor_RowA_planks, GEO-WoodFloor_RowB_edge, GEO-WoodFloor_RowB_planks, Room Shell",
  },
  {
    key: "G1_S02",
    bake: "BAKE_G1_S02_512px_v1.png",
    layout: "UV_G1_S02_Eave_Blockout_layout.png",
    size: 512,
    components: "Eave_Bottom_Lip_Corner, Eave_Bottom_Lip_End_Cap, Eave_Bottom_Lip_Run, Eave_Mid_Fascia_Corner, Eave_Mid_Fascia_End_Cap, Eave_Mid_Fascia_Run, Eave_Top_Trim_Corner, Eave_Top_Trim_End_Cap, Eave_Top_Trim_Run, Eave_Upper_Step_Corner, Eave_Upper_Step_End_Cap, Eave_Upper_Step_Run",
  },
  {
    key: "G1_S03",
    bake: "BAKE_G1_S03_512px_v1.png",
    layout: "UV_G1_S03_Computer_Desk_layout.png",
    size: 512,
    components: "Column_Inner, Column_Outer, Desktop, Foot",
  },
  {
    key: "G1_S04",
    bake: "BAKE_G1_S04_512px_v1.png",
    layout: "UV_G1_S04_Stone_Stylized_plus1_layout.png",
    size: 512,
    components: "Pegboard_Board_ORIG, Pegboard_Spacer, SM_Stone_01 至 SM_Stone_06",
  },
  {
    key: "G1_S05",
    bake: "BAKE_G1_S05_1024px_v1.png",
    layout: "UV_G1_S05_Grass_Stylized_layout.png",
    size: 1024,
    components: "SM_Grass_Cluster_01 至 SM_Grass_Cluster_21",
  },
  {
    key: "G2_S01",
    bake: "BAKE_G2_S01_512px_v1.png",
    layout: "UV_G2_S01_Nightstand_plus2_layout.png",
    size: 512,
    components: "Body, Button_Rect, Chair_Arm, Chair_Axle, Chair_Back, Chair_Back_Post, Chair_Cushion, Chair_Fender, Chair_Hub, Chair_Leg, Chair_Seat, Chair_Support, Chair_Wheel, Desktop_Top, Display_Screen, Drawer_01, Drawer_02, Drawer_03, Key_Black_As, Key_Black_Cs, Key_Black_Ds, Key_Black_Fs, Key_Black_Gs, Key_White, Keyboard_Body, Leg_Arm, Leg_Cap, Leg_Foot, Leg_Hub, Leg_Tie, Music_Stand_Board, Music_Stand_Lip, Panel_Knob, Panel_Side_L, Panel_Side_R",
  },
  {
    key: "G2_S02",
    bake: "BAKE_G2_S02_1024px_v1.png",
    layout: "UV_G2_S02_PC_Case_plus4_layout.png",
    size: 1024,
    components: "Monitor_Back_Cover, Monitor_Base, Monitor_Frame, Monitor_Neck, PC_Fan_Case, PC_Fan_GPU, PC_Fill_A, PC_Fill_B, PC_GPU, PC_Glass, PC_Glass_Front, PC_PSU, PC_PSU_Shelf, PC_Power_Cables, PC_Shell, PC_Stand, RUG_Border, RUG_Field, STL_Bowl, STL_Fish_Body, STL_Fish_Tail, STL_Leg, STL_Seat, STL_Water, WIN_Blind_BottomBar, WIN_Blind_Headrail, WIN_Blind_Slat, WIN_Cord, WIN_Cord_Pull, WIN_Frame, WIN_Glass_Pane, WIN_Guide_Rail, WIN_Mullion_Transom, WIN_Sash_Handle",
  },
  {
    key: "G2_S03",
    bake: "BAKE_G2_S03_512px_v1.png",
    layout: "UV_G2_S03_Monitor_Stand_plus2_layout.png",
    size: 512,
    components: "KB2_Case_Base, KB2_Case_Deck, KB2_Case_Ledge, KB2_Key_* 系列, KB2_Knob_Base, KB2_Knob_Cap, MNT_Leg_L, MNT_Shelf, MNT_Top, PegShelf_Plate_R2, PegShelf_Plate_R4, Peg_R2C1, Peg_R2C5, Peg_R4C2, Peg_R4C5, Peg_ZHook_R3C1, Peg_ZHook_R3C1_Cap",
  },
  {
    key: "G2_S04",
    bake: "BAKE_G2_S04_1024px_v1.png",
    layout: "UV_G2_S04_Headphone_Stand_plus4_layout.png",
    size: 1024,
    components: "Body.001, CLK_Face, CLK_Hand_Hour, CLK_Hand_Minute, CLK_Hub, CLK_Rim, CLK_Tick, CLK_Wall_Mount, Desktop_Top.001, Drawer_01.001, Drawer_02.001, Drawer_03.001, HP_Base_Mount, HP_Cradle, HP_Cup_Cap, HP_Cup_Cushion, HP_Cup_Housing, HP_Cup_Pad, HP_Headband, HP_Post, HP_Post_Collar, Panel_Side_L.001, Panel_Side_R.001, Side_Left, TP_Cup_Floor, TP_Cup_Straw, TP_Cup_Wall, TP_Douyin_Head, TP_Douyin_Plate, TP_Douyin_Stroke, TP_GitHub_Eye, TP_GitHub_Face, TP_GitHub_Plate, TP_WeChat_Bubble_A, TP_WeChat_Bubble_B, TP_WeChat_Eye_A, TP_WeChat_Eye_B, TP_WeChat_Plate, Top_Panel",
  },
  {
    key: "G2_S05",
    bake: "BAKE_G2_S05_512px_v1.png",
    layout: "UV_G2_S05_Water_Cup_plus7_layout.png",
    size: 512,
    components: "CAC_Arm, CAC_Body, CAC_Pot, CAC_Soil, CAL_Coil, CAL_Lip, CAL_Page, CAL_Rail, CAL_Tray, CMN_Body, CMN_Pot, CUP_Body, CUP_Flute, CUP_Handle, CUP_Water, Flower_A_Core, Flower_A_Petals, Flower_A_Stem, Flower_B_Core, Flower_B_Petals, Flower_B_Stem, Flower_C_Core, Flower_C_Petals, Flower_C_Stem, MSE_Shell, MSE_Wheel, Mini_Side_Left, Mini_Top_Panel, Vase_Body",
  },
  {
    key: "G3_S01",
    bake: "BAKE_G3_S01_512px_v1.png",
    layout: "UV_G3_S01_Books_layout.png",
    size: 512,
    components: "BKA_Cover, BKA_Pages, BKB_Cover, BKB_Pages, BKC_Cover, BKC_Pages, BKD_Cover, BKD_Pages",
  },
  {
    key: "G3_S02",
    bake: "BAKE_G3_S02_512px_v1.png",
    layout: "UV_G3_S02_Cardboard_Boxes_layout.png",
    size: 512,
    components: "CBX_A_Body, CBX_A_Label, CBX_A_Lid, CBX_B_Body, CBX_B_Label, CBX_B_Lid, CBX_C_Body, CBX_C_Label, CBX_C_Lid",
  },
  {
    key: "G3_S03",
    bake: "BAKE_G3_S03_512px_v1.png",
    layout: "UV_G3_S03_Picture_Frames_layout.png",
    size: 512,
    components: "FRM_A_Foot, FRM_A_Frame, FRM_A_Mat, FRM_A_Photo, FRM_B_Foot, FRM_B_Frame, FRM_B_Mat, FRM_B_Photo, FRM_C_Bead, FRM_C_Foot, FRM_C_Frame, FRM_C_Mat, FRM_C_Photo",
  },
  {
    key: "G3_S04",
    bake: "BAKE_G3_S04_512px_v1.png",
    layout: "UV_G3_S04_Pikachu_layout.png",
    size: 512,
    components: "PIKA_A_Arm, PIKA_A_Body, PIKA_A_Cheek, PIKA_A_Ear, PIKA_A_Eye, PIKA_A_Foot, PIKA_A_Head, PIKA_A_Tail, PIKA_B_Arm, PIKA_B_Body, PIKA_B_Cheek, PIKA_B_Ear, PIKA_B_Eye, PIKA_B_Foot, PIKA_B_Head, PIKA_B_Tail",
  },
  {
    key: "G3_S05",
    bake: "BAKE_G3_S05_512px_v1.png",
    layout: "UV_G3_S05_String_Lights_layout.png",
    size: 512,
    components: "SL_A_Bulb_Glass, SL_A_Bulb_Socket, SL_A_Cable, SL_B_Bulb_Glass, SL_B_Bulb_Socket, SL_B_Cable",
  },
  {
    key: "G4_S01",
    bake: "BAKE_G4_S01_512px_v1.png",
    layout: "UV_G4_S01_Flower_Basket_layout.png",
    size: 512,
    components: "FKB_Bud_A_Core, FKB_Bud_A_Petal, FKB_Bud_A_Stem, FKB_Bud_B_Core, FKB_Bud_B_Petal, FKB_Bud_B_Stem, FKB_Bud_C_Core, FKB_Bud_C_Petal, FKB_Bud_C_Stem, FKB_Bud_D_Core, FKB_Bud_D_Petal, FKB_Bud_D_Stem, FKB_Handle, FKB_Pot, FKB_Rim_Ridge",
  },
  {
    key: "G4_S02",
    bake: "BAKE_G4_S02_512px_v1.png",
    layout: "UV_G4_S02_Welcome_Lettering_layout.png",
    size: 512,
    components: "WLC_Text",
  },
  {
    key: "G4_S03",
    bake: "BAKE_G4_S03_512px_v1.png",
    layout: "UV_G4_S03_Hanging_Plant_layout.png",
    size: 512,
    components: "PLT_Bail, PLT_Flower_Core, PLT_Flower_Petal, PLT_Flower_Stem, PLT_Leaf_01 至 PLT_Leaf_06, PLT_Pot, PLT_Soil",
  },
  {
    key: "G4_S04",
    bake: "BAKE_G4_S04_512px_v1.png",
    layout: "UV_G4_S04_Slippers_layout.png",
    size: 512,
    components: "SLP_Sole, SLP_Sole_B, SLP_Upper, SLP_Upper_B",
  },
];

const DEFAULT_MODEL_URL = "./models/R1/models/R1.glb";
const DEFAULT_TEXTURE_BASE = "./models/R1/textures/";
const DEFAULT_LAYOUT_BASE = "./models/R1/uv_all19_layout_20261122/";
const DEFAULT_DRACO_PATH = "./javascripts/vendor/three/examples/jsm/libs/draco/gltf/";
const ATLAS_SIZE = 4096;
const MASK_SIZE = 1024;
const LAYOUT_THRESHOLD = 8;
const TARGET_SIZE = 2.6;

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function loadImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = "async";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`图片加载失败：${url}`));
    img.src = url;
  });
}

function makeCanvas(width, height) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

function packRects(groups, atlasSize) {
  const cell = 512;
  const grid = atlasSize / cell;
  assert(Number.isInteger(grid), "ATLAS_SIZE 必须是 512 的整数倍");
  const occupied = Array.from({ length: grid }, () => new Array(grid).fill(false));
  const rects = [];

  for (const group of groups) {
    const span = group.size / cell;
    assert(Number.isInteger(span), `${group.key} 的尺寸不是 512 的整数倍`);
    let placed = null;

    for (let y = 0; y <= grid - span && placed === null; y += 1) {
      for (let x = 0; x <= grid - span; x += 1) {
        let free = true;
        for (let yy = y; yy < y + span && free; yy += 1) {
          for (let xx = x; xx < x + span; xx += 1) {
            if (occupied[yy][xx]) {
              free = false;
              break;
            }
          }
        }
        if (free) {
          placed = { x, y };
          break;
        }
      }
    }

    assert(placed !== null, `4096 图集放不下 ${group.key}`);
    for (let yy = placed.y; yy < placed.y + span; yy += 1) {
      for (let xx = placed.x; xx < placed.x + span; xx += 1) {
        occupied[yy][xx] = true;
      }
    }
    rects.push({
      key: group.key,
      x: placed.x * cell,
      y: placed.y * cell,
      w: group.size,
      h: group.size,
    });
  }
  return rects;
}

async function buildAtlasAndMask(textureBase, layoutBase) {
  const rects = packRects(GROUP_TABLE, ATLAS_SIZE);
  const atlasCanvas = makeCanvas(ATLAS_SIZE, ATLAS_SIZE);
  const atlasCtx = atlasCanvas.getContext("2d", { willReadFrequently: false });
  atlasCtx.fillStyle = "#000000";
  atlasCtx.fillRect(0, 0, ATLAS_SIZE, ATLAS_SIZE);
  atlasCtx.imageSmoothingEnabled = false;

  const maskBytes = new Uint8Array(MASK_SIZE * MASK_SIZE);
  const tempCanvas = makeCanvas(MASK_SIZE, MASK_SIZE);
  const tempCtx = tempCanvas.getContext("2d", { willReadFrequently: true });
  const conflicts = [];

  for (let i = 0; i < GROUP_TABLE.length; i += 1) {
    const group = GROUP_TABLE[i];
    const rect = rects[i];

    const bakeImage = await loadImage(textureBase + group.bake);
    assert(
      bakeImage.naturalWidth === group.size && bakeImage.naturalHeight === group.size,
      `${group.bake} 尺寸错误：期望 ${group.size}x${group.size}，实际 ${bakeImage.naturalWidth}x${bakeImage.naturalHeight}`,
    );
    atlasCtx.drawImage(bakeImage, rect.x, rect.y, rect.w, rect.h);

    const layoutImage = await loadImage(layoutBase + group.layout);
    tempCtx.clearRect(0, 0, MASK_SIZE, MASK_SIZE);
    tempCtx.drawImage(layoutImage, 0, 0, MASK_SIZE, MASK_SIZE);
    const data = tempCtx.getImageData(0, 0, MASK_SIZE, MASK_SIZE).data;

    for (let p = 0; p < maskBytes.length; p += 1) {
      const o = p * 4;
      const hasColor = data[o + 3] > 0 && Math.max(data[o], data[o + 1], data[o + 2]) > LAYOUT_THRESHOLD;
      if (!hasColor) continue;
      const id = i + 1;
      const old = maskBytes[p];
      if (old === 0) {
        maskBytes[p] = id;
      } else if (old !== id) {
        conflicts.push(`${group.key} 与 group-${old} 在 UV 像素 ${p % MASK_SIZE},${Math.floor(p / MASK_SIZE)} 重叠`);
      }
    }
  }

  assert(conflicts.length === 0, `布局图 UV 归属冲突：${conflicts.slice(0, 8).join("；")}`);

  const atlasTexture = new THREE.CanvasTexture(atlasCanvas);
  atlasTexture.flipY = false;
  atlasTexture.colorSpace = THREE.NoColorSpace;
  atlasTexture.minFilter = THREE.LinearFilter;
  atlasTexture.magFilter = THREE.LinearFilter;
  atlasTexture.generateMipmaps = false;
  atlasTexture.wrapS = THREE.ClampToEdgeWrapping;
  atlasTexture.wrapT = THREE.ClampToEdgeWrapping;
  atlasTexture.needsUpdate = true;

  const maskTexture = new THREE.DataTexture(maskBytes, MASK_SIZE, MASK_SIZE, THREE.RedFormat, THREE.UnsignedByteType);
  maskTexture.flipY = false;
  maskTexture.minFilter = THREE.NearestFilter;
  maskTexture.magFilter = THREE.NearestFilter;
  maskTexture.generateMipmaps = false;
  maskTexture.wrapS = THREE.ClampToEdgeWrapping;
  maskTexture.wrapT = THREE.ClampToEdgeWrapping;
  maskTexture.unpackAlignment = 1;
  maskTexture.needsUpdate = true;

  const rectUniform = rects.map(
    (r) => new THREE.Vector4(r.x / ATLAS_SIZE, r.y / ATLAS_SIZE, r.w / ATLAS_SIZE, r.h / ATLAS_SIZE),
  );

  return { atlasTexture, maskTexture, rectUniform, rects };
}

function createAtlasMaterial(atlasTexture, maskTexture, rectUniform) {
  return new THREE.ShaderMaterial({
    name: "R1_19GroupAtlasMaterial",
    uniforms: {
      uAtlas: { value: atlasTexture },
      uMask: { value: maskTexture },
      uRects: { value: rectUniform },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      precision highp float;
      uniform sampler2D uAtlas;
      uniform sampler2D uMask;
      uniform vec4 uRects[19];
      varying vec2 vUv;

      vec4 rectForGroup(int groupIndex) {
        vec4 rect = vec4(0.0);
        for (int i = 0; i < 19; i++) {
          if (i == groupIndex) rect = uRects[i];
        }
        return rect;
      }

      void main() {
        float rawId = floor(texture2D(uMask, vUv).r * 255.0 + 0.5);
        int groupId = int(rawId);
        if (groupId < 1 || groupId > 19) discard;

        vec4 rect = rectForGroup(groupId - 1);
        vec2 atlasUv = rect.xy + clamp(vUv, 0.0, 1.0) * rect.zw;
        gl_FragColor = texture2D(uAtlas, atlasUv);
      }
    `,
    side: THREE.FrontSide,
    transparent: false,
    depthTest: true,
    depthWrite: true,
    toneMapped: false,
  });
}

/**
 * 加载 Draco GLB + 19 张烘焙图 + 19 张布局图，返回已贴图的 group。
 * 缺任一布局图直接报错，不会用 UV 坐标范围猜测分组。
 */
export async function loadTexturedR1(options = {}) {
  const modelUrl = options.modelUrl ?? DEFAULT_MODEL_URL;
  const textureBase = options.textureBase ?? DEFAULT_TEXTURE_BASE;
  const layoutBase = options.layoutBase ?? DEFAULT_LAYOUT_BASE;
  const dracoPath = options.dracoPath ?? DEFAULT_DRACO_PATH;
  const normalize = options.normalize !== false;

  const { atlasTexture, maskTexture, rectUniform, rects } = await buildAtlasAndMask(textureBase, layoutBase);
  const material = createAtlasMaterial(atlasTexture, maskTexture, rectUniform);

  const draco = new DRACOLoader();
  draco.setDecoderPath(dracoPath);
  const loader = new GLTFLoader();
  loader.setDRACOLoader(draco);

  let gltf;
  try {
    gltf = await loader.loadAsync(modelUrl);
  } finally {
    draco.dispose();
  }

  const group = gltf.scene;
  group.traverse((obj) => {
    if (obj.isMesh) {
      obj.material = material;
      obj.castShadow = false;
      obj.receiveShadow = false;
    }
  });

  if (normalize) {
    const box = new THREE.Box3().setFromObject(group);
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    const maxDim = Math.max(size.x, size.y, size.z) || 1;
    const scale = TARGET_SIZE / maxDim;
    group.scale.setScalar(scale);
    group.position.copy(center).multiplyScalar(-scale);
  }

  return {
    group,
    material,
    rects,
    dispose() {
      atlasTexture.dispose();
      maskTexture.dispose();
      material.dispose();
    },
  };
}

function drawToData(image, size) {
  const canvas = makeCanvas(size, size);
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(image, 0, 0, size, size);
  return ctx.getImageData(0, 0, size, size).data;
}

function dilateMask(mask, size, radius) {
  const horizontal = new Uint8Array(size * size);
  const output = new Uint8Array(size * size);

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      let value = 0;
      for (let dx = -radius; dx <= radius; dx += 1) {
        const sx = Math.min(size - 1, Math.max(0, x + dx));
        value |= mask[y * size + sx];
      }
      horizontal[y * size + x] = value;
    }
  }

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      let value = 0;
      for (let dy = -radius; dy <= radius; dy += 1) {
        const sy = Math.min(size - 1, Math.max(0, y + dy));
        value |= horizontal[sy * size + x];
      }
      output[y * size + x] = value;
    }
  }
  return output;
}

/**
 * 严格审查：逐组检查文件名、尺寸，并用「布局图岛区域」与「烘焙图高频内容区域」
 * 的重合率判断是否错组。RGB COMBINED 贴图带渲染背景，不能用非黑阈值当内容，
 * 因此这里用 Sobel 梯度定义“实际有内容的像素”。
 */
export async function auditGroupMappings(options = {}) {
  const textureBase = options.textureBase ?? DEFAULT_TEXTURE_BASE;
  const layoutBase = options.layoutBase ?? DEFAULT_LAYOUT_BASE;
  const auditSize = options.auditSize ?? 512;
  const gradientThreshold = options.gradientThreshold ?? 28;
  const minScore = options.minScore ?? 0.85;
  const dilateRadius = options.dilateRadius ?? 6;

  const report = [];

  for (let i = 0; i < GROUP_TABLE.length; i += 1) {
    const group = GROUP_TABLE[i];
    const bakeImage = await loadImage(textureBase + group.bake);
    const layoutImage = await loadImage(layoutBase + group.layout);

    assert(
      bakeImage.naturalWidth === group.size && bakeImage.naturalHeight === group.size,
      `${group.key} 烘焙图尺寸错误：期望 ${group.size}，实际 ${bakeImage.naturalWidth}x${bakeImage.naturalHeight}`,
    );

    const bakeData = drawToData(bakeImage, auditSize);
    const layoutData = drawToData(layoutImage, auditSize);
    const pixelCount = auditSize * auditSize;
    const layoutMask = new Uint8Array(pixelCount);
    const gray = new Float32Array(pixelCount);
    const content = new Uint8Array(pixelCount);

    for (let p = 0; p < pixelCount; p += 1) {
      const o = p * 4;
      layoutMask[p] =
        layoutData[o + 3] > 0 && Math.max(layoutData[o], layoutData[o + 1], layoutData[o + 2]) > LAYOUT_THRESHOLD
          ? 1
          : 0;
      gray[p] = 0.2126 * bakeData[o] + 0.7152 * bakeData[o + 1] + 0.0722 * bakeData[o + 2];
    }

    for (let y = 1; y < auditSize - 1; y += 1) {
      for (let x = 1; x < auditSize - 1; x += 1) {
        const p = y * auditSize + x;
        const tl = gray[p - auditSize - 1];
        const tc = gray[p - auditSize];
        const tr = gray[p - auditSize + 1];
        const ml = gray[p - 1];
        const mr = gray[p + 1];
        const bl = gray[p + auditSize - 1];
        const bc = gray[p + auditSize];
        const br = gray[p + auditSize + 1];
        const gx = -tl - 2 * ml - bl + tr + 2 * mr + br;
        const gy = -tl - 2 * tc - tr + bl + 2 * bc + br;
        if (Math.sqrt(gx * gx + gy * gy) > gradientThreshold) content[p] = 1;
      }
    }

    const expandedLayout = dilateMask(layoutMask, auditSize, dilateRadius);
    let intersection = 0;
    let contentCount = 0;
    let layoutCount = 0;

    for (let p = 0; p < pixelCount; p += 1) {
      if (content[p]) contentCount += 1;
      if (expandedLayout[p]) layoutCount += 1;
      if (content[p] && expandedLayout[p]) intersection += 1;
    }

    const coverage = contentCount === 0 ? 0 : intersection / contentCount;
    const recall = layoutCount === 0 ? 0 : intersection / layoutCount;
    const ok = coverage >= minScore && recall >= minScore;

    report.push({
      index: i + 1,
      key: group.key,
      bake: group.bake,
      layout: group.layout,
      coverage: Number(coverage.toFixed(4)),
      recall: Number(recall.toFixed(4)),
      ok,
    });

    if (!ok) {
      throw new Error(
        `${group.key} 重合率不合格：coverage=${coverage.toFixed(3)} recall=${recall.toFixed(3)}，阈值 ${minScore}`,
      );
    }
  }

  return report;
}
