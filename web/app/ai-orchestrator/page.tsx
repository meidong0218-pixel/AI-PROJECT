 "use client";

import { useEffect, useMemo, useState } from "react";
import { createSupabaseBrowserClient } from "@/lib/supabase";

type ProjectOption = {
  id: string;
  name: string;
  due_date: string | null;
};

type SpanInfo = {
  start_date: string | null;
  end_date: string | null;
  duration_days: number | null;
};

type DiffTask = {
  task_id: string;
  title: string;
  old_start_date: string | null;
  old_end_date: string | null;
  new_start_date: string;
  new_end_date: string;
  changed: boolean;
};

type ScheduleDiff = {
  old_span: SpanInfo;
  new_span: SpanInfo;
  tasks: DiffTask[];
};

import { DateInput } from "@/components/date-input";

export default function AiOrchestratorPage() {
  const supabase = useMemo(() => createSupabaseBrowserClient(), []);

  const [projects, setProjects] = useState<ProjectOption[]>([]);
  const [loadingProjects, setLoadingProjects] = useState(true);
  const [projectId, setProjectId] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [maxDailyHours, setMaxDailyHours] = useState("8");
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorDetails, setErrorDetails] = useState<string | null>(null);
  const [upstreamStatus, setUpstreamStatus] = useState<number | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [diff, setDiff] = useState<ScheduleDiff | null>(null);

  useEffect(() => {
    async function loadProjects() {
      setLoadingProjects(true);
      setError(null);

      const { data, error: projectsError } = await supabase
        .from("projects")
        .select("id, name, due_date")
        .order("created_at", { ascending: false });

      if (projectsError) {
        setError(projectsError.message);
        setLoadingProjects(false);
        return;
      }

      setProjects(data ?? []);
      setLoadingProjects(false);
    }

    loadProjects();
  }, [supabase]);

  async function handleRun() {
    if (!projectId || running) {
      return;
    }

    setRunning(true);
    setError(null);
    setErrorDetails(null);
    setUpstreamStatus(null);
    setMessage(null);
    setDiff(null);

    const numericMaxDailyHours = Number(maxDailyHours) || 8;

    try {
      const response = await fetch("/api/ai-schedule", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          project_id: projectId,
          due_date: dueDate || undefined,
          max_daily_hours: numericMaxDailyHours,
        }),
      });

      const result = await response.json();

      if (!response.ok) {
        setError(typeof result?.error === "string" ? result.error : "AI 编排失败");
        setErrorDetails(typeof result?.details === "string" ? result.details : null);
        setUpstreamStatus(typeof result?.upstream_status === "number" ? result.upstream_status : null);
        return;
      }

      setMessage(`AI 编排完成，本次共更新 ${result.updated_count ?? 0} 个任务。`);
      if (result.diff) {
        setDiff(result.diff as ScheduleDiff);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setRunning(false);
    }
  }

  return (
    <div className="flex flex-col gap-6 p-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">
          AI 编排助手
        </h1>
        <p className="mt-2 text-sm text-zinc-400">
          选择项目并配置截止时间与每日工时约束，由 AI 生成整体排期。
        </p>
      </div>

      {error && (
        <div className="rounded-md border border-red-800 bg-red-950/40 px-4 py-2 text-sm text-red-200">
          <div>{error}</div>
          {(upstreamStatus != null || errorDetails) && (
            <div className="mt-1 text-[11px] text-red-200/80">
              {upstreamStatus != null && (
                <span className="mr-2">上游状态码：{upstreamStatus}</span>
              )}
              {errorDetails && (
                <span className="break-all">详情：{errorDetails.slice(0, 300)}</span>
              )}
            </div>
          )}
        </div>
      )}

      {message && (
        <div className="rounded-md border border-emerald-700 bg-emerald-950/40 px-4 py-2 text-sm text-emerald-200">
          {message}
        </div>
      )}

      {diff && (
        <div className="rounded-lg border border-emerald-800 bg-emerald-950/40 p-6 text-xs text-zinc-200">
          <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
            <div>
              <div className="font-medium text-emerald-300">
                本次与上次排期差异
              </div>
              <div className="mt-1 text-[11px] text-zinc-400">
                仅统计本次由 AI 调整的任务范围内的总工期变化。
              </div>
            </div>
            <div className="flex flex-col items-start gap-1 md:items-end">
              <div>
                之前：{diff.old_span.start_date ?? "-"} ~ {diff.old_span.end_date ?? "-"}{" "}
                {diff.old_span.duration_days != null ? `（${diff.old_span.duration_days} 天）` : ""}
              </div>
              <div>
                现在：{diff.new_span.start_date ?? "-"} ~ {diff.new_span.end_date ?? "-"}{" "}
                {diff.new_span.duration_days != null ? `（${diff.new_span.duration_days} 天）` : ""}
              </div>
              {diff.old_span.duration_days != null && diff.new_span.duration_days != null && (
                <div className="text-[11px] text-emerald-300">
                  总工期变化：{diff.new_span.duration_days - diff.old_span.duration_days} 天
                </div>
              )}
            </div>
          </div>

          <div className="mt-4 max-h-64 overflow-auto rounded-md border border-emerald-900/60 bg-zinc-950/60">
            <table className="min-w-full border-collapse text-[11px]">
              <thead className="bg-zinc-900/80">
                <tr>
                  <th className="border-b border-emerald-900/60 px-3 py-2 text-left font-medium text-zinc-300">
                    任务
                  </th>
                  <th className="border-b border-emerald-900/60 px-3 py-2 text-left font-medium text-zinc-300">
                    之前起止
                  </th>
                  <th className="border-b border-emerald-900/60 px-3 py-2 text-left font-medium text-zinc-300">
                    本次起止
                  </th>
                  <th className="border-b border-emerald-900/60 px-3 py-2 text-left font-medium text-zinc-300">
                    变化
                  </th>
                </tr>
              </thead>
              <tbody>
                {diff.tasks.map((task) => {
                  const oldRange =
                    task.old_start_date && task.old_end_date
                      ? `${task.old_start_date} ~ ${task.old_end_date}`
                      : "-";
                  const newRange = `${task.new_start_date} ~ ${task.new_end_date}`;
                  const status = task.changed ? "已调整" : "未变化";

                  return (
                    <tr key={task.task_id} className="odd:bg-zinc-950/40">
                      <td className="border-b border-emerald-900/40 px-3 py-2 align-top">
                        {task.title || task.task_id}
                      </td>
                      <td className="border-b border-emerald-900/40 px-3 py-2 align-top">
                        {oldRange}
                      </td>
                      <td className="border-b border-emerald-900/40 px-3 py-2 align-top">
                        {newRange}
                      </td>
                      <td className="border-b border-emerald-900/40 px-3 py-2 align-top">
                        <span
                          className={
                            task.changed
                              ? "inline-flex rounded-full bg-emerald-600/20 px-2 py-0.5 text-emerald-300"
                              : "inline-flex rounded-full bg-zinc-700/40 px-2 py-0.5 text-zinc-300"
                          }
                        >
                          {status}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className="rounded-lg border border-zinc-800 bg-zinc-900/60 p-6">
        <div className="grid gap-4 md:grid-cols-3">
          <div className="space-y-1">
            <div className="text-xs font-medium text-zinc-300">
              目标项目
            </div>
            {loadingProjects ? (
              <div className="text-xs text-zinc-500">
                正在加载项目列表…
              </div>
            ) : projects.length === 0 ? (
              <div className="text-xs text-zinc-500">
                当前没有项目，请先在“项目列表”中创建项目。
              </div>
            ) : (
              <select
                className="w-full rounded-md border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-50 outline-none ring-0 focus:border-emerald-500"
                value={projectId}
                onChange={(event) => setProjectId(event.target.value)}
              >
                <option value="">请选择一个项目</option>
                {projects.map((project) => (
                  <option key={project.id} value={project.id}>
                    {project.name}
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="space-y-1">
            <div className="text-xs font-medium text-zinc-300">
              项目截止日期（可选）
            </div>
            <DateInput
              value={dueDate}
              onChange={setDueDate}
              placeholder="选择项目截止日期"
            />
          </div>

          <div className="space-y-1">
            <div className="text-xs font-medium text-zinc-300">
              每人每日最大工时（小时）
            </div>
            <input
              type="number"
              min={1}
              max={24}
              className="w-full rounded-md border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-50 outline-none ring-0 focus:border-emerald-500"
              value={maxDailyHours}
              onChange={(event) => setMaxDailyHours(event.target.value)}
            />
          </div>
        </div>

        <div className="mt-6 flex items-center justify-between">
          <div className="text-xs text-zinc-400">
            提示：编排结果会写回任务表的 start_date/end_date，并在甘特图中实时生效。
          </div>
          <button
            type="button"
            className="inline-flex items-center justify-center rounded-md bg-emerald-500 px-4 py-2 text-sm font-medium text-zinc-950 transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-60"
            disabled={!projectId || running}
            onClick={handleRun}
          >
            {running ? "AI 正在编排…" : "运行 AI 编排"}
          </button>
        </div>
      </div>
    </div>
  );
}
