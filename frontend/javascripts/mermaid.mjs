/**
 * Mermaid 统一加载器、主题配置与平铺流程图渲染器
 * ==================================================
 * 单文件整合 Mermaid 全部前端逻辑，无内嵌滚动视口窗口：
 *   1. 思维导图（mindmap）：DeepSeek 12 色循环配色与 Shadow DOM 修正；
 *   2. 纯阶段内学习路径流程图（含 subgraph 且节点归属阶段、无跨阶段连线）：
 *      按页面正文实际字号直接平铺全页展开，无连线遮挡；
 *   3. 普通流程图及含跨阶段连线的流程图（flowchart / graph）：
 *      按正文字号紧凑渲染、居中对齐、无内嵌窗口，配色由 mermaid.css 的 --fc-* 变量驱动；
 *   4. 兼容 MkDocs Material 的 navigation.instant 换页与明暗模式实时切换。
 */

import mermaid from "https://cdn.jsdelivr.net/npm/mermaid@11.16.0/dist/mermaid.esm.min.mjs"

/* ----------------------------------------------------------------------------
 * 1. 思维导图配色（DeepSeek 12 色循环，浅/深色精确等价）与全局配置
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
  getComputedStyle(document.documentElement).getPropertyValue("--md-text-font").trim() || "sans-serif"

const MM_MARK = "/*mm-theme-extra"
const mmShapeCache = {}
const activeMindmaps = new Map()
let currentMode = getMode()
let rerenderQueued = false

function getMode() {
  const scheme =
    document.body?.getAttribute("data-md-color-scheme") ||
    document.documentElement.getAttribute("data-md-color-scheme")
  if (scheme === "slate") return "dark"
  if (scheme === "default") return "light"
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"
}

function getBodyFontSize() {
  const el = document.querySelector(".md-content__inner p, .md-content__inner li")
  const fs = el ? parseFloat(getComputedStyle(el).fontSize) : 16
  return Number.isFinite(fs) && fs >= 14 ? fs : 16
}

function getAvailableContentWidth(host, container) {
  const candidates = [
    host?.parentElement?.clientWidth,
    host?.clientWidth,
    container instanceof Element ? container.clientWidth : 0,
    document.querySelector(".md-content__inner")?.clientWidth,
  ]
  for (const w of candidates) {
    if (w && w >= 240) return Math.floor(w - 4)
  }
  return 680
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

function buildFlowchartCfg() {
  return {
    htmlLabels: true,
    curve: "basis",
    nodeSpacing: 18,
    rankSpacing: 32,
    diagramPadding: 8,
    padding: 4,
    wrappingWidth: 280,
    subGraphTitleMargin: { top: 10, bottom: 10 },
    useMaxWidth: true,
  }
}

function applyThemeConfig(mode = getMode()) {
  const mmVars = mindmapTheme[mode]
  const bodyFontSize = getBodyFontSize()
  mmShapeCache[mode] ||= buildMindmapShapeCSS(mmVars)
  const baseCss = (mermaid.mermaidAPI.getConfig().themeCSS || "").split(MM_MARK)[0].replace(/\s+$/, "")
  mermaid.mermaidAPI.updateSiteConfig({
    theme: "base",
    look: "classic",
    flowchart: buildFlowchartCfg(),
    themeCSS: `${baseCss}${mindmapCSS[mode]}\n${mmShapeCache[mode]}`,
    themeVariables: { darkMode: mode === "dark", fontFamily: FONT, fontSize: `${bodyFontSize}px`, ...mmVars },
  })
}

/* ----------------------------------------------------------------------------
 * 2. 通用 Mermaid 流程图解析器与纯阶段内平铺布局/直连渲染器
 * ------------------------------------------------------------------------- */

