import { Suspense, useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { useQuery, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { Link, useLocation, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import {
  Bell,
  CalendarDays,
  ChartNoAxesCombined,
  CheckSquare,
  CircleDollarSign,
  CircleUserRound,
  FileText,
  HandHeart,
  History,
  LayoutDashboard,
  LoaderCircle,
  LogOut,
  Menu,
  Settings2,
  ShieldCheck,
  Sprout,
  UserRound,
  UsersRound,
  WalletCards,
  type LucideIcon,
} from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { supabase } from "@/integrations/supabase/client";
import { countUnreadNotifications } from "@/lib/api/community.functions";
import {
  createOrganization,
  getMyProfile,
  listMyOrganizations,
  type OrganizationWorkspace,
} from "@/lib/api/workspace.functions";
import { errorMessage } from "@/lib/format";
import type { Permission } from "@/lib/permissions";
import { cn } from "@/lib/utils";
import { buildCan, useWorkspace, WorkspaceContext, type WorkspaceUser } from "./workspace-context";

export { pageHead } from "@/lib/seo";
export { useWorkspace } from "./workspace-context";

const ACTIVE_ORG_KEY = "mizizi.activeOrganization";

type NavItem = {
  label: string;
  to: string;
  icon: LucideIcon;
  requires?: Permission[];
  needsMember?: boolean;
  leadersOnly?: boolean;
};

const navigationSections: { label: string; items: NavItem[] }[] = [
  {
    label: "Workspace",
    items: [
      { label: "Overview", to: "/dashboard", icon: LayoutDashboard },
      { label: "My account", to: "/my", icon: WalletCards, needsMember: true },
      { label: "Members", to: "/members", icon: UsersRound },
      {
        label: "Contributions",
        to: "/contributions",
        icon: ChartNoAxesCombined,
        requires: ["contributions.manage", "finance.read", "payments.record"],
      },
      {
        label: "Finance",
        to: "/finance",
        icon: CircleDollarSign,
        requires: ["finance.read", "finance.manage", "payments.record", "payments.verify"],
      },
      {
        label: "Welfare",
        to: "/welfare",
        icon: HandHeart,
        requires: ["welfare.read", "welfare.review", "welfare.disburse"],
      },
    ],
  },
  {
    label: "Family life",
    items: [
      { label: "Events", to: "/events", icon: CalendarDays },
      { label: "Governance", to: "/governance", icon: ShieldCheck },
      { label: "Documents", to: "/documents", icon: FileText },
      { label: "Tasks", to: "/tasks", icon: CheckSquare, leadersOnly: true },
      { label: "Notifications", to: "/notifications", icon: Bell },
    ],
  },
  {
    label: "Administration",
    items: [
      { label: "Settings", to: "/settings", icon: Settings2, requires: ["settings.manage"] },
      { label: "Activity log", to: "/activity", icon: History, requires: ["audit.read"] },
    ],
  },
];

export function WorkspaceShell({ user, children }: { user: WorkspaceUser; children: ReactNode }) {
  return (
    <Suspense fallback={<FullPageMessage>Loading your family workspace</FullPageMessage>}>
      <WorkspaceData user={user}>{children}</WorkspaceData>
    </Suspense>
  );
}

export function FullPageMessage({ children }: { children: ReactNode }) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-canvas text-muted-foreground">
      <p className="flex items-center gap-2 text-sm" role="status">
        <LoaderCircle className="size-4 animate-spin" aria-hidden="true" /> {children}
      </p>
    </main>
  );
}

function WorkspaceData({ user, children }: { user: WorkspaceUser; children: ReactNode }) {
  const organizationsFn = useServerFn(listMyOrganizations);
  const profileFn = useServerFn(getMyProfile);
  const { data: organizations } = useSuspenseQuery({
    queryKey: ["workspace", "organizations", user.id],
    queryFn: () => organizationsFn(),
  });
  const { data: profile } = useSuspenseQuery({
    queryKey: ["workspace", "profile", user.id],
    queryFn: () => profileFn(),
  });
  const [activeOrganizationId, setActiveOrganizationId] = useState<string | null>(() =>
    typeof window === "undefined" ? null : window.localStorage.getItem(ACTIVE_ORG_KEY),
  );

  const chooseOrganization = (organizationId: string) => {
    setActiveOrganizationId(organizationId);
    window.localStorage.setItem(ACTIVE_ORG_KEY, organizationId);
  };
  const organization =
    organizations.find((item) => item.id === activeOrganizationId) ?? organizations[0] ?? null;

  const value = useMemo(
    () =>
      organization
        ? {
            user,
            organization,
            organizations,
            profile,
            setActiveOrganizationId: chooseOrganization,
            can: buildCan(organization.permissions),
            isLeader: organization.permissions.length > 0,
          }
        : null,
    [organization, organizations, profile, user],
  );

  if (!value) {
    return <OrganizationSetup user={user} onCreated={chooseOrganization} />;
  }

  return (
    <WorkspaceContext.Provider value={value}>
      <WorkspaceFrame>{children}</WorkspaceFrame>
    </WorkspaceContext.Provider>
  );
}

function useSignOut() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  return async () => {
    const { error } = await supabase.auth.signOut();
    if (error) {
      toast.error("You could not be signed out. Please try again.");
      return;
    }
    await queryClient.cancelQueries();
    queryClient.clear();
    window.localStorage.removeItem(ACTIVE_ORG_KEY);
    await navigate({ to: "/auth", replace: true });
  };
}

