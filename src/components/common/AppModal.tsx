import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Animated, Easing, Modal, Pressable, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { AppIcon } from './AppIcon';
import { AppGradient } from './AppGradient';
import { useTheme } from '../../context/ThemeContext';

export type ModalType = 'info' | 'success' | 'error' | 'warning' | 'confirm';

export interface ModalAction {
  label: string;
  onPress: () => void;
  variant?: 'primary' | 'danger' | 'outline' | 'secondary';
}

export interface ModalOptions {
  type?: ModalType;
  title: string;
  message: string;
  actions?: ModalAction[];
}

interface ModalState extends ModalOptions {
  visible: boolean;
}

interface AppModalContextValue {
  show: (opts: ModalOptions) => void;
  hide: () => void;
}

const AppModalContext = createContext<AppModalContextValue | null>(null);

type IconName = React.ComponentProps<typeof AppIcon>['name'];
const RED = '#E11D48';

/** Glyph + tint per dialog kind (shown white on a solid badge). `brand` = theme's primary colour. */
const TYPE_CONFIG: Record<ModalType, { icon: IconName; tint: string | 'brand' }> = {
  info: { icon: 'information-variant', tint: 'brand' },
  success: { icon: 'check-bold', tint: '#16A34A' },
  error: { icon: 'close-thick', tint: RED },
  warning: { icon: 'exclamation-thick', tint: '#F59E0B' },
  confirm: { icon: 'help', tint: 'brand' },
};

/** A plain "done" notice (success, only the default OK) closes itself after this long. */
const AUTO_CLOSE_MS = 2000;

function AppModalView({ state, hide }: { state: ModalState; hide: () => void }) {
  const { theme, isDark } = useTheme();
  const { colors, fontFamily } = theme;

  const actions: ModalAction[] = state.actions ?? [{ label: 'OK', onPress: () => {}, variant: 'primary' }];
  const hasDanger = actions.some(a => a.variant === 'danger');
  const base = TYPE_CONFIG[state.type ?? 'info'];
  // A destructive confirmation reads best with a red trash icon
  const icon: IconName = hasDanger ? 'trash-can' : base.icon;
  const autoClose = state.type === 'success' && !state.actions;
  const tint = hasDanger ? RED : base.tint === 'brand' ? colors.primary : base.tint;

  // Card springs in; backdrop fades (Modal's own fade)
  const scale = useRef(new Animated.Value(0.92)).current;
  const opacity = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!state.visible) return;
    scale.setValue(0.92);
    opacity.setValue(0);
    Animated.parallel([
      Animated.spring(scale, { toValue: 1, damping: 18, stiffness: 260, mass: 0.8, useNativeDriver: true }),
      Animated.timing(opacity, { toValue: 1, duration: 160, easing: Easing.out(Easing.quad), useNativeDriver: true }),
    ]).start();
  }, [state.visible, scale, opacity]);

  // "Saved" / "Updated" style notices need no tap: close by themselves (OK still works)
  const hideRef = useRef(hide);
  hideRef.current = hide;
  useEffect(() => {
    if (!state.visible || !autoClose) return;
    const t = setTimeout(() => hideRef.current(), AUTO_CLOSE_MS);
    return () => clearTimeout(t);
  }, [state.visible, autoClose, state.title, state.message]);

  // Close first, then run the action — so an action that opens another dialog isn't closed right away
  const run = (action: ModalAction) => {
    hide();
    action.onPress();
  };

  // Backdrop tap: run "Cancel" when there is one; a single-button notice just closes (as before).
  // Android back button always closes.
  const cancelAction = actions.find(a => a.variant === 'outline' || a.variant === 'secondary');
  const dismiss = () => (cancelAction ? run(cancelAction) : actions.length === 1 ? hide() : undefined);
  const onBack = () => (cancelAction ? run(cancelAction) : hide());

  const cardBg = isDark ? '#1C1B22' : '#FFFFFF';
  const muted = isDark ? '#A1A1AA' : '#6B7280';

  return (
    <Modal visible={state.visible} transparent animationType="fade" onRequestClose={onBack} statusBarTranslucent>
      <Pressable style={styles.backdrop} onPress={dismiss}>
        <Animated.View style={{ width: '100%', alignItems: 'center', opacity, transform: [{ scale }] }}>
          <Pressable onPress={() => {}} style={[styles.card, { backgroundColor: cardBg }]}>
            <View style={[styles.iconHalo, { backgroundColor: tint + (isDark ? '2E' : '1A') }]}>
              <View style={[styles.iconBadge, { backgroundColor: tint, shadowColor: tint }]}>
                <AppIcon name={icon} color="#FFFFFF" size={28} />
              </View>
            </View>

            <Text style={[styles.title, { color: colors.textPrimary, fontFamily: fontFamily.sansBold }]}>{state.title}</Text>
            {!!state.message && (
              <Text style={[styles.message, { color: muted, fontFamily: fontFamily.sans }]}>{state.message}</Text>
            )}

            <View style={[styles.actions, actions.length > 2 && styles.actionsStacked]}>
              {actions.map((action, i) => {
                const isDanger = action.variant === 'danger';
                const isSecondary = action.variant === 'outline' || action.variant === 'secondary';
                const isPrimary = !isDanger && !isSecondary;
                // Two buttons share the row; a single button (or a stacked list) spans the full width
                const flexStyle = actions.length === 2 ? { flex: 1 } : { width: '100%' as const };
                const label = (
                  <Text
                    style={[
                      styles.btnText,
                      { fontFamily: fontFamily.sansBold, color: isSecondary ? colors.textPrimary : '#FFFFFF' },
                    ]}
                    numberOfLines={1}>
                    {action.label}
                  </Text>
                );

                return (
                  <TouchableOpacity key={i} activeOpacity={0.85} onPress={() => run(action)} style={flexStyle}>
                    {isPrimary ? (
                      <AppGradient style={styles.btn}>{label}</AppGradient>
                    ) : (
                      <View
                        style={[
                          styles.btn,
                          isDanger
                            ? { backgroundColor: RED }
                            : { backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : '#F3F4F6' },
                        ]}>
                        {label}
                      </View>
                    )}
                  </TouchableOpacity>
                );
              })}
            </View>
          </Pressable>
        </Animated.View>
      </Pressable>
    </Modal>
  );
}

