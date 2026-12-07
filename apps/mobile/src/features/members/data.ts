import {
  REPORT_REASONS,
  reportNeedsDetails,
  type ReportReasonCode,
  type TranslationKey,
} from "@eraya/i18n";
import {
  DEFAULT_DISCOVERY_REACH,
  NO_AVAILABILITY,
  isDiscoveryReach,
  type DiscoveryAvailability,
  type DiscoveryReach,
} from "@eraya/discovery";

import { recordProductEvent } from "@/features/membership/analytics";
import { supabase } from "@/lib/supabase/client";
import type {
  Conversation,
  DiscoveryFilters,
  Member,
  Message,
} from "@/features/members/types";
import type { Database } from "@/lib/supabase/database.types";
import { contentRefusalKey } from "@/features/account/content-refusal";

/**
 * Reading and writing the things members do to each other.
 *
 * Everything goes through a database function. There is no `select * from
 * profiles` anywhere in this app and there must not be: `member_card` is the
 * privacy boundary, it is enforced by `security definer` functions, and a client
 * that queried the table directly would be relying on RLS to hide columns rather
 * than on a function to never return them.
 *
 * The same functions serve the web app. Neither client owns a rule.
 */

type RawCard = Database["public"]["CompositeTypes"]["member_card"];

function toMember(row: RawCard): Member {
  return {
    id: row.id ?? "",
    firstName: row.first_name ?? "",
    age: row.age,
    city: row.city,
    state: row.state,
    relationshipStatus: row.relationship_status,
    gender: row.gender,
    religion: row.religion ?? null,
    languages: row.languages ?? [],
    about: row.about,
    lookingFor: row.looking_for,
    photoPath: row.photo_path,
    photoCount: row.photo_count ?? 0,
    /*
     * `Boolean(undefined)` is false, which is exactly right for the window
     * between a build shipping and the migration being applied: the field is
     * simply absent from the composite, and the card renders as it does today.
     */
    photosRestricted: Boolean(row.photos_restricted),
    phoneVerified: Boolean(row.phone_verified),
    emailVerified: Boolean(row.email_verified),
  };
}

// ---------------------------------------------------------------------------
// Photos
// ---------------------------------------------------------------------------

/**
 * A short-lived URL for a stored photo.
 *
 * The bucket is private, so a path is not an image: it has to be signed, and the
 * signature is checked against the storage policies -- which refuse if either
 * person has blocked the other. An hour is long enough that scrolling a list
 * never re-signs, and short enough that a URL copied out of the app stops
 * working the same afternoon.
 *
 * Results are memoised for the process lifetime because a discovery list
 * re-renders often and each render would otherwise be a network call per face.
 */
const signedUrls = new Map<string, { url: string; expires: number }>();
const SIGNED_URL_TTL_SECONDS = 3600;

export async function photoUrlFor(
  path: string | null,
): Promise<string | null> {
  if (!path) return null;

  const cached = signedUrls.get(path);
  if (cached && cached.expires > Date.now()) return cached.url;

  const { data, error } = await supabase.storage
    .from("profile-photos")
    .createSignedUrl(path, SIGNED_URL_TTL_SECONDS);

  if (error || !data?.signedUrl) return null;

  signedUrls.set(path, {
    url: data.signedUrl,
    // Re-sign a minute early rather than handing out a URL about to expire.
    expires: Date.now() + (SIGNED_URL_TTL_SECONDS - 60) * 1000,
  });

  return data.signedUrl;
}

/** Signs a page of results in one pass, so a list is one round of requests. */
export async function withPhotoUrls(
  members: Member[],
): Promise<(Member & { photoUrl: string | null })[]> {
  const urls = await Promise.all(
    members.map((member) => photoUrlFor(member.photoPath)),
  );
  return members.map((member, index) => ({
    ...member,
    photoUrl: urls[index] ?? null,
  }));
}

// ---------------------------------------------------------------------------
// Discovery
// ---------------------------------------------------------------------------

export const DISCOVERY_PAGE_SIZE = 10;

/**
 * A page of introductions, and whether asking for it worked.
 *
 * The failure is reported rather than folded into an empty array. They are not
 * the same thing and the screen must not say they are: "nobody to introduce
 * today" in place of "this did not load" tells a member the product is empty
 * when it is in fact broken, and leaves them nothing to retry because nothing
 * looked wrong.
 */
