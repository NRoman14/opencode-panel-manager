import test from "node:test";
import assert from "node:assert/strict";
import { dockApp } from "../docking.ts";
import type { Renderable } from "@opentui/core";

function tree() {
  const session = { id: "session-pane", getChildren: () => [] };
  const content = { id: "content", getChildren: () => [session] };
  const marker = { id: "slot-layout-app", getChildren: () => [] };
  const frame = { id: "app", isDestroyed: false, flexDirection: "column", getFlexDirection() {
    return ({ column: 0, row: 2, "row-reverse": 3 } as Record<string, number>)[this.flexDirection];
  }, getChildren: () => [content, marker, node] };
  const node = { id: "dock", parent: frame, getChildren: () => [], width: 42 };
  return { node, frame, session };
}
test("reserva una columna izquierda sin modificar la sesión ni su barra derecha", () => {
  const f = tree(); const result = dockApp(f.node as unknown as Renderable, "2.6.4", "left");
  assert.equal(result.applied, true); assert.equal(f.frame.flexDirection, "row-reverse"); assert.equal(f.node.width, 42);
  assert.deepEqual(f.session, { id: "session-pane", getChildren: f.session.getChildren });
  result.restore(); result.restore(); assert.equal(f.frame.flexDirection, "column");
});
test("rechaza versiones o estructuras desconocidas y restaura al cambiar de lado", () => {
  const f = tree();
  assert.equal(dockApp(f.node as unknown as Renderable, "2.6.5", "left").applied, false);
  f.frame.flexDirection = "row";
  assert.equal(dockApp(f.node as unknown as Renderable, "2.6.4", "left").applied, false);
  f.frame.flexDirection = "column";
  const right = dockApp(f.node as unknown as Renderable, "2.6.4", "right");
  assert.equal(right.applied, true); assert.equal(f.frame.flexDirection, "row"); right.restore();
  const left = dockApp(f.node as unknown as Renderable, "2.6.4", "left");
  f.frame.isDestroyed = true; left.restore(); assert.equal(f.frame.flexDirection, "row-reverse");
});
