"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { notFound, useParams } from "next/navigation";
import { createSupabaseBrowserClient } from "@/lib/supabase";
import { DateInput } from "@/components/date-input";

type TaskStatus = "todo" | "in_progress" | "review" | "done" | "blocked";

type Task = {
  id: string;
  title: string;
  status: TaskStatus;
  module_tag: string | null;
  parent_id: string | null;
  start_date: string | null;
  end_date: string | null;
  assigned_to: string | null;
  estimated_hours: number | null;
};

type TaskNode = Task & {
  children: TaskNode[];
};

type Budget = {
  id: string;
  item_name: string;
  planned_amount: number | string | null;
  actual_amount: number | string | null;
};

type Project = {
  id: string;
  name: string;
  start_date?: string | null;
  due_date?: string | null;
  budget_total?: number | null;
  budget_currency?: string | null;
};

type MemberProfile = {
  id: string;
  email: string | null;
  full_name: string | null;
  job_title: string | null;
};

type ProjectMember = {
  user_id: string;
  role: string | null;
  profiles: {
    email: string | null;
    full_name: string | null;
    job_title: string | null;
  } | null;
};

type MemberDisplay = {
  name: string;
  email: string | null;
  role: string | null;
};

type MemberWorkload = {
  userId: string;
  name: string;
  roleLabel: string;
  taskCount: number;
  openTaskCount: number;
  totalEstimatedHours: number;
};

function getTaskStatusLabel(status: TaskStatus) {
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
  }
}

function getMemberRoleLabel(role: string | null | undefined) {
  switch (role) {
    case "pm":
      return "项目经理";
    case "consultant":
      return "顾问";
    case "client_stakeholder":
      return "客户干系人";
    case "analyst":
      return "分析师";
    default:
      return "未设置角色";
  }
}

function normalizeMemberProfile(raw: unknown) {
  if (!raw || typeof raw !== "object") {
    return null;
  }

  const record = raw as Record<string, unknown>;

  return {
    email: typeof record.email === "string" ? record.email : null,
    full_name: typeof record.full_name === "string" ? record.full_name : null,
    job_title: typeof record.job_title === "string" ? record.job_title : null,
  };
}

function normalizeProjectMembers(raw: unknown): ProjectMember[] {
  if (!Array.isArray(raw)) {
    return [];
  }

  return raw
    .map((item) => {
      if (!item || typeof item !== "object") {
        return null;
      }

      const record = item as Record<string, unknown>;
      const userIdRaw = record.user_id;

      if (typeof userIdRaw !== "string" || !userIdRaw) {
        return null;
      }

      const roleRaw = record.role;
      const role = typeof roleRaw === "string" ? roleRaw : roleRaw == null ? null : String(roleRaw);

      const profilesRaw = record.profiles;
      const profileCandidate = Array.isArray(profilesRaw) ? profilesRaw[0] : profilesRaw;
      const profiles = normalizeMemberProfile(profileCandidate);

      return {
        user_id: userIdRaw,
        role,
        profiles,
      } satisfies ProjectMember;
    })
    .filter((value): value is ProjectMember => value !== null);
}

function extractBudgetModuleLabel(itemName: string) {
  const normalized = itemName.trim();

  if (!normalized) {
    return "";
  }

  const splitIndex = normalized.indexOf(" - ");

  if (splitIndex === -1) {
    return normalized;
  }

  return normalized.slice(0, splitIndex).trim();
}

function buildTaskTree(tasks: Task[]): TaskNode[] {
  const nodes = new Map<string, TaskNode>();
  const roots: TaskNode[] = [];

  tasks.forEach((task) => {
    nodes.set(task.id, { ...task, children: [] });
  });

  nodes.forEach((node) => {
    if (node.parent_id && nodes.has(node.parent_id)) {
      const parent = nodes.get(node.parent_id);
      if (parent) {
        parent.children.push(node);
      }
    } else {
      roots.push(node);
    }
  });

  return roots;
}

function getNextStatus(current: TaskStatus): TaskStatus {
  const flow: TaskStatus[] = [
    "todo",
    "in_progress",
    "review",
    "done",
    "blocked",
  ];

  const index = flow.indexOf(current);

  if (index === -1 || index === flow.length - 1) {
    return flow[0];
  }

  return flow[index + 1];
}

