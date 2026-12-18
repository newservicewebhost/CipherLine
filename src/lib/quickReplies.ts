import type { QuickReplyItem } from './types';

export const QUICK_REPLIES_STORAGE_KEY = 'cl_quick_replies';

export const DEFAULT_QUICK_REPLIES: QuickReplyItem[] = [
  { shortcut: 'omw', text: 'On my way!' },
  { shortcut: '5m', text: 'Give me 5 minutes, wrapping up now.' },
  { shortcut: 'soundsgood', text: 'Sounds great, let us do it!' },
  { shortcut: 'calllater', text: 'In a meeting right now — can we call later?' },
  { shortcut: 'thanks', text: 'Thank you so much! Appreciate it.' },
];

export const BUSINESS_QUICK_REPLY_PACK: QuickReplyItem[] = [
  {
    shortcut: 'welcome',
    text: 'Thanks for contacting us on CipherLine! How can we help you today?',
  },
  {
    shortcut: 'hours',
    text: 'Our team is available Mon–Sat, 9:00 AM – 7:00 PM. We will reply shortly!',
  },
  {
    shortcut: 'catalog',
    text: 'Tap our profile name above to browse our live services catalog and instant booking rates.',
  },
  {
    shortcut: 'payment',
    text: 'We have sent your encrypted invoice card here — you can pay via card or submit your UPI reference.',
  },
];

export const BUSINESS_CRM_LABELS = [
  'New Lead',
  'Pending Payment',
  'Paid',
  'VIP Client',
  'Follow Up',
  'Order Complete',
];

export function sanitizeQuickReplies(items: QuickReplyItem[]): QuickReplyItem[] {
  const seen = new Set<string>();
  const out: QuickReplyItem[] = [];
  for (const item of items) {
    const cleanShortcut = String(item?.shortcut || '')
      .trim()
      .replace(/^\/+/, '')
      .replace(/\s+/g, '')
      .slice(0, 24);
    const cleanText = String(item?.text || '').trim().slice(0, 300);
    if (!cleanShortcut || !cleanText) continue;
    const key = cleanShortcut.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ shortcut: cleanShortcut, text: cleanText });
    if (out.length >= 20) break;
  }
  return out;
}

export function loadLocalQuickReplies(): QuickReplyItem[] {
  try {
    const raw = localStorage.getItem(QUICK_REPLIES_STORAGE_KEY);
    if (!raw) return DEFAULT_QUICK_REPLIES;
    const parsed = JSON.parse(raw) as QuickReplyItem[];
    if (Array.isArray(parsed) && parsed.length > 0) {
      const cleaned = sanitizeQuickReplies(parsed);
      return cleaned.length > 0 ? cleaned : DEFAULT_QUICK_REPLIES;
    }
  } catch {
    // ignore storage errors
  }
  return DEFAULT_QUICK_REPLIES;
}

export function saveLocalQuickReplies(items: QuickReplyItem[]): QuickReplyItem[] {
  const cleaned = sanitizeQuickReplies(items);
  try {
    localStorage.setItem(QUICK_REPLIES_STORAGE_KEY, JSON.stringify(cleaned));
    window.dispatchEvent(new CustomEvent('cipherline-quick-replies-change', { detail: cleaned }));
  } catch {
    // ignore storage errors
  }
  return cleaned;
}
