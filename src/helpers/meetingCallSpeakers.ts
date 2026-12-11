// One provider request covers all audio parts of a run. The provider clusters
// speakers over the whole joined file, so two people from different calls
// (different Start/Stop groups) can get the same label. Speakers in different
// calls are different speakers: the labels of each later call get the call
// number. Pause/Resume parts of one call keep their shared labels. The local
// microphone is one person in all calls and keeps its label.

interface SpeakerSegment {
  speaker?: string;
  start: number;
}

/** Joined-timeline start of each call after the first, in seconds, ascending. */
export function laterCallStarts(
  parts: Array<{ groupId: string | null; startSeconds: number }>
): number[] {
  const starts: number[] = [];
  let previousGroup: string | null | undefined;

  for (const part of [...parts].sort((a, b) => a.startSeconds - b.startSeconds)) {
    if (previousGroup !== undefined && part.groupId !== previousGroup)
      starts.push(part.startSeconds);
    previousGroup = part.groupId;
  }

  return starts;
}

export function separateSpeakersByCall<T extends SpeakerSegment>(
  segments: T[],
  callStarts: number[]
): T[] {
  if (!callStarts.length) return segments;

  return segments.map((segment) => {
    if (!segment.speaker || segment.speaker === "mic") return segment;
    const call = callStarts.filter((start) => segment.start >= start).length;

    return call ? { ...segment, speaker: `${segment.speaker} · call ${call + 1}` } : segment;
  });
}
