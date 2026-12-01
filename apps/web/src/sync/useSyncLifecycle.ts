import { useEffect } from "react";
import { useAuth } from "../features/auth/AuthProvider.js";
import { refreshPendingCount, syncNow, useSyncStore } from "./engine.js";

export function useSyncLifecycle(): void {
  const { me, getIdToken } = useAuth();
  const userId = me?.id;
  const onboarded = me?.onboardedAt !== null && me?.onboardedAt !== undefined;
  const pendingCount = useSyncStore((s) => s.pendingCount);

  useEffect(() => {
    if (!userId || !onboarded) {
      useSyncStore.getState().reset();
      return;
    }

    void syncNow(userId, getIdToken);

    const handleOnline = () => {
      void syncNow(userId, getIdToken);
    };
    const handleOffline = () => {
      void refreshPendingCount();
    };
    const handleVisibility = () => {
      if (document.visibilityState !== "visible") return;
      const { lastPullAt } = useSyncStore.getState();
      if (Date.now() - lastPullAt > 60_000) {
        void syncNow(userId, getIdToken);
      }
    };

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    document.addEventListener("visibilitychange", handleVisibility);

    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [userId, onboarded, getIdToken]);

  // Trigger a short debounced sync when new outbox items arrive while online
  useEffect(() => {
    if (!userId || !onboarded || pendingCount === 0) return;
    if (typeof navigator !== "undefined" && !navigator.onLine) return;

    const timer = window.setTimeout(() => {
      void syncNow(userId, getIdToken);
    }, 120);

    return () => {
      window.clearTimeout(timer);
    };
  }, [userId, onboarded, pendingCount, getIdToken]);
}
