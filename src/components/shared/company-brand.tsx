import Image from "next/image";
import { cn } from "@/lib/utils";
import {
  BRAND_BROWN,
  BRAND_GOLD,
  COMPANY_LOGO_PATH,
  COMPANY_NAME,
  COMPANY_NAME_PRIMARY,
  COMPANY_NAME_SECONDARY,
} from "@/lib/brand";

/** Logo badge + two-line company wordmark ("GIR GATHA" / "CORPORATION"). */
export function CompanyBrand({
  logoSize = 40,
  className,
  wordmarkClassName,
}: {
  logoSize?: number;
  className?: string;
  wordmarkClassName?: string;
}) {
  return (
    <div className={cn("flex items-center gap-3", className)}>
      <Image
        src={COMPANY_LOGO_PATH}
        alt={`${COMPANY_NAME} logo`}
        width={logoSize}
        height={logoSize}
        priority
        className="shrink-0 rounded-full"
      />
      <div className={cn("leading-tight uppercase", wordmarkClassName)}>
        <p className="font-semibold tracking-wide text-[#4A2A17] dark:text-[#E3C9A0]">{COMPANY_NAME_PRIMARY}</p>
        <p className="text-[0.72em] font-medium tracking-[0.12em] text-[#A9824C]">{COMPANY_NAME_SECONDARY}</p>
      </div>
    </div>
  );
}

/**
 * Letterhead for printed bills, slips and reports: logo + company name on the
 * left, document title / number / date on the right.
 */
export function CompanyLetterhead({
  title,
  documentNumber,
  meta,
  size = "md",
}: {
  title: string;
  documentNumber?: string;
  meta?: React.ReactNode;
  /** "lg" gives the logo and company name more presence, for prints that need the brand to stand out. */
  size?: "md" | "lg";
}) {
  const large = size === "lg";
  return (
    // A <div>, not <header>: print pages hide every <header> (the app shell's top bar) when printing.
    <div className="flex items-center justify-between gap-4 border-b-2 pb-4" style={{ borderColor: BRAND_GOLD, printColorAdjust: "exact" }}>
      <div className="flex items-center gap-3">
        {/* Plain <img> so the logo is always present in the print/PDF output. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={COMPANY_LOGO_PATH}
          alt={`${COMPANY_NAME} logo`}
          width={large ? 104 : 64}
          height={large ? 104 : 64}
          className="rounded-full"
        />
        <div className="leading-tight uppercase">
          <p className={cn("font-bold tracking-wide", large ? "text-4xl font-extrabold" : "text-xl")} style={{ color: BRAND_BROWN }}>
            {COMPANY_NAME_PRIMARY}
          </p>
          <p
            className={cn("font-semibold tracking-[0.12em]", large ? "mt-1 text-lg tracking-[0.3em]" : "text-sm")}
            style={{ color: BRAND_GOLD }}
          >
            {COMPANY_NAME_SECONDARY}
          </p>
        </div>
      </div>
      <div className="text-right">
        <h1 className="text-lg font-bold">{title}</h1>
        {documentNumber && <p className="font-semibold">{documentNumber}</p>}
        {meta && <div className="text-sm text-muted-foreground">{meta}</div>}
      </div>
    </div>
  );
}
