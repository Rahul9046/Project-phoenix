/**
 * The words in the digest, in six languages.
 *
 * ---------------------------------------------------------------------------
 * Why the copy is here and not in `@eraya/i18n`
 * ---------------------------------------------------------------------------
 * An Edge Function is bundled from `supabase/functions` alone. It cannot import
 * `packages/i18n` -- there is no bundler in that path and the deploy would not
 * carry the files. Reaching for a published package to solve that would mean a
 * release step between writing a sentence and sending it.
 *
 * So the strings live beside the function that sends them. They are NOT a
 * second copy of anything: these are new sentences for a surface that did not
 * exist. Where the app already has a sentence for the same fact, that sentence
 * is reused **verbatim** -- `interestOne` and `interestMany` below are
 * character-for-character the strings in `packages/i18n/src/locales/*.ts`, so
 * the email and the screen cannot describe the same thing differently, and
 * nobody had to invent a translation.
 *
 * `digest-copy.test.ts` asserts all six locales carry the same key set, which
 * is the parity check `packages/i18n` gets from `npm run i18n:check`.
 *
 * ---------------------------------------------------------------------------
 * What must never appear in one of these emails
 * ---------------------------------------------------------------------------
 * Email is the least private surface Eraya touches. It sits unencrypted in
 * somebody's inbox, is often synced to a work laptop, and is frequently read on
 * a screen somebody else can see. For a product whose members are divorced,
 * separated and widowed -- some of whom have not told their families they are
 * looking -- an email that discloses too much is a safety problem and not a
 * privacy nicety.
 *
 * So, and this is enforced by `digest-copy.test.ts` rather than remembered:
 *
 *   no member names, ever -- not the sender's, not the recipient's;
 *   no photographs and no image tags at all;
 *   no message content, not even a first line;
 *   no relationship status, city, age, religion or gender;
 *   no count that overstates what is waiting;
 *   nothing promotional -- no Premium, no price, no offer. A member being
 *     told somebody likes them must not be sold anything in the same breath.
 *
 * The subject line is the strictest of all, because it is visible in a
 * notification shade without the mail being opened. It names no number and no
 * person: "There is something waiting on Eraya".
 */

import type { DigestLocale } from "./digest.ts";
import { DIGEST_LOCALES } from "./digest.ts";

export type DigestCounts = {
  interests: number;
  matches: number;
  unread: number;
};

type Strings = {
  subject: string;
  /** Greeting with no name in it, deliberately. */
  hello: string;
  interestOne: string;
  interestMany: string;
  matchOne: string;
  matchMany: string;
  unreadOne: string;
  unreadMany: string;
  cta: string;
  privacy: string;
  why: string;
  unsubscribe: string;
  signature: string;
};

/*
 * `interestOne` / `interestMany` are copied verbatim from
 * `packages/i18n/src/locales/<locale>.ts` (`home.interestOne` /
 * `home.interestMany`). Do not reword them here -- reword them there, and bring
 * the change across, so the email and the home screen keep saying the same
 * thing. The parity test checks the key set, not the wording; this comment is
 * the only thing guarding the wording, which is why it is this loud.
 */
