export interface FocusNode { readonly parent: FocusNode | null; readonly isDestroyed?: boolean; focus(): void }
export interface FocusRenderer {
  readonly currentFocusedRenderable: FocusNode | null | undefined;
  on(event: "focused_renderable", listener: () => void): unknown;
  off(event: "focused_renderable", listener: () => void): unknown;
}

/** Focus belongs to a panel while any of its descendants owns keyboard input. */
export function watchPanelFocus(renderer: FocusRenderer, root: FocusNode, changed: (focused: boolean) => void) {
  let stopped = false;
  const update = () => {
    if (stopped) return;
    let node = renderer.currentFocusedRenderable;
    while (node && node !== root) node = node.parent;
    changed(node === root && !root.isDestroyed);
  };
  renderer.on("focused_renderable", update);
  update();
  return () => { stopped = true; renderer.off("focused_renderable", update); };
}

/** Refs run before focusable props and child editors finish mounting. */
export function focusPanelAfterMount(root: FocusNode, allowed: () => boolean) {
  const timer = setTimeout(() => { if (!root.isDestroyed && allowed()) root.focus(); }, 0);
  return () => clearTimeout(timer);
}
