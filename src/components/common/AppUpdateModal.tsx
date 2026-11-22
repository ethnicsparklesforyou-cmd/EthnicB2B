import React, { useEffect, useRef } from 'react';
import {
  Animated,
  Dimensions,
  Easing,
  Image,
  Modal,
  Platform,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { AppIcon } from './AppIcon';
import { AppVersionInfo, openAppStore } from '../../services/appUpdate';

import { bx } from '../../theme/brand';
const logoImg = require('../../assets/LogoNew.png');
const { width: W } = Dimensions.get('window');

interface AppUpdateModalProps {
  visible: boolean;
  versionInfo?: AppVersionInfo;
  onDismiss?: () => void;
}

export function AppUpdateModal({
  visible,
  versionInfo,
  onDismiss,
}: AppUpdateModalProps) {
  const { theme, isDark } = useTheme();
  const { colors, fontFamily } = theme;

  const anim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (visible) {
      Animated.spring(anim, {
        toValue: 1,
        tension: 65,
        friction: 8,
        useNativeDriver: true,
      }).start();
    } else {
      Animated.timing(anim, {
        toValue: 0,
        duration: 200,
        easing: Easing.out(Easing.ease),
        useNativeDriver: true,
      }).start();
    }
  }, [visible]);

  if (!visible) return null;

  const force = versionInfo?.forceUpdate ?? false;
  const targetVer = versionInfo?.latestVersion || '1.0.14';
  const isIos = Platform.OS === 'ios';

  const handleUpdate = () => {
    openAppStore(versionInfo);
  };

  const scale = anim.interpolate({
    inputRange: [0, 1],
    outputRange: [0.85, 1],
  });

  const opacity = anim.interpolate({
    inputRange: [0, 1],
    outputRange: [0, 1],
  });

  return (
    <Modal
      visible={visible}
      transparent
      animationType="none"
      onRequestClose={() => {
        if (!force && onDismiss) onDismiss();
      }}
    >
      <View style={styles.overlay}>
        {/* Backdrop */}
        <Animated.View style={[styles.backdrop, { opacity }]} />

        {/* Modal Card */}
        <Animated.View
          style={[
            styles.card,
            {
              backgroundColor: isDark ? bx('#191224') : '#FFFFFF',
              borderColor: isDark ? bx('rgba(167, 139, 250, 0.25)') : bx('rgba(124, 58, 237, 0.15)'),
              transform: [{ scale }],
              opacity,
            },
          ]}
        >
          {/* Top Badge */}
          <View
            style={[
              styles.badge,
              {
                backgroundColor: isDark ? bx('rgba(124, 58, 237, 0.18)') : bx('#F3E8FF'),
                borderColor: isDark ? bx('rgba(167, 139, 250, 0.35)') : bx('#DDD6FE'),
              },
            ]}
          >
            <AppIcon
              name="cellphone-arrow-down"
              size={13}
              color={isDark ? bx('#C4B5FD') : bx('#7C3AED')}
            />
            <Text
              style={[
                styles.badgeText,
                { color: isDark ? bx('#C4B5FD') : bx('#7C3AED'), fontFamily: fontFamily.sansBold },
              ]}
            >
              NEW UPDATE AVAILABLE
            </Text>
          </View>

          {/* App Logo */}
          <View style={styles.logoContainer}>
            <View
              style={[
                styles.logoWrap,
                {
                  borderColor: isDark ? bx('rgba(167, 139, 250, 0.35)') : bx('rgba(124, 58, 237, 0.25)'),
                  backgroundColor: isDark ? bx('#231535') : bx('#F6F2FF'),
                },
              ]}
            >
              <Image source={logoImg} style={styles.logo} resizeMode="contain" />
            </View>
            <View style={styles.versionPill}>
              <Text style={styles.versionPillText}>v{targetVer}</Text>
            </View>
          </View>

          {/* Heading & Subtitle */}
          <Text
            style={[
              styles.title,
              {
                color: isDark ? '#FFFFFF' : '#1A1A1A',
                fontFamily: fontFamily.sansBold,
              },
            ]}
          >
            {versionInfo?.title || 'New Version Available'}
          </Text>

          <Text
            style={[
              styles.message,
              {
                color: isDark ? 'rgba(255, 255, 255, 0.72)' : '#4B5563',
                fontFamily: fontFamily.sans,
              },
            ]}
          >
            {versionInfo?.message ||
              'A new version of Ethnic Sparkles Business is available with performance improvements, enhanced ordering experience, and new features. Please update to continue.'}
          </Text>

          {/* Feature Highlights */}
          <View
            style={[
              styles.highlightsBox,
              {
                backgroundColor: isDark ? 'rgba(255, 255, 255, 0.04)' : '#F9FAFB',
                borderColor: isDark ? 'rgba(255, 255, 255, 0.08)' : '#E5E7EB',
              },
            ]}
          >
            <View style={styles.highlightRow}>
              <View
                style={[
                  styles.highlightIconWrap,
                  { backgroundColor: isDark ? bx('rgba(124, 58, 237, 0.2)') : bx('#EDE9FE') },
                ]}
              >
                <AppIcon
                  name="diamond-stone"
                  size={13}
                  color={isDark ? bx('#C4B5FD') : bx('#7C3AED')}
                />
              </View>
              <Text
                style={[
                  styles.highlightText,
                  { color: isDark ? '#E5E7EB' : '#374151', fontFamily: fontFamily.sans },
                ]}
              >
                Latest exclusive jewellery designs
              </Text>
            </View>
            <View style={styles.highlightRow}>
              <View
                style={[
                  styles.highlightIconWrap,
                  { backgroundColor: isDark ? bx('rgba(124, 58, 237, 0.2)') : bx('#EDE9FE') },
                ]}
              >
                <AppIcon
                  name="lightning-bolt"
                  size={13}
                  color={isDark ? bx('#C4B5FD') : bx('#7C3AED')}
                />
              </View>
              <Text
                style={[
                  styles.highlightText,
                  { color: isDark ? '#E5E7EB' : '#374151', fontFamily: fontFamily.sans },
                ]}
              >
                Smoother experience & faster ordering
              </Text>
            </View>
            <View style={styles.highlightRow}>
              <View
                style={[
                  styles.highlightIconWrap,
                  { backgroundColor: isDark ? bx('rgba(124, 58, 237, 0.2)') : bx('#EDE9FE') },
                ]}
              >
                <AppIcon
                  name="shield-check-outline"
                  size={13}
                  color={isDark ? bx('#C4B5FD') : bx('#7C3AED')}
                />
              </View>
              <Text
                style={[
                  styles.highlightText,
                  { color: isDark ? '#E5E7EB' : '#374151', fontFamily: fontFamily.sans },
                ]}
              >
                Performance enhancements & bug fixes
              </Text>
            </View>
          </View>

          {/* Update Action Button */}
          <TouchableOpacity
            activeOpacity={0.88}
            onPress={handleUpdate}
            style={styles.updateButton}
          >
            <View style={styles.buttonInner}>
              <AppIcon
                name={isIos ? 'apple' : 'google-play'}
                size={18}
                color="#FFFFFF"
              />
              <Text style={[styles.updateButtonText, { fontFamily: fontFamily.sansBold }]}>
                Update on {isIos ? 'App Store' : 'Play Store'}
              </Text>
            </View>
          </TouchableOpacity>

          {/* Dismiss Button (if not force update) */}
          {!force && onDismiss && (
            <TouchableOpacity
              activeOpacity={0.7}
              onPress={onDismiss}
              style={styles.dismissButton}
            >
              <Text
                style={[
                  styles.dismissButtonText,
                  {
                    color: isDark ? 'rgba(255, 255, 255, 0.55)' : '#6B7280',
                    fontFamily: fontFamily.sansMedium,
                  },
                ]}
              >
                Maybe Later
              </Text>
            </TouchableOpacity>
          )}
        </Animated.View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 22,
  },
  backdrop: {
    ...StyleSheet.absoluteFill,
    backgroundColor: bx('rgba(5, 3, 10, 0.75)'),
  },
  card: {
    width: Math.min(W - 40, 370),
    borderRadius: 24,
    paddingTop: 22,
    paddingBottom: 20,
    paddingHorizontal: 22,
    alignItems: 'center',
    borderWidth: 1.5,
    elevation: 20,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.35,
    shadowRadius: 20,
  },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 4.5,
    borderRadius: 20,
    borderWidth: 1,
    marginBottom: 16,
  },
  badgeText: {
    fontSize: 10.5,
    letterSpacing: 0.6,
  },
  logoContainer: {
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  logoWrap: {
    width: 92,
    height: 92,
    borderRadius: 46,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  logo: {
    width: 90,
    height: 90,
    borderRadius: 45,
  },
  versionPill: {
    position: 'absolute',
    bottom: -6,
    backgroundColor: bx('#7C3AED'),
    paddingHorizontal: 10,
    paddingVertical: 2,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: bx('#A78BFA'),
  },
  versionPillText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '700',
  },
  title: {
    fontSize: 20,
    fontWeight: '700',
    textAlign: 'center',
    marginTop: 8,
    marginBottom: 6,
  },
  message: {
    fontSize: 13,
    lineHeight: 19,
    textAlign: 'center',
    marginBottom: 16,
  },
  highlightsBox: {
    width: '100%',
    borderRadius: 14,
    paddingVertical: 12,
    paddingHorizontal: 12,
    borderWidth: 1,
    gap: 10,
    marginBottom: 18,
  },
  highlightRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  highlightIconWrap: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  highlightText: {
    fontSize: 12,
    fontWeight: '500',
    flex: 1,
  },
  updateButton: {
    width: '100%',
    backgroundColor: bx('#7C3AED'),
    borderRadius: 14,
    paddingVertical: 13,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: bx('#7C3AED'),
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.35,
    shadowRadius: 8,
    elevation: 4,
  },
  buttonInner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  updateButtonText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
  },
  dismissButton: {
    marginTop: 10,
    paddingVertical: 6,
    paddingHorizontal: 16,
  },
  dismissButtonText: {
    fontSize: 13,
  },
});
