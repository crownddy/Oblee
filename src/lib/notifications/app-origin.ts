/**
 * Classifies the origin the scheduler posts to. Backs the deployment runbook: a
 * deployment-specific URL must fail closed, because resuming the scheduler
 * against it would send work to an old build.
 *
 * The check is a heuristic over the host name, so every ambiguous shape is
 * classified as deployment_specific rather than guessed safe.
 */
export type AppOriginClass = "stable_alias" | "custom_domain" | "deployment_specific" | "invalid";

export function classifyAppOrigin(value: string): AppOriginClass {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return "invalid";
  }

  if (url.protocol !== "https:") return "invalid";

  const host = url.hostname.toLowerCase();
  if (host === "vercel.app") return "invalid";
  if (!host.endsWith(".vercel.app")) return "custom_domain";

  const label = host.slice(0, -".vercel.app".length);
  if (!label || label.includes(".")) return "deployment_specific";

  // Vercel deployment URLs are <project>-<hash>-<scope>; a stable alias has at
  // most one hyphen.
  return label.split("-").filter(Boolean).length >= 3 ? "deployment_specific" : "stable_alias";
}

export function isSafeSchedulerOrigin(value: string): boolean {
  const kind = classifyAppOrigin(value);
  return kind === "stable_alias" || kind === "custom_domain";
}
