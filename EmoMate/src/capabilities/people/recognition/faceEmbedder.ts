/**
 * On-device face embeddings: MLKit finds the faces in a still photo, each face is cut
 * out as a square, turned upright by its roll angle and fed to MobileFaceNet.
 * The same pipeline is used for avatars and for camera photos, so their scores compare.
 */
import { loadTensorflowModel, type TfliteModel } from 'react-native-fast-tflite';
import { Images, type Image } from 'react-native-nitro-image';
import { createImageFaceDetector, type ImageFaceDetector } from 'react-native-vision-camera-face-detector';
import { isClearFace, type FaceBox } from '../faces';
import { clampSquare, rotatedPoint } from './cropGeometry';
import { MODEL_INPUT_SIZE } from './recognitionConfig';
import { l2normalize, pixelsToInput } from './vectors';

export interface EmbeddedFace {
  embedding: Float32Array;
  bounds: FaceBox;
  yaw: number;
  roll: number;
  /** Big enough and facing the camera (same rule as avatars) */
  clear: boolean;
  /** Temporary jpg of a square around the face with margin (for saving as an avatar) */
  cropUri: string;
  /** Center of the face box, normalized 0-1 to the upright photo (photo pixels as stored, not mirrored) */
  center: { x: number; y: number };
}

let modelPromise: Promise<TfliteModel> | null = null;
function getModel(): Promise<TfliteModel> {
  if (!modelPromise) {
    modelPromise = loadTensorflowModel(require('../../../../assets/models/mobilefacenet.tflite'), []);
    // A failed load is retried next time
    modelPromise.catch(() => {
      modelPromise = null;
    });
  }
  return modelPromise;
}

let detector: ImageFaceDetector | null = null;
function getDetector(): ImageFaceDetector {
  if (!detector) detector = createImageFaceDetector({ performanceMode: 'accurate' });
  return detector;
}

/** Loads the model ahead of the first recognition */
export async function warmUpEmbedder(): Promise<void> {
  await getModel();
}

function toPath(uri: string): string {
  return decodeURI(uri.replace(/^file:\/\//, ''));
}

async function embedImage(image: Image): Promise<Float32Array> {
  const model = await getModel();
  const resized = await image.resizeAsync(MODEL_INPUT_SIZE, MODEL_INPUT_SIZE);
  const raw = await resized.toRawPixelDataAsync();
  const input = pixelsToInput(raw.buffer, raw.width, raw.height, raw.pixelFormat);
  const [out] = await model.run([input.buffer as ArrayBuffer]);
  return l2normalize(new Float32Array(out));
}

/** Square crop around the face, turned upright by its roll */
async function alignedCrop(image: Image, bounds: FaceBox, roll: number): Promise<Image | null> {
  const side = Math.max(bounds.width, bounds.height);
  const cx = bounds.x + bounds.width / 2;
  const cy = bounds.y + bounds.height / 2;
  if (Math.abs(roll) < 1) {
    const r = clampSquare(cx, cy, side / 2, image.width, image.height);
    return r ? image.cropAsync(r.x0, r.y0, r.x1, r.y1) : null;
  }
  // A larger square first, so the corners are not empty after the rotation
  const big = clampSquare(cx, cy, side, image.width, image.height);
  if (!big) return null;
  const bigImage = await image.cropAsync(big.x0, big.y0, big.x1, big.y1);
  const rotated = await bigImage.rotateAsync(roll);
  const center = rotatedPoint(cx - big.x0, cy - big.y0, bigImage.width, bigImage.height, roll, rotated.width, rotated.height);
  const r = clampSquare(center.x, center.y, side / 2, rotated.width, rotated.height);
  return r ? rotated.cropAsync(r.x0, r.y0, r.x1, r.y1) : null;
}

/** Every face in a photo with its embedding, largest first */
export async function embedFacesInPhoto(uri: string): Promise<EmbeddedFace[]> {
  const faces = [...getDetector().detectFaces(uri)].sort((a, b) => b.bounds.width - a.bounds.width);
  if (faces.length === 0) return [];
  const image = await Images.loadFromFileAsync(toPath(uri));
  const result: EmbeddedFace[] = [];
  for (const f of faces) {
    const crop = await alignedCrop(image, f.bounds, f.rollAngle);
    if (!crop) continue;
    // The model crop is too tight for an avatar: the face detector needs some margin
    const side = Math.max(f.bounds.width, f.bounds.height);
    const wide = clampSquare(f.bounds.x + f.bounds.width / 2, f.bounds.y + f.bounds.height / 2, side, image.width, image.height);
    const avatar = wide ? await image.cropAsync(wide.x0, wide.y0, wide.x1, wide.y1) : crop;
    const path = await avatar.saveToTemporaryFileAsync('jpg', 90);
    result.push({
      embedding: await embedImage(crop),
      bounds: f.bounds,
      yaw: f.yawAngle,
      roll: f.rollAngle,
      clear: isClearFace(f, image.width),
      cropUri: path.startsWith('file://') ? path : `file://${path}`,
      center: {
        x: (f.bounds.x + f.bounds.width / 2) / image.width,
        y: (f.bounds.y + f.bounds.height / 2) / image.height,
      },
    });
  }
  return result;
}
