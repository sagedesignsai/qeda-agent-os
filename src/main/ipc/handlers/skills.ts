/**
 * ipc/handlers/skills.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * CRUD boundary for user-managed Agent Skill packages.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { ipcMain } from 'electron';
import {
  deleteSkill,
  deleteSkillResource,
  getSkill,
  getSkillResource,
  listSkills,
  saveSkill,
  saveSkillResource,
} from '../../ai/skills.js';

export function registerSkillsHandlers(): void {
  ipcMain.handle('skills:list', () => listSkills());
  ipcMain.handle('skills:get', (_event, { id }: { id: string }) => getSkill(id));
  ipcMain.handle('skills:save', (_event, input) => saveSkill(input));
  ipcMain.handle('skills:delete', (_event, { id }: { id: string }) => deleteSkill(id));
  ipcMain.handle('skills:resource:save', (_event, input) =>
    saveSkillResource(input.id, input.path, input.content),
  );
  ipcMain.handle('skills:resource:get', (_event, input) =>
    getSkillResource(input.id, input.path),
  );
  ipcMain.handle('skills:resource:delete', (_event, input) =>
    deleteSkillResource(input.id, input.path),
  );
}