const COPY: Record<DigestLocale, Strings> = {
  en: {
    subject: "There is something waiting on Eraya",
    hello: "Hello,",
    interestOne: "Someone is interested in getting to know you",
    interestMany: "{count} people are interested in getting to know you",
    matchOne: "You have a new connection",
    matchMany: "You have {count} new connections",
    unreadOne: "One conversation is waiting for your reply",
    unreadMany: "{count} conversations are waiting for your reply",
    cta: "Open Eraya",
    privacy:
      "We don't say who, here. Interests stay private until you choose each other.",
    why: "You are receiving this because you asked Eraya to tell you about activity on your profile.",
    unsubscribe: "Stop these emails",
    signature: "Eraya",
  },
  hi: {
    subject: "Eraya पर कुछ आपका इंतज़ार कर रहा है",
    hello: "नमस्ते,",
    interestOne: "कोई आपको जानना चाहता है",
    interestMany: "{count} लोग आपको जानना चाहते हैं",
    matchOne: "आपका एक नया संबंध बना है",
    matchMany: "आपके {count} नए संबंध बने हैं",
    unreadOne: "एक बातचीत आपके जवाब का इंतज़ार कर रही है",
    unreadMany: "{count} बातचीत आपके जवाब का इंतज़ार कर रही हैं",
    cta: "Eraya खोलें",
    privacy:
      "यहाँ हम नहीं बताते कि कौन। जब तक आप दोनों एक-दूसरे को नहीं चुनते, रुचि निजी रहती है।",
    why: "आपको यह ईमेल इसलिए मिला है क्योंकि आपने Eraya से अपनी प्रोफ़ाइल की गतिविधि के बारे में बताने को कहा था।",
    unsubscribe: "ये ईमेल बंद करें",
    signature: "Eraya",
  },
  bn: {
    subject: "Eraya-তে কিছু আপনার জন্য অপেক্ষা করছে",
    hello: "নমস্কার,",
    interestOne: "কেউ একজন আপনাকে জানতে আগ্রহী",
    interestMany: "{count} জন আপনাকে জানতে আগ্রহী",
    matchOne: "আপনার একটি নতুন যোগাযোগ হয়েছে",
    matchMany: "আপনার {count}টি নতুন যোগাযোগ হয়েছে",
    unreadOne: "একটি কথা বলা আপনার উত্তরের অপেক্ষায় আছে",
    unreadMany: "{count}টি কথা বলা আপনার উত্তরের অপেক্ষায় আছে",
    cta: "Eraya খুলুন",
    privacy:
      "এখানে আমরা বলি না কে। আপনারা দুজনে একে অন্যকে না বেছে নেওয়া পর্যন্ত আগ্রহ গোপন থাকে।",
    why: "আপনি এই ইমেলটি পাচ্ছেন কারণ আপনি Eraya-কে আপনার প্রোফাইলের কার্যকলাপ সম্পর্কে জানাতে বলেছিলেন।",
    unsubscribe: "এই ইমেলগুলি বন্ধ করুন",
    signature: "Eraya",
  },
  mr: {
    subject: "Eraya वर काहीतरी तुमची वाट पाहत आहे",
    hello: "नमस्कार,",
    interestOne: "कोणीतरी तुम्हाला जाणून घेऊ इच्छिते",
    interestMany: "{count} जण तुम्हाला जाणून घेऊ इच्छितात",
    matchOne: "तुमचे एक नवीन नाते जुळले आहे",
    matchMany: "तुमची {count} नवीन नाती जुळली आहेत",
    unreadOne: "एक संवाद तुमच्या उत्तराची वाट पाहत आहे",
    unreadMany: "{count} संवाद तुमच्या उत्तराची वाट पाहत आहेत",
    cta: "Eraya उघडा",
    privacy:
      "कोण, हे आम्ही येथे सांगत नाही. तुम्ही दोघे एकमेकांना निवडेपर्यंत रुची खाजगी राहते.",
    why: "तुम्हाला हा ईमेल मिळाला आहे कारण तुम्ही Eraya ला तुमच्या प्रोफाइलवरील घडामोडींबद्दल सांगण्यास सांगितले होते.",
    unsubscribe: "हे ईमेल थांबवा",
    signature: "Eraya",
  },
  te: {
    subject: "Eraya లో ఏదో మీ కోసం ఎదురు చూస్తోంది",
    hello: "నమస్కారం,",
    interestOne: "ఎవరో ఒకరు మిమ్మల్ని తెలుసుకోవాలనుకుంటున్నారు",
    interestMany: "{count} మంది మిమ్మల్ని తెలుసుకోవాలనుకుంటున్నారు",
    matchOne: "మీకు ఒక కొత్త అనుబంధం ఏర్పడింది",
    matchMany: "మీకు {count} కొత్త అనుబంధాలు ఏర్పడ్డాయి",
    unreadOne: "ఒక సంభాషణ మీ సమాధానం కోసం ఎదురు చూస్తోంది",
    unreadMany: "{count} సంభాషణలు మీ సమాధానం కోసం ఎదురు చూస్తున్నాయి",
    cta: "Eraya తెరవండి",
    privacy:
      "ఎవరో అని ఇక్కడ మేము చెప్పము. మీరు ఇద్దరూ ఒకరినొకరు ఎంచుకునే వరకు ఆసక్తి గోప్యంగా ఉంటుంది.",
    why: "మీ ప్రొఫైల్‌లో జరిగే విషయాల గురించి చెప్పమని మీరు Eraya ను కోరారు, అందుకే ఈ ఇమెయిల్ అందింది.",
    unsubscribe: "ఈ ఇమెయిల్‌లను ఆపండి",
    signature: "Eraya",
  },
  ta: {
    subject: "Eraya-வில் ஏதோ உங்களுக்காகக் காத்திருக்கிறது",
    hello: "வணக்கம்,",
    interestOne: "ஒருவர் உங்களை அறிந்துகொள்ள விரும்புகிறார்",
    interestMany: "{count} பேர் உங்களை அறிந்துகொள்ள விரும்புகிறார்கள்",
    matchOne: "உங்களுக்கு ஒரு புதிய இணைப்பு உருவாகியுள்ளது",
    matchMany: "உங்களுக்கு {count} புதிய இணைப்புகள் உருவாகியுள்ளன",
    unreadOne: "ஒரு உரையாடல் உங்கள் பதிலுக்காகக் காத்திருக்கிறது",
    unreadMany: "{count} உரையாடல்கள் உங்கள் பதிலுக்காகக் காத்திருக்கின்றன",
    cta: "Eraya-வைத் திறக்கவும்",
    privacy:
      "யார் என்பதை நாங்கள் இங்கே சொல்வதில்லை. நீங்கள் இருவரும் ஒருவரையொருவர் தேர்ந்தெடுக்கும் வரை ஆர்வம் தனிப்பட்டதாகவே இருக்கும்.",
    why: "உங்கள் சுயவிவரத்தில் நடப்பதைப் பற்றிச் சொல்லும்படி நீங்கள் Eraya-வைக் கேட்டதால் இந்த மின்னஞ்சல் வந்துள்ளது.",
    unsubscribe: "இந்த மின்னஞ்சல்களை நிறுத்து",
    signature: "Eraya",
  },
};

