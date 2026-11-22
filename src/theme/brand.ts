/**
 * Brand theme for the app, managed from the website admin (Admin → Theme & Colors → Mobile App).
 *
 * The admin saves 4 role colours. Every brand colour used anywhere in the app is re-derived from
 * the role it belongs to (same hue offset, same lightness position), so a light tint stays a
 * light tint and a dark surface stays dark. The default theme returns every colour unchanged.
 *
 * The theme is loaded in index.js BEFORE the app's modules are evaluated, so module-level
 * StyleSheets and constants pick up the themed colours too.
 *
 * This file has no app imports on purpose (it must load before the rest of the app).
 */
/* eslint-disable no-bitwise */ // PNG / CRC encoding below needs bit operations
import AsyncStorage from '@react-native-async-storage/async-storage';

// ─── App config ───────────────────────────────────────────────────────────────
export const BRAND_STORE_KEY = 'ethnic_sparkles_app';
const API_URL = 'https://api.ethnicsparkles.com/api/';

export type BrandRoleKey = 'primary' | 'primaryDark' | 'secondary' | 'accent';
export type BrandRoles = Record<BrandRoleKey, string>;

/** Colours the app's code/artwork was designed with (every brand colour is re-derived from these). */
const SOURCE_ROLES: BrandRoles = {
  primary: '#7C3AED',
  primaryDark: '#581C87',
  secondary: '#C026D3',
  accent: '#EC4899',
};

/** Theme used when nothing is published in admin (the original app look). */
export const DEFAULT_ROLES: BrandRoles = {
  primary: '#7C3AED',
  primaryDark: '#581C87',
  secondary: '#C026D3',
  accent: '#EC4899',
};

/** Stops of the signature gradient (AppGradient / gradient buttons), left → right. */
const GRADIENT_STOPS = ['#7C3AED', '#C026D3', '#EC4899'];

// ─── Colour maths ─────────────────────────────────────────────────────────────
const ROLE_KEYS: BrandRoleKey[] = ['primary', 'primaryDark', 'secondary', 'accent'];
const CACHE_KEY = '@brand_theme_roles_v1';
const HUE_TOLERANCE = 25; // degrees — colours further from every role hue are not brand colours
const MIN_SATURATION = 20; // % — greys / near-greys are never themed

const isHex6 = (v: unknown): v is string => typeof v === 'string' && /^#[0-9A-Fa-f]{6}$/.test(v);

type RGB = [number, number, number];

const hexToRgb = (hex: string): RGB => {
  const h = hex.replace('#', '');
  return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16)) as RGB;
};

const rgbToHex = ([r, g, b]: RGB) =>
  '#' + [r, g, b].map(v => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('').toUpperCase();

const rgbToHsl = ([r0, g0, b0]: RGB): [number, number, number] => {
  const r = r0 / 255;
  const g = g0 / 255;
  const b = b0 / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l * 100];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return [h * 60, s * 100, l * 100];
};

const hslToRgb = (h: number, s: number, l: number): RGB => {
  const sat = Math.min(Math.max(s, 0), 100) / 100;
  const lig = Math.min(Math.max(l, 0), 100) / 100;
  const hue = ((h % 360) + 360) % 360;
  const k = (n: number) => (n + hue / 30) % 12;
  const a = sat * Math.min(lig, 1 - lig);
  const f = (n: number) => lig - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return [f(0) * 255, f(8) * 255, f(4) * 255];
};

/** Same derivation as the website theme engine. */
const deriveRgb = (token: RGB, baseOld: string, baseNew: string): RGB => {
  const [th, ts, tl] = rgbToHsl(token);
  const [oh, os, ol] = rgbToHsl(hexToRgb(baseOld));
  const [nh, ns, nl] = rgbToHsl(hexToRgb(baseNew));
  const h = nh + (th - oh);
  const s = os > 0.5 ? ts * (ns / os) : ns;
  let l: number;
  if (tl >= ol) l = ol >= 99.5 ? nl : nl + (100 - nl) * ((tl - ol) / (100 - ol));
  else l = ol <= 0.5 ? nl : nl * (tl / ol);
  return hslToRgb(h, s, l);
};

