/** Temporary session documents. Independent from saved panel layouts and model context. */
export interface DocumentContext { width: number; height: number; focused: boolean; focus(): void; close(): void; chat(): void }
export interface DocumentDescriptor<View = unknown> { id: string; sessionID: string; title: string; render(context: DocumentContext): View }
export function createDocumentRegistry<View = unknown>() {
  const entries = new Map<string, DocumentDescriptor<View>>();
  const selected = new Map<string, string>();
  const listeners = new Set<() => void>();
  const notify = () => { for (const fn of listeners) fn(); };
  return {
    list: (sessionID: string) => [...entries.values()].filter(doc => doc.sessionID === sessionID),
    active: (sessionID: string) => entries.get(selected.get(sessionID) ?? ''),
    open(doc: DocumentDescriptor<View>) {
      if (!doc.id || !doc.sessionID || !doc.title) throw new Error('Documento incompleto');
      entries.set(doc.id, doc); selected.set(doc.sessionID, doc.id); notify();
    },
    select(sessionID: string, id?: string) {
      if (id && entries.get(id)?.sessionID !== sessionID) return;
      if (id) selected.set(sessionID, id); else selected.delete(sessionID);
      notify();
    },
    close(id: string) {
      const doc = entries.get(id); if (!doc) return;
      entries.delete(id); if (selected.get(doc.sessionID) === id) selected.delete(doc.sessionID); notify();
    },
    subscribe(fn: () => void) { listeners.add(fn); return () => { listeners.delete(fn); }; },
  };
}
const key = Symbol.for('opencode.personal.documents.v1');
export function getDocumentRegistry(owner: object) {
  const target = owner as Record<symbol, unknown>;
  return (target[key] ??= createDocumentRegistry()) as ReturnType<typeof createDocumentRegistry>;
}
