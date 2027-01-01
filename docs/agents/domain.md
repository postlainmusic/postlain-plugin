# Domain documentation

## Layout

This repository uses a **single-context** domain layout:

- `/CONTEXT.md`: current domain vocabulary, core concepts, invariants, and system boundaries.
- `/docs/adr/`: accepted architectural decisions, one decision per ADR.
- `/docs/agents/domain.md`: these consumer rules.

There is no monorepo context map. Do not introduce `CONTEXT-MAP.md` or split contexts unless the repository becomes a genuine multi-package system with independently owned domains.

## Consumer rules

1. Read `CONTEXT.md` before making domain-level changes when it exists.
2. Read relevant accepted ADRs before changing an architectural boundary or reversing a prior decision.
3. Treat accepted ADRs as constraints. If a decision must change, write a superseding ADR rather than silently editing history.
4. Keep `CONTEXT.md` concise and current. It describes what the system is now, not a wish list.
5. Use exact domain terms consistently across code, tool names, schemas, tests, and docs.
6. If a required domain concept is not documented, inspect implementation and tests first; then document the verified concept as part of the change.
