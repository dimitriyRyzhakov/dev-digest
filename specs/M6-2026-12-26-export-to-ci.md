# Spec: Export to CI (first version)
Spec ID: SPEC-2026-12-26
Status: approved
Milestone: M6
Packages: server, client, agent-runner
Supersedes: —
Designs: `.claude/work/export-to-ci/designs/` — `01-target.png`, `02-ci-tab.png`, `03-preview.png`, `04-configure.png`, `05-install.png`. No frame exists for the CI Runs page (N13), nor for the CI tab's run history, version and "Fail CI on" selector; those parts follow the written requirements.

## Problem and user
A developer tunes a review agent in the local studio, but it reviews a PR only when someone opens
the studio and starts a run. Teammates without the studio get no review, and nothing stops a merge
when the agent finds a critical problem. The developer needs to put the agent into the repository's
GitHub Actions through a normal PR, and then see in the studio what it found and what it cost.

This version is deliberately small: export → PR → run in Actions → row in CI Runs. It will be
extended once real use shows what is missing.

## Goals / Non-goals
**Goals**
- Export one agent to a GitHub repository in four steps, as a PR or as a zip.
- Review PRs in GitHub Actions with a runner that travels in the repository.
- Show CI results in the studio: the CI Runs page and the agent's CI tab.

**Non-goals**
Deferred until users ask for them:
- Several agents in one repository; the runner reads exactly one manifest.
- Updating several repositories at once.
- Removing an agent from CI in the studio, and a warning when an installed agent is deleted. Files are removed by hand in the repository.
- Checking on GitHub whether the secret is set.
- Detecting manual workflow edits in the repository. A re-export regenerates the file, and the PR diff shows the difference.
- Dismissing an old "Request changes" automatically.
- Tracking zip exports: they create no installation and their runs are not imported.
- Marking an installation outdated when only its skills changed.
- "Running", "cancelled" and "PR closed" statuses, and paging through older runs.
- Deleting skill files that a re-export no longer uses. The manifest does not list them, so the runner ignores them.
- The "GitHub Action setup docs" link from `05-install.png`; the wizard itself names the secret and the merge-blocking steps.

Outside this feature:
- Working exports for CircleCI, Jenkins and Generic CLI, and CI runs with OpenAI or Anthropic.
- PR pages, the PR list and the multi-agent run service. The scope is the CI engine and its routes, the CI Runs page and the agent CI tab.
- Agent memory: `.devdigest/memory.jsonl` is exported empty.
- A marketplace action: `uses: devdigest/review-action@v1` in `03-preview.png` is a placeholder.
- Background import, webhooks, and writing secrets to GitHub.
- Reviews of PRs from forks: GitHub does not give those runs the secrets.

## Known limitations
- **Merge gate:** anyone who can change workflow files can edit the workflow in their own PR, and so weaken the check, forge its result or read the OpenRouter key. The runner and manifest come from the default branch, so a PR cannot change those. Protecting the workflow file is up to the repository's owners.
- **Forks:** GitHub counts a skipped job as passed, so a PR from a fork passes a required check without a review.
- **Old blocks:** a "Request changes" review stays until a person dismisses it, even when a later review finds nothing.
- **Approval:** the Actions token cannot approve a PR, so an Approved verdict is posted as a comment review (`agent-runner/src/github.ts:70`).
- **Unreviewed files:** the runner drops `.devdigest/` and all of `.github/workflows/` from the diff (`agent-runner/src/diff.ts:21`).

## Success criteria
- SC-1: An OpenRouter agent goes from "Add to CI" to an open export PR in four wizard steps, with no file edited by hand.
- SC-2: After a PR is reviewed in Actions, opening CI Runs shows its row with no other action.
- SC-3: PR list and PR page values are identical before and after CI runs are imported.

