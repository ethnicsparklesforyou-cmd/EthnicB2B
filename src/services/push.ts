/**
 * OS push notifications (Firebase Cloud Messaging): what shows in the system tray when the app is
 * closed or in the background, like food-delivery apps. The backend sends them for every
 * notification created in Admin → Push Notifications (see JwelleryBackend services/pushService.js).
 *
 * - Foreground: nothing is shown by the OS; the live socket banner in NotificationContext covers it.
 * - Tap on a tray notification: opens the linked product / category / search, like the in-app feed.
 * - Until google-services.json / GoogleService-Info.plist are added, Firebase is not configured and
 *   every function here is a silent no-op, so the app keeps working exactly as before.
 */
import { Linking, PermissionsAndroid, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { API_BASE_URL } from './api';
import { apiFetch } from './http';
import { CURRENT_APP_VERSION } from './appUpdate';
import type { AppNotification, StoreKey } from './notifications';

type Firebase = {
  m: typeof import('@react-native-firebase/messaging');
  messaging: ReturnType<typeof import('@react-native-firebase/messaging').getMessaging>;
};
type RemoteMessage = {
  messageId?: string;
  data?: Record<string, unknown>;
  notification?: { title?: string; body?: string; android?: { imageUrl?: string } };
};

let firebase: Firebase | null | undefined;

/** Firebase messaging, or null when the native config file isn't bundled in this build. */
function getFirebase(): Firebase | null {
  if (firebase !== undefined) return firebase;
  try {
    const app = require('@react-native-firebase/app');
    if (!app.getApps().length) {
      firebase = null;
    } else {
      const m = require('@react-native-firebase/messaging');
      firebase = { m, messaging: m.getMessaging() };
    }
  } catch {
    firebase = null;
  }
  return firebase;
}

export const isPushAvailable = () => getFirebase() !== null;

/* ───────────── Permission ───────────── */

const ANDROID_ASKED_KEY = 'push:androidPermissionAsked';

/**
 * Ask once. iOS shows its system prompt only the first time anyway; on Android 13+ we ask once per
 * install so a "Don't allow" isn't followed by a prompt on every launch. If the customer later turns
 * notifications on in system settings, the next launch picks that up.
 */
async function ensurePermission(fb: Firebase): Promise<boolean> {
  if (Platform.OS === 'android') {
    if (Number(Platform.Version) < 33) return true; // granted at install before Android 13
    const perm = PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS;
    if (await PermissionsAndroid.check(perm)) return true;
    if (await AsyncStorage.getItem(ANDROID_ASKED_KEY)) return false;
    await AsyncStorage.setItem(ANDROID_ASKED_KEY, '1');
    return (await PermissionsAndroid.request(perm)) === PermissionsAndroid.RESULTS.GRANTED;
  }
  const status = await fb.m.requestPermission(fb.messaging, { alert: true, badge: true, sound: true });
  return status === fb.m.AuthorizationStatus.AUTHORIZED || status === fb.m.AuthorizationStatus.PROVISIONAL;
}

/** One permission request per app session, shared by every caller (concurrent calls used to race). */
let permissionOnce: Promise<boolean> | null = null;
const hasPermission = (fb: Firebase) => {
  if (!permissionOnce) permissionOnce = ensurePermission(fb).catch(() => false);
  return permissionOnce;
};

/**
 * Where the customer stands with notifications, for the "turn on notifications" banner:
 *  granted     on
 *  askable     never asked yet: the system prompt can be shown
 *  blocked     declined (or switched off): only the phone's Settings can turn them on
 *  unavailable push isn't set up in this build
 */
export type PushPermission = 'granted' | 'askable' | 'blocked' | 'unavailable';

export async function getPushPermission(): Promise<PushPermission> {
  const fb = getFirebase();
  if (!fb) return 'unavailable';
  try {
    const S = fb.m.AuthorizationStatus;
    const status = await fb.m.hasPermission(fb.messaging); // Android: areNotificationsEnabled()
    if (status === S.AUTHORIZED || status === S.PROVISIONAL || status === S.EPHEMERAL) return 'granted';
    if (Platform.OS === 'ios') return status === S.NOT_DETERMINED ? 'askable' : 'blocked';
    const canPrompt = Number(Platform.Version) >= 33 && !(await AsyncStorage.getItem(ANDROID_ASKED_KEY));
    return canPrompt ? 'askable' : 'blocked';
  } catch {
    return 'unavailable';
  }
}

/** Show the system prompt (when it may still be shown). Returns the new state. */
export async function requestPushPermission(): Promise<PushPermission> {
  const fb = getFirebase();
  if (!fb) return 'unavailable';
  permissionOnce = null; // ask now, even if this session already checked
  await hasPermission(fb);
  return getPushPermission();
}

/** Call when notifications were switched on outside the app (Settings), so registration re-checks. */
export const resetPushPermissionCache = () => {
  permissionOnce = null;
};

/** The app's page in the phone's Settings (Notifications is one tap from there on both platforms). */
export const openPushSettings = () => Linking.openSettings().catch(() => {});

/* ───────────── Device registration ───────────── */

let lastRegistered = '';
// Registrations run one after another and only the newest login state is sent, so a slow
// "logged-out" registration can never overwrite the signed-in one.
let registrationSeq = 0;
let sendQueue: Promise<void> = Promise.resolve();
const queueRegistration = (seq: number, store: StoreKey, fcmToken: string, authToken: string | null) => {
  sendQueue = sendQueue
    .then(() => (seq === registrationSeq ? sendRegistration(store, fcmToken, authToken) : undefined))
    .catch(() => {});
  return sendQueue;
};

async function sendRegistration(store: StoreKey, fcmToken: string, authToken: string | null) {
  const key = `${store}|${fcmToken}|${authToken || ''}`;
  if (key === lastRegistered) return;
  const res = await apiFetch(`${API_BASE_URL}notifications/devices`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
    },
    // Without a login token the backend stores the install with no user: it still gets
    // store-wide offers, and personal pushes stop after logout.
    body: JSON.stringify({ app: store, platform: Platform.OS, token: fcmToken, appVersion: CURRENT_APP_VERSION }),
  });
  if (res.ok) lastRegistered = key;
}

