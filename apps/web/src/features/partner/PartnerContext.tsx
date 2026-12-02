import type {
  PartnerBudgetResponse,
  PartnerGoalsResponse,
  PartnerInviteDto,
  PartnerInvitesResponse,
  PartnerOverviewResponse,
  PartnerStateResponse,
  PartnerTransactionsResponse,
} from "@fgzm/shared";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { apiFetch } from "../../lib/api.js";
import { useAuth } from "../auth/AuthProvider.js";

const PARTNER_CACHE_TTL_MS = 60_000;

interface CacheEntry<T> {
  at: number;
  data: T;
}

export type ActiveViewMode = "mine" | "partner";

export interface PartnerContextValue {
  state: PartnerStateResponse | null;
  invites: PartnerInvitesResponse | null;
  loading: boolean;
  mode: ActiveViewMode;
  isOnline: boolean;
  setMode: (mode: ActiveViewMode) => void;
  refreshPartnerState: (force?: boolean) => Promise<void>;
  sendInvite: (handle: string) => Promise<PartnerInviteDto>;
  acceptInvite: (inviteId: string) => Promise<void>;
  declineInvite: (inviteId: string) => Promise<void>;
  cancelInvite: (inviteId: string) => Promise<void>;
  unlink: () => Promise<void>;
  dismissUnlinkNotice: () => Promise<void>;
  fetchOverview: (period?: string, force?: boolean) => Promise<PartnerOverviewResponse>;
  fetchTransactions: (
    params?: { from?: string; to?: string; cursor?: string; limit?: number },
    force?: boolean,
  ) => Promise<PartnerTransactionsResponse>;
  fetchBudget: (period?: string, force?: boolean) => Promise<PartnerBudgetResponse>;
  fetchGoals: (force?: boolean) => Promise<PartnerGoalsResponse>;
  invalidateDataCache: () => void;
}

const PartnerContext = createContext<PartnerContextValue | null>(null);

