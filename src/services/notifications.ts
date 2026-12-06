import { API_BASE_URL } from './api';
import { apiFetch } from './http';

export type StoreKey = 'retail' | 'b2b';

export type AppNotification = {
  id: number;
  title: string;
  message: string;
  category: 'announcement' | 'offer' | 'new_arrival' | 'back_in_stock' | 'order_update' | 'reminder';
  imageUrl: string | null;
  actionType: 'none' | 'product' | 'category' | 'search' | 'url';
  actionValue: string | null;
  actionMeta: string | null;
  actionLabel: string | null;
  publishAt: string;
  expiresAt: string | null;
  isRead: boolean;
};

export type NotificationFeed = {
  items: AppNotification[];
  hasMore: boolean;
  unread: number;
};

const BASE = `${API_BASE_URL}notifications/`;

const call = async (path: string, token: string, init: RequestInit = {}) => {
  const res = await apiFetch(`${BASE}${path}`, {
    ...init,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
  });
  const json = await res.json();
  if (!res.ok) throw new Error(json?.statusMessage || `Request failed (${res.status})`);
  return json?.data;
};

export async function fetchNotifications(store: StoreKey, token: string, offset = 0, limit = 20): Promise<NotificationFeed> {
  const data = await call(`?app=${store}&platform=app&limit=${limit}&offset=${offset}`, token);
  return { items: data?.items || [], hasMore: !!data?.hasMore, unread: Number(data?.unread || 0) };
}

export async function markNotificationRead(store: StoreKey, token: string, id: number): Promise<number | null> {
  const data = await call(`${id}/read`, token, { method: 'POST', body: JSON.stringify({ app: store, platform: 'app' }) });
  return typeof data?.unread === 'number' ? data.unread : null;
}

export async function dismissNotification(store: StoreKey, token: string, id: number): Promise<number | null> {
  const data = await call(`${id}/dismiss`, token, { method: 'POST', body: JSON.stringify({ app: store, platform: 'app' }) });
  return typeof data?.unread === 'number' ? data.unread : null;
}

export async function markAllNotificationsRead(store: StoreKey, token: string): Promise<void> {
  await call('read-all', token, { method: 'POST', body: JSON.stringify({ app: store, platform: 'app' }) });
}

/** wss://host/ws/notifications, derived from the API base so both always point at one server */
export const notificationSocketUrl = () =>
  API_BASE_URL.replace(/\/api\/?$/, '').replace(/^http/i, 'ws') + '/ws/notifications';

/* ── Look & feel per type (status colours stay fixed, like the rest of the app) ── */
export const CATEGORY_STYLE: Record<AppNotification['category'], { icon: string; label: string; color: string }> = {
  announcement: { icon: 'bullhorn-outline', label: 'Announcement', color: '#0EA5E9' },
  offer: { icon: 'tag-heart-outline', label: 'Offer', color: '#E11D48' },
  new_arrival: { icon: 'star-four-points-outline', label: 'New Arrival', color: '#8B5CF6' },
  back_in_stock: { icon: 'package-variant-closed', label: 'Back in Stock', color: '#10B981' },
  order_update: { icon: 'truck-fast-outline', label: 'Order Update', color: '#F59E0B' },
  reminder: { icon: 'bell-ring-outline', label: 'Reminder', color: '#64748B' },
};

export const categoryStyle = (c?: string) =>
  CATEGORY_STYLE[(c as AppNotification['category']) || 'announcement'] || CATEGORY_STYLE.announcement;

export const hasAction = (n: AppNotification) => n.actionType !== 'none' && !!n.actionValue;

export const actionLabel = (n: AppNotification) =>
  n.actionLabel ||
  (n.actionType === 'product'
    ? 'View product'
    : n.actionType === 'category'
      ? 'Shop now'
      : n.actionType === 'search'
        ? 'Explore'
        : 'Open');

export const timeAgo = (iso?: string | null) => {
  if (!iso) return '';
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return '';
  const s = Math.max(0, Math.round((Date.now() - t) / 1000));
  if (s < 45) return 'Just now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.round(h / 24);
  if (d < 7) return `${d}d ago`;
  return new Date(t).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
};
