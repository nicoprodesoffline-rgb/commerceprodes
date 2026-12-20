/** Pictogrammes au trait de la V5 (spec 01 UX-C02) : décoratifs, toujours accompagnés d'un nom accessible sur leur contrôle. */
const PATHS = {
  search: <><circle cx="10.8" cy="10.8" r="6.8" /><path d="m16 16 4.5 4.5" /></>,
  cart: <><path d="M3 4h3l2.5 11h10l2-8H7" /><circle cx="9.5" cy="20" r="1" /><circle cx="18" cy="20" r="1" /></>,
  heart: <path d="M20.8 8.3c0 3.8-8.8 9.5-8.8 9.5S3.2 12.1 3.2 8.3a4.5 4.5 0 0 1 8.8-1.1 4.5 4.5 0 0 1 8.8 1.1Z" />,
  doc: <path d="M6 3h8l4 4v14H6zM14 3v5h5M9 12h6M9 16h6" />,
  menu: <path d="M4 6h16M4 12h16M4 18h16" />,
  arrow: <path d="M4 12h15m-6-6 6 6-6 6" />,
  chevron: <path d="m9 6 6 6-6 6" />,
  down: <path d="m6 9 6 6 6-6" />,
  close: <path d="m6 6 12 12M18 6 6 18" />,
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 19, className }: { name: IconName; size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.55" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false" className={className}>
      {PATHS[name]}
    </svg>
  );
}
