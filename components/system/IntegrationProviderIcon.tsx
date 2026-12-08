export function IntegrationProviderIcon({ id }: { id: string }) {
  if (id === "google_people") {
    return (
      <svg aria-hidden="true" viewBox="0 0 40 40" className="h-10 w-10">
        <circle cx="20" cy="14" r="7" fill="#4285F4" />
        <path d="M8 34c1-8 5-12 12-12s11 4 12 12" fill="#34A853" />
        <circle cx="31" cy="11" r="4" fill="#FBBC04" />
        <path d="M29 24c4 .2 6 2.6 7 7h-6" fill="#EA4335" />
      </svg>
    );
  }
  if (id === "google_drive") {
    return (
      <svg aria-hidden="true" viewBox="0 0 40 40" className="h-10 w-10">
        <path d="M15 5h10l10 17H25z" fill="#FBBC04" />
        <path d="M15 5 5 22l5 9 10-17z" fill="#34A853" />
        <path d="M10 31h20l5-9H15z" fill="#4285F4" />
      </svg>
    );
  }
  if (id === "google_calendar") {
    return (
      <svg aria-hidden="true" viewBox="0 0 40 40" className="h-10 w-10">
        <path d="M6 9h28v26H6z" fill="#fff" stroke="#dadce0" />
        <path d="M6 9h28v8H6z" fill="#4285F4" />
        <path d="M6 9h6v8H6z" fill="#34A853" />
        <path d="M28 9h6v8h-6z" fill="#EA4335" />
        <text x="20" y="30" textAnchor="middle" fontSize="15" fontWeight="700" fill="#4285F4">15</text>
      </svg>
    );
  }
  if (id === "google_sheets") {
    return (
      <svg aria-hidden="true" viewBox="0 0 40 40" className="h-10 w-10">
        <path d="M9 4h16l7 7v25H9z" fill="#0F9D58" />
        <path d="M25 4v7h7z" fill="#87CEAC" />
        <path d="M14 18h13v12H14z" fill="#fff" />
        <path d="M14 22h13M14 26h13M20 18v12" stroke="#0F9D58" strokeWidth="1.5" />
      </svg>
    );
  }
  if (id === "vimeo") {
    return (
      <svg aria-hidden="true" viewBox="0 0 40 40" className="h-10 w-10">
        <circle cx="20" cy="20" r="19" fill="#1ab7ea" />
        <path d="M10 15c3-3 8-6 10-3 1 1 1 4 2 7 2 7 3 9 4 9 2 0 5-5 6-7-1-1-3-1-5 0 2-6 8-7 9-4 1 4-6 15-12 19-4 3-8 0-10-4-2-4-3-10-4-13-1-2-2-2-4-1z" fill="#fff" />
      </svg>
    );
  }
  if (id === "frameio") {
    return (
      <svg aria-hidden="true" viewBox="0 0 40 40" className="h-10 w-10">
        <rect x="1" y="1" width="38" height="38" rx="9" fill="#5b53ff" />
        <path d="M13 11h15v5H18v4h8v5h-8v4h-5z" fill="#fff" />
      </svg>
    );
  }
  return (
    <svg aria-hidden="true" viewBox="0 0 40 40" className="h-10 w-10">
      <circle cx="20" cy="20" r="19" fill="#2ca01c" />
      <text x="20" y="25" textAnchor="middle" fontSize="14" fontWeight="800" fill="#fff">qb</text>
    </svg>
  );
}
