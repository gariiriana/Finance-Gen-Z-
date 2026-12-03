import {
  addDaysToLocalDate,
  createUlid,
  formatCompactPeriodSpan,
  formatRupiah,
  getTodayWibDate,
  listMonthsCoveringRange,
  UserSettingsSchema,
  type AiChatResponse,
  type AiConversationSummary,
  type AiDraftResponse,
  type AiMessageRecord,
  type AiProposedItemInput,
  type AiProviderKind,
  type AiSourceMeta,
  type DataCard,
} from "@fgzm/shared";
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { users } from "../db/schema/core.js";
import { aiConversations, aiMessages } from "../db/schema/data.js";
import { coreDb, dataBinding, dataDb } from "../db/shard.js";
import type { ApiEnv } from "../env.js";
import { TANYA_ZM_SYSTEM_PROMPT, VOICE_DRAFT_SYSTEM_PROMPT } from "../ai/prompts/assistant.js";
import {
  classifyTopicSafety,
  validateAssistantNumbers,
  wrapToolResultForPrompt,
} from "./aiGuard.js";
import { incrementGeminiGlobalUsage, isGeminiAvailable, markGeminiFullToday } from "./aiQuota.js";
import {
  createAiToolContext,
  executeAiTool,
  generateDeterministicDraftCard,
  type AiToolContextState,
} from "./aiTools.js";
import { extractJsonFromLlmText } from "./ocr.js";

const CHAT_TIMEOUT_MS = 20_000;
const MAX_CONVERSATIONS_PER_USER = 50;
const HISTORY_TURNS_TO_MODEL = 10;

export type AiFetchFn = typeof fetch;

const GEMINI_TOOL_DECLARATIONS = [
  {
    name: "get_context",
    description:
      "Mendapatkan tanggal hari ini (WIB), periode aktif (kalender atau gajian), daftar dompet beserta saldo, daftar kategori, dan ringkasan konteks keuangan user.",
    parameters: { type: "OBJECT", properties: {} },
  },
  {
    name: "get_summary",
    description:
      "Menghitung total pemasukan, pengeluaran, selisih, dan jumlah transaksi per hari/minggu/bulan dari data ringkasan.",
    parameters: {
      type: "OBJECT",
      properties: {
        from: { type: "STRING", description: "Tanggal awal YYYY-MM-DD" },
        to: { type: "STRING", description: "Tanggal akhir YYYY-MM-DD" },
        groupBy: { type: "STRING", enum: ["day", "week", "month"] },
        walletIds: { type: "ARRAY", items: { type: "STRING" } },
        categoryIds: { type: "ARRAY", items: { type: "STRING" } },
      },
      required: ["from", "to"],
    },
  },
  {
    name: "get_category_breakdown",
    description:
      "Mengambil rincian pengeluaran atau pemasukan per kategori dan persentase porsinya.",
    parameters: {
      type: "OBJECT",
      properties: {
        from: { type: "STRING", description: "Tanggal awal YYYY-MM-DD" },
        to: { type: "STRING", description: "Tanggal akhir YYYY-MM-DD" },
        type: { type: "STRING", enum: ["expense", "income"] },
      },
      required: ["from", "to"],
    },
  },
  {
    name: "compare_periods",
    description: "Membandingkan pengeluaran antara dua rentang tanggal A dan B.",
    parameters: {
      type: "OBJECT",
      properties: {
        a: {
          type: "OBJECT",
          properties: { from: { type: "STRING" }, to: { type: "STRING" } },
          required: ["from", "to"],
        },
        b: {
          type: "OBJECT",
          properties: { from: { type: "STRING" }, to: { type: "STRING" } },
          required: ["from", "to"],
        },
        by: { type: "STRING", enum: ["total", "category"] },
      },
      required: ["a", "b"],
    },
  },
  {
    name: "list_transactions",
    description: "Melihat daftar transaksi pada rentang tanggal tertentu (maks 50).",
    parameters: {
      type: "OBJECT",
      properties: {
        from: { type: "STRING" },
        to: { type: "STRING" },
        type: { type: "STRING", enum: ["expense", "income", "transfer"] },
        categoryIds: { type: "ARRAY", items: { type: "STRING" } },
        walletIds: { type: "ARRAY", items: { type: "STRING" } },
        minAmount: { type: "INTEGER" },
        sort: { type: "STRING", enum: ["date_desc", "amount_desc"] },
        limit: { type: "INTEGER" },
      },
      required: ["from", "to"],
    },
  },
  {
    name: "search_transactions",
    description: "Mencari transaksi berdasarkan kata kunci di catatan, merchant, atau item.",
    parameters: {
      type: "OBJECT",
      properties: {
        query: { type: "STRING" },
        from: { type: "STRING" },
        to: { type: "STRING" },
      },
      required: ["query"],
    },
  },
  {
    name: "get_budget",
    description: "Melihat anggaran Bagi Dana dan realisasi per pos pada periode terkait.",
    parameters: {
      type: "OBJECT",
      properties: {
        period: { type: "STRING", description: "YYYY-MM atau kosong untuk periode aktif" },
      },
    },
  },
  {
    name: "get_goals",
    description: "Melihat daftar target tabungan dan progress terkumpul.",
    parameters: { type: "OBJECT", properties: {} },
  },
  {
    name: "get_recurring",
    description:
      "Melihat daftar transaksi berulang / langganan aktif beserta total komitmen per bulan.",
    parameters: { type: "OBJECT", properties: {} },
  },
  {
    name: "propose_transactions",
    description:
      "Menyusun kartu draf transaksi baru tanpa menyimpannya ke database. User yang menekan tombol Simpan.",
    parameters: {
      type: "OBJECT",
      properties: {
        items: {
          type: "ARRAY",
          items: {
            type: "OBJECT",
            properties: {
              type: { type: "STRING", enum: ["expense", "income", "transfer"] },
              amount: { type: "INTEGER" },
              categoryName: { type: "STRING" },
              walletName: { type: "STRING" },
              toWalletName: { type: "STRING" },
              note: { type: "STRING" },
              merchant: { type: "STRING" },
              occurredAt: { type: "STRING" },
            },
            required: ["type", "amount"],
          },
        },
      },
      required: ["items"],
    },
  },
];

