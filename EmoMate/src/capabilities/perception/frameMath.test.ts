import {
  classLabel,
  faceToEmbedInput,
  faceToModelInput,
  frameBoxToUpright,
  frameToModelInput,
  isEmbeddableFace,
  nextEmotionFace,
  modelBoxToNorm,
  parseDetections,
  uprightSize,
  type FrameOrientation,
} from './frameMath';

// 3x2 BGRA buffer whose red channel holds the pixel id (row-major, ids 0..5),
// with 4 bytes of row padding to check bytesPerRow handling.
function makeBuffer(): { pixels: Uint8Array; bytesPerRow: number } {
  const w = 3;
  const h = 2;
  const bytesPerRow = w * 4 + 4;
  const pixels = new Uint8Array(bytesPerRow * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * bytesPerRow + x * 4;
      pixels[i] = 200; // B
      pixels[i + 1] = 100; // G
      pixels[i + 2] = y * w + x; // R = id
      pixels[i + 3] = 255;
    }
  }
  return { pixels, bytesPerRow };
}

/** Red channel of each output pixel, as rows */
function reds(out: Uint8Array, width: number, height: number): number[][] {
  const rows: number[][] = [];
  for (let y = 0; y < height; y++) {
    const row: number[] = [];
    for (let x = 0; x < width; x++) row.push(out[(y * width + x) * 3]);
    rows.push(row);
  }
  return rows;
}

function expectBox(
  actual: { x: number; y: number; width: number; height: number },
  expected: { x: number; y: number; width: number; height: number },
) {
  expect(actual.x).toBeCloseTo(expected.x);
  expect(actual.y).toBeCloseTo(expected.y);
  expect(actual.width).toBeCloseTo(expected.width);
  expect(actual.height).toBeCloseTo(expected.height);
}

describe('frameToModelInput', () => {
  it('copies an upright buffer and swaps BGRA to RGB', () => {
    const { pixels, bytesPerRow } = makeBuffer();
    // size 6 samples each of the 3 columns twice and each of the 2 rows three times
    const out = new Uint8Array(6 * 6 * 3);
    frameToModelInput(pixels, 3, 2, bytesPerRow, 'bgra', 'up', 6, out);
    expect(out[1]).toBe(100);
    expect(out[2]).toBe(200);
    const r = reds(out, 6, 6);
    expect(r[0]).toEqual([0, 0, 1, 1, 2, 2]);
    expect(r[5]).toEqual([3, 3, 4, 4, 5, 5]);
  });

  it("'right' (UIImage semantics): turns the buffer 90 degrees clockwise to upright", () => {
    // Upright picture is 2 wide x 3 tall; the stored left column becomes the upright top row,
    // read bottom to top: upright top-left is the stored bottom-left pixel (id 3).
    const { pixels, bytesPerRow } = makeBuffer();
    const out = new Uint8Array(6 * 6 * 3);
    frameToModelInput(pixels, 3, 2, bytesPerRow, 'bgra', 'right', 6, out);
    const r = reds(out, 6, 6);
    expect(r[0]).toEqual([3, 3, 3, 0, 0, 0]);
    expect(r[5]).toEqual([5, 5, 5, 2, 2, 2]);
  });

  it("'left' (UIImage semantics): turns the buffer 90 degrees counter-clockwise to upright", () => {
    // Upright top-left is the stored top-right pixel (id 2)
    const { pixels, bytesPerRow } = makeBuffer();
    const out = new Uint8Array(6 * 6 * 3);
    frameToModelInput(pixels, 3, 2, bytesPerRow, 'bgra', 'left', 6, out);
    const r = reds(out, 6, 6);
    expect(r[0]).toEqual([2, 2, 2, 5, 5, 5]);
    expect(r[5]).toEqual([0, 0, 0, 3, 3, 3]);
  });

  it('rotates 180 degrees for down', () => {
    const { pixels, bytesPerRow } = makeBuffer();
    // Size 2 on a 3x2 buffer samples columns 0 and 2
    const sq = new Uint8Array(2 * 2 * 3);
    frameToModelInput(pixels, 3, 2, bytesPerRow, 'bgra', 'down', 2, sq);
    expect(reds(sq, 2, 2)).toEqual([
      [5, 3],
      [2, 0],
    ]);
  });

  it('reads RGBA in order', () => {
    const pixels = new Uint8Array([10, 20, 30, 255]);
    const out = new Uint8Array(3);
    frameToModelInput(pixels, 1, 1, 4, 'rgba', 'up', 1, out);
    expect(Array.from(out)).toEqual([10, 20, 30]);
  });
});