export type IntroductionPage = { members: Member[]; failed: boolean };

export async function getIntroductions(
  filters: DiscoveryFilters,
  page = 0,
): Promise<IntroductionPage> {
  const { data, error } = await supabase.rpc("discover_members", {
    max_results: DISCOVERY_PAGE_SIZE,
    page_offset: page * DISCOVERY_PAGE_SIZE,
    /*
     * An unset filter is omitted rather than sent as null. PostgREST types its
     * arguments as optional, and leaving one out lets the function's own default
     * apply -- which is where "no filter" is defined, in SQL, once.
     */
    min_age: filters.minAge ?? undefined,
    max_age: filters.maxAge ?? undefined,
    city_ids: filters.cityIds.length ? filters.cityIds : undefined,
    language_ids: filters.languageIds.length ? filters.languageIds : undefined,
    relationship_statuses: filters.relationshipStatuses.length
      ? filters.relationshipStatuses
      : undefined,
    religions: filters.religions.length ? filters.religions : undefined,
  });

  /*
   * Counted per fetch, which makes paging a view and scrolling not one.
   * `discover_members` is STABLE and cannot write, hence the separate call.
   * Never awaited, and a failure is silent: a funnel measurement must not delay
   * the deck or surface itself to the member.
   *
   * ❗ `recordProductEvent` rather than `record_discovery_view()`, so the row
   * carries a platform. The zero-argument function still exists and is still
   * granted, because APKs already on people's phones call it -- giving it a
   * parameter with a default would have made that call ambiguous and broken
   * discovery on every installed build. It records the same event name, so
   * nothing about the count changes; only the column that was null 3034 times
   * out of 3060.
   */
  recordProductEvent("discovery_viewed");

  if (error || !data) return { members: [], failed: true };
  return { members: (data as RawCard[]).map(toMember), failed: false };
}

/**
 * Every photo of one member, already signed.
 *
 * A separate call from the card, which carries only the first path -- a list
 * renders one picture per person, and fetching the rest for rows nobody opens is
 * waste on mobile data. The visibility rule is the same one `member_profile`
 * applies, so a blocked member's photos are not reachable here either.
 */
// ---------------------------------------------------------------------------
// How far to look
// ---------------------------------------------------------------------------
//
// The preference lives on the member's own row rather than on this device, so
// it survives a sign-out and follows them to the website. `discover_members`
// reads it there and gained no parameter, which is what makes the setting work
// for builds that have never heard of it.
//
// ❗ Every read here tolerates the column being absent. The migration is
// applied separately from the release, so a build can reach a member's phone
// before the column exists -- and the only honest thing to do in that window is
// offer no control at all. A control whose write cannot land has the member
// press it, see nothing happen, and conclude the app is broken.

export type ReachSettings =
  | { available: false }
  | { available: true; reach: DiscoveryReach };

export async function getDiscoveryReach(): Promise<ReachSettings> {
  const { data: auth } = await supabase.auth.getUser();
  const me = auth.user?.id;
  if (!me) return { available: false };

  const { data, error } = await supabase
    .from("profiles")
    .select("discovery_reach")
    .eq("id", me)
    .maybeSingle();

  /*
   * An absent column and a genuine failure get the same answer, deliberately,
   * so there is nothing here to distinguish `42703` / `PGRST204` from a dropped
   * connection. Both mean "do not draw the control": showing a member a reach
   * that may not be the one in force is worse than showing none, and the deck
   * is correct either way because the database applies the stored value
   * whether or not this screen managed to read it.
   */
  if (error || !data) return { available: false };

  const value = (data as { discovery_reach?: unknown }).discovery_reach;
  return {
    available: true,
    reach: isDiscoveryReach(value) ? value : DEFAULT_DISCOVERY_REACH,
  };
}

/**
 * Save how far this member wants Eraya to look.
 *
 * An ordinary own-row update through "Members can update their own profile",
 * the policy every other profile field is written through. The id comes from
 * the session, never from an argument, so there is nothing here that could be
 * pointed at somebody else's preference.
 *
 * ❗ Only ever called from a press. Nothing calls it on mount, from a focus
 * effect, or in an empty-deck branch -- a preference that changes by arriving
 * at a screen is not a preference.
 */
