/** Serializable layout only: never contains panel data or conversations. */
export type Leaf = { id: string; kind: "chat" } | { id: string; kind: "tabs"; tabs: string[]; active?: string };
export type Split = { id: string; kind: "split"; axis: "x" | "y"; ratio: number; first: Layout; second: Layout };
export type Layout = Leaf | Split;
export type Rect = { x: number; y: number; width: number; height: number };
export type Placement = { node: Layout; rect: Rect };
export type Template = { id: string; name: string; layout: Layout; kind?: "predefined" | "custom" };
export type Library = { templates: Template[]; selected: string };
export type LayoutSettings = { global: Library; projects: Record<string, Library> };
export const NATIVE_SIDEBAR = "host.sidebar";
export const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value));
export const clampRatio = (value: number) => Math.max(.1, Math.min(.9, Number.isFinite(value) ? value : .5));
let serial = 0;
export const newID = () => `region-${Date.now().toString(36)}-${++serial}`;
export function leaves(tree: Layout): Leaf[] {
  return tree.kind === "split" ? [...leaves(tree.first), ...leaves(tree.second)] : [tree];
}
export function replace(tree: Layout, id: string, node: Layout): Layout {
  if (tree.id === id) return node;
  return tree.kind === "split" ? { ...tree, first: replace(tree.first, id, node), second: replace(tree.second, id, node) } : tree;
}
export function resize(tree: Layout, id: string, ratio: number): Layout {
  if (tree.kind !== "split") return tree;
  return tree.id === id ? { ...tree, ratio: clampRatio(ratio) } : { ...tree, first: resize(tree.first, id, ratio), second: resize(tree.second, id, ratio) };
}
export function parentSplit(tree: Layout, id: string, axis?: "x" | "y"): Split | undefined {
  if (tree.kind !== "split") return;
  return parentSplit(tree.first, id, axis) ?? parentSplit(tree.second, id, axis)
    ?? ((!axis || tree.axis === axis) && leaves(tree).some(leaf => leaf.id === id) ? tree : undefined);
}
export function divide(tree: Layout, id: string, axis: "x" | "y"): Layout {
  const node = leaves(tree).find(leaf => leaf.id === id);
  if (!node || leaves(tree).length >= 12) return tree;
  return replace(tree, id, { id: newID(), kind: "split", axis, ratio: .5, first: node, second: { id: newID(), kind: "tabs", tabs: [] } });
}
export function removeRegion(tree: Layout, id: string): Layout {
  if (tree.kind !== "split") return tree;
  if (tree.first.id === id && !leaves(tree.first).some(leaf => leaf.kind === "chat")) return tree.second;
  if (tree.second.id === id && !leaves(tree.second).some(leaf => leaf.kind === "chat")) return tree.first;
  return { ...tree, first: removeRegion(tree.first, id), second: removeRegion(tree.second, id) };
}
export type Edge = "center" | "left" | "right" | "top" | "bottom";
export function moveTab(tree: Layout, panel: string, target: string, edge: Edge = "center"): Layout {
  const destination = leaves(tree).find(leaf => leaf.id === target);
  if (!destination || (edge === "center" && destination.kind === "chat")) return tree;
  if (edge !== "center" && leaves(tree).length >= 12) return tree;
  function strip(node: Layout): Layout {
    if (node.kind === "split") return { ...node, first: strip(node.first), second: strip(node.second) };
    if (node.kind === "chat") return node;
    const tabs = node.tabs.filter(id => id !== panel);
    return { ...node, tabs, active: tabs.includes(node.active ?? "") ? node.active : tabs[0] };
  }
  const clean = strip(tree);
  const dest = leaves(clean).find(leaf => leaf.id === target)!;
  if (edge === "center" && dest.kind === "tabs") return replace(clean, target, { ...dest, tabs: [...dest.tabs, panel], active: panel });
  const group: Leaf = { id: newID(), kind: "tabs", tabs: [panel], active: panel };
  const before = edge === "left" || edge === "top";
  return replace(clean, target, { id: newID(), kind: "split", axis: edge === "left" || edge === "right" ? "x" : "y", ratio: .5,
    first: before ? group : dest, second: before ? dest : group });
}
export function activate(tree: Layout, panel: string): Layout {
  if (tree.kind === "split") return { ...tree, first: activate(tree.first, panel), second: activate(tree.second, panel) };
  return tree.kind === "tabs" && tree.tabs.includes(panel) ? { ...tree, active: panel } : tree;
}
/** Include new consumers without losing saved positions of temporarily absent ones. */
export function includePanels(tree: Layout, ids: string[]): Layout {
  if (ids.includes(NATIVE_SIDEBAR)) tree = includeNativeSidebar(tree);
  const present = new Set(leaves(tree).flatMap(leaf => leaf.kind === "tabs" ? leaf.tabs : []));
  const missing = ids.filter(id => !present.has(id));
  if (!missing.length) return tree;
  const group = leaves(tree).find(leaf => leaf.kind === "tabs");
  if (group?.kind === "tabs") return replace(tree, group.id, { ...group, tabs: [...group.tabs, ...missing] });
  return { id: newID(), kind: "split", axis: "x", ratio: .28, first: { id: newID(), kind: "tabs", tabs: missing }, second: tree };
}
/** Old layouts acquire the native sidebar beside the chat without moving existing panels. */
export function includeNativeSidebar(tree: Layout): Layout {
  if (leaves(tree).some(leaf => leaf.kind === "tabs" && leaf.tabs.includes(NATIVE_SIDEBAR))) return tree;
  const group = leaves(tree).findLast(leaf => leaf.kind === "tabs");
  if (leaves(tree).length >= 12 && group?.kind === "tabs") return replace(tree, group.id, { ...group, tabs: [...group.tabs, NATIVE_SIDEBAR] });
  const ids = new Set<string>();
  function collect(node: Layout) { ids.add(node.id); if (node.kind === "split") { collect(node.first); collect(node.second); } }
  collect(tree);
  function unique(base: string) { let id = base, suffix = 0; while (ids.has(id)) id = `${base}-${++suffix}`; ids.add(id); return id; }
  const chat = leaves(tree).find(leaf => leaf.kind === "chat")!;
  return replace(tree, chat.id, { id: unique("native-sidebar-split"), kind: "split", axis: "x", ratio: .7,
    first: chat, second: { id: unique("native-sidebar-region"), kind: "tabs", tabs: [NATIVE_SIDEBAR], active: NATIVE_SIDEBAR } });
}
export function placements(tree: Layout, rect: Rect): Placement[] {
  const result: Placement[] = [{ node: tree, rect }];
  if (tree.kind !== "split") return result;
  const horizontal = tree.axis === "x", extent = horizontal ? rect.width : rect.height;
  const gap = extent >= 3 ? 1 : 0;
  const first = Math.round(Math.max(0, extent - gap) * clampRatio(tree.ratio));
  const a = { ...rect, [horizontal ? "width" : "height"]: first };
  const b = { ...rect, [horizontal ? "x" : "y"]: (horizontal ? rect.x : rect.y) + first + gap,
    [horizontal ? "width" : "height"]: extent - first - gap };
  return [...result, ...placements(tree.first, a), ...placements(tree.second, b)];
}
export function presets(panelIDs: string[], width = 150, oldWidth = 42): Template[] {
  const native = panelIDs.includes(NATIVE_SIDEBAR);
  const ids = panelIDs.filter(id => id !== NATIVE_SIDEBAR);
  const tabs: Leaf = { id: "panels", kind: "tabs", tabs: [...ids], active: ids[0] };
  const allTabs: Leaf = { ...tabs, tabs: [...panelIDs], active: panelIDs[0] };
  const chat: Leaf = { id: "chat", kind: "chat" };
  const ratio = clampRatio(oldWidth / Math.max(width, 60));
  const split = (first: Layout, second: Layout, axis: "x" | "y", fraction: number): Layout => ({ id: "root", kind: "split", axis, ratio: fraction, first, second });
  const separate: Layout = { id: "groups", kind: "split", axis: "y", ratio: .5,
    first: { ...tabs, tabs: ids.slice(0, 1) }, second: { id: "other", kind: "tabs", tabs: ids.slice(1), active: ids[1] } };
  return [
    { id: "default", name: native ? "3 columnas" : "2 columnas", layout: split(tabs, chat, "x", ratio) },
    { id: "right", name: "Paneles a la derecha", layout: split(chat, allTabs, "x", 1 - ratio) },
    { id: "stack", name: "Paneles apilados", layout: split(separate, chat, "x", ratio) },
    { id: "bottom", name: native ? "Paneles a la derecha y abajo" : "Paneles abajo", layout: split(chat, tabs, "y", .7) },
    { id: "sides", name: native ? "4 columnas" : "3 columnas", layout: split({ ...tabs, tabs: ids.slice(0, 1) },
      { id: "right-split", kind: "split", axis: "x", ratio: .72, first: chat, second: { id: "other", kind: "tabs", tabs: ids.slice(1), active: ids[1] } }, "x", .22) },
    { id: "left", name: "Paneles a la izquierda", layout: split(allTabs, chat, "x", ratio) },
  ].map(item => clone({ ...item, kind: "predefined" as const, layout: native && item.id !== "left" && item.id !== "right" ? includeNativeSidebar(item.layout) : item.layout }));
}
const legacyPresetNames: Record<string, string[]> = {
  default: ["Actual · pestañas a la izquierda", "Pestañas a la izquierda · nativa a la derecha"],
  right: ["Pestañas a la derecha", "Chat · nativa · pestañas a la derecha"],
  stack: ["Paneles apilados a la izquierda", "Apilados a la izquierda · nativa a la derecha"],
  bottom: ["Paneles debajo del chat", "Chat y nativa arriba · pestañas abajo"],
  sides: ["Paneles a ambos lados", "Paneles separados · chat y nativa al centro"],
};
const layoutShape = (node: Layout): unknown => node.kind === "split" ? [node.axis, layoutShape(node.first), layoutShape(node.second)]
  : node.kind === "chat" ? "chat" : ["tabs", ...node.tabs];
