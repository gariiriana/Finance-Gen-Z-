import { z } from "zod";
import { MAX_TRANSACTION_AMOUNT } from "../constants.js";

export const UserSettingsSchema = z.object({
  theme: z.enum(["system", "light", "dark"]).default("system"),
  periodMode: z.enum(["calendar", "payday"]).default("calendar"),
  ocrConsent: z.enum(["unset", "granted", "local-only"]).default("unset"),
  aiConsent: z.enum(["unset", "granted", "declined"]).default("unset"),
  monthlyIncomeEstimate: z.number().int().min(0).max(MAX_TRANSACTION_AMOUNT).nullable().optional(),
});

export type UserSettings = z.infer<typeof UserSettingsSchema>;

export const DEFAULT_USER_SETTINGS: UserSettings = {
  theme: "system",
  periodMode: "calendar",
  ocrConsent: "unset",
  aiConsent: "unset",
  monthlyIncomeEstimate: null,
};

export const ProfessionEnum = z.enum([
  "Pelajar",
  "Mahasiswa",
  "Karyawan",
  "ASN/TNI/Polri",
  "Freelancer",
  "Wirausaha/UMKM",
  "Ibu/Bapak Rumah Tangga",
  "Belum bekerja",
  "Lainnya",
]);

export const AgeRangeEnum = z.enum(["< 18", "18-24", "25-30", "31-35", "36-44", "45+"]);

export const PatchMeSchema = z.object({
  displayName: z.string().trim().min(2).max(40).optional(),
  profession: ProfessionEnum.nullable().optional(),
  city: z.string().trim().max(40).nullable().optional(),
  ageRange: AgeRangeEnum.nullable().optional(),
  goals: z.array(z.string().trim().min(1).max(32)).max(9).optional(),
  payday: z.number().int().min(1).max(31).nullable().optional(),
  settings: UserSettingsSchema.partial().optional(),
  completeOnboarding: z.boolean().optional(),
  initialWallet: z
    .object({
      name: z.string().trim().min(1).max(40),
      openingBalance: z.number().int().min(0).max(MAX_TRANSACTION_AMOUNT),
    })
    .optional(),
});

export type PatchMeInput = z.infer<typeof PatchMeSchema>;

export const SetHandleSchema = z.object({
  handle: z.string().min(1).max(30),
});

export interface MeResponse {
  id: string;
  email: string;
  emailVerified: boolean;
  displayName: string;
  handle: string | null;
  photoSource: "google" | "upload" | "none";
  googlePhotoUrl: string | null;
  profession: string | null;
  city: string | null;
  ageRange: string | null;
  goals: string[];
  payday: number | null;
  settings: UserSettings;
  shard: number;
  onboardedAt: number | null;
  tutorialCompletedAt: number | null;
  pendingInvitesCount: number;
  expiringReceiptsCount: number;
}