export async function assertUserAiConsent(env: ApiEnv, uid: string): Promise<boolean> {
  const core = coreDb(env);
  const [row] = await core
    .select({ settings: users.settings })
    .from(users)
    .where(eq(users.id, uid))
    .limit(1);

  if (!row) return false;
  try {
    const parsed = UserSettingsSchema.parse(JSON.parse(row.settings));
    return parsed.aiConsent === "granted";
  } catch {
    return false;
  }
}

export async function listAiConversations(
  env: ApiEnv,
  uid: string,
  shard: number,
): Promise<AiConversationSummary[]> {
  const db = dataDb(env, shard);
  return db
    .select()
    .from(aiConversations)
    .where(eq(aiConversations.userId, uid))
    .orderBy(desc(aiConversations.updatedAt))
    .limit(MAX_CONVERSATIONS_PER_USER);
}

export async function getAiConversationMessages(
  env: ApiEnv,
  uid: string,
  shard: number,
  conversationId: string,
): Promise<{ conversation: AiConversationSummary; messages: AiMessageRecord[] } | null> {
  const db = dataDb(env, shard);
  const [conv] = await db
    .select()
    .from(aiConversations)
    .where(and(eq(aiConversations.id, conversationId), eq(aiConversations.userId, uid)))
    .limit(1);

  if (!conv) return null;

  const rows = await db
    .select()
    .from(aiMessages)
    .where(and(eq(aiMessages.conversationId, conversationId), eq(aiMessages.userId, uid)))
    .orderBy(asc(aiMessages.createdAt));

  return {
    conversation: conv,
    messages: rows.map((r) => ({
      id: r.id,
      conversationId: r.conversationId,
      role: r.role as "user" | "assistant",
      text: r.text,
      cards: safeJsonParse<DataCard[]>(r.cards, []),
      sources: safeJsonParse<AiSourceMeta[]>(r.sources, []),
      provider: (r.provider as AiProviderKind | null) ?? null,
      createdAt: r.createdAt,
    })),
  };
}

