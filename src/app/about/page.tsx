import type { Metadata } from "next";
import Link from "next/link";
import { TikTokVideos } from "@/components/about/TikTokVideos";
import { BrandLogo } from "@/components/brand/BrandLogo";
import { SiteHeader } from "@/components/layout/SiteHeader";
import { getViewer } from "@/lib/auth/session";
import { CATEGORIES } from "@/lib/constants";
import { OPEN_GRAPH_IMAGE, socialCard } from "@/lib/seo";
import { OFFICIAL_SITE, SNAPCHAT_PROFILE, TIKTOK_PROFILE } from "@/lib/social";
import styles from "./about.module.css";

const TITLE = "Oblee – Discover Events, Parties and Entertainment in Nigeria";
const DESCRIPTION =
  "Discover parties, events, carnivals and entertainment across Nigeria with Oblee. Follow Oblee on TikTok for event discoveries, event coverage and the latest happenings.";

export const metadata: Metadata = {
  // `absolute` keeps the layout's "%s · Oblee" template from repeating the brand.
  title: { absolute: TITLE },
  description: DESCRIPTION,
  alternates: { canonical: "/about" },
  robots: { index: true, follow: true },
  openGraph: socialCard({ path: "/about", title: TITLE, description: DESCRIPTION }),
  twitter: {
    card: "summary_large_image",
    title: TITLE,
    description: DESCRIPTION,
    images: [OPEN_GRAPH_IMAGE],
  },
};

export const dynamic = "force-dynamic";

export default async function AboutPage() {
  const viewer = await getViewer();

  return (
    <div className="page">
      <SiteHeader signedIn={Boolean(viewer)} displayName={viewer?.profile?.fullName} />
      <div className="body">
        <div className="pad" style={{ paddingBottom: 32 }}>
          <section className={styles.hero}>
            <BrandLogo variant="splash" priority />
            <h1>Discover events, parties and entertainment in Nigeria</h1>
            <p className={styles.lede}>
              Oblee helps people find parties, carnivals, concerts and entertainment across Nigeria, and
              shares what is happening on TikTok.
            </p>
            <div className={styles.cta}>
              <Link className="btn" href="/explore">
                Explore events
              </Link>
              <a className="btn o" href={OFFICIAL_SITE} rel="me">
                oblee.online
              </a>
            </div>
          </section>

          <section className={styles.block} aria-labelledby="about-what">
            <h2 id="about-what">What Oblee does</h2>
            <p>
              Oblee is an event discovery and coverage platform for Nigeria. Browse what is on, filter by
              category and date, and keep the events you like in one place.
            </p>
            <ul className={styles.points}>
              <li>Discover parties, concerts, festivals, carnivals and owambe across the country.</li>
              <li>Follow Oblee on TikTok for event discoveries, event coverage and the latest happenings.</li>
              <li>Save events and get reminders so nothing you care about passes you by.</li>
            </ul>
          </section>

          <section className={styles.block} aria-labelledby="about-find">
            <h2 id="about-find">Find something to do</h2>
            <p>Start with everything that is on, or jump straight to a category.</p>
            <ul className={styles.links}>
              <li>
                <Link href="/explore">All events</Link>
              </li>
              {CATEGORIES.map((category) => (
                <li key={category.value}>
                  <Link href={`/explore?cat=${category.value}`}>{category.label}</Link>
                </li>
              ))}
            </ul>
          </section>

          <section className={styles.block} aria-labelledby="about-follow">
            <h2 id="about-follow">Follow Oblee</h2>
            <p>These are the official Oblee accounts.</p>
            <a className={styles.social} href={TIKTOK_PROFILE} target="_blank" rel="me noopener noreferrer">
              <span>
                <b>TikTok</b>
                <small>@officialoblee</small>
              </span>
              <span aria-hidden="true">Follow →</span>
            </a>
            <a className={styles.social} href={SNAPCHAT_PROFILE} target="_blank" rel="me noopener noreferrer">
              <span>
                <b>Snapchat</b>
                <small>@official.oblee</small>
              </span>
              <span aria-hidden="true">Follow →</span>
            </a>
          </section>

          <TikTokVideos />

          <section className={styles.note} aria-labelledby="about-position">
            <h2 id="about-position">How Oblee works with organisers</h2>
            <p>
              Oblee shares event information and provides event discovery and coverage. Oblee is not the
              organiser, host, presenter or promoter of the events listed; each event is run by its own
              organiser.
            </p>
          </section>

          <p className={styles.legal}>
            <Link href="/terms">Terms of Use</Link> · <Link href="/privacy">Privacy Policy</Link>
          </p>
        </div>
      </div>
    </div>
  );
}
