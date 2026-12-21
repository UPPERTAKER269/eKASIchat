import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import Constants from 'expo-constants';
import { useChat } from '@/lib/chat-context';
import type { PublicUser } from '@/shared/chat';
import { api, uploadAsset } from '@/lib/chat-api';
import {
  configureNotificationPresentation,
  registerDevicePushToken,
  unregisterDevicePushToken,
  type DeviceNotificationResult,
} from '@/lib/chat-notifications';
import { Avatar, Button, C, Field, Icon, IconButton, Notice, Sheet, Wordmark, s } from './ui';

type SettingKey = 'notifications' | 'showLastSeen' | 'readReceipts';
type Panel = 'profile' | 'password' | 'privacy' | 'about' | 'logout' | 'notifications' | 'verification' | null;
type IconName = React.ComponentProps<typeof Icon>['name'];

function messageOf(cause: unknown, fallback = 'Something went wrong. Please try again.') {
  return cause instanceof Error ? cause.message : fallback;
}

function SettingRow({
  icon, title, detail, children, onPress, last = false, danger = false, disabled = false,
}: {
  icon: IconName;
  title: string;
  detail?: string;
  children?: React.ReactNode;
  onPress?: () => void;
  last?: boolean;
  danger?: boolean;
  disabled?: boolean;
}) {
  const content = (
    <>
      <View style={[styles.rowIcon, danger && styles.dangerIcon]}>
        <Icon name={icon} size={21} color={danger ? C.red : C.forest} />
      </View>
      <View style={styles.rowCopy}>
        <Text style={[styles.rowTitle, danger && { color: C.red }]}>{title}</Text>
        {detail ? <Text style={styles.rowDetail}>{detail}</Text> : null}
      </View>
      {children ?? (onPress ? <Icon name="chevron-forward" size={18} color={C.muted} /> : null)}
    </>
  );
  const rowStyle = [styles.settingRow, !last && styles.rowBorder];
  if (onPress) {
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={title}
        accessibilityHint={detail}
        onPress={onPress}
        disabled={disabled}
        style={({ pressed }) => [rowStyle, { opacity: disabled ? 0.5 : pressed ? 0.65 : 1 }]}
      >
        {content}
      </Pressable>
    );
  }
  return <View style={rowStyle}>{content}</View>;
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>{title}</Text>
      <View style={styles.sectionCard}>{children}</View>
    </View>
  );
}

