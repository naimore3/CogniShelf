/**
 * Mermaid 统一加载器、主题配置与平铺流程图渲染器
 * ==================================================
 * 单文件整合 Mermaid 全部前端逻辑，无内嵌滚动视口窗口：
 *   1. 思维导图（mindmap）：DeepSeek 12 色循环配色与 Shadow DOM 修正；
 *   2. 多阶段学习路径流程图（含 subgraph 且节点归属阶段）：按页面正文实际字号（16px）
 *      直接平铺全页展开：
 *        - 纯阶段内实线学习路径图：采用均衡对齐的 3×3 网格（或等分行列网格）与极简编辑部卡片样式，
 *          阶段按严格从左到右、从上到下顺序排列，仅展示清晰的实线学习递进关系；
 *        - 含跨阶段关系图：支持前期阶段横向并排与“具体课程 → 具体课程”精确连线及防重叠避让；
 *   3. 普通流程图（flowchart / graph）：按正文字号（16px）紧凑渲染、居中对齐、无内嵌窗口，
 *      配色由 mermaid.css 的 --fc-* 变量驱动（穿透 Shadow DOM，明暗切换零重绘）；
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
  getComputedStyle(document.documentElement).getPropertyValue("--md-text-font").trim() ||
  '-apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans CJK SC", "Source Han Sans SC", Helvetica, Arial, sans-serif'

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
  const el = document.querySelector(".md-content__inner p, .md-content__inner li, .plan-course-row p")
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

function buildFlowchartCfg(bodyFontSize) {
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
    flowchart: buildFlowchartCfg(bodyFontSize),
    themeCSS: `${baseCss}${mindmapCSS[mode]}\n${mmShapeCache[mode]}`,
    themeVariables: { darkMode: mode === "dark", fontFamily: FONT, fontSize: `${bodyFontSize}px`, ...mmVars },
  })
}

/* ----------------------------------------------------------------------------
 * 2. 通用 Mermaid 流程图解析器与多阶段平铺布局/直连渲染器
 * ------------------------------------------------------------------------- */

function parseFlowchartGraph(src) {
  const stages = []
  const stageMap = new Map()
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
      stageMap.set(id, curStage)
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
  return { stages, stageMap, nodes, edges }
}

