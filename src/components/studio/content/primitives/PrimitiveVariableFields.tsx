/**
 * components/studio/content/primitives/PrimitiveVariableFields.tsx
 * ─────────────────────────────────────────────────────────────────────────────
 * Shared generic form renderer for `PrimitiveManifest['variables']`.
 * Used by both `PrimitiveInsertDialog` and `PrimitiveInspectorSection` so
 * every primitive variable type edits consistently across insert and inspect.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import type {
  PrimitiveManifest,
  PrimitiveRect,
  PrimitiveVariable,
} from '@/lib/studio/primitives/manifest';

const FIELD_CLASS =
  'h-7 w-full rounded-md border border-border/40 bg-secondary/30 px-2 text-xs outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40';

export function defaultPrimitiveVarValue(variable: PrimitiveVariable): unknown {
  if (variable.type === 'rect') {
    return { ...(variable.default as PrimitiveRect) };
  }
  if (variable.type === 'list') {
    return [...(variable.default as string[])];
  }
  return variable.default;
}

export function defaultPrimitiveVars(
  manifest: PrimitiveManifest | null,
): Record<string, unknown> {
  if (!manifest) return {};
  return Object.fromEntries(
    manifest.variables.map((variable) => [
      variable.id,
      defaultPrimitiveVarValue(variable),
    ]),
  );
}

export function PrimitiveVariableField({
  variable,
  value,
  onChange,
}: {
  variable: PrimitiveVariable;
  value: unknown;
  onChange: (value: unknown) => void;
}) {
  switch (variable.type) {
    case 'text':
      return (
        <Textarea
          value={typeof value === 'string' ? value : ''}
          onChange={(event) => onChange(event.target.value)}
          rows={variable.multiline ? 3 : 1}
          className="min-h-7 text-xs"
          aria-label={variable.label}
        />
      );
    case 'boolean':
      return (
        <div className="flex h-7 items-center">
          <Switch
            size="sm"
            checked={Boolean(value)}
            onCheckedChange={(checked) => onChange(checked)}
            aria-label={variable.label}
          />
        </div>
      );
    case 'enum':
      return (
        <select
          value={typeof value === 'string' ? value : ''}
          onChange={(event) => onChange(event.target.value)}
          aria-label={variable.label}
          className={FIELD_CLASS}
        >
          {(variable.options ?? []).map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      );
    case 'color':
      return (
        <div className="flex items-center gap-1.5">
          <input
            type="color"
            value={typeof value === 'string' ? value : '#ffffff'}
            onChange={(event) => onChange(event.target.value)}
            aria-label={`${variable.label} swatch`}
            className="h-7 w-8 cursor-pointer rounded border border-border/40 bg-transparent p-0"
          />
          <Input
            value={typeof value === 'string' ? value : ''}
            onChange={(event) => onChange(event.target.value)}
            aria-label={variable.label}
            className="h-7 font-mono text-[11px]"
          />
        </div>
      );
    case 'rect': {
      const rect = (value ?? {}) as Partial<PrimitiveRect>;
      return (
        <div className="grid grid-cols-4 gap-1">
          {(['x', 'y', 'width', 'height'] as const).map((key) => (
            <Input
              key={key}
              type="number"
              step={0.01}
              value={typeof rect[key] === 'number' ? rect[key] : 0}
              onChange={(event) =>
                onChange({
                  ...rect,
                  [key]: Number(event.target.value),
                })
              }
              aria-label={`${variable.label} ${key}`}
              className="h-7 text-[11px]"
            />
          ))}
        </div>
      );
    }
    case 'list': {
      const items = Array.isArray(value) ? (value as string[]) : [];
      return (
        <Textarea
          value={items.join('\n')}
          onChange={(event) =>
            onChange(
              event.target.value
                .split('\n')
                .map((line) => line.trim())
                .filter(Boolean),
            )
          }
          rows={Math.min(6, Math.max(2, items.length))}
          aria-label={variable.label}
          className="min-h-7 text-xs"
        />
      );
    }
    case 'number':
    case 'percent':
    case 'time':
      return (
        <div className="flex items-center gap-1">
          <Input
            type="number"
            min={variable.min}
            max={variable.max}
            step={variable.step}
            value={typeof value === 'number' ? value : 0}
            onChange={(event) => onChange(Number(event.target.value))}
            aria-label={variable.label}
            className="h-7 text-xs"
          />
          {variable.type === 'percent' && (
            <span className="text-[10px] text-muted-foreground">%</span>
          )}
          {variable.type === 'time' && (
            <span className="text-[10px] text-muted-foreground">ms</span>
          )}
        </div>
      );
    case 'string':
    case 'asset':
    default:
      return (
        <Input
          value={typeof value === 'string' ? value : ''}
          onChange={(event) => onChange(event.target.value)}
          aria-label={variable.label}
          className="h-7 text-xs"
        />
      );
  }
}

export function PrimitiveVariableGroups({
  manifest,
  values,
  onChange,
}: {
  manifest: PrimitiveManifest;
  values: Record<string, unknown>;
  onChange: (variableId: string, value: unknown) => void;
}) {
  const groups = new Map<string, PrimitiveVariable[]>();
  for (const variable of manifest.variables) {
    const group = variable.group ?? 'Content';
    groups.set(group, [...(groups.get(group) ?? []), variable]);
  }

  return (
    <>
      {[...groups.entries()].map(([group, variables]) => (
        <div key={group} className="flex flex-col gap-2">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
            {group}
          </span>
          {variables.map((variable) => (
            <div key={variable.id} className="flex flex-col gap-1">
              <span className="flex items-center justify-between text-[11px] font-medium text-foreground">
                {variable.label}
                {variable.type === 'percent' && (
                  <span className="font-mono text-[10px] text-muted-foreground">
                    {String(values[variable.id] ?? '')}
                  </span>
                )}
              </span>
              <PrimitiveVariableField
                variable={variable}
                value={values[variable.id]}
                onChange={(value) => onChange(variable.id, value)}
              />
              {variable.description && (
                <span className="text-[10px] text-muted-foreground">
                  {variable.description}
                </span>
              )}
            </div>
          ))}
        </div>
      ))}
    </>
  );
}
