import { Users } from "lucide-react";
import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { AppShell, Button, Input, Skeleton, StatusNotice } from "../../components/ui/index.js";
import { ID_TEXT } from "../../i18n/id.js";
import { useSyncStore } from "../../sync/engine.js";
import { useAuth } from "../auth/AuthProvider.js";
import { AvatarImage } from "../profile/AvatarImage.js";
import { ContextualTipBanner } from "../tutorial/ContextualTipBanner.js";
import { usePartner } from "./PartnerContext.js";

export interface PartnerPageProps {
  theme: "light" | "dark";
  onOpenAdd: () => void;
  onLongPressAdd?: () => void;
}

function formatWibDateTime(ts: number): string {
  return new Intl.DateTimeFormat("id-ID", {
    timeZone: "Asia/Jakarta",
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(ts));
}

function formatWibDate(ts: number): string {
  return new Intl.DateTimeFormat("id-ID", {
    timeZone: "Asia/Jakarta",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(new Date(ts));
}

export function PartnerPage({ theme, onOpenAdd, onLongPressAdd }: PartnerPageProps) {
  const { me, getIdToken } = useAuth();
  const navigate = useNavigate();
  const status = useSyncStore((s) => s.status);
  const pendingCount = useSyncStore((s) => s.pendingCount);

  const {
    state,
    invites,
    loading,
    setMode,
    sendInvite,
    acceptInvite,
    declineInvite,
    cancelInvite,
    unlink,
    dismissUnlinkNotice,
  } = usePartner();

  const [handleInput, setHandleInput] = useState<string>("");
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmUnlink, setConfirmUnlink] = useState<boolean>(false);
  const [feedback, setFeedback] = useState<{
    tone: "partner" | "danger" | "neutral" | "warn";
    message: string;
  } | null>(null);

  const meetsRequirements = Boolean(me?.handle && me.emailVerified);
  const partner = state?.partner ?? null;
  const incoming = invites?.incoming ?? [];
  const outgoing = invites?.outgoing ?? [];

  async function handleSendInvite(): Promise<void> {
    if (!handleInput.trim()) return;
    setFeedback(null);
    setSubmitting(true);
    try {
      const inv = await sendInvite(handleInput.trim());
      setHandleInput("");
      setFeedback({
        tone: "neutral",
        message: ID_TEXT.partner.inviteSent(inv.otherUser.handle),
      });
    } catch (err) {
      setFeedback({
        tone: "danger",
        message: err instanceof Error ? err.message : ID_TEXT.apiError,
      });
    } finally {
      setSubmitting(false);
    }
  }

  async function runInviteAction(
    id: string,
    fn: (targetId: string) => Promise<void>,
    successMsg?: string,
  ): Promise<void> {
    setFeedback(null);
    setBusyId(id);
    try {
      await fn(id);
      if (successMsg) {
        setFeedback({ tone: "partner", message: successMsg });
      }
    } catch (err) {
      setFeedback({
        tone: "danger",
        message: err instanceof Error ? err.message : ID_TEXT.apiError,
      });
    } finally {
      setBusyId(null);
    }
  }

  async function handleConfirmUnlink(): Promise<void> {
    setFeedback(null);
    setSubmitting(true);
    try {
      await unlink();
      setConfirmUnlink(false);
      setFeedback({ tone: "neutral", message: ID_TEXT.partner.unlinkSuccess });
    } catch (err) {
      setFeedback({
        tone: "danger",
        message: err instanceof Error ? err.message : ID_TEXT.apiError,
      });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AppShell
      title={ID_TEXT.partner.pageTitle}
      theme={theme}
      syncStatus={status}
      pendingCount={pendingCount}
      onAddClick={onOpenAdd}
      {...(onLongPressAdd ? { onAddLongPress: onLongPressAdd } : {})}
    >
      <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
        <ContextualTipBanner userId={me?.id ?? ""} section="partner" />
        <p style={{ margin: 0, fontSize: "var(--text-sm)", color: "var(--text-2)" }}>
          {ID_TEXT.partner.pageSubtitle}
        </p>

        {feedback ? <StatusNotice tone={feedback.tone} message={feedback.message} /> : null}

        {state?.unlinkNotice ? (
          <StatusNotice
            tone="warn"
            message={ID_TEXT.partner.unlinkNoticeBanner(state.unlinkNotice.otherHandle)}
            action={
              <Button
                variant="secondary"
                onClick={() => {
                  void dismissUnlinkNotice();
                }}
              >
                {ID_TEXT.common.close}
              </Button>
            }
          />
        ) : null}

        {!meetsRequirements ? (
          <StatusNotice
            tone="warn"
            message={ID_TEXT.partner.requirementsNotice}
            action={
              <Button
                variant="secondary"
                onClick={() => {
                  void navigate("/profil");
                }}
              >
                {ID_TEXT.partner.goToProfile}
              </Button>
            }
          />
        ) : null}

        {loading && !state ? (
          <Skeleton rows={3} />
        ) : partner ? (
          <section
            style={{
              padding: "16px",
              borderRadius: "var(--radius)",
              border: "1px solid var(--border)",
              backgroundColor: "var(--surface)",
              display: "flex",
              flexDirection: "column",
              gap: "14px",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: "12px", minWidth: 0 }}>
              <AvatarImage
                userId={partner.id}
                displayName={partner.displayName}
                photoSource={partner.photoSource}
                googlePhotoUrl={partner.googlePhotoUrl}
                getToken={getIdToken}
                size={56}
              />
              <div style={{ display: "flex", flexDirection: "column", gap: "2px", minWidth: 0 }}>
                <strong style={{ fontSize: "var(--text-base)" }}>{partner.displayName}</strong>
                <span style={{ fontSize: "var(--text-xs)", color: "var(--text-2)" }}>
                  @{partner.handle}
                  {partner.profession ? ` · ${partner.profession}` : ""}
                </span>
                {state?.linkedAt ? (
                  <span style={{ fontSize: "var(--text-xs)", color: "var(--text-2)" }}>
                    {ID_TEXT.partner.linkedSince(formatWibDate(state.linkedAt))}
                  </span>
                ) : null}
              </div>
            </div>

            <StatusNotice
              tone="partner"
              message={
                state?.lastViewedAt
                  ? ID_TEXT.partner.lastViewedText(
                      partner.displayName,
                      formatWibDateTime(state.lastViewedAt),
                    )
                  : ID_TEXT.partner.neverViewedText(partner.displayName)
              }
            />

            <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
              <Button
                variant="primary"
                onClick={() => {
                  setMode("partner");
                  void navigate("/");
                }}
              >
                {ID_TEXT.partner.openPartnerViewButton(partner.displayName)}
              </Button>
              {!confirmUnlink ? (
                <Button
                  variant="secondary"
                  onClick={() => {
                    setConfirmUnlink(true);
                  }}
                >
                  {ID_TEXT.partner.unlinkButton}
                </Button>
              ) : null}
            </div>

            {confirmUnlink ? (
              <div
                style={{
                  padding: "12px",
                  borderRadius: "var(--radius)",
                  border: "1px solid var(--danger)",
                  backgroundColor: "var(--danger-soft)",
                  display: "flex",
                  flexDirection: "column",
                  gap: "10px",
                }}
              >
                <strong style={{ fontSize: "var(--text-sm)", color: "var(--danger)" }}>
                  {ID_TEXT.partner.unlinkConfirmTitle}
                </strong>
                <p style={{ margin: 0, fontSize: "var(--text-xs)", color: "var(--text)" }}>
                  {ID_TEXT.partner.unlinkConfirmDesc}
                </p>
                <div style={{ display: "flex", gap: "8px" }}>
                  <Button
                    variant="danger"
                    disabled={submitting}
                    onClick={() => {
                      void handleConfirmUnlink();
                    }}
                  >
                    {ID_TEXT.partner.unlinkConfirmButton}
                  </Button>
                  <Button
                    variant="secondary"
                    disabled={submitting}
                    onClick={() => {
                      setConfirmUnlink(false);
                    }}
                  >
                    {ID_TEXT.common.cancel}
                  </Button>
                </div>
              </div>
            ) : null}
          </section>
        ) : (
          <>
            {incoming.length > 0 ? (
              <section
                style={{
                  padding: "16px",
                  borderRadius: "var(--radius)",
                  border: "1px solid var(--partner)",
                  backgroundColor: "var(--surface)",
                  display: "flex",
                  flexDirection: "column",
                  gap: "12px",
                }}
              >
                <h2 style={{ margin: 0, fontSize: "var(--text-base)", fontWeight: 700 }}>
                  {ID_TEXT.partner.incomingTitle}
                </h2>
                {incoming.map((inv) => (
                  <div
                    key={inv.id}
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      gap: "10px",
                      padding: "12px",
                      borderRadius: "var(--radius)",
                      backgroundColor: "var(--surface-2)",
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                      <AvatarImage
                        userId={inv.otherUser.id}
                        displayName={inv.otherUser.displayName}
                        photoSource={inv.otherUser.photoSource}
                        googlePhotoUrl={inv.otherUser.googlePhotoUrl}
                        getToken={getIdToken}
                        size={44}
                      />
                      <div style={{ display: "flex", flexDirection: "column", gap: "2px" }}>
                        <strong style={{ fontSize: "var(--text-sm)" }}>
                          {inv.otherUser.displayName}
                        </strong>
                        <span style={{ fontSize: "var(--text-xs)", color: "var(--text-2)" }}>
                          @{inv.otherUser.handle}
                          {inv.otherUser.profession ? ` · ${inv.otherUser.profession}` : ""}
                        </span>
                      </div>
                    </div>

                    <div
                      style={{
                        display: "flex",
                        flexDirection: "column",
                        gap: "4px",
                        fontSize: "var(--text-xs)",
                        color: "var(--text-2)",
                      }}
                    >
                      <strong style={{ color: "var(--text)" }}>
                        {ID_TEXT.partner.visibleInfoTitle}
                      </strong>
                      <span>{ID_TEXT.partner.visibleInfoText}</span>
                      <strong style={{ color: "var(--text)", marginTop: "4px" }}>
                        {ID_TEXT.partner.hiddenInfoTitle}
                      </strong>
                      <span>{ID_TEXT.partner.hiddenInfoText}</span>
                    </div>

                    <div style={{ display: "flex", gap: "8px" }}>
                      <Button
                        variant="primary"
                        disabled={!meetsRequirements || busyId === inv.id}
                        onClick={() => {
                          void runInviteAction(
                            inv.id,
                            acceptInvite,
                            `Terhubung dengan @${inv.otherUser.handle}.`,
                          );
                        }}
                      >
                        {ID_TEXT.partner.acceptButton}
                      </Button>
                      <Button
                        variant="secondary"
                        disabled={busyId === inv.id}
                        onClick={() => {
                          void runInviteAction(inv.id, declineInvite);
                        }}
                      >
                        {ID_TEXT.partner.declineButton}
                      </Button>
                    </div>
                  </div>
                ))}
              </section>
            ) : null}

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleSendInvite();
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
              <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                <Users size={18} strokeWidth={1.75} color="var(--partner)" aria-hidden="true" />
                <h2 style={{ margin: 0, fontSize: "var(--text-base)", fontWeight: 700 }}>
                  {ID_TEXT.partner.inviteSectionTitle}
                </h2>
              </div>

              <p style={{ margin: 0, fontSize: "var(--text-xs)", color: "var(--text-2)" }}>
                {ID_TEXT.partner.noPartnerYet}
              </p>

              <Input
                label={ID_TEXT.partner.inviteHandleLabel}
                placeholder={ID_TEXT.partner.inviteHandlePlaceholder}
                value={handleInput}
                disabled={!meetsRequirements || submitting}
                onChange={(e) => {
                  setHandleInput(e.target.value);
                  setFeedback(null);
                }}
              />

              <span style={{ fontSize: "var(--text-xs)", color: "var(--text-2)" }}>
                {ID_TEXT.partner.rulesSummary}
              </span>

              <Button
                type="submit"
                variant="primary"
                disabled={!meetsRequirements || submitting || !handleInput.trim()}
              >
                {submitting
                  ? ID_TEXT.partner.sendingInviteButton
                  : ID_TEXT.partner.sendInviteButton}
              </Button>
            </form>

            {outgoing.length > 0 ? (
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
                <h2 style={{ margin: 0, fontSize: "var(--text-base)", fontWeight: 700 }}>
                  {ID_TEXT.partner.outgoingTitle}
                </h2>
                {outgoing.map((inv) => (
                  <div
                    key={inv.id}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: "10px",
                      padding: "10px 12px",
                      borderRadius: "var(--radius)",
                      backgroundColor: "var(--surface-2)",
                    }}
                  >
                    <div style={{ display: "flex", flexDirection: "column", gap: "2px" }}>
                      <strong style={{ fontSize: "var(--text-sm)" }}>
                        {inv.otherUser.displayName} (@{inv.otherUser.handle})
                      </strong>
                      <span style={{ fontSize: "var(--text-xs)", color: "var(--text-2)" }}>
                        Berlaku s/d {formatWibDateTime(inv.expiresAt)}
                      </span>
                    </div>
                    <Button
                      variant="secondary"
                      disabled={busyId === inv.id}
                      onClick={() => {
                        void runInviteAction(inv.id, cancelInvite);
                      }}
                    >
                      {ID_TEXT.partner.cancelButton}
                    </Button>
                  </div>
                ))}
              </section>
            ) : null}
          </>
        )}

        <section
          style={{
            padding: "14px 16px",
            borderRadius: "var(--radius)",
            border: "1px solid var(--border)",
            backgroundColor: "var(--surface)",
            display: "flex",
            flexDirection: "column",
            gap: "6px",
            fontSize: "var(--text-xs)",
            color: "var(--text-2)",
          }}
        >
          <strong style={{ color: "var(--text)" }}>{ID_TEXT.partner.visibleInfoTitle}</strong>
          <span>{ID_TEXT.partner.visibleInfoText}</span>
          <strong style={{ color: "var(--text)", marginTop: "4px" }}>
            {ID_TEXT.partner.hiddenInfoTitle}
          </strong>
          <span>{ID_TEXT.partner.hiddenInfoText}</span>
          <Link to="/dompet" style={{ color: "var(--brand)", fontWeight: 600, marginTop: "4px" }}>
            {ID_TEXT.partner.walletHideHintLink}
          </Link>
        </section>
      </div>
    </AppShell>
  );
}
