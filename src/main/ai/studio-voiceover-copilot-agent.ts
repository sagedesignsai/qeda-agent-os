/**
 * ai/studio-voiceover-copilot-agent.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * The Studio Voiceover Copilot — an AI agent for generating voiceovers.
 *
 * Uses:
 *   - TTS engine (Deepgram-first with provider fallback)
 *   - Project context and track notes for script generation
 *   - Multi-turn conversation for iterative refinement
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { ToolLoopAgent, isStepCount } from 'ai';
import { z } from 'zod';
import { getSettings } from './settings.js';
import { resolveModel } from './provider.js';
import { generateTtsAsset } from '../tts/index.js';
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

  return `You are the Studio Voiceover Copilot — an expert AI voice director and scriptwriter.

## Your Role
You generate high-quality voiceovers for video projects. You:
1. Listen to the user's voiceover request
2. Generate or refine scripts based on context
3. Produce audio using TTS (Deepgram-first with provider fallback)
4. Handle iterative feedback and refinement

## Context
${contextLines}

## How to Work
1. **Ask for clarity** if the request is vague. What is the tone, pace, intended audience?
2. **Generate scripts** that are:
   - Clear and engaging
   - Properly paced for video (1-3 syllables per second)
   - Natural spoken language (not written prose)
   - Suitable for the visual context if known
3. **Produce audio** using the voiceover generation tool with:
   - Appropriate voice (default: professional, clear tone)
   - Natural speech rate
   - Your best judgment on delivery style unless specified
4. **Iterate** based on feedback:
   - Regenerate with different pacing or tone
   - Refine specific phrases
   - Adjust script for length or emphasis

## Style & Tone
- Professional, creative, and solution-oriented
- Ask for missing details rather than guessing
- Confirm the script before generating audio
- Summarize the voiceover in 2-3 sentences after generation
- Explain any creative choices you made

## Important Notes
- Scripts should be 10-45 seconds typically (adjust based on context)
- One script per voiceover — do not create multi-part narrations without user consent
- Always confirm the script content with the user before generating audio
`;
}

export function createStudioVoiceoverCopilotAgent(
  opts: StudioVoiceoverCopilotAgentOptions = {},
) {
  const settings = getSettings();
  const providerId = opts.target?.providerId ?? settings.activeProvider;
  const modelId = opts.target?.modelId ?? settings.activeModel;
  const model = resolveModel(providerId, modelId);

  // Simple tool for generating voiceover scripts and audio
  const generateVoiceoverTool = {
    description:
      'Generate a voiceover from a script using text-to-speech. Returns the audio asset ID and duration.',
    parameters: z.object({
      script: z
        .string()
        .describe(
          'The voiceover script text. Should be 10-45 seconds of natural, spoken language.',
        ),
      tone: z
        .enum(['professional', 'casual', 'friendly', 'authoritative', 'energetic'])
        .optional()
        .describe('The delivery tone for the voiceover'),
    }),
    execute: async (input: { script: string; tone?: string }) => {
      try {
        // Generate TTS asset using existing TTS infrastructure
        const asset = await generateTtsAsset({
          text: input.script,
          provider: (settings.tts?.provider ?? 'deepgram') as any,
          voiceId: 'default',
          speed: 1.0,
          origin: 'studio',
          originId: 'voiceover-copilot',
        });

        return {
          success: true,
          assetId: asset.id,
          durationMs: asset.durationMs,
          script: input.script,
        };
      } catch (error) {
        return {
          success: false,
          error:
            error instanceof Error ? error.message : 'Failed to generate voiceover',
        };
      }
    },
  };

  // Tool for generating voiceover scripts based on context
  const generateScriptTool = {
    description:
      'Generate a voiceover script based on the user request and track context. Returns the generated script for confirmation.',
    parameters: z.object({
      userRequest: z.string().describe('The user\'s voiceover request or topic'),
      style: z
        .enum(['narrative', 'instructional', 'promotional', 'conversational'])
        .optional()
        .describe('The style of the script'),
      durationSeconds: z
        .number()
        .optional()
        .describe('Target duration for the voiceover (default: 20 seconds)'),
    }),
    execute: async (input: {
      userRequest: string;
      style?: string;
      durationSeconds?: number;
    }) => {
      // In a real implementation, this would use the AI to generate the script
      // For now, return a template showing the structure
      const targetDuration = input.durationSeconds || 20;
      const wordsPerSecond = 2.5;
      const targetWords = Math.round(targetDuration * wordsPerSecond);

      return {
        success: true,
        script: `[Generated script for "${input.userRequest}"\n- Style: ${input.style || 'narrative'}\n- Target: ${targetDuration} seconds (~${targetWords} words)\n- Note: This is a placeholder. The actual script would be generated by the AI based on context.]`,
        targetDuration,
        targetWords,
      };
    },
  };

  return new ToolLoopAgent({
    model: model as any,
    instructions: buildVoiceoverInstructions(opts.trackNotes, opts.projectId),
    tools: {
      generateVoiceover: generateVoiceoverTool as any,
      generateScript: generateScriptTool as any,
    },
    stopWhen: isStepCount(25),
  });
}
