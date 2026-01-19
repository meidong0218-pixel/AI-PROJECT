"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { createSupabaseBrowserClient } from "@/lib/supabase";

type ProjectRow = {
  id: string;
  name: string;
  status: string | null;
  created_at: string;
};

type MemberRow = {
  id: string;
  email: string | null;
  full_name: string | null;
  job_title: string | null;
  created_at: string;
};

type TaskRow = {
  id: string;
  status: string;
  assigned_to: string | null;
  estimated_hours: number | null;
  end_date: string | null;
};

type ProjectStatusBucket = {
  key: string;
  label: string;
  count: number;
};

type MemberWorkloadBucket = {
  userId: string;
  name: string;
  totalEstimatedHours: number;
  taskCount: number;
};

type MonthlyDeliveryBucket = {
  key: string;
  label: string;
  count: number;
};

type AdminStats = {
  totalProjects: number;
  activeProjects: number;
  completedProjects: number;
  totalMembers: number;
  totalTasks: number;
  openTasks: number;
  doneTasks: number;
};

export default function AdminHomePage() {
  const supabase = useMemo(() => createSupabaseBrowserClient(), []);

  const [stats, setStats] = useState<AdminStats | null>(null);
  const [recentProjects, setRecentProjects] = useState<ProjectRow[]>([]);
  const [recentMembers, setRecentMembers] = useState<MemberRow[]>([]);
  const [projectStatusBuckets, setProjectStatusBuckets] = useState<ProjectStatusBucket[]>([]);
  const [memberWorkloadBuckets, setMemberWorkloadBuckets] = useState<MemberWorkloadBucket[]>([]);
  const [monthlyBuckets, setMonthlyBuckets] = useState<MonthlyDeliveryBucket[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    async function loadAdminDashboard() {
      setLoading(true);
      setError(null);

      const [projectsResult, tasksResult, membersResult] = await Promise.all([
        supabase
          .from("projects")
          .select("id, name, status, created_at")
          .order("created_at", { ascending: false }),
        supabase.from("tasks").select("id, status, assigned_to, estimated_hours, end_date"),
        supabase
          .from("profiles")
          .select("id, email, full_name, job_title, created_at")
          .order("created_at", { ascending: false }),
      ]);

      if (projectsResult.error || tasksResult.error || membersResult.error) {
        const message =
          projectsResult.error?.message ??
          tasksResult.error?.message ??
          membersResult.error?.message ??
          "加载后台总览数据失败";
        setError(message);
        setLoading(false);
        return;
      }

      const projectRows =
        (projectsResult.data ?? []) as ProjectRow[];
      const taskRows =
        (tasksResult.data ?? []) as TaskRow[];
      const memberRows =
        (membersResult.data ?? []) as MemberRow[];

      const totalProjects = projectRows.length;
      const activeProjects = projectRows.filter(
        (project) => project.status === "active",
      ).length;
      const completedProjects = projectRows.filter(
        (project) => project.status === "completed",
      ).length;

      const totalMembers = memberRows.length;
      const totalTasks = taskRows.length;
      const doneTasks = taskRows.filter(
        (task) => task.status === "done",
      ).length;
      const openTasks = totalTasks - doneTasks;

      const statusOrder = [
        { key: "planning", label: "规划中" },
        { key: "active", label: "执行中" },
        { key: "paused", label: "已暂停" },
        { key: "completed", label: "已完成" },
        { key: "archived", label: "已归档" },
        { key: "unknown", label: "未设置" },
      ];

      const statusCountMap = new Map<string, number>();

      projectRows.forEach((project) => {
        const key = project.status ?? "unknown";
        const previous = statusCountMap.get(key) ?? 0;
        statusCountMap.set(key, previous + 1);
      });

      const statusBuckets: ProjectStatusBucket[] = statusOrder
        .map((item) => ({
          key: item.key,
          label: item.label,
          count: statusCountMap.get(item.key) ?? 0,
        }))
        .filter((bucket) => bucket.count > 0);

      setProjectStatusBuckets(statusBuckets);

      const memberIndex = new Map(memberRows.map((member) => [member.id, member]));

      const workloadMap = new Map<string, MemberWorkloadBucket>();

      taskRows.forEach((task) => {
        if (!task.assigned_to) {
          return;
        }

        const userId = task.assigned_to;
        const profile = memberIndex.get(userId) as MemberRow | undefined;
        const baseName = profile?.full_name || profile?.email || "未命名成员";

        const existing =
          workloadMap.get(userId) ??
          {
            userId,
            name: baseName,
            totalEstimatedHours: 0,
            taskCount: 0,
          };

        existing.taskCount += 1;

        const estimated =
          typeof task.estimated_hours === "number" ? task.estimated_hours : 0;

        if (estimated > 0) {
          existing.totalEstimatedHours += estimated;
        }

        workloadMap.set(userId, existing);
      });

      const workloadBuckets: MemberWorkloadBucket[] = Array.from(
        workloadMap.values(),
      );

      workloadBuckets.sort((a, b) => {
        if (b.totalEstimatedHours !== a.totalEstimatedHours) {
          return b.totalEstimatedHours - a.totalEstimatedHours;
        }
        return b.taskCount - a.taskCount;
      });

      const limitedWorkloadBuckets = workloadBuckets.slice(0, 8);

      setMemberWorkloadBuckets(limitedWorkloadBuckets);

      const now = new Date();
      const currentYear = now.getFullYear();
      const currentMonth = now.getMonth();
      const monthsBack = 6;
      const cutoff = new Date(currentYear, currentMonth - (monthsBack - 1), 1);

      const monthCountMap = new Map<string, number>();

      taskRows.forEach((task) => {
        if (task.status !== "done" || !task.end_date) {
          return;
        }

        const date = new Date(task.end_date);

        if (Number.isNaN(date.getTime()) || date < cutoff) {
          return;
        }

        const year = date.getFullYear();
        const month = date.getMonth() + 1;
        const key = `${year}-${String(month).padStart(2, "0")}`;
        const previous = monthCountMap.get(key) ?? 0;
        monthCountMap.set(key, previous + 1);
      });

      const monthKeys = Array.from(monthCountMap.keys()).sort();

      const monthly: MonthlyDeliveryBucket[] = monthKeys.map((key) => ({
        key,
        label: key,
        count: monthCountMap.get(key) ?? 0,
      }));

      setMonthlyBuckets(monthly);

      setStats({
        totalProjects,
        activeProjects,
        completedProjects,
        totalMembers,
        totalTasks,
        openTasks,
        doneTasks,
      });

      setRecentProjects(projectRows.slice(0, 5));
      setRecentMembers(memberRows.slice(0, 5));
      setLoading(false);
    }

    loadAdminDashboard();
  }, [supabase]);

  return (
    <div className="flex flex-col gap-6 p-8">
      <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            后台总览
          </h1>
          <p className="mt-2 text-sm text-zinc-400">
            从系统层面总览项目、任务与成员情况，为资源规划与治理提供支撑。
          </p>
        </div>
        <div className="flex flex-wrap gap-2 text-xs">
          <Link
            href="/projects"
            className="inline-flex items-center rounded-md border border-zinc-700 px-3 py-1.5 text-zinc-200 hover:bg-zinc-900"
          >
            前往项目列表
          </Link>
          <Link
            href="/members"
            className="inline-flex items-center rounded-md border border-zinc-700 px-3 py-1.5 text-zinc-200 hover:bg-zinc-900"
          >
            管理系统成员
          </Link>
          <Link
            href="/workload"
            className="inline-flex items-center rounded-md border border-zinc-700 px-3 py-1.5 text-zinc-200 hover:bg-zinc-900"
          >
            查看成员工作负载
          </Link>
        </div>
      </div>

      {error && (
        <div className="rounded-md border border-red-800 bg-red-950/40 px-4 py-2 text-sm text-red-200">
          {error}
        </div>
      )}

      <div className="grid gap-4 md:grid-cols-3">
        <div className="rounded-lg border border-zinc-800 bg-zinc-900/60 p-4">
          <div className="text-xs font-medium text-zinc-300">
            项目概览
          </div>
          <div className="mt-3 text-2xl font-semibold text-zinc-50">
            {loading ? "…" : stats ? stats.totalProjects : "-"}
          </div>
          <div className="mt-3 text-xs text-zinc-400">
            {loading || !stats ? (
              "正在统计项目数据…"
            ) : (
              <>
                <span className="mr-3">
                  进行中项目{" "}
                  <span className="font-medium text-emerald-400">
                    {stats.activeProjects}
                  </span>
                </span>
                <span>
                  已完成项目{" "}
                  <span className="font-medium text-zinc-200">
                    {stats.completedProjects}
                  </span>
                </span>
              </>
            )}
          </div>
        </div>
        <div className="rounded-lg border border-zinc-800 bg-zinc-900/60 p-4">
          <div className="text-xs font-medium text-zinc-300">
            成员概览
          </div>
          <div className="mt-3 text-2xl font-semibold text-zinc-50">
            {loading ? "…" : stats ? stats.totalMembers : "-"}
          </div>
          <div className="mt-3 text-xs text-zinc-400">
            {loading || !stats
              ? "正在统计成员数据…"
              : "包含所有可以参与项目的系统账号。"}
          </div>
        </div>
        <div className="rounded-lg border border-zinc-800 bg-zinc-900/60 p-4">
          <div className="text-xs font-medium text-zinc-300">
            任务概览
          </div>
          <div className="mt-3 text-2xl font-semibold text-zinc-50">
            {loading ? "…" : stats ? stats.totalTasks : "-"}
          </div>
          <div className="mt-3 text-xs text-zinc-400">
            {loading || !stats ? (
              "正在统计任务数据…"
            ) : (
              <>
                <span className="mr-3">
                  未完成{" "}
                  <span className="font-medium text-amber-300">
                    {stats.openTasks}
                  </span>
                </span>
                <span>
                  已完成{" "}
                  <span className="font-medium text-zinc-200">
                    {stats.doneTasks}
                  </span>
                </span>
              </>
            )}
          </div>
        </div>
      </div>

      {!loading && stats && monthlyBuckets.length > 0 && (
        <div className="rounded-lg border border-zinc-800 bg-zinc-900/60 p-4">
          <div className="mb-3 flex items-center justify-between">
            <div className="text-xs font-medium text-zinc-300">
              最近 6 个月交付趋势
            </div>
            <div className="text-[11px] text-zinc-500">
              按任务完成时间统计每月完成任务数
            </div>
          </div>
          <div className="mt-4">
            {(() => {
              const maxCount = monthlyBuckets.reduce(
                (max, bucket) => (bucket.count > max ? bucket.count : max),
                0,
              );
              const base = maxCount > 0 ? maxCount : 1;

              return (
                <div className="flex items-end gap-4">
                  {monthlyBuckets.map((bucket) => {
                    const height = (bucket.count / base) * 80;

                    return (
                      <div
                        key={bucket.key}
                        className="flex flex-col items-center text-[11px] text-zinc-400"
                      >
                        <div className="mb-1 text-xs text-zinc-300">
                          {bucket.count}
                        </div>
                        <div
                          className="w-6 rounded-t bg-emerald-500"
                          style={{ height: `${height || 4}px` }}
                        />
                        <div className="mt-1">
                          {bucket.label}
                        </div>
                      </div>
                    );
                  })}
                </div>
              );
            })()}
          </div>
        </div>
      )}

      {!loading && stats && (
        <div className="grid gap-4 md:grid-cols-2">
          <div className="rounded-lg border border-zinc-800 bg-zinc-900/60 p-4">
            <div className="mb-3 flex items-center justify-between">
              <div className="text-xs font-medium text-zinc-300">
                项目状态分布
              </div>
              <div className="text-[11px] text-zinc-500">
                共 {stats.totalProjects} 个项目
              </div>
            </div>
            {stats.totalProjects === 0 || projectStatusBuckets.length === 0 ? (
              <div className="text-xs text-zinc-400">
                当前还没有项目数据。
              </div>
            ) : (
              <div className="space-y-2">
                {(() => {
                  const maxCount = projectStatusBuckets.reduce(
                    (max, bucket) =>
                      bucket.count > max ? bucket.count : max,
                    0,
                  );
                  const base = maxCount > 0 ? maxCount : 1;

                  return projectStatusBuckets.map((bucket) => {
                    const width = (bucket.count / base) * 100;

                    return (
                      <div
                        key={bucket.key}
                        className="flex items-center gap-2"
                      >
                        <div className="w-16 text-[11px] text-zinc-400">
                          {bucket.label}
                        </div>
                        <div className="flex-1">
                          <div className="h-2 rounded-full bg-zinc-900">
                            <div
                              className="h-2 rounded-full bg-emerald-500"
                              style={{ width: `${width}%` }}
                            />
                          </div>
                        </div>
                        <div className="w-10 text-right text-[11px] text-zinc-400">
                          {bucket.count}
                        </div>
                      </div>
                    );
                  });
                })()}
              </div>
            )}
          </div>
          <div className="rounded-lg border border-zinc-800 bg-zinc-900/60 p-4">
            <div className="mb-3 flex items-center justify-between">
              <div className="text-xs font-medium text-zinc-300">
                成员任务负载直方图
              </div>
              {memberWorkloadBuckets.length > 0 && (
                <div className="text-[11px] text-zinc-500">
                  按预估工时从高到低，最多显示前{" "}
                  {memberWorkloadBuckets.length} 名
                </div>
              )}
            </div>
            {memberWorkloadBuckets.length === 0 ? (
              <div className="text-xs text-zinc-400">
                当前还没有分配给具体成员的任务，或任务未填写预估工时。
              </div>
            ) : (
              <div className="space-y-2">
                {(() => {
                  const maxHours = memberWorkloadBuckets.reduce(
                    (max, bucket) =>
                      bucket.totalEstimatedHours > max
                        ? bucket.totalEstimatedHours
                        : max,
                    0,
                  );
                  const maxTasks = memberWorkloadBuckets.reduce(
                    (max, bucket) =>
                      bucket.taskCount > max ? bucket.taskCount : max,
                    0,
                  );
                  const useHours = maxHours > 0;
                  const base = useHours
                    ? maxHours
                    : maxTasks > 0
                      ? maxTasks
                      : 1;

                  return memberWorkloadBuckets.map((bucket) => {
                    const value = useHours
                      ? bucket.totalEstimatedHours
                      : bucket.taskCount;
                    const width = (value / base) * 100;

                    return (
                      <div
                        key={bucket.userId}
                        className="flex items-center gap-2"
                      >
                        <div className="w-28 truncate text-[11px] text-zinc-400">
                          {bucket.name}
                        </div>
                        <div className="flex-1">
                          <div className="h-2 rounded-full bg-zinc-900">
                            <div
                              className="h-2 rounded-full bg-amber-400"
                              style={{ width: `${width}%` }}
                            />
                          </div>
                        </div>
                        <div className="w-24 text-right text-[11px] text-zinc-400">
                          {bucket.totalEstimatedHours > 0
                            ? `${bucket.totalEstimatedHours.toLocaleString(
                                "zh-CN",
                                {
                                  maximumFractionDigits: 1,
                                },
                              )} h`
                            : `${bucket.taskCount} 个任务`}
                        </div>
                      </div>
                    );
                  });
                })()}
              </div>
            )}
          </div>
        </div>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        <div className="rounded-lg border border-zinc-800 bg-zinc-900/60 p-4">
          <div className="mb-3 flex items-center justify-between">
            <div className="text-xs font-medium text-zinc-300">
              最新项目
            </div>
            <Link
              href="/projects"
              className="text-[11px] text-emerald-400 hover:text-emerald-300"
            >
              查看全部
            </Link>
          </div>
          {loading ? (
            <div className="text-xs text-zinc-400">
              正在加载项目列表…
            </div>
          ) : recentProjects.length === 0 ? (
            <div className="text-xs text-zinc-400">
              暂无项目，请从“项目列表”中创建。
            </div>
          ) : (
            <div className="space-y-2 text-xs">
              {recentProjects.map((project) => (
                <div
                  key={project.id}
                  className="flex items-center justify-between rounded-md border border-zinc-800 bg-zinc-950/50 px-3 py-2"
                >
                  <div className="flex flex-col">
                    <div className="text-sm text-zinc-50">
                      {project.name}
                    </div>
                    <div className="mt-1 text-[11px] text-zinc-500">
                      {project.created_at
                        ? new Date(project.created_at).toLocaleString(
                            "zh-CN",
                          )
                        : "-"}
                    </div>
                  </div>
                  <div className="text-[11px] text-zinc-400">
                    {project.status === "active"
                      ? "进行中"
                      : project.status === "planning"
                        ? "规划中"
                        : project.status === "completed"
                          ? "已完成"
                          : project.status === "paused"
                            ? "暂停"
                            : project.status === "archived"
                              ? "已归档"
                              : "未设置状态"}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
        <div className="rounded-lg border border-zinc-800 bg-zinc-900/60 p-4">
          <div className="mb-3 flex items-center justify-between">
            <div className="text-xs font-medium text-zinc-300">
              最新成员
            </div>
            <Link
              href="/members"
              className="text-[11px] text-emerald-400 hover:text-emerald-300"
            >
              查看全部
            </Link>
          </div>
          {loading ? (
            <div className="text-xs text-zinc-400">
              正在加载成员列表…
            </div>
          ) : recentMembers.length === 0 ? (
            <div className="text-xs text-zinc-400">
              暂无成员，请引导用户注册或在 Supabase 控制台创建。
            </div>
          ) : (
            <div className="space-y-2 text-xs">
              {recentMembers.map((member) => (
                <div
                  key={member.id}
                  className="flex items-center justify-between rounded-md border border-zinc-800 bg-zinc-950/50 px-3 py-2"
                >
                  <div className="flex flex-col">
                    <div className="text-sm text-zinc-50">
                      {member.full_name || member.email || "未命名成员"}
                    </div>
                    <div className="mt-1 text-[11px] text-zinc-500">
                      {member.email ?? "-"}
                    </div>
                  </div>
                  <div className="text-[11px] text-zinc-400">
                    {member.job_title || "未设置职位"}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
