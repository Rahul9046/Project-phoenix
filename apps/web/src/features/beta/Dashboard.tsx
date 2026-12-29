import type { TranslationKey } from "@eraya/i18n";

import { getT } from "@/features/i18n/server";
import { istCalendarDay, istDate, istDateTime } from "@/features/beta/format";
import { FeedbackForm } from "@/features/beta/FeedbackForm";
import { StepButton } from "@/features/beta/StepButton";
import { WithdrawPanel } from "@/features/beta/WithdrawPanel";
import {
  categoryKey,
  severityKey,
  type Announcement,
  type FeedbackRow,
  type MyStatus,
  type ParticipantState,
} from "@/features/beta/types";
import { Container } from "@/shared/ui/Container";

/**
 * The tester's own page.
 *
 * ---------------------------------------------------------------------------
 * The rule this screen is built around
 * ---------------------------------------------------------------------------
 * Never claim Eraya knows something it does not. There are four sources of
 * fact here and they are rendered as four different sentences:
 *
 *   "You told us"           — the participant's own report
 *   "We added you to the
 *    Google Play list"      — an administrative act. ❗ NOT a statement that
 *                             they opted in: Google's tester list is a list
 *                             of addresses a developer typed.
 *   "We looked at what you
 *    sent us"               — a moderator reviewed evidence the participant
 *                             supplied. The Play Console cannot be the source
 *                             of this: it reports how MANY testers are opted
 *                             in and never which ones.
 *   "We have seen…"         — the app was opened; evidence of use, not of
 *                             opt-in, and not of where the build came from
 *
 * They are never merged into a tick. A single green check beside "enrolled in
 * the closed test" would be Eraya asserting something it has no way to
 * observe, which is the same failure as a "phone verified" badge on a
 * verification the product never performed.
 *
 * ---------------------------------------------------------------------------
 * Progress is counted, not estimated
 * ---------------------------------------------------------------------------
 * Every number comes from `beta_participant_state`, which counts rows and
 * subtracts dates. Nothing here interpolates, rounds up or shows a percentage
 * that nobody could reproduce by hand. A tester who is told they are on day 9
 * of 14 can check that against a calendar, which is the only kind of progress
 * bar worth showing somebody who is owed something at the end of it.
 */

function Panel({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-3xl border border-line bg-surface p-6 sm:p-8">
      <h2 className="text-lg font-semibold text-ink">{title}</h2>
      {children}
    </section>
  );
}

