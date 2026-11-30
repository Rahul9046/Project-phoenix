import { unsubscribeByToken } from "@/features/account/unsubscribe";

/**
 * One-click unsubscribe, RFC 8058.
 *
 * This is the address named by the `List-Unsubscribe` and
 * `List-Unsubscribe-Post` headers on every digest, and it is what a mail
 * client's own "unsubscribe" button calls. Gmail and Outlook draw that button
 * themselves and expect a POST with no confirmation step and no page; a
 * provider that only offers a link in the footer gets marked down for it, and
 * the member has to go hunting.
 *
 * POST only. There is no GET handler here on purpose: mail clients, link
 * scanners and corporate security gateways prefetch URLs in email, and a GET
 * that changed state would unsubscribe members by way of software they have
 * never heard of. The human-facing confirmation page is `/unsubscribe`, which
 * asks first.
 *
 * No `Authorization`, by design -- see `features/account/unsubscribe.ts`. The
 * token is the capability, and all it can do is set one boolean to false.
 *
 * Answers 200 whatever happened to the token, because RFC 8058 says a
 * non-2xx means the client should fall back to the link, and because
 * distinguishing a real token from an unknown one would turn this into an
 * oracle for testing whether an account exists. A 500 is reserved for the case
 * where nothing was written at all.
 */
export async function POST(request: Request): Promise<Response> {
  const url = new URL(request.url);
  let token = url.searchParams.get("token") ?? "";

  /*
   * Some clients post the form body rather than relying on the query string,
   * so both are accepted. The query string is preferred when present because
   * that is the form the header carries.
   */
  if (token.length === 0) {
    try {
      const type = request.headers.get("content-type") ?? "";
      if (type.includes("application/x-www-form-urlencoded")) {
        token = new URLSearchParams(await request.text()).get("token") ?? "";
      } else if (type.includes("application/json")) {
        const body = (await request.json()) as { token?: unknown };
        token = typeof body.token === "string" ? body.token : "";
      }
    } catch {
      // A body we cannot parse is the same as no body: the query string, or
      // nothing, decides.
    }
  }

  const ok = await unsubscribeByToken(token);

  return new Response(ok ? "ok" : "error", {
    status: ok ? 200 : 500,
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
  });
}
