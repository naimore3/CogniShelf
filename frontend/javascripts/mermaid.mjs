/**
 * Mermaid 统一加载器、主题配置、流程图美化与全屏视图
 * ==================================================
 * 单文件整合 Mermaid 全部前端逻辑，无多余拆分文件：
 *   1. 思维导图（mindmap）：内联 DeepSeek 配色（与原 mindmap.mjs 逐值等价）与 Shadow DOM 修正；
 *   2. 流程图（flowchart / graph）：按 subgraph 结构通用循环 10 色主题，配色由 mermaid.css
 *      的 --fc-* 变量驱动（穿透 closed Shadow DOM，明暗切换由 CSS 原生响应、零重绘）；
 *   3. 大型/多阶段流程图按需装配轻量视口与原生 <dialog> 全屏灯箱；
 *   4. 兼容 MkDocs Material 的 navigation.instant 换页与明暗模式实时切换。
 */

import mermaid from "https://cdn.jsdelivr.net/npm/mermaid@11.16.0/dist/mermaid.esm.min.mjs"

/* ----------------------------------------------------------------------------
 * 1. 思维导图配色（DeepSeek 12 色循环，浅/深色精确等价）与全局主题
 * ------------------------------------------------------------------------- */

const MM_HUES = [240, 60, 80, 270, 300, 330, 0, 30, 90, 150, 180, 210]

function buildMindmapTheme(dark) {
  const vars = { git0: dark ? "hsl(240, 100%, 60%)" : "hsl(240, 100%, 46.2745098039%)", gitBranchLabel0: "#ffffff" }
  MM_HUES.forEach((h, i) => {
    vars[`cScale${i}`] = dark
      ? `hsl(${h}, 100%, ${i === 1 ? 84 : 86}%)`
      : `hsl(${h}, 100%, ${i === 1 ? "73.5294117647" : "76.2745098039"}%)`
    vars[`cScaleLabel${i}`] = !dark && (i === 0 || i === 3) ? "#ffffff" : "#000000"
    vars[`cScaleInv${i}`] = dark
      ? i === 1 ? "hsl(150, 100%, 90%)" : `hsl(${(h + 180) % 360}, 100%, 92%)`
      : i === 1 ? "hsl(150, 100%, 83.5294117647%)" : `hsl(${(h + 180) % 360}, 100%, 86.2745098039%)`
  })
  return vars
}

const mindmapTheme = { light: buildMindmapTheme(false), dark: buildMindmapTheme(true) }

const mindmapCSS = {
  light: "/*mm-theme-extra*/\n.mindmap-node .nodeLabel p{color:#000}.mindmap-node.section-2 .nodeLabel p{color:#fff}.mindmap-node.section-root .nodeLabel p{color:#fff}",
  dark: "/*mm-theme-extra*/\n.mindmap-node .nodeLabel p{color:#000}.mindmap-node.section-root .nodeLabel p{color:#fff}",
}

const FONT =
  getComputedStyle(document.documentElement).getPropertyValue("--md-text-font").trim() ||
  '-apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif'

const FLOWCHART_CFG = {
  htmlLabels: true,
  curve: "basis",
  nodeSpacing: 22,
  rankSpacing: 38,
  diagramPadding: 16,
  padding: 12,
  subGraphTitleMargin: { top: 12, bottom: 18 },
}

const ZOOM_STEP = 1.22
const MM_MARK = "/*mm-theme-extra"
const mmShapeCache = {}

function getMode() {
  const scheme =
    document.body?.getAttribute("data-md-color-scheme") ||
    document.documentElement.getAttribute("data-md-color-scheme")
  if (scheme === "slate") return "dark"
  if (scheme === "default") return "light"
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"
}

function diagramKind(text) {
  if (typeof text !== "string") return "other"
  if (/^\s*mindmap\b/i.test(text)) return "mindmap"
  if (/^\s*(flowchart|graph)\b/i.test(text)) return "flowchart"
  return "other"
}

