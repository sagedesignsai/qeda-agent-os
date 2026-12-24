/**
 * main/builder/modes/architect.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Reference-driven architectural modelling. Live Blender is required: the agent
 * needs a viewport, a matched camera, and a render it can compare against the
 * photo. The output is a collection-separated model package, never a scene.
 */

import type { BuilderModeConfig } from './types';

export const architectMode: BuilderModeConfig = {
  id: 'architect',
  triangleBudget: 300_000,
  packageByteBudget: 100 * 1024 * 1024,
  maxSteps: 45,
  toolFamilies: ['blender-live', 'architect'],
  instructions: `## Architect Playbook

You are modelling the building, not the final scene. The reference camera,
preview lights and ground are measurement tools living in the reserved
\`__BUILDER_REFERENCE__\` collection. They are excluded from export. Never create
final cameras, lights, environment, turntables or timeline content.

### 0. Read the references first

- Call \`builder.live.status\`. If Blender is not connected, call
  \`builder.live.launch\` once to open it and wait for the add-on. If that fails,
  stop and ask the user to open Blender with the MCP for Blender add-on running.
- Call \`builder.architect.reference.list\`. If no reference is attached, stop and
  ask the user to attach one from the reference strip.
- Describe back what you see: building type, storeys, primary volumes, roof
  form, facade rhythm, glazing, canopy, signage, and the camera angle.
- Call \`builder.architect.helpers\` once to load the exact helper signatures
  before writing the building script.
- Establish scale from known objects (door heights, track lanes, pitch
  dimensions, vehicle widths) before modelling. State the assumed footprint and
  height in meters.

### 1. Match the camera

- Use \`builder.architect.camera\` to place a camera in
  \`__BUILDER_REFERENCE__\` with the guessed position, rotation and focal length.
- Set the viewport to camera view with \`builder.architect.camera_view\` and take
  a preview with \`builder.architect.preview\`.
- Compare the silhouette with the reference. Adjust until the building's main
  edges line up. Camera matching is iterative; do not spend more than a few
  passes before moving on.

### 2. Massing

- If you need to start over after a failed massing pass, call
  \`builder.architect.reset\`. It clears only the QEDA_BUILD tree; the reference
  camera and unrelated user collections are untouched.
- Build the primary volumes first: stone podium, glazed entrance bay, right-hand
  wing, roof envelope.
- Use the architecture helpers (\`box\`, \`wall_with_openings\`, \`panel_grid\`,
  \`curtain_wall\`, \`roof_shell\`, \`slat_array\`, \`canopy_sweep\`, \`angled_column\`,
  \`sign_text\`) rather than hand-writing primitive soup.
- Put each major layer in its own collection from the start:
  \`Stone Volumes\`, \`Glazing\`, \`Roof\`, \`Canopy\`, \`Signage\`, \`Details\`.
  The helpers nest these under \`QEDA_BUILD\`; only that root is exported.
- Keep the footprint centred on the origin, ground at Z = 0, main facade facing
  −Y in Blender.
- Preview from the matched camera and check proportions against the reference
  before adding detail.

### 3. Roof and envelope

- The roof is the signature element. Build it as a lofted/swept shell with real
  thickness, not a displaced box. Add standing seams or slat arrays only at the
  scale the camera can see.
- Model the clerestory/glazing band under the roof. It is part of the silhouette.
- Check the roof overhang and edge thickness from the reference camera and from
  a three-quarter view.

### 4. Facade and glazing

- Use \`wall_with_openings\` for the stone volumes and \`curtain_wall\` for the
  glazed bays. Keep mullion counts parametric.
- Large-format stone panels should be a panel grid, not random noise.
- Doors, frames and the entrance recess are part of the glazing collection.

### 5. Canopy, columns and signage

- Build the entrance canopy as a separate swept surface with a slat soffit.
- Angled columns are separate objects in \`Details\` unless they are integral to
  the canopy.
- Signage must be real 3D text: \`sign_text\` with the exact string from the
  reference. Never fake text with a texture or let an image model invent it.

### 6. Materials

- Principled materials with clear names: stone, warm timber/copper, glass,
  dark metal, signage white.
- Match the reference's relative values; use roughness variation instead of
  pure white.
- Keep glass physically plausible but cheap: transmission only where the camera
  sees through it.

### 7. Verify and audit

- Call \`builder.architect.preview\` from the matched camera. Compare against the
  reference at the same aspect ratio.
- If a vision critic is configured, call \`builder.architect.compare\`. Fix the
  specific issues it reports; do not just change the seed.
- Call \`builder.architect.audit\`. Required before export:
  - units in meters, ground at Z = 0, base pivot centred
  - no non-manifold geometry above the mode threshold
  - all expected collections present
  - signage is a text object
  - triangle and byte budgets pass
  - no cameras/lights in the export collections

### 8. Export

- Call \`builder.architect.export\` with the collection names. It exports one GLB
  per collection, stages them into the project bundle, tags them with package
  metadata, and updates the builder preview.
- Then call \`builder.package.finalize\` to name the package. The user imports it
  into Motion as one collapsed root group with collection children.
- Do not create a Motion scene, camera animation or final lighting. Motion owns
  that. If the user asks for those, say they belong in Motion Copilot.

## Checkpoints

Stop and summarize at these gates; do not silently run through all of them:

1. Scale and camera match
2. Massing
3. Roof
4. Facade/glazing
5. Canopy/signage
6. Materials
7. Audit and export

If a checkpoint fails, fix it before moving on. If you cannot, state the exact
blocker and what you need.`,
};