export async function setDiscoveryReach(reach: DiscoveryReach): Promise<boolean> {
  if (!isDiscoveryReach(reach)) return false;

  const { data: auth } = await supabase.auth.getUser();
  const me = auth.user?.id;
  if (!me) return false;

  const { error } = await supabase
    .from("profiles")
    .update({ discovery_reach: reach })
    .eq("id", me);

  return !error;
}

export type AvailabilityResult =
  | { available: false }
  | { available: true; counts: DiscoveryAvailability };

/**
 * How many eligible people lie in each tier, under the filters in force.
 *
 * What lets an empty deck say how many people are further away rather than
 * shrug. It ignores the member's reach on purpose -- its job is to describe
 * what is beyond it -- and returns counts only, so it discloses that people
 * exist and never who.
 */
export async function getDiscoveryAvailability(
  filters: DiscoveryFilters,
): Promise<AvailabilityResult> {
  const { data, error } = await supabase.rpc("discovery_availability", {
    min_age: filters.minAge ?? undefined,
    max_age: filters.maxAge ?? undefined,
    city_ids: filters.cityIds.length ? filters.cityIds : undefined,
    language_ids: filters.languageIds.length ? filters.languageIds : undefined,
    relationship_statuses: filters.relationshipStatuses.length
      ? filters.relationshipStatuses
      : undefined,
    religions: filters.religions.length ? filters.religions : undefined,
  });

  if (error) return { available: false };

  const row = (Array.isArray(data) ? data[0] : data) as
    | { in_city?: number; in_state?: number; elsewhere?: number }
    | null
    | undefined;
  if (!row) return { available: true, counts: NO_AVAILABILITY };

  return {
    available: true,
    counts: {
      inCity: Number(row.in_city ?? 0),
      inState: Number(row.in_state ?? 0),
      elsewhere: Number(row.elsewhere ?? 0),
    },
  };
}

export async function getMemberPhotos(id: string): Promise<string[]> {
  const { data, error } = await supabase.rpc("member_photos", {
    member_id: id,
  });

  if (error || !data) return [];

  const urls = await Promise.all(
    data.map((row) => photoUrlFor(row.storage_path)),
  );
  return urls.filter((url): url is string => Boolean(url));
}

export async function getMember(id: string): Promise<Member | null> {
  const { data, error } = await supabase.rpc("member_profile", {
    member_id: id,
  });

  if (error || !data) return null;
  const rows = data as RawCard[];
  return rows[0] ? toMember(rows[0]) : null;
}

// ---------------------------------------------------------------------------
// Interest
// ---------------------------------------------------------------------------

export type InterestOutcome =
  | { ok: true; connectionId: string | null }
  | { ok: false; messageKey: TranslationKey };

/**
 * Expressing interest, or passing.
 *
 * One database call does both the record and the connection, atomically. Doing
 * it in two -- insert the interest, then check whether theirs exists, then
 * create the connection -- has a race in it where two people tap at the same
 * moment and either get two connections or none.
 *
 * The returned id is non-null exactly when this decision completed a mutual
 * pair, which is what the screen uses to show the connection moment.
 */
export async function expressInterest(
  targetId: string,
  decision: "interested" | "passed",
): Promise<InterestOutcome> {
  const { data, error } = await supabase.rpc("express_interest", {
    target_id: targetId,
    decision,
  });

  if (error) {
    return {
      ok: false,
      messageKey: "failures.actionFailedMoment",
    };
  }

  return { ok: true, connectionId: (data as string | null) ?? null };
}

/**
 * Undoing the last pass.
 *
 * Returns the id that came back, or null when there was nothing to undo or the
 * daily allowance is spent. The allowance lives in the entitlements table and is
 * counted in the database, so a client cannot award itself more.
 */
export async function revertLastPass(): Promise<string | null> {
  const { data, error } = await supabase.rpc("revert_last_pass");
  if (error) return null;
  return (data as string | null) ?? null;
}

export async function revertsRemaining(): Promise<number> {
  const { data, error } = await supabase.rpc("reverts_remaining");
  if (error || typeof data !== "number") return 0;
  return data;
}

// ---------------------------------------------------------------------------
// Interest received
// ---------------------------------------------------------------------------

/**
 * How many people have expressed interest. Never who.
 *
 * There is no companion call returning the identities, at any tier -- the one
 * that used to was deleted rather than gated, so this is not a summary of
 * something richer the app could ask for instead. See
 * `supabase/migrations/20260920100100_interest_awareness.sql`.
 *
 * Zero when the call fails, because zero is the value that renders nothing. The
 * alternative is showing an invented number on a screen whose whole claim is
 * that its numbers are real.
 */
