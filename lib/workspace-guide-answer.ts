/**
 * "How do I...?", answered from the product guide and this workspace.
 *
 * WHY NOT THE GUIDE'S SEARCH BOX. /app/help can find the entry that mentions
 * "call sheet". It cannot say "your Acme Kitchen project has no call sheet
 * yet; open its Call Sheets tab", because it knows nothing about the
 * workspace. This joins the two: the guide says how the product works, the
 * onboarding snapshot says what this workspace holds, and a model writes the
 * two into one short answer in production words.
 *
 * WHAT KEEPS IT HONEST.
 *   - The model is given only the matched guide entries and the snapshot's
 *     facts, and told to answer from those alone. Its links are not trusted:
 *     the page renders the matched entries' own routes, never a URL the model
 *     wrote.
 *   - Every fact is one the viewer may already see. The snapshot nulls what
 *     their grants do not cover, and the entries are filtered to pages they
 *     can open, so the answer cannot mention a surface that would 404.
 *   - When the model fails, the answer is the matched entries themselves,
 *     labelled as the guide, not dressed up as an answer.
 *
 * Pure functions only; the route owns the model call and the auth.
 */
import type { OnboardingSnapshot } from "./onboarding-contract";
import type { GuidanceTopic } from "./product-guidance";

export const GUIDE_QUESTION_MAX = 500;

/** Words that match every entry and so rank none of them. */
const STOPWORDS = new Set([
  "a", "an", "and", "are", "can", "do", "does", "for", "from", "get", "how",
  "i", "in", "is", "it", "me", "my", "of", "on", "or", "should", "that",
  "the", "this", "to", "we", "what", "when", "where", "which", "who", "why",
  "with", "you", "your", "our", "into", "make", "use", "want", "need",
]);

/** "Call Sheets" and "call sheet" are one thing to a reader; make them one string. */
function singular(word: string): string {
  return word.length > 4 && word.endsWith("s") && !word.endsWith("ss")
    ? word.slice(0, -1)
    : word;
}

function normalizedWords(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter(Boolean)
    .map(singular);
}

export function questionTerms(question: string): string[] {
  return Array.from(
    new Set(
      normalizedWords(question).filter(
        (word) => word.length > 1 && !STOPWORDS.has(word),
      ),
    ),
  );
}

/**
 * The guide entries a question is about, best first.
 *
 * A word in the entry's TITLE counts most, because the title is the page's
 * name and a producer asking about "rates" or "import" is naming a page. The
 * search terms, which the guide's authors chose to be found by, count next;
 * the body counts least. Two adjacent words that appear together in the title
 * or search terms ("call sheet", "day rate", "rate card") score as a phrase,
 * which is how "make a call sheet" finds Call Sheets ahead of every entry that
 * merely mentions a call.
 */
export function rankGuidanceTopics(
  question: string,
  topics: readonly GuidanceTopic[],
  limit = 3,
): GuidanceTopic[] {
  const terms = questionTerms(question);
  if (terms.length === 0) return [];
  const words = normalizedWords(question).filter((word) => !STOPWORDS.has(word));
  const bigrams = words.slice(1).map((word, index) => `${words[index]} ${word}`);

  const scored = topics.map((topic) => {
    const title = new Set(normalizedWords(topic.title));
    const strong = ` ${normalizedWords([topic.title, ...topic.searchTerms].join(" ")).join(" ")} `;
    const weak = ` ${normalizedWords(
      [topic.purpose, topic.placement, ...topic.workflow].join(" "),
    ).join(" ")} `;
    let score = 0;
    for (const term of terms) {
      if (title.has(term)) score += 5;
      else if (strong.includes(` ${term} `)) score += 3;
      else if (weak.includes(` ${term} `)) score += 1;
    }
    for (const bigram of bigrams) {
      if (strong.includes(` ${bigram} `)) score += 4;
    }
    return { topic, score };
  });

  return scored
    .filter((entry) => entry.score >= 3)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((entry) => entry.topic);
}

