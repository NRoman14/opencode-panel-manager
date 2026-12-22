import type { BoxRenderable, Renderable } from "@opentui/core";
import { findSession } from "./host-navigation.ts";
import type { Rect } from "./layout.ts";

const dimension = (value: { unit: number; value: number }): number | "auto" | `${number}%` | undefined =>
  value.unit === 1 ? value.value : value.unit === 2 ? `${value.value}%` : value.unit === 3 ? "auto" : undefined;
function snapshot(node: Renderable) {
  const prior = { width: dimension(node.getWidth()), height: dimension(node.getHeight()),
    position: (["static", "relative", "absolute"] as const)[node.getPositionType()],
    left: node.left, top: node.top, right: node.right, bottom: node.bottom,
    shrink: node.getFlexShrink(), overflow: node.overflow, visible: node.visible, focusable: node.focusable };
  return () => {
    if (node.isDestroyed) return;
    node.position = prior.position; node.left = prior.left; node.top = prior.top;
    node.right = prior.right; node.bottom = prior.bottom; node.width = prior.width; node.height = prior.height;
    node.flexShrink = prior.shrink; node.overflow = prior.overflow; node.visible = prior.visible; node.focusable = prior.focusable;
  };
}
export interface NativeSidebarDock {
  readonly root: BoxRenderable;
  place(rect: Rect | undefined, origin: { x: number; y: number }, visible: boolean): void;
  restore(): void;
}
/** OpenCode 2.6.4 sidebar.footer marker identifies the real sidebar, never a terminal/plugin pane.
 * Retains every parent and Solid owner. Visible overflow allows independent placement while the
 * original right-hand wrapper reserves zero space, including its narrow-terminal overlay form.
 */
export function dockNativeSidebar(marker: Renderable, appRoot: Renderable, version: string, focus: () => void): NativeSidebarDock | undefined {
  if (version !== "2.6.4") return;
  const session = findSession(appRoot);
  const frame = session?.parent;
  if (!frame) return;
  let root: Renderable | null = marker;
  for (let depth = 0; depth < 8 && root; depth++, root = root.parent) {
    const wrapper = root.parent;
    if (!wrapper || wrapper.parent !== frame || wrapper === session) continue;
    if (root.getChildren().length < 3) return;
    const sidebar = root as BoxRenderable;
    const restoreRoot = snapshot(sidebar), restoreWrapper = snapshot(wrapper);
    let restored = false;
    sidebar.focusable = true;
    // The pinned native sidebar root has no mouse-down handler of its own.
    sidebar.onMouseDown = focus;
    return { root: sidebar, place(rect, origin, visible) {
      if (restored || sidebar.isDestroyed || wrapper.isDestroyed) return;
      wrapper.position = "absolute"; wrapper.left = 0; wrapper.top = 0;
      wrapper.right = undefined; wrapper.bottom = undefined; wrapper.width = 0; wrapper.height = 0; wrapper.overflow = "visible";
      sidebar.position = "absolute"; sidebar.right = undefined; sidebar.bottom = undefined;
      sidebar.overflow = "hidden";
      sidebar.visible = visible && !!rect && rect.width > 0 && rect.height > 0;
      if (!rect) return;
      sidebar.left = origin.x + rect.x - wrapper.x;
      sidebar.top = origin.y + rect.y - wrapper.y;
      sidebar.width = rect.width; sidebar.height = rect.height;
    }, restore() {
      if (restored) return; restored = true;
      if (!sidebar.isDestroyed) sidebar.onMouseDown = undefined;
      restoreRoot(); restoreWrapper();
    } };
  }
}
