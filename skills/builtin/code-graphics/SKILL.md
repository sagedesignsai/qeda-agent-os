---
name: code-graphics
description: Art-direct, explore, and generate distinctive code-drawn SVG and raster PNG graphics grounded in the active project's identity.
metadata:
  enabled: true
  copilots:
    - chat-research
---

# Art-Directed Code Graphics

Treat a graphic brief as a design problem, not a request to decorate a box. Make an ownable visual idea, then execute it with code-drawn SVG. Never use diffusion models or mutate Trace projects.

## Creative direction

1. Identify the graphic's job, audience, subject, and emotional tone. Extract the one visual idea that can make it recognizable.
2. Ground the work in the active project. Use the project brief, existing graphics, and relevant project files when they contain brand direction or reference material. Do not invent brand facts. If there is no identity to follow, propose one that is specific to this brief.
3. Make three genuinely different directions—not three palette swaps. Vary the visual metaphor, composition, silhouette, and typographic treatment. Give each a short name and a concrete rationale.
4. Avoid the literal first idea if it is generic: a pair of triangles is not a waveform; an empty circle is not an archive stamp; a plain table is not a designed index. Preserve the meaning while inventing a stronger visual expression.
5. Spend detail with intent: use layered forms, dimensional overlap, rhythm, custom lettering, texture, lighting, or fine ornament when they serve the idea. Prefer composed, finished artwork over a large empty frame containing a small symbol. Do not add effects as decoration.
6. Check the direction against project colors, type, tone, and real assets. Keep constraints that matter; don't mistake brand fidelity for copying an existing layout.

## Explore, select, refine

1. Before drawing, privately compare three concise concept plans. Reject directions that feel interchangeable or template-like.
2. Call `proposeGraphicConcepts` with exactly three complete SVGs. It creates temporary previews and returns a visual review. Do not call `generateGraphic` yet.
3. Present all three rendered options in Chat with their names, rationale, and any meaningful trade-offs. Do not choose for the user. Wait for the user to select a direction.
4. Refine the selected idea using the original brief and the visual review notes. Preserve its distinctive motif; improve craft, hierarchy, and finish rather than starting over.
5. Call `generateGraphic` once to save the selected final SVG and PNG to the active project's `graphics` directory. Mention any visual-review limitation honestly.
6. If the final visual review identifies a concrete defect, make at most one focused repair pass, then report the saved asset paths.

## SVG craft

- Use an explicit `viewBox` and `xmlns="http://www.w3.org/2000/svg"`.
- Build with well-composed paths and shapes, considered negative space, deliberate optical alignment, and a small intentional palette.
- Choose typography for the subject; use typography as form where it strengthens the concept. Avoid generic default type and unnecessary labels.
- Keep text legible at the intended use size; avoid collisions, clipping, and unexplained empty space.
- Use `<defs>` for gradients, patterns, markers, and clip paths when they materially improve the design.
- No `<script>`, event handlers, `foreignObject`, or external URLs.
- Temporary concepts are previews only. Do not describe them as saved project assets.
- When the user explicitly asks for a quick one-off or explicitly declines options, make a single finished graphic with `generateGraphic` and skip the selection step.
