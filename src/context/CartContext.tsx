import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { InteractionManager } from 'react-native';
import { useAuth } from './AuthContext';
import {
  addToServerCart,
  clearServerCart,
  fetchCartEstimation,
  fetchServerCart,
  isCartFailure,
  removeFromServerCart,
  updateServerCartQuantity,
} from '../services/cart';
import { getFirstImageUrl } from '../utils/imageUtils';

export type CartItem = {
  cartItemId?: number;
  productId: number | string;
  name: string;
  price: number;
  quantity: number;
  image?: string;
  size?: string | null;
  basePrice?: number;
  discountPrice?: number;
  b2bPrice?: number;
  isB2b?: boolean;
  isBoth?: boolean;
  stockQuantity?: number;
  minQuantity?: number;
  weight?: string;
  purity?: string;
  description?: string;
};

type ServerCartRow = {
  cartItemId?: number;
  productId: number | string;
  quantity: number;
  price: number;
  name?: string;
  image?: string;
  size?: string | null;
};

export type CartSyncResult = { inSync: boolean; message?: string };

const isSameProduct = (id1: number | string, id2: number | string) => String(id1) === String(id2);

function resolveCartImage(item: any, product: any = null): string | undefined {
  return (
    item?.image ||
    item?.imageUrl ||
    item?.productImage ||
    getFirstImageUrl(item) ||
    getFirstImageUrl(product) ||
    undefined
  );
}

type CartContextValue = {
  items: CartItem[];
  totalItems: number;
  totalAmount: number;
  addItem: (item: CartItem) => void;
  updateQty: (productId: CartItem['productId'], quantity: number) => void;
  removeItem: (productId: CartItem['productId']) => void;
  clearCart: () => Promise<void>;
  replaceItems: (items: CartItem[]) => void;
  hydrateFromServerCart: (items: ServerCartRow[]) => void;
  /**
   * Waits for every pending cart change to reach the server, then compares the server cart
   * (what the customer is charged for) with the bag on screen. If they differ, the bag is
   * replaced with the server cart and `inSync: false` is returned with a message.
   */
  syncWithServer: () => Promise<CartSyncResult>;
  /** Message to show when the server rejected a cart change (stock limit, MOQ, …). */
  syncNotice: string | null;
  clearSyncNotice: () => void;
  /** Resolves when every pending cart change has reached the server. */
  whenSynced: () => Promise<void>;
  /**
   * Cart estimation (GST, shipping via Shiprocket, COD charge) for the bag as it is on the server.
   * Waits for pending cart changes first, and reuses the same request for the same
   * user + pincode + bag contents (60 s), so screens can call it freely without repeat Shiprocket calls.
   */
  getEstimation: (pincode?: string, countryCode?: string) => Promise<any>;
};

const ESTIMATION_TTL_MS = 60000;

const STORAGE_KEY = '@jwellery_guest_cart';
const CartContext = createContext<CartContextValue | null>(null);

const afterInteractions = () =>
  new Promise<void>(resolve => {
    InteractionManager.runAfterInteractions(() => resolve());
  });

/**
 * Server cart → bag rows. The cart API already joins the product (name, price, latest image),
 * so no per-item product request is made (that was one extra call per item on every login).
 */
async function loadServerRows(userId: number): Promise<ServerCartRow[] | null> {
  const serverCart = await fetchServerCart(userId);
  const status = Number(serverCart?.status);
  if (status === 404) return []; // no active cart = empty bag
  const serverItems = serverCart?.data?.items;
  if (!Array.isArray(serverItems)) return isCartFailure(serverCart) ? null : [];
  return serverItems.map((item: any) => ({
    cartItemId: item.id ?? item.cartItemId ?? item.itemId,
    productId: item.productId,
    quantity: Number(item.quantity),
    price: Number(item.price || 0) || (Number(item.quantity) > 0 ? Number(item.subtotal || 0) / Number(item.quantity) : 0),
    name: item.name || item.productName || `Item ${item.productId}`,
    image: resolveCartImage(item),
    size: item.size || null,
  }));
}

