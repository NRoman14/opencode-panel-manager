import { activePanelID } from "./tabs.ts";
import { Plugin } from "@opencode/plugin/tui";
import { TextareaRenderable, measureEditText, type BoxRenderable, type Renderable } from "@opentui/core";
import { createEffect, createMemo, createSignal, For, onCleanup, Show } from "solid-js";
import { getPanelRegistry } from "./registry.ts";
import { dockLayout } from "./docking.ts";
import { LayoutEditor } from "./layout-editor.tsx";
import { activate, clone, includePanels, leaves, NATIVE_SIDEBAR, normalizeLibrary, placements, presets, refreshPresetName, resolveTemplate, type Layout, type LayoutSettings, type Leaf } from "./layout.ts";
import { dockNativeSidebar, type NativeSidebarDock } from "./native-sidebar.ts";
import { createPanelNavigation, type FocusTarget } from "./navigation.ts";
import { containsFocus, focusSessionInput, nativeTargets } from "./host-navigation.ts";
import { focusPanelAfterMount, watchPanelFocus, type FocusRenderer } from "./focus.ts";
import { getDocumentRegistry } from "../shared/documents.ts";

export default Plugin.define({
  id: "panel-manager",
  setup(context) {
    const registry = getPanelRegistry(context.renderer);
    const documents = getDocumentRegistry(context.renderer);
    const [settings, save] = context.storage.store<{ visible: Record<string, boolean>; width: number; enabled: boolean; active?: string }>(
      "settings.v1", { initial: { visible: {}, width: 42, enabled: true } });
    const [layouts, saveLayouts] = context.storage.store<LayoutSettings>("layouts.v1", {
      initial: { global: { templates: [], selected: "default" }, projects: {} },
    });
    const [preview, setPreview] = createSignal<Layout>();
    const [tabChoices, setTabChoices] = createSignal<Record<string, string>>({});
    const [nativeMarker, setNativeMarker] = createSignal<BoxRenderable>();
    const [nativeSidebar, setNativeSidebar] = createSignal<NativeSidebarDock>();
    const referenceWidth = context.renderer.width;
    const project = () => {
      const route = context.ui.router.current();
      return (route.type === "session" ? context.data.session.get(route.sessionID)?.location?.directory : undefined)
        ?? context.location?.directory ?? context.data.location.default().directory;
    };
    const defaults = () => presets(registry.list().map(item => item.id), referenceWidth, settings.width ?? 42)
      .map(item => item.id === "default" && settings.active ? { ...item, layout: activate(item.layout, settings.active) } : item);
    const template = () => resolveTemplate(layouts, project(), defaults()[0]);
    const tabKey = (id: string) => JSON.stringify([project(), template().id, id]);
    const layout = () => { revision(); return includePanels(preview() ?? template().layout, registry.list().map(item => item.id)); };
    const [focusedTab, setFocusedTab] = createSignal<string>();
    const [active, setActive] = createSignal(settings.active ?? "");
    const [revision, update] = createSignal(0);
    const [failed, setFailed] = createSignal(false);
    const stop = registry.subscribe(() => update(value => value + 1));
    const stopDocuments = documents.subscribe(() => update(value => value + 1));
    const sessionDocuments = () => { revision(); return documents.list(sessionID() ?? ""); };
    const activeDocument = () => { revision(); return documents.active(sessionID() ?? ""); };
    const error = (value: unknown) => context.ui.toast.show({ title: "Paneles", message: String(value), variant: "error" });
    const nodes = new Map<string, BoxRenderable>();
    let pendingFocusID: string | undefined;
    const pending = new Set<ReturnType<typeof setTimeout>>();
    const borrowed = new Map<Renderable, boolean>();
    let coveredSession: Array<{ node: Renderable; visible: boolean }> = [];
    function uncoverSession() {
      for (const item of coveredSession) if (!item.node.isDestroyed) item.node.visible = item.visible;
      coveredSession = [];
    }
    function chat() {
      if (context.keymap.mode.current() !== "base") return;
      documents.select(sessionID() ?? "");
      uncoverSession();
      context.keymap.dispatch("pane.focus.left");
      focusSessionInput(context.renderer.root, node => node instanceof TextareaRenderable);
    }
    function focusNode(node: Renderable) {
      if (context.keymap.mode.current() !== "base" || node.isDestroyed) return;
      if (node === nodes.get(NATIVE_SIDEBAR) && nativeSidebar()) { focusRight(nativeSidebar()!.root); return; }
      if (!activeDocument()) chat();
      node.focus();
    }
    function focusRight(node: Renderable) {
      for (const borrowedNode of borrowed.keys()) if (borrowedNode.isDestroyed) borrowed.delete(borrowedNode);
      context.keymap.dispatch("pane.focus.right");
      function candidate(root: Renderable): Renderable | undefined {
        if (root.focusable) return root;
        for (const child of root.getChildren()) { const found = candidate(child); if (found) return found; }
      }
      const target = candidate(node) ?? node;
      if (!target.focusable) { borrowed.set(target, target.focusable); target.focusable = true; }
      target.focus();
    }
    const navigation = createPanelNavigation(() => {
      const own: FocusTarget[] = [...nodes].filter(([id, node]) => id !== NATIVE_SIDEBAR && !node.isDestroyed && node.visible && node.width > 0 && node.height > 0)
        .map(([id, node]) => ({ id, x: node.x, y: node.y,
          get focused() { return containsFocus(node, context.renderer.currentFocusedRenderable); }, focus: () => focusNode(node) }));
      const sidebar = nativeSidebar()?.root;
      if (sidebar?.visible && !sidebar.isDestroyed && sidebar.width > 0 && sidebar.height > 0) own.push({ id: NATIVE_SIDEBAR, x: sidebar.x, y: sidebar.y,
        get focused() { return containsFocus(sidebar, context.renderer.currentFocusedRenderable); }, focus: () => focusRight(sidebar) });
      return [...own, ...nativeTargets(context.renderer.root, () => context.renderer.currentFocusedRenderable, chat, focusRight)];
    });
    function requestFocus(id: string) {
      if (!registry.get(id)) return false;
      if (!activeDocument()) chat();
      setActive(id);
      const group = leaves(layout()).find(leaf => leaf.kind === "tabs" && leaf.tabs.includes(id));
      if (group) setTabChoices(current => ({ ...current, [tabKey(group.id)]: id }));
      void save(draft => { draft.active = id; }).catch(error);
      pendingFocusID = id;
      const node = nodes.get(id);
      if (node?.focusable && node.visible && !node.isDestroyed) { focusNode(node); return true; }
      // A requested view can mount before its first layout has nonzero dimensions.
      const timer = setTimeout(() => {
        pending.delete(timer);
        const mounted = nodes.get(id);
        if (mounted && pendingFocusID === id) focusNode(mounted);
      }, 0);
      pending.add(timer); return true;
    }
    const disconnect = registry.connect(() => {
      setFailed(false); void save(draft => { draft.enabled = true; }).catch(error);
    }, () => (settings.enabled ?? true) && !failed(), {
      focus: requestFocus, isFocused: navigation.isFocused, chat,
    });
    async function setVisible(id: string, visible: boolean) {
      try {
        const descriptor = registry.get(id);
        if (!descriptor) return;
        await registry.setVisible(id, visible);
        if (!descriptor.isVisible) await save(draft => { draft.visible[id] = visible; });
      } catch (value) { error(value); }
    }
    const removers: Array<() => Promise<boolean>> = [];
    removers.push(registry.register({ id: NATIVE_SIDEBAR, title: "Barra nativa", render: () => null,
      isVisible: () => !!nativeMarker(), onVisibilityChange: visible => {
        if (visible !== !!nativeMarker()) context.keymap.dispatch("session.sidebar.toggle");
      } }));
    const removeNativeMarker = context.ui.slot({ append: "sidebar.footer", render: () => {
      let marker: BoxRenderable | undefined;
      const timer = setTimeout(() => { if (marker && !marker.isDestroyed) { setNativeMarker(marker); registry.invalidate(); } }, 0);
      onCleanup(() => {
        clearTimeout(timer);
        const sidebar = nativeSidebar();
        if (sidebar && containsFocus(sidebar.root, context.renderer.currentFocusedRenderable)) chat();
        sidebar?.restore();
        if (nativeMarker() === marker) { setNativeMarker(undefined); registry.invalidate(); }
      });
      return <box id="panel-manager-native-sidebar-marker" position="absolute" width={0} height={0} ref={value => { marker = value; }} />;
    } });
    if (context.options.demo === true) {
      removers.push(registry.register({ id: "demo.info", title: "Información", render: () => <text>Panel de demostración A</text> }));
      removers.push(registry.register({ id: "demo.notes", title: "Notas", render: () => <text>Panel de demostración B</text> }));
      for (const descriptor of registry.list()) if (!descriptor.isVisible) registry.setVisible(descriptor.id, settings.visible[descriptor.id] ?? true);
    }
    async function menu() {
      const id = await context.ui.dialog.select({ title: "Visibilidad de paneles", options: registry.list().map(item => ({
        value: item.id, title: `${registry.visible(item.id) ? "✓" : "○"} ${item.title}`,
      })) });
      if (id !== undefined && registry.get(id)) {
        if (!registry.visible(id)) await save(draft => { draft.enabled = true; });
        await setVisible(id, !registry.visible(id));
      }
    }
    async function toggle() {
      if (context.ui.router.current().type !== "session") {
        context.ui.toast.show({ message: "Abre un chat para mostrar el gestor de paneles.", variant: "info" }); return;
      }
      setFailed(false);
      await save(draft => { draft.enabled = !(draft.enabled ?? true); });
    }
    async function panelsCommand(input?: string) {
      const argument = (input ?? "").trim().replace(/^\/paneles\b\s*/i, "").trim().toLowerCase();
      if (argument === "plantillas") { editLayout(); return; }
      if (argument) { context.ui.toast.show({ title: "Paneles", message: "Usa /paneles para mostrar u ocultar, o /paneles plantillas para editar la distribución.", variant: "info" }); return; }
      await toggle();
    }
    const sessionID = () => {
      const route = context.ui.router.current();
      return route.type === "session" ? route.sessionID : undefined;
    };
    const items = () => {
      revision();
      return registry.list().filter(item => registry.visible(item.id));
    };
    function liveLayout(node: Layout): Layout | undefined {
      if (node.kind === "chat") return node;
      if (node.kind === "tabs") {
        const tabs = node.tabs.filter(id => registry.visible(id));
        return tabs.length || !node.tabs.length ? { ...node, tabs } : undefined;
      }
      const first = liveLayout(node.first), second = liveLayout(node.second);
      return first && second ? { ...node, first, second } : first ?? second;
    }
    function Dock() {
      let root: BoxRenderable | undefined;
      let docking: ReturnType<typeof dockLayout> | undefined;
      const [size, setSize] = createSignal({ width: context.renderer.width, height: context.renderer.height });
      const [mounted, setMounted] = createSignal(false);
      const displayed = createMemo<Layout>(() => { revision(); return (settings.enabled ?? true) ? liveLayout(layout())! : { id: "chat", kind: "chat" }; });
      const regions = createMemo(() => placements(displayed(), { x: 0, y: 0, ...size() }));
      const region = (id: string) => regions().find(item => item.node.id === id);
      const group = (id: string) => region(id)?.node as Extract<Leaf, {kind: "tabs"}> | undefined;
      const chosen = (id: string) => {
        const node = group(id); if (!node) return "";
        const available = items().filter(item => node.tabs.includes(item.id));
        return activePanelID(available, (preview() ? undefined : tabChoices()[tabKey(id)]) ?? node.active ?? (node.tabs.includes(active()) ? active() : ""));
      };
      const timer = setTimeout(() => {
        if (!root || root.isDestroyed) return;
        docking = dockLayout(root, context.app.version);
        if (!docking.applied) { setFailed(true); error(docking.reason); return; }
        setMounted(true);
      }, 0);
      onCleanup(() => { clearTimeout(timer); docking?.restore(); });
      createEffect(() => {
        if (!mounted()) return;
        const keep = nativeSidebar()?.root;
        uncoverSession();
        if (activeDocument()) {
          const cover = (node: Renderable) => {
            if (node === keep) return;
            if (keep && containsFocus(node, keep)) { for (const child of node.getChildren()) cover(child); return; }
            coveredSession.push({ node, visible: node.visible }); node.visible = false;
          };
          // Keep sidebar ancestors alive; cover native header, history and composer
          // without unmounting them or altering the stored layout.
          for (const child of docking?.content?.getChildren() ?? []) cover(child);
        }
      });
      onCleanup(uncoverSession);
      createEffect(() => {
        if (!mounted()) return;
        const chatRegion = regions().find(item => item.node.kind === "chat");
        const tabs = sessionDocuments().length ? 1 : 0;
        if (chatRegion) docking?.place({ ...chatRegion.rect, y: chatRegion.rect.y + tabs, height: Math.max(0, chatRegion.rect.height - tabs) });
      });
      createEffect(() => {
        const marker = nativeMarker();
        if (!mounted() || !marker) return;
        const binding = dockNativeSidebar(marker, context.renderer.root, context.app.version, () => { requestFocus(NATIVE_SIDEBAR); });
        if (!binding) { setFailed(true); error("No se reconoció la barra nativa; se restauró la distribución de OpenCode."); return; }
        setNativeSidebar(binding);
        const stopFocus = watchPanelFocus(context.renderer as unknown as FocusRenderer, binding.root, focused => {
          setFocusedTab(previous => focused ? NATIVE_SIDEBAR : previous === NATIVE_SIDEBAR ? undefined : previous);
        });
        onCleanup(() => {
          if (containsFocus(binding.root, context.renderer.currentFocusedRenderable)) chat();
          stopFocus(); binding.restore(); setNativeSidebar(undefined);
        });
      });
      function placeSidebar() {
        const sidebar = nativeSidebar();
        if (!root || !sidebar) return;
        const owner = regions().find(item => item.node.kind === "tabs" && item.node.tabs.includes(NATIVE_SIDEBAR));
        if (owner) registry.setBounds(NATIVE_SIDEBAR, owner.rect);
        const shown = !!owner && chosen(owner.node.id) === NATIVE_SIDEBAR && (settings.enabled ?? true);
        if (!shown && containsFocus(sidebar.root, context.renderer.currentFocusedRenderable)) chat();
        sidebar.place(owner ? { ...owner.rect, y: owner.rect.y + 1, height: Math.max(0, owner.rect.height - 1) } : undefined,
          { x: root.x, y: root.y }, shown);
      }
      createEffect(placeSidebar);
      // Native geometry settles after layout, including the host's sidebar/overlay transition.
      const events = context.renderer as unknown as { on: (name: string, fn: () => void) => void; off: (name: string, fn: () => void) => void };
      events.on("frame", placeSidebar); onCleanup(() => events.off("frame", placeSidebar));
      function Panel(props: { id: string }) {
        let node: BoxRenderable | undefined;
        const descriptor = registry.get(props.id)!;
        const [focused, setFocused] = createSignal(false);
        const owner = () => regions().find(item => item.node.kind === "tabs" && item.node.tabs.includes(props.id));
        const rect = () => owner()?.rect ?? { x: 0, y: 0, width: 0, height: 0 };
        const visible = () => { const item = owner(); return !!item && chosen(item.node.id) === props.id; };
        const focus = () => { if (node) focusNode(node); };
        function attach(value: BoxRenderable) {
          node = value; nodes.set(props.id, value);
          onCleanup(() => { if (focused()) chat(); if (nodes.get(props.id) === value) nodes.delete(props.id); });
          onCleanup(watchPanelFocus(context.renderer as unknown as FocusRenderer, value, hasFocus => {
            setFocused(hasFocus); setFocusedTab(previous => hasFocus ? props.id : previous === props.id ? undefined : previous);
            if (hasFocus && pendingFocusID === props.id) pendingFocusID = undefined;
          }));
          onCleanup(focusPanelAfterMount(value, () => (pendingFocusID ? pendingFocusID === props.id : visible() && active() === props.id) && context.keymap.mode.current() === "base"));
        }
        return <box ref={attach} visible={visible()} position="absolute" left={rect().x} top={rect().y + 1}
          width={rect().width} height={Math.max(0, rect().height - 1)} minWidth={0} minHeight={0} overflow="hidden" focusable onMouseDown={focus}>
          {descriptor.render({ get width() { return rect().width; }, get height() { return Math.max(0, rect().height - 1); },
            get focused() { return focused(); }, get sessionID() { return sessionID() ?? ""; }, focus,
            hide: () => { void setVisible(props.id, false); } })}
        </box>;
      }
      const chatRect = () => regions().find(item => item.node.kind === "chat")!.rect;
      function Document(props: { doc: NonNullable<ReturnType<typeof activeDocument>> }) {
        let node: BoxRenderable | undefined;
        const [focused, setFocused] = createSignal(false);
        const focus = () => { if (context.keymap.mode.current() === "base") node?.focus(); };
        const timer = setTimeout(focus, 0);
        onCleanup(() => clearTimeout(timer));
        context.keymap.layer(() => ({ mode: "base", priority: 45, enabled: () => focused(), commands: [
          { bind: "escape", run: chat },
        ] }));
        return <box id="panel-manager-document" ref={value => {
          node = value;
          onCleanup(watchPanelFocus(context.renderer as unknown as FocusRenderer, value, setFocused));
        }} position="absolute" left={chatRect().x} top={chatRect().y + 1} width={chatRect().width}
          height={Math.max(0, chatRect().height - 1)} zIndex={5} backgroundColor={context.theme.background.base}
          focusable onMouseDown={focus} overflow="hidden">
          {props.doc.render({ get width() { return chatRect().width; }, get height() { return Math.max(0, chatRect().height - 1); },
            get focused() { return focused(); }, focus, chat, close: () => { documents.close(props.doc.id); chat(); } }) as any}
        </box>;
      }
      return <box id="personal-panels-layout" ref={value => { root = value; }} width="100%" height="100%" flexGrow={1} minHeight={0} minWidth={0}
        shouldFill={false} onSizeChange={function () { setSize({ width: this.width, height: this.height }); }}>
        <Show when={sessionDocuments().length}>
          <box position="absolute" left={chatRect().x} top={chatRect().y} width={chatRect().width} height={1} zIndex={5}
            flexDirection="row" gap={2} paddingLeft={1} overflow="hidden" backgroundColor={context.theme.background.base}>
            <text fg={!activeDocument() ? context.theme.text.base : context.theme.text.muted} onMouseUp={event => { if (event.button === 0) chat(); }}>
              {!activeDocument() ? "[Chat]" : " Chat "}</text>
            <For each={sessionDocuments()}>{doc => <box flexDirection="row" flexShrink={0}>
              <text fg={activeDocument()?.id === doc.id ? "#75BEFF" : context.theme.text.muted}
                onMouseUp={event => { if (event.button === 0) documents.select(doc.sessionID, doc.id); }}>{activeDocument()?.id === doc.id ? "[" + doc.title + "]" : " " + doc.title + " "}</text>
              <text fg={context.theme.text.muted} onMouseUp={event => { if (event.button === 0) { const active = activeDocument()?.id === doc.id; documents.close(doc.id); if (active) chat(); } }}> ×</text>
            </box>}</For>
          </box>
        </Show>
        <Show when={activeDocument()} keyed>{doc => <Document doc={doc}/>}</Show>
        <For each={regions().filter(item => item.node.kind === "tabs").map(item => item.node.id)}>{id =>
          <box position="absolute" left={region(id)!.rect.x} top={region(id)!.rect.y} width={region(id)!.rect.width} height={1}
            flexDirection="row" paddingLeft={1} gap={2} overflow="hidden">
            <For each={(group(id)?.tabs ?? []).flatMap(panelID => items().filter(item => item.id === panelID))}>{item => <text selectable={false}
              width={measureEditText(item.title, { widthMethod: context.renderer.widthMethod }) + 2} flexShrink={0}
              fg={chosen(id) !== item.id ? context.theme.text.muted : focusedTab() === item.id ? (context.themeMode === "light" ? "#005FB8" : "#75BEFF") : context.theme.text.base}
              onMouseUp={event => { if (event.button !== 0) return; event.stopPropagation(); requestFocus(item.id); }}>
              <b>{chosen(id) === item.id ? "[" + item.title + "]" : " " + item.title + " "}</b></text>}</For>
          </box>
        }</For>
        <For each={items().map(item => item.id)}>{id => <Panel id={id} />}</For>
        <For each={regions().filter(item => item.node.kind === "split").map(item => item.node.id)}>{id => {
          const node = () => region(id)!.node as Extract<Layout, {kind: "split"}>;
          const first = () => region(node().first.id)!.rect;
          return <box position="absolute" left={node().axis === "x" ? first().x + first().width : region(id)!.rect.x}
            top={node().axis === "y" ? first().y + first().height : region(id)!.rect.y}
            width={node().axis === "x" ? 1 : region(id)!.rect.width} height={node().axis === "y" ? 1 : region(id)!.rect.height}
            backgroundColor={context.theme.text.muted} />;
        }}</For>
      </box>;
    }
    let editorOpen = false;
    function editLayout() {
      if (editorOpen) return;
      if (!sessionID()) { context.ui.toast.show({ message: "Abre un chat para editar su distribución.", variant: "info" }); return; }
      editorOpen = true;
      const directory = project();
      const rawSettings = clone(layouts);
      const editorSettings = clone(rawSettings);
      const ids = registry.list().map(item => item.id);
      const choices = defaults();
      const completeTemplate = (item: ReturnType<typeof template>) => refreshPresetName({ ...item, layout: includePanels(item.layout, ids) }, choices);
      for (const library of [editorSettings.global, ...Object.values(editorSettings.projects)]) {
        if (library !== editorSettings.global && !library.templates.length) continue;
        const normalized = normalizeLibrary({ ...library, templates: library.templates.map(completeTemplate) }, choices);
        library.templates = normalized.templates; library.selected = normalized.selected;
      }
      const migrationPending = { global: JSON.stringify(editorSettings.global) !== JSON.stringify(rawSettings.global),
        project: JSON.stringify(editorSettings.projects[directory]) !== JSON.stringify(rawSettings.projects[directory]) };
      context.ui.dialog.show(() => {
        context.ui.dialog.set({ size: "large", centered: true });
        return <LayoutEditor context={context} settings={editorSettings} project={directory} initial={resolveTemplate(editorSettings, directory, choices[0])} presets={choices}
          migrationPending={migrationPending}
          panels={registry.list().map(item => ({ id: item.id, title: item.title }))} preview={setPreview}
          save={async (value, scope) => { await saveLayouts(draft => {
            if (scope === "global" || JSON.stringify(value.global) !== JSON.stringify(editorSettings.global)) draft.global = value.global;
            for (const key of new Set([...Object.keys(editorSettings.projects), ...Object.keys(value.projects)])) {
              if (!(scope === "project" && key === directory) && JSON.stringify(value.projects[key]) === JSON.stringify(editorSettings.projects[key])) continue;
              if (value.projects[key]) draft.projects[key] = value.projects[key]; else delete draft.projects[key];
            }
          }); setTabChoices({}); }}
          close={() => context.ui.dialog.clear()} />;
      }, () => { editorOpen = false; setPreview(undefined); });
    }
    const remove = context.ui.slot({ append: "app", render: () => {
      const visible = () => {
        revision();
        return !!sessionID() && !failed() && (!!nativeMarker() || (settings.enabled ?? true) && registry.list().some(item => registry.visible(item.id)));
      };
      return <Show when={visible()}><Dock /></Show>;
    } });
    context.keymap.layer(() => ({
      mode: "base", priority: 30,
      enabled: () => context.app.version === "2.6.4" && context.ui.router.current().type === "session",
      commands: [
        { id: "personal.panels.previous", title: "Enfocar panel anterior", bind: "<leader>left", run: () => navigation.move(-1) },
        { id: "personal.panels.next", title: "Enfocar panel siguiente", bind: "<leader>right", run: () => navigation.move(1) },
        { bind: "escape", enabled: () => [...nodes.keys()].some(id => navigation.isFocused(id)), run: chat },
      ],
    }));
    context.keymap.layer(() => ({ mode: "global", commands: [
      { id: "personal.panels.toggle", title: "Mostrar/ocultar gestor de paneles", palette: true,
        slash: { name: "paneles", arguments: true }, bind: typeof context.options.keybind === "string" ? context.options.keybind : "<leader>r", run: panelsCommand },
      { id: "personal.panels.layouts", title: "Plantillas y distribución de paneles", palette: true, slash: { name: "paneles-plantillas" }, run: editLayout },
      { id: "personal.panels.settings", title: "Visibilidad de paneles", palette: true, slash: { name: "paneles-config" }, run: menu },
    ] }));
    return async () => {
      remove(); removeNativeMarker(); stop(); stopDocuments(); disconnect();
      registry.setBounds(NATIVE_SIDEBAR, undefined);
      for (const timer of pending) clearTimeout(timer);
      for (const [node, focusable] of borrowed) if (!node.isDestroyed) node.focusable = focusable;
      for (const removeDemo of removers) try { await removeDemo(); } catch (value) { error(value); }
    };
  },
});
