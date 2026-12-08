"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import {
  ApiMessageError,
  readApiError,
  displayErrorMessage,
} from "@/lib/safe-error";

interface EmailComposeProps {
  contactId: string;
  contactEmail: string;
  contactName: string;
  contactStage: string;
  contactCompany?: string | null;
  crewMode?: boolean;
  crewMemberId?: string;
}

interface EmailTemplate {
  label: string;
  subject: string;
  message: string;
}

function getTemplates(firstName: string, company: string | null): EmailTemplate[] {
  const companyLine = company ? ` at ${company}` : "";

  return [
    {
      label: "Custom",
      subject: "",
      message: "",
    },
    {
      label: "Introduction",
      subject: `Connecting with you${companyLine}`,
      message: `Hey ${firstName},

Thanks for connecting. I'd love to learn more about what you're working on and see if there's a way we can collaborate.

Our team handles full-service video production. If you've got anything coming up, I'd be happy to chat about it.

Looking forward to hearing from you.

Production Team`,
    },
    {
      label: "Following up",
      subject: "Following up on our conversation",
      message: `Hey ${firstName},

Following up on our conversation. I've been thinking about what you shared and here's what I'm thinking for next steps.

Would love to set up a quick call to walk through it. What does your schedule look like this week?

Talk soon,

Production Team`,
    },
    {
      label: "Check-in",
      subject: "Quick check-in",
      message: `Hey ${firstName},

Just checking in to see how things are going on your end. If anything has shifted or you're ready to move forward, I'm here.

Let me know what works for a quick chat.

Production Team`,
    },
    {
      label: "Reconnect",
      subject: "Good to reconnect",
      message: `Hey ${firstName},

It's been a while! Wanted to reach out and see what you've got coming up. We've been growing the operation over here and I'd love to work together again.

If you've got any projects on the horizon, let's talk.

Production Team`,
    },
  ];
}

function getCrewTemplates(firstName: string): EmailTemplate[] {
  return [
    {
      label: "Custom",
      subject: "",
      message: "",
    },
    {
      label: "Call Sheet",
      subject: "[PROJECT] - Call Sheet - [DATE]",
      message: `Hey ${firstName},

Here are the details for the upcoming shoot.

[Call time, location, parking, wrap estimate, point of contact, and any notes go here]

Let me know if you have questions.

Production Team`,
    },
    {
      label: "Project Details",
      subject: "[PROJECT] - Project Details",
      message: `Hey ${firstName},

Wanted to share the details for an upcoming project.

[Project overview, deliverables, schedule, gear to bring, special requirements go here]

Looking forward to working together.

Production Team`,
    },
    {
      label: "Deal Memo",
      subject: "[PROJECT] - Deal Memo",
      message: `Hey ${firstName},

Here is the deal memo for the upcoming project. Please review the terms and let me know if you have any questions.

[Rate, dates, kit fee, OT terms, payment schedule go here]

Production Team`,
    },
  ];
}

const stageTemplateMap: Record<string, string> = {
  lead: "Introduction",
  qualifying: "Following up",
  active_contact: "Check-in",
  active_conversation: "Check-in",
  client_account: "Check-in",
  client_past: "Reconnect",
  inactive_contact: "Reconnect",
};

