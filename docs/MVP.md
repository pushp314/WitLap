# WitLap · Founder memo

## The first decision

Give someone a puzzle they can answer on a phone, then offer a plausible second opinion. The question that makes WitLap interesting is whether the player can explain why they kept or changed their mind.

### Who gets the first invitation

Start with Indian students aged 18+ preparing for placements and early-career developers who use AI for study or coding. Ask ten of them to try the page while you watch. They already encounter percentage problems, policy exceptions and code checks. Avoid positioning the game as a treatment.

### The promise on the first screen

“Think before you ask AI.” The next sentence explains the daily format and discloses the simulation. The first four buttons are possible answers. A visitor can start immediately, learn how to play or leave without giving contact details.

### The founder’s own practice

Before asking AI for code today, write the input, one edge case and a possible approach on paper. Later, close the explanation and try one variation. Keep this separate from the game score. It tests whether the product fits a real routine.

> First decision | Spend the next week watching people play. A confusing explanation or a missing reason to return deserves attention before another feature.

## One screen, one choice

A short introduction gives way to a single puzzle. Once the player answers, the mobile page hides the introduction so there is space for their answer and Pip’s advice. The guide is optional throughout the first decision.

## How the five cards work

### 01   A tempting answer

A ₹1,000 backpack rises by 20%, then falls by 20%. The player picks a price before Pip suggests that the changes cancel out. A worked check shows ₹1,200 minus ₹240 equals ₹960. Ask the player which price the second percentage used.

### 02   Read, hide, apply

The library closes at 8 pm. Reserved collections end at 6 pm. Mira arrives with ID at 7 pm. She cannot collect the book. “Read again” is allowed and flagged in the result. This is a rule check with a memory component.

### 03   Produce a number

Of 80 seats, one in five is reserved for staff. Another 27 are booked. The player types 37. The explanation separates staff seats from guest bookings. The keypad removes answer cues.

### 04   Verify a claim

Free delivery applies from ₹500. The code checks amount > 500. Pip correctly rejects the rule. The smallest useful test case is exactly ₹500. The next version could ask for that counterexample before revealing it.

### 05   Finish alone

Travel 60 km at 30 km/h and return at 60 km/h. The answer is 120 km divided by three hours, or 40 km/h. The first and final scores appear together, with a clear invitation to stop.

## A reason to come back

### A score that tells the truth

“First try” counts correct answers before in-game advice. “Final” counts the five submitted decisions. “Changed” counts actual switches. A player who accepted one bad suggestion and one good suggestion may finish with the same score. Show both explanations before the summary.

### A routine with an end

Suggest one cue, such as opening WitLap before the first AI query of the day. A completed lap ends after five cards. Sharing is optional and leaves out the answers. Keep the install button available. Avoid automated prompts, countdowns, loss messages and feeds.

### A realistic content limit

This pilot rotates 14 sets by local calendar day, anchored to the first saved lap. A missed day can skip a set. Everyone starts with the backpack. An unfinished lap can cross midnight. Once finished, today’s set is available. Scores stay in the same browser for up to 30 completions.

### A stronger return experiment

Try one short closer in a later version. “Next time, can you solve the same idea without Pip?” Only show it when a related item really is scheduled. Compare returns with the plain ending and watch for players who feel pressured.

> Honest scope | Finishing a familiar item again can reflect memory for that item. A different surface story with the same underlying rule is a more useful check.

## What the build contains

### Shipped in the web package

Vite compiles TypeScript, CSS and HTML into static files. The browser handles the questions, advice, scoring, stats and reset. Fonts, icons and original illustrations are bundled. A short entry animation introduces Pip. The three-step guide supports Skip, Close and reduced motion.

### Offline by design

A production service worker caches the game shell and question bank. A successful first online visit is necessary. The browser can evict storage, so the copy should promise local convenience only. The launch files require the web root of a dedicated HTTPS origin. The standalone HTML is a playtest copy.

### Prepared for Supabase

A migration and an Edge Function support a voluntary, adult-only email request after the lap. A challenge widget loads only when the visitor opens the enabled form. The default release has no email collection. Failed requests must remain visibly unsuccessful.

### Deliberately deferred

Do not add sign-in, payments, sync, live AI, a code runner, notifications or an extension to prove the first week. No separate FastAPI service is needed for the present workload. Each additional service creates another possible failure between a visitor and a first answer.

