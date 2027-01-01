# Triage label vocabulary

Use exactly one category label and exactly one state label on every triaged issue.

## Category labels

| Role | GitHub label | Meaning |
|---|---|---|
| bug | `bug` | Something is broken |
| enhancement | `enhancement` | New feature or improvement |

## State labels

| Role | GitHub label | Meaning |
|---|---|---|
| needs-triage | `needs-triage` | Maintainer evaluation required |
| needs-info | `needs-info` | Waiting for actionable reporter information |
| ready-for-agent | `ready-for-agent` | Fully specified and verified enough for an agent |
| ready-for-human | `ready-for-human` | Requires human judgment, access, or manual action |
| wontfix | `wontfix` | Will not be actioned |

## Transition rules

- New or unlabeled issues start at `needs-triage`.
- From `needs-triage`, move to exactly one of `needs-info`, `ready-for-agent`, `ready-for-human`, or `wontfix`.
- When the reporter answers a `needs-info` request, return it to `needs-triage`.
- Never leave multiple state labels on one issue.
- Keep exactly one category label. If the category is unclear, leave it for maintainer triage rather than guessing.
- `wontfix` is a state, not a category.

## Provisioning

- Existing labels `bug`, `enhancement`, and `wontfix` are reused.
- The four missing state labels are declared in `.github/labels.json`.
- `.github/workflows/sync-labels.yml` creates or updates those labels on pushes to `main` that touch the label manifest or sync workflow.
- The workflow requires only the repository-scoped `issues: write` permission of GitHub Actions' `GITHUB_TOKEN`. It does not require a personal access token or stored secret.
