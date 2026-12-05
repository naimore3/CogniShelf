/* 主页画布入口：只做装配，不含具体实现。
   同一 realm 内跨访问复用场景与模型：instant navigation 反复进入主页
   不重下模型、不重建场景、自转角度接续离开时的位置；
   每次进入只为新画布创建渲染器。离开主页时停掉渲染循环、断开监听、
   释放 GPU 上下文——离开期间零渲染开销。 */

import * as THREE from "three";

import { createRenderer } from "./scene/renderer.mjs";
import { createCamera } from "./scene/camera.mjs";
import { createObjects } from "./scene/objects.mjs";
import { loadR1Model } from "./scene/R1/model.mjs";
import { applyTheme, watchTheme } from "./scene/theme.mjs";
import { startRenderLoop } from "./render-loop.mjs";

let state = null; // 跨访问持久化的场景状态（同 realm 内）

/** 场景与模型只在首次进入时创建；加载失败时允许下次进入重试。 */
function ensureState() {
  if (state && !state.failed) return state;
  const scene = new THREE.Scene();
  const camera = createCamera();
  const objects = createObjects();
  scene.add(objects.group);
  state = { scene, camera, objects, elapsed: 0, failed: false };
  loadR1Model()
    .then(({ model, room }) => {
      state.objects.model = model;
      state.room = room;
      state.objects.group.add(model);
      // 验收用（见交付包 CODEBUDDY-PROMPT.md 第六节）：控制台执行
      //   __ROOM__.validate() / __ROOM__.stats / __RENDERER__.info.render.calls
      window.__ROOM__ = room;
    })
    .catch((err) => {
      console.error("[homepage] R1 房间加载失败：", err);
      state.failed = true;
    });
  return state;
}

/**
 * 把（可能已存在的）场景装配到本次主页访问的画布上。
 * @param {HTMLCanvasElement} canvas
 * @returns {{ stop: () => void, canvas: HTMLCanvasElement }}
 */
export function initCanvas(canvas) {
  const s = ensureState();

  const column = canvas.closest(".nmd-scene-column");
  const { renderer, dispose: disposeRenderer } = createRenderer(canvas, column);
  window.__RENDERER__ = renderer; // 验收用（drawCalls 等）
  applyTheme(renderer);
  const themeObserver = watchTheme(renderer);

  let running = false;
  function stop() {
    if (!running) return;
    running = false;
    renderer.setAnimationLoop(null);
    themeObserver.disconnect();
    disposeRenderer();
  }

  startRenderLoop(renderer, s.scene, s.camera, s.objects, canvas, s, stop);
  running = true;
  return { stop, canvas };
}