export async function deleteAiConversation(
  env: ApiEnv,
  uid: string,
  shard: number,
  conversationId: string,
): Promise<boolean> {
  const binding = dataBinding(env, shard);
  const db = dataDb(env, shard);
  const [conv] = await db
    .select({ id: aiConversations.id })
    .from(aiConversations)
    .where(and(eq(aiConversations.id, conversationId), eq(aiConversations.userId, uid)))
    .limit(1);

  if (!conv) return false;

  await binding.batch([
    binding
      .prepare("DELETE FROM ai_messages WHERE conversation_id = ? AND user_id = ?")
      .bind(conversationId, uid),
    binding
      .prepare("DELETE FROM ai_conversations WHERE id = ? AND user_id = ?")
      .bind(conversationId, uid),
  ]);
  return true;
}

export async function clearAllAiConversations(
  env: ApiEnv,
  uid: string,
  shard: number,
): Promise<void> {
  const binding = dataBinding(env, shard);
  await binding.batch([
    binding.prepare("DELETE FROM ai_messages WHERE user_id = ?").bind(uid),
    binding.prepare("DELETE FROM ai_conversations WHERE user_id = ?").bind(uid),
  ]);
}

function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

async function runGeminiChatWithTools(params: {
  env: ApiEnv;
  history: AiMessageRecord[];
  userMessage: string;
  toolCtx: AiToolContextState;
  fetchFn: AiFetchFn;
  nowMs: number;
}): Promise<string | null> {
  const model = params.env.GEMINI_MODEL_CHAT.trim() || "gemini-3.5-flash-lite";
  const apiKey = params.env.GEMINI_API_KEY?.trim() ?? "";
  if (!apiKey) return null;

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

  type GeminiPart =
    | { text: string }
    | { functionCall: { name: string; args?: Record<string, unknown> } }
    | { functionResponse: { name: string; response: Record<string, unknown> } };

  const contents: Array<{ role: "user" | "model"; parts: GeminiPart[] }> = params.history
    .slice(-HISTORY_TURNS_TO_MODEL)
    .map((m) => ({
      role: m.role === "user" ? ("user" as const) : ("model" as const),
      parts: [{ text: m.text }],
    }));

  contents.push({ role: "user", parts: [{ text: params.userMessage }] });

  for (let step = 0; step < 6; step += 1) {
    const body = {
      system_instruction: { parts: [{ text: TANYA_ZM_SYSTEM_PROMPT }] },
      contents,
      tools: [{ function_declarations: GEMINI_TOOL_DECLARATIONS }],
      generationConfig: { temperature: 0.15 },
    };

    try {
      const res = await params.fetchFn(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(CHAT_TIMEOUT_MS),
      });

      if (res.status === 429) {
        await markGeminiFullToday(params.env, params.nowMs);
        return null;
      }
      if (!res.ok) return null;

      const data = await res.json<{
        candidates?: Array<{
          content?: { parts?: GeminiPart[] };
        }>;
      }>();

      const parts = data.candidates?.[0]?.content?.parts ?? [];
      if (parts.length === 0) return null;

      contents.push({ role: "model", parts });

      const fnCalls = parts.filter(
        (p): p is { functionCall: { name: string; args?: Record<string, unknown> } } =>
          "functionCall" in p,
      );

      if (fnCalls.length === 0) {
        const text = parts
          .filter((p): p is { text: string } => "text" in p)
          .map((p) => p.text)
          .join("\n")
          .trim();
        if (!text) return null;
        await incrementGeminiGlobalUsage(params.env, "chat", params.nowMs);
        return text;
      }

      const fnResponseParts: GeminiPart[] = [];
      for (const call of fnCalls) {
        try {
          const result = await executeAiTool(
            params.toolCtx,
            call.functionCall.name,
            call.functionCall.args ?? {},
          );
          fnResponseParts.push({
            functionResponse: {
              name: call.functionCall.name,
              response: { wrapped: wrapToolResultForPrompt(call.functionCall.name, result) },
            },
          });
        } catch (err) {
          fnResponseParts.push({
            functionResponse: {
              name: call.functionCall.name,
              response: { error: err instanceof Error ? err.message : "TOOL_ERROR" },
            },
          });
        }
      }
      contents.push({ role: "user", parts: fnResponseParts });
    } catch {
      return null;
    }
  }

  return null;
}