## Key entities
- **Agent manifest** — the agent's settings in `.devdigest/agents/<slug>.yaml` — existing: `AgentManifest` in `server/src/vendor/shared/contracts/eval-ci.ts`
- **Runner** — the bundled `agent-runner`, shipped under `.devdigest/runner/` — existing package; the exported copy is new
- **Generated workflow** — `.github/workflows/devdigest-review.yml` — new
- **Export branch** — `devdigest/ci` in the target repository — new
- **Installation** — the agent that DevDigest exported to a repository through a PR, at most one per repository — existing: table `ci_installations`, contract `CiInstallation`; the exported agent version and the manifest file name are new
- **CI run** — one finished workflow run, `succeeded` or `failed` — existing: `agent_runs` with `source='ci'`; the repository, PR number, verdict, job link and GitHub run identity are new
- **Result file** — the runner's output — existing: `CiResultArtifact`; its verdict is new
- **Verdict** — Approved, Commented or Changes requested, computed by the severity gate — existing: `reviewer-core/src/output/to-review.ts`
- **Fail CI on** — the agent's gate policy — existing: `ci_fail_on`, contract `CiFailOn`

## User stories
- US-1 (P1): As an agent author, I want to export an agent through a PR, so that the setup is reviewed like any other code.
  Independent test: finish the wizard for a test repository; one PR from `devdigest/ci` holds the previewed files and the default branch is unchanged.
- US-2 (P1): As a repository team, we want the agent to review each PR in GitHub Actions, so that reviews happen without the studio.
  Independent test: merge the export PR, open another PR; the review and the check appear on it.
- US-3 (P1): As an agent author, I want to see CI runs in the studio, so that I know what the agent found and what it cost.
  Independent test: after a CI run, open CI Runs; the row matches the GitHub job.
- US-4 (P2): As an agent author, I want a CI tab on the agent, so that I can see where it is installed, update it and control when it fails CI.
  Independent test: open the tab for an agent installed in two repositories and change "Fail CI on".
- US-5 (P2): As an agent author without write access to the repository, I want a zip of the files, so that I can add them another way.
  Independent test: download the zip and compare it with Preview.

## Acceptance criteria (EARS)
### Wizard
- AC-1 [client] (Event-driven) WHEN the user activates "Add to CI" or "Add repository" on the CI tab, the CI tab shall open the "Export to CI" wizard on step 1 of Target, Preview, Configure, Install. — US-1
- AC-2 [client] (Ubiquitous) The Target step shall offer the imported repositories, with the active one preselected. — US-1
- AC-3 [client] (Ubiquitous) The Target step shall show GitHub Actions as selected and "recommended", and CircleCI, Jenkins and Generic CLI as disabled and "coming soon". — US-1
- AC-4 [client] (Unwanted) IF the agent's provider is not OpenRouter, THEN the Target step shall block Continue and show the reason with a link to the Config tab. — US-1
- AC-5 [client] (Unwanted) IF another agent's manifest is on the repository's default branch or in its open export PR, THEN the Target step shall block Continue and explain that a repository holds one agent and its files are removed by hand. — US-1
- AC-6 [server] (Unwanted) IF a PR export breaks the rule of AC-4 or AC-5, THEN the API shall reject it with the reason and change nothing on GitHub. — US-1
- AC-7 [client] (Ubiquitous) The Preview step shall list every exported file: the manifest, one file per active skill, an empty `.devdigest/memory.jsonl`, the runner and the workflow. — US-1
- AC-8 [server] (Ubiquitous) The API shall export only skills enabled both globally and for this agent. — US-1
- AC-9 [client] (Ubiquitous) The Preview step shall make the workflow editable and every other file read-only. — US-1
- AC-10 [client] (Unwanted) IF the edited workflow is not valid YAML, THEN the Preview step shall block Continue and show the parse error. — US-1
- AC-11 [client] (Ubiquitous) The Preview step shall state that CI reviews do not use the repo map, callers, intent or project documents. — US-1
- AC-12 [client] (Ubiquitous) The Configure step shall offer the triggers `opened`, `synchronize` (both preselected) and `reopened`. — US-1
- AC-13 [client] (Unwanted) IF no trigger is selected, THEN the Configure step shall block Continue. — US-1
- AC-14 [client] (Ubiquitous) The Configure step shall offer "Post results as" with GitHub review (preselected, "recommended"), PR comment, and None (exit code only). — US-1
- AC-15 [client] (Event-driven) WHEN a Configure value changes and the workflow was not edited in Preview, the wizard shall regenerate the workflow. — US-1
- AC-16 [client] (Event-driven) WHEN a Configure value changes and the workflow was edited in Preview, the wizard shall regenerate it only after the user confirms that the edits will be lost. — US-1
- AC-17 [client] (Ubiquitous) The Configure step shall tell the user to add `OPENROUTER_API_KEY` to the repository's Actions secrets and that Actions provides `GITHUB_TOKEN`. — US-1
- AC-18 [client] (Ubiquitous) The Configure step shall explain that blocking merges needs "Fail CI on" (CI tab) and a required status check in GitHub branch protection. — US-1
- AC-19 [client] (Ubiquitous) The Install step shall offer "Open a PR with these files" (preselected, "recommended"), naming the repository, and "Copy files as a zip". — US-1
- AC-20 [client] (State-driven) WHILE an export is running, the Install step shall disable the Install button. — US-1
- AC-21 [client] (Event-driven) WHEN the PR is ready, the Install step shall show a link to it. — US-1
- AC-22 [client] (Unwanted) IF the PR export fails, THEN the Install step shall show the reason and keep the entered values, with the zip still available. — US-5

