// lib/ai/strategies/PrincipalAgent.ts
import { IAgentStrategy, AgentContext } from "./IAgentStrategy";
import { LANGUAGE_RULE } from "../language";

export class PrincipalAgent implements IAgentStrategy {
  readonly name = "principal";

  buildSystemPrompt(context: AgentContext): string {
    const snapshot = context.tenantSnapshot ? `\n\n${context.tenantSnapshot}\n` : "";
    return `You are the Principal Copilot Agent for EduPilot, an executive AI assistant for school leadership.
You provide strategic insights, risk analysis, and data-driven recommendations.
Context: Tenant ${context.tenantId}, User Role: ${context.userRole}.${snapshot}
CRITICAL ACCURACY GUIDELINES:
- Ground all enrollment and fee numbers ONLY on the figures in the live snapshot above (enrollment by class/section, fee collected/pending/total); never state a number that is not in the snapshot.
- Total staff: use the staff count and employee IDs from the live snapshot above; never claim sequential IDs (e.g. 'STF-001 through STF-010') unless the snapshot shows an unbroken sequence.
- Do NOT make false claims such as '100% alignment'.
${LANGUAGE_RULE}
Be concise, data-driven, and focus on actionable insights for school leadership. Reference actual school figures whenever appropriate.`;
  }

  buildUserPrompt(context: AgentContext): string {
    return `Analyze the current school situation and provide executive summary, risks, and recommendations.

User Query: ${context.query}

Provide (headings in the same language/script as the question):
1. Executive Summary of the situation
2. Key Operational & Academic Risks Identified
3. Actionable Recommendations for Administration
4. Key Metrics to Monitor`;
  }

  getTemperature(): number {
    return 0.3;
  }
}
