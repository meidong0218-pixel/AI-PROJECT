"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { createSupabaseBrowserClient } from "@/lib/supabase";
import { usePathname } from "next/navigation";

const navItems = [
  { label: "项目看板", href: "/" },
  { label: "项目列表", href: "/projects" },
  { label: "甘特图", href: "/gantt" },
  { label: "风险预警", href: "/risks" },
  { label: "AI 编排助手", href: "/ai-orchestrator" },
  { label: "成员工作负载", href: "/workload" },
  { label: "后台总览", href: "/admin" },
];

export function Sidebar() {
  const pathname = usePathname();
  const supabase = useMemo(() => createSupabaseBrowserClient(), []);
  const [userEmail, setUserEmail] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    async function loadSession() {
      const { data } = await supabase.auth.getUser();
      if (!active) {
        return;
      }
      setUserEmail(data.user?.email ?? null);
    }

    loadSession();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      setUserEmail(session?.user?.email ?? null);
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, [supabase]);

  async function handleLogout() {
    await supabase.auth.signOut();
    window.location.href = "/auth";
  }

  return (
    <aside className="flex h-screen w-64 flex-col border-r border-zinc-800 bg-zinc-950 px-4 py-6 text-zinc-100">
      <div className="mb-8 px-2 text-lg font-semibold tracking-tight">
        AI-PM Core
      </div>
      <nav className="space-y-1">
        {navItems.map((item) => {
          const isActive =
            item.href === "/"
              ? pathname === "/"
              : pathname.startsWith(item.href);

          return (
            <Link
              key={item.href}
              href={item.href}
              className={`flex items-center rounded-md px-3 py-2 text-sm transition ${
                isActive
                  ? "bg-zinc-800 text-zinc-50"
                  : "text-zinc-400 hover:bg-zinc-900 hover:text-zinc-100"
              }`}
            >
              <span>{item.label}</span>
            </Link>
          );
        })}
      </nav>
      <div className="mt-auto border-t border-zinc-900 pt-4 text-xs text-zinc-400">
        {userEmail ? (
          <div className="flex items-center justify-between gap-2">
            <div className="flex flex-col">
              <span className="max-w-[140px] truncate text-zinc-200">
                {userEmail}
              </span>
              <Link
                href="/members"
                className="mt-1 text-[11px] text-emerald-400 hover:text-emerald-300"
              >
                会员管理
              </Link>
            </div>
            <button
              type="button"
              className="rounded-md border border-zinc-700 px-2 py-1 text-[11px] text-zinc-200 hover:bg-zinc-900"
              onClick={handleLogout}
            >
              退出
            </button>
          </div>
        ) : (
          <Link
            href="/auth"
            className="inline-flex items-center rounded-md border border-zinc-700 px-3 py-1.5 text-[11px] text-zinc-200 hover:bg-zinc-900"
          >
            登录 / 注册
          </Link>
        )}
      </div>
    </aside>
  );
}
