import React, { useCallback, useEffect, useMemo, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { ActivityIndicator, Image, RefreshControl, SectionList, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { AppGradient, AppIcon, PageHeader, Screen } from '../../components/common';
import { useTheme } from '../../context/ThemeContext';
import { useNotifications } from '../../context/NotificationContext';
import type { PushPermission } from '../../services/push';
import { actionLabel, categoryStyle, hasAction, timeAgo, type AppNotification } from '../../services/notifications';
import type { MainStackParamList } from '../../navigation/types';

type Props = { navigation: NativeStackNavigationProp<MainStackParamList, 'Notifications'> };

const PROMPT_DISMISSED_KEY = 'push:promptDismissedAt';
const PROMPT_SNOOZE_MS = 7 * 24 * 60 * 60 * 1000; // "Not now" hides the banner for a week

/** Card at the top of the list when OS notifications are off (or not yet allowed). */
function PushPromptBanner({ permission, onEnable }: { permission: PushPermission; onEnable: () => void }) {
  const { theme, isDark } = useTheme();
  const { colors, fontFamily } = theme;
  const [snoozed, setSnoozed] = useState(true); // hidden until the snooze check finishes (no flash)

  useEffect(() => {
    AsyncStorage.getItem(PROMPT_DISMISSED_KEY)
      .then(v => setSnoozed(!!v && Date.now() - Number(v) < PROMPT_SNOOZE_MS))
      .catch(() => setSnoozed(false));
  }, []);

  if (snoozed || (permission !== 'askable' && permission !== 'blocked')) return null;

  const blocked = permission === 'blocked';
  const notNow = () => {
    setSnoozed(true);
    AsyncStorage.setItem(PROMPT_DISMISSED_KEY, String(Date.now())).catch(() => {});
  };

  return (
    <View
      style={[
        styles.prompt,
        { backgroundColor: colors.primary + (isDark ? '22' : '0F'), borderColor: colors.primary + (isDark ? '55' : '33') },
      ]}>
      <View style={styles.promptTop}>
        <View style={[styles.promptIcon, { backgroundColor: colors.primary + (isDark ? '33' : '1A') }]}>
          <AppIcon name={blocked ? 'bell-off-outline' : 'bell-ring-outline'} size={24} color={colors.primary} />
        </View>
        <View style={styles.promptBody}>
          <Text style={[styles.promptTitle, { color: colors.textPrimary, fontFamily: fontFamily.sansBold }]}>
            {blocked ? 'Notifications are turned off' : 'Get notified instantly'}
          </Text>
          <Text style={[styles.promptText, { color: colors.textSecondary, fontFamily: fontFamily.sans }]}>
            {blocked
              ? 'Turn them on so you never miss order updates, new arrivals and exclusive offers.'
              : 'Order updates, new arrivals and exclusive offers, straight to your phone.'}
          </Text>
        </View>
        <TouchableOpacity onPress={notNow} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }} accessibilityLabel="Dismiss">
          <AppIcon name="close" size={16} color={colors.textMuted} />
        </TouchableOpacity>
      </View>

      <View style={styles.promptActions}>
        <TouchableOpacity activeOpacity={0.85} onPress={onEnable} style={styles.promptCtaWrap} accessibilityRole="button">
          <AppGradient style={styles.promptCta}>
            <AppIcon name="bell-outline" size={16} color="#FFFFFF" />
            <Text style={[styles.promptCtaText, { fontFamily: fontFamily.sansBold }]}>
              {blocked ? 'Turn on notifications' : 'Allow notifications'}
            </Text>
          </AppGradient>
        </TouchableOpacity>
        <TouchableOpacity onPress={notNow} style={styles.promptLater} accessibilityRole="button">
          <Text style={[styles.promptLaterText, { color: colors.textSecondary, fontFamily: fontFamily.sansMedium }]}>Not now</Text>
        </TouchableOpacity>
      </View>
      {blocked ? (
        <Text style={[styles.promptHint, { color: colors.textMuted, fontFamily: fontFamily.sans }]}>
          Opens Settings: tap Notifications and switch them on.
        </Text>
      ) : null}
    </View>
  );
}

