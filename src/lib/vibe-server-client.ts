import { initServerClient, type NotificationAction, type PushUrgency } from 'vibe-message';

const baseUrl = process.env.NEXT_PUBLIC_NOTIFICATION_BASE_URL;
const appId = process.env.NEXT_PUBLIC_NOTIFICATION_APP_ID;
const secretKey = process.env.NOTIFICATION_SECRET_KEY;

// Ensure we have the required keys
const vibeServerClient =
  baseUrl && appId && secretKey
    ? initServerClient({
        baseUrl,
        appId,
        secretKey,
      })
    : null;

export interface PushMessage {
  title: string;
  body: string;
  /** Page opened when the notification is clicked. */
  url: string;
  /** A newer notification with the same tag replaces the older one on screen. */
  tag: string;
  /** Seconds to keep trying an offline device; after that the message is stale. */
  ttl: number;
  /** Up to 2 buttons. */
  actions?: NotificationAction[];
  /** "high" also bypasses the quiet hours and daily cap set in the vibe-message dashboard. */
  urgency?: PushUrgency;
  /** Undelivered pushes with the same key are replaced by the newest (max 32 chars). */
  collapseKey?: string;
  /** The same key within 24 h sends only once (max 255 chars). */
  idempotencyKey?: string;
}

/**
 * Send a push to users by email (the id their browsers register with).
 * Returns false if there was nothing to send to or push is not configured.
 */
export async function sendPush(emails: string[], message: PushMessage): Promise<boolean> {
  // No recipients must never reach the gateway: it reads "no targets" as "everyone".
  if (!vibeServerClient || emails.length === 0) return false;

  const { title, body, url, tag, actions, ...delivery } = message;
  await vibeServerClient.notification({
    notificationData: {
      title,
      body,
      icon: '/favicon.ico',
      click_action: url,
      tag,
      renotify: true,
      actions,
    },
    externalUsers: emails,
    ...delivery,
  });
  return true;
}

export const MINUTE_S = 60;
export const HOUR_S = 60 * MINUTE_S;

/** "Target hours reached" push, sent by the cron job and by the client's own trigger. */
export function workdayCompletePush(idempotencyKey?: string): PushMessage {
  return {
    title: 'Workday Complete! 🎉',
    body: 'You have completed your target hours and are now entering Overtime.',
    url: '/dashboard',
    tag: 'workday-complete',
    ttl: 4 * HOUR_S,
    urgency: 'high',
    idempotencyKey,
  };
}

/** Periodic progress push. Only the latest one matters, so older ones are replaced. */
export function progressPush(completed: string, remaining: string, idempotencyKey?: string): PushMessage {
  return {
    title: 'Work Tracker Progress ⏱️',
    body: `You have completed ${completed}, ${remaining} left.`,
    url: '/dashboard',
    tag: 'work-progress',
    ttl: 30 * MINUTE_S,
    collapseKey: 'work-progress',
    idempotencyKey,
  };
}
