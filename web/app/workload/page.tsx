 "use client";

import { useEffect, useMemo, useState } from "react";
import { createSupabaseBrowserClient } from "@/lib/supabase";

type TaskStatus = "todo" | "in_progress" | "review" | "done" | "blocked";

type RawTaskRow = {
  id: string;
  title: string | null;
  status: TaskStatus | string;
  estimated_hours: number | null;
  assigned_to: string | null;
  project_id: string | null;
  projects: {
    name: string | null;
    status: string | null;
  } | null;
  profiles: {
    full_name: string | null;
    email: string | null;
    job_title: string | null;
  } | null;
};

type MemberWorkloadRow = {
  userId: string;
  name: string;
  email: string | null;
  jobTitle: string | null;
  projectCount: number;
  taskCount: number;
  openTaskCount: number;
  doneTaskCount: number;
  totalEstimatedHours: number;
};

function normalizeProjectRow(raw: unknown) {
  if (!raw) {
    return null;
  }

  const candidate = Array.isArray(raw) ? raw[0] : raw;

  if (!candidate || typeof candidate !== "object") {
    return null;
  }

  const record = candidate as Record<string, unknown>;
  const nameRaw = record.name;
  const statusRaw = record.status;

  return {
    name: typeof nameRaw === "string" ? nameRaw : null,
    status: typeof statusRaw === "string" ? statusRaw : null,
  };
}

function normalizeProfileRow(raw: unknown) {
  if (!raw) {
    return null;
  }

  const candidate = Array.isArray(raw) ? raw[0] : raw;

  if (!candidate || typeof candidate !== "object") {
    return null;
  }

  const record = candidate as Record<string, unknown>;
  const fullNameRaw = record.full_name;
  const emailRaw = record.email;
  const jobTitleRaw = record.job_title;

  return {
    full_name: typeof fullNameRaw === "string" ? fullNameRaw : null,
    email: typeof emailRaw === "string" ? emailRaw : null,
    job_title: typeof jobTitleRaw === "string" ? jobTitleRaw : null,
  };
}

function normalizeTaskRows(raw: unknown): RawTaskRow[] {
  if (!Array.isArray(raw)) {
    return [];
  }

  return raw.reduce<RawTaskRow[]>((accumulator, item) => {
    if (!item || typeof item !== "object") {
      return accumulator;
    }

    const record = item as Record<string, unknown>;
    const id = record.id;

    if (typeof id !== "string" || !id) {
      return accumulator;
    }

    const titleRaw = record.title;
    const title = typeof titleRaw === "string" ? titleRaw : titleRaw == null ? null : String(titleRaw);

    const statusRaw = record.status;
    const status = typeof statusRaw === "string" ? statusRaw : "todo";

    const estimatedHoursRaw = record.estimated_hours;
    const estimatedHours = typeof estimatedHoursRaw === "number" ? estimatedHoursRaw : null;

    const assignedToRaw = record.assigned_to;
    const assignedTo =
      typeof assignedToRaw === "string" ? assignedToRaw : assignedToRaw == null ? null : String(assignedToRaw);

    const projectIdRaw = record.project_id;
    const projectId =
      typeof projectIdRaw === "string" ? projectIdRaw : projectIdRaw == null ? null : String(projectIdRaw);

    accumulator.push({
      id,
      title,
      status,
      estimated_hours: estimatedHours,
      assigned_to: assignedTo,
      project_id: projectId,
      projects: normalizeProjectRow(record.projects),
      profiles: normalizeProfileRow(record.profiles),
    });

    return accumulator;
  }, []);
}

function getTaskStatusLabel(status: string) {
  switch (status) {
    case "todo":
      return "待开始";
    case "in_progress":
      return "进行中";
    case "review":
      return "评审中";
    case "done":
      return "已完成";
    case "blocked":
      return "受阻";
    default:
      return status;
  }
}

function getProjectStatusLabel(status: string | null | undefined) {
  switch (status) {
    case "planning":
      return "规划中";
    case "active":
      return "执行中";
    case "paused":
      return "已暂停";
    case "completed":
      return "已完成";
    case "archived":
      return "已归档";
    default:
      return "未设置";
  }
}