export default function EmailCompose({
  contactId,
  contactEmail,
  contactName,
  contactStage,
  contactCompany,
  crewMode = false,
  crewMemberId,
}: EmailComposeProps) {
  const router = useRouter();
  const firstName = contactName.split(" ")[0];
  const templates = crewMode
    ? getCrewTemplates(firstName)
    : getTemplates(firstName, contactCompany ?? null);

  const [open, setOpen] = useState(false);
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [selectedTemplate, setSelectedTemplate] = useState("Custom");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState(false);

  function handleOpen() {
    if (!crewMode) {
      // Auto-select the template that matches the contact's current stage
      const suggestedLabel = stageTemplateMap[contactStage];
      const template = templates.find((t) => t.label === suggestedLabel);
      if (template) {
        setSelectedTemplate(template.label);
        setSubject(template.subject);
        setMessage(template.message);
      }
    }
    setOpen(true);
  }

  function handleTemplateChange(label: string) {
    setSelectedTemplate(label);
    const template = templates.find((t) => t.label === label);
    if (template) {
      setSubject(template.subject);
      setMessage(template.message);
    }
  }

  async function handleSend(e: FormEvent) {
    e.preventDefault();
    setError("");
    setSending(true);

    try {
      const emailEndpoint = crewMode && crewMemberId
        ? `/api/people/crew/${crewMemberId}/email`
        : `/api/people/contacts/${contactId}/email`;
      const res = await fetch(emailEndpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ subject, message }),
      });

      if (!res.ok) {
        throw new ApiMessageError(
          await readApiError(res, "The email could not be sent. Try again."),
        );
      }

      setSent(true);
      setSubject("");
      setMessage("");
      setSelectedTemplate("Custom");
      setTimeout(() => {
        setSent(false);
        setOpen(false);
        router.refresh();
      }, 2000);
    } catch (err) {
      setError(
        displayErrorMessage(err, "The email could not be sent. Try again."),
      );
    } finally {
      setSending(false);
    }
  }

  const inputClasses =
    "w-full bg-black/60 border border-card-border text-white text-sm px-4 py-3 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel transition-colors placeholder:text-muted";
  const labelClasses =
    "block text-xs uppercase tracking-widest text-muted mb-2 font-[family-name:var(--font-heading)]";
  const selectClasses =
    "w-full bg-black/60 border border-card-border text-white text-sm px-4 py-3 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel transition-colors appearance-none cursor-pointer";

  if (!open) {
    return (
      <div className="dashboard-card">
        <div className="dashboard-card-header">
          <h2 className="text-xs uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
            Email
          </h2>
          <button
            onClick={handleOpen}
            className="ml-auto bg-steel text-black px-4 py-1.5 text-[10px] uppercase tracking-widest font-semibold hover:bg-steel/80 transition-colors font-[family-name:var(--font-heading)]"
          >
            Send Email
          </button>
        </div>
      </div>
    );
  }

  if (sent) {
    return (
      <div className="dashboard-card">
        <div className="dashboard-card-header">
          <h2 className="text-xs uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
            Email
          </h2>
        </div>
        <div className="dashboard-card-body">
          <p className="text-green-400 text-sm">Email sent to {contactName}.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="dashboard-card">
      <div className="dashboard-card-header">
        <h2 className="text-xs uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
          Send Email to {contactName}
        </h2>
        <button
          onClick={() => setOpen(false)}
          className="ml-auto text-muted hover:text-white text-xs transition-colors"
        >
          Cancel
        </button>
      </div>
      <div className="dashboard-card-body">
        <form onSubmit={handleSend} className="space-y-4 max-w-2xl">
          <p className="text-muted text-xs">
            To: {contactEmail}
          </p>

          {/* Template picker */}
          <div>
            <label htmlFor="email-template" className={labelClasses}>
              Template
            </label>
            <select
              id="email-template"
              value={selectedTemplate}
              onChange={(e) => handleTemplateChange(e.target.value)}
              className={selectClasses}
            >
              {templates.map((t) => (
                <option key={t.label} value={t.label}>
                  {t.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="email-subject" className={labelClasses}>
              Subject
            </label>
            <input
              id="email-subject"
              type="text"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              className={inputClasses}
              required
            />
          </div>

          <div>
            <label htmlFor="email-message" className={labelClasses}>
              Message
            </label>
            <textarea
              id="email-message"
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              rows={10}
              className={inputClasses}
              required
            />
          </div>

          {error && (
            <p className="text-red-400 text-xs uppercase tracking-widest font-[family-name:var(--font-heading)]">
              {error}
            </p>
          )}

          <div className="flex items-center gap-3">
            <button
              type="submit"
              disabled={sending}
              className="bg-steel text-black px-6 py-3 text-xs uppercase tracking-widest font-semibold hover:bg-steel/80 transition-colors disabled:opacity-50 font-[family-name:var(--font-heading)]"
            >
              {sending ? "Sending..." : "Send"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
