import { ExternalLink, LogOut, Search } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link, NavLink, Outlet, useLocation } from "react-router";
import { Avatar } from "@/components/avatar";
import { QuickSearch } from "@/components/quick-search";
import { RequireAdmin } from "@/components/require-admin";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useAccess, useAuth } from "../contexts/auth-context";
import { config } from "../lib/config";
import { getErrorMessage } from "../lib/hooks";
import { setMode, useMode, type Mode } from "../lib/theme";
import { isExternalHref } from "../lib/utils";

const isApple = /Mac|iPhone|iPad/.test(navigator.userAgent);

export default function DashboardLayout() {
  return (
    <RequireAdmin>
      <DashboardShell />
    </RequireAdmin>
  );
}

function Logo() {
  return config.theme?.logo ? (
    <img src={config.theme.logo} alt="" className="h-6 w-auto" />
  ) : (
    <svg aria-hidden viewBox="0 0 64 64" className="size-6">
      <path className="fill-foreground" d="M0 0h64v64H0z" />
      <circle className="fill-background" cx="32" cy="23.5" r="12" />
      <path className="fill-brand" d="M26 33.5h12l6 19H20z" />
    </svg>
  );
}

function ImpersonationBanner() {
  const { stopImpersonating } = useAuth();
  const { user } = useAccess();
  const [error, setError] = useState<string | null>(null);
  return (
    <div
      role="status"
      className="bg-foreground text-background flex flex-wrap items-center justify-center gap-x-4 gap-y-2 px-4 py-2"
    >
      <span>
        {error ?? (
          <>
            You are impersonating <strong>{user.email}</strong>.
          </>
        )}
      </span>
      <button
        type="button"
        onClick={() =>
          void stopImpersonating().catch((err) => setError(getErrorMessage(err)))
        }
        className="h-8 rounded-md border border-current px-3 font-medium"
      >
        Stop impersonating
      </button>
    </div>
  );
}

function AccountMenu() {
  const { logout } = useAuth();
  const { user } = useAccess();
  const mode = useMode();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label="Account menu"
        className="rounded-md border"
      >
        <Avatar
          name={user.name || user.email}
          image={user.image}
          className="size-8.5"
        />
      </DropdownMenuTrigger>
      <DropdownMenuContent>
        <div className="px-2.5 py-1.5">
          <p className="truncate font-medium">{user.name || "Admin"}</p>
          <p className="text-muted-foreground truncate">{user.email}</p>
        </div>
        <DropdownMenuSeparator />
        <DropdownMenuRadioGroup
          value={mode}
          onValueChange={(value) => setMode(value as Mode)}
        >
          <DropdownMenuRadioItem value="light">Light</DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="dark">Dark</DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="system">
            Same as system
          </DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => void logout()}>
          <LogOut aria-hidden />
          Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

const NAV_LINK_CLASS =
  "text-muted-foreground hover:text-foreground aria-[current=page]:border-brand aria-[current=page]:text-foreground flex h-11 items-center gap-1 border-b-2 border-transparent px-2.5 whitespace-nowrap focus-visible:-outline-offset-2 aria-[current=page]:font-medium";

function DashboardShell() {
  const { canViewAuditLog, isImpersonated, pages: customPages } = useAccess();
  const [isSearching, setIsSearching] = useState(false);
  const { pathname } = useLocation();
  const navRef = useRef<HTMLElement>(null);
  const builtInPages = [
    { name: "Overview", href: "/" },
    { name: "Users", href: "/users" },
    { name: "Organizations", href: "/organizations" },
    ...(canViewAuditLog ? [{ name: "Audit log", href: "/audit-log" }] : []),
  ];
  const searchablePages = [
    ...builtInPages,
    ...customPages
      .filter((entry) => entry.kind === "page")
      .map((entry) => ({
        name: entry.label,
        href: `/pages/${encodeURIComponent(entry.id)}`,
      })),
  ];

  // On small screens the open tab can be outside the visible part of the menu.
  useEffect(() => {
    const nav = navRef.current;
    const tab = nav?.querySelector("[aria-current=page]");
    if (!nav || !tab) return;
    const outer = nav.getBoundingClientRect();
    const inner = tab.getBoundingClientRect();
    if (inner.left < outer.left || inner.right > outer.right) {
      nav.scrollLeft +=
        inner.left - outer.left - (outer.width - inner.width) / 2;
    }
  }, [pathname]);

  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== "k" || !(event.metaKey || event.ctrlKey)) {
        return;
      }
      event.preventDefault();
      setIsSearching((isOpen) => !isOpen);
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, []);

  return (
    <>
      {isImpersonated && <ImpersonationBanner />}
      <header className="border-b">
        <div className="mx-auto flex max-w-[90rem] items-center gap-2 px-4 pt-3 sm:px-6">
          <Link
            to="/"
            className="mr-auto flex min-w-0 items-center gap-2.5 text-[15px] font-semibold"
          >
            <Logo />
            <span className="truncate">{config.title}</span>
          </Link>
          <Button
            variant="outline"
            onClick={() => setIsSearching(true)}
            aria-label="Search"
            aria-keyshortcuts="Meta+K Control+K"
            className="text-muted-foreground font-normal max-sm:w-9 max-sm:px-0"
          >
            <Search aria-hidden />
            <span className="max-sm:hidden">Search users, organizations</span>
            <kbd className="ml-4 font-mono text-xs max-sm:hidden">
              {isApple ? "⌘K" : "Ctrl K"}
            </kbd>
          </Button>
          <AccountMenu />
        </div>
        <nav
          ref={navRef}
          aria-label="Main"
          className="mx-auto flex max-w-[90rem] overflow-x-auto px-1.5 pt-1 sm:px-3.5"
        >
          {builtInPages.map((page) => (
            <NavLink
              key={page.href}
              to={page.href}
              end={page.href === "/"}
              className={NAV_LINK_CLASS}
            >
              {page.name}
            </NavLink>
          ))}
          {customPages.map((entry, index) => {
            if (entry.kind === "page") {
              return (
                <NavLink
                  key={`page:${entry.id}`}
                  to={`/pages/${encodeURIComponent(entry.id)}`}
                  className={NAV_LINK_CLASS}
                >
                  {entry.label}
                </NavLink>
              );
            }
            const isExternal = isExternalHref(entry.href);
            return (
              <a
                key={`link:${index}:${entry.href}`}
                href={entry.href}
                {...(isExternal && {
                  target: "_blank",
                  rel: "noopener noreferrer",
                })}
                className={NAV_LINK_CLASS}
              >
                {entry.label}
                {isExternal && (
                  <ExternalLink aria-hidden className="size-3.5 opacity-60" />
                )}
              </a>
            );
          })}
        </nav>
      </header>
      <main className="mx-auto max-w-[90rem] px-4 py-6 sm:px-6">
        <Outlet />
      </main>
      {isSearching && (
        <QuickSearch
          pages={searchablePages}
          onClose={() => setIsSearching(false)}
        />
      )}
    </>
  );
}
