import { ScrollView, Text, View } from "react-native";
import type React from "react";
import { C } from "@/components/ekasi/ui";

export default function PrivacyPolicyScreen() {
  return (
    <ScrollView style={{ flex: 1, backgroundColor: C.bg }} contentContainerStyle={{ padding: 24, paddingTop: 56, paddingBottom: 48, gap: 18 }}>
      <View style={{ gap: 7 }}>
        <Text style={{ color: C.forest, fontSize: 11, fontWeight: "700", letterSpacing: 2 }}>eKASIchat</Text>
        <Text style={{ color: C.ink, fontSize: 32, fontWeight: "800", letterSpacing: -1 }}>Privacy Policy</Text>
        <Text style={{ color: C.muted, fontSize: 13 }}>Effective date: 20 December 2026</Text>
      </View>
      <Text style={{ color: C.ink, fontSize: 16, lineHeight: 25 }}>eKASIchat is a messaging and communication application provided by Vukahle Productions. This policy explains what information we collect, why we use it, and the choices available to you.</Text>
      <Section title="Information you provide"><Text>When you create an account, we collect your email address, password credentials through our authentication provider, username, display name, profile information and optional profile photo. When you use eKASIchat, you may provide messages, group content, voice notes, photos, videos and documents.</Text></Section>
      <Section title="Information created when you use the app"><Text>We process conversation membership, message timestamps, delivery and read status, presence and last-seen information when enabled, typing indicators, notification/device registration information, and basic technical information needed to secure and operate the service.</Text></Section>
      <Section title="How we use information"><Text>We use information to authenticate accounts, deliver messages and calls, store and display conversations, provide private media access, show presence and read status according to your settings, send notifications, prevent abuse, troubleshoot problems, and maintain and improve eKASIchat.</Text></Section>
      <Section title="Messages, calls and media"><Text>Conversation membership controls access to private chats, groups, messages and media. Data is protected in transit using HTTPS/TLS. Messages are stored and processed by the service and are not end-to-end encrypted. Voice and video calls use real-time signaling and WebRTC; call media may use the network paths required to connect participants.</Text><Text>Shared media is kept in private storage. Authorized requests receive short-lived signed links. Do not share those links.</Text></Section>
      <Section title="Sharing and service providers"><Text>We do not sell your personal information. We share information only with service providers needed to operate authentication, database, private storage, notifications and real-time communication, or when required by law, to protect rights and safety, or to enforce our terms.</Text></Section>
      <Section title="Your choices and controls"><Text>You can update profile information, control last-seen visibility and read receipts in Settings, manage notifications, change your password, and log out. You may request correction or deletion of your account and associated content by contacting us.</Text></Section>
      <Section title="Retention and security"><Text>We retain account and conversation data while needed to provide the service or meet legal and security obligations. We use access controls, authenticated requests and private storage protections, but no internet service can guarantee absolute security.</Text></Section>
      <Section title="Children"><Text>eKASIchat is not intended for children who are not permitted to use online communication services under the laws that apply to them. We do not knowingly collect personal information from children in violation of applicable law.</Text></Section>
      <Section title="Contact"><Text>For privacy questions, requests or support, contact Vukahle Productions through the support contact supplied in the eKASIchat listing or inside the app. We may update this policy when the service or legal requirements change; the effective date above will be updated when we do.</Text></Section>
      <Text style={{ color: C.muted, fontSize: 12, lineHeight: 18, marginTop: 8 }}>© 2026 Vukahle Productions. eKASIchat.</Text>
    </ScrollView>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return <View style={{ gap: 7 }}><Text style={{ color: C.forest, fontSize: 19, fontWeight: "700" }}>{title}</Text><View style={{ gap: 9 }}>{children}</View></View>;
}
