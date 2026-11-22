/** 每帧要做的事：模型缓慢自转，并渲染一帧。
    自转角度按「累计渲染时间」驱动而不是绝对时间戳：
    离开主页停机期间不累计，回到主页后模型停在离开时的角度继续转。
    画布被换页移出文档时调用 teardown 自愈停机，兜底防泄漏
    （不依赖 document$ 是否按时发射）。 */
export function startRenderLoop(renderer, scene, camera, objects, canvas, runtime, teardown) {
  let last = null;
  renderer.setAnimationLoop((time) => {
    if (!canvas.isConnected) {
      teardown();
      return;
    }
    if (last !== null) runtime.elapsed += time - last;
    last = time;
    if (objects.model) objects.model.rotation.y = runtime.elapsed / 2800;
    renderer.render(scene, camera);
  });
}
