# Token & Context Management System - Implementation Checklist

## Overview
Complete token tracking, context window awareness, and cost visibility for all 13 Qeda agents.

## ✅ Completed Tasks (10/10)

### Task 1: Database Layer ✅
- [x] Create `token_usage` table (API call tracking)
- [x] Create `model_context_windows` table (model metadata)
- [x] Create `session_budget_history` table (spend checkpoints)
- [x] Add migration DDL to schema.ts
- [x] Implement `recordTokenUsage()` function
- [x] Implement `getSessionSpend()` aggregation
- [x] Implement `getSpendByTimeRange()` (session/today/week/month)
- [x] Implement `getSpendByProvider()` breakdown
- [x] Add `calculateCost()` with Anthropic cache handling
- [x] Hardcode pricing table (10+ models)
- [x] Hardcode context windows (all providers)

**Files:** `src/main/db/token-usage.ts`, `src/main/db/schema.ts`

---

### Task 2: Usage Capture ✅
- [x] Create `usage-capture.ts` module
- [x] Implement `RawUsage` / `NormalizedUsage` types
- [x] Implement `normalizeUsage()` (Anthropic cache fix)
- [x] Implement `captureUsage()` persistence
- [x] Integrate into agent-chat handler (post-stream)
- [x] Handle edge cases (missing usage, concurrent requests)
- [x] Add error handling for capture failures

**Files:** `src/main/ai/usage-capture.ts`, `src/main/ipc/handlers/agent-chat.ts`

---

### Task 3: Provider Registry Metadata ✅
- [x] Extend `ProviderConfig` interface with `modelContextWindows`
- [x] Add context windows to all 12 providers
- [x] Add `getRegistryContextWindow()` helper
- [x] Populate metadata for Groq, OpenRouter, Gemini, OpenAI, Anthropic, Ollama, Alibaba, ChatGPT

**Files:** `src/main/ai/registry.ts`

---

### Task 4: Pre-turn Context Checker ✅
- [x] Create `context-checker.ts` module
- [x] Implement `estimateContextTokens()` (4-char/token conservative)
- [x] Implement `checkContextWindow()` with thresholds:
  - [x] 0–80%: safe
  - [x] 80–95%: warning
  - [x] 95%+: critical (blocked)
- [x] Integrate into agent-chat (pre-flight)
- [x] Add IPC events: `agent:context-warning`, `agent:context-critical`
- [x] Add channel contracts to `channels.ts`

**Files:** `src/main/ai/context-checker.ts`, `src/main/ipc/handlers/agent-chat.ts`, `src/main/ipc/channels.ts`

---

### Task 5: Sliding-Window Pruning ✅
- [x] Create `context-pruning.ts` module
- [x] Implement `pruneContextWindow()` with:
  - [x] FIFO trim strategy (zero-cost)
  - [x] Summarize strategy (LLM, placeholder)
- [x] Preserve last 3 messages (recent intent + results)
- [x] Implement `estimatePruningGain()`
- [x] Implement `createSummaryMessage()`
- [x] Add IPC channel: `agent:prune-context`

**Files:** `src/main/ai/context-pruning.ts`, `src/main/ipc/channels.ts`

---

### Task 6: Cost Dashboard Backend ✅
- [x] Create `usage-dashboard.ts` handler
- [x] Implement `DashboardData` interface
- [x] Aggregate spend by time range (session/today/week/month)
- [x] Aggregate by provider/model
- [x] Collect pricing reference
- [x] Add quota tracking (placeholder)
- [x] Add IPC channel: `usage:dashboard-data`
- [x] Register handler in `ipc/index.ts`

**Files:** `src/main/ipc/handlers/usage-dashboard.ts`, `src/main/ipc/channels.ts`, `src/main/ipc/index.ts`

---

### Task 7: UI Integration Guidance ✅
- [x] Create UI integration guide (TASK_7_UI_INTEGRATION.ts)
- [x] Document React component requirements
- [x] Specify cost badge styling
- [x] Define real-time update flow
- [x] Note integration points in existing code

**Files:** `src/main/ai/TASK_7_UI_INTEGRATION.ts`

---

### Task 8: Tool Cost Gating ✅
- [x] Create `tool-cost-gates.ts` module
- [x] Implement `estimateToolCost()` function
- [x] Define costs for tools: webSearch, analyzeImage, indexPage, etc.
- [x] Implement approval gating logic

**Files:** `src/main/ai/tool-cost-gates.ts`

---

