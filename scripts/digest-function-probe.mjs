/**
 * The Edge Function entry point, actually executed.
 *
 *   npm run digest:serve
 *
 * Everything else about this feature is tested without Deno: the decisions are
 * pure functions under `npm test`, the SQL is exercised by
 * `npm run digest:local`. What neither touches is
 * `supabase/functions/activity-digest/index.ts` itself -- the secret
 * comparison, the Supabase adapters, the two phases, the provider call. There
 * is no Deno on this machine, so the only way to run that file is inside the
 * local stack's own Deno container.
 *
 * So: this starts `supabase functions serve`, stands up a mock provider on the
 * host, points the function at it with `RESEND_API_BASE`, and drives the whole
 * path with real HTTP.
 *
 * ❗ NO EMAIL LEAVES THIS MACHINE. The mock is a local HTTP server that records
 * what it was asked to send and answers like Resend. The real provider is never
 * contacted, and `RESEND_API_BASE` defaults to Resend precisely so that
 * forgetting to set it cannot redirect production mail somewhere unintended.
 *
 * LOCAL ONLY, for the same reasons as every other probe here, and refused
 * without override otherwise.
 */

import { spawn, spawnSync } from "node:child_process";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";

import { isLocalTarget } from "./lib/probe-target.mjs";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const SECRET = "probe-secret-0123456789abcdef0123456789abcdef";
const MOCK_PORT = 54399;
const FUNCTIONS_PORT = 54321;

function die(...lines) {
  console.error("");
  for (const line of lines) console.error(line);
  console.error("");
  process.exit(2);
}

const status = spawnSync(
  process.platform === "win32" ? "npx.cmd" : "npx",
  ["supabase", "status", "-o", "env"],
  { cwd: root, encoding: "utf8", shell: process.platform === "win32" },
);
if (status.status !== 0) die("The local Supabase stack is not running. `npx supabase start`.");

const env = {};
for (const line of (status.stdout ?? "").split(/\r?\n/)) {
  const m = /^([A-Z_0-9]+)="?([^"]*)"?$/.exec(line.trim());
  if (m) env[m[1]] = m[2];
}
const API_URL = env.API_URL;
const SERVICE = env.SERVICE_ROLE_KEY;
const ANON = env.ANON_KEY;

if (!isLocalTarget(API_URL)) {
  die(`REFUSING: ${API_URL} is not a local Supabase stack.`);
}

const db = createClient(API_URL, SERVICE, {
  auth: { autoRefreshToken: false, persistSession: false },
});

let pass = 0;
const failures = [];
const ok = (cond, what, detail = "") => {
  if (cond) {
    pass += 1;
    console.log(`  ok    ${what}`);
  } else {
    failures.push(what + (detail ? ` (${detail})` : ""));
    console.log(`  FAIL  ${what}${detail ? `  -- ${detail}` : ""}`);
  }
};
const section = (t) => console.log(`\n${t}`);

const psql = (sql) => {
  const r = spawnSync(
    "docker",
    ["exec", "supabase_db_eraya", "psql", "-U", "postgres", "-tAc", sql],
    { encoding: "utf8" },
  );
  if (r.status !== 0) throw new Error(`${sql.slice(0, 60)}: ${(r.stderr || "").trim()}`);
  return (r.stdout ?? "").trim();
};

/* ---- the mock provider ------------------------------------------------- */

const inbox = [];
let nextResponse = { status: 200, body: { id: "re_mock_1" } };

const mock = http.createServer((req, res) => {
  let raw = "";
  req.on("data", (c) => (raw += c));
  req.on("end", () => {
    inbox.push({
      url: req.url,
      auth: req.headers.authorization ?? null,
      idempotency: req.headers["idempotency-key"] ?? null,
      body: (() => {
        try {
          return JSON.parse(raw);
        } catch {
          return raw;
        }
      })(),
    });
    res.writeHead(nextResponse.status, { "Content-Type": "application/json" });
    res.end(JSON.stringify(nextResponse.body));
  });
});

/* ---- fixtures ---------------------------------------------------------- */

const EMAIL = "dgfn-target@seed.local";
const ADMIRER = "dgfn-admirer@seed.local";
let targetId = null;
let admirerId = null;

async function wipe() {
  const { data } = await db.auth.admin.listUsers({ perPage: 1000 });
  for (const u of data?.users ?? []) {
    if ((u.email ?? "").startsWith("dgfn-")) await db.auth.admin.deleteUser(u.id);
  }
}

