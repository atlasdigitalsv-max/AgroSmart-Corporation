// Database Implementation with Supabase Cloud & Local Fallback

const DB_KEY = 'agrosmart_db';

class Database {
    constructor() {
        this.supabase = null;
        const config = window.CONFIG || (typeof CONFIG !== 'undefined' ? CONFIG : null);
        if (!config) {
            console.warn("CONFIG not found. Check if config.js is loaded.");
            this.initLocalDB();
            return;
        }
        if (typeof supabase !== 'undefined' && config.SUPABASE_URL && config.SUPABASE_URL !== 'YOUR_SUPABASE_URL') {
            this.supabase = supabase.createClient(config.SUPABASE_URL, config.SUPABASE_ANON_KEY);
        }
        // No initDB needed for Supabase as it's remote, but keep localStorage for local dev/fallback
        this.initLocalDB();
    }

    async runMidnightChatCleanup() {
        const lastClearDateStr = localStorage.getItem('last_chat_cleanup');
        const todayStr = new Date().toISOString().split('T')[0];

        if (lastClearDateStr !== todayStr) {
            console.log("🌟 Medianoche detectada: Ejecutando borrado total de historiales de chat para liberar caché.");
            if (this.supabase) {
                try {
                    if (navigator.onLine) {
                        const { error } = await this.supabase.from('messages').delete().neq('id', 0);
                        if (error) console.warn("Error limpiando chats en Supabase:", error);
                    }
                } catch(e) {
                    console.warn("Fallo borrado de Supabase (posiblemente offline):", e.message);
                }
            } 
            
            // Local fallback cleanup
            const db = this.getLocalDB();
            if (db) {
                db.messages = [];
                this.saveLocalDB(db);
            }

            localStorage.setItem('last_chat_cleanup', todayStr);
        }
    }

    initLocalDB() {
        if (!localStorage.getItem(DB_KEY)) {
            const initialData = {
                users: [],
                crops: [],
                messages: [],
                fertilizer_logs: [],
                chat_groups: [],
                chat_group_members: [],
                posts: [],
                post_comments: [],
                friendships: [],
                plan_requests: []
            };
            this.saveLocalDB(initialData);
        }
    }

    getLocalDB() {
        return JSON.parse(localStorage.getItem(DB_KEY));
    }

    saveLocalDB(data) {
        localStorage.setItem(DB_KEY, JSON.stringify(data));
    }

    async hashPassword(password) {
        const msgUint8 = new TextEncoder().encode(password);
        const hashBuffer = await crypto.subtle.digest('SHA-256', msgUint8);
        const hashArray = Array.from(new Uint8Array(hashBuffer));
        return hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
    }

    async hashPasswordSalted(password) {
        const saltBytes = new Uint8Array(16);
        crypto.getRandomValues(saltBytes);
        const saltHex = Array.from(saltBytes).map(b => b.toString(16).padStart(2, '0')).join('');
        const hashHex = await this.hashPassword(`${saltHex}:${password}`);
        return `salted_sha256$${saltHex}$${hashHex}`;
    }

    async verifyPassword(password, storedHash) {
        if (!storedHash || typeof password !== 'string') return false;
        if (storedHash.startsWith('salted_sha256$')) {
            const parts = storedHash.split('$');
            if (parts.length !== 3) return false;
            const computed = await this.hashPassword(`${parts[1]}:${password}`);
            return computed === parts[2];
        }
        const legacyHash = await this.hashPassword(password);
        return storedHash === legacyHash;
    }

    async createPlanRequest(reqObj) {
        const baseReq = {
            ...reqObj,
            status: 'pending',
            created_at: new Date().toISOString()
        };

        // Disabled Supabase sync to avoid 404 console errors since table is missing
        /*
        if (this.supabase) {
            try {
                const { data, error } = await this.supabase.from('plan_requests').insert([baseReq]).select().single();
                if (error) {
                    // console.warn("[Supabase] plan_requests insert error:", error);
                } else {
                    return data;
                }
            } catch(e) {
                // console.warn("[Offline] Fallback to local DB for createPlanRequest");
            }
        }
        */
        
        const db = this.getLocalDB();
        if (!db.plan_requests) db.plan_requests = [];
        const newReq = { id: Date.now(), ...baseReq };
        db.plan_requests.push(newReq);
        this.saveLocalDB(db);
        return newReq;
    }

    async getPlanRequests(countryId = null) {
        // Disabled Supabase sync to avoid 404 console errors since table is missing
        /*
        if (this.supabase) {
            try {
                let query = this.supabase.from('plan_requests').select('*, users(*)').order('created_at', { ascending: false });
                if (countryId) {
                    query = query.eq('country_id', countryId);
                }
                const { data, error } = await query;
                if (!error && data) {
                    // Try to attach users if Supabase missed them (e.g. relation issue)
                    const db = this.getLocalDB();
                    return data.map(r => {
                        let u = r.users;
                        if (!u || Array.isArray(u)) { // Sometimes Supabase returns array or null
                            u = (db.users || []).find(usr => String(usr.id) === String(r.user_id)) || null;
                        }
                        return { ...r, users: u };
                    });
                }
            } catch(e) {}
        }
        */
        
        const db = this.getLocalDB();
        if (!db.plan_requests) return [];
        let reqs = db.plan_requests;
        if (countryId) {
            reqs = reqs.filter(r => String(r.country_id) === String(countryId));
        }
        // attach user info using the robust getUserById method
        const reqsWithUsers = await Promise.all(reqs.map(async r => {
            const user = await this.getUserById(r.user_id);
            return { ...r, users: user || null };
        }));
        
        return reqsWithUsers.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
    }

    async updatePlanRequestStatus(id, status, adminId = null) {
        // Disabled Supabase sync to avoid 404 console errors since table is missing
        /*
        if (this.supabase) {
            try {
                const { error } = await this.supabase.from('plan_requests').update({ status, resolved_by: adminId, resolved_at: new Date().toISOString() }).eq('id', id);
                if (!error) return true;
            } catch(e) {}
        }
        */
        
        const db = this.getLocalDB();
        if (!db.plan_requests) return false;
        db.plan_requests = db.plan_requests.map(r => r.id === id ? { ...r, status, resolved_by: adminId, resolved_at: new Date().toISOString() } : r);
        this.saveLocalDB(db);
        return true;
    }

    async deletePlanRequest(id) {
        const db = this.getLocalDB();
        if (!db.plan_requests) return false;
        db.plan_requests = db.plan_requests.filter(r => String(r.id) !== String(id));
        this.saveLocalDB(db);
        return true;
    }

    // --- Users ---
    async getUserByEmail(email) {
        let u = null;
        if (this.supabase && navigator.onLine) {
            try {
                const { data, error } = await this.supabase.from('users').select('*').eq('email', email).maybeSingle();
                if (!error && data) u = data;
                if (error && error.code !== 'PGRST116') throw error; // Re-throw real errors to trigger fallback
            } catch(e) {
                console.warn("[Offline/Error] Fallback to local DB for getUserByEmail", e);
            }
        }
        
        if (!u) {
            u = this.getLocalDB().users.find(u => u.email === email);
        }

        if (u) {
            let r = String(u.role || '').toLowerCase();
            if (r === 'creator' || r === 'creador') u.role = 'global_owner';
        }
        
        return u;
    }

    async getUserById(id) {
        if (!id) return null;
        let u = null;
        if (this.supabase && navigator.onLine) {
            try {
                const { data, error } = await this.supabase.from('users').select('*').eq('id', id).maybeSingle();
                if (error) {
                    console.warn("[Supabase] Error en getUserById:", error.message);
                    throw error; 
                }
                if (data) u = data;
            } catch(e) {
                // Silenced offline fallback log
            }
        }
        
        if (!u) {
            const localUser = this.getLocalDB().users.find(u => String(u.id) === String(id));
            if (localUser) u = localUser;
        }

        if (u) {
            let r = String(u.role || '').toLowerCase();
            if (r === 'creator' || r === 'creador') u.role = 'global_owner';
        }
        
        return u;
    }

    async createUser(userObj) {
        const hashedPassword = await this.hashPasswordSalted(userObj.password);
        
        let rawRole = userObj.role || 'farmer';
        if (rawRole === 'creator' || rawRole === 'creador') rawRole = 'global_owner';

        const baseUser = {
            ...userObj,
            password: hashedPassword,
            is_superuser: userObj.is_superuser || false,
            is_active: true,
            role: rawRole,
            country_id: userObj.country_id || null,
            org_id: userObj.org_id || null,
            date_joined: new Date().toISOString(),
            suspension_end: null,
            suspension_reason: null,
            suspended_by: null,
            full_name: userObj.full_name || null,
            avatar_url: userObj.avatar_url || null,
            bio: userObj.bio || null,
            phone: userObj.phone || null,
            phone_country_code: userObj.phone_country_code || '+503',
            whatsapp: userObj.whatsapp || userObj.phone || null,
            whatsapp_opt_in: userObj.whatsapp_opt_in !== undefined ? userObj.whatsapp_opt_in : false,
            whatsapp_verified: false
        };

        if (this.supabase) {
            try {
                // Limit enforcement for all regional users (everyone except corporate creators)
                if (baseUser.role !== 'global_owner' && baseUser.country_id) {
                    const countries = await this.getCountries();
                    const country = countries.find(c => String(c.id) === String(baseUser.country_id));
                    
                    // LÓGICA DE PLANES: Si el usuario tiene plan individual, se usa. Si no, se hereda el del país.
                    const userPlan = baseUser.plan && baseUser.plan !== 'none' ? baseUser.plan : null;
                    const countryPlan = country ? (country.plan || 'none') : 'none';
                    const activePlan = userPlan || countryPlan;
                    
                    if (activePlan !== 'esmeralda') {
                        const limits = { 'none': 50, 'bronce': 1000, 'platinium': 2500, 'diamante': 5000 };
                        const limit = limits[activePlan] || 50;
                        
                        const { count, error: countErr } = await this.supabase
                            .from('users')
                            .select('*', { count: 'exact', head: true })
                            .eq('country_id', baseUser.country_id)
                            .neq('role', 'global_owner');
                        
                        if (!countErr && count >= limit) {
                            throw new Error(`Límite de capacidad alcanzado para el plan ${activePlan.toUpperCase()} (${limit} usuarios). Sube de plan para agregar más.`);
                        }
                    }
                }

                let { data, error } = await this.supabase.from('users').insert([baseUser]).select().single();
                if (error && error.message?.includes('schema cache')) {
                    // Si la columna aún no ha sido creada en Supabase, omitimos temporalmente esas columnas nuevas
                    const legacyUser = { ...baseUser };
                    delete legacyUser.phone_country_code;
                    delete legacyUser.whatsapp_opt_in;
                    delete legacyUser.whatsapp_verified;
                    const retryRes = await this.supabase.from('users').insert([legacyUser]).select().single();
                    data = retryRes.data;
                    error = retryRes.error;
                }
                if (error) throw new Error(error.message);
                return data;
            } catch(e) {
                if (!e.message?.includes('Failed to fetch') && !e.message?.includes('Límite')) throw e;
                if (e.message?.includes('Límite')) throw e;
                console.warn("[Offline] Fallback to local DB for createUser");
            }
        }
        
        const db = this.getLocalDB();
        if (db.users.find(u => u.email === userObj.email)) throw new Error("User already exists");
        const newUser = { id: Date.now(), ...baseUser };
        db.users.push(newUser);
        this.saveLocalDB(db);
        return newUser;
    }

