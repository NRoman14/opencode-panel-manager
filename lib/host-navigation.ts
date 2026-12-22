import type { Renderable } from "@opentui/core";
import type { FocusTarget } from "./panels/contract.ts";

export function containsFocus(root: Renderable, node: Renderable | null) {
  for (let current = node; current; current = current.parent) if (current === root) return true;
  return false;
}
export function findSession(root: Renderable): Renderable | undefined {
  if (root.id === "session-pane") return root;
  for (const child of root.getChildren()) { const found = findSession(child); if (found) return found; }
}
/** Audited SessionFrame tree in 2.6.4; the app docking adapter has the same version guard. */
export function nativeTargets(root: Renderable, current: () => Renderable | null,
  chat: () => void, focusRight: (node: Renderable) => void): FocusTarget[] {
  const session = findSession(root);
  if (!session) return [];
  const right = session.parent?.getChildren().find(node => node !== session && !node.id.startsWith("slot-layout-")
    && node.visible && node.width > 2 && node.height > 0);
  const targets: FocusTarget[] = [];
  if (session.visible) targets.push({ id: "host.chat", x: session.x, y: session.y,
    get focused() { return containsFocus(session, current()); }, focus: chat });
  if (right) targets.push({ id: "host.right", x: right.x, y: right.y,
    get focused() { return containsFocus(right, current()); }, focus: () => focusRight(right) });
  return targets;
}

/** Find the editable composer only inside the visible session, never a dialog or a sidebar. */
export function focusSessionInput(root: Renderable, isInput: (node: Renderable) => boolean) {
  const session = findSession(root);
  if (!session) return false;
  function find(node: Renderable): Renderable | undefined {
    if (node.isDestroyed || !node.visible) return;
    if (node.focusable && isInput(node)) return node;
    for (const child of node.getChildren()) { const input = find(child); if (input) return input; }
  }
  const input = find(session);
  if (!input) return false;
  input.focus();
  return true;
}
