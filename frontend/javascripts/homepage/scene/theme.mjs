import * as THREE from "three";

/**
 * 读取站点主题变量并应用到画布：清屏色跟随页面背景。
 */
export function applyTheme(renderer) {
  const bg = getComputedStyle(document.documentElement)
    .getPropertyValue("--md-default-bg-color")
    .trim();

  renderer.setClearColor(bg, 1);
}

/** 监听明暗主题切换，变化时重新应用配色。 */
export function watchTheme(renderer) {
  const observer = new MutationObserver(() => applyTheme(renderer));
  observer.observe(document.body, {
    attributes: true,
    attributeFilter: ["data-md-color-scheme"],
  });
  return observer;
}
