/**
 * ai/app-knowledge.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * The Application Knowledgebase: one structured record per product surface.
 *
 * Why this exists
 * ───────────────
 * Chat is Qeda's front door, so it has to answer "what can this app do, and
 * where do I do it?" — the question no domain tool can answer, because every
 * domain capability tool (`getStudioCapability`, `getMotionCapability`, …)
 * describes HOW to work inside a workspace, not WHAT the app is or WHICH
 * workspace owns a job.
 *
 * Before this module that knowledge lived in three drifting places: the README
 * module table, `docs/copilots/tool-registry.md`, and prose baked into the
 * agent prompt. Prose in a prompt cannot be checked, so it went stale.
 *
 * This is structured data instead: one array, consumed by
 *   • `renderAppOverview()` — the compact map in the chat system prompt,
 *   • `queryAppKnowledge` / `getModuleDetails` (tools/app-knowledge.ts),
 *   • `KNOWN_ROUTES` in tools/navigation.ts, so the route list has one source.
 *
 * And it is enforced by `__tests__/app-knowledge.test.ts`, which fails when
 * `renderer/routes.tsx` grows a route with no record — the same fail-closed
 * pattern the tool policy map uses. A new surface must be described here before
 * Chat can talk about it.
 *
 * Deliberately free of `electron`, `ai` and db imports: it is data plus pure
 * functions, so both the main process and tests can load it anywhere.
 * ─────────────────────────────────────────────────────────────────────────────
 */

export interface AppModule {
  /** Stable id, also the lookup key for `getModuleDetails`. */
  id: string;
  name: string;
  /** One sentence: what this surface is FOR. Rendered into the prompt. */
  purpose: string;
  /** Canonical route, always leading with "/". Sub-routes append an id. */
  route: string;
  /** The things a user ends up with after working here. */
  primaryArtifacts: string[];
  /** Where a user starts inside the surface. */
  entryPoints: string[];
  canDo: string[];
  /** Hard limits — what this surface does not do, and who does it instead. */
  cannotDo: string[];
  relatedModules: string[];
  /** Retrieval vocabulary. Not rendered; used to score queries. */
  keywords: string[];
  /** Read-only deep-knowledge tool for this domain, when one exists. */
  capabilityTool?: string;
  /** Chat delegation tool that hands the job to this surface's copilot. */
  delegateTool?: string;
}

/**
 * Non-module routes: infrastructure pages with no product story of their own.
 * Listed here so the coverage test can tell "deliberately undocumented" from
 * "someone added a workspace and forgot the knowledgebase".
 *
 * `ai-usage` and `diagnostics` are children of `/tools`, not standalone pages.
 */
export const NON_MODULE_ROUTES = ['onboarding', 'tools', 'ai-usage', 'diagnostics'] as const;

