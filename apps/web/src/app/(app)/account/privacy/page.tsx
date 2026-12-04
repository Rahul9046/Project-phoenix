import { PhotoVisibility } from "@/features/account/PhotoVisibility";
import { readPhotoVisibility } from "@/features/account/photo-privacy";
import { getT } from "@/features/i18n/server";
import { AppPage, Panel } from "@/features/app-shell/AppPage";

export const metadata = { title: "Privacy" };

/**
 * What Eraya does and does not show about someone.
 *
 * Every line here is a fact about the current system, not an intention. The
 * "nobody sees anybody" claim is enforced by RLS — there is no cross-member
 * read policy — so it is safe to state plainly.
 *
 * The photograph control sits above those lines rather than below them, because
 * one of them is now a thing the member decides and the rest are things Eraya
 * has already decided. A setting buried under six paragraphs of policy is a
 * setting nobody finds.
 */
export default async function PrivacyPage() {
  const [t, photos] = await Promise.all([getT(), readPhotoVisibility()]);

  return (
    <AppPage title={t("account.privacyTitle")} lede={t("account.privacyLede")}>
      <div className="grid gap-5">
        {/*
          ❗ Absent entirely when `available` is false, which is the window
          between this merging -- and deploying -- and the migration being
          applied. Rendering the panel then would put a live control on the page
          whose writes cannot land: a member would select "only my connections",
          see nothing happen, and every eligible member would still be able to
          open their photographs. The settings screen takes the same precaution
          for the activity email, and for a less consequential reason.
        */}
        {photos.available ? (
          <Panel title={t("photos.visibility.title")}>
            <PhotoVisibility current={photos.visibility} />
          </Panel>
        ) : null}

        <Panel>
          <ul className="grid gap-3">
            {/*
              Six numbered keys rather than an array of strings. A list in a
              locale file is a shape the compiler cannot check the length of --
              a translation with five entries would simply show one promise
              fewer, and these are promises about privacy.
            */}
            {([
              t("account.privacyPoint1"),
              t("account.privacyPoint2"),
              t("account.privacyPoint3"),
              t("account.privacyPoint4"),
              t("account.privacyPoint5"),
              t("account.privacyPoint6"),
            ]).map((point) => (
              <li
                key={point}
                className="text-[0.95rem] leading-relaxed text-ink-muted"
              >
                {point}
              </li>
            ))}
          </ul>
        </Panel>
      </div>
    </AppPage>
  );
}