describe('uprightSize', () => {
  it('swaps width and height for left/right', () => {
    expect(uprightSize(640, 480, 'right')).toEqual({ width: 480, height: 640 });
    expect(uprightSize(640, 480, 'left')).toEqual({ width: 480, height: 640 });
    expect(uprightSize(640, 480, 'down')).toEqual({ width: 640, height: 480 });
    expect(uprightSize(640, 480, 'up')).toEqual({ width: 640, height: 480 });
  });
});

describe('frameBoxToUpright', () => {
  // Raw MLKit bounds on a 1024x768 buffer: u spans 0.1..0.3, v spans 0.2..0.6
  const W = 1024;
  const H = 768;
  const raw = { x: 0.1 * W, y: 0.2 * H, width: 0.2 * W, height: 0.4 * H };

  it('up is the identity', () => {
    expectBox(frameBoxToUpright(raw, W, H, 'up'), { x: 0.1, y: 0.2, width: 0.2, height: 0.4 });
  });

  it('front (right): x = 1 - v, y = u, width and height swap', () => {
    // x range 1-0.6 .. 1-0.2 = 0.4..0.8, y range 0.1..0.3
    expectBox(frameBoxToUpright(raw, W, H, 'right'), { x: 0.4, y: 0.1, width: 0.4, height: 0.2 });
  });

  it('back (left): x = v, y = 1 - u, width and height swap', () => {
    // x range 0.2..0.6, y range 1-0.3 .. 1-0.1 = 0.7..0.9
    expectBox(frameBoxToUpright(raw, W, H, 'left'), { x: 0.2, y: 0.7, width: 0.4, height: 0.2 });
  });

  it('down rotates 180 degrees', () => {
    // x range 1-0.3 .. 1-0.1 = 0.7..0.9, y range 1-0.6 .. 1-0.2 = 0.4..0.8
    expectBox(frameBoxToUpright(raw, W, H, 'down'), { x: 0.7, y: 0.4, width: 0.2, height: 0.4 });
  });

  it('maps the measured front center the same way as the spike formula', () => {
    // Center (u, v) = (0.2, 0.4) -> upright center (1 - v, u) = (0.6, 0.2)
    const b = frameBoxToUpright(raw, W, H, 'right');
    expect(b.x + b.width / 2).toBeCloseTo(0.6);
    expect(b.y + b.height / 2).toBeCloseTo(0.2);
  });

  it('clips boxes that stick out of the frame', () => {
    const out = { x: -0.1 * W, y: 0.9 * H, width: 0.3 * W, height: 0.2 * H };
    // u -0.1..0.2 -> 0..0.2, v 0.9..1.1 -> 0.9..1
    expectBox(frameBoxToUpright(out, W, H, 'up'), { x: 0, y: 0.9, width: 0.2, height: 0.1 });
  });

  it('returns an empty box for an empty frame size', () => {
    expect(frameBoxToUpright(raw, 0, 0, 'up')).toEqual({ x: 0, y: 0, width: 0, height: 0 });
  });
});

