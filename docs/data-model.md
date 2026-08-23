# Normalized usage data

Agentstat keeps provider parsing separate from analytics. Providers translate their local files into
sessions made of timestamped usage segments; analytics never interprets provider-specific fields.

## Token semantics

`TokenUsage` uses inclusive normalized totals:

- `inputTokens` is the complete input count when the provider format makes it knowable.
- `outputTokens` is the complete output count.
- `cachedTokens` is an informational subset of input.
- `reasoningTokens` is an informational subset of output.
- `totalTokens` is either supplied by the provider or derived only as `inputTokens + outputTokens`.

Cached and reasoning tokens are never added to `totalTokens`. `totalSource` distinguishes a provider
total, a certainly derived total, and an unknown total. `completeness` reports whether the inclusive
input/output breakdown is complete even when an explicit total is available. Missing fields remain
missing; only explicit numeric zeroes are treated as zero.

OpenAI usage reports cached input inside input and reasoning inside output, so both are normalized as
subsets. Claude usage reports uncached input separately from cache creation and cache reads, so its
adapter produces inclusive input only when both cache fields are available.

These rules follow the [OpenAI response usage schema](https://platform.openai.com/docs/api-reference/responses-streaming/response/refusal/delta), the [Codex `TokenUsage` implementation](https://github.com/openai/codex/blob/main/codex-rs/tui/src/token_usage.rs), and the [Claude usage schema](https://platform.claude.com/docs/en/api/messages/batches).

## Sessions and segments

A `UsageRecord` is the aggregate session view retained for presentation and storage. Its `segments`
carry the timestamp, model, and token usage needed for correct daily and model aggregation.
`startedAt` and `endedAt` cover the complete observed session; `timestamp` remains an alias for
`startedAt` for presentation compatibility. A session-level `model` exists only when all known
segments resolve to one model.

## Deduplication

Providers assign each segment an id that is stable across copies of a session file. Native event or
message ids are preferred. When no id exists, the parser derives one from the normalized event
timestamp, model, and usage metadata, never from the source path.

`deduplicateUsageRecords` merges data by `provider + sessionId`, then by segment id. This handles the
same session appearing in active and archived locations without merging sessions from different
providers. When duplicate segment snapshots differ, the deterministic preference is the snapshot
with the most complete normalized metadata, followed by its timestamp and serialized token data.

## Local-day analytics

Period boundaries and day labels use the extension host's local timezone. Local calendar arithmetic
is used instead of fixed 24-hour offsets so daylight-saving transitions retain the intended number
of calendar days. Future segments are excluded. Fixed periods contain explicit zero-valued days when
there is no activity; a day containing unknown token totals remains partial rather than becoming zero.
