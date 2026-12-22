import test from "node:test";
import assert from "node:assert/strict";
import { activate, clone, divide, includePanels, includeNativeSidebar, leaves, moveTab, NATIVE_SIDEBAR, normalizeLibrary, parentSplit, placements, presets, removeRegion, resize, resolveTemplate, validLayout, type Layout, type LayoutSettings } from "../layout.ts";

const initial = () => presets(["projects", "files"], 150)[0];
test("los seis diseños conservan exactamente un chat y cada panel una sola vez", () => {
  for (const item of presets(["projects", "files"], 150)) {
    assert.ok(validLayout(item.layout), item.name);
    assert.deepEqual(leaves(item.layout).flatMap(leaf => leaf.kind === "tabs" ? leaf.tabs : []).sort(), ["files", "projects"]);
  }
});
test("las regiones cubren el espacio sin solaparse y conservan proporciones al redimensionar", () => {
  for (const width of [0, 1, 2, 17, 80, 150, 300]) for (const height of [0, 1, 2, 24, 60]) {
    const tree = divide(initial().layout, "panels", "y");
    const all = placements(tree, { x: 0, y: 0, width, height });
    const occupied = new Set<string>();
    for (const { node, rect } of all.filter(item => item.node.kind !== "split")) {
      assert.ok(rect.width >= 0 && rect.height >= 0, node.id);
      for (let x = rect.x; x < rect.x + rect.width; x++) for (let y = rect.y; y < rect.y + rect.height; y++) {
        const cell = `${x},${y}`; assert.ok(!occupied.has(cell)); occupied.add(cell);
        assert.ok(x < width && y < height);
      }
    }
  }
  const small = placements(initial().layout, { x: 0, y: 0, width: 150, height: 40 })[1].rect;
  const large = placements(initial().layout, { x: 0, y: 0, width: 300, height: 80 })[1].rect;
  assert.equal(small.width, 42); assert.equal(large.width, 84);
});
test("mover a bordes crea divisiones anidadas; al centro agrupa sin duplicar pestañas", () => {
  const original = initial().layout, snapshot = clone(original);
  let tree = moveTab(original, "files", "chat", "bottom");
  assert.ok(validLayout(tree)); assert.deepEqual(original, snapshot);
  const owner = leaves(tree).find(leaf => leaf.kind === "tabs" && leaf.tabs.includes("files"))!;
  assert.equal(parentSplit(tree, owner.id)?.axis, "y");
  tree = moveTab(tree, "projects", owner.id);
  const group = leaves(tree).find(leaf => leaf.id === owner.id);
  assert.equal(group?.kind, "tabs");
  if (group?.kind === "tabs") { assert.deepEqual(group.tabs, ["files", "projects"]); assert.equal(group.active, "projects"); }
  assert.ok(validLayout(tree));
  assert.deepEqual(moveTab(tree, "files", "chat"), tree);
});
test("límites de división, proporción y chat protegido", () => {
  let tree = initial().layout;
  for (let i = 0; i < 30; i++) tree = divide(tree, "panels", i % 2 ? "x" : "y");
  assert.equal(leaves(tree).length, 12); assert.ok(validLayout(tree));
  assert.deepEqual(moveTab(tree, "files", "chat", "top"), tree);
  assert.ok(validLayout(resize(tree, tree.id, NaN)));
  assert.ok(validLayout(resize(tree, tree.id, -10)));
  assert.ok(leaves(removeRegion(tree, "chat")).some(leaf => leaf.kind === "chat"));
});
test("los consumidores nuevos se añaden; los ausentes conservan posiciones y el cambio de pestaña es local", () => {
  const tree = presets(["projects", "files"], 150)[4].layout;
  const updated = includePanels(tree, ["projects", "files", "notes"]);
  assert.ok(validLayout(updated));
  assert.equal(leaves(updated).flatMap(leaf => leaf.kind === "tabs" ? leaf.tabs : []).filter(id => id === "notes").length, 1);
  assert.deepEqual(includePanels(updated, ["notes"]), updated);
  assert.ok(validLayout(activate(updated, "notes")));
});
test("el proyecto hereda global y una selección local válida tiene prioridad", () => {
  const builtin = initial(), other = presets(["projects", "files"])[1];
  const settings: LayoutSettings = { global: { templates: [builtin, other], selected: "right" }, projects: {} };
  assert.equal(resolveTemplate(settings, "A", builtin).id, "right");
  settings.projects.A = { templates: [builtin], selected: "default" };
  assert.equal(resolveTemplate(settings, "A", builtin).id, "default");
  assert.equal(resolveTemplate(settings, "B", builtin).id, "right");
  settings.projects.A.templates[0] = { ...builtin, layout: {} as Layout };
  assert.equal(resolveTemplate(settings, "A", builtin).id, "right");
});
test("rechaza almacenamiento corrupto, identificadores duplicados y árboles excesivos", () => {
  for (const input of [null, {}, { kind: "chat", id: "" }, { kind: "tabs", id: "x", tabs: [] }]) assert.equal(validLayout(input), false);
  const tree = initial().layout;
  if (tree.kind !== "split") throw Error();
  assert.equal(validLayout({ ...tree, ratio: Infinity }), false);
  assert.equal(validLayout({ ...tree, second: tree.first }), false);
  assert.equal(validLayout({ ...tree, first: { id: "p", kind: "tabs", tabs: ["x", "x"] } }), false);
});
test("barra nativa: predeterminada a la derecha, migración estable y agrupación sin duplicados", () => {
  const original = initial().layout, previous = clone(original);
  const migrated = includePanels(original, ["projects", "files", NATIVE_SIDEBAR]);
  assert.ok(validLayout(migrated)); assert.deepEqual(original, previous);
  assert.deepEqual(includeNativeSidebar(original), migrated);
  assert.deepEqual(includeNativeSidebar(migrated), migrated);
  for (const item of presets(["projects", "files", NATIVE_SIDEBAR], 150)) assert.ok(validLayout(item.layout));
  const cells = placements(presets(["projects", "files", NATIVE_SIDEBAR], 150)[0].layout, {x:0,y:0,width:150,height:40});
  const chat = cells.find(item => item.node.kind === "chat")!.rect;
  const sidebar = cells.find(item => item.node.kind === "tabs" && item.node.tabs.includes(NATIVE_SIDEBAR))!.rect;
  assert.ok(sidebar.x >= chat.x + chat.width);
  const grouped = moveTab(migrated, NATIVE_SIDEBAR, "panels");
  assert.ok(validLayout(grouped));
  assert.equal(leaves(grouped).flatMap(node => node.kind === "tabs" ? node.tabs : []).filter(id => id === NATIVE_SIDEBAR).length, 1);
  let full = original;
  while (leaves(full).length < 12) full = divide(full, "panels", "y");
  assert.ok(validLayout(includeNativeSidebar(full)));
  assert.equal(leaves(includeNativeSidebar(full)).length, 12);
});
test("Paneles a la izquierda y a la derecha son espejos con todos los paneles en pestañas", () => {
  const ids = ["projects", NATIVE_SIDEBAR, "files"];
  const layout = presets(ids, 150).find(item => item.id === "left")!.layout;
  const regions = placements(layout, {x:0,y:0,width:150,height:40});
  const group = regions.find(item => item.node.kind === "tabs")!;
  const chat = regions.find(item => item.node.kind === "chat")!;
  assert.ok(group.node.kind === "tabs"); assert.deepEqual(group.node.tabs, ids);
  assert.ok(group.rect.x + group.rect.width <= chat.rect.x);
  assert.equal(leaves(layout).length, 2); assert.ok(validLayout(layout));
  const right = presets(ids, 150).find(item => item.id === "right")!.layout;
  assert.ok(layout.kind === "split" && right.kind === "split");
  assert.deepEqual(right.first, layout.second); assert.deepEqual(right.second, layout.first);
  assert.equal(right.ratio, 1 - layout.ratio);
  const oldRight: Layout = { ...right, second: {id:"old-right",kind:"split",axis:"x",ratio:.5,
    first: {id:"old-native",kind:"tabs",tabs:[NATIVE_SIDEBAR]}, second: {id:"panels",kind:"tabs",tabs:ids.filter(id => id !== NATIVE_SIDEBAR)} } };
  const choices = presets(ids, 150);
  const updated = normalizeLibrary({templates:[{id:"right",name:"Paneles a la derecha",kind:"predefined",layout:oldRight}],selected:"right"},choices);
  assert.deepEqual(updated.templates.find(item => item.id === "right")?.layout, right);
  assert.equal(updated.selected, "right");
});
test("bibliotecas antiguas: tipo explícito, selección conservada y nombres generados limpios", () => {
  const choices = presets(["projects", "files", NATIVE_SIDEBAR], 150);
  const old = { ...choices[0], kind: undefined, name: "Actual · pestañas a la izquierda" };
  const changed = { ...choices[1], kind: undefined, layout: moveTab(choices[1].layout, NATIVE_SIDEBAR, "chat", "bottom") };
  const custom = { id: "mine", name: "Actual · pestañas a la izquierda · personalizada", layout: changed.layout };
  const personal = { ...custom, id: "personal", name: "Mi actual personalizada" };
  const library = { templates: [old, changed, custom, personal], selected: "right" }, before = clone(library);
  const normalized = normalizeLibrary(library, choices);
  assert.equal(normalized.templates.filter(item => item.kind === "predefined").length, 6);
  assert.equal(normalized.selected, "custom-right");
  assert.equal(normalized.templates.find(item => item.id === normalized.selected)?.kind, "custom");
  assert.equal(normalized.templates.find(item => item.id === "mine")?.name, "Mi plantilla");
  assert.equal(normalized.templates.find(item => item.id === "personal")?.name, personal.name);
  assert.equal(normalized.templates.find(item => item.id === "mine")?.layout, custom.layout);
  assert.deepEqual(normalizeLibrary(normalized, choices), normalized);
  assert.deepEqual(clone(library), before);
});
