"use client";

/**
 * The authenticated application shell: role-filtered navigation, theme
 * controls, the synchronization indicator, user menu and service-worker
 * registration for installable offline use.
 */

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useTheme } from "next-themes";
import {
  ArrowUpRight,
  BarChart3,
  BookOpen,
  Building2,
  CalendarCheck,
  CalendarDays,
  ClipboardList,
  GraduationCap,
  KeyRound,
  Layers,
  LayoutDashboard,
  Lightbulb,
  LogOut,
  Menu,
  Monitor,
  Moon,
  Palette,
  ScrollText,
  Settings,
  Sun,
  UserCog,
  UserRound,
  Users,
  Wallet,
} from "lucide-react";
import { ROLE_LABELS, navigationFor } from "@/lib/domain/permissions";
import { useApp } from "@/lib/client/app-data";
import { ChangePasswordDialog } from "@/components/shell/change-password";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { Sheet, SheetContent, SheetHeader, SheetTrigger } from "@/components/ui/sheet";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "cn";
import { SyncStatus } from "./sync-status";

const NAV_ITEMS: Record<string, { label: string; icon: typeof LayoutDashboard }> = {
  dashboard: { label: "Dashboard", icon: LayoutDashboard },
  reasoning: { label: "Reasoning Engine", icon: Lightbulb },
  branches: { label: "Branches", icon: Building2 },
  students: { label: "Students", icon: Users },
  accounts: { label: "Student accounts", icon: KeyRound },
  academic: { label: "Academics", icon: GraduationCap },
  "academic-years": { label: "Academic years", icon: CalendarDays },
  progression: { label: "Promotion", icon: ArrowUpRight },
  library: { label: "Digital library", icon: BookOpen },
  portal: { label: "My portal", icon: LayoutDashboard },
  results: { label: "My results", icon: BarChart3 },
  account: { label: "Account settings", icon: UserRound },
  departments: { label: "Departments", icon: Layers },
  timetable: { label: "Timetable", icon: CalendarDays },
  attendance: { label: "Attendance", icon: CalendarCheck },
  exams: { label: "Exams & marks", icon: ClipboardList },
  fees: { label: "Fees", icon: Wallet },
  staff: { label: "Staff", icon: UserCog },
  reports: { label: "Reports", icon: BarChart3 },
  audit: { label: "Audit & sync", icon: ScrollText },
  settings: { label: "School settings", icon: Settings },
  appearance: { label: "Appearance", icon: Palette },
};

/** Switches every page in the app between the whole school and one branch.
 * Only appears when the actor actually has more than one branch to choose. */