describe('model input and face boxes share one orientation convention', () => {
  // A single marked pixel in a raw 8x6 buffer must land, after frameToModelInput, at the
  // normalized model-input position that frameBoxToUpright gives for the same raw point.
  const W = 8;
  const H = 6;
  const SIZE = 48;

  function markedCenter(x: number, y: number, orientation: FrameOrientation): { x: number; y: number } {
    const bytesPerRow = W * 4;
    const pixels = new Uint8Array(bytesPerRow * H);
    pixels[y * bytesPerRow + x * 4 + 2] = 255; // red, BGRA
    const out = new Uint8Array(SIZE * SIZE * 3);
    frameToModelInput(pixels, W, H, bytesPerRow, 'bgra', orientation, SIZE, out);
    let sx = 0;
    let sy = 0;
    let n = 0;
    for (let oy = 0; oy < SIZE; oy++) {
      for (let ox = 0; ox < SIZE; ox++) {
        if (out[(oy * SIZE + ox) * 3] === 255) {
          sx += (ox + 0.5) / SIZE;
          sy += (oy + 0.5) / SIZE;
          n++;
        }
      }
    }
    expect(n).toBeGreaterThan(0);
    return { x: sx / n, y: sy / n };
  }

  const orientations: FrameOrientation[] = ['up', 'right', 'down', 'left'];
  const points: Array<[number, number]> = [
    [1, 1],
    [6, 2],
    [2, 4],
  ];
  for (const orientation of orientations) {
    it(`agrees for '${orientation}'`, () => {
      for (const [x, y] of points) {
        const model = markedCenter(x, y, orientation);
        const box = frameBoxToUpright({ x, y, width: 1, height: 1 }, W, H, orientation);
        expect(model.x).toBeCloseTo(box.x + box.width / 2, 5);
        expect(model.y).toBeCloseTo(box.y + box.height / 2, 5);
      }
    });
  }
});

describe('modelBoxToNorm', () => {
  it('turns [ymin, xmin, ymax, xmax] into x/y/width/height', () => {
    expectBox(modelBoxToNorm([0.1, 0.2, 0.5, 0.6]), { x: 0.2, y: 0.1, width: 0.4, height: 0.4 });
  });

  it('clips to 0..1', () => {
    expectBox(modelBoxToNorm([-0.2, 0.8, 0.5, 1.3]), { x: 0.8, y: 0, width: 0.2, height: 0.5 });
  });
});

describe('parseDetections', () => {
  it('keeps detections above the score, best first, and respects count', () => {
    const boxes = new Float32Array([0, 0, 1, 1, 0.1, 0.2, 0.3, 0.4, 0, 0, 0.5, 0.5]);
    const classes = new Float32Array([0, 16, 46]);
    const scores = new Float32Array([0.4, 0.9, 0.8]);
    const result = parseDetections(boxes, classes, scores, 2, 0.3);
    expect(result.map((d) => d.classId)).toEqual([16, 0]);
    expect(Array.from(result[0].box)).toEqual([
      expect.closeTo(0.1),
      expect.closeTo(0.2),
      expect.closeTo(0.3),
      expect.closeTo(0.4),
    ]);
  });
});

describe('classLabel', () => {
  it('maps class ids to COCO names', () => {
    expect(classLabel(0)).toBe('person');
    expect(classLabel(46)).toBe('cup');
    expect(classLabel(76)).toBe('cell phone');
  });

  it('returns null for unused or out-of-range ids', () => {
    expect(classLabel(11)).toBeNull();
    expect(classLabel(-1)).toBeNull();
    expect(classLabel(500)).toBeNull();
  });
});

// w x h BGRA buffer with R = x, G = y, B = 7, and 8 bytes of row padding
function makeCoordBuffer(w: number, h: number): { pixels: Uint8Array; bytesPerRow: number } {
  const bytesPerRow = w * 4 + 8;
  const pixels = new Uint8Array(bytesPerRow * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * bytesPerRow + x * 4;
      pixels[i] = 7; // B
      pixels[i + 1] = y; // G
      pixels[i + 2] = x; // R
      pixels[i + 3] = 255;
    }
  }
  return { pixels, bytesPerRow };
}

/** RGB of output pixel (ox, oy) */
function at(out: Uint8Array, size: number, ox: number, oy: number): [number, number, number] {
  const i = (oy * size + ox) * 3;
  return [out[i], out[i + 1], out[i + 2]];
}

