import Script from "next/script";
import { TIKTOK_VIDEOS } from "@/lib/social";
import styles from "./TikTokVideos.module.css";

/** Only videos posted by the official account are ever embedded. */
const OFFICIAL_VIDEO = /^https:\/\/(?:www\.)?tiktok\.com\/@officialoblee\/video\/(\d{8,25})(?:[?#].*)?$/;

export function officialTikTokVideoId(url: string): string | null {
  const match = OFFICIAL_VIDEO.exec(url.trim());
  return match?.[1] ?? null;
}

/**
 * TikTok's supported embed: a `blockquote.tiktok-embed` per video plus their
 * `embed.js`, which replaces it with the player. Nothing renders while the
 * owner's list is empty, so the page never ships a placeholder.
 */
export function TikTokVideos({ videos = TIKTOK_VIDEOS }: { videos?: readonly string[] } = {}) {
  const embeds = videos
    .map((url) => ({ url: url.trim(), id: officialTikTokVideoId(url) }))
    .filter((video): video is { url: string; id: string } => video.id !== null);

  if (embeds.length === 0) return null;

  return (
    <section className={styles.section} aria-labelledby="tiktok-videos">
      <h2 id="tiktok-videos">On TikTok</h2>
      <p className={styles.lede}>Public videos from @officialoblee.</p>
      <div className={styles.grid}>
        {embeds.map(({ url, id }) => (
          <blockquote key={id} className="tiktok-embed" cite={url} data-video-id={id}>
            <section>
              <a href={url} target="_blank" rel="noopener noreferrer">
                Watch this video on TikTok
              </a>
            </section>
          </blockquote>
        ))}
      </div>
      <Script src="https://www.tiktok.com/embed.js" strategy="afterInteractive" />
    </section>
  );
}
