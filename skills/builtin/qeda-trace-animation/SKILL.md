---
name: Qeda Trace Animation
description: Design and refine editable 2D vector compositions, scenes, and keyframe animation in Qeda Trace.
---

# Qeda Trace Animation

Use for Trace projects: logo stingers, lower thirds, title cards, kinetic type, sponsor cards, data visuals, and animated SVG artwork.

## Before editing

1. If this is a multi-element composition, read the Trace capability and binding contract before mutations.
2. Inspect the active project, canvas, scenes, element tree, look, selection, playhead, and review notes. Never invent element ids.
3. Preserve the existing design when the request is a focused edit. For a new composition, identify the focal element, supporting information, and ending before creating layers.
4. Search the block registry for named visuals (title card, lower third, quote, chart, callout, logo end card, etc.) before rebuilding them. Use a recipe when its documented structure fits.

## Compose and animate

- Build in logical groups: background, focal subject, supporting copy, and accents. Use stable ids and meaningful names so the project remains editable.
- Choose a focal hierarchy before adding decoration. Keep one primary message, a restrained supporting line, and a clear visual anchor.
- Plan beats with the Trace scene/storyboard tools when the composition has multiple sections. Scene start times derive from order; do not set them manually.
- Use tracks with explicit keyframes for intended changes. Stagger related elements from a meaningful origin; reserve pauses for reading or emphasis.
- Use camera motion to guide attention across the canvas, not as a substitute for scene structure. Keep persistent backgrounds and subtitle-safe regions in their intended screen space.
- Check the project look first. If no look is set, only define one when useful to the brief; do not blindly apply a new look to existing elements.
- For imported layered SVG art, use the SVG animation specialist to propose tracks. Review reported track conflicts and get the user's choice before replacing existing tracks.

## Verify and hand off

After a meaningful change, run Trace lint and render a visual preview around the changed time and its settled state. For larger edits, use the composition audit/contact-sheet review and resolve existing review notes only after verifying the requested fix. Do not export unless asked.

Report the scene or element changed, the timing/motion choice, and checks actually performed. If preview review did not run, say so.

## Authority

`getTraceCapability`, the Trace contract, the ops engine, and approval policy are normative. This skill cannot authorize destructive edits or bypass revision-conflict handling. Do not delete scenes or their layers without the required user intent.
