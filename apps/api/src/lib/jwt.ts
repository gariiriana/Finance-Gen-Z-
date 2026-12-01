import {
  createLocalJWKSet,
  decodeJwt,
  decodeProtectedHeader,
  jwtVerify,
  type JSONWebKeySet,
} from "jose";
import type { ApiEnv } from "../env.js";
import type { VerifiedTokenClaims } from "./errors.js";

const FIREBASE_JWKS_URL =
  "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com";

export class AuthVerificationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AuthVerificationError";
  }
}

function parseMaxAgeSeconds(cacheControl: string | null): number {
  if (!cacheControl) return 3600;
  const match = /max-age=(\d+)/i.exec(cacheControl);
  if (!match?.[1]) return 3600;
  const parsed = Number.parseInt(match[1], 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 3600;
}

async function fetchGoogleJwks(): Promise<JSONWebKeySet> {
  const cache = (caches as unknown as { default?: Cache }).default;
  const cacheReq = new Request(FIREBASE_JWKS_URL, { method: "GET" });

  if (cache) {
    const cached = await cache.match(cacheReq);
    if (cached) {
      return cached.json<JSONWebKeySet>();
    }
  }

  const res = await fetch(FIREBASE_JWKS_URL);
  if (!res.ok) {
    throw new AuthVerificationError("Gagal mengambil kunci verifikasi Google.");
  }

  const jwks = await res.json<JSONWebKeySet>();
  if (cache) {
    const maxAge = parseMaxAgeSeconds(res.headers.get("Cache-Control"));
    const toCache = new Response(JSON.stringify(jwks), {
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": `public, max-age=${String(maxAge)}`,
      },
    });
    await cache.put(cacheReq, toCache);
  }

  return jwks;
}

interface EmulatorLookupResponse {
  users?: Array<{
    localId?: string;
    email?: string;
    emailVerified?: boolean;
    displayName?: string;
    photoUrl?: string;
  }>;
}

async function verifyWithEmulator(
  token: string,
  env: ApiEnv,
  emulatorHost: string,
): Promise<VerifiedTokenClaims> {
  const payload = decodeJwt(token);
  const nowSec = Math.floor(Date.now() / 1000);
  const expectedIss = `https://securetoken.google.com/${env.FIREBASE_PROJECT_ID}`;

  if (payload.iss !== expectedIss || payload.aud !== env.FIREBASE_PROJECT_ID) {
    throw new AuthVerificationError("Issuer atau audience token emulator tidak cocok.");
  }
  if (typeof payload.sub !== "string" || payload.sub.length === 0) {
    throw new AuthVerificationError("Subjek token kosong.");
  }
  if (typeof payload.exp !== "number" || payload.exp <= nowSec) {
    throw new AuthVerificationError("Token sudah kedaluwarsa.");
  }
  if (typeof payload.iat !== "number" || payload.iat > nowSec + 300) {
    throw new AuthVerificationError("Waktu penerbitan token tidak valid.");
  }

  const lookupRes = await fetch(
    `http://${emulatorHost}/identitytoolkit.googleapis.com/v1/accounts:lookup?key=emulator`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ idToken: token }),
    },
  );
  if (!lookupRes.ok) {
    throw new AuthVerificationError("Token tidak diakui oleh Auth Emulator.");
  }

  const data = await lookupRes.json<EmulatorLookupResponse>();
  const emuUser = data.users?.[0];
  if (!emuUser?.localId || emuUser.localId !== payload.sub) {
    throw new AuthVerificationError("User emulator tidak ditemukan.");
  }

  const authTime = typeof payload.auth_time === "number" ? payload.auth_time : payload.iat;

  return {
    uid: emuUser.localId,
    email: emuUser.email ?? (typeof payload.email === "string" ? payload.email : ""),
    emailVerified: Boolean(emuUser.emailVerified ?? payload.email_verified),
    name: emuUser.displayName ?? (typeof payload.name === "string" ? payload.name : null),
    picture: emuUser.photoUrl ?? (typeof payload.picture === "string" ? payload.picture : null),
    authTime,
  };
}

export async function verifyFirebaseToken(
  token: string,
  env: ApiEnv,
  options?: { jwksOverride?: JSONWebKeySet },
): Promise<VerifiedTokenClaims> {
  const header = decodeProtectedHeader(token);
  const emulatorHost = env.FIREBASE_AUTH_EMULATOR_HOST;

  if (
    header.alg === "none" &&
    env.APP_ENV !== "production" &&
    typeof emulatorHost === "string" &&
    emulatorHost.length > 0
  ) {
    return verifyWithEmulator(token, env, emulatorHost);
  }

  if (header.alg !== "RS256") {
    throw new AuthVerificationError("Algoritma token tidak didukung.");
  }

  const jwks = options?.jwksOverride ?? (await fetchGoogleJwks());
  const localJwks = createLocalJWKSet(jwks);
  const expectedIss = `https://securetoken.google.com/${env.FIREBASE_PROJECT_ID}`;

  const { payload } = await jwtVerify(token, localJwks, {
    issuer: expectedIss,
    audience: env.FIREBASE_PROJECT_ID,
    algorithms: ["RS256"],
    clockTolerance: 60,
  });

  if (typeof payload.sub !== "string" || payload.sub.length === 0) {
    throw new AuthVerificationError("Token tidak memiliki subject.");
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (typeof payload.iat !== "number" || payload.iat > nowSec + 300) {
    throw new AuthVerificationError("Waktu penerbitan token tidak valid.");
  }

  const authTime = typeof payload.auth_time === "number" ? payload.auth_time : payload.iat;

  return {
    uid: payload.sub,
    email: typeof payload.email === "string" ? payload.email : "",
    emailVerified: payload.email_verified === true,
    name: typeof payload.name === "string" ? payload.name : null,
    picture: typeof payload.picture === "string" ? payload.picture : null,
    authTime,
  };
}
