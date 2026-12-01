# 0082. The design tokens live in the UI package, without a reference design system

- Status: Accepted
- Date: 2026-12-01
- Affects: docs/design-system, docs/rules/frontend.md, docs/README.md, packages/ui, .oxfmtrc.json

## Context

[0029](0029-vacation-design-system.md) imported a generated design system into `docs/design-system/` as the reference for the platform, and copied its tokens into `packages/ui/src/styles/globals.css`. The platform's screens are now built, and the reference had to be kept in step with `globals.css` by hand while its placeholder product name and reference markup no longer describe the product.

## Decision

- `docs/design-system/` is removed. The design tokens in `packages/ui/src/styles/globals.css` and their Tailwind colours are the only source of the visual language.
- Everything else in 0029 stays: components are built with Tailwind on top of `@leren/ui`, dark mode follows `data-theme="dark"`, and the fonts are Inter and JetBrains Mono.
- `docs/rules/frontend.md` states the platform's main layout sizes and sidebar breakpoints. The other sizes of the reference, such as a chat dock, are decided when such a screen is built.

## Consequences

- A token changes in one place, `globals.css`.
- New components follow the existing screens and the frontend rules instead of reference markup.