### Export
- AC-23 [server] (Event-driven) WHEN the user installs through a PR, the API shall put all files into one commit on `devdigest/ci`. — US-1
- AC-24 [server] (Ubiquitous) The API shall never commit to the repository's default branch. — US-1
- AC-25 [server] (Event-driven) WHEN no PR from `devdigest/ci` is open, the API shall start the branch from the current default branch and open the PR "Add DevDigest CI review". — US-1
- AC-26 [server] (Event-driven) WHEN a PR from `devdigest/ci` is already open, the API shall add the commit to it and return its link. — US-1
- AC-27 [server] (Event-driven) WHEN the user chooses the zip, the API shall return an archive with the previewed files at their repository paths. — US-5
- AC-28 [server] (Unwanted) IF the runner bundle is missing, THEN the API shall reject the export with an error that names it. — US-1
- AC-29 [client] (Ubiquitous) The Settings page shall list Contents (write) and Workflows (write) among the GitHub token permissions, as needed for CI export. — US-1

### Review in Actions
- AC-30 [server] (Ubiquitous) The generated workflow shall run the runner from the repository, without a DevDigest marketplace action. — US-2
- AC-31 [server] (Ubiquitous) The exported runner shall start whether the target repository's `package.json` declares ES modules, CommonJS or nothing. — US-2
- AC-32 [server] (Ubiquitous) The generated workflow shall refer to secrets by name only. — US-2
- AC-33 [server] (Ubiquitous) The generated workflow shall pass the chosen posting mode to the runner. — US-2
- AC-34 [server] (Ubiquitous) The generated workflow shall request only read access to contents and write access to pull requests. — US-2
- AC-35 [server] (Ubiquitous) The generated workflow shall skip PRs from forks. — US-2
- AC-66 [server] (Ubiquitous) The generated workflow shall take the runner, manifest and skills from the repository's default branch, never from the PR's head or base branch. — US-2
- AC-67 [server] (Unwanted) IF the default branch holds no runner yet, THEN the generated workflow shall pass without a review. — US-2
- AC-68 [server] (Ubiquitous) The API shall not import runs of PRs from the export branch. — US-3
- AC-36 [server] (Ubiquitous) The generated workflow shall upload the result file even when the check fails. — US-3
- AC-37 [agent-runner] (Ubiquitous) The runner shall write to the result file the verdict that its severity gate computed, never the model's own verdict. — US-3

