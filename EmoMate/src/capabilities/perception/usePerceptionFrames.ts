/**
 * Production frame processing for the perception module.
 *
 * One VisionCamera 5 frame output runs, on the camera thread:
 * - MLKit face detection with tracking, at most every FACE_INTERVAL_MS
 * - the tflite object detector (EfficientDet-Lite0) on the same frame, at most every
 *   OBJECT_INTERVAL_MS
 * - the tflite face emotion model (HSEmotion mobilenet_7) on one face per face pass,
 *   round-robin by tracking id; its 7 scores ride on that FaceSample
 * - the MobileFaceNet face embedding model on one frontal face per face pass (roll-aligned crop),
 *   round-robin; the embedding rides on that FaceSample (consumed by later tasks, debug log only for now)
 * and sends one plain FrameSnapshot per processed frame to the JS thread. Boxes are in upright
 * photo coordinates (see frameMath.ts). The frame is always disposed; nothing runs while
 * inactive. Ported from the device-tested spike (branch spike/perception-frames).
 */

import { useCallback, useEffect, useMemo, useRef } from 'react';
import { useFrameOutput, type CameraOutput, type Frame } from 'react-native-vision-camera';
import { useFaceDetector, type FaceDetectorOptions } from 'react-native-vision-camera-face-detector';
import { useTensorflowModel } from 'react-native-fast-tflite';
import { scheduleOnRN } from 'react-native-worklets';
import { debugLog, isDebugMode } from '../../utils/debug';
import { calculateAvgEyeOpen } from '../vision/faceDetection/faceFeatures';
import { classifyFaceEmotion, EMOTION_MODEL_CLASSES } from './faceEmotion';
import {
  classLabel,
  faceToEmbedInput,
  faceToModelInput,
  frameBoxToUpright,
  frameToModelInput,
  isEmbeddableFace,
  modelBoxToNorm,
  nextEmotionFace,
  parseDetections,
  type ChannelOrder,
  type FrameOrientation,
} from './frameMath';
import { FACE_INTERVAL_MS, FRAME_TARGET, OBJECT_INTERVAL_MS, OBJECT_MIN_SCORE } from './perceptionConfig';
import type { CameraPosition, FaceSample, FrameSnapshot, NormBox, ObjectDetection } from './types';

const TAG = 'usePerceptionFrames';
/** Model input side (EfficientDet-Lite0: [1,320,320,3] uint8 RGB) */
const MODEL_INPUT_SIZE = 320;
/** Emotion model input side ([1,224,224,3] uint8 RGB) */
const EMOTION_INPUT_SIZE = 224;
/** Face embedding model input side (MobileFaceNet: [1,112,112,3] float32, (v - 127.5) / 128) */
const EMBED_INPUT_SIZE = 112;
const DEBUG_LOG_INTERVAL_MS = 1000;

export interface UsePerceptionFramesArgs {
  isActive: boolean;
  position: CameraPosition;
  onSnapshot: (s: FrameSnapshot) => void;
}

/** Timing and errors of one processed frame, for the debug log only */
interface FrameMeta {
  faceMs: number;
  objectMs: number;
  /** -1 = the emotion model did not run on this frame */
  emotionMs: number;
  /** -1 = the embedding model did not run on this frame */
  embedMs: number;
  error: string;
}

/** Mutable state kept on the camera worklet runtime between frames */
interface WorkletState {
  key: string;
  lastFaceAt: number;
  lastObjectAt: number;
  /** Tracking id of the face the emotion model ran on last */
  lastEmotionId: number;
  /** Tracking id of the face the embedding model ran on last */
  lastEmbedId: number;
}

interface DebugWindow {
  start: number;
  snapshots: number;
  objectRuns: number;
  faceMsSum: number;
  objectMsSum: number;
  emotionRuns: number;
  emotionMsSum: number;
  embedRuns: number;
  embedMsSum: number;
  errors: number;
  lastError: string;
  last: FrameSnapshot | null;
  lastObjects: ObjectDetection[] | null;
  lastScored: FaceSample | null;
}

function freshWindow(): DebugWindow {
  return {
    start: Date.now(),
    snapshots: 0,
    objectRuns: 0,
    faceMsSum: 0,
    objectMsSum: 0,
    emotionRuns: 0,
    emotionMsSum: 0,
    embedRuns: 0,
    embedMsSum: 0,
    errors: 0,
    lastError: '',
    last: null,
    lastObjects: null,
    lastScored: null,
  };
}

const f2 = (n: number): string => n.toFixed(2);

