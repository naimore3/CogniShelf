/**
 * 窗框黑带 + 显示器屏幕修复（R1 烘焙房间，G2_S02 组）。
 *
 * 现象：
 *   1. 窗洞内一圈（导轨 / 百叶帘片 / 顶轨 / 底杆）是纯黑，窗框看起来是黑的；
 *      Blender 原文件里这些是 MAT_Window_Clear_Transparent 透明件，
 *      窗框 WIN_Frame 用的是 MAT_PURE_076（读顶点色 Col 的浅色纯色材质）。
 *   2. 显示器屏幕与外框同为浅灰绿；Blender 原文件里外框是
 *      MAT_Monitor_Frame_SoftPaint、屏幕是 MAT_Monitor_Screen_ScreenGlass（近黑玻璃）。
 *
 * 原因（已解压 F:\Projects\Rooms\assets\blender\Room1\Room1.blend 核对）：
 *   交付包把 19 个烘焙组各合并成 1 个 mesh，颜色全烘进贴图，玻璃/透明件
 *   与屏幕玻璃都没有独立材质。烘焙时透明件透出纯黑 world ⇒ 烘成 #000000；
 *   屏幕玻璃被烘成了外框的浅色。材质块实测（linear RGB）：
 *     MAT_Monitor_Frame_SoftPaint        (0.4452, 0.4910, 0.4179) → 浅灰绿
 *     MAT_Monitor_Screen_ScreenGlass    (0.0273, 0.0319, 0.0382) → sRGB #2e3237
 *
 * 做法（沿用 douyin-sign.mjs 的运行时局部重涂，不改几何 / 材质 / 资源文件）：
 *   - 窗洞：按 Blender 逐物体包围盒换算的 GLB 局部 AABB 锁定窗洞范围
 *     （Blender (x,y,z) → glTF (x,z,-y)），把其中接近纯黑的纹素重涂成
 *     「同一张贴图里未损坏的窗框亮面」的中位色（同源，不写死）；
 *   - 屏幕：按深度 + xy 跨度锁定 Monitor_Frame 中央那两个对角大三角形
 *     （屏幕玻璃面，实测覆盖 x 0.03–2.63 / y 1.13–2.47），重涂为 #2e3237。
 *   - 只填充这些三角形对应的 UV 多边形（含 2px 扩边），再把 canvas 交回
 *     同一张 THREE.Texture 重新上传。
 *
 * 关键坑：这张贴图 flipY=false，图像第 v*H 行对应 UV 的 v。
 *
 * 自检：暗面数 / 屏幕面数 / 供体样本数都必须在合理区间，
 * 否则只告警不重涂（换 GLB 时宁可不修，也不涂花别的物体）。
 */

/** 窗洞范围（GLB 局部坐标，Guide_Rail + 百叶帘 + 窗框内侧的并集）。 */
const WINDOW_BOX = {
  min: [4.49, 0.80, 0.43],
  max: [4.73, 3.80, 2.73],
};
/** 窗框亮面供体（WIN_Frame 靠墙侧外圈）。 */
const FRAME_DONOR_BOX = {
  min: [4.74, 0.65, 0.28],
  max: [4.97, 3.95, 2.89],
};
/** 屏幕玻璃面 z 区间（Monitor_Frame 正面）。 */
const SCREEN_Z = { min: -3.56, max: -3.50 };
/** Blender 材质 MAT_Monitor_Screen_ScreenGlass 的线性色转 sRGB。 */
const SCREEN_COLOR = "#2e3237";

const BOX_EPS = 0.02;
const DARK_LUM = 12;
const RANGE = {
  minWindowDark: 1000,
  maxWindowDark: 2200,
  minDonor: 20,
  minScreen: 1,
  maxScreen: 4,
};

