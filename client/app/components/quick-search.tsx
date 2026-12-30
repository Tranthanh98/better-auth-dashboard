import { useState } from "react";
import { useNavigate } from "react-router";
import {
  CommandDialog,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { Avatar } from "@/components/avatar";
import { useAccess } from "../contexts/auth-context";
import { fetchUsers, organizations } from "../lib/dashboard-api";
import { useDebounced, useQuery } from "../lib/hooks";

const LIMIT = 5;
const newestFirst = {
  limit: LIMIT,
  offset: 0,
  sortBy: "createdAt",
  sortDirection: "desc",
} as const;

/** Finds users, organizations and pages. */
export function QuickSearch({
  pages,
  onClose,
}: {
  pages: { name: string; href: string }[];
  onClose: () => void;
}) {
  const access = useAccess();
  const navigate = useNavigate();
  const [text, setText] = useState("");
  const search = useDebounced(text.trim(), 200);
  const { data, error, isLoading } = useQuery(search, async () => {
    if (!search) return { users: [], organizations: [] };
    const [users, orgs] = await Promise.all([
      access.canListUsers
        ? fetchUsers(access, { ...newestFirst, search })
        : { users: [] },
      access.organizations
        ? organizations.list({ ...newestFirst, search })
        : { organizations: [] },
    ]);
    return { users: users.users, organizations: orgs.organizations };
  });

  const open = (path: string) => {
    onClose();
    navigate(path);
  };
  const matchingPages = pages.filter((page) =>
    page.name.toLowerCase().includes(text.trim().toLowerCase())
  );
  const isPending = isLoading || search !== text.trim();
  const isEmpty =
    !isPending &&
    !matchingPages.length &&
    !data?.users.length &&
    !data?.organizations.length;

  return (
    <CommandDialog label="Search" onClose={onClose}>
      <CommandInput
        value={text}
        onValueChange={setText}
        placeholder="Search users, organizations and pages"
      />
      <CommandList>
        {error ? (
          <p role="alert" className="text-destructive px-3 py-6 text-center">
            {error}
          </p>
        ) : (
          isEmpty && (
            <p className="text-muted-foreground px-3 py-6 text-center">
              Nothing found
            </p>
          )
        )}
        {data && data.users.length > 0 && (
          <CommandGroup heading="Users">
            {data.users.map((user) => (
              <CommandItem
                key={user.id}
                value={`user:${user.id}`}
                onSelect={() => open(`/users/${encodeURIComponent(user.id)}`)}
              >
                <Avatar name={user.name || user.email} image={user.image} />
                <span className="min-w-0 truncate">
                  {user.name}{" "}
                  <span className="text-muted-foreground">{user.email}</span>
                </span>
              </CommandItem>
            ))}
          </CommandGroup>
        )}
        {data && data.organizations.length > 0 && (
          <CommandGroup heading="Organizations">
            {data.organizations.map((organization) => (
              <CommandItem
                key={organization.id}
                value={`organization:${organization.id}`}
                onSelect={() =>
                  open(`/organizations/${encodeURIComponent(organization.id)}`)
                }
              >
                <Avatar name={organization.name} image={organization.logo} />
                <span className="min-w-0 truncate">
                  {organization.name}{" "}
                  <span className="text-muted-foreground">{organization.slug}</span>
                </span>
              </CommandItem>
            ))}
          </CommandGroup>
        )}
        {matchingPages.length > 0 && (
          <CommandGroup heading="Pages">
            {matchingPages.map((page) => (
              <CommandItem
                key={page.href}
                value={`page:${page.href}`}
                onSelect={() => open(page.href)}
              >
                {page.name}
              </CommandItem>
            ))}
          </CommandGroup>
        )}
      </CommandList>
    </CommandDialog>
  );
}