/**
 * Register this install for push (asks permission the first time). Call on start and whenever the
 * signed-in customer changes. Returns an unsubscribe for the token-refresh listener.
 */
export async function registerForPush(store: StoreKey, authToken: string | null): Promise<() => void> {
  const seq = ++registrationSeq;
  const fb = getFirebase();
  if (!fb) return () => {};
  try {
    if (!(await hasPermission(fb))) return () => {};
    const fcmToken = await fb.m.getToken(fb.messaging);
    if (seq !== registrationSeq) return () => {}; // login state changed meanwhile: the newer call registers
    if (fcmToken) await queueRegistration(seq, store, fcmToken, authToken);
    if (seq !== registrationSeq) return () => {};
    return fb.m.onTokenRefresh(fb.messaging, t => {
      queueRegistration(seq, store, t, authToken);
    });
  } catch {
    return () => {}; // no Play Services / APNs not ready / offline: retried on next launch or login
  }
}

/* ───────────── Incoming messages ───────────── */

const text = (v: unknown) => (v === undefined || v === null || v === '' ? null : String(v));

/** Rebuild the feed item from a push payload (data fields set by the backend's buildMessage). */
export function notificationFromPush(msg: RemoteMessage | null | undefined): AppNotification | null {
  const d = msg?.data || {};
  const id = Number(d.notificationId);
  if (!Number.isFinite(id) || id <= 0) return null;
  return {
    id,
    title: msg?.notification?.title || '',
    message: msg?.notification?.body || '',
    category: (text(d.category) || 'announcement') as AppNotification['category'],
    imageUrl: text(msg?.notification?.android?.imageUrl),
    actionType: (text(d.actionType) || 'none') as AppNotification['actionType'],
    actionValue: text(d.actionValue),
    actionMeta: text(d.actionMeta),
    actionLabel: text(d.actionLabel),
    publishAt: new Date().toISOString(),
    expiresAt: null,
    isRead: false,
  };
}

/**
 * Taps on tray notifications: from background (listener) and from a cold start (initial message).
 * Returns an unsubscribe.
 */
export function listenForPushTaps(onTap: (n: AppNotification) => void): () => void {
  const fb = getFirebase();
  if (!fb) return () => {};
  const handle = (msg: RemoteMessage | null) => {
    const n = notificationFromPush(msg);
    if (n) onTap(n);
  };
  const unsubscribe = fb.m.onNotificationOpenedApp(fb.messaging, handle as any);
  fb.m.getInitialNotification(fb.messaging).then(handle as any).catch(() => {});
  return unsubscribe;
}

/** Push received while the app is open (the OS shows nothing then). */
export function listenForForegroundPush(onMessage: (n: AppNotification) => void): () => void {
  const fb = getFirebase();
  if (!fb) return () => {};
  return fb.m.onMessage(fb.messaging, msg => {
    const n = notificationFromPush(msg as RemoteMessage);
    if (n) onMessage(n);
  });
}

/**
 * Must run at startup, outside React (index.js). The tray notification itself is drawn by the OS;
 * this only keeps Firebase from warning that no background handler exists.
 */
export function registerBackgroundPushHandler() {
  const fb = getFirebase();
  if (!fb) return;
  fb.m.setBackgroundMessageHandler(fb.messaging, async () => {});
}