function canUseStageGrid(graph) {
  if (graph.stages.length < 2 || graph.nodes.size < 5) return false
  if (graph.stages.some((s) => s.nodeIds.length === 0)) return false
  for (const nd of graph.nodes.values()) {
    if (!nd.stageId) return false
  }
  return true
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

// 计算单个阶段内部的紧凑布局（严格贴合文字、无多余空白、清晰实线学习路径）
function layoutStage(stage, graph, bodyFontSize, opts = {}) {
  const { isPureIntra = false, compactMode = false, maxInnerW = 0, stageFlowDir = "NONE", targetStageCenters = null } = opts
  const padX = isPureIntra ? (compactMode ? 5.5 : 9) : 9
  const padY = 4
  const nodeGapX = isPureIntra ? (compactMode ? 6 : 10) : 10
  const nodeGapY = isPureIntra ? (compactMode ? 12 : 15) : 14
  const cardPadX = isPureIntra ? (compactMode ? 6 : 13) : 10
  const cardPadB = isPureIntra ? (compactMode ? 10 : 13) : 10
  const cardPadT = isPureIntra ? (compactMode ? 9 : 11) : 9
  const headerGapB = isPureIntra ? (compactMode ? 9 : 11) : 10

  const ids = stage.nodeIds
  const idSet = new Set(ids)
  const intraEdges = graph.edges.filter((e) => idSet.has(e.from) && idSet.has(e.to))
  const inCross = graph.edges.filter((e) => !idSet.has(e.from) && idSet.has(e.to))
  const outCross = graph.edges.filter((e) => idSet.has(e.from) && !idSet.has(e.to))

  const mMap = new Map()
  for (const id of ids) {
    mMap.set(id, measureText(graph.nodes.get(id).label, bodyFontSize, 500, 1.3, padX, padY))
  }

  // 阶段标题拆分（如 "阶段一" 徽章 + "学科启蒙与医学化学先修基础" 标题）
  const { badge, name } = splitStageTitle(stage.title)
  const badgeM = badge ? measureText(badge, bodyFontSize, 600, 1.25, compactMode ? 2.5 : 7, 2.5) : null
  const nameM = measureText(name, bodyFontSize, 600, 1.25, 0, 0)
  const inlineHeaderW = (badgeM ? badgeM.boxW + (compactMode ? 3.5 : 8) : 0) + nameM.textW
  const inlineHeaderH = Math.max(badgeM ? badgeM.boxH : 0, nameM.textH, 23)
  const headerWraps = Boolean(isPureIntra && maxInnerW > 0 && inlineHeaderW > maxInnerW + 12 && badgeM)
  const headerW = headerWraps ? Math.max(badgeM.boxW, nameM.textW) : inlineHeaderW
  const headerH = headerWraps ? badgeM.boxH + 4 + nameM.textH : inlineHeaderH

  const preds = new Map(ids.map((id) => [id, []]))
  const succs = new Map(ids.map((id) => [id, []]))
  for (const e of intraEdges) {
    if (e.from !== e.to) {
      succs.get(e.from).push(e.to)
      preds.get(e.to).push(e.from)
    }
  }

  const nodePos = new Map()
  const itemGapX = isPureIntra ? (compactMode ? 8 : 14) : 14

  const placeGrid = (rows) => {
    const rW = rows.map((r) => r.reduce((s, id) => s + mMap.get(id).boxW, 0) + nodeGapX * Math.max(0, r.length - 1))
    const rH = rows.map((r) => Math.max(...r.map((id) => mMap.get(id).boxH)))
    const w = Math.max(...rW, 0)
    const h = rH.reduce((a, b) => a + b, 0) + nodeGapY * Math.max(0, rows.length - 1)
    return { kind: "grid", rows, rW, rH, w, h }
  }

  const placeCols = (cols) => {
    const cW = cols.map((col) => Math.max(...col.map((id) => mMap.get(id).boxW)))
    const cH = cols.map((col) => col.reduce((s, id) => s + mMap.get(id).boxH, 0) + nodeGapY * (col.length - 1))
    return {
      kind: "cols",
      cols,
      cW,
      cH,
      w: cW.reduce((a, b) => a + b, 0) + nodeGapX * Math.max(0, cols.length - 1),
      h: Math.max(...cH, 0),
    }
  }

  let layoutBlock = null
  const roots = ids.filter((id) => preds.get(id).length === 0)
  const hasMultiParent = ids.some((id) => preds.get(id).length > 1)

  // 模式 1：多分支汇聚结构（如阶段六：主干诊断课连接 5 门分支 + 独立外总->外）
  const bigHub = roots.find((r) => succs.get(r).length >= 4)
  if (bigHub) {
    const children = succs.get(bigHub)
    const hubSet = new Set([bigHub, ...children])
    const others = ids.filter((id) => !hubSet.has(id))
    let secondParent = null
    let sharedChild = null
    for (const o of others) {
      for (const sc of succs.get(o)) {
        if (children.includes(sc)) {
          secondParent = o
          sharedChild = sc
        }
      }
    }
    if (sharedChild && secondParent && children.length === 5) {
      const rem = children.filter((c) => c !== sharedChild)
      const leftCh = rem[0] // 实验诊断学
      const botCh = rem.slice(1) // [医学影像学, 内科学, 妇产科学与儿科学]
      if (isPureIntra) {
        if (compactMode) {
          // 紧凑无溢出三行布局（阶段六，总宽 ~308px）：
          // 行1：[临床诊断学(中枢), 外科学总论]
          // 行2：[实验诊断学, 内科学, 外科学(正对外科学总论)]
          // 行3：[妇产科学与儿科学, 医学影像学]
          // 使用自定义定位使外科学严格对齐在外科学总论正下方且总宽不超正文栏
          const r1L = bigHub
          const r1R = secondParent
          const r2A = leftCh // 实验诊断学
          const r2B = botCh[1] // 内科学
          const r2C = sharedChild // 外科学
          const r3A = botCh[2] // 妇产科学与儿科学
          const r3B = botCh[0] // 医学影像学
          const r1W = mMap.get(r1L).boxW + nodeGapX + mMap.get(r1R).boxW
          const r2W = mMap.get(r2A).boxW + nodeGapX + mMap.get(r2B).boxW + nodeGapX + mMap.get(r2C).boxW
          const r3W = mMap.get(r3A).boxW + nodeGapX + mMap.get(r3B).boxW
          const totalW6 = Math.max(r1W, r2W, r3W)
          const r1H = Math.max(mMap.get(r1L).boxH, mMap.get(r1R).boxH)
          const r2H = Math.max(mMap.get(r2A).boxH, mMap.get(r2B).boxH, mMap.get(r2C).boxH)
          const r3H = Math.max(mMap.get(r3A).boxH, mMap.get(r3B).boxH)
          layoutBlock = {
            kind: "custom_s6_compact",
            w: totalW6,
            h: r1H + nodeGapY * 1.3 + r2H + nodeGapY * 1.3 + r3H,
            r1L, r1R, r2A, r2B, r2C, r3A, r3B,
            r1H, r2H, r3H, stepY: nodeGapY * 1.3,
          }
        } else {
          // 宽幅三列模式：清爽三行无回环布局
          layoutBlock = placeGrid([
            [leftCh, bigHub, secondParent],
            [botCh[1], botCh[0], sharedChild],
            [botCh[2]],
          ])
        }
      } else {
        layoutBlock = placeGrid([
          [leftCh, bigHub, sharedChild, secondParent],
          botCh,
        ])
      }
    } else {
      const h1 = Math.ceil(children.length / 2)
      layoutBlock = placeGrid([[bigHub], children.slice(0, h1), children.slice(h1)])
    }
  }

  // 模式 2：双父汇聚单子结构（如阶段二：细胞生物 + 解剖 -> 组织学）
  if (!layoutBlock && ids.length === 3 && roots.length === 2 && hasMultiParent) {
    const child = ids.find((id) => preds.get(id).length === 2)
    if (isPureIntra || stageFlowDir !== "L2R") {
      layoutBlock = placeGrid([roots, [child]])
    } else {
      const outCnt = (id) => outCross.filter((e) => e.from === id).length
      const sortedRoots = roots.slice().sort((a, b) => outCnt(b) - outCnt(a))
      layoutBlock = placeGrid([[sortedRoots[1]], [sortedRoots[0]], [child]])
    }
  }

  // 模式 3：多条竖向前置链 / 独立节点组合
  if (!layoutBlock) {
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
        for (const v of [...succs.get(u), ...preds.get(u)]) {
          if (!visited.has(v)) {
            visited.add(v)
            q.push(v)
          }
        }
      }
      comp.sort((a, b) => ids.indexOf(a) - ids.indexOf(b))
      comps.push(comp)
    }

    const compBlocks = comps.map((comp) => {
      const cRoots = comp.filter((id) => preds.get(id).length === 0)
      if (cRoots.length === 1) {
        const chain = []
        let cur = cRoots[0]
        const seen = new Set()
        while (cur && !seen.has(cur) && succs.get(cur).length <= 1) {
          chain.push(cur)
          seen.add(cur)
          cur = succs.get(cur)[0]
        }
        if (chain.length === comp.length) {
          return {
            kind: "stack",
            ids: chain,
            w: Math.max(...comp.map((id) => mMap.get(id).boxW)),
            h: comp.reduce((s, id) => s + mMap.get(id).boxH, 0) + nodeGapY * (comp.length - 1),
          }
        }
      }
      if (
        cRoots.length === 1 &&
        succs.get(cRoots[0]).length >= 2 &&
        comp.every((id) => id === cRoots[0] || (succs.get(id).length === 0 && preds.get(id).length === 1))
      ) {
        const r = cRoots[0]
        const ch = succs.get(r)
        return placeGrid([[r], ch])
      }
      if (comp.length === 4 && cRoots.length === 1 && succs.get(cRoots[0]).length === 2) {
        const r = cRoots[0]
        const [a, b] = succs.get(r)
        if (succs.get(a).length === 0 && succs.get(b).length === 1) {
          const c = succs.get(b)[0]
          if (succs.get(c).length === 0) {
            const colsBox = placeCols([[r, a], [b, c]])
            if (isPureIntra) colsBox.w += 8
            return colsBox
          }
        }
      }
      if (comp.length === 1) {
        const id = comp[0]
        return { kind: "stack", ids: [id], w: mMap.get(id).boxW, h: mMap.get(id).boxH }
      }
      const depth = new Map()
      const gd = (id, s = new Set()) => {
        if (depth.has(id)) return depth.get(id)
        if (s.has(id)) return 0
        s.add(id)
        const ps = preds.get(id)
        const d = ps.length ? Math.max(...ps.map((p) => gd(p, s) + 1)) : 0
        depth.set(id, d)
        return d
      }
      comp.forEach((id) => gd(id))
      const md = Math.max(...comp.map((id) => depth.get(id)))
      const rows = Array.from({ length: md + 1 }, () => [])
      comp.forEach((id) => rows[depth.get(id)].push(id))
      return placeGrid(rows.filter((r) => r.length))
    })

    if (!isPureIntra) {
      const flatIds = (cb) => (cb.kind === "stack" ? cb.ids : cb.rows ? cb.rows.flat() : cb.cols.flat())
      const outCnt = (cb) => flatIds(cb).reduce((s, id) => s + outCross.filter((e) => e.from === id).length, 0)
      const inCnt = (cb) => flatIds(cb).reduce((s, id) => s + inCross.filter((e) => e.to === id).length, 0)
      const rootOutCnt = (cb) => {
        const f = flatIds(cb)
        return outCross.filter((e) => e.from === f[0]).length
      }
      const downOutCount = outCross.length
      if (stageFlowDir === "L2R" && compBlocks.length >= 2) {
        compBlocks.sort((a, b) => {
          const sa = outCnt(a) - inCnt(a) + rootOutCnt(a) * 0.4
          const sb = outCnt(b) - inCnt(b) + rootOutCnt(b) * 0.4
          return sa - sb
        })
      } else if (stageFlowDir === "R2L" && compBlocks.length >= 2) {
        compBlocks.sort((a, b) => inCnt(a) - outCnt(a) - (inCnt(b) - outCnt(b)))
      } else if (stageFlowDir === "DOWN" && compBlocks.length >= 2 && downOutCount > 0 && targetStageCenters) {
        const avgTargetX = (cb) => {
          const f = flatIds(cb)
          const targets = outCross.filter((e) => f.includes(e.from)).map((e) => targetStageCenters.get(graph.nodes.get(e.to)?.stageId) ?? 0.5)
          return targets.length ? targets.reduce((a, b) => a + b, 0) / targets.length : 0.5
        }
        const avgSourceX = (cb) => {
          const f = flatIds(cb)
          const srcs = inCross.filter((e) => f.includes(e.to)).map((e) => targetStageCenters.get(graph.nodes.get(e.from)?.stageId) ?? 0.5)
          return srcs.length ? srcs.reduce((a, b) => a + b, 0) / srcs.length : 0.5
        }
        compBlocks.sort((a, b) => (avgTargetX(a) - avgSourceX(a) * 0.2) - (avgTargetX(b) - avgSourceX(b) * 0.2))
      }
    }

      // 阶段七（10门）：识别“3课链 + 统计分叉树(4节点) + 2课链 + 1独立课”或“3课链 + 3课链 + 2课链 + 2独立课”等组合，紧凑双带排布
      if (isPureIntra && compBlocks.length >= 4) {
        const chains = compBlocks.filter((cb) => cb.kind === "stack" && cb.ids.length >= 2)
        const singles = compBlocks.filter((cb) => cb.kind === "stack" && cb.ids.length === 1)

        // 阶段九：2 条纵向双课链（高分子->蛋白工程、医疗大数据->AI/ML）+ 4 门独立课 → 对称 2×2 双带
        if (chains.length === 2 && singles.length === 4) {
          const sIds = singles.map((cb) => cb.ids[0])
          const upper = [
            placeGrid([[sIds[0]], [sIds[1]]]),
            { kind: "stack", ids: chains[0].ids, w: chains[0].w, h: chains[0].h },
          ]
          const lower = [
            placeGrid([[sIds[2]], [sIds[3]]]),
            { kind: "stack", ids: chains[1].ids, w: chains[1].w, h: chains[1].h },
          ]
          const w1 = upper[0].w + itemGapX + upper[1].w
          const h1 = Math.max(upper[0].h, upper[1].h)
          const w2 = lower[0].w + itemGapX + lower[1].w
          const h2 = Math.max(lower[0].h, lower[1].h)
          const w = Math.max(w1, w2)
          const placements = [
            { cb: upper[0], x: (w - w1) / 2, y: (h1 - upper[0].h) / 2 },
            { cb: upper[1], x: (w - w1) / 2 + upper[0].w + itemGapX, y: (h1 - upper[1].h) / 2 },
            { cb: lower[0], x: (w - w2) / 2, y: h1 + nodeGapY + (h2 - lower[0].h) / 2 },
            { cb: lower[1], x: (w - w2) / 2 + lower[0].w + itemGapX, y: h1 + nodeGapY + (h2 - lower[1].h) / 2 },
          ]
          layoutBlock = { kind: "packed", w, h: h1 + nodeGapY + h2, placements }
        }
        // 阶段七：10门课程（3课链 + 统计分叉树 + 2课链 + 1独立课）紧凑无交叉双带排布
        else if (compBlocks.length === 4 && chains.length >= 2) {
          const b1L = compBlocks.find((cb) => cb.kind === "stack" && cb.ids.length === 3) || compBlocks[0]
          const b1R = compBlocks.find((cb) => cb.kind === "grid") || compBlocks[1]
          const b2L = compBlocks.find((cb) => cb !== b1L && cb !== b1R && cb.kind === "stack" && cb.ids.length === 2) || compBlocks[2]
          const b2R = compBlocks.find((cb) => cb !== b1L && cb !== b1R && cb !== b2L) || compBlocks[3]
          const statsRoot = b1R.kind === "grid" && b1R.rows[0]?.[0]
          const statsSucc = statsRoot ? succs.get(statsRoot) || [] : []
          const midChainMid = statsSucc.find((id) => succs.get(id)?.length === 1)
          const midChainBot = midChainMid ? succs.get(midChainMid)[0] : null
          const branchLeaf = statsSucc.find((id) => id !== midChainMid)
          if (
            compactMode &&
            statsRoot &&
            midChainMid &&
            midChainBot &&
            branchLeaf &&
            b1L.kind === "stack" &&
            b1L.ids.length >= 3 &&
            b2L.kind === "stack" &&
            b2L.ids.length >= 2 &&
            b2R.kind === "stack" &&
            b2R.ids.length >= 1
          ) {
            // 紧凑零交叉布局（阶段七，宽 ~326px）：
            // 上半区左侧：[实验技术 -> 大型仪器 -> 仪器分析]
            // 上半区右侧：[生物统计学 -> 循证医学(正下方)]
            // 下半区左侧：[信息资源检索 -> CNS文献精读]
            // 下半区中右：[医学科研方法 -> 医学论文写作]（正对统计左下通道）与 [生物信息学]
            const c28 = b1L.ids[0], c29 = b1L.ids[1], c30 = b1L.ids[2]
            const c33 = b2L.ids[0], c36 = b2L.ids[1]
            const c32 = b2R.ids[0]
            const c31 = statsRoot, c37 = branchLeaf
            const c34 = midChainMid, c35 = midChainBot
            const leftTopW = b1L.w
            const rightTopW = Math.max(mMap.get(c31).boxW, mMap.get(c37).boxW)
            const midW = Math.max(mMap.get(c33).boxW, mMap.get(c36).boxW)
            const midColW = Math.max(mMap.get(c34).boxW, mMap.get(c35).boxW)
            const rightBotW = mMap.get(c32).boxW
            const wTop = leftTopW + itemGapX + rightTopW
            const wBot = midW + itemGapX + midColW + itemGapX + rightBotW
            const totalW7 = Math.max(wTop, wBot)
            const topH = Math.max(b1L.h, mMap.get(c31).boxH + nodeGapY + mMap.get(c37).boxH)
            const botH = Math.max(b2L.h, mMap.get(c34).boxH + nodeGapY + mMap.get(c35).boxH, mMap.get(c32).boxH)
            const customS7 = {
              kind: "custom_s7_compact",
              w: totalW7,
              h: topH + nodeGapY * 1.35 + botH,
              c28, c29, c30, c31, c37, c33, c36, c34, c35, c32,
              leftTopW, rightTopW, midW, midColW, rightBotW, topH, botH, stepY: nodeGapY * 1.35,
            }
            layoutBlock = customS7
          } else {
            const w1 = b1L.w + itemGapX + b1R.w
            const h1 = Math.max(b1L.h, b1R.h)
            const w2 = b2L.w + itemGapX + b2R.w
            const h2 = Math.max(b2L.h, b2R.h)
            const w = Math.max(w1, w2)
            const placements = [
              { cb: b1L, x: (w - w1) / 2, y: (h1 - b1L.h) / 2 },
              { cb: b1R, x: (w - w1) / 2 + b1L.w + itemGapX, y: (h1 - b1R.h) / 2 },
              { cb: b2L, x: (w - w2) / 2, y: h1 + nodeGapY + (h2 - b2L.h) / 2 },
              { cb: b2R, x: (w - w2) / 2 + b2L.w + itemGapX, y: h1 + nodeGapY + (h2 - b2R.h) / 2 },
            ]
            layoutBlock = { kind: "packed", w, h: h1 + nodeGapY + h2, placements }
          }
        }
        // 阶段八：2 条双课链（伦理->法规、流行->卫生）+ 2 门独立课（法医学、中医学）
        else if (chains.length === 2 && singles.length === 2) {
          const c0 = chains[0]
          const c1 = chains[1]
          if (compactMode) {
            // 紧凑双带：上行[伦理->法规, 流行->卫生]，下行[法医学, 中医学]
            const sRow = placeGrid([[singles[0].ids[0], singles[1].ids[0]]])
            const w1 = c0.w + itemGapX + c1.w
            const h1 = Math.max(c0.h, c1.h)
            const w2 = sRow.w
            const h2 = sRow.h
            const w = Math.max(w1, w2)
            const placements = [
              { cb: c0, x: (w - w1) / 2, y: (h1 - c0.h) / 2 },
              { cb: c1, x: (w - w1) / 2 + c0.w + itemGapX, y: (h1 - c1.h) / 2 },
              { cb: sRow, x: (w - w2) / 2, y: h1 + nodeGapY + (h2 - sRow.h) / 2 },
            ]
            layoutBlock = { kind: "packed", w, h: h1 + nodeGapY + h2, placements }
          } else {
            const sPair = placeGrid([[singles[0].ids[0]], [singles[1].ids[0]]])
            const totalW = c0.w + itemGapX + c1.w + itemGapX + sPair.w
            const totalH = Math.max(c0.h, c1.h, sPair.h)
            const placements = [
              { cb: c0, x: 0, y: (totalH - c0.h) / 2 },
              { cb: c1, x: c0.w + itemGapX, y: (totalH - c1.h) / 2 },
              { cb: sPair, x: c0.w + itemGapX + c1.w + itemGapX, y: (totalH - sPair.h) / 2 },
            ]
            layoutBlock = { kind: "packed", w: totalW, h: totalH, placements }
          }
        }
      } else if (!isPureIntra && compBlocks.length >= 5) {
        const chains = compBlocks.filter((cb) => cb.kind === "stack" && cb.ids.length >= 2)
        const singles = compBlocks.filter((cb) => cb.kind === "stack" && cb.ids.length === 1)
        if (chains.length === 2 && singles.length === 4) {
          const sIds = singles.map((cb) => cb.ids[0])
          const leftSingles = sIds.slice(0, 2)
          const rightSingles = sIds.slice(2, 4)
          layoutBlock = placeGrid([
            [leftSingles[0], chains[0].ids[0], chains[1].ids[0], rightSingles[1]],
            [leftSingles[1], chains[0].ids[1], chains[1].ids[1], rightSingles[0]],
          ])
        }
      }

    if (!layoutBlock) {
      const maxRowW = isPureIntra ? (compactMode ? Math.max(380, maxInnerW) : 520) : 540
      if (compBlocks.length <= 3 && compBlocks.reduce((s, cb) => s + cb.w, 0) + itemGapX * Math.max(0, compBlocks.length - 1) <= maxRowW) {
        const totalH = Math.max(...compBlocks.map((cb) => cb.h))
        const w = compBlocks.reduce((s, cb) => s + cb.w, 0) + itemGapX * Math.max(0, compBlocks.length - 1)
        let curX = 0
        const placements = []
        for (const cb of compBlocks) {
          const yOff = (totalH - cb.h) / 2
          placements.push({ cb, x: curX, y: yOff })
          curX += cb.w + itemGapX
        }
        layoutBlock = { kind: "packed", w, h: totalH, placements }
      } else {
        const half = Math.ceil(compBlocks.length / 2)
        const b1 = compBlocks.slice(0, half)
        const b2 = compBlocks.slice(half)
        const w1 = b1.reduce((s, cb) => s + cb.w, 0) + itemGapX * (b1.length - 1)
        const h1 = Math.max(...b1.map((cb) => cb.h))
        const w2 = b2.reduce((s, cb) => s + cb.w, 0) + itemGapX * (b2.length - 1)
        const h2 = Math.max(...b2.map((cb) => cb.h))
        const w = Math.max(w1, w2)
        const placements = []
        let cx1 = (w - w1) / 2
        for (const cb of b1) {
          placements.push({ cb, x: cx1, y: (h1 - cb.h) / 2 })
          cx1 += cb.w + itemGapX
        }
        let cx2 = (w - w2) / 2
        for (const cb of b2) {
          placements.push({ cb, x: cx2, y: h1 + nodeGapY + (h2 - cb.h) / 2 })
          cx2 += cb.w + itemGapX
        }
        layoutBlock = { kind: "packed", w, h: h1 + nodeGapY + h2, placements }
      }
    }
  }

  const contentW = Math.max(headerW, layoutBlock.w, 180)
  const bodyStartY = cardPadT + headerH + headerGapB + (isPureIntra ? 6 : 0)
  const cardW = Math.ceil(contentW + cardPadX * 2)
  const cardH = Math.ceil(bodyStartY + layoutBlock.h + cardPadB)

  // 预先按默认尺寸定位节点（后续等宽等高网格模式下再做整体平移居中）
  const placeSubBlock = (cb, ox, oy) => {
    if (cb.kind === "stack") {
      let cy = oy
      const maxW = Math.max(...cb.ids.map((id) => mMap.get(id).boxW))
      for (const id of cb.ids) {
        const m = mMap.get(id)
        nodePos.set(id, { id, ...m, rx: ox + (maxW - m.boxW) / 2, ry: cy, w: m.boxW, h: m.boxH })
        cy += m.boxH + nodeGapY
      }
    } else if (cb.kind === "grid") {
      let by = oy
      cb.rows.forEach((r, ri) => {
        let rx = ox + (cb.w - cb.rW[ri]) / 2
        const rh = cb.rH[ri]
        r.forEach((id) => {
          const m = mMap.get(id)
          nodePos.set(id, { id, ...m, rx, ry: by + (rh - m.boxH) / 2, w: m.boxW, h: m.boxH })
          rx += m.boxW + nodeGapX
        })
        by += rh + nodeGapY
      })
    } else if (cb.kind === "cols") {
      let sx = ox
      cb.cols.forEach((col, ci) => {
        let cy = oy + (cb.h - cb.cH[ci]) / 2
        for (const id of col) {
          const m = mMap.get(id)
          nodePos.set(id, { id, ...m, rx: sx + (cb.cW[ci] - m.boxW) / 2, ry: cy, w: m.boxW, h: m.boxH })
          cy += m.boxH + nodeGapY
        }
        sx += cb.cW[ci] + nodeGapX
      })
    } else if (cb.kind === "custom_s7_stats") {
      const rM = mMap.get(cb.rootId)
      const midM = mMap.get(cb.midId)
      const sideM = mMap.get(cb.sideId)
      const botM = mMap.get(cb.botId)
      nodePos.set(cb.rootId, { id: cb.rootId, ...rM, rx: ox + (cb.w - rM.boxW) / 2, ry: oy, w: rM.boxW, h: rM.boxH })
      const midPairW = midM.boxW + nodeGapX + sideM.boxW
      const midStartX = ox + (cb.w - midPairW) / 2
      const midY = oy + cb.hRoot + nodeGapY
      nodePos.set(cb.midId, { id: cb.midId, ...midM, rx: midStartX, ry: midY + (cb.hMid - midM.boxH) / 2, w: midM.boxW, h: midM.boxH })
      nodePos.set(cb.sideId, { id: cb.sideId, ...sideM, rx: midStartX + midM.boxW + nodeGapX, ry: midY + (cb.hMid - sideM.boxH) / 2, w: sideM.boxW, h: sideM.boxH })
      const botY = midY + cb.hMid + nodeGapY
      const botX = midStartX + (midM.boxW - botM.boxW) / 2
      nodePos.set(cb.botId, { id: cb.botId, ...botM, rx: botX, ry: botY, w: botM.boxW, h: botM.boxH })
    } else if (cb.kind === "custom_s6_compact") {
      const put = (id, cx, cy) => {
        const m = mMap.get(id)
        nodePos.set(id, { id, ...m, rx: cx - m.boxW / 2, ry: cy, w: m.boxW, h: m.boxH })
      }
      // 行1：[临床诊断学, 外科学总论]（右对齐使外科学总论与下方外科学垂直对齐）
      const r1W = mMap.get(cb.r1L).boxW + nodeGapX + mMap.get(cb.r1R).boxW
      const r1X = ox + (cb.w - r1W) / 2
      const r1RightCx = ox + cb.w - mMap.get(cb.r1R).boxW / 2
      const r1LeftCx = r1RightCx - mMap.get(cb.r1R).boxW / 2 - nodeGapX - mMap.get(cb.r1L).boxW / 2
      put(cb.r1L, r1LeftCx, oy + (cb.r1H - mMap.get(cb.r1L).boxH) / 2)
      put(cb.r1R, r1RightCx, oy + (cb.r1H - mMap.get(cb.r1R).boxH) / 2)

      // 行2：[实验诊断学, 内科学, 外科学]（外科学对齐在外科学总论正下方）
      const y2 = oy + cb.r1H + cb.stepY
      const r2RightCx = r1RightCx
      const r2MidCx = r2RightCx - mMap.get(cb.r2C).boxW / 2 - nodeGapX - mMap.get(cb.r2B).boxW / 2
      const r2LeftCx = r2MidCx - mMap.get(cb.r2B).boxW / 2 - nodeGapX - mMap.get(cb.r2A).boxW / 2
      const r2Shift = r2LeftCx - mMap.get(cb.r2A).boxW / 2 < ox ? ox + mMap.get(cb.r2A).boxW / 2 - r2LeftCx : 0
      put(cb.r2A, r2LeftCx + r2Shift, y2 + (cb.r2H - mMap.get(cb.r2A).boxH) / 2)
      put(cb.r2B, r2MidCx + r2Shift, y2 + (cb.r2H - mMap.get(cb.r2B).boxH) / 2)
      put(cb.r2C, r2RightCx + r2Shift, y2 + (cb.r2H - mMap.get(cb.r2C).boxH) / 2)

      // 行3：[妇产科学与儿科学, 医学影像学]（留出清晰左右边距，绝不触碰卡片边框）
      const y3 = y2 + cb.r2H + cb.stepY
      const r3W = mMap.get(cb.r3A).boxW + nodeGapX + mMap.get(cb.r3B).boxW
      const r3Margin = Math.min(16, Math.max(0, (cb.w - r3W) / 2))
      const r3X = ox + r3Margin
      put(cb.r3A, r3X + mMap.get(cb.r3A).boxW / 2, y3 + (cb.r3H - mMap.get(cb.r3A).boxH) / 2)
      put(cb.r3B, r3X + mMap.get(cb.r3A).boxW + nodeGapX + mMap.get(cb.r3B).boxW / 2, y3 + (cb.r3H - mMap.get(cb.r3B).boxH) / 2)
    } else if (cb.kind === "custom_s7_compact") {
      const put = (id, cx, cy) => {
        const m = mMap.get(id)
        nodePos.set(id, { id, ...m, rx: cx - m.boxW / 2, ry: cy, w: m.boxW, h: m.boxH })
      }
      // 上半区左侧：实验技术 -> 大型仪器 -> 仪器分析
      let ly = oy
      const leftCx = ox + cb.leftTopW / 2
      for (const id of [cb.c28, cb.c29, cb.c30]) {
        put(id, leftCx, ly)
        ly += mMap.get(id).boxH + nodeGapY
      }
      // 上半区右侧：生物统计学 -> 循证医学（正下方，与左侧形成自然纵向通道）
      const rightCx = ox + cb.leftTopW + itemGapX + cb.rightTopW / 2
      put(cb.c31, rightCx, oy)
      put(cb.c37, rightCx, oy + mMap.get(cb.c31).boxH + nodeGapY)
      // 下半区：左[医学科研方法 -> 医学论文写作] | 中[信息检索 -> CNS精读] | 右[生物信息学]
      const yBot = oy + cb.topH + cb.stepY
      const botPairW = cb.midColW + itemGapX + cb.midW + itemGapX + cb.rightBotW
      const bx0 = ox + (cb.w - botPairW) / 2
      const cx34 = bx0 + cb.midColW / 2
      let by34 = yBot + (cb.botH - (mMap.get(cb.c34).boxH + nodeGapY + mMap.get(cb.c35).boxH)) / 2
      put(cb.c34, cx34, by34)
      put(cb.c35, cx34, by34 + mMap.get(cb.c34).boxH + nodeGapY)

      const cx33 = bx0 + cb.midColW + itemGapX + cb.midW / 2
      let by33 = yBot + (cb.botH - (mMap.get(cb.c33).boxH + nodeGapY + mMap.get(cb.c36).boxH)) / 2
      put(cb.c33, cx33, by33)
      put(cb.c36, cx33, by33 + mMap.get(cb.c33).boxH + nodeGapY)

      const cx32 = bx0 + cb.midColW + itemGapX + cb.midW + itemGapX + cb.rightBotW / 2
      put(cb.c32, cx32, yBot + (cb.botH - mMap.get(cb.c32).boxH) / 2)
    }
  }

  const baseX = cardPadX + (contentW - layoutBlock.w) / 2
  if (layoutBlock.kind === "packed") {
    for (const p of layoutBlock.placements) placeSubBlock(p.cb, baseX + p.x, bodyStartY + p.y)
  } else {
    placeSubBlock(layoutBlock, baseX, bodyStartY)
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
    bodyStartY,
    contentW,
    layoutBlockW: layoutBlock.w,
    layoutBlockH: layoutBlock.h,
    nodes: nodePos,
  }
}