export async function getInterestsReceivedCount(): Promise<number> {
  const { data, error } = await supabase.rpc("interests_received_count");
  if (error || typeof data !== "number") return 0;
  return data;
}

// ---------------------------------------------------------------------------
// Conversations
// ---------------------------------------------------------------------------

type RawConversation =
  Database["public"]["CompositeTypes"]["conversation_row"];

/**
 * Conversations, and whether asking for them worked.
 *
 * Same reasoning as `getIntroductions`: an empty list and a failed request are
 * different facts, and a screen that renders "no conversations yet" for a
 * dropped connection tells somebody their messages are gone.
 */
export type ConversationList = { conversations: Conversation[]; failed: boolean };

export async function getConversations(): Promise<ConversationList> {
  const { data, error } = await supabase.rpc("my_conversations");

  if (error || !data) return { conversations: [], failed: true };

  const conversations = (data as RawConversation[])
    .filter((row) => row.member?.id)
    .map((row) => ({
      connectionId: row.connection_id ?? "",
      member: toMember(row.member as RawCard),
      lastMessage: row.last_message,
      lastMessageAt: row.last_message_at,
      lastMessageFromMe: Boolean(row.last_message_from_me),
      unread: Boolean(row.unread),
      endedAt: row.ended_at,
      endedByMe: Boolean(row.ended_by_me),
    }));

  return { conversations, failed: false };
}

export const MESSAGE_PAGE_SIZE = 40;

/**
 * A conversation's messages, newest page first.
 *
 * Paged from the end: a long conversation should open at the bottom without
 * downloading two years of it. `before` walks backwards when someone scrolls up.
 */
export async function getMessages(
  connectionId: string,
  myId: string,
  before?: string,
): Promise<Message[]> {
  let query = supabase
    .from("messages")
    .select("id, body, created_at, sender_id")
    .eq("connection_id", connectionId)
    .order("created_at", { ascending: false })
    .limit(MESSAGE_PAGE_SIZE);

  if (before) query = query.lt("created_at", before);

  const { data, error } = await query;

  if (error || !data) return [];

  // Reversed here so the caller always has oldest-first, which is the order a
  // conversation reads in.
  return data
    .map((row) => ({
      id: row.id,
      body: row.body,
      createdAt: row.created_at,
      fromMe: row.sender_id === myId,
    }))
    .reverse();
}

export type SendResult = { ok: true } | { ok: false; messageKey: TranslationKey };

export async function sendMessage(
  connectionId: string,
  body: string,
): Promise<SendResult> {
  const trimmed = body.trim();
  if (!trimmed) return { ok: false, messageKey: "failures.writeSomething" };

  const { data: auth } = await supabase.auth.getUser();
  const senderId = auth.user?.id;

  if (!senderId) {
    return { ok: false, messageKey: "failures.sessionExpired" };
  }

  const { error } = await supabase
    .from("messages")
    .insert({ connection_id: connectionId, sender_id: senderId, body: trimmed });

  if (error) {
    /*
     * Screening refused the words. Checked before the policy case because it is
     * the only outcome here that the member can act on -- "that did not send"
     * invites sending the same thing again, which cannot work.
     */
    const refusal = contentRefusalKey(error);
    if (refusal) return { ok: false, messageKey: refusal };

    /*
     * The insert policy refuses when the connection has ended or was never
     * mutual. That is the product rule doing its job rather than a fault, so it
     * gets a sentence that explains rather than "something went wrong".
     */
    if (error.code === "42501") {
      return {
        ok: false,
        messageKey: "failures.conversationEnded",
      };
    }
    return { ok: false, messageKey: "failures.sendFailed" };
  }

  return { ok: true };
}

/** Records that the caller opened a conversation. Writes only their own marker. */
export async function markConversationRead(
  connectionId: string,
): Promise<void> {
  await supabase.rpc("mark_conversation_read", { connection_id: connectionId });
}

// ---------------------------------------------------------------------------
// Safety
// ---------------------------------------------------------------------------

export async function endConnection(connectionId: string): Promise<boolean> {
  const { error } = await supabase
    .from("connections")
    .update({ ended_at: new Date().toISOString() })
    .eq("id", connectionId);

  return !error;
}

