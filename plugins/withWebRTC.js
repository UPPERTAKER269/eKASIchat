const { AndroidConfig, withInfoPlist, createRunOncePlugin } = require("expo/config-plugins");

function withWebRTC(config, props = {}) {
  config = withInfoPlist(config, (current) => {
    current.modResults.NSCameraUsageDescription =
      props.cameraPermission || "Allow $(PRODUCT_NAME) to use your camera for calls.";
    current.modResults.NSMicrophoneUsageDescription =
      props.microphonePermission || "Allow $(PRODUCT_NAME) to use your microphone for calls.";
    return current;
  });
  return AndroidConfig.Permissions.withPermissions(config, [
    "android.permission.ACCESS_NETWORK_STATE",
    "android.permission.CAMERA",
    "android.permission.INTERNET",
    "android.permission.MODIFY_AUDIO_SETTINGS",
    "android.permission.RECORD_AUDIO",
    "android.permission.SYSTEM_ALERT_WINDOW",
    "android.permission.WAKE_LOCK",
    "android.permission.BLUETOOTH",
  ]);
}

module.exports = createRunOncePlugin(withWebRTC, "local-webrtc-permissions", "1.0.0");
