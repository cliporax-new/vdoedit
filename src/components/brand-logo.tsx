import { APP_ICON, APP_NAME } from "@/lib/brand";

export function BrandLogo() {
  return <span className="flex min-w-0 items-center gap-2.5">
    <img src={APP_ICON} alt="" width={44} height={44} className="size-11 shrink-0 rounded-md" />
    <span className="min-w-0 font-display text-base font-bold leading-5 sm:text-lg" aria-label={APP_NAME}>
      <span className="block whitespace-nowrap">Screen Recording</span>
      <span className="block">Editor <span className="rounded-md bg-primary px-1.5 py-0.5 text-[0.65em] font-extrabold text-primary-foreground align-middle">AI</span></span>
    </span>
  </span>;
}