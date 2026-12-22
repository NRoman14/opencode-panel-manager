import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { focusPanelAfterMount, watchPanelFocus, type FocusNode } from "../focus.ts";

test("el foco dentro de la lista también pertenece al panel; chat y diálogo quedan fuera", () => {
  const renderer = Object.assign(new EventEmitter(), { currentFocusedRenderable: null as FocusNode | null });
  const panel = { parent: null, focus() {} };
  const list = { parent: panel, focus() {} };
  const row = { parent: list, focus() {} };
  const chat = { parent: null, focus() {} };
  const dialog = { parent: null, focus() {} };
  let focused = false;
  const stop = watchPanelFocus(renderer, panel, value => { focused = value; });
  for (const node of [panel, list, row]) {
    renderer.currentFocusedRenderable = node; renderer.emit("focused_renderable"); assert.equal(focused, true);
  }
  for (const node of [chat, dialog, null]) {
    renderer.currentFocusedRenderable = node; renderer.emit("focused_renderable"); assert.equal(focused, false);
  }
  stop(); assert.equal(renderer.listenerCount("focused_renderable"), 0);
});

test("la apertura entrega foco después del montaje y respeta un diálogo activo", async () => {
  let mounted = false; let calls = 0; let base = true;
  const panel = { parent: null, focus() { assert.equal(mounted, true); calls++; } };
  focusPanelAfterMount(panel, () => base); assert.equal(calls, 0); mounted = true;
  await new Promise(resolve => setTimeout(resolve, 10)); assert.equal(calls, 1);
  focusPanelAfterMount(panel, () => base); base = false;
  await new Promise(resolve => setTimeout(resolve, 10)); assert.equal(calls, 1);
});

test("ocultar o destruir antes del montaje cancela la petición de foco", async () => {
  let calls = 0;
  const panel = { parent: null, isDestroyed: false, focus() { calls++; } };
  const stop = focusPanelAfterMount(panel, () => true); stop();
  focusPanelAfterMount(panel, () => true); panel.isDestroyed = true;
  await new Promise(resolve => setTimeout(resolve, 10)); assert.equal(calls, 0);
});
