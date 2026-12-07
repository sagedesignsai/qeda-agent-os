---
sessionId: session-261207-235549-1fcq
---

# Requirements

### Overview & Goals
Resolve the Settings audit findings: reduce work and heavy code loading when opening the dialog, correct Ollama model loading, prevent stale provider-model results, make approval selection keyboard-accessible, and coalesce repeated appearance persistence.

### Scope
- Defer unvisited settings panels while retaining each visited panel and its unfinished drafts for the dialog’s lifetime.
- Lazy-load the Offline Models view and avoid duplicate `settings:get` and `services:list` requests.
- Ensure Ollama’s complete and running model lists load after a successful connection check.
- Keep provider and vision-model results consistent with the currently selected provider.
- Support standard keyboard operation for the approval-mode radio group.
- Keep color changes visually immediate while reducing repeated local and main-process writes.
- Preserve deep-link navigation, existing settings patch-save behavior, and current user-facing functionality.

### Acceptance Criteria
- Opening Settings does not mount every panel or load the Offline Models chunk; visiting a panel mounts it once, and returning to it preserves drafts.
- Shared settings and service data are fetched once per dialog session and only when needed; individual views do not issue duplicate reads.
- A successful Ollama connection check loads both installed and running models without relying on stale React state.
- Slow responses for a previous provider cannot overwrite the selected provider’s chat or vision model list or loading/error state.
- Approval modes expose the expected radio semantics and keyboard selection/navigation.
- Appearance changes update the preview immediately, but rapid picker events are coalesced and the final selected value is persisted.

# Technical Design

### Current Implementation
`SettingsDialog.tsx` statically imports all ten views and mounts them simultaneously inside hidden panels. `SettingsStoreProvider` in `settings-store.tsx` already owns one `settings:get` snapshot per open dialog, but `ApprovalsView.tsx` and `OfflineModelsView.tsx` issue their own settings reads; `ModelsView.tsx` and `BuilderMcpView.tsx` separately request `services:list`. `OfflineModelsView.tsx` imports `@browser-ai/transformers-js` and `ai` directly. `ModelsView.tsx` writes asynchronous model and vision-model responses to shared state without verifying that the request still matches the selection. `OllamaView.tsx` checks connection state then reads the captured `connection.isRunning`, and its connected-state effect only fetches running models. `ApprovalsView.tsx` implements radio semantics with buttons but no arrow-key handling. `AppearanceView.tsx` forwards every native color-picker change to `use-appearance.tsx`, where each state update reapplies tokens, saves appearance, and invokes `theme:save`.

### Key Decision
Use first-visit mounting: render the active section the first time it is selected, then keep it mounted but hidden for the rest of the dialog session. This honors the existing draft-retention regression test without running effects for panels the user never opens. Dynamically import the Offline Models view so its heavy dependencies are excluded until that section is visited.

```mermaid
graph LR
Dialog --> Store
Dialog --> FirstVisitedPanel
Store --> SettingsSnapshot
FirstVisitedPanel --> IPC
Dialog --> OfflineChunk
OfflineChunk --> OfflineView
```

### Proposed Changes
- In `SettingsDialog.tsx`, track visited section IDs, render only visited panels, preserve stable panel IDs and `hidden` behavior, and use a lazy import with a loading fallback for `OfflineModelsView`.
- Extend the existing dialog-scoped data in `settings-store.tsx` with the settings fields needed by Approvals and Offline Models, and provide a lazy, deduplicated `services:list` load for the Models and Builder/MCP panels. Refactor those views to consume shared data rather than issuing duplicate IPC reads. Keep each section’s patch-only save contract.
- In `OllamaView.tsx` and `use-ollama.ts`, use the connection-check result directly (or an equivalent current result) and load both model lists when connectivity becomes available; remove the reconnect decision based on captured state.
- In `ModelsView.tsx`, guard both `loadModels` and `loadVisionModels` state writes with request identity/current-selection checks, including `finally` loading-state updates, so superseded requests cannot affect the current selection.
- In `ApprovalsView.tsx`, use native radio inputs styled to retain the current card presentation, preserving accessible labels and descriptions while gaining native group keyboard behavior.
- In `use-appearance.tsx`, separate immediate CSS application from persistence effects and debounce/coalesce local appearance storage and `theme:save` writes so the last update is committed. Keep preset changes and reset behavior consistent with this persistence path.

