import Link from "next/link";

type View = "versions" | "qc" | "rights";

export default function PostSubTabs({
  projectId,
  activeView,
}: {
  projectId: string;
  activeView: View;
}) {
  const tabs: Array<[View, string, string]> = [
    ["versions", "Versions", `/app/production/projects/${projectId}/traffic`],
    ["qc", "QC", `/app/production/projects/${projectId}/traffic/qc`],
    [
      "rights",
      "Rights",
      `/app/production/projects/${projectId}/traffic/rights`,
    ],
  ];
  return (
    <nav className="-mt-2 mb-6 border-b border-card-border pt-2">
      <div className="flex gap-4 overflow-x-auto pb-2">
        {tabs.map(([key, label, href]) => (
          <Link
            key={key}
            href={href}
            aria-current={key === activeView ? "page" : undefined}
            className={`whitespace-nowrap text-xs uppercase tracking-widest ${key === activeView ? "text-steel" : "text-muted hover:text-steel"}`}
          >
            {label}
          </Link>
        ))}
      </div>
    </nav>
  );
}
