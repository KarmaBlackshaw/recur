export const BACKUP_VERSION = 13;
export const BACKUP_FILE_PREFIX = "recur-backup-";
export const BACKUP_EXTENSION = ".json";

// The settings a backup carries. Migration flags and the permission prompt flag belong to the device.
export const BACKUP_PREFERENCE_KEYS: readonly string[] = [
  "user_name",
  "reminderTime",
  "notificationsEnabled",
  "homeCollapsedBands",
  "accountsGroupByBank",
  "borrowerLoanSort",
];

export const NOT_A_BACKUP = "This file isn't a Recur backup.";
export const NEWER_BACKUP = "This backup was made by a newer version of Recur. Update the app and try again.";
export const DAMAGED_BACKUP = "This backup is damaged or incomplete.";