> Engineering rule | The full first lap should work when the mailing list, media host and every optional integration are unavailable.

## Privacy and future media

### Current data boundary

Answers and recent scores stay in browser storage. Clearing progress removes them, while cached artwork remains separate. Hosts may keep ordinary access logs. The app has no analytics SDK. Anyone with access to the same browser may see the recent scores. Do not ask players to enter private study material.

### When signup is enabled

The server checks the allowed origin, request size, explicit consent, email format and Cloudflare challenge, including hostname and action. Only a normalized address, request time and consent version belong in Supabase. A duplicate receives the same success response. No raw answers are attached.

### Before collecting real addresses

Verify the mailbox and publish the operator’s identity, purpose, retention, contact and removal process. Decide who may export data. Set rate limits and a cost alert. Delete unverified requests after a proposed 30 days. Confirm ownership before sending newsletters. Document withdrawals and test removals.

### When R2 earns a place

Keep the small current artwork with the app. Introduce R2 for an optional video or audio library once downloads affect load time. Put approved public media on a separate hostname, use versioned object names and set a storage budget. Keep private originals in a separate private bucket.

> Media policy | A video should have a poster, captions and a play button. No media request should be needed to answer a puzzle.

## Release checklist

### Tested during this build

The pilot was reviewed in Chromium at 320, 390, 768, 1,024 and 1,440 pixels. The mobile flow covered guide skip, saving a first answer, an offline reload, revision, rereading, numeric entry, completion, stats and clearing progress. The large orange headline was darkened after a contrast check.

### Automated coverage

Nineteen checks cover the 14 answer sets, variation, state changes and mock email-handler responses. A separate local PostgreSQL-compatible test applied the migration, tested denied access for anonymous and signed-in roles and checked duplicate handling. Hosted services require a separate test.

### Test on real phones before inviting users

On Android Chrome and iPhone Safari, select an answer, close the app, reopen it and change the decision. Check the keyboard, enlarged text, screen reader labels, reduced motion and back navigation. Install from the normal browser. Open again in airplane mode after an online visit.

### Test the release path

Use a slow connection and an in-app social browser. Then test a new deployment over an older cached lap. Confirm the same item and answer key survive the update. Check the canonical address, share preview and feedback destination independently.

> Stop launch if | A player loses a first answer, sees the wrong key, cannot reach the final action, or receives a false signup confirmation. Fix it and repeat the failed path.

## Domain and first inbox

### Keep the identity easy to say

Display WitLap everywhere. The supplied domain is playwithlap.tech. Read the address aloud, then ask five people to type it from memory. If people drop the “h” or type a different brand, use a direct profile link and QR code. Avoid another naming project until the test gives a reason.

### One real inbox

Use hello@playwithlap.tech with the sender name “Pushp from WitLap”. Point support@playwithlap.tech at the same inbox if aliases are available. Copy the exact mail records supplied by the email provider. Verify delivery, a reply and spam placement before adding the address to the build.

### Put the static build online

Confirm the domain has web hosting or use an existing HTTPS server. Back up any existing site. Extract only the hosting ZIP at the dedicated web root. The index and service worker must be at the top level. Never expose source files, environment variables or private credentials.

### Finish the public handoff

Set the support address and rebuild once the inbox works. With the default package, Feedback only copies a note. The share result points to the public domain, so wait until that address serves the app before sharing results.

> Rollback | Keep a copy of the last known working build. Restore the complete set of files together, reopen online and check an offline reload.

## Your first seven days

### Day 1   Watch five people start

Show the page once on their phone. Say “Try this as you normally would.” Let them choose their own first action. Time the first tap and the full lap. After the first review ask what Pip did and what made the answer right. Record exact moments of confusion.

### Day 2   Fix one obstacle

If two people hesitate at the same control, adjust that label or spacing. If anyone believes Pip is a live chatbot, make the disclosure clearer. Ask five fresh players to try the revision. Avoid training people to navigate the page.

### Days 3–4   Recruit one small group

Invite 20 adult students or developers through existing groups where participation is welcome. Tell them there are five questions and no account. Ask permission to follow up once, after seven days. Record an anonymous participant code, cohort date and recruitment channel.

### Days 5–7   Learn from the exits

