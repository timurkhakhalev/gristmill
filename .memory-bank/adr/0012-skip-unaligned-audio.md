# ADR-0012: Skip audio without proven alignment instead of failing the part

Status: Accepted. Supersedes the part rule of ADR-0010
Date: 2026-12-03
Decided by: Timur Khakhalev

## Context

Preparation for ASR, playback and export puts each source frame on the common timeline only through a proven clock mapping ([recording processing](../architecture/recording-processing.md#clock-alignment)). Before this decision, one source interval without a mapping made the full part unusable. Processing then failed with `audio-alignment-unavailable`, and the call had no transcript.

Each new clock edge case caused the same failure: a startup fragment ([ADR-0010](0010-uncalibratable-epoch-fragments.md)), a coverage gap, or a helper restart after a system audio restart. On saved recordings, the unaligned audio was 5 to 100 ms per epoch, but the full call was lost.

## Decision

- `alignedAudioRanges` does not fail on unproven audio. It skips an interval without a calibration and continues at the next calibration start. An epoch without any proven interval has no ranges.
- A calibration that covers the cursor but cannot prove continuity with the previous one (for example, a different helper generation that does not agree at the join) starts a new run. It places its audio by its own mapping. It never writes over audio that an earlier range of the epoch already placed; the overlap is cut from its start.
- A part is unusable only when a source has audio and no epoch of that source has a proven range. This replaces the fragment-only rule of ADR-0010.
- The resampler gets one input for each contiguous run of file frames. The mixer decodes the epoch file one time and cuts each run from the decoded file. The native helper does not change.
- Processing logs the skipped duration for each part and source.
- No new alignment is guessed. Skipped audio stays in the original file, and the timeline has silence at its place.

## Alternatives considered

- Interpolate the position of a gap from the calibrations on both sides. Rejected: a clock jump inside the gap would put the audio at a wrong position without any signal.
- Support input gaps in the native resampler. Rejected for now: it needs a rebuild of the pinned FFmpeg build, and the TypeScript cut gives the same output.
- Fix each clock edge case separately and keep the strict rule. Rejected: each unknown case loses the full call until a new fix is released.

## Consequences

- The ASR result does not include skipped audio. A part fails only when a full source has no proven audio.
- Mixed preparation, source export and ASR use the same partial coverage.
- The UI does not show the skipped duration yet. The debug log has it.
- Tests: `meetingAudioAlignment`, `meetingAudioAlignmentPerformance`, `meetingResamplerMapping`, `meetingAudioComposition`, `meetingSourceExportAlignment`, `meetingAlignmentPersistence`.