function useVisibleNavigation() {
  const { can, isLeader, organization } = useWorkspace();
  return navigationSections
    .map((section) => ({
      ...section,
      items: section.items.filter(
        (item) =>
          (!item.requires || can(...item.requires)) &&
          (!item.needsMember || organization.memberId) &&
          (!item.leadersOnly || isLeader),
      ),
    }))
    .filter((section) => section.items.length > 0);
}

function NavLinks({
  unread,
  onNavigate,
  dark,
}: {
  unread: number;
  onNavigate?: () => void;
  dark: boolean;
}) {
  const location = useLocation();
  const sections = useVisibleNavigation();
  return (
    <>
      {sections.map((section) => (
        <div key={section.label} className="space-y-1">
          <p
            className={cn(
              "px-3 pb-1 text-[11px] font-semibold uppercase tracking-wide",
              dark ? "text-sidebar-foreground/55" : "text-muted-foreground",
            )}
          >
            {section.label}
          </p>
          {section.items.map(({ label, to, icon: Icon }) => {
            const active = location.pathname === to || location.pathname.startsWith(`${to}/`);
            return (
              <Link
                key={to}
                to={to}
                onClick={onNavigate}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex min-h-10 items-center gap-3 rounded-md px-3 text-sm transition-colors",
                  dark
                    ? active
                      ? "bg-sidebar-primary text-sidebar-primary-foreground"
                      : "text-sidebar-foreground/80 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
                    : active
                      ? "bg-primary text-primary-foreground"
                      : "text-foreground/80 hover:bg-accent",
                )}
              >
                <Icon className="size-4 shrink-0" aria-hidden="true" />
                <span className="flex-1">{label}</span>
                {to === "/notifications" && unread > 0 ? (
                  <span
                    className="rounded-full bg-panel-pink px-1.5 text-[11px] font-semibold text-foreground"
                    aria-label={`${unread} unread`}
                  >
                    {unread > 99 ? "99+" : unread}
                  </span>
                ) : null}
              </Link>
            );
          })}
        </div>
      ))}
    </>
  );
}

