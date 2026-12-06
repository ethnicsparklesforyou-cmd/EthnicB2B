import { Linking } from 'react-native';
import { createNavigationContainerRef } from '@react-navigation/native';
import type { RootStackParamList } from './types';
import type { AppNotification } from '../services/notifications';

/** Lets code outside screens (e.g. the live notification banner) navigate. */
export const navigationRef = createNavigationContainerRef<RootStackParamList>();

const goMain = (params: any) => {
  if (navigationRef.isReady()) navigationRef.navigate('Main', params);
};

export const openNotificationsScreen = () => goMain({ screen: 'Notifications' });

/**
 * Follow a notification's button. Returns false when it has nowhere to go.
 * Website paths (/products/12, /shop?…) are mapped to the matching app screen.
 */
export function openNotificationAction(n: AppNotification): boolean {
  const value = (n.actionValue || '').trim();
  if (!value || n.actionType === 'none') return false;

  const product = (id: number) => goMain({ screen: 'ProductDetail', params: { productId: id } });
  const shop = (params: Record<string, unknown>) => goMain({ screen: 'HomeTabs', params: { screen: 'Shop', params } });

  switch (n.actionType) {
    case 'product': {
      const id = Number(value);
      if (!Number.isFinite(id) || id <= 0) return false;
      product(id);
      return true;
    }
    case 'category': {
      const id = Number(value);
      if (!Number.isFinite(id) || id <= 0) return false;
      shop({ categoryId: id, categoryName: n.actionMeta || undefined });
      return true;
    }
    case 'search':
      shop({ search: value });
      return true;
    case 'url': {
      if (/^https?:\/\//i.test(value)) {
        Linking.openURL(value).catch(() => {});
        return true;
      }
      const productMatch = value.match(/^\/products\/(\d+)/);
      if (productMatch) {
        product(Number(productMatch[1]));
        return true;
      }
      if (value.startsWith('/shop')) {
        const query = value.split('?')[1] || '';
        const get = (k: string) => {
          const m = query.match(new RegExp(`(?:^|&)${k}=([^&]*)`));
          return m ? decodeURIComponent(m[1].replace(/\+/g, ' ')) : undefined;
        };
        const categoryId = Number(get('categoryId'));
        shop({
          ...(get('search') ? { search: get('search') } : {}),
          ...(categoryId > 0 ? { categoryId, categoryName: get('categoryName') } : {}),
        });
        return true;
      }
      if (value.startsWith('/wishlist')) {
        goMain({ screen: 'Wishlist' });
        return true;
      }
      if (value.startsWith('/account/orders') || value.startsWith('/orders')) {
        goMain({ screen: 'Orders' });
        return true;
      }
      return false;
    }
    default:
      return false;
  }
}
