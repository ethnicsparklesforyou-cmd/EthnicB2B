import React, { useState } from 'react';
import { Linking, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { AppIcon, AppGradient, ConfirmModal, PageHeader, Screen, useAppModal } from '../../components/common';
import { useTheme } from '../../context/ThemeContext';
import { useAuth } from '../../context/AuthContext';
import { useCart } from '../../context/CartContext';
import { useWishlist } from '../../context/WishlistContext';
import { getInitials } from '../../utils/helpers';
import { deleteAccount } from '../../services/user';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { MainStackParamList } from '../../navigation/types';

import { bx } from '../../theme/brand';
type Props = { navigation: NativeStackNavigationProp<MainStackParamList> };

const MENU = [
  { icon: 'clipboard-text-outline', label: 'My Orders', sub: 'Track & manage your orders', route: 'Orders' },
  { icon: 'map-marker-outline', label: 'Saved Addresses', sub: 'Manage delivery locations', route: 'Addresses' },
  { icon: 'heart-outline', label: 'Wishlist', sub: 'Your saved favourites', route: 'Wishlist' },
  { icon: 'account-edit-outline', label: 'Edit Profile', sub: 'Update your personal info', route: 'Profile' },
];

const SUPPORT_PHONE = '916356701295';
const SUPPORT_PHONE_FORMATTED = '+91 6356 701 295';

export function AccountScreen({ navigation }: Props) {
  const { theme } = useTheme();
  const { colors, fontFamily, fontSize, spacing, radius } = theme;
  const { user, logout, isAuthenticated } = useAuth();
  const { totalItems } = useCart();
  const { ids } = useWishlist();
  const { show } = useAppModal();
  const [showLogout, setShowLogout] = useState(false);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [deletingAccount, setDeletingAccount] = useState(false);

  const name = user?.name?.trim() || 'Guest User';
  const phone = user?.phone ? String(user.phone).replace(/^[RB]_/, '').trim() : '';
  const roleLabel = user?.userRole === 2 ? 'Business Account' : 'Retail Account';

  const handleWhatsAppSupport = async () => {
    const message = encodeURIComponent('Hello Ethnic Sparkles B2B Support, I need help with my business account/orders.');
    const whatsappUrl = `whatsapp://send?phone=${SUPPORT_PHONE}&text=${message}`;
    const webUrl = `https://wa.me/${SUPPORT_PHONE}?text=${message}`;

    try {
      const supported = await Linking.canOpenURL(whatsappUrl);
      if (supported) {
        await Linking.openURL(whatsappUrl);
      } else {
        await Linking.openURL(webUrl);
      }
    } catch {
      await Linking.openURL(webUrl);
    }
  };

  const handleDeleteAccount = async () => {
    if (!user?.id) return;
    setDeletingAccount(true);
    try {
      await deleteAccount(user.id);
      setShowDeleteModal(false);
      await logout();
      show({ type: 'success', title: 'Account Deleted', message: 'Your account and data have been permanently deleted.' });
    } catch {
      show({ type: 'error', title: 'Deletion Failed', message: 'Failed to delete account. Please try again.' });
    } finally {
      setDeletingAccount(false);
    }
  };

  if (!isAuthenticated) {
    return (
      <Screen style={{ backgroundColor: colors.background }}>
        <PageHeader title="My Account" onBack={navigation.canGoBack() ? () => navigation.goBack() : undefined} />
        <View style={[styles.guestHero, { paddingHorizontal: spacing[5] }]}>
          <View style={[styles.guestEmoji, { backgroundColor: colors.surfaceElevated, borderRadius: radius.full }]}>
            <AppIcon name="account-circle-outline" color={colors.primary} size={50} />
          </View>
          <Text style={{ color: colors.textPrimary, fontFamily: fontFamily.sansBold, fontSize: fontSize['2xl'], marginTop: 20, textAlign: 'center' }}>
            Welcome to Ethnic B2B
          </Text>
          <Text style={{ color: colors.textMuted, fontFamily: fontFamily.sans, fontSize: fontSize.sm, marginTop: 8, textAlign: 'center', lineHeight: 22 }}>
            Sign in to access orders, wishlist, saved addresses and exclusive member benefits.
          </Text>
          <TouchableOpacity
            onPress={() => navigation.getParent()?.navigate('Auth' as never)}
            activeOpacity={0.88}
            style={{ width: '100%', marginTop: 28 }}
          >
            <AppGradient style={[styles.signInBtn, { borderRadius: radius.xl }]}>
              <Text style={{ color: '#fff', fontFamily: fontFamily.sansBold, fontSize: fontSize.base, letterSpacing: 0.5 }}>
                Sign In / Register
              </Text>
            </AppGradient>
          </TouchableOpacity>

          {/* Quick Help button for guests */}
          <TouchableOpacity
            onPress={handleWhatsAppSupport}
            activeOpacity={0.8}
            style={[styles.guestSupportBtn, { borderColor: colors.border, borderRadius: radius.lg, marginTop: 16 }]}
          >
            <AppIcon name="whatsapp" color="#25D366" size={20} />
            <Text style={{ color: colors.textPrimary, fontFamily: fontFamily.sansMedium, fontSize: fontSize.sm }}>
              Need Help? Chat on WhatsApp
            </Text>
          </TouchableOpacity>
        </View>
      </Screen>
    );
  }

  return (
    <Screen style={{ backgroundColor: colors.background }}>
      <PageHeader title="My Account" onBack={navigation.canGoBack() ? () => navigation.goBack() : undefined} />
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 60 }}>

        {/* ── Hero Profile Card ── */}
        <AppGradient
          style={[
            styles.heroCard,
            {
              shadowColor: bx('#EC4899'),
              shadowOffset: { width: 0, height: 4 },
              shadowOpacity: 0.35,
              shadowRadius: 10,
              elevation: 6,
            }
          ]}
        >
          <View style={styles.heroInner}>
            <View style={[styles.avatarLg, { backgroundColor: 'rgba(255,255,255,0.22)', borderColor: 'rgba(255,255,255,0.6)' }]}>
              <Text style={{ color: '#fff', fontFamily: fontFamily.sansBold, fontSize: 28 }}>{getInitials(name)}</Text>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ color: '#fff', fontFamily: fontFamily.sansBold, fontSize: fontSize.xl }} numberOfLines={1}>{name}</Text>
              {phone ? (
                <Text style={{ color: 'rgba(255,255,255,0.85)', fontFamily: fontFamily.sans, fontSize: fontSize.sm, marginTop: 3 }}>
                  +91 {phone}
                </Text>
              ) : null}
              <View style={[styles.rolePill, { backgroundColor: 'rgba(255,255,255,0.25)', marginTop: 8, borderWidth: 1, borderColor: 'rgba(255,255,255,0.35)' }]}>
                <Text style={{ color: '#fff', fontFamily: fontFamily.sansBold, fontSize: 11 }}>{roleLabel}</Text>
              </View>
            </View>
          </View>

          {/* Stats Row */}
          <View style={[styles.statsRow, { borderTopColor: 'rgba(255,255,255,0.22)' }]}>
            {[
              { label: 'Cart Items', value: String(totalItems) },
              { label: 'Wishlist', value: String(ids.size) },
              { label: 'Member', value: user?.userRole === 2 ? 'B2B' : 'Retail' },
            ].map((s, i) => (
              <View key={s.label} style={[styles.statItem, i < 2 && { borderRightWidth: 1, borderRightColor: 'rgba(255,255,255,0.22)' }]}>
                <Text style={{ color: '#fff', fontFamily: fontFamily.sansBold, fontSize: fontSize.xl }}>{s.value}</Text>
                <Text style={{ color: 'rgba(255,255,255,0.85)', fontFamily: fontFamily.sans, fontSize: 11, marginTop: 2 }}>{s.label}</Text>
              </View>
            ))}
          </View>
        </AppGradient>

        {/* ── Main Menu Section ── */}
        <View style={[styles.section, { marginHorizontal: spacing[4], marginTop: spacing[4], backgroundColor: colors.surfaceElevated, borderColor: colors.border + '60', borderRadius: radius.xl, borderWidth: 1 }]}>
          {MENU.map((item, idx) => (
            <TouchableOpacity
              key={item.label}
              onPress={() => navigation.navigate(item.route as any)}
              activeOpacity={0.7}
              style={[styles.menuRow, idx < MENU.length - 1 && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border + '40' }]}
            >
              <AppGradient style={[styles.menuIcon, { borderRadius: radius.lg }]}>
                <AppIcon name={item.icon as any} color="#FFFFFF" size={20} />
              </AppGradient>
              <View style={{ flex: 1 }}>
                <Text style={{ color: colors.textPrimary, fontFamily: fontFamily.sansBold, fontSize: fontSize.base }}>{item.label}</Text>
                <Text style={{ color: colors.textMuted, fontFamily: fontFamily.sans, fontSize: fontSize.xs, marginTop: 2 }}>{item.sub}</Text>
              </View>
              <AppIcon name="chevron-right" color={colors.textMuted} size={18} />
            </TouchableOpacity>
          ))}
        </View>

        {/* ── Help & Support Section (WhatsApp) ── */}
        <View style={[styles.section, { marginHorizontal: spacing[4], marginTop: spacing[4], backgroundColor: colors.surfaceElevated, borderColor: colors.border + '60', borderRadius: radius.xl, borderWidth: 1 }]}>
          <TouchableOpacity
            onPress={handleWhatsAppSupport}
            activeOpacity={0.7}
            style={styles.menuRow}
          >
            <View style={[styles.menuIcon, { backgroundColor: '#25D36618', borderRadius: radius.lg }]}>
              <AppIcon name="whatsapp" color="#25D366" size={22} />
            </View>
            <View style={{ flex: 1 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Text style={{ color: colors.textPrimary, fontFamily: fontFamily.sansBold, fontSize: fontSize.base }}>Help & Support</Text>
                <View style={{ backgroundColor: '#25D36622', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6 }}>
                  <Text style={{ color: '#25D366', fontFamily: fontFamily.sansBold, fontSize: 10 }}>WhatsApp</Text>
                </View>
              </View>
              <Text style={{ color: colors.textMuted, fontFamily: fontFamily.sans, fontSize: fontSize.xs, marginTop: 2 }}>
                Chat with us on {SUPPORT_PHONE_FORMATTED}
              </Text>
            </View>
            <AppIcon name="chevron-right" color={colors.textMuted} size={18} />
          </TouchableOpacity>
        </View>

        {/* ── Account Management / Actions Section ── */}
        <View style={[styles.section, { marginHorizontal: spacing[4], marginTop: spacing[4], backgroundColor: colors.surfaceElevated, borderColor: colors.border + '60', borderRadius: radius.xl, borderWidth: 1 }]}>
          {/* Sign Out Row */}
          <TouchableOpacity
            onPress={() => setShowLogout(true)}
            activeOpacity={0.7}
            style={[styles.menuRow, { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border + '40' }]}
          >
            <View style={[styles.menuIcon, { backgroundColor: '#EF444414', borderRadius: radius.lg }]}>
              <AppIcon name="logout" color="#EF4444" size={20} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ color: '#EF4444', fontFamily: fontFamily.sansBold, fontSize: fontSize.base }}>Sign Out</Text>
              <Text style={{ color: colors.textMuted, fontFamily: fontFamily.sans, fontSize: fontSize.xs, marginTop: 2 }}>Sign out from this device</Text>
            </View>
            <AppIcon name="chevron-right" color={colors.textMuted} size={18} />
          </TouchableOpacity>

          {/* Delete Account Row */}
          <TouchableOpacity
            onPress={() => setShowDeleteModal(true)}
            activeOpacity={0.7}
            style={styles.menuRow}
          >
            <View style={[styles.menuIcon, { backgroundColor: colors.surface, borderColor: colors.border + '70', borderWidth: 1, borderRadius: radius.lg }]}>
              <AppIcon name="trash-can-outline" color="#9CA3AF" size={19} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ color: colors.textPrimary, fontFamily: fontFamily.sansMedium, fontSize: fontSize.sm }}>Delete Account</Text>
              <Text style={{ color: colors.textMuted, fontFamily: fontFamily.sans, fontSize: 11, marginTop: 2 }}>Permanently erase account & data</Text>
            </View>
            <AppIcon name="chevron-right" color={colors.textMuted} size={18} />
          </TouchableOpacity>
        </View>

        {/* App version */}
        <Text style={{ color: colors.textMuted, fontFamily: fontFamily.sans, fontSize: fontSize.xs, textAlign: 'center', marginTop: 24 }}>
          Ethnic Sparkles Business v1.0.14 · EEAS Lifestyle
        </Text>

      </ScrollView>

      <ConfirmModal
        visible={showLogout}
        title="Sign out?"
        message="You will be signed out from your account on this device."
        confirmLabel="Sign Out"
        cancelLabel="Cancel"
        danger
        onCancel={() => setShowLogout(false)}
        onConfirm={async () => { setShowLogout(false); await logout(); }}
        icon={<AppIcon name="logout" color="#DC2626" size={22} />}
      />

      <ConfirmModal
        visible={showDeleteModal}
        title="Delete Account?"
        message="Are you sure you want to delete your account? This action is permanent. All your profile data, addresses, cart items, and wishlist will be deleted, and you will be signed out immediately."
        confirmLabel="Delete My Account"
        cancelLabel="Keep Account"
        danger
        loading={deletingAccount}
        onCancel={() => setShowDeleteModal(false)}
        onConfirm={handleDeleteAccount}
        icon={<AppIcon name="alert-circle-outline" color="#DC2626" size={22} />}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  guestHero: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingTop: 60 },
  guestEmoji: { width: 100, height: 100, alignItems: 'center', justifyContent: 'center' },
  signInBtn: { paddingVertical: 15, paddingHorizontal: 40, alignItems: 'center', width: '100%' },
  guestSupportBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 13, paddingHorizontal: 20, width: '100%', borderWidth: 1 },
  promoRow: { flexDirection: 'row', width: '100%' },
  promoItem: { flex: 1, alignItems: 'center', gap: 2 },

  heroCard: { paddingTop: 52, paddingBottom: 0 },
  heroInner: { flexDirection: 'row', alignItems: 'center', gap: 16, paddingHorizontal: 20, paddingBottom: 20 },
  avatarLg: { width: 68, height: 68, borderRadius: 34, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  rolePill: { alignSelf: 'flex-start', paddingHorizontal: 12, paddingVertical: 4, borderRadius: 20 },
  statsRow: { flexDirection: 'row', borderTopWidth: 1 },
  statItem: { flex: 1, paddingVertical: 14, alignItems: 'center' },

  section: { overflow: 'hidden' },
  menuRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 14, gap: 14 },
  menuIcon: { width: 42, height: 42, alignItems: 'center', justifyContent: 'center' },
});
