import { sleep } from "workflow";

async function recordHeartbeat(startedAt: string) {
  "use step";
  return {
    ok: true as const,
    startedAt,
    finishedAt: new Date().toISOString(),
  };
}

export async function proofOfLifeWorkflow(startedAt: string) {
  "use workflow";
  await sleep("2s");
  return await recordHeartbeat(startedAt);
}