const ROLE_HSL = ROLE_KEYS.map(k => ({ k, hsl: rgbToHsl(hexToRgb(SOURCE_ROLES[k])) }));
const hueDist = (a: number, b: number) => {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
};

/** Which role an original colour belongs to (null = not a brand colour). */
const roleOf = (rgb: RGB): BrandRoleKey | null => {
  const [h, s, l] = rgbToHsl(rgb);
  if (s < MIN_SATURATION) return null;
  let best: { k: BrandRoleKey; d: number; dl: number } | null = null;
  for (const r of ROLE_HSL) {
    const d = hueDist(h, r.hsl[0]);
    const dl = Math.abs(l - r.hsl[2]);
    if (!best || d < best.d - 1 || (Math.abs(d - best.d) <= 1 && dl < best.dl)) best = { k: r.k, d, dl };
  }
  return best && best.d <= HUE_TOLERANCE ? best.k : null;
};

// ─── Current theme ────────────────────────────────────────────────────────────
let current: BrandRoles = { ...SOURCE_ROLES };
let changed = new Set<BrandRoleKey>();
const memo = new Map<string, string>();

const normalizeRoles = (input?: Partial<Record<BrandRoleKey, unknown>> | null): BrandRoles => {
  const out = { ...DEFAULT_ROLES };
  if (input) for (const k of ROLE_KEYS) if (isHex6(input[k])) out[k] = (input[k] as string).toUpperCase();
  return out;
};

export const setBrandRoles = (roles?: Partial<BrandRoles> | null) => {
  current = normalizeRoles(roles);
  changed = new Set(ROLE_KEYS.filter(k => current[k] !== SOURCE_ROLES[k]));
  memo.clear();
  gradientUri = null;
};

export const getBrandRoles = (): BrandRoles => ({ ...current });
export const isDefaultBrand = () => changed.size === 0;

/**
 * Brand colour → its themed version. Accepts '#RGB', '#RRGGBB', '#RRGGBBAA', 'rgb(..)' and 'rgba(..)'
 * and returns the same format. Non-brand colours (greys, greens, reds, blues…) are returned unchanged.
 */
export const bx = (color: string): string => {
  if (!changed.size || typeof color !== 'string') return color;
  const hit = memo.get(color);
  if (hit !== undefined) return hit;

  let out = color;
  const hex = color.match(/^#([0-9A-Fa-f]{3}|[0-9A-Fa-f]{6}|[0-9A-Fa-f]{8})$/);
  const rgba = color.match(/^rgba?\(\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)\s*(?:,\s*([\d.]+)\s*)?\)$/);
  let rgb: RGB | null = null;
  if (hex) {
    let h = hex[1];
    if (h.length === 3) h = h.split('').map(c => c + c).join('');
    rgb = hexToRgb('#' + h.slice(0, 6));
  } else if (rgba) {
    rgb = [Number(rgba[1]), Number(rgba[2]), Number(rgba[3])];
  }
  if (rgb) {
    const role = roleOf(rgb);
    if (role && changed.has(role)) {
      const d = deriveRgb(rgb, SOURCE_ROLES[role], current[role]);
      if (hex) {
        const alpha = hex[1].length === 8 ? hex[1].slice(6) : '';
        out = rgbToHex(d) + alpha;
      } else if (rgba) {
        const [r, g, b] = d.map(Math.round);
        out = rgba[4] !== undefined ? `rgba(${r}, ${g}, ${b}, ${rgba[4]})` : `rgb(${r}, ${g}, ${b})`;
      }
    }
  }
  memo.set(color, out);
  return out;
};

/** Theme every colour value of a palette object (status colours can be skipped). */
export const brandPalette = <T extends Record<string, string>>(palette: T, skipKeys: string[] = []): T => {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(palette)) out[k] = skipKeys.includes(k) ? v : bx(v);
  return out as T;
};

// ─── Gradient image (RN has no CSS gradients, so a tiny PNG is generated) ──────
let gradientUri: string | null = null;

