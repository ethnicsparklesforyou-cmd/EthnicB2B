import React, { useEffect } from 'react';
import { StatusBar, useColorScheme } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import MaterialCommunityIcons from 'react-native-vector-icons/MaterialCommunityIcons';
import { AuthProvider } from './src/context/AuthContext';
import { CartProvider, useCart } from './src/context/CartContext';
import { WishlistProvider } from './src/context/WishlistContext';
import { ThemeProvider, useTheme } from './src/context/ThemeContext';
import { RootNavigator } from './src/navigation/RootNavigator';
import { AppModalProvider, useAppModal } from './src/components/common';
import { NotificationProvider } from './src/context/NotificationContext';

function AppStatusBar() {
  const isDarkMode = useColorScheme() === 'dark';
  const { theme, isDark } = useTheme();

  return (
    <StatusBar
      barStyle={isDarkMode || isDark ? 'light-content' : 'dark-content'}
      backgroundColor={theme.colors.background}
    />
  );
}

/** Tells the customer when the server changed their bag (stock limit, minimum quantity, …). */
function CartSyncNotice() {
  const { syncNotice, clearSyncNotice } = useCart();
  const { show } = useAppModal();
  useEffect(() => {
    if (!syncNotice) return;
    show({ type: 'warning', title: 'Bag Updated', message: syncNotice });
    clearSyncNotice();
  }, [syncNotice, clearSyncNotice, show]);
  return null;
}

function AppShell() {
  useEffect(() => {
    MaterialCommunityIcons.loadFont?.().catch(() => {});
  }, []);

  return (
    <>
      <AppStatusBar />
      <CartSyncNotice />
      <RootNavigator />
    </>
  );
}

function App() {
  return (
    <SafeAreaProvider>
      <ThemeProvider>
        <AuthProvider>
          <CartProvider>
            <WishlistProvider>
              <AppModalProvider>
                {/* Live notifications from Admin → Push Notifications ('b2b' store) */}
                <NotificationProvider store="b2b">
                  <AppShell />
                </NotificationProvider>
              </AppModalProvider>
            </WishlistProvider>
          </CartProvider>
        </AuthProvider>
      </ThemeProvider>
    </SafeAreaProvider>
  );
}

export default App;
