const test: typeof import("node:test") = require("node:test");

const assert: typeof import("node:assert/strict") = require("node:assert/strict");

const {
  laterCallStarts,
  separateSpeakersByCall,
}: typeof import("../../../../src/helpers/meetingCallSpeakers.ts") = require("../../../../src/helpers/meetingCallSpeakers.ts");

test("only a new Start/Stop group starts a new call", () => {
  assert.deepEqual(
    laterCallStarts([
      { groupId: "b", startSeconds: 30 },
      { groupId: "a", startSeconds: 0 },
      { groupId: "a", startSeconds: 10 },
      { groupId: "c", startSeconds: 50 },
    ]),
    [30, 50]
  );
  assert.deepEqual(laterCallStarts([{ groupId: "a", startSeconds: 0 }]), []);
});

test("speakers of later calls get the call number; the microphone keeps its label", () => {
  const segments = [
    { speaker: "system:Speaker 1", start: 1 },
    { speaker: "mic", start: 2 },
    { speaker: "system:Speaker 1", start: 31 },
    { speaker: "mic", start: 32 },
    { speaker: "system:Speaker 1", start: 51 },
  ];

  assert.deepEqual(
    separateSpeakersByCall(segments, [30, 50]).map((segment) => segment.speaker),
    ["system:Speaker 1", "mic", "system:Speaker 1 · call 2", "mic", "system:Speaker 1 · call 3"]
  );
  assert.equal(separateSpeakersByCall(segments, []), segments);
});