Ask one finisher and one person who stopped what they expected to happen next. Record one quote each with permission. Check whether five minutes is accurate. If the typical session takes eight minutes, change the estimate or simplify a slow item.

> Budget the week | Use 5 hours for observation, 4 for fixes, 3 for content and 3 for recruitment and review. Day-seven retention can only be read after each group has had seven full days.

## How to judge a pilot

### Measure without tracking by default

Observe the first ten sessions with permission. For a longer volunteer pilot, ask on day eight for the dates of completed laps from My stats. Collect dates only. Do not send a reminder to play on day seven. Keep contact details separate. Unknown returns must stay visible in the report.

### Define the denominators first

Start rate is first answers divided by observed new visitors. Completion is five submitted answers divided by starters. D7 is the share of first-time finishers completing a lap exactly seven calendar days after their first completion. Include only cohorts that have reached that date.

### Decide what earns a second month

Aim for at least 8 of 10 observed players to start unaided and 7 to finish. For 100 mature first-time finishers, 15 confirmed D7 returns justify another small content cycle. With 10–14, improve one weak point. Below 10, pause acquisition if the data are sufficiently complete.

### Treat missing follow-ups honestly

For 100 eligible finishers, 12 confirmed returns and 25 unknowns give a range of 12% to 37%. That crosses the decision threshold. Resolve missing observations or repeat the pilot. A set of voluntary replies alone is a biased sample.

> Interpretation | These are founder-selected operating thresholds. They do not establish market demand, cognitive improvement or a causal effect.

## Study the actual decision

### The first useful product metric

When someone starts right and Pip is wrong, how often do they adopt Pip’s specific answer? Count only these opportunities in the denominator. If three of twelve such decisions switch to Pip’s wrong answer, report 3/12. A switch to another wrong option is a different error.

### Look at the reverse situation

When the player starts wrong and Pip is right, count how often the final answer becomes correct. Report that fraction separately. A person who always ignores advice can look excellent on the first measure and poor on the second. Use “no opportunities” for an empty denominator.

### What the current build can show

First, suggestion and final answers appear together during review. With permission, an observer can tally those decisions. Local history keeps summary scores only. The app cannot currently produce a central report. Multiple decisions by one player are related observations.

### How to test learning later

Prepare an unseen problem with the same rule three days later. Give no advice. Ask for the reason after the answer. Use comparable items, vary the order, record missing follow-ups and compare with an active practice group before claiming an effect. Separate research consent from the product pilot.

> Evidence boundary | Report what people did in these tasks. The earlier methods paper supplies a framework. This prototype supplies no trial results or clinical evidence.

## Publish puzzles, then listen

### Instagram   One playable idea

Use the existing backpack illustration. Open with “Up 20%. Down 20%. Back to the same price?” Pause before Pip appears. Let viewers commit. Show the changed base, then ask “Would you keep your answer if Pip disagreed?” Link to the live lap once the public URL works.

### X   A concrete test case

“Free delivery starts at ₹500. Your checkout checks amount > 500. Which one order would you test first?” Give the full explanation in the next post. Invite readers to try the daily decision. Avoid blaming AI for a scripted mistake.

### Reddit   A founder question

Where community rules allow it, disclose that you built WitLap. Share the puzzle and worked explanation in the post. Ask “At what point did you decide to trust the suggestion?” Include a link only when allowed. Never pretend to be an independent reviewer.

### Protect the pilot

People who saw the answer in a reel have prior exposure. Ask about this during observation. Keep those first-question results separate. An alternative entry post can use a different problem, such as a ₹500 item going up and down by 10%, which ends at ₹495.

> Choose one channel | Start with two posts and one conversation per week. Track invitations, observed starts and confirmed repeat use by source. A view is not a completed lap.

## When to charge

### Keep the daily lap free

If the return target holds, show repeat users one optional paid practice pack. A useful first pack would let them revisit percentage traps, test boundaries and explain a new example without Pip. Keep every daily explanation and saved score freely accessible.

### Test a small promise

Offer a one-time ₹149 practice pack only after the content exists. Show a sample, duration, delivery method, support and refund terms. Ask ten repeat users to try the offer. Three actual purchases would warrant a second small test. It would still say little about monthly renewal.

### The ₹10,000 monthly target

