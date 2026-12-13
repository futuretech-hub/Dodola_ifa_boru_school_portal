import Image from "next/image";

/**
 * The school emblem, shared by the sign-in page and both registration pages so
 * every entry point shows the same mark instead of a placeholder block.
 */
export function SchoolMark() {
  return (
    <div className="school-mark" aria-label="Ifa Boru school emblem">
      <div className="school-mark-fallback">IFB</div>
      <Image
        src="/images/school-logo.png"
        alt="Ifa Boru Boarding School emblem"
        fill
        sizes="(max-width: 880px) 112px, 182px"
      />
    </div>
  );
}
