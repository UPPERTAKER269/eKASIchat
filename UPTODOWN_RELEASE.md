# eKASIchat 1.0.0 — Uptodown release checklist

## Build metadata

- Application: eKASIchat
- Developer: Vukahle Productions
- Version: 1.0.0
- Android versionCode: 1
- Android package: `space.manus.ekasichat.t001468157487437`
- Category: Social / Communication
- Release artifact: Android APK from the Manus Dashboard native build flow

## Signing

Use the Manus Dashboard’s managed Android signing credentials for the native build. Do not upload a private keystore or paste a keystore password into Uptodown or chat unless the dashboard explicitly requires a user-managed credential. Keep any private keystore and password in a secure password manager; never commit them to this repository. The public package name and certificate fingerprint may be recorded for future update verification.

## Uptodown submission

1. Register and activate a developer account at <https://developers.uptodown.com/>.
2. Upload the final signed APK and retain a backup copy.
3. Provide the accurate app name, version, package identifier, description, icon, screenshots, category, support/contact details, age rating, privacy information and any requested URLs.
4. Review the listing carefully and submit it for Uptodown’s evaluation and quality-assurance process.
5. For later updates, keep the same Android package identifier and signing identity, increment `versionCode`, and submit the new APK through the same developer account.

Official terms: <https://en.uptodown.com/developers-zone/services>.