export const APP_MODULES: readonly AppModule[] = [
  {
    id: 'tasks',
    name: 'Tasks',
    purpose:
      "The daily doing surface: today's scheduled blocks plus the one task worth starting next.",
    route: '/tasks',
    primaryArtifacts: ['tasks', 'subtasks / steps', 'scheduled blocks'],
    entryPoints: [
      'The board — backlog, active, done',
      'Today view with time blocks',
      'Start button on the recommended task',
      'Focus Copilot panel',
    ],
    canDo: [
      'Create and break down tasks, with steps and priorities',
      'Schedule work into time blocks and move them',
      'Complete, reschedule or reassign a task',
      'Delegate multi-step planning to the Focus Copilot',
      'Hand a task to a terminal session',
    ],
    cannotDo: [
      'Edit video, documents, models or music — it schedules that work, other workspaces do it',
      'Run autonomous multi-task sessions (that is the operator, not this page)',
    ],
    relatedModules: ['projects', 'chat', 'terminal'],
    keywords: [
      'task', 'todo', 'to-do', 'plan', 'planning', 'schedule', 'block', 'today',
      'focus', 'priority', 'deadline', 'breakdown', 'steps', 'backlog',
    ],
    delegateTool: 'focusPlan',
  },
  {
    id: 'projects',
    name: 'Projects',
    purpose:
      'The container for a body of work: its outcome, deadline, repo, and every artifact filed under it.',
    route: '/projects',
    primaryArtifacts: ['projects', 'project rollups', 'linked repositories'],
    entryPoints: [
      'Projects index',
      'Project detail page (outcome, deadline, rollup)',
      'Project switcher / active-project scope',
    ],
    canDo: [
      'Create a project with an outcome, deadline and optional repo path',
      'See task progress, overdue work and linked resources',
      'Scope chat, tasks and agents to one project',
    ],
    cannotDo: [
      'Store the work product itself — takes, documents, pages and scenes belong to their workspaces and merely reference the project',
    ],
    relatedModules: ['tasks', 'workspace', 'documents', 'studio', 'builder'],
    keywords: [
      'project', 'workspace scope', 'outcome', 'deadline', 'rollup', 'repo',
      'initiative', 'engagement', 'client',
    ],
  },
  {
    id: 'chat',
    name: 'Chat & Research',
    purpose:
      'The front door: questions about Qeda, grounded answers about your own work, research, and starting anything.',
    route: '/chat',
    primaryArtifacts: [
      'research runs (sources + evidence + report)',
      'notebooks and pages',
      'drafted documents',
      'tasks and projects',
      'illustrations',
    ],
    entryPoints: [
      'New chat / conversation rail',
      'Context picker (bind to a page, notebook or task)',
      'Research tab on a notebook or page',
      'Generate notebook',
    ],
    canDo: [
      'Explain what Qeda is, which workspace owns a job, and how to start there',
      'Deep research with an auditable trail of sources and cited evidence',
      'Generate multi-page researched notebooks and knowledge pages',
      'Draft block-structured documents in Document Studio',
      'Create tasks, projects and research runs, filed to the active project',
      'Delegate deeper domain work to the specialist copilots',
    ],
    cannotDo: [
      'Edit a Studio take, Motion scene, Trace animation, Music playlist or Presence batch directly',
      'Run shell commands, write arbitrary files, drive the mouse or automate a browser',
    ],
    relatedModules: ['workspace', 'documents', 'tasks', 'projects'],
    keywords: [
      'chat', 'ask', 'question', 'research', 'report', 'explain', 'help', 'how do i',
      'what is qeda', 'where do i', 'notebook', 'sources', 'citations', 'guide',
    ],
  },
  {
    id: 'workspace',
    name: 'Workspace (Notebooks)',
    purpose:
      'The knowledge base: notebooks of markdown pages that everything else can cite and file into.',
    route: '/workspace',
    primaryArtifacts: ['notebooks', 'pages', 'page tags', 'page versions'],
    entryPoints: [
      'Notebooks index',
      'Notebook page tree',
      'Page editor and info panel',
      'Research tab on a page',
    ],
    canDo: [
      'Write and organise durable knowledge as notebooks and pages',
      'Link pages with [[wiki links]] and browse backlinks',
      'File a completed research report as a real page',
      'Index pages for semantic search',
    ],
    cannotDo: [
      'Produce formatted long-form deliverables — that is Document Studio',
      'Store video, code or 3D scenes',
    ],
    relatedModules: ['chat', 'documents', 'projects'],
    keywords: [
      'notebook', 'page', 'knowledge', 'notes', 'wiki', 'markdown', 'write',
      'documentation', 'notes app', 'link', 'backlink',
    ],
  },
  {
    id: 'documents',
    name: 'Document Studio',
    purpose:
      'Block-structured documents — agreements, memos, proposals, reports — that read as finished artifacts.',
    route: '/documents',
    primaryArtifacts: ['documents', 'blocks (headings, tables, callouts, metrics…)'],
    entryPoints: [
      'Documents index',
      'Document editor',
      'Document Drafter copilot',
      'Templates',
    ],
    canDo: [
      'Draft documents from a real block catalog (tables, callouts, columns, metrics)',
      'Edit a single named block, or append and insert blocks',
      'Read a document outline and file it under a project',
    ],
    cannotDo: [
      'Export, download, email or e-sign a document',
      'Produce slide decks or videos',
    ],
    relatedModules: ['chat', 'projects', 'workspace'],
    keywords: [
      'document', 'draft', 'contract', 'agreement', 'memo', 'letter', 'proposal',
      'policy', 'report', 'doc', 'template', 'nda',
    ],
    capabilityTool: 'getDocumentCapability',
  },
  {
    id: 'studio',
    name: 'Showcase Studio',
    purpose:
      'Turns screen recordings into polished product demos and marketing clips.',
    route: '/studio',
    primaryArtifacts: [
      'takes (recordings)',
      'multi-track compositions',
      'kinetic zooms, cuts, captions, effects',
      'social kits',
    ],
    entryPoints: [
      'Studio index (takes)',
      'Take editor / timeline',
      'Composition editor',
      'Studio Copilot panel',
    ],
    canDo: [
      'Record or import a screen capture',
      'Cut dead air, add kinetic zooms and burned-in captions',
      'Compose multiple tracks with effects, masks and LUTs',
      'Generate a marketing kit from a take',
    ],
    cannotDo: [
      'Author 3D scenes or vector animations (Motion and Trace do that)',
      'Publish or upload to a platform',
    ],
    relatedModules: ['motion', 'trace', 'projects'],
    keywords: [
      'video', 'demo', 'recording', 'take', 'zoom', 'caption', 'subtitle', 'trim',
      'cut', 'timeline', 'clip', 'screen capture', 'walkthrough', 'showcase',
    ],
    capabilityTool: 'getStudioCapability',
    delegateTool: 'studioEdit',
  },
  {
    id: 'motion',
    name: 'Motion',
    purpose: '3D product showcases: models, environments, cameras and keyframed animation.',
    route: '/motion',
    primaryArtifacts: ['3D projects', 'GLTF scenes', 'camera moves', 'keyframes'],
    entryPoints: ['Motion browser', 'Scene editor', 'Motion Copilot panel'],
    canDo: [
      'Place GLTF models in a lit 3D scene',
      'Animate cameras, lights and transforms with keyframes',
      'Render a product showcase clip',
    ],
    cannotDo: [
      'Edit 2D vector artwork or vector animation (Trace does that)',
      'Trim or caption an existing screen recording (Studio does that)',
    ],
    relatedModules: ['trace', 'studio', 'projects'],
    keywords: [
      '3d', 'model', 'gltf', 'scene', 'camera', 'product showcase', 'render',
      'environment', 'lighting', 'keyframe',
    ],
    capabilityTool: 'getMotionCapability',
    delegateTool: 'motionEdit',
  },
  {
    id: 'trace',
    name: 'Trace',
    purpose: '2D vector animation: SVG elements and keyframe tracks, for motion graphics and stingers.',
    route: '/trace',
    primaryArtifacts: ['Trace projects', 'SVG elements', 'animation timelines'],
    entryPoints: ['Trace browser', 'Timeline editor', 'Trace Copilot panel'],
    canDo: [
      'Compose vector shapes, text and logos',
      'Animate properties along a keyframe timeline',
      'Preview and export a vector animation',
    ],
    cannotDo: [
      'Build 3D scenes (Motion does that)',
      'Edit live-action recordings (Studio does that)',
    ],
    relatedModules: ['motion', 'studio', 'projects'],
    keywords: [
      'svg', 'vector', 'animation', 'motion graphic', 'logo', 'stinger', 'shape',
      'keyframe', '2d', 'lottie',
    ],
    delegateTool: 'traceEdit',
  },
  {
    id: 'builder',
    name: 'Builder',
    purpose: 'The code workspace: architect, scaffold and run an application with an agent.',
    route: '/builder',
    primaryArtifacts: ['code projects', 'scaffolded apps', 'running dev servers'],
    entryPoints: ['Builder workspace', 'Project architect', 'Live preview'],
    canDo: [
      'Draft an architecture and scaffold a project',
      'Read and modify the linked repository through the repo tools',
      'Run and preview the app',
    ],
    cannotDo: [
      'Write general prose documents or knowledge pages',
      'Produce video or 3D assets',
    ],
    relatedModules: ['projects', 'terminal'],
    keywords: [
      'code', 'build', 'app', 'scaffold', 'repo', 'repository', 'architect',
      'develop', 'program', 'software', 'preview',
    ],
  },
  {
    id: 'music',
    name: 'SoundLab',
    purpose: 'Music sessions and playlists: procedural tracks, keys, tempo and focus sets.',
    route: '/music',
    primaryArtifacts: ['playlists', 'music sessions', 'procedural scores'],
    entryPoints: ['Music index', 'Session editor', 'Music Copilot panel'],
    canDo: [
      'Build a playlist or focus set by mood and energy',
      'Compose procedural tracks with tempo and key',
      'Attach a score to a Studio take',
    ],
    cannotDo: [
      'Master or publish audio to a streaming service',
      'Narrate or transcribe speech (chat can)',
    ],
    relatedModules: ['studio', 'presence', 'projects'],
    keywords: [
      'music', 'audio', 'sound', 'playlist', 'track', 'bpm', 'key', 'score',
      'song', 'focus set', 'soundlab',
    ],
    capabilityTool: 'getMusicCapability',
  },
  {
    id: 'presence',
    name: 'Presence',
    purpose: 'Social presence: content batches, post drafts and platform-specific strategy.',
    route: '/presence',
    primaryArtifacts: ['presence batches', 'post drafts', 'platform plans'],
    entryPoints: ['Presence page', 'Batch detail', 'Presence Copilot panel'],
    canDo: [
      'Plan a content batch across platforms',
      'Draft post variants and connection ideas',
      'Track streaks and cadence',
    ],
    cannotDo: [
      'Publish or schedule a post to a live account',
      'Record or edit the media a post links to',
    ],
    relatedModules: ['studio', 'music', 'projects'],
    keywords: [
      'social', 'post', 'content', 'linkedin', 'twitter', 'x', 'presence',
      'batch', 'audience', 'streak', 'marketing',
    ],
    delegateTool: 'presenceCoach',
  },
  {
    id: 'terminal',
    name: 'Terminal',
    purpose: 'Agent-driven terminal sessions with a stated goal, so shell work is visible and reviewable.',
    route: '/terminal',
    primaryArtifacts: ['terminal sessions', 'command transcripts'],
    entryPoints: ['Terminal index', 'Live session view'],
    canDo: [
      'Open a session with a goal and let an agent work in it',
      'Review the command history and results',
      'Attach a session to a project',
    ],
    cannotDo: [
      'Invent project context — a session inherits the project it was opened in',
      'Replace the code workspace (Builder) for structured edits',
    ],
    relatedModules: ['builder', 'tasks', 'projects'],
    keywords: [
      'terminal', 'shell', 'command', 'cli', 'bash', 'run', 'script', 'git',
    ],
  },
  {
    id: 'offline-ai',
    name: 'Offline AI',
    purpose: 'Local, private inference with in-app models when a cloud provider is unavailable or unwanted.',
    route: '/offline-ai',
    primaryArtifacts: ['downloaded local models', 'local chat sessions'],
    entryPoints: ['Offline AI page', 'Model manager'],
    canDo: [
      'Download and run a local Transformers.js model',
      'Chat without a provider key or network call',
      'Serve as the fallback when cloud providers fail',
    ],
    cannotDo: [
      'Run the full tool loop as reliably as a hosted model',
      'Produce high-fidelity research or long notebooks',
    ],
    relatedModules: ['chat'],
    keywords: [
      'offline', 'local', 'private', 'model', 'transformers', 'no internet',
      'on-device', 'llm',
    ],
  },
];

