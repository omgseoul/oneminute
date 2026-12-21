(function () {
  const config = window.OMG_SUPABASE;

  if (!config || !window.supabase) {
    throw new Error("Supabase client configuration is missing.");
  }

  window.omgSupabase = window.supabase.createClient(
    config.url,
    config.publishableKey,
    {
      ...(window.OMSRpcFetch ? {global:{fetch:window.OMSRpcFetch}} : {}),
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true
      }
    }
  );

  window.omgAccount = {
    async get() {
      const { data } = await window.omgSupabase.auth.getSession();
      return data?.session || null;
    },
    async require() {
      const session = await this.get();
      if (!session) {
        location.replace("account.html");
        return null;
      }
      return session;
    },
    async logout() {
      await window.omgSession?.logout();
      await window.omgSupabase.auth.signOut();
      location.replace("account.html");
    }
  };

  window.omgSession = {
    key: "omg_work_session",
    get() {
      try {
        return JSON.parse(localStorage.getItem(this.key) || "null");
      } catch (_) {
        return null;
      }
    },
    set(session) {
      localStorage.setItem(this.key, JSON.stringify(session));
      window.OMGNative?.bindAppSession?.(session.accessToken, session.expiresAt || "");
      window.dispatchEvent(new Event("omg:session-changed"));
    },
    clear() {
      localStorage.removeItem(this.key);
      window.OMSPageState?.clear();
      window.OMSCalendarAndroid?.clearSession?.();
      window.dispatchEvent(new Event("omg:session-changed"));
      window.OMGNative?.clearPushSession?.();
    },
    fromResponse(data, token) {
      return {
        accessToken: token,
        sessionId: data.session_id,
        employeeId: data.employee_id,
        ownerId: data.owner_id,
        employeeName: data.employee_name,
        role: data.role,
        sessionKind: data.session_kind || "staff",
        shift: data.shift,
        propertyId: data.property_id,
        propertyName: data.property_name || "One Minute",
        reportConfig: data.report_config || null,
        clockInAt: data.clock_in_at,
        clockOutAt: data.clock_out_at,
        workDate: data.work_date,
        expiresAt: data.expires_at,
        timezone: data.timezone || "Asia/Seoul",
        status: data.status,
        checkinReportAt: data.checkin_report_at,
        checkoutReportAt: data.checkout_report_at,
        unconfirmedEndedAt: data.unconfirmed_ended_at,
        nextConfirmationAt: data.next_confirmation_at
      };
    },
    async require({ allowCompleted = false } = {}) {
      const session = this.get();
      const loginPage = "login.html";
      const tokenPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
      if (!session || !tokenPattern.test(session.accessToken || "")) {
        this.clear();
        location.replace(loginPage);
        return null;
      }
      const { data, error } = await (window.OMSReads?.rpc||window.omgSupabase.rpc.bind(window.omgSupabase))("get_app_session", {
        p_access_token: session.accessToken
      });
      // A request from a previous page/account must not erase or restore a session.
      if (this.get()?.accessToken !== session.accessToken) return null;
      if (error) throw Object.assign(new Error(error.status===402||/exceed_.*quota|service.*restrict/i.test(error.message||"")?"서버 이용 한도 제한으로 로그인 상태를 확인할 수 없습니다.":"로그인 상태를 확인하지 못했습니다. 잠시 후 다시 시도해주세요."),{status:error.status||(/exceed_.*quota|service.*restrict/i.test(error.message||"")?402:0)});
      if (data?.ok === false && data.code === "invalid_session") {
        this.clear();
        location.replace(loginPage);
        return null;
      }
      // An empty/incomplete server response is not proof that the user signed out.
      if (data?.ok !== true || !["owner", "staff"].includes(data.session_kind)) {
        throw new Error("로그인 상태를 확인하지 못했습니다. 연결을 확인하고 새로고침해주세요.");
      }
      if (data.session_kind !== "owner" && !allowCompleted && data.status !== "working" && !data.unconfirmed_ended_at) {
        this.clear();
        location.replace(loginPage);
        return null;
      }
      const verified = this.fromResponse(data, session.accessToken);
      this.set(verified);
      return verified;
    },
    async logout() {
      const session = this.get();
      // Clear synchronously so an in-flight require() cannot log us back in.
      this.clear();
      try {
        if (!session?.accessToken) return true;
        const { data, error } = await window.omgSupabase.rpc("end_app_session", {
          p_access_token: session.accessToken
        });
        return !error && data?.ok === true;
      } catch (_) {
        return false;
      }
    }
  };
  const continuationScript=document.createElement("script");
  continuationScript.src="work-shift-confirmation.js?v=20261107";document.head.append(continuationScript);
})();

