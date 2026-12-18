/**
 * main/ai/chat-attachments.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Converts `ChatContext.attachments` into AI SDK model message content parts:
 *  - Images (png/jpg/webp/gif) -> multimodal `image` parts
 *  - PDFs -> extracted Markdown `text` parts (saved alongside as `.md` when possible)
 *  - Text/code/SVG files -> `text` parts (size-capped)
 *  - Pages/notebooks/artifacts -> structured reference `text` parts
 * ─────────────────────────────────────────────────────────────────────────────
 */

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import type { ChatContext } from '../ipc/channels.js';

type ChatAttachment = NonNullable<ChatContext['attachments']>[number];

const IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif']);
const MAX_TEXT_BYTES = 24 * 1024;
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;

function imageMediaType(ext: string, fallback?: string): string {
  if (fallback && fallback.startsWith('image/')) return fallback;
  switch (ext) {
    case '.png':
      return 'image/png';
    case '.webp':
      return 'image/webp';
    case '.gif':
      return 'image/gif';
    default:
      return 'image/jpeg';
  }
}

function extractPdfToMarkdown(filePath: string, label: string): string {
  // 1. Reuse cached `.md` if already converted
  const mdPath = `${filePath}.md`;
  if (fs.existsSync(mdPath)) {
    return fs.readFileSync(mdPath, 'utf8').slice(0, MAX_TEXT_BYTES);
  }

  // 2. Try `pdftotext` (poppler-utils) if available on Linux/macOS
  let extracted = '';
  try {
    extracted = execFileSync('pdftotext', ['-layout', filePath, '-'], {
      encoding: 'utf8',
      maxBuffer: 4 * 1024 * 1024,
      timeout: 10_000,
    }).trim();
  } catch {
    extracted = '';
  }

  if (!extracted) {
    return `[Attached PDF: ${label} (${filePath}) — could not extract text automatically]`;
  }

  const markdown = `# ${label}\n\n${extracted}\n`;
  try {
    fs.writeFileSync(mdPath, markdown, 'utf8');
  } catch {
    // Best-effort cache write
  }
  return markdown.slice(0, MAX_TEXT_BYTES);
}

export function buildAttachmentParts(
  attachments: ChatContext['attachments'],
): Array<Record<string, unknown>> {
  if (!attachments || attachments.length === 0) return [];
  const parts: Array<Record<string, unknown>> = [];

  for (const att of attachments) {
    if (!att.path || !fs.existsSync(att.path)) {
      parts.push({
        type: 'text',
        text: `[Attached ${att.kind}: ${att.label} (id: ${att.id})]`,
      });
      continue;
    }

    const ext = path.extname(att.path).toLowerCase();
    try {
      const stat = fs.statSync(att.path);
      if (IMAGE_EXTS.has(ext) || att.mimeType?.startsWith('image/')) {
        if (stat.size <= MAX_IMAGE_BYTES && ext !== '.svg') {
          const data = fs.readFileSync(att.path);
          parts.push({
            type: 'image',
            image: data,
            mediaType: imageMediaType(ext, att.mimeType),
          });
          parts.push({
            type: 'text',
            text: `[Attached image: ${att.label} (${att.path})]`,
          });
          continue;
        }
      }

      if (ext === '.pdf' || att.mimeType === 'application/pdf') {
        const md = extractPdfToMarkdown(att.path, att.label);
        parts.push({
          type: 'text',
          text: `### Attached PDF (converted to Markdown): ${att.label}\n\n${md}`,
        });
        continue;
      }

      // Text / code / SVG
      const raw = fs.readFileSync(att.path, 'utf8');
      const truncated =
        raw.length > MAX_TEXT_BYTES
          ? `${raw.slice(0, MAX_TEXT_BYTES)}\n\n... [truncated]`
          : raw;
      parts.push({
        type: 'text',
        text: `### Attached ${att.kind}: ${att.label} (${att.path})\n\`\`\`\n${truncated}\n\`\`\``,
      });
    } catch {
      parts.push({
        type: 'text',
        text: `[Attached ${att.kind}: ${att.label} (${att.path}) — unreadable]`,
      });
    }
  }

  return parts;
}

export function appendAttachmentsToLastUserMessage(
  modelMessages: Array<Record<string, any>>,
  attachments: ChatContext['attachments'],
): Array<Record<string, any>> {
  const parts = buildAttachmentParts(attachments);
  if (parts.length === 0) return modelMessages;

  const copy = [...modelMessages];
  for (let i = copy.length - 1; i >= 0; i--) {
    const msg = copy[i];
    if (msg.role === 'user') {
      const existing = Array.isArray(msg.content)
        ? msg.content
        : [{ type: 'text', text: String(msg.content ?? '') }];
      copy[i] = { ...msg, content: [...existing, ...parts] };
      return copy;
    }
  }
  return copy;
}