async function build() {
  await wipe();
  const city = await db.from("cities").select("id").limit(1).single();

  for (const [email, first, gender, seeking] of [
    [EMAIL, "Nandini", "woman", ["man"]],
    [ADMIRER, "Pranav", "man", ["woman"]],
  ]) {
    const { data, error } = await db.auth.admin.createUser({ email, email_confirm: true });
    if (error) throw new Error(`${email}: ${error.message}`);
    if (email === EMAIL) targetId = data.user.id;
    else admirerId = data.user.id;

    await db
      .from("profiles")
      .update({
        first_name: first,
        date_of_birth: "1987-02-02",
        gender,
        seeking,
        relationship_status: "divorced",
        city_id: city.data?.id ?? null,
        onboarding_stage: "onboarding_completed",
      })
      .eq("id", data.user.id);
  }

  // The admirer expresses interest, through the product's own RPC.
  const { data: link } = await db.auth.admin.generateLink({
    type: "magiclink",
    email: ADMIRER,
    options: { redirectTo: "http://localhost:8081" },
  });
  const redirect = await fetch(link.properties.action_link, { redirect: "manual" });
  const token = new URLSearchParams(
    (redirect.headers.get("location") ?? "").split("#")[1] ?? "",
  ).get("access_token");

  const expressed = await fetch(`${API_URL}/rest/v1/rpc/express_interest`, {
    method: "POST",
    headers: { apikey: ANON, Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ target_id: targetId, decision: "interested" }),
  });
  if (!expressed.ok) throw new Error(`express_interest: ${await expressed.text()}`);

  /*
   * ❗ Reset every other preference row first.
   *
   * `npm run fixtures:local` leaves four accounts behind and
   * `npm run digest:local` opts rows in while testing its exclusions. Without
   * this, the assertions below read whatever a previous run left and report
   * three sends where one was set up -- which happened, and cost a run. The
   * numbers in a probe are only worth anything if the state is the probe's own.
   */
  psql(
    `update public.notification_settings
        set activity_digest = null, digest_prompt_dismissed_at = null,
            moderation_reminder = null`,
  );

  // The target opts in.
  psql(
    `insert into public.notification_settings (profile_id, activity_digest)
     values ('${targetId}', true)
     on conflict (profile_id) do update set activity_digest = true`,
  );
  psql(`delete from public.notification_deliveries`);
  psql(`delete from public.profile_photos where storage_path like '%/waiting.jpg'`);
}

/* ---- the function under test ------------------------------------------ */

const FN = `http://127.0.0.1:${FUNCTIONS_PORT}/functions/v1/activity-digest`;

const call = async (body = {}, secret = SECRET) => {
  const r = await fetch(FN, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-digest-secret": secret,
      Authorization: `Bearer ${ANON}`,
      apikey: ANON,
    },
    body: JSON.stringify(body),
  });
  const text = await r.text();
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    parsed = text.slice(0, 300);
  }
  return { status: r.status, body: parsed };
};

const envFile = path.join(root, ".digest-probe.env");

async function waitForFunction(timeoutMs = 120000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const r = await fetch(FN, { method: "OPTIONS" });
      if (r.status < 500) return true;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 1500));
  }
  return false;
}

let serve = null;