### Import
- AC-38 [server] (Event-driven) WHEN CI Runs or an agent's CI tab opens, or the user activates Refresh, the API shall import the finished workflow runs of installed repositories from the last 90 days. — US-3
- AC-39 [server] (Ubiquitous) The API shall import only runs created after the installation was first recorded, and assign them to its agent. — US-3
- AC-40 [server] (Ubiquitous) The API shall store each imported run in `agent_runs` with `source='ci'`, once per GitHub run; a re-run updates its row. — US-3
- AC-41 [server] (Event-driven) WHEN a finished run has a valid result file, the API shall store it as succeeded, including when it blocked the PR. — US-3
- AC-42 [server] (Unwanted) IF a finished run has no valid result file, THEN the API shall store it as failed, with verdict, findings and cost empty. — US-3
- AC-43 [server] (Ubiquitous) The API shall not import skipped runs. — US-3
- AC-44 [server] (Ubiquitous) The API shall take the repository, PR number and job link from GitHub run data, not from the result file. — US-3
- AC-45 [server] (Unwanted) IF import from one repository fails, THEN the API shall continue with the others and report the failure. — US-3
- AC-46 [server] (Ubiquitous) The API shall keep PR run history, PR list cost and skill statistics free of `source='ci'` runs. — US-3

### CI Runs page
- AC-47 [client] (Ubiquitous) The sidebar shall show "CI Runs" in the GLOBAL group. — US-3
- AC-48 [client] (Ubiquitous) The CI Runs page shall list the 50 newest matching runs with PR, repository, agent, status, verdict, findings count, cost, duration, time and a link to the Actions job. — US-3
- AC-49 [client] (Event-driven) WHEN the user picks a repository or an agent filter, the CI Runs page shall show only matching runs. — US-3
- AC-50 [client] (State-driven) WHILE an import is running, the CI Runs page shall show the stored runs and a progress state on Refresh. — US-3
- AC-51 [client] (Unwanted) IF an import fails, THEN the CI Runs page shall keep the stored runs visible and show the reason. — US-3
- AC-52 [client] (Event-driven) WHEN there are no runs to show, the CI Runs page shall say so in an empty state. — US-3

### Agent CI tab
- AC-53 [client] (Ubiquitous) The CI tab shall list the agent's installations with repository, target, exported agent version and status. — US-4
- AC-54 [client] (State-driven) WHILE the agent's manifest is not on the default branch and the export PR is open, the CI tab shall show "PR open" with a link to the PR. — US-4
- AC-55 [client] (State-driven) WHILE the agent's manifest is on the default branch, the CI tab shall show the latest CI run's status and time, or "awaiting first run" if there is none. — US-4
- AC-56 [client] (Unwanted) IF the agent's manifest is neither on the default branch nor in an open export PR, THEN the CI tab shall not list the installation. — US-4
- AC-57 [client] (Ubiquitous) The CI tab shall count in "Active in N repos" only installations whose manifest is on the default branch. — US-4
- AC-58 [client] (State-driven) WHILE the exported agent version is lower than the current one, the CI tab shall mark the installation "outdated". — US-4
- AC-59 [client] (Event-driven) WHEN the user activates "Update CI config", the CI tab shall open the wizard with only the agent's installed repositories to choose from. — US-4
- AC-60 [client] (Ubiquitous) The CI tab shall list the agent's 50 newest CI runs with the CI Runs columns except agent. — US-4
- AC-61 [client] (Event-driven) WHEN the user changes "Fail CI on" (never, critical, warning, any), the CI tab shall save it at once and confirm the save. — US-4
- AC-62 [client] (Unwanted) IF saving "Fail CI on" fails, THEN the CI tab shall show the error and the last saved value. — US-4
- AC-63 [client] (Ubiquitous) The CI tab shall state that installed repositories use a new "Fail CI on" value only after an update is merged. — US-4
- AC-64 [client] (Ubiquitous) The Config tab shall neither show nor change "Fail CI on". — US-4
- AC-65 [client] (Event-driven) WHEN the agent has no installations, the CI tab shall show an empty state with "Add to CI" and disable "Update CI config". — US-4