export default function ProjectDetailPage() {
  const params = useParams();
  const projectId = params?.id as string | undefined;
  const supabase = useMemo(() => createSupabaseBrowserClient(), []);

  const [project, setProject] = useState<Project | null>(null);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [budgets, setBudgets] = useState<Budget[]>([]);
  const [budgetEditing, setBudgetEditing] = useState<Record<string, string>>({});
  const [updatingBudgetId, setUpdatingBudgetId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [members, setMembers] = useState<ProjectMember[]>([]);
  const [allProfiles, setAllProfiles] = useState<MemberProfile[]>([]);
  const [newMemberProfileId, setNewMemberProfileId] = useState("");
  const [newMemberRole, setNewMemberRole] = useState("consultant");
  const [addingMember, setAddingMember] = useState(false);
  const [removingMemberUserId, setRemovingMemberUserId] = useState<string | null>(null);

  const [title, setTitle] = useState("");
  const [moduleTag, setModuleTag] = useState("");
  const [status, setStatus] = useState<TaskStatus>("todo");
  const [saving, setSaving] = useState(false);
  const [parentId, setParentId] = useState<string>("");
  const [taskStartDate, setTaskStartDate] = useState("");
  const [taskEndDate, setTaskEndDate] = useState("");
  const [linkedBudgetId, setLinkedBudgetId] = useState<string>("");
  const [taskBudgetAmount, setTaskBudgetAmount] = useState("");

  const [assignedTo, setAssignedTo] = useState<string>("");
  const [estimatedHours, setEstimatedHours] = useState("");
  const [taskAssigneeFilter, setTaskAssigneeFilter] = useState<string | null>(null);

  const taskSpan = useMemo<{ start: string | null; end: string | null } | null>(() => {
    if (tasks.length === 0) {
      return null;
    }

    let min: string | null = null;
    let max: string | null = null;

    tasks.forEach((task) => {
      if (task.start_date && (!min || task.start_date < min)) {
        min = task.start_date;
      }
      if (task.end_date && (!max || task.end_date > max)) {
        max = task.end_date;
      }
    });

    if (!min && !max) {
      return null;
    }

    return {
      start: min,
      end: max,
    };
  }, [tasks]);

  const planModules = useMemo(() => {
    const modules = new Set<string>();

    budgets.forEach((row) => {
      const moduleLabel = extractBudgetModuleLabel(row.item_name);
      if (moduleLabel) {
        modules.add(moduleLabel);
      }
    });

    tasks.forEach((task) => {
      const moduleLabel = (task.module_tag ?? "").trim();
      if (moduleLabel) {
        modules.add(moduleLabel);
      }
    });

    return Array.from(modules.values()).sort((a, b) => a.localeCompare(b, "zh-CN"));
  }, [budgets, tasks]);

  const taskModuleSummary = useMemo(() => {
    if (planModules.length === 0) {
      return [];
    }

    const counts = new Map<string, number>();

    tasks.forEach((task) => {
      const moduleLabel = (task.module_tag ?? "").trim();
      if (!moduleLabel) {
        return;
      }

      counts.set(moduleLabel, (counts.get(moduleLabel) ?? 0) + 1);
    });

    return planModules.map((moduleLabel) => ({
      module: moduleLabel,
      taskCount: counts.get(moduleLabel) ?? 0,
    }));
  }, [planModules, tasks]);

  const filteredTasksForTree = useMemo(() => {
    if (!taskAssigneeFilter) {
      return tasks;
    }

    const taskById = new Map<string, Task>();

    tasks.forEach((task) => {
      taskById.set(task.id, task);
    });

    const includedIds = new Set<string>();

    tasks.forEach((task) => {
      if (task.assigned_to !== taskAssigneeFilter) {
        return;
      }

      let current: Task | undefined = task;

      while (current) {
        if (includedIds.has(current.id)) {
          break;
        }

        includedIds.add(current.id);

        if (!current.parent_id) {
          break;
        }

        current = taskById.get(current.parent_id);
      }
    });

    if (includedIds.size === 0) {
      return [] as Task[];
    }

    return tasks.filter((task) => includedIds.has(task.id));
  }, [tasks, taskAssigneeFilter]);

  const tree = useMemo(
    () => buildTaskTree(filteredTasksForTree),
    [filteredTasksForTree],
  );

  const availableProfiles = useMemo(() => {
    if (allProfiles.length === 0) {
      return [];
    }

    const existingIds = new Set(members.map((member) => member.user_id));

    return allProfiles.filter((profile) => !existingIds.has(profile.id));
  }, [allProfiles, members]);

  const memberIndex = useMemo(() => {
    const index = new Map<string, MemberDisplay>();

    members.forEach((member) => {
      const profile = member.profiles;
      const baseName = profile?.full_name || profile?.email || "未命名成员";
      index.set(member.user_id, {
        name: baseName,
        email: profile?.email ?? null,
        role: member.role,
      });
    });

    return index;
  }, [members]);

  const memberWorkloads = useMemo(() => {
    if (members.length === 0 || tasks.length === 0) {
      return [];
    }

    const map = new Map<string, MemberWorkload>();

    members.forEach((member) => {
      const profile = member.profiles;
      const name = profile?.full_name || profile?.email || "未命名成员";
      const roleLabel = getMemberRoleLabel(member.role);

      map.set(member.user_id, {
        userId: member.user_id,
        name,
        roleLabel,
        taskCount: 0,
        openTaskCount: 0,
        totalEstimatedHours: 0,
      });
    });

    tasks.forEach((task) => {
      if (!task.assigned_to) {
        return;
      }

      const current = map.get(task.assigned_to);

      if (!current) {
        return;
      }

      const estimated = typeof task.estimated_hours === "number" ? task.estimated_hours : 0;

      current.taskCount += 1;
      if (task.status !== "done") {
        current.openTaskCount += 1;
      }
      current.totalEstimatedHours += estimated > 0 ? estimated : 0;
    });

    return Array.from(map.values()).filter((item) => item.taskCount > 0);
  }, [members, tasks]);

  const selectedAssigneeName = useMemo(() => {
    if (!taskAssigneeFilter) {
      return null;
    }

    const member = memberIndex.get(taskAssigneeFilter);

    return member?.name ?? null;
  }, [memberIndex, taskAssigneeFilter]);

  const moduleBudgets = useMemo(() => {
    if (budgets.length === 0) {
      return [];
    }

    const groups = new Map<string, { planned: number; actual: number }>();

    budgets.forEach((item) => {
      const name = item.item_name || "";
      const match = name.match(/^(.*?)\s*-/);
      const rawModule = match ? match[1] : name;
      const moduleName = (rawModule || "未命名模块").trim() || "未命名模块";
      const planned = Number(item.planned_amount) || 0;
      const actual = Number(item.actual_amount) || 0;
      const current = groups.get(moduleName) ?? { planned: 0, actual: 0 };

      current.planned += planned;
      current.actual += actual;

      groups.set(moduleName, current);
    });

    return Array.from(groups.entries())
      .map(([module, value]) => ({
        module,
        planned: value.planned,
        actual: value.actual,
        variance: value.actual - value.planned,
      }))
      .sort((a, b) => a.module.localeCompare(b.module, "zh-CN"));
  }, [budgets]);

  const totalPlanned = moduleBudgets.reduce((sum, item) => sum + item.planned, 0);
  const totalActual = moduleBudgets.reduce((sum, item) => sum + item.actual, 0);
  const totalVariance = totalActual - totalPlanned;

  async function handleUpdateBudgetActual(budgetId: string) {
    if (!projectId) {
      return;
    }

    const currentInput = budgetEditing[budgetId];
    const budget = budgets.find((item) => item.id === budgetId);

    if (!budget) {
      return;
    }

    const rawValue =
      currentInput !== undefined
        ? currentInput
        : typeof budget.actual_amount === "number"
          ? String(budget.actual_amount)
          : budget.actual_amount ?? "";

    const trimmed = rawValue.trim();
    const parsed = trimmed === "" ? 0 : Number(trimmed);

    if (!Number.isFinite(parsed) || parsed < 0) {
      setError("实际金额必须为大于等于 0 的数字");
      return;
    }

    setUpdatingBudgetId(budgetId);
    setError(null);

    const { error: updateError } = await supabase
      .from("budgets")
      .update({ actual_amount: parsed })
      .eq("id", budgetId);

    if (updateError) {
      setError(updateError.message);
      setUpdatingBudgetId(null);
      return;
    }

    const { data, error: reloadError } = await supabase
      .from("budgets")
      .select("id, item_name, planned_amount, actual_amount")
      .eq("project_id", projectId);

    if (reloadError) {
      setError(reloadError.message);
    } else {
      setBudgets((data ?? []) as Budget[]);
      setBudgetEditing((previous) => {
        const next = { ...previous };
        delete next[budgetId];
        return next;
      });
    }

    setUpdatingBudgetId(null);
  }

  useEffect(() => {
    if (!projectId) {
      return;
    }

    async function loadData() {
      setLoading(true);
      setError(null);

      const [
        { data: projectData, error: projectError },
        { data: taskData, error: taskError },
        { data: budgetData, error: budgetError },
        { data: memberData, error: memberError },
        { data: profileData, error: profileError },
      ] = await Promise.all([
        supabase
          .from("projects")
          .select("id, name, start_date, due_date, budget_total, budget_currency")
          .eq("id", projectId)
          .maybeSingle(),
        supabase
          .from("tasks")
          .select(
            "id, title, status, module_tag, parent_id, start_date, end_date, assigned_to, estimated_hours",
          )
          .eq("project_id", projectId)
          .order("created_at", { ascending: true }),
        supabase
          .from("budgets")
          .select("id, item_name, planned_amount, actual_amount")
          .eq("project_id", projectId),
        supabase
          .from("project_members")
          .select("user_id, role, profiles(email, full_name, job_title)")
          .eq("project_id", projectId),
        supabase
          .from("profiles")
          .select("id, email, full_name, job_title")
          .order("created_at", { ascending: true }),
      ]);

      if (projectError) {
        setError(projectError.message);
        setLoading(false);
        return;
      }

      if (!projectData) {
        notFound();
        return;
      }

      if (taskError) {
        setError(taskError.message);
      }

      setProject(projectData);
      setTasks(taskData ?? []);
      if (budgetError) {
        setError(budgetError.message);
      }
      setBudgets((budgetData ?? []) as Budget[]);
      if (memberError) {
        setError(memberError.message);
      }
      setMembers(normalizeProjectMembers(memberData));
      if (profileError) {
        setError(profileError.message);
      }
      setAllProfiles((profileData ?? []) as MemberProfile[]);
      setLoading(false);
    }

    loadData();
  }, [projectId, supabase]);

  async function handleAddMember(event: FormEvent) {
    event.preventDefault();

    if (!projectId || !newMemberProfileId) {
      return;
    }

    if (members.some((member) => member.user_id === newMemberProfileId)) {
      setError("该账号已是项目成员");
      return;
    }

    setAddingMember(true);
    setError(null);

    const { error: insertError } = await supabase.from("project_members").insert({
      project_id: projectId,
      user_id: newMemberProfileId,
      role: newMemberRole || null,
    });

    if (insertError) {
      setError(insertError.message);
      setAddingMember(false);
      return;
    }

    const { data, error: reloadError } = await supabase
      .from("project_members")
      .select("user_id, role, profiles(email, full_name, job_title)")
      .eq("project_id", projectId);

    if (reloadError) {
      setError(reloadError.message);
    } else {
      setMembers(normalizeProjectMembers(data));
      setNewMemberProfileId("");
      setNewMemberRole("consultant");
    }

    setAddingMember(false);
  }

  async function handleRemoveMember(userId: string) {
    if (!projectId) {
      return;
    }

    setRemovingMemberUserId(userId);
    setError(null);

    const { error: deleteError } = await supabase
      .from("project_members")
      .delete()
      .eq("project_id", projectId)
      .eq("user_id", userId);

    if (deleteError) {
      setError(deleteError.message);
      setRemovingMemberUserId(null);
      return;
    }

    const { error: unassignError } = await supabase
      .from("tasks")
      .update({ assigned_to: null })
      .eq("project_id", projectId)
      .eq("assigned_to", userId);

    if (unassignError) {
      setError(`成员已移除，但清理任务责任人失败：${unassignError.message}`);
    }

    const { data: reloadedMembers, error: reloadMembersError } = await supabase
      .from("project_members")
      .select("user_id, role, profiles(email, full_name, job_title)")
      .eq("project_id", projectId);

    if (reloadMembersError) {
      setError(reloadMembersError.message);
    } else {
      setMembers(normalizeProjectMembers(reloadedMembers));
    }

    const { data: reloadedTasks, error: reloadTasksError } = await supabase
      .from("tasks")
      .select(
        "id, title, status, module_tag, parent_id, start_date, end_date, assigned_to, estimated_hours",
      )
      .eq("project_id", projectId)
      .order("created_at", { ascending: true });

    if (reloadTasksError) {
      setError(reloadTasksError.message);
    } else {
      setTasks((reloadedTasks ?? []) as Task[]);
    }

    setRemovingMemberUserId(null);
  }

  async function handleCreateTask(event: FormEvent) {
    event.preventDefault();

    if (!projectId || !title.trim()) {
      return;
    }

    if (taskStartDate && taskEndDate && taskStartDate > taskEndDate) {
      setError("任务开始日期不能晚于结束日期");
      return;
    }

    if (project) {
      if (project.start_date && taskStartDate && taskStartDate < project.start_date) {
        setError("任务开始日期不能早于项目开始日期");
        return;
      }

      if (project.due_date && taskEndDate && taskEndDate > project.due_date) {
        setError("任务结束日期不能晚于项目截止日期");
        return;
      }
    }

    const trimmedBudgetAmount = taskBudgetAmount.trim();
    const shouldApplyBudget = linkedBudgetId !== "" && trimmedBudgetAmount !== "";
    let budgetToUpdate: Budget | undefined;
    let newActualForBudget: number | null = null;
    const trimmedEstimatedHours = estimatedHours.trim();
    let parsedEstimatedHours: number | null = null;

    if (trimmedEstimatedHours !== "") {
      const value = Number(trimmedEstimatedHours);

      if (!Number.isFinite(value) || value <= 0) {
        setError("预估工时必须为大于 0 的数字");
        return;
      }

      parsedEstimatedHours = value;
    }

    if (shouldApplyBudget) {
      budgetToUpdate = budgets.find((item) => item.id === linkedBudgetId);

      if (!budgetToUpdate) {
        setError("选中的预算行已不存在，请刷新页面后重试");
        return;
      }

      const planned = Number(budgetToUpdate.planned_amount) || 0;
      const currentActual = Number(budgetToUpdate.actual_amount) || 0;
      const delta = Number(trimmedBudgetAmount);

      if (!Number.isFinite(delta) || delta <= 0) {
        setError("预算消耗金额必须为大于 0 的数字");
        return;
      }

      newActualForBudget = currentActual + delta;

      if (planned > 0 && newActualForBudget > planned) {
        const remaining = Math.max(planned - currentActual, 0);
        setError(
          `该预算行可用余额不足：剩余约 ￥${remaining.toLocaleString("zh-CN", {
            maximumFractionDigits: 0,
          })}，本次填写 ￥${delta.toLocaleString("zh-CN", { maximumFractionDigits: 0 })}`,
        );
        return;
      }
    }

    setSaving(true);
    setError(null);

    const { error } = await supabase.from("tasks").insert({
      project_id: projectId,
      title: title.trim(),
      module_tag: moduleTag.trim() || null,
      status,
      parent_id: parentId || null,
      start_date: taskStartDate || null,
      end_date: taskEndDate || null,
      assigned_to: assignedTo || null,
      estimated_hours: parsedEstimatedHours,
    });

    if (error) {
      setError(error.message);
      setSaving(false);
      return;
    }

    setTitle("");
    setModuleTag("");
    setStatus("todo");
    setParentId("");
    setTaskStartDate("");
    setTaskEndDate("");
    setLinkedBudgetId("");
    setTaskBudgetAmount("");
    setAssignedTo("");
    setEstimatedHours("");

    if (shouldApplyBudget && budgetToUpdate && newActualForBudget !== null) {
      const { error: budgetUpdateError } = await supabase
        .from("budgets")
        .update({ actual_amount: newActualForBudget })
        .eq("id", budgetToUpdate.id);

      if (budgetUpdateError) {
        setError(`任务已创建，但预算扣减失败：${budgetUpdateError.message}`);
      } else {
        const { data: refreshedBudgets, error: reloadError } = await supabase
          .from("budgets")
          .select("id, item_name, planned_amount, actual_amount")
          .eq("project_id", projectId);

        if (reloadError) {
          setError(`预算扣减成功，但刷新预算明细失败：${reloadError.message}`);
        } else {
          setBudgets((refreshedBudgets ?? []) as Budget[]);
        }
      }
    }

    const { data } = await supabase
      .from("tasks")
      .select(
        "id, title, status, module_tag, parent_id, start_date, end_date, assigned_to, estimated_hours",
      )
      .eq("project_id", projectId)
      .order("created_at", { ascending: true });

    setTasks(data ?? []);
    setSaving(false);
  }

  async function handleToggleStatus(taskId: string, currentStatus: TaskStatus) {
    const nextStatus = getNextStatus(currentStatus);

    setTasks((previous) =>
      previous.map((task) =>
        task.id === taskId ? { ...task, status: nextStatus } : task,
      ),
    );

    const { error: updateError } = await supabase
      .from("tasks")
      .update({ status: nextStatus })
      .eq("id", taskId);

    if (updateError) {
      setError(updateError.message);

      const { data } = await supabase
        .from("tasks")
        .select(
          "id, title, status, module_tag, parent_id, start_date, end_date, assigned_to, estimated_hours",
        )
        .eq("project_id", projectId)
        .order("created_at", { ascending: true });

      setTasks(data ?? []);
    }
  }

  if (!projectId) {
    return null;
  }

  return (
    <div className="flex flex-col gap-6 p-8">
      {project && (
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            {project.name}
          </h1>
          {(project.start_date || project.due_date) && (
            <p className="mt-1 text-xs text-zinc-500">
              {project.start_date && project.due_date
                ? `起止：${project.start_date} ~ ${project.due_date}`
                : project.start_date
                  ? `开始：${project.start_date}`
                  : `截止：${project.due_date}`}
            </p>
          )}
          {taskSpan && (
            <p className="mt-1 text-[11px] text-zinc-500">
              任务排期：
              {taskSpan.start ?? "未设置"}
              {" ~ "}
              {taskSpan.end ?? "未设置"}
            </p>
          )}
          {taskModuleSummary.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-2 text-[11px]">
              {taskModuleSummary.map((item) => (
                <span
                  key={item.module}
                  className="inline-flex items-center gap-1 rounded-full border border-zinc-800 bg-zinc-950 px-2 py-0.5 text-zinc-300"
                >
                  <span className="text-zinc-200">
                    {item.module}
                  </span>
                  <span className="text-zinc-500">
                    {item.taskCount}
                  </span>
                </span>
              ))}
            </div>
          )}
          {project &&
            taskSpan &&
            ((project.start_date && taskSpan.start && taskSpan.start < project.start_date) ||
              (project.due_date && taskSpan.end && taskSpan.end > project.due_date)) && (
              <p className="mt-1 text-xs text-amber-400">
                当前任务排期已超出项目计划起止范围，请检查。
              </p>
            )}
          {(project.budget_total ?? 0) > 0 && (
            <p className="mt-2 text-sm text-zinc-400">
              总预算{" "}
              <span className="font-semibold text-emerald-400">
                {(project.budget_total ?? 0).toLocaleString("zh-CN", {
                  style: "currency",
                  currency: project.budget_currency || "CNY",
                  maximumFractionDigits: 0,
                })}
              </span>
            </p>
          )}
          <p className="mt-1 text-sm text-zinc-400">
            项目任务（WBS）概览，可按模块拆分诊断、方案设计、落地辅导等阶段。
          </p>
        </div>
      )}

      {error && (
        <div className="rounded-md border border-red-800 bg-red-950/40 px-4 py-2 text-sm text-red-200">
          {error}
        </div>
      )}

      <section className="rounded-lg border border-zinc-800 bg-zinc-900/60 p-4">
        <h2 className="text-sm font-medium text-zinc-100">
          项目成员（团队协作）
        </h2>
        {loading ? (
          <div className="mt-4 text-xs text-zinc-400">
            正在加载项目成员…
          </div>
        ) : (
          <>
            {members.length === 0 ? (
              <div className="mt-4 text-xs text-zinc-400">
                当前项目还没有成员，你可以从系统账号中添加成员并设置角色。
              </div>
            ) : (
              <div className="mt-4 overflow-x-auto">
                <table className="min-w-full text-xs text-zinc-200">
                  <thead>
                    <tr className="border-b border-zinc-800 text-zinc-400">
                      <th className="px-2 py-2 text-left font-normal">
                        姓名
                      </th>
                      <th className="px-2 py-2 text-left font-normal">
                        邮箱
                      </th>
                      <th className="px-2 py-2 text-left font-normal">
                        角色
                      </th>
                      <th className="px-2 py-2 text-right font-normal">
                        操作
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {members.map((member) => {
                      const profile = member.profiles;
                      const name = profile?.full_name || profile?.email || "未命名成员";
                      const email = profile?.email ?? "-";
                      const roleLabel = getMemberRoleLabel(member.role);

                      return (
                        <tr key={member.user_id} className="border-b border-zinc-900">
                          <td className="px-2 py-2 text-zinc-50">
                            {name}
                          </td>
                          <td className="px-2 py-2 text-zinc-300">
                            {email}
                          </td>
                          <td className="px-2 py-2 text-zinc-300">
                            {roleLabel}
                          </td>
                          <td className="px-2 py-2 text-right">
                            <button
                              type="button"
                              className="rounded-md bg-zinc-800 px-3 py-1 text-[11px] font-medium text-zinc-100 hover:bg-red-600 disabled:opacity-60"
                              onClick={() => handleRemoveMember(member.user_id)}
                              disabled={removingMemberUserId === member.user_id}
                            >
                              {removingMemberUserId === member.user_id ? "移除中…" : "移除"}
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            <form
              className="mt-4 flex flex-wrap items-end gap-3 border-t border-zinc-800 pt-4"
              onSubmit={handleAddMember}
            >
              <div className="space-y-1">
                <label className="text-xs text-zinc-300">
                  选择系统账号
                </label>
                <select
                  className="min-w-[240px] rounded-md border border-zinc-800 bg-zinc-950 px-2 py-1 text-xs text-zinc-50 outline-none ring-0 focus:border-emerald-500"
                  value={newMemberProfileId}
                  onChange={(event) => setNewMemberProfileId(event.target.value)}
                >
                  <option value="">
                    从未加入项目的账号中选择
                  </option>
                  {availableProfiles.map((profile) => {
                    const name = profile.full_name || profile.email || "未命名成员";
                    const job = profile.job_title ? ` / ${profile.job_title}` : "";

                    return (
                      <option key={profile.id} value={profile.id}>
                        {name}
                        {job}
                      </option>
                    );
                  })}
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-xs text-zinc-300">
                  项目角色
                </label>
                <select
                  className="rounded-md border border-zinc-800 bg-zinc-950 px-2 py-1 text-xs text-zinc-50 outline-none ring-0 focus:border-emerald-500"
                  value={newMemberRole}
                  onChange={(event) => setNewMemberRole(event.target.value)}
                >
                  <option value="pm">项目经理</option>
                  <option value="consultant">顾问</option>
                  <option value="client_stakeholder">客户干系人</option>
                  <option value="analyst">分析师</option>
                </select>
              </div>
              <button
                type="submit"
                className="rounded-md bg-emerald-500 px-4 py-2 text-xs font-medium text-zinc-950 hover:bg-emerald-400 disabled:opacity-60"
                disabled={addingMember}
              >
                {addingMember ? "添加中…" : "添加成员"}
              </button>
            </form>
            {memberWorkloads.length > 0 && (
              <div className="mt-4 rounded-md border border-zinc-800 bg-zinc-950/60 p-3">
                <div className="text-xs font-medium text-zinc-200">
                  成员工作负载概览
                </div>
                <div className="mt-1 text-[11px] text-zinc-500">
                  点击成员行，可在下方任务列表中按责任人进行筛选。
                </div>
                <div className="mt-2 overflow-x-auto">
                  <table className="min-w-full border-collapse text-[11px] text-zinc-200">
                    <thead>
                      <tr className="border-b border-zinc-800 text-zinc-400">
                        <th className="px-2 py-1 text-left font-normal">
                          成员
                        </th>
                        <th className="px-2 py-1 text-left font-normal">
                          角色
                        </th>
                        <th className="px-2 py-1 text-right font-normal">
                          任务数量
                        </th>
                        <th className="px-2 py-1 text-right font-normal">
                          未完成任务
                        </th>
                        <th className="px-2 py-1 text-right font-normal">
                          预估总工时
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {memberWorkloads.map((item) => (
                        <tr
                          key={item.userId}
                          className={`border-b border-zinc-900 hover:bg-zinc-900/40 cursor-pointer ${
                            taskAssigneeFilter === item.userId ? "bg-zinc-900/80" : ""
                          }`}
                          onClick={() =>
                            setTaskAssigneeFilter((previous) =>
                              previous === item.userId ? null : item.userId,
                            )
                          }
                        >
                          <td className="px-2 py-1 text-zinc-50">
                            {item.name}
                          </td>
                          <td className="px-2 py-1 text-zinc-300">
                            {item.roleLabel}
                          </td>
                          <td className="px-2 py-1 text-right text-zinc-200">
                            {item.taskCount}
                          </td>
                          <td className="px-2 py-1 text-right text-zinc-200">
                            {item.openTaskCount}
                          </td>
                          <td className="px-2 py-1 text-right text-zinc-200">
                            {item.totalEstimatedHours > 0
                              ? item.totalEstimatedHours.toLocaleString("zh-CN", {
                                  maximumFractionDigits: 1,
                                })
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
      </section>

      <section className="rounded-lg border border-zinc-800 bg-zinc-900/60 p-4">
        <h2 className="text-sm font-medium text-zinc-100">
          预算明细（按模块）
        </h2>
        {loading ? (
          <div className="mt-4 text-xs text-zinc-400">
            正在加载预算明细…
          </div>
        ) : moduleBudgets.length === 0 ? (
          <div className="mt-4 text-xs text-zinc-400">
            当前项目还没有预算明细，可以在“项目列表”中创建项目时配置预算行。
          </div>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="min-w-full text-xs text-zinc-200">
              <thead>
                <tr className="border-b border-zinc-800 text-zinc-400">
                  <th className="px-2 py-2 text-left font-normal">
                    模块
                  </th>
                  <th className="px-2 py-2 text-right font-normal">
                    计划金额(￥)
                  </th>
                  <th className="px-2 py-2 text-right font-normal">
                    实际金额(￥)
                  </th>
                  <th className="px-2 py-2 text-right font-normal">
                    差异(￥)
                  </th>
                </tr>
              </thead>
              <tbody>
                {moduleBudgets.map((item) => (
                  <tr key={item.module} className="border-b border-zinc-900">
                    <td className="px-2 py-2 text-zinc-50">
                      {item.module}
                    </td>
                    <td className="px-2 py-2 text-right text-zinc-300">
                      {item.planned > 0 ? item.planned.toLocaleString("zh-CN") : "-"}
                    </td>
                    <td className="px-2 py-2 text-right text-zinc-300">
                      {item.actual > 0 ? item.actual.toLocaleString("zh-CN") : "-"}
                    </td>
                    <td
                      className={`px-2 py-2 text-right ${
                        item.variance > 0
                          ? "text-red-300"
                          : item.variance < 0
                            ? "text-emerald-300"
                            : "text-zinc-300"
                      }`}
                    >
                      {item.variance !== 0
                        ? item.variance.toLocaleString("zh-CN")
                        : "-"}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t border-zinc-800">
                  <td className="px-2 py-2 text-right text-zinc-400">
                    合计
                  </td>
                  <td className="px-2 py-2 text-right text-zinc-200">
                    {totalPlanned > 0 ? totalPlanned.toLocaleString("zh-CN") : "-"}
                  </td>
                  <td className="px-2 py-2 text-right text-zinc-200">
                    {totalActual > 0 ? totalActual.toLocaleString("zh-CN") : "-"}
                  </td>
                  <td
                    className={`px-2 py-2 text-right ${
                      totalVariance > 0
                        ? "text-red-300"
                        : totalVariance < 0
                          ? "text-emerald-300"
                          : "text-zinc-200"
                    }`}
                  >
                    {totalVariance !== 0
                      ? totalVariance.toLocaleString("zh-CN")
                      : "-"}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </section>

      <section className="rounded-lg border border-zinc-800 bg-zinc-900/60 p-4">
        <h2 className="text-sm font-medium text-zinc-100">
          预算行明细（可录入实际发生）
        </h2>
        {loading ? (
          <div className="mt-4 text-xs text-zinc-400">
            正在加载预算行明细…
          </div>
        ) : budgets.length === 0 ? (
          <div className="mt-4 text-xs text-zinc-400">
            当前项目还没有预算行记录。
          </div>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="min-w-full text-xs text-zinc-200">
              <thead>
                <tr className="border-b border-zinc-800 text-zinc-400">
                  <th className="px-2 py-2 text-left font-normal">
                    项目模块
                  </th>
                  <th className="px-2 py-2 text-left font-normal">
                    负责人
                  </th>
                  <th className="px-2 py-2 text-right font-normal">
                    计划金额(￥)
                  </th>
                  <th className="px-2 py-2 text-right font-normal">
                    实际金额(￥)
                  </th>
                  <th className="px-2 py-2 text-right font-normal">
                    差异(￥)
                  </th>
                  <th className="px-2 py-2 text-right font-normal">
                    操作
                  </th>
                </tr>
              </thead>
              <tbody>
                {budgets.map((item) => {
                  const name = item.item_name || "";
                  const match = name.match(/^(.*?)\s*-\s*(.*)$/);
                  const moduleName = (match ? match[1] : name).trim() || "未命名模块";
                  const ownerName = match ? match[2].trim() : "";
                  const planned = Number(item.planned_amount) || 0;
                  const actual = Number(item.actual_amount) || 0;
                  const variance = actual - planned;
                  const editingValue = budgetEditing[item.id];
                  const inputValue =
                    editingValue !== undefined
                      ? editingValue
                      : actual || actual === 0
                        ? String(actual)
                        : "";

                  return (
                    <tr key={item.id} className="border-b border-zinc-900">
                      <td className="px-2 py-2 text-zinc-50">
                        {moduleName}
                      </td>
                      <td className="px-2 py-2 text-zinc-300">
                        {ownerName || "-"}
                      </td>
                      <td className="px-2 py-2 text-right text-zinc-300">
                        {planned > 0 ? planned.toLocaleString("zh-CN") : "-"}
                      </td>
                      <td className="px-2 py-2 text-right">
                        <input
                          className="w-28 rounded border border-zinc-800 bg-zinc-950 px-2 py-1 text-right text-[11px] text-zinc-50 outline-none ring-0 focus:border-emerald-500"
                          inputMode="decimal"
                          value={inputValue}
                          onChange={(event) =>
                            setBudgetEditing((previous) => ({
                              ...previous,
                              [item.id]: event.target.value,
                            }))
                          }
                        />
                      </td>
                      <td
                        className={`px-2 py-2 text-right ${
                          variance > 0
                            ? "text-red-300"
                            : variance < 0
                              ? "text-emerald-300"
                              : "text-zinc-300"
                        }`}
                      >
                        {variance !== 0
                          ? variance.toLocaleString("zh-CN")
                          : "-"}
                      </td>
                      <td className="px-2 py-2 text-right">
                        <button
                          type="button"
                          className="rounded-md bg-emerald-500 px-3 py-1 text-[11px] font-medium text-zinc-950 hover:bg-emerald-400 disabled:opacity-60"
                          onClick={() => handleUpdateBudgetActual(item.id)}
                          disabled={updatingBudgetId === item.id}
                        >
                          {updatingBudgetId === item.id ? "保存中…" : "保存"}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="rounded-lg border border-zinc-800 bg-zinc-900/60 p-4">
        <h2 className="text-sm font-medium text-zinc-100">
          新建任务（支持选择父任务构建 WBS 层级）
        </h2>
        <form className="mt-3 grid gap-3 md:grid-cols-3" onSubmit={handleCreateTask}>
          <div className="md:col-span-2 space-y-1">
            <label className="text-xs text-zinc-300">任务标题</label>
            <input
              className="w-full rounded-md border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-50 outline-none ring-0 focus:border-emerald-500"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder="例如：访谈关键高层、梳理现状流程"
              required
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs text-zinc-300">管理模块（可选）</label>
            {planModules.length > 0 ? (
              <select
                className="w-full rounded-md border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-50 outline-none ring-0 focus:border-emerald-500"
                value={moduleTag}
                onChange={(event) => setModuleTag(event.target.value)}
              >
                <option value="">不选择</option>
                {planModules.map((module) => (
                  <option key={module} value={module}>
                    {module}
                  </option>
                ))}
              </select>
            ) : (
              <input
                className="w-full rounded-md border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-50 outline-none ring-0 focus:border-emerald-500"
                value={moduleTag}
                onChange={(event) => setModuleTag(event.target.value)}
                placeholder="诊断阶段 / 方案设计 / 落地辅导"
              />
            )}
          </div>
          <div className="grid gap-3 md:col-span-3 md:grid-cols-2">
            <div className="space-y-1">
              <label className="text-xs text-zinc-300">开始日期（可选）</label>
            <DateInput
              value={taskStartDate}
              onChange={setTaskStartDate}
              placeholder="选择任务开始日期"
            />
            </div>
            <div className="space-y-1">
              <label className="text-xs text-zinc-300">结束日期（可选）</label>
            <DateInput
              value={taskEndDate}
              onChange={setTaskEndDate}
              placeholder="选择任务结束日期"
            />
            </div>
          </div>
          <div className="space-y-1 md:col-span-3 flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
            <div className="flex flex-wrap items-end gap-4">
              <div className="space-y-1">
                <label className="text-xs text-zinc-300">任务状态</label>
                <select
                  className="rounded-md border border-zinc-800 bg-zinc-950 px-2 py-1 text-xs text-zinc-50 outline-none ring-0 focus:border-emerald-500"
                  value={status}
                  onChange={(event) => setStatus(event.target.value as TaskStatus)}
                >
                  <option value="todo">待开始</option>
                  <option value="in_progress">进行中</option>
                  <option value="review">评审中</option>
                  <option value="done">已完成</option>
                  <option value="blocked">受阻</option>
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-xs text-zinc-300">父任务（可选）</label>
                <select
                  className="min-w-[200px] rounded-md border border-zinc-800 bg-zinc-950 px-2 py-1 text-xs text-zinc-50 outline-none ring-0 focus:border-emerald-500"
                  value={parentId}
                  onChange={(event) => setParentId(event.target.value)}
                >
                  <option value="">无（顶层任务）</option>
                  {tasks.map((task) => (
                    <option key={task.id} value={task.id}>
                      {task.title}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-xs text-zinc-300">关联预算行（可选）</label>
                <select
                  className="min-w-[260px] rounded-md border border-zinc-800 bg-zinc-950 px-2 py-1 text-xs text-zinc-50 outline-none ring-0 focus:border-emerald-500"
                  value={linkedBudgetId}
                  onChange={(event) => setLinkedBudgetId(event.target.value)}
                >
                  <option value="">不关联预算</option>
                  {budgets.map((item) => {
                    const name = item.item_name || "";
                    const match = name.match(/^(.*?)\s*-\s*(.*)$/);
                    const moduleName = (match ? match[1] : name).trim() || "未命名模块";
                    const ownerName = match ? match[2].trim() : "";
                    const planned = Number(item.planned_amount) || 0;
                    const actual = Number(item.actual_amount) || 0;
                    const remaining = planned > 0 ? Math.max(planned - actual, 0) : 0;
                    const labelParts = [moduleName];
                    if (ownerName) {
                      labelParts.push(ownerName);
                    }
                    const labelMain = labelParts.join(" / ");
                    const summary =
                      planned > 0
                        ? `计划￥${planned.toLocaleString("zh-CN", {
                            maximumFractionDigits: 0,
                          })}，已用￥${actual.toLocaleString("zh-CN", {
                            maximumFractionDigits: 0,
                          })}，剩余￥${remaining.toLocaleString("zh-CN", {
                            maximumFractionDigits: 0,
                          })}`
                        : "未设置计划金额";

                    return (
                      <option key={item.id} value={item.id}>
                        {labelMain}（{summary}）
                      </option>
                    );
                  })}
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-xs text-zinc-300">
                  本任务预计消耗预算金额（￥，可选）
                </label>
                <input
                  className="w-32 rounded-md border border-zinc-800 bg-zinc-950 px-2 py-1 text-right text-xs text-zinc-50 outline-none ring-0 focus:border-emerald-500"
                  inputMode="decimal"
                  value={taskBudgetAmount}
                  onChange={(event) => setTaskBudgetAmount(event.target.value)}
                  placeholder="例如：16000"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs text-zinc-300">责任人（可选）</label>
                <select
                  className="min-w-[200px] rounded-md border border-zinc-800 bg-zinc-950 px-2 py-1 text-xs text-zinc-50 outline-none ring-0 focus:border-emerald-500"
                  value={assignedTo}
                  onChange={(event) => setAssignedTo(event.target.value)}
                >
                  <option value="">未分配</option>
                  {members.map((member) => {
                    const profile = member.profiles;
                    const name = profile?.full_name || profile?.email || "未命名成员";
                    const roleLabel = getMemberRoleLabel(member.role);

                    return (
                      <option key={member.user_id} value={member.user_id}>
                        {name}
                        {roleLabel ? `（${roleLabel}）` : ""}
                      </option>
                    );
                  })}
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-xs text-zinc-300">预估工时（小时，可选）</label>
                <input
                  className="w-24 rounded-md border border-zinc-800 bg-zinc-950 px-2 py-1 text-right text-xs text-zinc-50 outline-none ring-0 focus:border-emerald-500"
                  inputMode="decimal"
                  value={estimatedHours}
                  onChange={(event) => setEstimatedHours(event.target.value)}
                  placeholder="例如：16"
                />
              </div>
            </div>
            <button
              type="submit"
              className="rounded-md bg-emerald-500 px-4 py-2 text-xs font-medium text-zinc-950 hover:bg-emerald-400 disabled:opacity-60"
              disabled={saving}
            >
              {saving ? "创建中…" : "添加任务"}
            </button>
          </div>
        </form>
      </section>

      <section className="rounded-lg border border-zinc-800 bg-zinc-900/60 p-4">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-medium text-zinc-100">
            任务列表（按 WBS 层级展示）
          </h2>
          {taskAssigneeFilter && selectedAssigneeName && (
            <button
              type="button"
              className="rounded-full border border-emerald-500/40 bg-emerald-500/10 px-2 py-1 text-[11px] text-emerald-300 hover:bg-emerald-500/20"
              onClick={() => setTaskAssigneeFilter(null)}
            >
              当前按责任人筛选：
              {selectedAssigneeName}
              {" · 清除"}
            </button>
          )}
        </div>
        {loading ? (
          <div className="mt-4 text-xs text-zinc-400">正在加载任务数据…</div>
        ) : tree.length === 0 ? (
          <div className="mt-4 text-xs text-zinc-400">
            {taskAssigneeFilter
              ? "当前筛选的责任人下没有任务。"
              : "当前项目还没有任务，请先在上方创建顶层 WBS 任务。"}
          </div>
        ) : (
          <div className="mt-4 space-y-2">
            {tree.map((node) => (
              <TaskRow
                key={node.id}
                node={node}
                depth={0}
                memberIndex={memberIndex}
                onToggleStatus={handleToggleStatus}
              />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

type TaskRowProps = {
  node: TaskNode;
  depth: number;
  memberIndex: Map<string, MemberDisplay>;
  onToggleStatus: (taskId: string, currentStatus: TaskStatus) => void;
};

function TaskRow({ node, depth, memberIndex, onToggleStatus }: TaskRowProps) {
  const indent = 12 + depth * 16;

  const member = node.assigned_to ? memberIndex.get(node.assigned_to) : undefined;
  let assignedText: string | null = null;
  let assignedRoleLabel = "";

  if (node.assigned_to) {
    if (member) {
      assignedText = member.name;
      assignedRoleLabel = getMemberRoleLabel(member.role);
    } else {
      assignedText = "已离开项目";
    }
  }

  return (
    <>
      <div
        className="flex items-center justify-between rounded-md border border-zinc-800 bg-zinc-950 py-2 pr-3 text-xs"
        style={{ paddingLeft: indent }}
      >
        <div className="flex flex-col">
          <span className="font-medium text-zinc-50">
            {node.title}
          </span>
          <span className="mt-1 text-[11px] text-zinc-400">
            {node.module_tag ?? "未分类模块"}
          </span>
          {(node.start_date || node.end_date) && (
            <span className="mt-0.5 text-[11px] text-zinc-500">
              {node.start_date && node.end_date
                ? `${node.start_date} ~ ${node.end_date}`
                : node.start_date
                  ? `开始：${node.start_date}`
                  : `截止：${node.end_date}`}
            </span>
          )}
          {assignedText && (
            <span className="mt-0.5 text-[11px] text-zinc-500">
              责任人：
              {assignedText}
              {assignedRoleLabel ? `（${assignedRoleLabel}）` : ""}
            </span>
          )}
          {typeof node.estimated_hours === "number" && node.estimated_hours > 0 && (
            <span className="mt-0.5 text-[11px] text-zinc-500">
              预估工时：
              {node.estimated_hours}
              {" 小时"}
            </span>
          )}
        </div>
        <button
          type="button"
          className="rounded-full bg-zinc-800 px-2 py-0.5 text-[11px] text-zinc-100 hover:bg-emerald-600"
          onClick={() => onToggleStatus(node.id, node.status)}
        >
          {getTaskStatusLabel(node.status)}
        </button>
      </div>
      {node.children.map((child) => (
        <TaskRow
          key={child.id}
          node={child}
          depth={depth + 1}
          memberIndex={memberIndex}
          onToggleStatus={onToggleStatus}
        />
      ))}
    </>
  );
}