function Step({
  index,
  title,
  body,
  done,
  children,
}: {
  index: number;
  title: string;
  body: string;
  done: boolean;
  children?: React.ReactNode;
}) {
  return (
    <li className="flex gap-4">
      <span
        aria-hidden="true"
        className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-sm font-medium ${
          done
            ? "bg-ember text-canvas"
            : "border border-line-strong text-ink-muted"
        }`}
      >
        {index}
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-[1rem] font-medium text-ink">{title}</p>
        <p className="mt-1 text-[0.96rem] leading-relaxed text-ink-muted">{body}</p>
        {children}
      </div>
    </li>
  );
}

function Meter({
  label,
  value,
  done,
}: {
  label: string;
  value: string;
  done: boolean;
}) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-line pb-3">
      <span className="text-[0.98rem] text-ink-muted">{label}</span>
      <span
        className={`text-[0.98rem] font-medium ${done ? "text-ink" : "text-ink-subtle"}`}
      >
        {value}
      </span>
    </div>
  );
}

export async function BetaDashboard({
  status,
  feedback,
  announcements,
}: {
  status: MyStatus & { participant: ParticipantState };
  feedback: FeedbackRow[];
  announcements: Announcement[];
}) {
  const t = await getT();
  const p = status.participant;
  const campaign = status.campaign;

  const withdrawn = p.withdrawnAt !== null;
  const blocked = p.feedback.pastDeadline || withdrawn;

  /*
   * Which enrolment journey this participant is on.
   *
   * Read from the participant's own state rather than from the campaign,
   * because `beta_participant_state` resolves it from the campaign row the
   * participant actually belongs to -- and a dashboard that read the campaign
   * separately could render the group journey for somebody registered under
   * the manual one during the moment an operator switches the mode.
   */
  const groupJourney = p.enrolmentMode === "google_group";

  const rewardLine: { key: TranslationKey; vars?: Record<string, string | number> } =
    p.reward.status === "approved"
      ? { key: "beta.rewardApproved", vars: { months: p.reward.months } }
      : p.reward.status === "activated"
        ? { key: "beta.rewardActivated", vars: { months: p.reward.months } }
        : p.reward.status === "declined"
          ? { key: "beta.rewardDeclined" }
          : p.reward.status === "revoked"
            ? { key: "beta.rewardRevoked" }
            : p.reward.status === "awaiting_review" || p.reward.status === "pending"
              ? { key: "beta.rewardAwaitingReview" }
              : { key: "beta.rewardNotYetEligible" };

  return (
    <div id="dashboard" className="bg-canvas py-16 scroll-mt-24 sm:py-20">
      <Container>
        <div className="max-w-3xl">
          <p className="text-meta uppercase tracking-[0.22em] text-ink-subtle">
            {campaign?.name ?? t("beta.eyebrow")}
          </p>
          <h1 className="mt-4 text-title text-ink">{t("beta.dashTitle")}</h1>
          <p className="mt-4 text-lg leading-relaxed text-ink-muted">
            {t("beta.dashLede")}
          </p>

          <p className="mt-6 text-[0.95rem] text-ink-subtle">
            {t("beta.dashRegisteredOn", { date: istDate(p.registeredAt) })}
            {" · "}
            {t("beta.dashPlayEmail", { email: p.playEmail })}
          </p>
          <p className="mt-1 text-[0.95rem] text-ink-subtle">
            {t("beta.dashDeadline", { date: istDate(p.feedback.deadline) })}
          </p>

          {/*
            Two different reasons the programme has stopped asking anything,
            and they need two different sentences. "The deadline has passed,
            thank you" said to somebody who withdrew last week reads as the
            product not having noticed.
          */}
          {withdrawn ? (
            <p className="mt-6 rounded-2xl border border-line bg-sand px-5 py-4 text-[0.98rem] leading-relaxed text-ink">
              {t("beta.dashWithdrawn", { date: istDate(p.withdrawnAt ?? "") })}
            </p>
          ) : p.feedback.pastDeadline ? (
            <p className="mt-6 rounded-2xl border border-line bg-sand px-5 py-4 text-[0.98rem] leading-relaxed text-ink">
              {t("beta.dashPastDeadline")}
            </p>
          ) : null}
        </div>

        <div className="mt-12 grid max-w-3xl gap-8">
          {announcements.length > 0 ? (
            <Panel title={t("beta.announcementsTitle")}>
              <ul className="mt-5 space-y-5">
                {announcements.map((item) => (
                  <li key={item.id} className="border-b border-line pb-5 last:border-0 last:pb-0">
                    <p className="text-[1rem] font-medium text-ink">{item.title}</p>
                    <p className="mt-0.5 text-meta text-ink-subtle">
                      {istDateTime(item.publishedAt)}
                    </p>
                    <p className="mt-2 whitespace-pre-wrap text-[0.98rem] leading-relaxed text-ink-muted">
                      {item.body}
                    </p>
                  </li>
                ))}
              </ul>
            </Panel>
          ) : null}

          <Panel title={t("beta.stepsTitle")}>
            <ol className="mt-6 space-y-7">
              {/*
                Step one is the whole difference between the two journeys.

                On a `google_group` campaign the participant joins a group and
                Google Play reads that group, so there is nothing to wait for
                and nobody to chase — which is why the step has a link and a
                button rather than a reassurance.

                On an `email_list` campaign somebody has to paste their
                address into the Console by hand, so the honest instruction is
                still "wait". That branch is unchanged, because campaigns that
                ran that way are still readable and a future one may run that
                way again.
              */}
              {groupJourney ? (
                <Step
                  index={1}
                  title={t("beta.stepGroupTitle")}
                  body={t("beta.stepGroupBody")}
                  done={p.selfReported.groupJoinedAt !== null}
                >
                  {campaign?.groupUrl ? (
                    <p className="mt-3">
                      <a
                        href={campaign.groupUrl}
                        target="_blank"
                        rel="noreferrer noopener"
                        className="text-[0.96rem] text-ember-text underline underline-offset-4"
                      >
                        {t("beta.stepGroupCta")}
                      </a>
                    </p>
                  ) : null}

                  {/*
                    ❗ The one mistake that breaks the whole journey silently.

                    Google matches the tester list by Google account. Somebody
                    who joins the group with a personal address and then opens
                    Play signed in as somebody else is simply not a tester,
                    and the only symptom is a store page that says the app is
                    unavailable. It is stated here, with the address they gave
                    us spelled out, rather than in a help article.
                  */}
                  <div className="mt-4 rounded-xl border border-line bg-sand px-4 py-3">
                    <p className="text-[0.95rem] font-medium text-ink">
                      {t("beta.sameAccountTitle")}
                    </p>
                    <p className="mt-1 text-[0.93rem] leading-relaxed text-ink-muted">
                      {t("beta.sameAccountBody")}
                    </p>
                    <p className="mt-2 break-all text-[0.93rem] font-medium text-ink">
                      {p.playEmail}
                    </p>
                  </div>

                  {p.selfReported.groupJoinedAt ? (
                    <p className="mt-3 text-sm text-ink-subtle">
                      {t("beta.evidenceYouSaid")} ·{" "}
                      {istDate(p.selfReported.groupJoinedAt)}
                    </p>
                  ) : blocked ? null : (
                    <StepButton
                      step="group_joined"
                      labelKey="beta.markGroupJoined"
                    />
                  )}
                </Step>
              ) : (
                <Step
                  index={1}
                  title={t("beta.stepWaitTitle")}
                  body={t("beta.stepWaitBody")}
                  done={p.administrator.invitedAt !== null}
                >
                  {/*
                    ❗ "We added you to the list", never "you are enrolled".
                    Being on Google's tester list is an address a developer
                    typed; whether the person followed the link is the next
                    step, which only they can report.
                  */}
                  {p.administrator.invitedAt ? (
                    <p className="mt-2 text-sm text-ink">
                      {t("beta.evidenceWeAddedYou")} ·{" "}
                      {istDate(p.administrator.invitedAt)}
                    </p>
                  ) : null}
                </Step>
              )}

              <Step
                index={2}
                title={t("beta.stepOptInTitle")}
                body={
                  groupJourney
                    ? t("beta.stepOptInBodyGroup")
                    : t("beta.stepOptInBody")
                }
                done={p.selfReported.enrolledAt !== null}
              >
                {campaign?.playOptInUrl ? (
                  <p className="mt-3">
                    <a
                      href={campaign.playOptInUrl}
                      target="_blank"
                      rel="noreferrer noopener"
                      className="text-[0.96rem] text-ember-text underline underline-offset-4"
                    >
                      {t("beta.stepOptInCta")}
                    </a>
                  </p>
                ) : null}
                {p.selfReported.enrolledAt ? (
                  <p className="mt-2 text-sm text-ink-subtle">
                    {t("beta.evidenceYouSaid")} ·{" "}
                    {istDate(p.selfReported.enrolledAt)}
                  </p>
                ) : blocked ? null : (
                  <StepButton step="enrolled" labelKey="beta.markEnrolled" />
                )}
                {p.administrator.evidenceReviewedAt ? (
                  <p className="mt-1 text-sm text-ink">
                    {t("beta.evidenceWeReviewed")} ·{" "}
                    {istDate(p.administrator.evidenceReviewedAt)}
                  </p>
                ) : null}
              </Step>

              <Step
                index={3}
                title={t("beta.stepInstallTitle")}
                body={t("beta.stepInstallBody")}
                done={p.selfReported.installedAt !== null}
              >
                {campaign?.playInstallUrl ? (
                  <p className="mt-3">
                    <a
                      href={campaign.playInstallUrl}
                      target="_blank"
                      rel="noreferrer noopener"
                      className="text-[0.96rem] text-ember-text underline underline-offset-4"
                    >
                      {t("beta.stepInstallCta")}
                    </a>
                  </p>
                ) : null}

                {/*
                  The uninstall note, for the people this will actually
                  happen to. Eraya has been distributing a directly-signed APK
                  from the website since v0.1.4, and Android refuses to install
                  a Play build over it -- with an error that says nothing about
                  certificates. It is here rather than in a help article
                  because the person who needs it is mid-install.
                */}
                <div className="mt-4 rounded-xl border border-line bg-sand px-4 py-3">
                  <p className="text-[0.95rem] font-medium text-ink">
                    {t("beta.stepUninstallTitle")}
                  </p>
                  <p className="mt-1 text-[0.93rem] leading-relaxed text-ink-muted">
                    {t("beta.stepUninstallBody")}
                  </p>
                  <p className="mt-2 text-[0.93rem] leading-relaxed text-ink-muted">
                    {t("beta.stepUninstallSafe")}
                  </p>
                </div>

                {/*
                  ❗ "The store says the app is not available."

                  This is the single most common thing that goes wrong, it
                  looks exactly like a broken programme, and it is almost
                  always one of four ordinary causes. It is rendered on the
                  install step rather than on a help page because the person
                  who needs it is standing in the Play store right now, and
                  the alternative is that they write to support or give up.

                  Group membership can take Google a little while to reach
                  the track, which is why the wait is named with a number
                  rather than left as "later" -- an unbounded wait is what
                  makes somebody conclude it will never work.
                */}
                <div className="mt-4 rounded-xl border border-line bg-canvas px-4 py-3">
                  <p className="text-[0.95rem] font-medium text-ink">
                    {t("beta.troubleTitle")}
                  </p>
                  <ol className="mt-2 grid gap-2 pl-5">
                    <li className="list-decimal text-[0.93rem] leading-relaxed text-ink-muted">
                      {t("beta.troubleAccount", { email: p.playEmail })}
                    </li>
                    {groupJourney ? (
                      <li className="list-decimal text-[0.93rem] leading-relaxed text-ink-muted">
                        {t("beta.troubleGroup")}
                      </li>
                    ) : null}
                    <li className="list-decimal text-[0.93rem] leading-relaxed text-ink-muted">
                      {t("beta.troubleOptIn")}
                    </li>
                    <li className="list-decimal text-[0.93rem] leading-relaxed text-ink-muted">
                      {t("beta.troubleWait")}
                    </li>
                    <li className="list-decimal text-[0.93rem] leading-relaxed text-ink-muted">
                      {t("beta.troubleCache")}
                    </li>
                  </ol>
                  <p className="mt-3 text-[0.93rem] leading-relaxed text-ink-subtle">
                    {t("beta.troubleStillStuck")}
                  </p>
                </div>

                {p.selfReported.installedAt ? (
                  <p className="mt-3 text-sm text-ink-subtle">
                    {t("beta.evidenceYouSaid")} ·{" "}
                    {istDate(p.selfReported.installedAt)}
                  </p>
                ) : blocked ? null : (
                  <StepButton step="installed" labelKey="beta.markInstalled" />
                )}
              </Step>

              <Step
                index={4}
                title={t("beta.stepTestTitle", { days: p.terms.minTestingDays })}
                body={t("beta.stepTestBody")}
                done={p.testing.complete}
              />

              <Step
                index={5}
                title={t("beta.stepFeedbackTitle")}
                body={t("beta.stepFeedbackBody", { days: p.terms.minInterimDays })}
                done={p.feedback.interimComplete}
              />

              {p.terms.finalFeedbackRequired ? (
                <Step
                  index={6}
                  title={t("beta.stepFinalTitle")}
                  body={t("beta.stepFinalBody", { days: p.terms.minTestingDays })}
                  done={p.feedback.finalComplete}
                />
              ) : null}
            </ol>
          </Panel>

          <Panel title={t("beta.progressTitle")}>
            <div className="mt-5 space-y-3">
              <Meter
                label={t("beta.stepTestTitle", { days: p.terms.minTestingDays })}
                value={
                  p.testing.startedOn
                    ? t("beta.progressTesting", {
                        done: p.testing.daysDone,
                        needed: p.testing.daysNeeded,
                      })
                    : t("beta.progressTestingNotStarted")
                }
                done={p.testing.complete}
              />
              <Meter
                label={t("beta.feedbackKindInterim")}
                value={t("beta.progressInterim", {
                  done: p.feedback.interimDays,
                  needed: p.feedback.interimNeeded,
                })}
                done={p.feedback.interimComplete}
              />
              {p.terms.finalFeedbackRequired ? (
                <Meter
                  label={t("beta.progressFinal")}
                  value={
                    p.feedback.finalComplete
                      ? t("beta.progressDone")
                      : t("beta.progressWaiting")
                  }
                  done={p.feedback.finalComplete}
                />
              ) : null}
            </div>

            {p.testing.startedOn ? (
              <p className="mt-5 text-sm text-ink-subtle">
                {p.testing.startSource === "administrator"
                  ? t("beta.evidenceWeSetThis")
                  : t("beta.evidenceYouSaid")}
                {" · "}
                {istCalendarDay(p.testing.startedOn)}
              </p>
            ) : null}
          </Panel>

          <Panel title={t("beta.evidenceTitle")}>
            <ul className="mt-5 space-y-2">
              {/*
                ❗ Three numbers, and the relationship between them is stated
                rather than left to arithmetic. `days` is distinct calendar
                days across every platform — somebody who opens the app and
                the website on one Tuesday has tested on one day — so the
                Android and web lines below it will not add up to it, and a
                reader needs to know that is deliberate.

                Nothing here counts a session from before the testing clock
                started: a member of three months who joined yesterday reads
                zero, which is the truth about their participation.
              */}
              <li className="text-[0.98rem] leading-relaxed text-ink-muted">
                {p.observed.days > 0
                  ? t("beta.evidenceWeSaw", { days: p.observed.days })
                  : t("beta.evidenceWeSawNone")}
                {p.observed.lastSeenAt ? ` · ${istDateTime(p.observed.lastSeenAt)}` : ""}
              </li>

              {p.observed.days > 0 ? (
                <li className="text-[0.95rem] leading-relaxed text-ink-subtle">
                  {t("beta.evidenceWeSawSplit", {
                    android: p.observed.androidDays,
                    web: p.observed.webDays,
                  })}
                </li>
              ) : null}

              <li className="text-[0.95rem] leading-relaxed text-ink-subtle">
                {t("beta.evidenceOnlyInWindow")}
              </li>
            </ul>

            {/*
              The two sentences that keep this honest, and the second one is
              new because the first was not enough. Eraya has no Play Console
              API — and more than that, the Console holds no per-tester
              opt-in status for anyone to read, API or not. And an Android
              session proves the app was opened, not that it came from Play:
              the same build opens the same way whether it was installed from
              the store or from this website's APK.
            */}
            <p className="mt-5 rounded-xl border border-line bg-sand px-4 py-3 text-[0.95rem] leading-relaxed text-ink-muted">
              {t("beta.evidenceCannotCheck")}
            </p>
            <p className="mt-3 text-[0.93rem] leading-relaxed text-ink-subtle">
              {t("beta.evidenceNotProofOfPlay")}
            </p>
            {/*
              ❗ Self-service changed who does the work, not what Eraya can
              see. Joining a group is something the participant does on
              Google's website; there is no Groups API here and the Console
              still reports only an aggregate opted-in count. Saying so is
              the same promise as the two sentences above it, extended to the
              one new step — and it is said here rather than left implied,
              because a journey with no administrator in it reads as if the
              system must be checking.
            */}
            {groupJourney ? (
              <p className="mt-3 text-[0.93rem] leading-relaxed text-ink-subtle">
                {t("beta.evidenceGroupNotChecked")}
              </p>
            ) : null}
          </Panel>

          <Panel title={t("beta.feedbackTitle")}>
            <p className="mt-2 text-[0.98rem] leading-relaxed text-ink-muted">
              {t("beta.feedbackLede")}
            </p>
            <FeedbackForm
              finalOpen={p.feedback.finalOpen}
              finalRequired={p.terms.finalFeedbackRequired}
              finalSubmitted={p.feedback.finalAt !== null}
              daysNeeded={p.terms.minTestingDays}
              disabled={blocked}
            />
          </Panel>

          <Panel title={t("beta.historyTitle")}>
            {feedback.length === 0 ? (
              <p className="mt-4 text-[0.98rem] text-ink-subtle">
                {t("beta.historyEmpty")}
              </p>
            ) : (
              <ul className="mt-5 space-y-5">
                {feedback.map((row) => {
                  const sev = severityKey(row.severity);
                  return (
                    <li
                      key={row.id}
                      className="border-b border-line pb-5 last:border-0 last:pb-0"
                    >
                      <p className="text-meta uppercase tracking-wide text-ink-subtle">
                        {row.kind === "final"
                          ? t("beta.feedbackKindFinal")
                          : t("beta.feedbackKindInterim")}
                        {" · "}
                        {t(categoryKey(row.category))}
                        {sev ? ` · ${t(sev)}` : ""}
                        {" · "}
                        {istDateTime(row.submittedAt)}
                      </p>
                      <p className="mt-2 whitespace-pre-wrap text-[0.98rem] leading-relaxed text-ink-muted">
                        {row.description}
                      </p>
                      {row.screenshotPath ? (
                        <p className="mt-1.5 text-sm text-ink-subtle">
                          {t("beta.historyScreenshot")}
                        </p>
                      ) : null}

                      {row.adminResponse ? (
                        <div className="mt-3 rounded-xl bg-sand px-4 py-3">
                          <p className="text-meta uppercase tracking-wide text-ink-subtle">
                            {t("beta.historyReply")}
                            {" · "}
                            {istDateTime(row.respondedAt)}
                          </p>
                          <p className="mt-1.5 whitespace-pre-wrap text-[0.96rem] leading-relaxed text-ink">
                            {row.adminResponse}
                          </p>
                        </div>
                      ) : (
                        <p className="mt-2 text-sm italic text-ink-subtle">
                          {t("beta.historyNoReply")}
                        </p>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </Panel>

          <Panel title={t("beta.rewardStatusTitle")}>
            <p className="mt-4 text-[1rem] leading-relaxed text-ink-muted">
              {t(rewardLine.key, rewardLine.vars)}
            </p>
            {p.reward.note &&
            (p.reward.status === "declined" || p.reward.status === "revoked") ? (
              <p className="mt-2 text-[0.96rem] leading-relaxed text-ink-subtle">
                {t("beta.rewardReason", { reason: p.reward.note })}
              </p>
            ) : null}

            {/*
              Said here as well as in the withdrawal dialog, because this is
              the panel somebody reads before deciding to leave.
            */}
            {withdrawn &&
            (p.reward.status === "approved" || p.reward.status === "activated") ? (
              <p className="mt-3 text-[0.96rem] leading-relaxed text-ink-muted">
                {t("beta.rewardKeptAfterWithdrawal")}
              </p>
            ) : null}
          </Panel>

          {/*
            The exit, and only while there is something to exit. Somebody who
            has already left is not shown a button to leave again, and
            somebody past their deadline has nothing left to withdraw from.
          */}
          {!withdrawn && !p.feedback.pastDeadline ? <WithdrawPanel /> : null}
        </div>
      </Container>
    </div>
  );
}
