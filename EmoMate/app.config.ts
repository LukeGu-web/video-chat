import { ExpoConfig, ConfigContext } from 'expo/config';
import * as dotenv from 'dotenv';
dotenv.config();

/**
 * Decides which values from .env may be written into the app config `extra`.
 * The Google iOS OAuth client id (Gmail assistant) goes into every build: it is
 * a public identifier, not a secret. The owner's API keys go only into local
 * runs (no EAS profile) and the `development` profile; preview and production
 * builds never carry them.
 * Defined here because Expo cannot import other .ts files from app.config.ts.
 */
export function resolveKeyExtra(
  env: Record<string, string | undefined>
): { claudeApiKey?: string; fishAudioApiKey?: string; googleIosClientId?: string } {
  const googleIosClientId = env.GOOGLE_IOS_CLIENT_ID;
  const profile = env.EAS_BUILD_PROFILE;
  if (profile !== undefined && profile !== 'development') return { googleIosClientId };
  return {
    claudeApiKey: env.CLAUDE_API_KEY,
    fishAudioApiKey: env.FISH_AUDIO_API_KEY,
    googleIosClientId,
  };
}

/**
 * Google iOS clients use the reversed client id as their URL scheme:
 * "123-abc.apps.googleusercontent.com" -> "com.googleusercontent.apps.123-abc".
 */
export function reversedClientId(clientId: string): string {
  return clientId.split('.').reverse().join('.');
}

/**
 * The `development` EAS build installs as a separate app ("Yume Dev", own
 * bundle id and icon) so it can sit next to the TestFlight build on one phone.
 * Keyed on APP_VARIANT from the eas.json profile `env`: EAS CLI resolves
 * credentials and the target locally, where EAS_BUILD_PROFILE is not set.
 * The Expo `name` (and so the native target "Yume") stays the same; only the
 * home-screen name changes. It uses its own Google OAuth iOS client,
 * registered for the `.dev` bundle id; preview and production use the client
 * registered for `com.lukeguexpo.emomate`.
 */
export function appVariant(
  env: Record<string, string | undefined>
): { displayName: string; bundleIdentifier: string; icon: string } {
  if (env.APP_VARIANT === 'development') {
    return {
      displayName: 'Yume Dev',
      bundleIdentifier: 'com.lukeguexpo.emomate.dev',
      icon: './assets/icon-dev.png',
    };
  }
  return {
    displayName: 'Yume',
    bundleIdentifier: 'com.lukeguexpo.emomate',
    icon: './assets/icon.png',
  };
}

const googleIosClientId = resolveKeyExtra(process.env).googleIosClientId;
const variant = appVariant(process.env);

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export default ({ config }: ConfigContext): any => ({
  ...config,
  name: 'Yume',
  slug: 'EmoMate',
  version: '1.0.0',
  orientation: 'portrait',
  icon: variant.icon,
  userInterfaceStyle: 'light',
  newArchEnabled: true,
  ios: {
    supportsTablet: false,
    bundleIdentifier: variant.bundleIdentifier,
    infoPlist: {
      CFBundleDisplayName: variant.displayName,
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
      // Assistant: calendar and reminders (expo-calendar). iOS 17+ asks for
      // full access; the older keys cover iOS 16 (deployment target 16.4).
      NSCalendarsFullAccessUsageDescription:
        'Yume reads and adds events in your calendars when you ask, like checking your schedule or noting down a plan.',
      NSCalendarsUsageDescription:
        'Yume reads and adds events in your calendars when you ask, like checking your schedule or noting down a plan.',
      NSRemindersFullAccessUsageDescription:
        'Yume reads and adds reminders when you ask, like noting down something you need to do.',
      NSRemindersUsageDescription:
        'Yume reads and adds reminders when you ask, like noting down something you need to do.',
      // Assistant: check whether the Gmail app is installed before opening a draft in it
      LSApplicationQueriesSchemes: ['googlegmail'],
      // Assistant: Google OAuth redirect scheme (any build profile, when a client id is configured)
      ...(googleIosClientId
        ? { CFBundleURLTypes: [{ CFBundleURLSchemes: [reversedClientId(googleIosClientId)] }] }
        : {}),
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
    // Full-screen illustration as the launch screen (cover crops the sides on tall phones)
    [
      'expo-splash-screen',
      {
        image: './assets/splash.png',
        resizeMode: 'cover',
        enableFullScreenImage_legacy: true,
        backgroundColor: '#f6dce6',
      },
    ],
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
    // In-app browser sheet for the Google OAuth sign-in (expo-auth-session)
    'expo-web-browser',
  ],
  extra: {
    eas: {
      projectId: 'd96cc4b9-d302-44a3-83f0-362985174c0e',
    },
    // Owner's API keys only for local and development builds; Google client id in all builds (see resolveKeyExtra)
    ...resolveKeyExtra(process.env),
    characterViewUrl: process.env.HIYORI_VIEW_URL,
    showTestComponents: process.env.SHOW_TEST_COMPONENTS === 'true',
    // A string, never null: Expo serializes a null extra value as {}
    debugTags: process.env.DEBUG_TAGS ?? '',
  },
});
