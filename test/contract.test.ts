import test from "node:test";
import assert from "node:assert/strict";
import { createPanelRegistry } from "../contract.ts";
const panel = (id: string, cleanup?: () => void | Promise<void>) => ({ id, title: id, render: () => id, cleanup });
test("registra el contrato real y rechaza duplicados", () => {
  const registry = createPanelRegistry(); registry.register(panel("a"));
  assert.throws(() => registry.register(panel("a")), /duplicado/);
  assert.throws(() => registry.register(panel("")), /requiere/);
});
test("la visibilidad de un panel no afecta a los demás", () => {
  const registry = createPanelRegistry(); registry.register(panel("a")); registry.register(panel("b")); registry.setVisible("a", false);
  assert.equal(registry.visible("a"), false); assert.equal(registry.visible("b"), true);
  assert.throws(() => registry.setVisible("missing", false), /no registrado/);
});
test("un disposer anterior no retira un registro nuevo", async () => {
  const registry = createPanelRegistry(); const old = registry.register(panel("a"));
  await registry.unregister("a"); registry.register(panel("a")); assert.equal(await old(), false); assert.equal(registry.list().length, 1);
});
test("desregistra y limpia exactamente una vez aunque falle cleanup", async () => {
  const registry = createPanelRegistry(); let calls = 0;
  const remove = registry.register(panel("a", async () => { calls++; throw new Error("cleanup"); }));
  await assert.rejects(remove(), /cleanup/); assert.equal(await remove(), false); assert.equal(calls, 1); assert.equal(registry.list().length, 0);
});
test("dispose limpia todos aunque uno falle", async () => {
  const registry = createPanelRegistry(); let cleaned = false;
  registry.register(panel("a", () => { throw new Error("a"); })); registry.register(panel("b", () => { cleaned = true; }));
  await assert.rejects(registry.dispose(), AggregateError); assert.equal(cleaned, true); assert.equal(registry.list().length, 0);
});
test("suscripciones retirables y lista independiente", () => {
  const registry = createPanelRegistry(); let events = 0; const stop = registry.subscribe(() => events++);
  registry.register(panel("a")); stop(); registry.setVisible("a", false); assert.equal(events, 1);
  registry.list().length = 0; assert.equal(registry.list().length, 1);
});

test("geometría compartida es una copia inmutable y solo notifica cambios efectivos", () => {
  const registry = createPanelRegistry(); let events = 0;
  registry.subscribe(() => events++);
  const rect = {x: 100, y: 0, width: 30, height: 40};
  registry.setBounds("host.sidebar", rect); rect.width = 99;
  assert.equal(registry.bounds("host.sidebar")?.width, 30);
  registry.setBounds("host.sidebar", {x: 100, y: 0, width: 30, height: 40});
  assert.equal(events, 1);
  registry.setBounds("host.sidebar", undefined);
  assert.equal(registry.bounds("host.sidebar"), undefined); assert.equal(events, 2);
});
