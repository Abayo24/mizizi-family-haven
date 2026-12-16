import { Suspense, createContext, useContext, useEffect, useState, type FormEvent, type ReactNode } from "react";
import { useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { Link, useLocation, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import {
  Bell,
  BookOpen,
  CalendarDays,
  ChartNoAxesCombined,
  CheckSquare,
  ChevronDown,
  CircleDollarSign,
  FileText,
  HandHeart,
  LayoutDashboard,
  LoaderCircle,
  LogOut,
  Menu,
  Settings2,
  ShieldCheck,
  Sprout,
  UsersRound,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { supabase } from "@/integrations/supabase/client";
import {
  createOrganization,
  getMyProfile,
  listMyOrganizations,
  type MemberProfile,
  type OrganizationWorkspace,
} from "@/lib/workspace.functions";
import { cn } from "@/lib/utils";

type WorkspaceUser = { id: string; email: string | null };

type WorkspaceContextValue = {
  organization: OrganizationWorkspace;
  organizations: OrganizationWorkspace[];
  profile: MemberProfile | null;
  setActiveOrganizationId: (organizationId: string) => void;
};

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

const navigationSections: { label: string; items: { label: string; to: string; icon: LucideIcon }[] }[] = [
  {
    label: "Workspace",
    items: [
      { label: "Overview", to: "/dashboard", icon: LayoutDashboard },
      { label: "Members", to: "/members", icon: UsersRound },
      { label: "Contributions", to: "/contributions", icon: ChartNoAxesCombined },
      { label: "Welfare", to: "/welfare", icon: HandHeart },
      { label: "Finance", to: "/finance", icon: CircleDollarSign },
    ],
  },
  {
    label: "Family life",
    items: [
      { label: "Events", to: "/events", icon: CalendarDays },
      { label: "Tasks", to: "/tasks", icon: CheckSquare },
      { label: "Governance", to: "/governance", icon: ShieldCheck },
      { label: "Documents", to: "/documents", icon: FileText },
      { label: "Notifications", to: "/notifications", icon: Bell },
    ],
  },
];

export function useWorkspace() {
  const value = useContext(WorkspaceContext);
  if (!value) throw new Error("Workspace context is not available.");
  return value;
}

export function pageHead(title: string, description: string) {
  const fullTitle = `${title} | Mizizi`;
  return {
    meta: [
      { title: fullTitle },
      { name: "description", content: description },
      { property: "og:title", content: fullTitle },
      { property: "og:description", content: description },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  };
}

export function WorkspaceShell({ user, children }: { user: WorkspaceUser; children: ReactNode }) {
  return (
    <Suspense fallback={<WorkspaceLoading />}>
      <WorkspaceData user={user}>{children}</WorkspaceData>
    </Suspense>
  );
}

function WorkspaceLoading() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-canvas text-muted-foreground">
      <p className="flex items-center gap-2 text-sm"><LoaderCircle className="size-4 animate-spin" aria-hidden="true" /> Loading your family workspace</p>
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
  const [activeOrganizationId, setActiveOrganizationId] = useState<string | null>(null);

  useEffect(() => {
    const savedId = window.localStorage.getItem("mizizi.activeOrganization");
    const availableId = organizations.find((item) => item.id === savedId)?.id ?? organizations[0]?.id;
    if (availableId) setActiveOrganizationId(availableId);
  }, [organizations]);

  const chooseOrganization = (organizationId: string) => {
    setActiveOrganizationId(organizationId);
    window.localStorage.setItem("mizizi.activeOrganization", organizationId);
  };
  const activeOrganization = organizations.find((item) => item.id === activeOrganizationId) ?? organizations[0] ?? null;

  if (!activeOrganization) {
    return <OrganizationSetup user={user} onCreated={chooseOrganization} />;
  }

  return (
    <WorkspaceContext.Provider value={{ organization: activeOrganization, organizations, profile, setActiveOrganizationId: chooseOrganization }}>
      <WorkspaceFrame user={user} organization={activeOrganization} organizations={organizations} onOrganizationChange={chooseOrganization}>
        {children}
      </WorkspaceFrame>
    </WorkspaceContext.Provider>
  );
}

function WorkspaceFrame({
  user,
  organization,
  organizations,
  onOrganizationChange,
  children,
}: {
  user: WorkspaceUser;
  organization: OrganizationWorkspace;
  organizations: OrganizationWorkspace[];
  onOrganizationChange: (organizationId: string) => void;
  children: ReactNode;
}) {
  const location = useLocation();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [signOutError, setSignOutError] = useState("");
  const displayName = useWorkspace().profile?.display_name || user.email?.split("@")[0] || "Family leader";

  const handleSignOut = async () => {
    setSignOutError("");
    await queryClient.cancelQueries();
    queryClient.clear();
    const { error } = await supabase.auth.signOut();
    if (error) {
      setSignOutError("You could not be signed out. Please try again.");
      return;
    }
    window.localStorage.removeItem("mizizi.activeOrganization");
    await navigate({ to: "/auth", replace: true });
  };

  const nav = navigationSections.map((section) => (
    <div key={section.label} className="space-y-1">
      <p className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-wide text-sidebar-foreground/55">{section.label}</p>
      {section.items.map(({ label, to, icon: Icon }) => {
        const active = location.pathname === to;
        return (
          <Link
            key={to}
            to={to}
            className={cn(
              "flex min-h-10 items-center gap-3 rounded-md px-3 text-sm transition-colors",
              active ? "bg-sidebar-primary text-sidebar-primary-foreground" : "text-sidebar-foreground/80 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
            )}
          >
            <Icon className="size-4 shrink-0" aria-hidden="true" />
            <span>{label}</span>
          </Link>
        );
      })}
    </div>
  ));

  return (
    <div className="min-h-screen bg-canvas text-foreground">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col bg-sidebar px-4 py-5 text-sidebar-foreground lg:flex">
        <Link to="/dashboard" className="mb-8 flex items-center gap-3 px-2 text-sidebar-foreground">
          <span className="flex size-10 items-center justify-center rounded-md bg-sidebar-primary text-sidebar-primary-foreground"><Sprout className="size-5" aria-hidden="true" /></span>
          <span><span className="block text-lg font-semibold">Mizizi</span><span className="block text-xs text-sidebar-foreground/60">Family workspace</span></span>
        </Link>
        <div className="flex-1 space-y-6 overflow-y-auto">{nav}</div>
        <div className="mt-5 border-t border-sidebar-border pt-4">
          <p className="truncate px-3 text-sm font-medium">{displayName}</p>
          <p className="truncate px-3 pt-1 text-xs text-sidebar-foreground/60">{organization.roleName}</p>
          <Button type="button" variant="ghost" className="mt-3 w-full justify-start text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground" onClick={handleSignOut}>
            <LogOut aria-hidden="true" /> Sign out
          </Button>
          {signOutError ? <p role="alert" className="px-3 text-xs text-sidebar-primary">{signOutError}</p> : null}
        </div>
      </aside>

      <div className="lg:pl-64">
        <header className="sticky top-0 z-20 border-b border-border bg-canvas/95 px-4 py-3 backdrop-blur md:px-7">
          <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              <span className="flex size-9 shrink-0 items-center justify-center rounded-md bg-primary text-primary-foreground lg:hidden"><Sprout className="size-4" aria-hidden="true" /></span>
              <div className="min-w-0">
                <p className="truncate text-xs text-muted-foreground">Family workspace</p>
                <p className="truncate text-sm font-semibold">{organization.name}</p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Select value={organization.id} onValueChange={onOrganizationChange}>
                <SelectTrigger aria-label="Choose family workspace" className="h-9 w-[150px] bg-card sm:w-[210px]">
                  <SelectValue placeholder="Choose workspace" />
                </SelectTrigger>
                <SelectContent>
                  {organizations.map((item) => <SelectItem key={item.id} value={item.id}>{item.name}</SelectItem>)}
                </SelectContent>
              </Select>
              <Button type="button" variant="outline" size="icon" className="lg:hidden" aria-label="Sign out" title="Sign out" onClick={handleSignOut}><LogOut aria-hidden="true" /></Button>
              <span className="hidden size-9 items-center justify-center rounded-full bg-panel-pink text-sm font-semibold sm:flex" aria-label={`Signed in as ${displayName}`}>{displayName.slice(0, 1).toUpperCase()}</span>
            </div>
          </div>
        </header>
        <nav aria-label="Main navigation" className="overflow-x-auto border-b border-border bg-canvas px-3 py-2 lg:hidden">
          <div className="flex min-w-max gap-1">{navigationSections.flatMap((section) => section.items).map(({ label, to, icon: Icon }) => (
            <Link key={to} to={to} className={cn("flex min-h-9 items-center gap-2 rounded-md px-3 text-xs", location.pathname === to ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-accent hover:text-foreground")}>
              <Icon className="size-4" aria-hidden="true" />{label}
            </Link>
          ))}</div>
        </nav>
        <main className="mx-auto w-full max-w-[1440px] px-4 py-6 md:px-7 md:py-8">
          {signOutError ? <p role="alert" className="mb-4 text-sm text-destructive lg:hidden">{signOutError}</p> : null}
          {children}
        </main>
        <footer className="px-4 pb-6 text-center text-xs text-muted-foreground lg:hidden">Mizizi · {organization.roleName}</footer>
      </div>
    </div>
  );
}

function OrganizationSetup({ user, onCreated }: { user: WorkspaceUser; onCreated: (organizationId: string) => void }) {
  const createOrganizationFn = useServerFn(createOrganization);
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    setSaving(true);
    try {
      const result = await createOrganizationFn({ data: { name, slug } });
      onCreated(result.organizationId);
      await queryClient.invalidateQueries({ queryKey: ["workspace", "organizations", user.id] });
      await navigate({ to: "/dashboard", replace: true });
    } catch {
      setError("The family workspace could not be created. Check its address and try again.");
    } finally {
      setSaving(false);
    }
  };

  const updateName = (value: string) => {
    setName(value);
    setSlug(value.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60));
  };

  return (
    <main className="flex min-h-screen items-center justify-center bg-canvas px-4 py-10">
      <section className="w-full max-w-xl">
        <div className="mb-8 flex items-center gap-3"><span className="flex size-11 items-center justify-center rounded-md bg-primary text-primary-foreground"><Sprout className="size-5" aria-hidden="true" /></span><div><p className="text-xl font-semibold">Mizizi</p><p className="text-sm text-muted-foreground">Set up your family workspace</p></div></div>
        <div className="rounded-md border border-border bg-card p-5 shadow-sm sm:p-7">
          <p className="text-sm font-medium text-muted-foreground">Welcome{user.email ? `, ${user.email}` : ""}</p>
          <h1 className="mt-2 text-2xl font-semibold">Start with your family association</h1>
          <p className="mt-2 text-sm leading-6 text-muted-foreground">Create an isolated workspace for your family’s membership, contributions, events, and welfare activity.</p>
          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            <div className="space-y-2"><Label htmlFor="organization-name">Family association name</Label><Input id="organization-name" value={name} onChange={(event) => updateName(event.target.value)} minLength={2} maxLength={120} required placeholder="e.g. The Wanjiku Family Association" /></div>
            <div className="space-y-2"><Label htmlFor="organization-address">Workspace address</Label><Input id="organization-address" value={slug} onChange={(event) => setSlug(event.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "").slice(0, 60))} required placeholder="wanjiku-family" /><p className="text-xs text-muted-foreground">Lowercase letters, numbers, and hyphens.</p></div>
            {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
            <Button className="w-full" disabled={saving}>{saving ? <LoaderCircle className="animate-spin" aria-hidden="true" /> : <Sprout aria-hidden="true" />}{saving ? "Creating workspace" : "Create family workspace"}</Button>
          </form>
        </div>
        <p className="mt-4 text-center text-xs text-muted-foreground">Signed in as {user.email ?? "your account"}</p>
      </section>
    </main>
  );
}