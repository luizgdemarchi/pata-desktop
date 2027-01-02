import { afterEach, expect, it, vi } from "vitest";
// @ts-expect-error CommonJS runtime module.
import { createDelta } from "../../desktop/feedback-delta.cjs";
// @ts-expect-error Exercise the actual privacy boundary before delta encoding.
import { redact } from "../../desktop/privacy.cjs";

afterEach(() => { vi.useRealTimers(); });

// Fake only the codec. Keep a PNG header with dimensions followed by the
// four-byte pixels so the tests can inspect the exact output of both stages.
function encode(width: number, height: number, pixels: Buffer) {
  const header = Buffer.alloc(24);
  header.write("89504e470d0a1a0a0000000d49484452", "hex");
  header.writeUInt32BE(width, 16);
  header.writeUInt32BE(height, 20);
  return Buffer.concat([header, pixels]);
}

function fixture() {
  vi.useFakeTimers();
  const nativeImage = {
    createFromBuffer: vi.fn((bytes: Buffer) => ({
      isEmpty: () => false,
      getSize: () => ({ width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) }),
      toBitmap: () => bytes.subarray(24),
    })),
    createFromBitmap: vi.fn((pixels: Buffer, size: { width: number; height: number }) => ({
      isEmpty: () => false, toPNG: () => encode(size.width, size.height, pixels),
    })),
  };
  const frames = createDelta(nativeImage);
  function capture(changed: number[] = [], view = 1, width = 4) {
    const pixels = Buffer.alloc(width * 4 * 4, 25);
    for (const i of changed) pixels.fill(99, i * 4, i * 4 + 4);
    const data = encode(width, 4, pixels).toString("base64");
    const raw = { view, notes: ["view " + view], details: "private", image: { mimeType: "image/png", data } };
    return redact(raw, { nativeImage, strict: true, regions: [{ x: 25, y: 25, width: 25, height: 25 }] });
  }
  return { frames, capture, nativeImage, session: {} };
}

it("compares masked pixels only and keeps the new view even without an image", () => {
  const { frames, capture, session } = fixture();
  const first = capture();
  expect(frames.delta(first, session)).toBe(first);
  const result = frames.delta(capture([5], 2), session);
  expect(result).toEqual({ view: 2, notes: ["view 2", expect.stringContaining("ocultos"), expect.stringContaining("Sem alterações")] });
});

it("returns the tight rectangle, origin and full dimensions, with the hidden pixel still completely opaque", () => {
  const { frames, capture, session } = fixture();
  frames.delta(capture(), session);
  const { view, image, notes } = frames.delta(capture([4, 5, 10], 3), session);
  expect(view).toBe(3);
  expect(notes.at(-1)).toContain("3×2 px em x=0, y=1");
  expect(notes.at(-1)).toContain("4×4 px");
  expect(notes.at(-1)).toContain("canto superior esquerdo");
  const pixels = Buffer.from(image.data, "base64").subarray(24);
  expect(pixels).toEqual(Buffer.concat([Buffer.alloc(4, 99), Buffer.from([0, 0, 0, 255]),
    Buffer.alloc(12, 25), Buffer.alloc(4, 99)]));
  expect(frames.delta(capture([4, 5, 10, 15], 4), session).notes.at(-1)).toContain("1×1 px em x=3, y=3");
});

it("requires stable object identity, releases inactive frames and refreshes after ten captures or a reset", () => {
  const { frames, capture, session } = fixture();
  const image = capture();
  for (const token of [session, {}, session, undefined, undefined, "shared", "shared", session]) {
    expect(frames.delta(image, token)).toBe(image);
  }
  for (let i = 0; i < 9; i++) expect(frames.delta(image, session)).not.toBe(image);
  expect(frames.delta(image, session)).toBe(image);
  vi.advanceTimersByTime(30000);
  expect(frames.delta(image, session)).toBe(image);
  frames.reset();
  expect(frames.delta(image, session)).toBe(image);
  frames.reset();
  expect(vi.getTimerCount()).toBe(0);
});

it("keeps the same baseline across text-only action replies without extending its lifetime", () => {
  const { frames, capture, session } = fixture();
  const image = capture();
  const ack = { notes: ["Ação enviada."] };
  frames.delta(image, session);
  expect(frames.delta(ack, session)).toBe(ack);
  expect(frames.delta(image, session)).not.toBe(image);
  vi.advanceTimersByTime(20000);
  frames.delta(ack, session);
  vi.advanceTimersByTime(10000);
  expect(frames.delta(image, session)).toBe(image);
});

it("safely reverts to the filtered full frame on resize, large updates, failures or codec errors", () => {
  const { frames, capture, session, nativeImage } = fixture();
  const base = capture(), resized = capture([], 2, 8), large = capture([0, 15]), tiny = capture([1]);
  const denial = redact({ ...base, image: {} }, { strict: true });
  for (const reply of [base, resized, base, large, base, denial, base]) {
    expect(frames.delta(reply, session)).toBe(reply);
  }
  nativeImage.createFromBitmap.mockImplementationOnce(() => { throw Error("private"); });
  expect(frames.delta(tiny, session)).toBe(tiny);
  expect(frames.delta(tiny, session)).toBe(tiny);
  const oversized = encode(99999, 99999, Buffer.alloc(0)).toString("base64");
  const invalid = { ...base, image: { ...base.image, data: oversized } };
  nativeImage.createFromBuffer.mockClear();
  expect(frames.delta(invalid, session)).toBe(invalid);
  expect(nativeImage.createFromBuffer).not.toHaveBeenCalled();
  expect(frames.delta(tiny, session)).toBe(tiny);
});
