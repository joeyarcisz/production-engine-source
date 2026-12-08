"use client";

import ProjectBotPanel, {
  type ProjectBotQuickPrompt,
} from "@/components/admin/ProjectBotPanel";

const prompts: ProjectBotQuickPrompt[] = [
  {
    label: "Lens package",
    prompt:
      "Recommend a lens package for a premium automotive commercial. Compare anamorphic vs spherical for this look and give me the trade-offs.",
  },
  {
    label: "Light an interview",
    prompt:
      "How would you light a high-end testimonial interview on a stage? Give me a fixture list and a starting ratio.",
  },
  {
    label: "Camera rates",
    prompt:
      "What do ARRI Alexa 35 and Sony VENICE 2 bodies rent for per day in my market, and what should I budget for a 3-day commercial camera package?",
  },
  {
    label: "AICP question",
    prompt:
      "Walk me through how the camera and lensing line items roll up in an AICP bid for a 2-day commercial.",
  },
];

export default function AskTheMachinePanel() {
  return (
    <ProjectBotPanel
      botName="Ask the Machine"
      roleLabel="Cinematography Consultant"
      capabilityBlurb="On-demand commercial cinematography brain: cameras and lenses, lighting and grip, color and post, AICP budgeting, crew rates, and rental economics. Cite-aware: it sources rate and vendor claims when the workspace knowledge base contains them."
      quickPrompts={prompts}
      apiEndpoint="/api/admin/cinematography-ask"
      placeholder="Ask about cameras, lenses, lighting, grip, color, rates, AICP..."
      condenseLongAssistantOutput
    />
  );
}
