/* 主页图片自动轮播（家乡、日常两节共用）：交叉淡入淡出 + 可点击指示点。
   与 homepage-lifecycle.js 同理——站点启用 navigation.instant，
   换页不执行内联脚本，改为订阅 document$：每次换页先清掉上一页
   遗留的定时器（旧节点已随 DOM 替换而脱离），再为当页 .nmd-gallery 重新装配。 */
(function () {
  "use strict";

  var INTERVAL = 4000; // 自动切换间隔（毫秒）
  var timers = new Set(); // 存活轮播的定时器 id，换页时统一清理

  var reducedMotion =
    window.matchMedia &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  function initGallery(gallery) {
    var slides = gallery.querySelectorAll(".nmd-slide");
    if (slides.length < 2 || gallery.dataset.galleryReady) return;
    gallery.dataset.galleryReady = "1";

    // 生成指示点，点击可跳到对应图片
    var dotsWrap = document.createElement("div");
    dotsWrap.className = "nmd-dots";
    var dots = [];
    slides.forEach(function (_, i) {
      var dot = document.createElement("button");
      dot.type = "button";
      dot.className = "nmd-dot" + (i === 0 ? " is-active" : "");
      dot.setAttribute("aria-label", "第 " + (i + 1) + " 张");
      dot.addEventListener("click", function () {
        show(i);
      });
      dotsWrap.appendChild(dot);
      dots.push(dot);
    });
    gallery.appendChild(dotsWrap);

    var index = 0;
    var timer = null;

    function show(i) {
      index = (i + slides.length) % slides.length;
      slides.forEach(function (s, k) {
        s.classList.toggle("is-active", k === index);
      });
      dots.forEach(function (d, k) {
        d.classList.toggle("is-active", k === index);
      });
    }

    function play() {
      if (timer || reducedMotion) return;
      timer = setInterval(function () {
        show(index + 1);
      }, INTERVAL);
      timers.add(timer);
    }

    function stop() {
      if (timer) {
        clearInterval(timer);
        timers.delete(timer);
        timer = null;
      }
    }

    // 悬停暂停，移开恢复：正在看的图不切走
    gallery.addEventListener("mouseenter", stop);
    gallery.addEventListener("mouseleave", play);

    // 滚出视口暂停、回到视口恢复，避免看不见的空转
    if ("IntersectionObserver" in window) {
      new IntersectionObserver(function (entries) {
        if (entries[0].isIntersecting) play();
        else stop();
      }).observe(gallery);
    }
    play();
  }

  window.document$.subscribe(function () {
    timers.forEach(function (t) {
      clearInterval(t);
    });
    timers.clear();
    document.querySelectorAll(".nmd-gallery").forEach(initGallery);
  });
})();
