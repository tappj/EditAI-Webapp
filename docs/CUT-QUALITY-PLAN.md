# One-shot cut quality — November 29

## What must improve

The owner's original recording and supplied export are the regression case.
Personal recordings, transcripts, model answers, and source-specific cut labels
stay under ignored `outputs/quality-audit-2026-11-29`; none belongs in a public
fixture or production prompt. The original is 124.905 seconds; the supplied
export is 74.667 seconds. Duration alone is not a quality score.

The visible upload-progress label is removed; the percentage and its live
increments remain. The accessibility description still identifies the estimate.

## Findings and immediate changes

1. **Rejected-take tails survive transcript cuts.** The selector rejects words,
   but their acoustic endings can extend beyond ASR timestamps. The speech guard
   then protects those leftovers. Expand only the rejected take's edges using
   measured word bounds and associated speech regions. Keep neighboring spoken
   words, their acoustic boundaries, and independent ASR omissions protected.
   Never delete a fragment just because it has no caption or is short.
2. **Unavailable local analysis silently gives a looser result.** A completed
   detection with zero regions must be distinct from a detector that failed to
   load. Persist the real transcript, then require completed audio analysis before
   automatic selection. Failure uses the saved-task retry flow, without a second
   paid transcription. Captions-only work is not gated on automatic-cut quality.
3. **Fresh model runs vary.** Managed editorial calls now request temperature zero
   in the private service, including review and bounded recovery. Personal-model
   parameters stay unchanged. Existing completed job checkpoints still return
   their exact accepted result, without new inference. This reduces sampling
   variability; it cannot promise deterministic provider execution.

## Measured iterations

Three fresh genuine Publik runs reused the original 314-word Chirp transcript;
no new paid ASR job was started. Before the boundary change, two runs produced
66.693 seconds and a third 67.653 seconds, keeping an additional repeated word.
The same plans replayed through the boundary fix produced 65.550, 65.550 and
66.510 seconds. Four of five sub-0.3-second fragments disappeared in every replay.
The source words, IDs, timestamps and order remained unchanged. This measures the
boundary change separately from model decisions.

Three additional genuine runs through the local private-service candidate with
temperature zero all selected the same source words and produced 65.550 seconds.
Each used real managed fast selection and smart review. Real serving-model
headers and request status are recorded privately; no provider response or
authentication was replaced. These are six real selection runs, not six fixture
tests. The private candidate was exercised locally without deploying it.

This is **not yet proof of completely clean one-shot output**. Three wordless
regions still survive in the candidate, including one under 0.3 seconds. Local
independent ASR produced uncertain text for some short sounds, while an evaluated
sound-event classifier disagreed with the speech detector. Neither uncertain ASR
text nor an animal/noise prediction authorizes cutting possible human speech.
The clearest classified cough in the original is already outside the selected
take; that does not demonstrate removal of every cough in other recordings.

## Remaining acoustic work and release gate

The owner has identified the two primary ambiguous sound groups as direct
microphone wind followed by coughing, and throat-clearing followed by direct
microphone wind. They are now confirmed unwanted-noise regression cases, not
unresolved creator intent. Exact component onsets/offsets were not supplied.
Personal timestamps and source identity remain in the ignored evaluation corpus.

This recording is **regression-only and ineligible for training**. Any future
training or threshold selection must use a separate corpus with multiple
recordings, speakers, microphones, rooms, and examples of each event type.
Split by recording/speaker/session before augmentation; shifts, gain changes,
chunks, and repeat model runs of one recording all belong to the same group.
They never count as independent examples or independent held-out validation.
Do not select model thresholds against this one recording's failing probes.

1. Label the remaining source events by listening to their original context:
   microphone wind/turbulence, cough/throat clear, breath, failed speech, valid
   quiet word, intentional pause, or uncertain. Preserve the owner's confirmed
   identities and annotate component boundaries without inventing precision.
   Record source ranges and corrected keep/remove decisions in the private
   evaluation corpus. Keep complete recordings together in one split.
2. Evaluate an explicit microphone-wind/cough/throat-clear classifier against those labels and
   other recordings. VAD answers “speech-like activity,” not “keep this sound.”
   Include speech plosives, laughter, breaths, short replies, music, room noise,
   low gain, and overlapping speech as negative/safety cases. Do not turn VAD
   threshold changes into a cough classifier.
