/** Shared procedural-score vocabulary used by Studio IPC. */
export const SFX_KINDS = ['click', 'tick', 'pop', 'chime', 'whoosh'] as const;
export type SfxKind = (typeof SFX_KINDS)[number];

export const MUSIC_MOODS = ['calm', 'driving', 'tense'] as const;
export type MusicMood = (typeof MUSIC_MOODS)[number];
