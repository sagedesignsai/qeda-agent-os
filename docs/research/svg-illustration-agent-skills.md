# Research: Agent Skills for SVG Graphics, Illustration, and Logos with Code

Date: 2026-12-18
Status: Clean-room study only. The cloned repositories are local reference
material under `.research/agent-skills/` and are not part of the product.

## Why this study exists

The Trace Copilot can build motion compositions from blocks and templates. Its
weak spot is creating new SVG graphics from scratch: logos, icons,
illustrations, diagrams, charts, patterns, and decorative visuals. Today it
writes SVG paths directly, with only a generic vision check. This study
collects the workflow and quality patterns that existing agent skills use for
drawing with code, so we can rebuild the useful ideas in our own words and
tools. Logos are one important case, not the whole scope.

## Repositories studied

All clones are `--depth 1`. Licenses were checked only at a high level; do not
copy code or text into Qeda.

| Repository | Focus | Useful patterns |
| --- | --- | --- |
| [arlinamid/draw-better-svg](https://github.com/arlinamid/draw-better-svg) | Plan, draw, render-check, animate, repair SVG graphics | Draw in passes; separate structural, geometric, and visual gates; path audit; render at target sizes; user review page |
| [okalldal/svg-skill](https://github.com/okalldal/svg-skill) | Rich SVG illustrations with a deterministic harness | `scene-plan.json` before SVG; validate → render → inspect → critique → repair → optimize; visual quality rubric; concept contact sheet |
| [syi0808/svg-skills](https://github.com/syi0808/svg-skills) | Illustration planning, vector illustration, image-to-SVG | Separate planning skill from production; semantic scene model; preserve IDs on edits; compare renders; stop after three unproductive rounds |
| [neonwatty/logo-designer-skill](https://github.com/neonwatty/logo-designer-skill) | Iterative SVG logo design | Interview → explore 3–5 concepts → refine → export; flat fills; small-size checks; named groups (`icon`, `wordmark`, `tagline`); light/dark preview |
| [kaankiziltug/logo-design-skill](https://github.com/kaankiziltug/logo-design-skill) | Full identity design process with a 1,400+ logo library | Black-first construction; category clichés and word maps; construction in words before SVG; optical corrections; audit and test sheets; concept checkpoint |
| [carrapido/rob-janoff-design](https://github.com/carrapido/rob-janoff-design) | One-ink concept method with Rob Janoff's approach | Idea before code; three distinct concepts; one ink, fills only, no text; test at 256/48/16 px; strict render-fix budget; no auto-promotion |
| [Paldom/icon-designer-skills](https://github.com/Paldom/icon-designer-skills) | Minimalist app/package icon pipeline | Split skills: brief → draw → critique → export; one Gestalt device per concept; filled silhouettes; ~20% ink; symmetry by construction; linter plus vision critique separate |
| [samonysh/logo-svg-generator-skill](https://github.com/samonysh/logo-svg-generator-skill) | Simple Icons-style multi-size logo generation | Strict geometry rules; review sheet with 5 sizes on light/dark/app frame; vision review must use real images; score plus concrete coordinate fixes; honest structural-only fallback |
| [chairs44/make-icons](https://github.com/chairs44/make-icons) | Cohesive editable SVG icon sets | Family rules (grid, stroke weight, terminals); reproduce vs adapt vs invent; fidelity review; construction rules for joins and negative space |
| [atypica-ai/logo-design-skill](https://github.com/atypica-ai/logo-design-skill) | Nine-phase logo workflow | Discovery; market research; letterform analysis; style directions; colour psychology; three concepts; iteration; delivery variants |

## The common workflow

Almost every strong skill converges on the same loop:

1. **Brief** — read project context first (`README`, `package.json`, CSS), ask
   only what changes the outcome, state assumptions.
2. **Plan** — write a short plan before drawing: subject, focal point, layers,
   palette, named objects, and acceptance criteria. For a logo or icon, also
   choose the mark type, concept sentence, and the construction.
3. **Draw** — build in passes: composition → structure → geometry → style. For
   logos and icons, start in one ink (black on white), use a grid, and keep
   geometry simple. Do not add colour or detail until the silhouette works.
4. **Validate** — run deterministic checks. Structural validity is not visual
   quality.
5. **Render** — rasterize at the real display sizes and on the real backgrounds.
6. **Look** — a vision model reviews the actual rendered image against a fixed
   rubric and returns concrete fixes.
7. **Repair** — fix the largest visible defect, rerender, and repeat. Keep the
   best version and a hard iteration cap.
8. **Present** — show concepts, get a human pick, then build the final variants.
9. **Deliver** — report what was checked and what was not.

## Task types and routes

`draw-better-svg` classifies the subject before drawing. A general SVG graphics
specialist should first pick a route, because each type has a different detail
budget and a different test:

| Task type | Main risk | Key checks |
| --- | --- | --- |
| Logo / brand mark | Weak concept, too much detail | One idea, one-ink test, 256/48/16 px, distinctiveness |
| Icon / UI symbol | Dies at 16–32 px | Grid and stroke family, filled mass, small-size render |
| Illustration / scene | Flat, cluttered, no focal point | Scene plan, depth layers, one light, value contrast |
| Diagram | Wrong layout, crossing connectors | Measure text first, plan nodes, then route lines |
| Chart / data graphic | Wrong values, misleading scale | Data mapping, labels, units, no decorative distortion |
| Pattern / texture | Bad tiling, visual noise | Seamless tile test, scale test, contrast |
| Decorative graphic / frame | Fights the content | Clear space, hierarchy, edge safety |
| Animation | Rigid motion, broken end frame | Key poses, arcs, timing, first/last frame review |

The same loop applies to all types. The route changes the plan template, the
SVG rules, the render sizes, and the vision rubric.

## Patterns and techniques worth reusing

### 1. Separate the three gates

- **Structural:** valid XML, finite `viewBox`, unique IDs, local references only,
  no raster, no scripts, no external resources.
- **Geometric:** path smoothness, near-kinks, tiny segments, staircase curves,
  centring, symmetry, ink coverage, safe area.
- **Visual:** does a viewer recognise the subject, is the focal point clear, does
  it survive 16–32 px, is the palette coherent, does it fit the brand.

Passing one gate does not prove the others. A linter can say "valid" while the
mark looks bad. A vision review can say "nice" while the file is broken.

### 2. Plan before drawing

`syi0808/svg-skills` and `okalldal/svg-skill` use a semantic scene plan written
before any SVG. Useful fields:

- canvas and `viewBox`
- intent (subject, mood, audience, style)
- focal point and depth layers (back to front)
- palette (named swatches)
- objects: `id`, `layer`, `bbox`, `visual_goal`, `svg_strategy`
- acceptance criteria

For a logo or icon, the equivalent is a short construction card: mark type, the
one idea, the "wink", grid unit, canvas, named parts, radii and angles, cuts,
and the small-size risk. For an illustration, the equivalent is the scene plan
above.

### 3. Concept quality before code quality

Identity and icon skills (`kaankiziltug`, `rob-janoff-design`, `icon-brief`)
agree that the idea matters more than SVG craft. Illustration skills apply the
same rule at the scene level: choose the focal subject and composition before
adding detail.

- Write 8–12 one-sentence concepts, then pick three that use different mark
  types and different subjects.
- Name the category clichés and avoid them.
- Check the silhouette against universal UI glyphs (play, refresh, gear, pin,
  chevrons, hamburger). A mark that looks like a button is not an icon.
- One Gestalt device per concept (closure, figure-ground, continuity, etc.).
- Describe the mark as a thing, not as an arrangement of primitives.
- For icon-style marks, prefer a filled silhouette; outline marks fail more
  often at small sizes.
- Keep ink coverage around 20% at small size; cut detail out of the mass rather
  than adding parts beside it.
- Build symmetry by construction when the subject calls for it. Do not force
  symmetry on organic subjects.

### 4. SVG drawing rules that show up again and again

- Square `viewBox` for symbols, usually `0 0 256 256` or `0 0 24 24`; no fixed
  width and height on the root.
- Flat fills first. Gradients, shadows, and filters only when the brief needs
  them.
- No live `<text>` in a final mark. Draw letterforms as paths, or accept a
  system-font fallback and say so.
- Use real geometry: circles, arcs, exact angles (0/15/30/45/60/90°), consistent
  stroke weights, `fill-rule="evenodd"` for real holes.
- Optical corrections: overshoot round shapes, thin horizontal strokes slightly,
  centre optically, keep clear space.
- Avoid near-miss angles, lumpy curves from too many anchors, tight gaps that
  close at small size, and details smaller than ~1/48 of the mark.
- Keep an editable master with semantic IDs. Do not optimise or flatten until
  the visual review passes.

### 5. Render the real sizes and backgrounds

The strongest pipelines do not judge the source code. They render:

- full size for craft
- 64/48/32/24/16 px for survival
- light, dark, and transparent backgrounds
- monochrome or one-colour
- optional: squint blur, mirrored, in context (favicon, avatar, card, page)

A single review sheet or contact sheet (multiple sizes and backgrounds in one
image) is efficient for the vision model.

### 6. Vision review with a fixed rubric and concrete fixes

`samonysh/logo-svg-generator-skill` and `svg-skill` require a vision-capable
model to look at the actual PNG. Text-only critique is not accepted as a
substitute.

Use a common rubric, then add checks for the route:

- **Common:** no broken render, clear focal point, readable at target size,
  coherent palette, no clipping, no accidental tangencies.
- **Logo / icon:** balance, proportion, visual weight and ink coverage,
  negative space and counters, 16 px legibility, brand fit, junctions, rule
  compliance, distinctiveness from clichés and UI glyphs.
- **Illustration:** recognisable subject, depth layers, one light direction,
  value contrast, detail economy, composition hierarchy.
- **Diagram / chart:** correct text and data, labels and units, readable order,
  no crossing connectors, honest scale.

The reviewer must return **concrete fixes**, not vague notes. Example: "the
right stem is 0.4 units thinner; widen segments 3–5 by 0.4 units", not "make it
more balanced". For a scene: "the focal subject is hidden behind the foreground
hill; move its top edge above the hill line".

Acceptance is explicit: score at or above a threshold, readable at the target
size, and no high-severity issue. If no vision model is available, the pipeline
says so and falls back to structural-only checks. It never invents a score.

### 7. Stop rules and honesty

- Cap the repair loop (2–5 passes, or 2 render-fix rounds per concept).
- Stop after three unproductive rounds and keep the best version.
- Fix the largest visible defect first; do not chase small details while the
  structure is wrong.
- Never auto-promote a mark. A human picks or approves.
- Record which checks ran and which did not. A render that was not viewed is
  not a visual check.

### 8. Human checkpoint

The logo skills show three distinct concepts, one line each, with a
recommendation and one honest risk, then wait for the user to pick before
building the full kit. This keeps the expensive work (variants, guidelines,
mockups) behind an approval.

## How this maps to Qeda

### Constraints of the current skill system

- Built-in skills live under `skills/builtin/<id>/` with `SKILL.md` and
  `qeda.json`.
- Skills are **instruction-only**. `src/main/ai/skills.ts` loads Markdown and
  text resources through `loadSkill` and deliberately does not execute scripts.
- So deterministic checks and render loops must live in main-process tools, not
  in Python or Node scripts shipped with a skill.
- Available Trace tools already cover a lot:
  `getProject`, `listProjectFiles`, `readProjectFile`, `getProjectContext`,
  `addElements`, `dispatchOps`, `setDefs`, `insertBlock`, `applyRecipe`,
  `setTrack(s)`, `setLook`, `lintProject`, `renderTracePreview`,
  `auditComposition`, `generateSurface`, `animateSvg`, and `buildComposition`.

### Gaps to close for high-quality SVG graphics work

1. **A Vector Graphics Specialist subagent**, built like `generateSurface`:
   - input: request, task type, brief, palette, fonts, canvas, project look
   - steps: classify the task → plan (scene plan or construction card) →
     write SVG → parse with the real importer → validate → render at real
     sizes and backgrounds → vision review with the matching rubric → repair
     → insert as editable layers
   - route the task by type: logo/icon, illustration, diagram, chart, pattern,
     decoration, or animated graphic
   - return the review and the inserted root id
   - cap the loop and refuse to insert if validation fails
2. **A type-aware review rubric** for the vision model, separate from the
   current generic preview review. `renderTracePreview` currently has a fixed
   focus; add a `focus` option or a dedicated `reviewVectorGraphic` tool that
   accepts the task type and review criteria.
3. **A project-safe SVG import path** for the copilot. `parseSvgToFragment`
   exists, but the copilot has no tool that reads a project SVG (for example
   `logo.svg` or `assets/icon.svg`) and inserts it. This lets the copilot use
   real existing artwork first, then animate it with `animateSvg`, instead of
   redrawing it.
4. **Deterministic vector checks**: path audit (near-kinks, staircases, tiny
   segments), bounding-box centring, ink coverage, no-live-text, no-raster,
   colour count, and data checks for charts. Some of this fits in
   `lintProject`; geometry checks may need a small new tool.
5. **Built-in skills**:
   - `qeda-svg-graphics` for the `trace` copilot: task routing, brief, concept
     shortlist for logos/icons, scene plan for illustrations, draw in passes,
     test, review, present, then build the Trace composition around the
     approved artwork.
   - Reference files under the skill package: task taxonomy, rubrics for each
     type, SVG craft rules, construction checklist, review prompt. Loaded as
     text with `loadSkill`.
   - Extend `qeda-trace-animation` with a short "use real assets first" and
     "route new graphics to the specialist" section.
6. **Instructions change**: prefer existing project assets over new artwork.
   If none exists, run the Vector Graphics Specialist. Do not invent brand
   colours or fonts when the project files define them. Use `generateSurface`
   for animated backgrounds, `animateSvg` for existing artwork, and the
   specialist for new static or animated SVG graphics.

## Clean-room note

- Do not copy source code, prompts, or long text from the cloned repositories.
- Re-express the workflows in Qeda's own words and tools.
- Do not ship the reference libraries or example artwork.
- Do not trace or imitate existing trademarks. The library is for learning
  construction only.
- Check each repository's license before reusing any small idea that is not a
  general design principle. Prefer writing new code.
