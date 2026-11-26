import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import {
  ActivityIndicator,
  FlatList,
  Image,
  Modal,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { AppIcon, AppGradient, PageHeader, Screen, useAppModal } from '../../components/common';
import { useTheme } from '../../context/ThemeContext';
import { useCart } from '../../context/CartContext';
import { useAuth } from '../../context/AuthContext';
import { fetchAddresses } from '../../services/address';
import { getPreferredAddressId, pickPreferredAddress } from '../../utils/preferredAddress';
import { fetchServerCart, normalizeCartEstimationResponse } from '../../services/cart';
import { getFirstImageUrl } from '../../utils/imageUtils';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { MainStackParamList } from '../../navigation/types';

import { bx } from '../../theme/brand';
type Props = { navigation: NativeStackNavigationProp<MainStackParamList, 'Cart'> };

const B2B_MIN_ORDER = 3000;

function getPostalCode(addr: any) {
  return String(
    addr?.postal_code ??
    addr?.postalCode ??
    addr?.pincode ??
    addr?.pinCode ??
    addr?.zipCode ??
    '',
  ).trim();
}

function unwrapList<T>(res: any): T[] {
  const data = res?.data ?? res?.result ?? res?.payload ?? res;
  return Array.isArray(data) ? data : Array.isArray(data?.data) ? data.data : [];
}

function unwrapObject<T>(res: any): T | null {
  const data = res?.data ?? res?.result ?? res?.payload ?? res;
  return data?.data ?? data ?? null;
}

/** Normalize full cart items from server (same as web's normalizeCartItems) */
function normalizeServerItems(res: any): any[] {
  let arr: any[] = [];
  if (Array.isArray(res?.data?.data)) arr = res.data.data;
  else if (Array.isArray(res?.data)) arr = res.data;
  else if (Array.isArray(res?.data?.data?.items)) arr = res.data.data.items;
  else if (Array.isArray(res?.data?.items)) arr = res.data.items;
  else if (Array.isArray(res?.data?.data?.cart?.items)) arr = res.data.data.cart.items;
  return arr.map((it: any, idx: number) => ({
    id: it.id ?? it.productId ?? idx + 1,
    productId: it.productId ?? it.id ?? idx + 1,
    cartItemId: it.id ?? it.cartItemId ?? it.itemId,
    name: it.name ?? it.productName ?? it.product?.name ?? 'Product',
    price: Number(it.price ?? it.product?.basePrice ?? 0),
    basePrice: Number(it.basePrice ?? it.product?.basePrice ?? it.price ?? 0),
    discountPrice: Number(it.discountPrice ?? it.product?.discountPrice ?? 0),
    b2bPrice: Number(it.b2bPrice ?? it.product?.b2bPrice ?? 0),
    isB2b: it.isB2b ?? it.product?.isB2b ?? false,
    isBoth: it.isBoth ?? it.product?.isBoth ?? false,
    stockQuantity: Number(it.stockQuantity ?? it.product?.stockQuantity ?? 99),
    // Live, size-aware stock from the server (null = not tracked)
    isOutOfStock: Boolean(it.isOutOfStock),
    availableQuantity: it.availableQuantity ?? null,
    minQuantity: Number(it.minQuantity ?? it.product?.minQuantity ?? 1),
    quantity: Number(it.quantity ?? 1),
    image: it.imageUrl ?? it.image ?? it.productImage ?? it.product?.imageUrl ?? getFirstImageUrl(it) ?? getFirstImageUrl(it.product),
    size: it.selectedSize ?? it.size ?? null,
    weight: it.weight ?? it.product?.weight ?? '',
    discount: it.discount ?? 0,
  }));
}

/** Out of stock = nothing left (size-aware when the server says so). Such items are not ordered or charged. */
const isItemOutOfStock = (item: any) =>
  Boolean(item?.isOutOfStock) || Number(item?.availableQuantity ?? item?.stockQuantity ?? 1) <= 0;
const itemStockLimit = (item: any) => Number(item?.availableQuantity ?? item?.stockQuantity ?? 99);

export function CartScreen({ navigation }: Props) {
  const { theme, isDark } = useTheme();
  const { colors, fontFamily, fontSize, spacing, radius } = theme;
  const { items: ctxItems, totalItems, updateQty, removeItem, whenSynced, getEstimation } = useCart();
  const { user, isAuthenticated } = useAuth();
  const { show } = useAppModal();

  const [serverItems, setServerItems] = useState<any[]>([]);
  const [estimation, setEstimation] = useState<any>(null);
  const [loadingEst, setLoadingEst] = useState(false);
  const [loadingItems, setLoadingItems] = useState(false);
  const [showGuestModal, setShowGuestModal] = useState(false);
  const [hasAddress, setHasAddress] = useState(false);
  const [shippingPincode, setShippingPincode] = useState<string>('');
  // Country (ISO code) of the address used for the estimate — outside India = fixed international shipping
  const shippingCountryRef = useRef('');
  const addressesRef = useRef<any[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const pendingRemovals = useRef<Set<string>>(new Set());

  const isB2bUser = user?.userRole === 2 || user?.roleName === 'B2b Customer';

  const getEffectiveUnitPrice = (item: any) => {
    if (item?.b2bPrice && Number(item.b2bPrice) > 0) return Number(item.b2bPrice);
    const basePrice = Number(item?.basePrice || item?.price || 0);
    const discountPrice = Number(item?.discountPrice || 0);
    if (basePrice > 0 && discountPrice > 0 && discountPrice < basePrice) return basePrice - discountPrice;
    return basePrice;
  };

  const serverItemMap = useMemo(() => {
    const map = new Map<string, any>();
    serverItems.forEach(item => map.set(String(item.productId), item));
    return map;
  }, [serverItems]);

  // Local cart state is the source of truth for quantity and removal.
  // Server items are used only to enrich the local rows with full product data.
  const items = useMemo(
    () => ctxItems
      .map(item => {
        const serverItem = serverItemMap.get(String(item.productId));
        return {
          ...serverItem,
          ...item,
          cartItemId: serverItem?.cartItemId ?? item.cartItemId,
          basePrice: serverItem?.basePrice ?? serverItem?.price ?? item.price,
          discountPrice: serverItem?.discountPrice ?? item.discountPrice ?? 0,
          b2bPrice: serverItem?.b2bPrice ?? item.b2bPrice,
          isB2b: serverItem?.isB2b ?? item.isB2b,
          isBoth: serverItem?.isBoth ?? item.isBoth,
          stockQuantity: serverItem?.stockQuantity ?? item.stockQuantity,
          isOutOfStock: Boolean(serverItem?.isOutOfStock),
          availableQuantity: serverItem?.availableQuantity ?? null,
          minQuantity: serverItem?.minQuantity ?? item.minQuantity,
          image: item.image || serverItem?.image,
          name: item.name || serverItem?.name,
          weight: serverItem?.weight ?? item.weight,
          size: item.size ?? serverItem?.size ?? null,
        };
      })
      .filter(item => !pendingRemovals.current.has(String(item.id ?? item.productId))),
    [ctxItems, serverItemMap]
  );
  // Out-of-stock items stay visible but are not counted, charged or ordered
  const orderableItems = useMemo(() => items.filter(item => !isItemOutOfStock(item)), [items]);
  const outOfStockItems = useMemo(() => items.filter(item => isItemOutOfStock(item)), [items]);
  const optimisticTotalItems = useMemo(() => orderableItems.reduce((sum, item) => sum + item.quantity, 0), [orderableItems]);
  const optimisticTotalAmount = useMemo(() => orderableItems.reduce((sum, item) => sum + getEffectiveUnitPrice(item) * item.quantity, 0), [orderableItems]);

  const allSelected = items.length > 0 && selectedIds.size === items.length;

  const toggleSelect = (pId: string) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(pId)) {
        next.delete(pId);
      } else {
        next.add(pId);
      }
      return next;
    });
  };

  const toggleSelectAll = () => {
    if (allSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(items.map(i => String(i.productId ?? i.id))));
    }
  };

  const handleBulkRemove = () => {
    if (selectedIds.size === 0) return;
    const count = selectedIds.size;
    show({
      type: 'confirm',
      title: 'Remove Items',
      message: `Remove ${count} selected ${count === 1 ? 'item' : 'items'} from your cart?`,
      actions: [
        { label: 'Cancel', onPress: () => {}, variant: 'outline' },
        {
          label: `Remove (${count})`,
          variant: 'danger',
          onPress: async () => {
            const idsToRemove = Array.from(selectedIds);
            idsToRemove.forEach(strPid => pendingRemovals.current.add(strPid));
            setServerItems(prev => prev.filter(i => !idsToRemove.includes(String(i.productId)) && !idsToRemove.includes(String(i.id))));

            idsToRemove.forEach(strPid => {
              const itemObj = items.find(i => String(i.productId ?? i.id) === strPid);
              const pIdNum = (itemObj?.productId ?? Number(strPid)) || strPid;
              removeItem(pIdNum); // also removes it on the server (queued, in order)
            });

            setSelectedIds(new Set());
            await whenSynced();
            idsToRemove.forEach(strPid => pendingRemovals.current.delete(strPid));
            void refreshEstimation(shippingPincode || undefined);
          },
        },
      ],
    });
  };

  const refreshEstimation = async (pincode?: string) => {
    if (!user?.id) return;
    const estRes = await getEstimation(pincode, pincode ? shippingCountryRef.current || undefined : undefined).catch(() => null);
    const estimation = normalizeCartEstimationResponse(estRes);
    if (estimation) setEstimation({ ...estimation, addressFound: Boolean(pincode) });
  };

  useEffect(() => {
    if (!isAuthenticated || !user || ctxItems.length === 0) {
      setEstimation(null);
      setServerItems([]);
      setHasAddress(false);
      return;
    }
    setLoadingEst(true);
    setLoadingItems(true);

    Promise.all([
      fetchAddresses(user.id),
      fetchServerCart(user.id),
    ])
      .then(async ([addrRes, cartRes]) => {
        const fullItems = normalizeServerItems(cartRes);
        if (fullItems.length > 0) setServerItems(fullItems);
        setLoadingItems(false);

        const addresses = unwrapList<any>(addrRes);
        const hasAddr = addresses.length > 0;
        setHasAddress(hasAddr);

        addressesRef.current = addresses;
        if (hasAddr) {
          // The address picked on Home (location selector) / Checkout — not just the newest one
          const defaultAddress = pickPreferredAddress(addresses, await getPreferredAddressId());
          const pin = getPostalCode(defaultAddress);
          shippingCountryRef.current = String(defaultAddress?.countryCode || '');
          setShippingPincode(pin);
          await refreshEstimation(pin || undefined);
        } else {
          shippingCountryRef.current = '';
          setShippingPincode('');
          await refreshEstimation();
        }
      })
      .catch(() => { setLoadingItems(false); })
      .finally(() => setLoadingEst(false));
  }, [isAuthenticated, user?.id, ctxItems.length]);

  // Back on the Cart tab after picking another location on Home → estimate for that address
  useFocusEffect(
    useCallback(() => {
      let alive = true;
      getPreferredAddressId().then(id => {
        if (!alive) return;
        const addr = pickPreferredAddress(addressesRef.current, id);
        if (!addr) return;
        const pin = getPostalCode(addr);
        const country = String(addr.countryCode || '');
        if (pin === shippingPincode && country === shippingCountryRef.current) return;
        shippingCountryRef.current = country;
        if (pin === shippingPincode) void refreshEstimation(pin || undefined);
        else setShippingPincode(pin);
      });
      return () => {
        alive = false;
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [shippingPincode]),
  );

  useEffect(() => {
    if (!isAuthenticated || !user?.id || items.length === 0) return;
    const timer = setTimeout(() => {
      void refreshEstimation(shippingPincode || undefined);
    }, 250);
    return () => clearTimeout(timer);
  }, [isAuthenticated, user?.id, items.length, shippingPincode]);

  const subtotal = optimisticTotalAmount;
  const gstRate = estimation?.gstRate ?? 3;
  const gstAmount = subtotal * gstRate / 100;
  const shipping = estimation?.shippingCharge ?? estimation?.deliveryEstimate?.freight_charge ?? 0;
  const shippingPartner = estimation?.shippingPartner ?? estimation?.deliveryEstimate?.courier_name ?? null;
  const effectiveShipping = hasAddress ? shipping : 0;
  const finalAmount = subtotal + gstAmount + effectiveShipping;

  const handleRemove = (item: any) => {
    show({
      type: 'confirm',
      title: 'Remove Item',
      message: `Remove "${item.name}" from your cart?`,
      actions: [
        { label: 'Cancel', onPress: () => {}, variant: 'outline' },
        { label: 'Remove', variant: 'danger', onPress: async () => {
          const pId = item.productId ?? item.id;
          const strPid = String(pId);
          pendingRemovals.current.add(strPid);
          setServerItems(prev => prev.filter(i => String(i.productId) !== strPid && String(i.id) !== strPid));
          removeItem(pId); // also removes it on the server (queued, in order)
          await whenSynced();
          pendingRemovals.current.delete(strPid);
          void refreshEstimation(shippingPincode || undefined);
        }},
      ],
    });
  };

  const handleQtyChange = async (item: any, newQty: number) => {
    if (newQty < 1) return;
    const maxQty = Number(item.stockQuantity ?? 99);
    if (newQty > maxQty) return;
    if (isB2bUser && (item.isB2b || item.isBoth) && newQty < (item.minQuantity || 1)) {
      show({ type: 'warning', title: 'Minimum Quantity', message: `Minimum quantity required: ${item.minQuantity}` });
      return;
    }
    await updateQty(item.productId, newQty);
    setServerItems(prev => prev.map(i => i.productId === item.productId ? { ...i, quantity: newQty } : i));
    void refreshEstimation(shippingPincode || undefined);
  };

  if (items.length === 0 && !loadingItems) {
    return (
      <Screen>
        <View style={styles.emptyWrap}>
          <View style={[styles.emptyIcon, { backgroundColor: colors.surfaceElevated, borderRadius: radius.full }]}>
            <View style={[styles.emptyBag, { borderColor: colors.textMuted }]} />
            <View style={[styles.emptyHandle, { borderColor: colors.textMuted }]} />
          </View>
          <Text style={{ color: colors.textPrimary, fontFamily: fontFamily.sansBold, fontSize: fontSize.xl, marginTop: 20, textAlign: 'center' }}>
            Your cart is empty
          </Text>
          <Text style={{ color: colors.textMuted, fontFamily: fontFamily.sans, fontSize: fontSize.sm, marginTop: 8, textAlign: 'center', lineHeight: 20 }}>
            Discover our exquisite jewellery collection
          </Text>
          <TouchableOpacity
            onPress={() => navigation.navigate('HomeTabs', { screen: 'Shop' } as any)}
            activeOpacity={0.88}
            style={{ marginTop: 24 }}
          >
            <AppGradient style={[styles.shopBtn, { borderRadius: radius.xl }]}>
              <Text style={{ color: '#fff', fontFamily: fontFamily.sansBold, fontSize: fontSize.base }}>
                Explore Collection
              </Text>
            </AppGradient>
          </TouchableOpacity>
        </View>
      </Screen>
    );
  }

  return (
    <Screen>
      <PageHeader
        title="Shopping Cart"
        subtitle={`${totalItems} ${totalItems === 1 ? 'item' : 'items'} ready for checkout`}
        onBack={() => navigation.goBack()}
      />

      <FlatList
        data={items}
        keyExtractor={item => String(item.productId)}
        contentContainerStyle={{ paddingHorizontal: spacing[5], paddingBottom: 32 }}
        showsVerticalScrollIndicator={false}
        ListHeaderComponent={
          items.length > 0 ? (
            <View style={styles.selectionBar}>
              <TouchableOpacity
                onPress={toggleSelectAll}
                style={styles.selectAllBtn}
                activeOpacity={0.7}
              >
                <View style={[
                  styles.checkbox,
                  {
                    borderColor: allSelected ? colors.primary : colors.border,
                    backgroundColor: allSelected ? colors.primary : 'transparent',
                    borderRadius: 5,
                  }
                ]}>
                  {allSelected && <AppIcon name="check" size={12} color="#fff" />}
                </View>
                <Text style={{ color: colors.textPrimary, fontFamily: fontFamily.sansBold, fontSize: fontSize.xs, marginLeft: 8 }}>
                  Select All ({items.length})
                </Text>
              </TouchableOpacity>

              {selectedIds.size > 0 && (
                <TouchableOpacity
                  onPress={handleBulkRemove}
                  style={styles.bulkRemoveBtn}
                  activeOpacity={0.7}
                >
                  <AppIcon name="trash-can-outline" size={14} color="#DC2626" />
                  <Text style={{ color: '#DC2626', fontFamily: fontFamily.sansBold, fontSize: fontSize.xs, marginLeft: 4 }}>
                    Remove ({selectedIds.size})
                  </Text>
                </TouchableOpacity>
              )}
            </View>
          ) : null
        }
        renderItem={({ item }) => {
          const pIdStr = String(item.productId ?? item.id);
          const isSelected = selectedIds.has(pIdStr);
          const effectivePrice = getEffectiveUnitPrice(item);
          const originalPrice = Number(item.basePrice || item.price || 0);
          const hasDiscount = false; // Direct price only for business users
          const maxQty = itemStockLimit(item);
          const isOutOfStock = isItemOutOfStock(item);
          const isLowStock = !isOutOfStock && item.quantity >= maxQty;
          const exceedsStock = !isOutOfStock && item.quantity > maxQty;
          const imageUrl = item.image || getFirstImageUrl(item);

          return (
            <View style={[styles.cartItem, { backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radius.xl }]}>
              {/* Image with out-of-stock overlay */}
              <View style={[styles.itemImg, { backgroundColor: colors.surfaceElevated, borderRadius: radius.lg, overflow: 'hidden' }]}>
                {imageUrl ? (
                  <Image
                    source={{ uri: imageUrl, cache: 'force-cache' }}
                    style={[StyleSheet.absoluteFill, styles.itemImg, { borderRadius: radius.lg, opacity: isOutOfStock ? 0.5 : 1 }]}
                    resizeMode="cover"
                    fadeDuration={180}
                  />
                ) : (
                  <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
                    <AppIcon name="diamond-stone" size={20} color={colors.textMuted} />
                  </View>
                )}
                {isOutOfStock && (
                  <View style={[styles.outOfStockOverlay, { borderRadius: radius.lg }]}>
                    <Text style={styles.outOfStockText}>Out of Stock</Text>
                  </View>
                )}
                {/* Discount badge */}
                {hasDiscount && !isOutOfStock && (
                  <View style={[styles.discountBadge, { backgroundColor: colors.error }]}>
                    <Text style={styles.discountBadgeText}>
                      -{Math.round((item.discountPrice / originalPrice) * 100)}%
                    </Text>
                  </View>
                )}
              </View>

              <View style={{ flex: 1 }}>
                <View style={{ flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between' }}>
                  <Text style={{ color: colors.textPrimary, fontFamily: fontFamily.sansBold, fontSize: fontSize.sm, lineHeight: 18, flex: 1, marginRight: 8 }} numberOfLines={2}>
                    {item.name}
                  </Text>

                  {/* Normal checkbox on right side of card */}
                  <TouchableOpacity
                    onPress={() => toggleSelect(pIdStr)}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                    activeOpacity={0.7}
                    style={{ paddingTop: 1 }}
                  >
                    <View
                      style={[
                        styles.checkbox,
                        {
                          borderColor: isSelected ? colors.primary : colors.border,
                          backgroundColor: isSelected ? colors.primary : 'transparent',
                          borderRadius: 5,
                        }
                      ]}
                    >
                      {isSelected && <AppIcon name="check" size={12} color="#fff" />}
                    </View>
                  </TouchableOpacity>
                </View>

                {/* Size + weight tags */}
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginTop: 4 }}>
                  {item.size && (
                    <View style={[styles.tag, { backgroundColor: colors.surfaceElevated, borderRadius: radius.sm }]}>
                      <Text style={{ color: colors.textMuted, fontFamily: fontFamily.sans, fontSize: 10 }}>Size: {item.size}</Text>
                    </View>
                  )}
                  {item.weight ? (
                    <View style={[styles.tag, { backgroundColor: colors.surfaceElevated, borderRadius: radius.sm }]}>
                      <Text style={{ color: colors.textMuted, fontFamily: fontFamily.sans, fontSize: 10 }}>{item.weight}g</Text>
                    </View>
                  ) : null}
                  {isB2bUser && (item.isB2b || item.isBoth) && (item.minQuantity || 1) > 1 && (
                    <View style={[styles.tag, { backgroundColor: colors.surfaceElevated, borderRadius: radius.sm }]}>
                      <Text style={{ color: colors.textMuted, fontFamily: fontFamily.sans, fontSize: 10 }}>{item.minQuantity} units/pkg</Text>
                    </View>
                  )}
                </View>

                {/* Stock warnings */}
                {isOutOfStock ? (
                  <Text style={{ color: colors.error, fontFamily: fontFamily.sans, fontSize: fontSize.xs, marginTop: 4 }}>
                    Out of stock — this item won't be included in your order
                  </Text>
                ) : exceedsStock ? (
                  <Text style={{ color: colors.error, fontFamily: fontFamily.sansMedium, fontSize: fontSize.xs, marginTop: 4 }}>
                    Only {maxQty} left — please reduce the quantity
                  </Text>
                ) : isLowStock ? (
                  <Text style={{ color: '#D97706', fontFamily: fontFamily.sans, fontSize: fontSize.xs, marginTop: 4 }}>
                    Only {maxQty} left
                  </Text>
                ) : null}

                {/* Price */}
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 6 }}>
                  <Text style={{ color: colors.primary, fontFamily: fontFamily.sansBold, fontSize: fontSize.base }}>
                    ₹{(effectivePrice * item.quantity).toLocaleString('en-IN')}
                  </Text>
                  {hasDiscount && (
                    <Text style={{ color: colors.textMuted, fontFamily: fontFamily.sans, fontSize: fontSize.xs, textDecorationLine: 'line-through' }}>
                      ₹{(originalPrice * item.quantity).toLocaleString('en-IN')}
                    </Text>
                  )}
                </View>

                {/* Qty stepper + delete icon */}
                <View style={styles.qtyRow}>
                  <View style={[styles.qtyControl, { borderColor: colors.border, backgroundColor: colors.surfaceElevated, borderRadius: radius.lg }]}>
                    <TouchableOpacity
                      onPress={() => item.quantity > 1 ? handleQtyChange(item, item.quantity - 1) : handleRemove(item)}
                      style={styles.qtyBtn}
                      hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                    >
                      <AppIcon name={item.quantity === 1 ? 'trash-can-outline' : 'minus'} size={13} color={item.quantity === 1 ? '#EF4444' : colors.textPrimary} />
                    </TouchableOpacity>
                    <Text style={{ color: colors.textPrimary, fontFamily: fontFamily.sansBold, fontSize: fontSize.sm, minWidth: 24, textAlign: 'center' }}>
                      {item.quantity}
                    </Text>
                    <TouchableOpacity
                      onPress={() => handleQtyChange(item, item.quantity + 1)}
                      disabled={item.quantity >= maxQty}
                      style={[styles.qtyBtn, { opacity: item.quantity >= maxQty ? 0.3 : 1 }]}
                      hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                    >
                      <AppIcon name="plus" size={13} color={colors.textPrimary} />
                    </TouchableOpacity>
                  </View>

                  <TouchableOpacity
                    onPress={() => handleRemove(item)}
                    style={[styles.deleteIconBtn, { backgroundColor: '#FEE2E2', borderRadius: radius.md }]}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                    activeOpacity={0.7}
                  >
                    <AppIcon name="trash-can-outline" size={16} color="#DC2626" />
                  </TouchableOpacity>
                </View>
                {maxQty > 0 && (
                  <Text style={{ color: colors.textMuted, fontFamily: fontFamily.sans, fontSize: 10, marginTop: 4 }}>
                    Max {maxQty} in cart
                  </Text>
                )}
              </View>
            </View>
          );
        }}
        ListFooterComponent={
          <View style={[styles.summary, { backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radius.xl }]}>
            <Text style={{ color: colors.textPrimary, fontFamily: fontFamily.sansBold, fontSize: fontSize.base, marginBottom: 4 }}>
              Order Summary
            </Text>
            <Text style={{ color: colors.textMuted, fontFamily: fontFamily.sans, fontSize: fontSize.xs, marginBottom: 12 }}>
              Review totals before checkout
            </Text>

            <>
              <SumRow label={`Subtotal (${optimisticTotalItems} items)`} value={`₹${subtotal.toLocaleString('en-IN')}`} colors={colors} fontFamily={fontFamily} fontSize={fontSize} />
              <SumRow label={`GST (${gstRate}%)`} value={`₹${gstAmount.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`} colors={colors} fontFamily={fontFamily} fontSize={fontSize} />
              <SumRow
                label={`Shipping${shippingPartner && hasAddress ? ` (${shippingPartner})` : ''}`}
                value={!hasAddress ? 'Calculated at checkout' : shipping === 0 ? 'Free' : `₹${shipping.toLocaleString('en-IN')}`}
                valueColor={shipping === 0 && hasAddress ? '#16A34A' : undefined}
                colors={colors} fontFamily={fontFamily} fontSize={fontSize}
              />
              <View style={[styles.divider, { backgroundColor: colors.border }]} />
              <SumRow label="Total" value={`₹${finalAmount.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`} bold colors={colors} fontFamily={fontFamily} fontSize={fontSize} />

              {loadingEst && (
                <Text style={{ color: colors.textMuted, fontFamily: fontFamily.sans, fontSize: fontSize.xs, marginTop: 8 }}>
                  Updating summary...
                </Text>
              )}

              {/* International shipping note (retail, outside India) */}
              {estimation?.isInternational && hasAddress && (
                <View style={[styles.infoBanner, { backgroundColor: '#EFF6FF', borderColor: '#BFDBFE', borderRadius: radius.lg, marginTop: 10, flexDirection: 'row', alignItems: 'center', gap: 6 }]}>
                  <AppIcon name="earth" size={16} color="#2563EB" />
                  <Text style={{ color: '#1E40AF', fontFamily: fontFamily.sansMedium, fontSize: fontSize.xs, flex: 1 }}>
                    International shipping up to 1 kg. {estimation?.internationalShippingNote || 'Final Shipping charges will be confirmed before shipping on basis of weight'}
                  </Text>
                </View>
              )}

              {/* B2B shipping note */}
              {estimation?.deliveryEstimate?.b2b_shipping && (
                <View style={[styles.infoBanner, { backgroundColor: '#EFF6FF', borderColor: '#BFDBFE', borderRadius: radius.lg, marginTop: 10 }]}>
                  <Text style={{ color: '#1E40AF', fontFamily: fontFamily.sansBold, fontSize: fontSize.xs }}>
                    B2B shipping applies
                  </Text>
                  <Text style={{ color: '#3B82F6', fontFamily: fontFamily.sans, fontSize: 10, marginTop: 2 }}>
                    First 1 kg is ₹{estimation.deliveryEstimate.base_charge}. Extra weight charged separately.
                  </Text>
                </View>
              )}

              {/* Free shipping threshold (B2C only) */}
              {!isB2bUser && subtotal > 0 && subtotal <= 1000 && (
                <View style={[styles.infoBanner, { backgroundColor: '#F0FDFA', borderColor: '#99F6E4', borderRadius: radius.lg, marginTop: 10 }]}>
                  <Text style={{ color: '#0F766E', fontFamily: fontFamily.sans, fontSize: fontSize.xs }}>
                    Add ₹{(1001 - subtotal).toLocaleString('en-IN')} more for free shipping!
                  </Text>
                </View>
              )}
              {!isB2bUser && shipping === 0 && subtotal > 1000 && hasAddress && (
                <View style={[styles.infoBanner, { backgroundColor: '#F0FDF4', borderColor: '#BBF7D0', borderRadius: radius.lg, marginTop: 10 }]}>
                  <Text style={{ color: '#16A34A', fontFamily: fontFamily.sans, fontSize: fontSize.xs }}>
                    ✓ Free shipping applied on orders above ₹1,000!
                  </Text>
                </View>
              )}

              {isB2bUser && subtotal > 0 && subtotal < B2B_MIN_ORDER && (
                <View style={[styles.b2bBanner, { backgroundColor: '#F0FDFA', borderColor: '#99F6E4', borderRadius: radius.lg, marginTop: 10 }]}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                    <View style={{ flex: 1 }}>
                      <Text style={{ color: '#134E4A', fontFamily: fontFamily.sansBold, fontSize: fontSize.xs }}>
                        You're almost there
                      </Text>
                      <Text style={{ color: '#0F766E', fontFamily: fontFamily.sans, fontSize: fontSize.xs, marginTop: 2 }}>
                        Spend ₹{(B2B_MIN_ORDER - subtotal).toLocaleString('en-IN')} more to reach the ₹3,000 B2B minimum.
                      </Text>
                    </View>
                    <View style={[styles.b2bPill, { borderColor: '#99F6E4' }]}>
                      <Text style={{ color: '#134E4A', fontFamily: fontFamily.sansBold, fontSize: 10 }}>B2B</Text>
                    </View>
                  </View>
                  <View style={[styles.progressTrack, { backgroundColor: '#CCFBF1', borderRadius: radius.full, marginTop: 8 }]}>
                    <View style={[styles.progressFill, { backgroundColor: '#0D9488', borderRadius: radius.full, width: `${Math.min((subtotal / B2B_MIN_ORDER) * 100, 100)}%` as any }]} />
                  </View>
                </View>
              )}
            </>

            {outOfStockItems.length > 0 && (
              <View style={[styles.infoBanner, { backgroundColor: '#FEF2F2', borderColor: '#FECACA', borderRadius: radius.lg, marginTop: 12, flexDirection: 'row', alignItems: 'center', gap: 8 }]}>
                <AppIcon name="alert-circle-outline" size={16} color="#DC2626" />
                <Text style={{ color: '#991B1B', fontFamily: fontFamily.sansMedium, fontSize: fontSize.xs, flex: 1 }}>
                  {outOfStockItems.length} {outOfStockItems.length === 1 ? 'item is' : 'items are'} out of stock and won't be included in your order.
                </Text>
                <TouchableOpacity
                  onPress={() => outOfStockItems.forEach(item => removeItem(item.productId ?? item.id))}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                  <Text style={{ color: '#DC2626', fontFamily: fontFamily.sansBold, fontSize: fontSize.xs }}>Remove</Text>
                </TouchableOpacity>
              </View>
            )}

            {(() => {
              const nothingToOrder = orderableItems.length === 0;
              const isCheckoutDisabled = nothingToOrder || (isB2bUser && subtotal < B2B_MIN_ORDER);
              if (isCheckoutDisabled) {
                return (
                  <TouchableOpacity
                    onPress={() => {
                      if (!isAuthenticated) {
                        navigation.getParent()?.navigate('Auth' as never);
                        return;
                      }
                      show(nothingToOrder
                        ? { type: 'warning', title: 'Out of Stock', message: 'All items in your bag are out of stock.' }
                        : {
                          type: 'warning',
                          title: 'Minimum Order Required',
                          message: `B2B orders require a minimum of ₹${B2B_MIN_ORDER.toLocaleString('en-IN')}.`,
                        });
                    }}
                    disabled={true}
                    style={[
                      styles.checkoutBtn,
                      {
                        backgroundColor: isDark ? bx('#2A2242') : bx('#EDE8F5'),
                        borderRadius: radius.xl,
                        marginTop: 16,
                        borderWidth: 1,
                        borderColor: isDark ? bx('rgba(168, 85, 247, 0.25)') : bx('rgba(124, 58, 237, 0.15)'),
                      },
                    ]}>
                    <Text
                      style={{
                        color: isDark ? '#94A3B8' : '#6B5E82',
                        fontFamily: fontFamily.sansBold,
                        fontSize: fontSize.base,
                      }}>
                      Proceed to Checkout
                    </Text>
                  </TouchableOpacity>
                );
              }

              return (
                <TouchableOpacity
                  onPress={() => {
                    if (!isAuthenticated) {
                      navigation.getParent()?.navigate('Auth' as never);
                      return;
                    }
                    navigation.navigate('Checkout');
                  }}
                  activeOpacity={0.85}
                  style={{ marginTop: 16 }}>
                  <AppGradient
                    style={[
                      styles.checkoutBtn,
                      {
                        borderRadius: radius.xl,
                        shadowColor: bx('#EC4899'),
                        shadowOffset: { width: 0, height: 4 },
                        shadowOpacity: 0.35,
                        shadowRadius: 8,
                        elevation: 4,
                      },
                    ]}>
                    <Text
                      style={{
                        color: '#FFFFFF',
                        fontFamily: fontFamily.sansBold,
                        fontSize: fontSize.base,
                      }}>
                      Proceed to Checkout
                    </Text>
                  </AppGradient>
                </TouchableOpacity>
              );
            })()}

            <TouchableOpacity
              onPress={() => navigation.navigate('HomeTabs', { screen: 'Shop' } as any)}
              style={[styles.continueBtn, { borderColor: colors.border, borderRadius: radius.xl, marginTop: 10 }]}>
              <Text style={{ color: colors.textPrimary, fontFamily: fontFamily.sansMedium, fontSize: fontSize.sm }}>
                Continue Shopping
              </Text>
            </TouchableOpacity>

            <View style={[styles.secureRow, { marginTop: 14 }]}>
              {['Secure Checkout', 'SSL Encrypted', 'PCI Compliant'].map(t => (
                <View key={t} style={[styles.securePill, { backgroundColor: colors.surfaceElevated, borderRadius: radius.full }]}>
                  <Text style={{ color: colors.textMuted, fontFamily: fontFamily.sans, fontSize: 10 }}>{t}</Text>
                </View>
              ))}
            </View>
          </View>
        }
      />

      {showGuestModal && (
        <GuestCheckoutModal
          onClose={() => setShowGuestModal(false)}
          onSuccess={() => {
            setShowGuestModal(false);
            navigation.navigate('Checkout');
          }}
          colors={colors}
          fontFamily={fontFamily}
          fontSize={fontSize}
          radius={radius}
        />
      )}
    </Screen>
  );
}

