const DRAFTS_STORAGE_KEY = 'cipherline_drafts_v1';

export function getAllChatDrafts(): Record<string, string> {
  try {
    const raw = localStorage.getItem(DRAFTS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return {};
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof v === 'string' && v.trim().length > 0) {
        out[k] = v;
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function getChatDraft(chatId: string): string {
  return getAllChatDrafts()[chatId] || '';
}

export function saveChatDraft(chatId: string, text: string): void {
  try {
    const all = getAllChatDrafts();
    if (text.trim().length === 0) {
      if (!(chatId in all)) return;
      delete all[chatId];
    } else {
      all[chatId] = text;
    }
    localStorage.setItem(DRAFTS_STORAGE_KEY, JSON.stringify(all));
    window.dispatchEvent(new CustomEvent('cipherline-drafts-change', { detail: all }));
  } catch {
    // Ignore storage quota issues
  }
}

export function clearChatDraft(chatId: string): void {
  saveChatDraft(chatId, '');
}