export default function SettingsScreen() {
  const { me, client, logout, reloadMe, error, setError } = useChat();
  const [panel, setPanel] = useState<Panel>(null);
  const [name, setName] = useState('');
  const [bio, setBio] = useState('');
  const [profileBusy, setProfileBusy] = useState(false);
  const [avatarBusy, setAvatarBusy] = useState(false);
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [logoutBusy, setLogoutBusy] = useState(false);
  const [refreshBusy, setRefreshBusy] = useState(false);
  const [pendingSetting, setPendingSetting] = useState<SettingKey | null>(null);
  const [overrides, setOverrides] = useState<Partial<Record<SettingKey, boolean>>>({});
  const [deviceBusy, setDeviceBusy] = useState(false);
  const [deviceResult, setDeviceResult] = useState<DeviceNotificationResult | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [verificationUsers, setVerificationUsers] = useState<PublicUser[]>([]);
  const [verificationBusy, setVerificationBusy] = useState(false);
  // Synchronous locks prevent duplicate requests before React renders disabled controls.
  const operation = useRef(false);
  const settingOperation = useRef(false);
  const deviceOperation = useRef(false);
  const notificationsEnabled = overrides.notifications ?? me?.notifications ?? false;
  const editingBusy = profileBusy || avatarBusy;
  const anyBusy = editingBusy || passwordBusy || logoutBusy || !!pendingSetting || deviceBusy || verificationBusy;
  const version = Constants.expoConfig?.version ?? 'Version unavailable';

  useEffect(() => {
    void configureNotificationPresentation(notificationsEnabled).catch((cause: unknown) => {
      setDeviceResult({
        registered: false,
        message: `Device notifications are unavailable in this runtime. ${messageOf(cause)} In-app notifications can still be used. Native push needs a configured build and testing on a real phone.`,
      });
    });
  }, [notificationsEnabled]);

  function closePanel() {
    if (anyBusy) return;
    setPanel(null);
    setPassword('');
    setConfirmation('');
    setShowPassword(false);
  }

  function openPanel(next: Panel) {
    if (anyBusy) return;
    setError(null);
    setSuccess(null);
    if (next === 'profile' && me) {
      setName(me.name);
      setBio(me.bio);
    }
    if (next === 'password') {
      setPassword('');
      setConfirmation('');
      setShowPassword(false);
    }
    setPanel(next);
    if (next === 'verification') void loadVerificationUsers();
  }

  async function loadVerificationUsers() {
    setVerificationBusy(true);
    setError(null);
    try {
      setVerificationUsers(await api<PublicUser[]>('/admin/verification/users'));
    } catch (cause) {
      setError(messageOf(cause, 'Verification accounts could not be loaded.'));
    } finally {
      setVerificationBusy(false);
    }
  }

  async function setUserVerified(user: PublicUser) {
    setVerificationBusy(true);
    setError(null);
    try {
      const updated = await api<PublicUser>(`/admin/verification/users/${user.id}`, {
        method: 'PATCH',
        body: { verified: !user.verified },
      });
      setVerificationUsers(rows => rows.map(row => row.id === updated.id ? updated : row));
    } catch (cause) {
      setError(messageOf(cause, 'The verification change could not be saved.'));
    } finally {
      setVerificationBusy(false);
    }
  }

  async function refreshProfile() {
    if (refreshBusy) return;
    setRefreshBusy(true);
    setError(null);
    try {
      await reloadMe();
      setOverrides({});
    } catch (cause) {
      setError(messageOf(cause, 'Your profile could not be loaded. Please try again.'));
    } finally {
      setRefreshBusy(false);
    }
  }

  async function saveProfile() {
    if (!me || operation.current) return;
    const trimmedName = name.trim();
    if (!trimmedName || trimmedName.length > 80 || bio.trim().length > 300) {
      setError('Enter a name of 1–80 characters and a bio of up to 300 characters.');
      return;
    }
    operation.current = true;
    setProfileBusy(true);
    setError(null);
    setSuccess(null);
    let saved = false;
    try {
      await api('/me', { method: 'PATCH', body: { name: trimmedName, bio: bio.trim() } });
      saved = true;
      await reloadMe();
      setSuccess('Your profile has been updated.');
      setPanel(null);
    } catch (cause) {
      setError(`${saved ? 'Your profile was saved, but could not be refreshed. ' : ''}${messageOf(cause)}`);
    } finally {
      operation.current = false;
      setProfileBusy(false);
    }
  }

  async function chooseAvatar() {
    if (!me || operation.current) return;
    operation.current = true;
    setAvatarBusy(true);
    setError(null);
    setSuccess(null);
    let saved = false;
    try {
      // Browser file pickers must open directly from the user gesture; do not request
      // native library permission first on web.
      if (Platform.OS !== 'web') {
        const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (!permission.granted) {
          throw new Error('Photo access was not allowed. Enable Photos access in your device settings to choose a profile image.');
        }
      }
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.85,
      });
      if (result.canceled) return;
      const asset = result.assets[0];
      if (!asset) throw new Error('No image was selected. Please try again.');
      if (asset.fileSize && asset.fileSize > 20 * 1024 * 1024) {
        throw new Error('Choose an image smaller than 20 MB.');
      }
      const extension = asset.uri.split('?')[0].match(/\.([a-zA-Z0-9]+)$/)?.[1]?.toLowerCase();
      const mimeType = asset.mimeType ?? (extension === 'png' ? 'image/png' : extension === 'webp' ? 'image/webp' : 'image/jpeg');
      const upload = await uploadAsset({
        uri: asset.uri,
        fileName: asset.fileName ?? `profile.${mimeType.split('/')[1] || 'jpg'}`,
        mimeType,
        purpose: 'avatar',
      });
      await api('/me', { method: 'PATCH', body: { avatarKey: upload.key } });
      saved = true;
      await reloadMe();
      setSuccess('Your profile photo has been updated.');
    } catch (cause) {
      setError(`${saved ? 'Your photo was saved, but could not be refreshed. ' : ''}${messageOf(cause, 'Your photo could not be uploaded.')}`);
    } finally {
      operation.current = false;
      setAvatarBusy(false);
    }
  }

  async function setupDeviceNotifications() {
    if (!me || !notificationsEnabled || deviceOperation.current || settingOperation.current) return;
    deviceOperation.current = true;
    setDeviceBusy(true);
    setError(null);
    try {
      setDeviceResult(await registerDevicePushToken(me.id));
    } catch (cause) {
      setDeviceResult({
        registered: false,
        message: `Your in-app preference is still on, but device setup did not finish. ${messageOf(cause)} Try again on a configured native build; delivery must be tested on a real phone.`,
      });
    } finally {
      deviceOperation.current = false;
      setDeviceBusy(false);
    }
  }

  async function updateSetting(key: SettingKey, value: boolean) {
    if (!me || settingOperation.current || deviceOperation.current) return;
    settingOperation.current = true;
    setPendingSetting(key);
    setError(null);
    setSuccess(null);
    let saved = false;
    try {
      await api('/me', { method: 'PATCH', body: { [key]: value } });
      saved = true;
      // Reflect only a confirmed server write. A rejected PATCH leaves the switch unchanged.
      setOverrides(current => ({ ...current, [key]: value }));
      if (key === 'notifications') {
        if (value) {
          try {
            setDeviceResult(await registerDevicePushToken(me.id));
          } catch (cause) {
            setDeviceResult({
              registered: false,
              message: `In-app notifications are on, but device setup did not finish. ${messageOf(cause)} A configured native build and a real-phone test are required for push.`,
            });
          }
        } else {
          try {
            await configureNotificationPresentation(false).catch(() => {});
            await unregisterDevicePushToken(me.id);
            setDeviceResult({ registered: false, message: 'Notifications are off and this device registration has been removed, if one was stored.' });
          } catch (cause) {
            setDeviceResult({
              registered: false,
              message: `Notifications are off on your account, but device cleanup could not finish. ${messageOf(cause)} Open device notification setup to retry removal.`,
            });
          }
        }
      }
      await reloadMe();
      setOverrides(current => {
        const next = { ...current };
        delete next[key];
        return next;
      });
    } catch (cause) {
      setError(`${saved ? 'Your preference was saved, but the latest profile could not be refreshed. Use Refresh profile to retry. ' : 'Your preference was not changed. '}${messageOf(cause)}`);
    } finally {
      settingOperation.current = false;
      setPendingSetting(null);
    }
  }

  async function removeDeviceRegistration() {
    if (!me || deviceOperation.current || settingOperation.current) return;
    deviceOperation.current = true;
    setDeviceBusy(true);
    setError(null);
    try {
      await unregisterDevicePushToken(me.id);
      setDeviceResult({ registered: false, message: 'This device registration has been removed, if one was stored. In-app notifications remain off.' });
    } catch (cause) {
      setDeviceResult({ registered: false, message: `Device cleanup failed. ${messageOf(cause)} Your account notification preference remains off; you can retry removal.` });
    } finally {
      deviceOperation.current = false;
      setDeviceBusy(false);
    }
  }

  const passwordRules = [
    { label: 'At least 12 characters', met: password.length >= 12 },
    { label: 'Uppercase and lowercase letters', met: /[a-z]/.test(password) && /[A-Z]/.test(password) },
    { label: 'A number and a symbol', met: /[0-9]/.test(password) && /[^A-Za-z0-9\s]/.test(password) },
  ];
  const strongPassword = passwordRules.every(rule => rule.met);
  const passwordMatches = !!confirmation && password === confirmation;

  async function changePassword() {
    if (operation.current) return;
    if (!strongPassword || !passwordMatches) {
      setError('Use a strong password that meets all three requirements, then enter the same password twice.');
      return;
    }
    if (!client) {
      setError('Your sign-in service is unavailable. Reconnect and try again.');
      return;
    }
    operation.current = true;
    setPasswordBusy(true);
    setError(null);
    try {
      const result = await client.auth.updateUser({ password });
      if (result.error) throw result.error;
      setPassword('');
      setConfirmation('');
      setShowPassword(false);
      setPanel(null);
      setSuccess('Your password has been changed. Use the new password the next time you sign in.');
    } catch (cause) {
      setError(messageOf(cause, 'Your password could not be changed. Please try again.'));
    } finally {
      operation.current = false;
      setPasswordBusy(false);
    }
  }

  async function confirmLogout() {
    if (!me || operation.current) return;
    if (!client) {
      setError('Your sign-in service is unavailable. Reconnect before signing out.');
      return;
    }
    operation.current = true;
    setLogoutBusy(true);
    setError(null);
    let cleanupFailed = false;
    try {
      // Cleanup must happen while the authenticated HTTP client still has its token.
      try {
        await configureNotificationPresentation(false).catch(() => {});
        await unregisterDevicePushToken(me.id);
      } catch {
        cleanupFailed = true;
      }
      // ChatProvider performs the actual Supabase auth.signOut and clears local state.
      await logout();
      setPanel(null);
      setPassword('');
      setConfirmation('');
    } catch (cause) {
      void configureNotificationPresentation(notificationsEnabled).catch(() => {});
      setError(`${messageOf(cause, 'You could not be signed out. Please try again.')}${cleanupFailed ? ' Device push cleanup also failed; it will be retried when you sign out again.' : ''}`);
    } finally {
      operation.current = false;
      setLogoutBusy(false);
    }
  }

  function settingSwitch(key: SettingKey, label: string) {
    const value = overrides[key] ?? me?.[key] ?? false;
    return (
      <View style={styles.switchArea}>
        {pendingSetting === key ? <ActivityIndicator size="small" color={C.forest} accessibilityLabel={`Saving ${label}`} /> : null}
        <Switch
          accessibilityLabel={label}
          accessibilityHint="Saves to your account"
          value={value}
          disabled={!!pendingSetting || deviceBusy || logoutBusy}
          onValueChange={next => void updateSetting(key, next)}
          trackColor={{ false: '#DDE1D5', true: C.green }}
          thumbColor={C.white}
          ios_backgroundColor="#DDE1D5"
          style={styles.switch}
        />
      </View>
    );
  }

  const sheetError = error ? <Notice text={error} error /> : null;

  if (!me) {
    return (
      <View style={styles.loading}>
        <Icon name="person-circle-outline" size={42} color={C.forest} />
        <Text style={styles.rowTitle}>Your settings</Text>
        <Text style={[s.body, { textAlign: 'center' }]}>Your profile is not available yet. Reconnect to load your account settings.</Text>
        {error ? <Notice text={error} error /> : null}
        <Button title="Load my profile" onPress={() => void refreshProfile()} busy={refreshBusy} icon="refresh-outline" />
      </View>
    );
  }

  return (
    <View style={styles.screen}>
      <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} contentContainerStyle={styles.page}>
        <View style={styles.heading}>
          <View>
            <Text style={s.eyebrow}>MAKE IT YOURS</Text>
            <Text style={[s.title, { marginTop: 7 }]}>Settings</Text>
          </View>
          <View style={styles.headingBadge}><Icon name="options-outline" size={25} color={C.forest} /></View>
        </View>
        <Text style={styles.intro}>Your space. Your people. Your way.</Text>

        {error ? (
          <View style={styles.feedback}>
            <Notice text={error} error />
            <View style={styles.feedbackActions}>
              <Pressable accessibilityRole="button" onPress={() => void refreshProfile()} disabled={refreshBusy || anyBusy} style={styles.textAction}>
                {refreshBusy ? <ActivityIndicator size="small" color={C.forest} /> : <Text style={styles.textActionLabel}>Refresh profile</Text>}
              </Pressable>
              <IconButton name="close" label="Dismiss error" onPress={() => setError(null)} />
            </View>
          </View>
        ) : null}
        {success ? <Notice text={success} /> : null}

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Edit your profile"
          onPress={() => openPanel('profile')}
          disabled={anyBusy}
          style={({ pressed }) => [styles.profileCard, { opacity: pressed ? 0.8 : 1 }]}
        >
          <Avatar name={me.name} url={me.avatarUrl} size={68} />
          <View style={styles.profileCopy}>
            <Text style={styles.profileName} numberOfLines={1}>{me.name}</Text>
            <Text style={styles.username} numberOfLines={1}>@{me.username}</Text>
            <Text style={styles.editProfile}>Edit profile <Text style={{ fontSize: 14 }}>↗</Text></Text>
          </View>
          <View style={styles.profileEdit}><Icon name="create-outline" size={20} color={C.forest} /></View>
        </Pressable>

        <Section title="YOUR PREFERENCES">
          <SettingRow icon="notifications-outline" title="Notifications" detail="New-message alerts in the app">
            {settingSwitch('notifications', 'Notifications')}
          </SettingRow>
          <SettingRow
            icon={Platform.OS === 'web' ? 'desktop-outline' : 'phone-portrait-outline'}
            title={Platform.OS === 'web' ? 'Notifications on web' : 'Device notification setup'}
            detail={Platform.OS === 'web' ? 'In-app only · no browser system push' : 'Permission, registration & delivery info'}
            onPress={() => openPanel('notifications')}
            disabled={anyBusy}
            last
          />
        </Section>
        {deviceResult ? <Notice text={deviceResult.message} error={!deviceResult.registered && notificationsEnabled && Platform.OS !== 'web'} /> : null}

        <Section title="PRIVACY & SECURITY">
          <SettingRow icon="time-outline" title="Last seen & online" detail="Let others see when you’re around">
            {settingSwitch('showLastSeen', 'Show last seen and online status')}
          </SettingRow>
          <SettingRow icon="checkmark-done-outline" title="Read receipts" detail="Let people know you’ve read a message">
            {settingSwitch('readReceipts', 'Send read receipts')}
          </SettingRow>
          <SettingRow icon="key-outline" title="Change password" detail="Keep your account secure" onPress={() => openPanel('password')} disabled={anyBusy} />
          <SettingRow icon="shield-checkmark-outline" title="Your privacy" detail="How your chats and media are protected" onPress={() => openPanel('privacy')} disabled={anyBusy} last />
        </Section>

        <Section title="A LITTLE MORE">
          <SettingRow icon="information-circle-outline" title="About eKASIchat" detail="Made for connection. Made for belonging." onPress={() => openPanel('about')} disabled={anyBusy} />
          <SettingRow icon="log-out-outline" title="Log out" detail="You can come back anytime" onPress={() => openPanel('logout')} disabled={anyBusy} danger last />
        </Section>

        {me.canVerifyUsers ? (
          <Section title="OWNER TOOLS">
            <SettingRow icon="checkmark-circle-outline" title="Verify people" detail="Manage blue verified badges for registered accounts" onPress={() => openPanel('verification')} disabled={anyBusy} last />
          </Section>
        ) : null}

        <View style={styles.footer}>
          <Text style={styles.footerBrand}>eKASIchat <Text style={{ color: C.muted, fontWeight: '400' }}>by Vukahle Productions</Text></Text>
          <Text style={styles.footerTagline}>CONNECT. CHAT. BELONG.</Text>
        </View>
      </ScrollView>

      <Sheet visible={panel === 'profile'} title="Your profile" onClose={closePanel}>
        <View style={styles.avatarEditor}>
          <Avatar name={me.name} url={me.avatarUrl} size={88} />
          <Pressable accessibilityRole="button" accessibilityLabel="Choose a profile photo" onPress={() => void chooseAvatar()} disabled={editingBusy} style={({ pressed }) => [styles.photoButton, { opacity: editingBusy ? 0.55 : pressed ? 0.75 : 1 }]}>
            {avatarBusy ? <ActivityIndicator color={C.forest} /> : <><Icon name="camera-outline" size={19} color={C.forest} /><Text style={styles.textActionLabel}>Change photo</Text></>}
          </Pressable>
          <Text style={styles.smallPrint}>Choose an image up to 20 MB. Photos save separately.</Text>
        </View>
        {sheetError}
        {success ? <Notice text={success} /> : null}
        <Field label="Display name" accessibilityLabel="Display name" value={name} onChangeText={setName} maxLength={80} editable={!editingBusy} autoCapitalize="words" autoComplete="name" placeholder="Your name" />
        <View style={{ gap: 7 }}>
          <Field label="Bio" accessibilityLabel="Bio" value={bio} onChangeText={setBio} maxLength={300} multiline numberOfLines={3} editable={!editingBusy} placeholder="A little about you…" style={styles.bioInput} />
          <Text style={styles.characterCount}>{bio.length}/300</Text>
        </View>
        <View style={styles.identityCard}>
          <Text style={styles.identityLabel}>USERNAME</Text>
          <Text style={styles.identityValue}>@{me.username}</Text>
          <Text style={[styles.identityLabel, { marginTop: 12 }]}>EMAIL</Text>
          <Text style={styles.identityValue} selectable>{me.email}</Text>
          <Text style={[styles.smallPrint, { marginTop: 10 }]}>Your username and sign-in email are not editable here.</Text>
        </View>
        <Button title="Save changes" onPress={() => void saveProfile()} busy={profileBusy} disabled={avatarBusy || !name.trim() || (name.trim() === me.name && bio.trim() === me.bio)} icon="checkmark-outline" />
      </Sheet>

      <Sheet visible={panel === 'password'} title="Change password" onClose={closePanel}>
        <Text style={s.body}>Choose a unique password you don’t use for another account.</Text>
        {sheetError}
        <Field label="New password" accessibilityLabel="New password" value={password} onChangeText={setPassword} secureTextEntry={!showPassword} editable={!passwordBusy} autoCapitalize="none" autoCorrect={false} autoComplete="new-password" textContentType="newPassword" maxLength={128} placeholder="Enter a strong password" />
        <Field label="Confirm new password" accessibilityLabel="Confirm new password" value={confirmation} onChangeText={setConfirmation} secureTextEntry={!showPassword} editable={!passwordBusy} autoCapitalize="none" autoCorrect={false} autoComplete="new-password" textContentType="newPassword" maxLength={128} placeholder="Enter it again" />
        <Pressable accessibilityRole="checkbox" accessibilityLabel="Show passwords" accessibilityState={{ checked: showPassword }} disabled={passwordBusy} onPress={() => setShowPassword(value => !value)} style={styles.showPassword}>
          <Icon name={showPassword ? 'checkbox' : 'square-outline'} size={22} color={C.forest} />
          <Text style={styles.textActionLabel}>Show passwords</Text>
        </Pressable>
        <View style={styles.passwordRules}>
          {passwordRules.map(rule => (
            <View key={rule.label} style={styles.rule}>
              <Icon name={rule.met ? 'checkmark-circle' : 'ellipse-outline'} size={17} color={rule.met ? C.forest : C.muted} />
              <Text style={[styles.ruleText, rule.met && { color: C.forest }]}>{rule.label}</Text>
            </View>
          ))}
          {confirmation ? <Text style={[styles.ruleText, { color: passwordMatches ? C.forest : C.red }]}>{passwordMatches ? 'Passwords match' : 'Passwords do not match yet'}</Text> : null}
        </View>
        <Button title="Update password" onPress={() => void changePassword()} busy={passwordBusy} disabled={!strongPassword || !passwordMatches} icon="lock-closed-outline" />
      </Sheet>

      <Sheet visible={panel === 'notifications'} title="Notifications" onClose={closePanel}>
        <Notice text={notificationsEnabled ? 'Your account’s in-app notification preference is on.' : 'Your account’s notification preference is off. Turn on Notifications in Settings to enable in-app alerts.'} />
        {Platform.OS === 'web' ? (
          <>
            <Text style={s.body}>On web, eKASIchat supports in-app new-message notifications while the app is open. Browser system push and background notifications are not enabled.</Text>
            <Text style={s.body}>For phone notifications, use a configured native build, allow notification permission, and register the device. A web preview does not verify native push delivery.</Text>
          </>
        ) : (
          <>
            <Text style={s.body}>Your in-app preference and this phone’s permission are separate. Denying system permission does not turn off your saved in-app preference.</Text>
            <Notice text={deviceResult?.message ?? 'This screen has not verified device registration or delivery. Device push needs an Expo project ID, native push credentials, permission, and a real phone. Some preview runtimes do not support remote push.'} error={!!deviceResult && !deviceResult.registered && notificationsEnabled} />
            {notificationsEnabled ? (
              <Button title={deviceResult?.registered ? 'Refresh device registration' : 'Set up device notifications'} onPress={() => void setupDeviceNotifications()} busy={deviceBusy} disabled={!!pendingSetting} icon="notifications-outline" />
            ) : (
              <Button title="Remove device registration" onPress={() => void removeDeviceRegistration()} busy={deviceBusy} disabled={!!pendingSetting} secondary icon="notifications-off-outline" />
            )}
            <Button title="Open phone settings" secondary onPress={() => {
              void Linking.openSettings().catch(cause => setError(messageOf(cause, 'Device settings could not be opened. Open them from your phone instead.')));
            }} disabled={deviceBusy} icon="open-outline" />
            {sheetError}
          </>
        )}
      </Sheet>

      <Sheet visible={panel === 'verification'} title="Verify people" onClose={closePanel}>
        <Text style={s.body}>Only the owner account can manage these badges. Changes apply to real registered eKASIchat accounts.</Text>
        {verificationBusy && <ActivityIndicator color={C.forest} />}
        {verificationUsers.map(user => (
          <View key={user.id} style={[styles.settingRow, styles.rowBorder]}>
            <Avatar name={user.name} url={user.avatarUrl} size={42} />
            <View style={styles.rowCopy}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                <Text style={styles.rowTitle}>{user.name}</Text>
                {user.verified ? <Icon name="checkmark-circle" size={17} color="#1687E8" /> : null}
              </View>
              <Text style={styles.rowDetail}>@{user.username}</Text>
            </View>
            <Pressable accessibilityRole="switch" accessibilityState={{ checked: user.verified }} onPress={() => void setUserVerified(user)} disabled={verificationBusy} style={[styles.badgeToggle, user.verified && styles.badgeToggleOn]}>
              <Text style={styles.badgeToggleText}>{user.verified ? 'Verified' : 'Verify'}</Text>
            </Pressable>
          </View>
        ))}
        {!verificationBusy && verificationUsers.length === 0 ? <Text style={s.body}>No registered accounts are available.</Text> : null}
        {sheetError}
      </Sheet>

      <Sheet visible={panel === 'privacy'} title="Your privacy" onClose={closePanel}>
        <View style={styles.infoHero}><Icon name="shield-checkmark-outline" size={31} color={C.forest} /><Text style={styles.infoTitle}>Private spaces, clear boundaries.</Text></View>
        <Text style={s.body}>Your account is authenticated, and the server checks who can access conversations, messages, group actions, and private media. Conversation membership controls who can read or send messages.</Text>
        <Text style={s.body}>Connections to the hosted service use HTTPS/TLS to protect data in transit. Messages are processed and stored by the service. Chats are not end-to-end encrypted; the server can access their contents.</Text>
        <Text style={s.body}>Media is kept in private storage. After an authorized request, the server issues a signed media link that can remain usable for up to 5 minutes. Anyone with a still-valid signed link may be able to open that file, so do not share those links.</Text>
        <Text style={s.body}>Last seen & online controls your presence visibility. Read receipts controls whether your reads are shared. These settings do not remove messages, hide your membership, or revoke a media link that is already valid.</Text>
      </Sheet>

      <Sheet visible={panel === 'about'} title="A little about us" onClose={closePanel}>
        <View style={styles.aboutBrand}><Wordmark large /><Text style={styles.aboutTagline}>CONNECT. CHAT. BELONG.</Text></View>
        <Text style={styles.aboutHeadline}>A little closer to your people.</Text>
        <Text style={s.body}>eKASIchat brings your conversations and communities into one place. Share everyday moments, catch up with your people, and make room for belonging.</Text>
        <View style={styles.identityCard}>
          <Text style={styles.identityLabel}>CREATED BY</Text><Text style={styles.identityValue}>Vukahle Productions</Text>
          <Text style={[styles.identityLabel, { marginTop: 16 }]}>APP VERSION</Text><Text style={styles.identityValue}>{version}</Text>
          <Text style={[styles.smallPrint, { marginTop: 12 }]}>{Platform.OS === 'web' ? 'You’re using the web experience.' : 'Native device experience. Phone-only features require device verification.'}</Text>
        </View>
      </Sheet>

      <Sheet visible={panel === 'logout'} title="Log out?" onClose={closePanel}>
        <View style={styles.logoutMark}><Icon name="log-out-outline" size={31} color={C.forest} /></View>
        <Text style={styles.infoTitle}>See you around, {me.name.split(' ')[0]}.</Text>
        <Text style={s.body}>You’ll be signed out of eKASIchat on this device. Your conversations stay with your account. Make sure you know your password before leaving.</Text>
        <Text style={styles.smallPrint}>We’ll try to remove this device’s push registration before signing out. Device cleanup is best effort when the network is unavailable.</Text>
        {sheetError}
        <Button title="Yes, log out" onPress={() => void confirmLogout()} busy={logoutBusy} icon="log-out-outline" />
        <Button title="Stay here" onPress={closePanel} secondary disabled={logoutBusy} />
      </Sheet>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: C.bg },
  page: { width: '100%', maxWidth: 640, alignSelf: 'center', paddingHorizontal: 24, paddingTop: 25, paddingBottom: 38, gap: 23 },
  heading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  headingBadge: { width: 48, height: 48, borderRadius: 18, backgroundColor: C.pale, alignItems: 'center', justifyContent: 'center' },
  intro: { color: C.muted, fontSize: 14, lineHeight: 21, marginTop: -12 },
  profileCard: { flexDirection: 'row', alignItems: 'center', gap: 16, padding: 18, borderRadius: 24, backgroundColor: C.white, borderWidth: 1, borderColor: C.line },
  profileCopy: { flex: 1, minWidth: 0, gap: 3 },
  profileName: { fontSize: 20, fontWeight: '700', color: C.ink, letterSpacing: -0.5 },
  username: { color: C.muted, fontSize: 13 },
  editProfile: { fontSize: 12, fontWeight: '700', color: C.forest, marginTop: 6 },
  profileEdit: { width: 34, height: 34, borderRadius: 12, backgroundColor: C.pale, alignItems: 'center', justifyContent: 'center' },
  section: { gap: 10 },
  sectionTitle: { fontSize: 10, fontWeight: '700', letterSpacing: 1.8, color: C.muted, paddingLeft: 3 },
  sectionCard: { backgroundColor: C.white, borderRadius: 23, borderWidth: 1, borderColor: C.line, paddingHorizontal: 15 },
  settingRow: { minHeight: 80, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14 },
  rowBorder: { borderBottomWidth: 1, borderBottomColor: C.line },
  rowIcon: { width: 38, height: 38, borderRadius: 13, backgroundColor: C.pale, alignItems: 'center', justifyContent: 'center' },
  dangerIcon: { backgroundColor: '#FBEFEA' },
  rowCopy: { flex: 1, minWidth: 0, gap: 4 },
  rowTitle: { color: C.ink, fontWeight: '600', fontSize: 14 },
  rowDetail: { color: C.muted, fontSize: 11, lineHeight: 16 },
  badgeToggle: { paddingHorizontal: 10, paddingVertical: 8, borderRadius: 14, backgroundColor: C.pale },
  badgeToggleOn: { backgroundColor: '#E6F3FF' },
  badgeToggleText: { color: '#1687E8', fontSize: 11, fontWeight: '700' },
  switchArea: { minHeight: 44, minWidth: 51, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 5 },
  switch: { minHeight: 44 },
  feedback: { gap: 0 },
  feedbackActions: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 6 },
  textAction: { minHeight: 44, paddingHorizontal: 12, justifyContent: 'center' },
  textActionLabel: { color: C.forest, fontSize: 13, fontWeight: '700' },
  footer: { alignItems: 'center', gap: 9, paddingTop: 5 },
  footerBrand: { color: C.forest, fontSize: 11, fontWeight: '700' },
  footerTagline: { color: C.muted, fontSize: 8, letterSpacing: 2 },
  avatarEditor: { alignItems: 'center', gap: 12 },
  photoButton: { minHeight: 44, borderRadius: 14, backgroundColor: C.pale, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 17 },
  smallPrint: { color: C.muted, fontSize: 12, lineHeight: 18 },
  bioInput: { minHeight: 102, textAlignVertical: 'top', paddingTop: 15, paddingBottom: 15 },
  characterCount: { textAlign: 'right', color: C.muted, fontSize: 11 },
  identityCard: { backgroundColor: C.pale, borderRadius: 18, padding: 18 },
  identityLabel: { color: C.muted, letterSpacing: 1.2, fontWeight: '700', fontSize: 9 },
  identityValue: { color: C.ink, fontSize: 14, marginTop: 5, lineHeight: 20 },
  showPassword: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: -10, marginBottom: -8 },
  passwordRules: { borderRadius: 18, backgroundColor: C.pale, padding: 16, gap: 12 },
  rule: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  ruleText: { color: C.muted, fontSize: 12, lineHeight: 18, flexShrink: 1 },
  infoHero: { gap: 14 },
  infoTitle: { color: C.ink, fontWeight: '600', fontSize: 21, lineHeight: 29, letterSpacing: -0.5 },
  aboutBrand: { alignItems: 'center', gap: 15, paddingVertical: 18 },
  aboutTagline: { color: C.forest, fontSize: 9, fontWeight: '700', letterSpacing: 2.6 },
  aboutHeadline: { fontSize: 27, fontWeight: '700', letterSpacing: -0.8, color: C.ink, lineHeight: 34 },
  logoutMark: { width: 62, height: 62, borderRadius: 22, backgroundColor: C.pale, alignItems: 'center', justifyContent: 'center' },
  loading: { flex: 1, backgroundColor: C.bg, padding: 30, gap: 20, justifyContent: 'center', alignItems: 'stretch' },
});