function parseFlowchartGraph(src) {
  const stages = []
  const nodes = new Map()
  const edges = []
  let curStage = null
  let edgeSeq = 0

  for (const raw of src.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line || line.startsWith("%%")) continue
    if (/^(flowchart|graph)\b/i.test(line)) continue
    if (/^direction\s+(TB|TD|BT|LR|RL)$/i.test(line)) continue

    const sg = line.match(/^subgraph\s+([^\s\[]+?)(?:\s*\[\s*"?([^"]*)"?\s*\])?$/)
    if (sg) {
      const id = sg[1]
      const title = (sg[2] || sg[1]).trim()
      curStage = { id, title, index: stages.length + 1, nodeIds: [] }
      stages.push(curStage)
      continue
    }
    if (line === "end") {
      curStage = null
      continue
    }

    if (!/(-->|-.->|---|~~~)/.test(line)) {
      const reN = /([A-Za-z0-9_-]+)\s*\[\s*"([^"]*)"\s*\]/g
      let m
      while ((m = reN.exec(line))) {
        const id = m[1]
        const label = m[2]
        if (!nodes.has(id)) {
          nodes.set(id, { id, label, stageId: curStage ? curStage.id : null })
          if (curStage) curStage.nodeIds.push(id)
        }
      }
      continue
    }

    const segs = line.split(/\s*(-->|-.->|~~~)(?:\s*\|\s*"?([^"|]*)"?\s*\|)?\s*/)
    const ensureNode = (tok) => {
      const m = tok.trim().match(/^([A-Za-z0-9_-]+)(?:\s*\[\s*"([^"]*)"\s*\])?$/)
      if (!m) return null
      const id = m[1]
      const label = m[2]
      if (!nodes.has(id)) {
        nodes.set(id, { id, label: label ?? id, stageId: curStage ? curStage.id : null })
        if (curStage) curStage.nodeIds.push(id)
      } else if (label !== undefined) {
        nodes.get(id).label = label
      }
      return id
    }
    for (let i = 0; i + 2 < segs.length; i += 3) {
      const srcId = ensureNode(segs[i])
      const kind = segs[i + 1]
      const lbl = (segs[i + 2] || "").trim()
      const dstId = ensureNode(segs[i + 3])
      if (srcId && dstId && kind !== "~~~") {
        edges.push({ id: "E" + ++edgeSeq, from: srcId, to: dstId, label: lbl })
      }
    }
  }
  return { stages, nodes, edges }
}

function canUseStageGrid(graph) {
  if (graph.stages.length < 2 || graph.nodes.size < 5) return false
  if (graph.stages.some((s) => s.nodeIds.length === 0)) return false
  for (const nd of graph.nodes.values()) {
    if (!nd.stageId) return false
  }
  // 仅对纯阶段内实线学习路径图启用自定义平铺布局；若含跨阶段连线则交由 Mermaid 原生渲染
  return !graph.edges.some((e) => graph.nodes.get(e.from)?.stageId !== graph.nodes.get(e.to)?.stageId)
}

function measureText(label, fontSize, fontWeight, lineHeight, padX, padY) {
  const lines = String(label).split(/<br\s*\/?>/i)
  const meas = document.createElement("div")
  meas.style.cssText =
    `position:fixed;visibility:hidden;left:-9999px;top:-9999px;` +
    `font-family:${FONT};font-size:${fontSize}px;font-weight:${fontWeight};` +
    `line-height:${lineHeight};white-space:nowrap;display:inline-flex;flex-direction:column;` +
    `align-items:center;text-align:center;box-sizing:border-box;`
  for (const ln of lines) {
    const d = document.createElement("div")
    d.textContent = ln
    meas.appendChild(d)
  }
  document.body.appendChild(meas)
  const rect = meas.getBoundingClientRect()
  document.body.removeChild(meas)
  return {
    lines,
    textW: Math.ceil(rect.width),
    textH: Math.ceil(rect.height),
    boxW: Math.ceil(rect.width) + padX * 2,
    boxH: Math.ceil(rect.height) + padY * 2,
  }
}

function splitStageTitle(rawTitle) {
  const m = rawTitle.match(/^([^：:]{1,8})[：:]\s*(.+)$/)
  if (m) return { badge: m[1].trim(), name: m[2].trim() }
  return { badge: "", name: rawTitle }
}

function getStageTopology(ids, preds, succs) {
  const idSet = new Set(ids)
  const edges = []
  for (const u of ids) {
    for (const v of succs.get(u) || []) {
      if (v !== u && idSet.has(v)) edges.push({ from: u, to: v })
    }
  }
  const roots = ids.filter((id) => preds.get(id).length === 0)
  return { idSet, edges, roots }
}

function decomposeComponents(ids, preds, succs) {
  const visited = new Set()
  const comps = []
  for (const id of ids) {
    if (visited.has(id)) continue
    const comp = []
    const q = [id]
    visited.add(id)
    while (q.length) {
      const u = q.shift()
      comp.push(u)
      for (const v of [...(succs.get(u) || []), ...(preds.get(u) || [])]) {
        if (!visited.has(v)) {
          visited.add(v)
          q.push(v)
        }
      }
    }
    comp.sort((a, b) => ids.indexOf(a) - ids.indexOf(b))
    const compSet = new Set(comp)
    const edges = []
    for (const u of comp) {
      for (const v of succs.get(u) || []) {
        if (v !== u && compSet.has(v)) edges.push({ from: u, to: v })
      }
    }
    const roots = comp.filter((id) => preds.get(id).length === 0)
    const isLinearChain =
      comp.length >= 2 &&
      roots.length === 1 &&
      edges.length === comp.length - 1 &&
      comp.every((id) => preds.get(id).length <= 1 && succs.get(id).length <= 1)
    comps.push({ ids: comp, edges, roots, isLinearChain, isSingle: comp.length === 1 })
  }
  return comps
}

function buildChainOrder(compIds, preds, succs) {
  const root = compIds.find((id) => preds.get(id).length === 0) || compIds[0]
  const order = []
  const seen = new Set()
  let cur = root
  while (cur && !seen.has(cur)) {
    order.push(cur)
    seen.add(cur)
    cur = (succs.get(cur) || []).find((v) => compIds.includes(v)) || null
  }
  return order
}

function measureRowBox(ids, nodeMap, gapX) {
  if (!ids.length) return { w: 0, h: 0 }
  let w = 0
  let h = 0
  ids.forEach((id, i) => {
    const m = nodeMap.get(id)
    w += m.w + (i > 0 ? gapX : 0)
    if (m.h > h) h = m.h
  })
  return { w, h }
}

function placeRowBox(ids, nodeMap, x0, y0, gapX) {
  const { h } = measureRowBox(ids, nodeMap, gapX)
  let cx = x0
  for (const id of ids) {
    const nd = nodeMap.get(id)
    nd.x = cx
    nd.y = y0 + (h - nd.h) / 2
    cx += nd.w + gapX
  }
  return h
}

function layoutStageFullRow(stage, graph, bodyFontSize, targetCardW, metrics) {
  const { padX, padY, arrowX, sepX, corridorX, nodeGapY, groupGap, bandGap, cardPadX, cardPadT, cardPadB, headerGapB } = metrics
  const ids = stage.nodeIds
  const mMap = new Map()
  const nodePos = new Map()
  for (const id of ids) {
    const m = measureText(graph.nodes.get(id).label, bodyFontSize, 500, 1.32, padX, padY)
    mMap.set(id, m)
    nodePos.set(id, { id, ...m, x: 0, y: 0, w: m.boxW, h: m.boxH })
  }

  const { badge, name } = splitStageTitle(stage.title)
  const badgeM = badge ? measureText(badge, bodyFontSize, 600, 1.25, Math.round(bodyFontSize * 0.45), Math.max(2, Math.round(bodyFontSize * 0.16))) : null
  const nameM = measureText(name, bodyFontSize, 600, 1.25, 0, 0)
  const inlineHeaderW = (badgeM ? badgeM.boxW + 9 : 0) + nameM.textW
  const inlineHeaderH = Math.max(badgeM ? badgeM.boxH : 0, nameM.textH, Math.round(bodyFontSize * 1.45))
  const innerW = Math.max(360, targetCardW - cardPadX * 2)
  const headerWraps = Boolean(badgeM && inlineHeaderW > innerW - 4)
  const headerW = headerWraps ? Math.max(badgeM.boxW, nameM.textW) : inlineHeaderW
  const headerH = headerWraps ? badgeM.boxH + 4 + nameM.textH : inlineHeaderH

  const preds = new Map(ids.map((id) => [id, []]))
  const succs = new Map(ids.map((id) => [id, []]))
  for (const e of graph.edges) {
    if (preds.has(e.to) && succs.has(e.from) && e.from !== e.to) {
      succs.get(e.from).push(e.to)
      preds.get(e.to).push(e.from)
    }
  }

  const topo = getStageTopology(ids, preds, succs)
  const comps = decomposeComponents(ids, preds, succs)
  const edgeRouteHints = new Map() // key: "from->to" -> { kind: "poly" | "directV" | "directH", ... }
  let bodyW = 0
  let bodyH = 0

  const placeRowCenteredIn = (rowIds, containerW, y0, gapX) => {
    const rb = measureRowBox(rowIds, nodePos, gapX)
    const x0 = (containerW - rb.w) / 2
    placeRowBox(rowIds, nodePos, x0, y0, gapX)
    return rb.h
  }

  // 模式 1：多分支中枢 + 外部前置课指向共享子课（如阶段六：临床诊断学 5 分支 + 外科学总论->外科学）
  const bigHub = comps.length === 1 ? topo.roots.find((r) => succs.get(r).length >= 4) : null
  let handled = false

  if (bigHub) {
    const children = succs.get(bigHub)
    const hubSet = new Set([bigHub, ...children])
    const others = ids.filter((id) => !hubSet.has(id))
    let secondParent = null
    let sharedChild = null
    if (others.length === 1 && preds.get(others[0]).length === 0 && succs.get(others[0]).length === 1) {
      const sc = succs.get(others[0])[0]
      if (children.includes(sc)) {
        secondParent = others[0]
        sharedChild = sc
      }
    }
    if (secondParent && sharedChild) {
      handled = true
      const scIdx = children.indexOf(sharedChild)
      const rem = children.filter((c) => c !== sharedChild)
      let orderedCh
      if (scIdx > 0 && children[scIdx - 1] !== bigHub) {
        const neighbor = children[scIdx - 1]
        orderedCh = [...rem.filter((c) => c !== neighbor), neighbor, sharedChild]
      } else {
        orderedCh = [...rem, sharedChild]
      }

      const nCh = orderedCh.length
      const sumChW = orderedCh.reduce((s, id) => s + nodePos.get(id).w, 0)
      let chGapX = Math.round(bodyFontSize * 1.45)
      if (sumChW + chGapX * (nCh - 1) > innerW) {
        chGapX = Math.max(11, Math.floor((innerW - sumChW) / Math.max(1, nCh - 1)))
      }
      const useHorizontalFan = sumChW + chGapX * (nCh - 1) <= innerW + 4

      if (useHorizontalFan) {
        const chBox = measureRowBox(orderedCh, nodePos, chGapX)
        const fanCorridorY = Math.round(bodyFontSize * 3.55)
        const topH = Math.max(nodePos.get(bigHub).h, nodePos.get(secondParent).h)
        const y2 = topH + fanCorridorY
        const chH = placeRowBox(orderedCh, nodePos, 0, y2, chGapX)

        const hubNd = nodePos.get(bigHub)
        const secNd = nodePos.get(secondParent)
        const scNd = nodePos.get(sharedChild)

        const nonShared = orderedCh.slice(0, -1)
        const nonSharedMinX = nodePos.get(nonShared[0]).x
        const nonSharedMaxX = nodePos.get(nonShared[nonShared.length - 1]).x + nodePos.get(nonShared[nonShared.length - 1]).w
        const targetHubCx = (nonSharedMinX + nonSharedMaxX) / 2
        const maxHubRight = Math.max(nonSharedMinX + hubNd.w / 2, chBox.w - secNd.w - 22 - hubNd.w / 2)
        const hubCx = Math.min(maxHubRight, Math.max(hubNd.w / 2, targetHubCx))
        hubNd.x = hubCx - hubNd.w / 2
        hubNd.y = 0

        const desiredSecX = scNd.x + scNd.w - secNd.w + 12
        secNd.x = Math.min(chBox.w - secNd.w, Math.max(hubNd.x + hubNd.w + 24, desiredSecX))
        secNd.y = (topH - secNd.h) / 2

        const hubBotY = hubNd.y + hubNd.h
        const padPort = Math.min(14, hubNd.w * 0.16)
        const nOut = orderedCh.length
        const targets = orderedCh.map((id, i) => {
          const nd = nodePos.get(id)
          const isShared = id === sharedChild
          const tx = isShared ? nd.x + nd.w * 0.24 : nd.x + nd.w * 0.5
          const ty = nd.y - 2.2
          const sx = nOut === 1 ? hubNd.x + hubNd.w / 2 : hubNd.x + padPort + ((hubNd.w - padPort * 2) * i) / (nOut - 1)
          return { id, sx, tx, ty, dx: tx - sx }
        })

        const yTopLane = hubBotY + 9
        const leftward = targets.filter((t) => t.dx < -8).sort((a, b) => a.dx - b.dx)
        const rightward = targets.filter((t) => t.dx > 8).sort((a, b) => b.dx - a.dx)
        const centered = targets.filter((t) => Math.abs(t.dx) <= 8)
        const maxLanes = Math.max(1, leftward.length, rightward.length)
        const laneSpan = Math.max(16, fanCorridorY - 24)
        const laneStep = Math.min(12.5, laneSpan / maxLanes)

        const assignLane = (list) => {
          list.forEach((t, k) => {
            edgeRouteHints.set(`${bigHub}->${t.id}`, {
              kind: "poly",
              pts: [
                [t.sx, hubBotY],
                [t.sx, yTopLane + k * laneStep],
                [t.tx, yTopLane + k * laneStep],
                [t.tx, t.ty],
              ],
            })
          })
        }
        assignLane(leftward)
        assignLane(rightward)
        centered.forEach((t) => {
          edgeRouteHints.set(`${bigHub}->${t.id}`, {
            kind: "directV",
            p0: [t.sx, hubBotY],
            p3: [t.tx, t.ty],
          })
        })

        const secOutX = Math.min(secNd.x + secNd.w - 10, Math.max(scNd.x + scNd.w * 0.56, scNd.x + scNd.w * 0.72))
        edgeRouteHints.set(`${secondParent}->${sharedChild}`, {
          kind: "directV",
          p0: [secOutX, secNd.y + secNd.h],
          p3: [secOutX, scNd.y - 2.2],
        })

        bodyW = chBox.w
        bodyH = y2 + chH
      } else {
        const maxColW = Math.max(...orderedCh.map((id) => nodePos.get(id).w))
        const chGapY = Math.round(bodyFontSize * 1.15)
        const chTotalH = orderedCh.reduce((s, id) => s + nodePos.get(id).h, 0) + chGapY * (orderedCh.length - 1)
        const ySpan = Math.max(nodePos.get(bigHub).h, chTotalH)
        const midCorrX = Math.round(bodyFontSize * 2.4)
        const hubNd = nodePos.get(bigHub)
        hubNd.x = 0
        hubNd.y = (ySpan - hubNd.h) / 2
        let cy = (ySpan - chTotalH) / 2
        const chColX = hubNd.w + midCorrX
        orderedCh.forEach((id, idx) => {
          const nd = nodePos.get(id)
          nd.x = chColX + (maxColW - nd.w) / 2
          nd.y = cy
          cy += nd.h + chGapY
          const sy = hubNd.y + 10 + ((hubNd.h - 20) * idx) / Math.max(1, orderedCh.length - 1)
          edgeRouteHints.set(`${bigHub}->${id}`, {
            kind: "poly",
            pts: [
              [hubNd.x + hubNd.w, sy],
              [hubNd.x + hubNd.w + midCorrX / 2, sy],
              [hubNd.x + hubNd.w + midCorrX / 2, nd.y + nd.h / 2],
              [nd.x - 2.2, nd.y + nd.h / 2],
            ],
          })
        })
        const secNd = nodePos.get(secondParent)
        const scNd = nodePos.get(sharedChild)
        const rightGap = Math.round(bodyFontSize * 2.2)
        secNd.x = chColX + maxColW + rightGap
        secNd.y = scNd.y + (scNd.h - secNd.h) / 2
        edgeRouteHints.set(`${secondParent}->${sharedChild}`, {
          kind: "directH",
          p0: [secNd.x, secNd.y + secNd.h / 2],
          p3: [scNd.x + scNd.w + 2.2, scNd.y + scNd.h / 2],
        })
        bodyW = secNd.x + secNd.w
        bodyH = ySpan
      }
    }
  }

  // 模式 2：单一 2 父汇聚 1 子结构（如阶段二：医学细胞生物学 + 系统解剖学 -> 组织学与胚胎学）
  if (!handled && ids.length === 3 && topo.roots.length === 2) {
    const child = ids.find((id) => preds.get(id).length === 2 && succs.get(id).length === 0)
    if (child && topo.roots.every((r) => succs.get(r).length === 1 && succs.get(r)[0] === child)) {
      handled = true
      const [r1, r2] = topo.roots
      const rGapX = Math.round(bodyFontSize * 5.0)
      const rBox = measureRowBox([r1, r2], nodePos, rGapX)
      bodyW = Math.max(rBox.w, nodePos.get(child).w)
      const rH = placeRowCenteredIn([r1, r2], bodyW, 0, rGapX)
      const childGapY = Math.round(bodyFontSize * 2.7)
      const chNd = nodePos.get(child)
      chNd.x = (bodyW - chNd.w) / 2
      chNd.y = rH + childGapY
      bodyH = chNd.y + chNd.h

      const n1 = nodePos.get(r1)
      const n2 = nodePos.get(r2)
      const midY = rH + childGapY / 2
      const inX1 = chNd.x + chNd.w * 0.28
      const inX2 = chNd.x + chNd.w * 0.72
      edgeRouteHints.set(`${r1}->${child}`, {
        kind: "poly",
        pts: [
          [n1.x + n1.w / 2, n1.y + n1.h],
          [n1.x + n1.w / 2, midY],
          [inX1, midY],
          [inX1, chNd.y - 2.2],
        ],
      })
      edgeRouteHints.set(`${r2}->${child}`, {
        kind: "poly",
        pts: [
          [n2.x + n2.w / 2, n2.y + n2.h],
          [n2.x + n2.w / 2, midY],
          [inX2, midY],
          [inX2, chNd.y - 2.2],
        ],
      })
    }
  }

  // 模式 3：单根分两路（一路直连叶子，一路两课链）（如阶段四）
  if (!handled && ids.length === 4 && topo.roots.length === 1) {
    const r = topo.roots[0]
    const ch = succs.get(r)
    if (ch.length === 2) {
      const c0 = ch[0]
      const c1 = ch[1]
      let leafId = null
      let midId = null
      let tailId = null
      if (succs.get(c0).length === 0 && succs.get(c1).length === 1 && succs.get(succs.get(c1)[0]).length === 0) {
        leafId = c0
        midId = c1
        tailId = succs.get(c1)[0]
      } else if (succs.get(c1).length === 0 && succs.get(c0).length === 1 && succs.get(succs.get(c0)[0]).length === 0) {
        leafId = c1
        midId = c0
        tailId = succs.get(c0)[0]
      }
      if (leafId && midId && tailId) {
        handled = true
        const chainBox = measureRowBox([midId, tailId], nodePos, arrowX)
        const rightW = Math.max(nodePos.get(leafId).w, chainBox.w)
        const rightH = nodePos.get(leafId).h + nodeGapY + chainBox.h
        const totalW = nodePos.get(r).w + corridorX + rightW

        const rNd = nodePos.get(r)
        rNd.x = 0
        rNd.y = (rightH - rNd.h) / 2

        const rx = rNd.w + corridorX
        const leafNd = nodePos.get(leafId)
        leafNd.x = rx
        leafNd.y = 0
        placeRowBox([midId, tailId], nodePos, rx, leafNd.h + nodeGapY, arrowX)

        const midNd = nodePos.get(midId)
        const midCorrX = rNd.x + rNd.w + corridorX / 2
        const rOutY1 = rNd.y + rNd.h * 0.32
        const rOutY2 = rNd.y + rNd.h * 0.68
        edgeRouteHints.set(`${r}->${leafId}`, {
          kind: "poly",
          pts: [
            [rNd.x + rNd.w, rOutY1],
            [midCorrX, rOutY1],
            [midCorrX, leafNd.y + leafNd.h / 2],
            [leafNd.x - 2.2, leafNd.y + leafNd.h / 2],
          ],
        })
        edgeRouteHints.set(`${r}->${midId}`, {
          kind: "poly",
          pts: [
            [rNd.x + rNd.w, rOutY2],
            [midCorrX, rOutY2],
            [midCorrX, midNd.y + midNd.h / 2],
            [midNd.x - 2.2, midNd.y + midNd.h / 2],
          ],
        })
        bodyW = totalW
        bodyH = rightH
      }
    }
  }

  // 模式 4：2 连通分量（一条两课链 + 一个一分为二树）（如阶段五）
  if (!handled && comps.length === 2) {
    const chainComp = comps.find((c) => c.isLinearChain && c.ids.length === 2)
    const splitComp = comps.find((c) => c !== chainComp && c.ids.length === 3 && c.roots.length === 1 && succs.get(c.roots[0]).length === 2 && succs.get(c.roots[0]).every((x) => succs.get(x).length === 0))
    if (chainComp && splitComp) {
      handled = true
      const cOrder = buildChainOrder(chainComp.ids, preds, succs)
      const cBox = measureRowBox(cOrder, nodePos, arrowX)
      const sr = splitComp.roots[0]
      const [xCh, yCh] = succs.get(sr)
      const rStackW = Math.max(nodePos.get(xCh).w, nodePos.get(yCh).w)
      const rStackH = nodePos.get(xCh).h + nodeGapY + nodePos.get(yCh).h
      const rightTotalW = nodePos.get(sr).w + corridorX + rStackW
      const totalW = cBox.w + groupGap + rightTotalW
      const maxH = Math.max(cBox.h, rStackH)

      placeRowBox(cOrder, nodePos, 0, (maxH - cBox.h) / 2, arrowX)

      const rx0 = cBox.w + groupGap
      const srNd = nodePos.get(sr)
      srNd.x = rx0
      srNd.y = (maxH - srNd.h) / 2
      const stackX = rx0 + srNd.w + corridorX
      const stackY0 = (maxH - rStackH) / 2
      const xNd = nodePos.get(xCh)
      const yNd = nodePos.get(yCh)
      xNd.x = stackX
      xNd.y = stackY0
      yNd.x = stackX
      yNd.y = stackY0 + xNd.h + nodeGapY

      const midCorrX = srNd.x + srNd.w + corridorX / 2
      const rOutY1 = srNd.y + srNd.h * 0.32
      const rOutY2 = srNd.y + srNd.h * 0.68
      edgeRouteHints.set(`${sr}->${xCh}`, {
        kind: "poly",
        pts: [
          [srNd.x + srNd.w, rOutY1],
          [midCorrX, rOutY1],
          [midCorrX, xNd.y + xNd.h / 2],
          [xNd.x - 2.2, xNd.y + xNd.h / 2],
        ],
      })
      edgeRouteHints.set(`${sr}->${yCh}`, {
        kind: "poly",
        pts: [
          [srNd.x + srNd.w, rOutY2],
          [midCorrX, rOutY2],
          [midCorrX, yNd.y + yNd.h / 2],
          [yNd.x - 2.2, yNd.y + yNd.h / 2],
        ],
      })
      bodyW = totalW
      bodyH = maxH
    }
  }

  // 模式 5：2 条独立两课链（如阶段一、阶段三）
  if (!handled && comps.length === 2 && comps.every((c) => c.isLinearChain && c.ids.length === 2)) {
    handled = true
    const chA = buildChainOrder(comps[0].ids, preds, succs)
    const chB = buildChainOrder(comps[1].ids, preds, succs)
    const boxA = measureRowBox(chA, nodePos, arrowX)
    const boxB = measureRowBox(chB, nodePos, arrowX)
    const wideGroupGap = Math.round(bodyFontSize * 3.4)
    if (boxA.w + wideGroupGap + boxB.w <= innerW * 0.96) {
      bodyW = boxA.w + wideGroupGap + boxB.w
      const maxH = Math.max(boxA.h, boxB.h)
      placeRowBox(chA, nodePos, 0, (maxH - boxA.h) / 2, arrowX)
      placeRowBox(chB, nodePos, boxA.w + wideGroupGap, (maxH - boxB.h) / 2, arrowX)
      bodyH = maxH
    } else {
      bodyW = Math.max(boxA.w, boxB.w)
      const h1 = placeRowCenteredIn(chA, bodyW, 0, arrowX)
      const h2 = placeRowCenteredIn(chB, bodyW, h1 + bandGap, arrowX)
      bodyH = h1 + bandGap + h2
    }
  }

  // 模式 6：多连通分量组合（含长链 / 分叉树 / 短链 / 独立课，如阶段七、阶段八、阶段九）
  if (!handled && comps.length >= 2) {
    const longChains = comps.filter((c) => c.isLinearChain && c.ids.length >= 3)
    const shortChains = comps.filter((c) => c.isLinearChain && c.ids.length === 2)
    const singles = comps.filter((c) => c.isSingle)
    const otherComps = comps.filter((c) => !longChains.includes(c) && !shortChains.includes(c) && !singles.includes(c))

    // 子模式 6A：两课链 + 独立课（如阶段八）
    if (longChains.length === 0 && otherComps.length === 0 && shortChains.length === 2 && singles.length === 2) {
      handled = true
      const ch0 = buildChainOrder(shortChains[0].ids, preds, succs)
      const ch1 = buildChainOrder(shortChains[1].ids, preds, succs)
      const b0 = measureRowBox(ch0, nodePos, arrowX)
      const b1 = measureRowBox(ch1, nodePos, arrowX)
      const pairGap = Math.round(bodyFontSize * 3.2)
      bodyW = b0.w + pairGap + b1.w
      const row1H = Math.max(b0.h, b1.h)
      placeRowBox(ch0, nodePos, 0, (row1H - b0.h) / 2, arrowX)
      placeRowBox(ch1, nodePos, b0.w + pairGap, (row1H - b1.h) / 2, arrowX)

      const singleIds = singles.map((c) => c.ids[0])
      const singleGap = Math.round(bodyFontSize * 2.6)
      const row2H = placeRowCenteredIn(singleIds, bodyW, row1H + bandGap, singleGap)
      bodyH = row1H + bandGap + row2H
    }
    // 子模式 6B：两条两课链 + 3 门以上独立课（如阶段九）
    else if (longChains.length === 0 && otherComps.length === 0 && shortChains.length === 2 && singles.length >= 3) {
      handled = true
      const singleIds = singles.map((c) => c.ids[0])
      const ch0 = buildChainOrder(shortChains[0].ids, preds, succs)
      const ch1 = buildChainOrder(shortChains[1].ids, preds, succs)
      const sGap = Math.round(bodyFontSize * 1.45)
      const b1 = measureRowBox(singleIds, nodePos, sGap)
      const b2 = measureRowBox(ch0, nodePos, arrowX)
      const b3 = measureRowBox(ch1, nodePos, arrowX)
      bodyW = Math.max(b1.w, b2.w, b3.w)
      const chainGapY = Math.round(bodyFontSize * 1.15)
      const h1 = placeRowCenteredIn(singleIds, bodyW, 0, sGap)
      const h2 = placeRowCenteredIn(ch0, bodyW, h1 + bandGap, arrowX)
      const h3 = placeRowCenteredIn(ch1, bodyW, h1 + bandGap + h2 + chainGapY, arrowX)
      bodyH = h1 + bandGap + h2 + chainGapY + h3
    }
    // 子模式 6C：长链 + 四节点分叉树 + 短链 + 独立课（如阶段七）
    else if (longChains.length >= 1 && otherComps.length === 1) {
      const treeComp = otherComps[0]
      const tr = treeComp.roots[0]
      const trCh = treeComp.ids.length === 4 && treeComp.roots.length === 1 && succs.get(tr)?.length === 2 ? succs.get(tr) : null
      let tLeaf = null
      let tMid = null
      let tTail = null
      if (trCh) {
        const [a, b] = trCh
        if (succs.get(a).length === 0 && succs.get(b).length === 1 && succs.get(succs.get(b)[0]).length === 0) {
          tLeaf = a
          tMid = b
          tTail = succs.get(b)[0]
        } else if (succs.get(b).length === 0 && succs.get(a).length === 1 && succs.get(succs.get(a)[0]).length === 0) {
          tLeaf = b
          tMid = a
          tTail = succs.get(a)[0]
        }
      }
      if (tLeaf && tMid && tTail && shortChains.length === 1 && singles.length === 1) {
        handled = true
        const longOrder = buildChainOrder(longChains[0].ids, preds, succs)
        const bLong = measureRowBox(longOrder, nodePos, arrowX)

        const subArrowX = Math.round(bodyFontSize * 2.0)
        const subGapY = Math.round(bodyFontSize * 1.85)
        const topRowH = Math.max(nodePos.get(tr).h, nodePos.get(tLeaf).h)
        const botRowH = Math.max(nodePos.get(tMid).h, nodePos.get(tTail).h)
        const leftH = topRowH + subGapY + botRowH
        const trNd = nodePos.get(tr)
        const tLeafNd = nodePos.get(tLeaf)
        const tMidNd = nodePos.get(tMid)
        const tTailNd = nodePos.get(tTail)
        const leftW = Math.max(trNd.w, tMidNd.w) + subArrowX + Math.max(tLeafNd.w, tTailNd.w)

        const scOrder = buildChainOrder(shortChains[0].ids, preds, succs)
        const scBox = measureRowBox(scOrder, nodePos, arrowX)
        const sNd = nodePos.get(singles[0].ids[0])
        const rightW = Math.max(scBox.w, sNd.w)
        const rightH = scBox.h + subGapY + sNd.h

        const colGroupGap = Math.round(bodyFontSize * 2.4)
        const row2H = Math.max(leftH, rightH)
        const totalRow2W = leftW + colGroupGap + rightW
        bodyW = Math.max(bLong.w, totalRow2W)

        const h1 = placeRowCenteredIn(longOrder, bodyW, 0, arrowX)
        const row2Y = h1 + Math.round(bodyFontSize * 1.65)
        const rx0 = (bodyW - totalRow2W) / 2

        const ly0 = row2Y + (row2H - leftH) / 2
        const col1W = Math.max(trNd.w, tMidNd.w)
        const lyBot = ly0 + topRowH + subGapY
        trNd.x = rx0 + (col1W - trNd.w) / 2
        trNd.y = ly0 + (topRowH - trNd.h) / 2
        tLeafNd.x = rx0 + col1W + subArrowX
        tLeafNd.y = ly0 + (topRowH - tLeafNd.h) / 2
        tMidNd.x = rx0 + (col1W - tMidNd.w) / 2
        tMidNd.y = lyBot + (botRowH - tMidNd.h) / 2
        tTailNd.x = rx0 + col1W + subArrowX
        tTailNd.y = lyBot + (botRowH - tTailNd.h) / 2

        edgeRouteHints.set(`${tr}->${tMid}`, {
          kind: "directV",
          p0: [trNd.x + trNd.w / 2, trNd.y + trNd.h],
          p3: [tMidNd.x + tMidNd.w / 2, tMidNd.y - 2.2],
        })

        const rightX0 = rx0 + leftW + colGroupGap
        const ry0 = row2Y + (row2H - rightH) / 2
        placeRowBox(scOrder, nodePos, rightX0 + (rightW - scBox.w) / 2, ry0, arrowX)
        sNd.x = rightX0 + (rightW - sNd.w) / 2
        sNd.y = ry0 + scBox.h + subGapY

        bodyH = row2Y + row2H
      }
    }
  }

  // 通用兜底：按分量分层水平居中排布（支持任意新增阶段结构）
  if (!handled) {
    const simpleComps = []
    const complexComps = []
    for (const c of comps) {
      if (c.isSingle || c.isLinearChain) simpleComps.push(c)
      else complexComps.push(c)
    }
    const planRows = []
    let pendingSingles = []
    const flushSingles = () => {
      if (!pendingSingles.length) return
      const rb = measureRowBox(pendingSingles, nodePos, sepX)
      planRows.push({ ids: pendingSingles, gap: pendingSingles.length === 1 ? 0 : sepX, h: rb.h, w: rb.w })
      pendingSingles = []
    }
    for (const c of simpleComps) {
      if (c.isSingle) {
        pendingSingles.push(c.ids[0])
      } else {
        flushSingles()
        const order = buildChainOrder(c.ids, preds, succs)
        const rb = measureRowBox(order, nodePos, arrowX)
        planRows.push({ ids: order, gap: arrowX, h: rb.h, w: rb.w })
      }
    }
    flushSingles()
    for (const c of complexComps) {
      const depth = new Map()
      const gd = (id, seen = new Set()) => {
        if (depth.has(id)) return depth.get(id)
        if (seen.has(id)) return 0
        seen.add(id)
        const ps = (preds.get(id) || []).filter((p) => c.ids.includes(p))
        const d = ps.length ? Math.max(...ps.map((p) => gd(p, seen) + 1)) : 0
        depth.set(id, d)
        return d
      }
      c.ids.forEach((id) => gd(id))
      const maxD = Math.max(...c.ids.map((id) => depth.get(id)))
      const rows = Array.from({ length: maxD + 1 }, () => [])
      c.ids.forEach((id) => rows[depth.get(id)].push(id))
      rows.forEach((r) => {
        if (!r.length) return
        const gap = r.length === 1 ? 0 : arrowX
        const rb = measureRowBox(r, nodePos, gap)
        planRows.push({ ids: r, gap, h: rb.h, w: rb.w, isComplex: true })
      })
    }
    bodyW = Math.max(200, ...planRows.map((r) => r.w))
    let curY = 0
    for (const r of planRows) {
      placeRowCenteredIn(r.ids, bodyW, curY, r.gap)
      curY += r.h + (r.isComplex ? nodeGapY : bandGap)
    }
    bodyH = Math.max(28, curY - bandGap)
  }

  // 确保所有节点在局部坐标内完整非负，绝不溢出卡片边框
  let minNx = Infinity
  let maxNx = -Infinity
  let minNy = Infinity
  let maxNy = -Infinity
  for (const nd of nodePos.values()) {
    if (nd.x < minNx) minNx = nd.x
    if (nd.x + nd.w > maxNx) maxNx = nd.x + nd.w
    if (nd.y < minNy) minNy = nd.y
    if (nd.y + nd.h > maxNy) maxNy = nd.y + nd.h
  }
  if (minNx < 0) {
    const shiftX = -minNx
    for (const nd of nodePos.values()) nd.x += shiftX
    for (const h of edgeRouteHints.values()) {
      if (h.pts) h.pts = h.pts.map(([px, py]) => [px + shiftX, py])
      if (h.p0) h.p0 = [h.p0[0] + shiftX, h.p0[1]]
      if (h.p3) h.p3 = [h.p3[0] + shiftX, h.p3[1]]
    }
    maxNx += shiftX
    bodyW = Math.max(bodyW, maxNx)
  }
  if (minNy !== 0) {
    for (const nd of nodePos.values()) nd.y -= minNy
    for (const h of edgeRouteHints.values()) {
      if (h.pts) h.pts = h.pts.map(([px, py]) => [px, py - minNy])
      if (h.p0) h.p0 = [h.p0[0], h.p0[1] - minNy]
      if (h.p3) h.p3 = [h.p3[0], h.p3[1] - minNy]
    }
    maxNy -= minNy
  }
  bodyW = Math.max(bodyW, maxNx)
  bodyH = Math.max(bodyH, maxNy)

  const bodyStartY = cardPadT + headerH + headerGapB + 6
  const contentW = Math.max(headerW, bodyW, 200)
  const cardW = Math.ceil(Math.max(targetCardW, contentW + cardPadX * 2))
  const cardH = Math.ceil(bodyStartY + bodyH + cardPadB)

  const finalInnerW = cardW - cardPadX * 2
  const offsetX = (finalInnerW - bodyW) / 2
  for (const nd of nodePos.values()) {
    nd.x = cardPadX + offsetX + nd.x
    nd.y = bodyStartY + nd.y
  }
  for (const h of edgeRouteHints.values()) {
    if (h.pts) h.pts = h.pts.map(([px, py]) => [cardPadX + offsetX + px, bodyStartY + py])
    if (h.p0) h.p0 = [cardPadX + offsetX + h.p0[0], bodyStartY + h.p0[1]]
    if (h.p3) h.p3 = [cardPadX + offsetX + h.p3[0], bodyStartY + h.p3[1]]
  }

  return {
    ...stage,
    cardW,
    cardH,
    headerW,
    headerH,
    headerWraps,
    badge,
    badgeM,
    name,
    nameM,
    cardPadX,
    cardPadT,
    headerGapB,
    edgeRouteHints,
    nodes: nodePos,
  }
}

function layoutFullRowStages(graph, availableW, bodyFontSize) {
  const metrics = {
    padX: Math.max(8, Math.round(bodyFontSize * 0.6)),
    padY: Math.max(4, Math.round(bodyFontSize * 0.3)),
    arrowX: Math.round(bodyFontSize * 2.1),
    sepX: Math.round(bodyFontSize * 1.45),
    corridorX: Math.round(bodyFontSize * 2.4),
    nodeGapY: Math.round(bodyFontSize * 1.9),
    groupGap: Math.round(bodyFontSize * 2.6),
    bandGap: Math.round(bodyFontSize * 1.5),
    cardPadX: Math.round(bodyFontSize * 0.95),
    cardPadT: Math.round(bodyFontSize * 0.68),
    cardPadB: Math.round(bodyFontSize * 0.85),
    headerGapB: Math.round(bodyFontSize * 0.65),
  }

  const outerPad = 2
  const cardGapY = Math.round(bodyFontSize * 0.85)
  const targetCardW = Math.max(560, availableW - outerPad * 2)

  const laidStages = graph.stages.map((s) => layoutStageFullRow(s, graph, bodyFontSize, targetCardW, metrics))
  const maxCardW = Math.max(targetCardW, ...laidStages.map((s) => s.cardW))

  let curY = outerPad
  for (const st of laidStages) {
    if (st.cardW < maxCardW) {
      const dx = (maxCardW - st.cardW) / 2
      for (const nd of st.nodes.values()) nd.x += dx
      for (const h of st.edgeRouteHints.values()) {
        if (h.pts) h.pts = h.pts.map(([px, py]) => [px + dx, py])
        if (h.p0) h.p0 = [h.p0[0] + dx, h.p0[1]]
        if (h.p3) h.p3 = [h.p3[0] + dx, h.p3[1]]
      }
      st.cardW = maxCardW
    }
    st.x = outerPad
    st.y = curY
    st.headerX = st.x + st.cardPadX
    st.headerY = st.y + st.cardPadT
    st.dividerY = st.y + st.cardPadT + st.headerH + st.headerGapB * 0.55
    const dy = curY
    for (const nd of st.nodes.values()) nd.y += dy
    for (const h of st.edgeRouteHints.values()) {
      if (h.pts) h.pts = h.pts.map(([px, py]) => [px, py + dy])
      if (h.p0) h.p0 = [h.p0[0], h.p0[1] + dy]
      if (h.p3) h.p3 = [h.p3[0], h.p3[1] + dy]
    }
    curY += st.cardH + cardGapY
  }

  return {
    stages: laidStages,
    totalW: Math.ceil(maxCardW + outerPad * 2),
    totalH: Math.ceil(curY - cardGapY + outerPad),
  }
}

function roundedPolyline(pts, r = 9) {
  if (pts.length < 2) return ""
  if (pts.length === 2) return `M${pts[0][0].toFixed(1)},${pts[0][1].toFixed(1)} L${pts[1][0].toFixed(1)},${pts[1][1].toFixed(1)}`
  let d = `M${pts[0][0].toFixed(1)},${pts[0][1].toFixed(1)}`
  for (let i = 1; i < pts.length - 1; i++) {
    const prev = pts[i - 1]
    const cur = pts[i]
    const next = pts[i + 1]
    const v1x = cur[0] - prev[0]
    const v1y = cur[1] - prev[1]
    const v2x = next[0] - cur[0]
    const v2y = next[1] - cur[1]
    const l1 = Math.hypot(v1x, v1y)
    const l2 = Math.hypot(v2x, v2y)
    const rad = Math.min(r, l1 / 2, l2 / 2)
    const a = [cur[0] - (v1x / Math.max(1, l1)) * rad, cur[1] - (v1y / Math.max(1, l1)) * rad]
    const b = [cur[0] + (v2x / Math.max(1, l2)) * rad, cur[1] + (v2y / Math.max(1, l2)) * rad]
    d += ` L${a[0].toFixed(1)},${a[1].toFixed(1)} Q${cur[0].toFixed(1)},${cur[1].toFixed(1)} ${b[0].toFixed(1)},${b[1].toFixed(1)}`
  }
  const last = pts[pts.length - 1]
  return d + ` L${last[0].toFixed(1)},${last[1].toFixed(1)}`
}

function samplePolyline(pts, n = 24) {
  const out = []
  const segLens = []
  let total = 0
  for (let i = 0; i < pts.length - 1; i++) {
    const l = Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1])
    segLens.push(l)
    total += l
  }
  for (let k = 1; k <= n; k++) {
    const target = total * (k / (n + 1))
    let acc = 0
    for (let i = 0; i < segLens.length; i++) {
      if (acc + segLens[i] >= target || i === segLens.length - 1) {
        const f = segLens[i] ? Math.min(1, Math.max(0, (target - acc) / segLens[i])) : 0
        out.push([pts[i][0] + (pts[i + 1][0] - pts[i][0]) * f, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * f])
        break
      }
      acc += segLens[i]
    }
  }
  return out
}

