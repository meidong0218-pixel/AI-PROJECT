-- ============================================= 
 -- AI-PM Core 数据库架构设计 (Supabase / PostgreSQL) 
 -- 目标：支持复杂咨询项目管理、WBS分解、甘特图依赖及AI编排 
 -- ============================================= 
 
 -- 1. 清理旧表 (开发阶段使用，生产环境请谨慎) 
 DROP TABLE IF EXISTS public.notifications CASCADE; 
 DROP TABLE IF EXISTS public.budgets CASCADE; 
 DROP TABLE IF EXISTS public.risks CASCADE; 
 DROP TABLE IF EXISTS public.task_dependencies CASCADE; 
 DROP TABLE IF EXISTS public.tasks CASCADE; 
 DROP TABLE IF EXISTS public.project_members CASCADE; 
 DROP TABLE IF EXISTS public.projects CASCADE; 
 DROP TABLE IF EXISTS public.profiles CASCADE; 
 
 -- 2. 枚举类型定义 (规范状态值) 
 CREATE TYPE public.project_status AS ENUM ('planning', 'active', 'paused', 'completed', 'archived'); 
 CREATE TYPE public.task_status AS ENUM ('todo', 'in_progress', 'review', 'done', 'blocked'); 
 CREATE TYPE public.priority_level AS ENUM ('critical', 'high', 'medium', 'low'); 
 CREATE TYPE public.risk_level AS ENUM ('critical', 'high', 'medium', 'low'); 
 
 -- 3. 用户档案表 (扩展 Supabase Auth) 
 -- 用于存储顾问、客户的基本信息 
 CREATE TABLE public.profiles ( 
     id UUID REFERENCES auth.users(id) ON DELETE CASCADE PRIMARY KEY, 
     email TEXT, 
     full_name TEXT, 
     avatar_url TEXT, 
     job_title TEXT, -- e.g. "高级顾问", "项目经理" 
     wechat_openid TEXT, -- 微信集成字段：用于发送每日提醒 
     created_at TIMESTAMPTZ DEFAULT NOW(), 
     updated_at TIMESTAMPTZ DEFAULT NOW() 
 ); 
 
 -- 4. 项目主表 
 -- 咨询项目的核心容器 
 CREATE TABLE public.projects ( 
     id UUID DEFAULT gen_random_uuid() PRIMARY KEY, 
     name TEXT NOT NULL, 
     client_name TEXT, -- 客户名称 
     background TEXT, -- 项目背景：富文本 
     
     -- 项目目标：使用 JSONB 存储结构化 OKR 
     -- 格式示例: [{"objective": "降低物流成本", "kpi": "10%", "status": "ongoing"}] 
     objectives JSONB DEFAULT '[]'::JSONB, 
     
     status project_status DEFAULT 'planning', 
     start_date DATE, 
     due_date DATE, 
     
     budget_total DECIMAL(12,2), -- 总预算 
     budget_currency TEXT DEFAULT 'CNY', 
     
     created_by UUID REFERENCES public.profiles(id), 
     created_at TIMESTAMPTZ DEFAULT NOW(), 
     updated_at TIMESTAMPTZ DEFAULT NOW() 
 ); 
 
 -- 5. 项目成员表 (多对多关系) 
 -- 管理项目权限与角色 (RACI 模型基础) 
 CREATE TABLE public.project_members ( 
     project_id UUID REFERENCES public.projects(id) ON DELETE CASCADE, 
     user_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE, 
     role TEXT CHECK (role IN ('pm', 'consultant', 'client_stakeholder', 'analyst')), 
     is_active BOOLEAN DEFAULT true, 
     joined_at TIMESTAMPTZ DEFAULT NOW(), 
     PRIMARY KEY (project_id, user_id) 
 ); 
 
 -- 6. 任务表 (核心表：支持无限层级 WBS) 
 -- AI 编排的主要操作对象 
 CREATE TABLE public.tasks ( 
     id UUID DEFAULT gen_random_uuid() PRIMARY KEY, 
     project_id UUID REFERENCES public.projects(id) ON DELETE CASCADE, 
     
     -- WBS 结构：父任务 ID，为空则为顶层任务 
     parent_id UUID REFERENCES public.tasks(id) ON DELETE CASCADE, 
     
     title TEXT NOT NULL, 
     description TEXT, 
     
     -- 管理模块分类，例如："诊断阶段", "方案设计", "落地辅导" 
     module_tag TEXT, 
     
     status task_status DEFAULT 'todo', 
     priority priority_level DEFAULT 'medium', 
     
     -- 责任人 
     assigned_to UUID REFERENCES public.profiles(id), 
     
     -- 时间管理 (甘特图核心) 
     start_date TIMESTAMPTZ, 
     end_date TIMESTAMPTZ, 
     estimated_hours FLOAT, -- 预估工时 (AI 排期依据) 
     actual_hours FLOAT DEFAULT 0, 
     progress INTEGER DEFAULT 0 CHECK (progress >= 0 AND progress <= 100), 
     
     -- AI 编排字段 
     ai_suggested_start TIMESTAMPTZ, -- AI 建议的开始时间 
     ai_suggested_end TIMESTAMPTZ,   -- AI 建议的结束时间 
     ai_reasoning TEXT,              -- AI 给出该排期的理由 (e.g. "避开张三的重叠任务") 
     
     created_at TIMESTAMPTZ DEFAULT NOW(), 
     updated_at TIMESTAMPTZ DEFAULT NOW() 
 ); 
 
 -- 7. 任务依赖关系表 (甘特图逻辑) 
 -- 定义任务的前置后置关系 (Finish-to-Start 等) 
 CREATE TABLE public.task_dependencies ( 
     id UUID DEFAULT gen_random_uuid() PRIMARY KEY, 
     project_id UUID REFERENCES public.projects(id) ON DELETE CASCADE, 
     predecessor_id UUID REFERENCES public.tasks(id) ON DELETE CASCADE, -- 前置任务 
     successor_id UUID REFERENCES public.tasks(id) ON DELETE CASCADE,   -- 后继任务 
     dependency_type TEXT DEFAULT 'finish_to_start', -- 目前主要支持 FS 
     lag_days INTEGER DEFAULT 0, -- 滞后天数 
     created_at TIMESTAMPTZ DEFAULT NOW(), 
     
     -- 防止环形依赖的简单约束 (更复杂的需在应用层处理) 
     CONSTRAINT no_self_dependency CHECK (predecessor_id != successor_id) 
 ); 
 
 -- 8. 风险管理表 
 -- 咨询项目的风险预警 
 CREATE TABLE public.risks ( 
     id UUID DEFAULT gen_random_uuid() PRIMARY KEY, 
     project_id UUID REFERENCES public.projects(id) ON DELETE CASCADE, 
     related_task_id UUID REFERENCES public.tasks(id) ON DELETE SET NULL, -- 可选关联具体任务 
     
     description TEXT NOT NULL, 
     impact risk_level DEFAULT 'medium', -- 影响程度 
     probability risk_level DEFAULT 'medium', -- 发生概率 
     mitigation_plan TEXT, -- 应对策略 
     
     status TEXT DEFAULT 'open', -- open, mitigated, closed 
     created_at TIMESTAMPTZ DEFAULT NOW() 
 ); 
 
 -- 9. 预算明细表 
 CREATE TABLE public.budgets ( 
     id UUID DEFAULT gen_random_uuid() PRIMARY KEY, 
     project_id UUID REFERENCES public.projects(id) ON DELETE CASCADE, 
     item_name TEXT NOT NULL, -- e.g. "差旅费-上海", "专家访谈费" 
     category TEXT, -- "labor", "travel", "software", "other" 
     planned_amount DECIMAL(10,2), 
     actual_amount DECIMAL(10,2) DEFAULT 0, 
     created_at TIMESTAMPTZ DEFAULT NOW() 
 ); 
 
 -- 10. 通知队列 (AI & 微信推送) 
 CREATE TABLE public.notifications ( 
     id UUID DEFAULT gen_random_uuid() PRIMARY KEY, 
     user_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE, 
     title TEXT NOT NULL, 
     content TEXT, 
     type TEXT DEFAULT 'system', -- 'wechat', 'email', 'in_app' 
     
     is_read BOOLEAN DEFAULT false, 
     is_sent BOOLEAN DEFAULT false, -- 外部推送是否成功 
     
     metadata JSONB, -- 存储额外跳转信息，如 {"task_id": "..."} 
     created_at TIMESTAMPTZ DEFAULT NOW() 
 ); 
 
 -- ============================================= 
 -- Row Level Security (RLS) 基础设置 
 -- 注意：开发初期为了方便 TRAE 调试，我们暂时允许所有操作， 
 -- 但必须开启 RLS 框架以备上线使用。 
 -- ============================================= 
 
 ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY; 
 ALTER TABLE public.projects ENABLE ROW LEVEL SECURITY; 
 ALTER TABLE public.tasks ENABLE ROW LEVEL SECURITY; 
 
 -- 开发模式：允许所有操作 (上线前请删除此策略) 
 CREATE POLICY "Dev: Enable all access" ON public.profiles FOR ALL USING (true); 
 CREATE POLICY "Dev: Enable all access" ON public.projects FOR ALL USING (true); 
 CREATE POLICY "Dev: Enable all access" ON public.tasks FOR ALL USING (true); 
 CREATE POLICY "Dev: Enable all access" ON public.project_members FOR ALL USING (true); 
 CREATE POLICY "Dev: Enable all access" ON public.task_dependencies FOR ALL USING (true); 
 CREATE POLICY "Dev: Enable all access" ON public.risks FOR ALL USING (true); 
 CREATE POLICY "Dev: Enable all access" ON public.budgets FOR ALL USING (true); 
 CREATE POLICY "Dev: Enable all access" ON public.notifications FOR ALL USING (true); 
 
 -- 自动处理 updated_at 的函数 
 CREATE OR REPLACE FUNCTION update_updated_at_column() 
 RETURNS TRIGGER AS $$ 
 BEGIN 
     NEW.updated_at = NOW(); 
     RETURN NEW; 
 END; 
 $$ language 'plpgsql'; 
 
 CREATE TRIGGER update_projects_modtime 
 BEFORE UPDATE ON public.projects 
 FOR EACH ROW 
 EXECUTE PROCEDURE update_updated_at_column(); 
 
 CREATE TRIGGER update_tasks_modtime 
 BEFORE UPDATE ON public.tasks 
 FOR EACH ROW 
 EXECUTE PROCEDURE update_updated_at_column(); 
 
