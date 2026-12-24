/**
 * components/studio/content/tabs/StudioMediaTab.tsx
 * ─────────────────────────────────────────────────────────────────────────────
 * Media Tab for Studio Content Panel:
 *   - External file import via native OS picker and drag-and-drop
 *   - Local media library browser & project recordings reuse
 *   - Video and audio clip cards with 1-click add and drag to timeline
 * ─────────────────────────────────────────────────────────────────────────────
 */

import React, { useState } from 'react';
import {
  UploadCloudIcon,
  VideoIcon,
  MusicIcon,
  ImageIcon,
  SearchIcon,
  FilmIcon,
  GlobeIcon,
  FolderSearchIcon,
} from 'lucide-react';
import { Input } from '@qeda/ui/input';
import { Button } from '@qeda/ui/button';
import { getStudioRendererHost } from '../../../host';
function ProjectFileBrowserDialog(props: any) {
  const Dialog = getStudioRendererHost().ProjectFileBrowserDialog;
  return <Dialog {...props} />;
}
import {
  ContentCardItem,
  type ContentItemPayload,
} from '../items/ContentCardItem';
import type { StudioTakeSummary } from '../../../../lib/studio-types';
import type { StudioMediaAsset } from '../../../../lib/types';
import { toast } from 'sonner';
function AssetSearchDialog(props: any) {
  const Dialog = getStudioRendererHost().AssetSearchDialog;
  return <Dialog {...props} />;
}
import type {
  DownloadResourceResult,
  ProjectFileSelection,
} from '@qeda/ipc-contracts';

const PROJECT_MEDIA_EXTENSIONS = [
  'png',
  'jpg',
  'jpeg',
  'webp',
  'gif',
  'svg',
  'avif',
  'bmp',
  'ico',
  'heic',
  'mp4',
  'm4v',
  'webm',
  'mov',
  'mkv',
  'avi',
  'mp3',
  'wav',
  'm4a',
  'm4b',
  'aac',
  'ogg',
  'oga',
  'flac',
  'opus',
];

interface StudioMediaTabProps {
  takes: StudioTakeSummary[];
  mediaAssets?: StudioMediaAsset[];
  onAddClip: (clip: ContentItemPayload) => void;
  onImportMediaAssets?: (assets: StudioMediaAsset[]) => Promise<void>;
  onNewRecording?: () => void;
  projectId?: string | null;
}

interface ImportedAsset {
  id: string;
  name: string;
  path: string;
  /** Project that owns the copied file, when it uses project storage. */
  projectId?: string;
  /** Web-safe derivative queued by the main process. */
  webPath?: string;
  type: 'video' | 'audio' | 'image';
  sizeBytes: number;
  durationMs: number;
}

