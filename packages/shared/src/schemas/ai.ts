import { z } from "zod";
import { MAX_TRANSACTION_AMOUNT } from "../constants.js";

export type DataCardDraftNeedsReview = "amount" | "category" | "wallet" | "date";

export interface DataCardDraftItem {
  tempId: string;
  type: "expense" | "income" | "transfer";
  amount: number;
  categoryId: string | null;
  walletId: string | null;
  toWalletId: string | null;
  note: string;
  merchant: string | null;
  occurredAt: number;
  needsReview: DataCardDraftNeedsReview[];
}

export type DataCard =
  | {
      kind: "summary";
      from: string;
      to: string;
      income: number;
      expense: number;
      net: number;
      txCount: number;
    }
  | {
      kind: "series";
      groupBy: "day" | "week" | "month";
      points: Array<{ label: string; income: number; expense: number }>;
    }
  | {
      kind: "breakdown";
      from: string;
      to: string;
      rows: Array<{
        categoryId: string;
        name: string;
        total: number;
        shareBp: number;
        count: number;
      }>;
    }
  | {
      kind: "transactions";
      rows: Array<{
        id: string;
        date: string;
        name: string;
        categoryName: string;
        amount: number;
        type: string;
      }>;
      truncated: boolean;
    }
  | {
      kind: "budget";
      period: string;
      pos: Array<{ name: string; amount: number; spent: number; status: "ok" | "warn" | "over" }>;
    }
  | {
      kind: "comparison";
      a: { label: string; value: number };
      b: { label: string; value: number };
      diff: number;
      diffBp: number;
    }
  | {
      kind: "draft";
      items: DataCardDraftItem[];
    };

export interface AiSourceMeta {
  txCount: number;
  from: string;
  to: string;
  label?: string;
}

export type AiProviderKind = "gemini" | "workers-ai" | "guard" | "deterministic" | "none";

export const AiChatRequestSchema = z.object({
  conversationId: z.string().trim().min(1).max(64).optional(),
  message: z
    .string()
    .trim()
    .min(1, "Tulis pertanyaan dulu.")
    .max(2000, "Pesan maksimal 2.000 karakter."),
});

export type AiChatRequest = z.infer<typeof AiChatRequestSchema>;

export const AiDraftRequestSchema = z.object({
  text: z.string().trim().min(1, "Teks catatan tidak boleh kosong.").max(1000),
});

export type AiDraftRequest = z.infer<typeof AiDraftRequestSchema>;

export const AiProposedItemInputSchema = z.object({
  type: z.enum(["expense", "income", "transfer"]).default("expense"),
  amount: z.number().int().min(0).max(MAX_TRANSACTION_AMOUNT).default(0),
  categoryName: z.string().trim().max(60).nullable().optional(),
  walletName: z.string().trim().max(60).nullable().optional(),
  toWalletName: z.string().trim().max(60).nullable().optional(),
  note: z.string().trim().max(240).default(""),
  merchant: z.string().trim().max(80).nullable().optional(),
  occurredAt: z.string().trim().max(40).nullable().optional(),
});

export type AiProposedItemInput = z.infer<typeof AiProposedItemInputSchema>;

export interface AiConversationSummary {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
}

export interface AiMessageRecord {
  id: string;
  conversationId: string;
  role: "user" | "assistant";
  text: string;
  cards: DataCard[];
  sources: AiSourceMeta[];
  provider: AiProviderKind | null;
  createdAt: number;
}

export interface AiChatResponse {
  conversationId: string;
  message: AiMessageRecord;
  fullQuotaFallback: boolean;
}

export interface AiDraftResponse {
  card: Extract<DataCard, { kind: "draft" }>;
  provider: AiProviderKind;
}

export interface AiTranscribeResponse {
  text: string;
}
