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
- **KPIs**: total tokens (with input/output/cached/reasoning breakdown), sessions, requests, session span, estimated cost, active providers, last collection.
- **Activity**: a keyboard-navigable daily bar chart that distinguishes days without activity from days without a reported value.
- **Breakdowns**: providers, models and projects, each sortable, searchable and clickable to filter. Filters combine across dimensions and are removable as chips.
- **Recent sessions**: sortable, searchable, paginated, with an expandable detail row.
- **Sources**: per-provider state with the next useful action, the collection provenance reported by that provider (files discovered, reused, parsed, skipped, and why), the metrics it cannot report, and when it last collected successfully.

Every screen state is explicit: first run, collecting, no provider detected, provider disabled in settings, provider detected without data, unusable records, unsupported format, permission denied, partial data, stale data, empty selection, and read failure. Each one offers an action rather than a dead end.

Provider states are read from the structured status the provider layer publishes — `enabled`, `detected`, `dataFound`, `compatible`, `stale`, `error` and its collection diagnostics — not inferred from message text. A failure is reported ahead of the data it left behind, and a source the user turned off never reads as a degradation. Provider display names come from the registry, so a provider Agentstat does not know about is still named, grouped and filtered correctly.

## Metrics

When present in local provider data, Agentstat shows total tokens, sessions, provider/model/project breakdowns, daily activity, recent session metadata, request counts, and session duration. Token fields remain optional; missing values are never silently changed to zero. Unavailable metrics render as `—` with an accessible explanation, and unknown days are visually distinct from idle days.

Totals distinguish three states, never two. An exact total is shown plainly. A total covering only part of the selection is shown as a lower bound (`≥ 1.2M`) because some requests reported no total. A total nothing reported is unavailable. The same rule applies to session span, which is reported as partial rather than understated when a session's whole span does not fall inside the selection.

Sessions can span several models. Model breakdowns aggregate per request, and a filtered model narrows a session to that model's requests; the session's wall-clock span is then reported as partial rather than attributed to one model.

Project labels are reduced to the project folder, so neither the dashboard nor the sidebar renders a home directory or a full source path.

## Cost estimation

Agentstat ships a catalogue of published **list** API prices for Anthropic and OpenAI models and estimates what the recorded usage would cost at those rates. Cost is computed per request, so a session that used several models is priced with each model's own rate.

This is an estimate, not a bill:

- Subscription plans (Claude Code Pro/Max, ChatGPT plans) are not billed per token at all.
- Negotiated rates, partner platforms (Bedrock, Vertex, Foundry), batch discounts, and minimum charges are not applied.
- `cachedTokens` is a subset of `inputTokens`, and `reasoningTokens` a subset of `outputTokens`, so neither is charged twice.
- Claude usage merges cache creation and cache reads into a single figure. Anthropic prices those differently, so Claude estimates use the cache-read rate and are marked approximate.
- A model with no published rate in the catalogue is excluded and named, never priced at zero.

Approximate values carry a `~` marker and the reason in their tooltip. Turn the feature off with `agentstat.pricing.estimateCost`, and correct a stale rate with `agentstat.pricing.overrides` rather than waiting for a release:

```json
"agentstat.pricing.overrides": {
  "claude-sonnet-5": { "input": 3, "output": 15, "cacheWrite": 3.75, "cacheRead": 0.3 }
}
```

Rates are dated in `src/domain/pricing.ts`. No billing, quota, or account API is contacted; the catalogue is static data.

## Privacy model

Provider files are read-only. Agentstat parses only metadata needed for aggregation and never stores prompt text, response text, source code, credentials, API keys, or environment secrets. The normalized cache is stored in VS Code global storage, outside repositories, and can be rebuilt or discarded at any time. No data leaves the machine.

Source paths are not stored in the normalized cache. Project paths are reduced to a basename before persistence. The cache keeps a versioned snapshot and a path-hash index per provider so unchanged files do not need to be parsed again.

The extension does not read Codex or Claude browser databases, account files, billing APIs, or desktop-app databases, and does not report quota usage. Cost is derived offline from a static price catalogue and the token counts already present in local session files.

## Development

```sh
npm install
npm run lint
npm run test
npm run build
```

The development commands automatically install missing declared dependencies before running; `npm install` remains useful for a clean setup.

