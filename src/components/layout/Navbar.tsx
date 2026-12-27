"use client";

import { useState } from "react";
import { useAppContext } from "@/context/AppContext";
import { Button } from "@/components/ui/button";
import {
  Globe,
  User,
  LayoutDashboard,
  LogOut,
  Loader2,
  Moon,
  Sun,
  Settings,
  ShieldAlert,
  Home,
  CalendarCheck,
  Grid2X2,
  Wallet,
} from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import Link from "next/link";
import Image from "next/image";
import { useRouter, usePathname } from "next/navigation";
import EditProfileDialog from "@/components/dashboard/EditProfileDialog";
import NotificationBell from "@/components/notifications/NotificationBell";

export default function Navbar() {
  const { user, loading, language, setLanguage, theme, setTheme, t, logout } = useAppContext();
  const router = useRouter();
  const path = usePathname();
  const ur = language === "ur";
  const tr = (en:string,u:string) => ur ? u : en;
  const [settingsOpen, setSettingsOpen] = useState(false);

  const handleLogout = async () => {
    await logout();
    router.push("/");
  };

  return (
    <>
    <nav className="sticky top-0 z-50 w-full glass-dark py-3 px-4 md:px-8 flex items-center justify-between">
      <div className="flex items-center justify-start gap-8">
        <Link
          href={user ? "/dashboard" : "/"}
          className="flex items-center justify-start gap-1.5 text-xl sm:text-2xl font-bold tracking-tighter text-foreground"
        >
          <Image
            src="/fixcub-logo.png"
            alt="FixCub logo"
            width={2170}
            height={725}
            priority
            className="h-10 w-auto max-w-[116px] sm:max-w-[150px] object-contain dark:bg-white dark:rounded-lg"
          />
        </Link>
        <div className="hidden md:flex items-center gap-4">
          {user && (
            <>
              <Link
                href={user.role === "superadmin" ? "/admin" : "/dashboard"}
                className="text-sm font-medium text-foreground/80 hover:text-foreground transition-colors"
              >
                {t.dashboard}
              </Link>
              {user.role === "user" && <Link href="/home" className="text-sm font-medium text-foreground/80 hover:text-foreground transition-colors">{tr("My Home","میرا گھر")}</Link>}
              {user.role === "superadmin" && (
                <Link
                  href="/admin"
                  className="text-sm font-medium text-foreground/80 hover:text-foreground transition-colors flex items-center gap-1.5"
                >
                  <ShieldAlert className="h-3.5 w-3.5" />
                  {t.admin}
                </Link>
              )}
            </>
          )}
        </div>
      </div>

      <div className="flex items-center gap-1 md:gap-2">
        {loading && <Loader2 className="h-4 w-4 animate-spin text-accent/50" />}
        <Button
          variant="ghost"
          size="icon"
          className={user?"":"hidden sm:inline-flex"}
          onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
          aria-label={theme === "dark" ? t.lightMode : t.darkMode}
        >
          {theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
        </Button>
        <div dir="ltr" className="flex items-center rounded-full border border-border bg-secondary/50 p-0.5" aria-label="Language">
          <button type="button" aria-pressed={!ur} aria-label="English" onClick={()=>setLanguage("en")} className={`rounded-full px-2 py-1.5 text-xs font-bold ${!ur?"bg-primary text-primary-foreground":"text-primary"}`}>EN</button>
          <button type="button" aria-pressed={ur} aria-label="Urdu" onClick={()=>setLanguage("ur")} className={`rounded-full px-2 py-1.5 text-xs font-bold ${ur?"bg-primary text-primary-foreground":"text-primary"}`}>اردو</button>
        </div>

        {user ? (
          <>
            <NotificationBell />
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  className="rounded-full bg-accent/20 border border-accent/20 overflow-hidden"
                >
                  <User className="h-5 w-5 text-accent-foreground" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-64 glass border-accent/20">
                <DropdownMenuLabel className="flex flex-col gap-0.5">
                  <span className="text-sm font-bold truncate">{user.full_name}</span>
                  <span className="text-xs font-normal text-foreground/60 truncate">
                    {user.email || user.phone}
                  </span>
                  <span className="text-[10px] uppercase tracking-wider text-accent mt-1">{user.role}</span>
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem asChild>
                  <Link href={user.role === "superadmin" ? "/admin" : "/dashboard"}>
                    <LayoutDashboard className="h-4 w-4 mr-2" />
                    {t.dashboard}
                  </Link>
                </DropdownMenuItem>
                {user.role === "user" && <DropdownMenuItem asChild><Link href="/home"><Home className="h-4 w-4 mr-2" /> {tr("My Home","میرا گھر")}</Link></DropdownMenuItem>}
                <DropdownMenuItem onSelect={(e) => { e.preventDefault(); setSettingsOpen(true); }}>
                  <Settings className="h-4 w-4 mr-2" />
                  {tr("Settings","ترتیبات")}
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onClick={handleLogout}
                  className="text-destructive focus:text-destructive cursor-pointer"
                >
                  <LogOut className="h-4 w-4 mr-2" />
                  {t.logout}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <EditProfileDialog open={settingsOpen} onOpenChange={setSettingsOpen} />
          </>
        ) : !loading ? (
          <div className="flex items-center gap-2 ml-1">
            <Button asChild variant="ghost" size="sm" className="flex px-2">
              <Link href="/auth?mode=login">{t.login}</Link>
            </Button>
            <Button asChild size="sm" className="bg-accent text-accent-foreground hover:bg-accent/90 px-2">
              <Link href="/auth?mode=signup">{t.signUp}</Link>
            </Button>
          </div>
        ) : null}
      </div>
    </nav>
    {user && user.role!=="superadmin" && (path==="/dashboard"||path==="/home")&&<nav aria-label="Mobile navigation" className="md:hidden fixed bottom-0 z-40 inset-x-0 border-t border-border bg-card px-2 pt-2 pb-[max(0.6rem,env(safe-area-inset-bottom))] grid grid-cols-4 shadow-xl">
      <Link className="flex flex-col items-center gap-1 text-primary text-xs font-bold" href="/dashboard"><Home className="h-6 w-6"/>{tr("Home","گھر")}</Link>
      <Link className="flex flex-col items-center gap-1 text-muted-foreground text-xs font-semibold" href={user.role==="provider"?"/dashboard#bookings":"/dashboard#services"}>{user.role==="provider"?<CalendarCheck className="h-6 w-6"/>:<Grid2X2 className="h-6 w-6"/>}{user.role==="provider"?tr("Jobs","کام"):tr("Services","خدمات")}</Link>
      <Link className="flex flex-col items-center gap-1 text-muted-foreground text-xs font-semibold" href={user.role==="provider"?"/dashboard#earnings":"/dashboard#bookings"}>{user.role==="provider"?<Wallet className="h-6 w-6"/>:<CalendarCheck className="h-6 w-6"/>}{user.role==="provider"?tr("Earnings","حساب"):tr("Bookings","بکنگ")}</Link>
      <button className="flex flex-col items-center gap-1 text-muted-foreground text-xs font-semibold" type="button" onClick={()=>setSettingsOpen(true)}><User className="h-6 w-6"/>{tr("Profile","پروفائل")}</button>
    </nav>}
    </>
  );
}