export const digestCopyLocales = DIGEST_LOCALES;
export function digestCopy(locale: DigestLocale): Strings {
  return COPY[locale] ?? COPY.en;
}

function fill(template: string, count: number): string {
  return template.replace("{count}", String(count));
}

/**
 * The lines that describe what is waiting.
 *
 * A zero contributes nothing. Singular and plural are separate strings rather
 * than an "(s)" suffix, because five of these six languages do not form plurals
 * that way and the one that does deserves better.
 *
 * ❗ The counts are passed through unchanged. Rounding them up, saying "several"
 * for two, or adding activity from a demonstration account would each be the
 * "misleading activity count" this must not produce -- and the counts arriving
 * here were derived by `activity_digest_candidates`, which applies the product's
 * own visibility rules, so a number here is a number the member will see when
 * they arrive.
 */
export function digestLines(locale: DigestLocale, counts: DigestCounts): string[] {
  const c = digestCopy(locale);
  const lines: string[] = [];

  if (counts.interests > 0) {
    lines.push(
      counts.interests === 1 ? c.interestOne : fill(c.interestMany, counts.interests),
    );
  }
  if (counts.matches > 0) {
    lines.push(counts.matches === 1 ? c.matchOne : fill(c.matchMany, counts.matches));
  }
  if (counts.unread > 0) {
    lines.push(counts.unread === 1 ? c.unreadOne : fill(c.unreadMany, counts.unread));
  }
  return lines;
}

const escapeHtml = (s: string): string =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export type DigestEmail = { subject: string; text: string; html: string };

/**
 * One digest, rendered.
 *
 * Both parts are produced from the same lines, so the plain-text alternative
 * cannot say something the HTML does not -- a mail client showing text to a
 * member with images off is a normal case here, not a degraded one.
 *
 * No `<img>`, no tracking pixel, no web font, no external stylesheet. Inline
 * styles only, because every mail client strips a `<style>` block differently
 * and a layout that collapses is worse than one that was never attempted.
 *
 * `siteUrl` is passed in rather than read from the environment so this stays a
 * pure function, and it is expected to be `https://eraya.app` -- the official
 * site, which is where every link in this email points.
 */
export function renderDigest(
  locale: DigestLocale,
  counts: DigestCounts,
  siteUrl: string,
  unsubscribeUrl: string,
): DigestEmail {
  const c = digestCopy(locale);
  const lines = digestLines(locale, counts);
  const home = `${siteUrl.replace(/\/$/, "")}/home`;

  const text = [
    c.hello,
    "",
    ...lines.map((l) => `- ${l}`),
    "",
    c.privacy,
    "",
    `${c.cta}: ${home}`,
    "",
    "—",
    c.why,
    `${c.unsubscribe}: ${unsubscribeUrl}`,
    c.signature,
  ].join("\n");

  const html = [
    `<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;`,
    `font-size:16px;line-height:1.6;color:#2a2724;max-width:34rem;margin:0 auto;padding:24px">`,
    `<p style="margin:0 0 16px">${escapeHtml(c.hello)}</p>`,
    `<ul style="margin:0 0 20px;padding-left:20px">`,
    ...lines.map((l) => `<li style="margin:0 0 8px">${escapeHtml(l)}</li>`),
    `</ul>`,
    `<p style="margin:0 0 24px;color:#6b635c;font-size:14px">${escapeHtml(c.privacy)}</p>`,
    `<p style="margin:0 0 28px">`,
    `<a href="${escapeHtml(home)}" style="display:inline-block;background:#8c5a3c;color:#fff;`,
    `text-decoration:none;padding:12px 22px;border-radius:8px">${escapeHtml(c.cta)}</a>`,
    `</p>`,
    `<hr style="border:0;border-top:1px solid #e7e1da;margin:0 0 16px">`,
    `<p style="margin:0 0 6px;color:#8a8077;font-size:13px">${escapeHtml(c.why)}</p>`,
    `<p style="margin:0 0 6px;font-size:13px">`,
    `<a href="${escapeHtml(unsubscribeUrl)}" style="color:#8a8077">${escapeHtml(c.unsubscribe)}</a>`,
    `</p>`,
    `<p style="margin:0;color:#8a8077;font-size:13px">${escapeHtml(c.signature)}</p>`,
    `</div>`,
  ].join("");

  return { subject: c.subject, text, html };
}