/** Every documented route, in declaration order. Used by navigation tools. */
export const APP_MODULE_ROUTES: readonly string[] = APP_MODULES.map((m) => m.route);

const BY_ID = new Map(APP_MODULES.map((m) => [m.id, m]));

export function getAppModule(id: string): AppModule | undefined {
  return BY_ID.get(id.trim().toLowerCase());
}

/** Resolve a module by id, route, or a loose name match ("showcase studio"). */
export function findAppModule(ref: string): AppModule | undefined {
  // Accept "studio", "/studio" and "Showcase Studio" — the model writes all three.
  const raw = ref.trim().toLowerCase().replace(/^\/+/, '');
  if (!raw) return undefined;
  const direct = BY_ID.get(raw);
  if (direct) return direct;
  const byRoute = APP_MODULES.find((m) => m.route.slice(1) === raw);
  if (byRoute) return byRoute;
  return APP_MODULES.find(
    (m) => m.name.toLowerCase().includes(raw) || raw.includes(m.name.toLowerCase()),
  );
}

export interface AppKnowledgeMatch {
  id: string;
  name: string;
  purpose: string;
  route: string;
  canDo: string[];
  cannotDo: string[];
  delegateTool?: string;
  capabilityTool?: string;
  /** Why this module matched, so the model can explain the pick. */
  matchedOn: string[];
}

