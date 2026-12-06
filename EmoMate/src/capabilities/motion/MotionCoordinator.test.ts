import { motionCoordinator } from './MotionCoordinator';

const handler = jest.fn();

beforeAll(() => motionCoordinator.register(handler));

beforeEach(() => {
  jest.useFakeTimers();
  motionCoordinator.reset();
  handler.mockClear();
});

afterEach(() => {
  motionCoordinator.reset();
  jest.useRealTimers();
});

const presets = () =>
  handler.mock.calls.map(([cmd]) => cmd).filter((cmd) => cmd.type === 'playPreset').map((cmd) => cmd.data.name);

// Distinct base times per test keep the module-level cooldowns apart
describe('onCameraEmotion', () => {
  it('sadness plays nothing', () => {
    motionCoordinator.onCameraEmotion('sadness', 1e6);
    expect(handler).not.toHaveBeenCalled();
  });

  it('joy plays the happy preset when idle', () => {
    motionCoordinator.onCameraEmotion('joy', 2e6);
    expect(presets()).toEqual(['happy']);
  });

  it('the same emotion within 60 s plays nothing', () => {
    motionCoordinator.onCameraEmotion('joy', 3e6);
    motionCoordinator.reset();
    handler.mockClear();
    motionCoordinator.onCameraEmotion('joy', 3e6 + 59_999);
    expect(handler).not.toHaveBeenCalled();
    motionCoordinator.onCameraEmotion('joy', 3e6 + 60_000);
    expect(presets()).toEqual(['happy']);
  });

  it('the cooldown is per emotion', () => {
    motionCoordinator.onCameraEmotion('joy', 4e6);
    motionCoordinator.reset();
    handler.mockClear();
    motionCoordinator.onCameraEmotion('surprise', 4e6 + 1000);
    expect(presets()).toEqual(['surprised']);
  });

  it('an emotion ignored while not idle does not start the cooldown', () => {
    motionCoordinator.onAIThinking(true);
    motionCoordinator.onCameraEmotion('joy', 5e6);
    motionCoordinator.onAIThinking(false);
    handler.mockClear();
    motionCoordinator.onCameraEmotion('joy', 5e6 + 1000);
    expect(presets()).toEqual(['happy']);
  });
});
