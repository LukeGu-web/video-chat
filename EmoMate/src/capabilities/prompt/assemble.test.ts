import { buildSystemBlocks } from './assemble';
import { buildFixedBlock } from './fixedBlock';
import { buildFrameBlock, type FrameInput } from './frameBlock';
import { buildShortTermBlock } from './shortTermBlock';

const base: FrameInput = {
  camera: 'front',
  unrecognizedOthers: 0,
  faceEmotion: null,
  objects: [],
  photo: null,
  lookOffered: false,
};

describe('buildSystemBlocks', () => {
  it('orders the blocks and caches only fixed and long-term', () => {
    const blocks = buildSystemBlocks({ fixed: 'F', longTerm: 'L', rag: 'R', shortTerm: 'S', frame: 'C' });
    expect(blocks.map((b) => b.text)).toEqual(['F', 'L', 'R', 'S', 'C']);
    expect(blocks.filter((b) => b.cache_control).map((b) => b.text)).toEqual(['F', 'L']);
  });
  it('leaves out empty blocks', () => {
    expect(buildSystemBlocks({ fixed: 'F', frame: 'C' }).map((b) => b.text)).toEqual(['F', 'C']);
  });
  it('who is in view appears only in the frame block', () => {
    const blocks = buildSystemBlocks({
      fixed: buildFixedBlock({ personality: 'P', canSpeak: true }),
      shortTerm: buildShortTermBlock({ recentLines: '- [f2] 老王', observations: '' }),
      frame: buildFrameBlock({ ...base, presentLines: '- [f1] Tracy' }, 'neutral', 'x'),
    });
    expect(blocks.filter((b) => b.text.includes('[f1]'))).toHaveLength(1);
    expect(blocks.filter((b) => b.text.includes('<seen>'))).toHaveLength(1); // reply format only
  });
});
