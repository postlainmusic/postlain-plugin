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

## Repository label provisioning

The repository already has `bug`, `enhancement`, and `wontfix`. The remaining state labels must be created in GitHub before triage automation can apply the complete vocabulary:

- `needs-triage`
- `needs-info`
- `ready-for-agent`
- `ready-for-human`

Recommended descriptions:
- `needs-triage`: Maintainer evaluation required
- `needs-info`: Waiting for actionable information from the reporter
- `ready-for-agent`: Verified and ready for an AI agent
- `ready-for-human`: Requires human implementation or judgment

Do not silently substitute GitHub's default `question` or `help wanted` labels; they do not encode the same state-machine semantics.