async function prepareCompactModeContext(
  toolCtx: AiToolContextState,
  nowMs: number,
): Promise<string> {
  const today = getTodayWibDate(nowMs);
  const threeMonthsAgo = `${addDaysToLocalDate(today, -62).slice(0, 7)}-01`;
  const ctxData = await executeAiTool(toolCtx, "get_context", {});
  const summaryData = await executeAiTool(toolCtx, "get_summary", {
    from: threeMonthsAgo,
    to: today,
    groupBy: "month",
  });
  const budgetData = await executeAiTool(toolCtx, "get_budget", {});
  const breakdownData = await executeAiTool(toolCtx, "get_category_breakdown", {
    from: `${today.slice(0, 7)}-01`,
    to: today,
    type: "expense",
  });

  return [
    wrapToolResultForPrompt("get_context", ctxData),
    wrapToolResultForPrompt("get_summary", summaryData),
    wrapToolResultForPrompt("get_budget", budgetData),
    wrapToolResultForPrompt("get_category_breakdown", breakdownData),
  ].join("\n\n");
}

async function runWorkersAiCompactChat(params: {
  env: ApiEnv;
  history: AiMessageRecord[];
  userMessage: string;
  toolCtx: AiToolContextState;
  nowMs: number;
}): Promise<string | null> {
  if (typeof params.env.AI.run !== "function") {
    return null;
  }

  const model =
    params.env.WORKERS_AI_MODEL_CHAT.trim() || "@cf/meta/llama-3.3-70b-instruct-fp8-fast";

  try {
    const compactContext = await prepareCompactModeContext(params.toolCtx, params.nowMs);
    const messages = [
      { role: "system", content: TANYA_ZM_SYSTEM_PROMPT },
      { role: "system", content: `Ringkasan data terbaru user:\n${compactContext}` },
      ...params.history.slice(-HISTORY_TURNS_TO_MODEL).map((m) => ({
        role: m.role,
        content: m.text,
      })),
      { role: "user", content: params.userMessage },
    ];

    const aiPromise = params.env.AI.run(
      model as never,
      {
        messages,
        temperature: 0.15,
        max_tokens: 450,
      } as Record<string, unknown>,
    );

    const timeoutPromise = new Promise<never>((_, reject) => {
      setTimeout(() => {
        reject(new Error("Workers AI Chat timeout"));
      }, CHAT_TIMEOUT_MS);
    });

    const out = await Promise.race([aiPromise, timeoutPromise]);
    let text = "";
    if (typeof out === "string") {
      text = out;
    } else if (typeof out === "object" && "response" in out) {
      const val = (out as { response?: unknown }).response;
      text = typeof val === "string" ? val : "";
    }
    return text.trim() || null;
  } catch {
    return null;
  }
}

function formatMonthRangeLabel(from: string, to: string): string {
  return formatCompactPeriodSpan(from, to);
}

async function persistConversationTurn(params: {
  env: ApiEnv;
  uid: string;
  shard: number;
  conversationId: string;
  title: string;
  userText: string;
  assistantText: string;
  cards: DataCard[];
  sources: AiSourceMeta[];
  provider: AiProviderKind;
  nowMs: number;
  isNewConversation: boolean;
}): Promise<AiMessageRecord> {
  const db = dataDb(params.env, params.shard);
  const binding = dataBinding(params.env, params.shard);

  const userMsgId = createUlid();
  const assistantMsgId = createUlid();

  const stmts: D1PreparedStatement[] = [];
  if (params.isNewConversation) {
    stmts.push(
      binding
        .prepare(
          `INSERT INTO ai_conversations (id, user_id, title, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?)`,
        )
        .bind(
          params.conversationId,
          params.uid,
          params.title.slice(0, 60),
          params.nowMs,
          params.nowMs,
        ),
    );
  } else {
    stmts.push(
      binding
        .prepare("UPDATE ai_conversations SET updated_at = ? WHERE id = ? AND user_id = ?")
        .bind(params.nowMs, params.conversationId, params.uid),
    );
  }

  stmts.push(
    binding
      .prepare(
        `INSERT INTO ai_messages (id, conversation_id, user_id, role, text, cards, sources, provider, created_at)
         VALUES (?, ?, ?, 'user', ?, '[]', '[]', NULL, ?)`,
      )
      .bind(userMsgId, params.conversationId, params.uid, params.userText, params.nowMs),
    binding
      .prepare(
        `INSERT INTO ai_messages (id, conversation_id, user_id, role, text, cards, sources, provider, created_at)
         VALUES (?, ?, ?, 'assistant', ?, ?, ?, ?, ?)`,
      )
      .bind(
        assistantMsgId,
        params.conversationId,
        params.uid,
        params.assistantText,
        JSON.stringify(params.cards),
        JSON.stringify(params.sources),
        params.provider,
        params.nowMs + 1,
      ),
  );

  await binding.batch(stmts);

  // Enforce max 50 conversations retention
  const existing = await db
    .select({ id: aiConversations.id })
    .from(aiConversations)
    .where(eq(aiConversations.userId, params.uid))
    .orderBy(desc(aiConversations.updatedAt));

  if (existing.length > MAX_CONVERSATIONS_PER_USER) {
    const toDelete = existing.slice(MAX_CONVERSATIONS_PER_USER).map((r) => r.id);
    if (toDelete.length > 0) {
      await db
        .delete(aiMessages)
        .where(
          and(eq(aiMessages.userId, params.uid), inArray(aiMessages.conversationId, toDelete)),
        );
      await db
        .delete(aiConversations)
        .where(and(eq(aiConversations.userId, params.uid), inArray(aiConversations.id, toDelete)));
    }
  }

  return {
    id: assistantMsgId,
    conversationId: params.conversationId,
    role: "assistant",
    text: params.assistantText,
    cards: params.cards,
    sources: params.sources,
    provider: params.provider,
    createdAt: params.nowMs + 1,
  };
}

