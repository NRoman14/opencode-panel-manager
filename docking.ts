import type { Renderable } from "@opentui/core";
import type { Rect } from "./layout.ts";
export interface DockResult { applied: boolean; reason?: string; restore: () => void }
/** Version-pinned app adapter. Never touches SessionFrame or its native right pane. */
export function dockApp(node: Renderable, version: string, side: "left" | "right"): DockResult {
  const fail = (reason: string): DockResult => ({ applied: false, reason, restore() {} });
  if (version !== "2.6.4") return fail("La distribución independiente requiere OpenCode 2.6.4.");
  let branch = node;
  for (let depth = 0; depth < 8 && branch.parent; depth++) {
    const frame = branch.parent;
    const children = frame.getChildren().filter(child => !child.id.startsWith("slot-layout-"));
    if (children.length === 2 && children.includes(branch) && frame.getFlexDirection() === 0) {
      const containsSession = (item: Renderable): boolean =>
        item.id === "session-pane" || item.getChildren().some(containsSession);
      if (!children.some(child => child !== branch && containsSession(child))) { branch = frame; continue; }
      frame.flexDirection = side === "left" ? "row-reverse" : "row";
      let restored = false;
      return { applied: true, restore() {
        if (restored) return; restored = true;
        if (!frame.isDestroyed) frame.flexDirection = "column";
      } };
    }
    branch = frame;
  }
  return fail("No se reconoció la distribución del host; se ocultó el gestor para proteger el chat.");
}

/** Position the untouched native session branch in the chat region. No reparenting. */
export function dockLayout(node: Renderable, version: string): DockResult & { content?: Renderable; place: (rect: Rect) => void } {
  const fail = (reason: string) => ({ applied: false, reason, restore() {}, place(_rect: Rect) {} });
  if (version !== "2.6.4") return fail("Las plantillas requieren OpenCode 2.6.4.");
  const containsSession = (item: Renderable): boolean => item.id === "session-pane" || item.getChildren().some(containsSession);
  let branch = node;
  for (let depth = 0; depth < 8 && branch.parent; depth++) {
    const frame = branch.parent;
    const children = frame.getChildren().filter(child => !child.id.startsWith("slot-layout-"));
    const native = children.find(child => child !== branch && containsSession(child));
    if (children.length !== 2 || !native || frame.getFlexDirection() !== 0) { branch = frame; continue; }
    const dimension = (value: { unit: number; value: number }): number | "auto" | `${number}%` | undefined =>
      value.unit === 1 ? value.value : value.unit === 2 ? `${value.value}%` : value.unit === 3 ? "auto" : undefined;
    const prior = { width: dimension(native.getWidth()), height: dimension(native.getHeight()),
      position: (["static", "relative", "absolute"] as const)[native.getPositionType()],
      left: native.left, top: native.top, right: native.right, bottom: native.bottom, zIndex: native.zIndex,
      flexShrink: native.getFlexShrink() };
    native.position = "absolute";
    native.right = undefined; native.bottom = undefined;
    // The root is transparent; the native branch receives all chat pointer input.
    native.zIndex = node.zIndex + 1;
    let restored = false;
    return { applied: true, content: native, place(rect) {
      if (restored || native.isDestroyed) return;
      native.left = rect.x; native.top = rect.y; native.width = rect.width; native.height = rect.height;
    }, restore() {
      if (restored) return; restored = true;
      if (native.isDestroyed) return;
      native.position = prior.position; native.left = prior.left; native.top = prior.top;
      native.right = prior.right; native.bottom = prior.bottom;
      native.width = prior.width; native.height = prior.height; native.zIndex = prior.zIndex;
      // OpenTUI's numeric dimension setters implicitly disable flex shrink. Restore
      // it AFTER dimensions, including when the host originally used auto height.
      native.flexShrink = prior.flexShrink;
    } };
  }
  return fail("No se reconoció la distribución del host; se ocultó el gestor para proteger el chat.");
}