    async suspendUser(userId, hours, reason, adminId) {
        const endDate = hours === 999999 ? new Date(2100, 0, 1) : new Date(Date.now() + (hours * 60 * 60 * 1000));
        const endIso = endDate.toISOString();

        if (this.supabase) {
            try {
                const { error } = await this.supabase.from('users').update({
                    suspension_end: endIso,
                    suspension_reason: reason,
                    suspended_by: adminId
                }).eq('id', userId);
                if (error) throw new Error(error.message);
                return;
            } catch(e) {
                if (!e.message?.includes('Failed to fetch')) throw e;
                console.warn("[Offline] Fallback to local DB for suspendUser");
            }
        }

        const db = this.getLocalDB();
        db.users = db.users.map(u => u.id === userId ? { ...u, suspension_end: endIso, suspension_reason: reason, suspended_by: adminId } : u);
        this.saveLocalDB(db);
    }

    async removeSuspension(userId) {
        if (this.supabase) {
            try {
                const { error } = await this.supabase.from('users').update({
                    suspension_end: null,
                    suspension_reason: null,
                    suspended_by: null
                }).eq('id', userId);
                if (error) throw new Error(error.message);
                return;
            } catch(e) {
                if (!e.message?.includes('Failed to fetch')) throw e;
                console.warn("[Offline] Fallback to local DB for removeSuspension");
            }
        }

        const db = this.getLocalDB();
        db.users = db.users.map(u => u.id === userId ? { ...u, suspension_end: null, suspension_reason: null, suspended_by: null } : u);
        this.saveLocalDB(db);
    }

    async setAdminStatus(userId, isSuperUser, role = 'farmer', plan = null) {
        if (this.supabase) {
            try {
                const updateData = { is_superuser: isSuperUser, role: role };
                if (plan) updateData.plan = plan;
                
                const { error } = await this.supabase.from('users').update(updateData).eq('id', userId);
                if (error) throw new Error(error.message);
                return;
            } catch(e) {
                if (!e.message?.includes('Failed to fetch')) throw e;
                console.warn("[Offline] Fallback to local DB for setAdminStatus");
            }
        }

        const db = this.getLocalDB();
        db.users = db.users.map(u => u.id === userId ? { ...u, is_superuser: isSuperUser, role: role, plan: plan || u.plan } : u);
        this.saveLocalDB(db);
    }

    async getEffectiveUserPlan(user) {
        if (!user) return 'none';
        if (user.role === 'global_owner') return 'esmeralda';

        const rawUserPlan = (user.plan || 'none').toLowerCase();
        const isPaidOrTrial = ['trial', 'bronce', 'platinium', 'diamante', 'esmeralda'].includes(rawUserPlan);

        if (isPaidOrTrial) {
            if (user.plan_end && new Date(user.plan_end) < new Date()) {
                // Expiró el plan o prueba gratis; verificar si el país tiene licencia activa
            } else {
                return rawUserPlan;
            }
        }

        try {
            const countries = await this.getCountries();
            const country = countries.find(c => String(c.id) === String(user.country_id));
            const countryPlan = country ? String(country.plan || 'none').toLowerCase() : 'none';
            if (['bronce', 'platinium', 'diamante', 'esmeralda'].includes(countryPlan)) {
                return countryPlan;
            }
        } catch (e) {}

        return 'none';
    }

    getIndividualCropLimit(plan) {
        const limits = {
            'none': 0,
            'gratis': 0,
            'trial': 3,
            'bronce': 5,
            'platinium': 15,
            'diamante': 40,
            'esmeralda': Infinity
        };
        return limits[(plan || 'none').toLowerCase()] ?? 0;
    }

    async hasUsedFreeTrial(user) {
        if (!user) return false;
        if (localStorage.getItem(`agrosmart_trial_used_${user.id}`) === 'true') return true;
        if (user.plan === 'trial' || user.plan === 'gratis') return true;
        return false;
    }

    async activateFreeTrial(userId, durationDays = 7) {
        const user = await this.getUserById(userId);
        if (!user) throw new Error('Usuario no encontrado.');
        if (await this.hasUsedFreeTrial(user)) {
            throw new Error('Tu cuenta ya utilizó la prueba gratuita anteriormente.');
        }

        await this.updateUserPlan(userId, 'trial', 0, durationDays);
        localStorage.setItem(`agrosmart_trial_used_${userId}`, 'true');

        const updated = await this.getUserById(userId);
        try {
            if (updated) {
                const cacheCopy = { ...updated };
                if (cacheCopy.avatar_url && cacheCopy.avatar_url.length > 500) delete cacheCopy.avatar_url;
                localStorage.setItem('agrosmart_user_cache', JSON.stringify(cacheCopy));
            }
        } catch (e) {}

        return updated;
    }

    async updateUserPlan(userId, plan, durationMonths = 1, durationDays = null) {
        let plan_start = null;
        let plan_end = null;
        
        if (plan !== 'gratis' && plan !== 'none') {
            const start = new Date();
            const end = new Date(start);
            if (durationDays && durationDays > 0) {
                end.setDate(start.getDate() + durationDays);
            } else {
                end.setMonth(start.getMonth() + (durationMonths || 1));
            }
            plan_start = start.toISOString();
            plan_end = end.toISOString();
        }

        if (this.supabase && navigator.onLine) {
            try {
                const { error } = await this.supabase.from('users').update({ 
                    plan: plan,
                    plan_start: plan_start,
                    plan_end: plan_end
                }).eq('id', userId);

                if (error) {
                    // Fallback si alguna columna de fecha no existiera en remoto
                    await this.supabase.from('users').update({ plan: plan }).eq('id', userId);
                }
            } catch(e) {
                console.warn("[Offline/Columna Faltante] Fallback to local DB for updateUserPlan");
            }
        }

        const db = this.getLocalDB();
        db.users = db.users.map(u => String(u.id) === String(userId) ? { ...u, plan: plan, plan_start: plan_start, plan_end: plan_end } : u);
        this.saveLocalDB(db);

        try {
            const cached = localStorage.getItem('agrosmart_user_cache');
            if (cached) {
                const parsed = JSON.parse(cached);
                if (String(parsed.id) === String(userId)) {
                    parsed.plan = plan;
                    parsed.plan_start = plan_start;
                    parsed.plan_end = plan_end;
                    localStorage.setItem('agrosmart_user_cache', JSON.stringify(parsed));
                }
            }
        } catch(e) {}
    }

    async updateUserAffiliation(userId, countryId, orgId) {
        // Handle "none" selection as null for database
        const processedOrgId = orgId === 'none' ? null : orgId;

        if (this.supabase) {
            try {
                const { error } = await this.supabase.from('users').update({ 
                    country_id: countryId, 
                    org_id: processedOrgId 
                }).eq('id', userId);
                if (error) throw new Error(error.message);
                return;
            } catch(e) {
                if (!e.message?.includes('Failed to fetch')) throw e;
                console.warn("[Offline] Fallback to local DB for updateUserAffiliation");
            }
        }

        const db = this.getLocalDB();
        db.users = db.users.map(u => u.id === userId ? { ...u, country_id: countryId, org_id: processedOrgId } : u);
        this.saveLocalDB(db);
    }

    async getAllUsers(currentUser = null) {
        if (this.supabase) {
            let query = this.supabase.from('users').select('*');
            if (currentUser) {
                if (currentUser.role === 'global_owner') {
                    // All users, no filters
                } else if (currentUser.role === 'ministry_admin') {
                    // Users from their country OR all Global Owners (Creators)
                    query = query.or(`country_id.eq.${currentUser.country_id},role.eq.global_owner`);
                } else if (currentUser.role === 'org_admin') {
                    // Only Ministry Admins of their country OR other Org Admins of their country OR their own Farmers
                    // Note: Cannot see global_owners or independent farmers
                    query = query.eq('country_id', currentUser.country_id)
                                 .or(`role.eq.ministry_admin,role.eq.org_admin,and(role.eq.farmer,org_id.eq.${currentUser.org_id})`);
                } else if (currentUser.role === 'farmer') {
                    // Only see Government Admins of their country OR all Global Owners
                    query = query.or(`and(role.eq.ministry_admin,country_id.eq.${currentUser.country_id}),role.eq.global_owner`);
                } else {
                    return [currentUser];
                }
            }
            const { data, error } = await query;
            if (error) console.warn("[Supabase warning]:", error);
            return data || [];
        }

        const db = this.getLocalDB();
        if (!currentUser || currentUser.role === 'global_owner') return db.users;

        if (currentUser.role === 'ministry_admin') {
            return db.users.filter(u => u.country_id === currentUser.country_id || u.role === 'global_owner');
        }
        
        if (currentUser.role === 'org_admin') {
            return db.users.filter(u => 
                u.country_id === currentUser.country_id && 
                (u.role === 'ministry_admin' || u.role === 'org_admin' || (u.role === 'farmer' && u.org_id === currentUser.org_id))
            );
        }

        if (currentUser.role === 'farmer') {
            return db.users.filter(u => (u.country_id === currentUser.country_id && u.role === 'ministry_admin') || u.role === 'global_owner');
        }

        return db.users.filter(u => u.id === currentUser.id);
    }

    async updateUserPassword(userId, newPassword) {
        const hashedPassword = await this.hashPasswordSalted(newPassword);
        if (this.supabase) {
            const { error } = await this.supabase.from('users').update({ password: hashedPassword }).eq('id', userId);
            if (error) console.warn("[Supabase warning]:", error);
            return;
        }
        const db = this.getLocalDB();
        db.users = db.users.map(u => u.id === userId ? { ...u, password: hashedPassword } : u);
        this.saveLocalDB(db);
    }

    async updateUserProfile(userId, profileData) {
        if (this.supabase) {
            try {
                const updatePayload = {
                    full_name: profileData.full_name,
                    avatar_url: profileData.avatar_url,
                    bio: profileData.bio
                };
                
                if (profileData.phone !== undefined) updatePayload.phone = profileData.phone;
                if (profileData.phone_country_code !== undefined) updatePayload.phone_country_code = profileData.phone_country_code;
                if (profileData.whatsapp !== undefined) updatePayload.whatsapp = profileData.whatsapp;
                if (profileData.whatsapp_opt_in !== undefined) updatePayload.whatsapp_opt_in = profileData.whatsapp_opt_in;
                
                let { data, error } = await this.supabase.from('users').update(updatePayload).eq('id', userId).select();
                if (error && error.message?.includes('schema cache')) {
                    delete updatePayload.phone_country_code;
                    delete updatePayload.whatsapp_opt_in;
                    const retryRes = await this.supabase.from('users').update(updatePayload).eq('id', userId).select();
                    data = retryRes.data;
                    error = retryRes.error;
                }
                if (error) throw new Error(error.message);
                if (!data || data.length === 0) throw new Error("No se pudo actualizar el perfil en la nube. Revisa las políticas RLS de la tabla users.");
                return;
            } catch(e) {
                console.warn("[Offline] Fallback to local DB for updateUserProfile", e);
                if (window.showErrorModal) {
                    window.showErrorModal('Error al actualizar perfil', e.message || JSON.stringify(e));
                }
            }
        }
        const db = this.getLocalDB();
        db.users = db.users.map(u => u.id === userId ? { ...u, ...profileData } : u);
        this.saveLocalDB(db);
    }

    async deleteUser(id) {
        if (this.supabase) {
            await this.supabase.from('crops').delete().eq('user_id', id);
            await this.supabase.from('posts').delete().eq('user_id', id);
            await this.supabase.from('post_comments').delete().eq('user_id', id);
            await this.supabase.from('messages').delete().or(`sender_id.eq.${id},receiver_id.eq.${id}`);
            await this.supabase.from('chat_group_members').delete().eq('user_id', id);
            
            // Cascading manual rules to avoid FK constraints errors on Admins
            await this.supabase.from('chat_groups').delete().eq('created_by', id);
            await this.supabase.from('friendships').delete().or(`user_id1.eq.${id},user_id2.eq.${id}`);
            await this.supabase.from('users').update({ suspended_by: null }).eq('suspended_by', id);
            
            const { error } = await this.supabase.from('users').delete().eq('id', id);
            if (error) {
                console.warn("[Supabase warning]:", error);
                throw new Error(error.message);
            }
            return;
        }
        const db = this.getLocalDB();
        db.users = db.users.filter(u => u.id !== id);
        db.crops = db.crops.filter(c => c.user_id !== id);
        if (db.posts) db.posts = db.posts.filter(p => p.user_id !== id);
        if (db.post_comments) db.post_comments = db.post_comments.filter(pc => pc.user_id !== id);
        if (db.messages) db.messages = db.messages.filter(m => m.sender_id !== id && m.receiver_id !== id);
        this.saveLocalDB(db);
    }

