/* 主页 3D 画布生命周期管理。
   本文件通过 extra_javascript 在所有页面加载，本身不含 three：
   只有当前页存在 #nmd-canvas（即主页）时才动态拉取 canvas.mjs 及模型，
   其他页面零额外开销。

   背景：站点启用了 navigation.instant，换页是异步替换内容，
   页面内的内联 <script>（原 index.md 中的 importmap + 模块加载）不会执行，
   导致模型只在整页刷新时加载。这里改为订阅 Material 暴露的 document$，
   每次换页后按「画布是否存在」决定绑定或停机：
   - 进入主页：为当前画布元素装配场景（场景与模型由 canvas.mjs 跨访问复用）
   - 离开主页：停渲染循环、断监听、释放 GPU 上下文，离开期间零渲染开销 */
(function () {
  "use strict";

  // 以本文件自身 URL 为基准拼站点内路径，不依赖页面 URL 深度，
  // 部署在子路径下（如 /site/）时同样成立。
  var HERE = document.currentScript.src.replace(/[^/]*$/, ""); // .../javascripts/homepage/
  var SITE_JS = HERE.replace(/homepage\/$/, ""); // .../javascripts/

  var handle = null; // 当前绑定的画布句柄 { stop, canvas }
  var pending = false; // 模块动态加载期间的去重标记

  /** 动态注入 importmap：three 裸导入符 -> vendored 模块路径。
      instant navigation 换页不执行内联脚本，importmap 由这里统一注入。
      防重双保险：window 标记 + DOM 中已存在的 importmap 元素。 */
  function ensureImportMap() {
    if (window.__nmdImportMap) return;
    if (document.querySelector('script[type="importmap"]')) {
      window.__nmdImportMap = true;
      return;
    }
    window.__nmdImportMap = true;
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

  function sync() {
    var canvas = document.querySelector("#nmd-canvas");
    if (canvas) {
      // 已绑定当前画布：无需动作
      if (handle && handle.canvas === canvas) return;
      // 换了新的画布元素（再次进入主页）：停掉旧绑定再装配新画布
      if (handle) {
        handle.stop();
        handle = null;
      }
      if (pending) return;
      pending = true;
      ensureImportMap();
      import(HERE + "canvas.mjs")
        .then(function (mod) {
          pending = false;
          var el = document.querySelector("#nmd-canvas");
          if (el && (!handle || handle.canvas !== el)) {
            if (handle) handle.stop();
            handle = mod.initCanvas(el);
            window.__nmdCanvasReady = true;
          }
        })
        .catch(function (err) {
          pending = false;
          console.error("[homepage] 画布初始化失败：", err);
        });
    } else if (handle) {
      // 离开主页：停渲染循环、断监听、释放 GPU 上下文（场景与模型保留）
      handle.stop();
      handle = null;
      window.__nmdCanvasReady = false;
    }
  }

  if (window.document$) {
    window.document$.subscribe(sync);
  } else {
    console.error(
      "[homepage] 未找到 Material 的 document$，画布生命周期管理不可用。"
    );
  }
})();