export async function handleAiChatTurn(params: {
  env: ApiEnv;
  uid: string;
  shard: number;
  conversationId?: string;
  message: string;
  fetchFn?: AiFetchFn;
  nowMs?: number;
}): Promise<AiChatResponse> {
  const nowMs = params.nowMs ?? Date.now();
  const fetchFn = params.fetchFn ?? fetch;

  let isNewConv = !params.conversationId;
  let conversationId = params.conversationId ?? createUlid();
  let history: AiMessageRecord[] = [];

  if (params.conversationId) {
    const loaded = await getAiConversationMessages(
      params.env,
      params.uid,
      params.shard,
      params.conversationId,
    );
    if (loaded) {
      history = loaded.messages;
      isNewConv = false;
    } else {
      isNewConv = true;
      conversationId = createUlid();
    }
  }

  const safety = classifyTopicSafety(params.message);
  if (!safety.allowed) {
    const saved = await persistConversationTurn({
      env: params.env,
      uid: params.uid,
      shard: params.shard,
      conversationId,
      title: params.message,
      userText: params.message,
      assistantText: safety.reply,
      cards: [],
      sources: [],
      provider: "guard",
      nowMs,
      isNewConversation: isNewConv,
    });
    return { conversationId, message: saved, fullQuotaFallback: false };
  }

  const toolCtx = createAiToolContext({
    env: params.env,
    uid: params.uid,
    shard: params.shard,
    nowMs,
    userMessage: params.message,
  });

  let rawModelText: string | null = null;
  let provider: AiProviderKind = "none";

  const canGemini = await isGeminiAvailable(
    params.env,
    "chat",
    params.env.GEMINI_DAILY_CAP_CHAT,
    nowMs,
  );

  if (canGemini) {
    rawModelText = await runGeminiChatWithTools({
      env: params.env,
      history,
      userMessage: params.message,
      toolCtx,
      fetchFn,
      nowMs,
    });
    if (rawModelText) {
      provider = "gemini";
    }
  }

  if (!rawModelText) {
    rawModelText = await runWorkersAiCompactChat({
      env: params.env,
      history,
      userMessage: params.message,
      toolCtx,
      nowMs,
    });
    if (rawModelText) {
      provider = "workers-ai";
    }
  }

  if (!rawModelText) {
    const fullReply =
      "Tanya Z&M lagi penuh hari ini. Coba lagi besok, atau lihat rekap di menu Catatan.";
    const saved = await persistConversationTurn({
      env: params.env,
      uid: params.uid,
      shard: params.shard,
      conversationId,
      title: params.message,
      userText: params.message,
      assistantText: fullReply,
      cards: [],
      sources: [],
      provider: "none",
      nowMs,
      isNewConversation: isNewConv,
    });
    return { conversationId, message: saved, fullQuotaFallback: true };
  }

  const validated = validateAssistantNumbers({
    text: rawModelText,
    cards: toolCtx.cards,
    extraToolNumbers: toolCtx.allowedNumbers,
    userMessage: params.message,
  });

  const saved = await persistConversationTurn({
    env: params.env,
    uid: params.uid,
    shard: params.shard,
    conversationId,
    title: params.message,
    userText: params.message,
    assistantText: validated.finalText,
    cards: toolCtx.cards,
    sources: toolCtx.sources,
    provider,
    nowMs,
    isNewConversation: isNewConv,
  });

  return { conversationId, message: saved, fullQuotaFallback: false };
}