    async getCropsByUser(userId) {
        if (this.supabase) {
            const { data, error } = await this.supabase.from('crops').select('*').eq('user_id', userId);
            if (error) console.warn("[Supabase warning]:", error);
            return data || [];
        }
        return this.getLocalDB().crops.filter(c => c.user_id === userId);
    }

    async getCountries() {
        if (this.supabase && navigator.onLine) {
            try {
                const { data, error } = await this.supabase.from('countries').select('*').neq('code', 'CORP');
                if (!error && data) return data;
            } catch(e) { /* Silenced */ }
        }
        return [
            { id: 1, name: 'El Salvador', code: 'SV', plan: 'esmeralda' },
            { id: 10, name: 'Guatemala', code: 'GT', plan: 'none' },
            { id: 11, name: 'Honduras', code: 'HN', plan: 'none' },
            { id: 12, name: 'Nicaragua', code: 'NI', plan: 'none' },
            { id: 13, name: 'Costa Rica', code: 'CR', plan: 'none' },
            { id: 14, name: 'Panamá', code: 'PA', plan: 'none' },
            { id: 15, name: 'Belice', code: 'BZ', plan: 'none' }
        ];
    }

    async setCountryPlan(countryId, plan, durationMonths = 1) {
        let plan_start = null;
        let plan_end = null;
        
        if (plan !== 'gratis' && plan !== 'none') {
            const start = new Date();
            const end = new Date(start);
            end.setMonth(start.getMonth() + durationMonths);
            plan_start = start.toISOString();
            plan_end = end.toISOString();
        }

        if (this.supabase) {
            try {
                const { error } = await this.supabase.from('countries').update({ 
                    plan: plan,
                    plan_start: plan_start,
                    plan_end: plan_end
                }).eq('id', countryId);
                
                if (error) throw error;
                return true;
            } catch (e) {
                console.warn("[Supabase] Error en setCountryPlan (¿columnas faltantes?):", e.message);
            }
        }
        
        const db = this.getLocalDB();
        db.countries = (db.countries || []).map(c => c.id === countryId ? { ...c, plan, plan_start, plan_end } : c);
        this.saveLocalDB(db);
        return true;
    }

    async getCooperativasByCountry(countryId) {
        if (!countryId || countryId === 'null') return [];
        
        if (this.supabase) {
            const { data, error } = await this.supabase.from('organizations').select('*').eq('country_id', countryId);
            if (error) {
                console.warn("[Supabase] Organizations Warning:", error);
                return [];
            }
            return data || [];
        }
        return [{ id: 1, country_id: 1, name: 'Cooperativa Agrícola SV' }];
    }

    async createCooperativa(name, countryId) {
        if (this.supabase) {
            // Limit enforcement
            const countries = await this.getCountries();
            const country = countries.find(c => String(c.id) === String(countryId));
            
            // Tratamos de obtener el plan del admin actual para ver si sobrescribe el del país
            const currentUser = await window.AuthObj.getCurrentUser();
            const userPlan = (currentUser && currentUser.plan && currentUser.plan !== 'none') ? currentUser.plan : null;
            const countryPlan = country ? (country.plan || 'none') : 'none';
            const activePlan = userPlan || countryPlan;
            
            if (activePlan !== 'esmeralda') {
                const limits = { 'none': 1, 'bronce': 3, 'platinium': 10, 'diamante': 25 };
                const limit = limits[activePlan] || 1;
                
                const { count, error: countErr } = await this.supabase
                    .from('organizations')
                    .select('*', { count: 'exact', head: true })
                    .eq('country_id', countryId);
                
                if (!countErr && count >= limit) {
                    throw new Error(`Límite de cooperativas alcanzado para el plan ${activePlan.toUpperCase()} (${limit}). Sube de plan individual o de país.`);
                }
            }

            const { data, error } = await this.supabase.from('organizations').insert([{ name, country_id: countryId }]).select();
            if (error) throw error;
            return data[0];
        }
        const db = this.getLocalDB();
        const newOrg = { id: Date.now(), country_id: countryId, name };
        db.organizations.push(newOrg);
        this.saveLocalDB(db);
        return newOrg;
    }

    async updateCooperativa(id, name) {
        if (this.supabase) {
            const { data, error } = await this.supabase.from('organizations').update({ name }).eq('id', id).select();
            if (error) throw error;
            return data[0];
        }
        const db = this.getLocalDB();
        const org = db.organizations.find(o => o.id === parseInt(id));
        if (org) org.name = name;
        this.saveLocalDB(db);
        return org;
    }

    async deleteCooperativa(id) {
        if (this.supabase) {
            const { error } = await this.supabase.from('organizations').delete().eq('id', id);
            if (error) throw error;
            return true;
        }
        const db = this.getLocalDB();
        db.organizations = db.organizations.filter(o => o.id !== parseInt(id));
        this.saveLocalDB(db);
        return true;
    }

    async getAllCrops(currentUser = null) {
        if (this.supabase && navigator.onLine) {
            let query = this.supabase.from('crops').select('*');
            
            if (currentUser) {
                if (currentUser.role === 'global_owner') {
                    // Sees everything
                } else if (currentUser.role === 'ministry_admin') {
                    // Filter crops by users in the same country
                    const { data: userIds } = await this.supabase.from('users').select('id').eq('country_id', currentUser.country_id);
                    const ids = (userIds || []).map(u => u.id);
                    query = query.in('user_id', ids);
                } else if (currentUser.role === 'org_admin') {
                    // Filter by organization
                    query = query.eq('org_id', currentUser.org_id);
                } else {
                    // Standard farmer
                    // Fix: PostgREST requires 'is.null' not 'eq.null' inside OR blocks.
                    // If org_id is null, we only want their own crops. If they have an org_id, we want their crops OR crops belonging to their org.
                    if (currentUser.org_id) {
                        query = query.or(`user_id.eq.${currentUser.id},org_id.eq.${currentUser.org_id}`);
                    } else {
                        query = query.eq('user_id', currentUser.id);
                    }
                }
            }

            try {
                const { data, error } = await query;
                let remoteCrops = (!error && data) ? data : [];
                
                // Mezclar con cultivos locales no sincronizados
                const db = this.getLocalDB();
                let localCrops = [];
                if (!currentUser || currentUser.role === 'global_owner') {
                    localCrops = db.crops;
                } else if (currentUser.role === 'ministry_admin') {
                    const countryUserIds = db.users.filter(u => u.country_id === currentUser.country_id).map(u => u.id);
                    localCrops = db.crops.filter(c => countryUserIds.includes(c.user_id));
                } else if (currentUser.role === 'org_admin') {
                    localCrops = db.crops.filter(c => c.org_id === currentUser.org_id);
                } else {
                    localCrops = db.crops.filter(c => c.user_id === currentUser.id || (currentUser.org_id && c.org_id === currentUser.org_id));
                }
                
                const merged = [...remoteCrops];
                localCrops.forEach(lc => {
                    if (!merged.find(rc => rc.id == lc.id)) {
                        merged.push(lc);
                    }
                });
                return merged;
            } catch (err) {
                // Silenced
            }
        }

        const db = this.getLocalDB();
        if (!currentUser) return db.crops;

        if (currentUser.role === 'global_owner') return db.crops;
        
        if (currentUser.role === 'ministry_admin') {
            const countryUserIds = db.users.filter(u => u.country_id === currentUser.country_id).map(u => u.id);
            return db.crops.filter(c => countryUserIds.includes(c.user_id));
        }

        if (currentUser.role === 'org_admin') {
            return db.crops.filter(c => c.org_id === currentUser.org_id);
        }

        // Farmer: own crops OR crops belonging to their organization
        return db.crops.filter(c => 
            c.user_id === currentUser.id || 
            (currentUser.org_id && c.org_id === currentUser.org_id)
        );
    }

    async createCrop(cropObj) {
        let createdCrop;
        // Inject org_id if user belongs to an organization
        const currentUser = await window.AuthObj.getCurrentUser();
        const baseCrop = {
            ...cropObj,
            org_id: currentUser ? currentUser.org_id : null,
            created_at: new Date().toISOString()
        };

        if (this.supabase) {
            const { data, error } = await this.supabase.from('crops').insert([baseCrop]).select().single();
            if (error) throw new Error(error.message);
            createdCrop = data;
        } else {
            const db = this.getLocalDB();
            createdCrop = { id: Date.now(), ...baseCrop };
            db.crops.push(createdCrop);
            this.saveLocalDB(db);
        }

        // --- Automatic Fertilizer Logs Logic ---
        await this.generateFertilizerLogs(createdCrop);

        return createdCrop;
    }

    async generateFertilizerLogs(cropObj) {
        const catalog = window.CROP_CATALOG || {};
        
        // Helper to normalize strings (remove accents/special chars)
        const normalize = (s) => (s || "").toLowerCase()
            .normalize("NFD")
            .replace(/[\u0300-\u036f]/g, "")
            .trim();

        const normalizedName = normalize(cropObj.name);
        console.log("Normalizando búsqueda:", cropObj.name, "=>", normalizedName);
        let catalogEntry = null;

        // Search in catalog using normalized keys
        const catalogKeys = Object.keys(catalog);
        console.log("Teclas del catálogo disponibles:", catalogKeys.length);
        
        const matchKey = catalogKeys.find(k => normalize(k) === normalizedName) || 
                         catalogKeys.find(k => normalizedName.includes(normalize(k)) || normalize(k).includes(normalizedName));
        
        console.log("Resultado del match:", matchKey);
        
        if (matchKey) catalogEntry = catalog[matchKey];

        if (catalogEntry && catalogEntry.fertilizer_plan) {
            const sowingDate = new Date(cropObj.sowing_date);
            const logEntries = catalogEntry.fertilizer_plan.map(plan => {
                const scheduledDate = new Date(sowingDate);
                scheduledDate.setDate(scheduledDate.getDate() + plan.day);
                
                return {
                    crop_id: cropObj.id,
                    // REMOVED user_id to match actual schema from screenshot
                    tip: `${plan.product} (${plan.dose})`,
                    scheduled_date: scheduledDate.toISOString().split('T')[0],
                    status: 'pendiente'
                };
            });

            if (this.supabase) {
                const { error: logErr } = await this.supabase.from('fertilizer_logs').insert(logEntries);
                if (logErr) {
                    console.warn("Warning creating automatic logs:", logErr);
                    throw new Error(logErr.message);
                }
            } else {
                const db = this.getLocalDB();
                if (!db.fertilizer_logs) db.fertilizer_logs = [];
                logEntries.forEach(log => {
                    log.id = Date.now() + Math.random();
                    db.fertilizer_logs.push(log);
                });
                this.saveLocalDB(db);
            }
            return true;
        }
        return false;
    }

    async deleteCrop(id) {
        if (this.supabase) {
            const { error } = await this.supabase.from('crops').delete().eq('id', id);
            if (error) console.warn("[Supabase warning]:", error);
            return;
        }
        const db = this.getLocalDB();
        db.crops = db.crops.filter(c => c.id !== id);
        this.saveLocalDB(db);
    }

