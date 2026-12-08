/** Personal inbox preferences for conversation list (device-local, per user). */

export type ConversationListPref = {
  pinned?: boolean;
  archived?: boolean;
  favorite?: boolean;
  markedUnread?: boolean;
};

type PrefMap = Record<string, ConversationListPref>;

function keyFor(userId: string): string {
  return `bceco.conversationListPrefs.${userId}`;
}

export function readConversationListPrefs(userId: string): PrefMap {
  try {
    const raw = localStorage.getItem(keyFor(userId));
    if (!raw) return {};
    const parsed = JSON.parse(raw) as PrefMap;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function writeConversationListPrefs(userId: string, prefs: PrefMap): void {
  localStorage.setItem(keyFor(userId), JSON.stringify(prefs));
}

export function getConversationPref(userId: string, conversationId: string): ConversationListPref {
  return readConversationListPrefs(userId)[conversationId] || {};
}

export function patchConversationPref(
  userId: string,
  conversationId: string,
  patch: Partial<ConversationListPref>
): ConversationListPref {
  const all = readConversationListPrefs(userId);
  const next = { ...(all[conversationId] || {}), ...patch };
  // Drop empty keys
  for (const k of Object.keys(next) as Array<keyof ConversationListPref>) {
    if (next[k] === false) delete next[k];
  }
  if (Object.keys(next).length === 0) delete all[conversationId];
  else all[conversationId] = next;
  writeConversationListPrefs(userId, all);
  return next;
}
