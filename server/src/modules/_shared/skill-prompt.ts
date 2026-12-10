/**
 * Skill-body wrapping for prompts. Skills from untrusted external sources
 * (URL import / community) are delimiter-wrapped so their body cannot act as
 * injected instructions. Shared by the review executor and the eval runner so
 * both feed the model byte-identical skill text.
 */

const UNTRUSTED_SKILL_SOURCES: readonly string[] = ['imported_url', 'community'];

export interface PromptSkill {
  source: string;
  body: string;
}

export function skillBodyForPrompt(skill: PromptSkill): string {
  if (UNTRUSTED_SKILL_SOURCES.includes(skill.source)) {
    return `<untrusted source="skill:${skill.source}">\n${skill.body.replaceAll('</untrusted>', '<\\/untrusted>')}\n</untrusted>`;
  }
  return skill.body;
}
