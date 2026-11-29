-- Make blocking actually withhold a photograph.
--
-- WHAT WAS WRONG
--
-- `20261126110100_demonstration_isolation.sql` rewrote the `storage.objects`
-- SELECT policy and carried forward a block check that had been there since
-- `20260830160500_photo_visibility_and_inbox.sql`:
--
--     and not exists (
--       select 1 from public.member_blocks b
--       where (b.blocker_id = (select auth.uid())
--              and b.blocked_id::text = (storage.foldername(name))[1])
--          or (b.blocked_id = (select auth.uid())
--              and b.blocker_id::text = (storage.foldername(name))[1])
--     )
--
-- It reads as a both-directions check and it is not one. A row-level security
-- predicate is evaluated **as the calling member**, and `member_blocks` carries
-- its own policy:
--
--     create policy "Members manage their own blocks"
--       on public.member_blocks for all to authenticated
--       using ((select auth.uid()) = blocker_id);
--
-- A member may read only the blocks they created. So the second branch above --
-- the one that asks "did this person block me?" -- can never match a row the
-- caller is allowed to see. It is dead code, and the effect is one-sided:
--
--     A blocks B  ->  A cannot fetch B's photographs.      correct
--     B blocks A  ->  A CAN STILL fetch B's photographs.   the defect
--
-- The person who blocks is the person who wants to disappear, so the broken
-- direction was the entire point of the feature. `public.member_blocks`'
-- comment has promised since 2026-08-30 that "blocking hides both people from
-- each other"; for photograph bytes it did not.
--
-- WHY IT STAYED INVISIBLE
--
-- Discovery and `member_profile` check blocks correctly in both directions,
-- because they are `security definer` and run as the owner, which can read
-- every block row. So a blocked member cannot FIND the path again -- the
-- profile stops opening, `member_photos` returns nothing, the card disappears.
-- What went on working is a path they had already recorded, and paths are
-- stable and shaped `<profile id>/<file>`.
--
-- Measured, not reasoned about: `npm run blocks:local` reproduced it against
-- the real Storage API on the schema production is running, and reported
-- 10 failures, every one of them the blocked party reading the blocker.
--
-- WHAT THIS CHANGES
--
-- One new function, and the policy re-created to call it. Access is **strictly
-- narrowed**: the only requests that stop working are the ones a block was
-- always supposed to refuse. Nothing is granted that was not granted before.
--
-- Deliberately NOT changed: the signed-URL lifetime, photograph paths, the
-- `profile_photos` rows, suspension semantics (which have never gated
-- photographs and still do not), ownership, moderator access, or the
-- already-applied isolation migration.

-- ---------------------------------------------------------------------------
-- The block question, asked only ever about the caller
-- ---------------------------------------------------------------------------
--
-- `security definer`, so it can see a block row the caller does not own -- that
-- is the whole fix. One argument, the other party, with the caller's own id
-- supplied from `auth.uid()` rather than passed in, so it cannot be used to ask
-- about two other people. The same shape, and the same reasoning, as
-- `public.may_meet(uuid)` next door.
--
-- Fails CLOSED. No session, or a null id, answers false: "we cannot confirm you
-- are not blocked" denies rather than allows.
--
-- WHAT GRANTING THIS GIVES AWAY, stated rather than glossed. A policy predicate
-- may only call a function the querying role can EXECUTE, so `authenticated`
-- has to hold it; there is no arrangement where a policy calls something the
-- caller cannot. For an id the caller already holds, it discloses whether a
-- block exists between them -- including one the other person created, which
-- `member_blocks`' own policy hides. That is a real disclosure and it is
-- accepted for two reasons: the product already discloses it by behaviour,
-- because a blocked member watches the profile stop opening and the
-- conversation leave the inbox; and the alternative is the status quo, where
-- the boundary does not hold at all. It is caller-relative, so it can tell you
-- about your own situation and never about anybody else's.

create or replace function public.not_blocked(other uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select auth.uid() is not null
     and other is not null
     and not exists (
       select 1
         from public.member_blocks b
        where (b.blocker_id = auth.uid() and b.blocked_id = other)
           or (b.blocker_id = other and b.blocked_id = auth.uid())
     );
$$;

revoke execute on function public.not_blocked(uuid) from public, anon;
grant execute on function public.not_blocked(uuid) to authenticated;

comment on function public.not_blocked(uuid) is
  'True when no block exists in either direction between the caller and the given account. Caller-relative on purpose, and security definer because a member cannot read a block somebody else created. Fails closed with no session.';

-- ---------------------------------------------------------------------------
-- The photograph policy, with a block check that works
-- ---------------------------------------------------------------------------
--
-- ❗ The policy NAME is kept byte-identical to the one
-- `20261126110100_demonstration_isolation.sql` created, for the same reason
-- that migration kept it: `20261127100100_content_moderation.sql` drops this
-- exact name and creates its own. Rename it here and that drop would miss,
-- leaving two permissive SELECT policies which OR together -- and a policy
-- that ORs with a broken one is a broken policy. The isolation migration
-- recorded this trap; it applies unchanged.
--
-- Three ways to be allowed, and no fourth. Only the third changes.

drop policy if exists "Members read photos of people they may see" on storage.objects;

create policy "Members read photos of people they may see"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'profile-photos'
    and (
      -- Your own, whatever state it is in.
      (storage.foldername(name))[1] = (select auth.uid())::text

      -- A moderator, so a report can be worked.
      or public.is_moderator()

      or (
        -- Same kind, from 20261126110100. Unchanged.
        public.may_meet(((storage.foldername(name))[1])::uuid)

        -- ⬇ THE ONLY CHANGE. Was an inline `not exists` over `member_blocks`,
        -- which could not see a block the caller did not create.
        and public.not_blocked(((storage.foldername(name))[1])::uuid)
      )
    )
  );

-- ---------------------------------------------------------------------------
-- What this does NOT close
-- ---------------------------------------------------------------------------
--
-- ❗ A SIGNED URL ALREADY ISSUED GOES ON WORKING UNTIL IT EXPIRES. Both clients
-- call `createSignedUrl(path, 3600)`, and a signed URL is a self-contained
-- token the storage service validates on its own without re-consulting this
-- policy. So blocking somebody does not invalidate a URL they were handed in
-- the previous hour, and nothing invalidates an image already downloaded or
-- cached on their device.
--
-- What this migration does guarantee is that **no new signed URL can be minted
-- after the block**, and that the bytes cannot be fetched directly. The window
-- is bounded by the existing one-hour expiry and is not widened here.
--
-- Shortening the lifetime, rotating paths or proxying the bytes would each
-- close more of it, and each is a larger change with its own cost. None is
-- attempted here. `docs/19-demonstration-isolation.md` carries the same
-- caveat for the account-kind boundary, for the same reason.