function buildMindmapShapeCSS(vars) {
  const shapes = ["rect", "path", "circle", "polygon"]
  const push = (sec, c) => shapes.map((el) => `.mindmap-node.section-${sec} ${el}{fill:${c};stroke:${c};stroke-width:1px}`)
  return [
    ...MM_HUES.flatMap((_, i) => push(i, vars["cScale" + ((i + 1) % 12)])),
    ...push(-1, vars.cScale0),
    ...push("root", vars.git0),
  ].join("\n")
}

function applyThemeConfig(mode = getMode()) {
  const mmVars = mindmapTheme[mode]
  mmShapeCache[mode] ||= buildMindmapShapeCSS(mmVars)
  const baseCss = (mermaid.mermaidAPI.getConfig().themeCSS || "").split(MM_MARK)[0].replace(/\s+$/, "")
  mermaid.mermaidAPI.updateSiteConfig({
    theme: "base",
    look: "classic",
    flowchart: FLOWCHART_CFG,
    themeCSS: `${baseCss}${mindmapCSS[mode]}\n${mmShapeCache[mode]}`,
    themeVariables: { darkMode: mode === "dark", fontFamily: FONT, ...mmVars },
  })
}

/* ----------------------------------------------------------------------------
 * 2. 通用流程图 SVG 增强（零业务耦合，样式由 --fc-* 变量驱动）
 * ------------------------------------------------------------------------- */

function parseFlowchartMeta(text) {
  const stages = []
  const nodeStage = new Map()
  let cur = 0
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line || line.startsWith("%%")) continue
    const sg = line.match(/^subgraph\s+([^\s\[]+?)(?:\s*\[\s*"?([^"\]]*)"?\s*\])?$/)
    if (sg) {
      cur = stages.length + 1
      stages.push({ index: cur, title: (sg[2] || sg[1]).trim() })
    } else if (line === "end") {
      cur = 0
    } else if (cur) {
      const nd = line.match(/^([A-Za-z0-9_-]+)\s*\[\s*"([^"]*)"\s*\]/)
      if (nd) nodeStage.set(nd[1], cur)
    }
  }
  return { stages, nodeStage }
}

function padForeignObject(group, dx, dy) {
  const fo = group?.querySelector("foreignObject")
  if (!fo) return
  const w = parseFloat(fo.getAttribute("width") || "0")
  const h = parseFloat(fo.getAttribute("height") || "24")
  if (w > 0) fo.setAttribute("width", String(Math.round(w + dx)))
  if (h > 0) fo.setAttribute("height", String(Math.round(h + dy)))
  const tm = (group.getAttribute("transform") || "").match(/translate\(\s*([-\d.]+)[,\s]+([-\d.]+)\s*\)/)
  if (tm) group.setAttribute("transform", `translate(${parseFloat(tm[1]) - dx / 2},${parseFloat(tm[2]) - dy / 2})`)
}

