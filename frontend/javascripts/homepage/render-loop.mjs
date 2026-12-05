/** 每帧要做的事：模型缓慢自转，并渲染一帧。
    自转角度按「累计渲染时间」驱动而不是绝对时间戳：
    离开主页停机期间不累计，回到主页后模型停在离开时的角度继续转。
    画布被换页移出文档时调用 teardown 自愈停机，兜底防泄漏
    （不依赖 document$ 是否按时发射）。

    R1 是单面剖开的户型，只有内景一侧值得展示：整圈 360° 自转会有近一半
    时间只剩背面的空白外墙。这里按交付包允许的「旋转限制」，让模型在内景
    可见的角度区间（实测约 -0.1 ~ 1.6 rad）内缓慢往复自转，
    首屏即朝向镜头，且始终能看到书桌、地垫、横梁等烘焙细节。 */
const CENTER_Y = 0.55;
const SWING_Y = 0.6;
const SWING_MS = 24000;

export function startRenderLoop(renderer, scene, camera, objects, canvas, runtime, teardown) {
  let last = null;
  renderer.setAnimationLoop((time) => {
    if (!canvas.isConnected) {
      teardown();
      return;
    }
    if (last !== null) runtime.elapsed += time - last;
    last = time;
    if (objects.model) {
      objects.model.rotation.y =
        CENTER_Y + SWING_Y * Math.sin((2 * Math.PI * runtime.elapsed) / SWING_MS);
    }
    renderer.render(scene, camera);
  });
}
