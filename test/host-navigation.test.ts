import test from "node:test";
import assert from "node:assert/strict";
import type { Renderable } from "@opentui/core";
import { focusSessionInput, nativeTargets } from "../host-navigation.ts";
test("incluye chat y barra nativa, ignora divisor y marcador y reconoce foco descendiente", () => {
  const session = { id: "session-pane", x: 42, y: 0, visible: true, width: 76, height: 40, getChildren: () => [] };
  const right = { id: "sidebar", x: 118, y: 0, visible: true, width: 42, height: 40, getChildren: () => [] };
  const marker = { id: "slot-layout-marker", visible: true, width: 10, height: 40 };
  const divider = { id: "divider", visible: true, width: 2, height: 40 };
  const frame = { id: "frame", getChildren: () => [session, marker, divider, right] };
  Object.assign(session, { parent: frame });
  const child = { parent: right };
  let focused: unknown = child, chat = 0, native = 0;
  const targets = nativeTargets(frame as unknown as Renderable, () => focused as Renderable, () => { chat++; }, node => { assert.equal(node, right); native++; });
  assert.deepEqual(targets.map(item => item.id), ["host.chat", "host.right"]);
  assert.equal(targets[1].focused, true); assert.equal(targets[0].focused, false);
  targets[0].focus(); targets[1].focus(); assert.equal(chat, 1); assert.equal(native, 1);
  right.visible = false;
  assert.equal(nativeTargets(frame as unknown as Renderable, () => null, () => {}, () => {}).length, 1);
});

test("volver al chat enfoca el editor aunque el comando nativo no esté disponible", () => {
  let focused: unknown;
  const transcript = { id: "scroll", visible: true, focusable: true, getChildren: () => [], focus() { focused = this; } };
  const input = { id: "editor", visible: true, focusable: true, getChildren: () => [], focus() { focused = this; } };
  const session = { id: "session-pane", visible: true, getChildren: () => [transcript, input] };
  const root = { id: "root", getChildren: () => [session] };
  assert.equal(focusSessionInput(root as unknown as Renderable, node => node === input), true);
  assert.equal(focused, input);
});

test("no enfoca un editor oculto, desactivado o perteneciente a un diálogo", () => {
  let calls = 0;
  const input = { id: "editor", visible: true, focusable: false, getChildren: () => [], focus() { calls++; } };
  const dialogInput = { ...input, focusable: true };
  const session = { id: "session-pane", visible: true, getChildren: () => [input] };
  const root = { id: "root", getChildren: () => [dialogInput, session] };
  const asRoot = root as unknown as Renderable;
  assert.equal(focusSessionInput(asRoot, () => true), false);
  input.focusable = true; input.visible = false;
  assert.equal(focusSessionInput(asRoot, () => true), false);
  input.visible = true; session.visible = false;
  assert.equal(focusSessionInput(asRoot, () => true), false);
  assert.equal(calls, 0);
});
