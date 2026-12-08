"use client";

import { useEffect, useMemo, useState } from "react";
import { mergeSearchMatches, prepareSearchCandidates, SEARCH_MATCH_THRESHOLD, type SearchCandidate, type SearchScores } from "./jev-contract";

/** Only pass searchable titles/descriptions, never complete records or bodies. */
export function useJevSearch(query: string, candidates: readonly SearchCandidate[]) {
  const normalized = query.trim();
  const payload = JSON.stringify(prepareSearchCandidates(candidates, normalized));
  const requestKey = `${normalized}\n${payload}`;
  const [result, setResult] = useState<{ key: string; scores: SearchScores } | null>(null);
  useEffect(() => {
    if (normalized.length < 2 || normalized.length > 300 || payload === "[]") return;
    const controller = new AbortController();
    let active = true;
    const timer = setTimeout(async () => {
      try {
        const response = await fetch("/api/app/search", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ query: normalized, candidates: JSON.parse(payload) }), signal: controller.signal,
        });
        if (!response.ok) return;
        const data = await response.json();
        const ids = new Set((JSON.parse(payload) as SearchCandidate[]).map(row => row.id));
        const scores: SearchScores = {};
        if (!data.scores || typeof data.scores !== "object" || Array.isArray(data.scores)) return;
        for (const [id, score] of Object.entries(data.scores)) {
          if (!ids.has(id) || typeof score !== "number" || !Number.isFinite(score) || score < 0 || score > 1) return;
          Object.defineProperty(scores, id, { value: score, enumerable: true });
        }
        if (active) setResult({ key: requestKey, scores });
      } catch { /* Literal results remain usable during failures and cancellation. */ }
    }, 400);
    return () => { active = false; clearTimeout(timer); controller.abort(); };
  }, [normalized, payload, requestKey]);

  return useMemo(() => {
    const scores = normalized && result?.key === requestKey ? result.scores : {};
    return {
      filter<T>(rows: readonly T[], id: (row: T) => string, literal: (row: T) => boolean): T[] {
        return mergeSearchMatches(rows, id, literal, scores);
      },
      matches(id: string, literal: boolean): boolean { return literal || (scores[id] ?? 0) >= SEARCH_MATCH_THRESHOLD; },
    };
  }, [normalized, requestKey, result]);
}
