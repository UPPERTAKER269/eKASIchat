import React from "react";
import {
  ActivityIndicator,
  Image,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextInputProps,
  type ViewStyle,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
export const C = {
  bg: "#F6F5EF",
  white: "#FFFFFF",
  ink: "#17221D",
  green: "#B7E66B",
  forest: "#234A35",
  muted: "#7B8379",
  line: "#E5E7DE",
  pale: "#EBEFDF",
  red: "#B44334",
};
export function Icon({
  name,
  size = 22,
  color = C.ink,
}: {
  name: React.ComponentProps<typeof Ionicons>["name"];
  size?: number;
  color?: string;
}) {
  return <Ionicons name={name} size={size} color={color} />;
}
export function IconButton({
  name,
  onPress,
  label,
  color = C.ink,
  style,
  disabled = false,
}: {
  name: React.ComponentProps<typeof Ionicons>["name"];
  onPress: () => void;
  label: string;
  color?: string;
  style?: ViewStyle;
  disabled?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        {
          width: 44,
          height: 44,
          alignItems: "center",
          justifyContent: "center",
          borderRadius: 24,
          opacity: disabled ? 0.4 : pressed ? 0.65 : 1,
        },
        style,
      ]}
    >
      <Icon name={name} color={color} />
    </Pressable>
  );
}
export function Button({
  title,
  onPress,
  busy = false,
  secondary = false,
  icon,
  disabled = false,
}: {
  title: string;
  onPress: () => void;
  busy?: boolean;
  secondary?: boolean;
  icon?: React.ComponentProps<typeof Ionicons>["name"];
  disabled?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      disabled={busy || disabled}
      onPress={onPress}
      style={({ pressed }) => [
        s.button,
        {
          backgroundColor: secondary ? C.white : C.green,
          borderWidth: secondary ? 1 : 0,
          borderColor: C.line,
          opacity: busy || disabled ? 0.5 : pressed ? 0.8 : 1,
        },
      ]}
    >
      {busy ? (
        <ActivityIndicator color={C.ink} />
      ) : (
        <>
          <Text style={s.buttonText}>{title}</Text>
          {icon && <Icon name={icon} size={20} />}
        </>
      )}
    </Pressable>
  );
}
export function Field({
  label,
  style,
  ...props
}: TextInputProps & { label?: string }) {
  return (
    <View style={{ gap: 8 }}>
      {label && <Text style={s.label}>{label}</Text>}
      <TextInput
        placeholderTextColor="#93998F"
        {...props}
        style={[s.input, style]}
      />
    </View>
  );
}
export function Avatar({
  name,
  url,
  size = 48,
  online = false,
  group = false,
}: {
  name: string;
  url?: string | null;
  size?: number;
  online?: boolean;
  group?: boolean;
}) {
  const initials = name
    .trim()
    .split(/\s+/)
    .map((v) => v[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();
  return (
    <View style={{ width: size, height: size }}>
      <View
        style={{
          width: size,
          height: size,
          borderRadius: size * 0.36,
          backgroundColor: C.pale,
          alignItems: "center",
          justifyContent: "center",
          overflow: "hidden",
        }}
      >
        {url ? (
          <Image source={{ uri: url }} style={{ width: size, height: size }} />
        ) : group ? (
          <Icon name="people-outline" size={size * 0.44} color={C.forest} />
        ) : (
          <Text
            style={{
              fontWeight: "700",
              fontSize: size * 0.33,
              color: C.forest,
            }}
          >
            {initials || "?"}
          </Text>
        )}
      </View>
      {online && (
        <View
          style={{
            position: "absolute",
            right: -1,
            bottom: -1,
            width: 13,
            height: 13,
            borderRadius: 8,
            backgroundColor: C.green,
            borderWidth: 3,
            borderColor: C.bg,
          }}
        />
      )}
    </View>
  );
}
export function Wordmark({ large = false }: { large?: boolean }) {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
      <View
        style={{
          width: large ? 40 : 32,
          height: large ? 40 : 32,
          backgroundColor: C.green,
          borderRadius: large ? 14 : 11,
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <Icon name="chatbubbles" size={large ? 23 : 19} />
      </View>
      <Text
        style={{
          fontSize: large ? 30 : 24,
          fontWeight: "800",
          color: C.ink,
          letterSpacing: -1.2,
        }}
      >
        eKASI<Text style={{ fontWeight: "400", color: C.forest }}>chat</Text>
      </Text>
    </View>
  );
}
export function Notice({
  text,
  error = false,
}: {
  text: string;
  error?: boolean;
}) {
  return (
    <View
      style={{
        padding: 14,
        borderRadius: 14,
        backgroundColor: error ? "#FCEEE9" : C.pale,
        flexDirection: "row",
        gap: 9,
        alignItems: "flex-start",
      }}
    >
      <Icon
        name={error ? "alert-circle-outline" : "information-circle-outline"}
        color={error ? C.red : C.forest}
        size={19}
      />
      <Text
        style={{
          fontSize: 13,
          lineHeight: 19,
          color: error ? C.red : C.forest,
          flex: 1,
        }}
      >
        {text}
      </Text>
    </View>
  );
}
export function Sheet({
  visible,
  title,
  onClose,
  children,
}: {
  visible: boolean;
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const insets = useSafeAreaInsets();
  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <View
        style={{
          flex: 1,
          backgroundColor: "rgba(15,27,20,.4)",
          justifyContent: "flex-end",
          alignItems: "center",
        }}
      >
        <Pressable
          accessibilityLabel="Close dialog"
          onPress={onClose}
          style={StyleSheet.absoluteFill}
        />
        <View
          style={{
            backgroundColor: C.bg,
            width: "100%",
            maxWidth: 560,
            maxHeight: "92%",
            borderTopLeftRadius: 30,
            borderTopRightRadius: 30,
            paddingBottom: Math.max(insets.bottom, 20),
          }}
        >
          <View
            style={{
              width: 40,
              height: 4,
              backgroundColor: "#D5D9CD",
              borderRadius: 4,
              alignSelf: "center",
              marginTop: 10,
            }}
          />
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              paddingHorizontal: 24,
              paddingTop: 12,
              paddingBottom: 10,
            }}
          >
            <Text style={{ fontSize: 22, fontWeight: "700", color: C.ink }}>
              {title}
            </Text>
            <IconButton name="close" label="Close" onPress={onClose} />
          </View>
          <ScrollView
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ padding: 24, paddingTop: 8, gap: 20 }}
          >
            {children}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}
