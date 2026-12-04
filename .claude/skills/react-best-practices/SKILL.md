---
name: react-best-practices
description: Apply SOLID principles and React best practices when writing, refactoring or reviewing React code (components, hooks, data fetching, state, constants, tests, accessibility). Use when building or changing React components/hooks, or when the user asks to check React code against SOLID, best practices, clean code or maintainability.
---

# SOLID & React best practices

Two modes:
- **Writing / refactoring**: follow the rules below while you code, then run the checklist in §6.
- **Reviewing**: scope the files, check them against §1–§5 and report as in §7. Change nothing until the user asks.

Project rules in `CLAUDE.md` win over anything here. Read it first.

## 1. SOLID in React

**S: Single responsibility.** One reason to change per unit.
- A component either fetches/coordinates (container, page) or renders (presentational). Pages wire hooks to
  components; components get data through props or hooks, never call axios/fetch.
- Hooks own one concern: data for one resource, one piece of UI behaviour (`useDismiss`, `useNow`).
- Pure logic (formatting, grouping, validation) lives in plain functions in `lib/`, testable without React.
- Split a component when it passes ~150 lines, has several unrelated `useState` groups, or its JSX has
  several `step === …` style branches each rendering a large block: give each branch its own component.

**O: Open/closed.** Add behaviour without editing the core.
- Drive rendering from data/config maps (`{[CAP.TEMPERATURE]: {...}}`) instead of growing `if/else` chains.
- Prefer composition (`children`, render props, slots like `actions`, `footer`) over adding boolean props.
- Variants as one `variant` prop with a known set of values, not `isPrimary`, `isDanger`, `isGhost`.

**L: Liskov substitution.** Components that look alike behave alike.
- Wrappers around native elements accept and forward the native props (`...rest`, `ref`, `aria-*`,
  `disabled`, `type`). A `Button` must work wherever a `<button>` does.
- Keep prop contracts consistent across siblings: same name for the same thing (`onChange(value)`
  everywhere, not `onChange` in one and `onSelect`/`setValue` in another).

**I: Interface segregation.** Props are the interface: keep them small.
- Pass what the component needs (`name`, `online`), not a whole object it reads one field from, unless the
  object *is* the domain concept (`device` for a `DeviceCard`).
- More than ~7 props or many optional booleans means the component does too much: split it or compose.
- Hooks return only what callers use; don't leak the whole query object when `{data, isLoading}` is enough.

**D: Dependency inversion.** Depend on abstractions, not on transport details.
- Components → hooks (`hooks/`) → endpoints (`api/endpoints.js`) → axios client. Each layer only knows the
  one below. Swapping the backend or mocking it touches `api/`, not components.
- Hooks stay UI-agnostic (no toasts, no navigation): callers pass `onSuccess`/`onError`. That is what lets
  the v2 mobile app reuse them.
- Inject collaborators through props/context (e.g. `useToast()`), not module-level singletons a test cannot
  replace.

## 2. Constants and magic values
- Never compare against string literals for domain values: types, capabilities, statuses, steps, error
  codes, query keys. Use a frozen constants object: `Object.freeze({ FIND: 'find', ... })`.
- Shared constants live in `lib/` (`DEVICE_TYPE`, `CAP`) or next to their owner (`qk` in `hooks/keys.js`).
  A constant used by one file stays in that file until a second file needs it.
- Derive instead of duplicating: an order or index comes from one array (`STEPS.findIndex(...)`), not a
  second hand-written map.
- Leave alone: user-facing text, CSS class names, ARIA roles, and values tests assert as the wire format.

## 3. State and data
- Server state belongs in TanStack Query, not in `useState` copies. Never mirror query data into local
  state; derive it during render.
- Derive, don't store: anything computable from props/state is computed (with `useMemo` only if costly).
- Keep state as low as possible; lift it only to the nearest common parent that needs it.
- Use a reducer or an explicit state machine (`step` constants) when several `useState`s change together.
- Optimistic updates roll back on error; mutations with toasts run from a component that stays mounted.
- Query keys come from one factory (`qk`); update cache through shared helpers (`patchDeviceCache`).

## 4. Components and hooks
- Function components only. Named exports. One main component per file; small private helpers may share it.
- Follow the Rules of Hooks; hooks start with `use`; no hooks inside conditions or loops.
- `useEffect` only to sync with something outside React (sockets, timers, DOM). Not for derived state, not
  for reacting to events (handle those in the event handler). Always clean up subscriptions and timers.
- Complete dependency arrays. If one feels wrong, the code is wrong: move the function inside the effect,
  or use a ref for values that must not retrigger it.
- Stable, unique `key`s from data ids, never array indexes for lists that can reorder or change.
- `useMemo`/`useCallback`/`memo` only for measured cost or for referential stability a child or effect
  depends on. Not by default.
- No prop drilling past 2–3 levels: use composition first, context second.
- Early returns for loading/error/empty states keep the main JSX flat. Avoid nested ternaries in JSX.

## 5. UX, accessibility, styling, tests
- Every screen has loading (skeleton), empty, error and offline states.
- Real `<button>`, `<a>`, `<label>`; icon-only buttons have `aria-label`; 44×44 px targets; visible focus.
- Styling through design tokens / shared classes; no raw hex, avoid inline style objects for anything reused.
- Test behaviour through the UI (React Testing Library queries by role/label/text), not implementation
  details or internal state. Mock at the API boundary (`vi.mock('../api/endpoints')`).
- New logic in `lib/` gets unit tests; new hook behaviour gets a `renderHook` test.

## 6. Checklist before finishing a change
1. Each new/changed component and hook has one responsibility (§1 S).
2. No new domain string literals or duplicated maps (§2).
3. No server data copied into local state; no effect that only derives state (§3, §4).
4. Props are minimal and consistent with sibling components (§1 I, L).
5. Components don't import `api/` or axios directly (§1 D).
6. Loading/empty/error/offline states and a11y rules covered (§5).
7. Tests added or updated, and the project's check command passes (`make check` here).

## 7. Review report
1. **Summary**: scope, overall health, top 3 fixes.
2. **Findings table**, highest impact first:
   | # | Rule (e.g. SRP, DIP, magic value, effect misuse) | Severity | file:line | Problem | Suggested fix |
3. **Before/after sketches** for High findings.
4. **Deliberate exceptions**: places that break a rule for a good reason, and why.
5. **Next steps**: offer to apply fixes, safest high-impact first.

Severity: High = bug risk or a rule broken across many files (stale state, missing cleanup, components
calling the API, duplicated domain values). Medium = oversized components, prop bloat, misuse of effects.
Low = naming, minor memoization, style.

When applying fixes: one refactor at a time, keep behaviour identical, run the tests after each, and list
every changed file. Don't over-apply SOLID: an extra abstraction with one caller is a KISS violation.