function buildFlowchartStyle(id) {
  const s = `#${id}`
  return `
${s}{font-family:${FONT}!important;overflow:visible}
${s} .cluster rect{rx:16px!important;ry:16px!important}
${s} .cluster-label div{font-family:${FONT}!important;display:inline-block!important;overflow:visible!important;white-space:nowrap!important;padding:3px 14px!important;border-radius:999px!important;background:color-mix(in srgb,var(--s-accent,var(--fc-accent)) var(--fc-badge-mix),var(--fc-card))!important;border:1px solid color-mix(in srgb,var(--s-accent,var(--fc-accent)) var(--fc-badge-bd),transparent)!important;box-shadow:0 1px 4px var(--fc-shadow)!important;line-height:1.45!important}
${s} .cluster-label span,${s} .cluster-label p{font-family:${FONT}!important;font-size:13.5px!important;font-weight:700!important;letter-spacing:.03em!important;color:var(--s-accent,var(--fc-accent))!important;fill:var(--s-accent,var(--fc-accent))!important;background:transparent!important;margin:0!important}
${s} .node rect.basic.label-container,${s} .node rect{rx:8px!important;ry:8px!important}
${s} .nodeLabel,${s} .nodeLabel p,${s} .label div{font-family:${FONT}!important;font-size:13px!important;line-height:1.42!important}
${s} .flowchart-link{stroke-linecap:round;stroke-linejoin:round;stroke-width:1.75px!important}
${s} .fc-stage,${s} .fc-node{--s-accent:var(--fc-accent);--s-rgb:124,58,237}
${s} .fc-stage>rect{fill:color-mix(in srgb,var(--s-accent) var(--fc-cluster-mix),var(--fc-surface))!important;stroke:color-mix(in srgb,var(--s-accent) var(--fc-cluster-bd),transparent)!important;stroke-width:1.5px!important;filter:drop-shadow(0 4px 12px var(--fc-shadow))}
${s} .fc-node rect.basic.label-container{fill:var(--fc-card)!important;stroke:color-mix(in srgb,var(--s-accent) var(--fc-node-bd),transparent)!important;stroke-width:1.4px!important;filter:drop-shadow(0 2px 5px var(--fc-shadow));transition:stroke-width .16s ease,filter .16s ease,fill .16s ease}
${s} .fc-node .label,${s} .fc-node .label div,${s} .fc-node .nodeLabel,${s} .fc-node .nodeLabel p{color:var(--fc-fg)!important;fill:var(--fc-fg)!important;font-weight:500!important}
${s} .fc-node:hover rect.basic.label-container{fill:color-mix(in srgb,var(--s-accent) 12%,var(--fc-card))!important;stroke:var(--s-accent)!important;stroke-width:2.1px!important;filter:drop-shadow(0 4px 10px rgba(var(--s-rgb),0.26))}
${s} .fc-node-lab rect.basic.label-container{fill:color-mix(in srgb,var(--s-accent) 12%,var(--fc-card))!important;stroke:color-mix(in srgb,var(--s-accent) 80%,transparent)!important;stroke-dasharray:4 2.5}
${s} .fc-node-lab .nodeLabel p{font-weight:600!important}
${s} .fc-node-accent rect.basic.label-container{fill:var(--s-accent)!important;stroke:var(--s-accent)!important;stroke-width:1.8px!important}
${s} .fc-node-accent .label,${s} .fc-node-accent .label div,${s} .fc-node-accent .nodeLabel,${s} .fc-node-accent .nodeLabel p{color:#fff!important;fill:#fff!important;font-weight:700!important}
${s} .fc-edge-in{stroke:var(--s-accent,var(--fc-accent))!important}
${s} .fc-edge-cross{stroke:var(--fc-line)!important;stroke-dasharray:5 3.5;opacity:.9}
${s} .marker path,${s} .arrowMarkerPath{fill:context-stroke!important;stroke:context-stroke!important}
${s} .edgeLabel .labelBkg{border-radius:999px!important;padding:1px 8px!important;font-family:${FONT}!important;font-size:11.5px!important;font-weight:500!important;position:relative;z-index:2}
${s} .fc-el-in .labelBkg{background:color-mix(in srgb,var(--s-accent,var(--fc-accent)) var(--fc-badge-mix),var(--fc-card))!important;border:1px solid color-mix(in srgb,var(--s-accent,var(--fc-accent)) 52%,transparent)!important}
${s} .fc-el-in p,${s} .fc-el-in span.edgeLabel{color:var(--s-accent,var(--fc-accent))!important;fill:var(--s-accent,var(--fc-accent))!important;background:transparent!important}
${s} .fc-el-cross .labelBkg{background:var(--fc-pill-bg)!important;border:1px solid var(--fc-pill-bd)!important}
${s} .fc-el-cross p,${s} .fc-el-cross span.edgeLabel{color:var(--fc-pill-fg)!important;fill:var(--fc-pill-fg)!important;background:transparent!important}`
}

