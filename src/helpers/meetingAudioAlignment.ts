import type {
  MeetingFrameAlignmentSegment,
  MeetingRecordingEpochDto,
} from "../contracts/meetingRecording.js";

export interface AlignedAudioRange {
  fileStartFrame: number;
  frameCount: number;
  timelineStartFrame: number;
  rate: number;
  provenance:
    | { kind: "historical-anchored" }
    | {
        kind: "calibrated";
        segmentIndex: number;
        sourceGeneration: number;
        helperGeneration: string;
        sourceStartFrame: number;
        sourceEndFrame: number;
        uncertaintyFrames: number;
      };
}

/** The clock solver needs a probe span of 250 ms at 24 kHz. */
const MIN_CALIBRATION_FRAMES = 6_000;

function timelineFrameAt(segment: MeetingFrameAlignmentSegment, sourceFrame: number): number {
  return (
    segment.timelineStartFrame + Math.round((sourceFrame - segment.sourceStartFrame) * segment.rate)
  );
}

function uncertaintyFrames(segment: MeetingFrameAlignmentSegment): number {
  return Math.max(segment.uncertaintyStartFrames, segment.uncertaintyEndFrames) + 1;
}

/**
 * A new-capture epoch shorter than one calibration span, with no segment and no
 * anchor, can never get proven alignment (ADR-0010). It is left out of every mix.
 */
export function isUncalibratableEpochFragment(epoch: MeetingRecordingEpochDto): boolean {
  return (
    epoch.frameCount > 0 &&
    epoch.frameCount < MIN_CALIBRATION_FRAMES &&
    epoch.timelineStartFrame === null &&
    epoch.sourceGeneration !== null &&
    epoch.alignmentSegments.length === 0
  );
}

/**
 * Only proven coverage may enter a derived mix; source-local zero is never a timeline offset.
 * Audio without proven alignment is skipped, not guessed (ADR-0012). The result can have
 * gaps in file frames, and it is empty when no part of the epoch has proven alignment.
 */
export function alignedAudioRanges(epoch: MeetingRecordingEpochDto): AlignedAudioRange[] {
  if (!epoch.frameCount || isUncalibratableEpochFragment(epoch)) return [];

  if (
    epoch.timelineStartFrame !== null &&
    (epoch.sourceGeneration === null || epoch.alignmentSegments.length === 0)
  ) {
    return [
      {
        fileStartFrame: 0,
        frameCount: epoch.frameCount,
        timelineStartFrame: epoch.timelineStartFrame,
        rate: 1,
        provenance: { kind: "historical-anchored" },
      },
    ];
  }

  if (epoch.sourceStartFrame === null || epoch.sourceGeneration === null) return [];

  const segments = epoch.alignmentSegments
    .map((segment, order) => ({ segment, order }))
    .filter(
      ({ segment }) =>
        segment.sourceGeneration === epoch.sourceGeneration &&
        segment.uncertaintyStartFrames <= 600 &&
        segment.uncertaintyEndFrames <= 600 &&
        BigInt(segment.freshnessSourceNs) >= BigInt(segment.sampledSourceEndNs) &&
        BigInt(segment.freshnessSourceNs) - BigInt(segment.sampledSourceEndNs) <= 5_000_000_000n &&
        BigInt(segment.sourceStartNs) >= BigInt(segment.sampledSourceStartNs) - 5_000_000_000n &&
        BigInt(segment.sourceEndNs) <= BigInt(segment.sampledSourceEndNs) + 5_000_000_000n
    );

  // Keep input order for equal endpoints, as the previous selection did.
  const ordered = segments.sort(
    (a, b) => a.segment.sourceStartFrame - b.segment.sourceStartFrame || a.order - b.order
  );

  let nextSegment = 0;
  const result: AlignedAudioRange[] = [];
  const end = epoch.sourceStartFrame + epoch.frameCount;
  let cursor = epoch.sourceStartFrame;
  let previous: MeetingFrameAlignmentSegment | undefined;
  let timelineEnd = 0;

  while (cursor < end) {
    type Candidate = (typeof ordered)[number];

    let best: Candidate | undefined;

    // A calibration that covers the cursor but cannot prove continuity starts a new run.
    let fresh: Candidate | undefined;

    const better = (item: Candidate, current: Candidate | undefined) =>
      !current ||
      item.segment.sourceEndFrame > current.segment.sourceEndFrame ||
      (item.segment.sourceEndFrame === current.segment.sourceEndFrame &&
        item.order < current.order);

    // Once the furthest endpoint is reached, no earlier candidate can extend
    // coverage. Each segment therefore needs to be visited only once.
    while (nextSegment < ordered.length) {
      const candidate = ordered[nextSegment];

      if (candidate.segment.sourceStartFrame > cursor) break;
      nextSegment++;
      const item = candidate.segment;

      if (item.sourceEndFrame <= cursor) continue;

      if (
        // A restarted helper can continue this source when both calibrations
        // cover the join and agree there within their saved uncertainty.
        !previous ||
        previous.helperGeneration === item.helperGeneration ||
        (item.sourceStartFrame < cursor &&
          Math.abs(timelineFrameAt(previous, cursor) - timelineFrameAt(item, cursor)) <=
            uncertaintyFrames(previous) + uncertaintyFrames(item))
      ) {
        if (better(candidate, best)) best = candidate;
      } else if (better(candidate, fresh)) fresh = candidate;
    }

    if (!best && fresh) {
      best = fresh;
      previous = undefined;
    }

    if (!best) {
      // No calibration covers this frame. Skip to the next calibration start;
      // that segment places its audio by its own proven mapping.
      if (nextSegment >= ordered.length) break;
      cursor = ordered[nextSegment].segment.sourceStartFrame;
      previous = undefined;
      continue;
    }

    const segment = best.segment;
    const next = Math.min(end, segment.sourceEndFrame);

    // After a skip, a new calibration must not write over audio that is already placed.
    if (!previous) {
      const overlap = timelineEnd - timelineFrameAt(segment, cursor);

      if (overlap > 0) {
        cursor = Math.min(next, cursor + Math.ceil(overlap / segment.rate));

        if (cursor >= next) continue;
      }
    }

    previous = segment;
    result.push({
      fileStartFrame: cursor - epoch.sourceStartFrame,
      frameCount: next - cursor,
      timelineStartFrame: timelineFrameAt(segment, cursor),
      rate: segment.rate,
      provenance: {
        kind: "calibrated",
        segmentIndex: best.order,
        sourceGeneration: segment.sourceGeneration,
        helperGeneration: segment.helperGeneration,
        sourceStartFrame: segment.sourceStartFrame,
        sourceEndFrame: segment.sourceEndFrame,
        uncertaintyFrames: uncertaintyFrames(segment),
      },
    });
    cursor = next;
    timelineEnd = timelineFrameAt(segment, next);
  }

  return result;
}

/** Frames of the epoch that have no proven alignment and are left out of every mix. */
export function unalignedAudioFrames(epoch: MeetingRecordingEpochDto): number {
  return alignedAudioRanges(epoch).reduce(
    (remaining, range) => remaining - range.frameCount,
    epoch.frameCount
  );
}
