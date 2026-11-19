---
title: 主页
hide:
  - navigation
  - toc
---

<div class="nmd-home">
  <div class="nmd-scene-column">
    <canvas id="nmd-canvas" class="nmd-canvas"></canvas>
  </div>

  <div class="nmd-story">
    <section class="nmd-chapter" id="scene-1">
      <h2>场景 01 · 占位标题</h2>
      <p>这里放第一段文案。滚动到这一段时，左侧会呈现对应的场景。</p>
    </section>

    <section class="nmd-chapter" id="scene-2">
      <h2>场景 02 · 占位标题</h2>
      <p>这里放第二段文案。当前阶段只搭骨架，场景联动逻辑尚未实现。</p>
    </section>

    <section class="nmd-chapter" id="scene-3">
      <h2>场景 03 · 占位标题</h2>
      <p>这里放第三段文案。</p>
    </section>

    <section class="nmd-chapter" id="scene-4">
      <h2>场景 04 · 占位标题</h2>
      <p>这里放第四段文案。</p>
    </section>

    <section class="nmd-chapter" id="scene-5">
      <h2>场景 05 · 占位标题</h2>
      <p>这里放第五段文案。</p>
    </section>

    <section class="nmd-chapter" id="scene-6">
      <h2>场景 06 · 占位标题</h2>
      <p>这里放第六段文案。</p>
    </section>

    <section class="nmd-chapter" id="scene-7">
      <h2>场景 07 · 占位标题</h2>
      <p>这里放第七段文案。</p>
    </section>

    <section class="nmd-chapter" id="scene-8">
      <h2>场景 08 · 占位标题</h2>
      <p>这里放第八段文案。</p>
    </section>

    <section class="nmd-chapter" id="scene-9">
      <h2>场景 09 · 占位标题</h2>
      <p>这里放第九段文案。</p>
    </section>

    <section class="nmd-chapter" id="scene-10">
      <h2>场景 10 · 占位标题</h2>
      <p>这里放第十段文案。</p>
    </section>
  </div>
</div>

<script type="importmap">
{
  "imports": {
    "three": "./javascripts/vendor/three/build/three.module.js",
    "three/addons/": "./javascripts/vendor/three/examples/jsm/"
  }
}
</script>

<script type="module">
  import "./javascripts/homepage/canvas.mjs";
</script>