3. Recover/align genuinely omitted speech before asking the text selector to
   adjudicate a failed take. Bound any extra transcription jobs, persist their
   IDs and accepted words, and reuse them on retry. A classifier must abstain
   on overlap or uncertainty; never trim unique speech to improve a noise score.
4. Evaluate the final rendered joins, not just JSON decisions. Inspect residual
   coughs, isolated phonetic tails, measurable pauses, clipped onsets/endings,
   negation, and semantic continuity. Run the same fixed input repeatedly and
   compare selected source-word IDs and source intervals.
5. Release only after all known labeled unwanted events are removed on this case,
   all labeled valid speech survives, repeated-run safety checks pass, and held-out
   recordings show no regression. Pass web/desktop builds, native contracts and
   fresh Chromium/WebKit tests as well. Existing tests do not establish physical
   iPhone acceptance or general cough-classification accuracy.

## Actual fine-tuning

Prompt edits and regression tests do not train model weights. No weights were
trained in this change. Build the labeled original-to-corrected dataset first,
with train/validation/test splits by recording and speaker. Use a supported
training service/model or a local acoustic classifier; the current documented
Publik integration supplies inference, not a fine-tuning workflow. Keep the
held-out set out of prompts and training. Promote a trained candidate only when
it outperforms the baseline on unwanted-event recall **and** speech preservation.
One recording cannot establish that a trained detector generalizes.

### Local throat-clear classifier

Audio analysis version 9 adds a small trained classifier on top of frozen YAMNet
scores. The fitting sources are seven Freesound throat-clear recordings
(240374, 323510, 532425, 565866, 822496, 842385, 854748) and four independent
speech recordings (567110, 752370, 805913, 853187). Training assigns weight by
recording. Window placements from the same recording stay together during
leave-one-recording-out checks. The pinned ONNX conversion and license are
listed in THIRD_PARTY_NOTICES.md.

The app scores short acoustically isolated sounds outside protected transcript
timings. Two of three window placements must agree before the edit removes a
sound. The detector abstains when an event touches timed speech or inference
fails. Sample 4 and its seven owner-marked events were excluded from fitting.
These examples validate the local Sample 4 acceptance case. Broader testing
across microphones, speakers, music, breath, dialogue, and omitted utterances
remains necessary before treating this classifier as ready for release.

## Verification and review artifact

The candidate was rendered using the actual desktop NativeVideo/FFmpeg pipeline,
not an invented export. The 720×1280 H.264/AAC review is 65.567 seconds after frame
rounding, versus the 65.550-second source timeline. It is saved privately at
`outputs/quality-audit-2026-11-29/candidate-review.mp4` and still needs acoustic
review; it is not a certified final edit. At the same -35 dB, 0.18-second detection
settings, the supplied export has seven detected quiet runs of at least 0.5 seconds
and the candidate has none. The longest detected run falls from 1.098 to 0.390
seconds. These measurements do not classify coughs or prove semantic quality.

The second saved real recording retains every previously selected word, its
20.235-second first-cut timeline, and all original word IDs after local reanalysis.
The 207 ms generated “No.” test survives normal, 0.1× and 0.01× audio gain with
the actual packaged detector, without external requests. This is a speech-safety
check, not evidence that all short/quiet speech is detected.

Typecheck, 128 unit tests, 37 desktop contracts, shared web/desktop builds and
public-boundary checks pass. Three focused browser cases pass in Chromium and
WebKit on a freshly started production build: live percentage increments with
the visible label removed, detector-failure/retry with saved transcription, and
captions-stage rendering. Authentication/provider boundaries in those browser
tests are fixtures; the six provider experiments above are separately genuine.

`node scripts/audit-cut-quality.mjs <saved-run.json> [more-runs.json ...]`
provides a repeatable offline comparison of selected word IDs, source intervals,
short fragments and unanchored regions. It never submits provider requests or
deletes audio. Private provider changes are a locally verified candidate, not an
update to the hosted AI gateway used by normal local development.

## Follow-up after owner noise labels

The offline audit now accepts `--labels <point-probes.json>`. It checks that the
labels match the original source IDs, maps every retained occurrence through
timeline speed/repetition to output time, and exits with status 2 if any known
unwanted-noise probe survives. It never generates cuts. Point probes do not claim
precise event boundaries, complete event coverage, or overall speech safety.
Two source-matched owner-confirmed noise probes survive in each of the three
saved lower-variance candidates. That is an explicit known failure, regardless
of the improved duration or silence statistics above.

