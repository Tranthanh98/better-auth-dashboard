# Change: Redesign the dashboard UI

## Why

The current UI looks like a generic admin template, shows 4 to 5 users per screen, has a home page that answers few questions, and repeats button and input styles in about 50 places. People who fork it must edit dozens of files to change a color.

The approved mockup is flat and bright, with thin borders, square corners and a menu across the top.

## What Changes

- Replace the hand-written styles with shadcn/ui components that live in `client/`, driven by CSS variables.
- Add light and dark mode. The first visit follows the system setting; the choice is remembered in the browser.
- Add a `theme` option to `adminDashboard()`: `accent`, `logo`, `radius` and `defaultMode`.
- Replace the sidebar with a header and a top menu, and add quick search (`⌘K` / `Ctrl K`) for users, organizations and pages.
- Rebuild the home page: key figures, charts, sign-in methods, active sessions, new users, admin activity and a "Needs attention" list. All of it works without a new table.
- Make tables denser, with rows that open on click.
- Split the user page into tabs, and move ban, sign out and delete to a danger zone.
- Ask for confirmation before destructive actions. Banning also takes a reason.
- Show a banner with an exit when an admin opens the dashboard while impersonating.

No option changes meaning and no page is removed.

## Out of Scope

- Sign-in history, active users, retention and the world map: see `add-analytics`
- Dashboard roles, custom actions and custom pages
- Storing a reason for actions other than ban
- An impersonation banner inside the app itself, which the dashboard does not control

## Impact

- Affected specs: `dashboard-ui` (new), `dashboard-overview` (new)
- Affected code: all of `client/app`, `theme` option and overview endpoints in `packages/express-adapter/src/plugin/`, browser tests, README screenshots
- New client dependencies: the shadcn/ui components' own libraries (Radix UI, `cmdk`, `lucide-react`, `class-variance-authority`, `clsx`, `tailwind-merge`). No chart library
- Roadmap: brings "Logo, colors and dark mode" (0.5), "Sign-up chart" (0.4) and confirmations (0.3) forward
