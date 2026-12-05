/**
 * components/motion/MotionInspector.tsx
 * ─────────────────────────────────────────────────────────────────────────────
 * Context-aware properties for the current selection plus document output
 * settings. Every persistent change goes through the Motion op registry.
 */

import { useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  AudioLinesIcon,
  BoxIcon,
  ClapperboardIcon,
  MonitorIcon,
  PaletteIcon,
  SlidersHorizontalIcon,
  SparklesIcon,
  WrenchIcon,
} from 'lucide-react';

import { ModelPartsPanel } from '@/components/motion/inspector/ModelPartsPanel';
import { MotionPropertyFields } from '@/components/motion/inspector/MotionPropertyFields';
import { TransformControls } from '@/components/motion/inspector/controls/transform-controls';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/components/ui/collapsible';
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { ScrollArea } from '@/components/ui/scroll-area';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { motionStore, useMotionSnapshot } from '@/hooks/use-motion-store';
import { createMotionId } from '@/lib/motion/ids';
import { createMotionAutoKeyOps } from '@/lib/motion/auto-key';
import { EASING_PRESETS, easingLabel } from '@/lib/motion/easing';
import { evaluateMotionFrame } from '@/lib/motion/evaluate';
import { readGltfAssetMetadata } from '@/lib/motion/gltf-structure';
import { getMotionNodeType, hasAnimatableProperty } from '@/lib/motion/node-registry';
import type { MotionPropertyHint } from '@/lib/motion/node-registry';
import { expandCameraMove, listCameraMoves } from '@/lib/motion/moves';
import { motionWorldPosition } from '@/lib/motion/transforms';
import { findClip, findTrack } from '@/lib/motion/types';
import type { MotionOpRequest } from '@/lib/motion/ops';
import type { MotionEasing, MotionVector3 } from '@/lib/motion/types';

const RESOLUTIONS = [
  { value: '1920x1080', label: '1920 × 1080', width: 1920, height: 1080 },
  { value: '2560x1440', label: '2560 × 1440', width: 2560, height: 1440 },
  { value: '1080x1920', label: '1080 × 1920', width: 1080, height: 1920 },
  { value: '1280x720', label: '1280 × 720', width: 1280, height: 720 },
];

const FPS_OPTIONS = [24, 30, 60];

type InspectorSectionId =
  | 'selection'
  | 'transform'
  | 'appearance'
  | 'node'
  | 'moves'
  | 'output';

/**
 * One row of the inspector accordion. The panel keeps exactly one section open
 * at a time, so the same header row is used for every section including Output.
 */
function InspectorSection({
  title,
  icon,
  meta,
  open,
  onOpenChange,
  children,
}: {
  title: string;
  icon: ReactNode;
  meta?: ReactNode;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  children: ReactNode;
}) {
  return (
    <Collapsible open={open} onOpenChange={onOpenChange}>
      <CollapsibleTrigger className="flex h-8 w-full items-center gap-2 border-b border-border/50 px-3 text-left text-[11px] font-medium hover:bg-accent/30">
        {icon}
        <span className="min-w-0 flex-1 truncate">{title}</span>
        {meta}
        <span className="text-[9px] font-normal text-muted-foreground">
          {open ? '−' : '+'}
        </span>
      </CollapsibleTrigger>
      <CollapsibleContent className="border-b border-border/50 p-3">
        {children}
      </CollapsibleContent>
    </Collapsible>
  );
}