const dayKey = (iso: string) => {
  const d = new Date(iso);
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return 'Today';
  if (d.toDateString() === yesterday.toDateString()) return 'Yesterday';
  if (today.getTime() - d.getTime() < 7 * 86400000) return 'This week';
  return 'Earlier';
};

export function NotificationsScreen({ navigation }: Props) {
  const { theme } = useTheme();
  const { colors, fontFamily, fontSize } = theme;
  const { items, unread, loading, refreshing, hasMore, refresh, loadMore, open, markRead, markAllRead, remove, pushPermission, enablePush } =
    useNotifications();
  const [expanded, setExpanded] = useState<Set<number>>(new Set());

  const sections = useMemo(() => {
    const order = ['Today', 'Yesterday', 'This week', 'Earlier'];
    const groups: Record<string, AppNotification[]> = {};
    items.forEach(n => {
      const k = dayKey(n.publishAt);
      (groups[k] = groups[k] || []).push(n);
    });
    return order.filter(k => groups[k]?.length).map(k => ({ title: k, data: groups[k] }));
  }, [items]);

  const onPressItem = useCallback(
    (n: AppNotification) => {
      if (hasAction(n)) {
        open(n);
        return;
      }
      markRead(n);
      setExpanded(prev => {
        const next = new Set(prev);
        if (next.has(n.id)) next.delete(n.id);
        else next.add(n.id);
        return next;
      });
    },
    [open, markRead],
  );

  const renderItem = ({ item: n }: { item: AppNotification }) => {
    const style = categoryStyle(n.category);
    const isOpen = expanded.has(n.id);
    return (
      <TouchableOpacity
        activeOpacity={0.85}
        onPress={() => onPressItem(n)}
        onLongPress={() => remove(n)}
        accessibilityHint="Long press to remove"
        style={[
          styles.card,
          {
            backgroundColor: n.isRead ? colors.surface : colors.surfaceElevated,
            borderColor: n.isRead ? colors.borderLight : colors.border,
          },
        ]}>
        {n.imageUrl ? (
          <Image source={{ uri: n.imageUrl }} style={styles.thumb} />
        ) : (
          <View style={[styles.iconWrap, { backgroundColor: style.color + '1F' }]}>
            <AppIcon name={style.icon as any} size={22} color={style.color} />
          </View>
        )}

        <View style={styles.body}>
          <View style={styles.titleRow}>
            <Text style={[styles.typeLabel, { color: style.color, fontFamily: fontFamily.sansBold }]}>{style.label.toUpperCase()}</Text>
            <Text style={[styles.time, { color: colors.textMuted, fontFamily: fontFamily.sans }]}>{timeAgo(n.publishAt)}</Text>
          </View>
          <Text
            numberOfLines={2}
            style={[styles.title, { color: colors.textPrimary, fontFamily: n.isRead ? fontFamily.sansMedium : fontFamily.sansBold }]}>
            {n.title}
          </Text>
          <Text
            numberOfLines={isOpen ? undefined : 3}
            style={[styles.message, { color: colors.textSecondary, fontFamily: fontFamily.sans }]}>
            {n.message}
          </Text>
          {hasAction(n) ? (
            <View style={[styles.cta, { backgroundColor: colors.primary }]}>
              <Text style={[styles.ctaText, { color: colors.textOnPrimary, fontFamily: fontFamily.sansBold }]}>{actionLabel(n)}</Text>
              <AppIcon name="arrow-right" size={13} color={colors.textOnPrimary} />
            </View>
          ) : null}
        </View>

        {!n.isRead ? <View style={[styles.dot, { backgroundColor: colors.primary }]} /> : null}
        <TouchableOpacity
          onPress={() => remove(n)}
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          style={styles.removeBtn}
          accessibilityLabel="Remove notification">
          <AppIcon name="close" size={14} color={colors.textMuted} />
        </TouchableOpacity>
      </TouchableOpacity>
    );
  };

  return (
    <Screen style={{ backgroundColor: colors.background }}>
      <PageHeader
        title="Notifications"
        subtitle={unread > 0 ? `${unread} unread` : items.length ? 'All caught up' : undefined}
        onBack={() => navigation.goBack()}
        actions={
          unread > 0
            ? [
                {
                  icon: <AppIcon name="check-all" size={20} color={colors.primary} />,
                  onPress: markAllRead,
                  accessibilityLabel: 'Mark all as read',
                },
              ]
            : []
        }
      />

      {loading && items.length === 0 ? (
        <View style={styles.center}>
          <ActivityIndicator color={colors.primary} size="large" />
        </View>
      ) : (
        <SectionList
          sections={sections}
          keyExtractor={n => String(n.id)}
          renderItem={renderItem}
          renderSectionHeader={({ section }) => (
            <Text style={[styles.section, { color: colors.textMuted, fontFamily: fontFamily.sansBold, backgroundColor: colors.background }]}>
              {section.title}
            </Text>
          )}
          stickySectionHeadersEnabled={false}
          ListHeaderComponent={<PushPromptBanner permission={pushPermission} onEnable={enablePush} />}
          contentContainerStyle={items.length === 0 ? styles.emptyContainer : styles.list}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.primary} colors={[colors.primary]} />}
          onEndReachedThreshold={0.4}
          onEndReached={() => hasMore && loadMore()}
          ListEmptyComponent={
            <View style={styles.center}>
              <View style={[styles.emptyCircle, { backgroundColor: colors.surfaceElevated, borderColor: colors.border }]}>
                <AppIcon name="bell-outline" size={34} color={colors.primary} />
              </View>
              <Text style={{ color: colors.textPrimary, fontFamily: fontFamily.sansBold, fontSize: fontSize.lg, marginTop: 18 }}>
                No notifications yet
              </Text>
              <Text style={[styles.emptyText, { color: colors.textMuted, fontFamily: fontFamily.sans }]}>
                Offers, new arrivals and updates from us will appear here.
              </Text>
            </View>
          }
          ListFooterComponent={
            items.length > 0 ? (
              <Text style={[styles.footer, { color: colors.textMuted, fontFamily: fontFamily.sans }]}>
                {hasMore ? 'Loading more…' : 'Long-press a notification to remove it'}
              </Text>
            ) : null
          }
        />
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 32 },
  list: { paddingHorizontal: 16, paddingBottom: 32 },
  emptyContainer: { flexGrow: 1, paddingHorizontal: 16 },
  section: { fontSize: 12, letterSpacing: 0.6, paddingTop: 18, paddingBottom: 8, textTransform: 'uppercase' },
  card: {
    flexDirection: 'row',
    gap: 12,
    padding: 14,
    borderRadius: 16,
    borderWidth: 1,
    marginBottom: 10,
  },
  thumb: { width: 52, height: 52, borderRadius: 12 },
  iconWrap: { width: 52, height: 52, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  body: { flex: 1, minWidth: 0, paddingRight: 14 },
  titleRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 3 },
  typeLabel: { fontSize: 10, letterSpacing: 0.6 },
  time: { fontSize: 11 },
  title: { fontSize: 14.5, lineHeight: 19 },
  message: { fontSize: 13, lineHeight: 18.5, marginTop: 3 },
  cta: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 5,
    marginTop: 10,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
  },
  ctaText: { fontSize: 12 },
  dot: { position: 'absolute', top: 14, right: 12, width: 8, height: 8, borderRadius: 4 },
  removeBtn: { position: 'absolute', bottom: 12, right: 10, padding: 2 },
  emptyCircle: { width: 84, height: 84, borderRadius: 42, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  emptyText: { fontSize: 13, textAlign: 'center', marginTop: 6, lineHeight: 19 },
  footer: { textAlign: 'center', fontSize: 12, paddingVertical: 16 },
  prompt: { borderWidth: 1, borderRadius: 18, padding: 16, marginTop: 14 },
  promptTop: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  promptIcon: { width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center' },
  promptBody: { flex: 1, minWidth: 0 },
  promptTitle: { fontSize: 15.5, lineHeight: 21 },
  promptText: { fontSize: 13, lineHeight: 18.5, marginTop: 3 },
  promptActions: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 14 },
  promptCtaWrap: { flex: 1 },
  promptCta: {
    height: 44,
    borderRadius: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    overflow: 'hidden',
  },
  promptCtaText: { color: '#FFFFFF', fontSize: 14 },
  promptLater: { height: 44, paddingHorizontal: 14, alignItems: 'center', justifyContent: 'center' },
  promptLaterText: { fontSize: 14 },
  promptHint: { fontSize: 11.5, marginTop: 10, textAlign: 'center' },
});