export function PartnerProvider({ children }: { children: ReactNode }) {
  const { me, firebaseUser, getIdToken } = useAuth();
  const uid = me?.id ?? null;

  const [state, setState] = useState<PartnerStateResponse | null>(null);
  const [invites, setInvites] = useState<PartnerInvitesResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [mode, setModeState] = useState<ActiveViewMode>("mine");
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== "undefined" ? navigator.onLine : true,
  );

  const dataCacheRef = useRef<Map<string, CacheEntry<unknown>>>(new Map());
  const stateFetchedAtRef = useRef<number>(0);

  const invalidateDataCache = useCallback(() => {
    dataCacheRef.current.clear();
  }, []);

  useEffect(() => {
    const onOnline = () => {
      setIsOnline(true);
    };
    const onOffline = () => {
      setIsOnline(false);
    };
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, []);

  const refreshPartnerState = useCallback(
    async (force = false) => {
      if (!firebaseUser || !uid || me?.onboardedAt === null) {
        return;
      }
      const now = Date.now();
      if (
        !force &&
        now - stateFetchedAtRef.current < PARTNER_CACHE_TTL_MS &&
        stateFetchedAtRef.current > 0
      ) {
        return;
      }
      try {
        setLoading(true);
        const [nextState, nextInvites] = await Promise.all([
          apiFetch<PartnerStateResponse>("/api/partner", getIdToken),
          apiFetch<PartnerInvitesResponse>("/api/partner/invites", getIdToken),
        ]);
        stateFetchedAtRef.current = Date.now();
        setState(nextState);
        setInvites(nextInvites);
        if (!nextState.partner) {
          setModeState("mine");
          dataCacheRef.current.clear();
        }
      } catch {
        // Keep last state when offline or transient failure
      } finally {
        setLoading(false);
      }
    },
    [firebaseUser, uid, me?.onboardedAt, getIdToken],
  );

  // Clear partner memory state cleanly on logout or account switch
  useEffect(() => {
    if (!uid) {
      dataCacheRef.current.clear();
      stateFetchedAtRef.current = 0;
      return;
    }
    if (!me || me.onboardedAt === null || !firebaseUser) return;
    let cancelled = false;
    void Promise.resolve().then(async () => {
      if (cancelled) return;
      await refreshPartnerState(true);
    });
    return () => {
      cancelled = true;
    };
  }, [uid, firebaseUser, me, refreshPartnerState]);

  const activeState = uid ? state : null;
  const activeInvites = uid ? invites : null;

  const setMode = useCallback(
    (next: ActiveViewMode) => {
      if (next === "partner" && !state?.partner) {
        setModeState("mine");
        return;
      }
      setModeState(next);
    },
    [state?.partner],
  );

  const sendInvite = useCallback(
    async (handle: string): Promise<PartnerInviteDto> => {
      const res = await apiFetch<{ invite: PartnerInviteDto }>(
        "/api/partner/invites",
        () => getIdToken(true),
        {
          method: "POST",
          body: JSON.stringify({ handle }),
        },
      );
      await refreshPartnerState(true);
      return res.invite;
    },
    [getIdToken, refreshPartnerState],
  );

  const respondInvite = useCallback(
    async (inviteId: string, action: "accept" | "decline" | "cancel") => {
      await apiFetch(
        `/api/partner/invites/${encodeURIComponent(inviteId)}/${action}`,
        () => getIdToken(true),
        { method: "POST" },
      );
      dataCacheRef.current.clear();
      await refreshPartnerState(true);
    },
    [getIdToken, refreshPartnerState],
  );

  const acceptInvite = useCallback(
    (inviteId: string) => respondInvite(inviteId, "accept"),
    [respondInvite],
  );
  const declineInvite = useCallback(
    (inviteId: string) => respondInvite(inviteId, "decline"),
    [respondInvite],
  );
  const cancelInvite = useCallback(
    (inviteId: string) => respondInvite(inviteId, "cancel"),
    [respondInvite],
  );

  const unlink = useCallback(async () => {
    await apiFetch("/api/partner", () => getIdToken(true), {
      method: "DELETE",
    });
    setModeState("mine");
    dataCacheRef.current.clear();
    await refreshPartnerState(true);
  }, [getIdToken, refreshPartnerState]);

  const dismissUnlinkNotice = useCallback(async () => {
    await apiFetch("/api/partner/notice/dismiss", getIdToken, {
      method: "POST",
    });
    setState((prev) => (prev ? { ...prev, unlinkNotice: null } : prev));
  }, [getIdToken]);

  const fetchCached = useCallback(
    async <T,>(key: string, path: string, force = false): Promise<T> => {
      const now = Date.now();
      const cached = dataCacheRef.current.get(key) as CacheEntry<T> | undefined;
      if (!force && cached && now - cached.at < PARTNER_CACHE_TTL_MS) {
        return cached.data;
      }
      if (!navigator.onLine) {
        if (cached) return cached.data;
        throw new Error("OFFLINE");
      }
      try {
        const data = await apiFetch<T>(path, getIdToken);
        dataCacheRef.current.set(key, { at: Date.now(), data });
        return data;
      } catch (err) {
        if (
          err instanceof Error &&
          (err.message.includes("403") || err.message.includes("tidak terhubung"))
        ) {
          await refreshPartnerState(true);
        }
        throw err;
      }
    },
    [getIdToken, refreshPartnerState],
  );

  const fetchOverview = useCallback(
    (period?: string, force = false) => {
      const qs = period ? `?period=${encodeURIComponent(period)}` : "";
      return fetchCached<PartnerOverviewResponse>(
        `overview:${period ?? "cur"}`,
        `/api/partner/overview${qs}`,
        force,
      );
    },
    [fetchCached],
  );

  const fetchTransactions = useCallback(
    (params?: { from?: string; to?: string; cursor?: string; limit?: number }, force = false) => {
      const search = new URLSearchParams();
      if (params?.from) search.set("from", params.from);
      if (params?.to) search.set("to", params.to);
      if (params?.cursor) search.set("cursor", params.cursor);
      if (params?.limit) search.set("limit", String(params.limit));
      const qs = search.toString();
      const path = `/api/partner/transactions${qs ? `?${qs}` : ""}`;
      return fetchCached<PartnerTransactionsResponse>(`tx:${qs}`, path, force);
    },
    [fetchCached],
  );

  const fetchBudget = useCallback(
    (period?: string, force = false) => {
      const qs = period ? `?period=${encodeURIComponent(period)}` : "";
      return fetchCached<PartnerBudgetResponse>(
        `budget:${period ?? "cur"}`,
        `/api/partner/budget${qs}`,
        force,
      );
    },
    [fetchCached],
  );

  const fetchGoals = useCallback(
    (force = false) => fetchCached<PartnerGoalsResponse>("goals", "/api/partner/goals", force),
    [fetchCached],
  );

  const value = useMemo<PartnerContextValue>(
    () => ({
      state: activeState,
      invites: activeInvites,
      loading,
      mode: activeState?.partner ? mode : "mine",
      isOnline,
      setMode,
      refreshPartnerState,
      sendInvite,
      acceptInvite,
      declineInvite,
      cancelInvite,
      unlink,
      dismissUnlinkNotice,
      fetchOverview,
      fetchTransactions,
      fetchBudget,
      fetchGoals,
      invalidateDataCache,
    }),
    [
      activeState,
      activeInvites,
      loading,
      mode,
      isOnline,
      setMode,
      refreshPartnerState,
      sendInvite,
      acceptInvite,
      declineInvite,
      cancelInvite,
      unlink,
      dismissUnlinkNotice,
      fetchOverview,
      fetchTransactions,
      fetchBudget,
      fetchGoals,
      invalidateDataCache,
    ],
  );

  return <PartnerContext.Provider value={value}>{children}</PartnerContext.Provider>;
}

const INERT_PARTNER_VALUE: PartnerContextValue = {
  state: null,
  invites: null,
  loading: false,
  mode: "mine",
  isOnline: true,
  setMode: () => undefined,
  refreshPartnerState: () => Promise.resolve(),
  sendInvite: () => Promise.reject(new Error("PartnerProvider belum siap.")),
  acceptInvite: () => Promise.reject(new Error("PartnerProvider belum siap.")),
  declineInvite: () => Promise.reject(new Error("PartnerProvider belum siap.")),
  cancelInvite: () => Promise.reject(new Error("PartnerProvider belum siap.")),
  unlink: () => Promise.reject(new Error("PartnerProvider belum siap.")),
  dismissUnlinkNotice: () => Promise.resolve(),
  fetchOverview: () => Promise.reject(new Error("PartnerProvider belum siap.")),
  fetchTransactions: () => Promise.reject(new Error("PartnerProvider belum siap.")),
  fetchBudget: () => Promise.reject(new Error("PartnerProvider belum siap.")),
  fetchGoals: () => Promise.reject(new Error("PartnerProvider belum siap.")),
  invalidateDataCache: () => undefined,
};

export function usePartner(): PartnerContextValue {
  const ctx = useContext(PartnerContext);
  return ctx ?? INERT_PARTNER_VALUE;
}
