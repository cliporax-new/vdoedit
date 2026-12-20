import { useId } from "react";
import { APP_NAME } from "@/lib/brand";

/** Logo mark: gradient squircle, white play glyph with edit nodes + AI sparkle. */
export function LogoMark({ className = "size-11" }: { className?: string }) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, "");
  return (
    <svg viewBox="0 0 64 64" className={`${className} shrink-0`} role="img" aria-label={APP_NAME}>
      <defs>
        <linearGradient id={`lg-${id}`} x1="0" y1="0" x2="64" y2="64" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#7C3AED" />
          <stop offset="1" stopColor="#D946EF" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="18" fill={`url(#lg-${id})`} />
      <ellipse cx="22" cy="-6" rx="34" ry="20" fill="#fff" opacity="0.14" />
      <path d="M24 20.5v23l19-11.5z" fill="#fff" />
      <circle cx="24" cy="20.5" r="3" fill="#fff" />
      <circle cx="24" cy="43.5" r="3" fill="#fff" />
      <circle cx="43" cy="32" r="3" fill="#fff" />
      <path d="M48.5 8l1.9 5.6 5.6 1.9-5.6 1.9-1.9 5.6-1.9-5.6-5.6-1.9 5.6-1.9z" fill="#fff" />
    </svg>
  );
}

export function BrandLogo({ light = false }: { light?: boolean }) {
  return (
    <span className="flex min-w-0 items-center gap-2.5">
      <LogoMark className="size-11 drop-shadow-[0_8px_18px_rgb(147_51_234/0.35)]" />
      <span className={`min-w-0 font-display text-base font-extrabold leading-5 tracking-tight sm:text-lg ${light ? "text-white" : ""}`} aria-label={APP_NAME}>
        <span className="block whitespace-nowrap">Screen Recording</span>
        <span className="block">
          Editor{" "}
          <span className="align-middle rounded-md bg-gradient-to-r from-[#7C3AED] to-[#D946EF] px-1.5 py-0.5 text-[0.65em] font-extrabold text-white">AI</span>
        </span>
      </span>
    </span>
  );
}
