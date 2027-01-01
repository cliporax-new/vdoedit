import { APP_NAME } from "@/lib/brand";

/** Round logo mark: Emma's chosen Screen Recording Editor AI icon (transparent PNG). */
export function LogoMark({ className = "size-11" }: { className?: string }) {
  return (
    <img
      src="/logo-icon.png"
      alt={APP_NAME}
      width={512}
      height={512}
      className={`${className} shrink-0 object-contain`}
      draggable={false}
    />
  );
}

function CompactLogo({ light = false }: { light?: boolean }) {
  return (
    <span className="flex min-w-0 items-center gap-2.5">
      <LogoMark className="size-10 sm:size-11" />
      <span
        className={`min-w-0 font-display text-[0.95rem] font-bold leading-[1.15] tracking-tight sm:text-lg ${light ? "text-white" : ""}`}
        aria-label="Screen Recording Editor AI"
      >
        <span className="block whitespace-nowrap">Screen Recording</span>
        <span className="block">
          Editor{" "}
          <span className="align-middle rounded-md bg-[#6D28D9] px-1.5 py-0.5 text-[0.65em] font-extrabold text-white">
            AI
          </span>
        </span>
      </span>
    </span>
  );
}

function FullLogo({ className = "h-11 sm:h-12" }: { className?: string }) {
  return (
    <img
      src="/logo-full.png"
      alt="Screen Recording Editor AI"
      width={1600}
      height={475}
      className={`${className} w-auto max-w-full shrink-0 object-contain object-left`}
      draggable={false}
    />
  );
}

/**
 * Brand logo by available space:
 * - "full": long wordmark logo (footer, auth gate, big places)
 * - "compact": round icon + name text (mobile / editor header)
 * - "auto" (default): compact on small screens, long logo from md up (site header)
 */
export function BrandLogo({
  light = false,
  variant = "auto",
}: {
  light?: boolean;
  variant?: "auto" | "full" | "compact";
}) {
  if (variant === "full") return <FullLogo className="h-12 sm:h-14" />;
  if (variant === "compact") return <CompactLogo light={light} />;
  return (
    <span className="flex min-w-0 items-center">
      <span className="md:hidden">
        <CompactLogo light={light} />
      </span>
      <span className="hidden md:block">
        <FullLogo />
      </span>
    </span>
  );
}
