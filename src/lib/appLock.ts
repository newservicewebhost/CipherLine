const APP_LOCK_KEY = 'cipherline_applock_v1';

export interface AppLockConfig {
  enabled: boolean;
  pinHash: string;
  salt: string;
  autoLockMs: number; // 0 = manual only, -1 = lock on tab hide, >0 = idle timeout ms
}

function toHex(buf: ArrayBuffer): string {
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function hashPinWithSalt(pin: string, salt: string): Promise<string> {
  const enc = new TextEncoder();
  const data = enc.encode(`${salt}:${pin}`);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return toHex(digest);
}

export function getAppLockConfig(): AppLockConfig {
  try {
    const raw = localStorage.getItem(APP_LOCK_KEY);
    if (!raw) {
      return { enabled: false, pinHash: '', salt: '', autoLockMs: 300000 };
    }
    const parsed = JSON.parse(raw) as Partial<AppLockConfig>;
    return {
      enabled: Boolean(parsed.enabled && parsed.pinHash && parsed.salt),
      pinHash: typeof parsed.pinHash === 'string' ? parsed.pinHash : '',
      salt: typeof parsed.salt === 'string' ? parsed.salt : '',
      autoLockMs: typeof parsed.autoLockMs === 'number' ? parsed.autoLockMs : 300000,
    };
  } catch {
    return { enabled: false, pinHash: '', salt: '', autoLockMs: 300000 };
  }
}

function broadcastConfig(cfg: AppLockConfig): void {
  localStorage.setItem(APP_LOCK_KEY, JSON.stringify(cfg));
  window.dispatchEvent(new CustomEvent('cipherline-applock-change', { detail: cfg }));
}

export async function enableAppLockPin(
  pin: string,
  autoLockMs = 300000,
): Promise<AppLockConfig> {
  const clean = pin.trim();
  if (!/^\d{4,8}$/.test(clean)) {
    throw new Error('PIN must be 4 to 8 digits.');
  }
  const saltBytes = crypto.getRandomValues(new Uint8Array(16));
  const salt = toHex(saltBytes.buffer);
  const pinHash = await hashPinWithSalt(clean, salt);
  const cfg: AppLockConfig = {
    enabled: true,
    pinHash,
    salt,
    autoLockMs,
  };
  broadcastConfig(cfg);
  return cfg;
}

export function updateAppLockTimeout(autoLockMs: number): AppLockConfig {
  const prev = getAppLockConfig();
  const next: AppLockConfig = { ...prev, autoLockMs };
  broadcastConfig(next);
  return next;
}

export function disableAppLockPin(): AppLockConfig {
  const next: AppLockConfig = {
    enabled: false,
    pinHash: '',
    salt: '',
    autoLockMs: 300000,
  };
  broadcastConfig(next);
  return next;
}

export async function verifyAppLockPin(pin: string): Promise<boolean> {
  const cfg = getAppLockConfig();
  if (!cfg.enabled || !cfg.pinHash || !cfg.salt) return true;
  const candidate = await hashPinWithSalt(pin.trim(), cfg.salt);
  return candidate === cfg.pinHash;
}

const FOLDER_PIN_KEY = 'cipherline_locked_chats_pin_v1';

interface StoredFolderPin {
  pinHash: string;
  salt: string;
}

export function getHasLockedFolderPin(): boolean {
  try {
    const raw = localStorage.getItem(FOLDER_PIN_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<StoredFolderPin>;
      if (parsed?.pinHash && parsed?.salt) return true;
    }
  } catch {
    // ignore
  }
  return getAppLockConfig().enabled;
}

export async function setLockedFolderPin(pin: string): Promise<void> {
  const clean = pin.trim();
  if (!/^\d{4,8}$/.test(clean)) {
    throw new Error('PIN must be 4 to 8 digits.');
  }
  const saltBytes = crypto.getRandomValues(new Uint8Array(16));
  const salt = toHex(saltBytes.buffer);
  const pinHash = await hashPinWithSalt(clean, salt);
  localStorage.setItem(FOLDER_PIN_KEY, JSON.stringify({ pinHash, salt }));
}

export async function verifyLockedFolderPin(pin: string): Promise<boolean> {
  try {
    const raw = localStorage.getItem(FOLDER_PIN_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<StoredFolderPin>;
      if (parsed?.pinHash && parsed?.salt) {
        const candidate = await hashPinWithSalt(pin.trim(), parsed.salt);
        return candidate === parsed.pinHash;
      }
    }
  } catch {
    // fallback to app lock PIN
  }
  return await verifyAppLockPin(pin);
}

