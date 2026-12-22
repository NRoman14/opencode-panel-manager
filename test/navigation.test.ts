import test from "node:test";
import assert from "node:assert/strict";
import { createPanelNavigation, type FocusTarget } from "../navigation.ts";

test("recorre dos plugins apilados, el chat y la barra derecha en orden visual", () => {
  let active = "host.chat";
  const target = (id: string, x: number, y: number): FocusTarget => ({
    id, x, y, get focused() { return active === id; }, focus() { active = id; },
  });
  const upper = target("plugin.a", 0, 0), lower = target("plugin.b", 0, 20);
  const chat = target("host.chat", 42, 0), native = target("host.right", 118, 0);
  let visible = [native, lower, chat, upper];
  const navigation = createPanelNavigation(() => visible);
  navigation.move(-1); assert.equal(active, "plugin.b");
  navigation.move(-1); assert.equal(active, "plugin.a");
  navigation.move(-1); assert.equal(active, "plugin.a");
  navigation.move(1); assert.equal(active, "plugin.b");
  navigation.move(1); assert.equal(active, "host.chat");
  navigation.move(1); assert.equal(active, "host.right");
  navigation.move(1); assert.equal(active, "host.right");
  visible = [chat, upper]; navigation.focus("host.chat"); navigation.move(-1);
  assert.equal(active, "plugin.a"); assert.equal(navigation.focus("plugin.b"), false);
});

test("recalcula el orden después de mover la columna a la derecha", () => {
  let active = "host.chat", x = 0;
  const navigation = createPanelNavigation(() => [
    { id: "projects", get x() { return x; }, y: 0, get focused() { return active === "projects"; }, focus() { active = "projects"; } },
    { id: "host.chat", x: 42, y: 0, get focused() { return active === "host.chat"; }, focus() { active = "host.chat"; } },
  ]);
  navigation.move(-1); assert.equal(active, "projects");
  active = "host.chat"; x = 120; navigation.move(1); assert.equal(active, "projects");
  assert.equal(navigation.isFocused("projects"), true);
});
