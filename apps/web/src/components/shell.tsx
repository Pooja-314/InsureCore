"use client";
import { useQuery } from "@tanstack/react-query";
import { BarChart3, Bell, ClipboardCheck, FileText, Gavel, LayoutDashboard, LogOut, Moon, Package, ScrollText, Shield, ShieldCheck, Sun, Users, Wallet, Wrench } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { api, type Paged } from "@/lib/api";
import { useAuth, type Role } from "@/lib/auth";
import { label } from "@/lib/format";
import { cn } from "./ui";

const NAV: { href: string; label: string; icon: typeof Bell; roles: Role[] }[] = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard, roles: ["POLICYHOLDER", "AGENT", "UNDERWRITER", "CLAIMS_OFFICER", "FINANCE_OFFICER", "ADMIN"] },
  { href: "/customers", label: "Customers", icon: Users, roles: ["AGENT", "ADMIN"] },
  { href: "/quotes", label: "Quotes", icon: FileText, roles: ["POLICYHOLDER", "AGENT", "UNDERWRITER", "ADMIN"] },
  { href: "/policies", label: "Policies", icon: ShieldCheck, roles: ["POLICYHOLDER", "AGENT", "UNDERWRITER", "CLAIMS_OFFICER", "ADMIN"] },
  { href: "/underwriting", label: "Underwriting", icon: ClipboardCheck, roles: ["UNDERWRITER"] },
  { href: "/claims", label: "Claims", icon: Shield, roles: ["POLICYHOLDER", "AGENT", "CLAIMS_OFFICER", "FINANCE_OFFICER", "ADMIN"] },
  { href: "/appeals", label: "Appeals", icon: Gavel, roles: ["CLAIMS_OFFICER", "ADMIN"] },
  { href: "/settlements", label: "Settlements", icon: Wallet, roles: ["FINANCE_OFFICER"] },
  { href: "/reports", label: "Reports & analytics", icon: BarChart3, roles: ["UNDERWRITER", "CLAIMS_OFFICER", "FINANCE_OFFICER", "ADMIN"] },
  { href: "/admin/products", label: "Products & rules", icon: Package, roles: ["ADMIN"] },
  { href: "/admin/users", label: "Users & roles", icon: Users, roles: ["ADMIN"] },
  { href: "/admin/audit", label: "Audit & jobs", icon: ScrollText, roles: ["ADMIN"] },
];

export function Shell({ children }: { children: ReactNode }) {
  const { user, logout } = useAuth();
  const path = usePathname();
  const [dark, setDark] = useState(false);
  useEffect(() => { setDark(document.documentElement.classList.contains("dark")); }, []);
  const toggle = () => { const d = !dark; setDark(d); document.documentElement.classList.toggle("dark", d); try { localStorage.setItem("theme", d ? "dark" : "light"); } catch { /* storage unavailable */ } };
  const { data: notes } = useQuery({ queryKey: ["notifications"], queryFn: () => api<Paged<{ id: string; readAt: string | null }>>("/notifications?pageSize=50"), refetchInterval: 30_000 });
  const unread = notes?.data.filter((n) => !n.readAt).length ?? 0;
  if (!user) return null;

  return (
    <div className="flex min-h-screen">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded focus:bg-white focus:px-3 focus:py-2">Skip to content</a>
      <aside className="hidden w-64 shrink-0 flex-col border-r border-slate-200 bg-white lg:flex dark:border-slate-800 dark:bg-slate-900">
        <div className="flex h-16 items-center gap-2 border-b border-slate-100 px-5 dark:border-slate-800">
          <div className="grid size-8 place-items-center rounded-lg bg-brand-600 text-white"><ShieldCheck className="size-5" aria-hidden /></div>
          <div><p className="text-sm font-semibold leading-tight">InsureCore</p><p className="text-[11px] text-slate-500">Policy & claims platform</p></div>
        </div>
        <nav aria-label="Main" className="flex-1 space-y-0.5 p-3">
          {NAV.filter((n) => n.roles.includes(user.role)).map((n) => {
            const active = path === n.href || path.startsWith(`${n.href}/`);
            return <Link key={n.href} href={n.href} aria-current={active ? "page" : undefined} className={cn("flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition",
              active ? "bg-brand-50 text-brand-700 dark:bg-brand-700/20 dark:text-brand-100" : "text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800")}>
              <n.icon className="size-4" aria-hidden />{n.label}</Link>;
          })}
        </nav>
        <div className="border-t border-slate-100 p-4 text-xs text-slate-500 dark:border-slate-800"><Wrench className="mr-1 inline size-3" aria-hidden />Synthetic data · sandbox integrations</div>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-4 border-b border-slate-200 bg-white/80 px-4 backdrop-blur sm:px-8 dark:border-slate-800 dark:bg-slate-900/80">
          <nav aria-label="Mobile" className="flex gap-1 overflow-x-auto lg:hidden">
            {NAV.filter((n) => n.roles.includes(user.role)).map((n) => <Link key={n.href} href={n.href} className="rounded px-2 py-1 text-xs text-slate-600">{n.label}</Link>)}
          </nav>
          <div className="hidden text-sm text-slate-500 lg:block">{label(user.role)} workspace</div>
          <div className="flex items-center gap-2">
            <Link href="/notifications" className="relative rounded-lg p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800" aria-label={`Notifications, ${unread} unread`}>
              <Bell className="size-5" />{unread > 0 && <span className="absolute right-1 top-1 grid size-4 place-items-center rounded-full bg-red-500 text-[10px] font-semibold text-white">{unread}</span>}
            </Link>
            <button onClick={toggle} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800" aria-label="Toggle dark mode">{dark ? <Sun className="size-5" /> : <Moon className="size-5" />}</button>
            <div className="ml-2 hidden text-right sm:block"><p className="text-sm font-medium leading-tight">{user.fullName}</p><p className="text-xs text-slate-500">{user.email}</p></div>
            <button onClick={logout} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800" aria-label="Sign out"><LogOut className="size-5" /></button>
          </div>
        </header>
        <main id="main" className="mx-auto w-full max-w-7xl flex-1 p-4 sm:p-8">{children}</main>
      </div>
    </div>
  );
}