export function isPredefined(template: Template, choices: Template[]): boolean {
  const preset = choices.find(item => item.id === template.id);
  if (!preset || template.kind === "custom") return false;
  if (template.kind === "predefined") return true;
  return (template.name === preset.name || legacyPresetNames[template.id]?.includes(template.name)) === true
    && JSON.stringify(layoutShape(template.layout)) === JSON.stringify(layoutShape(preset.layout));
}
/** Upgrade old libraries without inferring template type or selection from name suffixes. */
export function normalizeLibrary(library: Library, choices: Template[]): Library {
  const templates: Template[] = choices.map(preset => {
    const old = library.templates.find(item => item.id === preset.id && isPredefined(item, choices));
    const compatible = old && JSON.stringify(layoutShape(old.layout)) === JSON.stringify(layoutShape(preset.layout));
    return { ...(compatible ? old : clone(preset)), name: preset.name, kind: "predefined" };
  });
  const ids = new Set([...templates.map(item => item.id), ...library.templates.map(item => item.id)]);
  let selected = library.selected;
  for (const old of library.templates) {
    if (isPredefined(old, choices)) continue;
    let id = old.id;
    if (choices.some(preset => preset.id === id)) {
      const base = `custom-${id}`; id = base; let suffix = 0;
      while (ids.has(id)) id = `${base}-${++suffix}`;
    }
    ids.add(id);
    if (selected === old.id) selected = id;
    const generatedBase = old.name.endsWith(" · personalizada") ? old.name.slice(0, -" · personalizada".length) : undefined;
    const generatedName = !old.kind && generatedBase !== undefined
      && [...legacyPresetNames.default, "3 columnas", "2 columnas"].includes(generatedBase);
    templates.push({ ...old, id, name: generatedName ? "Mi plantilla" : old.name, kind: "custom" });
  }
  return { templates, selected: templates.some(item => item.id === selected) ? selected : "default" };
}
/** Refresh recognizable legacy labels without renaming personal templates or changing layout.
 * Ratios, active tabs and region IDs may vary without changing the meaning of the label.
 */
