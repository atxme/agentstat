/**
 * Turns raw provider grouping keys into labels that are safe and readable.
 *
 * Providers identify a project either by an absolute working directory (Codex)
 * or by an encoded directory name such as `-home-alice-my-app` (Claude Code).
 * Both forms embed the user's home path, so the dashboard never renders them
 * verbatim: only the project-identifying tail is shown.
 */

/** Root segments that are followed by a user or drive name in encoded paths. */
const USER_ROOTS = new Set(["home", "users", "root"]);
/** Root segments that are followed by a mount or drive name. */
const MOUNT_ROOTS = new Set(["mnt", "media", "volumes", "cygdrive"]);

function basename(value: string): string {
  const segments = value.split(/[\\/]+/).filter(Boolean);
  return segments[segments.length - 1] ?? value;
}

function decodeEncodedPath(value: string): string {
  const segments = value.replace(/^-+/, "").split("-").filter(Boolean);
  const root = segments[0]?.toLowerCase();
  const skip =
    root !== undefined && (USER_ROOTS.has(root) || MOUNT_ROOTS.has(root))
      ? // Drop the root and the user/drive segment that always follows it.
        2
      : 0;
  const tail = segments.slice(skip);
  return tail.length > 0 ? tail.join("-") : segments.join("-");
}

/**
 * @param raw grouping key produced by a provider adapter.
 * @returns a display label, or `undefined` when there is nothing to show.
 */
export function projectDisplayLabel(raw: string | undefined): string | undefined {
  const value = raw?.trim();
  if (!value) return undefined;
  if (/[\\/]/.test(value)) {
    const name = basename(value);
    return name || undefined;
  }
  if (value.startsWith("-")) {
    const decoded = decodeEncodedPath(value);
    return decoded || undefined;
  }
  return value;
}

/** Human-readable provider name kept in one place so views stay consistent. */
export function providerDisplayName(providerId: string): string {
  if (providerId === "codex") return "Codex";
  if (providerId === "claude") return "Claude Code";
  return providerId;
}
