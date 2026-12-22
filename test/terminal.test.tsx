/** Optional native terminal checks: Bun + the pinned peer dependencies, Solid preload enabled. */
import { test, expect } from "bun:test";
import { BoxRenderable, TextRenderable, TextareaRenderable } from "@opentui/core";
import { createTestRenderer } from "@opentui/core/testing";
import { render } from "@opentui/solid";
import { createSignal, onCleanup, Show } from "solid-js";
import { createStore, produce } from "solid-js/store";
import type { Context } from "@opencode/plugin/tui/context";
import { LayoutEditor } from "../layout-editor.tsx";
import { dockLayout } from "../docking.ts";
import { clone, leaves, moveTab, NATIVE_SIDEBAR, placements, presets, type Layout, type LayoutSettings } from "../layout.ts";
import manager from "../tui.tsx";
import { getPanelRegistry } from "../registry.ts";
import { activityFixture } from "../../session-info/test/fixture.ts";
import { getDocumentRegistry } from "../../shared/documents.ts";

test("el adaptador coloca el chat, entrega clics y restaura exactamente su tamaño proporcional", async () => {
  const terminal = await createTestRenderer({ width: 120, height: 40 });
  try {
    const frame = new BoxRenderable(terminal.renderer, { id: "frame", width: "100%", height: "100%" });
    const native = new BoxRenderable(terminal.renderer, { id: "native", width: "100%", height: "100%", flexGrow: 1 });
    native.add(new BoxRenderable(terminal.renderer, { id: "session-pane", width: "100%", height: "100%" }));
    let clicks = 0; native.onMouseDown = () => { clicks++; };
    const own = new BoxRenderable(terminal.renderer, { id: "own", width: "100%", height: "100%", shouldFill: false });
    native.add(new TextRenderable(terminal.renderer, { content: "Chat nativo" }));
    frame.add(native); frame.add(own); terminal.renderer.root.add(frame);
    await terminal.renderOnce();
    const priorWidth = native.getWidth(), priorHeight = native.getHeight(), priorShrink = native.getFlexShrink();
    const dock = dockLayout(own, "2.6.4"); expect(dock.applied).toBe(true);
    dock.place({ x: 30, y: 10, width: 90, height: 30 }); await terminal.renderOnce();
    expect([native.x, native.y, native.width, native.height]).toEqual([30, 10, 90, 30]);
    await terminal.mockMouse.click(50, 20); expect(clicks).toBe(1);
    dock.restore(); dock.restore(); await terminal.renderOnce();
    expect(native.getWidth()).toEqual(priorWidth); expect(native.getHeight()).toEqual(priorHeight);
    expect(native.getFlexShrink()).toBe(priorShrink);
    expect(frame.getFlexDirection()).toBe(0);
    terminal.resize(160, 50); await terminal.renderOnce(); expect(native.width).toBe(160);
  } finally { await terminal.dispose(); }
});

