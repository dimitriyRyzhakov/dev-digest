import type { AgentManifestInput, CiExportInput, CiFile, CiTrigger } from '@devdigest/shared';
import {
  AGENTS_DIR,
  MEMORY_PATH,
  RESULT_ARTIFACT,
  RESULT_FILE,
  RUNNER_PATH,
  SKILLS_DIR,
  SLUG_MAX_CHARS,
  WORKFLOW_PATH,
} from './constants.js';

/** What the export needs to know about an agent. */
export interface CiAgent {
  id: string;
  name: string;
  version: number;
  provider: NonNullable<AgentManifestInput['provider']>;
  model: string;
  systemPrompt: string;
  strategy: NonNullable<AgentManifestInput['strategy']>;
  ciFailOn: NonNullable<AgentManifestInput['ci_fail_on']>;
}

export interface CiSkill {
  id: string;
  name: string;
  body: string;
}

/** File-name-safe slug; `fallback` when the name has no Latin letters or digits. */
export function slugFor(name: string, fallback: string): string {
  const slug = name
    .slice(0, 200)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, SLUG_MAX_CHARS)
    .replace(/^-|-$/g, '');
  return slug || fallback;
}

/** Manifest file name for an agent that is not installed in the repository yet. */
export function manifestFileFor(agent: Pick<CiAgent, 'id' | 'name'>): string {
  return `${slugFor(agent.name, `agent-${agent.id.slice(0, 8)}`)}.yaml`;
}

/** The runner's manifest. Values are JSON-quoted, which is valid YAML. */
export function buildManifest(agent: CiAgent, skillSlugs: string[]): string {
  const manifest: AgentManifestInput = {
    name: agent.name,
    provider: agent.provider,
    model: agent.model,
    system_prompt: agent.systemPrompt,
    skills: skillSlugs,
    strategy: agent.strategy,
    ci_fail_on: agent.ciFailOn,
  };
  return Object.entries(manifest)
    .map(([key, value]) => `${key}: ${JSON.stringify(value)}\n`)
    .join('');
}

export function buildWorkflow(input: {
  triggers: CiTrigger[];
  postAs: CiExportInput['post_as'];
}): string {
  return `name: DevDigest review

on:
  pull_request:
    types: [${input.triggers.join(', ')}]

permissions:
  contents: read
  pull-requests: write

jobs:
  review:
    # Forks get no secrets, so their pull requests are not reviewed.
    if: github.event.pull_request.head.repo.full_name == github.repository
    runs-on: ubuntu-latest
    steps:
      # The reviewer comes from the default branch. The author of a pull request
      # controls its head and picks its base, so neither can be trusted.
      - uses: actions/checkout@v4
        with:
          ref: \${{ github.event.repository.default_branch }}
          persist-credentials: false
      - uses: actions/setup-node@v4
        with:
          node-version: 22
      - name: Review the pull request
        run: |
          if [ ! -f ${RUNNER_PATH} ]; then
            echo "::notice::DevDigest is not installed on the default branch yet, so there was no review."
            exit 0
          fi
          node ${RUNNER_PATH}
        env:
          OPENROUTER_API_KEY: \${{ secrets.OPENROUTER_API_KEY }}
          GITHUB_TOKEN: \${{ secrets.GITHUB_TOKEN }}
          PR_NUMBER: \${{ github.event.pull_request.number }}
          DEVDIGEST_POST_AS: ${input.postAs}
          DEVDIGEST_RESULT_PATH: \${{ runner.temp }}/${RESULT_FILE}
      - name: Upload the result
        if: always()
        uses: actions/upload-artifact@v4
        with:
          name: ${RESULT_ARTIFACT}
          path: \${{ runner.temp }}/${RESULT_FILE}
          overwrite: true
`;
}

/** Every file of the export, at its path in the target repository. */
export function buildFiles(input: {
  agent: CiAgent;
  manifestFile: string;
  skills: CiSkill[];
  runner: string;
  workflow: string;
}): CiFile[] {
  const slugs = new Set<string>();
  const skillFiles = input.skills.map((skill) => {
    const base = slugFor(skill.name, `skill-${skill.id.slice(0, 8)}`);
    let slug = base;
    for (let n = 2; slugs.has(slug); n++) slug = `${base}-${n}`;
    slugs.add(slug);
    return readOnly(`${SKILLS_DIR}/${slug}.md`, skill.body);
  });
  return [
    readOnly(`${AGENTS_DIR}/${input.manifestFile}`, buildManifest(input.agent, [...slugs])),
    ...skillFiles,
    readOnly(MEMORY_PATH, ''),
    readOnly(RUNNER_PATH, input.runner),
    { path: WORKFLOW_PATH, contents: input.workflow, editable: true },
  ];
}

function readOnly(path: string, contents: string): CiFile {
  return { path, contents, editable: false };
}

/** The first manifest among `names` that is not this agent's own file. */
export function foreignManifest(names: string[], ownFile: string): string | null {
  return names.find((name) => /\.ya?ml$/.test(name) && name !== ownFile) ?? null;
}
