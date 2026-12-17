/**
 * The official Oblee profiles. The About page renders these links and
 * `organisationJsonLd()` publishes them as `sameAs`, so the two can never
 * disagree about which account is official.
 */
export const OFFICIAL_SITE = "https://www.oblee.online";
export const TIKTOK_PROFILE = "https://www.tiktok.com/@officialoblee";
export const SNAPCHAT_PROFILE = "https://www.snapchat.com/@official.oblee";

export const OFFICIAL_PROFILES = [TIKTOK_PROFILE, SNAPCHAT_PROFILE] as const;

/**
 * Selected public videos from @officialoblee. Paste the full video URL, e.g.
 * https://www.tiktok.com/@officialoblee/video/7300000000000000000
 *
 * The section stays hidden while this list is empty: only videos the owner has
 * chosen are published, and no placeholder is ever rendered in their place.
 */
export const TIKTOK_VIDEOS: readonly string[] = [];