function formatDuration(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`;
}

export function StudioMediaTab({
  takes,
  mediaAssets = [],
  onAddClip,
  onImportMediaAssets,
  onNewRecording,
  projectId,
}: StudioMediaTabProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [importedAssets, setImportedAssets] = useState<ImportedAsset[]>([]);
  const [isImporting, setIsImporting] = useState(false);
  const [isSearchModalOpen, setIsSearchModalOpen] = useState(false);
  const [projectFilesOpen, setProjectFilesOpen] = useState(false);

  /** Copy a selected/dropped/downloaded file into the project media folder. */
  const archiveFile = async (file: {
    name: string;
    path: string;
    kind: 'video' | 'audio' | 'image';
    sizeBytes?: number | null;
  }): Promise<ImportedAsset> => {
    const archived = (await window.electron.ipc.invoke<{
      path: string;
      projectId?: string;
      webPath?: string;
      sizeBytes: number;
    } | null>('studio:archive-media', {
      projectId: projectId ?? null,
      sourcePath: file.path,
      fileName: file.name,
      kind: file.kind,
    })) ?? {
      path: file.path,
      sizeBytes: file.sizeBytes ?? 0,
    };
    return {
      id: crypto.randomUUID(),
      name: file.name,
      path: archived.path,
      projectId: archived.projectId,
      webPath: archived.webPath,
      type: file.kind,
      sizeBytes: archived.sizeBytes || file.sizeBytes || 0,
      durationMs: file.kind === 'image' ? 5000 : 15000,
    };
  };

  const registerImportedAssets = async (assets: ImportedAsset[]) => {
    setImportedAssets((prev) => [
      ...assets.filter((asset) => !prev.some((entry) => entry.id === asset.id)),
      ...prev,
    ]);
    await onImportMediaAssets?.(
      assets.map((asset) => ({
        id: asset.id,
        name: asset.name,
        path: asset.path,
        projectId: asset.projectId,
        webPath: asset.webPath,
        kind: asset.type,
        durationMs: asset.durationMs,
        addedAt: Date.now(),
      })),
    );
  };

  const handleProjectFilesSelected = async (files: ProjectFileSelection[]) => {
    const importable = files.filter(
      (file): file is ProjectFileSelection & {
        kind: 'video' | 'audio' | 'image';
      } =>
        file.kind === 'video' ||
        file.kind === 'audio' ||
        file.kind === 'image',
    );
    if (importable.length === 0) return;

    try {
      const newAssets = await Promise.all(
        importable.map((file) =>
          archiveFile({
            name: file.name,
            path: file.path,
            kind: file.kind,
            sizeBytes: file.sizeBytes,
          }),
        ),
      );
      await registerImportedAssets(newAssets);
      toast.success(`Added ${newAssets.length} project media file(s)`);
    } catch (error) {
      console.error('Failed to copy project media:', error);
      toast.error('Failed to copy media into the project');
    }
  };

  const handleAssetDownloaded = async (res: DownloadResourceResult) => {
    if (!res.filePath || !res.fileName) return;
    try {
      const newAsset = await archiveFile({
        name: res.fileName,
        path: res.filePath,
        kind: 'image',
        sizeBytes: res.sizeBytes,
      });
      await registerImportedAssets([newAsset]);
    } catch (error) {
      console.error('Failed to copy downloaded media:', error);
      toast.error('Failed to copy downloaded media into the project');
    }
  };

  const handleOpenNativePicker = async () => {
    setIsImporting(true);
    try {
      const res = await window.electron.ipc.invoke<{
        canceled: boolean;
        files: Array<{
          name: string;
          path: string;
          sizeBytes: number;
          type: 'video' | 'audio' | 'image';
          projectId?: string;
          webPath?: string;
        }>;
      }>('studio:import-media', {
        ...(projectId ? { projectId } : {}),
        types: ['video', 'audio', 'image'],
      });

      if (!res.canceled && res.files.length > 0) {
        const newAssets: ImportedAsset[] = res.files.map((f) => ({
          id: crypto.randomUUID(),
          name: f.name,
          path: f.path,
          projectId: f.projectId,
          webPath: f.webPath,
          type: f.type,
          sizeBytes: f.sizeBytes,
          durationMs: f.type === 'image' ? 5000 : 15000, // Default duration
        }));

        await registerImportedAssets(newAssets);
        toast.success(`Imported ${res.files.length} media asset(s)`);
      }
    } catch {
      toast.error('Failed to import media files');
    } finally {
      setIsImporting(false);
    }
  };

  const handleDropFiles = async (e: React.DragEvent) => {
    e.preventDefault();
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      const dropped = Array.from(e.dataTransfer.files);
      try {
        const newAssets = await Promise.all(
          dropped.map((file) => {
            const ext = file.name.split('.').pop()?.toLowerCase() || '';
            let type: 'video' | 'audio' | 'image' = 'video';
            if (['mp3', 'wav', 'aac', 'ogg', 'm4a'].includes(ext)) {
              type = 'audio';
            } else if (
              ['png', 'jpg', 'jpeg', 'webp', 'gif', 'svg'].includes(ext)
            ) {
              type = 'image';
            }

            return archiveFile({
              name: file.name,
              path: (file as { path?: string }).path || file.name,
              kind: type,
              sizeBytes: file.size,
            });
          }),
        );

        await registerImportedAssets(newAssets);
        toast.success(`Imported ${dropped.length} media asset(s)`);
      } catch (error) {
        console.error('Failed to import dropped media:', error);
        toast.error('Failed to copy dropped media into the project');
      }
    }
  };

  const filteredTakes = takes.filter(
    (take) =>
      Boolean(take.videoPath) &&
      take.title.toLowerCase().includes(searchQuery.toLowerCase()),
  );

  const registeredAssets: ImportedAsset[] = [
    ...mediaAssets.map((asset) => ({
      id: asset.id,
      name: asset.name,
      path: asset.path,
      projectId: asset.projectId,
      webPath: asset.webPath,
      type: asset.kind,
      sizeBytes: 0,
      durationMs: asset.durationMs,
    })),
    ...importedAssets,
  ].filter((asset, index, all) => all.findIndex((entry) => entry.id === asset.id) === index);
  const filteredImported = registeredAssets.filter((a) =>
    a.name.toLowerCase().includes(searchQuery.toLowerCase()),
  );

  return (
    <div className="flex flex-col h-full gap-2 overflow-y-auto overflow-x-hidden pr-1">
      {/* Search Input — Prominent with Icon */}
      <div className="relative shrink-0">
        <SearchIcon className="absolute left-2 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-primary opacity-60 pointer-events-none" />
        <Input
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Search..."
          className="h-7 pl-7 pr-2 text-xs bg-primary/5 border border-primary/30 hover:border-primary/50 focus-visible:border-primary focus-visible:ring-0 focus-visible:bg-primary/10 transition-colors"
        />
      </div>

      <div className="flex shrink-0 flex-col gap-1.5">
        {/* Compact drop target keeps file import visible without taking over the panel. */}
        <div
          onDragOver={(e) => e.preventDefault()}
          onDrop={handleDropFiles}
          className="group relative flex h-11 min-w-0 items-center gap-2 rounded-md border border-dashed border-primary/50 bg-primary/5 px-2 text-left transition-colors hover:border-primary hover:bg-primary/10"
          onClick={handleOpenNativePicker}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') handleOpenNativePicker();
          }}
        >
          <div className="flex size-7 shrink-0 items-center justify-center rounded bg-primary/15 text-primary transition-colors group-hover:bg-primary/25">
            <UploadCloudIcon className="size-4" />
          </div>
          <div className="min-w-0">
            <span className="block truncate text-[11px] font-semibold text-foreground">
              {isImporting ? 'Importing…' : 'Import Media'}
            </span>
            <span className="block truncate text-[9px] text-muted-foreground">
              {projectId
                ? 'Copies into this project'
                : 'Drop files or click to browse'}
            </span>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-7 min-w-0 justify-start gap-1.5 px-2 text-[10px]"
            onClick={() => setProjectFilesOpen(true)}
            aria-label="Browse project files"
            title="Browse project files"
          >
            <FolderSearchIcon className="size-3.5 shrink-0" />
            <span className="truncate">Project files</span>
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-7 min-w-0 justify-start gap-1.5 px-2 text-[10px]"
            onClick={() => setIsSearchModalOpen(true)}
            aria-label="Search Web"
            title="Search web"
          >
            <GlobeIcon className="size-3.5 shrink-0 text-primary" />
            <span className="truncate">Search web</span>
          </Button>
        </div>
      </div>

      {/* Imported Media Section */}
      {filteredImported.length > 0 && (
        <div className="flex flex-col gap-1.5">
          <div className="text-[10px] font-bold tracking-wide uppercase text-foreground/60 px-1">
            Imported ({filteredImported.length})
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            {filteredImported.map((asset) => (
              <ContentCardItem
                key={asset.id}
                id={asset.id}
                title={asset.name}
                subtitle={
                  asset.sizeBytes > 0
                    ? `${(asset.sizeBytes / (1024 * 1024)).toFixed(1)} MB`
                    : asset.type
                }
                badge={formatDuration(asset.durationMs)}
                previewNode={
                  asset.type === 'video' ? (
                    <VideoIcon className="w-6 h-6 text-indigo-400" />
                  ) : asset.type === 'audio' ? (
                    <MusicIcon className="w-6 h-6 text-teal-400" />
                  ) : (
                    <ImageIcon className="w-6 h-6 text-amber-400" />
                  )
                }
                itemData={{
                  trackType: asset.type === 'audio' ? 'audio' : 'video',
                  name: asset.name,
                  durationMs: asset.durationMs,
                  color:
                    asset.type === 'audio'
                      ? '#0f766e'
                      : asset.type === 'image'
                        ? '#f59e0b'
                        : '#4338ca',
                  payload: {
                    mediaAssetId: asset.id,
                  },
                  mediaAsset: {
                    id: asset.id,
                    name: asset.name,
                    path: asset.path,
                    projectId: asset.projectId,
                    webPath: asset.webPath,
                    kind: asset.type,
                    durationMs: asset.durationMs,
                    addedAt: Date.now(),
                  } satisfies StudioMediaAsset,
                }}
                onAdd={onAddClip}
              />
            ))}
          </div>
        </div>
      )}

      {/* Project Recordings / Takes Section */}
      <div className="flex flex-col gap-1.5">
        <div className="text-[10px] font-bold tracking-wide uppercase text-foreground/60 px-1">
          Recordings ({filteredTakes.length})
        </div>

        {filteredTakes.length === 0 ? (
          <div className="p-2 text-center text-xs text-muted-foreground/50 border border-border/20 rounded-md">
            No recordings found.
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-1.5">
            {filteredTakes.map((take) => (
              <ContentCardItem
                key={take.id}
                id={take.id}
                title={take.title}
                subtitle={take.sourceName || take.sourceType}
                badge={formatDuration(take.durationMs)}
                previewNode={<FilmIcon className="w-6 h-6 text-primary/70" />}
                itemData={{
                  trackType: 'video',
                  name: take.title,
                  durationMs: take.durationMs,
                  color: '#3b82f6',
                  payload: {
                    mediaAssetId: take.id,
                  },
                  mediaAsset: take.videoPath ? {
                    // Match the asset the recording pipeline adds, so adding
                    // the recording twice reuses one media-pool entry.
                    id: `asset-${take.id}`,
                    name: take.title,
                    path: take.videoPath,
                    projectId: take.projectId ?? undefined,
                    kind: 'video',
                    durationMs: take.durationMs,
                    addedAt: take.createdAt,
                  } : undefined,
                }}
                onAdd={onAddClip}
              />
            ))}
          </div>
        )}
      </div>

      <AssetSearchDialog
        open={isSearchModalOpen}
        onOpenChange={setIsSearchModalOpen}
        onAssetDownloaded={handleAssetDownloaded}
      />
      {projectFilesOpen && (
        <ProjectFileBrowserDialog
          open={projectFilesOpen}
          onOpenChange={setProjectFilesOpen}
          projectId={projectId}
          mode="select"
          multiple
          accept={['image', 'video', 'audio']}
          acceptExtensions={PROJECT_MEDIA_EXTENSIONS}
          title="Add media from project files"
          confirmLabel="Add media"
          onSelect={handleProjectFilesSelected}
        />
      )}
    </div>
  );
}
