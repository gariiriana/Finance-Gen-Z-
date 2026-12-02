import { useEffect, useState } from "react";
import { apiFetchRaw } from "../../lib/api.js";

export interface AvatarImageProps {
  userId: string;
  displayName: string;
  photoSource: "google" | "upload" | "none";
  googlePhotoUrl?: string | null;
  getToken: () => Promise<string>;
  size?: number;
  revision?: number;
}

export function AvatarImage({
  userId,
  displayName,
  photoSource,
  googlePhotoUrl,
  getToken,
  size = 64,
  revision = 0,
}: AvatarImageProps) {
  const [blobUrl, setBlobUrl] = useState<string | null>(null);

  useEffect(() => {
    if (photoSource !== "upload") {
      return;
    }
    let cancelled = false;
    let createdUrl: string | null = null;

    void apiFetchRaw(`/api/avatars/${encodeURIComponent(userId)}`, getToken)
      .then((res) => (res.ok ? res.blob() : null))
      .then((blob) => {
        if (cancelled || !blob) return;
        createdUrl = URL.createObjectURL(blob);
        setBlobUrl(createdUrl);
      })
      .catch(() => {
        if (!cancelled) setBlobUrl(null);
      });

    return () => {
      cancelled = true;
      if (createdUrl) {
        URL.revokeObjectURL(createdUrl);
      }
      setBlobUrl(null);
    };
  }, [userId, photoSource, getToken, revision]);

  const initial = (displayName.trim()[0] ?? "F").toUpperCase();
  const src =
    photoSource === "upload" ? blobUrl : photoSource === "google" ? (googlePhotoUrl ?? null) : null;

  if (src) {
    return (
      <img
        src={src}
        alt={`Foto ${displayName}`}
        width={size}
        height={size}
        style={{
          width: `${String(size)}px`,
          height: `${String(size)}px`,
          borderRadius: "999px",
          objectFit: "cover",
          border: "1px solid var(--border)",
          flexShrink: 0,
        }}
      />
    );
  }

  return (
    <div
      aria-label={`Inisial ${displayName}`}
      style={{
        width: `${String(size)}px`,
        height: `${String(size)}px`,
        borderRadius: "999px",
        backgroundColor: "var(--brand)",
        color: "var(--on-brand)",
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        fontWeight: 700,
        fontSize: `${String(Math.round(size * 0.42))}px`,
        flexShrink: 0,
      }}
    >
      {initial}
    </div>
  );
}
