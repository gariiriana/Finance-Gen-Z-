export interface ReceiptFixture {
  id: string;
  title: string;
  text: string;
  expectedTotal: number;
  expectedMerchant: string;
  expectedDate: string | null;
  expectedCategory?: string;
}

/**
 * 15 Indonesian receipt fixtures (PRD §11.2 & F4) covering minimarkets, cafes, SPBU,
 * restaurants with service charge + tax, e-wallets, pharmacies, and utility top-ups.
 */
export const RECEIPT_FIXTURES: readonly ReceiptFixture[] = [
  {
    id: "indomaret-1",
    title: "Indomaret Belanja Harian",
    expectedTotal: 45500,
    expectedMerchant: "INDOMARET SUDIRMAN",
    expectedDate: "2026-11-28",
    expectedCategory: "Belanja",
    text: `INDOMARET SUDIRMAN
JL JEND SUDIRMAN NO 12
28/11/2026 14:22
AQUA 600ML         4.000
ROTI SOBEK        18.500
SUSU UHT 1L       23.000
SUBTOTAL          45.500
TOTAL             45.500
TUNAI             50.000
KEMBALI            4.500`,
  },
  {
    id: "alfamart-1",
    title: "Alfamart + Diskon Member",
    expectedTotal: 62000,
    expectedMerchant: "ALFAMART KEMANG",
    expectedDate: "2026-11-29",
    expectedCategory: "Belanja",
    text: `ALFAMART KEMANG
Tgl: 29-11-2026 19:05
MINYAK GORENG 2L  38.000
TELUR 1KG         29.000
SUBTOTAL          67.000
DISKON MEMBER      5.000
TOTAL BAYAR       62.000
QRIS              62.000`,
  },
  {
    id: "kopi-kenangan-1",
    title: "Kopi Kenangan Cafe",
    expectedTotal: 28000,
    expectedMerchant: "KOPI KENANGAN SCBD",
    expectedDate: "2026-12-01",
    expectedCategory: "Makan & Minum",
    text: `KOPI KENANGAN SCBD
01 Des 2026 08:32
Kenangan Mantan R  19.000
Croissant           9.000
TOTAL              28.000
GOPAY              28.000`,
  },
  {
    id: "spbu-pertamina-1",
    title: "SPBU Pertamina Pertamax",
    expectedTotal: 150000,
    expectedMerchant: "SPBU PERTAMINA 34.12902",
    expectedDate: "2026-11-25",
    expectedCategory: "Transportasi",
    text: `SPBU PERTAMINA 34.12902
Tanggal: 2026-11-25 07:45
Produk: PERTAMAX
Liter : 11.90 L
JUMLAH BAYAR   Rp 150.000,00`,
  },
  {
    id: "resto-service-charge-1",
    title: "Restoran Service Charge + PB1",
    expectedTotal: 235400,
    expectedMerchant: "SATE KHAS SENAYAN",
    expectedDate: "2026-11-20",
    expectedCategory: "Makan & Minum",
    text: `SATE KHAS SENAYAN
20/11/2026 20:10
Sate Ayam 10T      85.000
Nasi Goreng Kambing 75.000
Es Teh Manis x2    40.000
SUBTOTAL          200.000
Service Charge     14.000
PB1 10%            21.400
GRAND TOTAL       235.400
DEBIT BCA         235.400`,
  },
  {
    id: "ewallet-gofood-1",
    title: "E-Wallet GoFood Receipt",
    expectedTotal: 54500,
    expectedMerchant: "GOJEK - AYAM GEPREK BENSU",
    expectedDate: "2026-11-27",
    expectedCategory: "Transportasi",
    text: `GOJEK - AYAM GEPREK BENSU
27 Nov 2026 12:15
Subtotal Makanan   48.000
Biaya Ongkir        9.000
Diskon Voucher      2.500
TOTAL PEMBAYARAN   Rp54.500
Metode: GoPay`,
  },
  {
    id: "apotek-1",
    title: "Apotek Kimia Farma",
    expectedTotal: 89000,
    expectedMerchant: "APOTEK KIMIA FARMA 42",
    expectedDate: "2026-11-22",
    expectedCategory: "Kesehatan",
    text: `APOTEK KIMIA FARMA 42
22/11/2026 16:40
Vitamin C 1000mg   54.000
Paracetamol Strip  15.000
Masker Medis       20.000
TOTAL              89.000
OVO                89.000`,
  },
  {
    id: "pln-token-1",
    title: "Beli Token Listrik PLN",
    expectedTotal: 202500,
    expectedMerchant: "COUNTER PULSA JAYA",
    expectedDate: "2026-11-18",
    expectedCategory: "Tagihan & Pulsa",
    text: `COUNTER PULSA JAYA
18-11-2026 10:12
TOKEN PLN 200K    200.000
Biaya Admin         2.500
TOTAL TAGIHAN   Rp 202.500,-
CASH              205.000
CHANGE              2.500`,
  },
  {
    id: "cinema-1",
    title: "Bioskop Cinema XXI",
    expectedTotal: 110000,
    expectedMerchant: "CINEMA XXI PLAZA SENAYAN",
    expectedDate: "2026-11-30",
    expectedCategory: "Hiburan",
    text: `CINEMA XXI PLAZA SENAYAN
30/11/2026 18:55
Tiket 2 x 50.000  100.000
Admin Fee          10.000
TOTAL BAYAR       110.000
DANA              110.000`,
  },
  {
    id: "fore-coffee-comma",
    title: "Fore Coffee Comma Format",
    expectedTotal: 42000,
    expectedMerchant: "FORE COFFEE THAMRIN",
    expectedDate: "2026-12-01",
    expectedCategory: "Makan & Minum",
    text: `FORE COFFEE THAMRIN
01/12/2026 09:05
Iced Aren Latte    38,000
Extra Espresso      4,000
TOTAL              42,000`,
  },
  {
    id: "supermarket-big",
    title: "Hypermart Jutaan",
    expectedTotal: 1250000,
    expectedMerchant: "HYPERMART PURI INDAH",
    expectedDate: "2026-11-15",
    expectedCategory: "Belanja",
    text: `HYPERMART PURI INDAH
15/11/2026 15:30
Total Item: 14
SUBTOTAL         1.250.000
GRAND TOTAL      Rp 1.250.000,00
CREDIT CARD      1.250.000`,
  },
  {
    id: "bakery-1",
    title: "Holland Bakery",
    expectedTotal: 78500,
    expectedMerchant: "HOLLAND BAKERY TEBET",
    expectedDate: "2026-11-19",
    expectedCategory: "Makan & Minum",
    text: `HOLLAND BAKERY TEBET
19/11/26 17:10
Roti Coklat        14.000
Lemper Ayam x3     34.500
Bika Ambon         30.000
TOTAL              78.500
TUNAI             100.000
KEMBALIAN          21.500`,
  },
  {
    id: "warteg-manual",
    title: "Warteg QRIS",
    expectedTotal: 24000,
    expectedMerchant: "WARTEG BAHARI",
    expectedDate: "2026-11-26",
    expectedCategory: "Makan & Minum",
    text: `WARTEG BAHARI
26 Nov 2026 13:02
Nasi Telor Orek    18.000
Es Jeruk            6.000
JUMLAH             Rp 24.000
QRIS`,
  },
  {
    id: "grabcar-1",
    title: "GrabCar Receipt",
    expectedTotal: 68000,
    expectedMerchant: "GRAB TRANSPORT INDONESIA",
    expectedDate: "2026-11-24",
    expectedCategory: "Transportasi",
    text: `GRAB TRANSPORT INDONESIA
24-11-2026 21:14
Tarif Perjalanan   58.000
Tol Dalam Kota     10.000
TOTAL BAYAR        68.000
SHOPEEPAY          68.000`,
  },
  {
    id: "alfamidi-no-date",
    title: "Alfamidi Minimal Tanpa Tanggal",
    expectedTotal: 33500,
    expectedMerchant: "ALFAMIDI BINTARO",
    expectedDate: null,
    expectedCategory: "Belanja",
    text: `ALFAMIDI BINTARO
Sabun Cair         28.500
Tisu Wajah          5.000
SUBTOTAL           33.500
TOTAL BELANJA      33.500`,
  },
];
