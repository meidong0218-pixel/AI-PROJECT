"use client";

import { useEffect, useMemo, useState } from "react";
import { createSupabaseBrowserClient } from "@/lib/supabase";

type RiskLevel = "critical" | "high" | "medium" | "low";

type RiskStatus = "open" | "mitigated" | "closed";

type RiskRow = {
  id: string;
  project_id: string | null;
  description: string;
  impact: RiskLevel;
  probability: RiskLevel;
  mitigation_plan: string | null;
  status: string | null;
  created_at: string;
  projects?: {
    name: string | null;
  } | null;
};

type FilterOption = "all" | RiskLevel;

type StatusFilterOption = "all" | RiskStatus;

function normalizeProjectRef(raw: unknown) {
  if (!raw) {
    return null;
  }

  const candidate = Array.isArray(raw) ? raw[0] : raw;

  if (!candidate || typeof candidate !== "object") {
    return null;
  }

  const record = candidate as Record<string, unknown>;
  const nameRaw = record.name;

  return {
    name: typeof nameRaw === "string" ? nameRaw : null,
  };
}

function normalizeRiskRows(raw: unknown): RiskRow[] {
  if (!Array.isArray(raw)) {
    return [];
  }

  return raw.reduce<RiskRow[]>((accumulator, item) => {
    if (!item || typeof item !== "object") {
      return accumulator;
    }

    const record = item as Record<string, unknown>;
    const id = record.id;
    const description = record.description;
    const impact = record.impact;
    const probability = record.probability;
    const createdAt = record.created_at;

    if (
      typeof id !== "string" ||
      typeof description !== "string" ||
      typeof impact !== "string" ||
      typeof probability !== "string" ||
      typeof createdAt !== "string"
    ) {
      return accumulator;
    }

    const projectIdRaw = record.project_id;
    const projectId =
      typeof projectIdRaw === "string" ? projectIdRaw : projectIdRaw == null ? null : String(projectIdRaw);

    const mitigationPlanRaw = record.mitigation_plan;
    const mitigationPlan =
      typeof mitigationPlanRaw === "string"
        ? mitigationPlanRaw
        : mitigationPlanRaw == null
          ? null
          : String(mitigationPlanRaw);

    const statusRaw = record.status;
    const status = typeof statusRaw === "string" ? statusRaw : statusRaw == null ? null : String(statusRaw);

    accumulator.push({
      id,
      project_id: projectId,
      description,
      impact: impact as RiskLevel,
      probability: probability as RiskLevel,
      mitigation_plan: mitigationPlan,
      status,
      created_at: createdAt,
      projects: normalizeProjectRef(record.projects),
    });

    return accumulator;
  }, []);
}

function getImpactLabel(level: RiskLevel) {
  switch (level) {
    case "critical":
      return "极高";
    case "high":
      return "高";
    case "medium":
      return "中";
    case "low":
      return "低";
    default:
      return level;
  }
}

function getImpactBadgeClass(level: RiskLevel) {
  if (level === "critical") {
    return "bg-red-900/60 text-red-100 border-red-700/80";
  }

  if (level === "high") {
    return "bg-orange-900/60 text-orange-100 border-orange-700/80";
  }

  if (level === "medium") {
    return "bg-amber-900/40 text-amber-100 border-amber-700/70";
  }

  return "bg-zinc-900/60 text-zinc-100 border-zinc-700/70";
}

function getStatusLabel(status: RiskStatus | null) {
  switch (status) {
    case "open":
      return "未处理";
    case "mitigated":
      return "已缓解";
    case "closed":
      return "已关闭";
    default:
      return "未知";
  }
}

function getStatusBadgeClass(status: RiskStatus | null) {
  if (status === "open") {
    return "bg-red-900/50 text-red-100 border-red-700/80";
  }

  if (status === "mitigated") {
    return "bg-emerald-900/40 text-emerald-100 border-emerald-700/70";
  }

  if (status === "closed") {
    return "bg-zinc-900/60 text-zinc-200 border-zinc-700/70";
  }

  return "bg-zinc-900/60 text-zinc-200 border-zinc-700/70";
}

