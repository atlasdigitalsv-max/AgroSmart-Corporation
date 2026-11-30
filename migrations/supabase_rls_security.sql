-- ============================================================================
-- AgroSmart Enterprise Security Migration — PostgreSQL Row-Level Security (RLS)
-- Protects crops, crop_activities, fertilizer_logs, posts, messages, and users
-- Execute inside Supabase SQL Editor when migrating to native Supabase Auth JWTs.
-- ============================================================================

-- 1. Enable RLS across core domain tables
ALTER TABLE IF EXISTS public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.crops ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.crop_activities ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.fertilizer_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.posts ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.plan_requests ENABLE ROW LEVEL SECURITY;

-- 2. Helper function to read authenticated user's role & country safely
CREATE OR REPLACE FUNCTION public.agrosmart_current_role()
RETURNS TEXT
LANGUAGE SQL
STABLE
SECURITY DEFINER
AS $$
    SELECT role FROM public.users WHERE auth_uid = auth.uid() LIMIT 1;
$$;

-- 3. USERS policies: owners see themselves; ministry_admin sees their country; global_owner sees all
DROP POLICY IF EXISTS users_self_select ON public.users;
CREATE POLICY users_self_select ON public.users
    FOR SELECT
    USING (
        auth.uid() = auth_uid
        OR public.agrosmart_current_role() = 'global_owner'
        OR (
            public.agrosmart_current_role() = 'ministry_admin'
            AND country_id = (SELECT country_id FROM public.users WHERE auth_uid = auth.uid() LIMIT 1)
        )
    );

DROP POLICY IF EXISTS users_self_update ON public.users;
CREATE POLICY users_self_update ON public.users
    FOR UPDATE
    USING (auth.uid() = auth_uid OR public.agrosmart_current_role() = 'global_owner')
    WITH CHECK (auth.uid() = auth_uid OR public.agrosmart_current_role() = 'global_owner');

-- 4. CROPS policies: strict tenant isolation by owner user_id or regional authority
DROP POLICY IF EXISTS crops_tenant_isolation ON public.crops;
CREATE POLICY crops_tenant_isolation ON public.crops
    FOR ALL
    USING (
        user_id IN (SELECT id FROM public.users WHERE auth_uid = auth.uid())
        OR public.agrosmart_current_role() = 'global_owner'
    )
    WITH CHECK (
        user_id IN (SELECT id FROM public.users WHERE auth_uid = auth.uid())
        OR public.agrosmart_current_role() = 'global_owner'
    );

-- 5. CROP ACTIVITIES & FERTILIZER LOGS follow parcel ownership
DROP POLICY IF EXISTS crop_activities_owner_policy ON public.crop_activities;
CREATE POLICY crop_activities_owner_policy ON public.crop_activities
    FOR ALL
    USING (
        EXISTS (
            SELECT 1 FROM public.crops c
            JOIN public.users u ON u.id = c.user_id
            WHERE c.id = crop_activities.crop_id AND u.auth_uid = auth.uid()
        )
        OR public.agrosmart_current_role() = 'global_owner'
    );

DROP POLICY IF EXISTS fertilizer_logs_owner_policy ON public.fertilizer_logs;
CREATE POLICY fertilizer_logs_owner_policy ON public.fertilizer_logs
    FOR ALL
    USING (
        EXISTS (
            SELECT 1 FROM public.crops c
            JOIN public.users u ON u.id = c.user_id
            WHERE c.id = fertilizer_logs.crop_id AND u.auth_uid = auth.uid()
        )
        OR public.agrosmart_current_role() = 'global_owner'
    );

-- 6. MESSAGES: only sender or recipient may read/send
DROP POLICY IF EXISTS messages_participant_policy ON public.messages;
CREATE POLICY messages_participant_policy ON public.messages
    FOR ALL
    USING (
        sender_id IN (SELECT id FROM public.users WHERE auth_uid = auth.uid())
        OR receiver_id IN (SELECT id FROM public.users WHERE auth_uid = auth.uid())
        OR public.agrosmart_current_role() = 'global_owner'
    )
    WITH CHECK (
        sender_id IN (SELECT id FROM public.users WHERE auth_uid = auth.uid())
    );

-- 7. POSTS (AgroRed): authenticated community read, author write/delete
DROP POLICY IF EXISTS posts_public_read ON public.posts;
CREATE POLICY posts_public_read ON public.posts
    FOR SELECT
    USING (auth.role() = 'authenticated');

DROP POLICY IF EXISTS posts_author_write ON public.posts;
CREATE POLICY posts_author_write ON public.posts
    FOR INSERT
    WITH CHECK (user_id IN (SELECT id FROM public.users WHERE auth_uid = auth.uid()));
