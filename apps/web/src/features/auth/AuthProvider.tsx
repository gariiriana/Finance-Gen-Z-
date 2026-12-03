import type { MeResponse } from "@fgzm/shared";
import {
  EmailAuthProvider,
  GoogleAuthProvider,
  OAuthProvider,
  createUserWithEmailAndPassword,
  deleteUser,
  getRedirectResult,
  linkWithCredential,
  onAuthStateChanged,
  reauthenticateWithCredential,
  reauthenticateWithPopup,
  sendEmailVerification,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  signOut as firebaseSignOut,
  updatePassword,
  type AuthCredential,
  type User,
} from "firebase/auth";
import { FirebaseError } from "firebase/app";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { apiFetch } from "../../lib/api.js";
import { auth } from "../../lib/firebase.js";
import { clearLocalDatabase, setLocalDbLocked } from "../../sync/db.js";
import { useSyncStore } from "../../sync/engine.js";

export interface AuthContextValue {
  firebaseUser: User | null;
  me: MeResponse | null;
  loading: boolean;
  bootstrapError: string | null;
  pendingCredential: AuthCredential | null;
  pendingEmail: string | null;
  clearPendingCredential: () => void;
  getIdToken: (forceRefresh?: boolean) => Promise<string>;
  refreshMe: () => Promise<MeResponse | null>;
  signInEmail: (email: string, password: string) => Promise<void>;
  registerEmail: (email: string, password: string) => Promise<void>;
  signInGoogle: () => Promise<void>;
  signInApple: () => Promise<void>;
  signOut: () => Promise<void>;
  retryBootstrap: () => Promise<void>;
  sendVerificationEmail: () => Promise<void>;
  reloadVerification: () => Promise<MeResponse | null>;
  changePassword: (oldPassword: string, newPassword: string) => Promise<void>;
  reauthenticatePassword: (password: string) => Promise<void>;
  reauthenticateGoogle: () => Promise<void>;
  deleteAccount: (confirmText: string) => Promise<void>;
  hasPasswordProvider: boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function isStandalonePwa(): boolean {
  if (typeof window === "undefined") return false;
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    (window.navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [me, setMe] = useState<MeResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [bootstrapError, setBootstrapError] = useState<string | null>(null);
  const [pendingCredential, setPendingCredential] = useState<AuthCredential | null>(null);
  const [pendingEmail, setPendingEmail] = useState<string | null>(null);

  const runBootstrap = useCallback(async (user: User): Promise<MeResponse | null> => {
    setLocalDbLocked(false);
    setBootstrapError(null);
    const getToken = () => user.getIdToken();
    const res = await apiFetch<{ user: MeResponse }>("/api/me/bootstrap", getToken, {
      method: "POST",
    });
    setMe(res.user);
    return res.user;
  }, []);

  useEffect(() => {
    void getRedirectResult(auth).catch(() => {
      // Redirect errors are surfaced on subsequent sign-in interactions if needed
    });

    const unsubscribe = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      if (!user) {
        setMe(null);
        setBootstrapError(null);
        setLoading(false);
        return;
      }

      setLoading(true);
      void runBootstrap(user)
        .catch((err: unknown) => {
          setBootstrapError(
            err instanceof Error ? err.message : "Gagal menyiapkan akun di server.",
          );
        })
        .finally(() => {
          setLoading(false);
        });
    });

    return () => {
      unsubscribe();
    };
  }, [runBootstrap]);

  const getIdToken = useCallback(
    async (forceRefresh = false): Promise<string> => {
      const current = auth.currentUser ?? firebaseUser;
      if (!current) {
        throw new Error("Pengguna belum masuk.");
      }
      return current.getIdToken(forceRefresh);
    },
    [firebaseUser],
  );

  const refreshMe = useCallback(async (): Promise<MeResponse | null> => {
    const current = auth.currentUser ?? firebaseUser;
    if (!current) return null;
    const res = await apiFetch<{ user: MeResponse }>("/api/me", () => current.getIdToken());
    setMe(res.user);
    return res.user;
  }, [firebaseUser]);

  const linkPendingIfNeeded = useCallback(
    async (signedInUser: User) => {
      if (pendingCredential) {
        await linkWithCredential(signedInUser, pendingCredential);
        setPendingCredential(null);
        setPendingEmail(null);
      }
    },
    [pendingCredential],
  );

  const signInEmail = useCallback(
    async (email: string, password: string): Promise<void> => {
      const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
      await linkPendingIfNeeded(cred.user);
    },
    [linkPendingIfNeeded],
  );

  const registerEmail = useCallback(async (email: string, password: string): Promise<void> => {
    await createUserWithEmailAndPassword(auth, email.trim(), password);
  }, []);

  const signInWithProvider = useCallback(
    async (provider: GoogleAuthProvider | OAuthProvider): Promise<void> => {
      try {
        if (isStandalonePwa()) {
          await signInWithRedirect(auth, provider);
          return;
        }
        const cred = await signInWithPopup(auth, provider);
        await linkPendingIfNeeded(cred.user);
      } catch (err) {
        if (err instanceof FirebaseError && err.code === "auth/popup-blocked") {
          await signInWithRedirect(auth, provider);
          return;
        }
        if (
          err instanceof FirebaseError &&
          err.code === "auth/account-exists-with-different-credential"
        ) {
          const customData = err.customData as { email?: string } | undefined;
          const credential =
            provider instanceof GoogleAuthProvider
              ? GoogleAuthProvider.credentialFromError(err)
              : OAuthProvider.credentialFromError(err);
          if (credential) {
            setPendingCredential(credential);
            setPendingEmail(customData?.email ?? null);
          }
        }
        throw err;
      }
    },
    [linkPendingIfNeeded],
  );

