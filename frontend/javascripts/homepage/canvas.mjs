/* 主页 3D 场景装配：渲染器 + 相机 + 自转 + 主题跟随。
   本模块只在主页画布出现时被引入（见 homepage-lifecycle.js），所以场景与模型
   在首次 import 时创建一次；instant navigation 反复进出主页复用同一份，
   离开只停渲染循环、释放 GPU 上下文，离开期间零渲染开销。 */

import * as THREE from "three";
import { loadModel } from "./model.mjs";

/* R1 是单面剖开的户型，只有内景一侧值得展示：整圈 360° 自转有近一半时间
   只剩背面空白外墙，所以让模型在内景可见的角度区间（实测约 -0.1 ~ 1.6 rad）
   内往复摆动，首屏即朝向镜头。角度按累计渲染时间推进：离开主页期间不累计，
   回来时停在离开的角度继续转。 */
const CENTER_Y = 0.55;
const SWING_Y = 0.6;
const SWING_MS = 24000;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 100);
camera.position.set(0, 0.6, 5.2);
camera.lookAt(0, 0, 0);

const pivot = new THREE.Group(); // 模型挂在这里，自转只作用于它
scene.add(pivot);

loadModel()
  .then((model) => pivot.add(model))
  .catch((err) => console.error("[homepage] R1 房间加载失败：", err));

let elapsed = 0;

/**
 * 把场景装配到本次主页访问的画布上。
 * @param {HTMLCanvasElement} canvas
 * @returns {{ stop: () => void, canvas: HTMLCanvasElement }}
 */
export function initCanvas(canvas) {
  const column = canvas.closest(".nmd-scene-column");

  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    powerPreference: "high-performance",
  });
  // 烘焙房间渲染纪律：贴图已含 Filmic，tone mapping 必须关
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping;

  function resize() {
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(column.clientWidth, column.clientHeight, false);
  }
  resize();
  window.addEventListener("resize", resize);

  // 清屏色跟随页面背景（Material 的 --md-default-bg-color）
  function applyTheme() {
    const background = getComputedStyle(document.documentElement)
      .getPropertyValue("--md-default-bg-color")
      .trim();
    renderer.setClearColor(background, 1);
  }
  applyTheme();
  const themeObserver = new MutationObserver(applyTheme);
  themeObserver.observe(document.body, {
    attributes: true,
    attributeFilter: ["data-md-color-scheme"],
  });

  let last = null;
  renderer.setAnimationLoop((time) => {
    if (last !== null) elapsed += time - last;
    last = time;
    pivot.rotation.y =
      CENTER_Y + SWING_Y * Math.sin((2 * Math.PI * elapsed) / SWING_MS);
    renderer.render(scene, camera);
  });

  function stop() {
    renderer.setAnimationLoop(null);
    window.removeEventListener("resize", resize);
    themeObserver.disconnect();
    renderer.dispose();
    renderer.forceContextLoss();
  }

  return { stop, canvas };
}
