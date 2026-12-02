import {
  AgeRangeEnum,
  ProfessionEnum,
  normalizeHandle,
  validateHandle,
  type MeResponse,
} from "@fgzm/shared";
import { Check, KeyRound, MailCheck, Trash2, Upload } from "lucide-react";
import { useEffect, useRef, useState, type ChangeEvent, type SyntheticEvent } from "react";
import { Link } from "react-router";
import { AppShell, Button, Input, StatusNotice } from "../../components/ui/index.js";
import { ID_TEXT } from "../../i18n/id.js";
import { ApiError, apiFetch, apiFetchRaw } from "../../lib/api.js";
import { useSyncStore } from "../../sync/engine.js";
import { useAuth } from "../auth/AuthProvider.js";
import { mapFirebaseAuthError } from "../auth/authErrors.js";
import { PasswordField } from "../auth/PasswordField.js";
import { AvatarImage } from "./AvatarImage.js";
import { compressAvatarFile } from "./compressAvatar.js";

export interface ProfilePageProps {
  theme: "light" | "dark";
  onOpenAdd: () => void;
  onLongPressAdd?: () => void;
}

const FINANCIAL_GOAL_OPTIONS = [
  "Dana darurat",
  "Lunasi utang",
  "Menikah",
  "Rumah",
  "Kendaraan",
  "Pendidikan",
  "Liburan",
  "Investasi",
  "Pensiun",
] as const;

type HandleCheckState =
  | { status: "idle" }
  | { status: "checking" }
  | { status: "available"; handle: string }
  | { status: "taken"; message: string }
  | { status: "invalid"; message: string };