function enhanceFlowchartSvg(svgText, id, sourceText) {
  const { stages, nodeStage } = parseFlowchartMeta(sourceText)
  const nodeCount = (svgText.match(/class="[^"]*\bnode\b/g) || []).length
  const fallback = { svg: svgText, stages, nodeCount }

  try {
    const doc = new DOMParser().parseFromString(svgText.replace(/<br(\s*)>/gi, "<br$1/>").replace(/<hr(\s*)>/gi, "<hr$1/>"), "image/svg+xml")
    const svgEl = doc.documentElement
    if (!svgEl || svgEl.nodeName.toLowerCase() !== "svg" || doc.querySelector("parsererror")) return fallback

    const stageStyle = (i) => {
      const c = ((i - 1) % 10) + 1
      return `--s-accent:var(--fc-${c});--s-rgb:var(--fc-${c}-rgb)`
    }

    svgEl.querySelectorAll("g.cluster").forEach((cl, i) => {
      const cid = (cl.getAttribute("id") || "").replace(`${id}-`, "")
      const idx = stages.find((st) => st.id === cid)?.index || stages.find((st) => st.title === cl.querySelector(".cluster-label")?.textContent?.trim())?.index || i + 1
      cl.classList.add("fc-stage", `fc-stage-${idx}`)
      cl.setAttribute("style", stageStyle(idx))
      padForeignObject(cl.querySelector(".cluster-label"), 32, 6)
    })

    svgEl.querySelectorAll("g.node").forEach((nd) => {
      const m = (nd.getAttribute("id") || "").match(/-flowchart-([A-Za-z0-9_-]+)-\d+$/)
      const st = m?.[1] ? nodeStage.get(m[1]) : null
      nd.classList.add("fc-node")
      if (st) nd.setAttribute("style", stageStyle(st))
    })

    const hasStages = stages.length > 0
    const tagEdge = (el, s1, s2, inCls, outCls) => {
      if (s1 && s1 === s2) {
        el.classList.add(inCls)
        el.setAttribute("style", stageStyle(s1))
      } else {
        el.classList.add(outCls)
      }
    }

    if (hasStages) {
      svgEl.querySelectorAll("path.flowchart-link, g.edgePath path.path").forEach((lnk) => {
        const m = (lnk.getAttribute("id") || "").match(/-L_([A-Za-z0-9_-]+)_([A-Za-z0-9_-]+)_\d+$/)
        if (m) tagEdge(lnk, nodeStage.get(m[1]), nodeStage.get(m[2]), "fc-edge-in", "fc-edge-cross")
      })
      svgEl.querySelectorAll("g.edgeLabel").forEach((el) => {
        const lblG = el.querySelector("g.label")
        const m = (lblG?.getAttribute("data-id") || "").match(/^L_([A-Za-z0-9_-]+)_([A-Za-z0-9_-]+)_\d+$/)
        if (!m) return
        tagEdge(el, nodeStage.get(m[1]), nodeStage.get(m[2]), "fc-el-in", "fc-el-cross")
        padForeignObject(lblG, 12, 2)
      })
    }

    const style = doc.createElementNS("http://www.w3.org/2000/svg", "style")
    style.textContent = buildFlowchartStyle(id)
    svgEl.appendChild(style)
    return { svg: new XMLSerializer().serializeToString(doc), stages, nodeCount: svgEl.querySelectorAll("g.node").length }
  } catch {
    return fallback
  }
}

/* ----------------------------------------------------------------------------
 * 3. 轻量视口与原生 <dialog> 全屏灯箱
 * ------------------------------------------------------------------------- */

let activeDialog = null

export function closeMermaidFullscreen() {
  if (activeDialog?.open) activeDialog.close()
}

function getSvgSize(root) {
  const vb = (root?.querySelector("svg")?.getAttribute("viewBox") || "").trim().split(/[\s,]+/).map(Number)
  return vb.length === 4 && vb[2] > 0 && vb[3] > 0 ? { w: vb[2], h: vb[3] } : null
}

function getStageRectInSvg(el, svgEl) {
  const b = el.getBBox()
  const elM = el.getCTM?.()
  const svgM = svgEl.getCTM?.()
  if (elM && svgM) {
    const m = svgM.inverse().multiply(elM)
    const x1 = b.x * m.a + b.y * m.c + m.e
    const y1 = b.x * m.b + b.y * m.d + m.f
    const x2 = (b.x + b.width) * m.a + (b.y + b.height) * m.c + m.e
    const y2 = (b.x + b.width) * m.b + (b.y + b.height) * m.d + m.f
    return { x: Math.min(x1, x2), y: Math.min(y1, y2), w: Math.abs(x2 - x1), h: Math.abs(y2 - y1) }
  }
  return b
}