function pointInRect(px, py, r, pad = 0) {
  return px >= r.x - pad && px <= r.x + r.w + pad && py >= r.y - pad && py <= r.y + r.h + pad
}

function cubicPoint(p0, p1, p2, p3, t) {
  const u = 1 - t
  return [
    u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0],
    u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1],
  ]
}

function weightedHits(pts, nodeObs, titleObs, ignoreIds, bounds) {
  let score = 0
  for (const [x, y] of pts) {
    if (bounds && (x < bounds.minX || x > bounds.maxX || y < bounds.minY || y > bounds.maxY)) {
      score += 600
    }
    for (const o of titleObs) {
      if (pointInRect(x, y, o, 7)) score += 2200
    }
    for (const o of nodeObs) {
      if (ignoreIds && (o.id === ignoreIds[0] || o.id === ignoreIds[1])) continue
      if (pointInRect(x, y, o, 4)) score += 150
    }
  }
  return score
}

function segmentHitsTitle(x, y, titleObs, pad = 8) {
  for (const o of titleObs) {
    if (x >= o.x - pad && x <= o.x + o.w + pad && y >= o.y - pad && y <= o.y + o.h + pad) return true
  }
  return false
}

function roundedPolyline(pts, r = 12) {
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
  d += ` L${last[0].toFixed(1)},${last[1].toFixed(1)}`
  return d
}