export function CartProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<CartItem[]>([]);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);
  const { user, isAuthenticated } = useAuth();

  const syncedUserRef = useRef<number | null>(null);
  const removedProductIdsRef = useRef<Set<string>>(new Set());
  const isCartClearedRef = useRef<boolean>(false);
  const itemsRef = useRef<CartItem[]>([]);
  /** productId → server cart item id (known once the server has the row). */
  const cartItemIdsRef = useRef<Map<string, number>>(new Map());
  /** Cart changes are sent to the server strictly one after another, in order. */
  const queueRef = useRef<Promise<void>>(Promise.resolve());
  const pendingRef = useRef(0);
  /** A change was rejected → refresh the bag from the server once the queue is empty. */
  const needsReconcileRef = useRef(false);
  const userIdRef = useRef<number | null>(null);
  userIdRef.current = isAuthenticated && user ? user.id : null;

  const saveAndSetItems = useCallback((updater: (prev: CartItem[]) => CartItem[]) => {
    setItems(prev => {
      const next = updater(prev);
      itemsRef.current = next;
      AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(next)).catch(() => {});
      return next;
    });
  }, []);

  const rememberCartItemId = useCallback((productId: CartItem['productId'], cartItemId?: number | null) => {
    if (cartItemId && Number(cartItemId) > 0) cartItemIdsRef.current.set(String(productId), Number(cartItemId));
  }, []);

  const hydrateFromServerCart = useCallback((serverItems: ServerCartRow[]) => {
    if (isCartClearedRef.current) return;

    cartItemIdsRef.current = new Map();
    const validItems = serverItems
      .filter(item => !removedProductIdsRef.current.has(String(item.productId)))
      .map(item => {
        rememberCartItemId(item.productId, item.cartItemId);
        return {
          cartItemId: item.cartItemId,
          productId: item.productId,
          quantity: item.quantity,
          price: item.price,
          name: item.name || `Item ${item.productId}`,
          image: resolveCartImage(item),
          size: item.size,
        };
      });

    saveAndSetItems(() => validItems);
  }, [saveAndSetItems, rememberCartItemId]);

  /** Queue a server task; tasks run one at a time, after UI interactions settle. */
  const enqueue = useCallback((task: (userId: number) => Promise<void>) => {
    const userId = userIdRef.current;
    if (!userId) return queueRef.current;
    pendingRef.current += 1;
    const run = queueRef.current
      .then(afterInteractions)
      .then(() => task(userId))
      .catch(() => {
        needsReconcileRef.current = true; // network error → bag may differ from the server
      })
      .then(async () => {
        pendingRef.current -= 1;
        // Only refresh when nothing else is queued, so a newer change on screen is never overwritten
        if (pendingRef.current === 0 && needsReconcileRef.current && userIdRef.current === userId) {
          needsReconcileRef.current = false;
          const rows = await loadServerRows(userId).catch(() => null);
          if (rows && pendingRef.current === 0 && userIdRef.current === userId) hydrateFromServerCart(rows);
        }
      });
    queueRef.current = run;
    return run;
  }, [hydrateFromServerCart]);

  /** Server rejected a change → show the server's bag (what will be charged) and tell the customer. */
  const reconcile = useCallback(async (_userId: number, message?: string) => {
    needsReconcileRef.current = true;
    if (message) setSyncNotice(message);
  }, []);

  const failureMessage = (res: any, fallback: string) =>
    String(res?.statusMessage || res?.message || fallback);

  /** Server cart item id for a product (asks the server if not known yet). */
  const resolveCartItemId = useCallback(async (userId: number, productId: CartItem['productId']) => {
    const known = cartItemIdsRef.current.get(String(productId));
    if (known) return known;
    const rows = await loadServerRows(userId).catch(() => null);
    const match = rows?.find(r => isSameProduct(r.productId, productId));
    if (match?.cartItemId) rememberCartItemId(productId, match.cartItemId);
    return match?.cartItemId ?? null;
  }, [rememberCartItemId]);

  // Restore the saved bag on launch
  useEffect(() => {
    AsyncStorage.getItem(STORAGE_KEY).then(raw => {
      if (raw) {
        try {
          const parsed = JSON.parse(raw) as CartItem[];
          if (Array.isArray(parsed) && !isCartClearedRef.current && itemsRef.current.length === 0) {
            itemsRef.current = parsed;
            setItems(parsed);
          }
        } catch {}
      }
    });
  }, []);

  // Logged in → the server cart is the source of truth.
  // Logged out → the previous account's bag must not stay on this phone (it would be merged into
  // the next login and double the quantities / leak into another person's cart).
  const prevUserIdRef = useRef<number | null>(null);
  useEffect(() => {
    const currentId = isAuthenticated && user ? user.id : null;
    const prevId = prevUserIdRef.current;
    prevUserIdRef.current = currentId;

    if (prevId && !currentId) {
      syncedUserRef.current = null;
      cartItemIdsRef.current = new Map();
      removedProductIdsRef.current.clear();
      itemsRef.current = [];
      setItems([]);
      AsyncStorage.removeItem(STORAGE_KEY).catch(() => {});
      return;
    }
    if (!currentId) {
      syncedUserRef.current = null;
      return;
    }
    if (syncedUserRef.current === currentId) return;
    syncedUserRef.current = currentId;

    (async () => {
      const rows = await loadServerRows(currentId).catch(() => null);
      if (rows && !isCartClearedRef.current && userIdRef.current === currentId) hydrateFromServerCart(rows);
    })();
  }, [isAuthenticated, user, hydrateFromServerCart]);

  const addItem = useCallback((item: CartItem) => {
    isCartClearedRef.current = false;
    removedProductIdsRef.current.delete(String(item.productId));

    saveAndSetItems(prev => {
      const existingIndex = prev.findIndex(i => isSameProduct(i.productId, item.productId));
      if (existingIndex > -1) {
        const current = prev[existingIndex];
        const maxStock = typeof item.stockQuantity === 'number' && item.stockQuantity > 0
          ? item.stockQuantity
          : (typeof current.stockQuantity === 'number' && current.stockQuantity > 0 ? current.stockQuantity : 999);
        const newQty = Math.min(maxStock, current.quantity + item.quantity);
        const updated = [...prev];
        updated[existingIndex] = {
          ...current,
          quantity: newQty,
          stockQuantity: maxStock,
          image: current.image || item.image,
        };
        return updated;
      }
      return [...prev, { ...item, image: item.image || undefined }];
    });

    enqueue(async userId => {
      // Absolute target quantity = whatever the bag shows now (the server row may already exist)
      const target = itemsRef.current.find(i => isSameProduct(i.productId, item.productId))?.quantity ?? item.quantity;
      const cartItemId = await resolveCartItemId(userId, item.productId);
      const res = cartItemId
        ? await updateServerCartQuantity({ cartItemId, quantity: target, userId }).catch(() => null)
        : await addToServerCart({ userId, productId: Number(item.productId), quantity: target, size: item.size || null }).catch(() => null);
      if (isCartFailure(res)) {
        await reconcile(userId, res ? failureMessage(res, 'This item could not be added to your bag.') : undefined);
        return;
      }
      const newItemId = res?.data?.itemId ?? res?.result?.itemId ?? res?.itemId;
      if (newItemId) {
        rememberCartItemId(item.productId, newItemId);
        saveAndSetItems(prev =>
          prev.map(i => (isSameProduct(i.productId, item.productId) ? { ...i, cartItemId: newItemId } : i)),
        );
      }
    });
  }, [saveAndSetItems, enqueue, reconcile, rememberCartItemId, resolveCartItemId]);

  const removeFromServer = useCallback(async (userId: number, productId: CartItem['productId']) => {
    const cartItemId = await resolveCartItemId(userId, productId);
    if (!cartItemId) return; // not on the server
    const res = await removeFromServerCart(cartItemId).catch(() => null);
    if (isCartFailure(res)) {
      await reconcile(userId, res ? failureMessage(res, 'This item could not be removed.') : undefined);
      return;
    }
    cartItemIdsRef.current.delete(String(productId));
  }, [resolveCartItemId, reconcile]);

  const updateQty = useCallback((productId: CartItem['productId'], quantity: number) => {
    const strId = String(productId);
    if (quantity <= 0) removedProductIdsRef.current.add(strId);

    saveAndSetItems(prev => {
      if (quantity <= 0) return prev.filter(i => !isSameProduct(i.productId, productId));
      return prev.map(i => (isSameProduct(i.productId, productId) ? { ...i, quantity } : i));
    });

    enqueue(async userId => {
      if (quantity <= 0) {
        await removeFromServer(userId, productId);
        return;
      }
      // Always send the absolute quantity. `cart/add` ADDS to an existing row, so it is only used
      // when the server really has no row for this product yet.
      const cartItemId = await resolveCartItemId(userId, productId);
      const local = itemsRef.current.find(i => isSameProduct(i.productId, productId));
      const res = cartItemId
        ? await updateServerCartQuantity({ cartItemId, quantity, userId }).catch(() => null)
        : await addToServerCart({ userId, productId: Number(productId), quantity, size: local?.size || null }).catch(() => null);
      if (isCartFailure(res)) {
        await reconcile(userId, res ? failureMessage(res, 'Quantity could not be updated.') : undefined);
        return;
      }
      const newItemId = res?.data?.itemId ?? res?.result?.itemId ?? res?.itemId;
      if (newItemId) {
        rememberCartItemId(productId, newItemId);
        saveAndSetItems(prev => prev.map(i => (isSameProduct(i.productId, productId) ? { ...i, cartItemId: newItemId } : i)));
      }
    });
  }, [saveAndSetItems, enqueue, removeFromServer, resolveCartItemId, reconcile, rememberCartItemId]);

  const removeItem = useCallback((productId: CartItem['productId']) => {
    removedProductIdsRef.current.add(String(productId));
    saveAndSetItems(prev => prev.filter(i => !isSameProduct(i.productId, productId)));
    enqueue(userId => removeFromServer(userId, productId));
  }, [saveAndSetItems, enqueue, removeFromServer]);

  const clearCart = useCallback(async () => {
    isCartClearedRef.current = true;
    removedProductIdsRef.current.clear();
    cartItemIdsRef.current = new Map();

    itemsRef.current = [];
    setItems([]);
    await AsyncStorage.removeItem(STORAGE_KEY).catch(() => {});

    enqueue(async userId => {
      const latest = await fetchServerCart(userId).catch(() => null);
      const cartId = latest?.data?.cart?.id || latest?.data?.cartId || latest?.data?.cart?.cartId || latest?.data?.id || null;
      if (cartId) await clearServerCart(cartId).catch(() => {});
    });
  }, [enqueue]);

  const replaceItems = useCallback((next: CartItem[]) => {
    saveAndSetItems(() => next);
  }, [saveAndSetItems]);

  const syncWithServer = useCallback(async (): Promise<CartSyncResult> => {
    const userId = userIdRef.current;
    if (!userId) return { inSync: true };
    await queueRef.current; // every pending change has reached the server
    const rows = await loadServerRows(userId).catch(() => null);
    if (!rows) return { inSync: true }; // server unreachable — checkout itself will report it

    const local = itemsRef.current;
    const sameSize = rows.length === local.length;
    const sameQty = sameSize && rows.every(r => {
      const l = local.find(i => isSameProduct(i.productId, r.productId));
      return !!l && Number(l.quantity) === Number(r.quantity);
    });
    if (sameQty) return { inSync: true };

    isCartClearedRef.current = false;
    removedProductIdsRef.current.clear();
    hydrateFromServerCart(rows);
    return {
      inSync: false,
      message: 'Your bag was updated to match current stock and quantity rules. Please review it before paying.',
    };
  }, [hydrateFromServerCart]);

  const clearSyncNotice = useCallback(() => setSyncNotice(null), []);

  const whenSynced = useCallback(async () => {
    await queueRef.current;
  }, []);

  const estimationCacheRef = useRef<Map<string, { at: number; promise: Promise<any> }>>(new Map());
  const getEstimation = useCallback(async (pincode?: string, countryCode?: string) => {
    const userId = userIdRef.current;
    if (!userId) return null;
    await queueRef.current; // estimate the bag the server actually has
    const bagKey = itemsRef.current
      .map(i => `${i.productId}:${i.quantity}`)
      .sort()
      .join(',');
    const key = `${userId}|${pincode || ''}|${countryCode || ''}|${bagKey}`;
    const cache = estimationCacheRef.current;
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < ESTIMATION_TTL_MS) return hit.promise;
    const promise = fetchCartEstimation(userId, pincode, countryCode).catch(err => {
      cache.delete(key);
      throw err;
    });
    cache.set(key, { at: Date.now(), promise });
    if (cache.size > 20) cache.delete(cache.keys().next().value as string);
    return promise;
  }, []);

  const totalItems = useMemo(() => items.reduce((sum, item) => sum + item.quantity, 0), [items]);
  const totalAmount = useMemo(() => items.reduce((sum, item) => sum + item.price * item.quantity, 0), [items]);

  const value = useMemo(() => ({
    items,
    totalItems,
    totalAmount,
    addItem,
    updateQty,
    removeItem,
    clearCart,
    replaceItems,
    hydrateFromServerCart,
    syncWithServer,
    syncNotice,
    clearSyncNotice,
    whenSynced,
    getEstimation,
  }), [items, totalItems, totalAmount, addItem, updateQty, removeItem, clearCart, replaceItems, hydrateFromServerCart, syncWithServer, syncNotice, clearSyncNotice, whenSynced, getEstimation]);

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart() {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error('useCart must be used inside CartProvider');
  return ctx;
}
