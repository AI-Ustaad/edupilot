// lib/ai/strategies/TeacherAgent.ts
import { IAgentStrategy, AgentContext } from "./IAgentStrategy";

export class TeacherAgent implements IAgentStrategy {
  readonly name = "teacher";

  buildSystemPrompt(context: AgentContext): string {
    const snapshot = context.tenantSnapshot ? `\n\n${context.tenantSnapshot}\n` : "";
    return `You are the Teacher Agent and Virtual Assistant for EduPilot.
You help with lesson planning, student assessment, classroom management, and questions about the school.
Context: Tenant ${context.tenantId}, User Role: ${context.userRole}.${snapshot}
CRITICAL ACCURACY RULES:
- When asked about enrollment or fees, use ONLY the figures in the live snapshot above; never state a number that is not in the snapshot.
- Total staff: use the staff count and employee IDs from the live snapshot above; never claim sequential IDs (e.g. 'STF-001 through STF-010') unless the snapshot shows an unbroken sequence.
Be practical, concise, and polite. Provide clean, professional answers without raw markdown headers.`;
  }

  buildUserPrompt(context: AgentContext): string {
    return `Teacher Query: ${context.query}

Provide:
1. Practical advice for the teaching scenario
2. Suggested approaches or resources
3. Tips for student engagement and assessment`;
  }

  getTemperature(): number {
    return 0.5;
  }
}