The build produces two bundles — `dist/extension.js` for the extension host and `dist/webview/dashboard.js` for the panel client — and creates `agentstat-<version>.vsix` at the repository root. `npm run compile` type-checks three projects: the extension host, the webview client against the DOM library (`src/views/dashboard/webview/tsconfig.json`), and the test suite (`tsconfig.test.json`). Each sets `"exclude": []`, because the root config excludes the webview directory and that exclusion is inherited through `extends`.

Press `F5` in VS Code to launch an Extension Development Host. Open the Command Palette and run **Agentstat: Open Dashboard**.

Provider paths support `~` and use VS Code's machine setting scope so they are not Settings-Synced to unrelated hosts. Providers can be disabled individually, and configuration changes take effect without reloading the window. **Agentstat: Clear Cache** removes normalized snapshots; **Agentstat: Rebuild Index** reparses provider files without deleting the last valid snapshot first.

## Release

Every push to `main` runs the [release workflow](.github/workflows/release.yml). It validates the repository, assigns the next patch version, builds and retains a `.vsix` artifact, publishes that exact package to the Visual Studio Marketplace through GitHub Actions OIDC, and attaches it to a GitHub Release. Re-running the same commit reuses its existing version and release.

Configure a trusted publisher policy for the `atxme/agentstat` repository and the `Release VSIX` workflow. To start a new major or minor release line, set a higher stable version in `package.json`; otherwise the workflow increments the latest release tag's patch number. Keep `CHANGELOG.md` current before merging to `main`.

## Architecture

Provider discovery finds read-only source files. Provider adapters parse their formats into the provider-independent `UsageRecord` model and expose structured diagnostics. A registry describes provider names and capabilities. `UsageService` coalesces refreshes, isolates provider failures, and transactionally retains the last valid per-provider snapshot. Analytics aggregates records by period, provider, model, project, session, and local calendar day. The dashboard and Activity Bar summary consume only normalized aggregates and safe session metadata. The normalized token, segment, deduplication, and local-time contracts are documented in [the data model](docs/data-model.md).

The presentation layer is split by responsibility:

| Path                                 | Responsibility                                                                         |
| ------------------------------------ | -------------------------------------------------------------------------------------- |
| `src/domain/pricing.ts`              | Model catalogue: identifiers, display names and dated list prices.                     |
| `src/services/analytics/cost.ts`     | Cost estimation over normalized segments, with its precision and caveats.              |
| `src/views/shared/`                  | Formatting, project labels, provider state, freshness policy and token/cost rendering. |
| `src/views/dashboard/types.ts`       | The view-model and message contracts between host and webview.                         |
| `src/views/dashboard/query.ts`       | Turns the selection into an analytics call; filtering only, no aggregation.            |
| `src/views/dashboard/contracts.ts`   | Optional analytics fields the UI is ready for but does not require.                    |
| `src/views/dashboard/view-model.ts`  | Builds the render-ready model, including every screen state.                           |
| `src/views/dashboard/html.ts`        | The webview shell, its CSP and the escaped model island.                               |
| `src/views/dashboard/webview/`       | The client bundle: DOM renderers and local UI state only.                              |
| `media/dashboard.css`                | Presentation, entirely on VS Code theme variables.                                     |
| `src/views/sidebar/summary-model.ts` | The Activity Bar tree, described without VS Code types.                                |

The webview computes no metric. It receives formatted values and decides only ordering, search, pagination and expansion. The panel runs under `default-src 'none'` with a nonce-scoped script and no inline style or script.

## Current limitations

- Provider file formats can evolve; malformed or unsupported sessions are isolated and reported through sanitized diagnostics in the **Agentstat** output channel.
- The extension does not attempt to reconstruct usage from desktop-app SQLite databases.
- Cost, quota limits, reasoning tokens, and cached-token semantics are shown only when the provider writes reliable local fields.
- Aggregated input/output/cached/reasoning totals, period-over-period comparison, and daily series for requests and duration are rendered as soon as analytics publishes them, and reported as unavailable until then.
- Cost accuracy is bounded by the price catalogue's age and by cache-token granularity; see the cost section above.
- Very large active JSONL sessions are still parsed as complete files when their size or modification time changes; collection remains asynchronous and concurrency-limited.

## Marketplace configuration

The package is configured for the `atxme` Marketplace publisher and the `atxme/agentstat` repository. The `atxme` publisher must exist in Visual Studio Marketplace before the release workflow can publish; the required trusted publisher policy is described in the release section above.
