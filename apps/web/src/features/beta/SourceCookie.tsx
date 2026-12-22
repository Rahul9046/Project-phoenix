"use client";

import { useEffect } from "react";

import {
  BETA_SOURCE_COOKIE,
  BETA_SOURCE_COOKIE_MAX_AGE,
  type RecruitmentSource,
} from "@/features/beta/source";

/**
 * Remembers which campaign link somebody arrived on.
 *
 * ---------------------------------------------------------------------------
 * Why a client component and not the proxy
 * ---------------------------------------------------------------------------
 * A server component cannot set a cookie, so the two candidates were this and
 * `proxy.ts`. The proxy is the session refresh and the auth guard: it has a
 * fast path that returns before building a Supabase client, two redirect
 * paths that have to copy refreshed auth cookies across by hand, and a 10 ms
 * CPU budget it has already been killed by once. Adding a write to it for a
 * recruitment label would put a marketing concern inside the most
 * safety-critical routing in the product.
 *
 * So the page validates `?source=` on the server — it will only ever render
 * this component with one of six listed words — and the browser writes the
 * cookie. The value is never read back as truth: `beta_register` narrows it
 * again in SQL against the same list.
 *
 * ---------------------------------------------------------------------------
 * ❗ First arrival wins
 * ---------------------------------------------------------------------------
 * The cookie is not overwritten if one is already set. Somebody who comes
 * from Instagram, leaves to make an account, and returns through a link in a
 * confirmation email came from Instagram; letting the second visit relabel
 * them would make every multi-step journey read as `email`.
 *
 * Renders nothing. There is no fallback for a browser that refuses cookies
 * and there should not be: the registration simply records `unknown`, which
 * is the true answer.
 */
export function BetaSourceCookie({ source }: { source: RecruitmentSource }) {
  useEffect(() => {
    try {
      const already = document.cookie
        .split("; ")
        .some((pair) => pair.startsWith(`${BETA_SOURCE_COOKIE}=`));
      if (already) return;

      const secure = window.location.protocol === "https:" ? "; Secure" : "";
      document.cookie =
        `${BETA_SOURCE_COOKIE}=${source}; Max-Age=${BETA_SOURCE_COOKIE_MAX_AGE}` +
        `; Path=/; SameSite=Lax${secure}`;
    } catch {
      /*
       * A browser with cookies disabled, or a privacy mode that throws on
       * write. Swallowed: this is a label on a registration, and nothing a
       * person is trying to do should fail because Eraya could not record
       * where they came from.
       */
    }
  }, [source]);

  return null;
}
