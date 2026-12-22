import type { Context } from "@opencode/plugin/tui/context";
import type { BoxRenderable, InputRenderable, MouseEvent, ScrollBoxRenderable } from "@opentui/core";
import { createMemo, createSignal, For, onCleanup, Show } from "solid-js";
import { activate, clone, divide, leaves, moveTab, newID, normalizeLibrary, parentSplit, placements, removeRegion, resize,
  type Edge, type Layout, type LayoutSettings, type Library, type Rect, type Template } from "./layout.ts";

export function LayoutEditor(props: {
  context: Context; settings: LayoutSettings; project: string; initial: Template; presets: Template[];
  migrationPending?: { global: boolean; project: boolean };
  panels: { id: string; title: string }[]; preview: (layout: Layout | undefined) => void;
  save: (settings: LayoutSettings, scope: "global" | "project") => Promise<void>; close: () => void;
}) {
  const context = props.context;
  const initialSettings = clone(props.settings);
  initialSettings.global = normalizeLibrary(initialSettings.global, props.presets);
  for (const key of Object.keys(initialSettings.projects)) {
    if (initialSettings.projects[key].templates.length) initialSettings.projects[key] = normalizeLibrary(initialSettings.projects[key], props.presets);
  }
  const originalSettings = JSON.stringify(initialSettings);
  const localMigration = { global: JSON.stringify(initialSettings.global) !== JSON.stringify(props.settings.global),
    project: JSON.stringify(initialSettings.projects[props.project]) !== JSON.stringify(props.settings.projects[props.project]) };
  const [working, setWorking] = createSignal(initialSettings);
  const [scope, setScope] = createSignal<"global" | "project">(props.settings.projects[props.project]?.templates.length ? "project" : "global");
  const [tree, setTree] = createSignal(clone(props.initial.layout));
  const [selection, select] = createSignal(leaves(tree())[0].id);
  const [moving, setMoving] = createSignal<string>();
  const [naming, setNaming] = createSignal(false);
  const [name, setName] = createSignal(props.initial.name);
  const [busy, setBusy] = createSignal(false);
  const [message, setMessage] = createSignal("");
  const [menu, setMenu] = createSignal<"templates" | "presets" | "scope">();
  const [menuIndex, setMenuIndex] = createSignal(0);
  const [help, setHelp] = createSignal(false);
  const [size, setSize] = createSignal({ width: 70, height: 15 });
  const [terminalHeight, setTerminalHeight] = createSignal(context.renderer.height);
  const events = context.renderer as unknown as { on: (name: string, listener: () => void) => void; off: (name: string, listener: () => void) => void };
  const resized = () => setTerminalHeight(context.renderer.height);
  events.on("resize", resized); onCleanup(() => events.off("resize", resized));
  let root: BoxRenderable | undefined, canvas: BoxRenderable | undefined, input: InputRenderable | undefined;
  let selector: ScrollBoxRenderable | undefined;
  let nameTimer: ReturnType<typeof setTimeout> | undefined;
  onCleanup(() => clearTimeout(nameTimer));
  let dragged: string | undefined;
  const color = () => context.theme.text.base;
  const accent = () => context.themeMode === "light" ? "#005FB8" : "#75BEFF";
  const library = (): Library => scope() === "global" ? working().global : working().projects[props.project] ?? { templates: [], selected: "" };
  const selectedTemplate = () => library().templates.find(item => item.id === library().selected);
  const predefined = () => selectedTemplate()?.kind === "predefined";
  const layoutEdited = () => JSON.stringify(selectedTemplate()?.layout) !== JSON.stringify(tree()) || selectedTemplate()?.name !== name();
  const unsaved = () => layoutEdited() || JSON.stringify(working()) !== originalSettings || localMigration[scope()] || !!props.migrationPending?.[scope()];
  const title = (id: string) => props.panels.find(panel => panel.id === id)?.title ?? id;
  const regions = createMemo(() => placements(tree(), { x: 0, y: 0, ...size() }));
  const selected = () => regions().find(item => item.node.id === selection())?.node;
  function change(value: Layout) { if (busy()) return; setTree(value); props.preview(value); }
  function writeLibrary(value: Library) {
    setWorking(current => scope() === "global" ? { ...current, global: value }
      : { ...current, projects: { ...current.projects, [props.project]: value } });
  }
  function checkpoint() {
    const lib = library(), template = selectedTemplate();
    if (template && !layoutEdited()) return;
    const id = template && !predefined() ? template.id : newID();
    const item: Template = { id, name: predefined() && name() === template?.name ? "Mi plantilla" : name().trim() || "Mi plantilla", layout: clone(tree()), kind: "custom" };
    writeLibrary({ templates: [...lib.templates.filter(t => t.id !== id), item], selected: id });
    setName(item.name);
  }
  function load(item: Template) {
    setNaming(false); clearTimeout(nameTimer);
    setName(item.name); change(clone(item.layout)); select(leaves(item.layout)[0].id); setMoving(undefined);
  }
  function switchScope() {
    checkpoint(); setScope(scope() === "global" ? "project" : "global");
    if (scope() === "project" && !library().templates.length) writeLibrary(clone(working().global));
    const lib = library(); load(lib.templates.find(t => t.id === lib.selected) ?? props.presets[0]);
  }
  function chooseTemplate(id: string) {
    checkpoint();
    const lib = library(), item = lib.templates.find(t => t.id === id);
    if (!item) return;
    writeLibrary({ ...lib, selected: id }); load(item);
  }
  function create(duplicate: boolean) {
    checkpoint();
    const item: Template = { id: newID(), name: duplicate ? `${name()} (copia)` : "Mi plantilla",
      layout: clone(duplicate ? tree() : props.presets[0].layout), kind: "custom" };
    const lib = library(); writeLibrary({ templates: [...lib.templates, item], selected: item.id }); load(item);
    rename();
  }
  function erase() {
    const lib = library();
    if (predefined()) { setMessage("Las plantillas predefinidas se conservan. Puedes duplicarlas."); return; }
    const templates = lib.templates.filter(t => t.id !== lib.selected);
    writeLibrary({ templates, selected: "default" }); load(templates.find(t => t.id === "default") ?? props.presets[0]);
    setMessage("Plantilla eliminada de la vista previa. Guardar confirma; Cancelar la recupera.");
  }
  function inherit() {
    if (scope() !== "project") return;
    setWorking(value => { const projects = { ...value.projects }; delete projects[props.project]; return { ...value, projects }; });
    setScope("global");
    const lib = library(); load(lib.templates.find(t => t.id === lib.selected) ?? props.presets[0]);
    setMessage("Este proyecto volverá a usar la plantilla global al guardar.");
  }
  function rename() {
    if (predefined()) return;
    setMenu(undefined);
    setNaming(true); clearTimeout(nameTimer);
    nameTimer = setTimeout(() => { if (input && !input.isDestroyed) input.focus(); }, 0);
  }
  function cycle(step: number) {
    const nodes = leaves(tree()), index = nodes.findIndex(node => node.id === selection());
    select(nodes[(index + step + nodes.length) % nodes.length].id);
  }
  function split(axis: "x" | "y") { change(divide(tree(), selection(), axis)); }
  function adjust(axis: "x" | "y", amount: number) {
    const node = selected();
    const parent = node?.kind === "split" && node.axis === axis ? node : parentSplit(tree(), selection(), axis);
    if (parent) change(resize(tree(), parent.id, parent.ratio + amount));
  }
  function move(edge: Edge = "center") {
    if (!moving()) return;
    if (selected()?.kind === "chat" && edge === "center") { setMessage("Usa una dirección para colocar el panel junto al chat."); return; }
    change(moveTab(tree(), moving()!, selection(), edge)); setMoving(undefined);
  }
  function mark() {
    const node = selected();
    if (node?.kind === "tabs" && node.tabs.length) setMoving(node.active && node.tabs.includes(node.active) ? node.active : node.tabs[0]);
  }
  function edgeAt(rect: Rect, x: number, y: number): Edge {
    const dx = (x - rect.x) / Math.max(1, rect.width), dy = (y - rect.y) / Math.max(1, rect.height);
    if (dx < .23) return "left"; if (dx > .77) return "right";
    if (dy < .25) return "top"; if (dy > .75) return "bottom";
    return "center";
  }
  function drop(event: MouseEvent) {
    if (!dragged || !canvas) return;
    const x = event.x - canvas.x, y = event.y - canvas.y;
    const target = regions().find(({ node, rect }) => node.kind !== "split" && x >= rect.x && x < rect.x + rect.width && y >= rect.y && y < rect.y + rect.height);
    if (target) {
      const edge = edgeAt(target.rect, x, y);
      if (edge === "center" && target.node.kind === "chat") setMessage("Suelta en un borde del chat para crear una división.");
      else change(moveTab(tree(), dragged, target.node.id, edge));
    }
    dragged = undefined; setMoving(undefined);
  }
  async function commit() {
    if (busy()) return;
    checkpoint(); setBusy(true);
    try { await props.save(clone(working()), scope()); props.close(); }
    catch (failure) { setMessage(`No se pudo guardar: ${String(failure)}`); setBusy(false); }
  }
  const cancel = () => { if (!busy()) props.close(); };
  function emptyRegion() {
    const node = selected();
    if (node?.kind !== "tabs" || node.tabs.length) return;
    const next = removeRegion(tree(), node.id); change(next); select(leaves(next)[0].id);
  }
  function openMenu(value: "templates" | "presets" | "scope") {
    if (value !== "scope" && layoutEdited()) checkpoint();
    setMenu(previous => previous === value ? undefined : value);
    const entries = options(), selected = entries.findIndex(item => item.selected);
    setMenuIndex(selected >= 0 ? selected : Math.max(0, entries.findIndex(item => item.run)));
    setHelp(false); setNaming(false); root?.focus();
  }
  function options(): Array<{ title: string; run?: () => void; selected?: boolean; heading?: boolean }> {
    const entry = (item: Template) => ({ title: item.name, selected: item.id === library().selected, run: () => chooseTemplate(item.id) });
    if (menu() === "presets") return library().templates.filter(item => item.kind === "predefined").map(entry);
    if (menu() === "scope") return [
      { title: "Global", run: () => { if (scope() !== "global") switchScope(); } },
      { title: "Proyecto", run: () => { if (scope() !== "project") switchScope(); } },
      ...(scope() === "project" ? [{ title: "Heredar global", run: inherit }] : []),
    ];
    const custom = library().templates.filter(item => item.kind === "custom");
    return [
      { title: "Predefinidas", heading: true }, ...library().templates.filter(item => item.kind === "predefined").map(entry),
      { title: "Personalizadas", heading: true }, ...custom.map(entry),
      ...(!custom.length ? [{ title: "  Ninguna todavía" }] : []),
    ];
  }
  function pick(index: number) { const item = options()[index]; if (!item?.run) return; setMenu(undefined); item.run(); }
  function revealOption() {
    if (!selector || selector.isDestroyed || selector.viewport.height < 1) return;
    const index = menuIndex();
    if (index < selector.scrollTop) selector.scrollTop = index;
    else if (index >= selector.scrollTop + selector.viewport.height) selector.scrollTop = index - selector.viewport.height + 1;
  }
  function escape() {
    if (menu()) { setMenu(undefined); return; }
    if (help()) { setHelp(false); return; }
    if (naming()) { setNaming(false); root?.focus(); return; }
    cancel();
  }
  // Work only on private copies; closing by Escape, dialog dismissal or unload rolls back.
  onCleanup(() => props.preview(undefined));
  // The normalized library keeps the selected ID even when a legacy custom ID was migrated.
  const initialLibrary = library();
  const initialItem = initialLibrary.templates.find(t => t.id === initialLibrary.selected);
  if (initialItem) load(initialItem);
  else {
    const item: Template = { ...clone(props.initial), id: newID(), kind: "custom" };
    writeLibrary({ templates: [...initialLibrary.templates, item], selected: item.id });
  }
  context.keymap.layer(() => ({ mode: "modal", priority: 100,
    commands: [
      { bind: "escape", run: escape },
      { bind: "ctrl+s", run: commit },
      { bind: "?", enabled: () => !naming() && !busy(), run: () => { setHelp(value => !value); setMenu(undefined); } },
      ...[
        ["c", () => create(false)], ["d", () => create(true)], ["n", rename], ["delete", erase],
      ].map(([bind, run]) => ({ bind: bind as string, enabled: () => menu() === "templates" && !busy()
        && ((bind !== "n" && bind !== "delete") || !predefined()),
        run: () => { setMenu(undefined); (run as () => void)(); } })),
      ...["up", "down", "return"].map(bind => ({ bind, enabled: () => !!menu() && !busy(), run: () => {
        if (bind === "return") { pick(menuIndex()); return; }
        const entries = options(); let index = menuIndex();
        for (let step = 0; step < entries.length; step++) {
          index = (index + (bind === "up" ? -1 : 1) + entries.length) % entries.length;
          if (entries[index].run) break;
        }
        setMenuIndex(index);
        revealOption();
      } })),
      ...[
        ["tab", () => cycle(1)], ["shift+tab", () => cycle(-1)], ["g", switchScope],
        ["c", () => create(false)], ["d", () => create(true)], ["delete", erase], ["n", rename],
        ["i", inherit], ["backspace", emptyRegion], ["b", () => openMenu("presets")],
        ["x", () => split("x")], ["y", () => split("y")], ["m", mark], ["return", () => move()],
        ["left", () => adjust("x", -.02)], ["right", () => adjust("x", .02)],
        ["up", () => adjust("y", -.02)], ["down", () => adjust("y", .02)],
        ["shift+left", () => move("left")], ["shift+right", () => move("right")],
        ["shift+up", () => move("top")], ["shift+down", () => move("bottom")],
        ["t", () => openMenu("templates")],
        ["p", () => { const node = selected(); if (node?.kind === "tabs" && node.tabs.length) { const i = node.tabs.indexOf(node.active ?? ""); change(activate(tree(), node.tabs[(i + 1) % node.tabs.length])); } }],
      ].map(([bind, run]) => ({ bind: bind as string, run: run as () => void, enabled: () => !naming() && !busy() && !menu() && !help()
        && ((bind !== "n" && bind !== "delete") || !predefined()) })),
    ],
  }));
  const timer = setTimeout(() => root?.focus(), 0); onCleanup(() => clearTimeout(timer));
  function Button(button: { label: string; action: () => void; id?: string }) {
    return <text id={button.id} selectable={false} truncate wrapMode="none" fg={color()} onMouseUp={event => { event.stopPropagation(); if (event.button === 0 && !busy()) button.action(); }}>[{button.label}]</text>;
  }
  return <box ref={value => { root = value; }} focusable padding={1} minHeight={0} height={Math.max(8, terminalHeight() - 4)}>
    <box height={1} flexShrink={0} flexDirection="row" gap={2}>
      <box flexGrow={1} minWidth={0}><Show when={naming()} fallback={<Button id="layout-template-menu" label={"Plantilla: " + name() + " ▾"} action={() => openMenu("templates")} />}>
        <input ref={value => { input = value; }} value={name()} onInput={setName} onSubmit={() => { setNaming(false); root?.focus(); }} />
      </Show></box>
      <Button label={scope() === "global" ? "Global ▾" : "Proyecto ▾"} action={() => openMenu("scope")} />
      <Button id="layout-help" label="?" action={() => { setHelp(value => !value); setMenu(undefined); }} />
    </box>
    <box height={1} flexShrink={0} flexDirection="row" gap={2}><Button id="layout-presets" label="Prediseños ▾" action={() => openMenu("presets")} />
      <text id="layout-template-status" fg={context.theme.text.muted} truncate wrapMode="none">[{predefined() && !layoutEdited() ? "Predefinida" : "Personalizada"}]{unsaved() ? " [Sin guardar]" : ""}</text>
    </box>
    <box flexGrow={1} minHeight={0}>
      <box flexDirection="row" height="100%" width="100%" gap={1} minHeight={0}>
    <box id="layout-editor-canvas" ref={value => { canvas = value; setSize({ width: value.width || 70, height: value.height || 15 }); }}
      flexGrow={1} height="100%" minWidth={0} minHeight={0}
      onSizeChange={function () { setSize({ width: this.width, height: this.height }); }}>
      <For each={regions().filter(item => item.node.kind !== "split").map(item => item.node.id)}>{id => {
        const item = { get node() { return regions().find(item => item.node.id === id)!.node; }, get rect() { return regions().find(item => item.node.id === id)!.rect; } };
        return <box position="absolute"
        left={item.rect.x} top={item.rect.y} width={item.rect.width} height={item.rect.height}
        border borderStyle="single" borderColor={selection() === item.node.id ? accent() : context.theme.text.muted}
        overflow="hidden" onMouseDown={() => { select(item.node.id); setNaming(false); root?.focus(); }}>
        <Show when={item.node.kind === "chat"}><text fg={color()}>Chat</text></Show>
        <Show when={item.node.kind === "tabs"}>
          <box flexDirection="row" flexWrap="wrap" gap={1}><For each={(item.node as Extract<Layout, {kind: "tabs"}>).tabs}>{id => <text selectable={false}
            fg={(item.node as Extract<Layout, {kind: "tabs"}>).active === id ? accent() : color()}
            onMouseDown={event => { event.stopPropagation(); if (event.button !== 0) return; select(item.node.id); change(activate(tree(), id)); dragged = id; setMoving(id); }}
            onMouseDragEnd={drop} onMouseUp={() => { dragged = undefined; setMoving(undefined); }}>[{title(id)}]</text>}</For>
            <Show when={!(item.node as Extract<Layout, {kind: "tabs"}>).tabs.length}><text fg={context.theme.text.muted}>Vacío</text></Show></box>
        </Show>
      </box>; }}</For>
      <For each={regions().filter(item => item.node.kind === "split").map(item => item.node.id)}>{id => {
        const item = () => regions().find(item => item.node.id === id)!;
        const node = () => item().node as Extract<Layout, {kind: "split"}>;
        const first = () => regions().find(entry => entry.node.id === node().first.id)!.rect;
        const drag = (event: MouseEvent) => { event.stopPropagation(); if (!canvas) return;
          const extent = (node().axis === "x" ? item().rect.width : item().rect.height) - 1;
          const offset = node().axis === "x" ? event.x - canvas.x - item().rect.x : event.y - canvas.y - item().rect.y;
          change(resize(tree(), node().id, offset / Math.max(1, extent)));
        };
        return <box position="absolute" left={node().axis === "x" ? first().x + first().width : item().rect.x}
          top={node().axis === "y" ? first().y + first().height : item().rect.y}
          width={node().axis === "x" ? 1 : item().rect.width} height={node().axis === "y" ? 1 : item().rect.height}
          backgroundColor={context.theme.text.muted} onMouseDown={event => { event.stopPropagation(); select(node().id); root?.focus(); }} onMouseDrag={drag} />;
      }}</For>
    </box>

        <box width={18} flexShrink={0} minHeight={0}>
          <text height={1} flexShrink={0} fg={context.theme.text.muted}>Paneles</text>
          <scrollbox flexGrow={1} minHeight={0}><For each={props.panels}>{panel => <text selectable={false} truncate wrapMode="none"
            fg={selected()?.kind === "tabs" && (selected() as Extract<Layout, {kind: "tabs"}>).tabs.includes(panel.id) ? accent() : color()}
            onMouseDown={event => { if (event.button !== 0 || busy()) return; event.stopPropagation();
              const owner = leaves(tree()).find(leaf => leaf.kind === "tabs" && leaf.tabs.includes(panel.id));
              if (owner) { select(owner.id); change(activate(tree(), panel.id)); }
              dragged = panel.id; setMoving(panel.id); root?.focus();
            }} onMouseDragEnd={drop} onMouseUp={() => { dragged = undefined; setMoving(undefined); }}>{panel.title}</text>}</For></scrollbox>
        </box>
      </box>
      <Show when={help()}><box id="layout-help-content" position="absolute" width="100%" height="100%" backgroundColor={context.themeMode === "light" ? "#F5F5F5" : "#202020"} zIndex={20}>
        <text height={1} flexShrink={0} fg={color()}><b>Ayuda · distribución</b></text>
        <scrollbox flexGrow={1} minHeight={0}><text fg={context.theme.text.muted} wrapMode="word">{[
          "Arrastra un panel o una pestaña al centro para agrupar; a un borde para dividir. Arrastra los separadores para redimensionar.",
          "Tab / Mayús+Tab: seleccionar región. X / Y: dividir en columnas / filas. Flechas: ajustar proporción. P: cambiar pestaña.",
          "M, Tab, Enter: mover a pestañas. M, Tab, Mayús+flecha: mover al borde. Retroceso: quitar región vacía.",
          "T: selector de plantillas. B: prediseños. G: cambiar ámbito. I: heredar global. C / D / Supr / N: crear / duplicar / eliminar / renombrar.",
          "Plantillas: Predefinidas y Personalizadas son grupos; Acciones contiene los botones. [Seleccionada] identifica la plantilla en edición; el color del cursor solo indica navegación.",
          "Predefinida / Personalizada y Sin guardar son indicadores separados del nombre. Editar una predefinida crea una personalizada al guardar.",
          "Selectores: ↑ / ↓ y Enter omiten las cabeceras. Nombre: Enter termina de editar. Esc cierra primero la ayuda, el selector o la edición de nombre.",
          "Guardar confirma todo el borrador. Cancelar lo descarta. Ctrl+S guarda; Esc cancela desde el lienzo. ? abre y cierra esta ayuda.",
        ].join("\n\n")}</text></scrollbox>
      </box></Show>
      <Show when={menu()}><box id="layout-selector" position="absolute" width="100%" height="100%" backgroundColor={context.themeMode === "light" ? "#F5F5F5" : "#202020"} zIndex={10}>
        <text height={1} flexShrink={0} fg={color()}><b>{menu() === "templates" ? "Plantillas" : menu() === "presets" ? "Prediseños" : "Ámbito"}</b></text>
        <scrollbox ref={value => { selector = value; }} onSizeChange={revealOption} flexGrow={1} minHeight={0}><For each={options()}>{(option, index) => <text height={1} flexShrink={0} selectable={false} truncate wrapMode="none"
          fg={!option.run ? context.theme.text.muted : index() === menuIndex() ? accent() : color()}
          onMouseUp={event => { if (event.button === 0 && !busy() && option.run) pick(index()); }}>
          <Show when={option.heading} fallback={<>{option.run ? index() === menuIndex() ? "› " : "  " : ""}{option.selected ? "[Seleccionada] " : ""}{option.title}</>}><b>{option.title}</b></Show>
        </text>}</For></scrollbox>
        <Show when={menu() === "templates"}><box height={2} flexShrink={0}>
          <text height={1} fg={context.theme.text.muted}><b>Acciones</b></text>
          <box height={1} flexDirection="row" gap={2}><Button label="Crear (C)" action={() => { setMenu(undefined); create(false); }} />
            <Button label="Duplicar (D)" action={() => { setMenu(undefined); create(true); }} />
            <Show when={!predefined()}><Button label="Renombrar (N)" action={rename} /><Button label="Eliminar (Supr)" action={() => { setMenu(undefined); erase(); }} /></Show>
          </box>
        </box></Show>
      </box></Show>
    </box>
    <box height={2} flexShrink={0} visible={!menu() && !help()}>
      <text fg={context.theme.text.muted} truncate wrapMode="none">{selected()?.kind === "chat" ? "Chat" : selected()?.kind === "split" ? "Separador · " + Math.round((selected() as Extract<Layout, {kind: "split"}>).ratio * 100) + " %" : selected()?.kind === "tabs" && (selected() as Extract<Layout, {kind: "tabs"}>).tabs.length ? "Pestañas · " + (selected() as Extract<Layout, {kind: "tabs"}>).tabs.map(title).join(", ") : "Región vacía"}</text>
      <box flexDirection="row" gap={2}>
        <Show when={selected()?.kind !== "split" && leaves(tree()).length < 12}><Button label="Columnas" action={() => split("x")} /><Button label="Filas" action={() => split("y")} /></Show>
        <Show when={selected()?.kind === "tabs" && !!(selected() as Extract<Layout, {kind: "tabs"}>).tabs.length}><Button label="Mover pestaña" action={mark} /></Show>
        <Show when={selected()?.kind === "tabs" && !(selected() as Extract<Layout, {kind: "tabs"}>).tabs.length}><Button label="Quitar región" action={emptyRegion} /></Show>
        <Show when={selected()?.kind === "split"}><Button label="−" action={() => { const node = selected(); if (node?.kind === "split") change(resize(tree(), node.id, node.ratio - .02)); }} /><Button label="+" action={() => { const node = selected(); if (node?.kind === "split") change(resize(tree(), node.id, node.ratio + .02)); }} /><Button label="50 %" action={() => change(resize(tree(), selection(), .5))} /></Show>
        <Show when={moving()}><Button label="Agrupar aquí" action={() => move()} /></Show>
      </box>
    </box>
    <text height={1} flexShrink={0} truncate wrapMode="none" fg={context.theme.text.muted}>{moving() ? "Mover " + title(moving()!) + ": elige destino" : message()}</text>
    <box height={1} flexShrink={0} flexDirection="row" gap={3}><Button label={busy() ? "Guardando…" : "Guardar (Ctrl+S)"} action={() => { void commit(); }} />
      <Button label="Cancelar (Esc)" action={cancel} /></box>
  </box>;
}