    // --- Chat Messages ---
    async getMessages(userId1, userId2) {
        if (this.supabase && navigator.onLine) {
            const { data, error } = await this.supabase
                .from('messages')
                .select('*')
                .is('group_id', null)
                .or(`and(sender_id.eq.${userId1},receiver_id.eq.${userId2}),and(sender_id.eq.${userId2},receiver_id.eq.${userId1})`)
                .order('timestamp', { ascending: true });
            if (error) console.warn("[Supabase warning]:", error);
            return data || [];
        }
        return this.getLocalDB().messages.filter(m => 
            !m.group_id &&
            ((m.sender_id === userId1 && m.receiver_id === userId2) ||
            (m.sender_id === userId2 && m.receiver_id === userId1))
        ).sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp));
    }

    // --- Chat Groups ---
    async createGroup(name, creatorId, userIds) {
        if (this.supabase) {
            // Create Group Document
            const { data: group, error: groupErr } = await this.supabase.from('chat_groups').insert([{
                name: name,
                created_by: creatorId,
                created_at: new Date().toISOString()
            }]).select().single();
            if (groupErr) throw new Error(groupErr.message);

            // Insert matching members
            const memberInserts = userIds.map(uid => ({ group_id: group.id, user_id: uid }));
            memberInserts.push({ group_id: group.id, user_id: creatorId }); // Always include creator
            const { error: memErr } = await this.supabase.from('chat_group_members').insert(memberInserts);
            if (memErr) throw new Error(memErr.message);

            return group;
        }

        const db = this.getLocalDB();
        const newGroup = { id: Date.now(), name, created_by: creatorId, created_at: new Date().toISOString() };
        db.chat_groups.push(newGroup);
        db.chat_group_members.push({ group_id: newGroup.id, user_id: creatorId });
        userIds.forEach(uid => db.chat_group_members.push({ group_id: newGroup.id, user_id: uid }));
        this.saveLocalDB(db);
        return newGroup;
    }

    async getUserGroups(userId) {
        if (this.supabase && navigator.onLine) {
            // Join query via Supabase relations
            const { data, error } = await this.supabase
                .from('chat_group_members')
                .select('group_id, chat_groups(*)')
                .eq('user_id', userId);
            if (error) console.warn("[Supabase warning]:", error);
            return data ? data.map(d => d.chat_groups) : [];
        }

        const db = this.getLocalDB();
        const myGroupIds = db.chat_group_members.filter(cm => cm.user_id === userId).map(cm => cm.group_id);
        return db.chat_groups.filter(g => myGroupIds.includes(g.id));
    }

    async getGroupMessages(groupId) {
        if (this.supabase) {
            const { data, error } = await this.supabase
                .from('messages')
                .select('*')
                .eq('group_id', groupId)
                .order('timestamp', { ascending: true });
            if (error) console.warn("[Supabase warning]:", error);
            return data || [];
        }
        return this.getLocalDB().messages.filter(m => m.group_id === parseInt(groupId))
            .sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp));
    }

    async sendMessage(messageObj) {
        // Automatically inject group_id parameter handling implicitly in payload
        const payload = {
            ...messageObj,
            timestamp: new Date().toISOString(),
            is_read: false
        };

        if (this.supabase) {
            const { data, error } = await this.supabase.from('messages').insert([payload]).select().single();
            if (error) throw new Error(error.message);
            return data;
        }
        const db = this.getLocalDB();
        const newMsg = { id: Date.now(), ...payload };
        db.messages.push(newMsg);
        this.saveLocalDB(db);
        return newMsg;
    }

    async markAsRead(senderId, receiverId) {
        if (this.supabase) {
            const { error } = await this.supabase.from('messages')
                .update({ is_read: true })
                .eq('sender_id', senderId)
                .eq('receiver_id', receiverId);
            if (error) console.warn("[Supabase warning]:", error);
            return;
        }
        const db = this.getLocalDB();
        db.messages = db.messages.map(m => (m.sender_id === senderId && m.receiver_id === receiverId) ? { ...m, is_read: true } : m);
        this.saveLocalDB(db);
    }

    // --- AgroRed: Posts ---
    async createPost(userId, content, imageUrl = null) {
        const payload = {
            user_id: userId,
            content: content,
            image_url: imageUrl,
            created_at: new Date().toISOString(),
            likes_count: 0
        };

        if (this.supabase) {
            try {
                const { data, error } = await this.supabase.from('posts').insert([payload]).select().single();
                if (error) throw new Error(error.message);
                return data;
            } catch(e) {
                console.warn("Fallback to local posts", e);
            }
        }

        const db = this.getLocalDB();
        if (!db.posts) db.posts = [];
        const newPost = { id: Date.now(), ...payload };
        db.posts.push(newPost);
        this.saveLocalDB(db);
        return newPost;
    }

    async getPosts() {
        if (this.supabase && navigator.onLine) {
            try {
                const { data, error } = await this.supabase.from('posts').select('*, users(full_name, email, avatar_url, role)').order('created_at', { ascending: false });
                if (!error) return data;
            } catch(e) {}
        }
        const db = this.getLocalDB();
        if (!db.posts) return [];
        return db.posts.sort((a,b) => new Date(b.created_at) - new Date(a.created_at)).map(p => {
            const u = db.users.find(user => user.id === p.user_id) || {};
            return { ...p, users: { full_name: u.full_name, email: u.email, avatar_url: u.avatar_url, role: u.role }};
        });
    }

    async deletePost(postId) {
        if (this.supabase && navigator.onLine) {
            try {
                await this.supabase.from('posts').delete().eq('id', postId);
            } catch(e) {}
        }
        const db = this.getLocalDB();
        if (db.posts) db.posts = db.posts.filter(p => p.id !== postId);
        if (db.post_comments) db.post_comments = db.post_comments.filter(c => c.post_id !== postId);
        this.saveLocalDB(db);
    }

    async updatePost(postId, newContent) {
        if (this.supabase && navigator.onLine) {
            try {
                await this.supabase.from('posts').update({ content: newContent }).eq('id', postId);
            } catch(e) {}
        }
        const db = this.getLocalDB();
        const post = db.posts.find(p => p.id === postId);
        if (post) post.content = newContent;
        this.saveLocalDB(db);
    }

    async likePost(postId) {
        if (this.supabase) {
            try {
                // Fetch first to increment (simple approach)
                const { data: post } = await this.supabase.from('posts').select('likes_count').eq('id', postId).single();
                if (post) {
                    await this.supabase.from('posts').update({ likes_count: (post.likes_count || 0) + 1 }).eq('id', postId);
                }
                return;
            } catch(e) {}
        }
        const db = this.getLocalDB();
        const post = db.posts.find(p => p.id === postId);
        if (post) post.likes_count = (post.likes_count || 0) + 1;
        this.saveLocalDB(db);
    }

    async getGlobalNews() {
        this._autoCleanupGlobalNews();
        const db = this.getLocalDB();
        const isPinnedItem = (n) => Boolean(n && (n.is_pinned || n.title === "Alerta Global: El Super Niño acelera la crisis hídrica"));
        const pinned = (db.global_news || []).filter(isPinnedItem);
        const regular = (db.global_news || [])
            .filter(n => !isPinnedItem(n))
            .sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
        return [...pinned, ...regular];
    }

    _autoCleanupGlobalNews() {
        const db = this.getLocalDB();
        if (!db.global_news) db.global_news = [];
        
        const now = new Date();
        const originalLength = db.global_news.length;
        
        // Preservar siempre la noticia fijada histórica y noticias vigentes (hasta 14 días)
        db.global_news = db.global_news.filter(n => {
            if (n.is_pinned || n.title === "Alerta Global: El Super Niño acelera la crisis hídrica") return true;
            const diffDays = (now - new Date(n.created_at)) / (1000 * 60 * 60 * 24);
            return diffDays <= 14;
        });

        if (db.global_news.length !== originalLength) {
            this.saveLocalDB(db);
        }
    }

    async fetchAndGenerateGlobalNews(forceRefresh = false) {
        const NEWS_VERSION = 'v6_live_agro_today';
        const isOutdatedVersion = localStorage.getItem('agrosmart_news_version') !== NEWS_VERSION;

        if (isOutdatedVersion) {
            const db = this.getLocalDB();
            db.global_news = [];
            this.saveLocalDB(db);
            localStorage.setItem('agrosmart_news_version', NEWS_VERSION);
        }

        this._autoCleanupGlobalNews();
        const dbInit = this.getLocalDB();
        if (!dbInit.global_news) dbInit.global_news = [];

        // 1. Asegurar SIEMPRE la noticia fundamental fijada con su fecha oficial real (OMM: 4 de julio de 2023)
        const pinnedTitle = "Alerta Global: El Super Niño acelera la crisis hídrica";
        const pinnedOfficialDate = "2023-07-04T12:00:00Z";
        const existingPinnedIdx = dbInit.global_news.findIndex(n => n.title === pinnedTitle);
        const pinnedEntry = {
            id: existingPinnedIdx >= 0 ? dbInit.global_news[existingPinnedIdx].id : 20230704,
            title: pinnedTitle,
            content: "Declaratoria oficial OMM/ONU (4 de julio de 2023 — intensificación Super Niño 2023-2024): el calentamiento anómalo del Pacífico tropical acelera sequías y estrés hídrico en América Latina, afectando rendimientos de café, maíz y frijol. Base fundamental de monitoreo preventivo en AgroSmart.",
            image_url: "https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcSm844GTzwU18BHM8MbdR6i5y7SSo-v2Q63AuKs3xKoMisYJrU4rOXTqSc&s=10",
            source: "OMM / WMO & ONU Clima (Declaratoria Oficial 2023)",
            source_url: "https://wmo.int/es",
            severity: "critical",
            is_pinned: true,
            created_at: pinnedOfficialDate
        };
        if (existingPinnedIdx === -1) dbInit.global_news.unshift(pinnedEntry);
        else dbInit.global_news[existingPinnedIdx] = { ...dbInit.global_news[existingPinnedIdx], ...pinnedEntry };
        this.saveLocalDB(dbInit);

        // 2. Sincronizar noticias reales más recientes cada 2 minutos (o cuando se fuerce actualización)
        const lastSyncTs = Number(localStorage.getItem('agrosmart_news_last_sync') || 0);
        const minsSinceSync = (Date.now() - lastSyncTs) / 60000;
        if (!forceRefresh && dbInit.global_news.length >= 8 && minsSinceSync < 2) {
            return;
        }

        const db = this.getLocalDB();
        const uniquePhotos = [
            "https://images.unsplash.com/photo-1500382017468-9049fed747ef?auto=format&fit=crop&w=800&q=80",
            "https://images.unsplash.com/photo-1472214103451-9374bd1c798e?auto=format&fit=crop&w=800&q=80",
            "https://images.unsplash.com/photo-1534088568595-a066f410bcda?auto=format&fit=crop&w=800&q=80",
            "https://images.unsplash.com/photo-1625246333195-78d9c38ad449?auto=format&fit=crop&w=800&q=80",
            "https://images.unsplash.com/photo-1586771107445-d3ca888129ff?auto=format&fit=crop&w=800&q=80",
            "https://images.unsplash.com/photo-1574943320219-553eb213f72d?auto=format&fit=crop&w=800&q=80",
            "https://images.unsplash.com/photo-1523348837708-15d4a09cfac2?auto=format&fit=crop&w=800&q=80",
            "https://images.unsplash.com/photo-1464226184884-fa280b87c399?auto=format&fit=crop&w=800&q=80",
            "https://images.unsplash.com/photo-1530836369250-ef72a3f5cda8?auto=format&fit=crop&w=800&q=80",
            "https://images.unsplash.com/photo-1560493676-04071c5f467b?auto=format&fit=crop&w=800&q=80",
            "https://images.unsplash.com/photo-1592982537447-7440770cbfc9?auto=format&fit=crop&w=800&q=80",
            "https://images.unsplash.com/photo-1504608524841-42fe6f032b4b?auto=format&fit=crop&w=800&q=80",
            "https://images.unsplash.com/photo-1501004318641-b39e6451bec6?auto=format&fit=crop&w=800&q=80"
        ];

        const usedImages = new Set(db.global_news.map(n => n.image_url).filter(Boolean));
        const existingTitles = new Set(db.global_news.map(n => (n.title || '').trim().toLowerCase()));

        const pickUniquePhoto = (preferredUrl, fallbackIdx) => {
            if (preferredUrl && preferredUrl.startsWith('http') && !usedImages.has(preferredUrl)) {
                usedImages.add(preferredUrl);
                return preferredUrl;
            }
            for (let i = 0; i < uniquePhotos.length; i++) {
                const candidate = uniquePhotos[(fallbackIdx + i) % uniquePhotos.length];
                if (!usedImages.has(candidate)) {
                    usedImages.add(candidate);
                    return candidate;
                }
            }
            return uniquePhotos[fallbackIdx % uniquePhotos.length];
        };

        const stripHtml = (s) => String(s || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
        const isAgroOrClimateRelevant = (title, desc) => {
            const txt = `${title} ${desc}`.toLowerCase();
            if (/religios|jueza|tribunal|elecciones|fútbol|farandula|espectáculo/i.test(txt)) return false;
            return /agric|agron|cultiv|cosech|campo|riego|sequ[ií]a|lluvia|clima|suelo|plaga|fertiliz|abono|ma[ií]z|caf[eé]|trigo|frijol|ca[ñn]a|fao|omm|el ni[ñn]o|h[ií]dric|ganader|hect[aá]rea/i.test(txt);
        };

        if (typeof navigator === 'undefined' || navigator.onLine) {
            const liveFeeds = [
                {
                    label: "Agro & Agronomía en Vivo",
                    portal: "https://www.fao.org/newsroom/es",
                    rss: "https://news.google.com/rss/search?q=(agricultura+OR+agronomia+OR+cultivos+OR+cosecha+OR+plagas)+when:2d&hl=es-419&gl=SV&ceid=SV:es-419",
                    severity: "normal"
                },
                {
                    label: "Clima Agrícola & Sequías Hoy",
                    portal: "https://wmo.int/es",
                    rss: "https://news.google.com/rss/search?q=(clima+agricola+OR+sequia+cultivos+OR+riego+OR+FAO+OR+IICA)+when:3d&hl=es-419&gl=US&ceid=US:es-419",
                    severity: "warning"
                },
                {
                    label: "ONU Clima",
                    portal: "https://news.un.org/es/news/topic/climate-change",
                    rss: "https://news.un.org/feed/subscribe/es/news/topic/climate-change/feed/rss.xml",
                    severity: "warning"
                }
            ];

            await Promise.all(liveFeeds.map(async (feed, feedIdx) => {
                try {
                    const res = await fetch(`https://api.rss2json.com/v1/api.json?rss_url=${encodeURIComponent(feed.rss)}`);
                    if (!res.ok) return;
                    const data = await res.json();
                    const items = Array.isArray(data?.items) ? data.items : [];
                    items.forEach((item, idx) => {
                        const cleanTitle = stripHtml(item.title);
                        const rawDesc = stripHtml(item.description || item.content);
                        const normTitle = cleanTitle.toLowerCase();
                        if (!cleanTitle || existingTitles.has(normTitle)) return;
                        if (!isAgroOrClimateRelevant(cleanTitle, rawDesc)) return;

                        const parsedDate = item.pubDate ? new Date(item.pubDate.replace(' ', 'T') + (item.pubDate.includes('Z') ? '' : 'Z')) : new Date();
                        const isoDate = Number.isNaN(parsedDate.getTime()) ? new Date().toISOString() : parsedDate.toISOString();
                        const summary = rawDesc.length > 260 ? rawDesc.slice(0, 257) + '...' : (rawDesc || `Noticia reciente sobre agricultura y clima (${feed.label}).`);
                        const thumb = (item.thumbnail && !item.thumbnail.includes('pixel')) ? item.thumbnail : (item.enclosure?.link || '');

                        existingTitles.add(normTitle);
                        db.global_news.push({
                            id: Date.now() + feedIdx * 100 + idx,
                            title: cleanTitle,
                            content: summary,
                            image_url: pickUniquePhoto(thumb, feedIdx * 5 + idx),
                            source: item.author ? `${feed.label} · ${stripHtml(item.author)}` : feed.label,
                            source_url: item.link || feed.portal,
                            severity: /sequ[ií]a|alerta|niño|extremo|hambre|crisis|plaga/i.test(cleanTitle) ? 'warning' : feed.severity,
                            is_pinned: false,
                            created_at: isoDate
                        });
                    });
                } catch (e) {}
            }));
        }

        // Respaldo mínimo si no hubo red o feeds devolvieron menos artículos
        if (db.global_news.length < 7) {
            const nowMs = Date.now();
            const fallbackAgroClimateNews = [
                {
                    title: "FAO: Sistemas de alerta temprana protegen cosechas de maíz y frijol ante sequías",
                    content: "La Organización de las Naciones Unidas para la Alimentación y la Agricultura destaca que combinar pronósticos agroclimáticos locales con siembras escalonadas reduce hasta en 40% las pérdidas en pequeños productores.",
                    image_url: uniquePhotos[0],
                    source: "FAO Sala de Prensa",
                    source_url: "https://www.fao.org/newsroom/es",
                    severity: "warning",
                    hoursAgo: 1
                },
                {
                    title: "NASA Earth Observatory: Monitoreo satelital NDVI detecta estrés hídrico temprano",
                    content: "Nuevos datos satelitales de vegetación y humedad superficial del suelo permiten anticipar déficits hídricos en zonas agrícolas hasta 3 semanas antes de que aparezcan daños visibles en el follaje.",
                    image_url: uniquePhotos[1],
                    source: "NASA Earth Observatory",
                    source_url: "https://earthobservatory.nasa.gov/topic/agriculture",
                    severity: "normal",
                    hoursAgo: 2
                },
                {
                    title: "OMM advierte temperaturas récord y lluvias irregulares para el próximo ciclo agrícola",
                    content: "La Organización Meteorológica Mundial recomienda a cooperativas y fincas ajustar calendarios de fertilización y priorizar variedades de ciclo corto ante la alta variabilidad térmica.",
                    image_url: uniquePhotos[2],
                    source: "OMM / WMO",
                    source_url: "https://wmo.int/es",
                    severity: "warning",
                    hoursAgo: 3
                },
                {
                    title: "IICA impulsa agricultura digital y bioinsumos para suelos degradados en las Américas",
                    content: "El Instituto Interamericano de Cooperación para la Agricultura promueve el uso de abonos orgánicos enriquecidos y agricultura de conservación para recuperar materia orgánica y retener humedad en el suelo.",
                    image_url: uniquePhotos[3],
                    source: "IICA Noticias",
                    source_url: "https://iica.int/es",
                    severity: "normal",
                    hoursAgo: 4
                },
                {
                    title: "CGIAR libera nuevas líneas de maíz y sorgo tolerantes al calor extremo",
                    content: "Investigaciones agrícolas internacionales confirman rendimientos estables bajo temperaturas superiores a 35°C gracias al mejoramiento genético participativo y manejo integrado de parcelas.",
                    image_url: uniquePhotos[4],
                    source: "CGIAR Agricultura & Clima",
                    source_url: "https://www.cgiar.org",
                    severity: "normal",
                    hoursAgo: 5
                },
                {
                    title: "ONU Clima: El 70% del agua dulce se destina al agro y urge tecnificar el riego",
                    content: "Naciones Unidas subraya que la transición hacia riego por goteo programado y sensores de humedad permite ahorrar hasta 45% de agua sin reducir la productividad de hortalizas y frutales.",
                    image_url: uniquePhotos[5],
                    source: "ONU Noticias (Clima)",
                    source_url: "https://news.un.org/es/news/topic/climate-change",
                    severity: "warning",
                    hoursAgo: 6
                }
            ];

            fallbackAgroClimateNews.forEach((item, idx) => {
                if (!existingTitles.has(item.title.toLowerCase())) {
                    existingTitles.add(item.title.toLowerCase());
                    db.global_news.push({
                        id: nowMs + idx + 1,
                        title: item.title,
                        content: item.content,
                        image_url: pickUniquePhoto(item.image_url, idx),
                        source: item.source,
                        source_url: item.source_url,
                        severity: item.severity,
                        is_pinned: false,
                        created_at: new Date(nowMs - item.hoursAgo * 3600000).toISOString()
                    });
                }
            });
        }

        // Conservar fijada + las 16 noticias más recientes
        const pinnedItems = db.global_news.filter(n => n.is_pinned || n.title === pinnedTitle);
        const recentItems = db.global_news
            .filter(n => !(n.is_pinned || n.title === pinnedTitle))
            .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
            .slice(0, 16);
        db.global_news = [...pinnedItems, ...recentItems];

        this.saveLocalDB(db);
        localStorage.setItem('agrosmart_news_last_sync', String(Date.now()));
    }

    // --- Post Comments ---
    async getPostComments(postId) {
        if (this.supabase && navigator.onLine) {
            try {
                const { data, error } = await this.supabase
                    .from('post_comments')
                    .select('*, users(full_name, email, avatar_url, role)')
                    .eq('post_id', postId)
                    .order('created_at', { ascending: true });
                if (!error) return data || [];
            } catch(e) {}
        }
        const db = this.getLocalDB();
        if (!db.post_comments) return [];
        return db.post_comments.filter(c => c.post_id === postId)
            .sort((a, b) => new Date(a.created_at) - new Date(b.created_at))
            .map(c => {
                const u = db.users.find(user => user.id === c.user_id) || {};
                return { ...c, users: { full_name: u.full_name, email: u.email, avatar_url: u.avatar_url, role: u.role }};
            });
    }

    async createPostComment(postId, userId, content) {
        const payload = {
            post_id: postId,
            user_id: userId,
            content: content,
            created_at: new Date().toISOString()
        };

        if (this.supabase && navigator.onLine) {
            try {
                const { data, error } = await this.supabase.from('post_comments').insert([payload]).select().single();
                if (error) throw new Error(error.message);
                return data;
            } catch(e) { console.warn(e); }
        }

        const db = this.getLocalDB();
        if (!db.post_comments) db.post_comments = [];
        const newComment = { id: Date.now(), ...payload };
        db.post_comments.push(newComment);
        this.saveLocalDB(db);
        return newComment;
    }

    // --- AgroRed: Friendships ---
    async sendFriendRequest(userId1, userId2) {
        if (userId1 === userId2) throw new Error("No puedes enviarte solicitud a ti mismo");
        if (this.supabase) {
            try {
                // Check if reverse exists
                const { data: existing } = await this.supabase.from('friendships')
                    .select('*')
                    .or(`and(user_id1.eq.${userId1},user_id2.eq.${userId2}),and(user_id1.eq.${userId2},user_id2.eq.${userId1})`)
                    .maybeSingle();
                if (existing) throw new Error("Ya existe una relación con este usuario");

                const { error } = await this.supabase.from('friendships').insert([{
                    user_id1: userId1, // Sender
                    user_id2: userId2, // Receiver
                    status: 'pending',
                    created_at: new Date().toISOString()
                }]);
                if (error) throw new Error(error.message);
                return;
            } catch(e) {
                if(e.message === "Ya existe una relación con este usuario") throw e;
                console.warn("Fallback friendship", e);
            }
        }
        const db = this.getLocalDB();
        if (!db.friendships) db.friendships = [];
        if (!db.friendships.find(f => (f.user_id1 === userId1 && f.user_id2 === userId2) || (f.user_id1 === userId2 && f.user_id2 === userId1))) {
            db.friendships.push({ id: Date.now(), user_id1: userId1, user_id2: userId2, status: 'pending', created_at: new Date().toISOString() });
            this.saveLocalDB(db);
        } else {
            throw new Error("Ya existe una relación con este usuario");
        }
    }

    async acceptFriendRequest(friendshipId) {
        if (this.supabase) {
            try {
                await this.supabase.from('friendships').update({ status: 'accepted' }).eq('id', friendshipId);
                return;
            } catch(e) {}
        }
        const db = this.getLocalDB();
        const f = db.friendships.find(f => f.id === friendshipId);
        if (f) f.status = 'accepted';
        this.saveLocalDB(db);
    }

    async getFriendships(userId) {
        if (this.supabase && navigator.onLine) {
            try {
                const { data, error } = await this.supabase.from('friendships')
                    .select('*')
                    .or(`user_id1.eq.${userId},user_id2.eq.${userId}`);
                if (!error) return data;
            } catch(e) {}
        }
        const db = this.getLocalDB();
        if (!db.friendships) return [];
        return db.friendships.filter(f => f.user_id1 === userId || f.user_id2 === userId);
    }

    async deleteFriendship(friendshipId) {
        // First get friendship to know who the users are to delete messages
        let u1 = null, u2 = null;

        if (this.supabase && navigator.onLine) {
            try {
                const { data } = await this.supabase.from('friendships').select('*').eq('id', friendshipId).single();
                if (data) {
                    u1 = data.user_id1;
                    u2 = data.user_id2;
                }
                await this.supabase.from('friendships').delete().eq('id', friendshipId);
                if (u1 && u2) {
                    // Delete chat history between them
                    await this.supabase.from('messages')
                        .delete()
                        .or(`and(sender_id.eq.${u1},receiver_id.eq.${u2}),and(sender_id.eq.${u2},receiver_id.eq.${u1})`);
                }
                return;
            } catch(e) { console.warn("Warning deleting friendship:", e); }
        }

        const db = this.getLocalDB();
        const f = db.friendships.find(fr => fr.id === friendshipId);
        if (f) {
            u1 = f.user_id1;
            u2 = f.user_id2;
            db.friendships = db.friendships.filter(fr => fr.id !== friendshipId);
            // Delete messages locally
            if (db.messages) {
                db.messages = db.messages.filter(m => !((m.sender_id === u1 && m.receiver_id === u2) || (m.sender_id === u2 && m.receiver_id === u1)));
            }
            this.saveLocalDB(db);
        }
    }

    // --- Encuestas Interactivas (Polls) ---
    async getPollVotes(postId) {
        if (this.supabase && navigator.onLine) {
            try {
                const { data, error } = await this.supabase
                    .from('post_poll_votes')
                    .select('*, users(full_name, avatar_url, email)')
                    .eq('post_id', postId);
                if (!error) return data || [];
            } catch(e) { console.warn("No poll table yet", e); }
        }
        const db = this.getLocalDB();
        if (!db.poll_votes) return [];
        return db.poll_votes.filter(v => v.post_id === postId);
    }

    async votePoll(postId, userId, optionIndex) {
        if (this.supabase && navigator.onLine) {
            try {
                const { error } = await this.supabase
                    .from('post_poll_votes')
                    .insert([{ post_id: postId, user_id: userId, option_index: optionIndex }]);
                if (error) throw new Error(error.message);
                return;
            } catch(e) { throw e; }
        }
        const db = this.getLocalDB();
        if (!db.poll_votes) db.poll_votes = [];
        if (db.poll_votes.find(v => v.post_id === postId && v.user_id === userId)) {
            throw new Error("Ya has votado en esta encuesta");
        }
        db.poll_votes.push({
            id: Date.now(),
            post_id: postId,
            user_id: userId,
            option_index: optionIndex,
            created_at: new Date().toISOString()
        });
        this.saveLocalDB(db);
    }

    // --- Soporte Prioritario y Videollamadas: Fichas de Reporte ---
    async notifyTicketEmail(report, type = 'new') {
        // Primary: Use NotificationService (n8n webhook)
        if (window.NotificationService) {
            try {
                if (type === 'call_alert') {
                    await window.NotificationService.sendVideocallAlert(report);
                } else {
                    await window.NotificationService.sendTicketNotification(report, type);
                }
                return; // Success via n8n, no need for EmailJS
            } catch(e) {
                console.warn('[DB] NotificationService failed, trying EmailJS fallback:', e.message);
            }
        }

        // Fallback: EmailJS (legacy)
        if (typeof emailjs === 'undefined' || typeof CONFIG === 'undefined') return;
        try {
            let toEmail = report.caller_email || 'soporte@agrosmart.global';
            let subject = '🚨 NUEVA FICHA DE SOPORTE - AGROSMART';
            let msg = `Se ha generado una nueva ficha de soporte técnica. Asunto: ${report.subject}. Descripción: ${report.description}. Solicitante: ${report.caller_name} (${report.caller_role}).`;

            if (type === 'call_alert') {
                toEmail = report.caller_email || 'usuario@gmail.com';
                subject = '🎥 ¡ADMINISTRADOR EN SALA DE VIDEOLLAMADA - AGROSMART!';
                msg = `Hola ${report.caller_name}, el administrador ha ingresado a la sala de videollamada para atender tu caso (${report.subject}).`;
            } else if (type === 'escalated' || report.target_role === 'global_owner') {
                toEmail = 'creadores.atlasdigital@agrosmart.global';
                subject = '🚨 [ESCALAMIENTO GLOBAL] FICHA DIRIGIDA A CREADORES AGROSMART';
                msg = `Un Administrador de Ministerio ha escalado una ficha. Asunto: ${report.subject}. Descripción: ${report.description}.`;
            } else if (report.target_role === 'ministry_admin') {
                toEmail = 'admin.ministerio@agrosmart.global';
                subject = '🚨 [ALERTA PAÍS] NUEVO REPORTE DE AGRICULTOR / COOPERATIVA';
                msg = `Se ha generado una ficha de reporte en su jurisdicción. Solicitante: ${report.caller_name}. Tiempo máximo de respuesta: 72 horas.`;
            }

            if (CONFIG.EMAILJS_SERVICE_ID && CONFIG.EMAILJS_TEMPLATE_ID && CONFIG.EMAILJS_PUBLIC_KEY) {
                emailjs.send(CONFIG.EMAILJS_SERVICE_ID, CONFIG.EMAILJS_TEMPLATE_ID, {
                    to_email: toEmail,
                    from_name: 'AgroSmart Soporte Satelital',
                    subject: subject,
                    message: msg
                }, CONFIG.EMAILJS_PUBLIC_KEY).catch(e => console.warn("EmailJS send error:", e));
            }
        } catch(e) { console.warn("Error en notificación EmailJS:", e); }
    }

    async createVideocallReport(reportObj) {
        // Regla estricta: Los creadores/dueños globales no pueden generar fichas
        if (reportObj.caller_role === 'global_owner') {
            throw new Error("Los Creadores Globales no tienen potestad de crear fichas, su rol es resolver incidencias escaladas.");
        }

        const currentUser = window.AuthObj ? await window.AuthObj.getCurrentUser() : null;
        let initialTarget = 'ministry_admin';
        
        if (currentUser) {
            if (currentUser.role === 'ministry_admin') {
                initialTarget = 'global_owner';
            } else if (currentUser.role === 'org_admin') {
                initialTarget = 'ministry_admin';
            } else {
                initialTarget = 'ministry_admin'; // farmer
            }
        }

        const payload = {
            caller_id: String(reportObj.caller_id || 'guest'),
            caller_name: reportObj.caller_name || 'Usuario',
            caller_role: reportObj.caller_role || 'farmer',
            target_role: initialTarget,
            country: reportObj.country || 'Global',
            org_id: currentUser ? currentUser.org_id : null,
            subject: reportObj.subject || 'Asistencia Técnica',
            description: reportObj.description || '',
            status: 'open',
            is_escalated: false,
            requires_video: reportObj.requires_video || false,
            room_name: reportObj.requires_video ? (reportObj.room_name || 'AgroSmart_Room_' + Date.now()) : null,
            assigned_to: null,
            assigned_at: null,
            history: [{ action: 'created', by: currentUser ? currentUser.id : 'guest', timestamp: new Date().toISOString() }],
            created_at: new Date().toISOString()
        };

        let created = null;
        if (this.supabase && navigator.onLine) {
            try {
                const { data, error } = await this.supabase
                    .from('videocall_reports')
                    .insert([payload])
                    .select()
                    .single();
                if (!error && data) created = data;
            } catch(e) {
                console.warn("[Offline/Supabase Error] Guardando ficha localmente", e);
                window.showErrorModal('Error Base de Datos', 'Fallo al subir a Supabase: ' + (e.message || JSON.stringify(e)));
            }
        }

        if (!created) {
            const db = this.getLocalDB();
            if (!db.videocall_reports) db.videocall_reports = [];
            const newReport = { id: 'local_' + Date.now() + '_' + Math.floor(Math.random()*1000), ...payload };
            db.videocall_reports.push(newReport);
            this.saveLocalDB(db);
            created = newReport;
        }

        // Notificar por EmailJS al destinario
        this.notifyTicketEmail(created, 'new');
        return created;
    }

    async getVideocallReports(currentUser = null) {
        let allReports = [];
        if (this.supabase && navigator.onLine) {
            try {
                const { data, error } = await this.supabase.from('videocall_reports').select('*').order('created_at', { ascending: false });
                if (!error && data) allReports = data;
            } catch(e) {
                console.warn("[Offline/Supabase Error] Leyendo fichas locales", e);
            }
        }

        const db = this.getLocalDB();
        if (db.videocall_reports && db.videocall_reports.length > 0) {
            // Unir fichas locales con las de Supabase evitando duplicados por ID
            const supabaseIds = new Set(allReports.map(r => String(r.id)));
            const localOnly = db.videocall_reports.filter(r => !supabaseIds.has(String(r.id)));
            allReports = [...allReports, ...localOnly].sort((a,b) => new Date(b.created_at) - new Date(a.created_at));
        }

        // Filter out resolved tickets older than 30 days
        const thirtyDaysAgo = new Date();
        thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
        allReports = allReports.filter(r => {
            if (r.status === 'resolved' || r.status === 'closed') {
                const createdAt = new Date(r.created_at);
                return createdAt >= thirtyDaysAgo;
            }
            return true;
        });

        // Calcular estado Crítico (72 horas sin resolver)
        const now = new Date();
        allReports = allReports.map(r => {
            const created = new Date(r.created_at);
            const hours = (now - created) / (1000 * 60 * 60);
            if (r.status !== 'resolved' && r.status !== 'closed' && hours >= 72) {
                r.is_critical = true;
                r.status = 'critical';
            }
            return r;
        });

        if (!currentUser) return allReports;

        // Lógica de filtrado según roles estrictos solicitada por el usuario:
        const role = currentUser.role || 'farmer';
        
        // Si el usuario quiere ver TODO el historial, podemos saltar el filtro de `assigned_to`
        // Por ahora mantenemos la lógica de que un caso asignado a alguien desaparece de los demás
        // Solo mostraremos si `assigned_to` es null, o si es igual a currentUser.id, O si currentUser fue el creador.
        
        const isAssignedToMeOrUnassigned = (r) => {
            return !r.assigned_to || String(r.assigned_to) === String(currentUser.id) || String(r.caller_id) === String(currentUser.id);
        };

        if (role === 'global_owner') {
            return allReports.filter(r => ((r.target_role === 'global_owner' || r.is_escalated === true) && isAssignedToMeOrUnassigned(r)) || String(r.caller_id) === String(currentUser.id));
        } else if (role === 'ministry_admin') {
            return allReports.filter(r => r.target_role === 'ministry_admin' && String(r.country) === String(currentUser.country_id || r.country) && isAssignedToMeOrUnassigned(r));
        } else if (role === 'org_admin') {
            return allReports.filter(r => r.target_role === 'org_admin' && String(r.org_id) === String(currentUser.org_id) && isAssignedToMeOrUnassigned(r));
        } else {
            // Agricultores o miembros de cooperativas solo ven sus propias fichas
            return allReports.filter(r => String(r.caller_id) === String(currentUser.id));
        }
    }

    async assignVideocallReport(reportId, adminUser) {
        return await this.updateVideocallReport(reportId, {
            assigned_to: adminUser.id,
            attended_by_name: adminUser.full_name || adminUser.email,
            assigned_at: new Date().toISOString(),
            status: 'assigned',
            _append_history: { action: 'assigned', by: adminUser.id, timestamp: new Date().toISOString() }
        });
    }

    async escalateVideocallReport(reportId, adminUser) {
        return await this.updateVideocallReport(reportId, {
            target_role: 'global_owner',
            assigned_to: null,
            assigned_at: null,
            is_escalated: true,
            status: 'referred',
            _append_history: { action: 'escalated', to: 'global_owner', by: adminUser.id, timestamp: new Date().toISOString() }
        });
    }

    async resolveVideocallReport(reportId, adminUser, resolutionNotes = '') {
        return await this.updateVideocallReport(reportId, {
            status: 'resolved',
            resolution_notes: resolutionNotes,
            _append_history: { action: 'resolved', by: adminUser.id, timestamp: new Date().toISOString() }
        });
    }

    async reopenVideocallReport(reportId, user) {
        return await this.updateVideocallReport(reportId, {
            status: 'open',
            resolution_notes: '',
            _append_history: { action: 'reopened', by: user.id, timestamp: new Date().toISOString() }
        });
    }

    async updateVideocallReport(reportId, updateData) {
        const historyAction = updateData._append_history;
        delete updateData._append_history;

        if (updateData.is_escalated === true && !updateData.target_role) {
            updateData.target_role = 'global_owner';
        }

        let updated = null;
        if (this.supabase && navigator.onLine && !String(reportId).startsWith('local_')) {
            try {
                // Fetch first to append history
                const { data: current } = await this.supabase.from('videocall_reports').select('history').eq('id', reportId).single();
                if (current && historyAction) {
                    updateData.history = [...(current.history || []), historyAction];
                }
                const { data, error } = await this.supabase
                    .from('videocall_reports')
                    .update(updateData)
                    .eq('id', reportId)
                    .select()
                    .single();
                if (!error && data) updated = data;
            } catch(e) {
                console.warn("[Offline/Supabase Error] Actualizando ficha localmente", e);
            }
        }

        if (!updated) {
            const db = this.getLocalDB();
            if (db.videocall_reports) {
                const index = db.videocall_reports.findIndex(r => String(r.id) === String(reportId));
                if (index !== -1) {
                    if (historyAction) {
                        updateData.history = [...(db.videocall_reports[index].history || []), historyAction];
                    }
                    db.videocall_reports[index] = { ...db.videocall_reports[index], ...updateData };
                    this.saveLocalDB(db);
                    updated = db.videocall_reports[index];
                }
            }
        }

        if (updated && (updateData.is_escalated || updateData.status === 'resolved')) {
            this.notifyTicketEmail(updated, updateData.is_escalated ? 'escalated' : 'resolved');
        }
        return updated;
    }

    // --- AGRORED FORUMS & COMMUNITIES ---

    async getCommunities() {
        if (this.supabase) {
            const { data, error } = await this.supabase.from('communities').select('*');
            if (error) console.warn("Supabase warning:", error);
            return data || [];
        }
        return [];
    }

    async getCommunityMembersCount(communityId) {
        if (this.supabase) {
            const { count, error } = await this.supabase
                .from('community_members')
                .select('*', { count: 'exact', head: true })
                .eq('community_id', communityId);
            if (error) console.warn("Supabase warning:", error);
            return count || 0;
        }
        return 0;
    }

    async joinCommunity(communityId, userId) {
        if (this.supabase) {
            const { error } = await this.supabase.from('community_members').insert({ community_id: communityId, user_id: userId });
            if (error && error.code !== '23505') throw error; // Ignore duplicate key
            return true;
        }
        return true;
    }

    async getForums() {
        if (this.supabase) {
            const { data, error } = await this.supabase.from('forums').select('*, users(*)').order('created_at', { ascending: false });
            if (error) console.warn("Supabase warning:", error);
            return data || [];
        }
        return [];
    }

    async createForum(name, description, createdBy) {
        if (this.supabase) {
            const { data, error } = await this.supabase.from('forums').insert({ name, description, created_by: createdBy }).select().single();
            if (error) throw error;
            return data;
        }
        throw new Error("Modo offline no soporta creación de foros aún.");
    }

    async getForumPostsCount(forumId) {
        // En el futuro los posts pueden estar vinculados al forum_id. 
        // Por ahora, simulamos un contador dinámico.
        return Math.floor(Math.random() * 50) + 1;
    }

    // --- Crop Activities (WhatsApp-Ready Unified Activity System) ---

    /**
     * Create a crop activity (abonado, fertilización, riego, poda, fumigación, cosecha)
     */
    async createCropActivity(activityObj) {
        const payload = {
            user_id: activityObj.user_id || null,
            crop_id: activityObj.crop_id,
            activity_type: activityObj.activity_type,
            crop_name: activityObj.crop_name || null,
            description: activityObj.description || null,
            scheduled_date: activityObj.scheduled_date,
            scheduled_time: activityObj.scheduled_time || null,
            status: 'pendiente',
            whatsapp_reminder_sent: false,
            created_at: new Date().toISOString()
        };

        if (this.supabase) {
            try {
                const { data, error } = await this.supabase
                    .from('crop_activities')
                    .insert([payload])
                    .select()
                    .single();
                if (error) throw new Error(error.message);
                return data;
            } catch(e) {
                if (!e.message?.includes('Failed to fetch')) throw e;
                console.warn('[Offline] Fallback to local DB for createCropActivity');
            }
        }

        const db = this.getLocalDB();
        if (!db.crop_activities) db.crop_activities = [];
        const newActivity = { id: Date.now(), ...payload };
        db.crop_activities.push(newActivity);
        this.saveLocalDB(db);
        return newActivity;
    }

    /**
     * Get all activities for a user (used by Dashboard Reminders section)
     */
    async getCropActivitiesByUser(userId) {
        if (!userId) return [];

        if (this.supabase && navigator.onLine) {
            try {
                const { data, error } = await this.supabase
                    .from('crop_activities')
                    .select('*, crops(name, sowing_date)')
                    .eq('user_id', userId)
                    .order('scheduled_date', { ascending: true });
                if (!error) return data || [];
            } catch(e) {
                console.warn('[DB] Error fetching user activities:', e);
            }
        }

        const db = this.getLocalDB();
        if (!db.crop_activities) return [];
        const userCrops = (db.crops || []).filter(c => String(c.user_id) === String(userId));
        const cropIds = userCrops.map(c => String(c.id));
        
        return db.crop_activities
            .filter(a => cropIds.includes(String(a.crop_id)) || String(a.user_id) === String(userId))
            .map(a => {
                const crop = userCrops.find(c => String(c.id) === String(a.crop_id));
                return {
                    ...a,
                    crops: crop ? { name: crop.name } : { name: 'Cultivo' }
                };
            })
            .sort((a, b) => new Date(a.scheduled_date) - new Date(b.scheduled_date));
    }

    /**
     * Bulk create crop activities (used when creating a crop)
     */
    async createCropActivitiesBulk(activities) {
        if (!activities || activities.length === 0) return [];

        const payloads = activities.map(a => ({
            crop_id: a.crop_id,
            activity_type: a.activity_type,
            description: a.description || null,
            scheduled_date: a.scheduled_date,
            status: 'pendiente',
            whatsapp_reminder_sent: false,
            created_at: new Date().toISOString()
        }));

        if (this.supabase) {
            try {
                const { data, error } = await this.supabase
                    .from('crop_activities')
                    .insert(payloads)
                    .select();
                if (error) {
                    console.warn('Warning creating crop activities:', error);
                    throw new Error(error.message);
                }
                return data || [];
            } catch(e) {
                if (!e.message?.includes('Failed to fetch')) throw e;
                console.warn('[Offline] Fallback to local DB for createCropActivitiesBulk');
            }
        }

        const db = this.getLocalDB();
        if (!db.crop_activities) db.crop_activities = [];
        const created = payloads.map(p => ({ id: Date.now() + Math.random(), ...p }));
        created.forEach(a => db.crop_activities.push(a));
        this.saveLocalDB(db);
        return created;
    }

    /**
     * Get all activities for a specific crop
     */
    async getCropActivitiesByCrop(cropId) {
        if (this.supabase && navigator.onLine) {
            try {
                const { data, error } = await this.supabase
                    .from('crop_activities')
                    .select('*')
                    .eq('crop_id', cropId)
                    .order('scheduled_date', { ascending: true });
                if (!error) return data || [];
            } catch(e) { /* Fallback */ }
        }

        const db = this.getLocalDB();
        if (!db.crop_activities) return [];
        return db.crop_activities
            .filter(a => String(a.crop_id) === String(cropId))
            .sort((a, b) => new Date(a.scheduled_date) - new Date(b.scheduled_date));
    }

    /**
     * Get activities scheduled for a specific date (used by n8n)
     */
    async getCropActivitiesByDate(date) {
        const dateStr = typeof date === 'string' ? date : date.toISOString().split('T')[0];

        if (this.supabase && navigator.onLine) {
            try {
                const { data, error } = await this.supabase
                    .from('crop_activities')
                    .select('*, crops(name, user_id)')
                    .eq('scheduled_date', dateStr)
                    .in('status', ['pendiente', 'reprogramado'])
                    .eq('whatsapp_reminder_sent', false);
                if (!error) return data || [];
            } catch(e) { /* Fallback */ }
        }

        const db = this.getLocalDB();
        if (!db.crop_activities) return [];
        return db.crop_activities.filter(a =>
            a.scheduled_date === dateStr &&
            ['pendiente', 'reprogramado'].includes(a.status) &&
            !a.whatsapp_reminder_sent
        );
    }

    /**
     * Update the status of a crop activity
     * @param {number} activityId
     * @param {string} status - 'pendiente', 'realizado', 'reprogramado', 'omitido'
     * @param {object} extraData - Optional: { completed_at, rescheduled_to, response_received }
     */
    async updateCropActivityStatus(activityId, status, extraData = {}) {
        const updatePayload = { status, ...extraData };

        if (status === 'realizado' && !updatePayload.completed_at) {
            updatePayload.completed_at = new Date().toISOString();
        }

        if (this.supabase) {
            try {
                const { data, error } = await this.supabase
                    .from('crop_activities')
                    .update(updatePayload)
                    .eq('id', activityId)
                    .select()
                    .single();
                if (error) throw new Error(error.message);
                return data;
            } catch(e) {
                if (!e.message?.includes('Failed to fetch')) throw e;
                console.warn('[Offline] Fallback to local DB for updateCropActivityStatus');
            }
        }

        const db = this.getLocalDB();
        if (!db.crop_activities) return null;
        const idx = db.crop_activities.findIndex(a => String(a.id) === String(activityId));
        if (idx !== -1) {
            db.crop_activities[idx] = { ...db.crop_activities[idx], ...updatePayload };
            this.saveLocalDB(db);
            return db.crop_activities[idx];
        }
        return null;
    }

    /** Reprogram an existing activity without creating a duplicate. */
    async rescheduleCropActivity(activityId, scheduledDate, scheduledTime) {
        const normalizedTime = String(scheduledTime || '').slice(0, 5);
        const target = new Date(`${scheduledDate}T${normalizedTime}:00`);
        if (!scheduledDate || !normalizedTime || Number.isNaN(target.getTime())) {
            throw new Error('Fecha u hora de reprogramación inválida.');
        }
        if (target <= new Date()) {
            throw new Error('La actividad solo puede reprogramarse para una fecha y hora futuras.');
        }
        return this.updateCropActivityStatus(activityId, 'reprogramado', {
            scheduled_date: scheduledDate,
            scheduled_time: normalizedTime,
            rescheduled_to: scheduledDate,
            response_received: 'reprogramado',
            whatsapp_reminder_sent: false,
            whatsapp_sent_at: null
        });
    }

    /**
     * Mark activity reminder as sent (used after WhatsApp message is dispatched)
     */
    async markActivityReminderSent(activityId) {
        return this.updateCropActivityStatus(activityId, 'pendiente', {
            whatsapp_reminder_sent: true,
            whatsapp_sent_at: new Date().toISOString()
        });
    }

    /**
     * Generate crop activities from the crop catalog fertilizer plan
     * Maps fertilizer_plan entries to crop_activities with type 'abonado'
     */
    async generateCropActivitiesFromCatalog(cropObj) {
        const catalog = window.CROP_CATALOG || {};
        const normalize = (s) => (s || '').toLowerCase()
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .trim();

        const normalizedName = normalize(cropObj.name);
        let catalogEntry = null;

        const catalogKeys = Object.keys(catalog);
        const matchKey = catalogKeys.find(k => normalize(k) === normalizedName) ||
                         catalogKeys.find(k => normalizedName.includes(normalize(k)) || normalize(k).includes(normalizedName));

        if (matchKey) catalogEntry = catalog[matchKey];

        if (catalogEntry && catalogEntry.fertilizer_plan) {
            const sowingDate = new Date(cropObj.sowing_date);
            const activities = catalogEntry.fertilizer_plan.map(plan => {
                const scheduledDate = new Date(sowingDate);
                scheduledDate.setDate(scheduledDate.getDate() + plan.day);

                return {
                    user_id: cropObj.user_id || null,
                    crop_id: cropObj.id,
                    activity_type: 'abonado',
                    description: `${plan.product} (${plan.dose})`,
                    scheduled_date: scheduledDate.toISOString().split('T')[0]
                };
            });

            try {
                await this.createCropActivitiesBulk(activities);
                return true;
            } catch(e) {
                console.warn('Error creating crop activities from catalog:', e);
            }
        }
        return false;
    }
}

