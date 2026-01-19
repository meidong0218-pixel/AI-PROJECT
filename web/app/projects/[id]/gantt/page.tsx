"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import { Gantt, type Task as GanttTask, ViewMode } from "gantt-task-react";
import "gantt-task-react/dist/index.css";
import { createSupabaseBrowserClient } from "@/lib/supabase";

type DbTask = {
  id: string;
  title: string;
  start_date: string | null;
  end_date: string | null;
  progress: number | null;
};

type DbDependency = {
  predecessor_id: string;
  successor_id: string;
};

function buildGanttTasks(tasks: DbTask[], dependencies: DbDependency[]): GanttTask[] {
  const dependencyMap = new Map<string, string[]>();

  dependencies.forEach((dependency) => {
    const list = dependencyMap.get(dependency.successor_id) ?? [];
    list.push(dependency.predecessor_id);
    dependencyMap.set(dependency.successor_id, list);
  });

  const fallbackStart = new Date();

  return tasks.map((task) => {
    const start = task.start_date ? new Date(task.start_date) : fallbackStart;
    const end = task.end_date ? new Date(task.end_date) : new Date(start.getTime() + 24 * 60 * 60 * 1000);

    return {
      id: task.id,
      name: task.title,
      type: "task",
      start,
      end,
      progress: task.progress ?? 0,
      dependencies: dependencyMap.get(task.id),
    };
  });
}

export default function ProjectGanttPage() {
  const params = useParams();
  const projectId = params?.id as string | undefined;
  const supabase = useMemo(() => createSupabaseBrowserClient(), []);

  const [tasks, setTasks] = useState<GanttTask[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<ViewMode>(ViewMode.Week);
   const [scheduling, setScheduling] = useState(false);
   const [scheduleMessage, setScheduleMessage] = useState<string | null>(null);

  const loadData = useCallback(async (currentProjectId: string) => {
    setLoading(true);
    setError(null);

    const [{ data: taskRows, error: taskError }, { data: dependencyRows, error: dependencyError }] = await Promise.all([
      supabase
        .from("tasks")
        .select("id, title, start_date, end_date, progress")
        .eq("project_id", currentProjectId)
        .order("start_date", { ascending: true }),
      supabase
        .from("task_dependencies")
        .select("predecessor_id, successor_id")
        .eq("project_id", currentProjectId),
    ]);

    if (taskError || dependencyError) {
      setError(taskError?.message ?? dependencyError?.message ?? "加载甘特图数据失败");
      setLoading(false);
      return;
    }

    const ganttTasks = buildGanttTasks(taskRows ?? [], dependencyRows ?? []);
    setTasks(ganttTasks);
    setLoading(false);
  }, [supabase]);

  useEffect(() => {
    if (!projectId) {
      return;
    }

    loadData(projectId);
  }, [projectId, loadData]);

  async function handleRunAiSchedule() {
    if (!projectId || scheduling) {
      return;
    }

    setScheduling(true);
    setScheduleMessage(null);
    setError(null);

    try {
      const response = await fetch("/api/ai-schedule", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ project_id: projectId }),
      });

      const result = await response.json();

      if (!response.ok) {
        setError(result?.error ?? "AI 编排失败");
        setScheduling(false);
        return;
      }

      setScheduleMessage("AI 编排已完成，甘特图已更新。");
      await loadData(projectId);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setScheduling(false);
    }
  }

  if (!projectId) {
    return null;
  }

  return (
    <div className="flex flex-col gap-6 p-8">
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            项目甘特图
          </h1>
          <p className="mt-2 text-sm text-zinc-400">
            基于任务起止时间与依赖关系的动态甘特图视图。
          </p>
        </div>
        <div className="flex flex-col items-stretch gap-2 md:flex-row md:items-center">
          <div className="inline-flex items-center gap-2 rounded-md border border-zinc-800 bg-zinc-900/60 p-1 text-xs text-zinc-300">
            <button
              type="button"
              className={`rounded px-2 py-1 ${viewMode === ViewMode.Day ? "bg-zinc-800 text-zinc-50" : ""}`}
              onClick={() => setViewMode(ViewMode.Day)}
            >
              日
            </button>
            <button
              type="button"
              className={`rounded px-2 py-1 ${viewMode === ViewMode.Week ? "bg-zinc-800 text-zinc-50" : ""}`}
              onClick={() => setViewMode(ViewMode.Week)}
            >
              周
            </button>
            <button
              type="button"
              className={`rounded px-2 py-1 ${viewMode === ViewMode.Month ? "bg-zinc-800 text-zinc-50" : ""}`}
              onClick={() => setViewMode(ViewMode.Month)}
            >
              月
            </button>
          </div>
          <button
            type="button"
            className="inline-flex items-center justify-center rounded-md bg-emerald-500 px-3 py-1.5 text-xs font-medium text-zinc-950 transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-60"
            onClick={handleRunAiSchedule}
            disabled={scheduling}
          >
            {scheduling ? "AI 正在编排…" : "运行 AI 智能编排"}
          </button>
        </div>
      </div>

      {scheduleMessage && (
        <div className="rounded-md border border-emerald-700 bg-emerald-950/40 px-4 py-2 text-sm text-emerald-200">
          {scheduleMessage}
        </div>
      )}

      {error && (
        <div className="rounded-md border border-red-800 bg-red-950/40 px-4 py-2 text-sm text-red-200">
          {error}
        </div>
      )}

      {loading ? (
        <div className="mt-6 text-sm text-zinc-400">
          正在加载甘特图数据…
        </div>
      ) : tasks.length === 0 ? (
        <div className="mt-6 rounded-lg border border-dashed border-zinc-800 bg-zinc-950/40 p-8 text-sm text-zinc-400">
          当前项目还没有可展示的任务，请先在 WBS 页面创建带起止时间的任务。
        </div>
      ) : (
        <div className="mt-4 overflow-x-auto rounded-lg border border-zinc-800 bg-zinc-900/60 p-4">
          <Gantt
            tasks={tasks}
            viewMode={viewMode}
            listCellWidth="220px"
          />
        </div>
      )}
    </div>
  );
}
