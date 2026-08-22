# AI Usage

AI Usage is a local-first VS Code extension for understanding usage of AI coding agents. It aggregates provider-owned metadata into a compact dashboard without an account, API key, external server, telemetry, prompts, responses, or source-code contents.

## Supported providers

- **Codex CLI**: reads rollout JSONL files below `CODEX_HOME/sessions` and `CODEX_HOME/archived_sessions` (default `~/.codex`).
- **Claude Code**: reads top-level session JSONL files below `CLAUDE_CONFIG_DIR/projects` (default `~/.claude/projects`), excluding subagent directories.

Detection and parsing are intentionally separate. If a provider is installed but does not expose readable session files, the dashboard reports that state and leaves unavailable metrics blank.

## Metrics

When present in local provider data, AI Usage shows total tokens, sessions, provider/model/project breakdowns, daily activity, recent session metadata, request counts, and session duration. Token fields remain optional; missing values are never silently changed to zero.

## Privacy model

Provider files are read-only. AI Usage parses only metadata needed for aggregation and never stores prompt text, response text, source code, credentials, API keys, or environment secrets. The normalized cache is stored in VS Code global storage, outside repositories, and can be rebuilt or discarded at any time. No data leaves the machine.

The extension does not read Codex or Claude browser databases, account files, billing APIs, or desktop-app databases. It also does not estimate cost or quota usage.

## Development

```sh
npm install
npm run lint
npm run test
npm run build
```

Press `F5` in VS Code to launch an Extension Development Host. Open the Command Palette and run **AI Usage: Open Dashboard**.

## Release

Releases are tag-driven. Update `version` in `package.json`, update `CHANGELOG.md`, commit the change, and push a matching tag:

```sh
git tag v0.1.0
git push origin v0.1.0
```

The [release workflow](.github/workflows/release.yml) runs all checks, verifies that the tag matches `package.json`, builds a `.vsix`, publishes it to the Visual Studio Marketplace, and attaches it to a GitHub Release. Marketplace publishing uses GitHub Actions OIDC by default; configure a trusted publisher policy for the `atxme/AI-Usage` repository and the `Release VSIX` workflow. A `VSCE_PAT` repository secret is supported as a temporary fallback, but OIDC is preferred for long-term automation.

## Architecture

Provider discovery finds read-only source files. Provider adapters parse their formats into the provider-independent `UsageRecord` model. `UsageService` isolates provider failures and writes a recoverable normalized cache. Analytics aggregates records by period, provider, model, project, and day. The dashboard and Activity Bar summary consume only normalized aggregates and safe session metadata.

## Current limitations

- Provider file formats can evolve; malformed or unsupported sessions are skipped and logged to the **AI Usage** output channel.
- The extension does not attempt to reconstruct usage from desktop-app SQLite databases.
- Cost, quota limits, reasoning tokens, and cached-token semantics are shown only when the provider writes reliable local fields.
- A refresh currently reparses discovered provider files. The cache protects the dashboard from startup work and is designed for future file-signature-based incremental collection.

## Marketplace configuration

The package is configured for the `atxme` Marketplace publisher and the `atxme/AI-Usage` repository. The `atxme` publisher must exist in Visual Studio Marketplace before the release workflow can publish; the one-time trusted publishing policy is described in the release section above.