/** The snapshot as plain sentences, printing only what the viewer may see. */
export function workspaceFacts(snapshot: OnboardingSnapshot): string[] {
  const facts: string[] = [];
  const { counts, nextAction, estimatorRateSource } = snapshot;
  const counted: [number | null, string][] = [
    [counts.estimates, "estimates"],
    [counts.acceptedEstimates, "accepted estimates"],
    [counts.projects, "projects (not counting the example)"],
    [counts.callSheets, "call sheets"],
    [counts.invoices, "client invoices"],
    [counts.people, "contacts"],
    [counts.rateEntries, "priced rates"],
  ];
  const known = counted.filter(([value]) => value !== null);
  if (known.length > 0) {
    facts.push(
      `This workspace holds ${known.map(([value, noun]) => `${value} ${noun}`).join(", ")}.`,
    );
  }
  if (nextAction.tone !== "steady") {
    facts.push(
      `Its next step is "${nextAction.headline}"${nextAction.fact ? `: ${nextAction.fact}` : "."}`,
    );
  }
  if (counts.estimates !== null) {
    facts.push(
      estimatorRateSource.source === "rate_card"
        ? "The AI Estimator prices from this workspace's own rate card."
        : estimatorRateSource.source === "market_baseline"
          ? `The AI Estimator prices from the ${estimatorRateSource.homeMarket ?? "configured"} market baseline, not the workspace's own rates.`
          : "No rate source is chosen yet: the AI Estimator needs the workspace's own rates or an explicit market baseline before it prices.",
    );
  }
  if (snapshot.workedExample.present) {
    facts.push("A fictional example job is in the workspace for practice; none of it is real.");
  }
  return facts;
}

function topicBlock(topic: GuidanceTopic): string {
  return [
    `## ${topic.title} (page: ${topic.match[0] ?? topic.primaryAction.href})`,
    `Purpose: ${topic.purpose}`,
    `Where it sits: ${topic.placement}`,
    `How: ${topic.workflow.join(" ")}`,
    `Watch for: ${topic.warning}`,
    `Tip: ${topic.contextualTip}`,
  ].join("\n");
}

export const GUIDE_SYSTEM_PROMPT = [
  "You answer a producer's question about how to use Production Engine, a workspace for video production companies.",
  "Answer ONLY from the GUIDE entries and WORKSPACE facts supplied. If they do not cover the question, say so in one sentence and name the closest page from the entries.",
  "Write two to five short sentences in plain production vocabulary. Name pages by their titles. No URLs, no markdown, no lists, no headings.",
  "When a workspace fact makes the answer specific (a named estimate, a missing call sheet, which rates the estimator uses), use it.",
  "Never invent a button, a page, a number, or a record that is not in the supplied text.",
].join(" ");

export function buildGuideUserMessage(
  question: string,
  topics: readonly GuidanceTopic[],
  facts: readonly string[],
): string {
  return [
    `QUESTION: ${question}`,
    "",
    "GUIDE:",
    topics.length > 0 ? topics.map(topicBlock).join("\n\n") : "(no entry matched)",
    "",
    "WORKSPACE:",
    facts.length > 0 ? facts.join("\n") : "(nothing this viewer may see)",
  ].join("\n");
}

/** The links the page renders: the matched entries' own routes, never the model's. */
export function answerLinks(topics: readonly GuidanceTopic[]): { label: string; href: string }[] {
  return topics.map((topic) => ({
    label: topic.title,
    href: topic.match[0] ?? topic.primaryAction.href,
  }));
}

/** What the guide says, used as-is when there is no model answer. */
export function guideOnlyAnswer(topics: readonly GuidanceTopic[]): string {
  if (topics.length === 0) {
    return "The guide has no entry for that yet. Try the words on the page you mean, like estimate, call sheet, or invoice.";
  }
  const [best] = topics;
  return `${best.title}: ${best.purpose} ${best.workflow.join(" ")}`;
}
