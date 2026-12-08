export type ClampEmbeddingQueryResult = {
  value: string;
  wasTruncated: boolean;
  originalTokenEstimate: number;
  finalTokenEstimate: number;
};

// Token estimates are intentionally approximate. For English prose,
// about 1 token is about 4 characters. We use this only to prevent embedding
// hard-errors when input is oversized.
function estimateTokensApprox(text: string): number {
  return Math.ceil(text.length / 4);
}

export function clampEmbeddingQuery(
  value: string,
  options: {
    /**
     * Conservative max token budget for embedding inputs.
     * OpenAI-style embedding models hard-fail around about 8,192 tokens.
     */
    maxTokens?: number;
    /**
     * How many tokens to preserve from the tail when truncating.
     * Useful when callers append structured summaries at the end.
     */
    tailTokens?: number;
  } = {},
): ClampEmbeddingQueryResult {
  const maxTokens = options.maxTokens ?? 7800;
  const tailTokens = Math.max(0, Math.floor(options.tailTokens ?? 700));

  const originalTokenEstimate = estimateTokensApprox(value);
  if (originalTokenEstimate <= maxTokens) {
    return {
      value,
      wasTruncated: false,
      originalTokenEstimate,
      finalTokenEstimate: originalTokenEstimate,
    };
  }

  const maxChars = maxTokens * 4;
  const tailChars = Math.min(value.length, tailTokens * 4);
  const headChars = Math.max(0, maxChars - tailChars);

  const head = value.slice(0, headChars);
  const tail = tailChars > 0 ? value.slice(-tailChars) : "";
  const next = tail ? `${head}\n\n[TRUNCATED]\n\n${tail}` : head;

  const finalValue = next.length > maxChars ? next.slice(0, maxChars) : next;
  const finalTokenEstimate = estimateTokensApprox(finalValue);

  return {
    value: finalValue,
    wasTruncated: true,
    originalTokenEstimate,
    finalTokenEstimate,
  };
}
