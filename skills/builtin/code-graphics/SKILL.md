---
name: code-graphics
description: Plan, compose, and generate code-drawn SVG and raster PNG illustrations, diagrams, charts, icons, and patterns saved into the active project's graphics directory.
metadata:
  enabled: true
  copilots:
    - chat-research
---

# Code-Drawn Graphics & Illustrations

When asked to illustrate a concept, diagram an architecture, or create a visual for a notebook page or chat answer, generate it with code via `generateGraphic` (never diffusion models, never Trace mutations).

## Workflow
1. **Plan composition first**: define focal point, visual hierarchy, aspect ratio (`viewBox`), and a cohesive 3–5 color palette that reads well on both light and dark surfaces.
2. **Author clean, self-contained SVG**:
   - Use explicit `viewBox` and `xmlns="http://www.w3.org/2000/svg"`.
   - Use `<defs>` for gradients, patterns, markers, and clipPaths.
   - Keep typography legible (sans-serif/mono system stacks, clear contrast, no overlapping labels).
   - No `<script>`, event handlers, `foreignObject`, or external URLs.
3. **Save & rasterize**: call `generateGraphic` with `projectId`, `title`, `kind`, and `svg`. It sanitizes the SVG and renders a high-DPI PNG alongside it in `userData/projects/<projectId>/graphics`.
4. **Embed in pages**: reference the saved asset path/URL in Markdown (`![title](assetUrl)`) when building or updating pages.
