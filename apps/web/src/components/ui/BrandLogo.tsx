import { APP_NAME } from "@fgzm/shared";
import logoDarkUrl from "../../assets/brand/logo-dark.webp";
import logoLightUrl from "../../assets/brand/logo.webp";

export interface BrandLogoProps {
  variant?: "full" | "monogram";
  size?: "header" | "auth";
  theme?: "light" | "dark";
}

export function BrandLogo({ variant = "full", size = "header", theme = "light" }: BrandLogoProps) {
  const heightPx = size === "auth" ? 104 : 32;

  if (variant === "monogram") {
    return (
      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 512 512"
        width={heightPx}
        height={heightPx}
        role="img"
        aria-label={APP_NAME}
        style={{
          display: "block",
          width: `${String(heightPx)}px`,
          height: `${String(heightPx)}px`,
          flexShrink: 0,
          borderRadius: "8px",
        }}
      >
        <rect
          width="512"
          height="512"
          rx="96"
          fill="var(--bg)"
          stroke="var(--border)"
          strokeWidth="16"
        />
        <path
          d="M132 152h204L148 360h156l76-112"
          fill="none"
          stroke="var(--brand)"
          strokeWidth="44"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M332 246l56-34 10 64"
          fill="none"
          stroke="var(--brand)"
          strokeWidth="38"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }

  const src = theme === "dark" ? logoDarkUrl : logoLightUrl;

  return (
    <img
      src={src}
      alt={APP_NAME}
      style={{
        display: "block",
        alignSelf: "flex-start",
        flexShrink: 0,
        height: `${String(heightPx)}px`,
        width: "auto",
        maxWidth: "100%",
        objectFit: "contain",
        padding: "2px 4px",
      }}
    />
  );
}