function luminance(r, g, b) {
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

/**
 * 修复窗框黑带与显示器屏幕。
 * @param {object} room createRoom() 返回的房间对象
 * @returns {{ windowPainted: number, frameColor: string, screenPainted: number } | null}
 */
export function fixWindowAndScreen(room) {
  let mesh = null;
  room.root.traverse((obj) => {
    if (obj.isMesh && obj.userData.bake_group === "G2_S02" && !obj.name.startsWith("GLASS_")) {
      mesh = obj;
    }
  });
  if (!mesh) {
    console.warn("[homepage] 未找到 G2_S02 烘焙组，跳过窗框/屏幕修复");
    return null;
  }

  const tex = mesh.material?.map;
  const img = tex?.image;
  if (!img || !img.width) {
    console.warn("[homepage] G2_S02 贴图尚未就绪，跳过窗框/屏幕修复");
    return null;
  }

  const W = img.width;
  const H = img.height;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(img, 0, 0);
  const data = ctx.getImageData(0, 0, W, H).data;

  const y01 = tex.flipY ? (v) => 1 - v : (v) => v;
  const rowOf = (v) => y01(v) * H;
  const sample = (u, v) => {
    const x = Math.max(0, Math.min(W - 1, Math.round(u * (W - 1))));
    const y = Math.max(0, Math.min(H - 1, Math.round(y01(v) * (H - 1))));
    const i = (y * W + x) * 4;
    return [data[i], data[i + 1], data[i + 2]];
  };

  const geo = mesh.geometry;
  const pos = geo.attributes.position.array;
  const uv = geo.attributes.uv.array;
  const idx = geo.getIndex().array;
  const triTotal = idx.length / 3;

  const inBox = (p, b, e) => {
    for (let a = 0; a < 3; a++) {
      if (p[a] < b.min[a] - e || p[a] > b.max[a] + e) return false;
    }
    return true;
  };
  const centroid = (t) => {
    const a = idx[t * 3], b = idx[t * 3 + 1], c = idx[t * 3 + 2];
    return [
      (pos[a * 3] + pos[b * 3] + pos[c * 3]) / 3,
      (pos[a * 3 + 1] + pos[b * 3 + 1] + pos[c * 3 + 1]) / 3,
      (pos[a * 3 + 2] + pos[b * 3 + 2] + pos[c * 3 + 2]) / 3,
    ];
  };
  const uvCentroid = (t) => {
    const a = idx[t * 3], b = idx[t * 3 + 1], c = idx[t * 3 + 2];
    return [
      (uv[a * 2] + uv[b * 2] + uv[c * 2]) / 3,
      (uv[a * 2 + 1] + uv[b * 2 + 1] + uv[c * 2 + 1]) / 3,
    ];
  };
  const spanXY = (t) => {
    const a = idx[t * 3], b = idx[t * 3 + 1], c = idx[t * 3 + 2];
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const v of [a, b, c]) {
      const x = pos[v * 3], y = pos[v * 3 + 1];
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
    return [maxX - minX, maxY - minY];
  };

  const donor = [];
  const windowDark = [];
  const screenFaces = [];
  for (let t = 0; t < triTotal; t++) {
    const p = centroid(t);
    const [u, v] = uvCentroid(t);
    const c = sample(u, v);
    const L = luminance(...c);

    if (inBox(p, FRAME_DONOR_BOX, BOX_EPS) && L > 140) donor.push(c);
    if (inBox(p, WINDOW_BOX, BOX_EPS) && L < DARK_LUM) windowDark.push(t);

    // 屏幕玻璃面：正面深度 + 覆盖整块屏幕的大三角形（排除外框窄边条）。
    if (p[2] >= SCREEN_Z.min && p[2] <= SCREEN_Z.max) {
      const sp = spanXY(t);
      if (sp[0] > 2.0 && sp[1] > 1.0 && L > 60) screenFaces.push(t);
    }
  }

  if (
    windowDark.length < RANGE.minWindowDark ||
    windowDark.length > RANGE.maxWindowDark ||
    donor.length < RANGE.minDonor ||
    screenFaces.length < RANGE.minScreen ||
    screenFaces.length > RANGE.maxScreen
  ) {
    console.warn("[homepage] 窗框/屏幕自检不通过，跳过重涂：", {
      windowDark: windowDark.length,
      donor: donor.length,
      screenFaces: screenFaces.length,
    });
    return null;
  }

  const median = (arr) => {
    const s = arr.slice().sort((a, b) => a - b);
    return s[Math.floor(s.length / 2)];
  };
  const frameColor =
    "#" +
    [0, 1, 2]
      .map((i) => median(donor.map((c) => c[i])))
      .map((x) => x.toString(16).padStart(2, "0"))
      .join("");

  const paint = (t, color) => {
    const a = idx[t * 3], b = idx[t * 3 + 1], c = idx[t * 3 + 2];
    ctx.beginPath();
    ctx.moveTo(uv[a * 2] * W, rowOf(uv[a * 2 + 1]));
    ctx.lineTo(uv[b * 2] * W, rowOf(uv[b * 2 + 1]));
    ctx.lineTo(uv[c * 2] * W, rowOf(uv[c * 2 + 1]));
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = color;
    ctx.stroke();
  };

  for (const t of windowDark) paint(t, frameColor);
  for (const t of screenFaces) paint(t, SCREEN_COLOR);

  tex.image = canvas;
  tex.needsUpdate = true;

  const stats = {
    windowPainted: windowDark.length,
    frameColor,
    screenPainted: screenFaces.length,
  };
  room.windowScreenFix = stats;
  return stats;
}
