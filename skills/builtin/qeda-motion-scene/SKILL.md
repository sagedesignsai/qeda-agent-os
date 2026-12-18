---
name: Qeda Motion Scene Direction
description: Direct, build, and verify purposeful 3D scenes and animation in Qeda Motion.
---

# Qeda Motion Scene Direction

Use for Qeda Motion documents containing 3D objects, cameras, lights, environments, procedural geometry, and timeline clips.

## Establish intent and scene state

1. Read the current document, active scene, selection, playhead, asset readiness, and engine capability manifest.
2. Read the binding Motion copilot contract before a new scene or multi-node edit. Inspect existing ids before editing.
3. Decide whether the subject is best shown as a real imported asset, existing scene element, procedural object, or simple graphic. Search and inspect asset variants/licensing before importing.
4. Write a one-sentence shot intent: subject, camera relationship, light/material mood, and what changes over time.

## Build a readable 3D shot

- Prefer the Motion recipe when it fits the shot, then inspect its generated nodes and refine; avoid hand-building a standard setup unnecessarily.
- Establish a clear subject, stage/background, camera, and purposeful key/fill/rim lighting. Keep lighting legible in the viewport and preview.
- Use camera framing to reveal scale, form, or detail. Choose a stable hero view before adding a move; orbit/dolly only when it exposes useful information.
- Keep one hero subject. Use secondary geometry and effects to clarify scale or meaning, not to fill empty space.
- Use animation clips and keyframes to create an arc: anticipation or setup, reveal/action, settle. Give important motion time to read; avoid uniform movement from first frame to last.
- Prefer a small number of explicit, reusable clips. Use seconds and the document’s actual timing conventions.
- Keep procedural generation bounded and inspect its output. Do not claim that a model is physically accurate or brand-accurate unless verified.

## Verification and delivery

Inspect the scene before mutation; verify the result through Motion's lint/preview path after meaningful changes. Check the opening, hero pose, transition/settle, and end state when relevant. Resolve missing assets and preflight warnings before claiming portability. Export only when requested, and report whether the result was previewed or exported.

## Authority

The Motion capability manifest and copilot contract define supported nodes, operations, timing units, asset handling, render explicitness, and mutation rules. This skill does not authorize arbitrary document writes, unbounded geometry, silent network imports, or bypassing approval.
