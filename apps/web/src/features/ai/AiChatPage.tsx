import type { AiChatResponse, AiConversationSummary, AiMessageRecord } from "@fgzm/shared";
import { ArrowLeft, History, MessageSquarePlus, Send, Trash2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { AppShell, Button, StatusNotice } from "../../components/ui/index.js";
import { ID_TEXT } from "../../i18n/id.js";
import { apiFetch } from "../../lib/api.js";
import { useLocalCategories, useLocalWallets } from "../../sync/useSyncData.js";
import { useSyncStore } from "../../sync/engine.js";
import { useAuth } from "../auth/AuthProvider.js";
import { AiDataCard } from "./AiDataCard.js";
import { VoiceInputControl } from "./VoiceInputControl.js";
import { ContextualTipBanner } from "../tutorial/ContextualTipBanner.js";

function createLocalUserMessage(conversationId: string | null, text: string): AiMessageRecord {
  const now = Date.now();
  return {
    id: `local-${String(now)}`,
    conversationId: conversationId ?? "pending",
    role: "user",
    text,
    cards: [],
    sources: [],
    provider: null,
    createdAt: now,
  };
}

export interface AiChatPageProps {
  theme: "light" | "dark";
  onOpenAdd: () => void;
  onLongPressAdd?: () => void;
}

export function AiChatPage({ theme, onOpenAdd, onLongPressAdd }: AiChatPageProps) {
  const { me, getIdToken, refreshMe } = useAuth();
  const userId = me?.id ?? "";
  const status = useSyncStore((s) => s.status);
  const pendingCount = useSyncStore((s) => s.pendingCount);
  const { wallets } = useLocalWallets(userId, false);
  const { categories } = useLocalCategories(userId);

  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator === "undefined" ? true : navigator.onLine,
  );
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [messages, setMessages] = useState<AiMessageRecord[]>([]);
  const [conversations, setConversations] = useState<AiConversationSummary[]>([]);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [draftText, setDraftText] = useState("");
  const [sending, setSending] = useState(false);
  const [consentSaving, setConsentSaving] = useState(false);
  const [fullQuotaFallback, setFullQuotaFallback] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const bottomRef = useRef<HTMLDivElement | null>(null);
  const consentGranted = me?.settings.aiConsent === "granted";
  const consentDeclined = me?.settings.aiConsent === "declined";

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

  const loadConversations = useCallback(async () => {
    if (!consentGranted || !isOnline) return;
    try {
      const data = await apiFetch<{ items: AiConversationSummary[] }>(
        "/api/ai/conversations",
        getIdToken,
      );
      setConversations(data.items);
    } catch {
      // ignore transient history errors
    }
  }, [consentGranted, getIdToken, isOnline]);

  useEffect(() => {
    if (!consentGranted || !isOnline) return;
    let cancelled = false;
    void apiFetch<{ items: AiConversationSummary[] }>("/api/ai/conversations", getIdToken)
      .then((data) => {
        if (!cancelled) setConversations(data.items);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [consentGranted, getIdToken, isOnline]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length, sending]);

  async function handleConsentDecision(choice: "granted" | "declined") {
    setConsentSaving(true);
    setErrorMsg(null);
    try {
      await apiFetch("/api/me", getIdToken, {
        method: "PATCH",
        body: JSON.stringify({ settings: { aiConsent: choice } }),
      });
      await refreshMe();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : ID_TEXT.apiError);
    } finally {
      setConsentSaving(false);
    }
  }

  async function handleOpenConversation(id: string) {
    setErrorMsg(null);
    try {
      const data = await apiFetch<{
        conversation: AiConversationSummary;
        messages: AiMessageRecord[];
      }>(`/api/ai/conversations/${encodeURIComponent(id)}`, getIdToken);
      setConversationId(data.conversation.id);
      setMessages(data.messages);
      setHistoryOpen(false);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : ID_TEXT.apiError);
    }
  }

  async function handleDeleteConversation(id: string) {
    try {
      await apiFetch(`/api/ai/conversations/${encodeURIComponent(id)}`, getIdToken, {
        method: "DELETE",
      });
      setConversations((prev) => prev.filter((c) => c.id !== id));
      if (conversationId === id) {
        setConversationId(null);
        setMessages([]);
      }
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : ID_TEXT.apiError);
    }
  }

  async function handleSend(rawText?: string) {
    const text = (rawText ?? draftText).trim();
    if (!text || sending || !consentGranted || !isOnline) return;

    setErrorMsg(null);
    setToastMsg(null);
    setFullQuotaFallback(false);

    const optimisticUser = createLocalUserMessage(conversationId, text);
    setMessages((prev) => [...prev, optimisticUser]);
    if (!rawText) {
      setDraftText("");
    }
    setSending(true);

    try {
      const res = await apiFetch<AiChatResponse>("/api/ai/chat", getIdToken, {
        method: "POST",
        body: JSON.stringify({
          ...(conversationId ? { conversationId } : {}),
          message: text,
        }),
      });
      setConversationId(res.conversationId);
      setMessages((prev) => [...prev, res.message]);
      setFullQuotaFallback(res.fullQuotaFallback);
      void loadConversations();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : ID_TEXT.apiError);
    } finally {
      setSending(false);
    }
  }

  return (
    <AppShell
      title={ID_TEXT.ai.pageTitle}
      theme={theme}
      syncStatus={status}
      pendingCount={pendingCount}
      onAddClick={onOpenAdd}
      {...(onLongPressAdd ? { onAddLongPress: onLongPressAdd } : {})}
    >
      <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "8px",
          }}
        >
          <Link
            to="/lainnya"
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "6px",
              minHeight: "var(--touch-min)",
              color: "var(--text-2)",
              fontSize: "var(--text-sm)",
              textDecoration: "none",
            }}
          >
            <ArrowLeft size={16} strokeWidth={1.75} aria-hidden="true" />
            <span>{ID_TEXT.nav.more}</span>
          </Link>

          <div style={{ display: "flex", gap: "8px" }}>
            <Button
              variant="secondary"
              disabled={!consentGranted}
              icon={<MessageSquarePlus size={15} strokeWidth={1.75} aria-hidden="true" />}
              onClick={() => {
                setConversationId(null);
                setMessages([]);
                setHistoryOpen(false);
                setErrorMsg(null);
              }}
            >
              {ID_TEXT.ai.newChatButton}
            </Button>
            <Button
              variant="secondary"
              disabled={!consentGranted}
              aria-expanded={historyOpen}
              icon={<History size={15} strokeWidth={1.75} aria-hidden="true" />}
              onClick={() => {
                setHistoryOpen((prev) => !prev);
              }}
            >
              {ID_TEXT.ai.historyButton}
            </Button>
          </div>
        </div>

        {!isOnline ? <StatusNotice tone="warn" message={ID_TEXT.ai.offlineNotice} /> : null}
        {userId ? <ContextualTipBanner userId={userId} section="ai" /> : null}
        {errorMsg ? <StatusNotice tone="danger" message={errorMsg} /> : null}
        {toastMsg ? <StatusNotice tone="neutral" message={toastMsg} /> : null}

        {!consentGranted ? (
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
            <h2 style={{ margin: 0, fontSize: "var(--text-md)", fontWeight: 600 }}>
              {ID_TEXT.ai.consentTitle}
            </h2>
            <p
              style={{
                margin: 0,
                fontSize: "var(--text-sm)",
                color: "var(--text-2)",
                lineHeight: 1.5,
              }}
            >
              {ID_TEXT.ai.consentBody}
            </p>
            {consentDeclined ? (
              <StatusNotice tone="neutral" message={ID_TEXT.ai.consentDeclinedNote} />
            ) : null}
            <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
              <Button
                variant="primary"
                disabled={consentSaving || !isOnline}
                onClick={() => {
                  void handleConsentDecision("granted");
                }}
              >
                {ID_TEXT.ai.consentAccept}
              </Button>
              <Button
                variant="secondary"
                disabled={consentSaving || !isOnline}
                onClick={() => {
                  void handleConsentDecision("declined");
                }}
              >
                {ID_TEXT.ai.consentLater}
              </Button>
            </div>
          </section>
        ) : null}

        {consentGranted && historyOpen ? (
          <section
            aria-label={ID_TEXT.ai.historyButton}
            style={{
              padding: "12px",
              borderRadius: "var(--radius)",
              border: "1px solid var(--border)",
              backgroundColor: "var(--surface)",
              display: "flex",
              flexDirection: "column",
              gap: "8px",
            }}
          >
            {conversations.length === 0 ? (
              <span style={{ fontSize: "var(--text-sm)", color: "var(--text-2)" }}>
                {ID_TEXT.ai.emptyHistory}
              </span>
            ) : (
              conversations.map((conv) => (
                <div
                  key={conv.id}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: "8px",
                    borderBottom: "1px solid var(--border)",
                    paddingBottom: "6px",
                  }}
                >
                  <button
                    type="button"
                    onClick={() => {
                      void handleOpenConversation(conv.id);
                    }}
                    style={{
                      flex: 1,
                      minHeight: "var(--touch-min)",
                      border: "none",
                      background: "transparent",
                      color: "var(--text)",
                      textAlign: "left",
                      fontSize: "var(--text-sm)",
                      cursor: "pointer",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                    }}
                  >
                    {conv.title}
                  </button>
                  <button
                    type="button"
                    aria-label={`${ID_TEXT.ai.deleteChatButton} ${conv.title}`}
                    onClick={() => {
                      void handleDeleteConversation(conv.id);
                    }}
                    style={{
                      minWidth: "var(--touch-min)",
                      minHeight: "var(--touch-min)",
                      border: "none",
                      background: "transparent",
                      color: "var(--text-2)",
                      cursor: "pointer",
                      display: "inline-flex",
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    <Trash2 size={16} strokeWidth={1.75} aria-hidden="true" />
                  </button>
                </div>
              ))
            )}
          </section>
        ) : null}

        {consentGranted ? (
          <>
            <div
              style={{ display: "flex", flexDirection: "column", gap: "12px", minHeight: "220px" }}
            >
              {messages.length === 0 ? (
                <p style={{ margin: 0, fontSize: "var(--text-sm)", color: "var(--text-2)" }}>
                  {ID_TEXT.ai.pageSubtitle}
                </p>
              ) : null}

              {messages.map((msg) => (
                <div
                  key={msg.id}
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    alignItems: msg.role === "user" ? "flex-end" : "flex-start",
                    gap: "8px",
                  }}
                >
                  <div
                    style={{
                      maxWidth: "90%",
                      padding: "10px 14px",
                      borderRadius: "var(--radius)",
                      backgroundColor: msg.role === "user" ? "var(--brand-soft)" : "var(--surface)",
                      border:
                        msg.role === "user" ? "1px solid var(--brand)" : "1px solid var(--border)",
                      color: "var(--text)",
                      fontSize: "var(--text-sm)",
                      lineHeight: 1.5,
                      whiteSpace: "pre-wrap",
                    }}
                  >
                    {msg.text}
                  </div>

                  {msg.cards.map((card, cIdx) => (
                    <div key={`${msg.id}-c-${String(cIdx)}`} style={{ width: "100%" }}>
                      <AiDataCard
                        card={card}
                        {...((msg.sources[cIdx] ?? msg.sources[0])
                          ? { sourceMeta: msg.sources[cIdx] ?? msg.sources[0] }
                          : {})}
                        userId={userId}
                        wallets={wallets}
                        categories={categories}
                        onDraftSaved={(count) => {
                          setToastMsg(ID_TEXT.ai.draftSavedToast(count));
                        }}
                      />
                    </div>
                  ))}
                </div>
              ))}

              {fullQuotaFallback ? (
                <div>
                  <Link
                    to="/catatan"
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      minHeight: "var(--touch-min)",
                      padding: "0 14px",
                      borderRadius: "var(--radius)",
                      border: "1px solid var(--border)",
                      backgroundColor: "var(--surface)",
                      color: "var(--text)",
                      fontSize: "var(--text-sm)",
                      fontWeight: 600,
                      textDecoration: "none",
                    }}
                  >
                    {ID_TEXT.ai.openRecordsButton}
                  </Link>
                </div>
              ) : null}

              {sending ? <StatusNotice tone="neutral" message={ID_TEXT.ai.sendingStatus} /> : null}
              <div ref={bottomRef} />
            </div>

            <div style={{ display: "flex", gap: "8px", overflowX: "auto", paddingBottom: "4px" }}>
              {ID_TEXT.ai.suggestionChips.map((chip) => (
                <button
                  key={chip}
                  type="button"
                  disabled={sending || !isOnline}
                  onClick={() => {
                    void handleSend(chip);
                  }}
                  style={{
                    flexShrink: 0,
                    minHeight: "var(--touch-min)",
                    padding: "0 12px",
                    borderRadius: "var(--radius)",
                    border: "1px solid var(--border)",
                    backgroundColor: "var(--surface)",
                    color: "var(--text)",
                    fontSize: "var(--text-xs)",
                    fontWeight: 500,
                    cursor: sending || !isOnline ? "not-allowed" : "pointer",
                  }}
                >
                  {chip}
                </button>
              ))}
            </div>

            <section
              style={{
                padding: "12px",
                borderRadius: "var(--radius)",
                border: "1px solid var(--border)",
                backgroundColor: "var(--surface)",
                display: "flex",
                flexDirection: "column",
                gap: "8px",
              }}
            >
              <VoiceInputControl
                getToken={getIdToken}
                disabled={!isOnline || sending}
                onTranscript={(text) => {
                  setDraftText(text);
                }}
              />

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleSend();
                }}
                style={{ display: "flex", alignItems: "flex-end", gap: "8px" }}
              >
                <textarea
                  aria-label={ID_TEXT.ai.inputPlaceholder}
                  placeholder={ID_TEXT.ai.inputPlaceholder}
                  value={draftText}
                  maxLength={2000}
                  rows={2}
                  disabled={!isOnline || sending}
                  onChange={(e) => {
                    setDraftText(e.target.value);
                  }}
                  style={{
                    flex: 1,
                    minHeight: "var(--touch-min)",
                    padding: "10px 12px",
                    borderRadius: "var(--radius)",
                    border: "1px solid var(--border)",
                    backgroundColor: "var(--bg)",
                    color: "var(--text)",
                    fontFamily: "inherit",
                    fontSize: "var(--text-sm)",
                    resize: "vertical",
                  }}
                />
                <Button
                  type="submit"
                  variant="primary"
                  disabled={!isOnline || sending || draftText.trim().length === 0}
                  aria-label={ID_TEXT.ai.sendButton}
                  icon={<Send size={16} strokeWidth={1.75} aria-hidden="true" />}
                >
                  {ID_TEXT.ai.sendButton}
                </Button>
              </form>
            </section>
          </>
        ) : null}
      </div>
    </AppShell>
  );
}