### Risks
- First-visit rendering must include an initial deep-linked section and preserve existing focus handoff and stable panel IDs.
- Debounced persistence must not lose the final color selection when a component or dialog unmounts; ensure the latest pending state is committed safely.

# Testing

### Validation Approach
Add or update Jest coverage using the existing `src/__tests__/settings-dialog.test.tsx` conventions and mocked Electron IPC. Run targeted Jest tests, then the project’s `typecheck` and lint scripts.

### Key Scenarios
- Verify an unvisited view does not mount or issue its view-specific IPC calls; after first visit it remains mounted, and a half-typed key survives switching away and back.
- Verify Settings and shared services are fetched at most once per dialog session and the Offline Models view loads on demand.
- Verify a successful Ollama connection refreshes both model lists; disconnected checks do not trigger connected-only fetches.
- Resolve provider and vision-model requests out of order and verify only the currently selected provider updates the view.
- Verify approval modes are exposed as one radio group, have one selected radio, and can be changed with expected keyboard navigation.
- Use fake timers to verify color changes update visual state immediately, multiple persistence requests are coalesced, and the final state is saved.

### Edge Cases
Cover a deep-linked section as the dialog’s initial panel, reopening the dialog without stale data, IPC errors during list loading, rapid provider switching, and a pending appearance write at teardown.

# Delivery Steps

### ✓ Step 1: Defer settings panels and consolidate shared reads
The Settings dialog mounts panels on first visit, retains visited drafts, and shares dialog data without eager duplicate reads.

- Update `src/components/settings/SettingsDialog.tsx` to track visited sections, preserve panel IDs and hidden semantics, and retain mounted panel instances until the dialog session ends.
- Replace the static `OfflineModelsView` import with a lazy import and an appropriate loading fallback.
- Extend `src/components/settings/settings-store.tsx` for the additional settings fields consumed by Approvals and Offline Models, and expose a lazy deduplicated `services:list` load.
- Refactor `ApprovalsView.tsx`, `OfflineModelsView.tsx`, `ModelsView.tsx`, and `BuilderMcpView.tsx` to consume shared dialog data rather than duplicate IPC reads.
- Update `src/__tests__/settings-dialog.test.tsx` to verify unvisited panels are deferred, visited drafts persist, shared reads are deduplicated, and deep links still work.

### ✓ Step 2: Correct Ollama connection-triggered loading
Ollama refreshes complete and running model lists from the current successful connection result.

- Update `src/hooks/use-ollama.ts` so `checkConnection` provides the resolved running state to its caller while preserving its existing state/error behavior.
- Update `src/components/settings/views/OllamaView.tsx` so mount and reconnect paths load both lists when connected without consulting stale captured state.
- Add focused Jest coverage for connected, disconnected, and reconnect paths with IPC mocks.

### ✓ Step 3: Guard provider model responses against races
Chat and vision model state reflects only the latest request for the selected provider.

- Add request identity or equivalent current-selection guards around `loadModels` and `loadVisionModels` in `src/components/settings/views/ModelsView.tsx`.
- Prevent superseded requests from changing model data, errors, or loading flags.
- Add out-of-order response tests for both model lists, including rapid provider switching.

### ✓ Step 4: Make approval mode keyboard-operable
Approval mode selection uses accessible radio controls with expected native keyboard navigation.

- Update the selection markup in `src/components/settings/views/ApprovalsView.tsx` to use native radio inputs while preserving the existing card layout and descriptions.
- Verify selected state, accessible labeling, and arrow-key changes in focused component tests.

### ✓ Step 5: Coalesce appearance persistence
Color previews remain immediate while persistence writes are debounced and the latest theme state is retained.

- Separate CSS token application from persistence in `src/hooks/use-appearance.tsx`.
- Coalesce local appearance persistence and `theme:save` IPC writes while ensuring the latest pending state is committed safely.
- Test immediate preview behavior, rapid updates with fake timers, and final persisted state.