describe('faceToModelInput', () => {
  it("'up': the centre of a square crop is the face centre", () => {
    const { pixels, bytesPerRow } = makeCoordBuffer(40, 40);
    const out = new Uint8Array(10 * 10 * 3);
    faceToModelInput(pixels, 40, 40, bytesPerRow, 'bgra', 'up', { x: 10, y: 10, width: 10, height: 10 }, 10, out);
    expect(at(out, 10, 5, 5)).toEqual([15, 15, 7]);
    expect(at(out, 10, 0, 0)).toEqual([10, 10, 7]);
  });

  it("'up': a tall face gets a square crop with side = height", () => {
    const { pixels, bytesPerRow } = makeCoordBuffer(40, 40);
    const out = new Uint8Array(20 * 20 * 3);
    faceToModelInput(pixels, 40, 40, bytesPerRow, 'bgra', 'up', { x: 10, y: 5, width: 6, height: 20 }, 20, out);
    expect(at(out, 20, 0, 0)).toEqual([3, 5, 7]);
    expect(at(out, 20, 19, 19)).toEqual([22, 24, 7]);
  });

  it('clamps at the picture edge', () => {
    const { pixels, bytesPerRow } = makeCoordBuffer(40, 40);
    const out = new Uint8Array(10 * 10 * 3);
    faceToModelInput(pixels, 40, 40, bytesPerRow, 'bgra', 'up', { x: 0, y: 0, width: 10, height: 4 }, 10, out);
    expect(at(out, 10, 0, 0)).toEqual([0, 0, 7]);
    expect(at(out, 10, 9, 9)).toEqual([9, 6, 7]);
    expect(Array.from(out).every((v) => Number.isInteger(v) && v >= 0 && v <= 39)).toBe(true);
  });

  it('a face partly outside the picture keeps the crop centred on the MLKit box', () => {
    const { pixels, bytesPerRow } = makeCoordBuffer(40, 40);
    const out = new Uint8Array(20 * 20 * 3);
    // Box centre (0, 20), side 20: the left half of the crop repeats column 0
    faceToModelInput(pixels, 40, 40, bytesPerRow, 'bgra', 'up', { x: -10, y: 10, width: 20, height: 20 }, 20, out);
    expect(at(out, 20, 0, 10)).toEqual([0, 20, 7]);
    expect(at(out, 20, 9, 10)).toEqual([0, 20, 7]);
    expect(at(out, 20, 15, 10)).toEqual([5, 20, 7]);
    expect(at(out, 20, 19, 19)).toEqual([9, 29, 7]);
  });

  it('rgba channel order', () => {
    const { pixels, bytesPerRow } = makeCoordBuffer(40, 40);
    const out = new Uint8Array(10 * 10 * 3);
    faceToModelInput(pixels, 40, 40, bytesPerRow, 'rgba', 'up', { x: 10, y: 10, width: 10, height: 10 }, 10, out);
    expect(at(out, 10, 5, 5)).toEqual([7, 15, 15]);
  });

  it.each<FrameOrientation>(['right', 'left', 'down'])(
    "'%s': a whole-picture crop matches frameToModelInput",
    (orientation) => {
      const { pixels, bytesPerRow } = makeCoordBuffer(12, 12);
      const a = new Uint8Array(6 * 6 * 3);
      const b = new Uint8Array(6 * 6 * 3);
      frameToModelInput(pixels, 12, 12, bytesPerRow, 'bgra', orientation, 6, a);
      faceToModelInput(pixels, 12, 12, bytesPerRow, 'bgra', orientation, { x: 0, y: 0, width: 12, height: 12 }, 6, b);
      expect(Array.from(b)).toEqual(Array.from(a));
    }
  );
});

describe('nextEmotionFace', () => {
  it('rotates through the ids and wraps', () => {
    expect(nextEmotionFace([5, 2, 9], -1)).toBe(2);
    expect(nextEmotionFace([5, 2, 9], 2)).toBe(5);
    expect(nextEmotionFace([5, 2, 9], 9)).toBe(2);
    expect(nextEmotionFace([7], 7)).toBe(7);
    expect(nextEmotionFace([], 3)).toBe(-1);
  });
});

