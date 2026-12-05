/**
 * The commit the running deployment was built from. Public information for a
 * public repository; it lets an operator prove which build the production alias
 * is serving. Returns "unknown" when the platform does not expose it, and callers
 * must treat that as a failed verification rather than a pass.
 */
export function buildId(sha: string | null | undefined = process.env.VERCEL_GIT_COMMIT_SHA): string {
  const value = (sha ?? "").trim();
  return value ? value.slice(0, 12) : "unknown";
}
