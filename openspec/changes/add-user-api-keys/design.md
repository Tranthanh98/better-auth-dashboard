## Context

Checked in better-auth and @better-auth/api-key 1.7.32, with a small test project:
- The plugin has the ID `api-key` and supports several configurations. Keys are in the `apikey` table, in secondary storage, in both, or in a custom storage.
- **The plugin does not expose its configuration**, so the dashboard cannot know where keys are stored. Deleting only the table row would leave a cached key working.
- The plugin's list, update and delete endpoints handle every storage, and only act on keys of the session's user.
- Keys of a banned user still pass `verifyApiKey`.
- Expired keys are deleted by the plugin.

## Goals / Non-Goals

- Goals: stop a leaked key in a few clicks, with any storage, and never expose a key
- Non-Goals: a complete replacement of the user's own key settings

## Decisions

### 1. Call the plugin's own endpoints
The server calls `listApiKeys`, `updateApiKey` and `deleteApiKey` of the installed plugin, with an in-memory session that only contains the ID of the user being viewed. Nothing is stored and no cookie is sent. The plugin then checks that the key belongs to this user. This works with all four storage modes that were tested: database, several configurations, secondary storage, and secondary storage with database.

The session leaves out the ban, because the plugin refuses to delete keys for banned users, and that is when it is needed most.

- Alternative: read and write the `apikey` table. Rejected because disabled or deleted keys could keep working from secondary storage.

With several configurations, the plugin can cache a key for a configuration that does not own it, and refuses keys of a configuration that was removed. So for keys with a database row, the server also changes the row if the plugin refuses, and deletes cached copies. It then lists the keys again, and answers with 409 if the key did not change, for example because of a copy in a custom storage. It cannot detect such a copy when a database configuration comes first, which the docs warn about. The list of a user's keys in secondary storage is kept if it contains keys that are not in the database, because nothing else points to them.

### 2. Endpoints
- `GET /admin-dashboard/user/api-keys`
- `POST /admin-dashboard/user/disable-api-key`
- `POST /admin-dashboard/user/enable-api-key`
- `POST /admin-dashboard/user/delete-api-key`

Disabling and enabling are separate, because the audit log has one action per endpoint.

The list is a separate request, so a storage problem shows an error in this section and not on the whole user page. The server finds the key in the user's list first and takes its configuration from there, so the browser does not choose it.

### 3. Which data
Only ID, name, first characters, enabled, and the dates are sent. Never the hashed key, and not the metadata, which may contain private data. At most 500 keys are shown, newest first, with the total.

### 4. Which permission
Seeing keys needs `user: ["list"]`, like the rest of the page. Changing them needs `session: ["revoke"]`, because a key gives access like a session does. Support roles that can sign a user out can then also stop a leaked key. The guard for higher roles applies. Admins may change their own keys.

### 5. Disable or delete
Deleting asks for confirmation and cannot be undone. Disabling can be undone, so it has no dialog.

### 6. Audit log

| Action | Details |
| --- | --- |
| `user.disable-api-key` | name and first characters |
| `user.enable-api-key` | name and first characters |
| `user.delete-api-key` | name and first characters |

## Risks / Trade-offs

- **The plugin changes its endpoints** → tests run with the real plugin. If an endpoint is missing, the section shows an error and the rest of the page works
- **Apps that build their own first characters or turn them off** → the section shows the name only
- **UI size** → about 35 KB of the 250 KB budget is left; the build reports the increase

## Open Questions

- None
