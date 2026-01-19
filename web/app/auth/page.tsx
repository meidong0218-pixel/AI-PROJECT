 "use client";

import { useMemo, useState } from "react";
import { createSupabaseBrowserClient } from "@/lib/supabase";

type AuthMode = "login" | "register";

export default function AuthPage() {
  const supabase = useMemo(() => createSupabaseBrowserClient(), []);

  const [mode, setMode] = useState<AuthMode>("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [jobTitle, setJobTitle] = useState("");
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();

    if (!email.trim() || !password.trim()) {
      return;
    }

    setLoading(true);
    setError(null);
    setMessage(null);

    try {
      if (mode === "register") {
        const { data, error: signUpError } = await supabase.auth.signUp({
          email: email.trim(),
          password: password.trim(),
        });

        if (signUpError) {
          setError(signUpError.message);
          setLoading(false);
          return;
        }

        const user = data.user;

        if (user) {
          const { error: profileError } = await supabase.from("profiles").upsert({
            id: user.id,
            email: email.trim(),
            full_name: fullName.trim() || null,
            job_title: jobTitle.trim() || null,
          });

          if (profileError) {
            setError(profileError.message);
            setLoading(false);
            return;
          }
        }

        setMessage("注册成功，请前往邮箱完成验证或直接登录。");
      } else {
        const { error: signInError } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password: password.trim(),
        });

        if (signInError) {
          setError(signInError.message);
          setLoading(false);
          return;
        }

        setMessage("登录成功，即将跳转到项目看板。");
        window.location.href = "/";
        return;
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-zinc-950 px-4 py-8 text-zinc-50">
      <div className="w-full max-w-md rounded-lg border border-zinc-800 bg-zinc-900/70 p-6">
        <div className="mb-4 text-center">
          <div className="text-sm font-semibold tracking-wide text-emerald-400">
            AI-PM Core
          </div>
          <h1 className="mt-2 text-xl font-semibold">
            {mode === "login" ? "登录" : "注册新账号"}
          </h1>
          <p className="mt-1 text-xs text-zinc-400">
            使用邮箱密码登录，配合 Supabase Auth 管理项目成员身份。
          </p>
        </div>
        <div className="mb-4 flex items-center justify-center gap-2 text-xs">
          <button
            type="button"
            className={`rounded-md px-3 py-1 ${
              mode === "login"
                ? "bg-emerald-500 text-zinc-950"
                : "bg-zinc-800 text-zinc-200"
            }`}
            onClick={() => setMode("login")}
            disabled={loading}
          >
            登录
          </button>
          <button
            type="button"
            className={`rounded-md px-3 py-1 ${
              mode === "register"
                ? "bg-emerald-500 text-zinc-950"
                : "bg-zinc-800 text-zinc-200"
            }`}
            onClick={() => setMode("register")}
            disabled={loading}
          >
            注册
          </button>
        </div>
        {error && (
          <div className="mb-3 rounded-md border border-red-800 bg-red-950/40 px-3 py-2 text-xs text-red-200">
            {error}
          </div>
        )}
        {message && (
          <div className="mb-3 rounded-md border border-emerald-700 bg-emerald-950/40 px-3 py-2 text-xs text-emerald-200">
            {message}
          </div>
        )}
        <form className="space-y-3" onSubmit={handleSubmit}>
          <div className="space-y-1">
            <label className="text-xs text-zinc-300">
              邮箱
            </label>
            <input
              type="email"
              className="w-full rounded-md border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-50 outline-none ring-0 focus:border-emerald-500"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="name@example.com"
              required
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs text-zinc-300">
              密码
            </label>
            <input
              type="password"
              className="w-full rounded-md border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-50 outline-none ring-0 focus:border-emerald-500"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder="至少 6 位"
              required
            />
          </div>
          {mode === "register" && (
            <>
              <div className="space-y-1">
                <label className="text-xs text-zinc-300">
                  姓名（可选）
                </label>
                <input
                  className="w-full rounded-md border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-50 outline-none ring-0 focus:border-emerald-500"
                  value={fullName}
                  onChange={(event) => setFullName(event.target.value)}
                  placeholder="例如：张三"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs text-zinc-300">
                  职位 / 角色（可选）
                </label>
                <input
                  className="w-full rounded-md border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-50 outline-none ring-0 focus:border-emerald-500"
                  value={jobTitle}
                  onChange={(event) => setJobTitle(event.target.value)}
                  placeholder="例如：项目经理 / 高级顾问"
                />
              </div>
            </>
          )}
          <button
            type="submit"
            className="mt-2 w-full rounded-md bg-emerald-500 px-4 py-2 text-sm font-medium text-zinc-950 hover:bg-emerald-400 disabled:opacity-60"
            disabled={loading}
          >
            {loading ? "处理中…" : mode === "login" ? "登录" : "注册"}
          </button>
        </form>
        <div className="mt-4 text-center text-[11px] text-zinc-500">
          登录后即可在项目中分配成员、使用 AI 编排等功能。
        </div>
      </div>
    </div>
  );
}

