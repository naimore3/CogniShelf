/**
 * 全局侧边栏导航与滚动高亮统一管理
 * =================================
 * 全站统一接管左侧导航栏（.md-sidebar--primary）与右侧目录栏（.md-sidebar--secondary）的交互与状态：
 *   1. 点击侧边栏链接后立即释放焦点，避免点击焦点残留为紫色或其他旧高亮；
 *   2. 统一处理页内锚点点击平滑滚动（含隐藏目录锚点与带阶段坐标的 Mermaid 图内锚点）；
 *   3. 全站统一计算右侧目录滚动追踪状态，并通过 MutationObserver 防止主题内置异步监听冲突：
 *      任意时刻仅高亮当前唯一阅读位置，上下滚动离开当前区域或回到顶部时旧高亮立即消退。
 */
(function () {
  "use strict";

  const ARGY_KEYS = new Set(["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End", " "]);

  let cleanupFns = [];
  let rafPending = false;
  let settleTimer = 0;
  let arrivalTimer = 0;
  let diagramObserver = null;
  let observedDiagram = null;
  let tocObserver = null;
  let navStates = new Map(); // tocNav -> { entries, activeIndex }
  let reconciling = false;

  let lockHash = "";
  let lockTargetY = -1;
  let lockUntil = 0;

  function getHeaderBottom() {
    const header = document.querySelector(".md-header");
    const tabs = document.querySelector(".md-tabs");
    let bottom = header ? header.getBoundingClientRect().bottom : 48;
    if (tabs) bottom = Math.max(bottom, tabs.getBoundingClientRect().bottom);
    return Math.max(48, bottom);
  }

  function getReadingLine() {
    return getHeaderBottom() + 28;
  }

  function getTargetScrollMargin() {
    return getHeaderBottom() + 16;
  }

  function getStageDiagramHost() {
    return document.querySelector(".mermaid.mermaid-stage-grid");
  }

  function parseDiagramStageMap(host) {
    if (!host || !host.dataset.mermaidStages) return null;
    try {
      const list = JSON.parse(host.dataset.mermaidStages);
      if (!Array.isArray(list)) return null;
      const map = new Map();
      for (const item of list) {
        if (item && typeof item.index === "number") map.set(item.index, item);
      }
      return map;
    } catch {
      return null;
    }
  }

  function getAnchorDocY(hash, diagramHost, stageMap) {
    const id = decodeURIComponent((hash || "").replace(/^#/, ""));
    if (!id) return null;

    const pm = id.match(/^path-stage-(\d+)$/);
    if (pm && diagramHost && stageMap) {
      const idx = parseInt(pm[1], 10);
      const meta = stageMap.get(idx);
      if (meta) {
        const rect = diagramHost.getBoundingClientRect();
        if (rect.height > 0 && meta.svgH > 0) {
          const scaleY = rect.height / Math.max(1, meta.svgH);
          return rect.top + window.scrollY + meta.y * scaleY;
        }
      }
    }

    const el = document.getElementById(id);
    if (!el || !el.isConnected) return null;
    return el.getBoundingClientRect().top + window.scrollY;
  }

  function blurSidebarFocus() {
    const active = document.activeElement;
    if (active instanceof HTMLElement && active.closest(".md-sidebar")) {
      active.blur();
    }
  }

  function collectSecondaryTocEntries(tocNav, diagramHost, stageMap) {
    const links = [...tocNav.querySelectorAll("a.md-nav__link[href]")];
    const entries = [];
    for (const link of links) {
      const hash = link.hash || "";
      if (!hash || !hash.startsWith("#")) continue;
      const docY = getAnchorDocY(hash, diagramHost, stageMap);
      if (docY === null) continue;
      entries.push({ link, hash, docY });
    }
    return entries;
  }

  function computeActiveIndex(entries) {
    if (!entries.length) return -1;

    if (lockHash && performance.now() < lockUntil) {
      const lockedIdx = entries.findIndex((e) => e.hash === lockHash);
      if (lockedIdx !== -1) return lockedIdx;
    }

    const triggerY = window.scrollY + getReadingLine();
    let activeIndex = -1;
    for (let i = 0; i < entries.length; i++) {
      if (entries[i].docY <= triggerY) {
        activeIndex = i;
      } else {
        break;
      }
    }

    const docH = document.documentElement.scrollHeight;
    const atBottom = window.scrollY > 10 && window.scrollY + window.innerHeight >= docH - 6;
    if (atBottom) {
      return entries.length - 1;
    }

    return activeIndex;
  }

  function needsReconcile(tocNav, entries, activeIndex) {
    const allLinks = tocNav.querySelectorAll("a.md-nav__link");
    if (activeIndex < 0) {
      for (const a of allLinks) {
        if (a.classList.contains("md-nav__link--active") || a.classList.contains("md-nav__link--passed")) {
          return true;
        }
      }
      return false;
    }

    const activeLink = entries[activeIndex]?.link;
    if (!activeLink || !activeLink.classList.contains("md-nav__link--active")) return true;

    let activeCount = 0;
    for (const a of allLinks) {
      if (a.classList.contains("md-nav__link--active")) {
        activeCount++;
        if (a !== activeLink) return true;
      }
    }
    if (activeCount !== 1) return true;

    for (let i = 0; i < entries.length; i++) {
      const shouldPass = i < activeIndex;
      if (entries[i].link.classList.contains("md-nav__link--passed") !== shouldPass) {
        return true;
      }
    }
    return false;
  }

  function keepActiveLinkVisible(tocNav, activeLink) {
    const scrollwrap = tocNav.closest(".md-sidebar__scrollwrap");
    if (!scrollwrap || !activeLink) return;
    const wrapRect = scrollwrap.getBoundingClientRect();
    const linkRect = activeLink.getBoundingClientRect();
    if (linkRect.top < wrapRect.top + 12 || linkRect.bottom > wrapRect.bottom - 12) {
      const delta = linkRect.top - wrapRect.top - wrapRect.height * 0.4;
      scrollwrap.scrollTo({ top: Math.max(0, scrollwrap.scrollTop + delta), behavior: "smooth" });
    }
  }

  function applyTocState(tocNav, entries, activeIndex, followScroll) {
    navStates.set(tocNav, { entries, activeIndex });
    reconciling = true;
    try {
      for (const a of tocNav.querySelectorAll("a.md-nav__link")) {
        a.classList.remove("md-nav__link--active", "md-nav__link--passed");
      }
      if (activeIndex >= 0 && activeIndex < entries.length) {
        for (let i = 0; i < activeIndex; i++) {
          entries[i].link.classList.add("md-nav__link--passed");
        }
        const activeEntry = entries[activeIndex];
        activeEntry.link.classList.add("md-nav__link--active");
        if (followScroll && tocNav.closest(".md-sidebar--secondary")) {
          keepActiveLinkVisible(tocNav, activeEntry.link);
        }
      }
    } finally {
      queueMicrotask(() => {
        reconciling = false;
      });
    }
  }

  function syncAllSidebars(followScroll) {
    blurSidebarFocus();
    const tocNavs = document.querySelectorAll(
      ".md-sidebar--secondary .md-nav--secondary, .md-sidebar--primary .md-nav--secondary"
    );
    if (!tocNavs.length) return;

    const diagramHost = getStageDiagramHost();
    const stageMap = parseDiagramStageMap(diagramHost);

    tocNavs.forEach((tocNav) => {
      const entries = collectSecondaryTocEntries(tocNav, diagramHost, stageMap);
      const activeIndex = computeActiveIndex(entries);
      applyTocState(tocNav, entries, activeIndex, followScroll);
    });
  }

  function reconcileTocNav(tocNav) {
    const state = navStates.get(tocNav);
    if (!state) return;
    if (!needsReconcile(tocNav, state.entries, state.activeIndex)) return;

    reconciling = true;
    try {
      for (const a of tocNav.querySelectorAll("a.md-nav__link")) {
        a.classList.remove("md-nav__link--active", "md-nav__link--passed");
      }
      if (state.activeIndex >= 0 && state.activeIndex < state.entries.length) {
        for (let i = 0; i < state.activeIndex; i++) {
          state.entries[i].link.classList.add("md-nav__link--passed");
        }
        state.entries[state.activeIndex].link.classList.add("md-nav__link--active");
      }
    } finally {
      queueMicrotask(() => {
        reconciling = false;
      });
    }
  }

  function scheduleSync(followScroll = false, withSettle = false) {
    if (!rafPending) {
      rafPending = true;
      requestAnimationFrame(() => {
        rafPending = false;
        syncAllSidebars(followScroll);
      });
    }
    if (withSettle) {
      clearTimeout(settleTimer);
      settleTimer = setTimeout(() => syncAllSidebars(false), 60);
    }
  }

  function releaseLock() {
    if (!lockHash && lockUntil === 0) return;
    lockHash = "";
    lockTargetY = -1;
    lockUntil = 0;
    clearTimeout(arrivalTimer);
  }

  function scrollToAnchor(hash, smooth = true) {
    const diagramHost = getStageDiagramHost();
    const stageMap = parseDiagramStageMap(diagramHost);
    const docY = getAnchorDocY(hash, diagramHost, stageMap);
    if (docY === null) return null;

    const targetTop = Math.max(0, docY - getTargetScrollMargin());
    window.scrollTo({ top: targetTop, behavior: smooth ? "smooth" : "auto" });

    const id = decodeURIComponent(hash.replace(/^#/, ""));
    const pm = id.match(/^path-stage-(\d+)$/);
    if (pm && diagramHost) {
      diagramHost.dispatchEvent(
        new CustomEvent("cognishelf:mermaid-highlight", { detail: { stageIndex: parseInt(pm[1], 10) } })
      );
    }
    return targetTop;
  }

  function armAnchorLock(hash, targetTop, smooth) {
    lockHash = hash;
    lockTargetY = targetTop;
    clearTimeout(arrivalTimer);
    const dist = Math.abs(targetTop - window.scrollY);
    const duration = smooth ? Math.min(1800, 450 + dist * 0.22) : 220;
    lockUntil = performance.now() + duration;
    arrivalTimer = setTimeout(() => {
      lockUntil = Math.min(lockUntil, performance.now() + 120);
    }, duration);
  }

  function watchDiagramHost() {
    const host = getStageDiagramHost();
    if (host === observedDiagram) return;
    if (diagramObserver) {
      diagramObserver.disconnect();
      diagramObserver = null;
    }
    observedDiagram = host;
    if (!host || typeof ResizeObserver !== "function") return;
    diagramObserver = new ResizeObserver(() => scheduleSync(false, true));
    diagramObserver.observe(host);
  }

  function watchTocNavs() {
    if (tocObserver) {
      tocObserver.disconnect();
      tocObserver = null;
    }
    if (typeof MutationObserver !== "function") return;
    const tocNavs = document.querySelectorAll(
      ".md-sidebar--secondary .md-nav--secondary, .md-sidebar--primary .md-nav--secondary"
    );
    if (!tocNavs.length) return;
    tocObserver = new MutationObserver((mutations) => {
      if (reconciling) return;
      const touchedNavs = new Set();
      for (const m of mutations) {
        const nav = m.target instanceof Element ? m.target.closest(".md-nav--secondary") : null;
        if (nav) touchedNavs.add(nav);
      }
      touchedNavs.forEach((nav) => reconcileTocNav(nav));
    });
    tocNavs.forEach((nav) => {
      tocObserver.observe(nav, { attributes: true, subtree: true, attributeFilter: ["class"] });
    });
  }

  function cleanup() {
    for (const fn of cleanupFns) fn();
    cleanupFns = [];
    clearTimeout(settleTimer);
    clearTimeout(arrivalTimer);
    releaseLock();
    navStates.clear();
    if (diagramObserver) {
      diagramObserver.disconnect();
      diagramObserver = null;
    }
    observedDiagram = null;
    if (tocObserver) {
      tocObserver.disconnect();
      tocObserver = null;
    }
  }

  function init() {
    cleanup();
    watchDiagramHost();
    watchTocNavs();

    const controller = new AbortController();
    const { signal } = controller;
    cleanupFns.push(() => controller.abort());

    // 1. 全局点击处理：释放侧边栏焦点 + 同页锚点平滑滚动
    document.addEventListener(
      "click",
      (e) => {
        const target = e.target instanceof Element ? e.target : null;
        if (!target) return;

        const a = target.closest("a");
        if (!a) return;

        const inSidebar = Boolean(a.closest(".md-sidebar"));
        const hash = a.hash || "";

        if (inSidebar && e.detail > 0) {
          a.blur();
        }

        if (!hash || !hash.startsWith("#")) return;
        if (a.origin !== location.origin || a.pathname !== location.pathname) return;

        const diagramHost = getStageDiagramHost();
        const stageMap = parseDiagramStageMap(diagramHost);
        if (getAnchorDocY(hash, diagramHost, stageMap) === null) return;

        e.preventDefault();
        e.stopPropagation();

        if (e.detail > 0) a.blur();
        history.replaceState(history.state, "", hash);

        const targetTop = scrollToAnchor(hash, true);
        if (targetTop !== null) {
          armAnchorLock(hash, targetTop, true);
          syncAllSidebars(false);
          scheduleSync(true, true);
        }
      },
      { capture: true, signal }
    );

    // 2. 用户主动滚动（滚轮 / 触控 / 键盘 / 按下）时立即解除点击锁与焦点，确保高亮随滚动实时消退与更新
    window.addEventListener(
      "wheel",
      () => {
        releaseLock();
        blurSidebarFocus();
        scheduleSync(false, false);
      },
      { passive: true, signal }
    );

    window.addEventListener(
      "touchmove",
      () => {
        releaseLock();
        blurSidebarFocus();
        scheduleSync(false, false);
      },
      { passive: true, signal }
    );

    window.addEventListener(
      "keydown",
      (e) => {
        if (ARGY_KEYS.has(e.key)) {
          releaseLock();
          blurSidebarFocus();
        }
      },
      { signal }
    );

    document.addEventListener(
      "pointerdown",
      (e) => {
        if (e.target instanceof Element && !e.target.closest(".md-sidebar")) {
          releaseLock();
          blurSidebarFocus();
        }
      },
      { passive: true, signal }
    );

    window.addEventListener(
      "scroll",
      () => {
        blurSidebarFocus();
        if (lockHash && lockTargetY >= 0 && Math.abs(window.scrollY - lockTargetY) <= 2) {
          releaseLock();
        }
        scheduleSync(false, false);
      },
      { passive: true, signal }
    );

    // 3. 窗口缩放与 hash 变更时重新计算并同步
    window.addEventListener("resize", () => scheduleSync(false, true), { passive: true, signal });

    window.addEventListener(
      "hashchange",
      () => {
        const hash = location.hash || "";
        if (hash) {
          const diagramHost = getStageDiagramHost();
          const stageMap = parseDiagramStageMap(diagramHost);
          const docY = getAnchorDocY(hash, diagramHost, stageMap);
          if (docY !== null) {
            armAnchorLock(hash, Math.max(0, docY - getTargetScrollMargin()), true);
          }
        }
        scheduleSync(false, true);
      },
      { signal }
    );

    // 4. Mermaid 图渲染完成后刷新锚点与目录状态
    document.addEventListener(
      "cognishelf:mermaid-rendered",
      () => {
        watchDiagramHost();
        const hash = location.hash || "";
        if (/^#path-stage-\d+$/.test(hash)) {
          requestAnimationFrame(() => {
            const targetTop = scrollToAnchor(hash, false);
            if (targetTop !== null) armAnchorLock(hash, targetTop, false);
          });
        }
        scheduleSync(false, true);
      },
      { signal }
    );

    // 5. 首次进入页面带锚点时定位
    const initHash = location.hash || "";
    if (initHash && initHash.startsWith("#")) {
      const diagramHost = getStageDiagramHost();
      const stageMap = parseDiagramStageMap(diagramHost);
      if (!/^#path-stage-\d+$/.test(initHash) && getAnchorDocY(initHash, diagramHost, stageMap) !== null) {
        requestAnimationFrame(() => {
          const targetTop = scrollToAnchor(initHash, false);
          if (targetTop !== null) armAnchorLock(initHash, targetTop, false);
          scheduleSync(false, true);
        });
      }
    }

    scheduleSync(false, true);
  }

  if (window.document$ && typeof window.document$.subscribe === "function") {
    window.document$.subscribe(init);
  } else if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init, { once: true });
  } else {
    init();
  }
})();