export function refreshPresetName(template: Template, choices: Template[]): Template {
  const preset = choices.find(item => item.id === template.id);
  if (!preset || !legacyPresetNames[template.id]?.includes(template.name)) return template;
  return JSON.stringify(layoutShape(template.layout)) === JSON.stringify(layoutShape(preset.layout)) ? { ...template, name: preset.name } : template;
}
/** Bound depth/counts and reject duplicate regions/panels or missing/duplicated chat. */
export function validLayout(value: unknown): value is Layout {
  let chats = 0, count = 0;
  const regions = new Set<string>(), panels = new Set<string>();
  function visit(node: any, depth: number): boolean {
    if (!node || depth > 12 || ++count > 23 || typeof node.id !== "string" || !node.id || regions.has(node.id)) return false;
    regions.add(node.id);
    if (node.kind === "chat") { chats++; return true; }
    if (node.kind === "split") return (node.axis === "x" || node.axis === "y") && Number.isFinite(node.ratio) && node.ratio >= .1 && node.ratio <= .9 && visit(node.first, depth + 1) && visit(node.second, depth + 1);
    if (node.kind !== "tabs" || !Array.isArray(node.tabs) || node.tabs.length > 100 || (node.active !== undefined && typeof node.active !== "string")) return false;
    return node.tabs.every((id: unknown) => { if (typeof id !== "string" || !id || panels.has(id)) return false; panels.add(id); return true; });
  }
  return visit(value, 0) && chats === 1;
}
export function resolveTemplate(settings: LayoutSettings, project: string, fallback: Template): Template {
  const local = settings.projects[project];
  const localTemplate = local?.templates.find(item => item.id === local.selected && validLayout(item.layout));
  return localTemplate ?? settings.global.templates.find(item => item.id === settings.global.selected && validLayout(item.layout)) ?? fallback;
}
