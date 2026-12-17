/** Original ShiftSafe mark: a winter sun rising through two bands of fog. */
export function Logo({ size = 36 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" aria-hidden="true" className="logo">
      <rect width="48" height="48" rx="12" fill="#F4A623" />
      <path d="M14.5 26a9.5 9.5 0 0 1 19 0Z" fill="#0B1729" />
      <path d="M9 31h30M15 37h18" stroke="#0B1729" strokeWidth="3.2" strokeLinecap="round" />
    </svg>
  );
}
