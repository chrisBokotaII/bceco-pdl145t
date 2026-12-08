import type { MessagingPreferences } from '../types/domain';

export const MESSAGING_PREFS_KEY = 'bceco.messagingPreferences';

export const DEFAULT_MESSAGING_PREFERENCES: MessagingPreferences = {
  soundEnabled: true,
  inAppNotifications: true,
  unreadBadges: true,
  wallpaperVisible: true,
  textScale: 'md',
  theme: 'system',
};

export function readMessagingPreferences(): MessagingPreferences {
  try {
    const raw = localStorage.getItem(MESSAGING_PREFS_KEY);
    if (!raw) return { ...DEFAULT_MESSAGING_PREFERENCES };
    const parsed = JSON.parse(raw) as Partial<MessagingPreferences>;
    return {
      ...DEFAULT_MESSAGING_PREFERENCES,
      ...parsed,
      textScale: parsed.textScale === 'sm' || parsed.textScale === 'lg' ? parsed.textScale : 'md',
      theme:
        parsed.theme === 'light' || parsed.theme === 'dark' || parsed.theme === 'system'
          ? parsed.theme
          : 'system',
    };
  } catch {
    return { ...DEFAULT_MESSAGING_PREFERENCES };
  }
}

export function writeMessagingPreferences(prefs: MessagingPreferences): void {
  localStorage.setItem(MESSAGING_PREFS_KEY, JSON.stringify(prefs));
}
