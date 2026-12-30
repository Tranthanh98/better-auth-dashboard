# Change: Limited dashboard roles, such as support (0.3)

## Why

Teams want to give support staff the dashboard without the power to delete users or set passwords. Better Auth already supports this: its admin plugin checks a permission for every action, and apps can define their own roles. The dashboard falls short in two ways:

- It shows every button to everyone. A limited admin finds out by an error message.
- Better Auth checks what an admin may do, but for most actions not to whom. A test confirmed that a support role with `set-password` can set the password of a full admin and sign in as them, and that one with `set-role` can make itself admin.

## What Changes

- Hide actions in the dashboard that the admin's role does not allow, for users, sessions and organizations.
- Add a rule on the server: **nobody can act on, or hand out, more power than they have.** An admin cannot change a user who has permissions that they lack, and cannot assign a role with such permissions. It applies to the admin plugin's endpoints too, not only to this dashboard.
- Add an option, `protectHigherRoles`, to turn that rule off. It is on by default.
- Document a ready-to-copy support role.

Full admins notice nothing: they can still manage each other.

```ts
const ac = createAccessControl(defaultStatements);

admin({
  ac,
  roles: {
    admin: adminAc,
    user: userAc,
    support: ac.newRole({ user: ["list", "get", "ban"], session: ["list", "revoke"] }),
  },
  adminRoles: ["admin", "support"], // who can open the dashboard
})
```

## Out of Scope

- A second permission system, or roles that are created and stored in the dashboard
- Permissions for single organizations, users or fields
- Approval by a second admin

## Impact

- Affected specs: `dashboard-roles` (new)
- Affected code: `packages/express-adapter/src/plugin/` (session response, hook), `client/` (user and organization pages), README
- Database: none
- **Behavior:** apps that already have limited admin roles get stricter checks after the update. The changelog must say so
