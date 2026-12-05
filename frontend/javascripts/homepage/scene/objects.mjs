import * as THREE from "three";

/**
 * 主页场景容器。
 * R1 房间为全烘焙 unlit 资产：光照已烘进贴图，运行时禁止加任何灯
 * （Directional / Ambient / Environment 等），加了会二次照亮、丢掉烘焙的
 * 柔和过渡（交付包契约 R6）。模型由 scene/R1/model.mjs 异步加载后挂进 group。
 * @returns {{ group: THREE.Group }}
 */
export function createObjects() {
  return { group: new THREE.Group() };
}
