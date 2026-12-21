import React, { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  View,
} from "react-native";
import type { PublicUser, Conversation } from "@/shared/chat";
import { api } from "@/lib/chat-api";
import { useChat } from "@/lib/chat-context";
import {
  Avatar,
  Button,
  C,
  EmptyMark,
  Field,
  Icon,
  Notice,
  Sheet,
  s,
} from "./ui";
export function UserRow({
  user,
  onPress,
  selected,
  trailing,
}: {
  user: PublicUser;
  onPress: () => void;
  selected?: boolean;
  trailing?: React.ReactNode;
}) {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        s.row,
        { paddingVertical: 14, opacity: pressed ? 0.7 : 1 },
      ]}
    >
      <Avatar name={user.name} url={user.avatarUrl} online={user.online} />
      <View style={{ flex: 1, gap: 5 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
          <Text style={{ fontSize: 15, fontWeight: "600", color: C.ink }}>
            {user.name}
          </Text>
          {user.verified ? <Icon name="checkmark-circle" size={16} color="#1687E8" /> : null}
        </View>
        <Text style={{ fontSize: 12, color: C.muted }}>@{user.username}</Text>
      </View>
      {selected !== undefined ? (
        <View
          style={{
            width: 26,
            height: 26,
            borderRadius: 14,
            borderWidth: selected ? 0 : 1,
            borderColor: C.line,
            backgroundColor: selected ? C.green : C.white,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          {selected && <Icon name="checkmark" size={17} />}
        </View>
      ) : (
        (trailing ?? <Icon name="chevron-forward" color={C.muted} size={18} />)
      )}
    </Pressable>
  );
}
export function UserSearch({
  onSelect,
  selectedIds,
  excludeIds = [],
}: {
  onSelect: (u: PublicUser) => void;
  selectedIds?: number[];
  excludeIds?: number[];
}) {
  const [q, setQ] = useState("");
  const [users, setUsers] = useState<PublicUser[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    if (q.trim().length < 2) {
      setUsers([]);
      setBusy(false);
      return;
    }
    const timer = setTimeout(() => {
      setBusy(true);
      setError("");
      api<PublicUser[]>(
        `/users?q=${encodeURIComponent(q.trim().replace(/^@/, ""))}`,
      )
        .then((data) => {
          if (active) setUsers(data);
        })
        .catch((e) => {
          if (active) setError(e.message);
        })
        .finally(() => {
          if (active) setBusy(false);
        });
    }, 350);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [q]);
  return (
    <View style={{ gap: 10 }}>
      <Field
        placeholder="Search a username…"
        value={q}
        onChangeText={setQ}
        autoCapitalize="none"
        autoCorrect={false}
      />
      {busy && <ActivityIndicator color={C.forest} style={{ padding: 12 }} />}
      {!!error && <Notice error text={error} />}
      <View>
        {users
          .filter((u) => !excludeIds.includes(u.id))
          .map((u) => (
            <UserRow
              key={u.id}
              user={u}
              onPress={() => onSelect(u)}
              selected={selectedIds ? selectedIds.includes(u.id) : undefined}
            />
          ))}
      </View>
      {q.trim().length >= 2 && !busy && users.length === 0 && !error && (
        <Text style={[s.body, { paddingVertical: 12, textAlign: "center" }]}>
          No people found. Try their exact username.
        </Text>
      )}
      {q.trim().length < 2 && (
        <Text style={[s.body, { fontSize: 12 }]}>
          Type at least 2 characters to find registered people.
        </Text>
      )}
    </View>
  );
}
export function ProfileSheet({
  user,
  onClose,
  onOpen,
}: {
  user: PublicUser | null;
  onClose: () => void;
  onOpen: (c: Conversation) => void;
}) {
  const { refresh } = useChat();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    setError("");
    setSaved(false);
    if (!user) return;
    api<PublicUser[]>("/contacts")
      .then((rows) => setSaved(rows.some((r) => r.id === user.id)))
      .catch(() => {});
  }, [user?.id]);
  async function start() {
    if (!user) return;
    setBusy(true);
    try {
      const c = await api<Conversation>("/conversations/direct", {
        method: "POST",
        body: { userId: user.id },
      });
      await refresh();
      onClose();
      onOpen(c);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function contact() {
    if (!user) return;
    setBusy(true);
    try {
      await api(`/contacts${saved ? `/${user.id}` : ""}`, {
        method: saved ? "DELETE" : "POST",
        ...(!saved ? { body: { userId: user.id } } : {}),
      });
      setSaved((v) => !v);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Sheet visible={!!user} title="Profile" onClose={onClose}>
      {user && (
        <>
          <View style={{ alignItems: "center", gap: 12, paddingVertical: 10 }}>
            <Avatar
              name={user.name}
              url={user.avatarUrl}
              size={88}
              online={user.online}
            />
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
              <Text style={{ fontSize: 25, fontWeight: "700", color: C.ink }}>
                {user.name}
              </Text>
              {user.verified ? <Icon name="checkmark-circle" size={22} color="#1687E8" /> : null}
            </View>
            <Text style={s.body}>@{user.username}</Text>
            <Text style={{ fontSize: 12, color: C.forest }}>
              {user.online
                ? "Online now"
                : user.lastSeen
                  ? `Last seen ${new Date(user.lastSeen).toLocaleString()}`
                  : "Here to connect"}
            </Text>
          </View>
          {!!user.bio && (
            <View style={s.card}>
              <Text style={[s.eyebrow, { marginBottom: 10 }]}>ABOUT</Text>
              <Text style={s.body}>{user.bio}</Text>
            </View>
          )}
          {!!error && <Notice error text={error} />}
          <Button
            title="Say hello"
            icon="chatbubble-outline"
            busy={busy}
            onPress={() => void start()}
          />
          <Button
            title={saved ? "Remove from contacts" : "Add to my contacts"}
            secondary
            onPress={() => void contact()}
            disabled={busy}
          />
        </>
      )}
    </Sheet>
  );
}
export function NewChatSheet({
  visible,
  onClose,
  onOpen,
  groupDefault = false,
}: {
  visible: boolean;
  onClose: () => void;
  onOpen: (c: Conversation) => void;
  groupDefault?: boolean;
}) {
  const { refresh } = useChat();
  const [group, setGroup] = useState(groupDefault);
  const [name, setName] = useState("");
  const [selected, setSelected] = useState<PublicUser[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    if (visible) {
      setGroup(groupDefault);
      setSelected([]);
      setName("");
      setError("");
    }
  }, [visible, groupDefault]);
  async function choose(u: PublicUser) {
    if (group) {
      setSelected((rows) =>
        rows.some((r) => r.id === u.id)
          ? rows.filter((r) => r.id !== u.id)
          : [...rows, u],
      );
      return;
    }
    setBusy(true);
    try {
      const c = await api<Conversation>("/conversations/direct", {
        method: "POST",
        body: { userId: u.id },
      });
      await refresh();
      onClose();
      onOpen(c);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function create() {
    if (!name.trim() || !selected.length) {
      setError("Give your group a name and add at least one person.");
      return;
    }
    setBusy(true);
    try {
      const c = await api<Conversation>("/conversations/group", {
        method: "POST",
        body: { name: name.trim(), memberIds: selected.map((u) => u.id) },
      });
      await refresh();
      onClose();
      onOpen(c);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Sheet
      visible={visible}
      title={group ? "Bring your people together" : "A new conversation"}
      onClose={onClose}
    >
      <View style={{ flexDirection: "row", gap: 10 }}>
        {[false, true].map((v) => (
          <Pressable
            key={String(v)}
            onPress={() => {
              setGroup(v);
              setError("");
            }}
            style={{
              paddingHorizontal: 17,
              paddingVertical: 11,
              borderRadius: 25,
              backgroundColor: group === v ? C.green : C.white,
              borderWidth: 1,
              borderColor: group === v ? C.green : C.line,
            }}
          >
            <Text style={{ fontSize: 12, color: C.ink, fontWeight: "600" }}>
              {v ? "New group" : "Private chat"}
            </Text>
          </Pressable>
        ))}
      </View>
      {group && (
        <Field
          label="GROUP NAME"
          placeholder="What brings you together?"
          value={name}
          onChangeText={setName}
          maxLength={100}
        />
      )}
      <UserSearch
        onSelect={(u) => {
          if (!busy) void choose(u);
        }}
        selectedIds={group ? selected.map((u) => u.id) : undefined}
      />
      {group && selected.length > 0 && (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          {selected.map((u) => (
            <Pressable
              key={u.id}
              onPress={() =>
                setSelected((rows) => rows.filter((r) => r.id !== u.id))
              }
              style={[
                s.row,
                {
                  gap: 6,
                  padding: 9,
                  borderRadius: 20,
                  backgroundColor: C.pale,
                },
              ]}
            >
              <Text style={{ fontSize: 12, color: C.forest }}>{u.name}</Text>
              <Icon name="close" size={15} />
            </Pressable>
          ))}
        </View>
      )}
      {!!error && <Notice error text={error} />}{" "}
      {busy && !group && <ActivityIndicator color={C.forest} />}{" "}
      {group && (
        <Button
          title={`Create group${selected.length ? ` · ${selected.length + 1} people` : ""}`}
          busy={busy}
          onPress={() => void create()}
          icon="arrow-forward"
        />
      )}
      <Text style={{ fontSize: 11, lineHeight: 18, color: C.muted }}>
        Only real registered eKASIchat users appear in search. Ask your people
        to create an account, then find their username.
      </Text>
    </Sheet>
  );
}
export default function PeopleScreen({
  onOpen,
}: {
  onOpen: (c: Conversation) => void;
}) {
  const [contacts, setContacts] = useState<PublicUser[]>([]);
  const [profile, setProfile] = useState<PublicUser | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    setRefreshing(true);
    try {
      setContacts(await api<PublicUser[]>("/contacts"));
      setError("");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setRefreshing(false);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  return (
    <>
      <ScrollView
        contentContainerStyle={{ padding: 26, gap: 25, flexGrow: 1 }}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void load()}
            tintColor={C.forest}
          />
        }
      >
        <View>
          <Text style={s.eyebrow}>YOUR COMMUNITY</Text>
          <Text style={[s.title, { marginTop: 8 }]}>Find your people.</Text>
          <Text style={[s.body, { marginTop: 8 }]}>
            One username. A new connection.
          </Text>
        </View>
        <UserSearch onSelect={setProfile} />
        {!!error && <Notice error text={error} />}
        <View style={{ height: 1, backgroundColor: C.line }} />
        <Text style={s.eyebrow}>MY CONTACTS · {contacts.length}</Text>
        {contacts.map((u) => (
          <UserRow key={u.id} user={u} onPress={() => setProfile(u)} />
        ))}
        {!contacts.length && !refreshing && (
          <View style={{ alignItems: "center", paddingTop: 20 }}>
            <EmptyMark small />
            <Text style={{ fontSize: 18, fontWeight: "600", color: C.ink }}>
              Keep your people close.
            </Text>
            <Text
              style={[
                s.body,
                { textAlign: "center", marginTop: 8, maxWidth: 270 },
              ]}
            >
              Search for someone above and add them to your contacts.
            </Text>
          </View>
        )}
      </ScrollView>
      <ProfileSheet
        user={profile}
        onClose={() => {
          setProfile(null);
          void load();
        }}
        onOpen={onOpen}
      />
    </>
  );
}
