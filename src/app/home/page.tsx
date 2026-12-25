"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import Navbar from "@/components/layout/Navbar";
import HomeManager from "@/components/home/HomeManager";
import { useAppContext } from "@/context/AppContext";

export default function HomePage() {
  const { user, loading } = useAppContext();
  const router = useRouter();
  useEffect(() => {
    if (loading) return;
    if (!user) router.replace("/auth?mode=login&next=/home");
    else if (user.role !== "user") router.replace("/dashboard");
  }, [user, loading, router]);

  if (loading || !user || user.role !== "user") {
    return <main className="min-h-screen grid place-items-center"><Loader2 aria-label="Loading" className="animate-spin" /></main>;
  }
  return <div className="min-h-screen bg-background text-foreground">
    <Navbar />
    <div className="pb-20 md:pb-0"><HomeManager key={user.id} userId={user.id} /></div>
  </div>;
}
