<img src="resources/icon.png" alt="Agentstat" width="88" />

# Agentstat

Agentstat is a local-first VS Code extension for understanding usage of AI coding agents. It aggregates provider-owned metadata into a compact dashboard without an account, API key, external server, telemetry, prompts, responses, or source-code contents.

## Supported providers

- **Codex CLI**: reads rollout JSONL files below `CODEX_HOME/sessions` and `CODEX_HOME/archived_sessions` (default `~/.codex`).
- **Claude Code**: reads top-level session JSONL files below `CLAUDE_CONFIG_DIR/projects` (default `~/.claude/projects`), excluding subagent directories.

Detection and parsing are intentionally separate. If a provider is installed but does not expose readable session files, the dashboard reports that state and leaves unavailable metrics blank.

## Interface

The dashboard is a VS Code webview panel; the Activity Bar view is a native tree. Both consume the same view models, so a value never reads differently in one place than the other.

- **Header**: brand, selected period, collection freshness, refresh, settings and diagnostics.
- **KPIs**: total tokens (with input/output/cached/reasoning breakdown), sessions, requests, session span, active providers, last collection.
- **Activity**: a keyboard-navigable daily bar chart that distinguishes days without activity from days without a reported value.
- **Breakdowns**: providers, models and projects, each sortable, searchable and clickable to filter. Filters combine across dimensions and are removable as chips.
- **Recent sessions**: sortable, searchable, paginated, with an expandable detail row.
- **Sources**: per-provider state with the next useful action.

Every screen state is explicit: first run, collecting, no provider detected, provider detected without data, unusable records, unsupported format, permission denied, partial data, stale data, empty selection, and read failure. Each one offers an action rather than a dead end.

## Metrics

When present in local provider data, Agentstat shows total tokens, sessions, provider/model/project breakdowns, daily activity, recent session metadata, request counts, and session duration. Token fields remain optional; missing values are never silently changed to zero. Unavailable metrics render as `—` with an accessible explanation, and unknown days are visually distinct from idle days.

Project labels are reduced to the project folder, so neither the dashboard nor the sidebar renders a home directory or a full source path.

## Privacy model

Provider files are read-only. Agentstat parses only metadata needed for aggregation and never stores prompt text, response text, source code, credentials, API keys, or environment secrets. The normalized cache is stored in VS Code global storage, outside repositories, and can be rebuilt or discarded at any time. No data leaves the machine.

The extension does not read Codex or Claude browser databases, account files, billing APIs, or desktop-app databases. It also does not estimate cost or quota usage.

## Development

```sh
npm install
npm run lint
npm run test
npm run build
```

The build produces two bundles — `dist/extension.js` for the extension host and `dist/webview/dashboard.js` for the panel client — and creates `agentstat-<version>.vsix` at the repository root. `npm run compile` type-checks both, the client against the DOM library through `src/views/dashboard/webview/tsconfig.json`.

Press `F5` in VS Code to launch an Extension Development Host. Open the Command Palette and run **Agentstat: Open Dashboard**.

## Release

Every push to `main` runs the [release workflow](.github/workflows/release.yml). It validates the repository, assigns the next patch version, builds and retains a `.vsix` artifact, publishes that exact package to the Visual Studio Marketplace through GitHub Actions OIDC, and attaches it to a GitHub Release. Re-running the same commit reuses its existing version and release.

Configure a trusted publisher policy for the `atxme/agentstat` repository and the `Release VSIX` workflow. To start a new major or minor release line, set a higher stable version in `package.json`; otherwise the workflow increments the latest release tag's patch number. Keep `CHANGELOG.md` current before merging to `main`.

## Architecture

Provider discovery finds read-only source files. Provider adapters parse their formats into the provider-independent `UsageRecord` model. `UsageService` isolates provider failures and writes a recoverable normalized cache. Analytics aggregates records by period, provider, model, project, session, and local calendar day. The dashboard and Activity Bar summary consume only normalized aggregates and safe session metadata. The normalized token, segment, deduplication, and local-time contracts are documented in [the data model](docs/data-model.md).

The presentation layer is split by responsibility:

| Path                                 | Responsibility                                                                        |
| ------------------------------------ | ------------------------------------------------------------------------------------- |
| `src/views/shared/`                  | Formatting, project labels, provider state and freshness policy shared by both views. |
| `src/views/dashboard/types.ts`       | The view-model and message contracts between host and webview.                        |
| `src/views/dashboard/query.ts`       | Turns the selection into an analytics call; filtering only, no aggregation.           |
| `src/views/dashboard/contracts.ts`   | Optional analytics fields the UI is ready for but does not require.                   |
| `src/views/dashboard/view-model.ts`  | Builds the render-ready model, including every screen state.                          |
| `src/views/dashboard/html.ts`        | The webview shell, its CSP and the escaped model island.                              |
| `src/views/dashboard/webview/`       | The client bundle: DOM renderers and local UI state only.                             |
| `media/dashboard.css`                | Presentation, entirely on VS Code theme variables.                                    |
| `src/views/sidebar/summary-model.ts` | The Activity Bar tree, described without VS Code types.                               |

The webview computes no metric. It receives formatted values and decides only ordering, search, pagination and expansion. The panel runs under `default-src 'none'` with a nonce-scoped script and no inline style or script.

## Current limitations

- Provider file formats can evolve; malformed or unsupported sessions are skipped and logged to the **Agentstat** output channel.
- The extension does not attempt to reconstruct usage from desktop-app SQLite databases.
- Cost, quota limits, reasoning tokens, and cached-token semantics are shown only when the provider writes reliable local fields.
- Aggregated input/output/cached/reasoning totals, period-over-period comparison, and daily series for sessions, requests and duration are rendered as soon as analytics publishes them, and reported as unavailable until then.
- Provider states beyond detected/available (unsupported format, permission denied, read failure) render as soon as the provider layer publishes a structured state; today they are inferred conservatively.
- A refresh currently reparses discovered provider files. The cache protects the dashboard from startup work and is designed for future file-signature-based incremental collection.

## Marketplace configuration

The package is configured for the `atxme` Marketplace publisher and the `atxme/agentstat` repository. The `atxme` publisher must exist in Visual Studio Marketplace before the release workflow can publish; the required trusted publisher policy is described in the release section above.
