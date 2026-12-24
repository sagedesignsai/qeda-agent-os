import { getMotionHost } from '../host';
/**
 * main/builder/reference-critic.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Visual comparison between an Architect reference and a camera-matched Blender
 * capture. Uses the shared vision selection: an explicit
 * `settings.blender.visionModel` wins, otherwise the best available vision model
 * is picked. When nothing can serve the task the caller gets `skipped` and
 * keeps the programmatic audit.
 */

import fs from 'node:fs/promises';
import { generateText } from 'ai';

import {
  resolveVisionModel,
  selectVisionModel,
} from '../host';

export interface ReferenceCritique {
  skipped: boolean;
  reason?: string;
  match?: number;
  issues?: string[];
}

export async function critiqueReference(input: {
  referencePath: string;
  renderPath: string;
  brief: string;
  checklist?: string;
}): Promise<ReferenceCritique> {
  // Resolve the same way the rest of the vision stack does: explicit Settings
  // choice first, otherwise the best available vision model. The previous
  // implementation required an explicit `blender.visionModel`, so "Automatic"
  // in Settings was silently ignored here.
  const selection = await selectVisionModel('asset-scoring');
  if (!selection) {
    return {
      skipped: true,
      reason:
        'No vision model is available. Configure one in Settings → AI & Models → Vision model, or add an OpenRouter/Gemini/Ollama vision model.',
    };
  }
  const model = resolveVisionModel(selection.providerId, selection.modelId);
  if (!model) {
    return {
      skipped: true,
      reason: `Vision model ${selection.providerId}/${selection.modelId} could not be resolved. Check the provider key and model id in Settings → AI & Models → Vision model.`,
    };
  }

  try {
    const [reference, render] = await Promise.all([
      fs.readFile(input.referencePath),
      fs.readFile(input.renderPath),
    ]);
    const result = await generateText({
      model: model as never,
      system: `You are an architectural visual quality critic. Compare the reference image (first image) with a camera-matched Blender preview of a model being built (second image).

Evaluate the model, not the render quality. Focus on:
- silhouette and massing proportions
- roof form and overhang
- facade rhythm, storeys, glazing and canopy
- signage presence and placement
- obvious missing or extra volumes
- scale cues (doors, floors, vehicles)

Respond with JSON only:
{
  "match": number,   // 0..1
  "issues": string[] // specific, actionable geometry issues
}

If the geometry broadly matches but needs refinement, use 0.6–0.8. If major volumes are wrong or missing, use < 0.5. Do not comment on lighting, materials polish, or render noise unless they hide geometry.`,
      prompt: [
        {
          role: 'user',
          content: [
            { type: 'image' as const, image: new Uint8Array(reference) },
            { type: 'image' as const, image: new Uint8Array(render) },
            {
              type: 'text' as const,
              text: `Building brief: ${input.brief}${
                input.checklist ? `\nChecklist: ${input.checklist}` : ''
              }`,
            },
          ],
        },
      ],
    });
    const text = result.text?.trim() ?? '{}';
    const json = JSON.parse(text) as { match?: number; issues?: string[] };
    return {
      skipped: false,
      match:
        typeof json.match === 'number'
          ? Math.max(0, Math.min(1, json.match))
          : 0,
      issues: Array.isArray(json.issues)
        ? json.issues.filter((issue): issue is string => typeof issue === 'string')
        : [],
    };
  } catch (error) {
    return {
      skipped: false,
      match: 0,
      issues: [
        `Reference critic failed: ${error instanceof Error ? error.message : String(error)}`,
      ],
    };
  }
}