function routeFullRowIntraEdges(graph, layout) {
  const allNodes = new Map()
  const hints = new Map()
  for (const st of layout.stages) {
    for (const nd of st.nodes.values()) {
      allNodes.set(nd.id, { ...nd, stageId: st.id, stage: st })
    }
    for (const [k, v] of st.edgeRouteHints.entries()) hints.set(k, v)
  }

  const routed = []
  for (const e of graph.edges) {
    const a = allNodes.get(e.from)
    const b = allNodes.get(e.to)
    if (!a || !b) continue
    const hint = hints.get(`${e.from}->${e.to}`)
    let d
    let samplePts

    if (hint) {
      if (hint.kind === "poly") {
        d = roundedPolyline(hint.pts, 9)
        samplePts = samplePolyline(hint.pts, 24)
      } else {
        const [x0, y0] = hint.p0
        const [x3, y3] = hint.p3
        d = `M${x0.toFixed(1)},${y0.toFixed(1)} L${x3.toFixed(1)},${y3.toFixed(1)}`
        samplePts = [
          [x0, y0],
          [(x0 + x3) / 2, (y0 + y3) / 2],
          [x3, y3],
        ]
      }
    } else {
      const acx = a.x + a.w / 2
      const acy = a.y + a.h / 2
      const bcx = b.x + b.w / 2
      const bcy = b.y + b.h / 2
      const dx = bcx - acx
      const dy = bcy - acy
      const arrowInset = 2.2

      if (Math.abs(dy) < 4 && Math.abs(dx) > 0) {
        const goingRight = dx > 0
        const x0 = goingRight ? a.x + a.w : a.x
        const x3 = goingRight ? b.x - arrowInset : b.x + b.w + arrowInset
        d = `M${x0.toFixed(1)},${acy.toFixed(1)} L${x3.toFixed(1)},${bcy.toFixed(1)}`
        samplePts = [
          [x0, acy],
          [(x0 + x3) / 2, (acy + bcy) / 2],
          [x3, bcy],
        ]
      } else if (Math.abs(dx) < 4 && dy > 0) {
        const y0 = a.y + a.h
        const y3 = b.y - arrowInset
        d = `M${acx.toFixed(1)},${y0.toFixed(1)} L${bcx.toFixed(1)},${y3.toFixed(1)}`
        samplePts = [
          [acx, y0],
          [(acx + bcx) / 2, (y0 + y3) / 2],
          [bcx, y3],
        ]
      } else if (b.y >= a.y + a.h + 10) {
        const midY = (a.y + a.h + b.y) / 2
        const pts = [
          [acx, a.y + a.h],
          [acx, midY],
          [bcx, midY],
          [bcx, b.y - arrowInset],
        ]
        d = roundedPolyline(pts, 9)
        samplePts = samplePolyline(pts, 24)
      } else if (b.x >= a.x + a.w + 10) {
        const midX = (a.x + a.w + b.x) / 2
        const pts = [
          [a.x + a.w, acy],
          [midX, acy],
          [midX, bcy],
          [b.x - arrowInset, bcy],
        ]
        d = roundedPolyline(pts, 9)
        samplePts = samplePolyline(pts, 24)
      } else {
        const midY = Math.max(a.y + a.h + 14, b.y - 14)
        const pts = [
          [acx, a.y + a.h],
          [acx, midY],
          [bcx, midY],
          [bcx, b.y - arrowInset],
        ]
        d = roundedPolyline(pts, 9)
        samplePts = samplePolyline(pts, 24)
      }
    }

    const midPt = samplePts[Math.floor(samplePts.length / 2)]
    routed.push({
      ...e,
      sameStage: a.stageId === b.stageId,
      d,
      midX: midPt[0],
      midY: midPt[1],
      fromStage: a.stage.index,
    })
  }
  return routed
}

