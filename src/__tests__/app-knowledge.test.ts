/**
 * __tests__/app-knowledge.test.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * The Application Knowledgebase is only worth having if it cannot drift.
 *
 * Two guarantees are enforced here:
 *   1. COVERAGE — every top-level route in `renderer/routes.tsx` has either a
 *      module record or an entry in `NON_MODULE_ROUTES`. Add a workspace without
 *      describing it and this fails, which is the same fail-closed pattern the
 *      tool policy map uses.
 *   2. RETRIEVAL — the queries chat actually receives ("caption a demo", "draft
 *      an NDA", "3D product shot") land on the right surface. A capability
 *      registry nobody can search is just prose.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import fs from 'node:fs';
import path from 'node:path';
import {
  APP_MODULES,
  APP_MODULE_ROUTES,
  NON_MODULE_ROUTES,
  findAppModule,
  getAppModule,
  queryAppKnowledge,
  renderAppOverview,
} from '../main/ai/app-knowledge';

const ROUTES_SOURCE = fs.readFileSync(
  path.join(__dirname, '..', 'renderer', 'routes.tsx'),
  'utf8',
);

/**
 * Top-level route segments declared in the route tree.
 *
 * `path:` is used for every child route; index routes have no path. Segments
 * containing a param (`:sessionId`) or a nested path are sub-routes of a
 * documented module and are not modules themselves.
 */
function topLevelRoutes(): string[] {
  return [...ROUTES_SOURCE.matchAll(/path: '([^']+)'/g)]
    .map((m) => m[1])
    .filter((p) => p !== '*' && !p.includes(':') && !p.includes('/'));
}

describe('application knowledgebase coverage', () => {
  it('documents every top-level route in the route tree', () => {
    const documented = new Set([
      ...APP_MODULES.map((m) => m.route.replace(/^\//, '')),
      ...NON_MODULE_ROUTES,
    ]);

    const undeclared = topLevelRoutes().filter((route) => !documented.has(route));
    expect(undeclared).toEqual([]);
  });

  it('points every module at a route the app actually serves', () => {
    const routes = topLevelRoutes();
    for (const module of APP_MODULES) {
      expect(module.route.startsWith('/')).toBe(true);
      expect(routes).toContain(module.route.replace(/^\//, ''));
    }
  });

  it('has no orphan records for routes that no longer exist', () => {
    const routes = new Set(topLevelRoutes());
    for (const module of APP_MODULES) {
      expect(routes.has(module.route.replace(/^\//, ''))).toBe(true);
    }
  });

  it('keeps ids and routes unique', () => {
    const ids = APP_MODULES.map((m) => m.id);
    const routes = APP_MODULES.map((m) => m.route);
    expect(new Set(ids).size).toBe(ids.length);
    expect(new Set(routes).size).toBe(routes.length);
    expect(new Set(APP_MODULE_ROUTES).size).toBe(APP_MODULE_ROUTES.length);
  });

  it('describes every module with the fields a prompt and a card need', () => {
    for (const module of APP_MODULES) {
      expect(module.name.length).toBeGreaterThan(1);
      expect(module.purpose.length).toBeGreaterThan(20);
      expect(module.canDo.length).toBeGreaterThan(0);
      // A "cannot do" list is the part that stops chat from overselling a surface.
      expect(module.cannotDo.length).toBeGreaterThan(0);
      expect(module.primaryArtifacts.length).toBeGreaterThan(0);
      expect(module.entryPoints.length).toBeGreaterThan(0);
      expect(module.keywords.length).toBeGreaterThan(2);
    }
  });

  it('links related modules to real ids', () => {
    const ids = new Set(APP_MODULES.map((m) => m.id));
    for (const module of APP_MODULES) {
      for (const related of module.relatedModules) {
        expect(ids.has(related)).toBe(true);
      }
    }
  });

  it('routes handoffs to tools that chat actually holds', () => {
    // The delegate tool names are advertised in the prompt; a typo would make
    // chat promise a handoff it has no tool for. Correspondence is absent on
    // purpose: it is a copilot without its own route, so no module delegates to it.
    const delegates = APP_MODULES.flatMap((m) => (m.delegateTool ? [m.delegateTool] : []));
    expect([...delegates].sort()).toEqual(
      ['focusPlan', 'motionEdit', 'presenceCoach', 'studioEdit', 'traceEdit'].sort(),
    );
  });
});

describe('application knowledgebase retrieval', () => {
  it('sends "how do I caption a product demo" to Studio', () => {
    const answer = queryAppKnowledge('how do I caption a product demo');
    expect(answer.matched).toBe(true);
    expect(answer.modules[0].id).toBe('studio');
    expect(answer.nextStep).toContain('/studio');
  });

  it('sends "draft an NDA" to Document Studio', () => {
    const answer = queryAppKnowledge('draft an NDA');
    expect(answer.modules[0].id).toBe('documents');
  });

  it('sends "make a 3D product shot" to Motion', () => {
    const answer = queryAppKnowledge('make a 3D product shot');
    expect(answer.modules[0].id).toBe('motion');
  });

  it('sends "where do my tasks go" to Tasks', () => {
    const answer = queryAppKnowledge('where do my tasks go');
    expect(answer.modules[0].id).toBe('tasks');
    expect(answer.modules[0].canDo.length).toBeGreaterThan(0);
  });

  it('sends "what is qeda" nowhere specific but still answers', () => {
    // Identity questions are not a module lookup; the prompt's overview is the
    // answer. The tool must not invent a surface.
    const answer = queryAppKnowledge('what is qeda');
    expect(answer.allModuleIds.length).toBe(APP_MODULES.length);
  });

  it('admits when nothing matches instead of guessing', () => {
    const answer = queryAppKnowledge('quantum flux capacitor calibration');
    expect(answer.matched).toBe(false);
    expect(answer.modules).toEqual([]);
    expect(answer.nextStep).toContain('Nothing in the app knowledgebase matches');
  });

  it('handles an empty query without throwing', () => {
    const answer = queryAppKnowledge('   ');
    expect(answer.matched).toBe(false);
  });

  it('resolves modules by id, route and loose name', () => {
    expect(findAppModule('studio')?.id).toBe('studio');
    expect(findAppModule('/studio')?.id).toBe('studio');
    expect(findAppModule('Showcase Studio')?.id).toBe('studio');
    expect(findAppModule('nope')).toBeUndefined();
    expect(getAppModule('TASKS')?.id).toBe('tasks');
  });
});

describe('prompt overview', () => {
  it('names every surface with its route', () => {
    const overview = renderAppOverview();
    for (const module of APP_MODULES) {
      expect(overview).toContain(module.name);
      expect(overview).toContain(module.route);
    }
  });

  it('stays small enough to live in every chat turn', () => {
    // One line per module plus a short preamble. If this grows, the map belongs
    // behind queryAppKnowledge rather than in the prompt.
    expect(renderAppOverview().split('\n').length).toBeLessThan(APP_MODULES.length + 15);
  });

  it('tells the model to check rather than guess', () => {
    expect(renderAppOverview()).toContain('queryAppKnowledge');
  });
});
