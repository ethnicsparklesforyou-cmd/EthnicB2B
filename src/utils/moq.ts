/**
 * Minimum order quantity (MOQ) — same rule as the website and the server:
 * a B2B account buying a B2B product (isB2b / isBoth) must order at least `minQuantity` units.
 * Everyone else: 1.
 */
const truthy = (v: unknown) => v === true || v === 1 || v === '1';

export const isB2bAccount = (user: any) =>
  !!user && (Number(user.userRole) === 2 || user.roleName === 'B2b Customer');

export const getMinOrderQty = (product: any, user: any) => {
  if (!product || !isB2bAccount(user)) return 1;
  if (!truthy(product.isB2b) && !truthy(product.isBoth)) return 1;
  return Math.max(1, Math.floor(Number(product.minQuantity) || 1));
};
