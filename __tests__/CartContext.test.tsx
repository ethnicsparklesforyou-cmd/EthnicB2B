/**
 * Cart ↔ server consistency tests.
 * The fake server behaves like the real backend: `cart/add` ADDS to an existing row (and forces MOQ on
 * first insert), `update-quantity` SETS the quantity, both refuse quantities above stock.
 */
import React from 'react';
import ReactTestRenderer, { act } from 'react-test-renderer';
import { InteractionManager } from 'react-native';

// ─── Fake auth ────────────────────────────────────────────────────────────────
const auth: { user: any; isAuthenticated: boolean } = { user: null, isAuthenticated: false };
jest.mock('../src/context/AuthContext', () => ({ useAuth: () => auth }));

jest.mock('@react-native-async-storage/async-storage', () => {
  let store: Record<string, string> = {};
  const api = {
    getItem: jest.fn(async (k: string) => (k in store ? store[k] : null)),
    setItem: jest.fn(async (k: string, v: string) => {
      store[k] = v;
    }),
    removeItem: jest.fn(async (k: string) => {
      delete store[k];
    }),
    clear: jest.fn(async () => {
      store = {};
    }),
  };
  return { __esModule: true, default: api, ...api };
});
jest.mock('../src/services/products', () => ({ fetchProductById: jest.fn(async () => null) }));

// ─── Fake server ──────────────────────────────────────────────────────────────
type Row = { id: number; productId: number; quantity: number };
const server = {
  rows: [] as Row[],
  nextId: 100,
  stock: {} as Record<number, number>,
  moq: {} as Record<number, number>,
  reset() {
    this.rows = [];
    this.nextId = 100;
    this.stock = {};
    this.moq = {};
  },
  qty(productId: number) {
    return this.rows.find(r => r.productId === productId)?.quantity ?? 0;
  },
};
const fail = (msg: string) => ({ success: false, status: 400, statusMessage: msg, data: null });

jest.mock('../src/services/cart', () => {
  const actual = jest.requireActual('../src/services/cart');
  return {
    ...actual,
    addToServerCart: jest.fn(async ({ productId, quantity }: any) => {
      const existing = server.rows.find(r => r.productId === productId);
      const stock = server.stock[productId] ?? 999;
      if (existing) {
        if (existing.quantity + quantity > stock) return fail(`Only ${stock} items available in stock`);
        existing.quantity += quantity; // real backend ADDS
        return { success: true, status: 200, data: { itemId: existing.id } };
      }
      const q = Math.max(quantity, server.moq[productId] ?? 1); // real backend forces MOQ on insert
      if (q > stock) return fail(`Only ${stock} items available in stock`);
      const row = { id: server.nextId++, productId, quantity: q };
      server.rows.push(row);
      return { success: true, status: 200, data: { itemId: row.id } };
    }),
    updateServerCartQuantity: jest.fn(async ({ cartItemId, quantity }: any) => {
      const row = server.rows.find(r => r.id === cartItemId);
      if (!row) return fail('Cart item not found');
      const stock = server.stock[row.productId] ?? 999;
      if (quantity > stock) return fail(`Only ${stock} items available in stock`);
      row.quantity = quantity; // real backend SETS
      return { success: true, status: 200, data: { quantity } };
    }),
    removeFromServerCart: jest.fn(async (id: number) => {
      server.rows = server.rows.filter(r => r.id !== id);
      return { success: true, status: 200 };
    }),
    fetchServerCart: jest.fn(async () => ({
      success: true,
      status: 200,
      data: {
        cart: { id: 1 },
        items: server.rows.map(r => ({ id: r.id, productId: r.productId, quantity: r.quantity, price: 100, name: `P${r.productId}`, imageUrl: 'img' })),
      },
    })),
    fetchCartEstimation: jest.fn(async (_userId: number, pincode?: string) => ({
      success: true,
      status: 200,
      data: { pincode, totalQty: server.rows.reduce((n, r) => n + r.quantity, 0) },
    })),
    clearServerCart: jest.fn(async () => {
      server.rows = [];
      return { success: true, status: 200 };
    }),
  };
});

import { CartProvider, useCart } from '../src/context/CartContext';

let ctx: ReturnType<typeof useCart>;
function Probe() {
  ctx = useCart();
  return null;
}

const tree = () => (
  <CartProvider>
    <Probe />
  </CartProvider>
);

const flush = async () => {
  for (let i = 0; i < 4; i++) {
    await act(async () => {
      await ctx.syncWithServer();
    });
  }
};
const localQty = (productId: number) => ctx.items.find(i => String(i.productId) === String(productId))?.quantity ?? 0;
const login = (id = 7) => {
  auth.user = { id, name: 'Test', phone: '9999999999', userRole: 1 };
  auth.isAuthenticated = true;
};
const logout = () => {
  auth.user = null;
  auth.isAuthenticated = false;
};
const product = (id: number, quantity = 1) => ({ productId: id, name: `P${id}`, price: 100, quantity });

let renderer: ReactTestRenderer.ReactTestRenderer;

beforeEach(async () => {
  server.reset();
  logout();
  jest.spyOn(InteractionManager, 'runAfterInteractions').mockImplementation((cb: any) => {
    cb?.();
    return { then: (f: any) => f?.(), done: () => {}, cancel: () => {} } as any;
  });
  const AsyncStorage = require('@react-native-async-storage/async-storage').default;
  await AsyncStorage.clear();
});

