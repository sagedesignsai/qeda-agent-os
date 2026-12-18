/**
 * ai/skills.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * User-managed, instruction-only Agent Skills for Qeda copilots.
 *
 * Built-in packages ship read-only under appPath/skills/builtin; user packages
 * live in userData/skills. The service confines resource reads to a package root
 * and deliberately does not execute scripts shipped inside a skill.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { app } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { tool } from 'ai';
import { z } from 'zod';

export const SKILL_COPILOTS = [
  'chat-research',
  'trace',
  'motion',
  'studio-edit',
  'studio-showcase',
] as const;
export type SkillCopilot = (typeof SKILL_COPILOTS)[number];

export interface SkillSummary {
  id: string;
  name: string;
  description: string;
  enabled: boolean;
  copilots: SkillCopilot[];
  files: string[];
  source: 'builtin' | 'user';
}

export interface SkillPackage extends SkillSummary {
  skillMarkdown: string;
  sourceMarkdown: string;
}

const safeId = (id: string) => /^[a-z0-9][a-z0-9-]{0,63}$/.test(id);
const skillRoot = () => path.join(app.getPath('userData'), 'skills');
const builtinRoot = () =>
  path.join(typeof app.getAppPath === 'function' ? app.getAppPath() : process.cwd(), 'skills', 'builtin');

function packageRoot(id: string, source: SkillSummary['source']): string {
  return path.join(source === 'builtin' ? builtinRoot() : skillRoot(), id);
}

function parseSkill(id: string, source: SkillSummary['source'] = 'user'): SkillPackage {
  if (!safeId(id)) throw new Error('Skill id must be lowercase kebab-case.');
  const root = packageRoot(id, source);
  const file = path.join(root, 'SKILL.md');
  const markdown = fs.readFileSync(file, 'utf8');
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(markdown);
  if (!match) throw new Error('SKILL.md must start with YAML frontmatter.');
  const field = (key: string) => {
    const raw = new RegExp(`^${key}:\\s*(.*?)\\s*$`, 'm').exec(match[1])?.[1];
    return raw?.replace(/^(["'])(.*)\1$/, '$2').trim();
  };
  const name = field('name');
  const description = field('description');
  if (!name || !description) throw new Error('Skill frontmatter needs name and description.');
  const metadataPath = path.join(root, 'qeda.json');
  let metadata: { enabled?: boolean; copilots?: SkillCopilot[] } = {};
  if (fs.existsSync(metadataPath)) metadata = JSON.parse(fs.readFileSync(metadataPath, 'utf8'));
  const files = listFiles(root).filter((relative) => relative !== 'qeda.json');
  return {
    id,
    source,
    name,
    description,
    enabled: metadata.enabled !== false,
    copilots: (metadata.copilots ?? []).filter((x): x is SkillCopilot =>
      (SKILL_COPILOTS as readonly string[]).includes(x),
    ),
    files,
    skillMarkdown: match[2].trim(),
    sourceMarkdown: markdown,
  };
}

function listFiles(root: string, current = root): string[] {
  return fs.readdirSync(current, { withFileTypes: true }).flatMap((entry) => {
    if (entry.name.startsWith('.') || entry.isSymbolicLink()) return [];
    const full = path.join(current, entry.name);
    return entry.isDirectory()
      ? listFiles(root, full)
      : [path.relative(root, full).split(path.sep).join('/')];
  });
}

export function listSkills(): SkillSummary[] {
  const root = skillRoot();
  fs.mkdirSync(root, { recursive: true });
  const listAt = (dir: string, source: SkillSummary['source']) =>
    (fs.existsSync(dir) ? fs.readdirSync(dir, { withFileTypes: true }) : [])
      .filter((entry) => entry.isDirectory() && !entry.isSymbolicLink() && safeId(entry.name))
      .flatMap((entry) => {
        try {
          const { skillMarkdown: _body, sourceMarkdown: _source, ...summary } = parseSkill(entry.name, source);
          return [summary];
        } catch {
          return [];
        }
      });
  const builtins = listAt(builtinRoot(), 'builtin');
  const builtinIds = new Set(builtins.map((skill) => skill.id));
  return [...builtins, ...listAt(root, 'user').filter((skill) => !builtinIds.has(skill.id))];
}

export function getSkill(id: string): SkillPackage {
  const builtin = path.join(builtinRoot(), id, 'SKILL.md');
  return fs.existsSync(builtin) ? parseSkill(id, 'builtin') : parseSkill(id, 'user');
}

export function saveSkill(input: {
  id: string;
  markdown: string;
  enabled?: boolean;
  copilots?: SkillCopilot[];
}): SkillSummary {
  if (!safeId(input.id)) throw new Error('Skill id must be lowercase kebab-case.');
  if (fs.existsSync(path.join(builtinRoot(), input.id, 'SKILL.md'))) {
    throw new Error('Built-in skills are read-only. Create a user copy to customize it.');
  }
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(input.markdown);
  if (!match || !/^name:\s*\S/m.test(match[1]) || !/^description:\s*\S/m.test(match[1])) {
    throw new Error('SKILL.md needs YAML frontmatter with name and description.');
  }
  const root = skillRoot();
  const dir = path.join(root, input.id);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'SKILL.md'), input.markdown, 'utf8');
  const metadata = {
    enabled: input.enabled !== false,
    copilots: (input.copilots ?? []).filter((x) =>
      (SKILL_COPILOTS as readonly string[]).includes(x),
    ),
  };
  fs.writeFileSync(path.join(dir, 'qeda.json'), JSON.stringify(metadata, null, 2) + '\n');
  const { skillMarkdown: _body, ...summary } = parseSkill(input.id);
  return summary;
}

export function saveSkillResource(id: string, relativePath: string, content: string): string[] {
  if (!safeId(id)) throw new Error('Invalid skill id.');
  if (path.isAbsolute(relativePath) || relativePath.split(/[\\/]/).some((part) => !part || part === '..' || part.startsWith('.'))) {
    throw new Error('Resource path must be a visible relative path inside the skill package.');
  }
  if (fs.existsSync(path.join(builtinRoot(), id, 'SKILL.md'))) throw new Error('Built-in skills are read-only.');
  const root = path.resolve(skillRoot(), id);
  const file = path.resolve(root, relativePath);
  if (!file.startsWith(root + path.sep) || path.basename(file) === 'SKILL.md' || path.basename(file) === 'qeda.json') {
    throw new Error('Cannot write this skill resource path.');
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const realRoot = fs.realpathSync(root) + path.sep;
  const realParent = fs.realpathSync(path.dirname(file)) + path.sep;
  if (!realParent.startsWith(realRoot)) throw new Error('Resource path escapes the skill package.');
  if (fs.existsSync(file) && fs.lstatSync(file).isSymbolicLink()) {
    throw new Error('Cannot overwrite a symbolic link.');
  }
  fs.writeFileSync(file, content, 'utf8');
  return listFiles(root).filter((entry) => entry !== 'qeda.json');
}

export function getSkillResource(id: string, relativePath: string): string {
  if (!safeId(id) || path.isAbsolute(relativePath) || relativePath.split(/[\\/]/).includes('..')) {
    throw new Error('Invalid skill resource path.');
  }
  const source = fs.existsSync(path.join(builtinRoot(), id, 'SKILL.md')) ? 'builtin' : 'user';
  const root = path.resolve(packageRoot(id, source), '.');
  const file = path.resolve(root, relativePath);
  if (!file.startsWith(root + path.sep) || !fs.existsSync(file) || fs.lstatSync(file).isSymbolicLink() || !fs.statSync(file).isFile()) {
    throw new Error('Skill resource not found.');
  }
  const realRoot = fs.realpathSync(root) + path.sep;
  if (!fs.realpathSync(file).startsWith(realRoot)) throw new Error('Resource path escapes the skill package.');
  return fs.readFileSync(file, 'utf8');
}

export function deleteSkillResource(id: string, relativePath: string): string[] {
  if (!safeId(id) || path.isAbsolute(relativePath) || relativePath.split(/[\\/]/).includes('..')) {
    throw new Error('Invalid skill resource path.');
  }
  if (fs.existsSync(path.join(builtinRoot(), id, 'SKILL.md'))) throw new Error('Built-in skills are read-only.');
  const root = path.resolve(skillRoot(), id);
  const file = path.resolve(root, relativePath);
  if (!file.startsWith(root + path.sep) || ['SKILL.md', 'qeda.json'].includes(path.basename(file))) {
    throw new Error('Cannot delete this skill resource.');
  }
  if (fs.existsSync(file) && fs.lstatSync(file).isSymbolicLink()) throw new Error('Cannot delete a symbolic link.');
  if (fs.existsSync(file) && fs.statSync(file).isFile()) fs.unlinkSync(file);
  return listFiles(root).filter((entry) => entry !== 'qeda.json');
}

export function deleteSkill(id: string): void {
  if (!safeId(id)) throw new Error('Invalid skill id.');
  if (fs.existsSync(path.join(builtinRoot(), id, 'SKILL.md'))) throw new Error('Built-in skills are read-only.');
  fs.rmSync(path.join(skillRoot(), id), { recursive: true, force: true });
}

export function skillPrompt(copilot: SkillCopilot): string {
  const available = listSkills().filter((skill) =>
    skill.enabled && skill.copilots.includes(copilot),
  );
  if (!available.length) return '';
  return `\n## Available Skills\nUse the loadSkill tool when a listed skill is relevant. Skills provide workflow guidance only; the app's contracts, tools, and approval policies remain authoritative.\n${available.map((s) => `- ${s.id}: ${s.description}`).join('\n')}\n`;
}

export function createLoadSkillTool(copilot: SkillCopilot) {
  const permitted = new Set(
    listSkills()
      .filter((skill) => skill.enabled && skill.copilots.includes(copilot))
      .map((skill) => skill.id),
  );
  return tool({
    description: 'Load an assigned skill or read one of its Markdown/resource files.',
    inputSchema: z.object({
      id: z.string(),
      resource: z.string().optional().describe('Relative file path inside the skill package.'),
    }),
    execute: async ({ id, resource }) => {
      if (!permitted.has(id)) return { error: 'Skill is not enabled for this copilot.' };
      const skill = getSkill(id);
      if (!resource) return { id, name: skill.name, content: skill.skillMarkdown };
      if (path.isAbsolute(resource) || resource.split(/[\\/]/).includes('..')) {
        return { error: 'Resource path must stay inside the skill package.' };
      }
      const packageDir = packageRoot(id, getSkill(id).source);
      const file = path.resolve(packageDir, resource);
      const root = path.resolve(packageDir) + path.sep;
      if (!file.startsWith(root) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
        return { error: 'Skill resource not found.' };
      }
      if (fs.lstatSync(file).isSymbolicLink() || !fs.realpathSync(file).startsWith(fs.realpathSync(root))) {
        return { error: 'Resource path escapes the skill package.' };
      }
      const ext = path.extname(file).toLowerCase();
      if (!['.md', '.txt', '.json', '.svg', '.html', '.css', '.js', '.ts', '.yaml', '.yml'].includes(ext)) {
        return { error: 'This resource type cannot be loaded as text.' };
      }
      return { id, resource, content: fs.readFileSync(file, 'utf8') };
    },
  });
}
