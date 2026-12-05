/**
 * __tests__/studio-media-rehome.test.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Studio media follows its take when a project is deleted or a take changes
 * owner. These tests exercise the actual filesystem under the mocked userData
 * root, plus orphan-aware deletion inside a project.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import Database from 'better-sqlite3';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { applyMigrations, INBOX_PROJECT_ID } from '../main/db/schema';
import { useTestDatabase } from '../main/db/client';
import {
  createProject,
  deleteProjectWithOptions,
} from '../main/db/projects';
import {
  deleteStudioTake,
  getStudioTake,
  saveStudioTake,
} from '../main/db/studio-store';
import { getShowcaseProjectDir } from '../main/studio-project-media';
import { deleteOrphanedStudioTakeFiles } from '../main/studio-media-cleanup';

const USER_DATA = '/tmp/docugent-test/userData';
const createdProjects = new Set<string>();
const createdTakeIds = new Set<string>();

async function writeProjectFile(
  projectId: string,
  relativePath: string,
  contents: string,
): Promise<string> {
  const absolutePath = path.join(getShowcaseProjectDir(projectId), relativePath);
  await fs.mkdir(path.dirname(absolutePath), { recursive: true });
  await fs.writeFile(absolutePath, contents);
  return absolutePath;
}

function saveTake(
  id: string,
  projectId: string,
  mediaPath: string,
): void {
  createdTakeIds.add(id);
  saveStudioTake({
    id,
    projectId,
    title: `Take ${id}`,
    videoPath: 'recordings/recording-1.webm',
    mediaAssets: [
      {
        id: `asset-${id}`,
        name: 'Shared clip',
        path: mediaPath,
        projectId,
        kind: 'video',
        durationMs: 1000,
        addedAt: Date.now(),
      },
    ],
  });
}

describe('studio media re-homing', () => {
  let db: Database.Database;

  beforeEach(() => {
    db = new Database(':memory:');
    db.pragma('foreign_keys = ON');
    applyMigrations(db);
    useTestDatabase(db);
  });

  afterEach(async () => {
    useTestDatabase(null as unknown as Database.Database);
    db.close();

    for (const projectId of createdProjects) {
      await fs.rm(path.join(USER_DATA, 'projects', projectId), {
        recursive: true,
        force: true,
      });
    }
    createdProjects.clear();
    for (const takeId of createdTakeIds) {
      await fs.rm(path.join(USER_DATA, 'studio', takeId), {
        recursive: true,
        force: true,
      });
    }
    createdTakeIds.clear();
    await fs.rm(path.join(USER_DATA, 'projects', INBOX_PROJECT_ID), {
      recursive: true,
      force: true,
    });
  });

  it('moves a take recording and media into the Inbox on project delete', async () => {
    const project = createProject({ name: 'Rehome source' });
    createdProjects.add(project.id);

    const recording = await writeProjectFile(
      project.id,
      'recordings/recording-1.webm',
      'recording-bytes',
    );
    const media = await writeProjectFile(
      project.id,
      'media/shared.webm',
      'shared-bytes',
    );
    saveTake('take-rehome-inbox', project.id, 'media/shared.webm');

    expect(deleteProjectWithOptions(project.id, { studioTakes: 'inbox' })).toBe(
      true,
    );

    const take = getStudioTake('take-rehome-inbox');
    expect(take?.projectId).toBe(INBOX_PROJECT_ID);
    const inboxRoot = getShowcaseProjectDir(INBOX_PROJECT_ID);
    expect(take?.videoPath).toBe(
      path.join(inboxRoot, 'recordings', 'recording-1.webm'),
    );
    await expect(fs.readFile(take!.videoPath, 'utf8')).resolves.toBe(
      'recording-bytes',
    );
    await expect(fs.readFile(recording, 'utf8')).rejects.toBeTruthy();

    const assetPath = take?.mediaAssets?.[0]?.path;
    expect(assetPath).toBe(path.join(inboxRoot, 'media', 'shared.webm'));
    await expect(fs.readFile(assetPath!, 'utf8')).resolves.toBe(
      'shared-bytes',
    );
    await expect(fs.readFile(media, 'utf8')).rejects.toBeTruthy();
  });

  it('detaches a take to absolute legacy storage without losing its files', async () => {
    const project = createProject({ name: 'Detach source' });
    createdProjects.add(project.id);

    await writeProjectFile(
      project.id,
      'recordings/recording-1.webm',
      'detached-recording',
    );
    await writeProjectFile(project.id, 'media/shared.webm', 'detached-media');
    saveTake('take-detached', project.id, 'media/shared.webm');

    expect(deleteProjectWithOptions(project.id, { studioTakes: 'detach' })).toBe(
      true,
    );

    const take = getStudioTake('take-detached');
    expect(take?.projectId).toBeNull();
    expect(path.isAbsolute(take?.videoPath ?? '')).toBe(true);
    expect(take?.videoPath).toContain(path.join('studio', 'take-detached'));
    await expect(fs.readFile(take!.videoPath, 'utf8')).resolves.toBe(
      'detached-recording',
    );

    const assetPath = take?.mediaAssets?.[0]?.path;
    expect(assetPath).toBeDefined();
    expect(path.isAbsolute(assetPath!)).toBe(true);
    await expect(fs.readFile(assetPath!, 'utf8')).resolves.toBe(
      'detached-media',
    );
  });

  it('removes take rows and project files when Studio media is deleted', async () => {
    const project = createProject({ name: 'Delete source' });
    createdProjects.add(project.id);

    await writeProjectFile(project.id, 'recordings/recording-1.webm', 'bytes');
    await writeProjectFile(project.id, 'media/shared.webm', 'media');
    saveTake('take-deleted', project.id, 'media/shared.webm');

    expect(deleteProjectWithOptions(project.id, { studioTakes: 'delete' })).toBe(
      true,
    );

    expect(getStudioTake('take-deleted')).toBeNull();
    await expect(
      fs.access(getShowcaseProjectDir(project.id)),
    ).rejects.toBeTruthy();
  });

  it('deletes a take recording but keeps media another take still uses', async () => {
    const project = createProject({ name: 'Cleanup source' });
    createdProjects.add(project.id);

    const recordingOne = await writeProjectFile(
      project.id,
      'recordings/recording-1.webm',
      'one',
    );
    const recordingTwo = await writeProjectFile(
      project.id,
      'recordings/recording-2.webm',
      'two',
    );
    const sharedMedia = await writeProjectFile(
      project.id,
      'media/shared.webm',
      'shared',
    );

    saveTake('take-cleanup-one', project.id, 'media/shared.webm');
    saveStudioTake({
      id: 'take-cleanup-two',
      projectId: project.id,
      title: 'Second',
      videoPath: 'recordings/recording-2.webm',
      mediaAssets: [
        {
          id: 'asset-cleanup-two',
          name: 'Shared clip',
          path: 'media/shared.webm',
          projectId: project.id,
          kind: 'video',
          durationMs: 1000,
          addedAt: Date.now(),
        },
      ],
    });
    createdTakeIds.add('take-cleanup-two');

    const firstTake = getStudioTake('take-cleanup-one')!;
    expect(deleteStudioTake('take-cleanup-one')).toBe(true);
    await deleteOrphanedStudioTakeFiles(firstTake);

    await expect(fs.access(recordingOne)).rejects.toBeTruthy();
    await expect(fs.readFile(recordingTwo, 'utf8')).resolves.toBe('two');
    await expect(fs.readFile(sharedMedia, 'utf8')).resolves.toBe('shared');

    const secondTake = getStudioTake('take-cleanup-two')!;
    expect(deleteStudioTake('take-cleanup-two')).toBe(true);
    await deleteOrphanedStudioTakeFiles(secondTake);

    await expect(fs.access(sharedMedia)).rejects.toBeTruthy();
  });
});
