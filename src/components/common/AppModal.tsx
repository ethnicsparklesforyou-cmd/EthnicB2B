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

/** Icon + tint per dialog kind. `brand` = use the theme's primary colour. */
const TYPE_CONFIG: Record<ModalType, { icon: IconName; tint: string | 'brand' }> = {
  info: { icon: 'information-outline', tint: 'brand' },
  success: { icon: 'check-circle-outline', tint: '#059669' },
  error: { icon: 'close-circle-outline', tint: RED },
  warning: { icon: 'alert-outline', tint: '#D97706' },
  confirm: { icon: 'help-circle-outline', tint: 'brand' },
};

function AppModalView({ state, hide }: { state: ModalState; hide: () => void }) {
  const { theme, isDark } = useTheme();
  const { colors, fontFamily } = theme;

  const actions: ModalAction[] = state.actions ?? [{ label: 'OK', onPress: () => {}, variant: 'primary' }];
  const hasDanger = actions.some(a => a.variant === 'danger');
  const base = TYPE_CONFIG[state.type ?? 'info'];
  // A destructive confirmation reads best with a red trash icon
  const icon: IconName = hasDanger ? 'trash-can-outline' : base.icon;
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
            <View style={[styles.iconCircle, { backgroundColor: tint + (isDark ? '26' : '14') }]}>
              <AppIcon name={icon} color={tint} size={26} />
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
                const flexStyle = actions.length === 2 ? { flex: 1 } : { alignSelf: 'stretch' as const };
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
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 28,
  },
  card: {
    width: '100%',
    maxWidth: 340,
    borderRadius: 22,
    paddingTop: 26,
    paddingBottom: 18,
    paddingHorizontal: 20,
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 16 },
    shadowOpacity: 0.22,
    shadowRadius: 28,
    elevation: 18,
  },
  iconCircle: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  title: {
    fontSize: 18,
    lineHeight: 24,
    textAlign: 'center',
    letterSpacing: -0.2,
  },
  message: {
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
    marginTop: 6,
    paddingHorizontal: 4,
  },
  actions: {
    flexDirection: 'row',
    gap: 10,
    width: '100%',
    marginTop: 22,
  },
  actionsStacked: {
    flexDirection: 'column',
  },
  btn: {
    height: 48,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
    overflow: 'hidden',
  },
  btnText: {
    fontSize: 15,
    letterSpacing: 0.2,
  },
});
