export interface RateLimiterBinding {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}

export interface ApiEnv {
  ASSETS: Fetcher;
  CORE: D1Database;
  DATA_0: D1Database;
  DATA_1: D1Database;
  DATA_2: D1Database;
  DATA_3: D1Database;
  MEDIA_0: D1Database;
  MEDIA_1: D1Database;
  MEDIA_2: D1Database;
  MEDIA_3: D1Database;
  AI: Ai;
  RL_IP: RateLimiterBinding;
  RL_USER: RateLimiterBinding;
  RL_UPLOAD: RateLimiterBinding;
  RL_CHAT: RateLimiterBinding;
  RL_HANDLE: RateLimiterBinding;
  FIREBASE_PROJECT_ID: string;
  APP_ENV: string;
  RECEIPT_MAX_PER_USER: string;
  RECEIPT_RETENTION_DAYS: string;
  GEMINI_MODEL_OCR: string;
  GEMINI_MODEL_CHAT: string;
  WORKERS_AI_MODEL_VISION: string;
  WORKERS_AI_MODEL_CHAT: string;
  WORKERS_AI_MODEL_STT: string;
  GEMINI_DAILY_CAP_OCR: string;
  GEMINI_DAILY_CAP_CHAT: string;
  FIREBASE_AUTH_EMULATOR_HOST?: string;
  GEMINI_API_KEY?: string;
  RECEIPT_ENC_KEYS?: string;
  RECEIPT_ENC_ACTIVE?: string;
}
