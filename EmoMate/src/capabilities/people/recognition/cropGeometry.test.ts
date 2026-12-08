import { clampSquare, faceCutByEdge, rotatedPoint } from './cropGeometry';

describe('clampSquare', () => {
  it('returns the square around a center inside the image', () => {
    expect(clampSquare(50, 50, 20, 100, 100)).toEqual({ x0: 30, y0: 30, x1: 70, y1: 70 });
  });

  it('clamps at the image edges', () => {
    expect(clampSquare(10, 95, 20, 100, 100)).toEqual({ x0: 0, y0: 75, x1: 30, y1: 100 });
  });

  it('gives null when what is left is too small', () => {
    expect(clampSquare(2, 2, 10, 100, 100)).toBeNull();
  });
});

describe('rotatedPoint', () => {
  it('keeps a point in place at 0 degrees', () => {
    expect(rotatedPoint(30, 40, 100, 100, 0, 100, 100)).toEqual({ x: 30, y: 40 });
  });

  it('turns clockwise for positive angles (y down)', () => {
    const p = rotatedPoint(60, 50, 100, 100, 90, 100, 100);
    expect(p.x).toBeCloseTo(50);
    expect(p.y).toBeCloseTo(60);
  });

  it('maps the source center to the center of a larger output', () => {
    const p = rotatedPoint(50, 50, 100, 100, 30, 137, 137);
    expect(p.x).toBeCloseTo(68.5);
    expect(p.y).toBeCloseTo(68.5);
  });
});

describe('faceCutByEdge', () => {
  it('is false for a face inside the image', () => {
    expect(faceCutByEdge({ x: 10, y: 10, width: 50, height: 50 }, 100, 100)).toBe(false);
  });
  it('is true when the face box reaches past an edge', () => {
    expect(faceCutByEdge({ x: -5, y: 10, width: 50, height: 50 }, 100, 100)).toBe(true);
    expect(faceCutByEdge({ x: 10, y: -1, width: 50, height: 50 }, 100, 100)).toBe(true);
    expect(faceCutByEdge({ x: 60, y: 10, width: 50, height: 50 }, 100, 100)).toBe(true);
    expect(faceCutByEdge({ x: 10, y: 60, width: 50, height: 50 }, 100, 100)).toBe(true);
  });
});
