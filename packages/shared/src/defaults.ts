export interface DefaultCategorySeed {
  readonly slug: string;
  readonly name: string;
  readonly kind: "expense" | "income";
  readonly icon: string;
  readonly color: string;
  readonly sort: number;
}

export const DEFAULT_WALLET_NAME = "Tunai";
export const DEFAULT_WALLET_COLOR = "#7B1F24";

export const DEFAULT_CATEGORIES: readonly DefaultCategorySeed[] = [
  {
    slug: "makan",
    name: "Makan & Minum",
    kind: "expense",
    icon: "utensils",
    color: "#B4533F",
    sort: 1,
  },
  {
    slug: "transport",
    name: "Transportasi",
    kind: "expense",
    icon: "car",
    color: "#4A5F8C",
    sort: 2,
  },
  {
    slug: "belanja",
    name: "Belanja",
    kind: "expense",
    icon: "shopping-bag",
    color: "#7A4A7E",
    sort: 3,
  },
  {
    slug: "tagihan",
    name: "Tagihan & Pulsa",
    kind: "expense",
    icon: "receipt",
    color: "#B7791F",
    sort: 4,
  },
  { slug: "hiburan", name: "Hiburan", kind: "expense", icon: "film", color: "#2F7A72", sort: 5 },
  {
    slug: "kesehatan",
    name: "Kesehatan",
    kind: "expense",
    icon: "heart-pulse",
    color: "#7B1F24",
    sort: 6,
  },
  {
    slug: "lainnya-keluar",
    name: "Lainnya",
    kind: "expense",
    icon: "circle-dot",
    color: "#7A5A48",
    sort: 7,
  },
  { slug: "gaji", name: "Gaji", kind: "income", icon: "banknote", color: "#2F7A72", sort: 8 },
  {
    slug: "bonus",
    name: "Bonus & Hadiah",
    kind: "income",
    icon: "gift",
    color: "#6F7A3A",
    sort: 9,
  },
  {
    slug: "lainnya-masuk",
    name: "Pemasukan Lain",
    kind: "income",
    icon: "plus-circle",
    color: "#4A5F8C",
    sort: 10,
  },
] as const;

export function defaultWalletId(uid: string): string {
  return `w_tunai_${uid}`;
}

export function defaultCategoryId(uid: string, slug: string): string {
  return `cat_${slug}_${uid}`;
}
