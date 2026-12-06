/**
 * Production frame processing for the perception module.
 *
 * One VisionCamera 5 frame output runs, on the camera thread:
 * - MLKit face detection with tracking, at most every FACE_INTERVAL_MS
 * - the tflite object detector (EfficientDet-Lite0) on the same frame, at most every
 *   OBJECT_INTERVAL_MS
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
import {
  calculateAvgEyeOpen,
  calculateMouthAspectRatio,
  type MLKitLandmarks,
} from '../vision/faceDetection/faceFeatures';
import {
  classLabel,
  frameBoxToUpright,
  frameToModelInput,
  modelBoxToNorm,
  parseDetections,
  type FrameOrientation,
} from './frameMath';
import { FACE_INTERVAL_MS, FRAME_TARGET, OBJECT_INTERVAL_MS, OBJECT_MIN_SCORE } from './perceptionConfig';
import type { CameraPosition, FaceSample, FrameSnapshot, NormBox, ObjectDetection } from './types';

const TAG = 'usePerceptionFrames';
/** Model input side (EfficientDet-Lite0: [1,320,320,3] uint8 RGB) */
const MODEL_INPUT_SIZE = 320;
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
  error: string;
}

/** Mutable state kept on the camera worklet runtime between frames */
interface WorkletState {
  key: string;
  lastFaceAt: number;
  lastObjectAt: number;
}

interface DebugWindow {
  start: number;
  snapshots: number;
  objectRuns: number;
  faceMsSum: number;
  objectMsSum: number;
  errors: number;
  lastError: string;
  last: FrameSnapshot | null;
  lastObjects: ObjectDetection[] | null;
}

function freshWindow(): DebugWindow {
  return {
    start: Date.now(),
    snapshots: 0,
    objectRuns: 0,
    faceMsSum: 0,
    objectMsSum: 0,
    errors: 0,
    lastError: '',
    last: null,
    lastObjects: null,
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
    ` faces=[${faces || 'none'}] objects=[${objects || 'none'}]` +
    (w.errors ? ` errors=${w.errors} last=${w.lastError}` : '')
  );
}

export function usePerceptionFrames({ isActive, position, onSnapshot }: UsePerceptionFramesArgs): CameraOutput {
  // --- Detectors -----------------------------------------------------------
  const faceOptions = useMemo<FaceDetectorOptions>(
    () => ({
      performanceMode: 'fast',
      runClassifications: true, // smiling / eye open probabilities
      runLandmarks: true, // mouth points for mouthAspectRatio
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
      if (meta.error !== '') {
        w.errors += 1;
        w.lastError = meta.error;
      }
      w.last = snapshot;
      const elapsed = Date.now() - w.start;
      if (elapsed >= DEBUG_LOG_INTERVAL_MS) {
        debugLog(TAG, summarize(w, elapsed));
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
          st = { key: position, lastFaceAt: -Infinity, lastObjectAt: -Infinity };
          g.__perceptionFrames = st;
        }
        if (now - st.lastFaceAt < FACE_INTERVAL_MS) return;
        st.lastFaceAt = now;

        const meta: FrameMeta = { faceMs: 0, objectMs: 0, error: '' };
        const orientation = frame.orientation as FrameOrientation;

        // 1. Faces
        const faces: FaceSample[] = [];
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
              mouthAspectRatio: calculateMouthAspectRatio(f.landmarks as unknown as MLKitLandmarks | undefined),
              yaw: f.yawAngle,
              pitch: f.pitchAngle,
            });
          }
          meta.faceMs = clock() - t0;
        } catch (e) {
          // No snapshot: an empty face list would read as "everyone left"
          scheduleOnRN(reportError, `faces: ${String(e)}`);
          return;
        }

        // 2. Objects, on the same frame
        let objects: ObjectDetection[] | null = null;
        if (model != null && now - st.lastObjectAt >= OBJECT_INTERVAL_MS) {
          st.lastObjectAt = now;
          const format = frame.pixelFormat;
          const channels = format === 'rgb-bgra-8-bit' ? 'bgra' : format === 'rgb-rgba-8-bit' ? 'rgba' : null;
          if (channels == null || !frame.hasPixelBuffer) {
            meta.error = `objects: unsupported pixelFormat ${format} hasPixelBuffer=${frame.hasPixelBuffer}`;
          } else {
            try {
              const t0 = clock();
              const pixels = new Uint8Array(frame.getPixelBuffer());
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
    [isActive, position, faceDetector, model, deliver, reportError]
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
