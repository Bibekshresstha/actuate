/**
 * Keyboard layouts in key units (1u = 19.05 mm, the spacing every keyboard shares).
 * Each key carries the KeyboardEvent.code it answers to, so type-to-test can press it.
 */
export const UNIT = 19.05;

export type KeyRole = 'alpha' | 'mod' | 'accent';
export type Key = {
  code: string;
  label: string;
  /** Left edge and top edge in units, width in units. */
  x: number;
  y: number;
  w: number;
  /** Sculpt row: 1 (top) to 4 (bottom). */
  row: 1 | 2 | 3 | 4;
  role: KeyRole;
};
export type LayoutId = '65' | '75' | 'tkl';
export type Layout = { id: LayoutId; name: string; keys: Key[]; width: number; depth: number };

type Spec = [label: string, code: string, w?: number, role?: KeyRole] | number;

const MOD = new Set([
  'Tab', 'CapsLock', 'ShiftLeft', 'ShiftRight', 'ControlLeft', 'ControlRight', 'MetaLeft', 'MetaRight',
  'AltLeft', 'AltRight', 'Fn', 'ContextMenu', 'Backspace', 'Delete', 'Home', 'End', 'PageUp', 'PageDown',
  'Insert', 'PrintScreen', 'ScrollLock', 'Pause', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Backquote',
]);
const ACCENT = new Set(['Escape', 'Enter']);
const F = (n: number): Spec => [`F${n}`, `F${n}`, 1, 'mod'];

const NUMBER: Spec[] = [
  ['1', 'Digit1'], ['2', 'Digit2'], ['3', 'Digit3'], ['4', 'Digit4'], ['5', 'Digit5'], ['6', 'Digit6'],
  ['7', 'Digit7'], ['8', 'Digit8'], ['9', 'Digit9'], ['0', 'Digit0'], ['-', 'Minus'], ['=', 'Equal'], ['Backspace', 'Backspace', 2],
];
const QWERTY: Spec[] = [
  ['Tab', 'Tab', 1.5], ['Q', 'KeyQ'], ['W', 'KeyW'], ['E', 'KeyE'], ['R', 'KeyR'], ['T', 'KeyT'], ['Y', 'KeyY'],
  ['U', 'KeyU'], ['I', 'KeyI'], ['O', 'KeyO'], ['P', 'KeyP'], ['[', 'BracketLeft'], [']', 'BracketRight'], ['\\', 'Backslash', 1.5],
];
const HOME: Spec[] = [
  ['Caps', 'CapsLock', 1.75], ['A', 'KeyA'], ['S', 'KeyS'], ['D', 'KeyD'], ['F', 'KeyF'], ['G', 'KeyG'], ['H', 'KeyH'],
  ['J', 'KeyJ'], ['K', 'KeyK'], ['L', 'KeyL'], [';', 'Semicolon'], ["'", 'Quote'], ['Enter', 'Enter', 2.25],
];
const BOTTOM_ALPHA: Spec[] = [
  ['Z', 'KeyZ'], ['X', 'KeyX'], ['C', 'KeyC'], ['V', 'KeyV'], ['B', 'KeyB'], ['N', 'KeyN'], ['M', 'KeyM'],
  [',', 'Comma'], ['.', 'Period'], ['/', 'Slash'],
];
const ARROWS: Spec[] = [['←', 'ArrowLeft'], ['↓', 'ArrowDown'], ['→', 'ArrowRight']];

