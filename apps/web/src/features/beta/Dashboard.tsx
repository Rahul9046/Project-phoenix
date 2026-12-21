import type { TranslationKey } from "@eraya/i18n";

import { getT } from "@/features/i18n/server";
import { istCalendarDay, istDate, istDateTime } from "@/features/beta/format";
import { FeedbackForm } from "@/features/beta/FeedbackForm";
import { StepButton } from "@/features/beta/StepButton";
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
 * Never claim Eraya knows something it does not. There are three sources of
 * fact here and they are rendered as three different sentences:
 *
 *   "You told us"        — the participant's own report
 *   "We confirmed this"  — a moderator looked at the Play Console
 *   "We have seen…"      — the app was opened; evidence of use, not of opt-in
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

  const blocked = p.feedback.pastDeadline || p.withdrawnAt !== null;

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

          {blocked ? (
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
              <Step
                index={1}
                title={t("beta.stepWaitTitle")}
                body={t("beta.stepWaitBody")}
                done={p.administrator.invitedAt !== null}
              >
                {p.administrator.invitedAt ? (
                  <p className="mt-2 text-sm text-ink">
                    {t("beta.evidenceWeConfirmed")} ·{" "}
                    {istDate(p.administrator.invitedAt)}
                  </p>
                ) : null}
              </Step>

              <Step
                index={2}
                title={t("beta.stepOptInTitle")}
                body={t("beta.stepOptInBody")}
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
                {p.administrator.enrolmentConfirmedAt ? (
                  <p className="mt-1 text-sm text-ink">
                    {t("beta.evidenceWeConfirmed")} ·{" "}
                    {istDate(p.administrator.enrolmentConfirmedAt)}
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
                  ? t("beta.evidenceWeConfirmed")
                  : t("beta.evidenceYouSaid")}
                {" · "}
                {istCalendarDay(p.testing.startedOn)}
              </p>
            ) : null}
          </Panel>

          <Panel title={t("beta.evidenceTitle")}>
            <ul className="mt-5 space-y-2">
              <li className="text-[0.98rem] leading-relaxed text-ink-muted">
                {p.observed.days > 0
                  ? t("beta.evidenceWeSaw", { days: p.observed.days })
                  : t("beta.evidenceWeSawNone")}
                {p.observed.lastSeenAt ? ` · ${istDateTime(p.observed.lastSeenAt)}` : ""}
              </li>
            </ul>
            {/*
              The sentence that keeps this honest. Eraya has no Play Console
              API and is not going to pretend otherwise on the one screen where
              somebody is deciding whether to stay opted in.
            */}
            <p className="mt-5 rounded-xl border border-line bg-sand px-4 py-3 text-[0.95rem] leading-relaxed text-ink-muted">
              {t("beta.evidenceCannotCheck")}
            </p>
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
          </Panel>
        </div>
      </Container>
    </div>
  );
}
