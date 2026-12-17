/**
 * components/studio/content/StudioContentPanel.tsx
 * ─────────────────────────────────────────────────────────────────────────────
 * CapCut-inspired left library dock for Studio Editor:
 *   - Tab switcher: Media, Primitives, Programs, Text, Effects, Shapes, Audio
 *   - Direct 1-click "+" and drag-and-drop ingestion into Timeline tracks
 *   - Collapsible panel with smooth transition
 * ─────────────────────────────────────────────────────────────────────────────
 */

import React, { useState } from 'react';
import {
  BlocksIcon,
  FilmIcon,
  TypeIcon,
  SparklesIcon,
  MusicIcon,
  ShapesIcon,
  PanelLeftCloseIcon,
  PanelLeftOpenIcon,
  ChevronDownIcon,
  WorkflowIcon,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { StudioMediaTab } from './tabs/StudioMediaTab';
import { StudioTextTab } from './tabs/StudioTextTab';
import { StudioEffectsTab } from './tabs/StudioEffectsTab';
import { StudioAudioTab } from './tabs/StudioAudioTab';
import { StudioShapesTab } from './tabs/StudioShapesTab';
import { StudioPrimitivesTab } from './tabs/StudioPrimitivesTab';
import { StudioProgramsTab } from './tabs/StudioProgramsTab';
import type { AddClipHandler } from './items/ContentCardItem';
import type {
  StudioProgramKind,
  StudioProgramPinRef,
  StudioProgramSnapshot,
} from '@/lib/studio/programs';
import { usePrimitiveRegistry } from '@/hooks/use-primitive-registry';
import type { StudioTakeSummary } from '@/lib/studio-types';
import type { StudioMediaAsset, StudioTake } from '@/lib/studio/types';

export type ContentTab =
  | 'media'
  | 'primitives'
  | 'programs'
  | 'text'
  | 'effects'
  | 'shapes'
  | 'audio';

interface StudioContentPanelProps {
  takes: StudioTakeSummary[];
  onAddClip: AddClipHandler;
  onNewRecording?: () => void;
  projectId?: string | null;
  isCollapsed?: boolean;
  onToggleCollapse?: () => void;
  /** Controlled active tab, so the command bar can reveal Shapes. */
  activeTab?: ContentTab;
  onActiveTabChange?: (tab: ContentTab) => void;
  activeTake?: StudioTake | null;
  onUpdateTracePrograms?: (
    programs: NonNullable<StudioTake['tracePrograms']>,
  ) => Promise<void>;
  onUpdateMotionPrograms?: (
    programs: NonNullable<StudioTake['motionPrograms']>,
  ) => Promise<void>;
  onOpenSourceProject?: (
    kind: StudioProgramKind,
    projectId?: string,
  ) => void;
  onReplaceProgramPin?: (
    kind: StudioProgramKind,
    previous: StudioProgramPinRef,
    next: StudioProgramSnapshot,
  ) => Promise<StudioTake | null>;
  onImportMediaAssets?: (assets: StudioMediaAsset[]) => Promise<void>;
}

export function StudioContentPanel({
  takes,
  onAddClip,
  onNewRecording,
  projectId,
  isCollapsed = false,
  onToggleCollapse,
  activeTab: controlledTab,
  onActiveTabChange,
  activeTake,
  onUpdateTracePrograms,
  onUpdateMotionPrograms,
  onOpenSourceProject,
  onReplaceProgramPin,
  onImportMediaAssets,
}: StudioContentPanelProps) {
  const [internalTab, setInternalTab] = useState<ContentTab>('media');
  const registry = usePrimitiveRegistry();
  const activeTab = controlledTab ?? internalTab;
  const setActiveTab = (tab: ContentTab) => {
    if (controlledTab === undefined) setInternalTab(tab);
    onActiveTabChange?.(tab);
  };

  const getTabInfo = (tab: ContentTab) => {
    switch (tab) {
      case 'media':
        return { icon: FilmIcon, label: 'Media' };
      case 'primitives':
        return { icon: BlocksIcon, label: 'Primitives' };
      case 'programs':
        return { icon: WorkflowIcon, label: 'Programs' };
      case 'text':
        return { icon: TypeIcon, label: 'Text' };
      case 'effects':
        return { icon: SparklesIcon, label: 'Effects' };
      case 'shapes':
        return { icon: ShapesIcon, label: 'Shapes' };
      case 'audio':
        return { icon: MusicIcon, label: 'Audio' };
    }
  };

  const currentTabInfo = getTabInfo(activeTab);
  const CurrentIcon = currentTabInfo.icon;

  if (isCollapsed) {
    return (
      <div className="w-12 border-r border-border/40 bg-card/20 shrink-0 flex flex-col items-center py-3 gap-3">
        {onToggleCollapse && (
          <Button
            variant="ghost"
            size="icon"
            onClick={onToggleCollapse}
            className="h-8 w-8 text-muted-foreground hover:text-foreground"
            title="Expand content library"
          >
            <PanelLeftOpenIcon className="w-4 h-4" />
          </Button>
        )}
        <div className="w-6 h-px bg-border/40 my-1" />
        <Button
          variant="ghost"
          size="icon"
          onClick={() => {
            setActiveTab('media');
            onToggleCollapse?.();
          }}
          className={`h-8 w-8 ${activeTab === 'media' ? 'text-primary bg-primary/10' : 'text-muted-foreground'}`}
          title="Media"
        >
          <FilmIcon className="w-4 h-4" />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          onClick={() => {
            setActiveTab('primitives');
            onToggleCollapse?.();
          }}
          className={`h-8 w-8 ${activeTab === 'primitives' ? 'text-primary bg-primary/10' : 'text-muted-foreground'}`}
          title="Primitives"
        >
          <BlocksIcon className="w-4 h-4" />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          onClick={() => {
            setActiveTab('programs');
            onToggleCollapse?.();
          }}
          className={`h-8 w-8 ${activeTab === 'programs' ? 'text-primary bg-primary/10' : 'text-muted-foreground'}`}
          title="Programs"
        >
          <WorkflowIcon className="w-4 h-4" />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          onClick={() => {
            setActiveTab('text');
            onToggleCollapse?.();
          }}
          className={`h-8 w-8 ${activeTab === 'text' ? 'text-primary bg-primary/10' : 'text-muted-foreground'}`}
          title="Text"
        >
          <TypeIcon className="w-4 h-4" />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          onClick={() => {
            setActiveTab('effects');
            onToggleCollapse?.();
          }}
          className={`h-8 w-8 ${activeTab === 'effects' ? 'text-primary bg-primary/10' : 'text-muted-foreground'}`}
          title="Effects"
        >
          <SparklesIcon className="w-4 h-4" />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          onClick={() => {
            setActiveTab('shapes');
            onToggleCollapse?.();
          }}
          className={`h-8 w-8 ${activeTab === 'shapes' ? 'text-primary bg-primary/10' : 'text-muted-foreground'}`}
          title="Shapes"
        >
          <ShapesIcon className="w-4 h-4" />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          onClick={() => {
            setActiveTab('audio');
            onToggleCollapse?.();
          }}
          className={`h-8 w-8 ${activeTab === 'audio' ? 'text-primary bg-primary/10' : 'text-muted-foreground'}`}
          title="Audio"
        >
          <MusicIcon className="w-4 h-4" />
        </Button>
      </div>
    );
  }

  return (
    <div className="w-full bg-card/40 border-r border-border/30 flex flex-col h-full select-none">
      {/* ── Dropdown Tab Selector Header (Dense Layout) ─────────────────────────── */}
      <div className="h-9 border-b border-border/40 px-2 flex items-center justify-between gap-2 bg-background/20 shrink-0">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="sm"
              className="h-6 px-2.5 text-xs gap-1.5 font-medium flex-1 justify-start text-muted-foreground hover:text-foreground hover:bg-secondary/50 transition-all duration-200"
            >
              <CurrentIcon className="w-3 h-3 shrink-0" />
              <span className="truncate">{currentTabInfo.label}</span>
              <ChevronDownIcon className="w-3 h-3 ml-auto shrink-0" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-40">
            <DropdownMenuItem onSelect={() => setActiveTab('media')}>
              <FilmIcon className="mr-2 h-4 w-4" />
              <span>Media</span>
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => setActiveTab('primitives')}>
              <BlocksIcon className="mr-2 h-4 w-4" />
              <span>Primitives</span>
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => setActiveTab('programs')}>
              <WorkflowIcon className="mr-2 h-4 w-4" />
              <span>Programs</span>
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => setActiveTab('text')}>
              <TypeIcon className="mr-2 h-4 w-4" />
              <span>Text</span>
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => setActiveTab('effects')}>
              <SparklesIcon className="mr-2 h-4 w-4" />
              <span>Effects</span>
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => setActiveTab('shapes')}>
              <ShapesIcon className="mr-2 h-4 w-4" />
              <span>Shapes</span>
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => setActiveTab('audio')}>
              <MusicIcon className="mr-2 h-4 w-4" />
              <span>Audio</span>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>

        {/* Collapse Button */}
        {onToggleCollapse && (
          <Button
            variant="ghost"
            size="icon"
            onClick={onToggleCollapse}
            className="h-6 w-6 text-muted-foreground hover:text-foreground shrink-0"
            title="Collapse content library"
          >
            <PanelLeftCloseIcon className="w-3 h-3" />
          </Button>
        )}
      </div>

      {/* ── Active Tab Content (Compact) ───────────────────────────────────────── */}
      <div className="flex-1 overflow-hidden p-2 min-h-0">
        {activeTab === 'media' && (
          <StudioMediaTab
            takes={takes}
            mediaAssets={activeTake?.mediaAssets}
            onAddClip={onAddClip}
            onImportMediaAssets={onImportMediaAssets}
            onNewRecording={onNewRecording}
            projectId={projectId}
          />
        )}
        {activeTab === 'primitives' && (
          <StudioPrimitivesTab
            onAddClip={onAddClip}
            registry={registry}
            activeTake={activeTake}
          />
        )}
        {activeTab === 'programs' && (
          <StudioProgramsTab
            onAddClip={onAddClip}
            activeTake={activeTake}
            onUpdateTracePrograms={onUpdateTracePrograms}
            onUpdateMotionPrograms={onUpdateMotionPrograms}
            onOpenSourceProject={onOpenSourceProject}
            onReplaceProgramPin={onReplaceProgramPin}
          />
        )}
        {activeTab === 'text' && <StudioTextTab onAddClip={onAddClip} />}
        {activeTab === 'effects' && <StudioEffectsTab onAddClip={onAddClip} />}
        {activeTab === 'shapes' && <StudioShapesTab onAddClip={onAddClip} />}
        {activeTab === 'audio' && (
          <StudioAudioTab onAddClip={onAddClip} projectId={projectId} />
        )}
      </div>
    </div>
  );
}
