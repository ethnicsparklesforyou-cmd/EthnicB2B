import { brandPalette } from './brand';

// Brand colours follow the theme managed in Admin → Theme & Colors (status colours stay fixed).
export const palette = brandPalette({
  // Brand core — Royal Amethyst Purple (Light to Dark Gradient Depth), Vibrant Rose Pink & 18K Gold
  primary: '#7C3AED',        // Vibrant Royal Amethyst Purple
  primaryLight: '#C084FC',   // Radiant Soft Orchid (Light Purple/Pink Undertone)
  primaryDark: '#581C87',    // Deep Imperial Velvet Purple (Rich Dark Tone)
  rose: '#EC4899',           // Hot Rose Pink Accent
  roseDark: '#BE185D',       // Crimson Rose
  gold: '#F59E0B',           // 18K Champagne Gold

  // Light mode surfaces — crisp modern luxury (DO NOT CHANGE - USER APPROVED)
  lightBg: '#FBF9FE',
  lightSurface: '#FFFFFF',
  lightSurfaceElevated: '#F5F0FB',
  lightBorder: '#E9E3F3',
  lightBorderSoft: '#F3EEFA',

  // Light mode text
  lightTextPrimary: '#1E1430',
  lightTextSecondary: '#544766',
  lightTextMuted: '#9688AA',

  // Dark mode surfaces — ultra-premium midnight obsidian with royal amethyst glow
  darkBg: '#08070D',
  darkSurface: '#120E1F',
  darkSurfaceElevated: '#1B162C',
  darkBorder: '#2A2242',
  darkBorderSoft: '#1E1730',

  // Dark mode text — high-contrast crisp platinum & silver
  darkTextPrimary: '#FFFFFF',
  darkTextSecondary: '#E2E8F0',
  darkTextMuted: '#94A3B8',

  white: '#FFFFFF',
  black: '#08070D',

  // Status — jewel-toned vibrant accents
  success: '#10B981',
  error: '#EF4444',
  warning: '#F59E0B',
  info: '#3B82F6',

  overlay: 'rgba(8, 7, 13, 0.75)',
} as const, ['success', 'error', 'warning', 'info']);