function SumRow({ label, value, bold, valueColor, colors, fontFamily, fontSize }: any) {
  return (
    <View style={styles.sumRow}>
      <Text style={{ color: colors.textMuted, fontFamily: fontFamily.sans, fontSize: fontSize.sm }}>{label}</Text>
      <Text style={{ color: valueColor || colors.textPrimary, fontFamily: bold ? fontFamily.sansBold : fontFamily.sansMedium, fontSize: bold ? fontSize.base : fontSize.sm }}>
        {value}
      </Text>
    </View>
  );
}

function GuestCheckoutModal({ onClose, onSuccess, colors, fontFamily, fontSize, radius }: any) {
  const [phone, setPhone] = useState('');
  const [loading, setLoading] = useState(false);
  const { show } = useAppModal();

  const handleContinue = () => {
    if (phone.length !== 10) {
      show({ type: 'warning', title: 'Invalid Number', message: 'Please enter a valid 10-digit mobile number' });
      return;
    }
    show({
      type: 'info',
      title: 'Login Required',
      message: 'Please login or register to continue with checkout.',
      actions: [
        { label: 'Cancel', onPress: onClose, variant: 'outline' },
        { label: 'Login', onPress: onSuccess, variant: 'primary' },
      ],
    });
  };

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.modalOverlay}>
        <View style={[styles.modalContent, { backgroundColor: colors.surface, borderRadius: radius.xl }]}>
          <View style={[styles.modalHeader, { borderBottomColor: colors.border }]}>
            <View style={{ flex: 1 }}>
              <Text style={{ color: colors.textPrimary, fontFamily: fontFamily.sansBold, fontSize: fontSize.lg }}>
                Verify to checkout
              </Text>
              <Text style={{ color: colors.textMuted, fontFamily: fontFamily.sans, fontSize: fontSize.xs, marginTop: 2 }}>
                Enter your mobile number
              </Text>
            </View>
            <TouchableOpacity onPress={onClose} style={[styles.closeBtn, { backgroundColor: colors.surfaceElevated }]}>
              <Text style={{ color: colors.textMuted, fontSize: 18 }}>×</Text>
            </TouchableOpacity>
          </View>

          <View style={{ padding: 20 }}>
            <View style={{ flexDirection: 'row', marginBottom: 16 }}>
              <View style={[styles.countryCode, { backgroundColor: colors.surfaceElevated, borderColor: colors.border, borderRadius: radius.lg }]}>
                <Text style={{ color: colors.textPrimary, fontFamily: fontFamily.sansMedium, fontSize: fontSize.sm }}>+91</Text>
              </View>
              <TextInput
                value={phone}
                onChangeText={setPhone}
                placeholder="10-digit mobile number"
                placeholderTextColor={colors.placeholder}
                keyboardType="phone-pad"
                maxLength={10}
                style={[styles.phoneInput, {
                  backgroundColor: colors.background,
                  borderColor: colors.border,
                  color: colors.textPrimary,
                  fontFamily: fontFamily.sans,
                  fontSize: fontSize.sm,
                  borderRadius: radius.lg,
                  flex: 1,
                }]}
              />
            </View>

            <TouchableOpacity
              onPress={handleContinue}
              disabled={loading || phone.length < 10}
              style={[styles.continueBtn2, {
                backgroundColor: phone.length >= 10 ? colors.primary : colors.border,
                borderRadius: radius.xl,
                opacity: loading ? 0.7 : 1,
              }]}>
              {loading ? (
                <ActivityIndicator color="#fff" />
              ) : (
                <Text style={{ color: '#fff', fontFamily: fontFamily.sansBold, fontSize: fontSize.base }}>
                  Continue
                </Text>
              )}
            </TouchableOpacity>

            <Text style={{ color: colors.textMuted, fontFamily: fontFamily.sans, fontSize: fontSize.xs, textAlign: 'center', marginTop: 12 }}>
              Your cart items are safe and will be preserved
            </Text>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  emptyWrap: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 32 },
  emptyIcon: { width: 80, height: 80, alignItems: 'center', justifyContent: 'center' },
  emptyBag: { width: 32, height: 24, borderWidth: 2, borderRadius: 4, marginTop: 10 },
  emptyHandle: { position: 'absolute', top: 14, width: 16, height: 12, borderTopLeftRadius: 8, borderTopRightRadius: 8, borderWidth: 2, borderBottomWidth: 0 },
  shopBtn: { paddingHorizontal: 28, paddingVertical: 14 },
  selectionBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 4,
    paddingVertical: 8,
    marginBottom: 6,
  },
  selectAllBtn: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  checkbox: {
    width: 18,
    height: 18,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bulkRemoveBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    paddingVertical: 4,
    backgroundColor: '#FEE2E2',
    borderRadius: 6,
  },
  cartItem: { flexDirection: 'row', borderWidth: 1, padding: 14, marginBottom: 12, gap: 12 },
  itemImg: { width: 86, height: 86 },
  outOfStockOverlay: { position: 'absolute', top: 0, left: 0, width: 86, height: 86, backgroundColor: 'rgba(0,0,0,0.4)', alignItems: 'center', justifyContent: 'center' },
  outOfStockText: { color: '#fff', fontSize: 9, fontWeight: '700', textAlign: 'center', textTransform: 'uppercase' },
  discountBadge: { position: 'absolute', top: -4, right: -4, paddingHorizontal: 5, paddingVertical: 2, borderRadius: 10 },
  discountBadgeText: { color: '#fff', fontSize: 9, fontWeight: '700' },
  tag: { paddingHorizontal: 8, paddingVertical: 3 },
  qtyRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 8 },
  qtyControl: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, paddingHorizontal: 4, paddingVertical: 2 },
  qtyBtn: { paddingHorizontal: 8, paddingVertical: 4 },
  deleteIconBtn: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },
  summary: { borderWidth: 1, padding: 16, marginTop: 4 },
  sumRow: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 10 },
  divider: { height: 1, marginVertical: 10 },
  infoBanner: { borderWidth: 1, paddingHorizontal: 10, paddingVertical: 8 },
  b2bBanner: { borderWidth: 1, paddingHorizontal: 12, paddingVertical: 10 },
  b2bPill: { borderWidth: 1, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 20 },
  progressTrack: { height: 8, overflow: 'hidden' },
  progressFill: { height: 8 },
  checkoutBtn: { paddingVertical: 15, alignItems: 'center' },
  continueBtn: { paddingVertical: 13, alignItems: 'center', borderWidth: 1 },
  secureRow: { flexDirection: 'row', justifyContent: 'center', gap: 6, flexWrap: 'wrap' },
  securePill: { paddingHorizontal: 8, paddingVertical: 4 },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  modalContent: { maxHeight: '80%', overflow: 'hidden' },
  modalHeader: { flexDirection: 'row', alignItems: 'flex-start', padding: 20, borderBottomWidth: 1, gap: 12 },
  closeBtn: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  countryCode: { paddingHorizontal: 16, height: 48, alignItems: 'center', justifyContent: 'center', borderWidth: 1, marginRight: 8 },
  phoneInput: { height: 48, paddingHorizontal: 14, borderWidth: 1 },
  continueBtn2: { paddingVertical: 14, alignItems: 'center' },
});
