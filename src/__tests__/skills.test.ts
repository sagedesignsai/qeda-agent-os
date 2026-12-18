jest.mock('electron', () => ({
  app: {
    getPath: () => '/tmp/qeda-skills-test',
    getAppPath: () => '/tmp/qeda-skills-test/app',
  },
}));

jest.mock('ai', () => ({ tool: (definition: unknown) => definition }));

import fs from 'node:fs';
import path from 'node:path';
import {
  createLoadSkillTool,
  deleteSkill,
  getSkill,
  getSkillResource,
  listSkills,
  saveSkill,
  saveSkillResource,
} from '../main/ai/skills';

const root = '/tmp/qeda-skills-test/skills';
const builtins = '/tmp/qeda-skills-test/app/skills/builtin';
const markdown = `---
name: Trace direction
description: Guide Trace composition planning.
---

# Trace direction

Plan the movement before editing.
`;

beforeEach(() => {
  fs.rmSync('/tmp/qeda-skills-test', { recursive: true, force: true });
});
afterAll(() => fs.rmSync('/tmp/qeda-skills-test', { recursive: true, force: true }));

describe('user-managed skills', () => {
  it('saves, lists, and loads a valid skill with scoped copilot assignment', async () => {
    saveSkill({ id: 'trace-direction', markdown, copilots: ['trace'] });
    expect(listSkills()).toEqual([
      expect.objectContaining({
        id: 'trace-direction',
        name: 'Trace direction',
        copilots: ['trace'],
        enabled: true,
      }),
    ]);
    expect(getSkill('trace-direction').skillMarkdown).toContain('Plan the movement');
    const definition = createLoadSkillTool('trace') as unknown as { execute: (input: { id: string }) => Promise<unknown> };
    await expect(definition.execute({ id: 'trace-direction' })).resolves.toEqual(
      expect.objectContaining({ id: 'trace-direction' }),
    );
    const denied = createLoadSkillTool('motion') as unknown as { execute: (input: { id: string }) => Promise<unknown> };
    await expect(denied.execute({ id: 'trace-direction' })).resolves.toEqual(
      { error: 'Skill is not enabled for this copilot.' },
    );
  });

  it('confines resources to the skill directory and does not execute scripts', () => {
    saveSkill({ id: 'trace-direction', markdown, copilots: ['trace'] });
    saveSkillResource('trace-direction', 'references/example.md', '# Example');
    expect(getSkillResource('trace-direction', 'references/example.md')).toBe('# Example');
    expect(() => saveSkillResource('trace-direction', '../outside.js', 'bad')).toThrow();
    expect(() => getSkillResource('trace-direction', '../../package.json')).toThrow();
  });

  it('rejects invalid frontmatter and ids before accepting a package', () => {
    expect(() => saveSkill({ id: '../bad', markdown })).toThrow();
    expect(() => saveSkill({ id: 'bad-skill', markdown: '# No frontmatter' })).toThrow();
    expect(fs.existsSync(path.join(root, 'bad-skill', 'SKILL.md'))).toBe(false);
  });

  it('deletes a skill package', () => {
    saveSkill({ id: 'trace-direction', markdown });
    deleteSkill('trace-direction');
    expect(listSkills()).toEqual([]);
  });

  it('discovers built-ins read-only and still allows loading their references', async () => {
    const dir = path.join(builtins, 'qeda-starter');
    fs.mkdirSync(path.join(dir, 'references'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'SKILL.md'), markdown);
    fs.writeFileSync(path.join(dir, 'qeda.json'), JSON.stringify({
      enabled: true,
      copilots: ['trace'],
    }));
    fs.writeFileSync(path.join(dir, 'references', 'guide.md'), 'guide text');
    expect(listSkills()).toEqual([
      expect.objectContaining({ id: 'qeda-starter', source: 'builtin' }),
    ]);
    expect(getSkillResource('qeda-starter', 'references/guide.md')).toBe('guide text');
    expect(() => saveSkill({ id: 'qeda-starter', markdown })).toThrow(/read-only/);
    const definition = createLoadSkillTool('trace') as unknown as { execute: (input: { id: string; resource?: string }) => Promise<unknown> };
    await expect(definition.execute({ id: 'qeda-starter', resource: 'references/guide.md' })).resolves.toEqual(
      expect.objectContaining({ content: 'guide text' }),
    );
  });
});
