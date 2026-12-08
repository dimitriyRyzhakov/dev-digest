# Retro: <slug | adhoc> · <YYYY-MM-DD>
Kind: <sdd | spec | plan | adhoc> · Sessions: <ids> · Metrics: retro-metrics.json
Verdict: <one line — did the run reach its goal, and at what cost>

## Summary
- Wall <t> · waiting on user <t> · agents <n> (<n> parallel groups) · fix rounds <n>
- Tokens Σ <total>: main <x> (<%>) · agents <y> (<%>)
- Top 3 findings: <finding → evidence>

## Agent timeline
| # | Agent | Model | Start | Wall / active | Σ tokens (peak ctx) | Cache hit | Resumes | Guard / err | Outcome |
|---|---|---|---|---|---|---|---|---|---|

```mermaid
gantt
  dateFormat HH:mm:ss
  axisFormat %H:%M
  section main
  <stage> :<start>, <end>
  section agents
  <agent> :<start>, <end>
```

## Per agent
### <agent type> (<agentId>)
- Went easily: <…>
- Difficulties: <guard / error / retry / resume, ×count, evidence>
- Duplicated: <what was read or done twice, by whom>
- Missed: <ID found later by <stage>>

## Duplication
| What | Who | Cost | Fix |
|---|---|---|---|

## Waste
| Source | Tokens Σ / time | Evidence |
|---|---|---|

## Missed
| ID | Found by | Should have been caught by | Why missed |
|---|---|---|---|

## Trend
<from the script: this run vs median of earlier runs of the same kind; note any earlier applied
proposal whose metric did not move>

## Proposals
| P | Target file | Change | Metric it should move | Evidence | Decision |
|---|---|---|---|---|---|

## Insight candidates
- <lesson for ./INSIGHTS.md, or "none">