export interface AppKnowledgeAnswer {
  query: string;
  matched: boolean;
  modules: AppKnowledgeMatch[];
  /** The single sentence Chat should act on: go here, then do this. */
  nextStep: string;
  /** Ids Chat can feed back into getModuleDetails. */
  allModuleIds: string[];
}

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'how', 'can', 'you', 'what', 'where', 'which', 'does',
  'with', 'this', 'that', 'there', 'from', 'into', 'about', 'make', 'get',
  'need', 'want', 'have', 'should', 'would', 'qeda', 'app', 'use', 'using',
]);

function tokenize(query: string): string[] {
  return query
    .toLowerCase()
    .split(/[^a-z0-9+#]+/)
    .map((t) => t.trim())
    .filter((t) => t.length > 2 && !STOP_WORDS.has(t));
}

/**
 * Score modules against a natural-language query.
 *
 * Weighting is deliberately blunt: an identifier/keyword hit means the user
 * named the thing, a purpose/canDo hit means they described the job. The id and
 * keywords win so "how do I caption a demo" lands on Studio rather than on a
 * module whose prose happens to mention captions.
 */
function score(module: AppModule, tokens: string[]): { total: number; matchedOn: string[] } {
  const matchedOn: string[] = [];
  let total = 0;

  for (const token of tokens) {
    if (module.id === token || module.route.slice(1) === token) {
      total += 6;
      matchedOn.push(module.name);
      continue;
    }
    if (module.name.toLowerCase().includes(token)) {
      total += 3;
      matchedOn.push(module.name);
      continue;
    }
    if (module.keywords.some((k) => k === token)) {
      total += 4;
      matchedOn.push(token);
      continue;
    }
    // Fuzzy only for real words: a one- or two-letter keyword ("x", "3d") must
    // match exactly, or "flux" would score a hit on the keyword "x".
    if (
      token.length > 2 &&
      module.keywords.some(
        (k) => k.length > 2 && (k.includes(token) || token.includes(k)),
      )
    ) {
      total += 2;
      matchedOn.push(token);
      continue;
    }
    if (`${module.purpose} ${module.canDo.join(' ')}`.toLowerCase().includes(token)) {
      total += 1;
      matchedOn.push(token);
    }
  }

  return { total, matchedOn: [...new Set(matchedOn)] };
}

function toMatch(module: AppModule, matchedOn: string[]): AppKnowledgeMatch {
  return {
    id: module.id,
    name: module.name,
    purpose: module.purpose,
    route: module.route,
    canDo: module.canDo.slice(0, 5),
    cannotDo: module.cannotDo,
    ...(module.delegateTool ? { delegateTool: module.delegateTool } : {}),
    ...(module.capabilityTool ? { capabilityTool: module.capabilityTool } : {}),
    matchedOn,
  };
}

/** Answer "what in Qeda does this?" with ranked modules and a next step. */
export function queryAppKnowledge(query: string): AppKnowledgeAnswer {
  const tokens = tokenize(query);
  const allModuleIds = APP_MODULES.map((m) => m.id);

  if (tokens.length === 0) {
    return {
      query,
      matched: false,
      modules: [],
      nextStep:
        'No searchable terms in that query. Ask for a capability ("captions on a demo", "draft a proposal", "3D product shot") or call getModuleDetails with a module id.',
      allModuleIds,
    };
  }

  const ranked = APP_MODULES.map((m) => ({ module: m, ...score(m, tokens) }))
    .filter((r) => r.total > 0)
    .sort((a, b) => b.total - a.total)
    .slice(0, 3);

  if (ranked.length === 0) {
    return {
      query,
      matched: false,
      modules: [],
      nextStep:
        'Nothing in the app knowledgebase matches that. Qeda covers: ' +
        `${APP_MODULES.map((m) => `${m.name} (${m.route})`).join(', ')}. ` +
        'Answer from what you know, or say plainly that Qeda has no surface for it.',
      allModuleIds,
    };
  }

  const best = ranked[0].module;
  const nextStep = best.delegateTool
    ? `Go to ${best.name} (${best.route}). For the work itself, call ${best.delegateTool} to delegate, or tell the user to open ${best.name}.`
    : best.capabilityTool
      ? `Go to ${best.name} (${best.route}). Call ${best.capabilityTool} for the specifics before describing how to do it.`
      : `Go to ${best.name} (${best.route}). ${best.purpose}`;

  return {
    query,
    matched: true,
    modules: ranked.map((r) => toMatch(r.module, r.matchedOn)),
    nextStep,
    allModuleIds,
  };
}

/**
 * The compact map injected into the chat system prompt.
 *
 * One line per module, ~13 lines total. This is why Chat needs no
 * `getAppOverview` tool call: the map costs zero steps, and `queryAppKnowledge`
 * is for the detail the map leaves out.
 */
export function renderAppOverview(): string {
  const lines = [
    '## What Qeda is',
    'Qeda is an agent OS: one workspace per kind of work, with a shared project, task and knowledge layer.',
    'You are the front door — you answer what Qeda can do, ground answers in the user\'s own work, and route them to the surface that owns the job.',
    '',
    '### Surfaces',
  ];

  for (const m of APP_MODULES) {
    const tail = m.delegateTool
      ? ` Delegate: ${m.delegateTool}.`
      : m.capabilityTool
        ? ` Detail: ${m.capabilityTool}.`
        : '';
    lines.push(`- **${m.name}** (${m.route}) — ${m.purpose}${tail}`);
  }

  lines.push(
    '',
    'For anything specific — entry points, what a surface can and cannot do, or which surface owns an odd request — call `queryAppKnowledge`, then `getModuleDetails` for the full record and live counts. Never guess app behaviour; check it.',
  );

  return lines.join('\n');
}