async function editor(width = 130, height = 50, native = false) {
  const terminal = await createTestRenderer({ width, height });
  const ids = native ? ["projects", "files", NATIVE_SIDEBAR] : ["projects", "files"];
  const original: LayoutSettings = { global: { templates: presets(ids, 130), selected: "default" }, projects: {} };
  let preview: Layout | undefined, saved: LayoutSettings | undefined, closes = 0;
  let layer: any;
  const context = {
    renderer: terminal.renderer, theme: { text: { base: "#eeeeee", muted: "#888888" } }, themeMode: "dark",
    keymap: { layer: (factory: any) => { layer = factory; onCleanup(() => { layer = undefined; }); } },
  } as unknown as Context;
  const key = (event: any) => {
    const bind = `${event.ctrl ? "ctrl+" : ""}${event.shift ? "shift+" : ""}${event.name}`;
    const command = layer?.().commands.find((command: any) => command.bind === bind && (!command.enabled || command.enabled()));
    if (command) { event.preventDefault(); command.run(); }
  };
  terminal.renderer.keyInput.on("keypress", key);
  await render(() => <LayoutEditor context={context} settings={original} project="project-A" initial={original.global.templates[0]}
    presets={presets(ids, 130)} panels={[{ id: "projects", title: "Proyectos" }, { id: "files", title: "Archivos" }, ...(native ? [{id:NATIVE_SIDEBAR,title:"Barra nativa"}] : [])]}
    preview={value => { preview = value; }} save={async value => { saved = value; }} close={() => { closes++; }} />, terminal.renderer);
  await terminal.renderOnce(); await new Promise(resolve => setTimeout(resolve, 5));
  return { terminal, original, get preview() { return preview; }, get saved() { return saved; }, get closes() { return closes; },
    command: async (bind: string) => { await layer().commands.find((command: any) => command.bind === bind).run(); await terminal.renderOnce(); } };
}
test("teclado: dividir, redimensionar y cancelar no escribe en el almacenamiento", async () => {
  const e = await editor(), before = clone(e.original);
  try {
    await e.terminal.mockInput.pressKeys(["x"]); await e.terminal.renderOnce();
    expect(leaves(e.preview!).length).toBe(3);
    await e.terminal.mockInput.pressKeys(["ARROW_RIGHT"]); await e.terminal.renderOnce();
    expect(e.preview!.kind === "split").toBe(true);
    expect(e.saved).toBeUndefined(); expect(e.original).toEqual(before);
    await e.terminal.mockInput.pressKeys(["ESCAPE"]); await new Promise(resolve => setTimeout(resolve, 50)); expect(e.closes).toBe(1);
    expect(e.terminal.captureCharFrame()).toContain("Guardar");
  } finally { await e.terminal.dispose(); }
  expect(e.preview).toBeUndefined();
});
test("guardar una edición del predeterminado crea una plantilla y conserva el original", async () => {
  const e = await editor();
  try {
    await e.command("y"); await e.command("ctrl+s");
    expect(e.saved!.global.selected).not.toBe("default");
    expect(e.saved!.global.templates.find(item => item.id === "default")).toEqual(e.original.global.templates[0]);
    expect(e.saved!.projects).toEqual({}); expect(e.closes).toBe(1);
  } finally { await e.terminal.dispose(); }
});
test("el editor guarda la barra nativa agrupada y conserva la predeterminada a la derecha", async () => {
  const e = await editor(130, 50, true);
  try {
    await e.terminal.mockInput.pressKeys(["TAB", "TAB", "m", "TAB", "RETURN"]); await e.terminal.renderOnce();
    const group = leaves(e.preview!).find(node => node.kind === "tabs" && node.tabs.includes(NATIVE_SIDEBAR));
    expect(group?.id).toBe("panels");
    await e.command("ctrl+s");
    const saved = e.saved!.global.templates.find(item => item.id === e.saved!.global.selected)!;
    expect(leaves(saved.layout).find(node => node.kind === "tabs" && node.tabs.includes(NATIVE_SIDEBAR))?.id).toBe("panels");
    expect(e.saved!.global.templates.find(item => item.id === "default")).toEqual(e.original.global.templates[0]);
    expect(e.closes).toBe(1);
  } finally { await e.terminal.dispose(); }
});
test("una plantilla de proyecto conserva la global; duplicar y eliminar quedan en borrador", async () => {
  const e = await editor();
  try {
    await e.command("g"); await e.command("x"); await e.command("ctrl+s");
    expect(e.saved!.global).toEqual(e.original.global);
    const local = e.saved!.projects["project-A"];
    expect(local.selected).not.toBe("default");
    expect(local.templates.some(item => item.id === "default")).toBe(true);
  } finally { await e.terminal.dispose(); }
  const cancelled = await editor();
  try {
    await cancelled.command("d"); await cancelled.command("delete"); await cancelled.command("escape");
    expect(cancelled.saved).toBeUndefined(); expect(cancelled.original.global.templates.length).toBe(6);
  } finally { await cancelled.terminal.dispose(); }
});
test("Guardar y Cancelar permanecen visibles en 80×24 y al redimensionar el editor", async () => {
  const e = await editor(80, 24);
  try {
    let frame = e.terminal.captureCharFrame();
    expect(frame).toContain("Guardar (Ctrl+S)"); expect(frame).toContain("Cancelar (Esc)");
    e.terminal.resize(100, 32); await e.terminal.renderOnce(); await e.terminal.renderOnce();
    frame = e.terminal.captureCharFrame();
    expect(frame).toContain("Guardar (Ctrl+S)"); expect(frame).toContain("Cancelar (Esc)");
  } finally { await e.terminal.dispose(); }
});
test("vista simple: selectores, ayuda y acciones contextuales conservan el borrador", async () => {
  const e = await editor(80, 24);
  try {
    const frame = () => e.terminal.captureCharFrame();
    const canvas = e.terminal.renderer.root.findDescendantById("layout-editor-canvas")!;
    expect(canvas.height).toBeGreaterThanOrEqual(10);
    expect(frame()).toContain("Plantilla:"); expect(frame()).toContain("Global");
    expect(frame()).toContain("Prediseños"); expect(frame()).toContain("Paneles");
    expect(frame()).not.toContain("Arrastra");
    const button = e.terminal.renderer.root.findDescendantById("layout-presets")!;
    await e.terminal.mockMouse.click(button.x + 2, button.y); await e.terminal.renderOnce();
    expect(e.terminal.renderer.root.findDescendantById("layout-selector")).toBeDefined();
    await e.terminal.mockInput.pressKeys(["ARROW_DOWN", "RETURN"]); await e.terminal.renderOnce();
    expect(e.preview!.kind === "split" && e.preview!.first.kind === "chat").toBe(true);
    expect(frame()).not.toContain("Mover pestaña"); expect(frame()).not.toContain("Quitar región");
    const beforeHelp = clone(e.preview);
    const help = e.terminal.renderer.root.findDescendantById("layout-help")!;
    await e.terminal.mockMouse.click(help.x + 1, help.y); await e.terminal.renderOnce();
    expect(frame()).toContain("Ayuda"); expect(frame()).toContain("Arrastra");
    expect(frame()).toContain("Guardar (Ctrl+S)"); expect(frame()).toContain("Cancelar (Esc)");
    await e.command("escape"); expect(e.closes).toBe(0); expect(e.preview).toEqual(beforeHelp);
    await e.command("t"); await e.command("escape"); expect(e.closes).toBe(0);
    await e.command("x"); await e.command("tab");
    expect(frame()).toContain("Quitar región"); expect(frame()).not.toContain("Mover pestaña");
    await e.command("backspace");
    const handle = canvas.getChildren().find(node => node.width === 1 && node.height > 5)!;
    await e.terminal.mockMouse.click(handle.x, handle.y + 2); await e.terminal.renderOnce();
    expect(frame()).toContain("Separador"); expect(frame()).not.toContain("Columnas");
    expect(e.saved).toBeUndefined();
  } finally { await e.terminal.dispose(); }
});
test("selector: grupos y acciones separados, selección real y cualquier predefinida protegida", async () => {
  const e = await editor(80, 24, true);
  try {
    const frame = () => e.terminal.captureCharFrame();
    const status = () => (e.terminal.renderer.root.findDescendantById("layout-template-status") as TextRenderable).plainText;
    expect(status()).toBe("[Predefinida]");
    await e.command("t");
    expect(frame()).toContain("Predefinidas"); expect(frame()).toContain("Personalizadas"); expect(frame()).toContain("Acciones");
    expect(frame()).toContain("[Seleccionada] 3 columnas");
    expect(frame()).not.toContain("Renombrar (N)"); expect(frame()).not.toContain("Eliminar (Supr)");
    await e.terminal.mockInput.pressKeys(["ARROW_DOWN"]); await e.terminal.renderOnce();
    expect(frame()).toContain("› Paneles a la derecha"); expect(frame()).toContain("[Seleccionada] 3 columnas");
    await e.terminal.mockInput.pressKeys(["RETURN"]); await e.terminal.renderOnce();
    expect(status()).toContain("Predefinida");
    const right = clone(e.original.global.templates.find(item => item.id === "right"));
    await e.command("x"); expect(status()).toBe("[Personalizada] [Sin guardar]");
    await e.command("t");
    expect(frame()).toContain("[Seleccionada] Mi plantilla");
    expect(frame()).toContain("Renombrar (N)"); expect(frame()).toContain("Eliminar (Supr)");
    expect(frame()).not.toContain("· personalizada");
    await e.command("escape"); await e.command("ctrl+s");
    const selected = e.saved!.global.templates.find(item => item.id === e.saved!.global.selected)!;
    expect(selected.kind).toBe("custom"); expect(selected.name).toBe("Mi plantilla");
    expect(e.saved!.global.templates.find(item => item.id === "right")).toEqual(right);
    expect(e.saved!.global.templates.filter(item => item.kind === "predefined").length).toBe(6);
  } finally { await e.terminal.dispose(); }
});
test("ratón: arrastre continuo del separador y pestaña hacia un borde del chat", async () => {
  const e = await editor();
  try {
    const initial = e.original.global.templates[0].layout;
    // Find the canvas through its split handle (a one-column background box).
    function all(node: any): any[] { return [node, ...node.getChildren().flatMap(all)]; }
    const handle = all(e.terminal.renderer.root).find(node => node.width === 1 && node.height > 5);
    expect(handle).toBeDefined();
    const x = handle.x, y = handle.y + 3;
    await e.terminal.mockMouse.pressDown(x, y);
    await e.terminal.mockMouse.moveTo(x + 6, y);
    await e.terminal.renderOnce();
    await e.terminal.mockMouse.moveTo(x + 12, y);
    await e.terminal.mockMouse.release(x + 12, y); await e.terminal.renderOnce();
    expect(e.preview?.kind).toBe("split");
    if (initial.kind === "split" && e.preview?.kind === "split") expect(e.preview.ratio).toBeGreaterThan(initial.ratio + .05);
    const canvas = handle.parent;
    const rects = placements(e.preview!, { x: 0, y: 0, width: canvas.width, height: canvas.height });
    const chat = rects.find(item => item.node.kind === "chat")!.rect;
    const tab = all(e.terminal.renderer.root).find(node => node instanceof TextRenderable && node.plainText.includes("[Archivos]"));
    expect(tab).toBeDefined();
    await e.terminal.mockMouse.drag(tab.x + 2, tab.y, canvas.x + chat.x + Math.floor(chat.width / 2), canvas.y + chat.y + chat.height - 2);
    await e.terminal.renderOnce(); expect(leaves(e.preview!).length).toBe(3);
    const horizontal = canvas.getChildren().find((node: any) => node instanceof BoxRenderable && node.height === 1 && node.width > 5)!;
    expect(horizontal).toBeDefined();
    const splitBefore = placements(e.preview!, { x: 0, y: 0, width: canvas.width, height: canvas.height })
      .find(item => item.node.kind === "split" && item.node.axis === "y")!.node;
    await e.terminal.mockMouse.drag(horizontal.x + 2, horizontal.y, horizontal.x + 2, horizontal.y + 3);
    await e.terminal.renderOnce();
    const splitAfter = placements(e.preview!, { x: 0, y: 0, width: canvas.width, height: canvas.height })
      .find(item => item.node.id === splitBefore.id)!.node;
    expect(splitBefore.kind === "split" && splitAfter.kind === "split" && splitAfter.ratio > splitBefore.ratio).toBe(true);
    expect(e.saved).toBeUndefined();
  } finally { await e.terminal.dispose(); }
});