afterEach(() => {
  act(() => renderer?.unmount());
});

test('#7 logout clears the bag, logging back in does not double quantities', async () => {
  server.rows = [{ id: 1, productId: 11, quantity: 2 }];
  login();
  await act(async () => {
    renderer = ReactTestRenderer.create(tree());
  });
  await flush();
  expect(localQty(11)).toBe(2);

  logout();
  await act(async () => renderer.update(tree()));
  expect(ctx.items).toHaveLength(0); // previous account's bag is gone from the phone

  login();
  await act(async () => renderer.update(tree()));
  await flush();
  expect(localQty(11)).toBe(2);
  expect(server.qty(11)).toBe(2); // not 4
});

test('#7 a different person logging in does not receive the previous bag', async () => {
  server.rows = [{ id: 1, productId: 11, quantity: 3 }];
  login(7);
  await act(async () => {
    renderer = ReactTestRenderer.create(tree());
  });
  await flush();
  logout();
  await act(async () => renderer.update(tree()));
  server.rows = []; // second person's server cart is empty
  login(8);
  await act(async () => renderer.update(tree()));
  await flush();
  expect(ctx.items).toHaveLength(0);
});

test('#8 add then quick "+" sets the server to exactly what the bag shows', async () => {
  login();
  await act(async () => {
    renderer = ReactTestRenderer.create(tree());
  });
  await flush();
  act(() => ctx.addItem(product(21, 1)));
  act(() => ctx.updateQty(21, 2)); // before the add response arrives
  await flush();
  expect(localQty(21)).toBe(2);
  expect(server.qty(21)).toBe(2); // old code: 3
});

test('#8 many rapid taps end with the last quantity on the server', async () => {
  login();
  await act(async () => {
    renderer = ReactTestRenderer.create(tree());
  });
  await flush();
  act(() => ctx.addItem(product(31, 1)));
  for (const q of [2, 3, 4, 5, 4]) act(() => ctx.updateQty(31, q));
  await flush();
  expect(server.qty(31)).toBe(4);
  expect(localQty(31)).toBe(4);
});

test('#8 server refuses (stock) → bag shows the server quantity and a message', async () => {
  server.stock[41] = 3;
  server.rows = [{ id: 5, productId: 41, quantity: 2 }];
  login();
  await act(async () => {
    renderer = ReactTestRenderer.create(tree());
  });
  await flush();
  act(() => ctx.updateQty(41, 5));
  await flush();
  expect(server.qty(41)).toBe(2);
  expect(localQty(41)).toBe(2); // not the 5 the server never accepted
  expect(ctx.syncNotice).toMatch(/Only 3/);
});

test('#8/#9 server forces MOQ → syncWithServer reports it and shows the real quantity before payment', async () => {
  server.moq[51] = 12;
  login();
  await act(async () => {
    renderer = ReactTestRenderer.create(tree());
  });
  await flush();
  act(() => ctx.addItem(product(51, 1)));
  let result: any;
  await act(async () => {
    result = await ctx.syncWithServer();
  });
  expect(server.qty(51)).toBe(12);
  expect(result.inSync).toBe(false);
  expect(localQty(51)).toBe(12);
  await act(async () => {
    result = await ctx.syncWithServer();
  });
  expect(result.inSync).toBe(true);
});

test('remove + clear still work', async () => {
  server.rows = [{ id: 1, productId: 61, quantity: 1 }, { id: 2, productId: 62, quantity: 1 }];
  login();
  await act(async () => {
    renderer = ReactTestRenderer.create(tree());
  });
  await flush();
  act(() => ctx.removeItem(61));
  await flush();
  expect(server.qty(61)).toBe(0);
  expect(ctx.items.map(i => Number(i.productId))).toEqual([62]);
  await act(async () => {
    await ctx.clearCart();
  });
  await flush();
  expect(server.rows).toHaveLength(0);
  expect(ctx.items).toHaveLength(0);
});

test('guest bag stays local (no server calls)', async () => {
  const cart = require('../src/services/cart');
  await act(async () => {
    renderer = ReactTestRenderer.create(tree());
  });
  act(() => ctx.addItem(product(71, 2)));
  await flush();
  expect(localQty(71)).toBe(2);
  expect(cart.addToServerCart).not.toHaveBeenCalledWith(expect.objectContaining({ productId: 71 }));
});

test('estimation: one request for the same bag + pincode, a fresh one after a change (after it reaches the server)', async () => {
  const cart = require('../src/services/cart');
  cart.fetchCartEstimation.mockClear();
  server.rows = [{ id: 1, productId: 81, quantity: 1 }];
  login();
  await act(async () => {
    renderer = ReactTestRenderer.create(tree());
  });
  await flush();
  let a: any, b: any, c: any;
  await act(async () => {
    [a, b] = await Promise.all([ctx.getEstimation('380001'), ctx.getEstimation('380001')]);
  });
  expect(cart.fetchCartEstimation).toHaveBeenCalledTimes(1); // duplicate callers share one Shiprocket call
  expect(a.data.totalQty).toBe(1);
  expect(b).toBe(a);

  act(() => ctx.updateQty(81, 3));
  await act(async () => {
    c = await ctx.getEstimation('380001');
  });
  expect(cart.fetchCartEstimation).toHaveBeenCalledTimes(2);
  expect(c.data.totalQty).toBe(3); // computed after the new quantity reached the server
});