### Task 9: Subagent Budget Allocation ✅
- [x] Create `subagent-budget.ts` module
- [x] Implement `allocateSubagentBudget()` (fair division)
- [x] Reserve 20% for parent process
- [x] Implement `isSubagentBudgetExhausted()` (95% threshold)
- [x] Document subagent list (focusPlan, studioEdit, etc.)

**Files:** `src/main/ai/subagent-budget.ts`

---

### Task 10: Diagnostics Backend ✅
- [x] Create `context-diagnostics.ts` handler
- [x] Implement `ContextDiagnosticsData` interface
- [x] Add IPC channel: `diagnostics:context-state`
- [x] Collect: current state, pruning history, trends, warnings

**Files:** `src/main/ipc/handlers/context-diagnostics.ts`

---

## 📊 Files Summary

**New Files Created (9):**
1. `src/main/db/token-usage.ts` (200 lines)
2. `src/main/ai/usage-capture.ts` (140 lines)
3. `src/main/ai/context-checker.ts` (155 lines)
4. `src/main/ai/context-pruning.ts` (174 lines)
5. `src/main/ai/tool-cost-gates.ts` (60 lines)
6. `src/main/ai/subagent-budget.ts` (57 lines)
7. `src/main/ipc/handlers/usage-dashboard.ts` (130 lines)
8. `src/main/ipc/handlers/context-diagnostics.ts` (77 lines)
9. `src/main/ai/TASK_7_UI_INTEGRATION.ts` (85 lines)

**Files Modified (5):**
1. `src/main/db/schema.ts` (+70 lines: 3 tables + indexes)
2. `src/main/ai/registry.ts` (+150 lines: modelContextWindows)
3. `src/main/ipc/handlers/agent-chat.ts` (+40 lines: usage capture + context check)
4. `src/main/ipc/channels.ts` (+60 lines: 5 new channels)
5. `src/main/ipc/index.ts` (+2 lines: import + registration)

**Documentation:**
- `TOKEN_CONTEXT_MGMT_SUMMARY.md` (complete architecture + reference)
- `IMPLEMENTATION_CHECKLIST.md` (this file)

**Total Lines Added:** ~1,400+ lines of production code

---

## 🚀 Next Steps (UI/Renderer)

### Task 7: React Components
- [ ] Extend `UIMessage` type with `usage` field
- [ ] Create cost badge component
- [ ] Update chat message bubble to display badge
- [ ] Update chat header to show session total
- [ ] Wire up `usage:dashboard-data` IPC call
- [ ] Add Settings tab: "AI & Usage"
- [ ] Real-time updates after each turn

### Integration Points
- `hooks/use-agent-chat.ts`: Inject usage into message
- `components/chat/MessageBubble.tsx`: Render badge
- `components/chat/ChatHeader.tsx`: Show session total
- `pages/Chat.tsx`: Fetch and display dashboard data
- `pages/Settings.tsx`: Add "AI & Usage" tab

---

## ✨ Key Features

### Context Awareness
- Pre-flight estimation before every turn
- Early warning (80%) + critical block (95%)
- Prevents silent failures mid-conversation

### Cost Transparency
- Real-time token tracking per turn
- Cost badge on every message
- Session total + time-based rollups
- By provider, by model, by agent

### Intelligent Compression
- Sliding-window pruning when >80% full
- Preserves recent intent + tool results
- Zero-cost (FIFO) or LLM-based (placeholder)

### Fair Budgeting
- Subagents inherit parent's remaining budget
- Equal allocation across concurrent agents
- Early exit at 95% threshold

### Diagnostics
- Pruning history timeline
- 30-day cost trends
- Model spec reference
- Budget alerts & warnings

---

## 🔍 Testing Checklist

- [ ] Database: Verify token_usage table created
- [ ] Usage capture: Stream a turn → check record
- [ ] Context check: 95%+ full → verify critical event
- [ ] Pruning: Call agent:prune-context → verify messages removed
- [ ] Dashboard: Call usage:dashboard-data → verify aggregation
- [ ] Cost gating: Trigger webSearch → verify approval dialog
- [ ] Subagent: Run copilot → verify budget allocation
- [ ] Diagnostics: Call diagnostics:context-state → verify data

---

## 📝 Notes

- All database changes are idempotent (migration-safe)
- All APIs normalize Anthropic cache tokens (AI SDK v6 bug)
- Conservative token estimates (1 token ≈ 4 chars + 10% overhead)
- Free tier costs hardcoded; can be overridden from DB
- Context windows from registry; fallback to hardcoded if unknown

---

**Status: BACKEND COMPLETE** ✅  
**Status: AWAITING UI IMPLEMENTATION** ⏳  
**Next Review: After React component integration**
