/** 每帧要做的事：模型加载完成后缓慢自转，并渲染一帧。 */
export function startRenderLoop(renderer, scene, camera, objects) {
  renderer.setAnimationLoop((time) => {
    if (objects.model) objects.model.rotation.y = time / 2800;
    renderer.render(scene, camera);
  });
}
