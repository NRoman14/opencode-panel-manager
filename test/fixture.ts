import type { Data } from "@opencode/plugin/tui/context";

export function activityFixture(read = () => {}) {
  const root = { id: "root", projectID: "project", agent: "build", model: { id: "qwen", providerID: "ollama" }, location: { directory: "project" }, time: { created: 1000, updated: 1000 } };
  const state: any = {
    sessions: [root], messages: {}, statuses: {}, permissions: {}, forms: {}, jobs: [], shells: {},
    models: [{ id: "qwen", name: "Qwen", providerID: "ollama", limit: {context: 65536} }],
    projects: [{id:"project",name:"OpenCode",canonical:"project"}], branch: "main",
    providers: [{ id: "ollama", name: "Ollama", settings: { baseURL: "http://user:password@localhost:11434/v1?key=secret" } }],
  };
  const calls: string[] = [];
  function cache(name: string, fn: (...args: any[]) => any) { return (...args: any[]) => { read(); calls.push(name); return fn(...args); }; }
  // Any attempted network refresh, invalidation or write fails the test.
  function readonly(value: any): any {
    return new Proxy(value, { get(target, key) {
      if (!(key in target)) throw new Error(`Operación no autorizada: ${String(key)}`);
      const result = target[key];
      return typeof result === "object" && result !== null ? readonly(result) : result;
    } });
  }
  const data = readonly({
    session: {
      get: cache("session.get", id => state.sessions.find((item: any) => item.id === id)),
      family: cache("session.family", () => state.sessions.map((item: any) => item.id)),
      status: cache("session.status", id => state.statuses[id] ?? "idle"),
      cost: cache("session.cost", () => 0),
      message: { list: cache("message.list", id => state.messages[id] ?? []) },
      permission: { list: cache("permission.list", id => state.permissions[id]) },
      form: { list: cache("form.list", id => state.forms[id]) },
    },
    project: { get: cache("project.get", id => state.projects.find((item: any) => item.id === id)) },
    location: { vcs: { info: cache("vcs.info", () => ({ branch: { current: state.branch } })) }, model: { list: cache("model.list", () => state.models) }, provider: { list: cache("provider.list", () => state.providers) } },
    job: { list: cache("job.list", () => state.jobs) }, shell: { get: cache("shell.get", id => state.shells[id]) },
  }) as Data;
  return { state, data, calls, root };
}
export const assistant = (id: string, content: any[] = [], extra: any = {}) => ({
  id, type: "assistant", agent: "build", model: { id: "qwen", providerID: "ollama" }, time: { created: 2000, completed: 2500 }, content, ...extra,
});
export const tool = (name: string, status = "completed", input: any = {}, metadata: any = {}, time = 2100) => ({
  type: "tool", id: `${name}-${time}`, name, time: { created: time }, state: { status, input, metadata, content: [{ type: "text", text: "" }] },
});
