 "use client";

import { useEffect, useMemo, useState } from "react";
import { createSupabaseBrowserClient } from "@/lib/supabase";

type MemberRow = {
  id: string;
  email: string | null;
  full_name: string | null;
  job_title: string | null;
  created_at: string;
};

export default function MembersPage() {
  const supabase = useMemo(() => createSupabaseBrowserClient(), []);

  const [members, setMembers] = useState<MemberRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    async function loadMembers() {
      setLoading(true);
      setError(null);

      const { data, error } = await supabase
        .from("profiles")
        .select("id, email, full_name, job_title, created_at")
        .order("created_at", { ascending: false });

      if (error) {
        setError(error.message);
        setLoading(false);
        return;
      }

      setMembers((data ?? []) as MemberRow[]);
      setLoading(false);
    }

    loadMembers();
  }, [supabase]);

  return (
    <div className="flex flex-col gap-4 p-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">
          会员管理
        </h1>
        <p className="mt-2 text-sm text-zinc-400">
          查看当前系统中的账号列表，为后续项目成员分配与权限控制打基础。
        </p>
      </div>
      {error && (
        <div className="rounded-md border border-red-800 bg-red-950/40 px-4 py-2 text-sm text-red-200">
          {error}
        </div>
      )}
      {loading ? (
        <div className="mt-4 text-sm text-zinc-400">
          正在加载会员数据…
        </div>
      ) : members.length === 0 ? (
        <div className="mt-4 rounded-lg border border-dashed border-zinc-800 bg-zinc-950/40 p-8 text-sm text-zinc-400">
          当前还没有注册用户，请先通过“登录 / 注册”入口创建账号。
        </div>
      ) : (
        <div className="mt-4 overflow-x-auto rounded-lg border border-zinc-800 bg-zinc-900/60">
          <table className="min-w-full border-collapse text-xs text-zinc-200">
            <thead className="bg-zinc-900/80">
              <tr>
                <th className="border-b border-zinc-800 px-3 py-2 text-left font-medium">
                  邮箱
                </th>
                <th className="border-b border-zinc-800 px-3 py-2 text-left font-medium">
                  姓名
                </th>
                <th className="border-b border-zinc-800 px-3 py-2 text-left font-medium">
                  职位 / 角色
                </th>
                <th className="border-b border-zinc-800 px-3 py-2 text-left font-medium">
                  注册时间
                </th>
              </tr>
            </thead>
            <tbody>
              {members.map((member) => (
                <tr key={member.id} className="odd:bg-zinc-950/40">
                  <td className="border-b border-zinc-800 px-3 py-2 align-top">
                    {member.email ?? "-"}
                  </td>
                  <td className="border-b border-zinc-800 px-3 py-2 align-top">
                    {member.full_name ?? "-"}
                  </td>
                  <td className="border-b border-zinc-800 px-3 py-2 align-top">
                    {member.job_title ?? "-"}
                  </td>
                  <td className="border-b border-zinc-800 px-3 py-2 align-top text-zinc-400">
                    {member.created_at
                      ? new Date(member.created_at).toLocaleString("zh-CN")
                      : "-"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

