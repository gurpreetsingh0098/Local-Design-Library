export type NotificationLevel = "progress" | "success" | "warning" | "error";

export function notificationLevelFromData(_value: string | undefined): NotificationLevel {
  return undefined as unknown as NotificationLevel;
}

export function notificationSignature(_level: NotificationLevel, _message: string): string {
  return "";
}