function viewerTitle(stages, nodeCount) {
  return stages.length >= 4 ? `${stages.length} 个模块 · ${nodeCount} 个节点` : "流程关系图"
}

function openFullscreen(shadowRoot, stages, nodeCount) {
  closeMermaidFullscreen()
  const svgEl = shadowRoot?.querySelector("svg")
  const dims = getSvgSize(shadowRoot)
  if (!svgEl || !dims) return

  const title = viewerTitle(stages, nodeCount)
  const dlg = document.createElement("dialog")
  dlg.className = "mv-dialog"
  dlg.setAttribute("aria-label", title)
  dlg.innerHTML = `
    <div class="mv-dialog__head">
      <strong>${title}</strong>
      <span class="mv-dialog__tip">滚轮缩放 · 拖拽平移 · Esc 关闭</span>
      <div class="mv-dialog__acts">
        <button type="button" class="mv-btn" data-a="out" title="缩小">−</button>
        <button type="button" class="mv-btn mv-scale" data-a="fit" title="适应窗口">100%</button>
        <button type="button" class="mv-btn" data-a="in" title="放大">＋</button>
        <button type="button" class="mv-btn" data-a="actual">1:1</button>
        <button type="button" class="mv-btn" data-a="fit-width">适应宽度</button>
        <button type="button" class="mv-btn" data-a="close" aria-label="关闭">×</button>
      </div>
    </div>
    ${
      stages.length >= 4
        ? `<div class="mv-dialog__stages">
             <button type="button" class="mv-chip is-active" data-st="all">全览</button>
             ${stages.map((st) => `<button type="button" class="mv-chip" data-st="${st.index}" title="${st.title}">${st.title.split(/[：:]/)[0] || `模块${st.index}`}</button>`).join("")}
           </div>`
        : ""
    }
    <div class="mv-dialog__stage"><div class="mv-dialog__canvas"></div></div>
  `

  const viewport = dlg.querySelector(".mv-dialog__stage")
  const canvas = dlg.querySelector(".mv-dialog__canvas")
  const scaleBtn = dlg.querySelector(".mv-scale")
  const chips = [...dlg.querySelectorAll(".mv-chip")]
  let scale = 1
  let tx = 0
  let ty = 0
  let lastLabel = ""

  canvas.style.cssText = `width:${dims.w}px;height:${dims.h}px`
  canvas.appendChild(svgEl.cloneNode(true))

  const apply = (syncScale = true) => {
    canvas.style.transform = `translate(${tx}px,${ty}px) scale(${scale})`
    if (syncScale) {
      const lbl = `${Math.round(scale * 100)}%`
      if (lbl !== lastLabel && scaleBtn) { lastLabel = lbl; scaleBtn.textContent = lbl }
    }
  }
  const setChip = (v) => chips.forEach((c) => c.classList.toggle("is-active", c.dataset.st === String(v)))
  const vpSize = () => [viewport.clientWidth || 800, viewport.clientHeight || 600]
  const zoomTo = (next, nx, ny, chip) => {
    scale = Math.max(0.18, Math.min(2.8, next))
    tx = nx
    ty = ny
    apply()
    if (chip !== undefined) setChip(chip)
  }

  const fitAll = () => {
    const [vw, vh] = vpSize()
    const s = Math.min((vw - 36) / dims.w, (vh - 36) / dims.h)
    zoomTo(s, (vw - dims.w * Math.max(0.18, Math.min(2, s))) / 2, (vh - dims.h * Math.max(0.18, Math.min(2, s))) / 2, "all")
  }
  const fitWidth = () => {
    const [vw] = vpSize()
    const s = Math.max(0.35, Math.min(1.15, (vw - 48) / dims.w))
    zoomTo(s, (vw - dims.w * s) / 2, 20, "all")
  }
  const centerActual = () => zoomTo(1, ((vpSize()[0]) - dims.w) / 2, 24)

  const zoomAt = (cx, cy, next) => {
    const r = viewport.getBoundingClientRect()
    const px = cx - r.left
    const py = cy - r.top
    const clamped = Math.max(0.18, Math.min(2.8, next))
    const ratio = clamped / scale
    zoomTo(clamped, px - (px - tx) * ratio, py - (py - ty) * ratio)
  }
  const jumpStage = (idx) => {
    const target = canvas.querySelector(`.fc-stage-${idx}`)
    if (!target) return
    const r = getStageRectInSvg(target, canvas.querySelector("svg"))
    const [vw, vh] = vpSize()
    const s = Math.max(0.45, Math.min(1.05, Math.min((vw - 64) / r.w, (vh - 72) / r.h)))
    zoomTo(s, (vw - r.w * s) / 2 - r.x * s, (vh - r.h * s) / 2 - r.y * s, idx)
  }

  const ac = new AbortController()
  const { signal } = ac
  dlg.addEventListener("click", (e) => {
    if (e.target === dlg) return dlg.close()
    const btn = e.target.closest("button")
    if (!btn) return
    if (btn.dataset.st !== undefined) return btn.dataset.st === "all" ? fitAll() : jumpStage(Number(btn.dataset.st))
    const a = btn.dataset.a
    if (a === "close") dlg.close()
    else if (a === "fit") fitAll()
    else if (a === "fit-width") fitWidth()
    else if (a === "actual") centerActual()
    else if (a === "in" || a === "out") {
      const r = viewport.getBoundingClientRect()
      zoomAt(r.left + r.width / 2, r.top + r.height / 2, a === "in" ? scale * ZOOM_STEP : scale / ZOOM_STEP)
    }
  }, { signal })
  viewport.addEventListener("wheel", (e) => {
    e.preventDefault()
    zoomAt(e.clientX, e.clientY, e.deltaY < 0 ? scale * 1.14 : scale / 1.14)
  }, { passive: false, signal })

  let drag = null
  viewport.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return
    drag = { x: e.clientX, y: e.clientY, tx, ty }
    viewport.setPointerCapture(e.pointerId)
    viewport.classList.add("is-dragging")
  }, { signal })
  viewport.addEventListener("pointermove", (e) => {
    if (!drag) return
    tx = drag.tx + (e.clientX - drag.x)
    ty = drag.ty + (e.clientY - drag.y)
    apply(false)
  }, { signal })
  const stopDrag = () => { drag = null; viewport.classList.remove("is-dragging") }
  viewport.addEventListener("pointerup", stopDrag, { signal })
  viewport.addEventListener("pointercancel", stopDrag, { signal })
  viewport.addEventListener("dblclick", (e) => { e.preventDefault(); Math.abs(scale - 1) < 0.08 ? fitAll() : centerActual() }, { signal })
  dlg.addEventListener("close", () => { ac.abort(); if (activeDialog === dlg) activeDialog = null; dlg.remove() }, { once: true })

  document.body.appendChild(dlg)
  activeDialog = dlg
  dlg.showModal()
  requestAnimationFrame(fitAll)
}