export function EmptyMark({ small = false }: { small?: boolean }) {
  return (
    <View
      style={{
        width: small ? 120 : 200,
        height: small ? 100 : 160,
        alignSelf: "center",
        marginBottom: small ? 14 : 28,
      }}
    >
      <View
        style={{
          position: "absolute",
          width: small ? 70 : 125,
          height: small ? 54 : 94,
          borderWidth: 2,
          borderColor: C.forest,
          borderRadius: small ? 20 : 32,
          left: small ? 5 : 9,
          top: small ? 12 : 20,
          transform: [{ rotate: "-10deg" }],
          backgroundColor: C.bg,
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <View style={{ flexDirection: "row", gap: small ? 5 : 9 }}>
          {[1, 2, 3].map((n) => (
            <View
              key={n}
              style={{
                width: small ? 5 : 8,
                height: small ? 5 : 8,
                borderRadius: 5,
                backgroundColor: C.forest,
              }}
            />
          ))}
        </View>
      </View>
      <View
        style={{
          position: "absolute",
          width: small ? 64 : 106,
          height: small ? 50 : 82,
          borderRadius: small ? 19 : 28,
          backgroundColor: C.green,
          right: small ? 4 : 5,
          bottom: small ? 6 : 7,
          transform: [{ rotate: "9deg" }],
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <Icon name="heart-outline" size={small ? 23 : 38} color={C.forest} />
      </View>
      <View
        style={{
          position: "absolute",
          width: small ? 9 : 13,
          height: small ? 9 : 13,
          borderRadius: 8,
          backgroundColor: C.forest,
          right: small ? 8 : 12,
          top: small ? 7 : 12,
        }}
      />
    </View>
  );
}
export const s = StyleSheet.create({
  button: {
    minHeight: 54,
    paddingHorizontal: 22,
    borderRadius: 18,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 12,
  },
  buttonText: { fontSize: 15, fontWeight: "700", color: C.ink },
  input: {
    minHeight: 54,
    borderRadius: 15,
    borderWidth: 1,
    borderColor: C.line,
    backgroundColor: C.white,
    paddingHorizontal: 16,
    fontSize: 15,
    color: C.ink,
  },
  label: { fontSize: 12, fontWeight: "600", color: C.ink },
  eyebrow: {
    fontSize: 10,
    fontWeight: "700",
    letterSpacing: 2,
    color: C.muted,
  },
  title: { fontSize: 32, fontWeight: "700", letterSpacing: -1.2, color: C.ink },
  body: { fontSize: 14, lineHeight: 22, color: C.muted },
  row: { flexDirection: "row", alignItems: "center", gap: 14 },
  card: {
    backgroundColor: C.white,
    borderRadius: 22,
    padding: 20,
    borderWidth: 1,
    borderColor: C.line,
  },
});
