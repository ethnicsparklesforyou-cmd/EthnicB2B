import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, AppState, Image, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from './AuthContext';
import { useTheme } from './ThemeContext';
import { AppIcon } from '../components/common/AppIcon';
import {
  categoryStyle,
  dismissNotification,
  fetchNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  notificationSocketUrl,
  type AppNotification,
  type StoreKey,
} from '../services/notifications';
import { navigationRef, openNotificationAction, openNotificationsScreen } from '../navigation/navigationRef';
import {
  getPushPermission,
  listenForForegroundPush,
  listenForPushTaps,
  openPushSettings,
  registerForPush,
  requestPushPermission,
  resetPushPermissionCache,
  type PushPermission,
} from '../services/push';

type NotificationContextValue = {
  items: AppNotification[];
  unread: number;
  loading: boolean;
  refreshing: boolean;
  hasMore: boolean;
  refresh: () => Promise<void>;
  loadMore: () => Promise<void>;
  open: (n: AppNotification) => void;
  markRead: (n: AppNotification) => void;
  markAllRead: () => void;
  remove: (n: AppNotification) => void;
  /** OS notification permission, for the "turn on notifications" banner */
  pushPermission: PushPermission;
  /** Shows the system prompt when it still can, otherwise opens the app's Settings page */
  enablePush: () => Promise<void>;
};

const NotificationContext = createContext<NotificationContextValue | null>(null);

const PAGE = 20;
const BANNER_MS = 5500;

const PUSH_TAP_WAIT_MS = 3 * 60 * 1000; // a tapped push waits this long for the shop screens (splash / login)

/** True once the main app (not splash / login) is on screen, so a push tap can navigate. */
const mainReady = () => {
  if (!navigationRef.isReady()) return false;
  const root = navigationRef.getRootState();
  return root?.routes?.[root.index ?? 0]?.name === 'Main';
};

const notExpired = (n: AppNotification) => !n.expiresAt || new Date(n.expiresAt).getTime() > Date.now();

