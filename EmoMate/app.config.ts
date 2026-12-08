import { ExpoConfig, ConfigContext } from 'expo/config';
import * as dotenv from 'dotenv';
dotenv.config();

/**
 * Decides which API keys from .env may be written into the app config `extra`.
 * Only local runs (no EAS profile) and the `development` profile get them;
 * preview and production builds never carry the owner's keys.
 * Defined here because Expo cannot import other .ts files from app.config.ts.
 */
export function resolveKeyExtra(
  env: Record<string, string | undefined>
): { claudeApiKey?: string; fishAudioApiKey?: string } {
  const profile = env.EAS_BUILD_PROFILE;
  if (profile !== undefined && profile !== 'development') return {};
  return {
    claudeApiKey: env.CLAUDE_API_KEY,
    fishAudioApiKey: env.FISH_AUDIO_API_KEY,
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export default ({ config }: ConfigContext): any => ({
  ...config,
  name: 'Yume',
  slug: 'EmoMate',
  version: '1.0.0',
  orientation: 'portrait',
  icon: './assets/icon.png',
  userInterfaceStyle: 'light',
  newArchEnabled: true,
  splash: {
    image: './assets/splash-icon.png',
    resizeMode: 'contain',
    backgroundColor: '#ffffff',
  },
  ios: {
    supportsTablet: false,
    bundleIdentifier: 'com.lukeguexpo.emomate',
    infoPlist: {
      CFBundleDisplayName: 'Yume',
      ITSAppUsesNonExemptEncryption: false,
      NSCameraUsageDescription:
        'Yume needs access to your camera to enable video conversations with your AI companion and analyze your emotional expressions for a personalized experience.',
      NSMicrophoneUsageDescription:
        'Yume needs access to your microphone to record your voice for speech recognition and enable audio conversations with your AI companion.',
      NSSpeechRecognitionUsageDescription:
        'Yume uses speech recognition to convert your spoken words into text for better communication with your AI companion.',
      NSPhotoLibraryUsageDescription:
        'Yume uses the photos you pick from your library as avatars of you and the people around you.',
      NSLocationWhenInUseUsageDescription:
        'Yume may use your location to provide contextual and personalized experiences with your AI companion.',
    },
  },
  android: {
    adaptiveIcon: {
      foregroundImage: './assets/adaptive-icon.png',
      backgroundColor: '#ffffff',
    },
    permissions: [
      'android.permission.RECORD_AUDIO',
      'android.permission.MODIFY_AUDIO_SETTINGS',
    ],
  },
  web: {
    favicon: './assets/favicon.png',
  },
  plugins: [
    'expo-audio',
    // react-native-vision-camera v5 has no config plugin; camera and
    // microphone permissions come from ios.infoPlist above.
    [
      'expo-build-properties',
      {
        ios: {
          deploymentTarget: '16.4',
        },
      },
    ],
    'expo-asset',
    'expo-sqlite',
    // On-device face embeddings (MobileFaceNet) for recognizing people
    'react-native-fast-tflite',
    // Library picker (PHPicker); keeps the permission strings from ios.infoPlist above
    'expo-image-picker',
  ],
  extra: {
    eas: {
      projectId: 'd96cc4b9-d302-44a3-83f0-362985174c0e',
    },
    // Owner's dev keys: only for local and development builds (see resolveKeyExtra above)
    ...resolveKeyExtra(process.env),
    characterViewUrl: process.env.HIYORI_VIEW_URL,
    showTestComponents: process.env.SHOW_TEST_COMPONENTS === 'true',
    // A string, never null: Expo serializes a null extra value as {}
    debugTags: process.env.DEBUG_TAGS ?? '',
  },
});
