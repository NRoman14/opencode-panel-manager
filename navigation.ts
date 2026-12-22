import type { FocusTarget } from "../shared/panels/contract.ts";
export type { FocusTarget } from "../shared/panels/contract.ts";
/** Columns left to right; stacked panels top to bottom. No wrap at the edges. */
export function createPanelNavigation(targets: () => readonly FocusTarget[]) {
  const ordered = () => [...targets()].sort((a, b) => a.x - b.x || a.y - b.y || a.id.localeCompare(b.id));
  return {
    focus(id: string) { const target = targets().find(item => item.id === id); if (!target) return false; target.focus(); return true; },
    isFocused: (id: string) => targets().some(item => item.id === id && item.focused),
    move(direction: -1 | 1) {
      const items = ordered(); if (!items.length) return;
      const active = items.findIndex(item => item.focused);
      const start = active >= 0 ? active : Math.max(0, items.findIndex(item => item.id === "host.chat"));
      items[Math.max(0, Math.min(items.length - 1, start + direction))]!.focus();
    },
  };
}
