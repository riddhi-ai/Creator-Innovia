(() => {
  const API_URL = ""; // Same-origin API for local development and HTTPS deployment.


  async function api(path, method = "GET", body) {
    if (location.protocol !== "https:" && !(location.protocol === "http:" && ["127.0.0.1","localhost"].includes(location.hostname) && location.port === "8000")) {
      throw new Error("Open the hosted HTTPS workspace, or use the local project launcher on port 8000.");
    }
    let response;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 40000);
    try {
      response = await fetch(API_URL + path, {
        method, signal:controller.signal, cache:"no-store",
        credentials: "same-origin",
        headers: {
          ...(state.session && !["/auth/login","/auth/register"].includes(path) ? {"X-Workspace-Account":state.session.id} : {}),
          ...(body === undefined ? {} : {"Content-Type":"application/json"})
        },
        ...(body === undefined ? {} : {body: JSON.stringify(body)})
      });
    } catch (error) {
  if (error.name === "AbortError") {
    throw new Error("Request timed out. Please try again.");
  }

  if (!navigator.onLine) {
    throw new Error("You are offline. Check your connection.");
  }

  throw new Error("Unable to connect. Please try again shortly.");
} finally {
  clearTimeout(timeout);
}
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const message = Array.isArray(data.detail)
        ? data.detail.map(e => (e.loc || []).slice(1).join(".") + ": " + e.msg).join("; ")
        : data.detail;
      const error = new Error(message || "Request failed (" + response.status + ").");
      error.status = response.status;
      throw error;
    }
    return data;
  }

  function authError(message = "") {
    document.getElementById("auth-api-error").textContent = message;
  }

  function escapeHTML(value) {
    return String(value ?? "").replace(/[&<>"']/g, char => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    })[char]);
  }

  const NICHE_LABELS = {
    lifestyle: "Lifestyle & Aesthetic",
    tech: "Tech & AI",
    editorial: "Wellness & Cozy",
    cafe: "Food & Coffee"
  };

  const NICHE_QUOTES = {
    lifestyle: "“Make things that feel like you. The numbers will tell the rest of the story.”",
    tech: "“Build calm tools with sharp craft. Clarity always outlasts hype.”",
    editorial: "“Slow down the frame, soften the light, and let the story breathe.”",
    cafe: "“Good mornings start with warm light, honest notes, and steady focus.”"
  };

  const ROLE_LABELS = {
    creator: "Content Creator",
    member: "Team Member",
    collaborator: "Collaborator"
  };

  const ROLE_SCOPES = {
    creator: [
      "Money & Profit Diary",
      "Brand Collaborations",
      "Team & Content Studio"
    ],
    member: [
      "Content Studio & Cuts",
      "25:00 Focus Timer & Tasks",
      "Financial Ledger Hidden"
    ],
    collaborator: [
      "Shared Campaign Desk",
      "Brief Updates",
      "Assigned Campaigns Only"
    ]
  };

  const FREE_DOMAINS = [
    "gmail.com", "yahoo.com", "hotmail.com", "outlook.com",
    "icloud.com", "proton.me", "protonmail.com", "rediffmail.com", "aol.com"
  ];

  const COMMON_PASSWORDS = [
    "password", "password123", "12345678", "qwerty123", "admin123",
    "letmein123", "creator123", "welcome123"
  ];

  const DEFAULT_STATE = {
    session: null, stickyNote: "", cameraView: "overview",
    collaborations: [], expenses: [], tasks: [], timeLogs: [], members: [],
    calendar: [], showcase:null, brandMatches: [], briefLogs: [], discovery:{visible:false,matches:[],requests:[]}
  };
  let selectedCampaign = "", focusCampaign = "", busy = false;
  let refreshVersion = 0, lastSnapshot = "", dirtyInline = false, refreshing = false;
  let calendarMonth = new Date(), calendarDay = "", stickyDraft = null;
  let editExpense = null, editTask = null, editCampaign = null;

  let state = cloneDefault();
  let authMode = "signin";
  const emailCooldowns=new Map();
  let sendingSignupCode=false;
  let timerInterval = null;
  let timerSeconds = 25 * 60;
  let timerRunning = false;

  function cloneDefault() {
    return JSON.parse(JSON.stringify(DEFAULT_STATE));
  }

  const el = id => document.getElementById(id);
  const val = id => el(id).value.trim();
  const today = () => {
    const now = new Date();
    return [now.getFullYear(), String(now.getMonth()+1).padStart(2,"0"), String(now.getDate()).padStart(2,"0")].join("-");
  };
  const routes = {
    collaborations: "/auth/collaborations", expenses: "/auth/expenses",
    tasks: "/auth/tasks", timeLogs: "/auth/team/time-logs", members: "/auth/team/members", calendar: "/auth/calendar"
  };
  const endpoint = (type, id = "") => routes[type] + (id ? "/" + encodeURIComponent(id) : "");
  async function refreshWorkspace(quiet = false) {
    const account=state.session;
    if(!account || (quiet && refreshing)) return false;
    const version=++refreshVersion;
    refreshing=true;
    try {
      const keys=account.role==="creator"?Object.keys(routes):
        account.role==="member"?["collaborations","tasks","timeLogs","members","calendar"]:["collaborations","calendar"];
      const eligibleDiscovery=account.role!=="member";
      const [profile, ...results]=await Promise.all([api("/auth/me"),...keys.map(k=>api(routes[k])),...(eligibleDiscovery?[api("/auth/matches"),api("/auth/showcase/me")]:[])]);
      if(state.session!==account || version!==refreshVersion) return false;
      if(profile.user.id!==account.id){leaveWorkspace();authError("Account changed. Sign in again.");return false;}
      keys.forEach((key,i)=>{if(!Array.isArray(results[i]))throw new Error("Unexpected "+key+" response.");});
      const snapshot=JSON.stringify([profile.user,...results]);
      if(quiet && snapshot===lastSnapshot) {if(el("data-sync-status"))el("data-sync-status").textContent="Synced just now";return true;}
      Object.assign(account,profile.user);
      state.stickyNote=account.sticky_note||"";
      state.cameraView=account.camera_view||"overview";
      keys.forEach((key,i)=>{state[key]=results[i];});
      if(eligibleDiscovery){state.discovery=results[keys.length];state.showcase=results[keys.length+1];}
      state.tasks=state.tasks.map(t=>({...t,dueLabel:t.due_date}));
      state.collaborations=state.collaborations.map((c,i)=>({...c,bg:["#F6E6E8","#E8F0E6","#EFEAF7","#E7EEF7"][i%4]}));
      if(!state.collaborations.some(c=>c.id===selectedCampaign))selectedCampaign=state.collaborations[0]?.id||"";
      if(!state.collaborations.some(c=>c.id===focusCampaign)){
        clearInterval(timerInterval);timerRunning=false;timerSeconds=1500;
        focusCampaign=state.collaborations[0]?.id||"";
      }
      lastSnapshot=snapshot;
      updateProfileChrome(account);
      renderWorkspace();
      return true;
    } catch(error) {
      if(state.session!==account||version!==refreshVersion)return false;
      if(error.status===401){leaveWorkspace();authError("Session expired or changed. Sign in again.");}
      else if(quiet){if(el("data-sync-status"))el("data-sync-status").textContent="Sync paused — refresh to retry";}
      else{
        el("workspace-main").innerHTML='<section class="section-block"><h2>Could not load workspace</h2><p id="workspace-error"></p><button type="button" id="retry-workspace" class="primary-btn">Retry</button></section>';
        el("workspace-error").textContent=error.message;
        el("retry-workspace").onclick=()=>refreshWorkspace();
        lastSnapshot="";
      }
      return false;
    } finally {if(version===refreshVersion)refreshing=false;}
  }

  function leaveWorkspace() {
    clearInterval(timerInterval); timerRunning = false; timerSeconds = 1500;
    state = cloneDefault(); ++refreshVersion; refreshing=false; lastSnapshot=""; dirtyInline=false; stickyDraft=null;
    selectedCampaign = ""; focusCampaign = "";
    el("workspace-main").replaceChildren();
    for(const id of ["profile-dialog","event-dialog","showcase-dialog","peer-dialog"])if(el(id).open)el(id).close();
    ["expense-modal","collab-modal","task-modal"].forEach(id => el(id).style.display = "none");
    el("app-shell").style.display = "none";
    el("auth-screen").style.display = "flex";
    authMode = "signin"; syncAuthTabs();
  }

  async function mutate(path, method, body, button, after) {
    if (!state.session) return false;
    if (busy) { showToast("Another change is being saved. Please retry."); return false; }
    const account = state.session;
    busy = true;
    if (button) button.disabled = true;
    try {
      const result = await api(path, method, body);
      if (state.session !== account) return false;
      if (after) after();
      dirtyInline=false;
      const refreshed = await refreshWorkspace();
      if (refreshed) showToast(result.message || "Saved successfully.");
      else if (state.session === account) showToast("Saved on server; reload workspace to see changes.");
      return true;
    } catch (error) {
      if (state.session === account) {
        if (error.status === 401) { leaveWorkspace(); authError("Session expired. Sign in again."); }
        else {
          showToast(error.message);
          if(el("profile-dialog").open)el("profile-dialog-status").textContent=error.message;
          if(el("event-dialog").open)el("event-dialog-status").textContent=error.message;
          if(el("showcase-dialog").open)el("showcase-dialog-status").textContent=error.message;
          if(el("peer-dialog").open)el("peer-dialog-status").textContent=error.message;
        }
      }
      return false;
    } finally {
      busy = false;
      if (button) button.disabled = false;
    }
  }

  function campaignBody(c, patch = {}) {
    return {brand:c.brand,tagline:c.tagline,platform:c.platform,status:c.status,
      dueDate:c.dueDate,fee:c.fee,received:c.received,briefNotes:c.briefNotes || "",
      collaborator_email:c.collaborator_email || null,...patch};
  }

  function campaignOptions(selected, useLabels = false) {
    return state.collaborations.map(c => {
      const value = useLabels ? c.brand : c.id;
      return '<option value="' + escapeHTML(value) + '"' + (selected === value ? ' selected' : '') + '>' +
        escapeHTML(c.brand) + (useLabels ? "" : " · " + escapeHTML(c.tagline)) + '</option>';
    }).join("");
  }

  function formatINR(num) {
    const val = Math.round(Number(num) || 0);
    return "₹" + val.toLocaleString("en-IN");
  }

  function showToast(message) {
    const el = document.getElementById("toast");
    if (!el) return;
    el.textContent = message;
    el.classList.add("show");
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => el.classList.remove("show"), 2800);
  }

  function spawnSoftPetals(count = 12) {
    const layer = document.getElementById("petal-layer");
    if (!layer) return;
    const palette = ["#F4C7D0", "#D9EAD3", "#DFD4F2", "#F7E5B7"];
    for (let i = 0; i < count; i++) {
      const petal = document.createElement("span");
      petal.className = "petal";
      petal.style.left = Math.random() * 100 + "vw";
      petal.style.backgroundColor = palette[i % palette.length];
      petal.style.setProperty("--drift-x", (Math.random() * 80 - 40).toFixed(0) + "px");
      petal.style.setProperty("--fall-duration", (1400 + Math.random() * 900).toFixed(0) + "ms");
      layer.appendChild(petal);
      setTimeout(() => petal.remove(), 2500);
    }
  }

  function applyNicheTheme(nicheKey) {
    const valid = Object.keys(NICHE_LABELS).includes(nicheKey) ? nicheKey : "lifestyle";
    document.body.className = "niche-" + valid;
    const hiddenNiche = document.getElementById("auth-niche");
    if (hiddenNiche) hiddenNiche.value = valid;

    document.querySelectorAll(".niche-pill").forEach((pill) => {
      const isSelected = pill.dataset.niche === valid;
      pill.classList.toggle("active", isSelected);
      pill.setAttribute("aria-pressed", String(isSelected));
    });

    const stickyNiche = document.getElementById("sticky-niche-name");
    if (stickyNiche) stickyNiche.textContent = NICHE_LABELS[valid];
    const stickyQuote = document.getElementById("sticky-quote-text");
    if (stickyQuote) stickyQuote.textContent = NICHE_QUOTES[valid];
    const footerLabel = document.getElementById("footer-niche-label");
    if (footerLabel) footerLabel.textContent = "Theme: " + NICHE_LABELS[valid];
  }

  function evaluatePasswordStrength(pw, email = "") {
    if (!pw) return { score: 0, text: "Enter password", color: "#D4CFC4" };
    const localPart = (email.split("@")[0] || "").toLowerCase();
    const lower = pw.toLowerCase();

    if (COMMON_PASSWORDS.includes(lower)) {
      return { score: 15, text: "Too common", color: "#B83B4A" };
    }
    if (localPart.length >= 3 && lower.includes(localPart)) {
      return { score: 25, text: "Avoid email name", color: "#B83B4A" };
    }

    let score = 0;
    if (pw.length >= 15) score += 45;
    if (pw.length >= 20) score += 15;
    if (/[A-Z]/.test(pw) && /[a-z]/.test(pw)) score += 20;
    if (/\d/.test(pw)) score += 20;
    if (/[^A-Za-z0-9]/.test(pw)) score += 15;

    if (score < 50) return { score, text: "Weak", color: "#C45B45" };
    if (score < 80) return { score, text: "Fair", color: "#C89B2B" };
    return { score: 100, text: "Strong", color: "#4E8A5E" };
  }

  function setFieldError(inputId, errorId, message) {
    const input = document.getElementById(inputId);
    const err = document.getElementById(errorId);
    if (err) err.textContent = message || "";
    if (input) {
      input.setAttribute("aria-invalid",String(Boolean(message)));
      if (message) input.classList.add("invalid");
      else input.classList.remove("invalid");
    }
    return !message;
  }

  function selectRole(role) {
    const validRole = ROLE_LABELS[role] ? role : "creator";
    const oldRole = el("auth-role").value;
    el("auth-role").value = validRole;
    if (oldRole !== validRole) {
      el("auth-role-proof").value = "";
      resetSignupCode();
      authError();
    }

    document.querySelectorAll(".role-select-card").forEach((card) => {
      const active = card.dataset.role === validRole;
      card.classList.toggle("active", active);
      card.setAttribute("aria-pressed", String(active));
    });

    const proofLabel = document.getElementById("dynamic-role-label");
    const proofInput = document.getElementById("auth-role-proof");
    const emailLabel = document.getElementById("email-field-label");
    const emailMeta = document.getElementById("email-field-meta");
    const emailInput = document.getElementById("auth-email");

    proofInput.type = validRole === "member" ? "password" : "text";
    el("signup-invite-help").style.display = authMode === "signup" && validRole === "member" ? "" : "none";
    if (validRole === "creator") {
      proofLabel.textContent = "Primary Creator Handle / Channel *";
      proofInput.placeholder = "@riddhi.journal";
      emailLabel.textContent = "Creator Email Address *";
      emailMeta.textContent = "Personal or studio email";
      emailInput.placeholder = "riddhi@creativestudio.in";
    } else if (validRole === "member") {
      proofLabel.textContent = "Private team enrollment code *";
      proofInput.placeholder = "Single-use code from administrator";
      emailLabel.textContent = "Team Member Email *";
      emailMeta.textContent = "Workspace squad email";
      emailInput.placeholder = "palak@creativestudio.in";
    } else {
      proofLabel.textContent = "Brand Website URL *";
      proofInput.placeholder = "https://glossier.com";
      emailLabel.textContent = "Collaborator Email *";
      emailMeta.textContent = "Personal or business email";
      emailInput.placeholder = "partners@glossier.com/name@gmail.com";
    }

    document.getElementById("scope-role-name").textContent = ROLE_LABELS[validRole];
    const badgesRow = document.getElementById("scope-badges-row");
    badgesRow.innerHTML = (ROLE_SCOPES[validRole] || [])
      .map((item) => `<span class="scope-pill">${item}</span>`)
      .join("");

    setFieldError("auth-role-proof", "err-role-proof", "");
    setFieldError("auth-email", "err-email", "");
  }

  function signupEmailKey(){
    return el("auth-role").value+":"+val("auth-email").toLowerCase();
  }
  function refreshEmailButton(){
    const seconds=Math.max(0,Math.ceil(((emailCooldowns.get(signupEmailKey())||0)-Date.now())/1000));
    el("send-email-code").disabled=sendingSignupCode||seconds>0;
    el("send-email-code").textContent=sendingSignupCode?"Sending…":seconds>0?"Resend in "+seconds+"s":"Send code";
  }
  function resetSignupCode(){
    el("auth-email-code").value="";
    el("email-code-status").textContent="Send a code to your email. It expires in 10 minutes.";
    setFieldError("auth-email-code","err-email-code","");
    refreshEmailButton();
  }

  function validateAuthForm() {
    const role = document.getElementById("auth-role").value;
    const nameVal = document.getElementById("auth-name").value.trim();
    const proofVal = document.getElementById("auth-role-proof").value.trim();
    const emailVal = document.getElementById("auth-email").value.trim();
    const pwVal = document.getElementById("auth-password").value;
    const confirmVal = document.getElementById("auth-password-confirm").value;

    let valid = true;

    if (authMode === "signup" && (nameVal.length < 2 || nameVal.length > 100)) {
      valid = setFieldError("auth-name", "err-name", "Enter your name or brand name (2–100 chars).") && valid;
    } else {
      setFieldError("auth-name", "err-name", "");
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
    if (!emailRegex.test(emailVal)) {
      valid = setFieldError("auth-email", "err-email", "Enter a valid email address (e.g., name@domain.com).") && valid;
    } else {
      const domain = emailVal.split("@")[1].toLowerCase();
      if (authMode === "signup" && role === "collaborator" && FREE_DOMAINS.includes(domain)) {
        valid = setFieldError(
          "auth-email",
          "err-email",
          "Brand Collaborators must use an official company email, not @" + domain + "."
        ) && valid;
      } else {
        setFieldError("auth-email", "err-email", "");
      }
    }

    if (authMode === "signup" && role === "creator") {
      const handleOk = /^@[A-Za-z0-9._]{3,30}$/.test(proofVal);
      let urlOk = false;
      try {
        const u = new URL(proofVal);
        urlOk = u.protocol === "https:" || u.protocol === "http:";
      } catch (e) {
        urlOk = false;
      }
      if (!handleOk && !urlOk) {
        valid = setFieldError(
          "auth-role-proof",
          "err-role-proof",
          "Enter a @handle (e.g., @riddhi.journal) or https:// URL."
        ) && valid;
      } else {
        setFieldError("auth-role-proof", "err-role-proof", "");
      }
    } else if (authMode === "signup" && role === "member") {
      const codeOk = proofVal.length >= 20 && proofVal.length <= 100;
      if (!codeOk) {
        valid = setFieldError(
          "auth-role-proof",
          "err-role-proof",
          "Enter the invite code supplied by your administrator."
        ) && valid;
      } else {
        setFieldError("auth-role-proof", "err-role-proof", "");
      }
    } else if (authMode === "signup" && role === "collaborator") {
      let siteOk = false;
      let parsedHost = "";
      try {
        const u = new URL(proofVal);
        siteOk = (u.protocol === "https:" || u.protocol === "http:") && u.hostname.includes(".");
        parsedHost = u.hostname.replace(/^www\./, "").toLowerCase();
      } catch (e) {
        siteOk = false;
      }
      const emailDomain = (emailVal.split("@")[1] || "").toLowerCase();
      if (!siteOk) {
        valid = setFieldError(
          "auth-role-proof",
          "err-role-proof",
          "Enter a brand website URL starting with https:// (e.g., https://glossier.com)."
        ) && valid;
      } else if (emailDomain && parsedHost && emailDomain !== parsedHost) {
        valid = setFieldError(
          "auth-role-proof",
          "err-role-proof",
          "Website (" + parsedHost + ") must match work email (" + emailDomain + ")."
        ) && valid;
      } else {
        setFieldError("auth-role-proof", "err-role-proof", "");
      }
    }

    if (!pwVal || pwVal.length > 128) {
      valid = setFieldError("auth-password", "err-password", "Enter a password of up to 128 characters.") && valid;
    } else if (authMode === "signup" && pwVal.length < 15) {
      valid = setFieldError("auth-password", "err-password", "Choose a password with at least 15 characters.") && valid;
    } else if (authMode === "signup" && (COMMON_PASSWORDS.includes(pwVal.toLowerCase()) ||
        (emailVal.split("@")[0].length >= 3 && pwVal.toLowerCase().includes(emailVal.split("@")[0].toLowerCase())))) {
      valid = setFieldError("auth-password", "err-password", "Choose a less predictable password.") && valid;
    } else {
      setFieldError("auth-password", "err-password", "");
    }

    if (authMode === "signup") {
      valid=setFieldError("auth-email-code","err-email-code",/^[0-9]{6}$/.test(val("auth-email-code"))?"":"Enter the six-digit code sent to your email.")&&valid;
      if (confirmVal !== pwVal) {
        valid = setFieldError("auth-password-confirm", "err-password-confirm", "Passwords do not match.") && valid;
      } else {
        setFieldError("auth-password-confirm", "err-password-confirm", "");
      }
    }

    return valid;
  }

  async function enterWorkspace(session) {
    // The account ID comes from the verified server response.
    // Never use the old shared demo session to authorize a user.
    state=cloneDefault();
    state.session=session;
    lastSnapshot="";stickyDraft=null;dirtyInline=false;setCalendarDate(today());
    timerSeconds = 25 * 60;
    selectRole(session.role);
    applyNicheTheme(session.niche);

    document.getElementById("auth-screen").style.display = "none";
    document.getElementById("app-shell").style.display = "flex";

    const initial = (session.name || "R").trim().charAt(0).toUpperCase();
    document.getElementById("sidebar-avatar").textContent = initial;
    document.getElementById("topbar-avatar-sm").textContent = initial;
    document.getElementById("sidebar-username").textContent = session.name;
    document.getElementById("sidebar-role-badge").textContent = ROLE_LABELS[session.role];
    document.getElementById("locked-role-tag").textContent = "Role: " + ROLE_LABELS[session.role];

    buildSidebarNav(session.role);
    el("workspace-main").textContent = "Loading workspace from database…";
    await refreshWorkspace();
    spawnSoftPetals(10);
  }

  function buildSidebarNav(role) {
    const nav = document.getElementById("sidebar-nav");
    nav.innerHTML = "";

    const itemsByRole = {
      creator: [
        { id: "sec-journal", label: "My journal", icon: "book" },
        { id: "sec-collaborations", label: "Collaborations", icon: "spark" },
        { id: "sec-studio", label: "Content studio", icon: "film" },
        { id: "sec-money", label: "Money diary", icon: "wallet" },
        { id: "sec-team", label: "Team & time", icon: "clock" },
        { id: "sec-showcase", label: "My portfolio", icon: "book" },
        { id: "sec-insights", label: "Brand matching", icon: "chart" }
      ],
      member: [
        { id: "sec-member-journal", label: "My journal", icon: "book" },
        { id: "sec-member-collabs", label: "Collaborations", icon: "spark" },
        { id: "sec-member-studio", label: "Content studio", icon: "film" },
        { id: "sec-member-team", label: "Team & time", icon: "clock" },
        { id: "sec-member-insights", label: "Insights", icon: "chart" }
      ],
      collaborator: [
        { id: "sec-brand-journal", label: "My journal", icon: "book" },
        { id: "sec-brand-collabs", label: "Collaborations", icon: "spark" },
        { id: "sec-brand-brief", label: "Campaign brief", icon: "edit" },
        { id: "sec-showcase", label: "Brand & products", icon: "book" },
        { id: "sec-brand-match", label: "Creator matching", icon: "layers" }
      ]
    };

    const list = [...(itemsByRole[role] || itemsByRole.creator), {id:"sec-calendar",label:"Calendar",icon:"book"}];
    list.forEach((item, idx) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "nav-item" + (idx === 0 ? " active" : "");
      btn.dataset.target = item.id;
      btn.dataset.label = item.label;
      btn.innerHTML = `${renderNavIcon(item.icon)}<span>${item.label}</span>`;
      btn.addEventListener("click", () => {
        nav.querySelectorAll(".nav-item").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        document.getElementById("topbar-breadcrumb").textContent = "My workspace › " + item.label;

        const targetEl = document.getElementById(item.id);
        if (targetEl) {
          targetEl.scrollIntoView({ behavior: "smooth", block: "start" });
          targetEl.classList.remove("section-highlight");
          void targetEl.offsetWidth;
          targetEl.classList.add("section-highlight");
          setTimeout(() => targetEl.classList.remove("section-highlight"), 1200);
        }

        document.getElementById("sidebar").classList.remove("open");
        document.getElementById("sidebar-backdrop").classList.remove("open");
      });
      nav.appendChild(btn);
    });
  }

  function renderNavIcon(type) {
    const svgs = {
      book: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg>`,
      spark: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M12 3v4M12 17v4M3 12h4M17 12h4M5.6 5.6l2.8 2.8M15.6 15.6l2.8 2.8M18.4 5.6l-2.8 2.8M8.4 15.6l-2.8 2.8"/></svg>`,
      film: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="2" y="4" width="20" height="16" rx="2"/><path d="M7 4v16M17 4v16M2 12h20"/></svg>`,
      wallet: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M20 7H4a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2z"/><path d="M16 14h2"/></svg>`,
      clock: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>`,
      chart: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M4 20V10M10 20V4M16 20v-7M22 20V8"/></svg>`,
      edit: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/></svg>`,
      layers: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/></svg>`
    };
    return svgs[type] || svgs.book;
  }

  function computeFinancials() {
    const earnedOnPaper = state.collaborations.reduce((sum, c) => sum + Number(c.fee || 0), 0);
    const actuallyReceived = state.collaborations.reduce((sum, c) => sum + Number(c.received || 0), 0);
    const stillOnWay = Math.max(0, earnedOnPaper - actuallyReceived);
    const totalExpenses = state.expenses.reduce((sum, e) => sum + Number(e.amount || 0), 0);
    const netProfit = earnedOnPaper - totalExpenses;
    const totalHours = state.timeLogs.reduce((sum, t) => sum + Number(t.hours || 0), 0);
    const profitPerHour = totalHours > 0 ? Math.round(netProfit / totalHours) : 0;
    const marginPct = earnedOnPaper > 0 ? ((netProfit / earnedOnPaper) * 100).toFixed(1) : "0.0";
    return {
      earnedOnPaper,
      actuallyReceived,
      stillOnWay,
      totalExpenses,
      netProfit,
      profitPerHour,
      marginPct,
      totalHours
    };
  }

  function renderStudioScene(viewMode) {
    const map = {
      overview: {
        title: "Full Studio Desk",
        sub: "Camera, mic, and pastel mood board aligned for today's shoot.",
        icon: `<rect x="3" y="6" width="18" height="12" rx="2"/><circle cx="12" cy="12" r="3"/>`
      },
      mic: {
        title: "Voiceover & Script Mic",
        sub: "Warm room tone ready for voiceover narration.",
        icon: `<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>`
      },
      camera: {
        title: "Golden-Hour Lens",
        sub: "50mm prime set to f/2.0 for soft editorial depth.",
        icon: `<path d="M4 7h4l2-3h4l2 3h4v12H4z"/><circle cx="12" cy="13" r="3.5"/>`
      }
    };
    const item = map[viewMode] || map.overview;
    return `
      <div class="studio-scene-box" id="studio-scene-box">
        <svg width="46" height="46" viewBox="0 0 24 24" fill="none" stroke="#E4D8FA" stroke-width="1.5">
          ${item.icon}
        </svg>
        <div class="studio-scene-caption"><strong>${item.title}</strong> &middot; ${item.sub}</div>
      </div>
    `;
  }

  function renderCollaborationsHTML(list, showFee = true, interactive = false) {
    if (!list.length) return `<p>No campaigns yet. ${state.session.role === "creator" ? "Create a collaboration to get started." : "Ask your creator to grant access."}</p>`;
    return list.map((c) => `
      <article class="collab-card">
        <div class="collab-thumb" style="background:${escapeHTML(c.bg)};">
          <span>${escapeHTML(c.brand)}</span>
        </div>
        <div class="collab-body">
          <div class="collab-title-row">
            <span class="collab-brand">${escapeHTML(c.brand)}</span>
            <span class="status-badge ${c.status === "Completed" ? "done" : ""}">${escapeHTML(c.status)}</span>
          </div>
          <p class="collab-desc">${escapeHTML(c.tagline)}</p>
          ${c.partner_id?`<div class="campaign-partner"><span>Partner: ${escapeHTML(c.partner_name)}</span><button type="button" class="mini-pill-btn peer-profile-btn" data-id="${escapeHTML(c.partner_id)}">Review profile</button></div>`:""}
          <div class="collab-meta-row">
            <span>Due ${escapeHTML(c.dueDate)}</span>
            ${showFee ? `<span class="collab-fee">${formatINR(c.fee)}</span>` : `<span>${escapeHTML(c.platform)}</span>`}
          </div>
          ${interactive ? `
            <div class="collab-actions-row">
              <button type="button" class="mini-pill-btn edit-campaign-btn" data-id="${escapeHTML(c.id)}">Edit</button>
              <button type="button" class="mini-pill-btn delete-campaign-btn" data-id="${escapeHTML(c.id)}">Delete</button>
              <button type="button" class="mini-pill-btn toggle-collab-status-btn" data-id="${escapeHTML(c.id)}">
                ${c.status === "Completed" ? "Reopen" : "Mark complete"}
              </button>
              ${Number(c.received || 0) < Number(c.fee || 0)
                ? `<button type="button" class="mini-pill-btn mark-paid-btn" data-id="${escapeHTML(c.id)}">Record payout</button>`
                : `<span style="font-size:11px;color:#2E7D4A;font-weight:600;">Paid in full</span>`}
            </div>
          ` : ""}
        </div>
      </article>
    `).join("");
  }

  function renderStickyAndCalendarHTML() {
    const days = ["M", "T", "W", "T", "F", "S", "S"];
    const now = new Date();
    const y = now.getFullYear(), m = now.getMonth();
    const prefix = y + "-" + String(m+1).padStart(2,"0") + "-";
    const deadlinedays = state.calendar.filter(c => c.date.startsWith(prefix)).map(c => Number(c.date.slice(-2)));
    const calCells = [];
    for (let i = 0; i < (new Date(y,m,1).getDay()+6)%7; i++) calCells.push(`<span class="cal-day"></span>`);
    for (let d = 1; d <= new Date(y,m+1,0).getDate(); d++) {
      const isDead = deadlinedays.includes(d);
      calCells.push(`<span class="cal-day ${isDead ? "deadline" : ""}">${d}</span>`);
    }

    return `
      <aside class="side-widgets">
        <div class="sticky-note-card">
          <div class="sticky-tape" aria-hidden="true"></div>
          <div class="sticky-kicker">Note to self</div>
          <textarea id="sticky-note-input" class="sticky-textarea" aria-label="Note to self" maxlength="2000">${escapeHTML(stickyDraft ?? state.stickyNote)}</textarea>
          <div class="sticky-footer-note">
            <span>a gentle reminder</span>
            <span id="sticky-saved-indicator">${stickyDraft!==null?"Unsaved edits":"Saved to account"}</span>
            <button type="button" id="sticky-save-btn" class="mini-pill-btn">Save note</button>
          </div>
        </div>

        <div class="mini-calendar-card">
          <div class="cal-header">
            <span>${escapeHTML(now.toLocaleDateString("en-IN",{month:"long",year:"numeric"}))}</span>
            <span style="font-size:11px;font-weight:500;color:var(--text-faint);">All dates</span>
          </div>
          <div class="cal-grid">
            ${days.map((d) => `<span class="cal-dow">${d}</span>`).join("")}
            ${calCells.join("")}
          </div>
          <button type="button" data-jump="sec-calendar" class="secondary-btn full-width" style="margin-top:10px">Open calendar</button>
        </div>
      </aside>
    `;
  }

  function renderCreatorView() {
    const fin = computeFinancials();
    const firstName = (state.session.name || "Riddhi").split(" ")[0];

    const categoryTotals = state.expenses.reduce((acc, item) => {
      acc[item.category] = (acc[item.category] || 0) + Number(item.amount || 0);
      return acc;
    }, {});

    const collabOptions = state.collaborations
      .map((c) => `<option value="${escapeHTML(c.brand)}">${escapeHTML(c.brand)}</option>`)
      .join("");

    return `
      <div id="sec-journal" class="section-anchor">
        <div class="page-hero-row">
          <div>
            <div class="page-kicker">A NEW PAGE, A LITTLE POSSIBILITY</div>
            <h1 class="page-serif-title">
              Hello, ${escapeHTML(firstName)}
              <span class="italic-accent">let&apos;s make something lovely.</span>
            </h1>
            <p class="page-subcopy">Your ideas, your people, your progress. All in one little journal.</p>
          </div>
          <button type="button" id="open-collab-modal-btn" class="primary-btn">+ New collaboration</button>
        </div>

        <div class="studio-banner">
          <div>
            <div class="studio-banner-kicker">YOUR SPACE TO CREATE</div>
            <h2>Big ideas.<br/><span class="dim-line">Another dimension.</span></h2>
            <p>Your own little studio. A whole world of possibilities.</p>
          </div>
          ${renderStudioScene(state.cameraView)}
          <div class="studio-controls-bar">
            <div class="camera-pills" role="group" aria-label="Studio camera angles">
              <button type="button" class="camera-pill ${state.cameraView === "overview" ? "active" : ""}" data-cam="overview">Overview</button>
              <button type="button" class="camera-pill ${state.cameraView === "mic" ? "active" : ""}" data-cam="mic">Microphone</button>
              <button type="button" class="camera-pill ${state.cameraView === "camera" ? "active" : ""}" data-cam="camera">Camera</button>
            </div>
            <span class="drag-hint">Switch angles to inspect studio setup</span>
          </div>
        </div>

        <div class="metrics-grid-4">
          <div class="pastel-stat-card c1">
            <div class="stat-top-label">Total revenue</div>
            <div class="stat-big-num" id="stat-revenue">${formatINR(fin.earnedOnPaper)}</div>
            <div class="stat-sub-note">from your collaborations</div>
          </div>
          <div class="pastel-stat-card c2">
            <div class="stat-top-label">Production expenses</div>
            <div class="stat-big-num" id="stat-expenses">${formatINR(fin.totalExpenses)}</div>
            <div class="stat-sub-note">every little cost, counted</div>
          </div>
          <div class="pastel-stat-card c3">
            <div class="stat-top-label">Net profit</div>
            <div class="stat-big-num" id="stat-profit">${formatINR(fin.netProfit)}</div>
            <div class="stat-sub-note">${fin.marginPct}% profit margin</div>
          </div>
          <div class="pastel-stat-card c4">
            <div class="stat-top-label">Profit per hour</div>
            <div class="stat-big-num" id="stat-pph">${formatINR(fin.profitPerHour)}</div>
            <div class="stat-sub-note">${fin.totalHours.toFixed(1)} hours of creative work</div>
          </div>
        </div>
      </div>

      <div class="split-layout">
        <div>
          <section id="sec-collaborations" class="section-block section-anchor">
            <div class="section-head-row">
              <h2 class="section-serif-heading">
                On the collaboration desk
                <span class="count-pill">${state.collaborations.length}</span>
              </h2>
              <button type="button" class="link-action" data-jump="sec-money">View ledger &rarr;</button>
            </div>
            <div class="collab-grid">
              ${renderCollaborationsHTML(state.collaborations, true, true)}
            </div>
          </section>

          <section id="sec-studio" class="section-block section-anchor">
            <div class="section-head-row">
              <h2 class="section-serif-heading">
                A little focus for today
                <span class="italic-note">one thing at a time</span>
              </h2>
              <button type="button" id="open-task-modal-btn" class="secondary-btn">+ Add task</button>
            </div>
            <div class="checklist-card">
              ${state.tasks.map((t) => `
                <div class="task-row">
                  <div class="task-left">
                    <input type="checkbox" class="task-check creator-task-check" data-id="${escapeHTML(t.id)}" ${t.done ? "checked" : ""} />
                    <div>
                      <div class="task-title ${t.done ? "completed" : ""}">${escapeHTML(t.title)}</div>
                      <div class="task-sub">${escapeHTML(t.collab)} &middot; ${escapeHTML(t.stage)}</div>
                    </div>
                  </div>
                  <div class="task-right">
                    <span>${escapeHTML(t.owner)}</span>
                    <span>${escapeHTML(t.dueLabel)}</span>
                    <button type="button" class="mini-pill-btn edit-task-btn" data-id="${escapeHTML(t.id)}">Edit</button>
                    <button type="button" class="mini-pill-btn delete-task-btn" data-id="${escapeHTML(t.id)}">Delete</button>
                  </div>
                </div>
              `).join("") || "<p>No tasks yet.</p>"}
            </div>
          </section>

          <section id="sec-money" class="section-block section-anchor">
            <div class="page-hero-row" style="margin-bottom:12px;">
              <div>
                <div class="page-kicker">YOUR CREATIVE BUSINESS, BEAUTIFULLY CONNECTED</div>
                <h2 class="page-serif-title" style="font-size:26px;">Money diary</h2>
                <p class="page-subcopy">Every little expense, every well-earned win.</p>
              </div>
              <button type="button" id="open-expense-modal-btn" class="primary-btn">+ Log expense</button>
            </div>

            <div class="ledger-banner">
              <div>
                <div class="ledger-metric-label">Earned on paper</div>
                <div class="ledger-metric-val">${formatINR(fin.earnedOnPaper)}</div>
              </div>
              <div>
                <div class="ledger-metric-label">Actually received</div>
                <div class="ledger-metric-val">${formatINR(fin.actuallyReceived)}</div>
              </div>
              <div>
                <div class="ledger-metric-label">Still on its way</div>
                <div class="ledger-metric-val">${formatINR(fin.stillOnWay)}</div>
              </div>
              <div>
                <div class="ledger-metric-label">Net profit</div>
                <div class="ledger-metric-val">${formatINR(fin.netProfit)}</div>
              </div>
            </div>

            <div class="toolbar-row">
              <input type="search" id="expense-search" class="search-input" placeholder="Find an expense or campaign..." />
              <select id="expense-collab-filter" class="filter-select">
                <option value="ALL">All collaborations</option>
                ${collabOptions}
              </select>
              <select id="expense-cat-filter" class="filter-select">
                <option value="ALL">All categories</option>
                <option value="Editing">Editing</option>
                <option value="Equipment">Equipment</option>
                <option value="Travel">Travel</option>
                <option value="Designing">Designing</option>
              </select>
              <button type="button" id="export-expenses-btn" class="secondary-btn">Export report</button>
            </div>

            <div class="category-pills-row">
              ${["Editing", "Equipment", "Travel", "Designing"].map((cat) => `
                <span class="cat-pill">${cat}: ${formatINR(categoryTotals[cat] || 0)}</span>
              `).join("")}
            </div>

            <div class="data-table-wrap">
              <table class="clean-table">
                <thead>
                  <tr>
                    <th>Little details</th>
                    <th>Category</th>
                    <th>Collaboration</th>
                    <th>Date</th>
                    <th>Amount</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody id="expense-table-body"></tbody>
              </table>
            </div>
          </section>

          <section id="sec-team" class="section-block section-anchor">
            <h2 class="section-serif-heading" style="margin-bottom:12px;">Team &amp; time logged</h2>
            <form id="add-member-form" class="toolbar-row">
              <input id="member-email-input" type="email" class="search-input" placeholder="Registered team member email" aria-label="Registered team member email" required />
              <button type="submit" class="secondary-btn">Add member</button>
            </form>
            <div class="checklist-card">
              ${state.members.map(m => `<div class="task-row"><span>${escapeHTML(m.member_name)} · ${escapeHTML(m.member_email)}</span><button type="button" class="mini-pill-btn remove-member-btn" data-id="${escapeHTML(m.id)}">Remove</button></div>`).join("") || "<p>No team members yet.</p>"}
            </div>
            ${renderTimeForm()}
            <div class="data-table-wrap">
              <table class="clean-table">
                <thead>
                  <tr>
                    <th>Activity</th>
                    <th>Collaboration</th>
                    <th>Team member</th>
                    <th>Date</th>
                    <th>Hours</th><th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  ${state.timeLogs.map((tl) => `
                    <tr>
                      <td>${escapeHTML(tl.activity)}</td>
                      <td>${escapeHTML(tl.collab)}</td>
                      <td>${escapeHTML(tl.member)}</td>
                      <td>${escapeHTML(tl.date)}</td>
                      <td>${Number(tl.hours).toFixed(2)}</td><td>${renderTimeActions(tl)}</td>
                    </tr>
                  `).join("")}
                </tbody>
              </table>
            </div>
          </section>

          ${renderOwnShowcase()}
          <section id="sec-insights" class="section-block section-anchor">
            <h2 class="section-serif-heading" style="margin-bottom:12px;">Insights &amp; brand matches</h2>
            <div class="match-grid">
              ${renderDiscoveryHTML()}
            </div>
          </section>
        </div>

        ${renderStickyAndCalendarHTML()}
      </div>
    `;
  }

  function renderMemberView() {
    const mins = String(Math.floor(timerSeconds / 60)).padStart(2, "0");
    const secs = String(timerSeconds % 60).padStart(2, "0");
    const collabOptions = campaignOptions(focusCampaign);

    return `
      <div id="sec-member-journal" class="section-anchor">
        <div class="page-hero-row">
          <div>
            <div class="page-kicker">YOUR CREATIVE BUSINESS, BEAUTIFULLY CONNECTED</div>
            <h1 class="page-serif-title">Team &amp; time</h1>
            <p class="page-subcopy">Good things happen when we make them together. Financial ledgers remain scoped to the creator.</p>
          </div>

        </div>
      </div>

      <div id="sec-member-collabs" class="section-block section-anchor">
        <h2 class="section-serif-heading" style="margin-bottom:12px;">Active production briefs</h2>
        <div class="collab-grid">
          ${renderCollaborationsHTML(state.collaborations, false, false)}
        </div>
      </div>

      <div id="sec-member-studio" class="section-block section-anchor">
        <div class="focus-timer-card">
          <div>
            <div style="font-weight:700;font-size:14px;">Make a little room for focus.</div>
            <div style="font-size:12px;color:var(--text-muted);">Focus blocks log directly into your time sheet when completed.</div>
          </div>
          <div class="timer-controls">
            <select id="focus-collab-select" class="filter-select">
              ${collabOptions}
            </select>
            <span id="focus-timer-display" class="timer-readout">${mins}:${secs}</span>
            <button type="button" id="focus-start-btn" class="primary-btn">${timerRunning ? "Pause" : "Start focus"}</button>
            <button type="button" id="focus-log-btn" class="secondary-btn">Log 25m now</button>
          </div>
        </div>
      </div>

      <div id="sec-member-team" class="section-block section-anchor">
        <h2 class="section-serif-heading" style="margin-bottom:12px;">Your creative checklist</h2>
        <div class="checklist-card" style="margin-bottom:18px;">
          ${state.tasks.map((t) => `
            <div class="task-row">
              <div class="task-left">
                <input type="checkbox" class="task-check creator-task-check" data-id="${escapeHTML(t.id)}" ${t.done ? "checked" : ""} />
                <div>
                  <div class="task-title ${t.done ? "completed" : ""}">${escapeHTML(t.title)}</div>
                  <div class="task-sub">${escapeHTML(t.collab)} &middot; ${escapeHTML(t.stage)}</div>
                </div>
              </div>
              <div class="task-right">
                <span>${escapeHTML(t.owner)}</span>
                <span>${escapeHTML(t.dueLabel)}</span>
              </div>
            </div>
          `).join("") || "<p>No assigned tasks yet.</p>"}
        </div>

        <h2 class="section-serif-heading" style="margin-bottom:12px;">Time well spent</h2>
        ${renderTimeForm()}
        <div class="data-table-wrap">
          <table class="clean-table">
            <thead>
              <tr>
                <th>Activity</th>
                <th>Collaboration</th>
                <th>Team member</th>
                <th>Date</th>
                <th>Hours</th><th>Actions</th>
              </tr>
            </thead>
            <tbody id="member-timelog-body">
              ${state.timeLogs.map((tl) => `
                <tr>
                  <td>${escapeHTML(tl.activity)}</td>
                  <td>${escapeHTML(tl.collab)}</td>
                  <td>${escapeHTML(tl.member)}</td>
                  <td>${escapeHTML(tl.date)}</td>
                  <td>${Number(tl.hours).toFixed(2)}</td><td>${renderTimeActions(tl)}</td>
                </tr>
              `).join("")}
            </tbody>
          </table>
        </div>
      </div>

      <div id="sec-member-insights" class="section-block section-anchor">
        <h2 class="section-serif-heading" style="margin-bottom:10px;">Production summary</h2>
        <p style="font-size:13px;color:var(--text-muted);">
          ${state.tasks.filter((t) => t.done).length} of ${state.tasks.length} checklist items completed &middot;
          ${state.timeLogs.reduce((a, b) => a + Number(b.hours || 0), 0).toFixed(1)} total hours logged.
        </p>
      </div>
    `;
  }

  function renderCollaboratorView() {
    const activeCollab = state.collaborations.find(c => c.id === selectedCampaign);
    const firstName = (state.session.name || "Glossier").split(" ")[0];

    return `
      <div id="sec-brand-journal" class="section-anchor">
        <div class="page-hero-row">
          <div>
            <div class="page-kicker">A NEW PAGE, A LITTLE POSSIBILITY</div>
            <h1 class="page-serif-title">
              Hello, ${escapeHTML(firstName)}
              <span class="italic-accent">let&apos;s make something lovely.</span>
            </h1>
            <p class="page-subcopy">Review assigned campaigns and send brief updates to the creator.</p>
          </div>
        </div>
      </div>

      <div id="sec-brand-collabs" class="section-block section-anchor">
        <h2 class="section-serif-heading" style="margin-bottom:12px;">Shared campaign desk</h2>
        <div class="collab-grid">
          ${renderCollaborationsHTML(state.collaborations, true, false)}
        </div>
      </div>

      <section id="sec-brand-brief" class="brief-update-panel section-anchor">
        <div class="page-kicker">LIVE PARTNERSHIP BRIEF</div>
        <h2 class="section-serif-heading" style="margin-bottom:12px;">Send campaign brief update</h2>
        ${activeCollab ? `<label for="brief-campaign-select">Campaign</label>
        <select id="brief-campaign-select" class="filter-select">${campaignOptions(activeCollab.id)}</select>
        <form id="brief-update-form" class="modal-form" novalidate>
          <div class="form-row">
            <div class="field-group">
              <label for="brief-tagline-input">Campaign Angle / Hook</label>
              <input type="text" id="brief-tagline-input" value="${escapeHTML(activeCollab.tagline)}" required />
              <span class="field-error" id="err-brief-tagline"></span>
            </div>
            <div class="field-group">
              <label for="brief-due-input">Target Delivery Date</label>
              <input type="date" id="brief-due-input" value="${escapeHTML(activeCollab.dueDate)}" required />
              <span class="field-error" id="err-brief-due"></span>
            </div>
          </div>
          <div class="field-group">
            <label for="brief-notes-input">Creative Direction &amp; Revision Note</label>
            <textarea id="brief-notes-input" rows="2" required>${escapeHTML(activeCollab.briefNotes)}</textarea>
            <span class="field-error" id="err-brief-notes"></span>
          </div>
          <div style="display:flex;justify-content:flex-end;">
            <button type="submit" class="primary-btn">Send brief update to creator &rarr;</button>
          </div>
        </form>

        ` : "<p>No campaign assigned yet.</p>"}
      </section>

      ${renderOwnShowcase()}
      <section id="sec-brand-match" class="section-block section-anchor">
        <h2 class="section-serif-heading" style="margin-bottom:12px;">Brand &amp; creator matching</h2>
        <div class="match-grid">
          ${renderDiscoveryHTML()}
        </div>
      </section>
    `;
  }

  function renderExpenseTableRows() {
    const tbody = document.getElementById("expense-table-body");
    if (!tbody) return;

    const query = (document.getElementById("expense-search")?.value || "").trim().toLowerCase();
    const collabFilter = document.getElementById("expense-collab-filter")?.value || "ALL";
    const catFilter = document.getElementById("expense-cat-filter")?.value || "ALL";

    const filtered = state.expenses.filter((e) => {
      const matchesQuery = !query ||
        e.desc.toLowerCase().includes(query) ||
        e.collab.toLowerCase().includes(query) ||
        e.category.toLowerCase().includes(query);
      const matchesCollab = collabFilter === "ALL" || e.collab === collabFilter;
      const matchesCat = catFilter === "ALL" || e.category === catFilter;
      return matchesQuery && matchesCollab && matchesCat;
    });

    if (!filtered.length) {
      tbody.innerHTML = `<tr><td colspan="6" style="text-align:center;color:var(--text-faint);padding:20px;">No expenses match this filter yet.</td></tr>`;
      return;
    }

    tbody.innerHTML = filtered.map((e) => `
      <tr>
        <td style="font-weight:600;">${escapeHTML(e.desc)}</td>
        <td><span class="cat-tag">${escapeHTML(e.category)}</span></td>
        <td>${escapeHTML(e.collab)}</td>
        <td style="color:var(--text-muted);">${escapeHTML(e.date)}</td>
        <td style="font-weight:700;">${formatINR(e.amount)}</td>
        <td style="text-align:right;">
          <button type="button" class="mini-pill-btn edit-expense-btn" data-id="${escapeHTML(e.id)}">Edit</button>
          <button type="button" class="icon-btn delete-expense-btn" data-id="${escapeHTML(e.id)}" title="Delete expense" aria-label="Delete expense">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6">
              <path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/>
            </svg>
          </button>
        </td>
      </tr>
    `).join("");

    tbody.querySelectorAll(".delete-expense-btn").forEach(btn => btn.onclick = () => {
      if (confirm("Delete this expense?")) mutate(endpoint("expenses",btn.dataset.id),"DELETE",undefined,btn);
    });
    tbody.querySelectorAll(".edit-expense-btn").forEach(btn => btn.onclick = () => openExpense(state.expenses.find(e => e.id === btn.dataset.id)));
  }

  function renderTimeForm() {
    if (!state.collaborations.length) return "<p>Add or gain access to a campaign before logging time.</p>";
    return `<form id="time-log-form" class="modal-form">
      <div class="field-group"><label for="time-campaign">Campaign</label><select id="time-campaign" required>${campaignOptions("")}</select></div>
      <div class="form-row"><div class="field-group"><label for="time-activity">Activity</label><input id="time-activity" required minlength="3" maxlength="200" /></div>
      <div class="field-group"><label for="time-date">Date</label><input id="time-date" type="date" required value="${today()}" /></div>
      <div class="field-group"><label for="time-hours">Hours</label><input id="time-hours" type="number" required step="0.01" min="0.01" max="24" /></div></div>
      <button type="submit" id="time-submit" class="secondary-btn">Log time</button>
      <button type="button" id="time-cancel" class="secondary-btn" hidden>Cancel edit</button></form>`;
  }
  function renderTimeActions(t) {
    return (t.member_id === state.session.id ? `<button class="mini-pill-btn edit-time-btn" type="button" data-id="${escapeHTML(t.id)}">Edit</button>` : "") +
      `<button class="mini-pill-btn delete-time-btn" type="button" data-id="${escapeHTML(t.id)}">Delete</button>`;
  }

  function openExpense(e = null) {
    if (!state.collaborations.length && !e) return showToast("Create a collaboration first.");
    editExpense = e;
    const linked=state.collaborations.find(c=>c.id===e?.collaboration_id) ||
      (!e?.collaboration_id?state.collaborations.find(c=>c.brand===e?.collab):null);
    el("exp-collab").innerHTML=campaignOptions(linked?.id);
    if(e&&!linked)el("exp-collab").add(new Option(e.collab+" (historical)","__historical__",true,true));
    else if(linked)el("exp-collab").value=linked.id;
    el("exp-desc").value = e?.desc || "";
    el("exp-category").value = e?.category || "Editing";
    el("exp-amount").value = e?.amount ?? "";
    el("exp-date").value = e?.date || today();
    el("expense-modal-title").textContent = e ? "Edit expense" : "Log a little expense";
    ["desc","amount","date"].forEach(f => setFieldError("exp-"+f,"err-exp-"+f,""));
    el("expense-modal").style.display = "flex";
    el("exp-desc").focus();
  }
  function openCampaign(c = null) {
    editCampaign = c;
    el("collab-brand").value = c?.brand || "";
    el("collab-tagline").value = c?.tagline || "";
    el("collab-fee").value = c?.fee ?? "";
    el("collab-due").value = c?.dueDate || today();
    el("collab-email").value = c?.collaborator_email || "";
    el("collab-platform").value = c?.platform || "Instagram";
    el("collab-status").value = c?.status || "In progress";
    el("collab-notes").value = c?.briefNotes || "";
    el("collab-modal-title").textContent = c ? "Edit collaboration" : "Add a collaboration";
    ["brand","tagline","fee","due"].forEach(f => setFieldError("collab-"+f,"err-collab-"+f,""));
    el("collab-modal").style.display = "flex";
  }
  function openTask(t = null) {
    if (!state.collaborations.length) return showToast("Create a collaboration first.");
    editTask = t;
    el("task-collab-select").innerHTML = campaignOptions(t?.collaboration_id);
    el("task-owner-input").innerHTML = '<option value="">Myself</option>' + state.members.map(m =>
      '<option value="'+escapeHTML(m.member_email)+'">'+escapeHTML(m.member_name)+' · '+escapeHTML(m.member_email)+'</option>').join("");
    if (t?.assignee_email && t.assignee_email !== state.session.email && !state.members.some(m => m.member_email === t.assignee_email)) {
      el("task-owner-input").insertAdjacentHTML("afterbegin", '<option value="__choose__" disabled selected>Previous assignee no longer belongs to this team — choose an assignee</option>');
      el("task-owner-input").value = "__choose__";
    } else el("task-owner-input").value = t?.assignee_email === state.session.email ? "" : t?.assignee_email || "";
    el("task-title-input").value = t?.title || "";
    el("task-stage-select").value = t?.stage || "Editing";
    el("task-due-input").value = t?.due_date || today();
    el("task-modal-title").textContent = t ? "Edit task" : "Add a creative task";
    setFieldError("task-title-input","err-task-title","");
    el("task-modal").style.display = "flex";
  }

  function renderDiscoveryHTML() {
    const info=state.discovery;
    const label=p=>escapeHTML(p.name)+" · "+escapeHTML(NICHE_LABELS[p.niche]||p.niche);
    const preview=p=>p.showcase?.published?`<p class="match-headline">${escapeHTML(p.showcase.headline)} · ${p.showcase.count} ${p.role==="creator"?"work sample(s)":"product(s)"}</p>`:`<p class="profile-note">Profile not published yet</p>`;
    const review=p=>`<button type="button" class="secondary-btn peer-profile-btn" data-id="${escapeHTML(p.id)}">${p.role==="creator"?"Review portfolio":"Review brand & products"}</button>`;
    return `<div class="checklist-card discovery-settings">
      <label><input type="checkbox" id="discovery-visible" ${info.visible?"checked":""}/> Allow matching accounts in my niche to discover me</label>
      <p>Review a portfolio or product profile, then send a connection request. Email is shared on acceptance only. Connections do not grant campaign access.</p>
      ${info.visible?"":"<p>Enable discovery to see matching accounts.</p>"}
    </div>
    ${info.matches.map(p=>`<article class="collab-card"><div class="collab-body"><strong>${label(p)}</strong>${preview(p)}${review(p)}</div></article>`).join("")}
    ${info.visible&&!info.matches.length?"<p>No new opted-in matches in this niche yet.</p>":""}
    ${info.requests.map(r=>`<article class="collab-card"><div class="collab-body"><strong>${label(r.profile)}</strong>
      <p>${escapeHTML(r.direction)} · ${escapeHTML(r.status)}</p>
      ${r.message?`<p class="match-message">${escapeHTML(r.message)}</p>`:""}
      ${r.status!=="declined"?preview(r.profile)+review(r.profile):""}
      ${r.status==="accepted"?`<p>Contact: ${escapeHTML(r.profile.email)}</p><p>Use the approved email to assign a campaign.</p>`:""}
      <div class="showcase-actions">${r.status==="pending"&&r.direction==="incoming"?`<button type="button" class="secondary-btn match-decide-btn" data-id="${escapeHTML(r.id)}" data-decision="accepted">Accept</button><button type="button" class="secondary-btn match-decide-btn" data-id="${escapeHTML(r.id)}" data-decision="declined">Decline</button>`:""}
      ${r.status==="declined"&&r.direction==="outgoing"?"":`<button type="button" class="mini-pill-btn match-remove-btn" data-id="${escapeHTML(r.id)}">${r.status==="accepted"?"Disconnect":"Remove request"}</button>`}</div>
    </div></article>`).join("")}`;
  }

  // Portfolio and brand transparency: one canonical MongoDB document per account.
  const EVIDENCE_KINDS = ["Product information","Independent review","Test report","Official register","Policy","Other"];
  let peerId = "", peerReadVersion = 0, showcaseRowId = 0;
  const showcaseTitle = () => state.session?.role === "creator" ? "My portfolio" : "Brand & product profile";
  function externalURL(value) {
    try {
      const u = new URL(value);
      return u.protocol === "https:" && !u.username && !u.password && (!u.port || u.port === "443") && /\./.test(u.hostname) ? u.href : "";
    } catch {return "";}
  }
  function evidenceLink(url,label) {
    const safe=externalURL(url);
    return safe ? `<a class="showcase-link" href="${escapeHTML(safe)}" target="_blank" rel="noopener noreferrer">${escapeHTML(label)} (opens in new tab)</a>` : "";
  }
  function field(label,key,value="",attrs="",textarea=false) {
    const id="showcase-field-"+(++showcaseRowId);
    return `<div class="field-group"><label for="${id}">${escapeHTML(label)}</label>${textarea
      ? `<textarea id="${id}" data-field="${key}" rows="3" ${attrs}>${escapeHTML(value)}</textarea>`
      : `<input id="${id}" data-field="${key}" value="${escapeHTML(value)}" ${attrs}>`}</div>`;
  }
  function linkRow(item={},evidence=false) {
    const key="showcase-kind-"+(++showcaseRowId);
    return `<div class="showcase-row ${evidence?"evidence-row":"sample-row"}">
      <div class="showcase-row-head"><strong>${evidence?"Supporting evidence":"Work sample"}</strong><button type="button" class="mini-pill-btn remove-showcase-row">Remove</button></div>
      ${evidence?`<div class="field-group"><label for="${key}">Evidence type (declared by brand)</label><select id="${key}" data-field="kind">${EVIDENCE_KINDS.map(k=>`<option ${k===item.kind?"selected":""}>${escapeHTML(k)}</option>`).join("")}</select></div>`:""}
      ${field("Title","title",item.title,"required minlength=\"2\" maxlength=\"100\"")}
      ${field("Public HTTPS link","url",item.url,"required type=\"url\" maxlength=\"500\" placeholder=\"https://...\"")}
      ${field(evidence?"What does this source support?":"Project description","description",item.description,"maxlength=\"300\"",true)}
    </div>`;
  }
  function productRow(item={}) {
    return `<div class="showcase-row product-row">
      <div class="showcase-row-head"><strong>Product details</strong><button type="button" class="mini-pill-btn remove-showcase-row">Remove product</button></div>
      ${field("Product name","name",item.name,"required minlength=\"2\" maxlength=\"100\"")}
      ${field("Official product page","url",item.url,"required type=\"url\" maxlength=\"500\" placeholder=\"https://...\"")}
      ${field("Product description","description",item.description,"maxlength=\"500\"",true)}
      ${field("Claims proposed for promotion","claims",item.claims,"maxlength=\"700\"",true)}
      ${field("Limitations, ingredients, safety or other disclosures","disclosures",item.disclosures,"maxlength=\"700\"",true)}
      <div class="evidence-list">${(item.evidence||[]).map(e=>linkRow(e,true)).join("")}</div>
      <button type="button" class="secondary-btn add-evidence-row">+ Add evidence link (up to 4)</button>
    </div>`;
  }
  function renderOwnShowcase() {
    const p=state.showcase?.showcase||{}, creator=state.session.role==="creator";
    const count=(creator?p.samples:p.products)?.length||0;
    return `<section id="sec-showcase" class="section-block section-anchor showcase-section">
      <div class="showcase-heading"><div><h2 class="section-serif-heading">${showcaseTitle()}</h2><p class="page-subcopy">${creator?"Share your work and audience with potential brand partners.":"Give creators the product facts and evidence they need before promoting your brand."}</p></div><button type="button" id="open-showcase-editor" class="primary-btn">Edit ${creator?"portfolio":"brand profile"}</button></div>
      <div class="showcase-summary"><div><span class="showcase-status ${p.published?"is-published":""}">${p.published?"Published":"Private draft"}</span><h3>${escapeHTML((creator?p.headline:p.business_name)||state.session.name)}</h3>
      <p>${count} ${creator?"work sample(s)":"product(s)"} · ${escapeHTML(NICHE_LABELS[state.session.niche])}</p></div>
      <button type="button" id="preview-own-showcase" class="secondary-btn">Preview profile</button></div>
      <p class="profile-note">Published details, including your bio and channel/website, are available to opted-in matching accounts, pending/accepted connections and assigned campaign partners. Turning off publishing hides your showcase. Your account email remains private until a connection is accepted.</p>
      ${p.published&&!state.discovery.visible?'<p class="showcase-warning">Discovery is off. Enable matching below to appear to new partners in your niche.</p>':""}
    </section>`;
  }
  function openShowcaseEditor() {
    if(!state.session||state.session.role==="member")return;
    const p=state.showcase?.showcase||{},creator=state.session.role==="creator";
    el("showcase-dialog-title").textContent=showcaseTitle();
    el("showcase-form").innerHTML=`
      <p class="profile-note">Use public links only. Do not enter private documents, passwords, unpublished analytics or confidential business information.</p>
      <label class="showcase-publish"><input type="checkbox" id="showcase-published" ${p.published?"checked":""}> Publish this profile, bio and channel/website to eligible partners</label>
      ${creator? `
        ${field("Portfolio headline","headline",p.headline,"maxlength=\"120\" placeholder=\"Lifestyle storyteller and content creator\"")}
        ${field("Primary platform","platform",p.platform,"maxlength=\"60\" placeholder=\"Instagram, YouTube, etc.\"")}
        <div class="form-row">${field("Followers (optional, self-reported)","followers",p.followers??"","type=\"number\" min=\"0\" max=\"2000000000\" step=\"1\"")}${field("Engagement % (optional, self-reported)","engagement",p.engagement??"","type=\"number\" min=\"0\" max=\"100\" step=\"0.01\"")}</div>
        ${field("Audience and content focus","audience",p.audience,"maxlength=\"400\"",true)}
        ${field("Collaboration services and preferences","services",p.services,"maxlength=\"400\"",true)}
        <h3 class="showcase-subheading">Selected work</h3><div id="showcase-list">${(p.samples||[]).map(s=>linkRow(s)).join("")}</div>
      `:`
        ${field("Legal / trading business name","business_name",p.business_name,"maxlength=\"120\"")}
        ${field("About the brand","overview",p.overview,"maxlength=\"700\"",true)}
        ${field("Public official business registration or registry link (optional)","registration_link",p.registration_link,"type=\"url\" maxlength=\"500\"")}
        ${field("Public customer support or returns policy link (optional)","support_link",p.support_link,"type=\"url\" maxlength=\"500\"")}
        ${field("Partnership and paid-promotion disclosure expectations","partnership_terms",p.partnership_terms,"maxlength=\"500\"",true)}
        <p class="showcase-warning">Evidence is supplied by the brand, not independently verified. Do not describe a link as certification or approval unless its source supports that claim.</p>
        <h3 class="showcase-subheading">Products &amp; evidence</h3><div id="showcase-list">${(p.products||[]).map(s=>productRow(s)).join("")}</div>
      `}
      <button type="button" id="add-showcase-row" class="secondary-btn">+ Add ${creator?"work sample (up to 6)":"product (up to 5)"}</button>
      <p class="profile-note">${creator?"Publishing requires a headline, platform and one work sample.":"Publishing requires a business name and one product with an official page."} Uncheck publishing to keep details private.</p>
      <button type="submit" class="primary-btn">Save ${creator?"portfolio":"brand profile"}</button>`;
    el("showcase-dialog-status").textContent="";
    el("showcase-dialog").showModal();
  }
  function rowData(node,names) {
    // Field keys are fixed in the form. Product-level fields must not resolve nested evidence fields.
    const out={};
    for(const k of names){
      const input=Array.from(node.querySelectorAll("[data-field]")).find(x=>x.dataset.field===k);
      out[k]=input?.value.trim()||"";
    }
    return out;
  }
  function readShowcaseForm() {
    const f=el("showcase-form"),list=el("showcase-list"),creator=state.session.role==="creator";
    const published=el("showcase-published").checked;
    if(creator){
      const data=rowData(f,["headline","platform","followers","engagement","audience","services"]);
      return {published,...data,followers:data.followers===""?null:Number(data.followers),engagement:data.engagement===""?null:Number(data.engagement),
        samples:[...list.querySelectorAll(".sample-row")].map(n=>rowData(n,["title","url","description"]))};
    }
    const products=[...list.querySelectorAll(".product-row")].map(n=>({
      ...rowData(n,["name","url","description","claims","disclosures"]),
      evidence:[...n.querySelectorAll(".evidence-row")].map(e=>rowData(e,["title","url","description","kind"]))
    }));
    return {published,...rowData(f,["business_name","overview","registration_link","support_link","partnership_terms"]),products};
  }
  function previewContent(p,own=false){
    const creator=p.role==="creator",s=p.showcase;
    const content=(label,value)=>value?`<div class="showcase-detail"><h4>${label}</h4><p>${escapeHTML(value)}</p></div>`:"";
    const metrics=creator&&s?`<div class="showcase-metrics"><div><span>Platform</span><strong>${escapeHTML(s.platform||"Not supplied")}</strong></div><div><span>Followers (self-reported)</span><strong>${s.followers===null||s.followers===undefined?"Not supplied":Number(s.followers).toLocaleString("en-IN")}</strong></div><div><span>Engagement (self-reported)</span><strong>${s.engagement===null||s.engagement===undefined?"Not supplied":escapeHTML(s.engagement)+"%"}</strong></div></div>`:"";
    const profile=`<div class="showcase-preview-head"><div class="showcase-avatar">${escapeHTML(p.name.charAt(0).toUpperCase())}</div><div><h3>${escapeHTML(p.name)}</h3><p>${escapeHTML(NICHE_LABELS[p.niche]||p.niche)} · ${creator?"Content creator":"Collaborator"}</p><p>${p.email_verified?"Email verified":"Email not verified"} · mailbox ownership only</p></div></div>`;
    if(!s)return profile+"<p>This account has not published a portfolio or product profile. Ask for more details before collaborating.</p>";
    return profile+`<span class="showcase-status ${p.published?"is-published":""}">${p.published?"Published":own?"Private draft":"Unpublished"}</span>`+
      content(creator?"Portfolio headline":"Business name",creator?s.headline:s.business_name)+content("About",p.bio)+
      (creator?content("Creator channel",p.channel):`<div class="showcase-detail"><h4>Brand website</h4>${evidenceLink(p.channel,p.channel)||escapeHTML(p.channel||"Not supplied")}<p>${p.domain_matches_email?"Website domain matches the registered email domain.":"No matching domain recorded."} This is not proof of ownership or legitimacy.</p></div>`)+
      (creator?metrics+content("Audience",s.audience)+content("Available for",s.services)+
        `<h3 class="showcase-subheading">Selected work</h3>${(s.samples||[]).map(x=>`<article class="showcase-preview-item"><strong>${escapeHTML(x.title)}</strong><p>${escapeHTML(x.description)}</p>${evidenceLink(x.url,"View work sample")}</article>`).join("")||"<p>No samples supplied.</p>"}`:
        content("About the brand",s.overview)+`<div class="showcase-warning"><strong>Not independently verified</strong><p>These are brand-supplied claims and links. Review original sources, request documentation or samples and check the relevant independent authority before endorsing a product.</p></div><div class="showcase-detail"><h4>Business transparency</h4><p>${evidenceLink(s.registration_link,"Official registration / registry source")||"No registration link supplied."}</p><p>${evidenceLink(s.support_link,"Support / returns policy")||"No support or policy link supplied."}</p></div>`+
        content("Partnership & disclosure terms",s.partnership_terms)+
        `<h3 class="showcase-subheading">Products</h3>${(s.products||[]).map(x=>`<article class="showcase-preview-item product-preview"><h3>${escapeHTML(x.name)}</h3>${evidenceLink(x.url,"View official product page")}${content("Description",x.description)}${content("Proposed claims",x.claims||"Not supplied")}${content("Limitations & disclosures",x.disclosures||"Not supplied")}<h4>Supporting evidence (${x.evidence.length})</h4>${x.evidence.map(v=>`<div class="evidence-preview"><span>${escapeHTML(v.kind)} · brand-supplied</span><strong>${escapeHTML(v.title)}</strong><p>${escapeHTML(v.description)}</p>${evidenceLink(v.url,"Review evidence source")}</div>`).join("")||"<p>No evidence provided. Product claims remain unsubstantiated within this profile.</p>"}</article>`).join("")||"<p>No products supplied.</p>"}`);
  }
  async function loadPeer(id,own=false) {
    const version=++peerReadVersion,account=state.session;
    peerId=own?"":id;
    el("peer-dialog-title").textContent=own?"Profile preview":"Partner profile";
    const previous=el("peer-message")?.value||"";
    el("peer-content").innerHTML="<p>Loading latest profile…</p>";
    el("peer-dialog-status").textContent="";
    el("peer-refresh-btn").hidden=own;
    if(!el("peer-dialog").open)el("peer-dialog").showModal();
    try{
      const p=await api(own?"/auth/showcase/me":"/auth/showcase/profiles/"+encodeURIComponent(id));
      if(version!==peerReadVersion||state.session!==account||!el("peer-dialog").open)return;
      el("peer-dialog-title").textContent=p.role==="creator"?"Creator portfolio":"Brand & product transparency";
      el("peer-content").innerHTML=previewContent(p,own)+
        (!own&&p.email?`<p class="profile-note">Accepted connection · Contact: ${escapeHTML(p.email)}</p>`:"")+
        (!own&&p.can_connect?`<form id="peer-request-form" class="modal-form"><div class="field-group"><label for="peer-message">Approach message (optional)</label><textarea id="peer-message" rows="3" maxlength="500" placeholder="Mention the work or product that interests you.">${escapeHTML(previous)}</textarea></div><button class="primary-btn" type="submit">Send connection request</button></form>`:"");
      if(el("peer-request-form"))el("peer-request-form").onsubmit=e=>{
        e.preventDefault();
        mutate("/auth/matches/requests","POST",{target_id:p.id,message:val("peer-message")},e.currentTarget.querySelector("button[type=submit]"),()=>el("peer-dialog").close());
      };
    }catch(e){
      if(version!==peerReadVersion||state.session!==account)return;
      el("peer-content").replaceChildren();
      el("peer-dialog-status").textContent=e.message;
      if(e.status===401){leaveWorkspace();authError("Session expired. Sign in again.");}
    }
  }
  function bindShowcaseForms(){
    el("showcase-close-btn").onclick=()=>{if(!busy)el("showcase-dialog").close();};
    el("peer-close-btn").onclick=()=>{if(!busy)el("peer-dialog").close();};
    el("peer-dialog").addEventListener("close",()=>{peerReadVersion++;peerId="";el("peer-content").replaceChildren();});
    el("peer-refresh-btn").onclick=()=>{if(peerId&&!busy)loadPeer(peerId);};
    for(const id of ["showcase-dialog","peer-dialog"])el(id).addEventListener("cancel",e=>{if(busy)e.preventDefault();});
    el("showcase-form").addEventListener("click",e=>{
      const btn=e.target.closest("button");if(!btn||busy)return;
      if(btn.id==="add-showcase-row"){
        const list=el("showcase-list"),creator=state.session.role==="creator";
        if(list.children.length>=(creator?6:5))return showToast("Maximum number of items reached.");
        list.insertAdjacentHTML("beforeend",creator?linkRow():productRow());
      }else if(btn.classList.contains("add-evidence-row")){
        const list=btn.closest(".product-row").querySelector(".evidence-list");
        if(list.children.length>=4)return showToast("Maximum four evidence links per product.");
        list.insertAdjacentHTML("beforeend",linkRow({},true));
      }else if(btn.classList.contains("remove-showcase-row"))btn.closest(".showcase-row").remove();
    });
    el("showcase-form").onsubmit=async e=>{
      e.preventDefault();if(!state.session)return;
      el("showcase-dialog-status").textContent="Saving…";
      const ok=await mutate("/auth/showcase/"+(state.session.role==="creator"?"creator":"brand"),"PUT",readShowcaseForm(),e.currentTarget.querySelector("button[type=submit]"),()=>el("showcase-dialog").close());
      if(!ok&&el("showcase-dialog-status").textContent==="Saving…")el("showcase-dialog-status").textContent="Could not save. Please retry.";
    };
  }

  function dateKey(d) {
    return [d.getFullYear(), String(d.getMonth()+1).padStart(2,"0"), String(d.getDate()).padStart(2,"0")].join("-");
  }

  function setCalendarDate(value) {
    const parts = value.split("-").map(Number);
    calendarMonth = new Date(parts[0],parts[1]-1,1);
    calendarDay = value;
  }

  function calendarBody() {
    const events = state.calendar;
    const y=calendarMonth.getFullYear(), m=calendarMonth.getMonth();
    const offset=(new Date(y,m,1).getDay()+6)%7;
    const days=new Date(y,m+1,0).getDate();
    const byDay = new Map();
    for (const event of events) {
      if (!byDay.has(event.date)) byDay.set(event.date, []);
      byDay.get(event.date).push(event);
    }
    const monthName=calendarMonth.toLocaleDateString("en-IN",{month:"long",year:"numeric"});
    const cells = Array.from({length:offset},()=>'<div class="calendar-cell outside" aria-hidden="true"></div>');
    for (let d=1;d<=days;d++) {
      const key=dateKey(new Date(y,m,d));
      const list=byDay.get(key)||[];
      cells.push(`<button type="button" data-calendar-day="${key}" class="calendar-cell ${key===calendarDay?"selected":""} ${key===today()?"today":""}" aria-label="${key}, ${list.length} events" aria-pressed="${key===calendarDay}">
        <span class="calendar-number">${d}</span>
        ${list.length?`<span class="calendar-count">${list.length}</span>`:""}
        <span class="calendar-cell-items">${list.slice(0,2).map(e=>`<span class="calendar-chip ${e.kind}">${escapeHTML(e.title)}</span>`).join("")}${list.length>2?`<span class="calendar-more">+${list.length-2} more</span>`:""}</span></button>`);
    }
    while(cells.length%7) cells.push('<div class="calendar-cell outside" aria-hidden="true"></div>');
    const selected = byDay.get(calendarDay) || [];
    const selectedLabel = new Date(calendarDay+"T00:00:00").toLocaleDateString("en-IN",{weekday:"long",day:"numeric",month:"long"});
    const role=state.session.role;
    return `<div class="calendar-head"><div><div class="page-kicker">YOUR CREATIVE SCHEDULE</div><h2 class="section-serif-heading">Planner &amp; calendar</h2><p class="page-subcopy">Deadlines stay in sync with your workspace. Add private meetings, shoots and reminders.</p></div>
      <button type="button" class="primary-btn" id="calendar-add-btn">+ New event</button></div>
      <div class="calendar-toolbar"><div class="calendar-month"><button class="secondary-btn cal-arrow" type="button" id="calendar-prev" aria-label="Previous month" ${y===1900&&m===0?"disabled":""}>&lsaquo;</button><h3>${escapeHTML(monthName)}</h3><button class="secondary-btn cal-arrow" type="button" id="calendar-next" aria-label="Next month" ${y===2100&&m===11?"disabled":""}>&rsaquo;</button></div><button type="button" class="secondary-btn" id="calendar-today">Today</button></div>
      <div class="calendar-layout"><div><div class="calendar-grid">${["Mon","Tue","Wed","Thu","Fri","Sat","Sun"].map(d=>`<div class="calendar-weekday">${d}</div>`).join("")}${cells.join("")}</div>
        <div class="calendar-legend"><span><i class="calendar-dot personal"></i>Personal event</span><span><i class="calendar-dot campaign"></i>Campaign deadline</span>${role!=="collaborator"?'<span><i class="calendar-dot task"></i>Task due</span>':""}</div></div>
        <div class="calendar-agenda"><h3>${escapeHTML(selectedLabel)}</h3><p class="profile-note">${selected.length} scheduled ${selected.length===1?"item":"items"}</p>
        ${selected.map(e=>`<article class="agenda-item"><span class="calendar-chip ${e.kind}">${escapeHTML(e.category)}${e.status?" · "+escapeHTML(e.status):""}</span><strong>${escapeHTML(e.title)}</strong><span class="agenda-time">${e.time?escapeHTML(e.time):"All day"}</span>${e.notes?`<p>${escapeHTML(e.notes)}</p>`:""}
          ${e.editable?`<button type="button" class="mini-pill-btn calendar-edit" data-event-id="${escapeHTML(e.id)}">Edit event</button>`:`<button type="button" class="mini-pill-btn calendar-source" data-source="${e.kind}">View ${e.kind}</button>`}</article>`).join("") || '<p class="calendar-empty">No events on this day.</p>'}
        <button type="button" class="secondary-btn" id="calendar-add-day">+ Add to this day</button></div></div>`;
  }

  function renderCalendarPart() {
    const section=el("sec-calendar");
    if (!section) return;
    section.innerHTML=calendarBody();
    bindCalendarEvents();
  }

  function bindCalendarEvents() {
    const move=delta=>{
      calendarMonth=new Date(calendarMonth.getFullYear(),calendarMonth.getMonth()+delta,1);
      calendarDay=dateKey(calendarMonth);
      renderCalendarPart();
    };
    el("calendar-prev").onclick=()=>move(-1);
    el("calendar-next").onclick=()=>move(1);
    el("calendar-today").onclick=()=>{setCalendarDate(today());renderCalendarPart();};
    el("calendar-add-btn").onclick=()=>openEvent();
    el("calendar-add-day").onclick=()=>openEvent();
    document.querySelectorAll("[data-calendar-day]").forEach(b=>b.onclick=()=>{
      calendarDay=b.dataset.calendarDay;renderCalendarPart();
      document.querySelector('[data-calendar-day="'+calendarDay+'"]')?.focus({preventScroll:true});
    });
    document.querySelectorAll(".calendar-edit").forEach(b=>b.onclick=()=>{
      const e=state.calendar.find(x=>x.id===b.dataset.eventId&&x.editable);
      if(e) openEvent(e);
    });
    document.querySelectorAll(".calendar-source").forEach(b=>b.onclick=()=>{
      const role=state.session.role;
      const id=b.dataset.source==="task"?(role==="creator"?"sec-studio":"sec-member-team"):
        ({creator:"sec-collaborations",member:"sec-member-collabs",collaborator:"sec-brand-collabs"}[role]);
      el(id)?.scrollIntoView({behavior:"smooth",block:"start"});
    });
  }

  let editingEvent=null;
  function openEvent(event=null) {
    editingEvent=event;
    el("event-dialog-title").textContent=event?"Edit event":"New event";
    el("event-title").value=event?.title||"";
    el("event-date").value=event?.date||calendarDay||today();
    el("event-time").value=event?.time||"";
    el("event-category").value=event?.category||"Personal";
    el("event-notes").value=event?.notes||"";
    el("event-delete-btn").hidden=!event;
    el("event-dialog-status").textContent="";
    el("event-dialog").showModal();
  }

  function updateProfileChrome(account) {
    const initial=account.name.trim().charAt(0).toUpperCase();
    el("sidebar-avatar").textContent=initial;
    el("topbar-avatar-sm").textContent=initial;
    el("sidebar-username").textContent=account.name;
    el("sidebar-role-badge").textContent=ROLE_LABELS[account.role];
    el("locked-role-tag").textContent="Role: "+ROLE_LABELS[account.role];
    applyNicheTheme(account.niche);
  }

  function renderProfileEmail(){
    const u=state.session;if(!u)return;
    el("profile-email-state").textContent=u.email_verified?"Email verified":u.demo_account?"Demo account — not verified":"Email not verified";
    el("profile-email-description").textContent=u.email_verified?"Ownership of this mailbox was confirmed.":u.demo_account?"This account has a fictional address for local evaluation.":"Existing accounts can confirm their email without changing their login.";
    el("verify-existing-email-form").hidden=Boolean(u.email_verified||u.demo_account);
    el("verify-existing-email-form").style.display=(u.email_verified||u.demo_account)?"none":"";
    el("profile-email-code").value="";
  }
  function openProfile() {
    const u=state.session;
    if (!u) return;
    el("profile-avatar").textContent=u.name.trim().charAt(0).toUpperCase();
    el("profile-account-name").textContent=u.name;
    el("profile-account-meta").textContent=ROLE_LABELS[u.role];
    el("profile-name").value=u.name;
    el("profile-email").value=u.email;
    el("profile-niche").value=u.niche;
    el("profile-bio").value=u.bio||"";
    el("profile-proof-group").hidden=u.role==="member";
    el("profile-proof-label").textContent=u.role==="creator"?"Creator handle or channel URL":"Brand website";
    el("profile-proof").value=u.role_proof||"";
    el("profile-proof").required=false;
    el("password-form").reset();
    el("profile-dialog-status").textContent="";
    el("profile-email-status").textContent="";renderProfileEmail();
    el("profile-dialog").showModal();
  }

  function bindProfileCalendarForms() {
    el("open-profile-btn").onclick=openProfile;
    el("profile-close-btn").onclick=()=>{if(!busy)el("profile-dialog").close();};
    el("event-close-btn").onclick=()=>{if(!busy)el("event-dialog").close();};
    for(const id of ["profile-dialog","event-dialog"]) el(id).addEventListener("cancel",e=>{if(busy)e.preventDefault();});
    el("profile-dialog").addEventListener("close",()=>el("password-form").reset());
    el("profile-send-code").onclick=async()=>{
      if(busy||!state.session)return;
      busy=true;const account=state.session,button=el("profile-send-code");
      button.disabled=true;el("profile-email-status").textContent="Sending code…";
      try{
        const result=await api("/auth/email/account/send-code","POST",{});
        if(state.session===account){el("profile-email-status").textContent=result.message;el("profile-email-code").focus();}
      }catch(error){
        if(state.session===account){
          if(error.status===401){leaveWorkspace();authError("Session expired. Sign in again.");}
          else el("profile-email-status").textContent=error.message;
        }
      }finally{busy=false;button.disabled=false;}
    };
    el("verify-existing-email-form").onsubmit=async e=>{
      e.preventDefault();
      const code=val("profile-email-code");
      if(!/^[0-9]{6}$/.test(code)){el("profile-email-status").textContent="Enter a six-digit code.";return;}
      const ok=await mutate("/auth/email/account/verify","POST",{code},e.currentTarget.querySelector("button[type=submit]"));
      if(ok&&state.session){renderProfileEmail();el("profile-email-status").textContent="Email verified successfully.";}
      else if(el("profile-dialog").open)el("profile-email-status").textContent=el("profile-dialog-status").textContent||"Could not verify. Try again.";
    };
    el("profile-form").onsubmit=async e=>{
      e.preventDefault();
      const body={name:val("profile-name"),niche:val("profile-niche"),bio:el("profile-bio").value};
      const proof=val("profile-proof");
      if(state.session.role!=="member"&&proof!==String(state.session.role_proof||"")) body.role_proof=proof;
      el("profile-dialog-status").textContent="Saving profile…";
      if(await mutate("/auth/profile","PATCH",body,e.currentTarget.querySelector('[type="submit"]'),()=>el("profile-dialog").close())) return;
      if(el("profile-dialog-status").textContent==="Saving profile…")el("profile-dialog-status").textContent="Could not save. Please retry.";
    };
    el("password-form").onsubmit=async e=>{
      e.preventDefault();
      const body={current_password:el("password-current").value,new_password:el("password-new").value,password_confirm:el("password-confirm").value};
      if(body.new_password!==body.password_confirm){el("profile-dialog-status").textContent="Passwords do not match.";return;}
      el("profile-dialog-status").textContent="Changing password…";
      if(await mutate("/auth/password","POST",body,e.currentTarget.querySelector('[type="submit"]'),()=>el("password-form").reset()))
        el("profile-dialog-status").textContent="Password changed. Other sessions signed out.";
      else if(el("profile-dialog-status").textContent==="Changing password…")el("profile-dialog-status").textContent="Could not change password. Please retry.";
    };
    el("event-form").onsubmit=async e=>{
      e.preventDefault();
      const body={title:val("event-title"),date:val("event-date"),time:val("event-time")||null,category:val("event-category"),notes:el("event-notes").value};
      el("event-dialog-status").textContent="Saving event…";
      const path="/auth/calendar/events"+(editingEvent?"/"+encodeURIComponent(editingEvent.id):"");
      const ok=await mutate(path,editingEvent?"PUT":"POST",body,e.currentTarget.querySelector('[type="submit"]'),()=>{setCalendarDate(body.date);el("event-dialog").close();});
      if(!ok && el("event-dialog-status").textContent==="Saving event…")el("event-dialog-status").textContent="Could not save. Please retry.";
    };
    el("event-delete-btn").onclick=()=>{
      if(editingEvent&&confirm("Delete this calendar event?"))
        mutate("/auth/calendar/events/"+encodeURIComponent(editingEvent.id),"DELETE",undefined,el("event-delete-btn"),()=>el("event-dialog").close());
    };
    el("workspace-main").addEventListener("input",e=>{if(e.target.closest("form"))dirtyInline=true;});
    const autoSync=()=>{
      if(!state.session || busy || dirtyInline || document.hidden || el("profile-dialog").open || el("event-dialog").open || el("showcase-dialog").open || el("peer-dialog").open ||
         ["expense-modal","collab-modal","task-modal"].some(id=>el(id).style.display==="flex") ||
         /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName||""))return;
      refreshWorkspace(true);
    };
    setInterval(autoSync,15000);
    window.addEventListener("focus",autoSync);
    document.addEventListener("visibilitychange",autoSync);
  }

  function renderWorkspace() {
    const main = document.getElementById("workspace-main");
    const role = state.session.role;

    if (role === "creator") main.innerHTML = renderCreatorView();
    else if (role === "member") main.innerHTML = renderMemberView();
    else main.innerHTML = renderCollaboratorView();

    main.insertAdjacentHTML("afterbegin", '<div class="toolbar-row sync-toolbar"><button type="button" id="reload-data" class="secondary-btn">Refresh data</button><span id="data-sync-status" role="status">Synced just now</span></div>');
    main.insertAdjacentHTML("beforeend",'<section id="sec-calendar" class="section-block section-anchor calendar-section"></section>');
    dirtyInline=false;
    bindWorkspaceEvents();
    renderCalendarPart();
  }

  function bindWorkspaceEvents() {
    const sticky=el("sticky-note-input");
    if(sticky){
      sticky.addEventListener("input",()=>{
        stickyDraft=sticky.value;
        el("sticky-saved-indicator").textContent="Unsaved edits";
      });
      el("sticky-save-btn").onclick=()=>mutate("/auth/profile","PATCH",{sticky_note:sticky.value},el("sticky-save-btn"),()=>{stickyDraft=null;});
    }
    document.querySelectorAll(".camera-pill").forEach(pill=>pill.addEventListener("click",()=>mutate("/auth/profile","PATCH",{camera_view:pill.dataset.cam},pill)));
    document.querySelectorAll("[data-jump]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const target = document.getElementById(btn.dataset.jump);
        if (target) target.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    });

    el("reload-data").onclick = () => { if (!busy && (!dirtyInline || confirm("Refresh and discard unsaved form inputs?"))) refreshWorkspace(); };
    if(el("open-showcase-editor"))el("open-showcase-editor").onclick=openShowcaseEditor;
    if(el("preview-own-showcase"))el("preview-own-showcase").onclick=()=>loadPeer(state.session.id,true);
    document.querySelectorAll(".peer-profile-btn").forEach(btn=>btn.onclick=()=>loadPeer(btn.dataset.id));
    const visibility = el("discovery-visible");
    if (visibility) visibility.onchange = async () => {
      const previous = state.discovery.visible;
      if (!await mutate("/auth/matches/visibility","PATCH",{visible:visibility.checked},visibility)) visibility.checked=previous;
    };
    document.querySelectorAll(".match-request-btn").forEach(btn => btn.onclick=()=>mutate("/auth/matches/requests","POST",{target_id:btn.dataset.id},btn));
    document.querySelectorAll(".match-decide-btn").forEach(btn => btn.onclick=()=>mutate("/auth/matches/requests/"+encodeURIComponent(btn.dataset.id),"PATCH",{status:btn.dataset.decision},btn));
    document.querySelectorAll(".match-remove-btn").forEach(btn => btn.onclick=()=>{if(confirm("Remove this connection request or connection?")) mutate("/auth/matches/requests/"+encodeURIComponent(btn.dataset.id),"DELETE",undefined,btn);});

    document.querySelectorAll(".toggle-collab-status-btn").forEach(btn => btn.onclick = () => {
      const c = state.collaborations.find(x => x.id === btn.dataset.id);
      if (c) mutate(endpoint("collaborations",c.id),"PUT",campaignBody(c,{status:c.status === "Completed" ? "In progress" : "Completed"}),btn);
    });
    document.querySelectorAll(".mark-paid-btn").forEach(btn => btn.onclick = () => {
      const c = state.collaborations.find(x => x.id === btn.dataset.id);
      if (!c) return;
      const raw = prompt("Total received so far (INR), including previous payments:",String(c.fee));
      if (raw === null) return;
      const received = Number(raw);
      if (!raw.trim() || !Number.isInteger(received) || received < 0 || received > c.fee) return showToast("Enter a whole amount between 0 and agreed fee.");
      mutate(endpoint("collaborations",c.id)+"/payout","PATCH",{received},btn);
    });
    document.querySelectorAll(".creator-task-check").forEach(chk => chk.onchange = async () => {
      const t = state.tasks.find(x => x.id === chk.dataset.id);
      if (t && !await mutate(endpoint("tasks",t.id)+"/status","PATCH",{done:chk.checked},chk)) chk.checked = t.done;
    });
    const onClick = (id, fn) => { if (el(id)) el(id).onclick = fn; };
    onClick("open-task-modal-btn", () => openTask());
    onClick("open-expense-modal-btn", () => openExpense());
    onClick("open-collab-modal-btn", () => openCampaign());
    document.querySelectorAll(".edit-campaign-btn").forEach(b => b.onclick = () => openCampaign(state.collaborations.find(c => c.id === b.dataset.id)));
    document.querySelectorAll(".edit-task-btn").forEach(b => b.onclick = () => openTask(state.tasks.find(t => t.id === b.dataset.id)));
    const deleteButtons = (selector,type,label) => document.querySelectorAll(selector).forEach(b => b.onclick = () => {
      if (confirm("Delete this " + label + "?")) mutate(endpoint(type,b.dataset.id),"DELETE",undefined,b);
    });
    deleteButtons(".delete-campaign-btn","collaborations","campaign");
    deleteButtons(".delete-task-btn","tasks","task");
    deleteButtons(".remove-member-btn","members","membership");
    deleteButtons(".delete-time-btn","timeLogs","time log");
    if (el("add-member-form")) el("add-member-form").onsubmit = e => {
      e.preventDefault();
      mutate(routes.members,"POST",{member_email:val("member-email-input")},e.currentTarget.querySelector('[type="submit"]'));
    };
    let editingLog = null;
    if (el("time-log-form")) {
      el("time-log-form").onsubmit = e => {
        e.preventDefault();
        const body = {collaboration_id:val("time-campaign"),activity:val("time-activity"),date:val("time-date"),hours:Number(val("time-hours"))};
        if (body.activity.length < 3 || !body.date || !(body.hours > 0 && body.hours <= 24)) return showToast("Enter a valid activity, date and hours (0–24).");
        mutate(endpoint("timeLogs",editingLog?.id),editingLog ? "PUT":"POST",body,el("time-submit"));
      };
      el("time-cancel").onclick = () => renderWorkspace();
      document.querySelectorAll(".edit-time-btn").forEach(b => b.onclick = () => {
        editingLog = state.timeLogs.find(t => t.id === b.dataset.id);
        if (!editingLog) return;
        el("time-campaign").innerHTML = state.collaborations.filter(c => c.owner_id === editingLog.owner_id).map(c => `<option value="${escapeHTML(c.id)}">${escapeHTML(c.brand)}</option>`).join("");
        el("time-campaign").value = editingLog.collaboration_id;
        el("time-activity").value = editingLog.activity;
        el("time-date").value = editingLog.date;
        el("time-hours").value = editingLog.hours;
        el("time-submit").textContent = "Save time log";
        el("time-cancel").hidden = false;
        el("time-log-form").scrollIntoView({behavior:"smooth"});
      });
    }

    renderExpenseTableRows();
    ["expense-search", "expense-collab-filter", "expense-cat-filter"].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.addEventListener("input", renderExpenseTableRows);
      if (el) el.addEventListener("change", renderExpenseTableRows);
    });

    const exportBtn = document.getElementById("export-expenses-btn");
    if (exportBtn) {
      exportBtn.addEventListener("click", () => {
        const headers = ["Description", "Category", "Collaboration", "Date", "Amount_INR"];
        const rows = state.expenses.map((e) =>
          [e.desc, e.category, e.collab, e.date, e.amount]
            .map(v => { const x = String(v); return `"${(/^[=+@\-\t\r\n]/.test(x) ? "'" + x : x).replaceAll('"', '""')}"`; })
            .join(",")
        );
        const csv = [headers.join(","), ...rows].join("\n");
        const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = "creator-innovia-money-diary.csv";
        a.click();
        URL.revokeObjectURL(url);
        showToast("Downloaded Money Diary CSV report.");
      });
    }

    const select = el("focus-collab-select");
    if (select) {
      select.disabled = timerRunning;
      select.onchange = () => { focusCampaign = select.value; timerSeconds = 1500; renderWorkspace(); };
    }
    const startTimerBtn = el("focus-start-btn");
    if (startTimerBtn) startTimerBtn.onclick = () => {
      if (!focusCampaign) return showToast("No accessible campaign.");
      if (timerRunning) {
        clearInterval(timerInterval); timerRunning = false;
        renderWorkspace();
      } else {
        timerRunning = true; renderWorkspace();
        timerInterval = setInterval(() => {
          timerSeconds--;
          const disp = el("focus-timer-display");
          if (disp) disp.textContent = String(Math.floor(Math.max(0,timerSeconds)/60)).padStart(2,"0")+":"+String(Math.max(0,timerSeconds)%60).padStart(2,"0");
          if (timerSeconds <= 0) {
            clearInterval(timerInterval); timerRunning = false; timerSeconds = 1500;
            logFocusSession().then(() => { if (state.session?.role === "member" && el("focus-timer-display")) renderWorkspace(); });
          }
        },1000);
      }
    };
    if (el("focus-log-btn")) el("focus-log-btn").onclick = () => {
      if (timerRunning) return showToast("Pause your timer before logging manually.");
      logFocusSession();
    };
    if (el("brief-campaign-select")) el("brief-campaign-select").onchange = e => {
      selectedCampaign = e.target.value; renderWorkspace();
    };
    const briefForm = el("brief-update-form");
    if (briefForm) briefForm.onsubmit = e => {
      e.preventDefault();
      const body = {tagline:val("brief-tagline-input"), dueDate:val("brief-due-input"), briefNotes:val("brief-notes-input")};
      let ok = true;
      if (!setFieldError("brief-tagline-input","err-brief-tagline",body.tagline.length < 3 || body.tagline.length > 300 ? "Enter 3–300 characters." : "")) ok = false;
      if (!setFieldError("brief-due-input","err-brief-due",body.dueDate ? "" : "Select a date.")) ok = false;
      if (!setFieldError("brief-notes-input","err-brief-notes",body.briefNotes.length < 6 || body.briefNotes.length > 2000 ? "Enter 6–2000 characters." : "")) ok = false;
      if (ok) mutate(endpoint("collaborations",selectedCampaign)+"/brief","PATCH",body,briefForm.querySelector('[type="submit"]'));
    };
  }

  async function logFocusSession() {
    if (!focusCampaign || state.session?.role !== "member") { showToast("Select an accessible campaign first."); return false; }
    return mutate(routes.timeLogs,"POST", {collaboration_id:focusCampaign,activity:"Focused creative session",date:today(),hours:0.42},el("focus-log-btn"));
  }

  function syncAuthTabs() {
    const isSignup = authMode === "signup";
    document.getElementById("tab-signin").classList.toggle("active", !isSignup);
    document.getElementById("tab-signin").setAttribute("aria-selected", String(!isSignup));
    document.getElementById("tab-signup").classList.toggle("active", isSignup);
    document.getElementById("tab-signup").setAttribute("aria-selected", String(isSignup));
    document.getElementById("signup-confirm-row").style.display = isSignup ? "flex" : "none";
    document.getElementById("signup-profile-row").style.display = isSignup ? "" : "none";
    document.getElementById("signup-niche-row").style.display = isSignup ? "" : "none";
    document.getElementById("auth-password").autocomplete = isSignup ? "new-password" : "current-password";
    el("auth-password").placeholder = isSignup ? "At least 15 characters" : "Enter your registered password";
    el("signup-email-code-row").style.display = isSignup ? "" : "none";
    el("signup-invite-help").style.display = isSignup && el("auth-role").value === "member" ? "" : "none";
    el("password-meter").style.display = isSignup ? "" : "none";
    resetSignupCode();
    el("auth-role-proof").value = "";
    el("auth-password").value = "";
    el("auth-password-confirm").value = "";
    el("auth-password").type = "password";
    el("auth-password-confirm").type = "password";
    el("toggle-pw").textContent = "Show";
    el("pw-bar-fill").style.width = "0%";
    el("pw-strength-label").textContent = "Enter password";
    authError();
    ["name", "role-proof", "email", "password", "password-confirm", "email-code"].forEach(field => {
      setFieldError("auth-" + field, "err-" + field, "");
    });
    document.getElementById("auth-submit-btn").querySelector("span").textContent = isSignup
      ? "Create & Enter Creative Space"
      : "Enter Creative Space";
  }

  function init() {
    bindProfileCalendarForms();
    bindShowcaseForms();
    // Keep the existing index.html and CSS: extend its modal fields in place.
    const ownerInput = el("task-owner-input");
    const ownerSelect = document.createElement("select");
    ownerSelect.id = ownerInput.id;
    ownerInput.replaceWith(ownerSelect);
    el("task-due-input").type = "date";
    document.querySelector('label[for="task-due-input"]').textContent = "Due date";
    el("collab-fee").max = "10000000";
    el("exp-amount").step = "1";
    el("collab-fee").step = "1";
    const newFields = document.createElement("div");
    newFields.innerHTML = `<div class="field-group"><label for="collab-email">Registered collaborator email (optional)</label><input id="collab-email" type="email" maxlength="254" /></div>
      <div class="form-row"><div class="field-group"><label for="collab-platform">Platform</label><input id="collab-platform" maxlength="60" /></div>
      <div class="field-group"><label for="collab-status">Status</label><select id="collab-status"><option>Planned</option><option>In progress</option><option>Completed</option></select></div></div>
      <div class="field-group"><label for="collab-notes">Brief notes</label><textarea id="collab-notes" maxlength="2000" rows="2"></textarea></div>`;
    const footer = el("collab-form").querySelector('button[type="submit"]').parentElement;
    footer.before(newFields);

    el("topbar-date").textContent = new Intl.DateTimeFormat("en-IN",{weekday:"long",day:"numeric",month:"long"}).format(new Date());

    document.getElementById("tab-signin").addEventListener("click", () => {
      if (authBusy) return;
      authMode = "signin";
      syncAuthTabs();
    });

    document.getElementById("tab-signup").addEventListener("click", () => {
      if (authBusy) return;
      authMode = "signup";
      syncAuthTabs();
    });

    document.querySelectorAll(".role-select-card").forEach((card) => {
      card.addEventListener("click", () => { if (!authBusy) selectRole(card.dataset.role); });
    });

    document.querySelectorAll(".niche-pill").forEach((pill) => {
      pill.addEventListener("click", () => { if (!authBusy) applyNicheTheme(pill.dataset.niche); });
    });


    document.getElementById("toggle-pw").addEventListener("click", (e) => {
      const pw = document.getElementById("auth-password");
      const isText = pw.type === "text";
      pw.type = isText ? "password" : "text";
      el("auth-password-confirm").type = pw.type;
      e.target.textContent = isText ? "Show" : "Hide";
    });

    document.getElementById("auth-password").addEventListener("input", () => {
      const pw = document.getElementById("auth-password").value;
      const email = document.getElementById("auth-email").value;
      const st = evaluatePasswordStrength(pw, email);
      document.getElementById("pw-bar-fill").style.width = st.score + "%";
      document.getElementById("pw-bar-fill").style.backgroundColor = st.color;
      document.getElementById("pw-strength-label").textContent = st.text;
    });

    const submitBtn = document.getElementById("auth-submit-btn");
    let authBusy = true; // Wait for the initial server session check.
    submitBtn.disabled = true;
    el("auth-status").textContent = "Checking your session…";
    el("auth-email").addEventListener("input", resetSignupCode);
    setInterval(refreshEmailButton,1000);
    el("send-email-code").onclick=async()=>{
      if(authBusy||authMode!=="signup"||sendingSignupCode)return;
      const email=val("auth-email").toLowerCase(),role=el("auth-role").value,key=signupEmailKey();
      if(!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)){
        setFieldError("auth-email","err-email","Enter your valid email address first.");return;
      }
      if(role==="collaborator"&&FREE_DOMAINS.includes(email.split("@")[1])){
        setFieldError("auth-email","err-email","Enter an official brand email.");return;
      }
      setFieldError("auth-email","err-email","");authError();
      authBusy=true;sendingSignupCode=true;submitBtn.disabled=true;refreshEmailButton();
      el("email-code-status").textContent="Sending your verification email…";
      try{
        const result=await api("/auth/email/send-code","POST",{email,role});
        emailCooldowns.set(key,Date.now()+result.resend_after*1000);
        if(signupEmailKey()===key){
          el("email-code-status").textContent=result.message;
          el("auth-email-code").focus();
        }
      }catch(error){
        if(error.status===429)emailCooldowns.set(key,Date.now()+60000);
        if(signupEmailKey()===key)el("email-code-status").textContent=error.message;
      }finally{authBusy=false;sendingSignupCode=false;submitBtn.disabled=false;refreshEmailButton();}
    };
    document.getElementById("auth-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      if (authBusy) return;
      authError();
      if (!validateAuthForm()) { authError("Please correct the highlighted fields."); document.querySelector("#auth-form .invalid")?.focus(); return; }
      const signup = authMode === "signup";
      const value = id => document.getElementById(id).value;
      const body = {
        role: value("auth-role"),
        email: value("auth-email").trim(),
        password: value("auth-password"),
      };
      if (signup) Object.assign(body, {
        name: value("auth-name").trim(),
        niche: value("auth-niche"),
        role_proof: value("auth-role-proof").trim(),
        password_confirm: value("auth-password-confirm"),
        email_code:value("auth-email-code").trim()
      });
      authBusy = true;
      submitBtn.disabled = true;
      el("auth-status").textContent = signup ? "Creating your account…" : "Signing in…";
      try {
        const result = await api(signup ? "/auth/register" : "/auth/login", "POST", body);
        document.getElementById("auth-password").value = "";
        document.getElementById("auth-password-confirm").value = "";
        document.getElementById("auth-role-proof").value = "";
        resetSignupCode();
        await enterWorkspace(result.user);
        if (state.session) showToast(result.message);
      } catch (error) {
        authError(error.message);
        showToast(error.message);
      } finally {
        authBusy = false;
        submitBtn.disabled = false;
        el("auth-status").textContent = "";
      }
    });

    document.getElementById("sign-out-btn").addEventListener("click", async (event) => {
      const button = event.currentTarget;
      if (busy) return showToast("Wait for the current change to finish.");
      button.disabled = true;
      try {
        await api("/auth/logout", "POST");
        leaveWorkspace();
        showToast("Signed out successfully.");
      } catch (error) {
        showToast("Sign-out failed: " + error.message + " Please retry.");
      } finally {
        button.disabled = false;
      }
    });

    document.getElementById("open-sidebar-btn").addEventListener("click", () => {
      document.getElementById("sidebar").classList.add("open");
      document.getElementById("sidebar-backdrop").classList.add("open");
    });

    const closeSidebar = () => {
      document.getElementById("sidebar").classList.remove("open");
      document.getElementById("sidebar-backdrop").classList.remove("open");
    };
    document.getElementById("close-sidebar-btn").addEventListener("click", closeSidebar);
    document.getElementById("sidebar-backdrop").addEventListener("click", closeSidebar);

    document.getElementById("close-expense-modal").addEventListener("click", () => {
      document.getElementById("expense-modal").style.display = "none";
    });
    document.getElementById("cancel-expense-btn").addEventListener("click", () => {
      document.getElementById("expense-modal").style.display = "none";
    });

    document.getElementById("expense-form").addEventListener("submit", (e) => {
      e.preventDefault();
      const desc = document.getElementById("exp-desc").value.trim();
      const selected=el("exp-collab").value;
      const linked=state.collaborations.find(c=>c.id===selected);
      const collab=linked?.brand||(selected==="__historical__"?editExpense?.collab:"");
      const category = document.getElementById("exp-category").value;
      const amountRaw = Number(document.getElementById("exp-amount").value);
      const date = document.getElementById("exp-date").value;

      let ok = true;
      if (desc.length < 3 || desc.length > 200) {
        ok = setFieldError("exp-desc", "err-exp-desc", "Enter a description (3–200 characters).") && ok;
      } else {
        setFieldError("exp-desc", "err-exp-desc", "");
      }

      if (!Number.isInteger(amountRaw) || amountRaw < 1 || amountRaw > 5000000) {
        ok = setFieldError("exp-amount", "err-exp-amount", "Enter a valid amount between 1 and 50,00,000.") && ok;
      } else {
        setFieldError("exp-amount", "err-exp-amount", "");
      }

      if (!date) {
        ok = setFieldError("exp-date", "err-exp-date", "Please pick a valid expense date.") && ok;
      } else {
        setFieldError("exp-date", "err-exp-date", "");
      }

      if (!ok) return;

      if (!collab) return showToast("Select a collaboration.");
      mutate(endpoint("expenses",editExpense?.id),editExpense ? "PUT":"POST",
        {desc,collab,category,amount:amountRaw,date,collaboration_id:linked?.id||null},e.currentTarget.querySelector('[type="submit"]'),
        () => {el("expense-modal").style.display = "none";});
    });

    document.getElementById("close-collab-modal").addEventListener("click", () => {
      document.getElementById("collab-modal").style.display = "none";
    });
    document.getElementById("cancel-collab-btn").addEventListener("click", () => {
      document.getElementById("collab-modal").style.display = "none";
    });

    document.getElementById("collab-form").addEventListener("submit", (e) => {
      e.preventDefault();
      const brand = document.getElementById("collab-brand").value.trim();
      const tagline = document.getElementById("collab-tagline").value.trim();
      const fee = Number(document.getElementById("collab-fee").value);
      const dueDate = document.getElementById("collab-due").value;

      let ok = true;
      if (brand.length < 2 || brand.length > 100) {
        ok = setFieldError("collab-brand", "err-collab-brand", "Enter a brand name.") && ok;
      } else {
        setFieldError("collab-brand", "err-collab-brand", "");
      }

      if (tagline.length < 3 || tagline.length > 300) {
        ok = setFieldError("collab-tagline", "err-collab-tagline", "Enter a short campaign angle.") && ok;
      } else {
        setFieldError("collab-tagline", "err-collab-tagline", "");
      }

      if (!Number.isInteger(fee) || fee < 1000 || fee > 10000000) {
        ok = setFieldError("collab-fee", "err-collab-fee", "Enter a whole fee from 1,000 to 1,00,00,000 INR.") && ok;
      } else {
        setFieldError("collab-fee", "err-collab-fee", "");
      }

      if (!dueDate) {
        ok = setFieldError("collab-due", "err-collab-due", "Pick a delivery date.") && ok;
      } else {
        setFieldError("collab-due", "err-collab-due", "");
      }

      if (!ok) return;

      const body = {brand,tagline,fee,dueDate, platform:val("collab-platform"),
        status:val("collab-status"),received:editCampaign?.received || 0,
        briefNotes:val("collab-notes"),collaborator_email:val("collab-email") || null};
      if (body.platform.length < 2 || body.platform.length > 60 || body.briefNotes.length > 2000 || body.received > fee) return showToast("Check platform and agreed fee (cannot be less than received).");
      mutate(endpoint("collaborations",editCampaign?.id),editCampaign ? "PUT":"POST",body,
        e.currentTarget.querySelector('[type="submit"]'),() => {el("collab-modal").style.display="none";});
    });

    document.getElementById("close-task-modal").addEventListener("click", () => {
      document.getElementById("task-modal").style.display = "none";
    });
    document.getElementById("cancel-task-btn").addEventListener("click", () => {
      document.getElementById("task-modal").style.display = "none";
    });

    document.getElementById("task-form").addEventListener("submit", (e) => {
      e.preventDefault();
      const title = document.getElementById("task-title-input").value.trim();
      const collaboration_id = val("task-collab-select");
      const stage = val("task-stage-select");
      const assignee_email = val("task-owner-input") || null;
      const due_date = val("task-due-input");
      if (title.length < 3 || title.length > 200) {
        setFieldError("task-title-input","err-task-title","Enter a task title (3–200 characters)."); return;
      }
      setFieldError("task-title-input","err-task-title","");
      if (!collaboration_id || !due_date || assignee_email === "__choose__") return showToast("Select a collaboration, assignee and due date.");
      mutate(endpoint("tasks",editTask?.id),editTask ? "PUT":"POST",
        {title,collaboration_id,stage,assignee_email,due_date,done:editTask?.done || false},
        e.currentTarget.querySelector('[type="submit"]'),() => {el("task-modal").style.display="none";});
    });

    selectRole("creator");
    applyNicheTheme("lifestyle");

    syncAuthTabs();
    api("/auth/me").then(result => enterWorkspace(result.user)).catch(error => {
      if (error.status !== 401) authError(error.message);
    }).finally(() => {
      authBusy = false;
      submitBtn.disabled = false;
      el("auth-status").textContent = "";
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
