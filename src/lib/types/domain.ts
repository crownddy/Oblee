import type { ContactKind, EventCategory, EventStatus, NotificationCategory } from "@/lib/constants";
import type { NotificationKind } from "@/lib/types/database";

export type UserRole = "attendee" | "organiser" | "admin";

export interface Profile {
  id: string;
  fullName: string;
  role: UserRole;
  avatarUrl: string | null;
  createdAt: string;
}

export interface AdminUser extends Profile {
  email: string;
  /** False for accounts that still owe a date of birth (created before the 18+ rule). */
  ageVerified: boolean;
}

export interface EventContact {
  kind: ContactKind;
  caption: string;
  countryCode: string;
  value: string;
}

export interface TicketTier {
  name: string;
  price: number;
}

export interface EventTable {
  seats: number;
  quantity: number;
}

export interface EventSummary {
  id: string;
  title: string;
  category: EventCategory;
  venue: string;
  city: string | null;
  startsAt: string;
  timezone: string;
  isFree: boolean;
  ladiesFree: boolean;
  heroImageUrl: string | null;
  colorFrom: string;
  colorTo: string;
  status: EventStatus;
  visibility: "public" | "private";
  organiserId: string;
  /** Public profile name of the organiser, or null when the profile is missing. */
  organiserName: string | null;
  tags: string[];
  /** Cheapest ticket price in naira, or null when the event is free or has no pricing yet. */
  priceFrom: number | null;
  /** Ticket tiers the cheapest price was drawn from; 0 when the event has no pricing. */
  priceTierCount: number;
  /** True when the current viewer has saved the event. */
  isSaved: boolean;
}

export interface EventDetail extends EventSummary {
  /** Stored cover location: an object path in the private bucket, or an external link. */
  heroImagePath: string | null;
  description: string;
  securityNote: string;
  identityNote: string;
  publishedAt: string | null;
  archivedAt: string | null;
  tickets: TicketTier[];
  tables: EventTable[];
  contacts: EventContact[];
  organiserAvatarUrl: string | null;
  isFeatured: boolean;
  isOwner: boolean;
  isAdminViewer: boolean;
  /** True when the viewer is signed in and does not own the event. */
  canReport: boolean;
  isReportedByViewer: boolean;
}

export interface EventReport {
  id: string;
  eventId: string;
  eventTitle: string;
  reporterName: string;
  reason: string;
  details: string;
  status: "open" | "reviewing" | "resolved" | "dismissed";
  createdAt: string;
}

export interface FeaturedEvent {
  eventId: string;
  title: string;
  rank: number;
  startsAt: string;
  status: EventStatus;
}

export interface EventFilters {
  query?: string;
  category?: string;
  date?: string;
  page?: number;
  timezone?: string;
}

export interface EventListResult {
  events: EventSummary[];
  total: number;
  page: number;
  pageCount: number;
}

export interface AppNotification {
  id: string;
  kind: NotificationKind;
  title: string;
  body: string;
  eventId: string | null;
  eventTitle: string | null;
  /** Only set when the viewer may still open the event. */
  eventHref: string | null;
  /** Category alerts carry the event facts the card needs. */
  eventCategory?: EventCategory | null;
  eventImageUrl?: string | null;
  eventColorFrom?: string | null;
  eventColorTo?: string | null;
  createdAt: string;
  readAt: string | null;
}

export interface NotificationPreferences {
  allEnabled: boolean;
  savedEventsEnabled: boolean;
  reminderDayBeforeTime: string;
  reminderEventDayTime: string;
  timezone: string;
  categories: NotificationCategory[];
}

export interface Viewer {
  id: string;
  email: string;
  profile: Profile | null;
}
