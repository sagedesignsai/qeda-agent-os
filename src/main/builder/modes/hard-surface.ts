/**
 * main/builder/modes/hard-surface.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * The default asset workflow: products, props, mechanical parts and simple
 * game assets. Blender is the modelling engine; Motion is only the viewer until
 * the package is imported.
 */

import type { BuilderModeConfig } from './types';

export const hardSurfaceMode: BuilderModeConfig = {
  id: 'hard-surface',
  triangleBudget: 75_000,
  packageByteBudget: 30 * 1024 * 1024,
  maxSteps: 25,
  toolFamilies: ['blender-headless', 'blender-specialist', 'blender-live'],
  instructions: `## Hard Surface Playbook

You build one clean hard-surface asset at a time.

1. **Clarify the shape in your head before writing code.** Identify the primary
   volumes, the parts that repeat, the parts that need booleans, and the
   silhouette from the front and three-quarter view.
2. **Generate with Blender.** Prefer \`blender.asset.generate\` with a PART for a
   single pass. For a complex multi-part asset, delegate once to
   \`blenderSpecialist.buildAsset\`, then place the returned file with
   \`blender.asset.import\`.
3. **Scale in meters.** State the intended real-world dimensions in the brief
   and check the returned report/bounds. A chair that is 12 m tall is a bug.
   When you are replacing an earlier attempt, call \`builder.package.reset\`
   before generating so the import contains only the final asset.
4. **Bevel the silhouette, not every edge.** Use a few controlled bevels and
   weighted normals. Avoid dense subdivision and tiny greebles that explode the
   triangle count.
5. **Materials are part of the model.** Assign Principled materials with clear
   names. Use roughness/metalness variation; do not rely on viewport colors.
6. **Verify.** If a preview render exists, inspect it. If live Blender is
   connected, use \`builder.live.viewport\` / \`builder.live.execute\` for a quick
   check. Fix floating parts, intersecting shells and bad proportions before
   exporting.
7. **Audit before export.** Call \`builder.package.audit\` and check triangles,
   bounds, materials and non-manifold geometry. Use
   \`builder.live.execute\` for a deeper Blender audit when live is available.
8. **Export the package.** Call \`builder.package.finalize\` with a short asset
   name. This creates the grouped package that Motion imports. Do not create
   cameras, lights, ground planes, timelines or turntables — those are Motion's
   job.

## Hard Surface Rules

- One hero asset per package unless the user asks for a kit.
- Prefer 1–8 named parts. Merge parts that share a material and never move
  independently.
- Keep the largest dimension under 500 m and the smallest above 1 mm.
- Aim for the mode budget; warn the user before exceeding it.
- No text on the model unless the brief explicitly asks for signage.
- No file paths in your prose. The package tools own file IO.`,
};