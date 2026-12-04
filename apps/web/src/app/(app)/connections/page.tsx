import { getT } from "@/features/i18n/server";
import { appRoutes } from "@/features/app-shell/nav";
import { MemberRowLink } from "@/features/members/MemberRowLink";
import { getConnections } from "@/features/members/data";
import { MarkConnectionsSeen } from "@/features/members/MarkSeen";

export const metadata = { title: "Connections" };

/**
 * People who chose each other.
 *
 * Not "matches". A match is something a system announces; a connection is
 * something two people did. The word matters because it sets what the screen is
 * for -- there is no score here, no compatibility percentage, and no count.
 */
export default async function ConnectionsPage() {
  const t = await getT();
  const all = await getConnections();
  const open = all.filter((c) => !c.endedAt);
  const ended = all.filter((c) => c.endedAt);

  return (
    <div className="mx-auto w-full max-w-2xl px-5 py-10 sm:px-8 sm:py-14 lg:px-12">
      {/*
        Arriving here is what makes these connections no longer new. Renders
        nothing; see MarkSeen.tsx for why the write is not done during render.
      */}
      <MarkConnectionsSeen />

      <h1 className="text-heading text-ink">
        {t("connections.title")}
      </h1>
      <p className="mt-3 max-w-xl text-lg leading-relaxed text-ink-muted">
        {t("connections.lede")}
      </p>

      {all.length === 0 ? (
        <div className="mt-10 rounded-2xl border border-line bg-surface p-8 text-center">
          <p className="text-name text-ink">{t("connections.emptyTitle")}</p>
          <p className="mx-auto mt-3 max-w-md leading-relaxed text-ink-muted">
            {t("connections.emptyBody")}
          </p>
        </div>
      ) : (
        <div className="mt-10 grid gap-8">
          {open.length > 0 ? (
            <ul className="grid gap-3">
              {open.map((connection) => (
                <li key={connection.id}>
                  <MemberRowLink
                    href={`${appRoutes.connections}/${connection.id}`}
                    name={connection.member.firstName}
                    photoUrl={connection.member.photoUrl}
                    photosRestricted={connection.member.photosRestricted}
                    unread={connection.unread}
                    unreadLabel={t("connections.unreadMark")}
                  >
                    <span className="mt-0.5 block truncate text-[0.95rem] text-ink-muted">
                      {connection.lastMessage
                        ? connection.lastMessage.body
                        : t("connections.noMessages")}
                    </span>
                  </MemberRowLink>
                </li>
              ))}
            </ul>
          ) : null}

          {ended.length > 0 ? (
            <section>
              <h2 className="text-xs font-medium uppercase tracking-[0.2em] text-ink-subtle">
                Ended
              </h2>
              <ul className="mt-4 grid gap-3">
                {ended.map((connection) => (
                  <li key={connection.id}>
                    <MemberRowLink
                      href={`${appRoutes.connections}/${connection.id}`}
                      name={connection.member.firstName}
                      photoUrl={connection.member.photoUrl}
                      photosRestricted={connection.member.photosRestricted}
                      muted
                    >
                      <span className="mt-0.5 block text-[0.95rem] text-ink-subtle">
                        {t("connections.ended")}
                      </span>
                    </MemberRowLink>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </div>
      )}
    </div>
  );
}
