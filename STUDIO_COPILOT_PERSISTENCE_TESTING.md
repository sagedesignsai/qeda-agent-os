## Studio Copilot Chat Persistence - Testing Guide

### Implementation Complete

The following has been implemented:

1. **Persistent Sessions** (`use-studio-copilot.ts`)
   - Changed from `persist: false, hydrate: false` to `persist: true, hydrate: true`
   - Sessions are scoped by `takeId` and `projectId`
   - Each session ID is unique: `studio-copilot-${takeId}` or created with timestamps
   - Session titles follow pattern: `Studio Copilot - {takeId} ({timestamp})`
   - All messages (text, tool calls, results, artifacts) are saved to SQLite

2. **Session Management in Hook** (`use-studio-copilot.ts`)
   - `createNewSession()` - Creates a new session with auto-formatted timestamp
   - `deleteSession(id)` - Deletes session and falls back to another or creates new
   - `switchSession(sessionId)` - Switches current session, triggering hydration reload
   - `currentSessionId` - Reactive state tracking active session
   - `sessions` - List of all sessions for the current take

3. **Session Browser UI** (`StudioCopilotSessionBrowser.tsx`)
   - Modal dialog showing all chat sessions for a take
   - Displays message count and "time ago" for each session
   - Quick rename (inline edit with save/cancel)
   - Quick delete (with confirmation)
   - Click to load any session
   - Current session marked with checkmark
   - Loading state during session switch

4. **Panel Integration** (`StudioCopilotPanel.tsx`)
   - New "browse sessions" button (message icon) in header
   - New "create session" button (plus icon) in header
   - Clicking browse opens the session browser modal
   - Clicking new session creates timestamped session and switches to it
   - Session browser can rename, delete, or load any session

### Test Scenarios (Manual)

#### Scenario 1: Create and Persist a Session
1. Open Studio, navigate to any take, open Studio Copilot
2. Send a message like "Run Magic Draft"
3. Wait for response
4. Close app (or reload page)
5. Reopen app, navigate back to same take
6. **Expected**: Previous message and response are still there

#### Scenario 2: Multiple Sessions Per Take
1. Open Studio Copilot for a take
2. Send message #1: "Add zoom at playhead"
3. Click the "new session" (+) button
4. Send message #2 in new session: "Generate subtitles"
5. Click browse sessions (message icon)
6. **Expected**: Both sessions appear with correct message counts (1 and 1)

#### Scenario 3: Switch Between Sessions
1. Have at least 2 sessions (from Scenario 2)
2. In session A, see message about zooms
3. Click browse, select session B
4. **Expected**: Messages change to subtitles message
5. Click browse, select session A
6. **Expected**: Messages change back to zooms message

#### Scenario 4: Rename Session
1. Open session browser
2. Hover over a session title
3. Click pencil icon to edit
4. Change name to "Magic Draft - v2"
5. Press Enter
6. **Expected**: Session name updates immediately in list and persists on reload

#### Scenario 5: Delete Session
1. Have 2+ sessions
2. Open session browser
3. Hover over a session you want to remove
4. Click trash icon
5. **Expected**: Session is removed from list
6. If deleted session was active, next session is auto-selected
7. If only one session remains and you delete it, new empty session is created

#### Scenario 6: Persistence After Restart
1. Create 3 sessions with different messages
2. Close app completely (not just reload)
3. Reopen app
4. Navigate to same studio take
5. Click browse sessions
6. **Expected**: All 3 sessions present with same message counts
7. Click on session #2
8. **Expected**: Session #2's messages load correctly

### Database Schema (Already in Place)

Sessions are stored in existing `sessions` and `messages` tables:

```sql
sessions:
  id (PK)
  title (e.g., "Studio Copilot - take-123 (03:45:21)")
  project_id (optional, for filtering)
  context_json (unused for studio sessions)
  created_at
  updated_at

messages:
  id (PK)
  session_id (FK)
  role (user|assistant|system|tool)
  parts_json (full UIMessage.parts as JSON)
  created_at
```

All tool calls, results, reasoning, and artifacts are preserved in `parts_json`.

### Known Behavior

- Switching sessions does NOT auto-clear the input text area (intentional - user might want to reuse prompts)
- Renaming a session does NOT bump `updated_at` (the session browse order is by most recently chatted)
- Creating a new session gives it a local timestamp, not a database-generated one (simple UX)
- Session titles are auto-formatted; users can rename to anything via the rename feature
- Deleting the active session does not ask for confirmation (but only possible via delete action, not Clear button)

### UI Details

**Browse Sessions Button** (message icon, left of + button)
- Shows count of sessions for this take below/on-hover
- Opens modal showing all sessions
- Modal shows: title, message count, time ago, rename/delete actions

**New Session Button** (+ button)
- Creates timestamped session
- Auto-switches to it
- Clears the input text area on switch (user can re-enter prompt)

**Persistence**
- Automatic: `sessions:save-messages` called at end of each turn
- Idempotent: message ID is primary key, so reruns don't duplicate
- Complete: tool calls, results, reasoning all saved in `parts_json`