const ROWS: Record<LayoutId, { name: string; rows: Array<{ y: number; row: Key['row']; keys: Spec[] }> }> = {
  '65': {
    name: '65%',
    rows: [
      { y: 0, row: 1, keys: [['Esc', 'Escape'], ...NUMBER, ['Del', 'Delete']] },
      { y: 1, row: 2, keys: [...QWERTY, ['PgUp', 'PageUp']] },
      { y: 2, row: 3, keys: [...HOME, ['PgDn', 'PageDown']] },
      { y: 3, row: 4, keys: [['Shift', 'ShiftLeft', 2.25], ...BOTTOM_ALPHA, ['Shift', 'ShiftRight', 1.75], ['↑', 'ArrowUp'], ['End', 'End']] },
      { y: 4, row: 4, keys: [['Ctrl', 'ControlLeft', 1.25], ['Win', 'MetaLeft', 1.25], ['Alt', 'AltLeft', 1.25], ['', 'Space', 6.25], ['Alt', 'AltRight'], ['Fn', 'Fn'], ['Ctrl', 'ControlRight'], ...ARROWS] },
    ],
  },
  '75': {
    name: '75%',
    rows: [
      { y: 0, row: 1, keys: [['Esc', 'Escape'], ...[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map(F), ['PrtSc', 'PrintScreen'], ['Pause', 'Pause'], ['Del', 'Delete']] },
      { y: 1.25, row: 1, keys: [['`', 'Backquote'], ...NUMBER, ['Home', 'Home']] },
      { y: 2.25, row: 2, keys: [...QWERTY, ['PgUp', 'PageUp']] },
      { y: 3.25, row: 3, keys: [...HOME, ['PgDn', 'PageDown']] },
      { y: 4.25, row: 4, keys: [['Shift', 'ShiftLeft', 2.25], ...BOTTOM_ALPHA, ['Shift', 'ShiftRight', 1.75], ['↑', 'ArrowUp'], ['End', 'End']] },
      { y: 5.25, row: 4, keys: [['Ctrl', 'ControlLeft', 1.25], ['Win', 'MetaLeft', 1.25], ['Alt', 'AltLeft', 1.25], ['', 'Space', 6.25], ['Alt', 'AltRight'], ['Fn', 'Fn'], ['Ctrl', 'ControlRight'], ...ARROWS] },
    ],
  },
  tkl: {
    name: 'TKL',
    rows: [
      { y: 0, row: 1, keys: [['Esc', 'Escape'], 1, F(1), F(2), F(3), F(4), 0.5, F(5), F(6), F(7), F(8), 0.5, F(9), F(10), F(11), F(12), 0.25, ['PrtSc', 'PrintScreen'], ['ScrLk', 'ScrollLock'], ['Pause', 'Pause']] },
      { y: 1.25, row: 1, keys: [['`', 'Backquote'], ...NUMBER, 0.25, ['Ins', 'Insert'], ['Home', 'Home'], ['PgUp', 'PageUp']] },
      { y: 2.25, row: 2, keys: [...QWERTY, 0.25, ['Del', 'Delete'], ['End', 'End'], ['PgDn', 'PageDown']] },
      { y: 3.25, row: 3, keys: HOME },
      { y: 4.25, row: 4, keys: [['Shift', 'ShiftLeft', 2.25], ...BOTTOM_ALPHA, ['Shift', 'ShiftRight', 2.75], 1.25, ['↑', 'ArrowUp']] },
      { y: 5.25, row: 4, keys: [['Ctrl', 'ControlLeft', 1.25], ['Win', 'MetaLeft', 1.25], ['Alt', 'AltLeft', 1.25], ['', 'Space', 6.25], ['Alt', 'AltRight', 1.25], ['Win', 'MetaRight', 1.25], ['Menu', 'ContextMenu', 1.25], ['Ctrl', 'ControlRight', 1.25], 0.25, ...ARROWS] },
    ],
  },
};

export function layout(id: LayoutId): Layout {
  const spec = ROWS[id];
  const keys: Key[] = [];
  let width = 0;
  for (const { y, row, keys: specs } of spec.rows) {
    let x = 0;
    for (const entry of specs) {
      if (typeof entry === 'number') {
        x += entry;
        continue;
      }
      const [label, code, w = 1, role] = entry;
      keys.push({ code, label, x, y, w, row, role: role ?? (ACCENT.has(code) ? 'accent' : MOD.has(code) ? 'mod' : 'alpha') });
      x += w;
    }
    width = Math.max(width, x);
  }
  const depth = Math.max(...keys.map((key) => key.y + 1));
  return { id, name: spec.name, keys, width, depth };
}

/** Product metafield keeb.layout ("65%", "75%", "TKL") to a layout id. */
export function layoutId(value: string | undefined | null): LayoutId {
  const v = String(value ?? '').toLowerCase();
  if (v.startsWith('75')) return '75';
  if (v.startsWith('tkl')) return 'tkl';
  return '65';
}