function renderStageGridFlowchart(id, graph, bodyFontSize, availableW = 680) {
  const uid = id.replace(/[^A-Za-z0-9_-]/g, "")
  const layout = layoutFullRowStages(graph, availableW, bodyFontSize)
  const routedEdges = routeFullRowIntraEdges(graph, layout)

  const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
  const escAttr = (s) => esc(s).replace(/"/g, "&quot;")
  const stageVar = (i) => `--s-accent:var(--fc-${((i - 1) % 10) + 1})`
  const fontCss = `font-family:${escAttr(FONT)};font-size:${bodyFontSize}px;`

  const svgCss = `<style>
:host{display:block;width:100%;max-width:100%;overflow:visible;}
svg{display:block;max-width:100%;height:auto;margin:0 auto;overflow:visible;}
.fc-stage,.fc-node{--s-accent:var(--fc-accent);}
.fc-stage-rect{fill:color-mix(in srgb,var(--s-accent) var(--fc-cluster-mix),var(--fc-surface));stroke:color-mix(in srgb,var(--s-accent) var(--fc-cluster-bd),transparent);stroke-width:1px;transition:stroke .25s ease,stroke-width .25s ease;}
@keyframes fcStagePulse{0%{stroke:var(--s-accent);stroke-width:2.4px}70%{stroke:var(--s-accent);stroke-width:1.8px}100%{stroke:color-mix(in srgb,var(--s-accent) var(--fc-cluster-bd),transparent);stroke-width:1px}}
.fc-stage.is-target-pulse .fc-stage-rect{animation:fcStagePulse 1.4s ease-out;}
.fc-stage-divider{stroke:color-mix(in srgb,var(--s-accent) 16%,transparent);stroke-width:1px;}
.fc-stage-badge{width:100%;height:100%;display:flex;align-items:center;justify-content:center;white-space:nowrap;border-radius:5px;background:color-mix(in srgb,var(--s-accent) var(--fc-badge-mix),var(--fc-card));border:1px solid color-mix(in srgb,var(--s-accent) var(--fc-badge-bd),transparent);color:var(--s-accent);font-weight:600;box-sizing:border-box;}
.fc-stage-title-text{width:100%;height:100%;display:flex;align-items:center;justify-content:flex-start;white-space:nowrap;color:var(--fc-fg);font-weight:600;box-sizing:border-box;}
.fc-edge-in{fill:none;stroke:var(--s-accent);stroke-width:1.75px;stroke-linecap:round;stroke-linejoin:round;opacity:.92;}
.fc-node-rect{fill:var(--fc-card);stroke:color-mix(in srgb,var(--s-accent) var(--fc-node-bd),var(--fc-border));stroke-width:1px;transition:fill .15s ease,stroke .15s ease;}
.fc-node:hover .fc-node-rect{fill:color-mix(in srgb,var(--s-accent) 7%,var(--fc-card));stroke:var(--s-accent);stroke-width:1.5px;}
.fc-node-label{width:100%;height:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;color:var(--fc-fg);box-sizing:border-box;}
.fc-node-label span{display:block;white-space:nowrap;}
.fc-el-cross,.fc-el-in{width:100%;height:100%;display:flex;align-items:center;justify-content:center;text-align:center;white-space:nowrap;border-radius:5px;padding:0 4px;box-sizing:border-box;}
.fc-el-cross{background:var(--fc-pill-bg);border:1px solid var(--fc-pill-bd);color:var(--fc-pill-fg);}
.fc-el-in{background:color-mix(in srgb,var(--s-accent) var(--fc-badge-mix),var(--fc-card));border:1px solid color-mix(in srgb,var(--s-accent) 45%,transparent);color:var(--s-accent);}
</style>`

  const svgW = layout.totalW
  const svgH = layout.totalH
  const svgStyle = `display:block;width:${svgW}px;max-width:100%;height:auto;margin:0 auto;overflow:visible;${fontCss}`
  let svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xhtml="http://www.w3.org/1999/xhtml" width="${svgW}" height="${svgH}" viewBox="0 0 ${svgW} ${svgH}" style="${svgStyle}">${svgCss}`
  svg += `<defs>
    <marker id="${uid}-arr-in" viewBox="0 0 10 10" refX="8.8" refY="5" markerWidth="6.2" markerHeight="6.2" orient="auto-start-reverse">
      <path d="M 0.5 1.5 L 9 5 L 0.5 8.5 z" fill="context-stroke"/>
    </marker>
  </defs>`

  svg += `<g class="stages-layer">`
  for (const st of layout.stages) {
    let headerHtml
    if (st.headerWraps && st.badge) {
      headerHtml = `<foreignObject x="${st.headerX.toFixed(1)}" y="${st.headerY.toFixed(1)}" width="${st.badgeM.boxW}" height="${st.badgeM.boxH}">
           <div xmlns="http://www.w3.org/1999/xhtml" class="fc-stage-badge" style="${fontCss}line-height:1.25;">${esc(st.badge)}</div>
         </foreignObject>
         <foreignObject x="${st.headerX.toFixed(1)}" y="${(st.headerY + st.badgeM.boxH + 4).toFixed(1)}" width="${Math.max(40, st.cardW - st.cardPadX * 2).toFixed(1)}" height="${st.nameM.textH}">
           <div xmlns="http://www.w3.org/1999/xhtml" class="fc-stage-title-text" style="${fontCss}line-height:1.25;">${esc(st.name)}</div>
         </foreignObject>`
    } else {
      const badgeHtml = st.badge
        ? `<foreignObject x="${st.headerX.toFixed(1)}" y="${st.headerY.toFixed(1)}" width="${st.badgeM.boxW}" height="${st.headerH}">
             <div xmlns="http://www.w3.org/1999/xhtml" class="fc-stage-badge" style="${fontCss}line-height:1.25;">${esc(st.badge)}</div>
           </foreignObject>`
        : ""
      const titleX = st.badge ? st.headerX + st.badgeM.boxW + (st.cardPadX <= 11 ? 6 : 8) : st.headerX
      const titleW = Math.max(40, st.cardW - (titleX - st.x) - st.cardPadX)
      headerHtml = `${badgeHtml}
        <foreignObject x="${titleX.toFixed(1)}" y="${st.headerY.toFixed(1)}" width="${titleW.toFixed(1)}" height="${st.headerH}">
          <div xmlns="http://www.w3.org/1999/xhtml" class="fc-stage-title-text" style="${fontCss}line-height:1.25;">${esc(st.name)}</div>
        </foreignObject>`
    }
    svg += `<g class="fc-stage" data-stage-index="${st.index}" style="${stageVar(st.index)}">
      <rect class="fc-stage-rect" x="${st.x.toFixed(1)}" y="${st.y.toFixed(1)}" width="${st.cardW}" height="${st.cardH}" rx="12" ry="12"/>
      ${headerHtml}
      <line class="fc-stage-divider" x1="${(st.x + st.cardPadX).toFixed(1)}" y1="${st.dividerY.toFixed(1)}" x2="${(st.x + st.cardW - st.cardPadX).toFixed(1)}" y2="${st.dividerY.toFixed(1)}"/>
    </g>`
  }
  svg += `</g>`

  svg += `<g class="edges-layer">`
  for (const e of routedEdges) {
    if (e.sameStage) {
      svg += `<path class="fc-edge-in" style="${stageVar(e.fromStage)}" d="${e.d}" marker-end="url(#${uid}-arr-in)"/>`
    } else {
      svg += `<path class="fc-edge-cross" data-from="${esc(e.from)}" data-to="${esc(e.to)}" d="${e.d}"/>`
    }
  }
  svg += `</g>`

  svg += `<g class="nodes-layer">`
  for (const st of layout.stages) {
    for (const nd of st.nodes.values()) {
      const linesHtml = nd.lines.map((l) => `<span>${esc(l)}</span>`).join("")
      svg += `<g class="fc-node" data-id="${esc(nd.id)}" style="${stageVar(st.index)}">
        <rect class="fc-node-rect" x="${nd.x.toFixed(1)}" y="${nd.y.toFixed(1)}" width="${nd.w}" height="${nd.h}" rx="6" ry="6"/>
        <foreignObject x="${nd.x.toFixed(1)}" y="${nd.y.toFixed(1)}" width="${nd.w}" height="${nd.h}">
          <div xmlns="http://www.w3.org/1999/xhtml" class="fc-node-label" style="${fontCss}font-weight:500;line-height:1.32;">${linesHtml}</div>
        </foreignObject>
      </g>`
    }
  }
  svg += `</g>`

  const labeledEdges = routedEdges.filter((e) => e.label)
  if (labeledEdges.length > 0) {
    svg += `<g class="edge-labels-layer">`
    for (const e of labeledEdges) {
      const lm = measureText(e.label, bodyFontSize, 500, 1.25, 6, 2)
      const lx = e.midX - lm.boxW / 2
      const ly = e.midY - lm.boxH / 2
      const cls = e.sameStage ? "fc-el-in" : "fc-el-cross"
      const stAttr = e.sameStage ? `style="${stageVar(e.fromStage)};${fontCss}font-weight:500;line-height:1.25;"` : `style="${fontCss}font-weight:500;line-height:1.25;"`
      svg += `<foreignObject x="${lx.toFixed(1)}" y="${ly.toFixed(1)}" width="${lm.boxW}" height="${lm.boxH}">
        <div xmlns="http://www.w3.org/1999/xhtml" class="${cls}" ${stAttr}>${esc(e.label)}</div>
      </foreignObject>`
    }
    svg += `</g>`
  }

  svg += `</svg>`
  const stageMeta = layout.stages.map((st) => ({
    index: st.index,
    y: st.y,
    h: st.cardH,
    svgW,
    svgH,
  }))
  return { svg, stageMeta }
}

/* ----------------------------------------------------------------------------
 * 3. 普通流程图 Shadow DOM 样式增强（与正文字号一致、居中对齐、紧凑留白）
 * ------------------------------------------------------------------------- */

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

function buildFlowchartStyle(id, bodyFontSize) {
  const s = `#${id}`
  return `
${s}{font-family:${FONT}!important;font-size:${bodyFontSize}px!important;display:block;max-width:100%;height:auto}
${s} .label foreignObject{overflow:visible!important}
${s} .cluster rect{rx:12px!important;ry:12px!important}
${s} .cluster-label div{font-family:${FONT}!important;display:inline-flex!important;align-items:center!important;justify-content:center!important;overflow:visible!important;white-space:nowrap!important;padding:2px 10px!important;border-radius:999px!important;background:color-mix(in srgb,var(--s-accent,var(--fc-accent)) var(--fc-badge-mix),var(--fc-card))!important;border:1px solid color-mix(in srgb,var(--s-accent,var(--fc-accent)) var(--fc-badge-bd),transparent)!important;box-shadow:0 1px 3px var(--fc-shadow)!important;line-height:1.3!important}
${s} .cluster-label span,${s} .cluster-label p{font-family:${FONT}!important;font-size:${bodyFontSize}px!important;font-weight:700!important;letter-spacing:.01em!important;color:var(--s-accent,var(--fc-accent))!important;fill:var(--s-accent,var(--fc-accent))!important;background:transparent!important;margin:0!important}
${s} .node rect.basic.label-container,${s} .node rect{rx:6px!important;ry:6px!important}
${s} .node .label{display:flex!important;align-items:center!important;justify-content:center!important;width:100%!important;height:100%!important;text-align:center!important}
${s} .node .label div{font-family:${FONT}!important;font-size:${bodyFontSize}px!important;line-height:1.32!important;text-align:center!important;display:flex!important;align-items:center!important;justify-content:center!important;width:100%!important;height:100%!important;margin:0!important;padding:0!important}
${s} .nodeLabel{font-family:${FONT}!important;font-size:${bodyFontSize}px!important;line-height:1.32!important;text-align:center!important;width:100%!important;height:100%!important;display:flex!important;align-items:center!important;justify-content:center!important;margin:0!important;padding:0!important}
${s} .nodeLabel p{font-family:${FONT}!important;font-size:${bodyFontSize}px!important;line-height:1.32!important;text-align:center!important;margin:0!important;padding:0!important;width:100%!important}
${s} .flowchart-link{stroke-linecap:round;stroke-linejoin:round;stroke-width:1.65px!important}
${s} .fc-stage,${s} .fc-node{--s-accent:var(--fc-accent)}
${s} .fc-stage>rect{fill:color-mix(in srgb,var(--s-accent) var(--fc-cluster-mix),var(--fc-surface))!important;stroke:color-mix(in srgb,var(--s-accent) var(--fc-cluster-bd),transparent)!important;stroke-width:1.4px!important}
${s} .fc-node rect.basic.label-container{fill:var(--fc-card)!important;stroke:color-mix(in srgb,var(--s-accent) var(--fc-node-bd),transparent)!important;stroke-width:1.45px!important}
${s} .fc-node .label,${s} .fc-node .label div,${s} .fc-node .nodeLabel,${s} .fc-node .nodeLabel p{color:var(--fc-fg)!important;fill:var(--fc-fg)!important;font-weight:500!important}
${s} .fc-node:hover rect.basic.label-container{fill:color-mix(in srgb,var(--s-accent) 7%,var(--fc-card))!important;stroke:var(--s-accent)!important;stroke-width:1.7px!important}
${s} .fc-node-lab rect.basic.label-container{fill:color-mix(in srgb,var(--s-accent) 12%,var(--fc-card))!important;stroke:color-mix(in srgb,var(--s-accent) 80%,transparent)!important;stroke-dasharray:4 2.5}
${s} .fc-node-lab .nodeLabel p{font-weight:600!important}
${s} .fc-node-accent rect.basic.label-container{fill:var(--s-accent)!important;stroke:var(--s-accent)!important;stroke-width:1.8px!important}
${s} .fc-node-accent .label,${s} .fc-node-accent .label div,${s} .fc-node-accent .nodeLabel,${s} .fc-node-accent .nodeLabel p{color:#fff!important;fill:#fff!important;font-weight:700!important}
${s} .fc-edge-in{stroke:var(--s-accent,var(--fc-accent))!important}
${s} .fc-edge-cross{stroke:var(--fc-line)!important;stroke-dasharray:4.5 3;opacity:.92}
${s} .marker path,${s} .arrowMarkerPath{fill:context-stroke!important;stroke:context-stroke!important}
${s} .edgeLabel .labelBkg{border-radius:5px!important;padding:1px 6px!important;font-family:${FONT}!important;font-size:${bodyFontSize}px!important;font-weight:500!important;position:relative;z-index:2}
${s} .fc-el-in .labelBkg{background:color-mix(in srgb,var(--s-accent,var(--fc-accent)) var(--fc-badge-mix),var(--fc-card))!important;border:1px solid color-mix(in srgb,var(--s-accent,var(--fc-accent)) 48%,transparent)!important}
${s} .fc-el-in p,${s} .fc-el-in span.edgeLabel{color:var(--s-accent,var(--fc-accent))!important;fill:var(--s-accent,var(--fc-accent))!important;background:transparent!important;font-size:${bodyFontSize}px!important}
${s} .fc-el-cross .labelBkg{background:var(--fc-pill-bg)!important;border:1px solid var(--fc-pill-bd)!important}
${s} .fc-el-cross p,${s} .fc-el-cross span.edgeLabel{color:var(--fc-pill-fg)!important;fill:var(--fc-pill-fg)!important;background:transparent!important;font-size:${bodyFontSize}px!important}`
}

function enhanceFlowchartSvg(svgText, id, sourceText, bodyFontSize) {
  const { nodeStage } = parseFlowchartGraph(sourceText)

  try {
    const doc = new DOMParser().parseFromString(svgText.replace(/<br(\s*)>/gi, "<br$1/>").replace(/<hr(\s*)>/gi, "<hr$1/>"), "image/svg+xml")
    const svgEl = doc.documentElement
    if (!svgEl || svgEl.nodeName.toLowerCase() !== "svg" || doc.querySelector("parsererror")) return { svg: svgText }

    const stageStyle = (i) => `--s-accent:var(--fc-${((i - 1) % 10) + 1})`

    svgEl.querySelectorAll("g.cluster").forEach((cl, i) => {
      cl.classList.add("fc-stage", `fc-stage-${i + 1}`)
      cl.setAttribute("style", stageStyle(i + 1))
      padForeignObject(cl.querySelector(".cluster-label"), 16, 4)
    })

    svgEl.querySelectorAll("g.node").forEach((nd) => {
      const m = (nd.getAttribute("id") || "").match(/-flowchart-([A-Za-z0-9_-]+)-\d+$/)
      const st = m?.[1] ? nodeStage.get(m[1]) : null
      nd.classList.add("fc-node")
      if (st) nd.setAttribute("style", stageStyle(st))
    })

    const tagEdge = (el, s1, s2, inCls, outCls) => {
      if (s1 && s1 === s2) {
        el.classList.add(inCls)
        el.setAttribute("style", stageStyle(s1))
      } else {
        el.classList.add(outCls)
      }
    }

    svgEl.querySelectorAll("path.flowchart-link, g.edgePath path.path").forEach((lnk) => {
      const m = (lnk.getAttribute("id") || "").match(/-L_([A-Za-z0-9_-]+)_([A-Za-z0-9_-]+)_\d+$/)
      if (m) tagEdge(lnk, nodeStage.get(m[1]), nodeStage.get(m[2]), "fc-edge-in", "fc-edge-cross")
    })
    svgEl.querySelectorAll("g.edgeLabel").forEach((el) => {
      const lblG = el.querySelector("g.label")
      const m = (lblG?.getAttribute("data-id") || "").match(/^L_([A-Za-z0-9_-]+)_([A-Za-z0-9_-]+)_\d+$/)
      if (!m) return
      tagEdge(el, nodeStage.get(m[1]), nodeStage.get(m[2]), "fc-el-in", "fc-el-cross")
      padForeignObject(lblG, 8, 2)
    })

    const style = doc.createElementNS("http://www.w3.org/2000/svg", "style")
    style.textContent = buildFlowchartStyle(id, bodyFontSize)
    svgEl.appendChild(style)
    return { svg: new XMLSerializer().serializeToString(doc) }
  } catch {
    return { svg: svgText }
  }
}

/* ----------------------------------------------------------------------------
 * 4. Material 集成与生命周期（仅负责 Mermaid 渲染与主题适配，不涉及侧边栏与页面导航）
 * ------------------------------------------------------------------------- */

const originalInit = mermaid.initialize.bind(mermaid)
const originalRender = mermaid.render.bind(mermaid)
const stagePulseTimers = new WeakMap()

mermaid.initialize = (config) => {
  originalInit(config)
  applyThemeConfig(getMode())
}

async function renderStyled(id, text, container, host) {
  const kind = diagramKind(text)
  const bodyFontSize = getBodyFontSize()
  if (kind === "flowchart") {
    const graph = parseFlowchartGraph(text)
    if (canUseStageGrid(graph)) {
      const availableW = getAvailableContentWidth(host, container)
      const { svg, stageMeta } = renderStageGridFlowchart(id, graph, bodyFontSize, availableW)
      return { res: { svg }, svg, kind, isStageGrid: true, stageMeta }
    }
    const res = await originalRender(id, text, container)
    const { svg } = enhanceFlowchartSvg(res.svg, id, text, bodyFontSize)
    return { res, svg, kind, isStageGrid: false, stageMeta: null }
  }
  const res = await originalRender(id, text, container)
  return { res, svg: res.svg, kind, isStageGrid: false, stageMeta: null }
}

mermaid.render = async (id, text, container) => {
  const hostEl = container instanceof Element ? container.closest?.(".mermaid") || container : null
  const { res, svg, kind, isStageGrid, stageMeta } = await renderStyled(id, text, container, hostEl)
  const bind = (shadowRoot) => {
    if (typeof res.bindFunctions === "function") res.bindFunctions(shadowRoot)
    const host = shadowRoot?.host || (container instanceof Element ? container : null)
    if (!host) return
    if (isStageGrid) {
      host.classList.add("mermaid-stage-grid")
      host.dataset.mermaidStages = JSON.stringify(stageMeta)
      host.addEventListener("cognishelf:mermaid-highlight", (e) => {
        const idx = e.detail?.stageIndex
        if (!idx || !shadowRoot) return
        const g = shadowRoot.querySelector(`.fc-stage[data-stage-index="${idx}"]`)
        if (!g) return
        clearTimeout(stagePulseTimers.get(g))
        g.classList.remove("is-target-pulse")
        void g.getBoundingClientRect()
        g.classList.add("is-target-pulse")
        stagePulseTimers.set(g, setTimeout(() => g.classList.remove("is-target-pulse"), 1400))
      })
      requestAnimationFrame(() => {
        host.dispatchEvent(new CustomEvent("cognishelf:mermaid-rendered", { bubbles: true }))
      })
    }
    if (kind === "mindmap") {
      activeMindmaps.set(host, { id, text, shadowRoot })
    }
  }
  return { ...res, svg, bindFunctions: bind, fn: bind }
}

window.mermaid = mermaid
mermaid.initialize({ startOnLoad: false, securityLevel: "loose" })

// 明暗切换：所有流程图与课程卡片由 --fc-* CSS 变量即时生效、零重绘；仅按需重绘 mindmap
function onSchemeMutated() {
  const next = getMode()
  if (next === currentMode) return
  currentMode = next
  applyThemeConfig(next)
  if (!activeMindmaps.size || rerenderQueued) return
  rerenderQueued = true
  requestAnimationFrame(async () => {
    rerenderQueued = false
    for (const [host, rec] of activeMindmaps) {
      if (!host.isConnected) {
        activeMindmaps.delete(host)
        continue
      }
      const fresh = await originalRender(rec.id, rec.text, undefined)
      rec.shadowRoot.innerHTML = fresh.svg
    }
  })
}

const schemeObs = new MutationObserver(onSchemeMutated)
const obsOpts = { attributes: true, attributeFilter: ["data-md-color-scheme"] }
schemeObs.observe(document.documentElement, obsOpts)
schemeObs.observe(document.body, obsOpts)

window.document$.subscribe(() => {
  activeMindmaps.clear()
})
