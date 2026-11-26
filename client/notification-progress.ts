export interface NotificationProgressSnapshot {
  determinate: boolean;
  value: number;
  label: string;
}

export function syncNotificationProgressTargets(
  snapshot: NotificationProgressSnapshot,
  targets: readonly HTMLElement[],
): void {
  const hasValue = snapshot.determinate && Number.isFinite(snapshot.value);
  const value = hasValue ? String(Math.max(0, Math.min(100, snapshot.value))) : null;

  targets.forEach((entry) => {
    const progress = entry.querySelector<HTMLElement>("[data-notification-progress]");
    if (!progress) return;

    if (value !== null) progress.setAttribute("value", value);
    else progress.removeAttribute("value");

    progress.setAttribute("aria-valuetext", snapshot.label);
    progress.dataset.mode = hasValue ? "determinate" : "indeterminate";

    const label = entry.querySelector<HTMLElement>("[data-notification-progress-label]");
    if (label) label.textContent = snapshot.label;
  });
}
