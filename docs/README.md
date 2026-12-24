# Qeda Documentation

This folder contains all project documentation organized by category.

## 📋 Quick Navigation

### Launch & Release Prep
- **CHAT_LAUNCH_SUMMARY.md** - Chat page fixes (9 issues) ready for launch
- **CHAT_PAGE_FIXES.md** - Comprehensive overview of Chat page improvements
- **CHAT_IMPLEMENTATION_COMPLETE.md** - Final status and verification
- **DOCUMENTATION_INDEX.md** - Master index of all Chat improvements

### Design & Architecture
- **AGENTS.md** - Agent architecture and design
- **MONOREPO_MIGRATION.md** - Bun workspace layout, package boundaries, and remaining migration phases
- **Implementation Plan.md** - Overall implementation roadmap
- **services-audit.md** - Services and infrastructure audit

### Feature Documentation

#### Chat & Research
- **CHAT_FIXES_REFERENCE.md** - Quick visual reference of Chat fixes
- **FEATURES_BOTH_VIEWS.md** - Feature verification across hero and active views
- **HERO_SCREEN_ENHANCEMENT.md** - Hero screen improvements and footer controls
- **WEB_ASSETS_ATTACHMENTS_ANALYSIS.md** - Web assets feature analysis

#### Workspace (Knowledge)
- **WORKSPACE_STRUCTURE_ANALYSIS.md** - Workspace page architecture and components
- **WORKSPACE_ANIMATION_ROADMAP.md** - Animation opportunities and implementation plan

#### Terminal
- **terminal-implementation.md** - Terminal module implementation details

#### Builder & Code
- **builder-v0-status.md** - Builder v0 status and roadmap
- **opencode-builder-plugin.md** - OpenCode builder plugin specs

#### Motion & Studio
- **motion-2-spec.md** - Motion 2.0 specification (240KB+)
- **motion-studio-spec.md** - Motion studio architecture
- **vibe-coding-surface.md** - Vibe coding surface design

#### Correspondence
- **correspondence-system-plan.md** - Correspondence system architecture

#### Studio
- **studio/** - Showcase agent roadmap, editing-system plans, and implementation notes

#### Vision
- **vision/VISION_SYSTEM_INDEX.md** - Entry point for the vision system specifications

#### Assets
- **assets/** - Asset reference system implementation notes

#### Reference & Protocols
- **agent-tooling-spec.md** - Agent tooling specification
- **opencode-v2-protocol.md** - OpenCode v2 protocol
- **opencode-engine.md** - OpenCode engine documentation

---

## 📂 File Structure

```
docs/
├── README.md (this file)
├── *.md (documentation files)
├── assets/ (asset system documentation)
├── studio/ (Showcase Studio documentation)
├── vision/ (vision system specifications)
├── reference-code/ (reference implementations)
├── motion-2/ (motion 2.0 related files)
└── opencode-v2-openapi.json (OpenAPI spec)
```

## 🎯 Finding What You Need

**Starting launch prep?** → `CHAT_LAUNCH_SUMMARY.md`

**Understanding architecture?** → `AGENTS.md` + `Implementation Plan.md`

**Workspace animations?** → `WORKSPACE_ANIMATION_ROADMAP.md`

**Terminal features?** → `terminal-implementation.md`

**Motion/Studio?** → `motion-2-spec.md`

**Showcase Studio implementation?** → `studio/`

**Vision system?** → `vision/VISION_SYSTEM_INDEX.md`

**Asset reference system?** → `assets/`

---

## 📝 Root Level Documentation

The following essential files remain in the project root:
- **README.md** - Main project overview
- **CHANGELOG.md** - Version history and changes
- **CODE_OF_CONDUCT.md** - Community guidelines

---

## 🔄 Documentation Standards

- Files follow Markdown format
- Sections use H1-H4 heading hierarchy
- Code examples included where relevant
- Status indicators (✅, ❌, ⚠️) used for clarity
- Links to related files included

---

## 💡 Contributing

When adding new documentation:
1. Place in `docs/` folder
2. Follow naming convention: `FEATURE_DESCRIPTION.md` or `feature-description.md`
3. Add summary section to this README
4. Update cross-references in related files