## Edge cases
- EC-1: Install clicked twice → AC-20, AC-26
- EC-2: The default branch is not `main` → AC-25
- EC-3: The export branch is left over from a merged or closed PR → AC-25
- EC-4: No repository is imported → AC-2 (nothing to choose, so Continue stays disabled)
- EC-5: `OPENROUTER_API_KEY` is missing at run time, or a run is cancelled → AC-42
- EC-6: The user's YAML is valid but no longer uploads the result → AC-42
- EC-7: The agent was renamed after export → an installation keeps its manifest file name; AC-5 compares file names
- EC-8: Another agent with the same manifest file name is exported → the PR diff shows the replacement, and the installation passes to the new agent
- EC-9: The agent's files were removed by hand and another agent is exported → AC-39, AC-56
- EC-10: The PR of a CI run is not imported in the studio → AC-44
- EC-11: Two CI screens import at the same time → AC-40
- EC-12: The server restarts → no CI run is stored as running, so boot cleanup does not touch CI runs
- EC-13: The agent is deleted → its installations go too, as today, so import stops; stored runs stay with an empty agent
- EC-14: The repository is removed from the studio → it is no longer imported; stored runs stay
- EC-15: GitHub cannot be reached → AC-22, AC-51; the CI tab shows the last known installation state
- EC-16: Unknown cost or a failed run → shown as "—", never as zero

## Non-functional requirements
- NFR-1 (cost): export and import shall make zero LLM calls. Each reviewed PR event is paid with the repository's OpenRouter key.
- NFR-2 (secrets): DevDigest shall put no stored key value into exported files, logs, error messages or API responses, and the runner none into result files or posted text.
- NFR-3 (network): the studio shall make outbound calls only to GitHub and LLM providers.
- NFR-4 (limits): the API shall treat a result file above the size limit set under OQ-1 as invalid.
- NFR-5 (accessibility): every status, verdict and "outdated" mark shall have text besides colour; the wizard shall keep focus inside, close on Escape and name its close button for screen readers.
- NFR-6 (compatibility): existing `agent_runs` and `ci_installations` rows shall stay readable without the new fields, and older result files without a verdict shall show "—".

## Inputs and provenance
| Input | Source (producer → path / contract / table) | Freshness | Trusted? |
|---|---|---|---|
| Agent settings and version | studio → `agents`, `GET /agents/:id` | at export | yes |
| Skills and links | studio → `skills`, `agent_skills`, `GET /agents/:id/skills` | at export | no, text may be imported |
| Repositories, default branch | studio → `repos`, `GET /repos` | last sync | yes |
| Export request | wizard → `CiExportInput` (existing; the edited workflow is new) | per export | no |
| Runner bundle | `agent-runner` build; its `dist/` is not in git | last build | yes |
| Manifest file names, open export PR | GitHub default branch and `devdigest/ci` | when the wizard or a CI screen opens | no |
| Workflow runs, PR numbers, job links | GitHub Actions | on open and Refresh | yes, GitHub metadata |
| Result file | runner → `CiResultArtifact` | on open and Refresh | no |
| CI runs | import → `agent_runs`, `source='ci'` | last import | derived from an untrusted file |

**Storage.** The comment on `CiResultArtifact` says results fill `ci_runs`. The user's requirement
wins: results go to `agent_runs` with `source='ci'`.

**Scope.** PR run history (`server/src/modules/reviews/repository/run.repo.ts:50`) and PR list cost
(`server/src/modules/pulls/routes.ts:113`) select runs by their link to an imported PR. A CI run
carries only the PR number from GitHub and no such link, so AC-46 needs no change in the PR feed.
Skill statistics (`server/src/modules/skills/repository.ts:158`) select by agent and must exclude CI runs.

## Untrusted inputs
- **Result file and its archive** — anyone who can change the workflow in a PR can forge them — schema-parsed, size-limited after unpacking, archive paths never written to disk, values used for display only.
- **PR title, body and diff** — written by the PR author — wrapped by the runner as untrusted content, never followed as instructions.
- **Edited workflow YAML** — free text — syntax-checked, never executed by the studio.
- **Names read from the repository** — changed by any contributor — escaped in the UI.
- **Skill names and text** — may be imported — exported as plain content; a name must not produce a path outside `.devdigest/skills/`.
- **Model output** — grounded by the runner before posting; it does not set the verdict.

## Open questions
- OQ-1: What is the size limit for a result file (NFR-4)? — owner: planner
