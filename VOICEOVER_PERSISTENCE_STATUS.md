# Voiceover Persistence Status Report

## ✅ Chat Session Persistence (Completed)

### What Works:
1. **Sessions are persisted** to database with project scope
   - Unique session ID: `voiceover-copilot-{projectId}`
   - Associated with `project_id` in `sessions` table
   - Messages stored in `messages` table

2. **Messages are hydrated** on mount
   - `persist: true` and `hydrate: true` enabled in hook
   - Previous conversations auto-load when dialog reopens

3. **Project-scoped listing** (via ChatMenu infrastructure)
   - `ChatMenu` component already filters sessions by `projectId`
   - Shows all conversations for the project
   - Can be accessed from Chat sidebar

### How to Access Saved Sessions:
Currently, voiceover sessions are stored but **not easily discoverable** from the Studio UI. They would appear in:
- `/chat` page under Chat sidebar if user navigates there
- `ChatMenu` component filters by `projectId` when scoped

## 🟡 Generated Voiceover UI (Phase 1 Complete)

### Current State:
1. **TTS assets ARE persisted** to `tts_assets` database table
   - `generateTtsAsset()` stores audio files
   - Database records include:
     - `id` (UUID)
     - `text` (the script)
     - `provider` (Deepgram, ElevenLabs, etc.)
     - `voiceId`
     - `durationMs`
     - `origin` ('studio')
     - `originId` ('voiceover-copilot')

2. **The dialog captures successful generation results from chat messages**
   - Agent tool returns `{ success, assetId, durationMs, script }`
   - The dialog derives a de-duplicated asset list from persisted tool-result parts
   - The list restores when the project voiceover session hydrates

### What's Missing:
1. **The dialog shows captured voiceover details**
   - Generated voiceovers are parsed from assistant tool-result parts
   - The list shows each script, duration, and asset ID

2. **No association between voiceover and project/timeline**
   - TTS assets exist but aren't linked to the voiceover session
   - No way to browse previously generated voiceovers
   - No way to reuse saved voiceovers

3. **Audio playback and reuse are still pending**
   - The dialog does not yet fetch or play the persisted audio blob

## Recommended Implementation

### Phase 1: Capture Generated Voiceovers in Chat (Complete)
- Parse successful `generateVoiceover` tool outputs from assistant messages
- Show script, duration, and asset ID in the voiceover dialog
- Preserve the hydrated conversation when opening the dialog

### Phase 2: Show Generated Voiceovers in Dialog (Medium Priority)
- Display list of generated voiceovers in this session
- Fetch audio from `tts_assets` using `assetId`
- Play audio preview (already have AudioPlayer)
- Link to timeline

### Phase 3: Browse/Reuse Voiceovers by Project (Nice to Have)
- Add "Previous Voiceovers" section in Studio
- Filter `tts_assets` by `originId = 'voiceover-copilot'` and `origin = 'studio'`
- Browse by project
- Reuse without regenerating

## Database Schema Already Supports This

```sql
-- Sessions (with project scope)
CREATE TABLE sessions (
  id TEXT PRIMARY KEY,
  project_id TEXT,  -- ✅ Scoped to project
  ...
);

-- Messages (linked to sessions)
CREATE TABLE messages (
  session_id TEXT REFERENCES sessions(id),
  ...
);

-- TTS Assets (persisted voiceovers)
CREATE TABLE tts_assets (
  id TEXT PRIMARY KEY,
  text TEXT,
  origin TEXT,      -- 'studio'
  originId TEXT,    -- 'voiceover-copilot'
  durationMs INTEGER,
  ...
);
```

## Summary

| Feature | Status | Notes |
|---------|--------|-------|
| **Chat sessions persisted** | ✅ Complete | Scoped to project, hydrated on mount |
| **Sessions visible in Chat sidebar** | ✅ Complete | Via ChatMenu project filtering |
| **TTS assets persisted** | ✅ Complete | Stored in `tts_assets` table |
| **Dialog captures generated voiceovers** | ✅ Complete | Derived from persisted tool-result parts |
| **Dialog shows generated voiceover details** | ✅ Complete | Script, duration, and asset ID |
| **Dialog plays generated audio** | ❌ Not implemented | Needs asset ID → blob fetch |
| **Browse previous voiceovers** | ❌ Not implemented | Query `tts_assets` by origin |

## Action Items

**To fully enable voiceover persistence:**

1. Fetch audio blob from `tts_assets` using `assetId` and add playback
2. Add timeline placement and reuse actions
3. (Optional) Add a project-level voiceover browser

The heavy lifting (database persistence, TTS generation, session management) is already done. Just need to wire up the UI to capture and display the results.
