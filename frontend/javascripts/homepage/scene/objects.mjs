import * as THREE from "three";

/**
 * 场景灯光：环境光打底 + 主光 + 补光 + 轮廓光，
 * 保证模型亮暗主题下都有立体感。
 * 模型本身由 scene/R1/model.mjs 异步加载后挂进 group。
 * @returns {{ group: THREE.Group }}
 */
export function createObjects() {
  const group = new THREE.Group();

  // 环境光：整体打底，避免暗部死黑
  group.add(new THREE.AmbientLight(0xffffff, 1.2));

  // 主光：从右前上方打下来，塑造立体感
  const keyLight = new THREE.DirectionalLight(0xffffff, 2.2);
  keyLight.position.set(3, 5, 4);
  group.add(keyLight);

  // 补光：从左前方柔化阴影面
  const fillLight = new THREE.DirectionalLight(0xffffff, 0.7);
  fillLight.position.set(-4, 2, 3);
  group.add(fillLight);

  // 轮廓光：从后上方勾出边缘，让模型与背景分离
  const rimLight = new THREE.DirectionalLight(0xffffff, 1.1);
  rimLight.position.set(-2, 4, -5);
  group.add(rimLight);

  return { group };
}