function WorkspaceFrame({ children }: { children: ReactNode }) {
  const { user, organization, organizations, profile, setActiveOrganizationId } = useWorkspace();
  const queryClient = useQueryClient();
  const signOut = useSignOut();
  const [menuOpen, setMenuOpen] = useState(false);
  const unreadFn = useServerFn(countUnreadNotifications);
  const { data: unread = 0 } = useQuery({
    queryKey: ["org", organization.id, "notifications", "unread"],
    queryFn: () => unreadFn({ data: { organizationId: organization.id } }),
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
  });
  const displayName = profile?.display_name || user.email?.split("@")[0] || "Member";

  const switchOrganization = (organizationId: string) => {
    if (organizationId === organization.id) return;
    setActiveOrganizationId(organizationId);
    void queryClient.removeQueries({ queryKey: ["org"] });
  };

  return (
    <div className="min-h-screen bg-canvas text-foreground">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-md focus:bg-card focus:px-3 focus:py-2"
      >
        Skip to content
      </a>
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col bg-sidebar px-4 py-5 text-sidebar-foreground lg:flex">
        <Link to="/dashboard" className="mb-8 flex items-center gap-3 px-2 text-sidebar-foreground">
          <span className="flex size-10 items-center justify-center rounded-md bg-sidebar-primary text-sidebar-primary-foreground">
            <Sprout className="size-5" aria-hidden="true" />
          </span>
          <span>
            <span className="block text-lg font-semibold">Mizizi</span>
            <span className="block text-xs text-sidebar-foreground/60">Family workspace</span>
          </span>
        </Link>
        <nav aria-label="Main navigation" className="flex-1 space-y-6 overflow-y-auto">
          <NavLinks unread={unread} dark />
        </nav>
        <div className="mt-5 border-t border-sidebar-border pt-4">
          <p className="truncate px-3 text-sm font-medium">{displayName}</p>
          <p className="truncate px-3 pt-1 text-xs text-sidebar-foreground/60">
            {organization.roleName}
          </p>
        </div>
      </aside>

      <div className="lg:pl-64">
        <header className="sticky top-0 z-20 border-b border-border bg-canvas/95 px-4 py-3 backdrop-blur md:px-7">
          <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-2">
              <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
                <SheetTrigger asChild>
                  <Button
                    variant="outline"
                    size="icon"
                    className="lg:hidden"
                    aria-label="Open menu"
                  >
                    <Menu aria-hidden="true" />
                  </Button>
                </SheetTrigger>
                <SheetContent side="left" className="w-72 overflow-y-auto bg-canvas">
                  <SheetHeader>
                    <SheetTitle className="flex items-center gap-2">
                      <Sprout className="size-5 text-primary" aria-hidden="true" /> Mizizi
                    </SheetTitle>
                  </SheetHeader>
                  <nav aria-label="Main navigation" className="space-y-5 px-2 pb-6">
                    <NavLinks unread={unread} dark={false} onNavigate={() => setMenuOpen(false)} />
                  </nav>
                </SheetContent>
              </Sheet>
              <div className="min-w-0">
                <p className="truncate text-xs text-muted-foreground">Family workspace</p>
                <p className="truncate text-sm font-semibold">{organization.name}</p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Button
                asChild
                variant="ghost"
                size="icon"
                aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"}
                className="relative"
              >
                <Link to="/notifications">
                  <Bell aria-hidden="true" />
                  {unread > 0 ? (
                    <span
                      className="absolute right-1.5 top-1.5 size-2 rounded-full bg-destructive"
                      aria-hidden="true"
                    />
                  ) : null}
                </Link>
              </Button>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="outline"
                    className="h-9 gap-2 bg-card px-2 sm:px-3"
                    aria-label="Account and workspace menu"
                  >
                    <span className="flex size-6 items-center justify-center rounded-full bg-panel-pink text-xs font-semibold">
                      {displayName.slice(0, 1).toUpperCase()}
                    </span>
                    <span className="hidden max-w-[140px] truncate text-sm sm:inline">
                      {displayName}
                    </span>
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-64">
                  <DropdownMenuLabel className="font-normal">
                    <p className="truncate text-sm font-medium">{displayName}</p>
                    <p className="truncate text-xs text-muted-foreground">{user.email}</p>
                  </DropdownMenuLabel>
                  <DropdownMenuSeparator />
                  {organizations.length > 1 ? (
                    <>
                      <DropdownMenuLabel className="text-xs text-muted-foreground">
                        Switch workspace
                      </DropdownMenuLabel>
                      {organizations.map((item: OrganizationWorkspace) => (
                        <DropdownMenuItem
                          key={item.id}
                          onSelect={() => switchOrganization(item.id)}
                        >
                          <span className="flex-1 truncate">{item.name}</span>
                          {item.id === organization.id ? (
                            <span className="text-xs text-muted-foreground">Current</span>
                          ) : null}
                        </DropdownMenuItem>
                      ))}
                      <DropdownMenuSeparator />
                    </>
                  ) : null}
                  <DropdownMenuItem asChild>
                    <Link to="/profile">
                      <UserRound aria-hidden="true" /> Profile and security
                    </Link>
                  </DropdownMenuItem>
                  <DropdownMenuItem asChild>
                    <Link to="/new-workspace">
                      <Sprout aria-hidden="true" /> Create another workspace
                    </Link>
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onSelect={() => void signOut()}>
                    <LogOut aria-hidden="true" /> Sign out
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </div>
        </header>
        <main id="main" className="mx-auto w-full max-w-[1440px] px-4 py-6 md:px-7 md:py-8">
          <Suspense fallback={<PageLoading />}>{children}</Suspense>
        </main>
      </div>
    </div>
  );
}

function PageLoading() {
  return (
    <div
      className="flex min-h-[40vh] items-center justify-center text-sm text-muted-foreground"
      role="status"
    >
      <LoaderCircle className="mr-2 size-4 animate-spin" aria-hidden="true" /> Loading
    </div>
  );
}

