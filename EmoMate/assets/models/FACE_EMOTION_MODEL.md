# face_emotion.tflite

Facial expression classifier used by the perception module (`src/capabilities/perception/`).

- **Source:** HSEmotion / EmotiEffLib, `models/affectnet_emotions/mobilenet_7.h5`,
  https://github.com/HSE-asavchenko/face-emotion-recognition (Andrey Savchenko et al.)
- **License:** Apache License 2.0 (http://www.apache.org/licenses/LICENSE-2.0). This file is a
  converted form of the original model: preprocessing baked in, weights stored as float16.
- **Accuracy (upstream):** 64.71 % on AffectNet, 7 classes.
- **Input:** `[1, 224, 224, 3]` uint8 RGB face crop.
- **Output:** `[1, 7]` float32 softmax, classes in order:
  `anger, disgust, fear, happiness, neutral, sadness, surprise`.
- **Regenerate:** see `EmoMate/scripts/convert_face_emotion_model.py` (download command and usage
  in its header). The script checks the TFLite output against Keras.