test("gestor integrado: dos regiones, cambio de proyecto, ocultar y restaurar el host", async () => {
  const terminal = await createTestRenderer({ width: 150, height: 45 });
  const registry = getPanelRegistry(terminal.renderer);
  const panel = (title: string) => registry.register({ id: title, title,
    render: (props: any) => <text>{title} · ancho {props.width}</text> });
  const removeA = panel("Proyectos"), removeB = panel("Archivos");
  const [directory, setDirectory] = createSignal("A");
  const design = presets(["Proyectos", "Archivos"], 150)[4];
  const states: Record<string, any> = {}, writers: Record<string, any> = {};
  const layers: Array<() => any> = [];
  let editorOpened = 0;
  let slot: any, dispose: any;
  const failures: string[] = [];
  function App() {
    const context = {
      renderer: terminal.renderer, options: {}, app: { version: "2.6.4" },
      theme: { text: { base: "#ffffff", muted: "#888888" }, background: { base: "#111111" } }, themeMode: "dark",
      data: { session: { get: () => ({ location: { directory: directory() } }) }, location: { default: () => ({ directory: directory() }) } },
      ui: { router: { current: () => ({ type: "session", sessionID: "test" }) },
        toast: { show: (value: any) => failures.push(value.message) },
        dialog: { show: (_render: any, close: () => void) => { editorOpened++; close(); } },
        slot: (value: any) => { slot = value; return () => {}; } },
      keymap: { mode: { current: () => "base" }, dispatch: () => {}, layer: (factory: () => any) => layers.push(factory) },
      storage: { store: (key: string, options: any) => {
        const initial = key === "layouts.v1" ? { global: { templates: [design], selected: design.id }, projects: {} } : options.initial;
        const [state, setState] = createStore(clone(initial)); states[key] = state;
        const write = async (fn: any) => { setState(produce(fn)); }; writers[key] = write;
        return [state, write];
      } },
    } as unknown as Context;
    dispose = manager.setup(context);
    return <box width="100%" height="100%" flexDirection="column"><box flexGrow={1} minHeight={0} flexDirection="row"><box flexGrow={1} minWidth={0} flexDirection="column">
      <box id="native-content" flexGrow={1} minHeight={0} flexDirection="column"><box height={2}><text>Pestañas del host</text></box><box flexGrow={1} minHeight={0} flexDirection="row"><box id="session-pane" height="100%" flexGrow={1} flexBasis={0} minHeight={0} minWidth={0}>
        <scrollbox flexGrow={1} minHeight={0}><text>{Array.from({length: 100}, (_, i) => `Historial ${i}`).join("\n")}</text></scrollbox>
        <textarea id="test-composer" height={4} flexShrink={0} placeholder="Escribir mensaje" />
      </box></box></box>
      {slot.render()}
    </box></box><box height={1}><text>Pie del host</text></box></box>;
  }
  try {
    await render(() => <App />, terminal.renderer);
    await terminal.renderOnce(); await new Promise(resolve => setTimeout(resolve, 10)); await terminal.renderOnce();
    expect(failures).toEqual([]);
    const native = terminal.renderer.root.findDescendantById("native-content")!;
    expect(native.x).toBeGreaterThan(0); expect(native.width).toBeLessThan(150);
    expect(terminal.captureCharFrame()).toContain("Proyectos · ancho");
    expect(terminal.captureCharFrame()).toContain("Archivos · ancho");
    const previousWidth = native.width;
    terminal.resize(200, 55); await terminal.renderOnce(); await terminal.renderOnce();
    expect(native.width).toBeGreaterThan(previousWidth);
    await writers["layouts.v1"]((draft: any) => { const next = presets(["Proyectos", "Archivos"], 150)[3]; draft.projects.B = { templates: [next], selected: next.id }; });
    setDirectory("B"); await terminal.renderOnce(); await terminal.renderOnce();
    expect(native.x).toBe(0); expect(native.height).toBeLessThan(55);
    const commands = layers.flatMap(layer => layer().commands ?? []);
    const panelsCommand = commands.find(command => command.slash?.name === "paneles");
    expect(panelsCommand.slash.arguments).toBe(true);
    await panelsCommand.run("/paneles"); await terminal.renderOnce();
    const composer = terminal.renderer.root.findDescendantById("test-composer") as TextareaRenderable;
    expect(native.width).toBe(200); expect(native.height).toBe(54);
    expect(composer.y + composer.height).toBeLessThanOrEqual(terminal.renderer.height - 1);
    expect(terminal.captureCharFrame()).toContain("Escribir mensaje");
    expect(native.getFlexShrink()).toBe(1);
    composer.focus(); await terminal.mockInput.typeText("Borrador local"); await terminal.renderOnce();
    expect(terminal.captureCharFrame()).toContain("Borrador local");
    for (let cycle = 0; cycle < 3; cycle++) {
      await panelsCommand.run(); await terminal.renderOnce(); await new Promise(resolve => setTimeout(resolve, 5)); await terminal.renderOnce();
      await panelsCommand.run("/paneles "); await terminal.renderOnce();
      expect(composer.y + composer.height).toBeLessThanOrEqual(terminal.renderer.height - 1);
      expect(native.getFlexShrink()).toBe(1);
      expect(terminal.captureCharFrame()).toContain("Borrador local");
    }
    await panelsCommand.run("/paneles plantillas");
    await panelsCommand.run(" plantillas ");
    await commands.find(command => command.slash?.name === "paneles-plantillas").run();
    expect(editorOpened).toBe(3);
    expect(states["settings.v1"].enabled).toBe(false);
    expect(failures).toEqual([]);
  } finally { if (typeof dispose === "function") await dispose(); await removeA(); await removeB(); await terminal.dispose(); }
});