export function OrganizationSetup({
  user,
  onCreated,
  standalone = true,
}: {
  user: WorkspaceUser;
  onCreated: (organizationId: string) => void;
  standalone?: boolean;
}) {
  const createOrganizationFn = useServerFn(createOrganization);
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const signOut = useSignOutStandalone();
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [slugTouched, setSlugTouched] = useState(false);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!slugTouched) {
      setSlug(
        name
          .toLowerCase()
          .trim()
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/^-|-$/g, "")
          .slice(0, 60),
      );
    }
  }, [name, slugTouched]);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    setSaving(true);
    try {
      const result = await createOrganizationFn({ data: { name, slug } });
      window.localStorage.setItem(ACTIVE_ORG_KEY, result.organizationId);
      onCreated(result.organizationId);
      await queryClient.invalidateQueries({ queryKey: ["workspace", "organizations", user.id] });
      toast.success("Your family workspace is ready.");
      await navigate({ to: "/dashboard", replace: true });
    } catch (caught) {
      setError(errorMessage(caught, "The family workspace could not be created."));
    } finally {
      setSaving(false);
    }
  };

  return (
    <main
      className={cn(
        "flex items-center justify-center bg-canvas px-4 py-10",
        standalone && "min-h-screen",
      )}
    >
      <section className="w-full max-w-xl">
        {standalone ? (
          <div className="mb-8 flex items-center gap-3">
            <span className="flex size-11 items-center justify-center rounded-md bg-primary text-primary-foreground">
              <Sprout className="size-5" aria-hidden="true" />
            </span>
            <div>
              <p className="text-xl font-semibold">Mizizi</p>
              <p className="text-sm text-muted-foreground">Set up your family workspace</p>
            </div>
          </div>
        ) : null}
        <div className="rounded-md border border-border bg-card p-5 shadow-sm sm:p-7">
          <h1 className="text-2xl font-semibold">Start a family association workspace</h1>
          <p className="mt-2 text-sm leading-6 text-muted-foreground">
            Create a private workspace for your family’s members, contributions, welfare and
            decisions. You will be its chairperson and can invite others.
          </p>
          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            <div className="space-y-2">
              <Label htmlFor="organization-name">Family association name</Label>
              <Input
                id="organization-name"
                value={name}
                onChange={(event) => setName(event.target.value)}
                minLength={2}
                maxLength={120}
                required
                placeholder="e.g. The Wanjiku Family Association"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="organization-address">Workspace address</Label>
              <Input
                id="organization-address"
                value={slug}
                onChange={(event) => {
                  setSlugTouched(true);
                  setSlug(
                    event.target.value
                      .toLowerCase()
                      .replace(/[^a-z0-9-]/g, "")
                      .slice(0, 60),
                  );
                }}
                required
                minLength={2}
                pattern="[a-z0-9]+(-[a-z0-9]+)*"
                placeholder="wanjiku-family"
              />
              <p className="text-xs text-muted-foreground">
                A unique short name using lowercase letters, numbers and hyphens.
              </p>
            </div>
            {error ? (
              <p
                role="alert"
                className="rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive"
              >
                {error}
              </p>
            ) : null}
            <Button className="w-full" disabled={saving}>
              {saving ? (
                <LoaderCircle className="animate-spin" aria-hidden="true" />
              ) : (
                <Sprout aria-hidden="true" />
              )}
              {saving ? "Creating workspace" : "Create family workspace"}
            </Button>
          </form>
          <div className="mt-6 rounded-md bg-muted p-4 text-sm text-muted-foreground">
            <p className="flex items-center gap-2 font-medium text-foreground">
              <CircleUserRound className="size-4" aria-hidden="true" /> Joining an existing family?
            </p>
            <p className="mt-1">
              Ask one of its leaders for an invitation link and open it while signed in as{" "}
              {user.email ?? "this account"}.
            </p>
          </div>
        </div>
        {standalone ? (
          <p className="mt-4 text-center text-xs text-muted-foreground">
            Signed in as {user.email ?? "your account"} ·{" "}
            <button
              type="button"
              className="underline underline-offset-4"
              onClick={() => void signOut()}
            >
              Sign out
            </button>
          </p>
        ) : null}
      </section>
    </main>
  );
}

function useSignOutStandalone() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  return async () => {
    await supabase.auth.signOut();
    queryClient.clear();
    await navigate({ to: "/auth", replace: true });
  };
}
