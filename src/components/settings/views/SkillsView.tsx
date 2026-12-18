/**
 * SkillsView
 * ─────────────────────────────────────────────────────────────────────────────
 * Manage instruction-only Agent Skill packages and their copilot assignments.
 * Skill files are edited as Markdown; bundled scripts are never run by Qeda.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { useCallback, useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import type { SkillCopilot, SkillPackage, SkillSummary } from '@/main/ai/skills';

const COPILOTS: { id: SkillCopilot; label: string }[] = [
  { id: 'trace', label: 'Trace' },
  { id: 'motion', label: 'Motion' },
  { id: 'studio-edit', label: 'Studio Edit' },
  { id: 'studio-showcase', label: 'Showcase Studio' },
];

const EMPTY = `---
name: New skill
description: Describe when this skill should be used.
---

# New skill

Add workflow guidance here. Qeda treats skill content as instructions and does not execute bundled scripts.
`;

export function SkillsView() {
  const [skills, setSkills] = useState<SkillSummary[]>([]);
  const [selected, setSelected] = useState<SkillPackage | null>(null);
  const [draft, setDraft] = useState(EMPTY);
  const [id, setId] = useState('');
  const [enabled, setEnabled] = useState(true);
  const [copilots, setCopilots] = useState<SkillCopilot[]>([]);
  const [resourcePath, setResourcePath] = useState('');
  const [resourceContent, setResourceContent] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const refresh = useCallback(async () => {
    const rows = await window.electron.ipc.invoke<SkillSummary[]>('skills:list');
    setSkills(Array.isArray(rows) ? rows : []);
  }, []);
  useEffect(() => { void refresh().catch((e) => setError(String(e))); }, [refresh]);

  const open = async (skillId: string) => {
    setError('');
    try {
      const skill = await window.electron.ipc.invoke<SkillPackage>('skills:get', { id: skillId });
      setSelected(skill);
      setDraft(skill.sourceMarkdown);
      setId(skill.id);
      setEnabled(skill.enabled);
      setCopilots(skill.copilots);
      setResourcePath('');
      setResourceContent('');
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  };

  const save = async () => {
    setBusy(true); setError('');
    try {
      const result = await window.electron.ipc.invoke<SkillSummary>('skills:save', {
        id: id.trim(), markdown: draft, enabled, copilots,
      });
      await refresh();
      await open(result.id);
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  };

  const create = () => {
    setSelected(null); setId(`my-skill-${skills.length + 1}`); setDraft(EMPTY);
    setEnabled(true); setCopilots([]); setError('');
  };

  const makeEditableCopy = () => {
    if (!selected || selected.source !== 'builtin') return;
    const stem = `${selected.id}-custom`;
    let copyId = stem;
    let suffix = 2;
    while (skills.some((skill) => skill.id === copyId)) copyId = `${stem}-${suffix++}`;
    setId(copyId);
    setSelected(null);
    setEnabled(true);
    setError('');
  };

  const remove = async () => {
    if (!selected) return;
    setBusy(true); setError('');
    try {
      await window.electron.ipc.invoke('skills:delete', { id: selected.id });
      setSelected(null); setDraft(EMPTY); setId(''); await refresh();
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  };

  const editResource = async (resource: string) => {
    if (!selected) return;
    setError('');
    try {
      const content = await window.electron.ipc.invoke<string>('skills:resource:get', {
        id: selected.id, path: resource,
      });
      setResourcePath(resource);
      setResourceContent(content);
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  };

  const saveResource = async () => {
    if (!selected || !resourcePath.trim()) return;
    setBusy(true); setError('');
    try {
      const files = await window.electron.ipc.invoke<string[]>('skills:resource:save', {
        id: selected.id, path: resourcePath.trim(), content: resourceContent,
      });
      setSelected({ ...selected, files });
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  };

  const removeResource = async () => {
    if (!selected || !resourcePath.trim()) return;
    setBusy(true); setError('');
    try {
      const files = await window.electron.ipc.invoke<string[]>('skills:resource:delete', {
        id: selected.id, path: resourcePath.trim(),
      });
      setSelected({ ...selected, files });
      setResourcePath('');
      setResourceContent('');
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  };

  return (
    <div className="grid min-h-[28rem] grid-cols-1 gap-4 md:grid-cols-[15rem_minmax(0,1fr)]">
      <Card className="h-fit">
        <CardHeader className="flex flex-row items-center justify-between space-y-0">
          <CardTitle className="text-sm">Skill Library</CardTitle>
          <Button size="sm" variant="outline" onClick={create}>New</Button>
        </CardHeader>
        <CardContent className="space-y-1">
          {skills.length === 0 && <p className="text-xs text-muted-foreground">No user skills yet.</p>}
          {skills.map((skill) => (
            <button key={skill.id} type="button" onClick={() => void open(skill.id)}
              className={`w-full rounded-md px-2 py-2 text-left text-sm hover:bg-accent ${selected?.id === skill.id ? 'bg-accent' : ''}`}>
              <span className="block truncate font-medium">{skill.name}</span>
              <span className="block truncate text-xs text-muted-foreground">
                {skill.source === 'builtin' ? 'Built-in · ' : ''}{skill.id}
              </span>
            </button>
          ))}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <CardTitle className="text-sm">{selected ? 'Edit Skill' : 'Create Skill'}</CardTitle>
          {selected?.source === 'builtin' && (
            <Button size="sm" variant="outline" onClick={makeEditableCopy}>Create editable copy</Button>
          )}
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-2">
            <Label htmlFor="skill-id">Package ID {selected?.source === 'builtin' && '· built-in, read-only'}</Label>
            <Input id="skill-id" value={id} readOnly={!!selected}
              onChange={(e) => setId(e.target.value)} placeholder="trace-brand-style" />
            <p className="text-xs text-muted-foreground">Lowercase letters, numbers, and hyphens. Supporting files can be added inside the skill folder.</p>
          </div>
          <div className="grid gap-2">
            <Label htmlFor="skill-markdown">SKILL.md</Label>
            <textarea id="skill-markdown" value={draft} readOnly={selected?.source === 'builtin'}
              onChange={(e) => setDraft(e.target.value)}
              spellCheck={false} className="min-h-72 w-full resize-y rounded-md border border-input bg-background p-3 font-mono text-xs" />
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={enabled} disabled={selected?.source === 'builtin'}
              onChange={(e) => setEnabled(e.target.checked)} />
            Skill enabled
          </label>
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">Available to copilots</legend>
            <div className="flex flex-wrap gap-x-4 gap-y-2">
              {COPILOTS.map((copilot) => (
                <label key={copilot.id} className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={copilots.includes(copilot.id)}
                    disabled={selected?.source === 'builtin'}
                    onChange={(e) => setCopilots((prev) => e.target.checked
                      ? [...new Set([...prev, copilot.id])]
                      : prev.filter((id) => id !== copilot.id))} />
                  {copilot.label}
                </label>
              ))}
            </div>
          </fieldset>
          {selected?.source === 'user' && (
            <div className="space-y-2 border-t border-border pt-3">
              <p className="text-sm font-medium">Supporting files</p>
              <div className="flex flex-wrap gap-2">
                {selected.files.filter((f) => f !== 'SKILL.md').map((file) => (
                  <Button key={file} size="sm" variant="outline" onClick={() => void editResource(file)}>{file}</Button>
                ))}
              </div>
              <div className="flex gap-2">
                <Input aria-label="New resource path" value={resourcePath}
                  onChange={(e) => setResourcePath(e.target.value)}
                  placeholder="references/examples.md or scripts/example.js" />
                <Button size="sm" variant="outline" onClick={() => { setResourceContent(''); }}>New file</Button>
              </div>
              {resourcePath && (
                <>
                  <textarea aria-label="Skill resource content" value={resourceContent}
                    onChange={(e) => setResourceContent(e.target.value)}
                    spellCheck={false} className="min-h-32 w-full rounded-md border border-input bg-background p-3 font-mono text-xs" />
                  <div className="flex gap-2">
                    <Button size="sm" variant="outline" disabled={busy} onClick={() => void saveResource()}>Save resource</Button>
                    {selected.files.includes(resourcePath) && (
                      <Button size="sm" variant="destructive" disabled={busy}
                        onClick={() => void removeResource()}>Delete resource</Button>
                    )}
                  </div>
                </>
              )}
              <p className="text-xs text-muted-foreground">Scripts may be stored as reference files, but Qeda does not execute them.</p>
            </div>
          )}
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <div className="flex justify-between">
            <Button variant="destructive" disabled={!selected || selected.source !== 'user' || busy}
              onClick={() => void remove()}>Delete</Button>
            {selected?.source !== 'builtin' && (
              <Button disabled={busy || !id.trim()} onClick={() => void save()}>{busy ? 'Saving…' : 'Save Skill'}</Button>
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