export function MotionInspector() {
  const { doc, selection, autoKeyEnabled } = useMotionSnapshot();
  const [openSection, setOpenSection] = useState<InspectorSectionId | null>('transform');
  const [commitError, setCommitError] = useState<string | null>(null);

  // Accordion: opening one section closes every other, and closing the open one
  // leaves the panel fully collapsed.
  const sectionProps = (id: InspectorSectionId) => ({
    open: openSection === id,
    onOpenChange: (open: boolean) => setOpenSection(open ? id : null),
  });

  // Selection changes reveal the section that is most likely wanted next; the
  // user's own tab choice survives node-to-node moves because the kind is stable.
  const selectionKind = selection?.kind ?? null;
  useEffect(() => {
    setOpenSection(
      selectionKind === 'node' ? 'transform' : selectionKind ? 'selection' : 'output',
    );
  }, [selectionKind]);

  const selectedData = useMemo(() => {
    if (!selection || selection.kind === 'node') return null;
    const track = findTrack(doc, selection.trackId);
    if (!track) return null;
    if (selection.kind === 'track')
      return {
        track,
        placement: null,
        clip: null,
        channel: null,
        keyframe: null,
      };
    const placement =
      track.placements.find((item) => item.id === selection.placementId) ??
      null;
    const clip = placement ? (findClip(doc, placement.clipId) ?? null) : null;
    if (selection.kind === 'placement')
      return { track, placement, clip, channel: null, keyframe: null };
    const channel =
      clip?.channels.find((item) => item.id === selection.channelId) ?? null;
    const keyframe =
      channel?.keyframes.find((item) => item.id === selection.keyframeId) ??
      null;
    return { track, placement, clip, channel, keyframe };
  }, [doc, selection]);
  const targetNode = useMemo(
    () => selection?.kind === 'node'
      ? doc.scene.nodes.find((node) => node.id === selection.nodeId) ?? null
      : selectedData?.track.targetId
        ? doc.scene.nodes.find(
            (node) => node.id === selectedData.track.targetId,
          ) ?? null
        : null,
    [doc.scene.nodes, selectedData?.track.targetId, selection],
  );
  const selectedNodeIds = selection?.kind === 'node'
    ? selection.selectedNodeIds ?? [selection.nodeId]
    : targetNode ? [targetNode.id] : [];
  const targetNodes = useMemo(
    () => selectedNodeIds.flatMap((id) => {
      const node = doc.scene.nodes.find((candidate) => candidate.id === id);
      return node ? [node] : [];
    }),
    [doc.scene.nodes, selectedNodeIds],
  );
  const targetDefinition = targetNode
    ? getMotionNodeType(targetNode.type)
    : undefined;
  const targetPropertyValues =
    targetNode?.type === 'screen.image'
      ? {
          ...targetNode.props,
          assetId: targetNode.props.assetId ?? targetNode.props.source,
        }
      : (targetNode?.props ?? {});
  const mixedPropertyIds = useMemo(() => {
    if (!targetDefinition || targetNodes.length < 2) return new Set<string>();
    return new Set(
      Object.keys(targetDefinition.propertyHints ?? {}).filter((property) => {
        // A property only counts as uniform when every selected node declares it
        // and holds the same value; otherwise an edit would land on a subset.
        const compatible = targetNodes.filter(
          (node) => getMotionNodeType(node.type)?.propertyHints?.[property] !== undefined,
        );
        if (compatible.length !== targetNodes.length) return true;
        const values = compatible.map((node) => node.props[property]);
        return values.some((value) => JSON.stringify(value) !== JSON.stringify(values[0]));
      }),
    );
  }, [targetDefinition, targetNodes]);

  // "Appearance" gets its own section; everything else the node type declares is
  // node-specific. Hints without a group fall into the node-specific bucket.
  const { appearanceHints, nodeHints } = useMemo(() => {
    const hints = targetDefinition?.propertyHints ?? {};
    const appearance: Record<string, MotionPropertyHint> = {};
    const rest: Record<string, MotionPropertyHint> = {};
    for (const [property, hint] of Object.entries(hints)) {
      if ((hint.group ?? 'Properties') === 'Appearance') appearance[property] = hint;
      else rest[property] = hint;
    }
    return { appearanceHints: appearance, nodeHints: rest };
  }, [targetDefinition]);
  const hasAppearanceSection = Object.keys(appearanceHints).length > 0;
  const hasNodeControls =
    Object.keys(nodeHints).length > 0 || targetNode?.type === 'model.gltf';

  const [trackName, setTrackName] = useState(selectedData?.track.name ?? '');
  const [keyValue, setKeyValue] = useState(
    String(selectedData?.keyframe?.value ?? ''),
  );
  const [customEasing, setCustomEasing] = useState<Extract<MotionEasing, { type: 'cubic' }>>(
    selectedData?.keyframe?.easing.type === 'cubic'
      ? selectedData.keyframe.easing
      : { type: 'cubic', x1: 0.25, y1: 0.1, x2: 0.25, y2: 1 },
  );

  useEffect(() => setCommitError(null), [selection]);

  useEffect(() => {
    setTrackName(selectedData?.track.name ?? '');
    setKeyValue(String(selectedData?.keyframe?.value ?? ''));
    setCustomEasing(selectedData?.keyframe?.easing.type === 'cubic'
      ? selectedData.keyframe.easing
      : { type: 'cubic', x1: 0.25, y1: 0.1, x2: 0.25, y2: 1 });
  }, [
    selectedData?.track.id,
    selectedData?.track.name,
    selectedData?.keyframe?.id,
      selectedData?.keyframe?.value,
      selectedData?.keyframe?.easing,
  ]);

  const resolutionValue = `${doc.meta.output.width}x${doc.meta.output.height}`;
  const resolutionOptions = RESOLUTIONS.some(
    (item) => item.value === resolutionValue,
  )
    ? RESOLUTIONS
    : [
        {
          value: resolutionValue,
          label: `${doc.meta.output.width} × ${doc.meta.output.height} (custom)`,
          width: doc.meta.output.width,
          height: doc.meta.output.height,
        },
        ...RESOLUTIONS,
      ];

  /** Commit through the op registry and keep rejections visible in the panel. */
  const runCommit = (label: string, ops: MotionOpRequest[]) => {
    const result = motionStore.commit(label, ops);
    setCommitError(
      result.status === 'rejected'
        ? result.error?.message ?? 'Change rejected by the Motion engine.'
        : null,
    );
    return result;
  };

  const saveTrackName = () => {
    const name = trackName.trim();
    if (
      !selectedData ||
      name.length === 0 ||
      name === selectedData.track.name
    ) {
      setTrackName(selectedData?.track.name ?? '');
      return;
    }
    runCommit('Rename track', [
      { op: 'track.update', trackId: selectedData.track.id, name },
    ]);
  };

  const saveKeyValue = () => {
    if (!selectedData?.keyframe || !selectedData.clip || !selectedData.channel)
      return;
    const value = Number(keyValue);
    if (!Number.isFinite(value)) {
      setKeyValue(String(selectedData.keyframe.value));
      return;
    }
    runCommit('Set keyframe value', [
      {
        op: 'keyframe.setValue',
        clipId: selectedData.clip.id,
        channelId: selectedData.channel.id,
        keyframeId: selectedData.keyframe.id,
        value,
      },
    ]);
  };

  const setEasing = (value: string) => {
    if (!selectedData?.keyframe || !selectedData.clip || !selectedData.channel)
      return;
    if (value === 'custom') {
      const easing = selectedData.keyframe.easing.type === 'cubic'
        ? selectedData.keyframe.easing
        : { type: 'cubic' as const, x1: 0.25, y1: 0.1, x2: 0.25, y2: 1 };
      setCustomEasing(easing);
      runCommit('Set custom keyframe easing', [{
        op: 'keyframe.setEasing',
        clipId: selectedData.clip.id,
        channelId: selectedData.channel.id,
        keyframeId: selectedData.keyframe.id,
        easing,
      }]);
      return;
    }
    const preset = EASING_PRESETS[value as keyof typeof EASING_PRESETS];
    if (!preset) return;
    runCommit('Set keyframe easing', [
      {
        op: 'keyframe.setEasing',
        clipId: selectedData.clip.id,
        channelId: selectedData.channel.id,
        keyframeId: selectedData.keyframe.id,
        easing: preset.value,
      },
    ]);
  };
  const commitCustomEasing = () => {
    if (!selectedData?.keyframe || !selectedData.clip || !selectedData.channel) return;
    if (![customEasing.x1, customEasing.y1, customEasing.x2, customEasing.y2].every(Number.isFinite) ||
        customEasing.x1 < 0 || customEasing.x1 > 1 || customEasing.x2 < 0 || customEasing.x2 > 1) {
      setCustomEasing(selectedData.keyframe.easing.type === 'cubic'
        ? selectedData.keyframe.easing
        : { type: 'cubic', x1: 0.25, y1: 0.1, x2: 0.25, y2: 1 });
      return;
    }
    runCommit('Set custom keyframe easing', [{
      op: 'keyframe.setEasing',
      clipId: selectedData.clip.id,
      channelId: selectedData.channel.id,
      keyframeId: selectedData.keyframe.id,
      easing: customEasing,
    }]);
  };
  const easingPresetId =
    Object.entries(EASING_PRESETS).find(
      ([, preset]) =>
        preset.value.type === selectedData?.keyframe?.easing.type &&
        JSON.stringify(preset.value) ===
          JSON.stringify(selectedData?.keyframe?.easing),
    )?.[0] ??
    (selectedData?.keyframe?.easing.type === 'cubic' ? 'custom' : 'linear');
  const updateNodeTransform = (
    property: 'position' | 'rotation' | 'scale',
    value: MotionVector3,
  ) => {
    if (!targetNode || targetNodes.length === 0) return;
    const editableNodes = targetNodes.filter((node) => !node.locked);
    if (editableNodes.length === 0) return;
    const storedValue =
      property === 'rotation'
        ? value.map((axis) => (axis * Math.PI) / 180) as MotionVector3
        : value;
    // A control emits the whole vector, but a user action usually changes one
    // axis. Only fan the changed axes out to the rest of the selection;
    // otherwise editing X on two objects at different Y positions snaps both
    // to the primary object's Y and Z.
    const changedAxes = storedValue.map(
      (axis, index) => Math.abs(axis - targetNode.transform[property][index]) > 1e-9,
    );
    if (!changedAxes.some(Boolean)) return;
    if (autoKeyEnabled) {
      const axes = ['x', 'y', 'z'] as const;
      const changes = editableNodes.flatMap((node) => axes.flatMap((axis, index) => {
        if (!changedAxes[index]) return [];
        const path = `${property}.${axis}`;
        return hasAnimatableProperty(node.type, path)
          ? [{ nodeId: node.id, property: path, value: storedValue[index] }]
          : [];
      }));
      const autoOps = createMotionAutoKeyOps(doc, changes, motionStore.clock.getTime(), {
        track: () => createMotionId('track'),
        clip: () => createMotionId('clip'),
        placement: () => createMotionId('placement'),
        channel: () => createMotionId('channel'),
        keyframe: () => createMotionId('keyframe'),
      });
      if (autoOps.length) {
        runCommit('Auto-key object transform', autoOps);
        return;
      }
    }
    runCommit('Update object transform', editableNodes.map((node) => {
      const next = node.transform[property].map(
        (axis, index) => (changedAxes[index] ? storedValue[index] : axis),
      ) as MotionVector3;
      return {
        op: 'scene.node.update',
        nodeId: node.id,
        transform: { [property]: next },
      };
    }));
  };
  const updateNodeProperty = (property: string, value: unknown) => {
    if (!targetNode) return;
    // Apply to every selected node whose type declares the property, so a
    // heterogeneous selection edits the same prop instead of a silent subset.
    const compatibleNodes = targetNodes.filter(
      (node) => !node.locked && getMotionNodeType(node.type)?.propertyHints?.[property] !== undefined,
    );
    if (compatibleNodes.length === 0) return;
    if (autoKeyEnabled && typeof value === 'number') {
      const changes = compatibleNodes.flatMap((node) =>
        hasAnimatableProperty(node.type, property)
          ? [{ nodeId: node.id, property, value }]
          : [],
      );
      const autoOps = createMotionAutoKeyOps(doc, changes, motionStore.clock.getTime(), {
        track: () => createMotionId('track'),
        clip: () => createMotionId('clip'),
        placement: () => createMotionId('placement'),
        channel: () => createMotionId('channel'),
        keyframe: () => createMotionId('keyframe'),
      });
      if (autoOps.length) {
        runCommit('Auto-key object property', autoOps);
        return;
      }
    }
    runCommit('Update object property', compatibleNodes.map((node) => {
      const props: Record<string, unknown> = { [property]: value };
      return { op: 'scene.node.update' as const, nodeId: node.id, props };
    }));
  };

  return (
    <aside
      aria-label="Motion inspector"
      className="flex h-full min-h-0 flex-col bg-card/35"
    >
      <div className="flex h-9 shrink-0 items-center gap-2 border-b border-border/60 px-3">
        <SlidersHorizontalIcon className="size-3.5 text-muted-foreground" />
        <h2 className="text-xs font-medium">Inspector</h2>
        {targetNode && (
          <>
            <span aria-hidden className="text-muted-foreground/50">/</span>
            <span className="min-w-0 truncate text-[10px] text-muted-foreground">
              {targetNode.name}
            </span>
          </>
        )}
        <Badge
          variant={selectedData ? 'secondary' : 'outline'}
          className="ml-auto h-4 px-1.5 text-[9px]"
        >
          {selection?.kind === 'node'
            ? 'NODE'
            : selectedData?.keyframe
            ? 'KEY'
            : selectedData?.clip
              ? 'CLIP'
              : selectedData
                ? 'TRACK'
                : 'OUTPUT'}
        </Badge>
      </div>

      <ScrollArea className="min-h-0 flex-1">
        <div className="flex flex-col">
          {commitError && (
            <p
              role="alert"
              className="mx-3 mt-3 rounded-md border border-destructive/40 bg-destructive/10 px-2 py-1.5 text-[10px] leading-relaxed text-destructive"
            >
              {commitError}
            </p>
          )}
          {selectedData && (
            <InspectorSection
              title={
                selectedData.keyframe?.id ??
                selectedData.clip?.name ??
                selectedData.track.name
              }
              icon={
                selectedData.keyframe ? (
                  <AudioLinesIcon className="size-3.5 text-muted-foreground" />
                ) : (
                  <BoxIcon className="size-3.5 text-muted-foreground" />
                )
              }
              {...sectionProps('selection')}
            >
              <FieldGroup className="gap-3">
                  <Field className="gap-1">
                    <FieldLabel
                      htmlFor="motion-track-name"
                      className="text-[10px] text-muted-foreground"
                    >
                      Track name
                    </FieldLabel>
                    <Input
                      id="motion-track-name"
                      value={trackName}
                      onChange={(event) => setTrackName(event.target.value)}
                      onBlur={saveTrackName}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter') event.currentTarget.blur();
                      }}
                      className="h-7 text-xs"
                    />
                  </Field>

                  <div className="grid grid-cols-2 gap-2">
                    <div className="min-w-0">
                      <span className="text-[10px] text-muted-foreground">
                        Target
                      </span>
                      <p className="mt-1 truncate text-xs">
                        {selectedData.track.targetId ?? '—'}
                      </p>
                    </div>
                    <div className="min-w-0">
                      <span className="text-[10px] text-muted-foreground">
                        Placements
                      </span>
                      <p className="mt-1 text-xs tabular-nums">
                        {selectedData.track.placements.length}
                      </p>
                    </div>
                  </div>

                  {selectedData.clip && (
                    <div className="rounded-md border border-border/60 bg-background/50 px-2 py-1.5">
                      <div className="flex items-center gap-1.5">
                        <ClapperboardIcon className="size-3 text-muted-foreground" />
                        <span className="min-w-0 flex-1 truncate text-[11px] font-medium">
                          {selectedData.clip.name}
                        </span>
                        <span className="text-[10px] tabular-nums text-muted-foreground">
                          {selectedData.clip.duration.toFixed(2)}s
                        </span>
                      </div>
                    </div>
                  )}

                  {selectedData.keyframe &&
                    selectedData.clip &&
                    selectedData.channel && (
                      <>
                        <Field className="gap-1">
                          <FieldLabel
                            htmlFor="motion-keyframe-value"
                            className="text-[10px] text-muted-foreground"
                          >
                            {selectedData.channel.property} value
                          </FieldLabel>
                          <Input
                            id="motion-keyframe-value"
                            type="number"
                            step="any"
                            value={keyValue}
                            onChange={(event) =>
                              setKeyValue(event.target.value)
                            }
                            onBlur={saveKeyValue}
                            onKeyDown={(event) => {
                              if (event.key === 'Enter')
                                event.currentTarget.blur();
                            }}
                            className="h-7 text-xs tabular-nums"
                          />
                        </Field>
                        <Field className="gap-1">
                          <FieldLabel
                            htmlFor="motion-keyframe-easing"
                            className="text-[10px] text-muted-foreground"
                          >
                            Segment easing
                          </FieldLabel>
                          <Select
                            value={easingPresetId}
                            onValueChange={setEasing}
                          >
                            <SelectTrigger
                              id="motion-keyframe-easing"
                              size="sm"
                              className="h-7 w-full text-xs"
                            >
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectGroup>
                                <SelectItem value="custom">Custom cubic curve</SelectItem>
                                {Object.entries(EASING_PRESETS).map(
                                  ([id, preset]) => (
                                    <SelectItem key={id} value={id}>
                                      {preset.label}
                                    </SelectItem>
                                  ),
                                )}
                              </SelectGroup>
                            </SelectContent>
                          </Select>
                        </Field>
                        {easingPresetId === 'custom' && (
                          <div className="grid grid-cols-4 gap-1" aria-label="Custom cubic easing controls">
                            {([
                              ['x1', 'X1'],
                              ['y1', 'Y1'],
                              ['x2', 'X2'],
                              ['y2', 'Y2'],
                            ] as const).map(([axis, label]) => (
                              <Field key={axis} className="gap-1">
                                <FieldLabel htmlFor={`motion-easing-${axis}`} className="text-[9px] text-muted-foreground">
                                  {label}
                                </FieldLabel>
                                <Input
                                  id={`motion-easing-${axis}`}
                                  aria-label={`Easing ${label}`}
                                  type="number"
                                  min={axis.startsWith('x') ? 0 : undefined}
                                  max={axis.startsWith('x') ? 1 : undefined}
                                  step="0.01"
                                  value={customEasing[axis]}
                                  onChange={(event) => setCustomEasing((current) => ({
                                    ...current,
                                    [axis]: Number(event.target.value),
                                  }))}
                                  onBlur={commitCustomEasing}
                                  onKeyDown={(event) => {
                                    if (event.key === 'Enter') event.currentTarget.blur();
                                  }}
                                  className="h-7 min-w-0 px-1 text-center text-[10px] tabular-nums"
                                />
                              </Field>
                            ))}
                          </div>
                        )}
                        <p className="text-[10px] text-muted-foreground">
                          At {selectedData.keyframe.time.toFixed(3)}s ·{' '}
                          {easingLabel(selectedData.keyframe.easing)}
                        </p>
                      </>
                    )}
                  </FieldGroup>
            </InspectorSection>
          )}
          {targetNode && (
            <InspectorSection
              title="Transform"
              icon={<BoxIcon className="size-3.5 text-muted-foreground" />}
              {...sectionProps('transform')}
            >
              {targetNode.locked && (
                <p className="mb-2 text-[10px] leading-relaxed text-muted-foreground">
                  Locked — unlock this node in the scene panel to edit.
                </p>
              )}
              <TransformControls
                        idPrefix="motion-transform"
                        position={targetNode.transform.position}
                        rotation={
                          targetNode.transform.rotation.map(
                            (axis) => (axis * 180) / Math.PI,
                          ) as MotionVector3
                        }
                        scale={targetNode.transform.scale}
                        mixed={{
                          position: targetNodes.some((node) => JSON.stringify(node.transform.position) !== JSON.stringify(targetNode.transform.position)),
                          rotation: targetNodes.some((node) => JSON.stringify(node.transform.rotation) !== JSON.stringify(targetNode.transform.rotation)),
                          scale: targetNodes.some((node) => JSON.stringify(node.transform.scale) !== JSON.stringify(targetNode.transform.scale)),
                        }}
                        disabled={targetNode.locked}
                        onPositionChange={(value) =>
                          updateNodeTransform('position', value)
                        }
                        onRotationChange={(value) =>
                          updateNodeTransform('rotation', value)
                        }
                        onScaleChange={(value) =>
                          updateNodeTransform('scale', value)
                        }
              />
            </InspectorSection>
          )}
          {targetNode && hasAppearanceSection && (
            <InspectorSection
              title="Appearance"
              icon={<PaletteIcon className="size-3.5 text-muted-foreground" />}
              {...sectionProps('appearance')}
            >
              <MotionPropertyFields
                hints={appearanceHints}
                values={targetPropertyValues}
                assets={doc.assets}
                mixedProperties={mixedPropertyIds}
                idPrefix={`motion-node-${targetNode.id}`}
                disabled={targetNode.locked}
                showGroupHeadings={false}
                onChange={updateNodeProperty}
              />
            </InspectorSection>
          )}
          {targetNode && hasNodeControls && (
            <InspectorSection
              title="Specific Node Controls"
              icon={<WrenchIcon className="size-3.5 text-muted-foreground" />}
              {...sectionProps('node')}
            >
              <div className="flex flex-col gap-3">
                {Object.keys(nodeHints).length > 0 && (
                  <MotionPropertyFields
                    hints={nodeHints}
                    values={targetPropertyValues}
                    assets={doc.assets}
                    nodes={doc.scene.nodes}
                    excludeNodeId={targetNode.id}
                    mixedProperties={mixedPropertyIds}
                    idPrefix={`motion-node-${targetNode.id}`}
                    disabled={targetNode.locked}
                    onChange={updateNodeProperty}
                  />
                )}
                {targetNode.type === 'model.gltf' &&
                  (() => {
                    const assetId = targetNode.props.assetId as string;
                    const asset = assetId
                      ? doc.assets.find((a) => a.id === assetId)
                      : undefined;
                    return (
                      <ModelPartsPanel
                        node={targetNode}
                        assets={doc.assets}
                        metadata={readGltfAssetMetadata(asset?.metadata)}
                        onUpdateProperty={updateNodeProperty}
                      />
                    );
                  })()}
                {(targetNode.type === 'world.instanced-props' || targetNode.type === 'world.traffic-spline') &&
                  (() => {
                    const poolAssetIds = Array.isArray(targetNode.props.poolAssetIds)
                      ? targetNode.props.poolAssetIds
                      : [];
                    const poolAssets = poolAssetIds
                      .map((id) => doc.assets.find((a) => a.id === id))
                      .filter((a) => a !== undefined);
                    return (
                      <div className="space-y-3 rounded-md border border-dashed border-border bg-muted/20 p-3">
                        <div>
                          <p className="text-[9px] font-medium text-muted-foreground">
                            {targetNode.type === 'world.instanced-props'
                              ? 'Model pool for instanced props'
                              : 'Vehicle/pedestrian model pool'}
                          </p>
                          <p className="mt-1 text-[9px] leading-relaxed text-muted-foreground">
                            {poolAssets.length > 0
                              ? `${poolAssets.length} model${poolAssets.length === 1 ? '' : 's'} in pool`
                              : 'No models assigned yet'}
                          </p>
                        </div>
                        {poolAssets.length > 0 && (
                          <ul className="space-y-1">
                            {poolAssets.map((asset) => (
                              <li
                                key={asset!.id}
                                className="text-[9px] text-muted-foreground"
                              >
                                • {asset!.name}
                              </li>
                            ))}
                          </ul>
                        )}
                        <p className="text-[9px] italic text-muted-foreground">
                          Pool is managed through the worldbuilder or by committing a world.swapModelPool operation.
                        </p>
                      </div>
                    );
                  })()}
              </div>
            </InspectorSection>
          )}
          {targetNode?.type.startsWith('camera.') && (
            <InspectorSection
              title="Camera moves"
              icon={<ClapperboardIcon className="size-3.5 text-muted-foreground" />}
              meta={<span className="text-[9px] text-muted-foreground">from current pose</span>}
              {...sectionProps('moves')}
            >
              <div className="grid grid-cols-2 gap-1.5">
                {listCameraMoves().map((move) => (
                  <Button
                    key={move.id}
                    type="button"
                    size="sm"
                    variant="outline"
                    title={move.description}
                    disabled={targetNode.locked}
                    className="h-auto min-h-12 flex-col items-start gap-0.5 whitespace-normal px-2 py-1.5 text-left"
                    onClick={() => {
                      const targetId =
                        typeof targetNode.props.targetId === 'string'
                          ? targetNode.props.targetId
                          : undefined;
                      const playhead = motionStore.clock.getTime();
                      // Plan from what the camera actually shows at the playhead,
                      // not its authored rest pose: applying a move mid-animation
                      // must not pop on the first frame. The aim target's world
                      // position becomes the pivot, so moves arc around the subject.
                      const frame = evaluateMotionFrame(
                        { id: doc.activeSceneId, nodes: doc.scene.nodes, timeline: doc.timeline },
                        playhead,
                      );
                      const camera = frame.nodes.find((node) => node.id === targetNode.id) ?? targetNode;
                      const pivot = targetId ? motionWorldPosition(frame.nodes, targetId) : null;
                      runCommit(`Camera move: ${move.label}`, expandCameraMove(
                        move.id,
                        {
                          cameraId: targetNode.id,
                          from: camera.transform,
                          targetId: targetId ?? undefined,
                          pivot,
                          start: playhead,
                          duration: 2.5,
                        },
                        createMotionId,
                      ));
                    }}
                  >
                    <span className="text-[11px] font-medium">{move.label}</span>
                    <span className="text-[9px] leading-tight text-muted-foreground">
                      {move.description}
                    </span>
                  </Button>
                ))}
              </div>
              <p className="mt-2 text-[10px] leading-relaxed text-muted-foreground">
                Moves animate from the camera's pose at the playhead, pivot on its aim
                target, and land as ordinary keyframes you can keep editing.
              </p>
            </InspectorSection>
          )}
          {!selectedData && !targetNode && (
            <div className="m-3 rounded-md border border-dashed border-border/70 px-3 py-4 text-center">
              <SparklesIcon className="mx-auto size-4 text-muted-foreground/70" />
              <p className="mt-2 text-[11px] font-medium">Nothing selected</p>
              <p className="mt-1 text-[10px] leading-relaxed text-muted-foreground">
                Choose a scene object, clip, or keyframe to edit its properties.
              </p>
            </div>
          )}

          <InspectorSection
            title="Output"
            icon={<MonitorIcon className="size-3.5 text-muted-foreground" />}
            meta={
              <span className="text-[9px] font-normal tabular-nums text-muted-foreground">
                {doc.meta.output.width}×{doc.meta.output.height}
              </span>
            }
            {...sectionProps('output')}
          >
              <FieldGroup className="gap-3">
                <Field className="gap-1">
                  <FieldLabel
                    htmlFor="motion-output-resolution"
                    className="text-[10px] text-muted-foreground"
                  >
                    Resolution
                  </FieldLabel>
                  <Select
                    value={resolutionValue}
                    onValueChange={(value) => {
                      const resolution = resolutionOptions.find(
                        (item) => item.value === value,
                      );
                      if (!resolution) return;
                      runCommit('Set output resolution', [
                        {
                          op: 'document.setOutput',
                          width: resolution.width,
                          height: resolution.height,
                        },
                      ]);
                    }}
                  >
                    <SelectTrigger
                      id="motion-output-resolution"
                      size="sm"
                      className="h-7 w-full text-xs"
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectGroup>
                        {resolutionOptions.map((item) => (
                          <SelectItem key={item.value} value={item.value}>
                            {item.label}
                          </SelectItem>
                        ))}
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                </Field>

                <Field className="gap-1">
                  <FieldLabel
                    htmlFor="motion-output-fps"
                    className="text-[10px] text-muted-foreground"
                  >
                    Frame rate
                  </FieldLabel>
                  <Select
                    value={String(doc.meta.output.fps)}
                    onValueChange={(value) =>
                      runCommit('Set output frame rate', [
                        { op: 'document.setOutput', fps: Number(value) },
                      ])
                    }
                  >
                    <SelectTrigger
                      id="motion-output-fps"
                      size="sm"
                      className="h-7 w-full text-xs"
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectGroup>
                        {!FPS_OPTIONS.includes(doc.meta.output.fps) && (
                          <SelectItem value={String(doc.meta.output.fps)}>
                            {doc.meta.output.fps} fps · current
                          </SelectItem>
                        )}
                        {FPS_OPTIONS.map((fps) => (
                          <SelectItem key={fps} value={String(fps)}>
                            {fps} fps
                          </SelectItem>
                        ))}
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                </Field>
                <p className="text-[10px] leading-relaxed text-muted-foreground">
                  Changing output settings keeps existing keyframe timing
                  intact.
                </p>
              </FieldGroup>
          </InspectorSection>
        </div>
      </ScrollArea>
    </aside>
  );
}
