/**
 * Which artifact this is.
 *
 * One value, decided when the bundle is built and never afterwards, naming the
 * channel this copy of Eraya was distributed through. It exists because
 * "Android" stopped being a single answer: the same `app.eraya.mobile`, built
 * from the same source, reaches people two different ways, and the two are
 * bound by different rules.
 *
 * ---------------------------------------------------------------------------
 * The two Android artifacts
 * ---------------------------------------------------------------------------
 * `direct` -- the APK published on eraya.app and installed by tapping a link.
 * Nothing updates it, so the app has to say when a newer build exists; that is
 * what `features/updates` is for. People are running this one today.
 *
 * `play` -- the build uploaded to Google Play. Play updates it, and Play's
 * Device and Network Abuse policy forbids an app distributed through the store
 * from updating itself by any other mechanism. An "install the newer APK from
 * eraya.app" card in a Play build is exactly the thing that policy names, so
 * that card must not exist there.
 *
 * iOS is neither. `features/updates` refuses it a step earlier, on the
 * platform, because handing an iPhone an Android APK is absurd before it is
 * non-compliant.
 *
 * ---------------------------------------------------------------------------
 * Why this is not `Platform.OS`
 * ---------------------------------------------------------------------------
 * Because both Android artifacts report `android`, so the platform cannot tell
 * them apart -- and the one it would get wrong is the one already in people's
 * hands. Suppressing the notice on `Platform.OS === "android"` would silence it
 * for the direct download too, which is the only population that has no other
 * way of learning that a new build exists.
 *
 * ---------------------------------------------------------------------------
 * Why a build-time variable and not a runtime flag
 * ---------------------------------------------------------------------------
 * Expo inlines `process.env.EXPO_PUBLIC_*` into the bundle by matching the
 * literal text at build time -- the same mechanism `EXPO_PUBLIC_SITE_URL` and
 * the Supabase keys already use. After the build there is no variable left to
 * read and nothing to set: the value is a string constant in the JavaScript.
 * That is the property worth having. Anything resolved while the app runs could
 * be switched after the fact on a build whose store cannot honour the switch,
 * and the cost of being wrong in that direction is a policy breach rather than
 * a bug.
 *
 * ❗ Read as one whole expression, never as `process.env[name]`: a computed
 * lookup is invisible to the inliner, so it yields `undefined` in a release
 * build while working perfectly in development.
 *
 * ---------------------------------------------------------------------------
 * Why absent means `direct`
 * ---------------------------------------------------------------------------
 * Because the two mistakes are not equal.
 *
 * A `direct` build that should have said `play` shows an update card to a Play
 * tester. That is wrong, and it is catchable before anybody sees it: the Play
 * build comes from the `play` profile in `eas.json`, which declares the
 * variable in version control, and the emitted bundle can be read to confirm it
 * landed.
 *
 * A `play` build that should have said `direct` cannot be caught, because it
 * would ship to the public download link and permanently silence the only
 * mechanism that tells those members a newer build exists. So the value you get
 * by forgetting is the behaviour that is already live.
 *
 * Any string other than `play` is `direct`, deliberately. A typo is not a third
 * channel, and "is this the Play build" has to have a yes-or-no answer.
 */

export type DistributionChannel = "direct" | "play";

/**
 * The channel decision, as a function of the one value it depends on.
 *
 * Separate from the constant below so it can be asserted without a bundler, a
 * device or a store. This file deliberately imports nothing.
 */
export function distributionChannelFrom(
  value: string | undefined,
): DistributionChannel {
  return value === "play" ? "play" : "direct";
}

/**
 * This build's channel.
 *
 * Read as one whole expression -- see the note above about the inliner.
 */
export const distributionChannel: DistributionChannel = distributionChannelFrom(
  process.env.EXPO_PUBLIC_DISTRIBUTION,
);

/** True only in the build uploaded to Google Play. */
export const distributedThroughPlay: boolean = distributionChannel === "play";
