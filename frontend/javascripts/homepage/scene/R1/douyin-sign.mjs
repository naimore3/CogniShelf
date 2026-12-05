/**
 * 抖音立牌黑杆修复（R1 烘焙房间）。
 *
 * 现象：置物架上三块小立牌里，中间抖音音符的圆头和旗是橙红色，
 * 但中间竖直的杆是纯黑，颜色不统一。
 *
 * 原因：交付包把每个烘焙组合并成 1 个 mesh，颜色全部烘进 2048² 的
 * BAKE_G2_S04.webp；抖音音符（TP_Douyin_Head / Stroke / Plate）没有独立
 * 材质，杆的那些面正好烘成了黑色纹素。Blender 源工程在
 * F:\Projects\Rooms\assets\blender\Room1，本机不可执行 Blender，
 * 且交付包 assets/ 不允许改动，所以在运行时对内存里的烘焙贴图做局部重涂。
 *
 * 做法（不改任何几何、不加材质、不加 draw call）：
 *   1. 用 uv_group_probe.json 里三块物体的世界包围盒并集换算出 GLB 局部
 *      坐标 AABB（Blender (x,y,z) → glTF (x,z,-y)），锁定「只有抖音立牌」；
 *   2. 遍历该 AABB 内的三角形，按插值 UV 采样烘焙纹素，找出接近黑色的面；
 *   3. 目标橙色不写死：取同一批三角形里明显偏橙红的纹素做中位数，
 *      这样颜色跟圆头/旗完全同源；
 *   4. 只把这些三角形对应的 UV 多边形重涂成该橙色（含 2px 扩边覆盖线性过滤），
 *      再把 canvas 交回同一张 THREE.Texture 重新上传。
 *
 * 关键坑：这张贴图 flipY=false，图像第 v*H 行对应 UV 的 v；
 * 若按默认 (1-v)*H 会涂到镜像位置，误伤置物架等别的物体。
 *
 * 自检：AABB 内三角形数/橙色样本数/暗面数都必须在合理区间，
 * 否则只告警不重涂（将来换 GLB 时宁可不修，也不涂花别的物体）。
 */

/** 三块 TP_Douyin_* 物体包围盒的并集（GLB 局部坐标）。 */
const SIGN_BOX = {
  min: [4.04, 3.01, -2.99],
  max: [4.17, 3.49, -2.51],
};
const BOX_EPS = 0.02;
const DARK_LUM = 50;
const RANGE = { minTriangles: 100, maxTriangles: 1500, minDonor: 50, minDark: 10 };

/** 亮度（sRGB 近似）。 */
function luminance(r, g, b) {
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

/** 明显的橙红纹素（用于取目标色，排除白盘、黑杆、背景）。 */
function isOrange(r, g, b) {
  return luminance(r, g, b) > 70 && r - g > 35 && g > b * 0.9;
}

/**
 * 修复抖音立牌的黑杆。
 * @param {object} room createRoom() 返回的房间对象
 * @returns {{ painted: number, target: string, triangles: number } | null}
 */
export function fixDouyinSign(room) {
  let mesh = null;
  room.root.traverse((obj) => {
    if (obj.isMesh && obj.userData.bake_group === "G2_S04") mesh = obj;
  });
  if (!mesh) {
    console.warn("[homepage] 未找到 G2_S04 烘焙组，跳过立牌修复");
    return null;
  }

  const tex = mesh.material?.map;
  const img = tex?.image;
  if (!img || !img.width) {
    console.warn("[homepage] G2_S04 贴图尚未就绪，跳过立牌修复");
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

  // flipY=false 时 UV 的 v 对应图像第 v*H 行；flipY=true 时是 (1-v)*H。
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
  const inside = (v) => {
    for (let a = 0; a < 3; a++) {
      const x = pos[v * 3 + a];
      if (x < SIGN_BOX.min[a] - BOX_EPS || x > SIGN_BOX.max[a] + BOX_EPS) return false;
    }
    return true;
  };

  const triangles = [];
  const donor = [];
  for (let t = 0; t < idx.length / 3; t++) {
    const v0 = idx[t * 3], v1 = idx[t * 3 + 1], v2 = idx[t * 3 + 2];
    if (!(inside(v0) && inside(v1) && inside(v2))) continue;
    const u = [uv[v0 * 2], uv[v1 * 2], uv[v2 * 2]];
    const v = [uv[v0 * 2 + 1], uv[v1 * 2 + 1], uv[v2 * 2 + 1]];
    const centroid = [(u[0] + u[1] + u[2]) / 3, (v[0] + v[1] + v[2]) / 3];
    const edges = [
      [(u[0] + u[1]) / 2, (v[0] + v[1]) / 2],
      [(u[1] + u[2]) / 2, (v[1] + v[2]) / 2],
      [(u[0] + u[2]) / 2, (v[0] + v[2]) / 2],
    ];
    const points = [centroid, ...edges];
    const colors = points.map((p) => sample(p[0], p[1]));
    const L = luminance(...colors[0]);
    triangles.push({ u, v, dark: L < DARK_LUM });
    for (const c of colors) if (isOrange(...c)) donor.push(c);
  }

  const dark = triangles.filter((t) => t.dark);
  if (
    triangles.length < RANGE.minTriangles ||
    triangles.length > RANGE.maxTriangles ||
    donor.length < RANGE.minDonor ||
    dark.length < RANGE.minDark
  ) {
    console.warn("[homepage] 立牌自检不通过，跳过重涂：", {
      triangles: triangles.length, donor: donor.length, dark: dark.length,
    });
    return null;
  }

  const median = (arr) => {
    const s = arr.slice().sort((a, b) => a - b);
    return s[Math.floor(s.length / 2)];
  };
  const target = [0, 1, 2].map((i) => median(donor.map((c) => c[i])));
  const hex = "#" + target.map((x) => x.toString(16).padStart(2, "0")).join("");

  for (const tri of dark) {
    ctx.beginPath();
    ctx.moveTo(tri.u[0] * W, rowOf(tri.v[0]));
    ctx.lineTo(tri.u[1] * W, rowOf(tri.v[1]));
    ctx.lineTo(tri.u[2] * W, rowOf(tri.v[2]));
    ctx.closePath();
    ctx.fillStyle = hex;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = hex;
    ctx.stroke();
  }

  tex.image = canvas;
  tex.needsUpdate = true;

  const stats = { painted: dark.length, target: hex, triangles: triangles.length };
  room.douyinSignFix = stats;
  return stats;
}
