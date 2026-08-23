# Agentstat agent instructions

- Preserve the product principles: local-first, privacy-conscious, lightweight, provider-agnostic, and VS Code-native.
- Keep discovery, provider parsing, normalized domain types, storage, analytics, and presentation separated by responsibility.
- Providers implement `UsageProvider` and return `UsageRecord` values; provider-specific fields must not leak into analytics or views.
- Read provider data only. Never collect prompts, responses, source code, credentials, API keys, or secrets; never add telemetry or network calls.
- Missing metrics stay optional. Never turn an unknown into a zero, a partial total into an exact one, or an unpriced model into a free one.
- Cost is an estimate from the dated list-price catalogue in `src/domain/pricing.ts`. Label it as such, keep it out of parsers and analytics aggregates, and never contact a billing or quota API.
- Keep views declarative: build view models in the host, render them in the webview. No metric, aggregation, or availability decision belongs in client code.
- Use VS Code theme variables for every colour, keep the webview CSP nonce-based with no inline script or style, and give each interface state a useful action.
- Follow nearby implementations for naming, error handling, tests, and visual patterns. Add a new provider as an adapter plus sanitized fixtures and parser tests.
- Use strict TypeScript, minimal dependencies, VS Code semantic theme variables, and `apply_patch` for edits.
- Validate changes with `npm run lint`, `npm run test`, `npm run build`, and a VS Code Extension Development Host smoke test when UI or activation changes.

`AGENTS.md` is hot context. Preserve its concise structure when modifying it. Prefer tightening or replacing existing instructions instead of continually appending sections. Architecture explanations, implementation history, and provider-format details belong in dedicated documentation or code, not in this file.
