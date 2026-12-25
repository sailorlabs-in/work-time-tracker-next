import { getInstallState, initNotificationClient, isSupported } from 'vibe-message';

const baseUrl = process.env.NEXT_PUBLIC_NOTIFICATION_BASE_URL;
const appId = process.env.NEXT_PUBLIC_NOTIFICATION_APP_ID;
const publicKey = process.env.NEXT_PUBLIC_NOTIFICATION_PUBLIC_KEY;

if (
  typeof window !== 'undefined' &&
  process.env.NODE_ENV !== 'production' &&
  (!baseUrl || !appId || !publicKey)
) {
  console.warn('[VIBE] Push notifications disabled: NEXT_PUBLIC_NOTIFICATION_* env vars are not all set');
}

// The app's single service worker (public/sw.js) imports the push handlers,
// so vibe-message must register that file instead of its default /push-sw.js —
// two workers on scope "/" would keep replacing each other.
const SERVICE_WORKER_PATH = '/sw.js';

/** localStorage: ISO time until which pushes to this browser are paused. */
const MUTED_UNTIL_KEY = 'wtt_push_muted_until';
/** Where the app remembered the registered user before vibe-message 1.2 did it itself. */
const LEGACY_USER_EMAIL_KEY = 'wtt_user_email';

/** Fired on window when this browser was registered for pushes. */
export const PUSH_ENABLED_EVENT = 'wtt-push-enabled';

/** The push client, or null on the server and when push is not configured. */
export const vibeClient =
  typeof window !== 'undefined' && baseUrl && appId && publicKey
    ? initNotificationClient({ baseUrl, appId, publicKey })
    : null;

/**
 * URL to register the service worker with. vibe-message 1.2 adds the gateway
 * and app id to the query (push-sw.js reads them to report clicks and refreshed
 * subscriptions). This must match what the SDK builds: a different URL on the
 * same scope is a different worker, and the two would replace each other.
 */
export function serviceWorkerUrl(): string {
  if (!baseUrl || !appId || !publicKey) return SERVICE_WORKER_PATH;
  const gateway = encodeURIComponent(baseUrl.replace(/\/+$/, ''));
  return `${SERVICE_WORKER_PATH}?baseUrl=${gateway}&appId=${encodeURIComponent(appId)}`;
}

function readStorage(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string | null): void {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // storage unavailable (private mode etc.)
  }
}

/**
 * Register this browser for the user's pushes; asks for permission if needed.
 * If another user was registered here before, their registration is removed.
 */
export async function enablePush(email: string): Promise<void> {
  if (!vibeClient) throw new Error('Push notifications are not configured');

  const legacyEmail = readStorage(LEGACY_USER_EMAIL_KEY);
  if (legacyEmail && legacyEmail !== email && !vibeClient.getExternalUserId()) {
    await vibeClient.unregisterDevice(legacyEmail).catch(() => {});
  }

  await vibeClient.login(email, {
    serviceWorkerPath: SERVICE_WORKER_PATH,
    serviceWorkerScope: '/',
  });
  writeStorage(LEGACY_USER_EMAIL_KEY, null);
  window.dispatchEvent(new Event(PUSH_ENABLED_EVENT));
}

/** Remove this browser's push registration (sign-out). */
export async function disablePush(): Promise<void> {
  writeStorage(MUTED_UNTIL_KEY, null);
  await vibeClient?.logout();
}

/** When pushes to this browser resume, or null if they are not paused. */
export function getMutedUntil(): Date | null {
  const stored = readStorage(MUTED_UNTIL_KEY);
  const until = stored ? new Date(stored) : null;
  return until && until.getTime() > Date.now() ? until : null;
}

/** Pause pushes to this browser for some hours. Pushes sent meanwhile are skipped. */
export async function pausePush(hours: number): Promise<void> {
  if (!vibeClient) return;
  writeStorage(MUTED_UNTIL_KEY, await vibeClient.mute(hours));
}

export async function resumePush(): Promise<void> {
  if (!vibeClient) return;
  await vibeClient.unmute();
  writeStorage(MUTED_UNTIL_KEY, null);
}

export type PushDeviceStatus =
  | 'unavailable' // not configured, or the browser has no web push
  | 'needs-install' // iOS: only works from the Home Screen app
  | 'blocked'
  | 'off'
  | 'on';

export function getPushDeviceStatus(email: string): PushDeviceStatus {
  if (!vibeClient) return 'unavailable';
  if (getInstallState().needsInstallForPush) return 'needs-install';
  if (!isSupported()) return 'unavailable';
  const permission = vibeClient.getPermissionState();
  if (permission === 'denied') return 'blocked';
  return permission === 'granted' && vibeClient.getExternalUserId() === email ? 'on' : 'off';
}
