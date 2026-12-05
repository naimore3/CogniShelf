/* 主页 3D 画布入口：所有页面加载，本身不含 three。
   只有当前页出现 #nmd-canvas 时才注入 importmap 并动态拉取 canvas.mjs：
   进入主页 → 为当前画布装配场景（场景与模型由 canvas.mjs 跨访问复用）；
   离开主页 → 停渲染循环、断监听、释放 GPU 上下文，离开期间零渲染开销。

   背景：站点启用了 navigation.instant，换页是异步替换内容，index.md 里的内联
   <script> 不会执行，所以改为订阅 Material 暴露的 document$，每次换页后按
   「画布是否存在」决定绑定或停机。 */
(function () {
  "use strict";

  // 以本文件自身 URL 为基准拼站点内路径，不依赖页面 URL 深度，
  // 部署在子路径下（如 /site/）时同样成立。
  var HERE = document.currentScript.src.replace(/[^/]*$/, ""); // .../javascripts/homepage/
  var SITE_JS = HERE.replace(/homepage\/$/, ""); // .../javascripts/

  var handle = null; // 当前绑定的画布句柄 { stop, canvas }
  var canvasModule = null; // canvas.mjs 只加载一次
  var queue = Promise.resolve(); // 串行化换页事件，避免加载期间连换页时重复装配

  /** 注入 three 裸导入符 → vendored 模块路径的 importmap（换页不执行内联脚本）。 */
  function ensureImportMap() {
    if (document.querySelector('script[type="importmap"]')) return;
    var map = document.createElement("script");
    map.type = "importmap";
    map.textContent = JSON.stringify({
      imports: {
        three: SITE_JS + "vendor/three/build/three.module.js",
        "three/addons/": SITE_JS + "vendor/three/examples/jsm/",
      },
    });
    document.head.appendChild(map);
  }

  function loadCanvasModule() {
    if (!canvasModule) {
      ensureImportMap();
      canvasModule = import(HERE + "canvas.mjs");
    }
    return canvasModule;
  }

  /** 按当前 DOM 状态绑定或停机。 */
  function bind() {
    var canvas = document.querySelector("#nmd-canvas");
    if (handle && handle.canvas === canvas) return; // 已绑定当前画布
    if (handle) {
      handle.stop(); // 离开主页，或换了新的画布元素
      handle = null;
    }
    if (!canvas) return;

    return loadCanvasModule().then(function (mod) {
      // 模块加载期间可能已离开主页：以加载完成时的画布为准
      var current = document.querySelector("#nmd-canvas");
      if (current) handle = mod.initCanvas(current);
    });
  }

  window.document$.subscribe(function () {
    queue = queue.then(bind).catch(function (err) {
      console.error("[homepage] 画布初始化失败：", err);
    });
  });
})();
