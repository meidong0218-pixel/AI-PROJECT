import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase";

type ScheduleItem = {
  task_id: string;
  start_date: string;
  end_date: string;
};

type UpstreamFailure = {
  ok: false;
  status: number;
  text: string;
};

type UpstreamSuccess = {
  ok: true;
  status: number;
  json: unknown;
};

function normalizeScheduleItem(raw: unknown): ScheduleItem | null {
  if (!raw || typeof raw !== "object") {
    return null;
  }

  const record = raw as Record<string, unknown>;
  const taskIdRaw = record.task_id ?? record.taskId ?? record.taskID ?? record.id;
  const startRaw = record.start_date ?? record.startDate;
  const endRaw = record.end_date ?? record.endDate;

  if (taskIdRaw === undefined || startRaw === undefined || endRaw === undefined) {
    return null;
  }

  const taskId = String(taskIdRaw);

  if (typeof startRaw !== "string" || typeof endRaw !== "string") {
    return null;
  }

  const startDate = new Date(startRaw);
  const endDate = new Date(endRaw);

  if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime())) {
    return null;
  }

  const normalizedStart = startDate.toISOString().slice(0, 10);
  const normalizedEnd = endDate.toISOString().slice(0, 10);

  return {
    task_id: taskId,
    start_date: normalizedStart,
    end_date: normalizedEnd,
  };
}

