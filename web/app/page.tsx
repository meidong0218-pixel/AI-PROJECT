"use client";

import { useEffect, useMemo, useState } from "react";
import { createSupabaseBrowserClient } from "@/lib/supabase";

type BudgetSummary = {
  total: number;
  average: number;
  count: number;
  maxAmount: number;
  maxProjectName: string | null;
};

type HomeStats = {
  activeProjects: number;
  weeklyMilestones: number;
  highRisks: number;
};

type BoardView = "day" | "week" | "month";

type TaskBoardTask = {
  id: string;
  title: string;
  status: string;
  end_date: string | null;
  projectId: string;
  projectName: string;
};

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

export default function Home() {
  const supabase = useMemo(() => createSupabaseBrowserClient(), []);

  const [budgetSummary, setBudgetSummary] = useState<BudgetSummary | null>(null);
  const [stats, setStats] = useState<HomeStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [boardTasks, setBoardTasks] = useState<TaskBoardTask[]>([]);
  const [boardView, setBoardView] = useState<BoardView>("day");

  useEffect(() => {
    async function loadDashboard() {
      setLoading(true);
      setError(null);

      const now = new Date();
      const day = now.getDay() === 0 ? 7 : now.getDay();
      const weekStart = new Date(now);
      weekStart.setHours(0, 0, 0, 0);
      weekStart.setDate(weekStart.getDate() - (day - 1));
      const weekEnd = new Date(weekStart);
      weekEnd.setDate(weekEnd.getDate() + 6);
      weekEnd.setHours(23, 59, 59, 999);

      const boardRangeStart = new Date(now);
      boardRangeStart.setHours(0, 0, 0, 0);
      boardRangeStart.setDate(boardRangeStart.getDate() - 30);
      const boardRangeEnd = new Date(now);
      boardRangeEnd.setHours(23, 59, 59, 999);
      boardRangeEnd.setDate(boardRangeEnd.getDate() + 60);

      const [projectsResult, tasksResult, risksResult, boardTasksResult] = await Promise.all([
        supabase
          .from("projects")
          .select("id, name, status, budget_total")
          .not("status", "is", null),
        supabase
          .from("tasks")
          .select("id, status, end_date")
          .gte("end_date", weekStart.toISOString())
          .lte("end_date", weekEnd.toISOString()),
        supabase.from("risks").select("id, impact, probability, status"),
        supabase
          .from("tasks")
          .select("id, title, status, end_date, project_id")
          .gte("end_date", boardRangeStart.toISOString())
          .lte("end_date", boardRangeEnd.toISOString()),
      ]);

      if (projectsResult.error || tasksResult.error || risksResult.error || boardTasksResult.error) {
        const message =
          projectsResult.error?.message ??
          tasksResult.error?.message ??
          risksResult.error?.message ??
          boardTasksResult.error?.message ??
          "加载项目看板数据失败";
        setError(message);
        setLoading(false);
        return;
      }

      const projectRows =
        (projectsResult.data ?? []) as {
          id: string;
          name: string;
          status: string | null;
          budget_total: number | null;
        }[];

      const tasksRows =
        (tasksResult.data ?? []) as {
          id: string;
          status: string;
          end_date: string | null;
        }[];

      const riskRows =
        (risksResult.data ?? []) as {
          id: string;
          impact: string;
          probability: string;
          status: string | null;
        }[];

      const activeProjects = projectRows.filter((project) => project.status === "active").length;

      const weeklyMilestones = tasksRows.filter((task) => task.status === "done").length;

      const highRisks = riskRows.filter((risk) => {
        const status = risk.status ?? "open";
        if (status === "closed") {
          return false;
        }

        const impactHigh = risk.impact === "high" || risk.impact === "critical";
        const probabilityHigh = risk.probability === "high" || risk.probability === "critical";

        return impactHigh || probabilityHigh;
      }).length;

      setStats({
        activeProjects,
        weeklyMilestones,
        highRisks,
      });

      const boardTasksRows =
        (boardTasksResult.data ?? []) as {
          id: string;
          title: string;
          status: string;
          end_date: string | null;
          project_id: string;
        }[];

      if (boardTasksRows.length > 0) {
        const projectNameIndex = new Map(projectRows.map((project) => [project.id, project.name]));

        const mappedBoardTasks: TaskBoardTask[] = boardTasksRows.map((task) => ({
          id: task.id,
          title: task.title,
          status: task.status,
          end_date: task.end_date,
          projectId: task.project_id,
          projectName: projectNameIndex.get(task.project_id) ?? "未命名项目",
        }));

        setBoardTasks(mappedBoardTasks);
      } else {
        setBoardTasks([]);
      }

      const budgetRows = projectRows.filter(
        (row) => typeof row.budget_total === "number" && (row.budget_total ?? 0) > 0,
      ) as {
        id: string;
        name: string;
        status: string | null;
        budget_total: number;
      }[];

      if (budgetRows.length === 0) {
        setBudgetSummary({
          total: 0,
          average: 0,
          count: 0,
          maxAmount: 0,
          maxProjectName: null,
        });
        setLoading(false);
        return;
      }

      const total = budgetRows.reduce((sum, row) => sum + row.budget_total, 0);
      const average = total / budgetRows.length;
      const maxRow = budgetRows.reduce(
        (max, row) => (row.budget_total > max.budget_total ? row : max),
        budgetRows[0],
      );

      setBudgetSummary({
        total,
        average,
        count: budgetRows.length,
        maxAmount: maxRow.budget_total,
        maxProjectName: maxRow.name,
      });
      setLoading(false);
    }

    loadDashboard();
  }, [supabase]);

  const totalText =
    budgetSummary && budgetSummary.total > 0
      ? budgetSummary.total.toLocaleString("zh-CN", {
          style: "currency",
          currency: "CNY",
          maximumFractionDigits: 0,
        })
      : "-";

  const averageText =
    budgetSummary && budgetSummary.average > 0
      ? budgetSummary.average.toLocaleString("zh-CN", {
          style: "currency",
          currency: "CNY",
          maximumFractionDigits: 0,
        })
      : "-";

  const maxProjectLine =
    budgetSummary && budgetSummary.maxAmount > 0 && budgetSummary.maxProjectName
      ? `${budgetSummary.maxProjectName}（${budgetSummary.maxAmount.toLocaleString("zh-CN", {
          style: "currency",
          currency: "CNY",
          maximumFractionDigits: 0,
        })}）`
      : "暂无预算数据";

  const boardViewTasks = useMemo(() => {
    if (boardTasks.length === 0) {
      return [];
    }

    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const day = today.getDay() === 0 ? 7 : today.getDay();
    const weekStart = new Date(today);
    weekStart.setDate(weekStart.getDate() - (day - 1));
    const weekEnd = new Date(weekStart);
    weekEnd.setDate(weekEnd.getDate() + 6);

    const monthStart = new Date(today);
    monthStart.setDate(1);
    const monthEnd = new Date(monthStart);
    monthEnd.setMonth(monthEnd.getMonth() + 1);
    monthEnd.setDate(0);

    return boardTasks
      .filter((task) => {
        if (!task.end_date) {
          return false;
        }

        const endDate = new Date(task.end_date);
        endDate.setHours(0, 0, 0, 0);

        if (boardView === "day") {
          return endDate.getTime() === today.getTime();
        }

        if (boardView === "week") {
          return endDate >= weekStart && endDate <= weekEnd;
        }

        if (boardView === "month") {
          return endDate >= monthStart && endDate <= monthEnd;
        }

        return false;
      })
      .map((task) => {
        let warningType: "overdue" | "today" | "soon" | "none" = "none";

        if (task.end_date && task.status !== "done") {
          const endDate = new Date(task.end_date);
          endDate.setHours(0, 0, 0, 0);
          const diffDays = Math.round((endDate.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));

          if (diffDays < 0) {
            warningType = "overdue";
          } else if (diffDays === 0) {
            warningType = "today";
          } else if (diffDays > 0 && diffDays <= 3) {
            warningType = "soon";
          }
        }

        return {
          ...task,
          warningType,
        };
      });
  }, [boardTasks, boardView]);

  return (
    <div className="flex flex-col gap-4 p-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">
          项目看板
        </h1>
        <p className="mt-2 text-sm text-zinc-400">
          汇总当前咨询项目的关键进度、里程碑与风险概览。
        </p>
      </div>
      <div className="mt-6 grid gap-4 md:grid-cols-4">
        <div className="rounded-lg border border-zinc-800 bg-zinc-900/60 p-4">
          <div className="text-sm font-medium text-zinc-200">
            进行中的项目
          </div>
          <div className="mt-3 text-2xl font-semibold text-zinc-50">
            {loading || !stats ? "…" : stats.activeProjects}
          </div>
        </div>
        <div className="rounded-lg border border-zinc-800 bg-zinc-900/60 p-4">
          <div className="text-sm font-medium text-zinc-200">
            本周关键里程碑
          </div>
          <div className="mt-3 text-2xl font-semibold text-zinc-50">
            {loading || !stats ? "…" : stats.weeklyMilestones}
          </div>
        </div>
        <div className="rounded-lg border border-zinc-800 bg-zinc-900/60 p-4">
          <div className="text-sm font-medium text-zinc-200">
            高风险预警
          </div>
          <div className="mt-3 text-2xl font-semibold text-zinc-50">
            {loading || !stats ? "…" : stats.highRisks}
          </div>
        </div>
        <div className="rounded-lg border border-zinc-800 bg-zinc-900/60 p-4">
          <div className="flex items-center justify-between">
            <div className="text-sm font-medium text-zinc-200">
              项目预算概览
            </div>
            {loading && (
              <div className="text-[11px] text-zinc-500">
                加载中…
              </div>
            )}
          </div>
          {error && (
            <div className="mt-2 text-[11px] text-red-300">
              {error}
            </div>
          )}
          <div className="mt-3 text-2xl font-semibold text-emerald-400">
            {totalText}
          </div>
          <div className="mt-2 text-[11px] text-zinc-400">
            <div>
              平均预算：{averageText}
            </div>
            <div className="mt-1">
              最大预算项目：{maxProjectLine}
            </div>
          </div>
        </div>
      </div>
      <div className="mt-8 rounded-lg border border-zinc-800 bg-zinc-900/60 p-4">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div>
            <div className="text-sm font-medium text-zinc-100">
              任务时间看板
            </div>
            <div className="mt-1 text-xs text-zinc-400">
              按日 / 周 / 月查看即将到期与逾期任务，提前识别风险。
            </div>
          </div>
          <div className="inline-flex items-center gap-2 rounded-md border border-zinc-800 bg-zinc-900/80 p-1 text-xs text-zinc-300">
            <button
              type="button"
              className={`rounded px-2 py-1 ${
                boardView === "day" ? "bg-zinc-800 text-zinc-50" : ""
              }`}
              onClick={() => setBoardView("day")}
            >
              日
            </button>
            <button
              type="button"
              className={`rounded px-2 py-1 ${
                boardView === "week" ? "bg-zinc-800 text-zinc-50" : ""
              }`}
              onClick={() => setBoardView("week")}
            >
              周
            </button>
            <button
              type="button"
              className={`rounded px-2 py-1 ${
                boardView === "month" ? "bg-zinc-800 text-zinc-50" : ""
              }`}
              onClick={() => setBoardView("month")}
            >
              月
            </button>
          </div>
        </div>
        {loading ? (
          <div className="mt-4 text-xs text-zinc-400">
            正在加载任务数据…
          </div>
        ) : boardViewTasks.length === 0 ? (
          <div className="mt-4 text-xs text-zinc-400">
            当前视图下没有即将到期或本期内的任务。
          </div>
        ) : (
          <div className="mt-4 space-y-2">
            {boardViewTasks.map((task) => {
              const endDateText = task.end_date ? task.end_date.slice(0, 10) : "未设置";

              let warningLabel: string | null = null;
              let warningClass = "";

              if (task.warningType === "overdue") {
                warningLabel = "逾期";
                warningClass = "bg-red-500/20 text-red-300";
              } else if (task.warningType === "today") {
                warningLabel = "今日到期";
                warningClass = "bg-amber-500/20 text-amber-300";
              } else if (task.warningType === "soon") {
                warningLabel = "即将到期";
                warningClass = "bg-amber-500/20 text-amber-300";
              }

              return (
                <div
                  key={task.id}
                  className="flex items-center justify-between rounded-md border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs"
                >
                  <div className="flex flex-col">
                    <span className="font-medium text-zinc-50">
                      {task.title}
                    </span>
                    <span className="mt-1 text-[11px] text-zinc-400">
                      {task.projectName} · 截止：{endDateText}
                    </span>
                  </div>
                  <div className="flex flex-col items-end gap-1">
                    <span className="inline-flex rounded-full bg-zinc-800 px-2 py-0.5 text-[11px] text-zinc-100">
                      {getTaskStatusLabel(task.status)}
                    </span>
                    {warningLabel && (
                      <span
                        className={`inline-flex rounded-full px-2 py-0.5 text-[11px] ${warningClass}`}
                      >
                        {warningLabel}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