// Instantiate global database
const windowDB = new Database();
window.DB = windowDB;

// Helper Auth Methods
window.AuthObj = {
    login: async function(email, password) {
        console.log("Intentando login para:", email);
        const user = await window.DB.getUserByEmail(email);
        if (user) {
            console.log("Usuario encontrado en DB. Verificando password...");
            const passwordMatches = await window.DB.verifyPassword(password, user.password);
            
            if (passwordMatches) {
                // Check if user is currently suspended
                if (user.suspension_end && new Date(user.suspension_end) > new Date()) {
                    const suspensionEnd = new Date(user.suspension_end);
                    const isPermanent = suspensionEnd.getFullYear() === 2100;
                    const blockText = isPermanent 
                        ? `<p class="mb-3 fw-bold text-danger fs-5">Tu cuenta ha sido bloqueada PERMANENTEMENTE.</p>`
                        : `<p class="mb-3 text-muted">Tu cuenta ha sido bloqueada hasta ${suspensionEnd.toLocaleDateString()}.</p>`;

                    const SwalConfig = {
                        icon: 'error',
                        title: 'Cuenta Suspendida', 
                        html: `
                            ${blockText}
                            <div class="p-3 bg-light rounded text-start mb-3 border">
                                <strong>Motivo:</strong><br>
                                ${user.suspension_reason || 'Infracción a las políticas'}
                            </div>
                            ${!isPermanent ? '<p class="small text-muted mb-0">¿Deseas enviar una carta de apelación al administrador?</p>' : ''}
                        `,
                        showCancelButton: true,
                        cancelButtonText: 'Cerrar',
                        confirmButtonColor: 'var(--primary-color)'
                    };

                    if (!isPermanent) {
                        SwalConfig.input = 'textarea';
                        SwalConfig.inputPlaceholder = 'Escribe aquí tu justificación o carta de perdón...';
                        SwalConfig.inputAttributes = { rows: 4 };
                        SwalConfig.confirmButtonText = 'Enviar Apelación';
                    } else {
                        SwalConfig.showConfirmButton = false;
                        SwalConfig.cancelButtonText = 'Aceptar y Salir';
                        SwalConfig.cancelButtonColor = '#dc3545';
                    }

                    const { isConfirmed, value } = await Swal.fire(SwalConfig);

                    if (!isPermanent && isConfirmed && value && user.suspended_by) {
                        try {
                            await window.DB.sendMessage({
                                sender_id: user.id,
                                receiver_id: user.suspended_by,
                                text: `[CARTA DE APELACIÓN]\n${value}`
                            });
                            window.showSuccessModal('Apelación Enviada', 'El administrador revisará tu caso pronto.');
                        } catch (err) {
                            window.showErrorModal('Error', 'No se pudo enviar la apelación: ' + err.message);
                        }
                    }

                    return false;
                }

                console.log("¡Login exitoso!");
                sessionStorage.setItem('current_user_id', user.id);
                try {
                    let cacheUser = { ...user };
                    if (cacheUser.avatar_url && cacheUser.avatar_url.length > 500) delete cacheUser.avatar_url;
                    localStorage.setItem('agrosmart_user_cache', JSON.stringify(cacheUser));
                } catch(err) {
                    // Silently ignore to avoid console errors
                }
                sessionStorage.setItem('show_welcome_modal', 'true');
                return true;
            } else {
                console.warn("Mismatch de contraseñas.");
            }
        } else {
            console.warn("Usuario no encontrado en la base de datos.");
        }
        return false;
    },
    logout: function() {
        sessionStorage.removeItem('current_user_id');
        localStorage.removeItem('agrosmart_user_cache');
        window.location.href = 'index.html';
    },
    getCurrentUser: async function(forceRefresh = false) {
        const id = sessionStorage.getItem('current_user_id');
        if (!id) {
            localStorage.removeItem('agrosmart_user_cache');
            return null;
        }

        // Try to get from persistent cache first for instant UI response
        if (!forceRefresh) {
            let cached = localStorage.getItem('agrosmart_user_cache');
            if (cached) {
                try {
                    const userObj = JSON.parse(cached);
                    if (String(userObj.id) === String(id)) {
                        let r = String(userObj.role || '').toLowerCase();
                        if (r === 'creator' || r === 'creador') userObj.role = 'global_owner';
                        
                        // Update in background but return cache immediately
                        this.refreshUserInBackground(id);
                        return userObj;
                    }
                } catch(e) { /* ignore parse error */ }
            }
        }

        return await this.refreshUser(id);
    },

    refreshUser: async function(id) {
        const getCachedUser = () => {
            try {
                const cached = localStorage.getItem('agrosmart_user_cache');
                if (cached) {
                    const parsed = JSON.parse(cached);
                    if (String(parsed.id) === String(id)) return parsed;
                }
            } catch(e) {}
            return { id: id, role: 'farmer', is_superuser: false, _isStub: true };
        };

        try {
            const user = await window.DB.getUserById(id);
            if (!user) {
                return getCachedUser();
            }
            try {
                let cacheUser = { ...user };
                if (cacheUser.avatar_url && cacheUser.avatar_url.length > 500) delete cacheUser.avatar_url;
                localStorage.setItem('agrosmart_user_cache', JSON.stringify(cacheUser));
            } catch(err) {
                // Silently ignore to avoid console errors
            }
            return user;
        } catch (e) {
            return getCachedUser();
        }
    },

    refreshUserInBackground: async function(id) {
        if (!navigator.onLine) return; // Prevent background network noise
        try {
            const user = await window.DB.getUserById(id);
            if (user) {
                // Validación de expiración de licencia
                if (user.plan && user.plan !== 'gratis' && user.plan !== 'none' && user.plan_end) {
                    const now = new Date();
                    const endDate = new Date(user.plan_end);
                    const daysLeft = (endDate - now) / (1000 * 60 * 60 * 24);

                    if (daysLeft < 0) {
                        // Plan expirado, degradar a gratis
                        console.warn("[Licencia] El plan ha expirado. Degradando cuenta.");
                        await window.DB.updateUserPlan(id, 'gratis');
                        user.plan = 'gratis';
                        user.plan_end = null;
                        
                        Swal.fire('Licencia Expirada', 'Tu plan de pago ha expirado. Tu cuenta ahora es gratis.', 'info');
                    } else if (daysLeft <= 7 && !sessionStorage.getItem('notified_expiration_' + id)) {
                        // Plan por vencer (advertencia)
                        console.warn("[Licencia] Plan próximo a vencer en", Math.ceil(daysLeft), "días.");
                        sessionStorage.setItem('notified_expiration_' + id, 'true');
                        
                        // Enviar correo de advertencia usando EmailJS (si está configurado)
                        const templateId = (window.CONFIG && window.CONFIG.EMAILJS_NOTIFICATION_TEMPLATE_ID) 
                                           ? window.CONFIG.EMAILJS_NOTIFICATION_TEMPLATE_ID 
                                           : (window.CONFIG ? window.CONFIG.EMAILJS_TEMPLATE_ID : null);
                        
                        if (window.CONFIG && templateId && typeof emailjs !== 'undefined') {
                            emailjs.send(window.CONFIG.EMAILJS_SERVICE_ID, templateId, {
                                email: user.email,
                                to_email: user.email,
                                from_name: "AgroSmart System",
                                subject: "¡Atención! Tu licencia de AgroSmart está a punto de vencer",
                                time: new Date().toLocaleTimeString(),
                                passcode: "RENOVACIÓN", 
                                message: `Tu plan ${user.plan.toUpperCase()} expira en ${Math.ceil(daysLeft)} días.`,
                                html_message: `
                                <div style="font-family: system-ui, sans-serif; padding: 20px; text-align: center;">
                                    <h2>¡Tu licencia está por vencer!</h2>
                                    <p>Tu plan actual (<strong>${user.plan.toUpperCase()}</strong>) expirará en <strong>${Math.ceil(daysLeft)} días</strong>.</p>
                                    <p>Para seguir disfrutando de todas las herramientas avanzadas, por favor contacta a soporte o al administrador de tu cooperativa/región para gestionar tu renovación.</p>
                                </div>`
                            }).catch(e => console.warn("Email de expiración falló:", e));
                        }

                        // Alerta visual
                        setTimeout(() => {
                            Swal.fire({
                                title: 'Licencia por Vencer',
                                text: `Tu plan ${user.plan.toUpperCase()} expira en ${Math.ceil(daysLeft)} días. Contacta a tu administrador para renovar.`,
                                icon: 'warning',
                                confirmButtonText: 'Entendido'
                            });
                        }, 2000);
                    }
                }

                try {
                    let cacheUser = { ...user };
                    if (cacheUser.avatar_url && cacheUser.avatar_url.length > 500) delete cacheUser.avatar_url;
                    localStorage.setItem('agrosmart_user_cache', JSON.stringify(cacheUser));
                } catch(err) {
                    // Silently ignore
                }
            }
        } catch(e) {
            console.error("[Licencia] Error verificando expiración:", e);
        }
    },
    requireAuth: async function() {
        const user = await this.getCurrentUser();
        if (!user) {
            window.location.href = 'index.html';
            throw new Error("Auth required");
        }
        return user;
    },
    requireAdmin: async function() {
        const user = await this.getCurrentUser();
        let r = user && user.role ? String(user.role).toLowerCase() : null;
        if (r === 'creator' || r === 'creador') r = 'global_owner';
        const isAdminRole = ['global_owner', 'ministry_admin', 'org_admin'].includes(r);
        if (!user || (!user.is_superuser && !isAdminRole)) {
            window.location.href = 'dashboard.html';
            throw new Error("Admin required");
        }
        return user;
    }
};
