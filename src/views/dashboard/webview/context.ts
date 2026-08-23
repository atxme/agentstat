import type { DashboardViewModel, WebviewMessage } from "../types";
import type { ClientState } from "./state";

/** Everything a renderer needs: the host model, local UI state and the two ways
 * of changing them. Renderers never mutate state directly. */
export interface RenderContext {
  model: DashboardViewModel;
  state: ClientState;
  /** Sends an intent to the extension host. */
  post: (message: WebviewMessage) => void;
  /** Updates local UI state and schedules a re-render. */
  update: (mutate: (state: ClientState) => void) => void;
}
