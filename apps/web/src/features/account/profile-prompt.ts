"use server";

import { revalidatePath } from "next/cache";

import { createClient } from "@/lib/supabase/server";

/**
 * Putting the profile-completion prompt away, for good.
 *
 * ---------------------------------------------------------------------------
 * What it is, and what it carefully is not
 * ---------------------------------------------------------------------------
 * ❗ This suppresses a nudge. It is not a preference about anything Eraya does,
 * it changes nothing another member sees, and it is deliberately kept out of
 * `notification_settings` -- that table holds consent, and consent is not the
 * same kind of thing as "stop showing me this card".
 *
 * It is recorded in the database rather than in the browser because the same
 * person on a laptop and on a phone is one person. A card dismissed on Tuesday
 * reappearing on Wednesday on the other client is the product forgetting what
 * it was told, and localStorage would also mean the server render could not
 * know -- so the home page would show the card and then remove it, which is
 * worse than showing it.
 *
 * ---------------------------------------------------------------------------
 * An ordinary own-row update
 * ---------------------------------------------------------------------------
 * "Members can update their own profile" is the policy religion, the city, the
 * photograph visibility and the openness preference are all written through.
 * No new function, so there is nothing for a future migration to forget to
 * re-grant -- and the id comes from the session rather than from a parameter,
 * so there is no path here that could dismiss somebody else's prompt.
 *
 * `createClient`, not `createAdminClient`. There is nothing here the service
 * role is needed for.
 *
 * ---------------------------------------------------------------------------
 * Failure is the harmless direction
 * ---------------------------------------------------------------------------
 * A failed write -- including the window before `20261207100100` is applied,
 * where the column does not exist -- returns `ok: false` and the caller hides
 * the card locally anyway. The dismissal is simply asked for again next time,
 * which is the same trade `dismissDigestPrompt` makes and the right one: the
 * opposite failure would be a member who could never get rid of it.
 */
export async function dismissProfilePrompt(): Promise<{ ok: boolean }> {
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false };

  const { error } = await supabase
    .from("profiles")
    .update({ profile_prompt_dismissed_at: new Date().toISOString() })
    .eq("id", user.id);

  if (error) return { ok: false };

  /*
   * The whole signed-in layout, because the prompt renders on the home page
   * from a server read. Revalidating only `/account` would leave the card on
   * screen until something else happened to refresh home.
   */
  revalidatePath("/", "layout");
  return { ok: true };
}
