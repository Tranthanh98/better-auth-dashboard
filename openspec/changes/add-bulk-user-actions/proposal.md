# Change: Bulk actions and CSV export for users (0.4)

## Why

After a wave of spam sign-ups, an admin has to open and ban every account one by one. Sending a list of users to a colleague or a spreadsheet needs database access.

## What Changes

- Select users in the list, on one or more pages, and ban, unban, sign out or delete them together (at most 100 at a time).
- Show the progress, allow stopping, and list every user for whom it failed, with the reason.
- Export the users that match the current search and filter as CSV, with their additional fields (at most 10,000).
- Record each user of a bulk action, and each export, in the audit log.

## Out of Scope

- "Select all 3,000 results": too easy to delete everyone by mistake
- Changing roles or fields of many users
- Importing users
- Bulk actions for organizations and members

## Impact

- Affected specs: `bulk-user-actions` (new)
- Affected code: users page, `user-endpoints.ts`, a shared CSV helper, audit log, README
- No migration, option or new dependency
