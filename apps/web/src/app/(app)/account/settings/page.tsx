import { DeleteAccount } from "@/features/account/DeleteAccount";
import { NotificationPreference } from "@/features/account/NotificationPreference";
import { readDigestSettings } from "@/features/account/notifications";
import { Openness } from "@/features/account/Openness";
import { readOpenness } from "@/features/account/openness-preference";
import { AppPage, DetailRow, Panel } from "@/features/app-shell/AppPage";
import { authRoutes } from "@/features/auth/flow";
import { loadAuthSession } from "@/features/auth/load-session";
import { LanguagePicker } from "@/features/i18n/LanguagePicker";
import { getLocale, getT } from "@/features/i18n/server";
import { Button } from "@/shared/ui/Button";

export const metadata = { title: "Settings" };

export default async function SettingsPage() {
  const [session, t, locale, digest, openness] = await Promise.all([
    loadAuthSession(),
    getT(),
    getLocale(),
    readDigestSettings(),
    readOpenness(),
  ]);

  /*
   * Dates follow the interface language rather than always being en-IN.
   * "Member since 12 March 2024" in the middle of a Tamil page is a small
   * jarring note, and `toLocaleDateString` already knows how to say it.
   */
  const memberSince = session.user
    ? new Date(session.user.createdAt).toLocaleDateString(
        locale === "en" ? "en-IN" : locale,
        { day: "numeric", month: "long", year: "numeric" },
      )
    : null;

  return (
    <AppPage title={t("account.settingsTitle")} lede={t("account.settingsLede")}>
      <div className="grid gap-5">
        <Panel>
          <dl>
            <DetailRow
              label={t("account.labelEmail")}
              value={session.user?.email ?? t("common.notProvided")}
            />
            <DetailRow
              label={t("account.labelMemberSince")}
              value={memberSince ?? t("common.notProvided")}
            />
          </dl>
        </Panel>

        {/*
          The app's language, and not the languages on a member's profile.
          Those live in the profile area, are shown to other members and decide
          who somebody is introduced to; this decides nothing but which words
          Eraya uses. Kept apart here, and said plainly inside the panel.
        */}
        <Panel title={t("account.language.title")}>
          <p className="mt-1 text-[0.95rem] leading-relaxed text-ink-muted">
            {t("account.language.lede")}
          </p>
          <div className="mt-4">
            <LanguagePicker />
          </div>
        </Panel>

        {/*
          Below language and above sign-out, because it is a preference and not
          an account action. Default off: a member who has never been asked sees
          neither option selected, which is the honest rendering of a decision
          nobody has made. See NotificationPreference.

          ❗ Absent entirely when `available` is false, which is the window
          between this merging -- and deploying -- and the migration being
          applied. Rendering the panel then would put a live control on the page
          whose buttons cannot write: a member would press it, nothing would
          happen, and the product would look broken for a reason they could not
          guess. Measured against a 71-migration local stack, not assumed.
        */}
        {digest.available ? (
          <Panel title={t("account.notifications.title")}>
            <NotificationPreference current={digest.preference} />
          </Panel>
        ) : null}

        {/*
          Who a member is introduced to, which is the other kind of preference
          on this page.

          Here rather than on /account/privacy, which is the other candidate and
          the wrong one: privacy is about what Eraya shows of YOU, and this is
          about who Eraya shows TO you. The photograph control lives there for
          the same distinction, in the other direction.

          ❗ Absent entirely when `available` is false -- which covers four
          different situations, all of which want the same answer. `readOpenness`
          lists them.
        */}
        {openness.available ? (
          <Panel title={t("eligibility.opennessTitle")}>
            <Openness current={openness.open} />
          </Panel>
        ) : null}

        <Panel>
          <div className="flex flex-wrap items-center justify-between gap-4">
            <p className="text-[0.95rem] text-ink-muted">
              {t("account.signOutBody")}
            </p>
            <Button href={authRoutes.logout} variant="secondary">
              {t("shell.signOut")}
            </Button>
          </div>
        </Panel>

        <Panel title={t("account.dangerTitle")}>
          <div className="mt-3">
            <DeleteAccount />
          </div>
        </Panel>
      </div>
    </AppPage>
  );
}
