export interface KeyInfo { key: string; code: string; keyCode: number; location: number; ctrl: boolean; shift: boolean; alt: boolean; meta: boolean; repeat: boolean; type: 'keydown' | 'keyup' }
type KeyLike = Pick<KeyboardEvent, 'key' | 'code' | 'keyCode' | 'location' | 'ctrlKey' | 'shiftKey' | 'altKey' | 'metaKey' | 'repeat' | 'type'>;

export const keyInfo = (e: KeyLike): KeyInfo => ({ key: e.key, code: e.code, keyCode: e.keyCode, location: e.location, ctrl: e.ctrlKey, shift: e.shiftKey, alt: e.altKey, meta: e.metaKey, repeat: e.repeat, type: e.type === 'keyup' ? 'keyup' : 'keydown' });

const NAMES: Record<string, string> = { ' ': 'Space', ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', Escape: 'Esc', Control: 'Ctrl', Meta: 'Meta', Dead: 'Dead key', Unidentified: 'Unidentified' };
export const LOCATIONS = ['Standard', 'Left', 'Right', 'Numpad'];
const MODIFIER_KEYS = new Set(['Control', 'Shift', 'Alt', 'Meta', 'AltGraph']);

/** How the key is shown to a person: "Space" rather than " ", arrows as arrows. */
export const keyLabel = (key: string) => NAMES[key] ?? (key.length === 1 ? key.toUpperCase() : key);

/** "Ctrl + Shift + K" for the pressed combination. `mac` uses the Apple names. */
export function shortcutLabel(k: KeyInfo, mac = false): string {
  const parts: string[] = [];
  if (k.ctrl) parts.push(mac ? '⌃ Control' : 'Ctrl');
  if (k.alt) parts.push(mac ? '⌥ Option' : 'Alt');
  if (k.shift) parts.push(mac ? '⇧ Shift' : 'Shift');
  if (k.meta) parts.push(mac ? '⌘ Command' : 'Win');
  if (!MODIFIER_KEYS.has(k.key)) parts.push(keyLabel(k.key));
  return parts.join(' + ') || keyLabel(k.key);
}

/** A JavaScript condition that matches this key press in a keydown handler. */
export function jsCondition(k: KeyInfo, by: 'key' | 'code' = 'key'): string {
  const main = by === 'code' ? `e.code === ${JSON.stringify(k.code)}` : `e.key === ${JSON.stringify(k.key.length === 1 && (k.ctrl || k.meta) ? k.key.toLowerCase() : k.key)}`;
  if (MODIFIER_KEYS.has(k.key)) return main;
  const mods = [k.ctrl && 'e.ctrlKey', k.meta && 'e.metaKey', k.alt && 'e.altKey', k.shift && (k.key.length !== 1 || k.ctrl || k.meta || k.alt || by === 'code') && 'e.shiftKey'].filter(Boolean);
  return [...mods, main].join(' && ');
}
