import * as THREE from "three";

/**
 * 创建渲染器，并把画布尺寸同步到容器实际像素。
 * 烘焙房间渲染纪律（交付包契约 R1/R2）：
 *   - outputColorSpace 必须是 SRGBColorSpace
 *   - toneMapping 必须关（Filmic 已烘进贴图像素）
 *   - pixelRatio 上限 2（显存与填充率保护）
 * @param {HTMLCanvasElement} canvas
 * @param {HTMLElement} column 画布所在列，尺寸以它为准
 * @returns {{ renderer: THREE.WebGLRenderer, dispose: () => void }}
 */
export function createRenderer(canvas, column) {
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    powerPreference: "high-performance",
  });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping;

  function resize() {
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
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