async function main() {
  console.log(`local stack: ${API_URL}\n`);
  await build();
  console.log("fixtures built: one member opted in, one interest waiting\n");

  await new Promise((resolve) => mock.listen(MOCK_PORT, "0.0.0.0", resolve));
  console.log(`mock provider listening on ${MOCK_PORT} (no mail leaves this machine)`);

  /*
   * `host.docker.internal` because the function runs in a container and the
   * mock runs on the host.
   */
  fs.writeFileSync(
    envFile,
    [
      `ACTIVITY_DIGEST_CRON_SECRET=${SECRET}`,
      `RESEND_DIGEST_API_KEY=re_probe_not_a_real_key`,
      `RESEND_API_BASE=http://host.docker.internal:${MOCK_PORT}`,
      `ERAYA_SITE_URL=https://eraya.app`,
      `ERAYA_DIGEST_FROM=Eraya <no-reply@eraya.app>`,
      "",
    ].join("\n"),
  );

  serve = spawn(
    process.platform === "win32" ? "npx.cmd" : "npx",
    ["supabase", "functions", "serve", "--env-file", ".digest-probe.env", "--no-verify-jwt"],
    { cwd: root, shell: process.platform === "win32", stdio: ["ignore", "pipe", "pipe"] },
  );
  const log = [];
  serve.stdout.on("data", (d) => log.push(String(d)));
  serve.stderr.on("data", (d) => log.push(String(d)));

  console.log("starting `supabase functions serve` (Deno, in a container)...");
  if (!(await waitForFunction())) {
    console.error(log.join("").slice(-2500));
    die("The function never became reachable.");
  }
  console.log("function is serving\n");

  // =====================================================================
  section("The secret");
  // =====================================================================

  const noSecret = await call({}, "");
  ok(noSecret.status === 403, "a call with no secret is refused", `${noSecret.status}`);

  const wrongSecret = await call({}, "x".repeat(SECRET.length));
  ok(wrongSecret.status === 403, "a wrong secret of the right length is refused", `${wrongSecret.status}`);

  const shortSecret = await call({}, SECRET.slice(0, 10));
  ok(shortSecret.status === 403, "a truncated secret is refused", `${shortSecret.status}`);

  const getMethod = await fetch(FN, { method: "GET", headers: { apikey: ANON } });
  ok(getMethod.status === 405, "GET is refused outright", `${getMethod.status}`);

  // =====================================================================
  section("The kill switch, on the real entry point");
  // =====================================================================

  psql(`update public.ops_config set value = 'false'::jsonb where key = 'activity_digest_enabled'`);
  const disabled = await call();
  ok(
    disabled.status === 200 && disabled.body?.digest?.skipped === "disabled",
    "❗ with the switch shut the function sends nothing",
    JSON.stringify(disabled.body).slice(0, 120),
  );
  ok(inbox.length === 0, "and the provider was never contacted", `${inbox.length} calls`);

  // =====================================================================
  section("A dry run");
  // =====================================================================

  psql(`update public.ops_config set value = 'true'::jsonb where key = 'activity_digest_enabled'`);
  const dry = await call({ dry_run: true });
  ok(
    dry.body?.digest?.wouldSend === 1 && dry.body?.digest?.sent === 0,
    "a dry run decides one send and performs none",
    JSON.stringify(dry.body?.digest).slice(0, 140),
  );
  ok(inbox.length === 0, "still nothing sent", `${inbox.length} calls`);
  const afterDry = psql(`select count(*) from public.notification_deliveries`);
  ok(afterDry === "0", "and nothing claimed", `${afterDry} rows`);

  // =====================================================================
  section("A real run, against the mock");
  // =====================================================================

  const real = await call();
  ok(
    real.body?.digest?.sent === 1,
    "❗ the function sends exactly one digest",
    JSON.stringify(real.body?.digest).slice(0, 160),
  );
  ok(inbox.length === 1, "the provider received exactly one request", `${inbox.length}`);

  const sent = inbox[0];
  ok(sent.url === "/emails", "to the provider's send endpoint", `${sent.url}`);
  ok(sent.auth === "Bearer re_probe_not_a_real_key", "with the digest key, not the SMTP one");
  ok(
    sent.idempotency === `digest-${targetId}-${new Date().toISOString().slice(0, 10)}`,
    "❗ carrying a per-member per-day idempotency key",
    `${sent.idempotency}`,
  );
  ok(sent.body?.to?.[0] === EMAIL, "addressed to the member who opted in");
  ok(
    sent.body?.subject === "There is something waiting on Eraya",
    "with the subject that names no number and no person",
    `${sent.body?.subject}`,
  );
  ok(
    !/[0-9a-f]{8}-[0-9a-f]{4}/i.test(JSON.stringify(sent.body)),
    "❗ and no identifier anywhere in the payload",
  );
  ok(
    sent.body?.headers?.["List-Unsubscribe"] === `<https://eraya.app/api/unsubscribe?token=${
      psql(`select unsubscribe_token from public.notification_settings where profile_id = '${targetId}'`)
    }>`,
    "and a one-click unsubscribe header pointing at the POST-only endpoint",
    `${sent.body?.headers?.["List-Unsubscribe"]}`,
  );

  const recorded = psql(
    `select status || '/' || coalesce(provider_message_id,'-') || '/' || coalesce(interests_notified::text,'-')
       from public.notification_deliveries where profile_id = '${targetId}'`,
  );
  ok(
    recorded === "sent/re_mock_1/1",
    "❗ the delivery is recorded as sent, with the provider's id and the count",
    recorded,
  );

  // =====================================================================
  section("The same run again, the same day");
  // =====================================================================

  const again = await call();
  ok(
    again.body?.digest?.sent === 0,
    "❗ a second run the same day sends nothing",
    JSON.stringify(again.body?.digest).slice(0, 140),
  );
  ok(inbox.length === 1, "and the provider is not contacted again", `${inbox.length}`);

  // =====================================================================
  section("The provider misbehaving");
  // =====================================================================

  psql(`delete from public.notification_deliveries`);
  inbox.length = 0;
  nextResponse = { status: 429, body: { message: "Too many requests" } };

  const limited = await call();
  ok(
    limited.body?.digest?.failed === 1 && limited.body?.digest?.aborted === "rate_limited",
    "a 429 is recorded as a failure and stops the batch",
    JSON.stringify(limited.body?.digest).slice(0, 160),
  );
  ok(inbox.length === 1, "❗ and is not retried inside the same run", `${inbox.length} attempts`);
  const failedRow = psql(
    `select status || '/' || coalesce(failure_reason,'-') from public.notification_deliveries where profile_id = '${targetId}'`,
  );
  ok(
    failedRow.startsWith("failed/"),
    "the row says what happened, without an address or a body",
    failedRow,
  );

  // =====================================================================
  section("The moderator reminder phase");
  // =====================================================================

  psql(`delete from public.notification_deliveries`);
  inbox.length = 0;
  nextResponse = { status: 200, body: { id: "re_mock_2" } };

  psql(`update public.ops_config set value = 'false'::jsonb where key = 'activity_digest_enabled'`);
  psql(`update public.ops_config set value = 'false'::jsonb where key = 'moderation_reminder_enabled'`);
  const bothOff = await call();
  ok(
    bothOff.body?.reminder?.skipped === "disabled",
    "the reminder has its own switch, and it is shut",
    JSON.stringify(bothOff.body?.reminder).slice(0, 120),
  );

  // Enable the reminder only, with a pending photograph and an enrolled moderator.
  psql(`update public.ops_config set value = '["${EMAIL}"]'::jsonb where key = 'moderation_admins'`);
  psql(
    `update public.notification_settings set moderation_reminder = true where profile_id = '${targetId}'`,
  );
  psql(
    `begin;
     select set_config('request.jwt.claims', '{"role":"service_role"}', true);
     insert into public.profile_photos (profile_id, storage_path, position, moderation_state, created_at)
     values ('${admirerId}', '${admirerId}/waiting.jpg', 0, 'pending', now() - interval '26 hours');
     commit`,
  );
  psql(`update public.ops_config set value = 'true'::jsonb where key = 'moderation_reminder_enabled'`);

  const reminded = await call();
  ok(
    reminded.body?.reminder?.sent === 1,
    "❗ the reminder sends when a photograph is pending",
    JSON.stringify(reminded.body?.reminder).slice(0, 160),
  );
  ok(
    reminded.body?.digest?.skipped === "disabled",
    "with the member digest still shut -- the switches are independent",
  );
  ok(inbox.length === 1, "one request to the provider", `${inbox.length}`);
  ok(
    inbox[0].body?.subject === "1 photograph waiting for review",
    "the subject carries the count",
    `${inbox[0].body?.subject}`,
  );
  ok(
    inbox[0].body?.text?.includes("1 day") &&
      inbox[0].body?.text?.includes("https://eraya.app/admin/photos"),
    "the body carries the waiting time and the queue link",
  );
  ok(
    !/[0-9a-f]{8}-[0-9a-f]{4}/i.test(JSON.stringify(inbox[0].body)),
    "❗ and no member identifier of any kind",
  );
  ok(
    inbox[0].body?.headers?.["List-Unsubscribe"] === "<>" ||
      !inbox[0].body?.headers?.["List-Unsubscribe"]?.includes("token="),
    "a reminder carries no unsubscribe token -- it is not a member preference",
    `${inbox[0].body?.headers?.["List-Unsubscribe"]}`,
  );

  const reminderRow = psql(
    `select kind || '/' || status from public.notification_deliveries where profile_id = '${targetId}'`,
  );
  ok(reminderRow === "moderation_queue/sent", "recorded under its own kind", reminderRow);

  const twice = await call();
  ok(
    twice.body?.reminder?.sent === 0,
    "and at most one reminder a day",
    JSON.stringify(twice.body?.reminder).slice(0, 120),
  );

  // =====================================================================
  console.log("");
  if (failures.length === 0) {
    console.log(`${pass} of ${pass} entry-point assertions hold.`);
  } else {
    console.log(`${pass} held, ${failures.length} FAILED:`);
    for (const f of failures) console.log(`  - ${f}`);
  }
  console.log(`\nmock provider received ${inbox.length} request(s); nothing left this machine.`);
  return failures.length === 0 ? 0 : 1;
}

async function cleanup() {
  try {
    psql(`update public.ops_config set value = 'false'::jsonb where key = 'activity_digest_enabled'`);
    psql(`update public.ops_config set value = 'false'::jsonb where key = 'moderation_reminder_enabled'`);
    psql(`delete from public.notification_deliveries`);
  } catch {
    /* best effort */
  }
  try {
    await wipe();
  } catch {
    /* best effort */
  }
  if (serve && !serve.killed) serve.kill("SIGTERM");
  try {
    fs.unlinkSync(envFile);
  } catch {
    /* best effort */
  }
  await new Promise((resolve) => mock.close(resolve));
}

main()
  .then(async (code) => {
    await cleanup();
    process.exit(code);
  })
  .catch(async (error) => {
    console.error(`\nprobe crashed: ${error.message}\n`);
    await cleanup();
    process.exit(1);
  });