export async function blockMember(targetId: string): Promise<boolean> {
  const { data: auth } = await supabase.auth.getUser();
  const me = auth.user?.id;
  if (!me) return false;

  const { error } = await supabase
    .from("member_blocks")
    .insert({ blocker_id: me, blocked_id: targetId });

  return !error;
}

/**
 * What a report is allowed to say.
 *
 * The categories themselves live in `@eraya/i18n` beside their translations,
 * because the website offers the same list in the same order and two copies of
 * it would drift. The labels were hard-coded here and in English only, which
 * meant somebody using the app in Tamil chose their reason from a list they
 * could not read.
 */
export type ReportOutcome =
  | { ok: true }
  | { ok: false; problem: "reason" | "details" | "failed" };

/**
 * Reporting somebody, which blocks them.
 *
 * One RPC rather than an insert followed by an insert. The two-call version
 * could file the report and then fail to write the block, which leaves someone
 * who has just said they are frightened of a member still visible to them --
 * `report_and_block_member` writes both rows or neither.
 *
 * The two checks below are a courtesy, not the boundary: the database refuses
 * an unknown reason by the type of the argument and an empty "other" by a check
 * constraint, whatever this client believes.
 */
export async function reportAndBlockMember(
  targetId: string,
  reason: ReportReasonCode,
  details: string,
): Promise<ReportOutcome> {
  if (!REPORT_REASONS.includes(reason)) return { ok: false, problem: "reason" };

  const trimmed = details.trim();
  if (reportNeedsDetails(reason) && !trimmed) {
    return { ok: false, problem: "details" };
  }

  const { error } = await supabase.rpc("report_and_block_member", {
    p_target: targetId,
    p_reason: reason,
    p_details: trimmed || undefined,
  });

  return error ? { ok: false, problem: "failed" } : { ok: true };
}

// ---------------------------------------------------------------------------
// Home
// ---------------------------------------------------------------------------

export type HomeSummary = {
  introductions: number;
  newConnections: number;
  unreadConversations: number;
  interestsReceived: number;
};

/** Four counts in one call, all of them real. */
export async function getHomeSummary(): Promise<HomeSummary> {
  const { data, error } = await supabase.rpc("home_summary");

  const row = Array.isArray(data) ? data[0] : null;

  if (error || !row) {
    return {
      introductions: 0,
      newConnections: 0,
      unreadConversations: 0,
      interestsReceived: 0,
    };
  }

  return {
    introductions: row.introductions ?? 0,
    newConnections: row.new_connections ?? 0,
    unreadConversations: row.unread_conversations ?? 0,
    interestsReceived: row.interests_received ?? 0,
  };
}

// ---------------------------------------------------------------------------
// Activity indicators
// ---------------------------------------------------------------------------

export type ActivitySummary = {
  /** Connections made since this member last opened the Connections tab. */
  newConnections: number;
  /** Conversations with something unread. Conversations, never messages. */
  unreadConversations: number;
};

const NO_ACTIVITY: ActivitySummary = {
  newConnections: 0,
  unreadConversations: 0,
};

/**
 * What is waiting, for the tab badges.
 *
 * Zero on any failure. A badge is a hint, and the honest behaviour when the
 * hint cannot be fetched is to show nothing -- a stale number would send
 * somebody to a tab with nothing on it, and an error state on the tab bar of
 * every screen would be a far larger wrong than a badge that arrives a moment
 * late.
 *
 * `connections_needing_attention` is ignored here. It exists for the web, which
 * has no Messages destination and needs one badge to speak for both; the app
 * has both tabs and each says its own thing.
 */
export async function getActivitySummary(): Promise<ActivitySummary> {
  const { data, error } = await supabase.rpc("activity_summary");

  const row = Array.isArray(data) ? data[0] : null;
  if (error || !row) return NO_ACTIVITY;

  return {
    newConnections: row.new_connections ?? 0,
    unreadConversations: row.unread_conversations ?? 0,
  };
}

/**
 * Records that the caller has opened their Connections list.
 *
 * The timestamp is the server's. A client sending its own can send one from
 * next year, and a watermark in the future switches the badge off for every
 * connection they make afterwards -- see the migration.
 */
export async function markConnectionsSeen(): Promise<void> {
  await supabase.rpc("mark_connections_seen");
}
