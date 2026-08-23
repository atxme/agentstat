export type CollectionStage = "discovered" | "read" | "parsed" | "skipped" | "failed";

export type DiagnosticReason =
  | "permission"
  | "invalid-json"
  | "unsupported-schema"
  | "incomplete-file"
  | "read-error"
  | "parse-error";

export interface DiagnosticIssue {
  stage: "skipped" | "failed";
  reason: DiagnosticReason;
  count: number;
}

export interface CollectionDiagnostics {
  discovered: number;
  read: number;
  parsed: number;
  skipped: number;
  failed: number;
  reused: number;
  issues: DiagnosticIssue[];
}

export function emptyDiagnostics(): CollectionDiagnostics {
  return {
    discovered: 0,
    read: 0,
    parsed: 0,
    skipped: 0,
    failed: 0,
    reused: 0,
    issues: [],
  };
}

export function addIssue(
  diagnostics: CollectionDiagnostics,
  stage: DiagnosticIssue["stage"],
  reason: DiagnosticReason,
  count = 1,
): void {
  diagnostics[stage] += count;
  const issue = diagnostics.issues.find(
    (candidate) => candidate.stage === stage && candidate.reason === reason,
  );
  if (issue) issue.count += count;
  else diagnostics.issues.push({ stage, reason, count });
}

export function mergeDiagnostics(
  ...values: readonly CollectionDiagnostics[]
): CollectionDiagnostics {
  const merged = emptyDiagnostics();
  for (const value of values) {
    merged.discovered += value.discovered;
    merged.read += value.read;
    merged.parsed += value.parsed;
    merged.skipped += value.skipped;
    merged.failed += value.failed;
    merged.reused += value.reused;
    for (const issue of value.issues) addIssueWithoutStageCount(merged, issue);
  }
  return merged;
}

function addIssueWithoutStageCount(
  diagnostics: CollectionDiagnostics,
  issue: DiagnosticIssue,
): void {
  const current = diagnostics.issues.find(
    (candidate) => candidate.stage === issue.stage && candidate.reason === issue.reason,
  );
  if (current) current.count += issue.count;
  else diagnostics.issues.push({ ...issue });
}

export function reasonFromError(error: unknown): "permission" | "read-error" {
  if (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error.code === "EACCES" || error.code === "EPERM")
  ) {
    return "permission";
  }
  return "read-error";
}
