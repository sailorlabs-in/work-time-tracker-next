import { initNotificationClient } from 'vibe-message';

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

const VAPID_STORAGE_KEY = 'wtt_vapid_key';
const USER_EMAIL_STORAGE_KEY = 'wtt_user_email';

// Only initialize if we have the needed variables and we are on the client side
const baseVibeClient =
  typeof window !== 'undefined' && baseUrl && appId && publicKey
    ? initNotificationClient({
        baseUrl,
        appId,
        publicKey,
      })
    : null;

// ── VAPID Storage Management ──────────────────────────────────────────────────

export function storeVapidKey(vapidKey: string): void {
  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(VAPID_STORAGE_KEY, vapidKey);
    } catch (err) {
      console.warn('Failed to store VAPID key:', err);
    }
  }
}

export function getStoredVapidKey(): string | null {
  if (typeof window !== 'undefined') {
    try {
      return localStorage.getItem(VAPID_STORAGE_KEY);
    } catch (err) {
      console.warn('Failed to retrieve VAPID key:', err);
      return null;
    }
  }
  return null;
}

export function clearVapidKey(): void {
  if (typeof window !== 'undefined') {
    try {
      localStorage.removeItem(VAPID_STORAGE_KEY);
    } catch (err) {
      console.warn('Failed to clear VAPID key:', err);
    }
  }
}

export function storeUserEmail(email: string): void {
  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(USER_EMAIL_STORAGE_KEY, email);
    } catch (err) {
      console.warn('Failed to store user email:', err);
    }
  }
}

export function getStoredUserEmail(): string | null {
  if (typeof window !== 'undefined') {
    try {
      return localStorage.getItem(USER_EMAIL_STORAGE_KEY);
    } catch (err) {
      console.warn('Failed to retrieve user email:', err);
      return null;
    }
  }
  return null;
}

export function clearUserEmail(): void {
  if (typeof window !== 'undefined') {
    try {
      localStorage.removeItem(USER_EMAIL_STORAGE_KEY);
    } catch (err) {
      console.warn('Failed to clear user email:', err);
    }
  }
}

// ── Wrapped Registration Methods ────────────────────────────────────────────────

interface RegisterDeviceOptions {
  externalUserId: string;
}

export async function registerDevice(options: RegisterDeviceOptions): Promise<void> {
  if (!baseVibeClient) {
    console.warn('Vibe client not initialized');
    return;
  }

  try {
    // Store the user email for later reference
    storeUserEmail(options.externalUserId);

    await baseVibeClient.registerDevice({
      serviceWorkerPath: SERVICE_WORKER_PATH,
      serviceWorkerScope: '/',
      ...options,
    });
  } catch (err) {
    console.error('[VAPID] Failed to register device:', err);
    throw err;
  }
}

export async function unregisterDevice(externalUserId: string): Promise<void> {
  if (!baseVibeClient) {
    console.warn('Vibe client not initialized');
    return;
  }

  try {
    // Call the base unregisterDevice method
    await baseVibeClient.unregisterDevice(externalUserId);

    // Clear stored credentials
    clearVapidKey();
    clearUserEmail();
  } catch (err) {
    console.error('[VAPID] Failed to unregister device:', err);
    // Still clear the stored data even if unregistration fails
    clearVapidKey();
    clearUserEmail();
    throw err;
  }
}

// ── Export the base client with wrapped registration methods ──────────────────

export const vibeClient = baseVibeClient ? {
  // Forward all base client methods
  onMessage: baseVibeClient.onMessage.bind(baseVibeClient),
  onBackgroundMessage: baseVibeClient.onBackgroundMessage.bind(baseVibeClient),
  // Override registration methods with localStorage-aware versions
  registerDevice,
  unregisterDevice,
} : null;
