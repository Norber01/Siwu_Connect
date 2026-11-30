/** Tick next to a name: blue for verified accounts, gold for officials (chiefs, assembly members, leaders). */
export function VerifiedBadge({ className = 'h-[18px] w-[18px]', gold = false }: { className?: string; gold?: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={`inline-block shrink-0 align-[-3px] ${className}`}
      role="img"
      aria-label={gold ? 'Official account' : 'Verified account'}
    >
      <title>{gold ? 'Official — Siwu Connect' : 'Verified by Siwu Connect'}</title>
      <path
        fill={gold ? '#d4a017' : '#1d9bf0'}
        d="M22.25 12c0-1.43-.88-2.67-2.19-3.34.46-1.39.2-2.9-.81-3.91s-2.52-1.27-3.91-.81C14.67 2.63 13.43 1.75 12 1.75s-2.67.88-3.33 2.19c-1.4-.46-2.91-.2-3.92.81s-1.26 2.52-.8 3.91C2.63 9.33 1.75 10.57 1.75 12s.88 2.67 2.2 3.34c-.46 1.39-.21 2.9.8 3.91s2.52 1.26 3.91.81c.67 1.31 1.91 2.19 3.34 2.19s2.68-.88 3.34-2.19c1.39.45 2.9.2 3.91-.81s1.27-2.52.81-3.91c1.31-.67 2.19-1.91 2.19-3.34z"
      />
      <path fill="#fff" d="m10.54 16.2-3.75-3.74 1.41-1.42 2.34 2.33 5.24-5.24 1.42 1.41z" />
    </svg>
  );
}
