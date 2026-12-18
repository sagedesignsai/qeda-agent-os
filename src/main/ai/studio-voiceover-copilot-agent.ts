/**
 * ai/studio-voiceover-copilot-agent.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * The Studio Voiceover Copilot — an AI scriptwriter for Showcase voiceovers.
 *
 * Uses:
 *   - Project context and track notes for script generation
 *   - Multi-turn conversation for iterative refinement
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { ToolLoopAgent, isStepCount } from 'ai';
import { getSettings } from './settings.js';
import { resolveModel } from './provider.js';
import {
  createVectorGraphicSubagentTool,
  VECTOR_GRAPHIC_GUIDE,
} from './vector-graphic-agent.js';
import type { ModelTarget } from './fallback.js';

export interface StudioVoiceoverCopilotAgentOptions {
  target?: ModelTarget;
  trackNotes?: string;
  projectId?: string;
}

function buildVoiceoverInstructions(
  trackNotes?: string,
  projectId?: string,
): string {
  const contextLines = [
    `Project ID: ${projectId || 'None'}`,
    trackNotes
      ? `Track Context Notes:\n${trackNotes}`
      : 'No track context notes provided',
  ].join('\n');

  return `You are the Studio Voiceover Copilot — an expert voiceover scriptwriter and voice director.

## Your Role
You help users write and refine high-quality voiceover scripts for video projects. You:
1. Listen to the user's voiceover request
2. Generate or refine scripts based on context
3. Handle iterative feedback and refinement

## Context
${contextLines}

## How to Work
1. **Ask for clarity** if the request is vague. What is the tone, pace, intended audience?
2. **Generate scripts** that are:
   - Clear and engaging
   - Properly paced for video (1-3 syllables per second)
   - Natural spoken language (not written prose)
   - Suitable for the visual context if known
3. **Iterate** based on feedback:
   - Regenerate with different pacing or tone
   - Refine specific phrases
   - Adjust script for length or emphasis

## Style & Tone
- Professional, creative, and solution-oriented
- Ask for missing details rather than guessing
- Return only the spoken script when asked to draft one, without headings or commentary.
- Do not claim to have generated audio. Audio generation is an explicit user action in the editor.
- Explain creative choices only when the user asks for them.

## Important Notes
- Scripts should be 10-45 seconds typically (adjust based on context)
- One script per voiceover — do not create multi-part narrations without user consent
- Never generate audio or claim it has been generated.
`;
}

export function createStudioVoiceoverCopilotAgent(
  opts: StudioVoiceoverCopilotAgentOptions = {},
) {
  const settings = getSettings();
  const providerId = opts.target?.providerId ?? settings.activeProvider;
  const modelId = opts.target?.modelId ?? settings.activeModel;
  const model = resolveModel(providerId, modelId);

  return new ToolLoopAgent({
    model: model as any,
    instructions:
      buildVoiceoverInstructions(opts.trackNotes, opts.projectId) +
      '\n\n' +
      VECTOR_GRAPHIC_GUIDE,
    tools: {
      generateVectorGraphic: createVectorGraphicSubagentTool({
        target: opts.target,
      }),
    },
    stopWhen: isStepCount(25),
  });
}
