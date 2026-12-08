"use client";


export interface ThreadMessage {
  id: string;
  direction: "outbound" | "inbound";
  status: string;
  subject: string;
  bodyText: string;
  fromAddress: string;
  toAddresses: string[];
  sentAt: string | null;
  receivedAt: string | null;
  createdAt: string;
}

interface Props {
  messages: ThreadMessage[];
}

function formatTimestamp(iso: string | null): string {
  if (!iso) return "unsent";
  return new Date(iso).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export default function OpportunityMessageThread({ messages }: Props) {
  return (
    <div className="dashboard-card">
      <div className="dashboard-card-header">
        <h2 className="text-xs uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
          Conversation Thread
        </h2>
      </div>

      <div className="dashboard-card-body">
        {messages.length === 0 ? (
          <p className="text-sm text-muted">
            No emails sent or received yet. Draft a follow-up to start the
            thread.
          </p>
        ) : (
          <ul className="space-y-4">
            {messages.map((m) => {
              const when = m.sentAt ?? m.receivedAt ?? m.createdAt;
              const isOutbound = m.direction === "outbound";
              return (
                <li
                  key={m.id}
                  className={`border-l-2 pl-4 py-2 ${
                    isOutbound
                      ? "border-steel/50"
                      : "border-[#3b654d]/40 bg-[#3b654d]/5"
                  }`}
                >
                  <div className="flex items-center gap-2 text-xs">
                    <span
                      className={`uppercase tracking-widest text-[10px] px-2 py-0.5 border rounded font-[family-name:var(--font-heading)] ${
                        isOutbound
                          ? "border-steel/40 text-steel"
                          : "border-[#3b654d]/40 text-[#3b654d]"
                      }`}
                    >
                      {isOutbound ? "Sent" : "Received"}
                    </span>
                    <span className="text-muted">
                      {formatTimestamp(when)}
                    </span>
                    {m.status === "draft" && (
                      <span className="text-amber-300 text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)]">
                        Draft
                      </span>
                    )}
                  </div>
                  <p className="text-sm text-white mt-2 font-medium">
                    {m.subject}
                  </p>
                  <p className="text-xs text-chrome mt-1">
                    {isOutbound
                      ? `To: ${m.toAddresses.join(", ")}`
                      : `From: ${m.fromAddress}`}
                  </p>
                  <pre className="text-sm text-steel mt-2 whitespace-pre-wrap font-body leading-relaxed">
                    {m.bodyText}
                  </pre>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
