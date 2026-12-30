/**
 * English. The source of truth.
 *
 * Every other locale is typed as `Translations`, which is `typeof en` — so a
 * missing key, an extra key or a wrong shape is a build error rather than
 * something a member discovers. Add a key here first; the compiler will then
 * tell you exactly which five files need it.
 *
 * The wording is Eraya's approved product copy, moved here rather than
 * rewritten. Where a string carried a comment explaining why it says what it
 * says, that comment came with it — those reasons are the most valuable thing
 * in this file and the easiest to lose in a move.
 *
 * `{name}`-style placeholders are filled by `t(key, { name })`. Translators
 * must keep the braces and the name inside them; the order of the surrounding
 * words is theirs to change, which is most of the point of having them.
 *
 * "Eraya" is a name and stays "Eraya" in every language.
 */
export const en = {
  /*
   * What is left to add to a profile, in words.
   *
   * `@eraya/completeness` decides what is outstanding and names these keys, so
   * the website and the app cannot describe the same gap differently -- they
   * used to, because each one had its own list and its own English.
   *
   * ❗ Nothing here is a reproach. 8 of 102 onboarded members have written
   * anything about themselves, which is a fact about a product that made those
   * fields optional and then never put them in front of anybody. The labels are
   * lowercase because they are read inside a sentence, and the photograph line
   * never implies that a profile without one is unfinished -- it is not.
   */
  completeness: {
    about: {
      label: "a few lines about you",
      prompt: "What your days look like, and what you are like to be around.",
    },
    lookingFor: {
      label: "what you are hoping for",
      prompt: "Not a checklist. Just what you would like this to feel like.",
    },
    photo: {
      label: "a photograph",
      prompt: "A face makes a profile a person, and it never leaves Eraya.",
    },
    oneLeft: "One thing you could add: {item}.",
    fewLeft: "A few things you could add: {items}.",
    photoWaiting: "Your photograph is with us to be looked at. Nothing more is needed from you.",
  },
  common: {
    legalEffectiveFrom: "In effect from {date}",
    legalEnglishOnly: "This document is published in English, and the English version is the one that applies. Translations will follow once they have been properly reviewed.",
    legalPrivacy: "Privacy Policy",
    legalTerms: "Terms of Service",
    legalGuidelines: "Community and Safety",
    continue: "Continue",
    back: "Back",
    save: "Save",
    cancel: "Cancel",
    close: "Close",
    edit: "Edit",
    remove: "Remove",
    retry: "Try again",
    saving: "Saving…",
    loading: "Loading…",
    sending: "Sending…",
    or: "or",
    change: "Change",
    notProvided: "Not provided",
    notAnswered: "Not answered",
    preferNotToSay: "Prefer not to say",
    /*
     * The label on the language control, for a screen reader and for the sheet
     * it opens. Deliberately a verb: the control is there for somebody who
     * cannot read the screen it sits on, and "Language" alone does not say
     * that tapping it changes anything.
     */
    changeLanguage: "Change language",

    /*
     * The two marks Eraya is willing to put on a stranger's profile.
     *
     * They live in `common` because four surfaces render them -- a discovery
     * card, a profile, a connection header and a member's own account -- across
     * two clients, and a trust mark that is worded differently in two places is
     * a trust mark that means something slightly different in two places.
     *
     * Neither says "verified profile" or "verified member". Eraya has checked a
     * mailbox and, sometimes, a handset. It has not checked a person, and the
     * wording must never let a reader think otherwise.
     */
    emailVerified: "Email verified",
    phoneVerified: "Phone verified",

    /*
     * The placeholder's words, where somebody's photographs are withheld until
     * they and the reader have both chosen each other.
     *
     * In `common` for the same reason the trust marks are: four surfaces render
     * it -- a discovery card, a profile, a connection header and a conversation
     * -- across two clients, and a privacy boundary explained in slightly
     * different words in two places is a boundary members do not trust.
     *
     * It is only ever shown when there is genuinely a photograph on the other
     * side of the line. `member_card.photos_restricted` is false for a member
     * who has no photograph at all, so this never promises one that does not
     * exist. It never says how many there are either.
     */
    photosAfterConnecting: "Photographs after connecting",
    photosAfterConnectingBody:
      "{name} shares photographs once you have both chosen each other.",
  },

  shell: {
    skipToContent: "Skip to content",
    accountMenuLabel: "Your account",
    signOut: "Log out",
    /* Warmth without pretending to know how someone is. */
    goodMorning: "Good morning",
    goodAfternoon: "Good afternoon",
    goodEvening: "Good evening",
    navHome: "Home",
    navDiscovery: "Discover",
    navConnections: "Connections",
    navMessages: "Messages",
    navAccount: "Account",

    /*
     * What a badge means, said out loud.
     *
     * A number in a coloured circle is invisible to a screen reader and
     * ambiguous to everybody else -- "Connections, 2" could be two connections
     * in total. These are the labels the navigation actually announces, so the
     * count always arrives with the noun it is counting.
     *
     * Separate one/many keys because `t` substitutes placeholders and does not
     * pluralise, and because "1 new connections" is the kind of small wrongness
     * that makes a product feel unattended. Same pattern as `home.introductions`.
     *
     * `activityBoth` is the web's, where conversations live inside Connections
     * and one badge has to speak for two kinds of thing.
     */
    activityNewConnectionsOne: "1 new connection",
    activityNewConnectionsMany: "{count} new connections",
    activityUnreadOne: "1 conversation with unread messages",
    activityUnreadMany: "{count} conversations with unread messages",
    activityBoth: "{connections}, and {messages}",
  },

  auth: {
    login: {
      title: "Welcome back.",
      lede: "Your next chapter is waiting.",
      emailCta: "Continue with email",
      switchPrompt: "New to Eraya?",
      switchCta: "Create an account",
    },
    /*
     * The app's single sign-in screen, which is also its sign-up screen.
     *
     * The mobile app has no separate sign-up: a provider or an email address
     * either matches an account or creates one, so `login` and `signup` above --
     * which the website uses for its two pages -- do not fit it. Hence one more
     * block rather than reusing a heading written for a page that knows which of
     * the two the person is doing.
     */
    signIn: {
      title: "Your next chapter.",
      /*
       * The first words a newly installed Android app shows anybody, and so
       * the app's entire equivalent of the homepage hero. `app/index.tsx` is
       * deliberately not a marketing screen and stays that way; this is the
       * screen a new install actually reads.
       *
       * It already named the three statuses, which is why this is a
       * strengthening rather than a rewrite: what it lacked was India and the
       * word community, so the app and the website were describing the same
       * product in different terms. Shortened to "begin again" rather than the
       * website's "begin your next chapter" because the title directly above
       * is already "Your next chapter." -- the desktop sentence pasted whole
       * would say it twice and cost a line on a 360 px phone.
       */
      lede:
        "Eraya is a community for divorced, separated and widowed people in India — a place to meet, connect and begin again at your own pace.",
      /*
       * Shown only when `/auth/v1/settings` could not be read, so the
       * provider buttons on screen are a fallback rather than the answer.
       * Saying so matters most on iOS, where the fallback is deliberately
       * empty -- without this line the screen would simply look as though
       * email were the only way in, which is a different claim.
       */
      providersOffline:
        "We could not load the other ways to sign in. You can continue with your email below, or try again.",
      providersRetry: "Try again",
      emailDivider: "or with your email",
      emailHint:
        "We will send you a six-digit code. There is no password to remember.",
      /* Said before the first tap, not in a policy nobody opens. */
      reassurance:
        "Eraya is free to join. Nothing is shared with anyone until you choose it, and you can delete your account and everything in it at any time.",
    },
    /*
     * The two screens that exist only to wait: the app's entry point, and
     * where a tapped sign-in link lands. Nobody should read either for more
     * than a moment -- but a stalled connection makes the first one the
     * longest-lived screen in the product, and it must not be in a language
     * the member cannot read.
     */
    entry: {
      unreachableTitle: "We could not reach Eraya",
      signInAgain: "Sign in again",
      signingIn: "Signing you in…",
    },
    signup: {
      title: "Welcome to Eraya.",
      /*
       * The website's `/signup`, which is where the hero's primary CTA lands.
       * Somebody who arrived straight on this URL -- from Instagram, a shared
       * link, a search result -- has never seen the homepage, and "a trusted
       * space for people beginning a new chapter" told them nothing about who
       * the account is for. `login` above is left emotional on purpose: that
       * page is for members who already know.
       */
      lede: "For divorced, separated and widowed people in India, beginning the next chapter at their own pace.",
      emailCta: "Continue with email",
      switchPrompt: "Already have an account?",
      switchCta: "Log in",
    },
    email: {
      title: "Continue with email",
      lede: "Enter the email address associated with your Eraya account.",
      label: "Email address",
      placeholder: "you@example.com",
      cta: "Continue",
      pending: "Sending code…",
      emptyError: "Enter your email address to continue.",
      formatError: "That doesn't look like an email address yet.",
      /*
       * The second half of this screen: the code, not a link.
       *
       * A link has to leave this tab, come back through a redirect, and survive
       * being opened on whichever device the mail was read on. When it fails it
       * fails as a blank page. Six digits are typed where the person already is.
       */
      sentTitle: "Check your email.",
      sentBody: "We've sent a six-digit code to",
      sentHint: "It works once, and expires in an hour.",
      codeLabel: "Six-digit code",
      codeCta: "Sign in",
      codePending: "Signing you in…",
      codeEmptyError: "Enter the code from your email.",
      codeFormatError: "That should be the six digits from the email.",
      resend: "Send another code",
      resent: "Sent. Use the newest email.",
      sentRetry: "Use a different email address",
      linkNote: "The same email has a button you can tap instead. On some phones the browser will not hand the link back to the app, which is why the code is here — it always works.",
      codePlaceholder: "000000",

      /*
       * A guess at a mistyped address, and never a correction.
       *
       * 6 of the 10 addresses that were never confirmed HARD-BOUNCED: the
       * mailbox does not exist. Nothing in the product noticed, because the only
       * check was for an `@` and a dot, and `someone@gmial.com` passes that.
       * `@eraya/email-hints` notices the spelling; these words put it to the
       * member and then wait for an answer.
       *
       * ❗ Both buttons are real ones. Somebody does own `rahul@gmil.com`,
       * and a product that silently redirected their sign-in code to Gmail
       * would have locked them out of their own account and told them nothing.
       */
      typoTitle: "Did you mean {suggestion}?",
      typoBody: "Nothing has been sent yet. We are only going by the spelling, so if what you typed is right, say so and we will use it.",
      typoAccept: "Yes, use {suggestion}",
      typoKeep: "No, use what I typed",
      sentSpamHint: "If it has not arrived in a minute, look in Spam or Promotions.",
      sentWrongAddress: "Typed the wrong address? Use a different one below. Nothing is lost.",
    },
    /*
     * Worded for a check that does not happen yet. No SMS provider is
     * connected, nothing is sent, and any six digits are accepted -- so the
     * copy claims only what actually happens. When an SMS provider is
     * connected this wording goes back to talking about verification.
     */
    phone: {
      title: "Add your phone number.",
      lede: "We keep it for account recovery, and for verification if you choose it. It is never shown on your profile.",
      countryLabel: "Country code",
      label: "Phone number",
      cta: "Continue",
      emptyError: "Enter your phone number to continue.",
      formatError: "That does not look like a phone number. Check the digits.",
      reassurance:
        "Only you can see it. Another member never sees your number, and neither does anyone you connect with.",
      numberPlaceholder: "98765 43210",
      notLiveNote: "Checking numbers by SMS is not switched on yet, so nothing will be sent. Your number is stored, and no other member ever sees it.",
      /*
       * The step is optional, and the screen says so before the button rather
       * than after it. A "Skip" a person only finds once they have decided they
       * cannot face the form is a skip that arrives too late to be a choice.
       *
       * The sentence names the upside and the cost of declining in the same
       * breath, and the cost is nothing: no capability is withheld, so there is
       * no warning to give and none is given.
       */
      optional: "This is optional. Verifying adds a trust mark to your profile, and you can do it later from your account.",
      skip: "Skip for now",
      skipping: "One moment…",
    },
    otp: {
      title: "Confirm your number.",
      /*
       * The number is masked. They typed it one screen ago, so the last two
       * digits are enough to confirm it went to the right place, and the
       * screen is reachable on a shared or borrowed phone.
       */
      lede: "Enter the six-digit code sent to {phone}.",
      /*
       * The app only. Its SMS path is genuinely not switched on -- it waits on
       * a DLT-approved template -- so this sentence is true there and was a
       * lie on the web, which has been sending real codes since MSG91 went
       * live. The web used to render it and now renders `lede`.
       */
      ledePrefix:
        "Checking codes by SMS is not switched on yet, so any six digits will do for now. Your number is",
      label: "6-digit code",
      cta: "Continue",
      incompleteError: "Enter all six digits to continue.",
      invalidError: "That needs to be six digits. Check and try again.",
      changeCta: "Change phone number",
      /* Not "Phone verified" -- the step is complete rather than verified. */
      success: "Phone number saved.",
      resendIn: "Resend code in {seconds}s",
      resend: "Resend code",
      resendSent: "A new code is on its way.",
    },
    providers: {
      google: "Continue with Google",
      apple: "Continue with Apple",
      facebook: "Continue with Facebook",
      connecting: "Connecting…",
      googleHint: "Most members use Google. One tap, and no code to wait for.",
    },
    legal: {
      prefix: "By continuing you agree to our",
      terms: "Terms of Service",
      and: "and",
      privacy: "Privacy Policy",
    },
    /*
     * What to say when someone arrives back at sign-in after something failed.
     * Returning a person to a blank login page with no explanation is how a
     * working product looks broken.
     */
    problems: {
      accessDenied:
        "Sign-in was cancelled, so nothing happened. You can try again, or continue with email.",
      serverError:
        "That sign-in provider had a problem on its end. Please try again, or continue with email.",
      temporarilyUnavailable:
        "That sign-in provider is briefly unavailable. Please try again in a moment, or continue with email.",
      invalidLink:
        "That sign-in link is not valid any more. Links work once and expire after an hour — request a new one below.",
      missingCode:
        "The sign-in did not complete. Please try again, or continue with email.",
      providerNotEnabled:
        "That sign-in option is not available yet. Please continue with email.",
      fallback:
        "That sign-in did not complete. Please try again, or continue with email.",
    },
    errors: {
      network:
        "We couldn't reach Eraya just now. Check your connection and try again.",
      generic: "Something went wrong on our side. Please try again.",
      /*
       * Deliberately vague about the wait: the limit is enforced per hour, and
       * promising "a moment" would send someone back to press the button again.
       */
      rateLimited:
        "We've sent a few links to this address already. Please check your inbox, including spam — a new link can only be sent a little later.",
      providerUnavailable:
        "That sign-in option isn't available yet. Please continue with email — it takes a moment.",
    },
    webVsApp: {
      title: "Join Eraya from anywhere.",
      body: "Create your account on the web today. The full Eraya experience will be available through our mobile app.",
    },
  },

  onboarding: {
    name: {
      title: "Let's start with your name.",
      lede: "This is how other members will know you. Nothing here is final — you can change any of it later.",
      label: "First name",
      hint: "This is the name shown on your profile.",
      placeholder: "Your first name",
      error: "Enter your first name to continue.",
      tooShort: "That looks a little short. Enter at least two characters.",
    },
    birthday: {
      label: "Date of birth",
      hint: "Used to confirm you're over 18. Only your age is ever shown.",
      error: "Enter your date of birth to continue.",
      /* Names the actual problem. "Try again in a moment" cannot fix a birth date. */
      tooYoung: "You must be at least 18 years old to use Eraya.",
      title: "When were you born?",
      chooseCta: "Choose your date of birth",
    },
    gender: {
      label: "Gender",
      error: "Choose an option to continue.",
      woman: "Woman",
      man: "Man",
      nonBinary: "Non-binary",
      preferNotToSay: "Prefer not to say",
      title: "How do you describe yourself?",
    },
    seeking: {
      title: "Who would you like to meet?",
      lede: "Choose as many as apply. You can change this later, and it works both ways — you only appear to people you would also like to meet.",
      error: "Choose at least one.",
      women: "Women",
      men: "Men",
      nonBinaryPeople: "Non-binary people",
      everyoneNote: "You will be introduced to anyone who would also like to meet you.",
    },
    city: {
      title: "Where are you based?",
      lede: "Eraya is welcoming members across India as we build our community, city by city.",
      searchLabel: "Search for your city",
      searchPlaceholder: "Start typing your city",
      searching: "Searching…",
      noMatches: "No matching city. Check the spelling, or use what you typed.",
      /*
       * The way out of a miss, and it has to exist. India has a great many more
       * places people live than a list of cities has rows -- without this,
       * somebody from a smaller town is told to answer a question about where
       * they live with somewhere they do not.
       */
      useTyped: "Use “{typed}”",
      typedSubtitle: "The town you entered",
      hint: "Every city in India is open. Type a few letters to find yours.",
      error: "Search for your city, or use the town you typed, to continue.",
    },
    relationship: {
      title: "Where are you in your journey?",
      lede: "However you arrived here, someone else did too. This is only so we introduce you to people who understand.",
      error: "Choose the option that fits you best.",
      divorced: "Divorced",
      divorcedBody: "My marriage has legally ended.",
      separated: "Separated",
      separatedBody: "I am living apart from my spouse.",
      widowed: "Widowed",
      widowedBody: "I lost my spouse.",
      /*
       * The fourth option, and the one that needed a rule rather than a label.
       *
       * Somebody who has never been married is not "single" -- that word is
       * still absent from this product and from the enum. This is an adult who
       * confirms, on this same screen and in so many words, that they are here
       * to meet somebody whose marriage ended. The database will not store the
       * status without that confirmation, and will never introduce two of them
       * to each other.
       */
      neverMarried: "Never married",
      neverMarriedBody: "I have never been married, and I am here to meet someone who is divorced, separated or widowed.",
      acknowledgeTitle: "One thing to be clear about",
      acknowledgeLede: "Eraya is for people whose marriage ended. Choosing this means you are here to meet them, and that you understand most people here are starting again rather than starting out.",
      acknowledgeConfirm: "I understand, and that is who I am hoping to meet.",
      acknowledgeDetail: "You will not be introduced to other members who have never been married. Members who have been married see you only if they have said they are open to it.",
      acknowledgeAppNotice: "If you already have the Eraya app on your phone, update it to the latest version. An older version cannot show this answer on your own profile.",
      acknowledgeError: "Please confirm this to continue.",
      trustNote: "Eraya does not check this. It is taken on trust, the same way you are trusting everyone else here.",
    },
    religion: {
      title: "What's your religion?",
      lede: "Share only what you're comfortable with. You can choose not to say.",
      error: "Choose an option to continue.",
      hindu: "Hindu",
      muslim: "Muslim",
      christian: "Christian",
      sikh: "Sikh",
      buddhist: "Buddhist",
      jain: "Jain",
      other: "Other",
      /*
       * An answer, and the screen treats it as one -- it is chosen, it is
       * stored, and it lets somebody continue. What it never becomes is a line
       * on a profile: "Religion: Prefer not to say" advertises that the
       * question was asked and points at the one person who declined, which is
       * worse than silence. The database collapses it to nothing before it
       * reaches another member; see disclosed_religion().
       */
      preferNotToSay: "Prefer not to say",
      /*
       * Said on the screen, because it is the thing somebody hesitating is
       * actually worried about. Eraya asks, stores what it is told, and infers
       * nothing -- not from a name, a city or a language.
       */
      privacyNote: "You can change this at any time, or stop sharing it. Eraya never guesses your religion from your name, your city or the languages you speak.",
    },
    languages: {
      title: "What languages do you speak?",
      lede: "Choose as many as you like. Conversations are easier in a language you're comfortable in.",
      error: "Choose at least one language, or select “Prefer not to say”.",
      preferNotToSay: "Prefer not to say",
      selected: "{count} selected",
      ratherNotSay: "I would rather not say",
    },
    /*
     * A photograph, if they want one. The last question and the only optional
     * one: a member with no photograph has a complete profile, which is why the
     * button says "Not just now" rather than offering a skip link.
     */
    photo: {
      title: "Add a photo, if you like.",
      lede: "It is genuinely optional. A profile without one is complete, and you can add or change photos whenever you want.",
      addCta: "Choose a photo",
      addMoreCta: "Add another",
      skipCta: "Not just now",
      /* Said plainly, because a limit discovered by being refused is a bad limit. */
      limitNote: "Up to three for now. You can add more from your account later.",

      /*
       * What happens after a photograph is chosen, said before it is chosen.
       *
       * 11 of the 54 member photographs in production are `pending` and 9
       * members have nothing else -- they added a picture, nobody can see it,
       * and this screen said nothing about a review existing. Somebody has to
       * be able to tell "waiting" apart from "broken".
       *
       * ❗ NO TIMESCALE, in any language. This line first said the review
       * "usually takes a day or two", which nothing can honour: moderation is
       * one person reviewing by hand, there is no staffing commitment, and
       * `moderation_reminder_enabled` is false. The 11 pending photographs in
       * the paragraph above are themselves the evidence -- a queue that is not
       * clearing in a day or two is the state that made this copy necessary in
       * the first place. A member who is told "a day or two" and waits a week
       * has been given a reason to think the product is broken, which is the
       * exact confusion this string exists to prevent.
       *
       * ❗ And no promise to tell them when it is done, either. Nothing
       * notifies a member about a photograph decision; the status is shown on
       * the photographs screen, where they can go and look. The same rule the
       * iOS line below keeps, for the same reason: a commitment Eraya has not
       * made does not go in the copy, and a softer synonym is still the
       * commitment.
       *
       * Both remaining claims are true with no timescale attached: a person
       * looks, and the member's own view of their photograph never changes.
       */
      reviewNote: "A person looks at every photograph before anybody else sees it. Yours is visible to you the whole time.",
      visibilityNote: "Later, from your account, you can choose whether everyone you are introduced to sees your photographs, or only people you have connected with.",
      adding: "Adding…",
      removeFailed: "That photo could not be removed. Please try again in a moment.",
      privacyNote: "Photos are only shown inside Eraya, to members you are introduced to. Location information is removed from every picture before it leaves your phone.",
    },
    /*
     * The two optional questions, finally asked.
     *
     * 8 of 102 onboarded members have written anything about themselves and 7
     * have said what they are hoping for, while every question onboarding
     * insists on sits at 100%. Those fields were not refused -- they were never
     * offered. The only way to reach them was an edit screen on one of the two
     * clients, and the website had no way to write them at all.
     *
     * ❗ Skippable in one tap, and the step is never required. A profile
     * with neither of these is complete, exactly as a profile with no
     * photograph is complete, and `nextRoute` must never be taught otherwise.
     */
    story: {
      title: "In your own words.",
      lede: "Two optional questions. Skip either or both — they are yours to add whenever you like.",
      aboutLabel: "A few lines about you",
      aboutHint: "What you do, what your days look like, what you are like to be around.",
      aboutPlaceholder: "I teach, I walk most evenings, and I am slowly learning to cook.",
      lookingForLabel: "What you are hoping for",
      lookingForHint: "Nobody is matched on this. It is read by people, not by an algorithm.",
      lookingForPlaceholder: "Someone unhurried, who likes talking in the evening.",
      ideasTitle: "If it helps, any one of these is plenty:",
      idea1: "What a good Sunday looks like for you.",
      idea2: "Something you have started doing again.",
      idea3: "What you would want somebody to know before meeting you.",
      skipCta: "Skip for now",
      saveFailed: "That did not save. Nothing has changed, and you can carry on.",
    },
    complete: {
      /*
       * The end of signup, treated as a beginning. Not "Welcome to Eraya" --
       * that is a greeting from a company to a customer. This is about the
       * person: what they have just done is start again.
       */
      eyebrow: "Your Eraya begins",
      title: "You're ready for your next chapter.",
      titleNamed: "You're ready, {name}.",
      lede: "Take it at whatever pace suits you. Nothing here expects anything of you today, and nobody can reach you until you both choose it.",
      cta: "See who's here",
      secondaryCta: "Not just yet",
      /*
       * The other ending, for somebody who set out to join the beta testing
       * programme and was sent away to make an account first. They are not
       * being welcomed into Eraya here -- they are being handed back the thing
       * they were two taps from doing when the sign-up got in the way.
       */
      betaReturning:
        "Your account is ready. Taking you back to the beta testing programme so you can finish registering.",
      betaReturningCta: "Continue to beta registration",
    },
    stepOf: "Step {current} of {total}",
  },

  home: {
    eyebrow: "My Eraya",
    lede: "Your next chapter, at your own pace.",
    introductionsTitle: "A few people worth meeting",
    introductionsLede:
      "Chosen rather than listed. They will be here tomorrow too — there is nothing to catch.",
    introductionsEmpty:
      "No introductions yet. Eraya is still small, and we would rather show you nobody than show you anybody.",
    introductionsCta: "See who",
    connectionsTitle: "Your connections",
    connectionsEmpty: "Nobody yet. A connection opens when interest is mutual.",
    profileTitle: "Your profile",
    profileComplete: "Your profile is complete.",
    profileCta: "Review your profile",
    today: "Today",
    introductionsNone: "No new introductions today",
    introductionsOne: "One person to meet",
    introductionsMany: "{count} people to meet",
    introductionsNoneBody: "More arrive as the community grows around you.",
    introductionsSomeBody: "A few at a time, chosen without a ranking.",
    introductionsLoading: "Introductions, loading",
    waitingTitle: "Waiting for a first word",
    waitingLedeOne: "You chose each other. Neither of you has said anything yet.",
    waitingLedeMany: "You chose each other. Nothing has been said yet.",
    sayHello: "Say hello when you are ready.",
    startConversation: "Start a conversation with {name}",
    conversationWith: "Conversation with {name}",
    recentTitle: "Recent",
    allMessages: "All messages",
    fromYou: "You:",
    unread: "Unread",
    interestOne: "Someone is interested in getting to know you",
    interestMany: "{count} people are interested in getting to know you",
    interestPrivateOne:
      "We keep interests private so you can discover people without pressure or influence. We won't reveal who it is — even with Premium. If you both choose each other, we'll let you know.",
    interestPrivateMany:
      "We keep interests private so you can discover people without pressure or influence. We won't reveal who they are — even with Premium. If you both choose each other, we'll let you know.",
    promptTitle: "Say a little more about yourself",
    promptBody: "A few lines in your own words is the difference between a profile and a person. It takes a minute, and you can change it whenever you like.",
    promptCta: "Add it now",
    promptLater: "Later",
    completionTitle: "Your profile, whenever you are ready",
    completionBody: "None of it is required, and nothing is kept from you until you do it.",
  },

  discovery: {
    title: "A few people worth meeting",
    lede: "Eraya introduces a considered few rather than an endless list. These are yours for today.",
    emptyTitle: "Nobody to introduce today.",
    emptyBody:
      "Eraya is still small, and we would rather show you nobody than show you anybody. New members arrive steadily — there is nothing you need to do.",
    seenAllTitle: "That is everyone for today.",
    seenAllBody:
      "More arrive as Eraya grows. Coming back later will not produce a new set — that is deliberate.",
    interested: "I'd like to know more",
    pass: "Not for me",
    connected: "You are connected",
    connectedBody: "You both expressed interest. You can write to each other now.",
    interestSent: "Interest noted",
    interestSentBody:
      "They will only hear about it if they feel the same. Nothing is sent, and nothing is public.",
    undoPass: "Undo last pass",
    readMore: "Read more",
    filters: "Filters",
    filterReligion: "Religion",

    /*
     * How far to look, and saying where somebody is.
     *
     * Measured against production on 2026-12-05: 77% of members have nobody
     * eligible in their own city and 59% have nobody in their own state, so
     * nationwide is the only honest default and the work of this copy is to say
     * WHERE a person is rather than to hide it. Nothing here ever announces a
     * widening Eraya performed on its own, because it never performs one.
     *
     * `{place}` is a city or a state name, already localised by the city
     * dataset; `{count}` is a number of people, never a distance.
     */
    reachLabel: "Where to look",
    reachCity: "My city",
    reachState: "My state",
    reachCountry: "All India",
    reachHelp: "Whatever you choose, Eraya introduces the people nearest you first.",
    reachPinnedByFilter: "You have picked cities yourself, so that is what is being used.",
    groupInCity: "In {city}",
    groupInState: "Elsewhere in {state}",
    groupElsewhere: "Elsewhere in India",
    widerThanCityNotice:
      "Nobody new in {city} today, so these introductions are from further away.",
    beyondOne: "1 more person beyond this",
    beyondMany: "{count} more people beyond this",
    widenToState: "Also look across {state}",
    widenToCountry: "Also look across India",
    emptyNarrowTitle: "Nobody new in {place}.",
    emptyNarrowBodyOne:
      "There is 1 more person further away. Looking wider is free, and you can set it back whenever you like.",
    emptyNarrowBodyMany:
      "There are {count} more people further away. Looking wider is free, and you can set it back whenever you like.",
    emptyNarrowBodyNone:
      "Nobody further away either, for now. New members arrive steadily — there is nothing you need to do.",
    reachSaved: "Saved",
  },

  connections: {
    title: "Your connections",
    lede: "People you and they both chose. Conversations live here.",
    emptyTitle: "No connections yet.",
    emptyBody:
      "A connection opens only when interest is mutual — so nobody can write to you out of the blue.",
    openConversation: "Open",
    noMessages: "No messages yet",
    unreadMark: "Unread messages",
    ended: "This connection has ended",
    seeWhoIsHere: "See who is here",
  },

  messages: {
    title: "Messages",
    placeholder: "Write a message",
    send: "Send",
    emptyTitle: "No messages yet.",
    emptyBody: "Say hello when you are ready. There is no hurry.",
    endedTitle: "This connection has ended.",
    endedBody: "You can still read what was said. Nothing further can be sent.",
    endCta: "End connection",
    blockCta: "Block",
    reportCta: "Report",
    noConversationsTitle: "No conversations yet",
    noConversationsBody:
      "Conversations begin after you and someone else have both expressed interest. Nobody can message you before that.",
  },

  /*
   * Reporting somebody, which always blocks them.
   *
   * One group rather than more keys under `messages`, because this flow is
   * reached from a conversation on the website and from both a conversation and
   * a profile in the app -- and a member who reports from two places must be
   * asked the same question in the same words.
   *
   * The wording promises a reading, and nothing beyond one. A moderation queue
   * has existed since 20260911100100_moderation.sql and `/child-safety` tells
   * the public that reports "are reviewed by hand, by the operator" -- so the
   * older copy here, which said there was no moderation team and that nobody
   * might write back, had become the one place in the product that contradicted
   * Eraya's own published policy. What is still deliberately absent is any
   * reply, any response time and any outcome: there is one operator, no rota
   * and no SLA, and `docs/11` is explicit that copy must not imply review
   * faster or more certain than that. The block remains the part that is
   * promised outright, because it is real, immediate, and enforced by the
   * database rather than by this screen.
   *
   * `reasons` is keyed by the `report_reason` enum in Postgres. The keys are
   * identifiers and are never translated; only the sentences beside them are.
   */
  report: {
    title: "Report and block {name}?",
    body:
      "{name} is blocked the moment you send this — no messages, and neither of you is shown to the other again.",
    note:
      "Reports are read by hand. We are small, so we cannot promise a reply or say how long it will take. The block does not wait for us — it takes effect immediately.",

    /*
     * Shown only when a child-safety reason is chosen, and the only guidance in
     * this flow that changes what somebody does next.
     *
     * Three things, in the order they matter. The police first, because Eraya
     * cannot reach a child in danger and a report here must never become a
     * reason to delay the call that can. Then: do not attach the material --
     * there is deliberately no upload in this flow, and possessing or
     * transmitting it is an offence even when the intention is to report it.
     * Then what Eraya does do, which is read it before anything else.
     *
     * The numbers are the ones already published on /child-safety rather than
     * new ones chosen here, so the page and the app cannot drift.
     */
    csaeNotice:
      "If a child is in immediate danger, contact the police first — in India, dial 112, or 1098 for Childline. Do not attach, forward or share suspected material; describe it instead. Child safety reports are read first.",

    reasonLabel: "Why are you reporting {name}?",
    reasons: {
      csae: "Child sexual abuse or exploitation",
      harassment: "Harassment or abusive behaviour",
      inappropriate_content: "Inappropriate or sexual content",
      fake_profile: "Fake or misleading profile",
      scam: "Scam or asking for money",
      spam: "Spam or unwanted promotion",
      safety_threat: "Threats or safety concern",
      underage: "Under 18",
      other: "Something else",
    },

    detailsLabel: "Tell us more",
    detailsOptional: "Optional. A sentence is enough.",
    detailsRequired:
      "Required, because “Something else” does not say what happened.",
    detailsPlaceholder: "In your own words.",
    detailsMissing: "Please tell us what happened.",
    reasonMissing: "Please choose a reason.",

    cancel: "Cancel",
    submit: "Report & block {name}",
    submitting: "Reporting…",
    failed:
      "We could not do that just now. Please try again in a moment, or write to us.",

    doneTitle: "Report received. {name} is blocked.",
    doneBody:
      "Your report has been recorded, and {name} has been blocked — you will not be shown to each other again, and neither of you can send the other anything.",
    doneCta: "Done",
  },

  account: {
    /*
     * The one email Eraya sends that is not a sign-in link.
     *
     * Default off, and the wording has to carry that: a member reading this
     * panel has not been emailed and is being offered something, not told
     * about something already happening. `note` is the half that matters --
     * somebody deciding whether to let a dating product into their inbox is
     * really asking what a person looking over their shoulder would see.
     */
    notifications: {
      /*
       * The prompt, asked once. Two buttons and neither preselected -- a
       * default would be a suggestion the member has to notice in order to
       * disagree with, and the suggestion would be "yes, email me".
       */
      promptTitle: "Shall we email you when something happens?",
      promptBody: "One email a day at most, when somebody is interested in you, you have a new connection, or a message is waiting.",
      promptAccept: "Yes, email me",
      promptDecline: "No thanks",
      promptDismiss: "Close",
      promptThanks: "We'll let you know. You can change this in Settings whenever you like.",
      promptDeclined: "We won't email you about activity. You can change this in Settings whenever you like.",
      title: "Email about activity",
      lede: "One email a day at most, when somebody is interested in you or a message is waiting.",
      note: "We never say who, in an email. No names, no photographs, and never anything anybody wrote to you.",
      toggleLabel: "Send me these emails",
      rowHint: "Whether Eraya may email you when something happens.",
      on: "On",
      off: "Off",
      saved: "Saved.",
      failed: "That did not save. Nothing has changed.",
    },
    title: "Your account",
    lede: "Everything Eraya knows about you, and everything you control.",
    profileTitle: "Profile",
    profileLede: "What other members see.",
    storyTitle: "In your own words",
    storyLede: "Optional, and the part people actually read.",
    storySaved: "Saved.",
    storyFailed: "That did not save. Nothing has changed.",
    contactTitle: "Sign-in and contact",
    membershipTitle: "Membership",
    settingsTitle: "Settings",
    settingsLede: "Account details and preferences.",
    signOutBody: "Log out of Eraya on this device.",

    navGroupProfile: "Your profile",
    navEditProfile: "Edit profile",
    navPhotos: "Photos",
    navVerification: "Verification",
    navGroupPrivacy: "Privacy and safety",
    navBlocked: "Blocked people",
    navHelp: "Safety and help",
    navGroupAccount: "Account",
    navNotifications: "Email about activity",

    /*
     * The app's language, which is not the same thing as the languages a member
     * speaks. That second one is profile data used to introduce people to each
     * other; this is only what Eraya's own words are written in, and changing it
     * changes nothing another member sees.
     */
    language: {
      title: "Language",
      lede: "The language Eraya speaks to you in.",
      /*
       * Says the quiet part, because the two are easy to confuse and the
       * consequence of confusing them is somebody thinking they have edited
       * their profile when they have not.
       */
      note: "This changes Eraya's own words only. The languages on your profile, and who you are introduced to, do not change.",
      saved: "Language updated.",
      failed: "That did not save. Your language has not changed.",
    },

    privacyTitle: "Privacy",
    privacyLede:
      "What other members can see, and what they never can. These are enforced by the database, not by settings you have to find.",
    privacyPoint1:
      "You are introduced to a few people at a time, and appear in theirs. There is no directory and no way to search for you.",
    privacyPoint2:
      "Your first name, age, city, chapter and languages are what another member sees.",
    privacyPoint3: "Your exact date of birth is never shown — only your age.",
    privacyPoint4:
      "Your email address and phone number are never shown to another member.",
    privacyPoint5: "If someone passes on your profile, you are never told.",
    privacyPoint6:
      "Nobody can message you unless you have both expressed interest.",

    dangerTitle: "Leaving Eraya",
    dangerBody:
      "You can delete your account at any time. It is yours, and you should not have to ask us for it back.",
    dangerCta: "Delete my account",

    /*
     * The confirmation step lists what actually disappears rather than saying
     * "all your data", which is a phrase people skim past -- particularly the
     * part they may not have considered, that conversations vanish for the
     * other person too.
     */
    confirmTitle: "Delete your account?",
    confirmBody:
      "This cannot be undone. There is no grace period and no way for us to restore it afterwards.",
    confirmItem1: "Your profile, and everything you told us about yourself",
    confirmItem2: "Every connection you have made",
    confirmItem3:
      "Every conversation, for you and for the people you were speaking to",
    confirmItem4: "Your sign-in — you would start again from scratch",
    confirmCta: "Yes, delete my account",
    confirmCancel: "Keep my account",
    confirmPending: "Deleting…",

    deletedTitle: "Your account has been deleted.",
    deletedBody:
      "Everything of yours has been removed from Eraya. If you ever want to begin again, you would be welcome.",

    labelName: "First name",
    labelDateOfBirth: "Date of birth",
    labelAge: "Age",
    labelGender: "Gender",
    labelCity: "City",
    labelRelationship: "Chapter",
    labelLanguages: "Languages",
    labelReligion: "Religion",
    labelEmail: "Email",
    labelPhone: "Phone",
    labelSignInMethod: "Sign-in method",
    labelMemberSince: "Member since",

    navVerificationDescription: "What Eraya has checked, and what it has not",

    /*
     * A member's own verification, on their own screen.
     *
     * The unverified half is deliberately an invitation and not a warning.
     * Declining costs nothing -- discovery, interest, connections and messages
     * are all untouched by it -- so wording that implies a lapse would be
     * pressure applied on behalf of a benefit the member has already weighed.
     */
    verification: {
      title: "Verification",
      lede: "Eraya only shows a mark for something it has genuinely checked. Where it has not, it says so.",

      emailLabel: "Email address",
      emailDone: "Confirmed. This is how you sign in.",
      emailAbsent: "Confirm your address with the code we sent.",

      phoneLabel: "Phone verification",
      phoneDone: "Your phone number stays private.",
      phoneAbsent: "Add another trust mark to your profile. Your phone number stays private.",
      phoneCta: "Verify phone",

      identityLabel: "Identity",
      identityDetail: "Eraya does not verify identity documents. Nobody here has been checked against one.",

      relationshipLabel: "Relationship status",
      relationshipDetail: "Taken on trust, from you and from everyone else. There is no way for us to confirm it.",
    },
  },

  /*
   * The page an unsubscribe link lands on. Reachable with no session, which
   * is the whole point -- the person who most wants out of an email is the
   * one least likely to be signed in on the device reading it.
   */
  unsubscribe: {
    title: "Stop these emails",
    lede: "You will stop receiving the daily email about activity on your profile. Nothing else changes, and your account is untouched.",
    action: "Stop these emails",
    doneTitle: "Done",
    doneBody: "You will not receive these emails again. You can turn them back on from Settings whenever you like.",
    back: "Go to Eraya",
  },

  errors: {
    title: "This did not load.",
    body: "Something on our side went wrong. Nothing you did caused it and nothing has been lost.",
    retry: "Try again",
    persists: "If it keeps happening, write to us at support@eraya.app.",
  },
  /*
   * The public site.
   *
   * It was the last thing in the product still written in one language, which
   * made the language control on its header a button that changed nothing. A
   * person deciding whether Eraya is for them reads this before they have an
   * account to hold a preference -- so this is the first thing they should be
   * able to read in their own language, not the last.
   */
  marketing: {
    nav: {
      howItWorks: "How it works",
      safety: "Safety & Trust",
      pricing: "Pricing",
      about: "About Eraya",
      login: "Log in",
      begin: "Begin your journey",
      /*
       * The header's Android download label.
       *
       * `androidApp.cta` verbatim where the header row can hold it. Bengali,
       * Tamil and Telugu set too wide for that row and carry the short form,
       * with the Android mark beside it supplying the platform. Keep any new
       * value inside roughly 115px of text, or the row overflows.
       */
      download: "Download for Android",
      signedInAs: "Signed in as {name}",
      openMenu: "Open menu",
      closeMenu: "Close menu",
    },

    hero: {
      eyebrow: "For those beginning again",
      /* Two lines, because the second is set in terracotta on its own. */
      headlineOne: "Every ending can be",
      headlineTwo: "a new beginning.",
      /*
       * The one sentence that says what Eraya is and who it is for, and the
       * reason it is here rather than three sections down.
       *
       * This used to read "Meet people who understand what starting again
       * means." -- true, warmly put, and compatible with a friendship app, a
       * support group, a grief service or a general dating app. The headline
       * above it is deliberately emotional and names no audience, so with a
       * lede that also named none, nothing above the fold answered "what is
       * this". `docs/04-landing-page.md` had said for months that the hero's
       * supporting copy names the audience explicitly; the copy had drifted
       * from the doc.
       *
       * So: divorced, separated, widowed -- the words themselves, per
       * `docs/05-content.md`, not "people in transition". India, because the
       * product is India-only. Meet and connect, because that is the activity.
       * Next chapter, because that is the frame. At your own pace, because the
       * audience's first fear is being rushed.
       *
       * The emotion stays in the headline and the eyebrow. Translators: every
       * locale must keep all four concepts -- the three statuses, India, the
       * meeting, and the next chapter. "People starting again" is supporting
       * copy, never the substitute.
       */
      lede: "Eraya is a community for divorced, separated and widowed people in India — meet, connect and begin your next chapter at your own pace.",
      primaryCta: "Create your account",
      secondaryCta: "How Eraya works",
      /*
       * This said "Verified members." until the positioning pass, which
       * `docs/13-seo.md` had flagged as an owner decision rather than a thing
       * to edit silently: two words implying a trust mark Eraya does not hold.
       * What is actually checked is a mailbox -- email confirmation is required
       * on both clients, by code or by the OAuth provider -- while phone
       * verification is optional and its own badge is withheld unless MSG91
       * actually confirmed it. So the claim is narrowed to the half that is
       * true, in the bounded form `docs/05-content.md` already approves.
       */
      note: "Open across India. Every member confirms a working email address. A considered few, never an endless list.",
    },

    trust: {
      eyebrow: "Safety & Trust",
      title: "Trust comes before connection.",
      lede: "Meeting someone new asks a lot of you. Eraya's job is to make that feel safe long before it feels exciting — so the groundwork comes first.",
      reachTitle: "Nobody can reach you uninvited",
      reachBody: "A conversation opens only when you have both chosen it. There is no inbox for strangers, and no way to message someone who has not chosen you back.",
      browsableTitle: "You are not browsable",
      browsableBody: "Eraya introduces a considered few rather than listing everyone. There is no directory to search, and no way to look someone up.",
      sharedTitle: "Only what you agreed to share",
      sharedBody: "Your email address and phone number are never shown to another member, and your date of birth is never shown at all — only your age.",
      chapterTitle: "Built for one chapter of life",
      chapterBody: "Eraya is for people who are divorced, separated or widowed. Nobody creates a profile on someone else's behalf.",
      interestTitle: "Interest is private",
      interestBody: "If you pass on someone, they are never told. Nobody learns they were passed over, and nobody can be pestered.",
    },
    why: {
      eyebrow: "About Eraya",
      /*
       * The `#about` section, and the one place on the page that says what
       * Eraya is *instead of* -- so it is where the two comparisons a visitor
       * is already making get answered, rather than in a new section of their
       * own. "A different moment in life" was the old title and never said
       * which moment.
       *
       * Both categories are described as practices and neither is named or
       * mocked, which is the rule in `docs/05-content.md`. "Swipe-first" is
       * used the way `docs/01-product.md` uses "no swiping" -- a description
       * of a category Eraya is not, never Eraya's own vocabulary.
       */
      title: "Built for life after a relationship ends.",
      lede: "Whether you are divorced, separated or widowed, Eraya is a space to meet people with shared life experience — without the pressure of traditional matrimony or swipe-first dating. Most platforms are built for people starting out; Eraya is built for people starting again.",
      paywallTitle: "No paywall before a first conversation",
      paywallBody: "You should not have to pay to find out whether there is anything to talk about. Starting a meaningful conversation is part of the experience, not the upsell.",
      curiosityTitle: "No engineered curiosity",
      curiosityBody: "No blurred faces, no “someone liked you” nudges designed to make you upgrade. What is true is what you are shown.",
      collectingTitle: "No endless collecting",
      collectingBody: "Eraya is not built to keep you scrolling. A smaller number of considered introductions respects your time far more than an infinite list.",
      trustTitle: "Designed around trust",
      trustBody: "Verification, review and privacy are not features bolted on at the end. They are the reason the rest of the product can exist.",
    },

    how: {
      eyebrow: "How it works",
      title: "Three simple steps.",
      lede: "No jargon, no complicated setup. If you can send a message, you can use Eraya.",
      oneTitle: "Create your profile",
      oneBody: "Tell us a little about yourself — your name, your city, and the chapter you are in. It takes a few minutes.",
      twoTitle: "Discover people at your pace",
      twoBody: "See a small number of people at a time. Look today, come back next week — nothing expires.",
      threeTitle: "Connect when you're comfortable",
      threeBody: "A conversation only begins when you choose to open it. There is no rush, and no obligation.",
    },

    built: {
      eyebrow: "Built differently",
      title: "Fewer people. More thought.",
      lede: "A few decisions shape everything else about Eraya.",
      fewTitle: "A considered few, not an endless feed",
      fewBody: "You see a limited set of people who genuinely fit what you are looking for, rather than an infinite list to work through.",
      mindTitle: "Change your mind, freely",
      mindBody: "Moved past someone too quickly? You can go back to the previous profile in a session, at no cost.",
      privacyTitle: "Privacy-respecting communication",
      privacyBody: "You talk within Eraya until you decide otherwise. Your personal contact details stay yours to give.",
      pressureTitle: "No pressure to rush",
      pressureBody: "No streaks, no countdowns, no reminders that someone is waiting. You set the pace.",
    },

    cities: {
      eyebrow: "Where Eraya is",
      title: "Open everywhere in India.",
      body: "Every city and town in India is here — search for yours and it will be in the list. Where you live shapes who you are likely to meet, never whether you can join.",
      elsewhere: "Eraya is young, so some places have more members than others. Create your account and take your time; introductions arrive as the community grows around you.",
      cta: "Create your account",
      coverageBody: "cities and towns to choose from, across all {states} states and union territories.",
      coverageNote: "Your city is on the list. It decides who you are likely to meet nearby — never whether you can join.",
    },

    finalCta: {
      title: "Your next chapter doesn't have to begin alone.",
      lede: "Wherever you are in it — a year on, or ten — there are people who understand. Eraya is being built for them, and for you.",
      cta: "Create your account",
    },

    begin: {
      eyebrow: "Begin",
      title: "Your next chapter starts when you are ready.",
      lede: "Creating an account is free and takes a few minutes. Nothing is shared with anyone until you choose it, and nobody can reach you until you both do.",
      cta: "Create your account",
      secondary: "I already have an account",
      reassurance: "Open across India. Free to join, and free to leave — you can delete your account and everything in it at any time.",
    },

    /*
     * The Android app, on the public site and on /download.
     *
     * One block for both, because the page a link in a bio points at and the
     * card on the home page are the same offer written once. `{version}` is
     * passed in from `android-app.ts` rather than typed into six files, so
     * bumping the build cannot leave five languages claiming the old number.
     *
     * `platformNote` is the one sentence that keeps an APK from being offered to
     * a device that cannot install it, and it is said unconditionally rather than
     * shown to some devices and not others -- see `sections/AndroidApp.tsx` for
     * why there is no sniffing.
     *
     * **It states the current position and promises nothing.** It names where
     * the app runs today and that the browser is the other way in, and stops.
     * Two earlier versions did more than that and both were wrong to. One named
     * the iPhone and the browser in one breath, which read to some people as
     * though the download were an option there. The next said "iOS is coming
     * soon", which fixed that and committed Eraya to a release it has not
     * planned -- there is no StoreKit work and no iOS in-app purchase path, and
     * iOS is recorded in 07-open-questions.md as undecided.
     *
     * So: **no timeline, in any language.** Not "coming soon", not "we are
     * working on iOS", not "available soon", and not a softer synonym for any of
     * them. A date the product has not committed to is the same class of claim
     * as a trust mark the system has not earned. If iOS is ever decided, this
     * sentence changes because the fact changed, not to warm it up.
     *
     * The install steps belong to the `/download` page and say that the
     * permission Android asks for is about this one install. Nothing here tells
     * anybody to leave installing from unknown sources switched on.
     */
    androidApp: {
      eyebrow: "Android app",
      title: "Eraya on your phone",
      lede: "The same Eraya, made for Android. Your account, your conversations and your settings are the same whether you use the app or the website.",
      cta: "Download for Android",
      version: "Version {version}",
      platformNote: "The app is currently available on Android. You can also use Eraya in your web browser.",
      helpLink: "What to expect when you install",
      /* The /download page, which stands alone with no header or footer. */
      pageTitle: "Get Eraya for Android",
      pageLede: "This is the official Eraya app, published by us and downloaded straight from eraya.app.",
      stepsTitle: "What happens next",
      stepOne: "Tap the button above. Your browser downloads the file and then asks whether you want to open it.",
      stepTwo: "Android may ask you to allow this install from your browser. That question is about this one install, and you can answer it and carry on.",
      stepThree: "Open Eraya and sign in, or create an account. If you already use Eraya on the website, everything is there waiting for you.",
      reassurance: "Nothing else about your phone needs changing, and Eraya uninstalls like any other app whenever you want.",
      /* The one-time reinstall at 0.1.4, when the signing key changed. */
      reinstallTitle: "Already have an older version of Eraya?",
      reinstallBody: "This applies only if the Eraya app on your phone came from a download before version 0.1.4, or from a Play test invitation. If you are installing Eraya for the first time, or already have 0.1.4, the steps above are all you need. Otherwise: please uninstall the older app, then install this version. Eraya's signing identity has changed to one that is Eraya's own, and Android treats an app signed with a new identity as a different app — so it asks you to install rather than update. You will sign in once with the same account. Your profile, photos, conversations, connections and membership are kept on your account, not on your phone, so uninstalling does not remove any of them. What the app keeps on the phone itself — your signed-in session and this device's saved language — is cleared, so you will sign in once more. Uninstalling the app is not the same as deleting your Eraya account.",
      backToSite: "Visit eraya.app",
    },
    /*
     * The Guides section. Article prose is not here and never will be.
     *
     * These are the section's own words -- the heading, the labels, the one
     * closing invitation an article may end with -- so they are translated like
     * every other screen. The guides themselves are English for now and say so
     * in `englishOnly`, the same admission the legal documents make rather than
     * a silent English page in a Tamil interface.
     *
     * The CTA copy lives here rather than in each article on purpose: an article
     * cannot invent its own pitch, and a claim like "India's safest community"
     * cannot appear in one guide because somebody typed it there.
     */
    guides: {
      nav: "Guides",
      eyebrow: "Guides",
      title: "Thoughtful guides for starting again",
      lede: "Practical, respectful guidance on relationships, companionship, safety and building a new chapter after divorce, separation or the loss of a spouse.",
      none: "The first guides are being written, and will appear here as they are finished.",
      englishOnly: "Guides are published in English for now. Translations will follow once they have been properly reviewed.",
      breadcrumb: "Breadcrumb",
      home: "Home",
      allGuides: "All guides",
      published: "Published {date}",
      updated: "Updated {date}",
      byEraya: "Written by Eraya",
      byPerson: "Written by {name}",
      relatedTitle: "Related guides",
      readGuide: "Read this guide",
      categoryRelationships: "Relationships",
      categoryStartingAgain: "Starting again",
      categorySafety: "Safety",
      categoryCompanionship: "Companionship",
      categoryPractical: "Practical",
      ctaJoinTitle: "Eraya is built for this chapter.",
      ctaJoinBody: "A community for people who are divorced, separated or widowed, where a conversation begins only when you have both chosen it.",
      ctaJoinAction: "Create your account",
      ctaSafetyTitle: "Take it at your own pace.",
      ctaSafetyBody: "Our community and safety guidelines set out what Eraya asks of its members, and what to do when someone falls short.",
      ctaSafetyAction: "Read the guidelines",
    },
    footer: {
      erayaTitle: "Eraya",
      about: "About",
      howItWorks: "How it works",
      safety: "Safety",
      android: "Android app",
      legalTitle: "Legal",
      deleteAccount: "Delete your account",
      childSafety: "Child safety",
      privacy: "Privacy",
      terms: "Terms",
      contact: "Contact",
      tagline: "A trusted place to begin again, for people who are divorced, separated or widowed.",
      social: "Social",
      copyright: "© {year} Eraya. A {organization} product.",
    },
    /*
     * Prices, terms and the promise about renewal.
     *
     * The amounts are not here. They come from the `plans` table and are
     * formatted by the page, so a price cannot be changed in one language and
     * not the other five -- which is the sort of drift that stops being a
     * translation bug and starts being a claim about money.
     */
    pricing: {
      eyebrow: "Membership",
      title: "Everything you need to meet someone is free.",
      lede: "Browsing, filters, expressing interest and messaging the people you connect with cost nothing, and will not start costing something later. Eraya Premium adds a few things on top for those who want them.",
      freeName: "Free",
      freePriceNote: "Always. No card, no trial period.",
      freeCta: "Create your account",
      premiumName: "Eraya Premium",
      premiumPriceNote: "from ₹199 for your first month",
      premiumIntro: "Everything in Free, and:",
      premiumFrom: "from",
      premiumTerms: "One membership, four lengths: monthly, quarterly, half-yearly or annual.",
      premiumCta: "Choose how long",
      chooseCta: "Choose {name}",
      chooseUnavailable: "Opens when payments do",
      includedTitle: "Included with every account",
      plansTitle: "Choose how long",
      plansLede: "The same Premium membership either way — only the length of the term changes. Prices are fixed. There is nothing to work out.",
      perMonth: "{amount} a month",
      recurringNote: "{first} for your first month, then {thereafter} for any month you choose to buy afterwards. Nothing renews on its own.",
      oneOffNote: "{price} for {period}, paid once. Not a recurring subscription.",
      renewalPromiseTitle: "Nothing renews behind your back",
      renewalPromiseBody: "Every term is paid once and simply ends. Nothing continues on its own, no card is charged a second time, and there is nothing to cancel. If you would like to carry on when a term runs out, you choose to buy another.",
      renewalPromiseNudge: "We will not ring you or fill your inbox asking you to come back. If a term ends and you would like to carry on, that is entirely your decision to make, in your own time.",
      notYetTitle: "Premium is not on sale yet",
      notYetBody: "We are still choosing how payments are handled, so nothing here can be purchased today and nothing will charge you. Create your account now — it is free — and we will tell you when Premium opens. You will always see the full price before agreeing to anything.",
      faqTitle: "Before you ask",
      faqFreeQ: "Will the free features start costing money later?",
      faqFreeA: "No. Browsing, filters, expressing interest and messaging someone you have connected with are free, and are meant to stay that way. Premium adds to that rather than taking anything away.",
      faqCancelQ: "Do I need to cancel?",
      faqCancelA: "There is nothing to cancel. Every term is paid for once and ends by itself, so no second payment is ever taken. You keep Premium until the term you paid for runs out.",
      faqRenewQ: "What happens after the first month at ₹199?",
      faqRenewA: "It simply ends. The introductory price applies to your first month. If you would like another month after that, you buy it at ₹299 when you choose to — no plan renews on its own.",
      freePrice: "₹0",
      firstMonth: "first month",
      insteadOf: "instead of",
    },

    /*
     * The three standing pages. Both the privacy and terms pages say outright
     * that they are not yet the legal documents, which is why translating them
     * is reasonable: they describe what the product does today. The documents
     * that replace them will need a lawyer in each language, not a translator.
     */
    privacy: {
      eyebrow: "Privacy",
      title: "Privacy at Eraya.",
      intro: "The formal privacy policy is being written and will be published here before Eraya opens to the public. This page is not that document — it is a plain account of what Eraya stores today and who can see it.",
      storeTitle: "What we store",
      storeAccount: "When you create an account we store your email address, and the answers you give during onboarding: your first name, date of birth, gender, city, the chapter you are in, and the languages you speak. If you use Google or Facebook to sign in, we receive your name and email address from them.",
      storePhone: "We record the phone number step, but we do not currently verify it against a mobile network and we do not store the number itself.",
      storeActivity: "Once you are using Eraya we store who you have expressed interest in, who you have connected with, and the messages you exchange with them.",
      seeTitle: "What other members see",
      seeProfile: "Another member sees your first name, your age, your city, the chapter you are in, and the languages you speak. They never see your email address, your phone number, or your date of birth — only the age calculated from it.",
      seeDirectory: "There is no directory and no search. You are introduced to a few people at a time and appear in theirs; nobody can look you up. If someone passes on your profile, you are never told, and nobody can message you unless you have both expressed interest.",
      deleteTitle: "Deleting everything",
      deleteBody: "You can delete your account from Settings at any time. It removes your profile, your answers, your connections and your messages permanently. There is no grace period and we cannot restore it afterwards.",
      deleteContact: "If you would rather we did it, or you have any question about your data, write to",
    },

    terms: {
      eyebrow: "Terms",
      title: "Terms of use.",
      body: "Eraya has not launched yet, so there is no service to set terms for. The full terms of use will be published on this page before the app opens, and before anyone is asked to agree to them.",
      operator: "This site is operated by {organization}. If you have a question in the meantime, write to",
    },

    contact: {
      eyebrow: "Contact",
      title: "Talk to us.",
      body: "Eraya is being built by a small team at {organization}. If you have a question, a concern, or something you think we should know about building this well — we would like to hear it.",
      emailPrefix: "Email",
      emailSuffix: "and a person will read it.",
    },
  },

  /*
   * The beta testers programme.
   *
   * Recruiting copy, which is the hardest register to get right in this
   * product: it has to be inviting enough that somebody on Instagram taps it
   * and honest enough that nobody feels tricked three weeks later. So the
   * reward is stated plainly and so is the fact that Premium does not exist
   * yet -- `rewardNotYet` is not a disclaimer somebody's lawyer asked for, it
   * is the one sentence that stops the whole offer being a promise Eraya
   * cannot currently keep.
   *
   * Nothing here asks for a rating, a good review or anything on the Play
   * Store, and `noReview` says so out loud. Incentivising reviews is against
   * Google's own policy and it would also produce exactly the testing this
   * programme does not need.
   *
   * The dashboard strings are written around one rule: never claim Eraya
   * knows something it does not. `evidenceYouSaid`, `evidenceWeAddedYou`,
   * `evidenceWeReviewed` and `evidenceWeSaw` are four different sentences
   * because they are four different kinds of knowledge, and the migration
   * keeps them in four different columns for the same reason.
   *
   * ❗ There used to be an `evidenceWeConfirmed` — "we confirmed this" —
   * rendered where a moderator had ticked a box meaning the Play Console
   * showed somebody opted in. The Console does not show that: it reports how
   * MANY testers are opted in and never which. The string was removed rather
   * than reworded, because a sentence that confident will find its way back
   * onto a screen it is not true of. `evidenceNotProofOfPlay` is the other
   * half of the same correction: an Android session is not evidence the app
   * came from Google Play.
   */
  beta: {
    nav: "Beta programme",
    pageTitle: "Eraya beta testing programme",
    pageDescription:
      "Test the Eraya Android app, tell us what you find, and receive a year of Eraya Premium when it is ready.",
    eyebrow: "Beta testing",

    noneTitle: "No testing programme is running just now",
    noneBody:
      "When the next one opens it will be announced here. Nothing is needed from you in the meantime.",
    upcomingTitle: "Registration opens on {date}",
    upcomingBody:
      "Everything below is what the programme will ask of you. It is published now so you can decide before it opens rather than in a hurry afterwards.",
    openTitle: "Help us test Eraya, and the first year is on us",
    openLede:
      "Eraya is small and new, and the things that are wrong with it are mostly things nobody has told us about yet. Spend a fortnight using the app properly, write down what you find, and the year of Premium is yours.",
    pausedTitle: "Registration is paused",
    pausedBody:
      "We have stopped taking new testers for the moment. Everybody already registered carries on exactly as before — nothing anyone was asked to do has changed.",
    closedTitle: "Registration has closed",
    closedBody:
      "Thank you to everybody who signed up. Everybody already registered carries on exactly as before, and this portal stays open until the programme finishes.",

    rewardTitle: "What you get",
    rewardBody:
      "{months} months of Eraya Premium, free, for everybody who finishes the programme.",
    rewardWhenStarts:
      "The {months} months begin when Premium is ready and your reward is switched on — not when you register. None of it is spent waiting.",
    rewardNotYet:
      "Premium is not on sale yet. We would rather say so plainly than let you assume it is available today.",
    rewardWhatPremiumIs:
      "Premium today means fifteen profile reverts a session instead of three. More is planned, and we would rather tell you what it is now than let you imagine a longer list.",

    datesTitle: "The dates",
    datesNote: "All times are Indian Standard Time.",
    dateOpens: "Registration opens",
    dateCloses: "Registration closes",
    dateTestingBy: "Start testing by",
    dateFinalBy: "Final feedback by",

    eligibilityTitle: "Who can take part",
    eligibilityAccount:
      "Anyone with an Eraya account, and anyone who makes one today. Members who have been here from the start are as welcome as somebody who joins this afternoon.",
    eligibilityAndroid: "An Android phone you can install apps on.",
    eligibilityAdult: "You are 18 or over.",
    eligibilityIndia: "Your Google Play account can reach the Indian store.",
    eligibilityNotAutomatic:
      "Being an Eraya member already, or having used the app before, does not earn the reward on its own. Everybody completes the same programme.",

    requirementsTitle: "What is being asked",
    requirementEnrol:
      "Join the closed test on Google Play with the Google account you give us, and install the app from there.",
    requirementStay: "Stay in the test for at least {days} days.",
    requirementInterim:
      "Write to us on at least {days} different days while you are testing. A sentence is enough; it does not have to be a report.",
    requirementFinal:
      "Send one final write-up once your {days} days are up.",
    requirementGenuine:
      "Actually use it. Look at profiles, read the screens, try the things you would try if you had just found Eraya yourself.",
    noReview:
      "We are not asking for a good review, a rating, or anything at all on the Play Store. Tell us what is wrong — that is the entire point of this.",

    termsTitle: "Programme terms",
    termsVersion: "Version {version}",

    ctaRegister: "Register for the programme",
    ctaDashboard: "Open your tester dashboard",
    ctaSignIn: "Already taking part? Sign in",
    signedOutNote:
      "Registering needs an Eraya account. If you do not have one, create it first and come back to this page afterwards.",
    createAccount: "Create an Eraya account",
    signIn: "Sign in",
    downloadNote:
      "Looking for the ordinary Eraya app rather than the test version?",
    downloadLink: "Download Eraya for Android",
    privacyNote:
      "Nothing about taking part appears on your Eraya profile or is shown to any other member. The Google address you give us is never shown to anybody but us.",
    spacesLeft: "{count} places left",
    full: "This programme is full for now.",

    registerTitle: "Register as a tester",
    registerLede:
      "Six quick things. Nothing here goes on your profile and nothing is shared with other members.",
    accountLabel: "Your Eraya account",
    playEmailLabel: "Your Google Play email address",
    playEmailHint:
      "The Google account signed in on your phone, which is often not the address you use for Eraya. Google will only let you into the test with this exact address.",
    /*
     * The pre-filled field, and the three strings that stop it lying.
     *
     * ❗ `playEmailPrefilled` says "we have filled this in" and "we have not
     * checked it", in that order and in the same breath. A box that already
     * has an address in it reads as a confirmed one, and the only thing
     * between those two readings is this sentence. Eraya cannot see Google
     * Play -- that is the finding the whole programme is built around -- so
     * it must not look as though it has.
     *
     * The three `playEmailFind` steps are on the page rather than behind a
     * link because "check which Google account you are using" is the
     * instruction everybody has read and nobody has followed.
     */
    playEmailPrefilled:
      "We have filled this in from your Eraya account, because it is usually the same one. Change it if the Google account on your phone is different — we have not checked this against Google Play and cannot.",
    playEmailFindTitle: "Not sure which Google account your phone uses?",
    playEmailFindStep1: "Open the Google Play Store app on your phone.",
    playEmailFindStep2: "Tap your profile picture in the top right corner.",
    playEmailFindStep3:
      "The email address shown at the top is the account Google Play is using. That is the one to give us.",
    playEmailSameAccount:
      "Use this same Google account for all three steps: joining the testers’ group, joining the test on Google Play, and installing the app. If any of them uses a different account, Google will not see you as a tester and the store will simply say the app is unavailable.",
    confirmAndroid: "I have an Android phone I can install apps on",
    confirmAdult: "I am 18 or over",
    confirmIndia: "My Google Play account works with the Indian store",
    confirmTerms: "I have read and accept the programme terms",
    registerSubmit: "Register",
    registerBack: "Back to the programme",
    registerNeedAccountTitle: "You will need an Eraya account first",
    registerNeedAccountBody:
      "Registering links the programme to your account, so that the reward has somewhere to go. Creating one takes a minute, and you can come straight back here afterwards.",

    dashTitle: "Your tester dashboard",
    dashLede: "Everything about the programme is here. You never need to message anybody to take part.",
    dashRegisteredOn: "Registered on {date}",
    dashPlayEmail: "Invitation going to {email}",
    dashDeadline: "Final feedback is due by {date}",
    dashPastDeadline:
      "The deadline for this programme has passed. Thank you for taking part — nothing more is needed from you.",
    dashWithdrawn:
      "You left this programme on {date}. Nothing more is needed from you, and nothing has been deleted.",

    stepsTitle: "What to do",
    stepWaitTitle: "Wait for your invitation",
    stepWaitBody:
      "We add tester addresses to Google Play by hand, usually within a day or two. This page will change when yours has been added, so there is nothing to chase.",
    stepOptInTitle: "Join the test on Google Play",
    stepOptInBody:
      "Open the link below on the phone signed in to the Google account you gave us, and accept. If Google says you are not on the list, your invitation has not reached it yet.",
    stepOptInCta: "Open the Google Play opt-in page",
    stepInstallTitle: "Install the app from Google Play",
    stepInstallBody:
      "It can take Google a few minutes to show you the test version after you join. If the store still shows nothing, try again a little later.",
    stepInstallCta: "Open Eraya on Google Play",
    stepUninstallTitle: "If you installed Eraya from this website",
    stepUninstallBody:
      "Uninstall that copy first. The website version and the Google Play version are signed with different certificates, so Android will not install one over the other.",
    stepUninstallSafe:
      "Your account is on Eraya's servers and not on the phone. Sign in with the same email, Google or Facebook and everything — your profile, your photographs, your conversations — is exactly where you left it.",
    stepTestTitle: "Use it for {days} days",
    stepTestBody:
      "Open it most days and use it as you would if it were just an app you had found. The things worth reporting tend to turn up on day six, not day one.",
    stepFeedbackTitle: "Write to us as you go",
    stepFeedbackBody:
      "On at least {days} different days. Anything at all: something broken, something confusing, something you expected and could not find.",
    stepFinalTitle: "Send the final write-up",
    stepFinalBody:
      "Once your {days} days of testing are complete, this unlocks and you can send your last piece of feedback.",

    stepGroupTitle: "Join the testers' group",
    stepGroupBody:
      "Google Play reads its tester list from a Google Group, so joining the group is what puts you on the test. Open the link below, sign in, and join.",
    stepGroupCta: "Open the Eraya beta testers group",
    sameAccountTitle: "Use the same Google account for both",
    sameAccountBody:
      "Join the group with the Google account you gave us, and use that same account on Google Play. If the two differ, Google will not see you as a tester and the store will simply say the app is unavailable, with nothing to explain why. The account you gave us is:",
    stepOptInBodyGroup:
      "Once you are in the group, open the link below on the phone signed in to that same Google account, and accept. If Google says you are not a tester, your group membership has not reached the test yet \u2014 leave it a little while and try again.",
    troubleTitle: "If Google Play says the app is not available",
    troubleAccount:
      "Check which Google account the Play Store is signed in to. It has to be {email}.",
    troubleGroup:
      "Check that you are actually in the group. If your request is still waiting, the test cannot see you yet.",
    troubleOptIn:
      "Open the opt-in link above and accept it. Being in the group is not the same as having joined the test.",
    troubleWait:
      "Leave it a few hours. Google takes a while to carry a new group member through to the test, and longer on a new account.",
    troubleCache:
      "On the phone, clear the Play Store's cache in Android settings and open the store again. This fixes a surprising number of these.",
    troubleStillStuck:
      "Still stuck after a day? Write to us through the feedback form below. Tell us which Google account you used and we will look.",
    evidenceGroupNotChecked:
      "We cannot see who is in the Google Group either. Joining it happens on Google's website, so the date above is the day you told us you had joined \u2014 not a membership we have checked.",
    requirementGroup:
      "Join the Eraya testers' group on Google Groups, with the Google account you give us. Google Play reads that group to decide who is on the test.",
    markGroupJoined: "I have joined the group",
    markEnrolled: "I have joined the test on Google Play",
    markInstalled: "I have installed the app from Google Play",
    marked: "Recorded. Thank you.",

    progressTitle: "Where you are",
    progressTesting: "Day {done} of {needed}",
    progressTestingNotStarted: "Not started yet",
    progressInterim: "{done} of {needed} feedback days",
    progressFinal: "Final write-up",
    progressDone: "Done",
    progressWaiting: "Waiting",

    evidenceTitle: "What we know, and how",
    evidenceYouSaid: "You told us",
    evidenceWeAddedYou: "We added you to the Google Play list",
    evidenceWeReviewed: "We looked at what you sent us",
    evidenceWeSetThis: "We set this date",
    evidenceWeSaw: "We have seen the app open on {days} days",
    evidenceWeSawNone: "We have not seen the app open yet",
    evidenceNotYet: "Not yet",
    evidenceWeSawSplit:
      "Android on {android} of those days, the website on {web}",
    evidenceOnlyInWindow:
      "Only days inside your testing period are counted. Anything you did on Eraya before it started is not part of this programme.",
    evidenceNotProofOfPlay:
      "Opening the Android app does not tell us it came from Google Play. The Play version and the version from this website look exactly the same to us.",
    evidenceCannotCheck:
      "Eraya cannot see Google Play. The Play Console tells us how many testers are opted in and never which ones, so we go by what you tell us and by anything you send us. Please stay in the test until the programme ends.",

    feedbackTitle: "Send feedback",
    feedbackLede:
      "Short is fine. One thing per message is easier for us to act on than a long list.",
    feedbackKindInterim: "Feedback while testing",
    feedbackKindFinal: "Final write-up",
    feedbackCategory: "What is this about?",
    feedbackSeverity: "How bad is it?",
    feedbackSeverityNone: "Not a problem, just something to say",
    feedbackDescription: "What happened?",
    feedbackDescriptionHint:
      "What you were doing, what you expected, and what happened instead.",
    feedbackScreenshot: "Add a screenshot (optional)",
    feedbackScreenshotWarning:
      "Please do not include another member's name, photograph, phone number or your conversations with them. Blur or crop anything of theirs before you upload it.",
    feedbackSubmit: "Send",
    feedbackSent: "Sent. Thank you — this is exactly what helps.",
    feedbackFinalLocked:
      "The final write-up unlocks once your {days} days of testing are complete.",

    categoryInstallLogin: "Installing and signing in",
    categoryOnboarding: "Setting up your profile",
    categoryProfile: "Managing your profile",
    categoryDiscovery: "Who you are shown",
    categoryPhotoPrivacy: "Photographs and privacy",
    categoryMessaging: "Messages",
    categoryNotifications: "Notifications and email",
    categorySafetyReporting: "Safety, blocking and reporting",
    categoryPerformance: "Speed and crashes",
    categoryOther: "Something else",

    severityBlocker: "I could not carry on at all",
    severityMajor: "Something important did not work",
    severityMinor: "A small problem",
    severityCosmetic: "It just looks wrong",

    historyTitle: "What you have sent",
    historyEmpty: "Nothing yet. The form above is the whole of it.",
    historyReply: "Eraya replied",
    historyNoReply: "No reply yet. We read everything, and not everything needs one.",
    historyScreenshot: "Screenshot attached",

    announcementsTitle: "Announcements",
    announcementsEmpty: "Nothing announced yet.",

    rewardStatusTitle: "Your reward",
    rewardNotYetEligible:
      "Finish the steps above and your reward goes to a moderator to approve.",
    rewardAwaitingReview:
      "Everything is done. Your reward is waiting to be looked at — we will not forget it.",
    rewardApproved:
      "Approved. {months} months of Premium are yours, and they will start the day Premium opens and your reward is switched on.",
    rewardDeclined: "This reward was not approved.",
    rewardActivated: "Your {months} months of Premium are live.",
    rewardRevoked: "This reward was withdrawn.",
    rewardReason: "Reason given: {reason}",
    rewardKeptAfterWithdrawal:
      "You left the programme, and this reward is still yours. It was earned before you left.",
    withdrawLede: "You can stop taking part at any time.",
    withdrawCta: "Leave the programme",
    withdrawConfirmTitle: "Leaving the beta programme",
    withdrawEffectUnfinished:
      "If you have not finished the steps, the reward can no longer be earned. Nobody will ask you for anything else.",
    withdrawEffectApproved:
      "A reward already approved stays yours. Leaving does not take it back.",
    withdrawEffectNothingDeleted:
      "Nothing is deleted. Your Eraya account, your profile and the feedback you have already sent are untouched.",
    withdrawEffectPlay:
      "We cannot take you out of the test on Google Play. If you want to leave that too, do it in the Play store.",
    withdrawConfirmCta: "Yes, leave the programme",
    withdrawCancel: "Stay in the programme",

    errorNotSignedIn: "Please sign in and try again.",
    errorNotOpen: "Registration is not open just now.",
    errorAlreadyRegistered: "You are already registered for this programme.",
    errorPlayEmailTaken:
      "That Google address is already registered by another account. Each Google account can take part once.",
    errorPlayEmailInvalid: "That does not look like an email address.",
    errorConfirmations: "Please confirm all four before registering.",
    errorFull: "This programme is full for now.",
    errorNotRegistered: "You are not registered for this programme.",
    errorSuspended: "This account cannot take part at the moment.",
    errorTermsChanged:
      "The programme terms have changed since this page loaded. Please reload and read them again before accepting.",
    errorTooFast: "Please wait a moment before sending another.",
    errorRateLimited: "That is as much as can be sent today. Please carry on tomorrow.",
    errorPastDeadline: "The deadline for this programme has passed.",
    errorTestingNotFinished:
      "The final write-up unlocks once your testing days are complete.",
    errorFinalAlready: "You have already sent your final write-up.",
    errorWithdrawNotConfirmed: "Please confirm before leaving the programme.",
    errorScreenshotUpload:
      "That image could not be uploaded. Your feedback has not been sent — please try again, or send it without the screenshot.",
    errorGeneric: "That did not go through. Nothing has changed — please try again.",
  },

  membership: {
    addsSecondChancesTitle: "More second chances",
    addsSecondChancesBody: "Bring back more of the people you passed on by mistake.",
    addsQuietTitle: "Browse quietly",
    addsQuietBody: "Look at profiles without showing up in their viewers.",
    addsEarlierTitle: "Shown earlier",
    addsEarlierBody: "Your profile appears sooner in other people's introductions.",
    freeAccount: "Creating an account and your profile",
    freeIntroductions: "Being introduced to people",
    freeFilters: "Every filter — age, city, language, chapter",
    freeInterest: "Expressing interest",
    freeMessaging: "Messaging anyone you have connected with",
    freeBlocking: "Blocking and reporting",
    freeDeletion: "Deleting your account and everything in it",
    addMoreTime: "Add more time",
    loadingPlans: "Loading plans",
    choosePlan: "Choose a plan",
    paidTitle: "Premium is active",
    paidThanks: "Thank you.",
    processingTitle: "Confirming your payment",
    processingBody:
      "Premium will appear here as soon as the confirmation reaches us. There is nothing you need to do.",
    cancelledTitle: "Payment cancelled",
    cancelledBody: "You have not been charged.",
    failedTitle: "That payment did not go through",
    failedBody:
      "Please try again. If money has left your account, it will be confirmed here automatically.",
    unconfirmedTitle: "We could not confirm this payment",
    statusNotCompleted: "Not completed",
    statusConfirming: "Confirming",
    statusPartlyRefunded: "Partly refunded",
      statusPaid: "Paid",
      statusFailed: "Failed",
      statusCancelled: "Cancelled",
      statusRefunded: "Refunded",
      statusUnknown: "Unknown",
      unconfirmedBody: "Something on our side did not add up, so we are not going to guess. If money has left your account it is not lost — write to support@eraya.app and we will sort it out.",
    /*
     * Shown in place of the plans and the pay button where Premium cannot be
     * bought at all -- iOS today. See features/membership/purchasing.ts.
     *
     * It names the platform, states the fact, and stops. No timeline, because
     * the product has not committed to one; and no "buy it on our website",
     * both because Apple's Guideline 3.1.1(a) forbids sending somebody to
     * another purchase mechanism and because a workaround is a worse answer
     * than the plain one. The same restraint the website's Android-only
     * sentence is held to.
     */
    /*
     * Shown in place of the plans and the pay button where Premium is not for
     * sale at all -- everywhere, today. Razorpay refused merchant activation
     * because they do not onboard matrimony platforms, so there is no provider
     * behind any checkout on any platform.
     *
     * Deliberately distinct from `notAvailableTitle` above, which is about iOS
     * and will go on being true after this one stops being. This states a
     * commercial fact, promises no date, and names no other way to buy --
     * there is not one, and inventing a workaround on an Apple build is the
     * specific thing Guideline 3.1.1(a) forbids.
     *
     * The last sentence is the one that matters to the person reading it: what
     * they can already do is unaffected. See features/membership/purchasing.ts.
     */
    notOnSaleTitle: "Premium is not on sale yet",
    notOnSaleBody:
      "Eraya is still choosing how payments are handled, so Premium cannot be bought anywhere today and nothing here will charge you. Everything listed below is free, exactly as it has always been.",
    notAvailableTitle: "Premium is not available here",
    notAvailableBody:
      "Premium cannot be bought in the Eraya app for iPhone. Nothing else changes — everything listed below is free, exactly as it has always been.",
  },

  payment: {
    checkAgain: "Check again",
    backToMembership: "Back to membership",
    checkingTitle: "Checking your payment",
    checkingBody: "Asking our server what happened. This takes a moment.",
    paidBody: "Your payment went through. Thank you.",
    processingBody:
      "Your bank has not finished telling us what happened. Premium appears the moment it does, and there is nothing you need to do. It is safe to close the app.",
    cancelledBody: "You have not been charged. Nothing has changed about your account.",
    failedBody:
      "Please try again, or use a different method. If money has left your account, it will be confirmed here automatically.",
    offlineTitle: "We could not check just now",
    offlineBody:
      "Your connection dropped before we could confirm. Nothing is lost: open Membership when you are back online and it will show where this stands.",
  },

  safety: {
    actionFailed: "That did not go through. Please try again.",
    connectionEnded: "The connection has ended.",
    endTitle: "End connection",
    endPoint1:
      "Neither of you will be able to send anything further. What has already been said stays readable to you both.",
    endPoint2: "They will not appear in your introductions again.",
    cannotBeUndone: "This cannot be undone.",
    keepConnection: "Keep the connection",
    blockPoint1:
      "You will not see each other again anywhere in Eraya, and neither of you can send the other anything.",
    blockPoint2: "Any conversation between you is closed.",
    blockPoint3: "This is enforced by Eraya, not just hidden from view.",
      blockedToast: "{name} is blocked.",
      endTitleNamed: "End your connection with {name}?",
      endNotTold: "{name} is not told that you ended it.",
      blockTitleNamed: "Block {name}?",
      blockNotTold: "{name} is not told that you blocked them.",
      blockConfirmNamed: "Block {name}",
  },

  photos: {

    /*
     * Who may see a member's photographs -- the one setting in this product
     * that changes what a stranger can learn about somebody.
     *
     * Beta testers asked for it, and the ask was specific: willing to be here
     * with a face, not willing to be here with a face that every eligible
     * stranger could open.
     *
     * Both options are stated as what they DO rather than as on and off, and
     * neither is framed as the safe choice. `connectionsOnlyHint` has to say
     * that interest alone unlocks nothing, because that is the question
     * somebody weighing this will actually have -- and `delay` has to say the
     * quiet part, which is that a picture already on somebody's screen does not
     * come back. Promising more than the system delivers would be the one
     * unforgivable error on a privacy screen.
     */
    visibility: {
      title: "Who can see your photographs",
      lede:
        "This is only about your pictures. Your name, age, city and your own words stay visible either way.",
      groupLabel: "Who can see your photographs",
      eligibleMembers: "Anyone Eraya can introduce you to",
      eligibleMembersHint:
        "Your photographs appear on your profile, as they do now.",
      connectionsOnly: "Only people you have connected with",
      connectionsOnlyHint:
        "Your photographs stay private until you and somebody else have both chosen each other. Interest on its own is not enough, from either side.",
      delay:
        "If you change this, a photograph somebody has already opened can stay on their screen for up to an hour. Nothing new can be loaded after that.",
      saved: "Saved.",
      failed: "That did not save. Your photographs have not changed.",
    },
    /*
     * What the owner of a photograph is told while it waits, and if it is
     * refused. Nobody else sees any of this -- another member simply sees the
     * monogram, exactly as they would for someone who has not added a photo.
     */
    review: {
      waiting:
        "Waiting to be checked. Only you can see it until then.",
      waitingCanReplace:
        "You can remove it or add a different one while you wait.",
      refused:
        "This photo was not approved, and nobody else has seen it. You can remove it and add another.",
      reason: {
        no_person: "It does not appear to show a person.",
        multiple_people: "It shows more than one person, so it is not clear which is you.",
        not_the_member: "It does not appear to be a photo of you.",
        explicit: "It is not the kind of photo Eraya allows.",
        contact_details:
          "Phone numbers and email addresses cannot go in your profile — every member can read it. You can share them in a conversation whenever you choose to.",
        unclear: "It is too dark or too blurred to make out a face.",
        other: "A moderator has looked at it and asked for a different one.",
      },
    },
    /*
     * Framing, which the app and the website both offer. Every surface draws a
     * photograph in a 4:5 frame, so a crop happens either way -- these are the
     * words for letting the member decide it instead of the layout.
     */
    frame: {
      title: "Frame your photo",
      lede: "Photos are shown in this shape everywhere in Eraya.",
      ofBatch: "Photo {index} of {count}.",
      hintPointer: "Drag the picture to move it, and use the slider to zoom.",
      hintTouch: "Drag the picture to move it, and pinch to zoom.",
      frameLabel:
        "Photo framing. Use the arrow keys to move the picture, and plus or minus to zoom.",
      zoom: "Zoom",
      zoomIn: "Zoom in",
      zoomOut: "Zoom out",
      use: "Use this photo",
      saving: "Saving…",
      reset: "Centre it again",
    },
    frameFailed: "That photo could not be prepared. Please try another one.",
    added: "Photo added.",
    deleteFailed: "That did not delete. Please try again.",
    removed: "Photo removed.",
    saveFailed: "That did not save. Please try again.",
    nowFirst: "That is now your first photo.",
    firstHint: "Your first photo. Tap for options.",
    add: "Add a photo",
    addFirst: "Add your first photo",
    sheetTitle: "This photo",
    makeFirst: "Make this my first photo",
    removeThis: "Remove this photo",
    permission:
      "Eraya needs permission to open your photos. You can grant it in your phone's settings.",
    noneChosen: "No photo chosen.",
    uploadFailed: "That photo did not upload. Please check your connection and try again.",
    persistFailed: "That photo did not save. Please try again.",
  },

  /*
   * Why something a member typed was refused at the moment of posting.
   *
   * Specific about WHAT to change and silent about how the check works: a
   * message that explains the rule explains how to get around it. None of these
   * blames the member -- most people who meet the contact-details rule are
   * simply trying to be easier to reach.
   */
  /*
   * Expanded relationship eligibility: who Eraya admits, and each member's own
   * choice about meeting them.
   *
   * `openness*` is a setting, so the wording has to be true of both answers and
   * flattering to neither -- "this is what you have today" rather than "the
   * safe option".
   *
   * `about*` is the public description, and it is shown only once the expansion
   * is actually switched on. See NEXT_PUBLIC_EXPANDED_ELIGIBILITY in
   * docs/23-expanded-eligibility.md: it exists so the website cannot invite
   * somebody to do something the server would refuse.
   */
  eligibility: {
    opennessTitle: "Introductions with never-married members",
    opennessLede: "Some members here have never been married and joined to meet someone who is divorced, separated or widowed. Whether we introduce you to them is your decision, and nothing has been decided for you.",
    opennessGroupLabel: "Introductions with never-married members",
    opennessClosed: "Only divorced, separated or widowed members",
    opennessClosedHint: "This is how Eraya has worked until now, and it is what you have today.",
    opennessOpen: "Include never-married members",
    opennessOpenHint: "They appear among your introductions alongside everybody else. Nothing else about who you meet changes.",
    opennessSaved: "Saved.",
    opennessFailed: "That did not save. Who you are introduced to has not changed.",
    opennessKept: "Anyone you have already connected with stays in your conversations, whichever you choose.",
    opennessAppNotice: "If you also use the Eraya app, update it to the newest version to see these introductions there too.",
    aboutTitle: "Who can join",
    aboutBody: "Eraya is for adults who are divorced, separated or widowed. It also admits adults who have never been married and who confirm they are here to meet someone who is. Two never-married members are never introduced to each other, and members who have been married meet them only if they have chosen to.",
  },

  content: {
    refused: {
      contact_details:
        "Please keep phone numbers and email addresses out of this. Talk here until you are comfortable — it is safer, and you can always share more later.",
      external_link:
        "Links cannot be sent on Eraya. Please write it in your own words.",
      sexual_solicitation:
        "That is not something Eraya allows. Please reword it.",
      abuse:
        "That cannot be sent. Please say it differently.",
      prohibited:
        "That cannot be sent on Eraya.",
      unknown:
        "That could not be sent. Please try rewording it.",
    },
  },
  /*
   * Being told a newer Android build exists.
   *
   * No deadline and no consequence in any of these strings: the notice is
   * advisory, it can be dismissed, and nothing is withdrawn from somebody
   * who stays on an older version. Copy that implied otherwise would be a
   * threat the product has no intention of carrying out.
   */
  updates: {
    eyebrow: "Update available",
    title: "Eraya {version} is ready",
    body:
      "You are on an older version. Updating keeps your account, your conversations and your photos exactly as they are.",
    download: "Get the update",
    dismiss: "Not now",
    note:
      "The download opens in your browser. Installing it over your current app keeps you signed in.",
  },

  help: {
    shareContactTitle: "Share contact details when you are ready, not because you were asked",
    shareContactBody:
      "You can exchange a phone number or an email in a conversation whenever you choose to. Somebody pressing for it early, or pushing to move to another app, is telling you something — and Eraya cannot see or help with anything that happens off it.",
    takeTimeTitle: "Take your time in the conversation",
    takeTimeBody:
      "There is no hurry here and nobody is counting. Somebody pushing to move to another app or to meet immediately is telling you something.",
    meetPublicTitle: "Meet somewhere public, the first few times",
    meetPublicBody:
      "A café in the middle of the afternoon. Tell someone you trust where you are going and when you expect to be back.",
    neverSendMoneyTitle: "Never send money",
    neverSendMoneyBody:
      "No genuine person you met here will ask. An emergency that needs a transfer today is the oldest pattern there is.",
    blockTitle: "Block without explaining yourself",
    blockBody:
      "You owe nobody a reason. Blocking is immediate, it is enforced by Eraya rather than hidden from view, and they are never told.",
      limitsTitle: "What Eraya can and cannot do",
      limitsBody: "Blocking works immediately and is enforced by the system. Reports are recorded, but Eraya is small and has no moderation team yet, so we cannot promise that anyone will read one or reply to you. If something serious happens, please contact the police as well as us.",
  },

  failures: {
    sessionExpired: "Your session has expired. Please sign in again.",
    network: "We could not reach Eraya just now. Check your connection and try again.",
    sendCodeFailed: "We could not send your code just now. Please try again shortly.",
    invalidNumber:
      "That does not look like a mobile number we can reach. Check the digits and try again.",
    invalidIndianNumber:
      "That does not look like an Indian mobile number. It should be ten digits.",
    cooldown: "Please wait a little before asking for another code.",
    dailyCap: "That is several codes in a short time. Please try again a little later.",
    attemptCap: "That is several attempts in a short time. Please try again a little later.",
    verifyFailed: "We could not check that code just now. Please try again shortly.",
    invalidCode: "That code does not look right. Check it and try again.",
    codeExpired: "That code has expired. Ask for a new one.",
    tooManyAttempts:
      "That is too many tries for one code. Ask for a new one and take it slowly.",
    noRequest: "Ask for a code first, then enter it here.",
    sixDigits: "That needs to be six digits.",
    signInNetwork:
      "We could not sign you in just now. Please check your connection and try again.",
    signInFailed: "We could not sign you in just now. Please try again in a moment.",
    signInCancelled: "Sign-in was cancelled.",
    invalidEmail: "That does not look like an email address.",
    emailRateLimited:
      "We have sent a few codes to this address already. Please wait a little while before asking for another.",
    emailSendFailed:
      "We could not send your code just now. Please check the address and try again shortly.",
    emailSixDigits: "That needs to be the six digits from the email.",
    emailCodeFailed:
      "That code did not work. It may have expired — ask for a new email and use the latest one.",
    saveFailed: "We could not save that just now. Please check your connection and try again.",
    underage:
      "Eraya is for people aged 18 and over. Please check the year in your date of birth.",
    tooLong: "That is a little longer than we can store. Please shorten it slightly.",
    unrecognisedAnswer: "One of those answers was not recognised. Please choose it again.",
    actionFailedMoment: "That did not go through. Please try again in a moment.",
    writeSomething: "Write something first.",
    conversationEnded: "This conversation has ended. Nothing further can be sent.",
    sendFailed: "That did not send. Please try again.",
    unexpected: "An unexpected error.",
    didNotLoad: "That did not load",
    didNotLoadBody: "Check your connection and try again. Nothing has been lost.",
  },

  mobileDiscovery: {
    nothingToBringBack: "There is nothing to bring back.",
    secondChancesUsed: "You have used all of today's second chances. They return tomorrow.",
    broughtBack: "Brought back into your introductions.",
    noMatchesTitle: "Nobody matches those filters",
    noMatchesBody:
      "Try widening the age range, or adding another city. Eraya is young, so narrow filters find fewer people than they will in a few months.",
    clearFilters: "Clear filters",
    everyoneTitle: "That is everyone for now",
    everyoneBody:
      "You have seen everyone we have for today. New people arrive as the community grows, and a fresh set is chosen each morning.",
    showPeople: "Show people",
    addCity: "Add a city",
    searchCityToFilter: "Search for a city to filter by",
    searchingCities: "Searching cities",
      clearAll: "Clear all",
      anyAge: "Any age",
  },

  memberView: {
    interestPrivate: "Kept to yourself. They are never told.",
    unavailableTitle: "This profile is not available",
    unavailableBody: "They may have left Eraya, or you are no longer able to see each other.",
    theirHopes: "What they are hoping for",
      aboutTitle: "About",
      detailsTitle: "Details",
  },

  mobileMessages: {
    loadingConversation: "Loading conversation",
    backToMessages: "Back to messages",
    connectionEndedShort: "Connection ended",
    viewProfile: "View profile",
    conversationOptions: "Conversation options",
    loadingEarlier: "Loading earlier messages",
    stillReadable: "Still readable. Nothing further can be sent.",
    noConnectionsBody:
      "When you and someone else both express interest, they appear here. Nobody is told you were interested unless they feel the same.",
      youPrefix: "You: ",
      groupNew: "New",
      groupTalking: "Talking",
      groupEnded: "Ended",
      goBack: "Go back",
      sayHelloCta: "Say hello",
  },

  mobileAccount: {
    profileOpens: "Your profile. Opens what other members see.",
    tapToSeeProfile: "Tap to see your profile",
    wordsCityLanguages: "Your words, city, languages",
    noneYetOptional: "None yet — optional",
    seePremium: "See what premium adds",
    whatOthersSee: "What others can see",
    signedInWith: "Signed in with",
    emailedCode: "An emailed code",
    staySignedIn: "Stay signed in",
    loadingProfile: "Loading your profile",
    profileUpdated: "Your profile is updated.",
    aboutHint:
      "A few lines in your own words. What you do, what your days look like, what you are like to be around.",
    hopingForLabel: "What you are hoping for",
    hopingForHint:
      "Optional. Nobody is matched on this — it is read by people, not by an algorithm.",
    saveChanges: "Save changes",
    whereDoYouLive: "Where do you live?",
    unblocked: "Unblocked. You may see each other again.",
    loadingBlocked: "Loading blocked people",
    noneBlockedTitle: "You have not blocked anyone",
    noneBlockedBody:
      "If you ever need to, blocking is on every profile and in every conversation. It takes effect immediately and the other person is never told.",
    privacyPointProfileFields:
      "Another member sees your first name, age, city, chapter, languages, and whatever you have written about yourself.",
    privacyPointContact: "Your email address and phone number are never shown to anyone.",
    privacyPointPassing:
      "If someone passes on your profile, you are never told. If you pass on theirs, they are never told.",
    privacyPointReceipts:
      "Nobody is told when you last opened a conversation, or whether you have read a message.",
    privacyPointBlocking:
      "Blocking is enforced by Eraya, not just hidden from view — a blocked person cannot load your profile or your photos.",
    notRightNow: "Not right now",
    sixDigitCode: "Six digit code",
    clearSearch: "Clear search",
      unblock: "Unblock",
      aboutYouLabel: "About you",
      whereYouLive: "Where you live",
      notBuiltTitle: "Not built yet",
      notBuiltBody: "Eraya does not send push notifications at all, so there is nothing here to turn off. We would rather show you this than a switch that does nothing.",
      stillBuildingTitle: "Still being built",
      stillBuildingBody: "Browsing without appearing in anyone’s viewers is designed and not yet built. We will say so here rather than implying it already works.",
  },
};

/**
 * The shape every locale must have.
 *
 * Values are `string` rather than string literals -- `en` is deliberately not
 * `as const` -- so a translation is any string but a key is not optional.
 */
export type Translations = typeof en;
