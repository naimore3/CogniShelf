"""构建期把 frontend/ 下的站点资源注入构建产物 site/，并展开培养方案阶段卡片模板。

前端源码只在 frontend/ 维护，docs/ 只放 Markdown，两者互不污染；
`mkdocs build` 完成后把 frontend/javascripts、frontend/stylesheets
拷进 site/ 同名目录。注入失败直接让构建报错，不产出缺 JS/CSS 的假绿灯站点。
"""

from __future__ import annotations

import filecmp
import html
import re
import shutil
from pathlib import Path

from mkdocs.exceptions import PluginError

# 需要注入的顶层目录（相对 frontend/ 与相对 site/ 的目标同名）
DIRS = ("javascripts", "stylesheets", "models")

_PLAN_BLOCK_RE = re.compile(r"<!--\s*plan-stages\s*\n(.*?)\n\s*-->", re.DOTALL)


def _project_root(config) -> Path:
    config_file = getattr(config, "config_file_path", None)
    return Path(config_file).resolve().parent if config_file else Path.cwd()


def _copy_tree(src: Path, dst: Path) -> int:
    """把 src 整棵树复制到 dst，内容一致的文件跳过，返回实际写入的数量。"""
    written = 0
    for path in sorted(src.rglob("*")):
        if not path.is_file():
            continue
        target = dst / path.relative_to(src)
        if target.is_file() and filecmp.cmp(path, target, shallow=False):
            continue
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(path, target)
        written += 1
    return written


def _expand_plan_stages(markdown: str) -> str:
    """把 Markdown 中的 <!-- plan-stages ... --> 展开为目录锚点与分阶段课程卡片 HTML。"""
    match = _PLAN_BLOCK_RE.search(markdown)
    if not match:
        return markdown

    stages: list[dict] = []
    for raw in match.group(1).splitlines():
        line = raw.strip()
        if not line:
            continue
        if line.startswith("@stage"):
            parts = [p.strip() for p in line[len("@stage") :].split("|")]
            if len(parts) != 3:
                raise PluginError(f"plan-stages 阶段定义格式错误：{line}")
            stages.append({"index": int(parts[0]), "badge": parts[1], "title": parts[2], "courses": []})
        elif line.startswith("-"):
            parts = [p.strip() for p in line[1:].split("|")]
            if len(parts) != 3 or not stages:
                raise PluginError(f"plan-stages 课程定义格式错误：{line}")
            stages[-1]["courses"].append((parts[0], parts[1], parts[2]))

    path_anchors = "\n".join(
        f"### {s['badge']}：{s['title']} {{ #path-stage-{s['index']} .plan-toc-anchor }}"
        for s in stages
    )

    guide_blocks: list[str] = []
    for s in stages:
        idx = s["index"]
        badge = html.escape(s["badge"])
        title = html.escape(s["title"])
        cards = "\n".join(
            "    <article class=\"plan-course-card\">\n"
            f"      <h4 class=\"plan-course-name\">{html.escape(name)}</h4>\n"
            f"      <div class=\"plan-course-row\"><span class=\"plan-tag\">内容</span><p>{html.escape(desc)}</p></div>\n"
            f"      <div class=\"plan-course-row\"><span class=\"plan-tag\">作用</span><p>{html.escape(role)}</p></div>\n"
            "    </article>"
            for name, desc, role in s["courses"]
        )
        guide_blocks.append(
            f"### {s['badge']}：{s['title']} {{ #stage-{idx} .plan-toc-anchor }}\n\n"
            f"<section class=\"plan-stage\" style=\"--s-accent:var(--fc-{idx})\">\n"
            "  <header class=\"plan-stage-head\">\n"
            "    <div class=\"plan-stage-title\">\n"
            f"      <span class=\"plan-stage-badge\">{badge}</span>\n"
            f"      <div class=\"plan-stage-heading\">{title}</div>\n"
            "    </div>\n"
            "    <div class=\"plan-stage-meta\">\n"
            f"      <span>{len(s['courses'])} 门课程</span>\n"
            "      <a href=\"#learning-path\" class=\"plan-top-link\">返回路径图</a>\n"
            "    </div>\n"
            "  </header>\n"
            "  <div class=\"plan-course-grid\">\n"
            f"{cards}\n"
            "  </div>\n"
            "</section>"
        )

    markdown = _PLAN_BLOCK_RE.sub("", markdown)
    markdown = markdown.replace("<!-- plan-path-anchors -->", path_anchors)
    markdown = markdown.replace("<!-- plan-course-guide -->", "\n\n".join(guide_blocks))
    return markdown


def on_page_markdown(markdown, **kwargs):
    if "<!-- plan-stages" not in markdown:
        return markdown
    return _expand_plan_stages(markdown)


def on_serve(server, config, builder):
    """开发模式（mkdocs serve）下监听 frontend/ 目录，修改前端源码时自动重建并热刷新。"""
    source_root = _project_root(config) / "frontend"
    if source_root.is_dir():
        server.watch(str(source_root), recursive=True)
    return server


def on_post_build(config, **kwargs):
    site_dir = Path(config["site_dir"]).resolve()
    source_root = _project_root(config) / "frontend"

    missing = [name for name in DIRS if not (source_root / name).is_dir()]
    if missing:
        raise PluginError(
            "前端源码缺失：找不到 "
            + "、".join(f"{source_root / name}" for name in missing)
            + "；请确认 frontend/ 未被误删或未被打包忽略。"
        )

    for name in DIRS:
        written = _copy_tree(source_root / name, site_dir / name)
        if written:
            print(f"[frontend] 注入 site/{name}/：{written} 个文件")