export function NotificationProvider({ store, children }: { store: StoreKey; children: React.ReactNode }) {
  const { token, isLoading: authLoading } = useAuth();
  const [items, setItems] = useState<AppNotification[]>([]);
  const [unread, setUnread] = useState(0);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [banner, setBanner] = useState<AppNotification | null>(null);

  const itemsRef = useRef<AppNotification[]>([]);
  const tokenRef = useRef<string | null>(token);
  tokenRef.current = token;

  useEffect(() => {
    itemsRef.current = items;
  }, [items]);

  /* ── HTTP ── */
  const loadFirstPage = useCallback(async () => {
    const t = tokenRef.current;
    if (!t) return;
    try {
      const feed = await fetchNotifications(store, t, 0, PAGE);
      if (tokenRef.current !== t) return; // logged out / switched meanwhile
      itemsRef.current = feed.items;
      setItems(feed.items);
      setHasMore(feed.hasMore);
      setUnread(feed.unread);
    } catch {
      /* keep the current list; the next resume / reconnect retries */
    } finally {
      setLoading(false);
    }
  }, [store]);

  const refresh = useCallback(async () => {
    setRefreshing(true);
    await loadFirstPage();
    setRefreshing(false);
  }, [loadFirstPage]);

  const loadMore = useCallback(async () => {
    const t = tokenRef.current;
    if (!t || !hasMore) return;
    try {
      const feed = await fetchNotifications(store, t, itemsRef.current.length, PAGE);
      setItems(prev => {
        const seen = new Set(prev.map(p => p.id));
        return [...prev, ...feed.items.filter(n => !seen.has(n.id))];
      });
      setHasMore(feed.hasMore);
    } catch {
      /* ignore */
    }
  }, [store, hasMore]);

  /* ── Real-time socket: open while the app is in the foreground and a customer is signed in ── */
  useEffect(() => {
    if (!token) {
      itemsRef.current = [];
      setItems([]);
      setUnread(0);
      setBanner(null);
      setLoading(true);
      return;
    }

    let ws: WebSocket | null = null;
    let stopped = false;
    let attempt = 0;
    let reconnectTimer: ReturnType<typeof setTimeout> | undefined;
    let pingTimer: ReturnType<typeof setInterval> | undefined;

    const close = () => {
      clearTimeout(reconnectTimer);
      clearInterval(pingTimer);
      if (ws) {
        const old = ws;
        ws = null;
        old.onclose = null;
        try {
          old.close();
        } catch {
          /* ignore */
        }
      }
    };

    const scheduleReconnect = () => {
      if (stopped || AppState.currentState !== 'active') return;
      clearTimeout(reconnectTimer);
      attempt += 1;
      const delay = Math.min(30000, 1000 * 2 ** Math.min(attempt, 5)) + Math.random() * 1000;
      reconnectTimer = setTimeout(connect, delay);
    };

    function connect() {
      if (stopped) return;
      close();
      let socket: WebSocket;
      try {
        socket = new WebSocket(notificationSocketUrl());
      } catch {
        scheduleReconnect();
        return;
      }
      ws = socket;
      socket.onopen = () => {
        socket.send(JSON.stringify({ type: 'hello', app: store, platform: 'app', token }));
        pingTimer = setInterval(() => {
          if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type: 'ping' }));
        }, 25000);
      };
      socket.onmessage = ev => {
        let msg: any;
        try {
          msg = JSON.parse(String(ev.data));
        } catch {
          return;
        }
        if (msg.type === 'ready') {
          const wasReconnect = attempt > 0;
          attempt = 0;
          if (wasReconnect) loadFirstPage(); // catch up on anything sent while offline
        } else if (msg.type === 'notification' && msg.notification) {
          const n: AppNotification = { ...msg.notification, isRead: false };
          if (itemsRef.current.some(p => p.id === n.id)) return;
          itemsRef.current = [n, ...itemsRef.current];
          setItems(prev => (prev.some(p => p.id === n.id) ? prev : [n, ...prev]));
          setUnread(u => u + 1);
          setBanner(n);
        } else if (msg.type === 'notification:removed') {
          const id = Number(msg.id);
          const hit = itemsRef.current.find(p => p.id === id);
          if (hit && !hit.isRead) setUnread(u => Math.max(0, u - 1));
          itemsRef.current = itemsRef.current.filter(p => p.id !== id);
          setItems(prev => prev.filter(p => p.id !== id));
          setBanner(b => (b?.id === id ? null : b));
        }
      };
      socket.onclose = (ev: any) => {
        clearInterval(pingTimer);
        if (ws !== socket) return;
        ws = null;
        if (ev?.code === 4401) return; // token rejected: wait for a new login
        scheduleReconnect();
      };
      socket.onerror = () => {
        /* onclose follows */
      };
    }

    loadFirstPage();
    connect();

    // Background → drop the socket (battery). Foreground → reconnect and catch up.
    const sub = AppState.addEventListener('change', state => {
      if (state === 'active') {
        attempt = Math.max(attempt, 1);
        connect();
      } else if (state === 'background') {
        close();
      }
    });

    return () => {
      stopped = true;
      sub.remove();
      close();
    };
  }, [token, store, loadFirstPage]);

  /* ── OS push (system tray while the app is closed / in background) ── */

  // Permission state, re-checked whenever the app comes back (e.g. from Settings).
  const [pushPermission, setPushPermission] = useState<PushPermission>('unavailable');
  const pushPermissionRef = useRef<PushPermission>('unavailable');
  const checkPushPermission = useCallback(async () => {
    const next = await getPushPermission();
    const before = pushPermissionRef.current;
    pushPermissionRef.current = next;
    setPushPermission(next);
    // Switched on outside the app: register this phone now instead of on the next launch
    if (next === 'granted' && before !== 'granted' && before !== 'unavailable') {
      resetPushPermissionCache();
      registerForPush(store, tokenRef.current).catch(() => {});
    }
  }, [store]);

  useEffect(() => {
    checkPushPermission();
    const sub = AppState.addEventListener('change', state => {
      if (state === 'active') checkPushPermission();
    });
    return () => sub.remove();
  }, [checkPushPermission]);

  const enablePush = useCallback(async () => {
    if (pushPermissionRef.current === 'askable') {
      await requestPushPermission();
      await checkPushPermission();
    } else {
      openPushSettings(); // the change is picked up when the app becomes active again
    }
  }, [checkPushPermission]);

  // Register this install; re-registers on login/logout so personal pushes follow the customer.
  // Waits for the saved login to load, otherwise a signed-in phone is first registered as a guest.
  useEffect(() => {
    if (authLoading) return;
    let alive = true;
    let unsubscribe = () => {};
    registerForPush(store, token).then(u => {
      if (alive) unsubscribe = u;
      else u();
      checkPushPermission(); // the first-launch prompt may have just been answered
    });
    return () => {
      alive = false;
      unsubscribe();
    };
  }, [store, token, authLoading, checkPushPermission]);

  // Guests have no live socket, so show a push that arrives while the app is open as the banner.
  useEffect(
    () =>
      listenForForegroundPush(n => {
        if (!tokenRef.current) setBanner(n);
      }),
    [],
  );

  /* ── Actions ── */
  const markRead = useCallback(
    (n: AppNotification) => {
      const t = tokenRef.current;
      if (!t || n.isRead) return;
      setItems(prev => prev.map(p => (p.id === n.id ? { ...p, isRead: true } : p)));
      setUnread(u => Math.max(0, u - 1));
      markNotificationRead(store, t, n.id)
        .then(c => c !== null && setUnread(c))
        .catch(() => {});
    },
    [store],
  );

  const open = useCallback(
    (n: AppNotification) => {
      markRead(n);
      setBanner(b => (b?.id === n.id ? null : b));
      openNotificationAction(n);
    },
    [markRead],
  );

  // Tap on a tray notification → open what it links to (or the notification list), once the
  // shop screens are up: a cold start first shows the splash and possibly the login screen.
  const markReadRef = useRef(markRead);
  markReadRef.current = markRead;
  useEffect(() => {
    let pending: { n: AppNotification; at: number } | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const flush = () => {
      clearTimeout(timer);
      if (!pending) return;
      if (Date.now() - pending.at > PUSH_TAP_WAIT_MS) {
        pending = null;
        return;
      }
      if (!mainReady()) {
        timer = setTimeout(flush, 400);
        return;
      }
      const { n } = pending;
      pending = null;
      markReadRef.current(n);
      if (!openNotificationAction(n)) openNotificationsScreen();
    };
    const unsubscribe = listenForPushTaps(n => {
      pending = { n, at: Date.now() };
      flush();
    });
    return () => {
      unsubscribe();
      clearTimeout(timer);
    };
  }, []);

  const markAllRead = useCallback(() => {
    const t = tokenRef.current;
    if (!t) return;
    setItems(prev => prev.map(p => ({ ...p, isRead: true })));
    setUnread(0);
    markAllNotificationsRead(store, t).catch(() => loadFirstPage());
  }, [store, loadFirstPage]);

  const remove = useCallback(
    (n: AppNotification) => {
      const t = tokenRef.current;
      if (!t) return;
      setItems(prev => prev.filter(p => p.id !== n.id));
      if (!n.isRead) setUnread(u => Math.max(0, u - 1));
      dismissNotification(store, t, n.id)
        .then(c => c !== null && setUnread(c))
        .catch(() => loadFirstPage());
    },
    [store, loadFirstPage],
  );

  const visibleItems = useMemo(() => items.filter(notExpired), [items]);

  const value = useMemo(
    () => ({
      items: visibleItems,
      unread,
      loading,
      refreshing,
      hasMore,
      refresh,
      loadMore,
      open,
      markRead,
      markAllRead,
      remove,
      pushPermission,
      enablePush,
    }),
    [visibleItems, unread, loading, refreshing, hasMore, refresh, loadMore, open, markRead, markAllRead, remove, pushPermission, enablePush],
  );

  return (
    <NotificationContext.Provider value={value}>
      {children}
      {banner ? (
        <LiveBanner
          key={banner.id}
          n={banner}
          onPress={() => {
            setBanner(null);
            markRead(banner);
            if (!openNotificationAction(banner)) openNotificationsScreen();
          }}
          onClose={() => setBanner(null)}
        />
      ) : null}
    </NotificationContext.Provider>
  );
}

