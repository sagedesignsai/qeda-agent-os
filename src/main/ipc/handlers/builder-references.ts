/**
 * ipc/handlers/builder-references.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Attach a reference image to an Architect builder session.
 *
 * The file is copied into the session workspace so the agent and the vision
 * critic can read it even if the user moves the original. The renderer gets a
 * data URL for the thumbnail; the path never enters the Motion project bundle.
 */

import { randomBytes } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { app, dialog, ipcMain, nativeImage } from 'electron';

import type { BuilderReference } from '../../../lib/builder/references';
import { builderReferenceStore } from '../../builder-references-store.js';

const IMAGE_EXTENSIONS = ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp'];

function mimeFor(extension: string): string {
  switch (extension.toLowerCase()) {
    case 'jpg':
    case 'jpeg':
      return 'image/jpeg';
    case 'webp':
      return 'image/webp';
    case 'gif':
      return 'image/gif';
    case 'bmp':
      return 'image/bmp';
    default:
      return 'image/png';
  }
}

function safeSessionId(value: unknown): string {
  const raw = typeof value === 'string' ? value : 'default';
  return raw.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120) || 'default';
}

function safeName(value: string): string {
  return value.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120) || 'reference';
}

export function registerBuilderReferenceHandlers(): void {
  ipcMain.handle(
    'model-builder:pick-reference',
    async (
      _event,
      input: { sessionId?: string } | undefined,
    ): Promise<{ reference: BuilderReference | null; error?: string }> => {
      try {
        const result = await dialog.showOpenDialog({
          title: 'Attach reference image',
          properties: ['openFile'],
          filters: [
            { name: 'Images', extensions: IMAGE_EXTENSIONS },
            { name: 'All files', extensions: ['*'] },
          ],
        });
        if (result.canceled || result.filePaths.length === 0) {
          return { reference: null };
        }
        const sourcePath = result.filePaths[0];
        const sourceStat = await fs.stat(sourcePath);
        if (sourceStat.size > 25 * 1024 * 1024) {
          return {
            reference: null,
            error: 'Reference image is larger than 25 MB. Downscale it first.',
          };
        }
        const extension = path.extname(sourcePath).replace(/^\./, '') || 'png';
        const sessionId = safeSessionId(input?.sessionId);
        const directory = path.join(
          app.getPath('userData'),
          'model-builder',
          sessionId,
          'references',
        );
        await fs.mkdir(directory, { recursive: true });
        const id = `ref-${Date.now()}-${randomBytes(3).toString('hex')}`;
        const filename = `${id}-${safeName(path.basename(sourcePath, path.extname(sourcePath)))}.${extension}`;
        const targetPath = path.join(directory, filename);
        await fs.copyFile(sourcePath, targetPath);
        const bytes = await fs.readFile(targetPath);
        const image = nativeImage.createFromPath(targetPath);
        const size = image.isEmpty() ? { width: 0, height: 0 } : image.getSize();
        const reference: BuilderReference = {
          id,
          name: path.basename(sourcePath),
          path: targetPath,
          url: `data:${mimeFor(extension)};base64,${bytes.toString('base64')}`,
          mimeType: mimeFor(extension),
          width: size.width || undefined,
          height: size.height || undefined,
          createdAt: new Date().toISOString(),
        };
        builderReferenceStore.set(sessionId, reference);
        return { reference };
      } catch (error) {
        return {
          reference: null,
          error: error instanceof Error ? error.message : String(error),
        };
      }
    },
  );
}