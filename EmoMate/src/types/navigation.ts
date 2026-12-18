/**
 * Navigation Type Definitions
 *
 * Centralized navigation types for the EmoMate application.
 * This file defines all navigation route parameters for type-safe navigation.
 */

import {
  NativeStackNavigationProp,
  NativeStackScreenProps,
} from '@react-navigation/native-stack';

/**
 * Root Stack Navigator Parameter List
 *
 * Defines all routes and their parameters in the app's navigation stack.
 */
export type RootStackParamList = {
  Welcome: undefined;
  Home: undefined;
  Settings: undefined;
  ChatHistory: undefined;
  ObservationTimeline: undefined;
  AssistantLog: undefined;
  Gmail: undefined;
  SpeechRecognition: undefined;
  People: undefined;
  PersonDetail: { personId: string };
  ApiKeys: { mode: 'setup' | 'edit' };
};

/**
 * Navigation prop types for each screen
 */
export type WelcomeScreenNavigationProp = NativeStackNavigationProp<
  RootStackParamList,
  'Welcome'
>;

export type HomeScreenNavigationProp = NativeStackNavigationProp<
  RootStackParamList,
  'Home'
>;

export type ChatHistoryScreenNavigationProp = NativeStackNavigationProp<
  RootStackParamList,
  'ChatHistory'
>;

export type ObservationTimelineScreenNavigationProp = NativeStackNavigationProp<
  RootStackParamList,
  'ObservationTimeline'
>;

export type AssistantLogScreenNavigationProp = NativeStackNavigationProp<RootStackParamList, 'AssistantLog'>;

export type GmailScreenNavigationProp = NativeStackNavigationProp<RootStackParamList, 'Gmail'>;

export type SpeechRecognitionScreenNavigationProp = NativeStackNavigationProp<
  RootStackParamList,
  'SpeechRecognition'
>;

export type PeopleScreenNavigationProp = NativeStackNavigationProp<RootStackParamList, 'People'>;

export type PersonDetailScreenNavigationProp = NativeStackNavigationProp<RootStackParamList, 'PersonDetail'>;

export type ApiKeysScreenNavigationProp = NativeStackNavigationProp<
  RootStackParamList,
  'ApiKeys'
>;

export type ApiKeysScreenProps = NativeStackScreenProps<
  RootStackParamList,
  'ApiKeys'
>;

export type SettingsScreenNavigationProp = NativeStackNavigationProp<RootStackParamList, 'Settings'>;
