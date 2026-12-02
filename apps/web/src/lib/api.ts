export class ApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
}

export async function apiFetch<T>(
  path: string,
  getToken: () => Promise<string>,
  init?: RequestInit,
): Promise<T> {
  const token = await getToken();
  const headers = new Headers(init?.headers);
  headers.set("Authorization", `Bearer ${token}`);
  if (init?.body && !(init.body instanceof FormData) && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const res = await fetch(path, {
    ...init,
    headers,
  });

  const payload = (await res.json().catch(() => null)) as {
    error?: { code?: string; message?: string };
  } | null;

  if (!res.ok) {
    throw new ApiError(
      res.status,
      payload?.error?.code ?? "API_ERROR",
      payload?.error?.message ?? "Permintaan ke server gagal.",
    );
  }

  return payload as T;
}

export async function apiFetchRaw(
  path: string,
  getToken: () => Promise<string>,
  init?: RequestInit,
): Promise<Response> {
  const token = await getToken();
  const headers = new Headers(init?.headers);
  headers.set("Authorization", `Bearer ${token}`);
  return fetch(path, {
    ...init,
    headers,
  });
}
