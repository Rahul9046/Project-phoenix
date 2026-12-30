"use client";

import { useEffect } from "react";

import {
  BETA_INTENT_COOKIE,
  BETA_INTENT_COOKIE_MAX_AGE,
  BETA_INTENT_REGISTER,
} from "@/features/beta/intent";

/**
 * Writes the "I was on my way to register" cookie.
 *
 * A client component for the same reason `SourceCookie` is one: a Server
 * Component cannot set a cookie, and the only other place that could is the
 * proxy — which is the session refresh and the auth guard, runs on every
 * request, and has a 10 ms CPU budget it has already been killed by once.
 * A campaign's return address has no business in there.
 *
 * ---------------------------------------------------------------------------
 * ❗ Rendered only for a signed-out visitor
 * ---------------------------------------------------------------------------
 * Every caller guards on that, and the guard is load-bearing rather than an
 * optimisation. A signed-in member browsing `/beta-testers` has no auth
 * detour ahead of them, so there is nothing to remember — but the cookie they
 * would be given survives their next sign-out and sign-in, and would divert a
 * perfectly ordinary return to Eraya into a registration form. The brief for
 * this change asks that ordinary journeys be untouched, and this is the line
 * where that is kept.
 *
 * ---------------------------------------------------------------------------
 * Last arrival wins, unlike the source cookie
 * ---------------------------------------------------------------------------
 * `SourceCookie` refuses to overwrite, because where somebody came from is a
 * fact about their first visit and relabelling it on a later one would make
 * every multi-step journey read as `email`. This is the opposite kind of
 * value: it is a live intention, and the most recent visit to the programme
 * while signed out is the one that means it. Rewriting also refreshes the
 * twenty-four hours, which is what lets somebody who looked yesterday and
 * came back today still land in the right place.
 *
 * Not `HttpOnly`, because the page that sets it is a client component and
 * there is nothing here to protect from script. The value is one known word
 * and the destination it maps to is a constant in `intent.ts`; somebody who
 * forges it has arranged to be shown a public registration page.
 *
 * `Lax` so the OAuth round trip back from Google still presents it — the same
 * requirement, and the same reasoning, as the source cookie beside it.
 *
 * Renders nothing.
 */
export function BetaIntentCookie() {
  useEffect(() => {
    try {
      const secure = window.location.protocol === "https:" ? "; Secure" : "";
      document.cookie =
        `${BETA_INTENT_COOKIE}=${BETA_INTENT_REGISTER}` +
        `; Max-Age=${BETA_INTENT_COOKIE_MAX_AGE}` +
        `; Path=/; SameSite=Lax${secure}`;
    } catch {
      /*
       * Cookies disabled, or a privacy mode that throws on write. Swallowed:
       * the consequence is that somebody lands on the Eraya home page after
       * onboarding instead of the registration form, which is exactly the
       * behaviour that existed before this module and is not a reason for
       * anything on the screen to fail.
       */
    }
  }, []);

  return null;
}
