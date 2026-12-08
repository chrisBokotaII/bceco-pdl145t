/** Shared messaging action policy (backend + UI). */
export const MESSAGE_EDIT_WINDOW_MS = 15 * 60 * 1000;
export const MESSAGE_DELETE_EVERYONE_WINDOW_MS = 15 * 60 * 1000;

export const ALLOWED_MESSAGE_REACTIONS = [
  '👍',
  '❤️',
  '😂',
  '😮',
  '😢',
  '🙏',
  '👏',
  '🎉',
] as const;

export type AllowedMessageReaction = (typeof ALLOWED_MESSAGE_REACTIONS)[number];
