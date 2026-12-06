"""
Convert the HSEmotion facial expression model to the TFLite file the app loads.

Source: https://github.com/HSE-asavchenko/face-emotion-recognition
        models/affectnet_emotions/mobilenet_7.h5 (Apache-2.0)
Download:
  curl -sL -o mobilenet_7.h5 \
    https://github.com/HSE-asavchenko/face-emotion-recognition/raw/main/models/affectnet_emotions/mobilenet_7.h5
Usage (tested with Python 3.12, TensorFlow 2.16.2, Keras 3.12):
  python3 -I EmoMate/scripts/convert_face_emotion_model.py mobilenet_7.h5 EmoMate/assets/models/face_emotion.tflite

Classes, in output order: 0 anger, 1 disgust, 2 fear, 3 happiness, 4 neutral, 5 sadness, 6 surprise.
Original preprocessing: 224x224 RGB face crop, float32, subtract [103.939, 116.779, 123.68]
from the R, G, B channels (as the upstream code does), no scaling. The preprocessing is baked
into the converted model, so the app feeds raw pixels:
  input  [1, 224, 224, 3] uint8 RGB
  output [1, 7] float32 softmax
Weights are stored as float16 (about 6.9 MB).
"""
import sys

import numpy as np
import tensorflow as tf
import keras

MEAN = [103.939, 116.779, 123.68]
MAX_DIFF = 0.01


def main(src: str, dst: str) -> int:
    base = keras.models.load_model(src, compile=False, safe_mode=True)
    mean = tf.constant(MEAN, dtype=tf.float32)

    @tf.function(input_signature=[tf.TensorSpec([1, 224, 224, 3], tf.uint8)])
    def serve(x):
        return base(tf.cast(x, tf.float32) - mean, training=False)

    conv = tf.lite.TFLiteConverter.from_concrete_functions([serve.get_concrete_function()], base)
    conv.optimizations = [tf.lite.Optimize.DEFAULT]
    conv.target_spec.supported_types = [tf.float16]
    with open(dst, 'wb') as f:
        f.write(conv.convert())

    # Self-check: the TFLite model must match Keras on a random image
    x = np.random.default_rng(0).integers(0, 256, (1, 224, 224, 3), dtype=np.uint8)
    ref = base(x.astype(np.float32) - np.array(MEAN, dtype=np.float32)).numpy()
    it = tf.lite.Interpreter(model_path=dst)
    it.allocate_tensors()
    inp, out_d = it.get_input_details()[0], it.get_output_details()[0]
    it.set_tensor(inp['index'], x)
    it.invoke()
    out = it.get_tensor(out_d['index'])
    diff = float(np.abs(out - ref).max())
    print('in', inp['shape'], inp['dtype'].__name__, 'out', out.shape)
    print('max abs diff', diff)
    ok = list(inp['shape']) == [1, 224, 224, 3] and inp['dtype'] == np.uint8 and out.shape == (1, 7) and diff <= MAX_DIFF
    if not ok:
        print('FAILED self-check', file=sys.stderr)
        return 1
    return 0


if __name__ == '__main__':
    if len(sys.argv) != 3:
        print(__doc__)
        sys.exit(2)
    sys.exit(main(sys.argv[1], sys.argv[2]))