function BranchSwitcher() {
  const { state, branchFilter, setBranchFilter } = useApp();
  const branches = state?.branches ?? [];
  if (branches.length < 2) return null;
  const selected = branches.find((item) => item.id === branchFilter);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button variant="outline" size="sm" aria-label="Switch branch">
            <Building2 className="size-4" />
            <span className="hidden max-w-40 truncate sm:inline">
              {selected ? selected.name : "Whole school"}
            </span>
          </Button>
        }
      />
      <DropdownMenuContent align="start" className="w-60">
        <DropdownMenuItem onClick={() => setBranchFilter(null)}>
          <Building2 /> Whole school
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        {branches.map((branch) => (
          <DropdownMenuItem key={branch.id} onClick={() => setBranchFilter(branch.id)}>
            <Building2 />
            <span className="flex-1 truncate">{branch.name}</span>
            {!branch.active ? <span className="text-xs text-muted-foreground">inactive</span> : null}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function useThemeMode() {
  const { theme, setTheme } = useTheme();
  const cycle = () => setTheme(theme === "light" ? "dark" : theme === "dark" ? "system" : "light");
  const icon = theme === "light" ? <Sun /> : theme === "dark" ? <Moon /> : <Monitor />;
  const label = theme === "light" ? "Light" : theme === "dark" ? "Dark" : "System";
  return { cycle, icon, label };
}

function BrandMark({ name, shortName, logo, color }: { name: string; shortName: string; logo?: string; color: string }) {
  return (
    <div className="flex min-w-0 items-center gap-2.5">
      {logo ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={logo} alt="" className="size-9 rounded-lg object-cover ring-1 ring-border" />
      ) : (
        <span
          className="grid size-9 shrink-0 place-items-center rounded-lg text-xs font-bold text-white"
          style={{ backgroundColor: color }}
        >
          {shortName.slice(0, 3).toUpperCase()}
        </span>
      )}
      <span className="min-w-0">
        <span className="block truncate text-sm font-semibold">{name}</span>
        <span className="block text-xs text-muted-foreground">School management</span>
      </span>
    </div>
  );
}

function NavLinks({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname();
  const { actor } = useApp();
  const allowed = navigationFor(actor.role);
  return (
    <nav className="flex flex-col gap-0.5 px-2">
      {allowed.map((key) => {
        const item = NAV_ITEMS[key];
        if (!item) return null;
        const href = `/${key}`;
        const active = pathname === href || pathname.startsWith(`${href}/`);
        const Icon = item.icon;
        return (
          <Link
            key={key}
            href={href}
            onClick={onNavigate}
            aria-current={active ? "page" : undefined}
            className={cn(
              "group relative flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm font-medium transition-all duration-200",
              active
                ? "bg-sidebar-accent text-sidebar-accent-foreground before:absolute before:inset-y-1.5 before:left-0 before:w-0.5 before:rounded-full before:bg-primary"
                : "text-sidebar-foreground/70 hover:translate-x-0.5 hover:bg-sidebar-accent/60 hover:text-sidebar-foreground",
            )}
          >
            <Icon
              className={cn(
                "size-4 shrink-0 transition-transform duration-200 group-hover:scale-110",
                active && "text-primary",
              )}
            />
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}

function ThemeToggle({ compact }: { compact?: boolean }) {
  const { cycle, icon, label } = useThemeMode();
  return (
    <Button variant="ghost" size="sm" onClick={cycle} aria-label={`Theme: ${label}. Click to change.`}>
      {icon}
      {!compact && <span className="hidden md:inline">{label}</span>}
    </Button>
  );
}

function useSignOut() {
  const router = useRouter();
  return async () => {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
    router.refresh();
  };
}

function UserMenu() {
  const { actor, state } = useApp();
  const [passwordOpen, setPasswordOpen] = useState(false);
  const signOut = useSignOut();
  const initials = actor.fullName
    .split(" ")
    .map((part) => part[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();
  return (
    <>
      <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button variant="ghost" size="sm" aria-label="Account menu">
            <span className="grid size-6 place-items-center rounded-full bg-primary/15 text-[10px] font-bold text-primary">
              {initials}
            </span>
            <span className="hidden max-w-36 truncate md:inline">{actor.fullName}</span>
          </Button>
        }
      />
      <DropdownMenuContent align="end" className="w-60">
        <DropdownMenuLabel>
          <span className="block truncate">{actor.fullName}</span>
          <span className="block truncate text-xs font-normal">{actor.email}</span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuLabel>
          {ROLE_LABELS[actor.role]} · {state?.school.name ?? "School"}
        </DropdownMenuLabel>
        <DropdownMenuItem onClick={() => setPasswordOpen(true)}>
          <KeyRound /> Change password
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => void signOut()}>
          <LogOut /> Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
      </DropdownMenu>
      <ChangePasswordDialog open={passwordOpen} onOpenChange={setPasswordOpen} />
    </>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const { state } = useApp();
  const [menuOpen, setMenuOpen] = useState(false);
  const signOut = useSignOut();
  const school = state?.school;

  useEffect(() => {
    // Register only in production: in dev the worker would cache-first
    // /_next/static and fight the dev server's hot reload.
    if (process.env.NODE_ENV !== "production") return;
    if (!("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/sw.js").catch(() => {
      // offline shell is a progressive enhancement; the app works without it
    });
  }, []);

  const brand = (
    <BrandMark
      name={school?.name ?? "SomaSchool"}
      shortName={school?.shortName ?? "SOMA"}
      logo={school?.logoDataUrl}
      color={school?.brandColor ?? "#0f766e"}
    />
  );

  return (
    <div className="flex min-h-svh w-full">
      <aside className="sticky top-0 hidden h-svh w-60 shrink-0 flex-col border-r bg-sidebar py-4 lg:flex print:hidden">
        <div className="px-4 pb-4">{brand}</div>
        <div className="flex-1 overflow-y-auto">
          <NavLinks />
        </div>
        <div className="mt-2 space-y-2 px-2">
          <Separator />
          <div className="flex items-center justify-between px-1 pt-1">
            <ThemeToggle />
            <Link href="/appearance" className="rounded-lg p-2 text-muted-foreground hover:bg-accent" aria-label="Appearance">
              <Palette className="size-4" />
            </Link>
          </div>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-40 flex h-14 items-center gap-2 border-b bg-background/95 px-3 backdrop-blur supports-[backdrop-filter]:bg-background/60 sm:px-4 print:hidden">
          <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
            <SheetTrigger
              render={
                <Button variant="ghost" size="icon" className="lg:hidden" aria-label="Open navigation">
                  <Menu />
                </Button>
              }
            />
            <SheetContent side="left" className="w-64 bg-sidebar">
              <SheetHeader>{brand}</SheetHeader>
              <div className="mt-2 flex-1 overflow-y-auto">
                <NavLinks onNavigate={() => setMenuOpen(false)} />
              </div>
              <div className="border-t pt-2">
                <Button
                  variant="ghost"
                  className="w-full justify-start gap-2.5"
                  onClick={() => {
                    setMenuOpen(false);
                    void signOut();
                  }}
                >
                  <LogOut className="size-4" /> Sign out
                </Button>
              </div>
            </SheetContent>
          </Sheet>
          <div className="min-w-0 flex-1 truncate text-sm font-medium lg:hidden">{school?.name ?? "SomaSchool"}</div>
          <div className="hidden lg:block" />
          <BranchSwitcher />
          <SyncStatus />
          <ThemeToggle compact />
          <Button variant="ghost" size="icon" aria-label="Sign out" onClick={() => void signOut()}>
            <LogOut className="size-4" />
          </Button>
          <UserMenu />
        </header>
        <main className="animate-fade-up flex-1 px-3 py-4 sm:px-6 sm:py-6">{children}</main>
      </div>
    </div>
  );
}