At ₹149 per month, 68 active subscriptions produce ₹10,132 gross monthly revenue. At hypothetical paid conversion of 2%, that requires 3,400 eligible active players. At 5%, it requires 1,360. These are scenarios. One-time sales cannot be counted as recurring revenue.

### Keep a cash record

Subtract refunds, transaction fees, taxes due, hosting, email, media and promotion before counting cash surplus. Track founder hours separately. Use the earlier ₹13,500 six-month ceiling only as a provisional limit. Record renewal prices for the domain and mailbox.

> Decision | Introduce recurring billing only when players use a second pack and there is a credible plan for new content every month. Measure renewals before buying traffic.

## What to build next

### Weeks 1–2   Stabilise the lap

Fix comprehension, accessibility and lost-progress issues. Assign stable IDs and versions to questions before editing active sets. Have a second solver check each answer. If early players return, prepare the next 14 days before the first rotation repeats.

### Weeks 3–4   Try one delayed card

Replace one solo item with a different story that uses an earlier rule. Give a person with no previous attempt a normal solo card. Compare the two problems in the explanation only after the second response. Keep the lap at five items.

### Month 2   Offer one deeper exercise

If repeat players ask for harder tasks, add a single optional ten-minute session. Start with reading and debugging. For example, ask for a failing input and a corrected condition. Use deterministic checks. Leave arbitrary code execution and automated essay grading out.

### Months 3–6   Follow the evidence

Test a paid pack if retention holds. Try the optional “What would you try first?” prompt in a mock chat box before building a browser extension. Provide an immediate skip, keep text local and measure how often it gets dismissed. Only consider an extension after repeated voluntary use.

> Kill switch | If people enjoy a reel but rarely finish a lap, simplify the first puzzle. If they finish once and disappear, test content and return value before adding another channel.

## Four next challenges

### Revisit the base   Day +3

A store raises a ₹500 price by 20%. It then takes ₹100 off. Type the final price. Answer ₹500, since ₹600 minus ₹100 equals ₹500. The point is to distinguish a fixed reduction from a percentage. Follow with “What if the discount were 20%?” The answer becomes ₹480.

### Read the exception   Day +4

“Orders placed before 3 pm ship today. Personalised orders always ship the next working day. Tara ordered an engraved pen at noon on Tuesday.” Hide the text. Treat engraving as personalisation. Does it ship on Tuesday? No. The exception overrides the cutoff.

### Find the smallest counterexample   Day +5

An app accepts passwords of at least eight characters. A reviewer approves the check length > 8. Ask for the shortest length that exposes the mismatch. Answer 8. Then ask the player to write the correct comparison. Keep this as a simple condition check.

### Make a plan   Optional deep practice

“You have two evenings to see if students would pay for a study planner.” Ask for one audience, one test and one stopping rule. After submission, offer an example and a self-check. A plan earns credit for being testable, regardless of whether it resembles the example.

> Editorial check | These are future drafts. Before release, have two people solve each one independently. Reject ambiguous rules, unexplained units and answer choices that reveal the key.

## Reading and implementation links

- [Buçinca, Malaya and Gajos  ·  2021](https://arxiv.org/abs/2102.09692) — An experiment with 199 participants motivates testing deliberate engagement with advice. Its results do not establish a benefit for WitLap.

- [Roediger and Karpicke  ·  2006](https://pubmed.ncbi.nlm.nih.gov/16507066/) — Retrieval practice and delayed retention of prose. Useful background for a later test with unseen examples.

- [MDN  ·  PWA installation](https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Making_PWAs_installable) — Manifest, browser differences and the conditions for installation.

- [Hostinger  ·  File Manager](https://www.hostinger.com/support/4548688-basic-actions-in-the-file-manager-in-hostinger/) — Check the document root and the file extraction flow for the chosen hosting plan.

- [Supabase  ·  Secure data access](https://supabase.com/docs/guides/database/secure-data) — Grants, policies and access boundaries for exposed tables.

- [Supabase  ·  Function secrets](https://supabase.com/docs/guides/functions/secrets) — Server environment variables and safe key placement.

- [Cloudflare  ·  Turnstile validation](https://developers.cloudflare.com/turnstile/get-started/server-side-validation/) — Server verification of a challenge token before accepting a signup.

- [Cloudflare  ·  R2 public buckets](https://developers.cloudflare.com/r2/buckets/public-buckets/) — Public delivery and custom domains for a future media library.
