import test from "node:test";
import assert from "node:assert/strict";
import { getPanelRegistry } from "../registry.ts";
test("dos consumidores comparten registro por renderer incluso con módulos reevaluados", async () => {
  const renderer = {};
  const duplicate = await import("../registry.ts?consumer=projects");
  assert.equal(getPanelRegistry(renderer), duplicate.getPanelRegistry(renderer));
  assert.notEqual(getPanelRegistry(renderer), getPanelRegistry({}));
});
test("descargar el gestor no retira los registros de sus consumidores", async () => {
  const registry = getPanelRegistry({});
  const remove = registry.register({ id: "projects", title: "Projects", render: () => undefined });
  let shown = false;
  const disconnect = registry.connect(() => { shown = true; }, () => shown);
  assert.equal(registry.displayed(), false); registry.reveal(); assert.equal(registry.displayed(), true);
  assert.equal(registry.available(), true); disconnect(); disconnect();
  assert.equal(registry.available(), false); assert.equal(registry.displayed(), false); assert.equal(registry.list().length, 1);
  const restart = registry.connect(); assert.equal(registry.list().length, 1); restart(); await remove();
});
test("el consumidor conserva su almacén como única fuente de visibilidad", async () => {
  const registry = getPanelRegistry({}); let visible = true;
  registry.register({ id: "projects", title: "Projects", render: () => undefined,
    isVisible: () => visible, onVisibilityChange: async value => { visible = value; } });
  await registry.setVisible("projects", false); assert.equal(visible, false); assert.equal(registry.visible("projects"), false);
  await registry.setVisible("projects", true); assert.equal(visible, true); assert.equal(registry.visible("projects"), true);
});

test("el servicio dirige el foco al panel solicitado y deja de hacerlo al desconectar el gestor", () => {
  const registry = getPanelRegistry({});
  let active = "host.chat";
  const stop = registry.connect(() => {}, () => true, {
    focus(id) { active = id; return true; }, isFocused: id => active === id, chat() { active = "host.chat"; },
  });
  assert.equal(registry.focus("projects"), true); assert.equal(registry.isFocused("projects"), true);
  registry.returnToChat(); assert.equal(registry.isFocused("projects"), false);
  stop(); assert.equal(registry.focus("projects"), false); assert.equal(active, "host.chat");
});
