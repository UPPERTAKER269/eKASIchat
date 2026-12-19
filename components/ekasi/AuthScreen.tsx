import React, { useState } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useChat, authRedirect } from "@/lib/chat-context";
import { api } from "@/lib/chat-api";
import {
  Button,
  C,
  EmptyMark,
  Field,
  Icon,
  IconButton,
  Notice,
  Sheet,
  Wordmark,
  s,
} from "./ui";
type Mode = "login" | "signup" | "forgot" | "reset";
export default function AuthScreen({ reset = false }: { reset?: boolean }) {
  const { client, error: connectionError, retry, setRecovering } = useChat();
  const [mode, setMode] = useState<Mode>(reset ? "reset" : "login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [username, setUsername] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [privacy, setPrivacy] = useState(false);
  const { width } = useWindowDimensions();
  const wide = width >= 950;
  const insets = useSafeAreaInsets();
  const switchMode = (next: Mode) => {
    setMode(next);
    setError("");
    setNotice("");
    setPassword("");
  };
  async function submit() {
    setError("");
    setNotice("");
    if (!client) {
      setError("Unable to connect to Supabase. Please retry.");
      return;
    }
    if (mode !== "reset" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setError("Enter a valid email address.");
      return;
    }
    if (mode !== "forgot" && password.length < 8) {
      setError("Use a password with at least 8 characters.");
      return;
    }
    setBusy(true);
    try {
      if (mode === "login") {
        const r = await client.auth.signInWithPassword({
          email: email.trim(),
          password,
        });
        if (r.error) throw r.error;
      } else if (mode === "signup") {
        if (!name.trim()) throw new Error("Tell us what to call you.");
        if (!/^[a-z0-9_]{3,30}$/.test(username))
          throw new Error(
            "Use 3–30 lowercase letters, numbers or underscores for your username.",
          );
        const check = await api<{ available: boolean }>(
          `/auth/check-username?username=${encodeURIComponent(username)}`,
        );
        if (!check.available)
          throw new Error("That username is taken. Try another one.");
        const r = await client.auth.signUp({
          email: email.trim(),
          password,
          options: {
            data: { name: name.trim(), username },
            emailRedirectTo: authRedirect(),
          },
        });
        if (r.error) throw r.error;
        if (!r.data.session) {
          setNotice(
            "Check your email to confirm your account, then come back to sign in.",
          );
          setMode("login");
        }
      } else if (mode === "forgot") {
        const r = await client.auth.resetPasswordForEmail(email.trim(), {
          redirectTo: authRedirect(true),
        });
        if (r.error) throw r.error;
        setNotice(
          "If an account exists for this email, a password-reset link is on its way. Open it on this device.",
        );
      } else {
        const r = await client.auth.updateUser({ password });
        if (r.error) throw r.error;
        setRecovering(false);
        setNotice("Your password has been updated.");
        setMode("login");
      }
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Could not complete this request.",
      );
    } finally {
      setBusy(false);
    }
  }
  const form = (
    <View style={[styles.form, wide && { padding: 44, maxWidth: 490 }]}>
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          marginBottom: 26,
        }}
      >
        <Text style={s.eyebrow}>
          {mode === "signup"
            ? "MAKE YOURSELF AT HOME"
            : mode === "forgot"
              ? "BACK TO YOUR PEOPLE"
              : mode === "reset"
                ? "A FRESH START"
                : "YOUR NEXT HELLO STARTS HERE"}
        </Text>
        <View style={styles.signal}>
          <View style={styles.dot} />
          <Text style={{ fontSize: 10, fontWeight: "600", color: C.forest }}>
            REAL CONNECTIONS
          </Text>
        </View>
      </View>
      {mode === "login" || mode === "signup" ? (
        <View style={styles.segment}>
          {(["login", "signup"] as Mode[]).map((m) => (
            <Pressable
              accessibilityRole="tab"
              accessibilityState={{ selected: mode === m }}
              key={m}
              onPress={() => switchMode(m)}
              style={[styles.segmentTab, mode === m && styles.segmentActive]}
            >
              <Text
                style={{
                  color: mode === m ? C.ink : C.muted,
                  fontWeight: mode === m ? "700" : "500",
                  fontSize: 14,
                }}
              >
                {m === "login" ? "Log in" : "Create account"}
              </Text>
            </Pressable>
          ))}
        </View>
      ) : (
        <Pressable
          onPress={() => {
            switchMode("login");
            if (reset) setRecovering(false);
          }}
          style={[s.row, { marginBottom: 24 }]}
        >
          <Icon name="arrow-back" size={18} />
          <Text style={{ fontSize: 13, color: C.ink }}>Back to log in</Text>
        </Pressable>
      )}
      <Text
        style={{
          fontSize: 27,
          fontWeight: "700",
          color: C.ink,
          letterSpacing: -0.8,
          marginBottom: 8,
        }}
      >
        {mode === "login"
          ? "Good to have you here."
          : mode === "signup"
            ? "Find your kind of connection."
            : mode === "forgot"
              ? "Forgot your password?"
              : "Choose a new password."}
      </Text>
      <Text style={[s.body, { marginBottom: 28 }]}>
        {mode === "login"
          ? "Pick up where you left off. Your people are a message away."
          : mode === "signup"
            ? "A little about you. A whole world to connect with."
            : mode === "forgot"
              ? "We’ll email you a secure link to reset it."
              : "Keep your account yours. Use at least 8 characters."}
      </Text>
      <View style={{ gap: 17 }}>
        {mode === "signup" && (
          <>
            <Field
              label="YOUR NAME"
              placeholder="What should we call you?"
              value={name}
              onChangeText={setName}
              maxLength={80}
              autoComplete="name"
            />
            <Field
              label="CHOOSE A USERNAME"
              placeholder="e.g. your_name"
              value={username}
              onChangeText={(v) =>
                setUsername(v.toLowerCase().replace(/\s/g, ""))
              }
              autoCapitalize="none"
              autoCorrect={false}
              maxLength={30}
            />
          </>
        )}
        {mode !== "reset" && (
          <Field
            label="EMAIL ADDRESS"
            placeholder="you@example.com"
            keyboardType="email-address"
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="email"
            value={email}
            onChangeText={setEmail}
          />
        )}
        {mode !== "forgot" && (
          <View>
            <Text style={[s.label, { marginBottom: 8 }]}>PASSWORD</Text>
            <View>
              <Field
                placeholder={
                  mode === "signup"
                    ? "At least 8 characters"
                    : "Enter your password"
                }
                value={password}
                onChangeText={setPassword}
                secureTextEntry={!showPassword}
                autoComplete={
                  mode === "login" ? "current-password" : "new-password"
                }
                style={{ paddingRight: 52 }}
                onSubmitEditing={() => void submit()}
              />
              <IconButton
                style={{ position: "absolute", right: 6, top: 5 }}
                name={showPassword ? "eye-off-outline" : "eye-outline"}
                label={showPassword ? "Hide password" : "Show password"}
                onPress={() => setShowPassword((v) => !v)}
              />
            </View>
          </View>
        )}
        {mode === "login" && (
          <Pressable
            onPress={() => switchMode("forgot")}
            style={{ alignSelf: "flex-end", paddingVertical: 2 }}
          >
            <Text style={{ fontSize: 12, fontWeight: "600", color: C.forest }}>
              Forgot password?
            </Text>
          </Pressable>
        )}
        {(error || connectionError) && (
          <Notice error text={error || connectionError!} />
        )}{" "}
        {!!notice && <Notice text={notice} />}
        <Button
          title={
            mode === "login"
              ? "Let’s chat"
              : mode === "signup"
                ? "Create my account"
                : mode === "forgot"
                  ? "Send reset link"
                  : "Save new password"
          }
          icon="arrow-forward"
          busy={busy}
          onPress={() => void submit()}
        />
        {!client && (
          <Button title="Retry connection" secondary onPress={retry} />
        )}
      </View>
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "center",
          gap: 6,
          marginTop: 23,
        }}
      >
        <Icon name="lock-closed-outline" color={C.muted} size={12} />
        <Text style={{ fontSize: 11, color: C.muted }}>
          Your space. Your conversations.
        </Text>
        <Pressable onPress={() => setPrivacy(true)}>
          <Text
            style={{
              fontSize: 11,
              color: C.forest,
              textDecorationLine: "underline",
            }}
          >
            Privacy
          </Text>
        </Pressable>
      </View>
    </View>
  );
  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: C.bg }}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          flexGrow: 1,
          paddingTop: Math.max(insets.top, 22),
          paddingBottom: Math.max(insets.bottom, 20),
        }}
      >
        <View style={[styles.top, wide && { paddingHorizontal: 56 }]}>
          <Wordmark />
          <Text style={styles.byline}>BY VUKAHLE PRODUCTIONS</Text>
        </View>
        <View
          style={[
            styles.main,
            wide && {
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "center",
              gap: 90,
              paddingVertical: 38,
              paddingHorizontal: 70,
            },
          ]}
        >
          <View
            style={[
              styles.intro,
              wide && { flex: 1, maxWidth: 480, paddingHorizontal: 0 },
            ]}
          >
            <View
              style={{
                flexDirection: "row",
                gap: 7,
                alignItems: "center",
                marginBottom: wide ? 28 : 20,
              }}
            >
              <View style={styles.dot} />
              <Text style={[s.eyebrow, { color: C.forest }]}>
                A LITTLE CLOSER. EVERY DAY.
              </Text>
            </View>
            <Text
              style={[
                styles.headline,
                wide && { fontSize: 72, lineHeight: 78 },
              ]}
            >
              Your people.{"\n"}Your{" "}
              <Text
                style={{
                  color: C.forest,
                  fontStyle: "italic",
                  fontWeight: "400",
                }}
              >
                space.
              </Text>
            </Text>
            <Text
              style={[
                s.body,
                {
                  maxWidth: 340,
                  marginTop: 18,
                  fontSize: wide ? 17 : 14,
                  lineHeight: wide ? 27 : 22,
                },
              ]}
            >
              From the everyday check-ins to the conversations that matter.
              There’s a place for all of it.
            </Text>
            {wide ? (
              <View style={{ marginTop: 44, alignItems: "flex-start" }}>
                <EmptyMark />
                <View style={{ flexDirection: "row", gap: 24, marginTop: 8 }}>
                  {[
                    ["chatbubble-outline", "Real-time chats"],
                    ["mic-outline", "Voice notes"],
                    ["people-outline", "Your community"],
                  ].map(([icon, label]) => (
                    <View key={label} style={{ gap: 8 }}>
                      <Icon name={icon as any} color={C.forest} size={20} />
                      <Text
                        style={{
                          fontSize: 11,
                          color: C.forest,
                          fontWeight: "500",
                        }}
                      >
                        {label}
                      </Text>
                    </View>
                  ))}
                </View>
              </View>
            ) : (
              <View style={styles.mobileTags}>
                {["Connect freely", "Chat simply", "Belong always"].map((t) => (
                  <Text
                    key={t}
                    style={{ fontSize: 10, color: C.forest, fontWeight: "500" }}
                  >
                    {t}
                  </Text>
                ))}
              </View>
            )}
          </View>
          {form}
        </View>
        <View
          style={{
            alignItems: "center",
            gap: 6,
            paddingHorizontal: 20,
            paddingTop: 24,
          }}
        >
          <Text
            style={{
              fontSize: 9,
              letterSpacing: 3,
              color: C.forest,
              fontWeight: "700",
            }}
          >
            CONNECT. CHAT. BELONG.
          </Text>
          <Text style={{ fontSize: 10, color: C.muted }}>
            Made for real people, by Vukahle Productions.
          </Text>
        </View>
      </ScrollView>
      <Sheet
        visible={privacy}
        title="Your space stays yours"
        onClose={() => setPrivacy(false)}
      >
        <Text style={s.body}>
          Your account is secured by Supabase Authentication. Conversations and
          shared files are accessible only to their members through server
          access controls. The app does not claim end-to-end encryption.
        </Text>
        <Text style={s.body}>
          Your name, username, bio and profile photo can be found by registered
          users. Your email stays private. You control read receipts, last-seen
          visibility and notifications in Settings.
        </Text>
        <Text style={s.body}>
          No demo accounts or conversations are added. Your first chat begins
          when you connect with another registered person.
        </Text>
      </Sheet>
    </KeyboardAvoidingView>
  );
}
const styles = StyleSheet.create({
  top: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 26,
    paddingBottom: 24,
    gap: 12,
  },
  byline: {
    fontSize: 8,
    fontWeight: "600",
    letterSpacing: 1.5,
    color: C.muted,
    maxWidth: 110,
    textAlign: "right",
  },
  main: { flex: 1, paddingHorizontal: 22, gap: 26 },
  intro: { paddingHorizontal: 6, paddingTop: 10 },
  headline: {
    fontSize: 48,
    lineHeight: 53,
    fontWeight: "700",
    letterSpacing: -2.4,
    color: C.ink,
  },
  mobileTags: {
    flexDirection: "row",
    gap: 20,
    marginTop: 20,
    paddingTop: 16,
    borderTopWidth: 1,
    borderColor: C.line,
  },
  form: {
    padding: 24,
    backgroundColor: C.white,
    borderWidth: 1,
    borderColor: C.line,
    borderRadius: 28,
    width: "100%",
    maxWidth: 560,
    alignSelf: "center",
  },
  segment: {
    flexDirection: "row",
    padding: 4,
    backgroundColor: C.bg,
    borderRadius: 14,
    marginBottom: 27,
  },
  segmentTab: {
    flex: 1,
    paddingVertical: 12,
    alignItems: "center",
    borderRadius: 11,
  },
  segmentActive: {
    backgroundColor: C.white,
    shadowColor: C.ink,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 4,
  },
  signal: { flexDirection: "row", alignItems: "center", gap: 4 },
  dot: { width: 6, height: 6, borderRadius: 4, backgroundColor: C.forest },
});