export function AppModalProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<ModalState>({ visible: false, title: '', message: '' });

  const show = useCallback((opts: ModalOptions) => {
    setState({ ...opts, visible: true });
  }, []);

  const hide = useCallback(() => {
    setState(prev => ({ ...prev, visible: false }));
  }, []);

  return (
    <AppModalContext.Provider value={{ show, hide }}>
      {children}
      <AppModalView state={state} hide={hide} />
    </AppModalContext.Provider>
  );
}

export function useAppModal() {
  const ctx = useContext(AppModalContext);
  if (!ctx) throw new Error('useAppModal must be used inside AppModalProvider');
  return ctx;
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 10, 30, 0.55)',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 32,
  },
  card: {
    width: '100%',
    maxWidth: 340,
    borderRadius: 28,
    paddingTop: 28,
    paddingBottom: 20,
    paddingHorizontal: 22,
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 18 },
    shadowOpacity: 0.25,
    shadowRadius: 32,
    elevation: 20,
  },
  iconHalo: {
    width: 76,
    height: 76,
    borderRadius: 38,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 18,
  },
  iconBadge: {
    width: 52,
    height: 52,
    borderRadius: 26,
    alignItems: 'center',
    justifyContent: 'center',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.35,
    shadowRadius: 10,
    elevation: 6,
  },
  title: {
    fontSize: 20,
    lineHeight: 26,
    textAlign: 'center',
    letterSpacing: -0.3,
  },
  message: {
    fontSize: 14.5,
    lineHeight: 21,
    textAlign: 'center',
    marginTop: 6,
    paddingHorizontal: 6,
  },
  actions: {
    flexDirection: 'row',
    gap: 10,
    width: '100%',
    marginTop: 24,
  },
  actionsStacked: {
    flexDirection: 'column',
  },
  btn: {
    height: 50,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
    overflow: 'hidden',
  },
  btnText: {
    fontSize: 15.5,
    letterSpacing: 0.3,
  },
});
