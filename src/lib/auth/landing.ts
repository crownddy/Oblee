/**
 * Where a successful sign-in lands. Administrators open the dashboard, everyone
 * else keeps the member profile; an explicit `next` always wins so a shared link
 * still returns to the page it came from.
 */
export const ADMIN_HOME = "/admin";
export const MEMBER_HOME = "/profile";

export function landingPathFor(isAdmin: boolean): string {
  return isAdmin ? ADMIN_HOME : MEMBER_HOME;
}

export function resolveLoginDestination(requested: string | null, isAdmin: boolean): string {
  return requested || landingPathFor(isAdmin);
}
