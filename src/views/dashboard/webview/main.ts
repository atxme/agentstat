import type { DashboardViewModel, HostMessage, WebviewMessage } from "../types";
import type { RenderContext } from "./context";
import { renderDashboard } from "./render";
import { restoreClientState, type ClientState } from "./state";

interface VsCodeApi {
  postMessage(message: WebviewMessage): void;
  setState(state: unknown): void;
  getState(): unknown;
}

declare function acquireVsCodeApi(): VsCodeApi;

function readInitialModel(): DashboardViewModel | undefined {
  const island = document.getElementById("agentstat-model");
  if (!island?.textContent) return undefined;
  try {
    return JSON.parse(island.textContent) as DashboardViewModel;
  } catch {
    return undefined;
  }
}

const root = document.getElementById("app");
const initial = readInitialModel();

if (root && initial) {
  const api = acquireVsCodeApi();
  let model: DashboardViewModel = initial;
  let state: ClientState = restoreClientState(api.getState(), model);
  let frame = 0;

  const context: RenderContext = {
    get model() {
      return model;
    },
    get state() {
      return state;
    },
    post: (message) => api.postMessage(message),
    update: (mutate) => {
      const next: ClientState = {
        ...state,
        breakdownSort: { ...state.breakdownSort },
        breakdownSearch: { ...state.breakdownSearch },
        expandedSessions: [...state.expandedSessions],
      };
      mutate(next);
      state = next;
      api.setState(state);
      schedule();
    },
  };

  function schedule(): void {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      if (root) renderDashboard(root, context);
    });
  }

  window.addEventListener("message", (event: MessageEvent<HostMessage>) => {
    if (event.data?.type !== "model") return;
    model = event.data.model;
    // Keep pagination meaningful when the row count shrinks after a refresh.
    if (state.sessionVisible > model.sessions.rows.length) {
      state = {
        ...state,
        sessionVisible: Math.max(model.sessions.pageSize, model.sessions.rows.length),
      };
    }
    schedule();
  });

  renderDashboard(root, context);
  api.postMessage({ type: "ready" });
}
