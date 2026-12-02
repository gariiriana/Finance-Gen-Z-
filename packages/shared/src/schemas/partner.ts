import { z } from "zod";

export const MAX_PARTNER_PENDING_INVITES = 3;
export const PARTNER_INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const PARTNER_LAST_VIEWED_INTERVAL_MS = 15 * 60 * 1000;

export const SendPartnerInviteSchema = z.object({
  handle: z.string().trim().min(1).max(32),
});

export type SendPartnerInviteInput = z.infer<typeof SendPartnerInviteSchema>;

export interface PartnerBrief {
  id: string;
  displayName: string;
  handle: string;
  photoSource: "google" | "upload" | "none";
  googlePhotoUrl: string | null;
  profession: string | null;
}

export interface PartnerInviteDto {
  id: string;
  direction: "incoming" | "outgoing";
  status: string;
  createdAt: number;
  expiresAt: number;
  otherUser: PartnerBrief;
}

export interface PartnerUnlinkNotice {
  id: string;
  otherHandle: string | null;
  at: number;
}

export interface PartnerStateResponse {
  partner: PartnerBrief | null;
  linkedAt: number | null;
  lastViewedAt: number | null;
  unlinkNotice: PartnerUnlinkNotice | null;
}

export interface PartnerInvitesResponse {
  incoming: PartnerInviteDto[];
  outgoing: PartnerInviteDto[];
}

export interface PartnerWalletDto {
  id: string;
  name: string;
  type: string;
  balance: number;
  color: string;
  archived: number;
  sort: number;
}

export interface PartnerCategoryDto {
  id: string;
  name: string;
  kind: "expense" | "income";
  icon: string;
  color: string;
}

export interface PartnerTransactionDto {
  id: string;
  type: "expense" | "income" | "transfer";
  amount: number;
  walletId: string;
  toWalletId: string | null;
  categoryId: string | null;
  goalId: string | null;
  note: string;
  merchant: string | null;
  occurredAt: number;
  localDate: string;
  receiptIds: string[];
  source: string;
}

export interface PartnerBudgetPositionDto {
  id: string;
  name: string;
  bp: number;
  amount: number;
  spent: number;
  remaining: number;
  status: "normal" | "warn" | "danger";
  color: string;
  categoryIds: string[];
}

export interface PartnerOverviewResponse {
  partner: PartnerBrief;
  period: string;
  periodRange: {
    startDate: string;
    endDate: string;
    label: string;
  };
  wallets: PartnerWalletDto[];
  hiddenWalletsCount: number;
  totalBalance: number;
  categories: PartnerCategoryDto[];
  summary: {
    income: number;
    expense: number;
    net: number;
    txCount: number;
  };
  budgetRealization: PartnerBudgetPositionDto[] | null;
  recentTransactions: PartnerTransactionDto[];
}

export interface PartnerTransactionsResponse {
  partner: PartnerBrief;
  wallets: PartnerWalletDto[];
  categories: PartnerCategoryDto[];
  hiddenWalletsCount: number;
  transactions: PartnerTransactionDto[];
  nextCursor: string | null;
}

export interface PartnerBudgetResponse {
  partner: PartnerBrief;
  period: string;
  periodRange: {
    startDate: string;
    endDate: string;
    label: string;
  };
  totalAmount: number;
  basis: "manual" | "income" | null;
  hiddenWalletsCount: number;
  positions: PartnerBudgetPositionDto[];
}

export interface PartnerGoalDto {
  id: string;
  name: string;
  targetAmount: number;
  savedAmount: number;
  deadline: string | null;
  walletId: string | null;
  color: string;
  archived: number;
}

export interface PartnerGoalsResponse {
  partner: PartnerBrief;
  goals: PartnerGoalDto[];
}