  const signInGoogle = useCallback(async (): Promise<void> => {
    const provider = new GoogleAuthProvider();
    await signInWithProvider(provider);
  }, [signInWithProvider]);

  const signInApple = useCallback(async (): Promise<void> => {
    const provider = new OAuthProvider("apple.com");
    await signInWithProvider(provider);
  }, [signInWithProvider]);

  const signOut = useCallback(async (): Promise<void> => {
    useSyncStore.getState().reset();
    await clearLocalDatabase();
    setMe(null);
    setBootstrapError(null);
    setPendingCredential(null);
    setPendingEmail(null);
    setFirebaseUser(null);
    await firebaseSignOut(auth);
  }, []);

  const retryBootstrap = useCallback(async (): Promise<void> => {
    const current = auth.currentUser ?? firebaseUser;
    if (!current) return;
    setLoading(true);
    try {
      await runBootstrap(current);
    } finally {
      setLoading(false);
    }
  }, [firebaseUser, runBootstrap]);

  const clearPendingCredential = useCallback(() => {
    setPendingCredential(null);
    setPendingEmail(null);
  }, []);

  const sendVerificationEmailAction = useCallback(async (): Promise<void> => {
    const current = auth.currentUser ?? firebaseUser;
    if (!current) {
      throw new Error("Pengguna belum masuk.");
    }
    await sendEmailVerification(current, {
      url: `${window.location.origin}/auth/aksi`,
    });
  }, [firebaseUser]);

  const reloadVerification = useCallback(async (): Promise<MeResponse | null> => {
    const current = auth.currentUser ?? firebaseUser;
    if (!current) return null;
    await current.reload();
    const res = await apiFetch<{ user: MeResponse }>("/api/me", () => current.getIdToken(true));
    setMe(res.user);
    return res.user;
  }, [firebaseUser]);

  const changePassword = useCallback(
    async (oldPassword: string, newPassword: string): Promise<void> => {
      const current = auth.currentUser ?? firebaseUser;
      if (!current || !current.email) {
        throw new Error("Pengguna belum masuk.");
      }
      const cred = EmailAuthProvider.credential(current.email, oldPassword);
      await reauthenticateWithCredential(current, cred);
      await updatePassword(current, newPassword);
    },
    [firebaseUser],
  );

  const reauthenticatePassword = useCallback(
    async (password: string): Promise<void> => {
      const current = auth.currentUser ?? firebaseUser;
      if (!current || !current.email) {
        throw new Error("Akun email/password tidak ditemukan.");
      }
      const cred = EmailAuthProvider.credential(current.email, password);
      await reauthenticateWithCredential(current, cred);
      await current.getIdToken(true);
    },
    [firebaseUser],
  );

  const reauthenticateGoogle = useCallback(async (): Promise<void> => {
    const current = auth.currentUser ?? firebaseUser;
    if (!current) {
      throw new Error("Pengguna belum masuk.");
    }
    const provider = new GoogleAuthProvider();
    await reauthenticateWithPopup(current, provider);
    await current.getIdToken(true);
  }, [firebaseUser]);

  const deleteAccount = useCallback(
    async (confirmText: string): Promise<void> => {
      const current = auth.currentUser ?? firebaseUser;
      if (!current) {
        throw new Error("Sesi masuk tidak ditemukan.");
      }
      await apiFetch("/api/account", getIdToken, {
        method: "DELETE",
        body: JSON.stringify({ confirmText }),
      });

      setLocalDbLocked(true);
      await clearLocalDatabase();
      if (typeof window !== "undefined") {
        window.localStorage.removeItem(`fgzm:tutorial-step:${current.uid}`);
      }
      try {
        await deleteUser(current);
      } catch {
        await firebaseSignOut(auth);
      }
      setMe(null);
      setFirebaseUser(null);
      useSyncStore.getState().reset();
    },
    [firebaseUser, getIdToken],
  );

  const hasPasswordProvider = Boolean(
    firebaseUser?.providerData.some((p) => p.providerId === "password"),
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      firebaseUser,
      me,
      loading,
      bootstrapError,
      pendingCredential,
      pendingEmail,
      clearPendingCredential,
      getIdToken,
      refreshMe,
      signInEmail,
      registerEmail,
      signInGoogle,
      signInApple,
      signOut,
      retryBootstrap,
      sendVerificationEmail: sendVerificationEmailAction,
      reloadVerification,
      changePassword,
      reauthenticatePassword,
      reauthenticateGoogle,
      deleteAccount,
      hasPasswordProvider,
    }),
    [
      firebaseUser,
      me,
      loading,
      bootstrapError,
      pendingCredential,
      pendingEmail,
      clearPendingCredential,
      getIdToken,
      refreshMe,
      signInEmail,
      registerEmail,
      signInGoogle,
      signInApple,
      signOut,
      retryBootstrap,
      sendVerificationEmailAction,
      reloadVerification,
      changePassword,
      reauthenticatePassword,
      reauthenticateGoogle,
      deleteAccount,
      hasPasswordProvider,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used inside AuthProvider");
  }
  return ctx;
}