const CRC_TABLE = (() => {
  const t: number[] = [];
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

const crc32 = (bytes: number[]) => {
  let c = 0xffffffff;
  for (const b of bytes) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};

const u32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];

const chunk = (type: string, data: number[]) => {
  const td = [...type].map(c => c.charCodeAt(0)).concat(data);
  return [...u32(data.length), ...td, ...u32(crc32(td))];
};

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const base64 = (bytes: number[]) => {
  let s = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const [a, b = 0, c = 0] = [bytes[i], bytes[i + 1], bytes[i + 2]];
    const n = (a << 16) | (b << 8) | c;
    s += B64[(n >> 18) & 63] + B64[(n >> 12) & 63];
    s += i + 1 < bytes.length ? B64[(n >> 6) & 63] : '=';
    s += i + 2 < bytes.length ? B64[n & 63] : '=';
  }
  return s;
};

/** Horizontal gradient as an uncompressed PNG data URI. */
const gradientPng = (stops: string[], width = 256, height = 4) => {
  const cols = stops.map(hexToRgb);
  const row: number[] = [0]; // filter: none
  for (let x = 0; x < width; x++) {
    const t = (x / (width - 1)) * (cols.length - 1);
    const i = Math.min(Math.floor(t), cols.length - 2);
    const f = t - i;
    for (let c = 0; c < 3; c++) row.push(Math.round(cols[i][c] + (cols[i + 1][c] - cols[i][c]) * f));
  }
  const raw: number[] = [];
  for (let y = 0; y < height; y++) raw.push(...row);
  // zlib stream with stored (uncompressed) deflate blocks
  const z: number[] = [0x78, 0x01];
  for (let p = 0; p < raw.length; p += 65535) {
    const block = raw.slice(p, p + 65535);
    const last = p + 65535 >= raw.length ? 1 : 0;
    z.push(last, block.length & 255, block.length >> 8, ~block.length & 255, (~block.length >> 8) & 255, ...block);
  }
  let a = 1;
  let b = 0;
  for (const v of raw) {
    a = (a + v) % 65521;
    b = (b + a) % 65521;
  }
  z.push(...u32(((b << 16) | a) >>> 0));
  const png = [
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    ...chunk('IHDR', [...u32(width), ...u32(height), 8, 2, 0, 0, 0]),
    ...chunk('IDAT', z),
    ...chunk('IEND', []),
  ];
  return 'data:image/png;base64,' + base64(png);
};

/** Themed gradient image, or `fallback` (the original artwork) when the default theme is active. */
export const getBrandGradientUri = (fallback: string) => {
  if (!changed.size) return fallback;
  if (!gradientUri) gradientUri = gradientPng(GRADIENT_STOPS.map(bx));
  return gradientUri;
};

// ─── Loading ──────────────────────────────────────────────────────────────────
const fetchRoles = async (timeoutMs: number): Promise<BrandRoles | null> => {
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = setTimeout(() => ctrl?.abort(), timeoutMs);
  try {
    const res = await fetch(`${API_URL}theme/${BRAND_STORE_KEY}?t=${Date.now()}`, {
      headers: { 'Content-Type': 'application/json' },
      signal: ctrl?.signal,
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = await res.json();
    const roles = json?.data?.roles;
    return roles && typeof roles === 'object' ? normalizeRoles(roles) : null; // null = original colours
  } finally {
    clearTimeout(timer);
  }
};

/**
 * Called once at startup (index.js), before the app modules load.
 * Uses the latest theme from the server when it answers quickly; otherwise the last cached one
 * (the fresh one is still cached for the next launch). Never throws.
 */
export const loadBrandTheme = async (waitMs = 1500) => {
  let cached: BrandRoles | null = null;
  try {
    const s = await AsyncStorage.getItem(CACHE_KEY);
    if (s) cached = JSON.parse(s);
  } catch {}

  const fresh = fetchRoles(8000).then(
    roles => {
      AsyncStorage.setItem(CACHE_KEY, JSON.stringify(roles)).catch(() => {});
      return { ok: true as const, roles };
    },
    () => ({ ok: false as const, roles: null }),
  );
  const timeout = new Promise<{ ok: false; roles: null }>(r => setTimeout(() => r({ ok: false, roles: null }), waitMs));
  const result = await Promise.race([fresh, timeout]);

  try {
    setBrandRoles(result.ok ? result.roles : cached);
  } catch {
    setBrandRoles(null);
  }
};