// --- Embedding crop (roll-aligned) ---

function greyFrame(w: number, h: number, value: number): Uint8Array {
  const pixels = new Uint8Array(w * h * 4);
  pixels.fill(value);
  return pixels;
}

const EMBED_BOX = (width: number) => ({ x: 0.3, y: 0.3, width, height: width });
const box = EMBED_BOX;

/**
 * 64x64 black frame with a bright 3x3 dot at 16 px right of the centre, the whole picture
 * rotated counter-clockwise on screen by `angleDeg` (what MLKit reports as a positive roll).
 * Sampled with the whole frame as the face box.
 */
function sampleDot(angleDeg: number, opts: { rollDeg?: number } = {}): Float32Array {
  const n = 64;
  const pixels = greyFrame(n, n, 0);
  const a = (angleDeg * Math.PI) / 180;
  const cx = Math.round(n / 2 + 16 * Math.cos(a));
  const cy = Math.round(n / 2 - 16 * Math.sin(a));
  for (let y = cy - 1; y <= cy + 1; y++) {
    for (let x = cx - 1; x <= cx + 1; x++) {
      const i = (y * n + x) * 4;
      pixels[i] = pixels[i + 1] = pixels[i + 2] = 255;
    }
  }
  const out = new Float32Array(16 * 16 * 3);
  faceToEmbedInput(pixels, n, n, n * 4, 'rgba', 'up', { x: 0, y: 0, width: n, height: n }, opts.rollDeg ?? 0, 16, out);
  return out;
}

/** Output pixel (x, y) of the brightest sample; the 3x3 dot is rounded to a source pixel, so compare within 1 */
function brightestXY(out: Float32Array): { x: number; y: number } {
  let best = 0;
  for (let i = 0; i < out.length; i += 3) if (out[i] > out[best]) best = i;
  return { x: (best / 3) % 16, y: Math.floor(best / 3 / 16) };
}

describe('faceToEmbedInput', () => {
  it('normalizes pixels to (v - 127.5) / 128', () => {
    // 4x4 grey frame (value 255), whole-frame face box, no roll
    const out = new Float32Array(2 * 2 * 3);
    faceToEmbedInput(greyFrame(4, 4, 255), 4, 4, 16, 'rgba', 'up', { x: 0, y: 0, width: 4, height: 4 }, 0, 2, out);
    expect([...out].every((v) => Math.abs(v - (255 - 127.5) / 128) < 1e-6)).toBe(true);
  });

  it('rolling the crop by the head roll puts a tilted feature back upright', () => {
    const upright = brightestXY(sampleDot(0));
    const rolled = brightestXY(sampleDot(20, { rollDeg: 20 }));
    expect(Math.abs(rolled.x - upright.x)).toBeLessThanOrEqual(1);
    expect(Math.abs(rolled.y - upright.y)).toBeLessThanOrEqual(1);
    // Without the roll the dot stays where the tilted face put it
    const tilted = brightestXY(sampleDot(40));
    expect(Math.abs(tilted.y - upright.y)).toBeGreaterThan(1);
    // Wrong sign does not align
    const wrong = brightestXY(sampleDot(40, { rollDeg: -40 }));
    expect(Math.abs(wrong.y - upright.y)).toBeGreaterThan(1);
  });
});

describe('isEmbeddableFace', () => {
  it('takes frontal faces of a usable size only', () => {
    expect(isEmbeddableFace({ box: box(0.3), yaw: 10 })).toBe(true);
    expect(isEmbeddableFace({ box: box(0.3), yaw: -30 })).toBe(true);
    expect(isEmbeddableFace({ box: box(0.3), yaw: 31 })).toBe(false);
    expect(isEmbeddableFace({ box: box(0.1), yaw: 0 })).toBe(false);
  });
});
