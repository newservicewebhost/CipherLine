export type ThemeMode = 'dark' | 'light';
export type AccentId = 'whatsapp' | 'jade' | 'teal' | 'cobalt' | 'amber';
export type ChatTextSize = 'compact' | 'standard' | 'large';

export interface AccentPreset {
  id: AccentId;
  label: string;
  swatch: string;
}

export const ACCENT_PRESETS: AccentPreset[] = [
  { id: 'whatsapp', label: 'WhatsApp 2025', swatch: '#00A884' },
  { id: 'jade', label: 'Cipher Jade', swatch: '#059669' },
  { id: 'teal', label: 'Aegean Teal', swatch: '#0D9488' },
  { id: 'cobalt', label: 'Nordic Cobalt', swatch: '#4F46E5' },
  { id: 'amber', label: 'Signal Brass', swatch: '#D97706' },
];

const THEME_KEY = 'cl_theme_mode';
const ACCENT_KEY = 'cl_accent_id';
const CHAT_TEXT_SIZE_KEY = 'cl_chat_text_size';
const ENTER_TO_SEND_KEY = 'cl_enter_to_send';

export function getStoredTheme(): ThemeMode {
  try {
    const val = localStorage.getItem(THEME_KEY);
    return val === 'light' ? 'light' : 'dark';
  } catch {
    return 'dark';
  }
}

export function getStoredAccent(): AccentId {
  try {
    const val = localStorage.getItem(ACCENT_KEY);
    if (
      val === 'whatsapp' ||
      val === 'jade' ||
      val === 'teal' ||
      val === 'cobalt' ||
      val === 'amber'
    ) {
      return val;
    }
    return 'whatsapp';
  } catch {
    return 'whatsapp';
  }
}

export function getStoredChatTextSize(): ChatTextSize {
  try {
    const val = localStorage.getItem(CHAT_TEXT_SIZE_KEY);
    if (val === 'compact' || val === 'standard' || val === 'large') {
      return val;
    }
    return 'standard';
  } catch {
    return 'standard';
  }
}

export function setStoredChatTextSize(size: ChatTextSize): void {
  try {
    localStorage.setItem(CHAT_TEXT_SIZE_KEY, size);
  } catch {
    // ignore storage limits
  }
  window.dispatchEvent(new CustomEvent('cipherline-chat-prefs-change'));
}

export function getStoredEnterToSend(): boolean {
  try {
    const val = localStorage.getItem(ENTER_TO_SEND_KEY);
    return val === 'false' ? false : true;
  } catch {
    return true;
  }
}

export function setStoredEnterToSend(enabled: boolean): void {
  try {
    localStorage.setItem(ENTER_TO_SEND_KEY, enabled ? 'true' : 'false');
  } catch {
    // ignore storage limits
  }
  window.dispatchEvent(new CustomEvent('cipherline-chat-prefs-change'));
}

export function applyThemePreferences(mode: ThemeMode, accent: AccentId): void {
  const root = document.documentElement;
  if (mode === 'dark') {
    root.classList.add('dark');
  } else {
    root.classList.remove('dark');
  }
  root.setAttribute('data-accent', accent);
  root.style.colorScheme = mode;

  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    metaTheme.setAttribute('content', mode === 'dark' ? '#111B21' : '#F0F2F5');
  }

  try {
    localStorage.setItem(THEME_KEY, mode);
    localStorage.setItem(ACCENT_KEY, accent);
  } catch {
    // ignore storage limits
  }
  window.dispatchEvent(new CustomEvent('cipherline-theme-change', { detail: { mode, accent } }));
}