export default function RisksPage() {
  const supabase = useMemo(() => createSupabaseBrowserClient(), []);

  const [risks, setRisks] = useState<RiskRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [impactFilter, setImpactFilter] = useState<FilterOption>("all");
  const [probabilityFilter, setProbabilityFilter] = useState<FilterOption>("all");
  const [statusFilter, setStatusFilter] = useState<StatusFilterOption>("all");

  useEffect(() => {
    async function loadRisks() {
      setLoading(true);
      setError(null);

      const { data, error } = await supabase
        .from("risks")
        .select("id, project_id, description, impact, probability, mitigation_plan, status, created_at, projects(name)")
        .order("created_at", { ascending: false });

      if (error) {
        setError(error.message);
        setLoading(false);
        return;
      }

      setRisks(normalizeRiskRows(data));
      setLoading(false);
    }

    loadRisks();
  }, [supabase]);

  const filteredRisks = risks.filter((risk) => {
    if (impactFilter !== "all" && risk.impact !== impactFilter) {
      return false;
    }

    if (probabilityFilter !== "all" && risk.probability !== probabilityFilter) {
      return false;
    }

    const normalizedStatus = (risk.status ?? "open") as RiskStatus;

    if (statusFilter !== "all" && normalizedStatus !== statusFilter) {
      return false;
    }

    return true;
  });

  return (
    <div className="flex flex-col gap-6 p-8">
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            风险预警
          </h1>
          <p className="mt-2 text-sm text-zinc-400">
            管理项目风险等级、发生概率与应对措施，并展示预警列表。
          </p>
        </div>
        <div className="flex flex-col gap-2 text-xs text-zinc-400 md:flex-row md:items-center">
          <div className="flex items-center gap-2">
            <span>按影响程度筛选</span>
            <select
              className="rounded-md border border-zinc-800 bg-zinc-950 px-2 py-1 text-xs text-zinc-50 outline-none ring-0 focus:border-emerald-500"
              value={impactFilter}
              onChange={(event) => setImpactFilter(event.target.value as FilterOption)}
            >
              <option value="all">全部</option>
              <option value="critical">极高</option>
              <option value="high">高</option>
              <option value="medium">中</option>
              <option value="low">低</option>
            </select>
          </div>
          <div className="flex items-center gap-2">
            <span>按发生概率筛选</span>
            <select
              className="rounded-md border border-zinc-800 bg-zinc-950 px-2 py-1 text-xs text-zinc-50 outline-none ring-0 focus:border-emerald-500"
              value={probabilityFilter}
              onChange={(event) => setProbabilityFilter(event.target.value as FilterOption)}
            >
              <option value="all">全部</option>
              <option value="critical">极高</option>
              <option value="high">高</option>
              <option value="medium">中</option>
              <option value="low">低</option>
            </select>
          </div>
          <div className="flex items-center gap-2">
            <span>按风险状态筛选</span>
            <select
              className="rounded-md border border-zinc-800 bg-zinc-950 px-2 py-1 text-xs text-zinc-50 outline-none ring-0 focus:border-emerald-500"
              value={statusFilter}
              onChange={(event) => setStatusFilter(event.target.value as StatusFilterOption)}
            >
              <option value="all">全部</option>
              <option value="open">未处理</option>
              <option value="mitigated">已缓解</option>
              <option value="closed">已关闭</option>
            </select>
          </div>
        </div>
      </div>

      {error && (
        <div className="rounded-md border border-red-800 bg-red-950/40 px-4 py-2 text-sm text-red-200">
          {error}
        </div>
      )}

      {loading ? (
        <div className="mt-6 text-sm text-zinc-400">
          正在加载风险列表…
        </div>
      ) : filteredRisks.length === 0 ? (
        <div className="mt-6 rounded-lg border border-dashed border-zinc-800 bg-zinc-950/40 p-8 text-sm text-zinc-400">
          当前没有符合条件的风险记录。
        </div>
      ) : (
        <div className="mt-4 overflow-x-auto rounded-lg border border-zinc-800 bg-zinc-900/60">
          <table className="min-w-full divide-y divide-zinc-800 text-sm">
            <thead className="bg-zinc-900/80 text-xs uppercase tracking-wide text-zinc-400">
              <tr>
                <th className="px-4 py-3 text-left">项目</th>
                <th className="px-4 py-3 text-left">风险描述</th>
                <th className="px-4 py-3 text-left">影响</th>
                <th className="px-4 py-3 text-left">发生概率</th>
                <th className="px-4 py-3 text-left">状态</th>
                <th className="px-4 py-3 text-left">应对措施</th>
                <th className="px-4 py-3 text-left">创建时间</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800">
              {filteredRisks.map((risk) => {
                const impactLabel = getImpactLabel(risk.impact);
                const probabilityLabel = getImpactLabel(risk.probability);
                const status = (risk.status ?? "open") as RiskStatus;
                const createdDate = new Date(risk.created_at);

                return (
                  <tr key={risk.id} className="hover:bg-zinc-900/60">
                    <td className="max-w-[200px] px-4 py-3 align-top text-xs text-zinc-300">
                      {risk.projects?.name ?? "未关联项目"}
                    </td>
                    <td className="max-w-[320px] px-4 py-3 align-top text-xs text-zinc-100">
                      <div className="line-clamp-3">
                        {risk.description}
                      </div>
                    </td>
                    <td className="px-4 py-3 align-top text-xs">
                      <span className={`inline-flex items-center rounded-full border px-2 py-0.5 ${getImpactBadgeClass(risk.impact)}`}>
                        {impactLabel}
                      </span>
                    </td>
                    <td className="px-4 py-3 align-top text-xs">
                      <span className={`inline-flex items-center rounded-full border px-2 py-0.5 ${getImpactBadgeClass(risk.probability)}`}>
                        {probabilityLabel}
                      </span>
                    </td>
                    <td className="px-4 py-3 align-top text-xs">
                      <span className={`inline-flex items-center rounded-full border px-2 py-0.5 ${getStatusBadgeClass(status)}`}>
                        {getStatusLabel(status)}
                      </span>
                    </td>
                    <td className="max-w-[260px] px-4 py-3 align-top text-xs text-zinc-300">
                      {risk.mitigation_plan ? (
                        <div className="line-clamp-3">
                          {risk.mitigation_plan}
                        </div>
                      ) : (
                        <span className="text-zinc-500">
                          暂无应对措施
                        </span>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 align-top text-xs text-zinc-400">
                      {Number.isNaN(createdDate.getTime())
                        ? "-"
                        : createdDate.toLocaleString("zh-CN", {
                            year: "numeric",
                            month: "2-digit",
                            day: "2-digit",
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
