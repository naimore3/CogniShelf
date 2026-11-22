import * as THREE from "three";

/**
 * 创建渲染器，并把画布尺寸同步到容器实际像素。
 * @param {HTMLCanvasElement} canvas
 * @param {HTMLElement} column 画布所在列，尺寸以它为准
 * @returns {{ renderer: THREE.WebGLRenderer, dispose: () => void }}
 */
export function createRenderer(canvas, column) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });

  function resize() {
    renderer.setPixelRatio(window.devicePixelRatio);
    renderer.setSize(column.clientWidth, column.clientHeight, false);
  }

  // 监听器只在创建时挂一次（原先挂在 resize 内部，事件越多监听器越积越多）
  resize();
  window.addEventListener("resize", resize);

  function dispose() {
    window.removeEventListener("resize", resize);
    renderer.dispose();
    renderer.forceContextLoss();
  }

  return { renderer, dispose };
}
