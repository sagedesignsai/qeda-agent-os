/**
 * Alibaba Model Studio (and other strict OpenAI-compatible backends) reject the
 * draft-07 tuple representation where `items` is an array. That surfaced as
 * `invalid_parameter_error` whenever Model Builder sent its Blender tools.
 *
 * Keep the vector schema (and therefore every tool that reuses it) in the
 * object-valued `items` form.
 */

import { z } from 'zod';
import { motionVector3Schema } from '../lib/motion/nodes/definition';
import { createBlenderTools } from '../main/tools/blender';
import type { MotionToolContext } from '../main/tools/motion';

function arrayValuedItemPaths(node: unknown, path = ''): string[] {
  if (Array.isArray(node)) {
    return node.flatMap((entry, index) =>
      arrayValuedItemPaths(entry, `${path}[${index}]`),
    );
  }
  if (!node || typeof node !== 'object') return [];

  const record = node as Record<string, unknown>;
  const own = Array.isArray(record.items) ? [`${path}/items`] : [];
  return [
    ...own,
    ...Object.entries(record).flatMap(([key, value]) =>
      key === 'items'
        ? []
        : arrayValuedItemPaths(value, `${path}/${key}`),
    ),
  ];
}

function draft7(schema: unknown): unknown {
  return z.toJSONSchema(schema as never, { target: 'draft-7' });
}

describe('builder tool schemas are Alibaba-compatible', () => {
  it('serializes the shared vector as object-valued items with fixed length', () => {
    expect(draft7(motionVector3Schema)).toMatchObject({
      type: 'array',
      items: { type: 'number' },
      minItems: 3,
      maxItems: 3,
    });
  });

  it('keeps array-valued items out of the Blender tool parameters', () => {
    const context = {
      getDocument: () => ({}) as never,
      apply: () => ({}) as never,
      projectId: 'schema-test',
    } as unknown as MotionToolContext;

    const tools = createBlenderTools(context) as unknown as Record<
      string,
      { inputSchema?: unknown }
    >;
    for (const name of ['blender.asset.generate', 'blender.asset.import']) {
      const schema = draft7(tools[name].inputSchema);
      expect(arrayValuedItemPaths(schema)).toEqual([]);
    }
  });
});