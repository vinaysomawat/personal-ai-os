# Personal OS design system

The shared implementation lives in `src/app/globals.css` and `src/components`. Use semantic tokens so screens follow the active light or dark theme automatically.

## Tokens

| Purpose | Tokens |
| --- | --- |
| Background and surfaces | `--bg`, `--card`, `--surface-2` |
| Borders | `--border`, `--border-strong` |
| Text | `--text-primary`, `--text-secondary`, `--text-tertiary` |
| Interaction | `--accent`, `--accent-soft`, `--on-accent` |
| Status | `--good`, `--warn`, `--risk` and their soft variants |
| Layout | `--grid-gap`, `--grid-gap-sm`, `--card-pad-lg/md/sm` (individual variables), `--modal-pad` |
| Controls | `--control-height`, `--control-radius` |

## Patterns

- **Page headers** — use `PageHeader` with a title, optional chips and a right-side action. Use `PageTabs` for tab navigation. Tabs wrap on narrow screens and share a baseline.
- **Surfaces** — use `Card` for titled sections and `StatCard` for a label, value and optional detail. Use responsive grids with the shared gap tokens.
- **Actions** — use `ui-button ui-button-primary` for the main action, `ui-button ui-button-secondary` for supporting actions and `ui-button ui-button-danger` for destructive confirmation. Buttons share a 32px minimum height. Keep icon-only actions labeled.
- **Forms** — use `ui-field` and `ui-field-label`. Modal forms can import `modalInputClass`, `modalSelectClass` and `modalLabelClass` from `Modal`. Show validation with `FieldError` and set `aria-invalid` on invalid inputs. Native selects share theme styling.
- **Dialogs** — use `Modal` and `ConfirmDialog`. Shared modal action classes use the same button variants.
- **Status** — use `DifficultyChip` for difficulty and `HeaderChip` for short status labels. Pair color with text.
- **Supporting content** — use `Disclosure` for optional detail and `EmptyState` for empty collections. Route loading screens use the shared skeleton primitives.
- **Accessibility** — preserve visible keyboard focus, meaningful labels and reduced-motion support. Keep interactive elements native where possible.

## Extending the system

Add reusable variants to the shared styles or components when a pattern recurs. Apply the variant to each relevant module and check both themes and narrow layouts. Module-specific charts and editors may retain their own layouts while using the shared tokens.