export async function buildVoiceDraftFromText(params: {
  env: ApiEnv;
  uid: string;
  shard: number;
  text: string;
  fetchFn?: AiFetchFn;
  nowMs?: number;
}): Promise<AiDraftResponse> {
  const nowMs = params.nowMs ?? Date.now();
  const fetchFn = params.fetchFn ?? fetch;
  const toolCtx = createAiToolContext({
    env: params.env,
    uid: params.uid,
    shard: params.shard,
    nowMs,
    userMessage: params.text,
  });

  const canGemini = await isGeminiAvailable(
    params.env,
    "chat",
    params.env.GEMINI_DAILY_CAP_CHAT,
    nowMs,
  );

  if (canGemini) {
    const model = params.env.GEMINI_MODEL_CHAT.trim() || "gemini-3.5-flash-lite";
    const apiKey = params.env.GEMINI_API_KEY?.trim() ?? "";
    if (apiKey) {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
      const ctxData = await executeAiTool(toolCtx, "get_context", {});
      try {
        const res = await fetchFn(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            system_instruction: { parts: [{ text: VOICE_DRAFT_SYSTEM_PROMPT }] },
            contents: [
              {
                role: "user",
                parts: [
                  {
                    text: `${wrapToolResultForPrompt("get_context", ctxData)}\n\nTeks user: "${params.text}"\n\nKeluarkan JSON: {"items":[{"type":"expense"|"income"|"transfer","amount":number,"categoryName":string|null,"walletName":string|null,"toWalletName":string|null,"note":string,"merchant":string|null,"occurredAt":string|null}]}`,
                  },
                ],
              },
            ],
            generationConfig: { temperature: 0.1, responseMimeType: "application/json" },
          }),
          signal: AbortSignal.timeout(CHAT_TIMEOUT_MS),
        });
        if (res.status === 429) {
          await markGeminiFullToday(params.env, nowMs);
        } else if (res.ok) {
          const data = await res.json<{
            candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
          }>();
          const rawText = data.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
          const parsed = extractJsonFromLlmText(rawText) as {
            items?: AiProposedItemInput[];
          } | null;
          if (parsed && Array.isArray(parsed.items) && parsed.items.length > 0) {
            await executeAiTool(toolCtx, "propose_transactions", { items: parsed.items });
            const draftCard = toolCtx.cards.find(
              (c): c is Extract<DataCard, { kind: "draft" }> => c.kind === "draft",
            );
            if (draftCard && draftCard.items.length > 0) {
              await incrementGeminiGlobalUsage(params.env, "chat", nowMs);
              return { card: draftCard, provider: "gemini" };
            }
          }
        }
      } catch {
        // Fall through cleanly to deterministic draft builder
      }
    }
  }

  const card = await generateDeterministicDraftCard({
    env: params.env,
    uid: params.uid,
    shard: params.shard,
    text: params.text,
    nowMs,
  });
  return { card, provider: "deterministic" };
}

export async function transcribeAudioBinary(params: {
  env: ApiEnv;
  audioBytes: Uint8Array;
}): Promise<string> {
  if (typeof params.env.AI.run !== "function") {
    throw new Error("STT_UNAVAILABLE");
  }

  const model = params.env.WORKERS_AI_MODEL_STT.trim() || "@cf/openai/whisper-large-v3-turbo";

  const out: unknown = await params.env.AI.run(
    model as never,
    {
      audio: [...params.audioBytes],
      language: "id",
    } as Record<string, unknown>,
  );

  if (typeof out === "string") {
    return out.trim();
  }
  if (out && typeof out === "object" && "text" in out) {
    const val = (out as { text?: unknown }).text;
    if (typeof val === "string") return val.trim();
  }
  return "";
}

export { formatMonthRangeLabel, formatRupiah, listMonthsCoveringRange };
