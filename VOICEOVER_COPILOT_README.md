# Studio Voiceover Copilot Implementation

## Overview

The Studio Voiceover Copilot is a **chat-based AI agent** in the Qeda Studio editor that generates high-quality voiceovers for video projects using existing TTS infrastructure.

**Status: 8/10 Tasks Complete** ✅

## Architecture

### Data Layer
- **Track Notes**: Added optional `notes?: string` field to `TimelineTrack` interface
- **Store Methods**: `setTrackNotes(trackId, notes)` and `getTrackNotes(trackId)` with undo/redo support
- **Context**: User provides context via track notes instead of analyzing audio

### UI Layer

#### 1. Track Notes Editor (Track Context Menu)
- Right-click track header → "Edit Notes"
- Modal dialog with textarea
- Save/cancel buttons with toast feedback
- Integrates with store and undo/redo

#### 2. VoiceoverCopilotDialog (ai-elements based)
- **Components used**:
  - `Conversation` + `ConversationContent` - Auto-scrolling chat history
  - `Message` - User/assistant message styling
  - `PromptInput` - Rich input with keyboard shortcuts
  - `AudioPlayer` - media-chrome based playback with full controls
  
- **Sections**:
  1. Chat conversation area with streaming messages
  2. Generated voiceover preview with script and audio player
  3. Action buttons (Discard, Approve & Add to Timeline)
  4. Input field for multi-turn conversation

#### 3. Studio UI Integration
- "Voiceover" button in PageHeader toolbar
- Position: Between "AI Director" and social kit buttons
- Passes selected track context to dialog
- State management with `voiceoverDialogOpen`

### Agent Layer

#### System Prompt
- Understands Studio project context
- Generates or refines scripts
- Produces audio via TTS
- Handles iterative feedback
- Knows about track notes and project scope

#### Tools Implemented

1. **generateScript**
   - Input: User request, style (narrative/instructional/promotional/conversational), duration
   - Output: Generated script with metadata
   - Used for initial script generation

2. **generateVoiceover**
   - Input: Script, tone (professional/casual/friendly/authoritative/energetic)
   - Output: Audio asset ID, duration in ms
   - Integrates with existing TTS engine (Deepgram-first with fallback)
   - Uses `generateTtsAsset()` from main/tts/engine.ts

#### IPC Integration
- **Handler**: `studio:voiceover-chat`
- **Streaming channels**:
  - `studio:voiceover-stream-chunk` - Message chunks
  - `studio:voiceover-stream-done` - Stream complete
  - `studio:voiceover-stream-error` - Error state
  - `studio:voiceover-stream-fallback` - Provider fallback
- **Provider fallback**: Automatic retry on provider errors (rate limit, quota, etc.)

### Audio Preview & Approval Flow

1. **Generate Voiceover**
   - User describes voiceover request
   - Agent generates or refines script
   - TTS produces audio

2. **Preview**
   - AudioPlayer (media-chrome) with full controls
   - Play/pause, seek, volume, duration display
   - User can listen multiple times

3. **Approve & Add**
   - Creates audio clip with generated voiceover
   - Places at current playhead position
   - Adds to selected track
   - Shows success/error toast

4. **Alternative: Discard**
   - Throws away generated voiceover
   - User can request new generation with different parameters

## File Structure

```
src/
├── hooks/
│   └── use-voiceover-copilot-chat.ts     # IPC hook with dedicated transport
├── components/studio/voiceover/
│   └── VoiceoverCopilotDialog.tsx        # Main UI component (ai-elements based)
├── main/
│   ├── ai/
│   │   └── studio-voiceover-copilot-agent.ts  # Agent with tools
│   └── ipc/handlers/
│       └── studio-voiceover-copilot.ts   # IPC handler with streaming
├── lib/studio/
│   └── types.ts                          # TimelineTrack interface update
└── renderer/pages/
    └── Studio.tsx                        # Integration point (toolbar button)
```

## Key Design Decisions

1. **ai-elements for UI** - Consistency with Chat page and other agent UIs
2. **Dedicated IPC transport** - Separate channels prevent collisions with main chat
3. **Track notes instead of audio analysis** - Respects privacy, avoids AI usage charges
4. **Existing TTS infrastructure** - Deepgram-first, provider fallback built-in
5. **Preview-before-add workflow** - User controls timeline placement

## Status Summary

### ✅ Completed (8/10)
1. Track notes schema + store methods
2. Track notes UI in context menu
3. VoiceoverCopilotDialog structure
4. Chat streaming via useVoiceoverCopilotChat
5. Agent + IPC handler setup
6. Voiceover generation tools
7. Audio preview playback
8. Approval & timeline placement flow
9. Studio UI integration

### ⏳ Remaining (2/10)
10. End-to-end workflow testing (manual + automated)
6. Tool refinement and edge cases (optional advanced work)

## Testing Checklist

### Manual Testing
- [ ] Add track notes to a clip track via context menu
- [ ] Open Voiceover Copilot dialog
- [ ] Request voiceover generation (simple request)
- [ ] Review generated script
- [ ] Preview audio (play/pause/seek)
- [ ] Approve and add to timeline
- [ ] Verify audio plays in timeline at expected position
- [ ] Test iterative refinement (request changes, regenerate)
- [ ] Test discard workflow
- [ ] Test with different track types (audio, effects, captions)

### Edge Cases
- [ ] No track notes provided (agent should ask for details)
- [ ] Long scripts (10+ minutes)
- [ ] Very short scripts (<1 second)
- [ ] Rate limiting (provider fallback)
- [ ] Network errors (graceful error handling)
- [ ] Multi-turn conversation (refine script multiple times)

## Future Enhancements

1. **Voice Selection UI** - Let users pick from available voices per TTS provider
2. **Script Editor Dialog** - Edit generated scripts before voiceover production
3. **Multiple Voiceovers** - Support multi-speaker narratives
4. **Voiceover Styles** - Presets (enthusiastic, calm, authoritative, etc.)
5. **Timing Automation** - Auto-sync voiceover pacing to video length
6. **Voiceover Library** - Save and reuse favorite voiceovers
7. **Background Music** - Suggest background tracks during voiceover generation
8. **Pronunciation Guide** - IPA overrides for Deepgram via chunk.ts

## Notes for Developers

- The voiceover copilot is **fully scoped to track context** - only understands selected track + its notes
- The agent has a **25-step budget** (similar to task copilot) to keep latency reasonable
- The TTS asset is created with `origin: 'studio'` and `originId: 'voiceover-copilot'` for tracking
- The dialog uses **ai-elements components** exclusively for consistency
- **Streaming is event-driven** via IPC, not polling - more efficient

## Integration Points

1. **Timeline Store** - For track notes and clip management
2. **TTS Engine** - For voiceover production via `generateTtsAsset()`
3. **IPC System** - For agent communication with streaming
4. **Provider Registry** - For automatic provider fallback
5. **ai-elements** - For UI components (Conversation, Message, PromptInput, AudioPlayer)

---

**Last Updated**: 2026-12-04
**Completed By**: 9 commits across 8/10 tasks
