"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import Link from "next/link";
import { createSupabaseBrowserClient } from "@/lib/supabase";
import { DateInput } from "@/components/date-input";

type ProjectStatus = "planning" | "active" | "paused" | "completed" | "archived";

type Project = {
  id: string;
  name: string;
  status: ProjectStatus | null;
  background: string | null;
  start_date: string | null;
  due_date: string | null;
  budget_total?: number | null;
  budget_currency?: string | null;
};

type BudgetRow = {
  id: string;
  module: string;
  owner: string;
  ownerId?: string | null;
  dayRate: string;
  days: string;
};

type ProfileOption = {
  id: string;
  email: string | null;
  full_name: string | null;
  job_title: string | null;
};

function getStatusLabel(status: ProjectStatus | null) {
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

function getStatusProgress(status: ProjectStatus | null) {
  switch (status) {
    case "planning":
      return 10;
    case "active":
      return 50;
    case "paused":
      return 30;
    case "completed":
    case "archived":
      return 100;
    default:
      return 0;
  }
}

export default function ProjectsPage() {
  const supabase = useMemo(() => createSupabaseBrowserClient(), []);
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [showNewProject, setShowNewProject] = useState(false);
  const [name, setName] = useState("");
  const [background, setBackground] = useState("");
  const [startDate, setStartDate] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [objectivesInput, setObjectivesInput] = useState("");
  const [saving, setSaving] = useState(false);
  const [budgetRows, setBudgetRows] = useState<BudgetRow[]>([]);
  const [profiles, setProfiles] = useState<ProfileOption[]>([]);

  const budgetMemberSummary = useMemo(() => {
    if (budgetRows.length === 0) {
      return [];
    }

    type SummaryRow = {
      key: string;
      name: string;
      totalDays: number;
      subtotal: number;
      itemCount: number;
    };

    const map = new Map<string, SummaryRow>();

    budgetRows.forEach((row) => {
      const rate = Number(row.dayRate);
      const days = Number(row.days);

      if (!Number.isFinite(rate) || !Number.isFinite(days) || rate <= 0 || days <= 0) {
        return;
      }

      const subtotal = rate * days;

      if (!Number.isFinite(subtotal) || subtotal <= 0) {
        return;
      }

      const nameBase = row.owner.trim() || row.module.trim() || "未指定负责人";
      const key = row.ownerId || nameBase;

      const existing = map.get(key);

      if (!existing) {
        map.set(key, {
          key,
          name: nameBase,
          totalDays: days,
          subtotal,
          itemCount: 1,
        });
        return;
      }

      existing.totalDays += days;
      existing.subtotal += subtotal;
      existing.itemCount += 1;
    });

    return Array.from(map.values()).sort((a, b) => b.subtotal - a.subtotal);
  }, [budgetRows]);

  useEffect(() => {
    async function loadProjects() {
      setLoading(true);
      setError(null);

      const [projectsResult, profilesResult] = await Promise.all([
        supabase
          .from("projects")
          .select("id, name, status, background, start_date, due_date, budget_total, budget_currency")
          .order("created_at", { ascending: false }),
        supabase
          .from("profiles")
          .select("id, email, full_name, job_title")
          .order("created_at", { ascending: true }),
      ]);

      if (projectsResult.error) {
        setError(projectsResult.error.message);
      } else {
        setProjects(projectsResult.data ?? []);
      }

      if (profilesResult.error) {
        setError((previous) =>
          previous ? `${previous}；成员信息加载失败：${profilesResult.error?.message}` : profilesResult.error?.message,
        );
      } else {
        setProfiles((profilesResult.data ?? []) as ProfileOption[]);
      }

      setLoading(false);
    }

    loadProjects();
  }, [supabase]);

  async function handleCreateProject(event: FormEvent) {
    event.preventDefault();

    if (!name.trim()) {
      return;
    }

    if (startDate && dueDate && startDate > dueDate) {
      setError("项目开始日期不能晚于截止日期");
      return;
    }

    setSaving(true);
    setError(null);

    let objectives: unknown = [];

    if (objectivesInput.trim()) {
      try {
        objectives = JSON.parse(objectivesInput);
      } catch {
        objectives = [
          {
            title: "项目目标",
            note: objectivesInput.trim(),
          },
        ];
      }
    }

    const validBudgetItems = budgetRows
      .map((row) => {
        const rate = Number(row.dayRate);
        const days = Number(row.days);

        if (!Number.isFinite(rate) || !Number.isFinite(days) || rate <= 0 || days <= 0) {
          return null;
        }

        const subtotal = rate * days;

        if (!Number.isFinite(subtotal) || subtotal <= 0) {
          return null;
        }

        return {
          row,
          subtotal,
        };
      })
      .filter((item) => item !== null) as { row: BudgetRow; subtotal: number }[];

    const budgetTotal = validBudgetItems.reduce((sum, item) => sum + item.subtotal, 0);

    const { data: insertedProject, error } = await supabase
      .from("projects")
      .insert({
        name: name.trim(),
        background: background.trim() || null,
        objectives,
        start_date: startDate || null,
        due_date: dueDate || null,
        ...(budgetTotal > 0
          ? {
              budget_total: budgetTotal,
              budget_currency: "CNY",
            }
          : {}),
      })
      .select("id")
      .single();

    if (error) {
      setError(error.message);
      setSaving(false);
      return;
    }

    if (insertedProject && validBudgetItems.length > 0) {
      const budgetPayload = validBudgetItems.map((item) => {
        const moduleLabel = item.row.module.trim();
        const ownerLabel = item.row.owner.trim();

        let itemName = moduleLabel || "未命名模块";

        if (ownerLabel) {
          itemName = `${itemName} - ${ownerLabel}`;
        }

        return {
          project_id: insertedProject.id,
          item_name: itemName,
          category: "labor",
          planned_amount: item.subtotal,
          actual_amount: 0,
        };
      });

      const { error: budgetsError } = await supabase.from("budgets").insert(budgetPayload);

      if (budgetsError) {
        setError(`项目已创建，但预算明细写入失败：${budgetsError.message}`);
      }
    }

    if (insertedProject) {
      const uniqueMemberIds = Array.from(
        new Set(
          budgetRows
            .map((row) => row.ownerId)
            .filter((value): value is string => Boolean(value)),
        ),
      );

      if (uniqueMemberIds.length > 0) {
        const memberPayload = uniqueMemberIds.map((userId) => ({
          project_id: insertedProject.id,
          user_id: userId,
          role: "consultant",
        }));

        const { error: membersError } = await supabase
          .from("project_members")
          .insert(memberPayload);

        if (membersError) {
          setError((previous) =>
            previous
              ? `${previous}；成员联动失败：${membersError.message}`
              : `成员联动失败：${membersError.message}`,
          );
        }
      }
    }

    setName("");
    setBackground("");
    setObjectivesInput("");
    setStartDate("");
    setDueDate("");
    setBudgetRows([]);
    setShowNewProject(false);

    const { data } = await supabase
      .from("projects")
      .select("id, name, status, background, start_date, due_date, budget_total, budget_currency")
      .order("created_at", { ascending: false });

    setProjects(data ?? []);
    setSaving(false);
  }

  return (
    <div className="flex flex-col gap-4 p-8">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            项目列表
          </h1>
          <p className="mt-2 text-sm text-zinc-400">
            管理所有咨询项目的基础信息，并为后续甘特图与 AI 编排提供输入。
          </p>
        </div>
        <button
          type="button"
          className="rounded-md bg-emerald-500 px-4 py-2 text-sm font-medium text-zinc-950 transition hover:bg-emerald-400"
          onClick={() => setShowNewProject(true)}
        >
          新建项目
        </button>
      </div>

      {error && (
        <div className="mt-4 rounded-md border border-red-800 bg-red-950/40 px-4 py-2 text-sm text-red-200">
          {error}
        </div>
      )}

      {loading ? (
        <div className="mt-10 text-sm text-zinc-400">
          正在加载项目数据…
        </div>
      ) : projects.length === 0 ? (
        <div className="mt-10 rounded-lg border border-dashed border-zinc-800 bg-zinc-950/40 p-8 text-sm text-zinc-400">
          当前还没有项目，请点击右上角“新建项目”开始创建第一个项目。
        </div>
      ) : (
        <div className="mt-6 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {projects.map((project) => {
            const progress = getStatusProgress(project.status);

            return (
              <Link
                key={project.id}
                href={`/projects/${project.id}`}
                className="flex flex-col rounded-lg border border-zinc-800 bg-zinc-900/60 p-4 transition hover:border-emerald-500/70 hover:bg-zinc-900"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="text-base font-medium text-zinc-50">
                    {project.name}
                  </div>
                  <span className="inline-flex items-center rounded-full bg-zinc-800 px-2 py-0.5 text-xs text-zinc-200">
                    {getStatusLabel(project.status)}
                  </span>
                </div>
                {project.background && (
                  <p className="mt-3 line-clamp-3 text-xs text-zinc-400">
                    {project.background}
                  </p>
                )}
                {(project.start_date || project.due_date) && (
                  <div className="mt-2 text-[11px] text-zinc-500">
                    {project.start_date && project.due_date
                      ? `起止：${project.start_date} ~ ${project.due_date}`
                      : project.start_date
                        ? `开始：${project.start_date}`
                        : `截止：${project.due_date}`}
                  </div>
                )}
                {(project.budget_total ?? 0) > 0 && (
                  <div className="mt-3 text-xs text-zinc-400">
                    <span className="text-zinc-500">
                      项目预算：
                    </span>
                    <span className="ml-1 font-medium text-emerald-400">
                      {(project.budget_total ?? 0).toLocaleString("zh-CN", {
                        style: "currency",
                        currency: project.budget_currency || "CNY",
                        maximumFractionDigits: 0,
                      })}
                    </span>
                  </div>
                )}
                <div className="mt-4">
                  <div className="flex items-center justify-between text-xs text-zinc-400">
                    <span>项目进度</span>
                    <span>{progress}%</span>
                  </div>
                  <div className="mt-2 h-2 w-full rounded-full bg-zinc-800">
                    <div
                      className="h-full rounded-full bg-emerald-500"
                      style={{ width: `${progress}%` }}
                    />
                  </div>
                </div>
              </Link>
            );
          })}
        </div>
      )}

      {showNewProject && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60">
          <div className="w-full max-w-lg rounded-lg border border-zinc-800 bg-zinc-950 p-6">
            <h2 className="text-lg font-semibold text-zinc-50">
              新建项目
            </h2>
            <p className="mt-1 text-xs text-zinc-400">
              至少填写项目名称，目标信息会作为 objectives JSON 存入数据库。
            </p>
            <form className="mt-4 space-y-4" onSubmit={handleCreateProject}>
              <div className="space-y-1">
                <label className="text-xs font-medium text-zinc-200">
                  项目名称
                </label>
                <input
                  className="w-full rounded-md border border-zinc-800 bg-zinc-900 px-3 py-2 text-sm text-zinc-50 outline-none ring-0 focus:border-emerald-500"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  placeholder="例如：组织架构重组咨询项目"
                  required
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-zinc-200">
                  项目背景
                </label>
                <textarea
                  className="min-h-[80px] w-full rounded-md border border-zinc-800 bg-zinc-900 px-3 py-2 text-sm text-zinc-50 outline-none ring-0 focus:border-emerald-500"
                  value={background}
                  onChange={(event) => setBackground(event.target.value)}
                  placeholder="简要描述客户现状、痛点与项目发起原因"
                />
              </div>
              <div className="grid gap-3 md:grid-cols-2">
                <div className="space-y-1">
                  <label className="text-xs font-medium text-zinc-200">
                    项目开始日期（可选）
                  </label>
                  <DateInput
                    value={startDate}
                    onChange={setStartDate}
                    placeholder="选择项目开始日期"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium text-zinc-200">
                    项目截止日期（可选）
                  </label>
                  <DateInput
                    value={dueDate}
                    onChange={setDueDate}
                    placeholder="选择项目截止日期"
                  />
                </div>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-zinc-200">
                  项目目标 / Objectives(JSON)
                </label>
                <textarea
                  className="min-h-[100px] w-full rounded-md border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs text-zinc-50 outline-none ring-0 focus:border-emerald-500"
                  value={objectivesInput}
                  onChange={(event) => setObjectivesInput(event.target.value)}
                  placeholder='可以输入 JSON，例如：[{"objective":"降低物流成本","kpi":"10%"}]；如果直接输入文本，将自动封装为简单数组。'
                />
              </div>
              <div className="space-y-2 rounded-md border border-zinc-800 bg-zinc-950/60 p-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs font-medium text-zinc-200">
                    项目预算测算表（按模块 / 负责人 / 人天单价）
                  </div>
                  <button
                    type="button"
                    className="rounded-md border border-zinc-700 px-2 py-1 text-xs text-zinc-200 hover:bg-zinc-900"
                    onClick={() =>
                      setBudgetRows((rows) => [
                        ...rows,
                        {
                          id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
                          module: "",
                          owner: "",
                          dayRate: "",
                          days: "",
                        },
                      ])
                    }
                    disabled={saving}
                  >
                    新增预算行
                  </button>
                </div>
                {budgetRows.length === 0 ? (
                  <div className="text-[11px] text-zinc-500">
                    可选：为本项目配置预算行，例如“组织模块 / 张三 / 8000 元/人天 / 10 天”等，用于测算总预算。
                  </div>
                ) : (
                  <>
                    <div className="overflow-x-auto">
                      <table className="min-w-full text-[11px] text-zinc-200">
                        <thead>
                          <tr className="border-b border-zinc-800 text-zinc-400">
                            <th className="px-2 py-1 text-left font-normal">
                              项目模块
                            </th>
                            <th className="px-2 py-1 text-left font-normal">
                              负责人
                            </th>
                            <th className="px-2 py-1 text-right font-normal">
                              人天单价(￥)
                            </th>
                            <th className="px-2 py-1 text-right font-normal">
                              天数
                            </th>
                            <th className="px-2 py-1 text-right font-normal">
                              模块小计(￥)
                            </th>
                            <th className="px-2 py-1" />
                          </tr>
                        </thead>
                        <tbody>
                          {budgetRows.map((row) => {
                          const rate = Number(row.dayRate);
                          const days = Number(row.days);
                          const subtotal = Number.isFinite(rate) && Number.isFinite(days) && rate > 0 && days > 0 ? rate * days : 0;

                          return (
                            <tr key={row.id} className="border-b border-zinc-900">
                              <td className="px-2 py-1">
                                <input
                                  className="w-full rounded border border-zinc-800 bg-zinc-950 px-2 py-1 text-[11px] text-zinc-50 outline-none ring-0 focus:border-emerald-500"
                                  placeholder="组织 / 流程 / IT 系统…"
                                  value={row.module}
                                  onChange={(event) =>
                                    setBudgetRows((rows) =>
                                      rows.map((item) =>
                                        item.id === row.id
                                          ? {
                                              ...item,
                                              module: event.target.value,
                                            }
                                          : item,
                                      ),
                                    )
                                  }
                                  disabled={saving}
                                />
                              </td>
                              <td className="px-2 py-1">
                                {profiles.length > 0 && (
                                  <select
                                    className="mb-1 w-full rounded border border-zinc-800 bg-zinc-950 px-2 py-1 text-[11px] text-zinc-50 outline-none ring-0 focus:border-emerald-500"
                                    value={row.ownerId ?? ""}
                                    onChange={(event) => {
                                      const value = event.target.value;

                                      setBudgetRows((rows) =>
                                        rows.map((item) => {
                                          if (item.id !== row.id) {
                                            return item;
                                          }

                                          if (!value) {
                                            return {
                                              ...item,
                                              ownerId: null,
                                            };
                                          }

                                          const profile = profiles.find(
                                            (option) => option.id === value,
                                          );

                                          const displayName =
                                            profile?.full_name ||
                                            profile?.email ||
                                            "未命名成员";

                                          return {
                                            ...item,
                                            ownerId: profile?.id ?? null,
                                            owner: displayName,
                                          };
                                        }),
                                      );
                                    }}
                                    disabled={saving}
                                  >
                                    <option value="">
                                      从系统成员选择（可选）
                                    </option>
                                    {profiles.map((profile) => {
                                      const name =
                                        profile.full_name ||
                                        profile.email ||
                                        "未命名成员";
                                      const jobTitle = profile.job_title
                                        ? ` / ${profile.job_title}`
                                        : "";

                                      return (
                                        <option key={profile.id} value={profile.id}>
                                          {name}
                                          {jobTitle}
                                        </option>
                                      );
                                    })}
                                  </select>
                                )}
                                <input
                                  className="w-full rounded border border-zinc-800 bg-zinc-950 px-2 py-1 text-[11px] text-zinc-50 outline-none ring-0 focus:border-emerald-500"
                                  placeholder="负责人姓名"
                                  value={row.owner}
                                  onChange={(event) =>
                                    setBudgetRows((rows) =>
                                      rows.map((item) =>
                                        item.id === row.id
                                          ? {
                                              ...item,
                                              owner: event.target.value,
                                              ownerId: null,
                                            }
                                          : item,
                                      ),
                                    )
                                  }
                                  disabled={saving}
                                />
                              </td>
                              <td className="px-2 py-1 text-right">
                                <input
                                  className="w-24 rounded border border-zinc-800 bg-zinc-950 px-2 py-1 text-right text-[11px] text-zinc-50 outline-none ring-0 focus:border-emerald-500"
                                  inputMode="decimal"
                                  placeholder="8000"
                                  value={row.dayRate}
                                  onChange={(event) =>
                                    setBudgetRows((rows) =>
                                      rows.map((item) =>
                                        item.id === row.id
                                          ? {
                                              ...item,
                                              dayRate: event.target.value,
                                            }
                                          : item,
                                      ),
                                    )
                                  }
                                  disabled={saving}
                                />
                              </td>
                              <td className="px-2 py-1 text-right">
                                <input
                                  className="w-20 rounded border border-zinc-800 bg-zinc-950 px-2 py-1 text-right text-[11px] text-zinc-50 outline-none ring-0 focus:border-emerald-500"
                                  inputMode="numeric"
                                  placeholder="10"
                                  value={row.days}
                                  onChange={(event) =>
                                    setBudgetRows((rows) =>
                                      rows.map((item) =>
                                        item.id === row.id
                                          ? {
                                              ...item,
                                              days: event.target.value,
                                            }
                                          : item,
                                      ),
                                    )
                                  }
                                  disabled={saving}
                                />
                              </td>
                              <td className="px-2 py-1 text-right text-[11px] text-zinc-100">
                                {subtotal > 0 ? subtotal.toLocaleString("zh-CN") : "-"}
                              </td>
                              <td className="px-2 py-1 text-right">
                                <button
                                  type="button"
                                  className="text-[11px] text-zinc-500 hover:text-red-400"
                                  onClick={() =>
                                    setBudgetRows((rows) => rows.filter((item) => item.id !== row.id))
                                  }
                                  disabled={saving}
                                >
                                  删除
                                </button>
                              </td>
                            </tr>
                            );
                          })}
                        </tbody>
                        <tfoot>
                          <tr>
                            <td className="px-2 py-2 text-right text-[11px] text-zinc-400" colSpan={4}>
                              预算合计(￥)
                            </td>
                            <td className="px-2 py-2 text-right text-[11px] font-semibold text-emerald-400">
                              {(() => {
                                const total = budgetRows.reduce((sum, row) => {
                                  const rate = Number(row.dayRate);
                                  const days = Number(row.days);

                                  if (!Number.isFinite(rate) || !Number.isFinite(days) || rate <= 0 || days <= 0) {
                                    return sum;
                                  }

                                  const subtotal = rate * days;

                                  if (!Number.isFinite(subtotal) || subtotal <= 0) {
                                    return sum;
                                  }

                                  return sum + subtotal;
                                }, 0);

                                return total > 0 ? total.toLocaleString("zh-CN") : "-";
                              })()}
                            </td>
                            <td />
                          </tr>
                        </tfoot>
                      </table>
                    </div>
                    {budgetMemberSummary.length > 0 && (
                      <div className="mt-3 rounded-md border border-zinc-800 bg-zinc-950/80 p-2">
                        <div className="text-[11px] font-medium text-zinc-200">
                          团队人天与预算分布预览
                        </div>
                        <div className="mt-2 overflow-x-auto">
                          <table className="min-w-full text-[11px] text-zinc-200">
                            <thead>
                              <tr className="border-b border-zinc-800 text-zinc-400">
                                <th className="px-2 py-1 text-left font-normal">
                                  成员 / 负责人
                                </th>
                                <th className="px-2 py-1 text-right font-normal">
                                  关联模块数
                                </th>
                                <th className="px-2 py-1 text-right font-normal">
                                  合计人天
                                </th>
                                <th className="px-2 py-1 text-right font-normal">
                                  预算合计(￥)
                                </th>
                              </tr>
                            </thead>
                            <tbody>
                              {budgetMemberSummary.map((item) => (
                                <tr key={item.key} className="border-b border-zinc-900">
                                  <td className="px-2 py-1">
                                    <span className="text-zinc-50">
                                      {item.name}
                                    </span>
                                  </td>
                                  <td className="px-2 py-1 text-right text-zinc-200">
                                    {item.itemCount}
                                  </td>
                                  <td className="px-2 py-1 text-right text-zinc-200">
                                    {item.totalDays.toLocaleString("zh-CN")}
                                  </td>
                                  <td className="px-2 py-1 text-right text-emerald-300">
                                    {item.subtotal > 0
                                      ? item.subtotal.toLocaleString("zh-CN")
                                      : "-"}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    )}
                  </>
                )}
              </div>
              <div className="mt-6 flex justify-end gap-2">
                <button
                  type="button"
                  className="rounded-md border border-zinc-700 px-4 py-2 text-xs font-medium text-zinc-200 hover:bg-zinc-900"
                  onClick={() => setShowNewProject(false)}
                  disabled={saving}
                >
                  取消
                </button>
                <button
                  type="submit"
                  className="rounded-md bg-emerald-500 px-4 py-2 text-xs font-medium text-zinc-950 hover:bg-emerald-400 disabled:opacity-60"
                  disabled={saving}
                >
                  {saving ? "保存中…" : "保存项目"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