function attachViewer(host, shadowRoot, stages, nodeCount) {
  if (!host?.isConnected || !shadowRoot || host.closest(".mermaid-viewer")) return null
  const dims = getSvgSize(shadowRoot)
  if (!dims || !(stages.length >= 4 || dims.h / dims.w > 1.65 || dims.w > 960)) return null

  const isTall = dims.h / dims.w > 1.65
  const ac = new AbortController()
  const { signal } = ac

  const viewer = document.createElement("div")
  viewer.className = `mermaid-viewer${isTall ? " mermaid-viewer--tall" : ""}`
  viewer.innerHTML = `
    <div class="mermaid-viewer__bar">
      <span class="mermaid-viewer__title"><i></i>${viewerTitle(stages, nodeCount)}</span>
      <div class="mermaid-viewer__acts">
        ${isTall ? '<button type="button" class="mv-btn" data-v="expand">展开全部</button>' : ""}
        <button type="button" class="mv-btn mv-btn--primary" data-v="fullscreen">全屏查看</button>
      </div>
    </div>
    <div class="mermaid-viewer__vp"><div class="mermaid-viewer__canvas"></div></div>`
  host.parentNode.insertBefore(viewer, host)
  viewer.querySelector(".mermaid-viewer__canvas").appendChild(host)

  let expanded = !isTall
  viewer.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-v]")
    if (!btn) return
    if (btn.dataset.v === "fullscreen") openFullscreen(shadowRoot, stages, nodeCount)
    else if (btn.dataset.v === "expand") {
      expanded = !expanded
      viewer.classList.toggle("is-expanded", expanded)
      btn.textContent = expanded ? "收起预览" : "展开全部"
    }
  }, { signal })
  viewer.addEventListener("dblclick", () => openFullscreen(shadowRoot, stages, nodeCount), { signal })
  return () => { ac.abort(); if (viewer.isConnected && host.isConnected) viewer.replaceWith(host) }
}

