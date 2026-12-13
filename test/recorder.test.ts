import { afterEach, expect, it, vi } from "vitest";
import { createRecorder } from "../public/recorder.js";

afterEach(() => vi.unstubAllGlobals());

it("releases a microphone granted after cancellation without stopping a newer recording", async () => {
  let grantOldMic!: (stream: MediaStream) => void;
  const stopOldMic = vi.fn();
  const stopNewMic = vi.fn();
  const oldStream = { getTracks: () => [{ stop: stopOldMic }] } as unknown as MediaStream;
  const newStream = { getTracks: () => [{ stop: stopNewMic }] } as unknown as MediaStream;
  const getUserMedia = vi.fn()
    .mockImplementationOnce(() => new Promise<MediaStream>((resolve) => { grantOldMic = resolve; }))
    .mockResolvedValueOnce(newStream);
  vi.stubGlobal("navigator", { mediaDevices: { getUserMedia } });
  vi.stubGlobal("AudioContext", class {
    sampleRate = 16000;
    audioWorklet = { addModule: async () => {} };
    createMediaStreamSource() { return { connect: (node: AudioNode) => node }; }
    createGain() { return { gain: { value: 1 }, connect() {} }; }
    async close() {}
  });
  vi.stubGlobal("AudioWorkletNode", class {
    port = {};
    connect(node: AudioNode) { return node; }
  });

  const recorder = createRecorder();
  const canceled = recorder.start(vi.fn(), vi.fn());
  recorder.cancel();
  await recorder.start(vi.fn(), vi.fn());
  grantOldMic(oldStream);
  await canceled;

  expect(stopOldMic).toHaveBeenCalledOnce();
  expect(stopNewMic).not.toHaveBeenCalled();
  recorder.stop();
  expect(stopNewMic).toHaveBeenCalledOnce();
});

it("sends interim audio and the finished phrase of one phrase under the same id", async () => {
  let node: any;
  vi.stubGlobal("navigator", { mediaDevices: { getUserMedia: vi.fn(async () => ({ getTracks: () => [] })) } });
  vi.stubGlobal("AudioContext", class {
    sampleRate = 16000;
    audioWorklet = { addModule: async () => {} };
    createMediaStreamSource() { return { connect: (n: any) => n }; }
    createGain() { return { gain: { value: 1 }, connect() {} }; }
    async close() {}
  });
  vi.stubGlobal("AudioWorkletNode", class {
    port: any = {};
    constructor() { node = this; }
    connect(n: any) { return n; }
  });
  const speech = (msLen: number) => {
    const a = new Float32Array(16 * msLen);
    for (let i = 0; i < a.length; i++) a[i] = 0.3 * Math.sin(i / 5);
    return a;
  };
  const silence = (msLen: number) => new Float32Array(16 * msLen).fill(0.001);
  const send = (a: Float32Array) => { for (let i = 0; i < a.length; i += 128) node.port.onmessage({ data: a.slice(i, i + 128) }); };

  const onPhrase = vi.fn();
  const onPartial = vi.fn();
  const recorder = createRecorder();
  await recorder.start(onPhrase, vi.fn(), onPartial);
  send(speech(1300));
  send(silence(700));
  send(speech(1300));
  expect(onPartial.mock.calls.map((c) => c[1])).toEqual([1, 2]);
  expect(onPhrase.mock.calls.map((c) => c[1])).toEqual([1]);
  expect(onPartial.mock.calls[0][0]).toBeInstanceOf(Uint8Array);
  recorder.cancel();
});