test("barra nativa: contenido original, pestañas, foco, proporciones y superposición estrecha", async () => {
  const terminal = await createTestRenderer({ width: 160, height: 45 });
  const activityCache = activityFixture();
  activityCache.root.id = "native-test";
  const registry = getPanelRegistry(terminal.renderer);
  const removeProject = registry.register({ id: "projects", title: "Proyectos", render: () => <text>Panel de proyectos</text> });
  const [shown, show] = createSignal(true), [overlay, setOverlay] = createSignal(false);
  const [slotRevision, refreshSlots] = createSignal(0);
  const slots: Record<string, any> = {}, writers: Record<string, any> = {}, layers: Array<() => any> = [];
  const renderSlot = (name: string) => { slotRevision(); return slots[name]?.render({ sessionID: "native-test" }); };
  const failures: string[] = [];
  const initial = presets(["projects", NATIVE_SIDEBAR], 160)[0].layout;
  let dispose: any, clicks = 0;
  function App() {
    const context = {
      renderer: terminal.renderer, options: {}, app: { version: "2.6.4" },
      theme: { text: { base: "#ffffff", muted: "#888888" }, background: { base: "#111111" } }, themeMode: "dark",
      data: activityCache.data,
      ui: { router: { current: () => ({ type: "session", sessionID: "native-test" }) },
        format: {path: (value: string) => value},
        model: { current: () => ({ modelID: "qwen", providerID: "ollama" }) },
        toast: { show: (value: any) => failures.push(value.message) },
        slot: (claim: any) => { const key = claim.prepend ?? claim.append ?? claim.replace; slots[key] = claim; return () => { delete slots[key]; refreshSlots(value => value + 1); }; } },
      keymap: { mode: { current: () => "base" }, dispatch: (id: string) => { if (id === "session.sidebar.toggle") show(value => !value); },
        layer: (factory: () => any) => layers.push(factory) },
      storage: { store: (key: string, options: any) => {
        const value = key === "layouts.v1" ? { global: { templates: [{id:"work",name:"Trabajo",layout:initial}], selected:"work" }, projects:{} } : options.initial;
        const [state, setState] = createStore(clone(value)); writers[key] = async (fn: any) => setState(produce(fn)); return [state, writers[key]];
      } },
    } as unknown as Context;
    dispose = manager.setup(context);
    return <box width="100%" height="100%"><box id="native-content" flexGrow={1} minHeight={0}>
      <box height={2}><text>Cabecera nativa</text></box><box flexGrow={1} minHeight={0} flexDirection="row" position="relative">
        <box id="session-pane" height="100%" flexGrow={1} flexBasis={0} minWidth={0} minHeight={0}>
          <scrollbox flexGrow={1} minHeight={0}><text>{"Historial\n".repeat(80)}</text></scrollbox>
          <textarea id="native-test-composer" height={4} flexShrink={0} placeholder="Cuadro visible" />
        </box>
        <Show keyed when={shown() ? overlay() ? "overlay" : "docked" : undefined}>{mode =>
          <box id="original-sidebar-wrapper" width={mode === "overlay" ? "100%" : 40} height="100%" flexShrink={0}
            position={mode === "overlay" ? "absolute" : "relative"} left={mode === "overlay" ? 0 : undefined} top={0} alignItems="flex-end">
            <box id="original-sidebar" width={40} height="100%" padding={1}>
              <box height={1}><text>Título original</text></box>
              <scrollbox flexGrow={1} minHeight={0}>{renderSlot("sidebar.content")}<text>Contenido nativo</text><text id="native-action" selectable={false} onMouseUp={() => clicks++}>Acción nativa</text></scrollbox>
              <box height={1}>{renderSlot("sidebar.footer")}</box>
            </box>
          </box>
        }</Show>
      </box>
    </box>{renderSlot("app")}</box>;
  }
  async function settle() { await terminal.renderOnce(); await new Promise(resolve => setTimeout(resolve, 10)); await terminal.renderOnce(); await terminal.renderOnce(); }
  try {
    await render(() => <App />, terminal.renderer); await settle();
    expect(failures).toEqual([]);
    const sidebar = () => terminal.renderer.root.findDescendantById("original-sidebar")!;
    const session = () => terminal.renderer.root.findDescendantById("session-pane")!;
    expect(sidebar().x).toBeGreaterThan(session().x);
    expect(sidebar().parent?.id).toBe("original-sidebar-wrapper");
    expect(terminal.captureCharFrame()).toContain("Contenido nativo");
    expect(terminal.captureCharFrame()).not.toContain("Modelo     Qwen");
    const native = terminal.renderer.root.findDescendantById("native-content")!;
    expect(session().width).toBe(native.width);
    const documents = getDocumentRegistry(terminal.renderer);
    const sidebarBefore = [sidebar().x, sidebar().y, sidebar().width, sidebar().height];
    documents.open({ id: "native-diff", sessionID: "native-test", title: "Diferencias", render: () => <text>Diferencia de ejemplo</text> });
    await settle();
    expect(terminal.captureCharFrame()).toContain("Diferencia de ejemplo");
    expect(terminal.captureCharFrame()).toContain("Contenido nativo");
    expect([sidebar().x, sidebar().y, sidebar().width, sidebar().height]).toEqual(sidebarBefore);
    expect(session().visible).toBe(false);
    documents.close("native-diff"); await settle(); expect(session().visible).toBe(true);
    const action = terminal.renderer.root.findDescendantById("native-action")!;
    await terminal.mockMouse.click(action.x + 1, action.y); await settle(); expect(clicks).toBe(1);
    expect(registry.isFocused(NATIVE_SIDEBAR)).toBe(true);
    await writers["layouts.v1"]((draft: any) => { draft.global.templates[0].layout = moveTab(initial, NATIVE_SIDEBAR, "panels"); }); await settle();
    expect(sidebar().x).toBeLessThan(session().x);
    expect(sidebar().parent?.id).toBe("original-sidebar-wrapper");
    registry.focus("projects"); await settle(); expect(sidebar().visible).toBe(false);
    expect(terminal.captureCharFrame()).toContain("Panel de proyectos");
    expect(terminal.captureCharFrame()).not.toContain("Contenido nativo");
    registry.focus(NATIVE_SIDEBAR); await settle(); expect(sidebar().visible).toBe(true);
    expect(registry.isFocused(NATIVE_SIDEBAR)).toBe(true);
    const width = sidebar().width; terminal.resize(200, 50); await settle(); expect(sidebar().width).toBeGreaterThan(width);
    setOverlay(true); await settle(); expect(failures).toEqual([]);
    expect(sidebar().parent?.id).toBe("original-sidebar-wrapper");
    expect(terminal.captureCharFrame()).toContain("Contenido nativo");
    const toggle = layers.flatMap(layer => layer().commands ?? []).find(command => command.slash?.name === "paneles");
    await toggle.run(); await settle(); expect(sidebar().visible).toBe(false);
    const composer = terminal.renderer.root.findDescendantById("native-test-composer")!;
    expect(composer.y + composer.height).toBeLessThanOrEqual(terminal.renderer.height);
    await toggle.run(); await settle(); expect(sidebar().visible).toBe(true);
    await registry.setVisible(NATIVE_SIDEBAR, false); await settle(); expect(sidebar()).toBeUndefined();
    expect(layers.flatMap(layer => layer().commands ?? []).some(command => command.slash?.name === "actividad")).toBe(false);
    await registry.setVisible(NATIVE_SIDEBAR, true); await settle(); expect(sidebar().visible).toBe(true);
    expect(terminal.captureCharFrame()).not.toContain("Carga en memoria");
    expect(failures).toEqual([]);
    await dispose(); dispose = undefined; await settle();
    expect(sidebar().width).toBe(40);
    expect(sidebar().parent?.id).toBe("original-sidebar-wrapper");
    expect(terminal.renderer.root.findDescendantById("original-sidebar-wrapper")!.width).toBe(200);
    expect(native.getFlexShrink()).toBe(1);
    expect(composer.y + composer.height).toBeLessThanOrEqual(terminal.renderer.height);
  } finally { if (typeof dispose === "function") await dispose(); await removeProject(); await terminal.dispose(); }
});