/* ----------------------------------------------------------------------------
 * 4. Material 集成与生命周期
 * ------------------------------------------------------------------------- */

const originalInit = mermaid.initialize.bind(mermaid)
const originalRender = mermaid.render.bind(mermaid)
const activeMindmaps = new Map()
const viewerDisposers = new Set()
let currentMode = getMode()
let rerenderQueued = false

mermaid.initialize = (config) => {
  originalInit(config)
  applyThemeConfig(getMode())
}

async function renderStyled(id, text, container, mode) {
  const res = await originalRender(id, text, container)
  const kind = diagramKind(text)
  if (kind === "flowchart") {
    const { svg, stages, nodeCount } = enhanceFlowchartSvg(res.svg, id, text)
    return { res, svg, kind, stages, nodeCount }
  }
  return { res, svg: res.svg, kind, stages: [], nodeCount: 0 }
}

mermaid.render = async (id, text, container) => {
  const { res, svg, kind, stages, nodeCount } = await renderStyled(id, text, container, getMode())
  const bind = (shadowRoot) => {
    if (typeof res.bindFunctions === "function") res.bindFunctions(shadowRoot)
    const host = shadowRoot?.host || (container instanceof Element ? container : null)
    if (!host) return
    if (kind === "mindmap") activeMindmaps.set(host, { id, text, shadowRoot })
    else if (kind === "flowchart") {
      queueMicrotask(() => {
        const dispose = attachViewer(host, shadowRoot, stages, nodeCount)
        if (dispose) viewerDisposers.add(dispose)
      })
    }
  }
  return { ...res, svg, bindFunctions: bind, fn: bind }
}

window.mermaid = mermaid
mermaid.initialize({ startOnLoad: false, securityLevel: "loose" })

// 明暗切换：流程图由 CSS 变量即时生效，仅按需重绘 mindmap
function onSchemeMutated() {
  const next = getMode()
  if (next === currentMode) return
  currentMode = next
  applyThemeConfig(next)
  if (!activeMindmaps.size || rerenderQueued) return
  rerenderQueued = true
  requestAnimationFrame(async () => {
    rerenderQueued = false
    const targetMode = currentMode
    for (const [host, rec] of activeMindmaps) {
      if (!host.isConnected) { activeMindmaps.delete(host); continue }
      const fresh = await renderStyled(rec.id, rec.text, undefined, targetMode)
      rec.shadowRoot.innerHTML = fresh.svg
    }
  })
}

const schemeObs = new MutationObserver(onSchemeMutated)
const obsOpts = { attributes: true, attributeFilter: ["data-md-color-scheme"] }
schemeObs.observe(document.documentElement, obsOpts)
if (document.body) schemeObs.observe(document.body, obsOpts)
else document.addEventListener("DOMContentLoaded", () => document.body && schemeObs.observe(document.body, obsOpts), { once: true })

if (window.document$?.subscribe) {
  window.document$.subscribe(() => {
    closeMermaidFullscreen()
    viewerDisposers.forEach((fn) => fn())
    viewerDisposers.clear()
    activeMindmaps.clear()
  })
}
