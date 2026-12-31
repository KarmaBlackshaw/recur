import * as DocumentPicker from "expo-document-picker";
import * as ImagePicker from "expo-image-picker";
import * as Notifications from "expo-notifications";
import * as Sharing from "expo-sharing";
import { AppState } from "react-native";

import { settleWhenActive, type TAppStateSource } from "@/utils/appState/settleWhenActive";

const APP_STATE: TAppStateSource = {
  currentState: () => AppState.currentState,
  onChange: (listener) => AppState.addEventListener("change", listener),
};

let openCount = 0;

// Pickers, the share sheet and permission dialogs are their own screens on Android, so opening one sends Recur to the
// background. App lock reads isSystemScreenOpen to tell them from leaving the app, so every one must open through this file.
// It settles only once the app is active again: Android resolves the screen before onResume, and an Alert.alert shown
// in that gap is silently lost.
async function openSystemScreen<T>(open: () => Promise<T>) {
  openCount += 1;
  try {
    return await settleWhenActive(open, APP_STATE);
  } finally {
    openCount -= 1;
  }
}

export function isSystemScreenOpen(): boolean {
  return openCount > 0;
}

export function pickDocument(options: DocumentPicker.DocumentPickerOptions) {
  return openSystemScreen(() => DocumentPicker.getDocumentAsync(options));
}

export async function shareFile(uri: string, options: Sharing.SharingOptions) {
  const isSharingAvailable = await Sharing.isAvailableAsync();
  if (!isSharingAvailable) {
    throw new Error("Sharing not available on this device.");
  }
  await openSystemScreen(() => Sharing.shareAsync(uri, options));
}

// Text another app shared into Recur. Taking it clears it, so one share opens one form.
export function takeSharedText(): string | null {
  const text = Sharing.getSharedPayloads().find((p) => p.shareType === "text" || p.shareType === "url")?.value ?? null;
  Sharing.clearSharedPayloads();
  return text;
}

export function pickImage(options: ImagePicker.ImagePickerOptions) {
  return openSystemScreen(() => ImagePicker.launchImageLibraryAsync(options));
}

export function requestNotificationPermission() {
  return openSystemScreen(() => Notifications.requestPermissionsAsync());
}
