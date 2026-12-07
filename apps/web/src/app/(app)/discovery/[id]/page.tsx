import Link from "next/link";
import { notFound } from "next/navigation";

import { appRoutes } from "@/features/app-shell/nav";
import { IntroductionCard } from "@/features/members/IntroductionCard";
import { MemberSafety } from "@/features/members/MemberSafety";
import { getMember } from "@/features/members/data";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Profile" };

/**
 * One person, in full.
 *
 * The same fields as the introduction card, given room. There is nothing extra
 * to unlock here and no "see more" — a profile that withholds its middle to sell
 * a subscription is the pattern this product is trying not to be.
 */
export default async function MemberPage({
  params,
}: PageProps<"/discovery/[id]">) {
  const { id } = await params;
  const member = await getMember(id);

  if (!member) notFound();

  /*
   * Recorded on the route, not inside `getMember`. That function is also how a
   * connection row and a conversation header get their member, so counting
   * there would report a profile view every time somebody opened their own
   * messages. Opening this page is the thing that actually happened.
   *
   * The event records that a profile was viewed, never which one -- there is no
   * parameter for a member id, so who looked at whom cannot be reconstructed.
   *
   * ❗ `record_product_event` with a platform rather than the zero-argument
   * `record_profile_view()`, for the reason given in `getIntroductions`: the
   * old function cannot gain a parameter without breaking the installed APKs
   * that call it, and the platform column was null on 3034 of 3060 rows.
   */
  void (await createClient())
    .rpc("record_product_event", {
      event_name: "profile_viewed",
      platform: "web",
    })
    .then(undefined, () => {});

  return (
    <div className="mx-auto w-full max-w-2xl px-5 py-10 sm:px-8 sm:py-14 lg:px-12">
      <Link
        href={appRoutes.discovery}
        className="inline-flex min-h-11 items-center gap-1.5 text-[0.95rem] text-ink-muted transition-colors hover:text-ink"
      >
        <span aria-hidden="true">&lsaquo;</span> Back
      </Link>

      <div className="mt-6">
        <IntroductionCard member={member} />
      </div>

      {/* Reporting needs no connection. Somebody looking at a profile that is
          plainly fake, or at a person who is plainly not eighteen, must be able
          to say so from here -- asking them to be introduced first would be
          asking them to engage with the thing they are trying to report. */}
      <MemberSafety
        memberId={member.id}
        otherName={member.firstName}
        doneHref={appRoutes.discovery}
      />
    </div>
  );
}