function clock(): number {
  'worklet';
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

function summarize(w: DebugWindow, elapsedMs: number): string {
  const rate = (w.snapshots * 1000) / Math.max(1, elapsedMs);
  // Box centers in upright photo coordinates, so face and object (e.g. person) boxes can be compared
  const center = (b: NormBox): string => `(${f2(b.x + b.width / 2)},${f2(b.y + b.height / 2)})`;
  const faces = (w.last?.faces ?? []).map((f) => `#${f.trackingId}${center(f.box)}`).join(' ');
  const objects =
    w.lastObjects == null ? '-' : w.lastObjects.map((o) => `${o.label}:${f2(o.score)}${center(o.box)}`).join(' ');
  return (
    `cam=${w.last?.position ?? '-'} snapshots/s=${rate.toFixed(1)}` +
    ` faceMs=${(w.faceMsSum / Math.max(1, w.snapshots)).toFixed(1)}` +
    ` objRuns=${w.objectRuns} objMs=${w.objectRuns ? (w.objectMsSum / w.objectRuns).toFixed(1) : '-'}` +
    ` emoRuns=${w.emotionRuns} emoMs=${w.emotionRuns ? (w.emotionMsSum / w.emotionRuns).toFixed(1) : '-'}` +
    ` embRuns=${w.embedRuns} embMs=${w.embedRuns ? (w.embedMsSum / w.embedRuns).toFixed(1) : '-'}` +
    ` faces=[${faces || 'none'}] objects=[${objects || 'none'}]` +
    (w.errors ? ` errors=${w.errors} last=${w.lastError}` : '')
  );
}

/** Debug line for the last face the emotion model ran on: scores, classification, MLKit values */
function summarizeEmotion(f: FaceSample): string {
  const scores = f.emotionScores ?? [];
  const parts = EMOTION_MODEL_CLASSES.map((c, i) => `${c.slice(0, 3)}=${f2(scores[i] ?? 0)}`).join(' ');
  const result = classifyFaceEmotion(scores, f.avgEyeOpen, f.yaw) ?? 'untrusted';
  return (
    `emotion #${f.trackingId} ${parts} -> ${result}` +
    ` smile=${f2(f.smilingProbability)} eye=${f2(f.avgEyeOpen)} yaw=${f.yaw.toFixed(0)}`
  );
}

export function usePerceptionFrames({ isActive, position, onSnapshot }: UsePerceptionFramesArgs): CameraOutput {
  // --- Detectors -----------------------------------------------------------
  const faceOptions = useMemo<FaceDetectorOptions>(
    () => ({
      performanceMode: 'fast',
      runClassifications: true, // smiling / eye open probabilities
      runLandmarks: false,
      runContours: false, // contours and tracking cannot run together
      trackingEnabled: true,
      minFaceSize: 0.15,
      cameraFacing: position,
    }),
    [position]
  );
  const faceDetector = useFaceDetector(faceOptions);

  const detector = useTensorflowModel(require('../../../assets/models/object_detector.tflite'), []);
  const model = detector.state === 'loaded' ? detector.model : undefined;
  useEffect(() => {
    if (detector.state === 'error') {
      console.error(`[${TAG}] Object detector failed to load:`, detector.error);
    }
  }, [detector]);

  const emotionDetector = useTensorflowModel(require('../../../assets/models/face_emotion.tflite'), []);
  const emotionModel = emotionDetector.state === 'loaded' ? emotionDetector.model : undefined;
  useEffect(() => {
    if (emotionDetector.state === 'error') {
      console.error(`[${TAG}] Face emotion model failed to load:`, emotionDetector.error);
    }
  }, [emotionDetector]);

  const embedDetector = useTensorflowModel(require('../../../assets/models/mobilefacenet.tflite'), []);
  const embedModel = embedDetector.state === 'loaded' ? embedDetector.model : undefined;
  useEffect(() => {
    if (embedDetector.state === 'error') {
      console.error(`[${TAG}] Face embedding model failed to load:`, embedDetector.error);
    }
  }, [embedDetector]);

  // --- JS side -------------------------------------------------------------
  const onSnapshotRef = useRef(onSnapshot);
  onSnapshotRef.current = onSnapshot;
  const debug = isDebugMode();
  const windowRef = useRef<DebugWindow>(freshWindow());

  const deliver = useCallback(
    (snapshot: FrameSnapshot, meta: FrameMeta) => {
      onSnapshotRef.current(snapshot);
      if (!debug) return;
      const w = windowRef.current;
      w.snapshots += 1;
      w.faceMsSum += meta.faceMs;
      if (snapshot.objects != null) {
        w.objectRuns += 1;
        w.objectMsSum += meta.objectMs;
        w.lastObjects = snapshot.objects;
      }
      if (meta.emotionMs >= 0) {
        w.emotionRuns += 1;
        w.emotionMsSum += meta.emotionMs;
      }
      if (meta.embedMs >= 0) {
        w.embedRuns += 1;
        w.embedMsSum += meta.embedMs;
      }
      const scored = snapshot.faces.find((f) => f.emotionScores != null);
      if (scored) w.lastScored = scored;
      if (meta.error !== '') {
        w.errors += 1;
        w.lastError = meta.error;
      }
      w.last = snapshot;
      const elapsed = Date.now() - w.start;
      if (elapsed >= DEBUG_LOG_INTERVAL_MS) {
        debugLog(TAG, summarize(w, elapsed));
        if (w.lastScored) debugLog(TAG, summarizeEmotion(w.lastScored));
        windowRef.current = freshWindow();
      }
    },
    [debug]
  );

  const reportError = useCallback(
    (message: string) => {
      if (!debug) return;
      windowRef.current.errors += 1;
      windowRef.current.lastError = message;
    },
    [debug]
  );

  // --- Frame processor -----------------------------------------------------
  const onFrame = useCallback(
    (frame: Frame) => {
      'worklet';
      try {
        if (!isActive) return;
        const now = clock();
        const g = globalThis as unknown as { __perceptionFrames?: WorkletState };
        let st = g.__perceptionFrames;
        if (st == null || st.key !== position) {
          st = { key: position, lastFaceAt: -Infinity, lastObjectAt: -Infinity, lastEmotionId: -1, lastEmbedId: -1 };
          g.__perceptionFrames = st;
        }
        if (now - st.lastFaceAt < FACE_INTERVAL_MS) return;
        st.lastFaceAt = now;

        const meta: FrameMeta = { faceMs: 0, objectMs: 0, emotionMs: -1, embedMs: -1, error: '' };
        const orientation = frame.orientation as FrameOrientation;

        // 1. Faces
        const faces: FaceSample[] = [];
        // Raw-buffer bounds per face, for the emotion model crop
        const rawBounds: { x: number; y: number; width: number; height: number }[] = [];
        try {
          const t0 = clock();
          const detected = faceDetector.detectFaces(frame);
          for (let i = 0; i < detected.length; i++) {
            const f = detected[i];
            faces.push({
              trackingId: f.trackingId ?? -1,
              box: frameBoxToUpright(f.bounds, frame.width, frame.height, orientation),
              smilingProbability: f.smilingProbability ?? 0,
              avgEyeOpen: calculateAvgEyeOpen(f.leftEyeOpenProbability, f.rightEyeOpenProbability),
              yaw: f.yawAngle,
              pitch: f.pitchAngle,
              roll: f.rollAngle,
            });
            rawBounds.push(f.bounds);
          }
          meta.faceMs = clock() - t0;
        } catch (e) {
          // No snapshot: an empty face list would read as "everyone left"
          scheduleOnRN(reportError, `faces: ${String(e)}`);
          return;
        }

        // Pixel buffer, read at most once per frame and shared by both models
        const format = frame.pixelFormat;
        const channels: ChannelOrder | null =
          format === 'rgb-bgra-8-bit' ? 'bgra' : format === 'rgb-rgba-8-bit' ? 'rgba' : null;
        const pixelsOk = channels != null && frame.hasPixelBuffer;
        let pixelCache: Uint8Array | null = null;
        const getPixels = (): Uint8Array => {
          if (pixelCache == null) pixelCache = new Uint8Array(frame.getPixelBuffer());
          return pixelCache;
        };

        // 2. Emotion model on one face, round-robin. Separate try: a failure here must never
        // drop the face snapshot.
        if (emotionModel != null && faces.length > 0) {
          if (!pixelsOk || channels == null) {
            meta.error = `emotion: unsupported pixelFormat ${format} hasPixelBuffer=${frame.hasPixelBuffer}`;
          } else {
            try {
              const t0 = clock();
              const ids: number[] = [];
              for (let i = 0; i < faces.length; i++) ids.push(faces[i].trackingId);
              const id = nextEmotionFace(ids, st.lastEmotionId);
              const k = ids.indexOf(id);
              const input = new Uint8Array(EMOTION_INPUT_SIZE * EMOTION_INPUT_SIZE * 3);
              faceToModelInput(
                getPixels(),
                frame.width,
                frame.height,
                frame.bytesPerRow,
                channels,
                orientation,
                rawBounds[k],
                EMOTION_INPUT_SIZE,
                input
              );
              const out = new Float32Array(emotionModel.runSync([input.buffer])[0]);
              const scores: number[] = [];
              for (let i = 0; i < out.length; i++) scores.push(out[i]);
              faces[k] = { ...faces[k], emotionScores: scores };
              st.lastEmotionId = id;
              meta.emotionMs = clock() - t0;
            } catch (e) {
              meta.error = `emotion: ${String(e)}`;
            }
          }
        }

        // 2b. Embedding model on one embeddable face, round-robin, at most one per frame. Same
        // square crop as the photo route (centre of the face box, side = longer box side), turned
        // upright by the head roll. Separate try: a failure here must never drop the snapshot.
        if (embedModel != null && faces.length > 0 && pixelsOk && channels != null) {
          try {
            const ids: number[] = [];
            const slots: number[] = [];
            for (let i = 0; i < faces.length; i++) {
              if (!isEmbeddableFace(faces[i])) continue;
              ids.push(faces[i].trackingId);
              slots.push(i);
            }
            if (ids.length > 0) {
              const t0 = clock();
              const id = nextEmotionFace(ids, st.lastEmbedId);
              const k = slots[ids.indexOf(id)];
              const input = new Float32Array(EMBED_INPUT_SIZE * EMBED_INPUT_SIZE * 3);
              faceToEmbedInput(
                getPixels(),
                frame.width,
                frame.height,
                frame.bytesPerRow,
                channels,
                orientation,
                rawBounds[k],
                faces[k].roll,
                EMBED_INPUT_SIZE,
                input
              );
              const out = new Float32Array(embedModel.runSync([input.buffer])[0]);
              let sum = 0;
              for (let i = 0; i < out.length; i++) sum += out[i] * out[i];
              const norm = Math.sqrt(sum) || 1;
              const embedding: number[] = [];
              for (let i = 0; i < out.length; i++) embedding.push(out[i] / norm);
              faces[k] = { ...faces[k], embedding };
              st.lastEmbedId = id;
              meta.embedMs = clock() - t0;
            }
          } catch (e) {
            meta.error = `embed: ${String(e)}`;
          }
        }

        // 3. Objects, on the same frame
        let objects: ObjectDetection[] | null = null;
        if (model != null && now - st.lastObjectAt >= OBJECT_INTERVAL_MS) {
          st.lastObjectAt = now;
          if (!pixelsOk || channels == null) {
            meta.error = `objects: unsupported pixelFormat ${format} hasPixelBuffer=${frame.hasPixelBuffer}`;
          } else {
            try {
              const t0 = clock();
              const pixels = getPixels();
              const input = new Uint8Array(MODEL_INPUT_SIZE * MODEL_INPUT_SIZE * 3);
              frameToModelInput(
                pixels,
                frame.width,
                frame.height,
                frame.bytesPerRow,
                channels,
                orientation,
                MODEL_INPUT_SIZE,
                input
              );
              // Output order checked on desktop and device: boxes [1,25,4], classes [1,25], scores [1,25], count [1]
              const outputs = model.runSync([input.buffer]);
              const raw = parseDetections(
                new Float32Array(outputs[0]),
                new Float32Array(outputs[1]),
                new Float32Array(outputs[2]),
                new Float32Array(outputs[3])[0],
                OBJECT_MIN_SCORE
              );
              const list: ObjectDetection[] = [];
              for (let i = 0; i < raw.length; i++) {
                const label = classLabel(raw[i].classId);
                if (label == null) continue;
                list.push({ label, score: raw[i].score, box: modelBoxToNorm(raw[i].box) });
              }
              objects = list;
              meta.objectMs = clock() - t0;
            } catch (e) {
              meta.error = `objects: ${String(e)}`;
            }
          }
        }

        const snapshot: FrameSnapshot = { at: Date.now(), position, faces, objects };
        scheduleOnRN(deliver, snapshot, meta);
      } finally {
        frame.dispose();
      }
    },
    [isActive, position, faceDetector, model, emotionModel, embedModel, deliver, reportError]
  );

  return useFrameOutput({
    targetResolution: FRAME_TARGET,
    pixelFormat: 'rgb',
    // Upright buffers (orientation 'up', not mirrored, 768x1024). With sensor-native buffers the
    // back camera reports 'left', which ML Kit reads 180 degrees off and finds no faces (device test).
    enablePhysicalBufferRotation: true,
    onFrame,
  });
}