function sanitizeJsonText(text: string) {
  const trimmed = text.trim();

  if (trimmed.startsWith("```")) {
    const firstNewlineIndex = trimmed.indexOf("\n");
    const lastFenceIndex = trimmed.lastIndexOf("```");

    if (firstNewlineIndex !== -1 && lastFenceIndex > firstNewlineIndex) {
      return trimmed.slice(firstNewlineIndex + 1, lastFenceIndex).trim();
    }
  }

  return trimmed;
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function clampNumber(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function truncateText(value: string, maxLength: number) {
  if (value.length <= maxLength) {
    return value;
  }

  return value.slice(0, maxLength);
}

function safeJsonParse(text: string) {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

function isRetryableUpstreamStatus(status: number) {
  return status === 429 || status === 500 || status === 502 || status === 503 || status === 504;
}

async function fetchJsonWithRetry(
  url: string,
  init: RequestInit,
  options?: {
    maxRetries?: number;
    timeoutMs?: number;
  },
): Promise<UpstreamSuccess | UpstreamFailure> {
  const maxRetries = clampNumber(options?.maxRetries ?? 2, 0, 5);
  const timeoutMs = clampNumber(options?.timeoutMs ?? 30_000, 1_000, 120_000);

  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await fetch(url, {
        ...init,
        signal: controller.signal,
      });

      if (!response.ok) {
        const text = await response.text();

        if (attempt < maxRetries && isRetryableUpstreamStatus(response.status)) {
          const backoff = 500 * 2 ** attempt + Math.floor(Math.random() * 250);
          await sleep(backoff);
          continue;
        }

        return {
          ok: false,
          status: response.status,
          text,
        };
      }

      const json = (await response.json()) as unknown;
      return {
        ok: true,
        status: response.status,
        json,
      };
    } catch (error) {
      const shouldRetry = attempt < maxRetries;
      if (shouldRetry) {
        const backoff = 500 * 2 ** attempt + Math.floor(Math.random() * 250);
        await sleep(backoff);
        continue;
      }

      return {
        ok: false,
        status: 503,
        text: error instanceof Error ? error.message : String(error),
      };
    } finally {
      clearTimeout(timeoutId);
    }
  }

  return {
    ok: false,
    status: 503,
    text: "Unknown upstream error",
  };
}

function mapUpstreamErrorMessage(status: number, payloadText: string) {
  const parsed = safeJsonParse(payloadText) as
    | { error?: { message?: string } }
    | { message?: string }
    | { error?: string }
    | null;

  const messageFromPayload =
    (typeof parsed === "object" && parsed
      ? "error" in parsed && typeof (parsed as { error?: unknown }).error === "string"
        ? (parsed as { error: string }).error
        : "message" in parsed && typeof (parsed as { message?: unknown }).message === "string"
          ? (parsed as { message: string }).message
          : "error" in parsed &&
              typeof (parsed as { error?: unknown }).error === "object" &&
              (parsed as { error?: { message?: unknown } }).error &&
              typeof (parsed as { error?: { message?: unknown } }).error?.message === "string"
            ? (parsed as { error: { message: string } }).error.message
            : null
      : null) ?? null;

  const payloadLower = payloadText.toLowerCase();
  const looksLikeNetworkFailure =
    payloadLower.includes("enotfound") ||
    payloadLower.includes("getaddrinfo") ||
    payloadLower.includes("econnrefused") ||
    payloadLower.includes("etimedout") ||
    payloadLower.includes("timeout") ||
    payloadLower.includes("fetch failed") ||
    payloadLower.includes("network") ||
    payloadLower.includes("aborted");

  if (status === 401 || status === 403) {
    return "AI 鉴权失败（请检查 AI_API_KEY）";
  }

  if (status === 429) {
    return "AI 请求过于频繁，请稍后重试";
  }

  if (status === 503) {
    if (looksLikeNetworkFailure) {
      return "无法连接 AI 服务（请检查 AI_API_BASE_URL 或网络）";
    }

    return messageFromPayload ?? "服务不可用，请稍后重试";
  }

  if (status === 502 || status === 504) {
    if (looksLikeNetworkFailure) {
      return "无法连接 AI 服务（请检查 AI_API_BASE_URL 或网络）";
    }

    return messageFromPayload ?? "AI 上游服务异常，请稍后重试";
  }

  if (status >= 500 && status <= 599) {
    if (looksLikeNetworkFailure) {
      return "无法连接 AI 服务（请检查 AI_API_BASE_URL 或网络）";
    }

    return messageFromPayload ?? "AI 服务暂时不可用，请稍后重试";
  }

  return messageFromPayload ?? "AI 调用失败";
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const projectId = body?.project_id as string | undefined;
    const projectDueDate = body?.due_date as string | undefined;
    const maxDailyHours = typeof body?.max_daily_hours === "number" ? body.max_daily_hours : 8;

    if (!projectId) {
      return NextResponse.json({ error: "缺少 project_id" }, { status: 400 });
    }

    const apiKey = process.env.AI_API_KEY;
    const apiBase = process.env.AI_API_BASE_URL ?? "https://api.openai.com/v1";
    const model = process.env.AI_MODEL ?? "gpt-4.1";

    if (!apiKey) {
      return NextResponse.json({ error: "AI_API_KEY 未配置" }, { status: 500 });
    }

    const supabase = createSupabaseServerClient();

    const [
      { data: tasks, error: tasksError },
      { data: dependencies, error: dependenciesError },
      { data: members, error: membersError },
    ] = await Promise.all([
      supabase
        .from("tasks")
        .select("id, title, status, priority, assigned_to, estimated_hours, start_date, end_date")
        .eq("project_id", projectId),
      supabase
        .from("task_dependencies")
        .select("id, predecessor_id, successor_id, dependency_type, lag_days")
        .eq("project_id", projectId),
      supabase
        .from("project_members")
        .select("user_id, role, profiles(full_name, email, job_title)")
        .eq("project_id", projectId),
    ]);

    if (tasksError || dependenciesError || membersError) {
      return NextResponse.json(
        {
          error: "加载项目数据失败",
          details: {
            tasks: tasksError?.message,
            dependencies: dependenciesError?.message,
            members: membersError?.message,
          },
        },
        { status: 500 },
      );
    }

    const aiPayload = {
      project_id: projectId,
      project_due_date: projectDueDate ?? null,
      max_daily_hours: maxDailyHours,
      tasks: tasks ?? [],
      dependencies: dependencies ?? [],
      members: members ?? [],
    };

    const systemPrompt =
      "你是一名资深项目计划专家，负责为咨询项目生成详细排期。" +
      "根据给定的任务列表、任务依赖关系、项目成员信息以及项目截止时间与每日最大工时限制，设计一个合理的任务计划。" +
      "你可以调整任务的 start_date 和 end_date，但必须满足所有依赖关系和任务预计工时约束。" +
      "输出必须是严格的 JSON，结构为 {\"schedule\":[{\"task_id\":\"...\",\"start_date\":\"YYYY-MM-DD\",\"end_date\":\"YYYY-MM-DD\"}, ...]}，不要包含多余的自然语言。";

    const userPrompt = [
      "下面是项目的基础数据，请根据这些数据生成任务排期：",
      "",
      "1) tasks: JSON 数组，每个任务包含 id, title, status, priority, assigned_to, estimated_hours, start_date, end_date。",
      "2) dependencies: JSON 数组，每条记录包含 predecessor_id, successor_id, dependency_type, lag_days。",
      "3) members: JSON 数组，每条记录包含 user_id, role, profiles 对象（包含 full_name, email, job_title）。",
      "4) project_due_date: 可选的项目整体截止日期，格式为 YYYY-MM-DD。",
      "5) max_daily_hours: 每个成员在同一自然日允许的最大工作小时数。",
      "",
      "请按照以下原则排期：",
      "- 必须满足所有前置/后置任务依赖关系。",
      "- 每个任务的实际持续天数要能容纳 estimated_hours，假设每天可用工作时间为 max_daily_hours。",
      "- 不允许任何成员在同一自然日上被分配超过 max_daily_hours 的任务。",
      "- 若 project_due_date 存在，尽量在该日期前完成全部任务；若无法满足，请在内部逻辑中自行权衡优先级。",
      "- 在满足约束的前提下，尽量压缩整体项目完工时间。",
      "",
      "请根据以上规则计算每个任务的最佳 start_date 和 end_date。",
      "输出 JSON 时请只返回 schedule 字段，不要包含多余说明。",
      "",
      "项目数据 JSON 如下：",
      JSON.stringify(aiPayload),
    ].join("\n");

    const upstream = await fetchJsonWithRetry(
      `${apiBase}/chat/completions`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model,
          messages: [
            { role: "system", content: systemPrompt },
            { role: "user", content: userPrompt },
          ],
          temperature: 0,
          response_format: {
            type: "json_object",
          },
        }),
      },
      { maxRetries: 2, timeoutMs: 30_000 },
    );

    if (!upstream.ok) {
      const errorMessage = mapUpstreamErrorMessage(upstream.status, upstream.text);
      const status = upstream.status >= 500 && upstream.status <= 599 ? upstream.status : 502;

      return NextResponse.json(
        {
          error: errorMessage,
          details: truncateText(upstream.text, 2000),
          upstream_status: upstream.status,
        },
        { status },
      );
    }

    const aiJson = upstream.json as {
      choices?: Array<{
        message?: {
          content?: unknown;
        };
      }>;
    };
    const content = aiJson?.choices?.[0]?.message?.content;

    if (typeof content !== "string") {
      return NextResponse.json({ error: "AI 返回内容格式不正确" }, { status: 502 });
    }

    const sanitized = sanitizeJsonText(content);
    let parsed: unknown;

    try {
      parsed = JSON.parse(sanitized);
    } catch {
      return NextResponse.json(
        {
          error: "AI 返回的内容不是合法 JSON",
          raw: sanitized.slice(0, 2000),
        },
        { status: 502 },
      );
    }

    const schedule = (parsed as { schedule?: unknown[] })?.schedule ?? [];

    if (!Array.isArray(schedule) || schedule.length === 0) {
      return NextResponse.json(
        {
          error: "AI 未返回有效的排期结果",
          result: parsed,
        },
        { status: 502 },
      );
    }

    const validItems = schedule
      .map((item) => normalizeScheduleItem(item))
      .filter((item): item is ScheduleItem => item !== null);

    if (validItems.length === 0) {
      return NextResponse.json(
        {
          error: "排期结果中不包含有效任务项",
          result: schedule,
        },
        { status: 502 },
      );
    }

    const taskIndex = new Map(
      (tasks ?? []).map((task: { id: string; title?: string; start_date?: string | null; end_date?: string | null }) => [
        task.id,
        {
          title: task.title ?? "",
          start_date: task.start_date ?? null,
          end_date: task.end_date ?? null,
        },
      ]),
    );

    function toDate(value: string | null) {
      if (!value) {
        return null;
      }

      const date = new Date(value);

      if (Number.isNaN(date.getTime())) {
        return null;
      }

      return date;
    }

    function diffInDays(start: Date, end: Date) {
      const ms = end.getTime() - start.getTime();

      if (ms < 0) {
        return 0;
      }

      return Math.floor(ms / (1000 * 60 * 60 * 24)) + 1;
    }

    const diffTasks = validItems.map((item) => {
      const original = taskIndex.get(item.task_id);
      const oldStartDate = original?.start_date ?? null;
      const oldEndDate = original?.end_date ?? null;
      const newStartDate = item.start_date;
      const newEndDate = item.end_date;

      const changed = oldStartDate !== newStartDate || oldEndDate !== newEndDate;

      return {
        task_id: item.task_id,
        title: original?.title ?? "",
        old_start_date: oldStartDate,
        old_end_date: oldEndDate,
        new_start_date: newStartDate,
        new_end_date: newEndDate,
        changed,
      };
    });

    const oldDates = diffTasks
      .map((item) => ({
        start: toDate(item.old_start_date),
        end: toDate(item.old_end_date),
      }))
      .filter((value) => value.start && value.end) as { start: Date; end: Date }[];

    const newDates = diffTasks
      .map((item) => ({
        start: toDate(item.new_start_date),
        end: toDate(item.new_end_date),
      }))
      .filter((value) => value.start && value.end) as { start: Date; end: Date }[];

    let oldSpanStart: string | null = null;
    let oldSpanEnd: string | null = null;
    let oldDurationDays: number | null = null;

    if (oldDates.length > 0) {
      const minStart = oldDates.reduce((min, value) => (value.start < min ? value.start : min), oldDates[0].start);
      const maxEnd = oldDates.reduce((max, value) => (value.end > max ? value.end : max), oldDates[0].end);

      oldSpanStart = minStart.toISOString().slice(0, 10);
      oldSpanEnd = maxEnd.toISOString().slice(0, 10);
      oldDurationDays = diffInDays(minStart, maxEnd);
    }

    let newSpanStart: string | null = null;
    let newSpanEnd: string | null = null;
    let newDurationDays: number | null = null;

    if (newDates.length > 0) {
      const minStart = newDates.reduce((min, value) => (value.start < min ? value.start : min), newDates[0].start);
      const maxEnd = newDates.reduce((max, value) => (value.end > max ? value.end : max), newDates[0].end);

      newSpanStart = minStart.toISOString().slice(0, 10);
      newSpanEnd = maxEnd.toISOString().slice(0, 10);
      newDurationDays = diffInDays(minStart, maxEnd);
    }

    const updates = await Promise.all(
      validItems.map((item) =>
        supabase
          .from("tasks")
          .update({
            start_date: item.start_date,
            end_date: item.end_date,
            ai_suggested_start: item.start_date,
            ai_suggested_end: item.end_date,
          })
          .eq("id", item.task_id)
          .eq("project_id", projectId),
      ),
    );

    const updateError = updates.find((result) => result.error)?.error;

    if (updateError) {
      return NextResponse.json(
        {
          error: "更新任务排期到数据库失败",
          details: updateError.message,
        },
        { status: 500 },
      );
    }

    return NextResponse.json(
      {
        success: true,
        project_id: projectId,
        updated_count: validItems.length,
        schedule: validItems,
        diff: {
          old_span: {
            start_date: oldSpanStart,
            end_date: oldSpanEnd,
            duration_days: oldDurationDays,
          },
          new_span: {
            start_date: newSpanStart,
            end_date: newSpanEnd,
            duration_days: newDurationDays,
          },
          tasks: diffTasks,
        },
      },
      { status: 200 },
    );
  } catch (error) {
    return NextResponse.json(
      {
        error: "AI 编排接口执行异常",
        details: error instanceof Error ? error.message : String(error),
      },
      { status: 500 },
    );
  }
}
