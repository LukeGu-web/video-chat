import * as ImageManipulator from 'expo-image-manipulator';
import { uprightPhoto } from './uprightPhoto';
import { CROP_PHOTO_HEIGHT_PX } from './recognitionConfig';

jest.mock('expo-image-manipulator', () => ({
  manipulateAsync: jest.fn(),
  SaveFormat: { JPEG: 'jpeg' },
}));

const manipulate = ImageManipulator.manipulateAsync as jest.Mock;

describe('uprightPhoto', () => {
  beforeEach(() => manipulate.mockReset());

  it('re-encodes the camera file so the pixels are upright before face detection', async () => {
    // The camera writes sensor-landscape pixels plus an EXIF orientation flag; the face
    // detector reads the raw pixels, so a portrait face lies on its side and is not found
    manipulate.mockResolvedValue({ uri: 'file:///tmp/up.jpg', width: 960, height: 1280 });
    await expect(uprightPhoto('file:///tmp/cam.jpg')).resolves.toEqual({
      uri: 'file:///tmp/up.jpg',
      width: 960,
      height: 1280,
    });
    expect(manipulate).toHaveBeenCalledWith(
      'file:///tmp/cam.jpg',
      [{ resize: { height: CROP_PHOTO_HEIGHT_PX } }],
      expect.objectContaining({ format: 'jpeg' })
    );
  });

  it('keeps a face of a close-up big enough: the height stays at 1280', () => {
    expect(CROP_PHOTO_HEIGHT_PX).toBe(1280);
  });
});
