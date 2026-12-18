const NOTIF_PREF_KEY = 'cl_desktop_notifications';

export type NotificationStatus = NotificationPermission | 'unsupported';

export function getNotificationPermissionState(): NotificationStatus {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  return Notification.permission;
}

export function isNotificationsEnabled(): boolean {
  try {
    return (
      getNotificationPermissionState() === 'granted' &&
      localStorage.getItem(NOTIF_PREF_KEY) !== 'false'
    );
  } catch {
    return false;
  }
}

export function setNotificationsEnabledPref(enabled: boolean): void {
  try {
    localStorage.setItem(NOTIF_PREF_KEY, enabled ? 'true' : 'false');
  } catch {
    // ignore
  }
}

export async function requestBrowserNotificationPermission(): Promise<NotificationStatus> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  const result = await Notification.requestPermission();
  if (result === 'granted') {
    setNotificationsEnabledPref(true);
  }
  return result;
}

export interface BackgroundNotificationMeta {
  chatId?: string;
  requireInteraction?: boolean;
  vibrate?: boolean;
}

export async function showBackgroundNotification(
  title: string,
  body: string,
  tag: string,
  force = false,
  meta?: BackgroundNotificationMeta,
): Promise<void> {
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  if (!force && !document.hidden) return;
  if (!isNotificationsEnabled()) return;

  if (meta?.vibrate && typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    try {
      navigator.vibrate([200, 100, 200]);
    } catch {
      // Ignore vibration blocks
    }
  }

  const options: NotificationOptions & { renotify?: boolean } = {
    body,
    tag,
    icon: '/pwa-192x192.png',
    badge: '/pwa-192x192.png',
    requireInteraction: Boolean(meta?.requireInteraction),
    renotify: Boolean(meta?.requireInteraction),
    data: meta?.chatId ? { chatId: meta.chatId } : undefined,
  };

  try {
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg) {
        await reg.showNotification(title, options);
        return;
      }
    }
    const n = new Notification(title, options);
    n.onclick = () => {
      window.focus();
      if (meta?.chatId) {
        window.dispatchEvent(new CustomEvent('cipherline-open-chat', { detail: meta.chatId }));
      }
      n.close();
    };
  } catch {
    // Ignore permission or browser sandbox blocks
  }
}

export function updateAppUnreadBadge(totalUnread: number): void {
  if (typeof document !== 'undefined') {
    document.title =
      totalUnread > 0
        ? `(${totalUnread > 99 ? '99+' : totalUnread}) CipherLine`
        : 'CipherLine — Encrypted Messaging, HD Video Calls & Channels';
  }
  if (typeof navigator === 'undefined') return;
  const nav = navigator as Navigator & {
    setAppBadge?: (count?: number) => Promise<void>;
    clearAppBadge?: () => Promise<void>;
  };
  try {
    if (totalUnread > 0 && nav.setAppBadge) {
      nav.setAppBadge(totalUnread).catch(() => {});
    } else if (totalUnread === 0 && nav.clearAppBadge) {
      nav.clearAppBadge().catch(() => {});
    }
  } catch {
    // Ignore unsupported badge API
  }
}
