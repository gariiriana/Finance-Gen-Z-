import { z } from "zod";
import { MAX_TRANSACTION_AMOUNT } from "../constants.js";

export const WalletTypeEnum = z.enum(["cash", "bank", "ewallet", "other"]);

export const WalletPayloadSchema = z.object({
  id: z.string().min(1).max(64),
  name: z.string().trim().min(1).max(40),
  type: WalletTypeEnum,
  openingBalance: z.number().int().min(0).max(MAX_TRANSACTION_AMOUNT),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  hiddenFromPartner: z.boolean().default(false),
  archived: z.boolean().default(false),
  sort: z.number().int().min(0).max(10_000).default(0),
});

export type WalletPayload = z.infer<typeof WalletPayloadSchema>;

export const CategoryPayloadSchema = z.object({
  id: z.string().min(1).max(64),
  name: z.string().trim().min(1).max(40),
  kind: z.enum(["expense", "income"]),
  icon: z.string().min(1).max(40),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  archived: z.boolean().default(false),
  sort: z.number().int().min(0).max(10_000).default(0),
});

export type CategoryPayload = z.infer<typeof CategoryPayloadSchema>;

export const TransactionItemSchema = z.object({
  name: z.string().trim().min(1).max(80),
  qty: z.number().positive().max(10_000),
  price: z.number().int().min(0).max(MAX_TRANSACTION_AMOUNT),
});

export const TransactionPayloadSchema = z
  .object({
    id: z.string().min(1).max(64),
    type: z.enum(["expense", "income", "transfer"]),
    amount: z.number().int().min(1).max(MAX_TRANSACTION_AMOUNT),
    walletId: z.string().min(1).max(64),
    toWalletId: z.string().min(1).max(64).nullable().optional(),
    categoryId: z.string().min(1).max(64).nullable().optional(),
    goalId: z.string().min(1).max(64).nullable().optional(),
    note: z.string().max(240).default(""),
    merchant: z.string().max(80).nullable().optional(),
    items: z.array(TransactionItemSchema).max(50).default([]),
    occurredAt: z.number().int().min(0),
    receiptIds: z.array(z.string().min(1).max(64)).max(3).default([]),
    source: z.enum(["manual", "ocr", "recurring", "voice"]).default("manual"),
    recurringId: z.string().min(1).max(64).nullable().optional(),
  })
  .superRefine((val, ctx) => {
    if (val.type === "transfer") {
      if (!val.toWalletId) {
        ctx.addIssue({
          code: "custom",
          message: "Dompet tujuan wajib diisi untuk transfer.",
          path: ["toWalletId"],
        });
      } else if (val.toWalletId === val.walletId) {
        ctx.addIssue({
          code: "custom",
          message: "Dompet asal dan tujuan tidak boleh sama.",
          path: ["toWalletId"],
        });
      }
    } else if (!val.categoryId) {
      ctx.addIssue({
        code: "custom",
        message: "Kategori wajib dipilih.",
        path: ["categoryId"],
      });
    }
  });

export type TransactionPayload = z.infer<typeof TransactionPayloadSchema>;

export const BudgetPosPayloadSchema = z.object({
  id: z.string().min(1).max(64),
  name: z.string().trim().min(1).max(40),
  bp: z.number().int().min(0).max(10_000),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  categoryIds: z.array(z.string().min(1).max(64)).max(50).default([]),
  goalId: z.string().min(1).max(64).nullable().optional(),
});

export const BudgetPayloadSchema = z
  .object({
    period: z.string().min(4).max(32),
    totalAmount: z.number().int().min(0).max(MAX_TRANSACTION_AMOUNT),
    basis: z.enum(["manual", "income"]),
    pos: z.array(BudgetPosPayloadSchema).min(1).max(12),
    copiedFrom: z.string().min(4).max(32).nullable().optional(),
  })
  .superRefine((val, ctx) => {
    const totalBp = val.pos.reduce((acc, item) => acc + item.bp, 0);
    if (totalBp !== 10_000) {
      ctx.addIssue({
        code: "custom",
        message: "Total persentase pos harus tepat 100%.",
        path: ["pos"],
      });
    }
    const seen = new Set<string>();
    for (const item of val.pos) {
      for (const catId of item.categoryIds) {
        if (seen.has(catId)) {
          ctx.addIssue({
            code: "custom",
            message: "Satu kategori hanya boleh masuk ke satu pos.",
            path: ["pos"],
          });
          return;
        }
        seen.add(catId);
      }
    }
  });

export type BudgetPayload = z.infer<typeof BudgetPayloadSchema>;

export const SyncEntityEnum = z.enum([
  "wallet",
  "category",
  "transaction",
  "budget",
  "goal",
  "recurring",
]);
export type SyncEntity = z.infer<typeof SyncEntityEnum>;
export const SyncOpEnum = z.enum(["upsert", "delete"]);

export const SyncMutationSchema = z.object({
  mutationId: z.string().min(1).max(64),
  entity: SyncEntityEnum,
  op: SyncOpEnum,
  id: z.string().min(1).max(64),
  payload: z.unknown().optional(),
  clientTs: z.number().int().min(0),
});

export type SyncMutation = z.infer<typeof SyncMutationSchema>;

export const SyncPushRequestSchema = z.object({
  mutations: z.array(SyncMutationSchema).min(1).max(50),
});

export type SyncPushRequest = z.infer<typeof SyncPushRequestSchema>;

export interface SyncPushRejected {
  mutationId: string;
  code: string;
  message: string;
}

export interface SyncPushResponse {
  applied: string[];
  rejected: SyncPushRejected[];
  seq: number;
}
