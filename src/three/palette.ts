/**
 * Default colours and finishes. The theme passes the merchant's own values (section blocks),
 * these are the fallbacks and what the studio renders the product photos with.
 */
export type KeycapColors = { alpha: string; mod: string; accent: string; legendAlpha: string; legendMod: string; legendAccent: string };
export type Finish = { color: string; metalness: number; roughness: number };
export type SwitchKind = 'linear' | 'tactile' | 'clicky';

export const FINISHES: Record<string, Finish> = {
  'warm-grey': { color: '#a7a397', metalness: 0.55, roughness: 0.5 },
  bone: { color: '#ddd7c8', metalness: 0.45, roughness: 0.55 },
  graphite: { color: '#4a4a47', metalness: 0.6, roughness: 0.45 },
};

export const KEYCAPS: Record<string, KeycapColors> = {
  workstation: { alpha: '#ebe7dc', mod: '#b8b3a6', accent: '#e8590c', legendAlpha: '#3a3833', legendMod: '#33312c', legendAccent: '#fff3e8' },
  graphite: { alpha: '#3c3c3a', mod: '#2b2b2a', accent: '#e8590c', legendAlpha: '#e8e2d4', legendMod: '#d9d3c4', legendAccent: '#fff3e8' },
  signal: { alpha: '#e8e3d6', mod: '#e8590c', accent: '#2b2a27', legendAlpha: '#2b2a27', legendMod: '#fff3e8', legendAccent: '#f2eee5' },
  sandstone: { alpha: '#d8c9ad', mod: '#b38a66', accent: '#8a9e86', legendAlpha: '#4a3b2d', legendMod: '#fbf4ea', legendAccent: '#f6f3ea' },
};

export const STEMS: Record<SwitchKind, string> = { linear: '#e6dcc0', tactile: '#6e7f8d', clicky: '#e8590c' };

/** Plate material per board (product metafield keeb.plate). */
export const PLATES: Record<string, Finish> = {
  polycarbonate: { color: '#e9e6df', metalness: 0, roughness: 0.35 },
  fr4: { color: '#2c2f2b', metalness: 0.1, roughness: 0.6 },
  brass: { color: '#9a7d4c', metalness: 1, roughness: 0.42 },
};

export const PCB_COLOR = '#2f3933';
export const GASKET_COLOR = '#3a3936';
export const HOUSING_COLOR = '#d7d3c9';
export const SIGNAL = '#e8590c';

export const slug = (value: string) => value.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
export const switchKind = (value: string | undefined | null): SwitchKind => {
  const v = slug(String(value ?? ''));
  return v.startsWith('tactile') ? 'tactile' : v.startsWith('clicky') ? 'clicky' : 'linear';
};