An additional frozen pretrained sound-classifier diagnostic tested the two
isolated noise crops and a timed-speech crop from the second recording at two
gains and two window positions. These are twelve transformations from only two
recordings, with the positive noises all from one recording. Wind/cough category
scores on the residual crops remain low, and the first crop's peak speech score
changes from approximately 0.73 to 0.02 after a 0.24-second shift. Whole-recording
windows can also include neighboring speech, so the isolated-crop check was
performed separately. This shows window/context sensitivity on these examples;
it does not establish general accuracy or support fitting a deletion threshold.
No weights, classifier thresholds, production prompts, or production cutting
rules were changed in response to these timestamps.

The owner labels, media fingerprint, frozen scores, and failing reports are
under ignored `outputs/quality-audit-2026-11-29/owner-labels`. Typecheck and all
130 unit tests pass, including source-mismatch rejection, retiming/repetition,
exclusive segment ends, and read-only behavior for the evaluation probes.

## Why one run can differ from another

Fresh generation can choose different takes; Publik tiers may change serving
models; different transcripts/timing change the input; acoustic initialization
can fail; and validation can reject an optional refinement. Saved-job recovery
is different: it intentionally reuses completed accepted stages. Record media
identity, transcript/word IDs, policy/audio version, actual provider/model,
stage outcomes, and final intervals when comparing experiments.

References: [Publik tiers and actual-model headers](https://publikhq.com/developers),
[generation reproducibility limits](https://developers.openai.com/cookbook/examples/reproducible_outputs_with_the_seed_parameter).

## Follow-up on the latest batch export

The supplied 77.4-second export retained a separated quantifier, a shorter
delivery immediately before its extended replacement, a repeated connector, and
two abandoned conditional launches. It also spliced the beginning of a repeated
comparison to the end of the complete delivery. The caption track had gaps over
the duplicate and part of the valid delivery. Audio correlation, sampled video
frames, local ASR, and OCR of the visible captions were used to locate the
issues. Source-specific evidence stays in the ignored audit directory.

The local selection pipeline now checks consecutive retained launches from the
end toward the start, so a removed take cannot become replacement evidence for
another cut. Exact long-prefix matches and short interrupted grammatical leads
require continuous retained replacement words. An approximate clipped syllable
requires evidence of another rejected launch. Intentional count-up jokes and
speaker changes remain protected. The stitched-take check requires a matching
long prefix and shared continuation in the original before it switches to one
complete delivery. The audio pass removes a short island containing only the
tail of a rejected word plus adjacent quiet audio, while separately detected
speech still protects the island.

The native offline replay uses the previous genuine timed transcript and
reconstructs the supplied selection from its audio and frames. The replay
produced a 64.3-second H.264/AAC video with 15 retained segments, no segment
shorter than 1.87 seconds and 42 generated caption cues. Independent local ASR
confirmed one coherent version of the repeated lines in the rendered audio.
The replay did not involve a fresh model response. The genuine local desktop
session was at sign-in, so no new paid provider request was made. Prompt
instructions and selection checks changed. Model weights were not trained.

## Signed-in one-shot follow-up

The first live upload showed that the same source could receive a transcript
with omitted speech and timestamps that covered silence. Cut selection could
not compare the omitted launches, and the local audio pass correctly protected
them while their identity was unknown. A bounded recovery pass now sends small
candidate speech islands for recognition before automatic cut selection.
Allowance for actual recognition is separate from edit planning, and reads of
accepted alignment sections reuse cached results. Resumed sources rebuild audio
evidence when earlier checkpoints predate the current analysis.

The audio pass uses measured onsets and endings to distinguish padded
timestamps from speech. It preserves a retained syllable where separate voiced
regions establish a safer join. The existing non-speech classifier can score a
short independently bounded island outside timed words. That path requires
agreement across all three placements and keeps the same fitted threshold.
A short retained ending can borrow verified quiet from the end of the source.

The verified live local run used the original recording with Auto Cut and Add
Captions selected and one Send. The saved timeline was reopened only to export
after a separate optional source-backup warning. The original recording and
timeline were not changed between Send and export. The actual 1080 × 1920
H.264/AAC export is 66.033 seconds with 15 clips and 43 burned-in caption
cues. The shortest timeline clip is 1.59 seconds. Both owner-confirmed noise
probes are outside the retained timeline. Independent local recognition and
caption frame checks confirm that the previously repeated lines and false
starts are gone. At -35 dB the longest detected quiet run is 0.475 seconds.
The private store lacked space for another copy of the source. A non-JSON
backup rejection now reports that the original remains available locally.
