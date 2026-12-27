export interface AlertWindow {
  isDestroyed(): boolean;
  isFocused(): boolean;
  isMinimized(): boolean;
  restore(): void;
  show(): void;
  focus(): void;
}

export interface AlertNotification {
  onClick(cb: () => void): void;
  onFailed(cb: (reason: string) => void): void;
  show(): void;
  close(): void;
}

export interface AlertNotifierDeps {
  window: AlertWindow;
  isSupported(): boolean;
  create(text: { title: string; body: string }): AlertNotification;
  openTab(workspaceId: string, sessionKey: string): void;
  logFailure(reason: string): void;
}

export function createAlertNotifier(deps: AlertNotifierDeps): {
  notify(
    workspaceId: string,
    sessionKey: string,
    alert: { title: string; body: string },
  ): void;
} {
  // Keep each tab's latest notification referenced so GC does not drop its
  // click handler after Windows emits close on timeout into the Action Center.
  const active = new Map<string, AlertNotification>();

  return {
    notify(workspaceId, sessionKey, alert) {
      if (
        !deps.isSupported() ||
        deps.window.isDestroyed() ||
        deps.window.isFocused()
      ) {
        return;
      }
      active.get(sessionKey)?.close();
      const notification = deps.create(alert);
      active.set(sessionKey, notification);
      notification.onClick(() => {
        if (deps.window.isDestroyed()) return;
        if (deps.window.isMinimized()) deps.window.restore();
        deps.window.show();
        deps.window.focus();
        deps.openTab(workspaceId, sessionKey);
      });
      notification.onFailed((reason) => {
        deps.logFailure(reason);
      });
      notification.show();
    },
  };
}
