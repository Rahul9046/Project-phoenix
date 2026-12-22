import { notFound } from "next/navigation";

import { isModerator } from "@/features/admin/access";
import { listPlayEmails } from "@/features/admin/beta-data";

/**
 * The Play Console tester list, as a CSV somebody pastes in by hand.
 *
 * This is the entire Google Play integration and it is meant to be. A Console
 * API integration needs a service account with permission to change tester
 * lists — a credential that can empty the list as easily as fill it — to save
 * one person a few minutes of copying. The brief rules it out and it would
 * have been the wrong trade anyway.
 *
 * ---------------------------------------------------------------------------
 * A GET that exports private addresses, so three things are deliberate
 * ---------------------------------------------------------------------------
 *   The guard answers 404, not 403. `requireModerator`'s reasoning applies to
 *   a route handler exactly as it does to a page: an unauthorised visitor
 *   learns the address is not a thing, rather than that it is a thing they
 *   cannot have. `notFound()` works in a handler and renders the 404 page.
 *
 *   `no-store`, because the response is a list of private email addresses and
 *   any cache between here and the operator is a copy of it.
 *
 *   The `is_moderator()` check happens AGAIN inside `admin_beta_play_emails`.
 *   The check here is what returns a tidy 404; the one in Postgres is what
 *   actually holds.
 */

export const dynamic = "force-dynamic";

/**
 * RFC 4180 quoting, applied to every field rather than only the risky ones.
 *
 * An email address with a comma in it is not a thing, but a `registered_at`
 * rendered by some future change might be, and a CSV that is correct only for
 * the data it happens to hold today is a CSV that breaks silently — one shifted
 * column in a tester list is somebody never invited.
 */
function csvField(value: string): string {
  return `"${value.replace(/"/g, '""')}"`;
}

export async function GET(request: Request) {
  if (!(await isModerator())) notFound();

  const url = new URL(request.url);
  const onlyUninvited = url.searchParams.get("all") !== "1";

  const rows = await listPlayEmails(onlyUninvited);

  const lines = [
    ["email", "registered_at", "invited_at"].join(","),
    ...rows.map((row) =>
      [
        csvField(row.playEmail),
        csvField(row.registeredAt),
        csvField(row.invitedAt ?? ""),
      ].join(","),
    ),
  ];

  /*
   * A BOM, because the one thing anybody does with this file is open it in
   * Excel, and Excel reads a BOM-less UTF-8 CSV as the system codepage. Every
   * address here is ASCII today; a name or a note added to this export later
   * would not be, and the failure would be silent mojibake in a file somebody
   * pastes into Google's tester list.
   */
  const body = "﻿" + lines.join("\r\n") + "\r\n";

  const stamp = new Date()
    .toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" })
    .replace(/-/g, "");

  return new Response(body, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="eraya-beta-testers-${
        onlyUninvited ? "uninvited" : "all"
      }-${stamp}.csv"`,
      "cache-control": "no-store, max-age=0",
    },
  });
}