function ProfileEditor({
  me,
  getIdToken,
  refreshMe,
  hasPasswordProvider,
  sendVerificationEmail,
  reloadVerification,
  changePassword,
}: {
  me: MeResponse;
  getIdToken: (forceRefresh?: boolean) => Promise<string>;
  refreshMe: () => Promise<MeResponse | null>;
  hasPasswordProvider: boolean;
  sendVerificationEmail: () => Promise<void>;
  reloadVerification: () => Promise<MeResponse | null>;
  changePassword: (oldPw: string, newPw: string) => Promise<void>;
}) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [avatarRevision, setAvatarRevision] = useState<number>(0);
  const [avatarBusy, setAvatarBusy] = useState<boolean>(false);

  const [displayName, setDisplayName] = useState<string>(me.displayName);
  const [profession, setProfession] = useState<string>(me.profession ?? "");
  const [city, setCity] = useState<string>(me.city ?? "");
  const [ageRange, setAgeRange] = useState<string>(me.ageRange ?? "");
  const [selectedGoals, setSelectedGoals] = useState<string[]>(me.goals);
  const [payday, setPayday] = useState<string>(me.payday ? String(me.payday) : "");
  const [themePref, setThemePref] = useState<"system" | "light" | "dark">(me.settings.theme);
  const [periodMode, setPeriodMode] = useState<"calendar" | "payday">(me.settings.periodMode);
  const [offerPaydaySwitch, setOfferPaydaySwitch] = useState<boolean>(false);
  const [profileSaving, setProfileSaving] = useState<boolean>(false);
  const [profileFeedback, setProfileFeedback] = useState<{
    tone: "neutral" | "danger";
    message: string;
  } | null>(null);

  const [handleInput, setHandleInput] = useState<string>(me.handle ?? "");
  const [handleCheck, setHandleCheck] = useState<HandleCheckState>({ status: "idle" });
  const [handleSaving, setHandleSaving] = useState<boolean>(false);
  const [handleFeedback, setHandleFeedback] = useState<{
    tone: "neutral" | "danger";
    message: string;
  } | null>(null);

  const [verifyCooldown, setVerifyCooldown] = useState<number>(0);
  const [verifyFeedback, setVerifyFeedback] = useState<{
    tone: "neutral" | "danger";
    message: string;
  } | null>(null);
  const [verifyBusy, setVerifyBusy] = useState<boolean>(false);

  const [oldPassword, setOldPassword] = useState<string>("");
  const [newPassword, setNewPassword] = useState<string>("");
  const [pwBusy, setPwBusy] = useState<boolean>(false);
  const [pwFeedback, setPwFeedback] = useState<{
    tone: "neutral" | "danger";
    message: string;
  } | null>(null);

  useEffect(() => {
    if (verifyCooldown <= 0) return;
    const timer = window.setInterval(() => {
      setVerifyCooldown((s) => (s <= 1 ? 0 : s - 1));
    }, 1000);
    return () => {
      window.clearInterval(timer);
    };
  }, [verifyCooldown]);

  useEffect(() => {
    const clean = normalizeHandle(handleInput);
    if (!clean || clean === me.handle) {
      return;
    }
    const localValidation = validateHandle(clean);
    if (!localValidation.ok) {
      return;
    }

    let cancelled = false;
    const timer = window.setTimeout(() => {
      setHandleCheck({ status: "checking" });
      void apiFetch<{ handle: string; available: boolean; reason?: string }>(
        `/api/handles/${encodeURIComponent(localValidation.handle)}`,
        getIdToken,
      )
        .then((res) => {
          if (cancelled) return;
          if (res.available) {
            setHandleCheck({ status: "available", handle: res.handle });
          } else {
            setHandleCheck({
              status: "taken",
              message:
                res.reason === "HANDLE_RESERVED"
                  ? "@ID ini sedang ditahan sementara."
                  : "@ID ini sudah dipakai pengguna lain.",
            });
          }
        })
        .catch(() => {
          if (!cancelled) setHandleCheck({ status: "idle" });
        });
    }, 400);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [handleInput, me.handle, getIdToken]);

  const normalizedHandle = normalizeHandle(handleInput);
  const localHandleValidation =
    normalizedHandle && normalizedHandle !== me.handle ? validateHandle(normalizedHandle) : null;

  function toggleGoalOption(goalName: string): void {
    setSelectedGoals((prev) =>
      prev.includes(goalName) ? prev.filter((g) => g !== goalName) : [...prev, goalName],
    );
  }

  async function handleAvatarChange(e: ChangeEvent<HTMLInputElement>): Promise<void> {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setAvatarBusy(true);
    setProfileFeedback(null);
    try {
      const blob = await compressAvatarFile(file);
      const res = await apiFetchRaw("/api/me/avatar", getIdToken, {
        method: "PUT",
        headers: { "Content-Type": blob.type || "image/webp" },
        body: blob,
      });
      if (!res.ok) {
        const errBody = (await res.json().catch(() => null)) as {
          error?: { message?: string };
        } | null;
        throw new Error(errBody?.error?.message ?? "Gagal mengunggah foto profil.");
      }
      setAvatarRevision((r) => r + 1);
      await refreshMe();
      setProfileFeedback({ tone: "neutral", message: ID_TEXT.profile.avatarSaved });
    } catch (err) {
      setProfileFeedback({
        tone: "danger",
        message: err instanceof Error ? err.message : "Gagal memproses foto profil.",
      });
    } finally {
      setAvatarBusy(false);
    }
  }

  async function handleDeleteAvatar(): Promise<void> {
    setAvatarBusy(true);
    setProfileFeedback(null);
    try {
      await apiFetch("/api/me/avatar", getIdToken, { method: "DELETE" });
      setAvatarRevision((r) => r + 1);
      await refreshMe();
      setProfileFeedback({ tone: "neutral", message: ID_TEXT.profile.avatarDeleted });
    } catch (err) {
      setProfileFeedback({
        tone: "danger",
        message: err instanceof Error ? err.message : "Gagal menghapus foto profil.",
      });
    } finally {
      setAvatarBusy(false);
    }
  }

  async function handleSaveProfile(e: SyntheticEvent<HTMLFormElement>): Promise<void> {
    e.preventDefault();
    setProfileFeedback(null);
    const trimmedName = displayName.trim();
    if (trimmedName.length < 2 || trimmedName.length > 40) {
      setProfileFeedback({ tone: "danger", message: "Nama tampilan harus 2–40 karakter." });
      return;
    }

    const paydayNum = payday ? Number.parseInt(payday, 10) : null;
    const nextPeriodMode = paydayNum === null && periodMode === "payday" ? "calendar" : periodMode;

    setProfileSaving(true);
    try {
      await apiFetch("/api/me", getIdToken, {
        method: "PATCH",
        body: JSON.stringify({
          displayName: trimmedName,
          profession: profession ? profession : null,
          city: city.trim() ? city.trim() : null,
          ageRange: ageRange ? ageRange : null,
          goals: selectedGoals,
          payday: paydayNum,
          settings: {
            theme: themePref,
            periodMode: nextPeriodMode,
          },
        }),
      });
      await refreshMe();
      setProfileFeedback({ tone: "neutral", message: ID_TEXT.profile.profileSaved });
      setOfferPaydaySwitch(
        paydayNum !== null && paydayNum !== me.payday && nextPeriodMode !== "payday",
      );
    } catch (err) {
      setProfileFeedback({
        tone: "danger",
        message: err instanceof Error ? err.message : "Gagal menyimpan profil.",
      });
    } finally {
      setProfileSaving(false);
    }
  }

  async function handleSaveHandle(e: SyntheticEvent<HTMLFormElement>): Promise<void> {
    e.preventDefault();
    setHandleFeedback(null);
    const check = validateHandle(handleInput);
    if (!check.ok) {
      setHandleFeedback({ tone: "danger", message: check.message });
      return;
    }

    setHandleSaving(true);
    try {
      await apiFetch("/api/me/handle", getIdToken, {
        method: "PUT",
        body: JSON.stringify({ handle: check.handle }),
      });
      await refreshMe();
      setHandleCheck({ status: "idle" });
      setHandleFeedback({ tone: "neutral", message: ID_TEXT.profile.handleSaved });
    } catch (err) {
      setHandleFeedback({
        tone: "danger",
        message: err instanceof ApiError ? err.message : "Gagal mengganti @ID.",
      });
    } finally {
      setHandleSaving(false);
    }
  }

  async function handleEnablePaydayMode(): Promise<void> {
    setPeriodMode("payday");
    setOfferPaydaySwitch(false);
    await apiFetch("/api/me", getIdToken, {
      method: "PATCH",
      body: JSON.stringify({ settings: { periodMode: "payday" } }),
    });
    await refreshMe();
    setProfileFeedback({ tone: "neutral", message: ID_TEXT.profile.paydaySwitchedNotice });
  }

  async function handleSendVerification(): Promise<void> {
    if (verifyCooldown > 0 || verifyBusy) return;
    setVerifyBusy(true);
    setVerifyFeedback(null);
    try {
      await sendVerificationEmail();
      setVerifyCooldown(120);
      setVerifyFeedback({ tone: "neutral", message: ID_TEXT.profile.verifySent });
    } catch (err) {
      setVerifyFeedback({ tone: "danger", message: mapFirebaseAuthError(err) });
    } finally {
      setVerifyBusy(false);
    }
  }

  async function handleCheckVerification(): Promise<void> {
    setVerifyBusy(true);
    setVerifyFeedback(null);
    try {
      const updated = await reloadVerification();
      if (updated?.emailVerified) {
        setVerifyFeedback({ tone: "neutral", message: ID_TEXT.profile.verifyConfirmed });
      } else {
        setVerifyFeedback({ tone: "neutral", message: ID_TEXT.profile.verifyStillUnverified });
      }
    } catch (err) {
      setVerifyFeedback({ tone: "danger", message: mapFirebaseAuthError(err) });
    } finally {
      setVerifyBusy(false);
    }
  }

  async function handleChangePassword(e: SyntheticEvent<HTMLFormElement>): Promise<void> {
    e.preventDefault();
    setPwFeedback(null);
    if (!oldPassword || newPassword.length < 8) {
      setPwFeedback({
        tone: "danger",
        message: "Masukkan password lama dan password baru minimal 8 karakter.",
      });
      return;
    }

    setPwBusy(true);
    try {
      await changePassword(oldPassword, newPassword);
      setOldPassword("");
      setNewPassword("");
      setPwFeedback({ tone: "neutral", message: ID_TEXT.profile.passwordChanged });
    } catch (err) {
      setPwFeedback({ tone: "danger", message: mapFirebaseAuthError(err) });
    } finally {
      setPwBusy(false);
    }
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
      {/* Avatar & Identity Card */}
      <section
        style={{
          padding: "16px",
          borderRadius: "var(--radius)",
          border: "1px solid var(--border)",
          backgroundColor: "var(--surface)",
          display: "flex",
          flexDirection: "column",
          gap: "12px",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "14px", flexWrap: "wrap" }}>
          <AvatarImage
            userId={me.id}
            displayName={me.displayName}
            photoSource={me.photoSource}
            googlePhotoUrl={me.googlePhotoUrl}
            getToken={getIdToken}
            size={64}
            revision={avatarRevision}
          />
          <div style={{ display: "flex", flexDirection: "column", gap: "2px", minWidth: 0 }}>
            <strong style={{ fontSize: "var(--text-base)" }}>{me.displayName}</strong>
            <span style={{ fontSize: "var(--text-sm)", color: "var(--text-2)" }}>
              {me.handle ? `@${me.handle}` : "@belum_diatur"} · {me.email}
            </span>
          </div>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept="image/webp,image/jpeg,image/png"
          hidden
          aria-label={ID_TEXT.profile.changeAvatar}
          onChange={(e) => {
            void handleAvatarChange(e);
          }}
        />

        <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
          <Button
            variant="secondary"
            disabled={avatarBusy}
            icon={<Upload size={16} strokeWidth={1.75} aria-hidden="true" />}
            onClick={() => {
              fileInputRef.current?.click();
            }}
          >
            {ID_TEXT.profile.changeAvatar}
          </Button>
          {me.photoSource === "upload" ? (
            <Button
              variant="ghost"
              disabled={avatarBusy}
              icon={<Trash2 size={16} strokeWidth={1.75} aria-hidden="true" />}
              onClick={() => {
                void handleDeleteAvatar();
              }}
            >
              {ID_TEXT.profile.removeAvatar}
            </Button>
          ) : null}
        </div>
        <span style={{ fontSize: "var(--text-xs)", color: "var(--text-2)" }}>
          {ID_TEXT.profile.avatarHint}
        </span>
      </section>

      {/* Handle (@ID) Section */}
      <form
        onSubmit={(e) => {
          void handleSaveHandle(e);
        }}
        style={{
          padding: "16px",
          borderRadius: "var(--radius)",
          border: "1px solid var(--border)",
          backgroundColor: "var(--surface)",
          display: "flex",
          flexDirection: "column",
          gap: "10px",
        }}
      >
        <h2 style={{ margin: 0, fontSize: "var(--text-base)", fontWeight: 700 }}>
          {ID_TEXT.profile.handleSectionTitle}
        </h2>
        <Input
          label={ID_TEXT.profile.handleLabel}
          value={handleInput}
          maxLength={20}
          onChange={(e) => {
            setHandleInput(e.target.value);
            setHandleFeedback(null);
            setHandleCheck({ status: "idle" });
          }}
        />
        {localHandleValidation && !localHandleValidation.ok ? (
          <span style={{ fontSize: "var(--text-xs)", color: "var(--danger)" }}>
            {localHandleValidation.message}
          </span>
        ) : handleCheck.status === "checking" ? (
          <span style={{ fontSize: "var(--text-xs)", color: "var(--text-2)" }}>
            Memeriksa ketersediaan @ID…
          </span>
        ) : handleCheck.status === "available" ? (
          <span
            style={{
              fontSize: "var(--text-xs)",
              color: "var(--income)",
              display: "inline-flex",
              alignItems: "center",
              gap: "4px",
            }}
          >
            <Check size={14} strokeWidth={2} aria-hidden="true" />@{handleCheck.handle} tersedia
          </span>
        ) : handleCheck.status === "taken" ? (
          <span style={{ fontSize: "var(--text-xs)", color: "var(--danger)" }}>
            {handleCheck.message}
          </span>
        ) : (
          <span style={{ fontSize: "var(--text-xs)", color: "var(--text-2)" }}>
            {ID_TEXT.profile.handleCooldownHint}
          </span>
        )}

        {handleFeedback ? (
          <StatusNotice tone={handleFeedback.tone} message={handleFeedback.message} />
        ) : null}

        <Button
          type="submit"
          variant="secondary"
          disabled={handleSaving || normalizedHandle === me.handle || !normalizedHandle}
        >
          {ID_TEXT.profile.saveHandleButton}
        </Button>
      </form>

      {/* Main Profile & Preferences Form */}
      <form
        onSubmit={(e) => {
          void handleSaveProfile(e);
        }}
        style={{
          padding: "16px",
          borderRadius: "var(--radius)",
          border: "1px solid var(--border)",
          backgroundColor: "var(--surface)",
          display: "flex",
          flexDirection: "column",
          gap: "12px",
        }}
      >
        <h2 style={{ margin: 0, fontSize: "var(--text-base)", fontWeight: 700 }}>
          {ID_TEXT.profile.bioSectionTitle}
        </h2>

        {profileFeedback ? (
          <StatusNotice tone={profileFeedback.tone} message={profileFeedback.message} />
        ) : null}

        {offerPaydaySwitch ? (
          <StatusNotice
            tone="neutral"
            message={ID_TEXT.profile.offerPaydayPrompt}
            action={
              <Button
                variant="secondary"
                onClick={() => {
                  void handleEnablePaydayMode();
                }}
              >
                {ID_TEXT.profile.switchPaydayNow}
              </Button>
            }
          />
        ) : null}

        <Input
          label={ID_TEXT.profile.displayNameLabel}
          value={displayName}
          maxLength={40}
          onChange={(e) => {
            setDisplayName(e.target.value);
          }}
        />

        <div
          style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: "10px" }}
        >
          <label style={{ display: "flex", flexDirection: "column", gap: "6px", minWidth: 0 }}>
            <span style={{ fontSize: "var(--text-sm)", fontWeight: 500 }}>
              {ID_TEXT.profile.professionLabel}
            </span>
            <select
              aria-label={ID_TEXT.profile.professionLabel}
              value={profession}
              onChange={(e) => {
                setProfession(e.target.value);
              }}
              style={{
                width: "100%",
                minWidth: 0,
                minHeight: "var(--touch-min)",
                padding: "0 10px",
                borderRadius: "var(--radius)",
                border: "1px solid var(--border)",
                backgroundColor: "var(--bg)",
                color: "var(--text)",
              }}
            >
              <option value="">Belum dipilih</option>
              {ProfessionEnum.options.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </label>

          <label style={{ display: "flex", flexDirection: "column", gap: "6px", minWidth: 0 }}>
            <span style={{ fontSize: "var(--text-sm)", fontWeight: 500 }}>
              {ID_TEXT.profile.ageRangeLabel}
            </span>
            <select
              aria-label={ID_TEXT.profile.ageRangeLabel}
              value={ageRange}
              onChange={(e) => {
                setAgeRange(e.target.value);
              }}
              style={{
                width: "100%",
                minWidth: 0,
                minHeight: "var(--touch-min)",
                padding: "0 10px",
                borderRadius: "var(--radius)",
                border: "1px solid var(--border)",
                backgroundColor: "var(--bg)",
                color: "var(--text)",
              }}
            >
              <option value="">Belum dipilih</option>
              {AgeRangeEnum.options.map((a) => (
                <option key={a} value={a}>
                  {a}
                </option>
              ))}
            </select>
          </label>
        </div>

        <Input
          label={ID_TEXT.profile.cityLabel}
          placeholder="Contoh: Bandung"
          value={city}
          maxLength={40}
          onChange={(e) => {
            setCity(e.target.value);
          }}
        />

        <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
          <span style={{ fontSize: "var(--text-sm)", fontWeight: 500 }}>
            {ID_TEXT.profile.goalsLabel}
          </span>
          <div style={{ display: "flex", flexWrap: "wrap", gap: "6px" }}>
            {FINANCIAL_GOAL_OPTIONS.map((g) => {
              const selected = selectedGoals.includes(g);
              return (
                <button
                  key={g}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => {
                    toggleGoalOption(g);
                  }}
                  style={{
                    minHeight: "var(--touch-min)",
                    padding: "0 12px",
                    borderRadius: "var(--radius)",
                    border: selected ? "1.5px solid var(--brand)" : "1px solid var(--border)",
                    backgroundColor: selected ? "var(--brand-soft)" : "var(--bg)",
                    color: "var(--text)",
                    fontSize: "var(--text-xs)",
                    fontWeight: selected ? 600 : 500,
                    cursor: "pointer",
                  }}
                >
                  {g}
                </button>
              );
            })}
          </div>
        </div>

        <div
          style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: "10px" }}
        >
          <label style={{ display: "flex", flexDirection: "column", gap: "6px", minWidth: 0 }}>
            <span style={{ fontSize: "var(--text-sm)", fontWeight: 500 }}>
              {ID_TEXT.onboarding.paydayLabel}
            </span>
            <select
              aria-label={ID_TEXT.onboarding.paydayLabel}
              value={payday}
              onChange={(e) => {
                setPayday(e.target.value);
              }}
              style={{
                width: "100%",
                minWidth: 0,
                minHeight: "var(--touch-min)",
                padding: "0 10px",
                borderRadius: "var(--radius)",
                border: "1px solid var(--border)",
                backgroundColor: "var(--bg)",
                color: "var(--text)",
              }}
            >
              <option value="">Tidak tetap</option>
              {Array.from({ length: 31 }, (_, i) => String(i + 1)).map((d) => (
                <option key={d} value={d}>
                  Tanggal {d}
                </option>
              ))}
            </select>
          </label>

          <label style={{ display: "flex", flexDirection: "column", gap: "6px", minWidth: 0 }}>
            <span style={{ fontSize: "var(--text-sm)", fontWeight: 500 }}>
              {ID_TEXT.profile.themeLabel}
            </span>
            <select
              aria-label={ID_TEXT.profile.themeLabel}
              value={themePref}
              onChange={(e) => {
                const v = e.target.value;
                setThemePref(v === "light" || v === "dark" ? v : "system");
              }}
              style={{
                width: "100%",
                minWidth: 0,
                minHeight: "var(--touch-min)",
                padding: "0 10px",
                borderRadius: "var(--radius)",
                border: "1px solid var(--border)",
                backgroundColor: "var(--bg)",
                color: "var(--text)",
              }}
            >
              <option value="system">{ID_TEXT.devUi.themeToggleSystem}</option>
              <option value="light">{ID_TEXT.devUi.themeToggleLight}</option>
              <option value="dark">{ID_TEXT.devUi.themeToggleDark}</option>
            </select>
          </label>
        </div>

        {payday ? (
          <label style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
            <span style={{ fontSize: "var(--text-sm)", fontWeight: 500 }}>
              {ID_TEXT.profile.periodModeLabel}
            </span>
            <select
              aria-label={ID_TEXT.profile.periodModeLabel}
              value={periodMode}
              onChange={(e) => {
                setPeriodMode(e.target.value === "payday" ? "payday" : "calendar");
              }}
              style={{
                minHeight: "var(--touch-min)",
                padding: "0 10px",
                borderRadius: "var(--radius)",
                border: "1px solid var(--border)",
                backgroundColor: "var(--bg)",
                color: "var(--text)",
              }}
            >
              <option value="calendar">{ID_TEXT.budgets.calendarMode}</option>
              <option value="payday">{ID_TEXT.budgets.paydayMode(Number(payday))}</option>
            </select>
          </label>
        ) : null}

        <Button type="submit" variant="primary" disabled={profileSaving}>
          {ID_TEXT.profile.saveProfileButton}
        </Button>
      </form>

      {/* Email Verification */}
      <section
        style={{
          padding: "16px",
          borderRadius: "var(--radius)",
          border: "1px solid var(--border)",
          backgroundColor: "var(--surface)",
          display: "flex",
          flexDirection: "column",
          gap: "10px",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "8px",
          }}
        >
          <h2 style={{ margin: 0, fontSize: "var(--text-base)", fontWeight: 700 }}>
            {ID_TEXT.profile.verifySectionTitle}
          </h2>
          <span
            style={{
              fontSize: "var(--text-xs)",
              fontWeight: 600,
              padding: "3px 8px",
              borderRadius: "var(--radius-sm)",
              backgroundColor: me.emailVerified ? "var(--brand-soft)" : "var(--surface-2)",
              color: me.emailVerified ? "var(--income)" : "var(--warn)",
            }}
          >
            {me.emailVerified ? ID_TEXT.profile.verifiedBadge : ID_TEXT.profile.unverifiedBadge}
          </span>
        </div>

        {verifyFeedback ? (
          <StatusNotice tone={verifyFeedback.tone} message={verifyFeedback.message} />
        ) : null}

        {!me.emailVerified ? (
          <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
            <Button
              variant="secondary"
              disabled={verifyBusy || verifyCooldown > 0}
              icon={<MailCheck size={16} strokeWidth={1.75} aria-hidden="true" />}
              onClick={() => {
                void handleSendVerification();
              }}
            >
              {verifyCooldown > 0
                ? `Kirim lagi (${String(verifyCooldown)} dtk)`
                : ID_TEXT.profile.sendVerifyButton}
            </Button>
            <Button
              variant="primary"
              disabled={verifyBusy}
              onClick={() => {
                void handleCheckVerification();
              }}
            >
              {ID_TEXT.profile.checkVerifyButton}
            </Button>
          </div>
        ) : null}
      </section>

      {/* Password Change (only for email/password accounts per PRD F12) */}
      {hasPasswordProvider ? (
        <form
          onSubmit={(e) => {
            void handleChangePassword(e);
          }}
          style={{
            padding: "16px",
            borderRadius: "var(--radius)",
            border: "1px solid var(--border)",
            backgroundColor: "var(--surface)",
            display: "flex",
            flexDirection: "column",
            gap: "12px",
          }}
        >
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "8px",
            }}
          >
            <h2 style={{ margin: 0, fontSize: "var(--text-base)", fontWeight: 700 }}>
              {ID_TEXT.profile.passwordSectionTitle}
            </h2>
            <Link
              to="/lupa-password"
              style={{
                fontSize: "var(--text-xs)",
                color: "var(--brand)",
                fontWeight: 600,
                textDecoration: "none",
              }}
            >
              {ID_TEXT.profile.forgotOldPasswordLink}
            </Link>
          </div>

          {pwFeedback ? <StatusNotice tone={pwFeedback.tone} message={pwFeedback.message} /> : null}

          <PasswordField
            label={ID_TEXT.profile.oldPasswordLabel}
            autoComplete="current-password"
            value={oldPassword}
            onChange={setOldPassword}
          />

          <PasswordField
            label={ID_TEXT.profile.newPasswordLabel}
            autoComplete="new-password"
            value={newPassword}
            onChange={setNewPassword}
          />

          <Button
            type="submit"
            variant="secondary"
            disabled={pwBusy}
            icon={<KeyRound size={16} strokeWidth={1.75} aria-hidden="true" />}
          >
            {ID_TEXT.profile.savePasswordButton}
          </Button>
        </form>
      ) : null}
    </div>
  );
}

export function ProfilePage({ theme, onOpenAdd, onLongPressAdd }: ProfilePageProps) {
  const {
    me,
    getIdToken,
    refreshMe,
    hasPasswordProvider,
    sendVerificationEmail,
    reloadVerification,
    changePassword,
  } = useAuth();
  const status = useSyncStore((s) => s.status);
  const pendingCount = useSyncStore((s) => s.pendingCount);

  return (
    <AppShell
      title={ID_TEXT.profile.pageTitle}
      theme={theme}
      syncStatus={status}
      pendingCount={pendingCount}
      onAddClick={onOpenAdd}
      {...(onLongPressAdd ? { onAddLongPress: onLongPressAdd } : {})}
    >
      {me ? (
        <ProfileEditor
          key={me.id}
          me={me}
          getIdToken={getIdToken}
          refreshMe={refreshMe}
          hasPasswordProvider={hasPasswordProvider}
          sendVerificationEmail={sendVerificationEmail}
          reloadVerification={reloadVerification}
          changePassword={changePassword}
        />
      ) : null}
    </AppShell>
  );
}