function samplePolyline(pts, n = 22) {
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

/* ----------------------------------------------------------------------------
 * 2B. 纯阶段内学习路径图：单阶段占整行（等宽、自然不同高度）与无遮挡连线路由
 * ------------------------------------------------------------------------- */

function getStageTopology(ids, preds, succs) {
  const idSet = new Set(ids)
  const edges = []
  for (const u of ids) {
    for (const v of succs.get(u) || []) {
      if (v !== u && idSet.has(v)) edges.push({ from: u, to: v })
    }
  }
  const roots = ids.filter((id) => preds.get(id).length === 0)
  const indeg = (id) => preds.get(id).length
  const outdeg = (id) => succs.get(id).length
  return { idSet, edges, roots, indeg, outdeg }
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
    const isSingle = comp.length === 1
    comps.push({ ids: comp, edges, roots, isLinearChain, isSingle })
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
    const nxts = (succs.get(cur) || []).filter((v) => compIds.includes(v))
    cur = nxts[0] || null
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
  const { padX, padY, arrowX, sepX, corridorX, nodeGapY, corridorY, groupGap, bandGap, cardPadX, cardPadT, cardPadB, headerGapB } = metrics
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
  // 统一在局部坐标 [0, bodyW] × [0, bodyH] 中排版，最后一次性居中到整行卡片内边距中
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
      // 排列子课顺序：让共享子课位于最右端，且其紧邻前置课保留在旁（如 内科学 与 外科学 相邻），避免连线交叉或遮挡文本框
      const scIdx = children.indexOf(sharedChild)
      const rem = children.filter((c) => c !== sharedChild)
      let orderedCh
      if (scIdx > 0 && children[scIdx - 1] !== bigHub) {
        const neighbor = children[scIdx - 1]
        const rest = rem.filter((c) => c !== neighbor)
        orderedCh = [...rest, neighbor, sharedChild]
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
        const fanCorridorY = Math.round(bodyFontSize * 3.55) // 充裕扇形通道高度（1440px 下约 60px），每条横向连线间距 ≥12px，零交叉零遮挡
        const topH = Math.max(nodePos.get(bigHub).h, nodePos.get(secondParent).h)
        const y1 = 0
        const y2 = topH + fanCorridorY
        const chH = placeRowBox(orderedCh, nodePos, 0, y2, chGapX)

        const hubNd = nodePos.get(bigHub)
        const secNd = nodePos.get(secondParent)
        const scNd = nodePos.get(sharedChild)

        // 中枢水平位置：居中于非共享子课上方（使左右扇形自然对称舒展）
        const nonShared = orderedCh.slice(0, -1)
        const nonSharedMinX = nodePos.get(nonShared[0]).x
        const nonSharedMaxX = nodePos.get(nonShared[nonShared.length - 1]).x + nodePos.get(nonShared[nonShared.length - 1]).w
        const targetHubCx = (nonSharedMinX + nonSharedMaxX) / 2
        const maxHubRight = Math.max(nonSharedMinX + hubNd.w / 2, chBox.w - secNd.w - 22 - hubNd.w / 2)
        const hubCx = Math.min(maxHubRight, Math.max(hubNd.w / 2, targetHubCx))
        hubNd.x = hubCx - hubNd.w / 2
        hubNd.y = y1

        // 外部前置课（外科学总论）放在共享子课（外科学）正上方，严格不超出右侧边界且底边高于中枢底边
        const desiredSecX = scNd.x + scNd.w - secNd.w + 12
        secNd.x = Math.min(chBox.w - secNd.w, Math.max(hubNd.x + hubNd.w + 24, desiredSecX))
        secNd.y = y1 + (topH - secNd.h) / 2

        // 为中枢的全部出边预计算严格无交叉、无遮挡的分层折线路径
        const hubBotY = hubNd.y + hubNd.h
        const padPort = Math.min(14, hubNd.w * 0.16)
        const nOut = orderedCh.length
        const targets = orderedCh.map((id, i) => {
          const nd = nodePos.get(id)
          const isShared = id === sharedChild
          const tx = isShared ? nd.x + nd.w * 0.24 : nd.x + nd.w * 0.5
          const ty = nd.y - 2.2
          const sx = nOut === 1 ? hubNd.x + hubNd.w / 2 : hubNd.x + padPort + ((hubNd.w - padPort * 2) * i) / (nOut - 1)
          return { id, sx, tx, ty, dx: tx - sx, isShared }
        })

        const yTopLane = hubBotY + 9
        const leftward = targets.filter((t) => t.dx < -8).sort((a, b) => a.dx - b.dx) // 最靠左优先占高层通道
        const rightward = targets.filter((t) => t.dx > 8).sort((a, b) => b.dx - a.dx) // 最靠右优先占高层通道
        const centered = targets.filter((t) => Math.abs(t.dx) <= 8)
        const maxLanes = Math.max(1, leftward.length, rightward.length)
        const laneSpan = Math.max(16, fanCorridorY - 24)
        const laneStep = Math.min(12.5, laneSpan / maxLanes)

        const assignLane = (list) => {
          list.forEach((t, k) => {
            const ly = yTopLane + k * laneStep
            edgeRouteHints.set(`${bigHub}->${t.id}`, {
              kind: "poly",
              pts: [
                [t.sx, hubBotY],
                [t.sx, ly],
                [t.tx, ly],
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

        // 外部前置课（外科学总论）-> 共享子课（外科学）：垂直直连到共享子课顶部偏右，与中枢->共享子课入口清晰分离
        const secOutX = Math.min(secNd.x + secNd.w - 10, Math.max(scNd.x + scNd.w * 0.56, scNd.x + scNd.w * 0.72))
        const secInX = secOutX
        edgeRouteHints.set(`${secondParent}->${sharedChild}`, {
          kind: "directV",
          p0: [secOutX, secNd.y + secNd.h],
          p3: [secInX, scNd.y - 2.2],
        })

        bodyW = chBox.w
        bodyH = y2 + chH
      } else {
        // 极窄栏兜底：左中枢 + 右侧纵列子课（同样零交叉、零遮挡）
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
      const rGapX = Math.round(bodyFontSize * 5.0) // 双父之间宽裕间距，使人字形汇聚折线完全处于空白区
      const rBox = measureRowBox([r1, r2], nodePos, rGapX)
      bodyW = Math.max(rBox.w, nodePos.get(child).w)
      const rH = placeRowCenteredIn([r1, r2], bodyW, 0, rGapX)
      const childGapY = Math.round(bodyFontSize * 2.7)
      const chNd = nodePos.get(child)
      chNd.x = (bodyW - chNd.w) / 2
      chNd.y = rH + childGapY
      bodyH = chNd.y + chNd.h

      // 对称汇聚连线：左父入子课顶偏左，右父入子课顶偏右，零遮挡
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

  // 模式 3：单根分两路（一路直连叶子，一路两课链）（如阶段四：医学微生物学 -> 人体寄生虫学 & 医学免疫学 -> 临床免疫学）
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
        const x0 = 0
        const y0 = 0

        const rNd = nodePos.get(r)
        rNd.x = x0
        rNd.y = y0 + (rightH - rNd.h) / 2

        const rx = x0 + rNd.w + corridorX
        const yLeaf = y0
        const yChain = yLeaf + nodePos.get(leafId).h + nodeGapY
        const leafNd = nodePos.get(leafId)
        leafNd.x = rx
        leafNd.y = yLeaf
        placeRowBox([midId, tailId], nodePos, rx, yChain, arrowX)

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

  // 模式 4：2 连通分量（一条两课链 + 一个一分为二树）（如阶段五：病理学->病理生理学 与 药理学->{临床药理学, 药物发现}）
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
      const x0 = 0

      placeRowBox(cOrder, nodePos, x0, (maxH - cBox.h) / 2, arrowX)

      const rx0 = x0 + cBox.w + groupGap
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
      // 单行并排：紧凑清爽（如阶段一）
      const totalW = boxA.w + wideGroupGap + boxB.w
      const maxH = Math.max(boxA.h, boxB.h)
      placeRowBox(chA, nodePos, 0, (maxH - boxA.h) / 2, arrowX)
      placeRowBox(chB, nodePos, boxA.w + wideGroupGap, (maxH - boxB.h) / 2, arrowX)
      bodyW = totalW
      bodyH = maxH
    } else {
      // 两行居中排布（如阶段三，避免挤压与换行）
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

    // 子模式 6A：两课链 + 独立课（如阶段八：两条两课链一行，两门独立课次行居中）
    if (longChains.length === 0 && otherComps.length === 0 && shortChains.length === 2 && singles.length === 2) {
      handled = true
      const ch0 = buildChainOrder(shortChains[0].ids, preds, succs)
      const ch1 = buildChainOrder(shortChains[1].ids, preds, succs)
      const b0 = measureRowBox(ch0, nodePos, arrowX)
      const b1 = measureRowBox(ch1, nodePos, arrowX)
      const pairGap = Math.round(bodyFontSize * 3.2)
      const row1W = b0.w + pairGap + b1.w
      const row1H = Math.max(b0.h, b1.h)
      placeRowBox(ch0, nodePos, 0, (row1H - b0.h) / 2, arrowX)
      placeRowBox(ch1, nodePos, b0.w + pairGap, (row1H - b1.h) / 2, arrowX)
      bodyW = row1W

      const singleIds = singles.map((c) => c.ids[0])
      const singleGap = Math.round(bodyFontSize * 2.6)
      const row2H = placeRowCenteredIn(singleIds, bodyW, row1H + bandGap, singleGap)
      bodyH = row1H + bandGap + row2H
    }
    // 子模式 6B：两条两课链 + 3 门以上独立课（如阶段九：独立课规整一行，两条递进链各占清晰一行）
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
    // 子模式 6C：长链 + 四节点分叉树 + 短链 + 独立课（如阶段七，严格分组、零交叉、零遮挡）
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

        // 第 2 带左区：统计分叉树（生物统计学 垂直对齐于 医学科研方法 正上方，消除折角）
        const subArrowX = Math.round(bodyFontSize * 2.0)
        const subGapY = Math.round(bodyFontSize * 1.85)
        const topRowH = Math.max(nodePos.get(tr).h, nodePos.get(tLeaf).h)
        const botRowH = Math.max(nodePos.get(tMid).h, nodePos.get(tTail).h)
        const leftH = topRowH + subGapY + botRowH
        const trNd = nodePos.get(tr)
        const tLeafNd = nodePos.get(tLeaf)
        const tMidNd = nodePos.get(tMid)
        const tTailNd = nodePos.get(tTail)
        // 让 tr 与 tMid 中心严格垂直对齐
        const leftW = Math.max(trNd.w, tMidNd.w) + subArrowX + Math.max(tLeafNd.w, tTailNd.w)

        // 第 2 带右区：短链 + 独立课（上：信息资源检索 -> CNS文献精读；下：生物信息学居中）
        const scOrder = buildChainOrder(shortChains[0].ids, preds, succs)
        const scBox = measureRowBox(scOrder, nodePos, arrowX)
        const sId = singles[0].ids[0]
        const sNd = nodePos.get(sId)
        const rightW = Math.max(scBox.w, sNd.w)
        const rightH = scBox.h + subGapY + sNd.h

        const colGroupGap = Math.round(bodyFontSize * 2.4)
        const row2H = Math.max(leftH, rightH)
        const totalRow2W = leftW + colGroupGap + rightW
        bodyW = Math.max(bLong.w, totalRow2W)

        // 第 1 带居中
        const h1 = placeRowCenteredIn(longOrder, bodyW, 0, arrowX)

        // 第 2 带整体居中
        const row2Y = h1 + Math.round(bodyFontSize * 1.65)
        const rx0 = (bodyW - totalRow2W) / 2

        // 放置左区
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

        // 纵连 tr -> tMid：因中心严格对齐，直接垂直短连，无任何曲折遮挡
        edgeRouteHints.set(`${tr}->${tMid}`, {
          kind: "directV",
          p0: [trNd.x + trNd.w / 2, trNd.y + trNd.h],
          p3: [tMidNd.x + tMidNd.w / 2, tMidNd.y - 2.2],
        })

        // 放置右区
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
    // 先收集所有行信息计算总宽 bodyW，再统一居中放置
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

  // 校验并确保所有节点在局部坐标内完整非负，且绝不溢出卡片边框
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
  if (!Number.isFinite(minNx)) {
    minNx = 0
    maxNx = 0
    minNy = 0
    maxNy = 28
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
  if (minNy > 0) {
    for (const nd of nodePos.values()) nd.y -= minNy
    for (const h of edgeRouteHints.values()) {
      if (h.pts) h.pts = h.pts.map(([px, py]) => [px, py - minNy])
      if (h.p0) h.p0 = [h.p0[0], h.p0[1] - minNy]
      if (h.p3) h.p3 = [h.p3[0], h.p3[1] - minNy]
    }
    maxNy -= minNy
  } else if (minNy < 0) {
    const shiftY = -minNy
    for (const nd of nodePos.values()) nd.y += shiftY
    for (const h of edgeRouteHints.values()) {
      if (h.pts) h.pts = h.pts.map(([px, py]) => [px, py + shiftY])
      if (h.p0) h.p0 = [h.p0[0], h.p0[1] + shiftY]
      if (h.p3) h.p3 = [h.p3[0], h.p3[1] + shiftY]
    }
    maxNy += shiftY
  }
  bodyW = Math.max(bodyW, maxNx)
  bodyH = Math.max(bodyH, maxNy)

  const bodyStartY = cardPadT + headerH + headerGapB + 6
  const contentW = Math.max(headerW, bodyW, 200)
  const cardW = Math.ceil(Math.max(targetCardW, contentW + cardPadX * 2))
  const cardH = Math.ceil(bodyStartY + bodyH + cardPadB)

  // 一次性将局部坐标 [0, bodyW] 居中映射到整行卡片内边距 [cardPadX, cardW - cardPadX]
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
    bodyStartY,
    edgeRouteHints,
    nodes: nodePos,
  }
}

function layoutFullRowStages(graph, availableW, bodyFontSize) {
  const padX = Math.max(8, Math.round(bodyFontSize * 0.6))
  const padY = Math.max(4, Math.round(bodyFontSize * 0.3))
  const metrics = {
    padX,
    padY,
    arrowX: Math.round(bodyFontSize * 2.1),
    sepX: Math.round(bodyFontSize * 1.45),
    corridorX: Math.round(bodyFontSize * 2.4),
    nodeGapY: Math.round(bodyFontSize * 1.9),
    corridorY: Math.round(bodyFontSize * 2.5),
    groupGap: Math.round(bodyFontSize * 2.6),
    bandGap: Math.round(bodyFontSize * 1.5),
    cardPadX: Math.round(bodyFontSize * 0.95),
    cardPadT: Math.round(bodyFontSize * 0.68),
    cardPadB: Math.round(bodyFontSize * 0.85),
    headerGapB: Math.round(bodyFontSize * 0.65),
  }

  const outerPad = 2
  const rowGap = Math.round(bodyFontSize * 0.85)
  const cardGapY = Math.round(bodyFontSize * 0.85)
  // 保证单阶段整行宽度贴合正文栏实际可用宽度（桌面端 1280/1440/1920 下均为 1:1 正文字号）
  const targetCardW = Math.max(560, availableW - outerPad * 2)

  const laidStages = graph.stages.map((s) => layoutStageFullRow(s, graph, bodyFontSize, targetCardW, metrics))
  const maxCardW = Math.max(targetCardW, ...laidStages.map((s) => s.cardW))

  let curY = outerPad
  for (const st of laidStages) {
    // 若任一阶段因极窄屏略微加宽，统一所有阶段卡片为相同整行宽度并重新居中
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
    // 同步节点与路由坐标到卡片全局 Y
    const dy = curY
    for (const nd of st.nodes.values()) nd.y += dy
    for (const h of st.edgeRouteHints.values()) {
      if (h.pts) h.pts = h.pts.map(([px, py]) => [px, py + dy])
      if (h.p0) h.p0 = [h.p0[0], h.p0[1] + dy]
      if (h.p3) h.p3 = [h.p3[0], h.p3[1] + dy]
    }
    curY += st.cardH + cardGapY
  }

  const totalW = Math.ceil(maxCardW + outerPad * 2)
  const totalH = Math.ceil(curY - cardGapY + outerPad)
  return { stages: laidStages, totalW, totalH, isPureIntra: true, isFullRow: true }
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
    const sameStage = a.stageId === b.stageId
    const hint = hints.get(`${e.from}->${e.to}`)
    let d
    let samplePts

    if (hint) {
      if (hint.kind === "poly") {
        d = roundedPolyline(hint.pts, 9)
        samplePts = samplePolyline(hint.pts, 24)
      } else if (hint.kind === "directV" || hint.kind === "directH") {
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
        // 水平直连箭头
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
        // 垂直直连箭头
        const y0 = a.y + a.h
        const y3 = b.y - arrowInset
        d = `M${acx.toFixed(1)},${y0.toFixed(1)} L${bcx.toFixed(1)},${y3.toFixed(1)}`
        samplePts = [
          [acx, y0],
          [(acx + bcx) / 2, (y0 + y3) / 2],
          [bcx, y3],
        ]
      } else if (b.y >= a.y + a.h + 10) {
        // 纵-横-纵圆角折线（完全在空白纵廊内，绝不经过其他文本框）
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
        // 横-纵-横圆角折线（完全在空白横廊内，绝不经过其他文本框）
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
        // 兜底圆角折线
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
      sameStage,
      p0: samplePts[0],
      p3: samplePts[samplePts.length - 1],
      d,
      samplePts,
      midX: midPt[0],
      midY: midPt[1],
      fromStage: a.stage.index,
      toStage: b.stage.index,
    })
  }
  return routed
}

// 纯阶段内实线学习路径图：单阶段占整行（统一整行宽度、按内容自然适配高度）
function layoutPureIntraGrid(graph, availableW, bodyFontSize) {
  return layoutFullRowStages(graph, availableW, bodyFontSize)
}

function buildRowConfigs(stages) {
  if (stages.length === 9) {
    return [
      { ids: stages.slice(0, 3).map((s) => s.id), dirs: ["L2R", "L2R", "L2R"] },
      { ids: [stages[5].id, stages[4].id, stages[3].id], dirs: ["R2L", "R2L", "R2L"] },
      { ids: [stages[6].id, stages[7].id], dirs: ["L2R", "L2R"] },
      { ids: [stages[8].id], dirs: ["NONE"] },
    ]
  }
  const configs = []
  let idx = 0
  let ri = 0
  while (idx < stages.length) {
    const rem = stages.length - idx
    const take = rem >= 3 ? 3 : rem
    const slice = stages.slice(idx, idx + take)
    if (ri % 2 === 1) {
      configs.push({ ids: slice.map((s) => s.id).reverse(), dirs: slice.map(() => (take > 1 ? "R2L" : "NONE")) })
    } else {
      configs.push({ ids: slice.map((s) => s.id), dirs: slice.map(() => (take > 1 ? "L2R" : "NONE")) })
    }
    idx += take
    ri++
  }
  return configs
}

function routeEdges(graph, layout) {
  const allNodes = new Map()
  const nodeObs = []
  const titleObs = []
  for (const st of layout.stages) {
    titleObs.push({ id: "TITLE_" + st.id, x: st.x, y: st.y, w: st.cardW, h: st.cardH, stageId: st.id })
    for (const nd of st.nodes.values()) {
      allNodes.set(nd.id, { ...nd, stageId: st.id, stage: st })
      nodeObs.push({ id: nd.id, x: nd.x, y: nd.y, w: nd.w, h: nd.h, stageId: st.id })
    }
  }

  const bounds = { minX: 10, maxX: layout.totalW - 10, minY: 10, maxY: layout.totalH - 10 }
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v))

  const portPoint = (nd, side, frac) => {
    const padX = Math.min(18, nd.w * 0.25)
    const padY = Math.min(10, nd.h * 0.25)
    if (side === "top") return [nd.x + padX + (nd.w - padX * 2) * frac, nd.y]
    if (side === "bottom") return [nd.x + padX + (nd.w - padX * 2) * frac, nd.y + nd.h]
    if (side === "left") return [nd.x, nd.y + padY + (nd.h - padY * 2) * frac]
    return [nd.x + nd.w, nd.y + padY + (nd.h - padY * 2) * frac]
  }
  const dirVec = (side, dist) => {
    if (side === "top") return [0, -dist]
    if (side === "bottom") return [0, dist]
    if (side === "left") return [-dist, 0]
    return [dist, 0]
  }

  const outGroups = new Map()
  const inGroups = new Map()
  const edgePlans = []

  let leftCorridorSeq = 0
  let rightCorridorSeq = 0
  const leftLaneMap = new Map()
  const rightLaneMap = new Map()
  const rowLaneMap = new Map()
  const sameRowLaneCount = new Map()

  for (const e of graph.edges) {
    const a = allNodes.get(e.from)
    const b = allNodes.get(e.to)
    const sameStage = a.stageId === b.stageId
    const s1 = a.stage
    const s2 = b.stage
    const acx = a.x + a.w / 2
    const acy = a.y + a.h / 2
    const bcx = b.x + b.w / 2
    const bcy = b.y + b.h / 2
    const dx = bcx - acx
    const cdy = bcy - acy
    const sameRow =
      !sameStage &&
      layout.rowsMidY &&
      Math.abs(s1.y + s1.cardH / 2 - (s2.y + s2.cardH / 2)) < Math.max(s1.cardH, s2.cardH) * 0.65

    let mode = "direct"
    let exitSide
    let enterSide

    if (sameStage) {
      const cands =
        Math.abs(cdy) >= Math.abs(dx) * 0.75
          ? [
              [cdy >= 0 ? "bottom" : "top", cdy >= 0 ? "top" : "bottom"],
              [dx >= 0 ? "right" : "left", cdy >= 0 ? "top" : "bottom"],
              [dx >= 0 ? "left" : "right", cdy >= 0 ? "top" : "bottom"],
              [dx >= 0 ? "right" : "left", cdy >= 0 ? "left" : "right"],
              [dx >= 0 ? "left" : "right", cdy >= 0 ? "right" : "left"],
            ]
          : [
              [dx >= 0 ? "right" : "left", dx >= 0 ? "left" : "right"],
              [cdy >= 0 ? "bottom" : "top", cdy >= 0 ? "top" : "bottom"],
              [dx >= 0 ? "right" : "left", cdy >= 0 ? "top" : "bottom"],
              [dx >= 0 ? "left" : "right", cdy >= 0 ? "top" : "bottom"],
            ]
      let best = null
      for (let ci = 0; ci < cands.length; ci++) {
        const [es, ns] = cands[ci]
        const p0 = portPoint(a, es, 0.5)
        const p3 = portPoint(b, ns, 0.5)
        const dist = Math.hypot(p3[0] - p0[0], p3[1] - p0[1])
        const k = Math.max(12, Math.min(30, dist * 0.34))
        const p1 = [p0[0] + dirVec(es, k)[0], p0[1] + dirVec(es, k)[1]]
        const p2 = [p3[0] + dirVec(ns, k)[0], p3[1] + dirVec(ns, k)[1]]
        const pts = Array.from({ length: 15 }, (_, i) => cubicPoint(p0, p1, p2, p3, (i + 1) / 16))
        const w = weightedHits(pts, nodeObs, [], [a.id, b.id], null)
        // 避免从贴近卡片左右边缘的侧边入框（优先走顶部/底部入框，远离卡片边框）
        const nearLeftEdge = ns === "left" && b.x - s1.x < 32
        const nearRightEdge = ns === "right" && s1.x + s1.cardW - (b.x + b.w) < 32
        const edgePenalty = nearLeftEdge || nearRightEdge ? 80 : 0
        const sc = w + ci * 4 + edgePenalty
        if (!best || sc < best.sc) best = { es, ns, sc }
      }
      exitSide = best.es
      enterSide = best.ns
    } else if (sameRow) {
      const rightward = dx >= 0
      const cands = [
        [rightward ? "right" : "left", rightward ? "left" : "right"],
        ["bottom", "bottom"],
        ["top", "top"],
        [rightward ? "right" : "left", "bottom"],
        [rightward ? "right" : "left", "top"],
        ["bottom", rightward ? "left" : "right"],
        ["top", rightward ? "left" : "right"],
      ]
      let best = null
      const preferDownLane = (acy + bcy) / 2 >= layout.rowsMidY[s1.rowIdx]
      for (let ci = 0; ci < cands.length; ci++) {
        const [es, ns] = cands[ci]
        const p0 = portPoint(a, es, 0.5)
        const p3 = portPoint(b, ns, 0.5)
        const dist = Math.hypot(p3[0] - p0[0], p3[1] - p0[1])
        const k = Math.max(18, Math.min(46, dist * 0.34))
        const p1 = [clamp(p0[0] + dirVec(es, k)[0], 12, layout.totalW - 12), clamp(p0[1] + dirVec(es, k)[1], 10, layout.totalH - 10)]
        const p2 = [clamp(p3[0] + dirVec(ns, k)[0], 12, layout.totalW - 12), clamp(p3[1] + dirVec(ns, k)[1], 10, layout.totalH - 10)]
        const pts = Array.from({ length: 19 }, (_, i) => cubicPoint(p0, p1, p2, p3, (i + 1) / 20))
        const w = weightedHits(pts, nodeObs, titleObs, [a.id, b.id], bounds)
        let bias = ci * 6
        if (es === "top" && s1.rowIdx === 0) bias += 500
        if (es === "bottom" && preferDownLane) bias -= 4
        if (es === "top" && !preferDownLane && s1.rowIdx > 0) bias -= 4
        const sc = w + bias
        if (!best || sc < best.sc) best = { es, ns, sc, w }
      }
      exitSide = best.es
      enterSide = best.ns
      if (best.w >= 150) {
        const laneY =
          s1.rowIdx === 0 || preferDownLane
            ? Math.max(s1.y + s1.cardH, s2.y + s2.cardH) + 16
            : Math.min(s1.y, s2.y) - 16
        const es = laneY > acy ? "bottom" : "top"
        const ns = laneY > bcy ? "bottom" : "top"
        const p3t = portPoint(b, ns, 0.5)
        const hitsT = Array.from({ length: 16 }, (_, i) => [p3t[0], laneY + (p3t[1] - laneY) * (i / 15)]).some(([x, y]) =>
          segmentHitsTitle(x, y, titleObs, 8)
        )
        const hitsSourceT =
          es === "top" &&
          Array.from({ length: 16 }, (_, i) => [portPoint(a, "top", 0.5)[0], portPoint(a, "top", 0.5)[1] + (laneY - portPoint(a, "top", 0.5)[1]) * (i / 15)]).some(
            ([x, y]) => segmentHitsTitle(x, y, titleObs, 8)
          )
        exitSide = hitsSourceT ? (dx < 0 ? "left" : "right") : es
        enterSide = hitsT ? (p3t[0] < s2.x + s2.cardW / 2 ? "left" : "right") : ns
        mode = "sameRowLane"
      }
    } else {
      const r1 = s1.rowIdx
      const r2 = s2.rowIdx
      if (Math.abs(r2 - r1) >= 2) {
        const avgX = (acx + bcx) / 2
        const isLeft = avgX < layout.totalW * 0.44
        mode = isLeft ? "leftCorridor" : "rightCorridor"
        exitSide = isLeft ? "left" : "right"
        enterSide = isLeft ? "left" : "right"
      } else {
        const downward = cdy >= 0
        const cands = [
          [downward ? "bottom" : "top", downward ? "top" : "bottom"],
          [downward ? "bottom" : "top", "left"],
          [downward ? "bottom" : "top", "right"],
          ["right", downward ? "top" : "bottom"],
          ["left", downward ? "top" : "bottom"],
          ["right", "left"],
          ["left", "right"],
        ]
        let best = null
        for (let ci = 0; ci < cands.length; ci++) {
          const [es, ns] = cands[ci]
          const p0 = portPoint(a, es, 0.5)
          const p3 = portPoint(b, ns, 0.5)
          const dist = Math.hypot(p3[0] - p0[0], p3[1] - p0[1])
          const k = Math.max(18, Math.min(54, dist * 0.34))
          const p1 = [clamp(p0[0] + dirVec(es, k)[0], 12, layout.totalW - 12), clamp(p0[1] + dirVec(es, k)[1], 10, layout.totalH - 10)]
          const p2 = [clamp(p3[0] + dirVec(ns, k)[0], 12, layout.totalW - 12), clamp(p3[1] + dirVec(ns, k)[1], 10, layout.totalH - 10)]
          const pts = Array.from({ length: 21 }, (_, i) => cubicPoint(p0, p1, p2, p3, (i + 1) / 22))
          const w = weightedHits(pts, nodeObs, titleObs, [a.id, b.id], bounds)
          const sc = w + ci * 5
          if (!best || sc < best.sc) best = { es, ns, sc, w }
        }
        exitSide = best.es
        enterSide = best.ns
        if (best.w >= 150) {
          mode = "rowCorridor"
          exitSide = downward ? "bottom" : "top"
          const upper = downward ? s1 : s2
          const lower = downward ? s2 : s1
          const midY = (upper.y + upper.cardH + lower.y) / 2
          const p3v = portPoint(b, downward ? "top" : "bottom", 0.5)
          const hitsT = Array.from({ length: 20 }, (_, i) => [p3v[0], midY + (p3v[1] - midY) * (i / 19)]).some(([x, y]) =>
            segmentHitsTitle(x, y, titleObs, 8)
          )
          const hitsTitleBox = titleObs.some(
            (o) => o.stageId === s2.id && p3v[0] >= o.x - 8 && p3v[0] <= o.x + o.w + 8 && p3v[1] >= o.y - 4
          )
          enterSide = hitsT || hitsTitleBox ? (p3v[0] <= s2.x + s2.cardW / 2 ? "left" : "right") : downward ? "top" : "bottom"
        }
      }
    }

    edgePlans.push({ e, a, b, sameStage, sameRow, mode, exitSide, enterSide, dx, cdy })
    const ok = a.id + "_" + exitSide
    const ik = b.id + "_" + enterSide
    if (!outGroups.has(ok)) outGroups.set(ok, [])
    outGroups.get(ok).push({ e, other: b })
    if (!inGroups.has(ik)) inGroups.set(ik, [])
    inGroups.get(ik).push({ e, other: a })
  }

  const spreadFrac = (i, n) => {
    if (n <= 1) return 0.5
    return 0.22 + (i / (n - 1)) * 0.56
  }
  const outFrac = new Map()
  const inFrac = new Map()
  for (const [k, list] of outGroups) {
    const vert = k.endsWith("_top") || k.endsWith("_bottom")
    list.sort((p, q) =>
      vert ? p.other.x + p.other.w / 2 - (q.other.x + q.other.w / 2) : p.other.y + p.other.h / 2 - (q.other.y + q.other.h / 2)
    )
    list.forEach((item, i) => outFrac.set(item.e.id, spreadFrac(i, list.length)))
  }
  for (const [k, list] of inGroups) {
    const vert = k.endsWith("_top") || k.endsWith("_bottom")
    list.sort((p, q) =>
      vert ? p.other.x + p.other.w / 2 - (q.other.x + q.other.w / 2) : p.other.y + p.other.h / 2 - (q.other.y + q.other.h / 2)
    )
    list.forEach((item, i) => inFrac.set(item.e.id, spreadFrac(i, list.length)))
  }

  const routed = []
  for (const pl of edgePlans) {
    const { e, a, b, sameStage, mode, cdy } = pl
    let { exitSide, enterSide } = pl
    const s1 = a.stage
    const s2 = b.stage
    let p0 = portPoint(a, exitSide, outFrac.get(e.id) ?? 0.5)
    let p3 = portPoint(b, enterSide, inFrac.get(e.id) ?? 0.5)
    let d
    let samplePts

    if (mode === "leftCorridor") {
      const key = e.from + "_" + e.to
      if (!leftLaneMap.has(key)) leftLaneMap.set(key, 18 + leftCorridorSeq++ * 14)
      const laneX = leftLaneMap.get(key)
      const pts = [p0, [laneX, p0[1]], [laneX, p3[1]], p3]
      d = roundedPolyline(pts, 14)
      samplePts = samplePolyline(pts, 22)
    } else if (mode === "rightCorridor") {
      const key = e.from + "_" + e.to
      if (!rightLaneMap.has(key)) rightLaneMap.set(key, layout.totalW - 18 - rightCorridorSeq++ * 14)
      const laneX = rightLaneMap.get(key)
      const pts = [p0, [laneX, p0[1]], [laneX, p3[1]], p3]
      d = roundedPolyline(pts, 14)
      samplePts = samplePolyline(pts, 22)
    } else if (mode === "sameRowLane") {
      const sKey = String(s1.rowIdx)
      const seq = sameRowLaneCount.get(sKey) || 0
      sameRowLaneCount.set(sKey, seq + 1)
      const preferDownLane = (p0[1] + p3[1]) / 2 >= layout.rowsMidY[s1.rowIdx]
      const baseY =
        s1.rowIdx === 0 || preferDownLane
          ? Math.max(s1.y + s1.cardH, s2.y + s2.cardH) + 15 + (seq % 3) * 10
          : Math.min(s1.y, s2.y) - 15 - (seq % 3) * 10
      const sideOutX = exitSide === "left" ? s1.x - 8 : exitSide === "right" ? s1.x + s1.cardW + 8 : p0[0]
      const sideInX = enterSide === "left" ? s2.x - 10 : enterSide === "right" ? s2.x + s2.cardW + 10 : p3[0]
      const pts =
        exitSide === "left" || exitSide === "right" || enterSide === "left" || enterSide === "right"
          ? [p0, [sideOutX, p0[1]], [sideOutX, baseY], [sideInX, baseY], [sideInX, p3[1]], p3]
          : [p0, [p0[0], baseY], [p3[0], baseY], p3]
      d = roundedPolyline(pts, 10)
      samplePts = samplePolyline(pts, 24)
    } else if (mode === "rowCorridor") {
      const upper = cdy >= 0 ? s1 : s2
      const lower = cdy >= 0 ? s2 : s1
      const rKey = upper.rowIdx + "_" + lower.rowIdx
      if (!rowLaneMap.has(rKey)) rowLaneMap.set(rKey, 0)
      const idx = rowLaneMap.get(rKey)
      rowLaneMap.set(rKey, idx + 1)
      const laneY = clamp((upper.y + upper.cardH + lower.y) / 2 + ((idx % 5) - 2) * 12, upper.y + upper.cardH + 10, lower.y - 10)
      let pts
      if (enterSide === "left" || enterSide === "right") {
        const sideX = enterSide === "left" ? s2.x - 10 - (idx % 2) * 7 : s2.x + s2.cardW + 10 + (idx % 2) * 7
        pts = [p0, [p0[0], laneY], [sideX, laneY], [sideX, p3[1]], p3]
      } else {
        pts = [p0, [p0[0], laneY], [p3[0], laneY], p3]
      }
      d = roundedPolyline(pts, 12)
      samplePts = samplePolyline(pts, 22)
    } else {
      // 阶段内连线：若目标节点贴近卡片左右边缘，强制改用顶/底入框，避免箭头紧贴卡片外边框
      if (sameStage && (enterSide === "left" || enterSide === "right")) {
        const nearLeft = enterSide === "left" && b.x - s1.x < 32
        const nearRight = enterSide === "right" && s1.x + s1.cardW - (b.x + b.w) < 32
        if (nearLeft || nearRight) {
          enterSide = cdy >= 0 ? "top" : "bottom"
          p3 = portPoint(b, enterSide, 0.5)
        }
      }
      const dist = Math.hypot(p3[0] - p0[0], p3[1] - p0[1])
      const k = Math.max(12, Math.min(sameStage ? 32 : 44, dist * 0.34))
      const [dx1, dy1] = dirVec(exitSide, k)
      const [dx2, dy2] = dirVec(enterSide, k)
      const scMinX = sameStage ? s1.x + 16 : 8
      const scMaxX = sameStage ? s1.x + s1.cardW - 16 : layout.totalW - 8
      const scMinY = sameStage ? s1.y + s1.headerH + 10 : 8
      const scMaxY = sameStage ? s1.y + s1.cardH - 8 : layout.totalH - 8
      let p1 = [clamp(p0[0] + dx1, scMinX, scMaxX), clamp(p0[1] + dy1, scMinY, scMaxY)]
      let p2 = [clamp(p3[0] + dx2, scMinX, scMaxX), clamp(p3[1] + dy2, scMinY, scMaxY)]
      let pts = Array.from({ length: 21 }, (_, i) => cubicPoint(p0, p1, p2, p3, (i + 1) / 22))
      let bestSc = weightedHits(pts, nodeObs, sameStage ? [] : titleObs, [a.id, b.id], sameStage ? null : bounds)

      if (bestSc >= 100) {
        const nx = -(p3[1] - p0[1]) / Math.max(1, dist)
        const ny = (p3[0] - p0[0]) / Math.max(1, dist)
        for (const bow of sameStage ? [14, -14, 22, -22] : [26, -26, 48, -48, 72, -72]) {
          const bp1 = [clamp(p1[0] + nx * bow, scMinX, scMaxX), clamp(p1[1] + ny * bow, scMinY, scMaxY)]
          const bp2 = [clamp(p2[0] + nx * bow, scMinX, scMaxX), clamp(p2[1] + ny * bow, scMinY, scMaxY)]
          const bpts = Array.from({ length: 21 }, (_, i) => cubicPoint(p0, bp1, bp2, p3, (i + 1) / 22))
          const sc = weightedHits(bpts, nodeObs, sameStage ? [] : titleObs, [a.id, b.id], sameStage ? null : bounds) + Math.abs(bow) * 0.3
          if (sc < bestSc) {
            bestSc = sc
            p1 = bp1
            p2 = bp2
            pts = bpts
          }
        }
      }
      if (!sameStage && bestSc >= 2000) {
        const side = p3[0] <= s2.x + s2.cardW / 2 ? "left" : "right"
        const outS = p0[0] <= s1.x + s1.cardW / 2 ? "left" : "right"
        p0 = portPoint(a, outS, 0.5)
        p3 = portPoint(b, side, 0.5)
        const outX = outS === "left" ? s1.x - 10 : s1.x + s1.cardW + 10
        const inX = side === "left" ? s2.x - 12 : s2.x + s2.cardW + 12
        const upper = cdy >= 0 ? s1 : s2
        const lower = cdy >= 0 ? s2 : s1
        const midY = clamp((upper.y + upper.cardH + lower.y) / 2, 14, layout.totalH - 14)
        const ptsPoly = [p0, [outX, p0[1]], [outX, midY], [inX, midY], [inX, p3[1]], p3]
        d = roundedPolyline(ptsPoly, 10)
        samplePts = samplePolyline(ptsPoly, 24)
      } else {
        d = `M${p0[0].toFixed(1)},${p0[1].toFixed(1)} C${p1[0].toFixed(1)},${p1[1].toFixed(1)} ${p2[0].toFixed(1)},${p2[1].toFixed(1)} ${p3[0].toFixed(1)},${p3[1].toFixed(1)}`
        samplePts = pts
      }
    }

    const midPt = samplePts[Math.floor(samplePts.length / 2)]
    routed.push({
      ...e,
      sameStage,
      p0,
      p3,
      d,
      samplePts,
      midX: midPt[0],
      midY: midPt[1],
      fromStage: a.stage.index,
      toStage: b.stage.index,
    })
  }
  return routed
}

function renderStageGridFlowchart(id, graph, bodyFontSize, availableW = 680) {
  const uid = id.replace(/[^A-Za-z0-9_-]/g, "")
  const hasCrossEdges = graph.edges.some((e) => graph.nodes.get(e.from)?.stageId !== graph.nodes.get(e.to)?.stageId)

  let layout
  if (!hasCrossEdges) {
    // 纯阶段内实线学习路径图：每个阶段占整行，统一整行宽度、按内容自然适配高度，无连线遮挡
    layout = layoutPureIntraGrid(graph, availableW, bodyFontSize)
  } else {
    const rowConfigs = buildRowConfigs(graph.stages)
    const dirByStage = {}
    const targetCenters = new Map()
    rowConfigs.forEach((rc) => {
      rc.ids.forEach((sid, i) => {
        dirByStage[sid] = rc.dirs[i]
        targetCenters.set(sid, (i + 0.5) / rc.ids.length)
      })
    })
    const laid = graph.stages.map((s) => layoutStage(s, graph, bodyFontSize, { isPureIntra: false, stageFlowDir: dirByStage[s.id] || "NONE", targetStageCenters: targetCenters }))
    const S = Object.fromEntries(laid.map((s) => [s.id, s]))
    const gapX = 66
    const gapY = 82
    const sidePad = 36
    const rowWidths = rowConfigs.map((rc) => rc.ids.reduce((acc, sid, i) => acc + S[sid].cardW + (i > 0 ? gapX : 0), 0))
    const rowHeights = rowConfigs.map((rc) => Math.max(...rc.ids.map((sid) => S[sid].cardH)))
    const totalW = Math.max(...rowWidths) + sidePad * 2
    let curY = 22
    const rowsMidY = []
    rowConfigs.forEach((rc, ri) => {
      const rw = rowWidths[ri]
      const rh = rowHeights[ri]
      rowsMidY[ri] = curY + rh / 2
      let curX
      if (rowConfigs.length === 4 && rc.ids.length === 3) {
        curX = ri === 0 ? sidePad : totalW - sidePad - rw
      } else if (rowConfigs.length === 4 && ri === 2) {
        curX = sidePad
      } else if (rowConfigs.length === 4 && ri === 3 && S[rowConfigs[2].ids[0]]) {
        const leftSt = S[rowConfigs[2].ids[0]]
        curX = Math.max(sidePad, Math.min(totalW - sidePad - rw, leftSt.x + leftSt.cardW * 0.52))
      } else {
        curX = (totalW - rw) / 2
      }
      rc.ids.forEach((sid) => {
        const st = S[sid]
        st.rowIdx = ri
        st.x = curX
        st.y = ri === 0 ? curY : curY + (rh - st.cardH) / 2
        st.headerX = st.x + st.cardPadX
        st.headerY = st.y + st.cardPadT
        st.dividerY = st.y + st.cardPadT + st.headerH + st.headerGapB * 0.52
        for (const nd of st.nodes.values()) {
          nd.x = st.x + nd.rx
          nd.y = st.y + nd.ry
        }
        curX += st.cardW + gapX
      })
      curY += rh + gapY
    })
    const totalH = curY - gapY + 22
    layout = { stages: laid, stageById: S, totalW: Math.ceil(totalW), totalH: Math.ceil(totalH), rowsMidY, isPureIntra: false }
  }

  const routedEdges = layout.isFullRow ? routeFullRowIntraEdges(graph, layout) : routeEdges(graph, layout)

  const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
  const escAttr = (s) => esc(s).replace(/"/g, "&quot;")
  const stageVar = (i) => {
    const c = ((i - 1) % 10) + 1
    return `--s-accent:var(--fc-${c});--s-rgb:var(--fc-${c}-rgb)`
  }
  const fontCss = `font-family:${escAttr(FONT)};font-size:${bodyFontSize}px;`

  const svgCss = `<style>
:host{display:block;width:100%;max-width:100%;overflow:visible;}
svg{display:block;max-width:100%;height:auto;margin:0 auto;overflow:visible;}
.fc-stage,.fc-node{--s-accent:var(--fc-accent);--s-rgb:109,76,230;}
.fc-stage-rect{fill:color-mix(in srgb,var(--s-accent) var(--fc-cluster-mix),var(--fc-surface));stroke:color-mix(in srgb,var(--s-accent) var(--fc-cluster-bd),transparent);stroke-width:1px;transition:stroke .25s ease,stroke-width .25s ease;}
@keyframes fcStagePulse{0%{stroke:var(--s-accent);stroke-width:2.4px}70%{stroke:var(--s-accent);stroke-width:1.8px}100%{stroke:color-mix(in srgb,var(--s-accent) var(--fc-cluster-bd),transparent);stroke-width:1px}}
.fc-stage.is-target-pulse .fc-stage-rect{animation:fcStagePulse 1.4s ease-out;}
.fc-stage-divider{stroke:color-mix(in srgb,var(--s-accent) 16%,transparent);stroke-width:1px;}
.fc-stage-badge{width:100%;height:100%;display:flex;align-items:center;justify-content:center;white-space:nowrap;border-radius:5px;background:color-mix(in srgb,var(--s-accent) var(--fc-badge-mix),var(--fc-card));border:1px solid color-mix(in srgb,var(--s-accent) var(--fc-badge-bd),transparent);color:var(--s-accent);font-weight:600;box-sizing:border-box;}
.fc-stage-title-text{width:100%;height:100%;display:flex;align-items:center;justify-content:flex-start;white-space:nowrap;color:var(--fc-fg);font-weight:600;box-sizing:border-box;}
.fc-edge-in{fill:none;stroke:var(--s-accent);stroke-width:1.75px;stroke-linecap:round;stroke-linejoin:round;opacity:.92;}
.fc-edge-cross{fill:none;stroke:var(--fc-line);stroke-width:1.55px;stroke-dasharray:4.5 3;stroke-linecap:round;opacity:.92;}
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
  const svgStyle = `display:block;width:${svgW}px;max-width:100%;height:auto;margin:0 auto;overflow:visible;font-family:${escAttr(FONT)};font-size:${bodyFontSize}px;`
  let svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xhtml="http://www.w3.org/1999/xhtml" width="${svgW}" height="${svgH}" viewBox="0 0 ${svgW} ${svgH}" style="${svgStyle}">${svgCss}`
  svg += `<defs>
    <marker id="${uid}-arr-in" viewBox="0 0 10 10" refX="8.8" refY="5" markerWidth="6.2" markerHeight="6.2" orient="auto-start-reverse">
      <path d="M 0.5 1.5 L 9 5 L 0.5 8.5 z" fill="context-stroke"/>
    </marker>
    <marker id="${uid}-arr-cross" viewBox="0 0 10 10" refX="8.8" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse">
      <path d="M 0 1.2 L 9.2 5 L 0 8.8 z" fill="var(--fc-arrow)"/>
    </marker>
  </defs>`

  // 1. 阶段容器、极简标题栏与细分隔线（支持窄栏下自动双行标题，不溢出）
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

  // 2. 实线学习路径连线
  svg += `<g class="edges-layer">`
  for (const e of routedEdges) {
    if (e.sameStage) {
      svg += `<path class="fc-edge-in" style="${stageVar(e.fromStage)}" d="${e.d}" marker-end="url(#${uid}-arr-in)"/>`
    } else {
      svg += `<path class="fc-edge-cross" data-from="${esc(e.from)}" data-to="${esc(e.to)}" d="${e.d}" marker-end="url(#${uid}-arr-cross)"/>`
    }
  }
  svg += `</g>`

  // 3. 课程文本框（紧凑贴合、严格水平垂直居中）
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

  // 4. 边标签（若存在带标签连线时渲染，纯实线无标签图下保持极简留空）
  const labeledEdges = routedEdges.filter((e) => e.label)
  if (labeledEdges.length > 0) {
    const placedLabels = []
    const nodeObs = []
    const titleObs = []
    for (const st of layout.stages) {
      titleObs.push({ x: st.x, y: st.y, w: st.cardW, h: st.cardH })
      for (const nd of st.nodes.values()) nodeObs.push({ x: nd.x, y: nd.y, w: nd.w, h: nd.h })
    }
    svg += `<g class="edge-labels-layer">`
    for (const e of labeledEdges) {
      const lm = measureText(e.label, bodyFontSize, 500, 1.25, 6, 2)
      const lx = e.midX - lm.boxW / 2
      const ly = e.midY - lm.boxH / 2
      placedLabels.push({ x: lx, y: ly, w: lm.boxW, h: lm.boxH })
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
${s} .fc-stage,${s} .fc-node{--s-accent:var(--fc-accent);--s-rgb:109,76,230}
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
  const { stages, nodeStage } = parseFlowchartGraph(sourceText)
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
      padForeignObject(cl.querySelector(".cluster-label"), 16, 4)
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
        padForeignObject(lblG, 8, 2)
      })
    }

    const style = doc.createElementNS("http://www.w3.org/2000/svg", "style")
    style.textContent = buildFlowchartStyle(id, bodyFontSize)
    svgEl.appendChild(style)
    return { svg: new XMLSerializer().serializeToString(doc), stages, nodeCount: svgEl.querySelectorAll("g.node").length }
  } catch {
    return fallback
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
      if (stageMeta) host.dataset.mermaidStages = JSON.stringify(stageMeta)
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
    const targetMode = currentMode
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
if (document.body) schemeObs.observe(document.body, obsOpts)
else document.addEventListener("DOMContentLoaded", () => document.body && schemeObs.observe(document.body, obsOpts), { once: true })

if (window.document$?.subscribe) {
  window.document$.subscribe(() => {
    activeMindmaps.clear()
  })
}