export function useNotifications(): NotificationContextValue {
  const ctx = useContext(NotificationContext);
  if (!ctx) throw new Error('useNotifications must be used inside NotificationProvider');
  return ctx;
}

/* ───────────── In-app banner shown the moment a notification arrives ───────────── */

function LiveBanner({ n, onPress, onClose }: { n: AppNotification; onPress: () => void; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const { theme, isDark } = useTheme();
  const { colors, fontFamily } = theme;
  const y = useRef(new Animated.Value(-160)).current;
  const style = categoryStyle(n.category);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  // Runs once per banner (keyed by id), so parent re-renders don't restart the timer
  useEffect(() => {
    Animated.spring(y, { toValue: 0, useNativeDriver: true, friction: 8, tension: 70 }).start();
    const t = setTimeout(() => {
      Animated.timing(y, { toValue: -160, duration: 220, useNativeDriver: true }).start(() => onCloseRef.current());
    }, BANNER_MS);
    return () => clearTimeout(t);
  }, [y]);

  return (
    <Animated.View
      pointerEvents="box-none"
      style={[styles.bannerWrap, { top: insets.top + 6, transform: [{ translateY: y }] }]}>
      <TouchableOpacity
        activeOpacity={0.92}
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={`New notification: ${n.title}`}
        style={[
          styles.banner,
          {
            backgroundColor: colors.surface,
            borderColor: colors.border,
            shadowOpacity: isDark ? 0.5 : 0.16,
          },
        ]}>
        {n.imageUrl ? (
          <Image source={{ uri: n.imageUrl }} style={styles.bannerImage} />
        ) : (
          <View style={[styles.bannerIcon, { backgroundColor: style.color + '1F' }]}>
            <AppIcon name={style.icon as any} size={22} color={style.color} />
          </View>
        )}
        <View style={styles.bannerBody}>
          <Text numberOfLines={1} style={[styles.bannerTitle, { color: colors.textPrimary, fontFamily: fontFamily.sansBold }]}>
            {n.title}
          </Text>
          <Text numberOfLines={2} style={[styles.bannerMsg, { color: colors.textSecondary, fontFamily: fontFamily.sans }]}>
            {n.message}
          </Text>
        </View>
        <TouchableOpacity onPress={onClose} hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }} accessibilityLabel="Close">
          <AppIcon name="close" size={16} color={colors.textMuted} />
        </TouchableOpacity>
      </TouchableOpacity>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  bannerWrap: { position: 'absolute', left: 10, right: 10, zIndex: 9999, elevation: 30 },
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 8 },
    shadowRadius: 18,
    elevation: 12,
  },
  bannerImage: { width: 46, height: 46, borderRadius: 12 },
  bannerIcon: { width: 46, height: 46, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  bannerBody: { flex: 1, minWidth: 0 },
  bannerTitle: { fontSize: 14 },
  bannerMsg: { fontSize: 12.5, marginTop: 2, lineHeight: 17 },
});