export default function WorkloadPage() {
  const supabase = useMemo(() => createSupabaseBrowserClient(), []);

  const [tasks, setTasks] = useState<RawTaskRow[]>([]);
  const [rows, setRows] = useState<MemberWorkloadRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);

  useEffect(() => {
    async function loadData() {
      setLoading(true);
      setError(null);

      const { data, error } = await supabase
        .from("tasks")
        .select(
          "id, title, status, estimated_hours, assigned_to, project_id, projects(name, status), profiles(full_name, email, job_title)",
        );

      if (error) {
        setError(error.message);
        setLoading(false);
        return;
      }

      const taskRows = normalizeTaskRows(data);

      setTasks(taskRows);

      const byUser = new Map<string, MemberWorkloadRow>();
      const userProjects = new Map<string, Set<string>>();

      taskRows.forEach((task) => {
        if (!task.assigned_to) {
          return;
        }

        const userId = task.assigned_to;
        const profile = task.profiles;
        const baseName = profile?.full_name || profile?.email || "未命名成员";
        const email = profile?.email ?? null;
        const jobTitle = profile?.job_title ?? null;

        const existing = byUser.get(userId);

        if (!existing) {
          byUser.set(userId, {
            userId,
            name: baseName,
            email,
            jobTitle,
            projectCount: 0,
            taskCount: 0,
            openTaskCount: 0,
            doneTaskCount: 0,
            totalEstimatedHours: 0,
          });
          userProjects.set(userId, new Set<string>());
        }

        const workload = byUser.get(userId);
        const projectsSet = userProjects.get(userId);

        if (!workload || !projectsSet) {
          return;
        }

        workload.taskCount += 1;

        const status = String(task.status || "todo");
        if (status === "done") {
          workload.doneTaskCount += 1;
        } else {
          workload.openTaskCount += 1;
        }

        const estimated =
          typeof task.estimated_hours === "number" ? task.estimated_hours : 0;
        if (estimated > 0) {
          workload.totalEstimatedHours += estimated;
        }

        if (task.project_id) {
          projectsSet.add(task.project_id);
        }
      });

      const result: MemberWorkloadRow[] = Array.from(byUser.values()).map(
        (item) => {
          const projectsSet = userProjects.get(item.userId);
          const projectCount = projectsSet ? projectsSet.size : 0;

          return {
            ...item,
            projectCount,
          };
        },
      );

      result.sort((a, b) => b.totalEstimatedHours - a.totalEstimatedHours);

      setRows(result);
      setLoading(false);
    }

    loadData();
  }, [supabase]);

  const totalMembers = rows.length;
  const totalTasks = rows.reduce((sum, item) => sum + item.taskCount, 0);
  const totalOpenTasks = rows.reduce(
    (sum, item) => sum + item.openTaskCount,
    0,
  );
  const totalEstimatedHours = rows.reduce(
    (sum, item) => sum + item.totalEstimatedHours,
    0,
  );

  const selectedUser = useMemo(
    () => rows.find((item) => item.userId === selectedUserId) ?? null,
    [rows, selectedUserId],
  );

  const selectedUserTasks = useMemo(
    () => {
      if (!selectedUserId) {
        return [];
      }

      return tasks.filter((task) => task.assigned_to === selectedUserId);
    },
    [tasks, selectedUserId],
  );

  function handleRowClick(userId: string) {
    setSelectedUserId((previous) =>
      previous === userId ? null : userId,
    );
  }

  return (
    <div className="flex flex-col gap-6 p-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">
          成员工作负载看板
        </h1>
        <p className="mt-2 text-sm text-zinc-400">
          跨项目按成员维度汇总任务与预估工时，辅助资源平衡与排期决策。
        </p>
      </div>

      {error && (
        <div className="rounded-md border border-red-800 bg-red-950/40 px-4 py-2 text-sm text-red-200">
          {error}
        </div>
      )}

      <div className="grid gap-4 md:grid-cols-4">
        <div className="rounded-lg border border-zinc-800 bg-zinc-900/60 p-4">
          <div className="text-xs font-medium text-zinc-300">
            有任务的成员数
          </div>
          <div className="mt-3 text-2xl font-semibold text-zinc-50">
            {loading ? "…" : totalMembers}
          </div>
        </div>
        <div className="rounded-lg border border-zinc-800 bg-zinc-900/60 p-4">
          <div className="text-xs font-medium text-zinc-300">
            总任务数
          </div>
          <div className="mt-3 text-2xl font-semibold text-zinc-50">
            {loading ? "…" : totalTasks}
          </div>
        </div>
        <div className="rounded-lg border border-zinc-800 bg-zinc-900/60 p-4">
          <div className="text-xs font-medium text-zinc-300">
            未完成任务数
          </div>
          <div className="mt-3 text-2xl font-semibold text-zinc-50">
            {loading ? "…" : totalOpenTasks}
          </div>
        </div>
        <div className="rounded-lg border border-zinc-800 bg-zinc-900/60 p-4">
          <div className="text-xs font-medium text-zinc-300">
            预估总工时
          </div>
          <div className="mt-3 text-2xl font-semibold text-emerald-300">
            {loading
              ? "…"
              : totalEstimatedHours > 0
                ? totalEstimatedHours.toLocaleString("zh-CN", {
                    maximumFractionDigits: 1,
                  })
                : "-"}
          </div>
        </div>
      </div>

      <div className="rounded-lg border border-zinc-800 bg-zinc-900/60 p-4">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-medium text-zinc-100">
            按成员汇总的任务与工时
          </h2>
          {!loading && rows.length > 0 && (
            <div className="text-[11px] text-zinc-500">
              按预估总工时从高到低排序
            </div>
          )}
        </div>
        {loading ? (
          <div className="mt-4 text-xs text-zinc-400">
            正在加载成员工作负载数据…
          </div>
        ) : rows.length === 0 ? (
          <div className="mt-4 rounded-lg border border-dashed border-zinc-800 bg-zinc-950/40 p-6 text-xs text-zinc-400">
            当前还没有分配给具体成员的任务，请在项目中为任务选择责任人后再查看此视图。
          </div>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="min-w-full border-collapse text-xs text-zinc-200">
              <thead>
                <tr className="border-b border-zinc-800 text-zinc-400">
                  <th className="px-3 py-2 text-left font-normal">
                    成员
                  </th>
                  <th className="px-3 py-2 text-left font-normal">
                    邮箱
                  </th>
                  <th className="px-3 py-2 text-left font-normal">
                    职位 / 角色
                  </th>
                  <th className="px-3 py-2 text-right font-normal">
                    覆盖项目数
                  </th>
                  <th className="px-3 py-2 text-right font-normal">
                    总任务数
                  </th>
                  <th className="px-3 py-2 text-right font-normal">
                    未完成
                  </th>
                  <th className="px-3 py-2 text-right font-normal">
                    已完成
                  </th>
                  <th className="px-3 py-2 text-right font-normal">
                    预估总工时
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr
                    key={row.userId}
                    className={`border-b border-zinc-900 hover:bg-zinc-900/40 cursor-pointer ${
                      selectedUserId === row.userId ? "bg-zinc-900/80" : ""
                    }`}
                    onClick={() => handleRowClick(row.userId)}
                  >
                    <td className="px-3 py-2">
                      <div className="flex flex-col">
                        <span className="text-zinc-50">
                          {row.name}
                        </span>
                      </div>
                    </td>
                    <td className="px-3 py-2 text-zinc-300">
                      {row.email ?? "-"}
                    </td>
                    <td className="px-3 py-2 text-zinc-300">
                      {row.jobTitle ?? "-"}
                    </td>
                    <td className="px-3 py-2 text-right text-zinc-200">
                      {row.projectCount}
                    </td>
                    <td className="px-3 py-2 text-right text-zinc-200">
                      {row.taskCount}
                    </td>
                    <td className="px-3 py-2 text-right text-zinc-200">
                      {row.openTaskCount}
                    </td>
                    <td className="px-3 py-2 text-right text-zinc-200">
                      {row.doneTaskCount}
                    </td>
                    <td className="px-3 py-2 text-right text-emerald-300">
                      {row.totalEstimatedHours > 0
                        ? row.totalEstimatedHours.toLocaleString("zh-CN", {
                            maximumFractionDigits: 1,
                          })
                        : "-"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {!loading && selectedUserId && selectedUser && (
          <div className="mt-6 rounded-lg border border-zinc-800 bg-zinc-950/60 p-4">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-xs font-medium text-zinc-300">
                  {selectedUser.name} 的任务明细
                </div>
                <div className="mt-1 text-[11px] text-zinc-500">
                  覆盖 {selectedUser.projectCount} 个项目，共{" "}
                  {selectedUser.taskCount} 个任务
                </div>
              </div>
              <div className="text-right text-[11px] text-zinc-400">
                <div>
                  未完成 {selectedUser.openTaskCount} · 已完成{" "}
                  {selectedUser.doneTaskCount}
                </div>
                <div className="mt-1 text-emerald-300">
                  预估工时{" "}
                  {selectedUser.totalEstimatedHours > 0
                    ? selectedUser.totalEstimatedHours.toLocaleString("zh-CN", {
                        maximumFractionDigits: 1,
                      })
                    : "-"}
                </div>
              </div>
            </div>
            {selectedUserTasks.length === 0 && (
              <div className="mt-4 text-xs text-zinc-400">
                当前该成员没有具体任务记录。
              </div>
            )}
            {selectedUserTasks.length > 0 && (
              <div className="mt-4 overflow-x-auto">
                <table className="min-w-full border-collapse text-[11px] text-zinc-200">
                  <thead>
                    <tr className="border-b border-zinc-800 text-zinc-400">
                      <th className="px-3 py-2 text-left font-normal">
                        项目
                      </th>
                      <th className="px-3 py-2 text-left font-normal">
                        项目状态
                      </th>
                      <th className="px-3 py-2 text-left font-normal">
                        任务标题
                      </th>
                      <th className="px-3 py-2 text-left font-normal">
                        任务状态
                      </th>
                      <th className="px-3 py-2 text-right font-normal">
                        预估工时
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {selectedUserTasks.map((task) => (
                      <tr key={task.id} className="border-b border-zinc-900">
                        <td className="px-3 py-2">
                          {task.projects?.name || "未命名项目"}
                        </td>
                        <td className="px-3 py-2 text-zinc-300">
                          {getProjectStatusLabel(task.projects?.status ?? null)}
                        </td>
                        <td className="px-3 py-2 text-zinc-50">
                          {task.title || "未命名任务"}
                        </td>
                        <td className="px-3 py-2 text-zinc-300">
                          {getTaskStatusLabel(String(task.status || "todo"))}
                        </td>
                        <td className="px-3 py-2 text-right text-emerald-300">
                          {typeof task.estimated_hours === "number" &&
                          task.estimated_hours > 0
                            ? task.estimated_hours.toLocaleString("zh-CN", {
                                maximumFractionDigits: 1,
                              })
                            : "-"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
