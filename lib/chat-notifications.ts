import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import { Platform } from 'react-native';
import { api } from './chat-api';

export interface DeviceNotificationResult {
  registered: boolean;
  message: string;
  canOpenSettings?: boolean;
}

let presentNotifications = false;
const tokenKey = (userId: number) => `ekasichat.push-token.${userId}`;

async function readTokens(userId: number): Promise<string[]> {
  const value = await AsyncStorage.getItem(tokenKey(userId));
  if (!value) return [];
  // Also accept a previously stored single token.
  if (!value.startsWith('[')) return [value];
  const parsed: unknown = JSON.parse(value);
  if (!Array.isArray(parsed) || !parsed.every(token => typeof token === 'string')) {
    throw new Error('This device’s saved push registration could not be read.');
  }
  return parsed;
}

async function storeTokens(userId: number, tokens: string[]): Promise<void> {
  if (tokens.length) await AsyncStorage.setItem(tokenKey(userId), JSON.stringify(tokens));
  else await AsyncStorage.removeItem(tokenKey(userId));
}

/** Native modules are never loaded on web. The handler uses the latest preference. */
export async function configureNotificationPresentation(enabled: boolean): Promise<void> {
  presentNotifications = enabled;
  if (Platform.OS === 'web') return;
  const Notifications = await import('expo-notifications');
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: presentNotifications,
      shouldShowList: presentNotifications,
      shouldPlaySound: presentNotifications,
      shouldSetBadge: false,
    }),
  });
}

/** Register only after the user has enabled their independent in-app preference. */
export async function registerDevicePushToken(userId: number): Promise<DeviceNotificationResult> {
  if (Platform.OS === 'web') {
    return {
      registered: false,
      message: 'Web supports in-app notifications while eKASIchat is open. Browser system push is not enabled.',
    };
  }

  const projectId = Constants.easConfig?.projectId ?? Constants.expoConfig?.extra?.eas?.projectId;
  if (typeof projectId !== 'string' || !projectId.trim()) {
    return {
      registered: false,
      message: 'Your in-app preference is saved. Device push is not configured for this build: an Expo project ID and native push credentials are required. A configured build must be tested on a real phone.',
    };
  }

  const Notifications = await import('expo-notifications');
  await configureNotificationPresentation(true);
  // Android needs a notification channel before requesting notification permission.
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('default', {
      name: 'Messages',
      importance: Notifications.AndroidImportance.DEFAULT,
      lightColor: '#B7E66B',
    });
  }
  let permission = await Notifications.getPermissionsAsync();
  const allowed = () => permission.granted ||
    permission.ios?.status === Notifications.IosAuthorizationStatus.PROVISIONAL ||
    permission.ios?.status === Notifications.IosAuthorizationStatus.EPHEMERAL;
  if (!allowed() && permission.canAskAgain) {
    permission = await Notifications.requestPermissionsAsync({
      ios: { allowAlert: true, allowBadge: true, allowSound: true },
    });
  }
  if (!allowed()) {
    return {
      registered: false,
      message: 'In-app notifications are on, but this phone has not allowed system notifications. You can allow them in your device settings, then try setup again.',
      canOpenSettings: true,
    };
  }

  const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId });
  if (!token) throw new Error('This device did not return a push token. Try again on a configured native build.');
  const previous = await readTokens(userId);
  let retained = [...new Set([...previous, token])];
  // Save first so a failed HTTP response can still be followed by a cleanup attempt.
  await storeTokens(userId, retained);
  await api('/push-token', { method: 'POST', body: { token } });
  let cleanupFailed = false;
  for (const oldToken of previous) {
    if (oldToken === token) continue;
    try {
      await api('/push-token', { method: 'DELETE', body: { token: oldToken } });
      retained = retained.filter(value => value !== oldToken);
    } catch {
      cleanupFailed = true;
    }
  }
  await storeTokens(userId, retained);
  return {
    registered: true,
    message: `${cleanupFailed ? 'This device is registered, but an older registration could not be removed. Retry setup to clean it up. ' : 'This device is registered for notifications. '}Delivery still depends on native push credentials, network access, and phone settings; registration is not a delivery test.`,
  };
}

/** Call while authentication is still available, before signing out. */
export async function unregisterDevicePushToken(userId: number): Promise<void> {
  if (Platform.OS === 'web') return;
  let retained = await readTokens(userId);
  let failure: unknown;
  for (const token of [...retained]) {
    try {
      await api('/push-token', { method: 'DELETE', body: { token } });
      retained = retained.filter(value => value !== token);
    } catch (cause) {
      failure = cause;
    }
  }
  // Retain only failed registrations so disabling/sign-out can retry cleanup.
  await storeTokens(userId, retained);
  if (failure) throw failure;
}
