# WitLap · practice reports

This guide supersedes the report, data and test sections in the original planning memo. The pilot has 14 five-question sets. It does not have a clinical or cognitive screening function.

## What changed

- Complete the five questions to see an expandable correction sheet and a short message. One change that helped and one that hurt should be visible even when the score is unchanged. Confetti runs once on the transition unless reduced motion is enabled.
- Use My stats to open a previous lap. Each new entry stores a pack number, local day and first and final answers including any passage reread. The older client retained only totals for past laps. This build never fills in missing answers. The current completed lap can be recovered when its lines still exist.
- The focus round is optional and separately scored. A player can start from My stats or the report. At most one completed round attaches to each lap. With four practice shapes, show the explicit action and let the player choose with no timer. During the measured round the player waits without pressing for a diamond. An interrupted round may be restarted. The total for five puzzles is always independent.
- PDF generation runs on the device with jsPDF and embedded DM Sans. There is a summary, a worked review, an unscored follow-up with a key, a focus section and 14 clickable sources. Download again after adding a focus result. A saved file is independent of browser storage. Only the first and final score and a public URL enter the share action.
- Meet Pip opens a 21-second user-initiated introduction with spoken English, open captions, transcript and skip action. The hosted video is excluded from service worker precaching. The three-step guide remains available without video. The standalone HTML embeds the MP4 for local playback.

## Maintain honest interpretation

The source list and evidence notes are in src/evidence.ts. The report logic is in src/report.ts and src/pdf.ts. Use the references as design rationale. A correct puzzle answer follows by calculation, logic or a stated rule. A research citation does not establish that a particular puzzle diagnoses, protects or improves anyone's health. The ebook supplies scenarios, not external proof. Keep the wording of the 14 sets and keys stable for old reports. Add an explicit version to new decks and preserve old decks before replacing questions.

Focus taps count only once per one-second window, including its final 200 ms blank interval. Each half contains a shuffled 24 circles and six diamonds. Missed circles plus circle taps must equal 48. Diamond taps plus correct waits must equal 12. Page hiding or cue timing more than 150 ms behind schedule invalidates the round. The tolerance is an engineering choice. Task strategy and device differences affect the counts. A difference between halves is not an attention-span estimate. The game collects no sleep, mood or symptom information.

## Next evidence work

1. Have two independent reviewers solve all questions without the answer keys. Resolve ambiguous wording before broad release. Test the warm-up on a range of phones with touch, keyboard, accessibility settings and several levels of text zoom.
2. Ask adult volunteers to explain the summary in their own words. Record whether any think it is an IQ, attention-span or health score. Remove misleading language before expanding.
3. Add one new unaided problem three days after a related item, with the same rule and different surface story. Save the first response before giving feedback. A secondary comparison at seven days should use another unseen item. Label repeated content clearly.
4. Before any efficacy claim, obtain appropriate ethics and qualified research input, pilot reliability and device effects, specify primary outcomes, missing-data rules, sample size and an active comparison group in advance. Check whether effects extend beyond the trained task. Publish uncertainty, negative results and limitations.
5. Keep pilot observations separate from the voluntary mailing list. Research participation should have its own purpose, explicit consent, withdrawal route, retention and deletion process. Do not infer health status for advertising or premium purchase prompts.

## Production checks

Run npm ci, npm run check and node tools/preview.mjs from the project root. Verify the public share URL and hosting before rollout. The worker activates a complete build on the next navigation and retains the previous hashed assets for a tab still running an old PDF module. Check that static hosting serves JavaScript, MP4 and range requests. Use the standalone HTML when in-app viewers restrict video or downloads.
