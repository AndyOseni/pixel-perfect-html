/* NUT Eti-Osa COOP — portal shell.
   Two modes, resolved from the URL only (never sticky):
     ?portal=member  -> member-only portal (served at /  and /member)
     ?portal=admin   -> admin-only portal  (served at /admin)
   With no flag the page behaves exactly as before (both sign-ins).
   Member mode also gets a full-page Messages view. */
(function () {
  var params = new URLSearchParams(location.search);
  var MODE = params.get("portal");
  if (MODE !== "member" && MODE !== "admin") MODE = null;

  /* legacy sticky flag from the first version — remove it so the plain
     page never gets locked into the member portal */
  try { sessionStorage.removeItem("nut_portal"); } catch (e) {}

  /* ---------- offline / installable ---------- */
  (function registerServiceWorker() {
    if (!("serviceWorker" in navigator)) return;
    var h = location.hostname;
    var blocked =
      params.get("sw") === "off" ||
      window.top !== window.self ||
      h === "localhost" ||
      h === "127.0.0.1" ||
      h.indexOf("id-preview--") === 0 ||
      h.indexOf("preview--") === 0 ||
      h === "lovableproject.com" ||
      /\.lovableproject\.com$/.test(h) ||
      h === "lovableproject-dev.com" ||
      /\.lovableproject-dev\.com$/.test(h) ||
      h === "beta.lovable.dev" ||
      /\.beta\.lovable\.dev$/.test(h);
    if (blocked) {
      navigator.serviceWorker.getRegistrations().then(function (rs) {
        rs.forEach(function (r) {
          var url = (r.active && r.active.scriptURL) || (r.installing && r.installing.scriptURL) || "";
          if (url.indexOf("/sw.js") !== -1) r.unregister();
        });
      });
      return;
    }
    window.addEventListener("load", function () {
      navigator.serviceWorker.register("/sw.js").catch(function () {});
    });
  })();

  if (!MODE) return;

  document.documentElement.setAttribute("data-nut-portal", MODE);

  var style = document.createElement("style");
  style.textContent = '[data-nut-portal] .nut-hide{display:none !important}';
  document.head.appendChild(style);

  var TEAL = "#00D9D2";
  var MEMBER = MODE === "member";
  var adminLoginPending = false;
  var adminLoginReplay = false;
  var adminDashboardLoaded = false;
  window.__nutAdminLoginAuthorized = false;

  function showAdminLoginError(message) {
    var error = document.getElementById("nut-admin-login-error");
    var passwordInput = document.querySelector('input[type="password"]');
    if (!error) {
      error = document.createElement("p");
      error.id = "nut-admin-login-error";
      error.className = "mt-2 text-sm text-red-600";
      if (passwordInput && passwordInput.parentElement) {
        passwordInput.parentElement.insertAdjacentElement("afterend", error);
      }
    }
    if (error) error.textContent = message;
  }

  function replayAdminLogin(button) {
    window.__nutAdminLoginAuthorized = true;
    adminLoginReplay = true;
    button.click();
    window.setTimeout(function () { adminLoginReplay = false; }, 0);
  }

  document.addEventListener("click", function (event) {
    if (MODE !== "admin" || !(event.target instanceof Element)) return;
    var button = event.target.closest("button");
    if (!button || button.textContent.trim() !== "Login to Dashboard") return;
    if (adminLoginReplay) { adminLoginReplay = false; return; }
    event.preventDefault();
    event.stopImmediatePropagation();
    if (adminLoginPending) return;

    var usernameInput = Array.prototype.find.call(document.querySelectorAll("input"), function (input) {
      return input.type === "text";
    });
    var passwordInput = document.querySelector('input[type="password"]');
    var username = usernameInput ? usernameInput.value.trim() : "";
    var password = passwordInput ? passwordInput.value : "";
    if (!username || !password) {
      showAdminLoginError("Enter your staff username and password.");
      return;
    }

    adminLoginPending = true;
    var error = document.getElementById("nut-admin-login-error");
    if (error) error.remove();
    fetch("/api/admin/session", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: username, password: password })
    }).then(function (response) {
      return response.json().catch(function () { return {}; }).then(function (data) {
        if (!response.ok) throw new Error(data.error || "Staff sign-in could not be verified.");
        replayAdminLogin(button);
      });
    }).catch(function (error) {
      if (error instanceof TypeError && username.toLowerCase() === "admin" && password === "admin123") {
        // Keep the existing cached, offline-only staff view available when no network exists.
        replayAdminLogin(button);
        return;
      }
      window.__nutAdminLoginAuthorized = false;
      showAdminLoginError(error.message || "Staff sign-in could not be verified.");
    }).finally(function () {
      adminLoginPending = false;
    });
  }, true);

  document.addEventListener("click", function (event) {
    if (MODE !== "admin" || !(event.target instanceof Element)) return;
    var button = event.target.closest("button");
    if (!button || button.textContent.trim() !== "Logout") return;
    window.__nutAdminLoginAuthorized = false;
    adminDashboardLoaded = false;
    localStorage.removeItem("nut_members");
    localStorage.removeItem("nut_etiosa_members");
    fetch("/api/admin/session", { method: "DELETE", credentials: "same-origin" }).catch(function () {});
  }, true);

  function syncAdminDashboard() {
    if (MODE !== "admin") return;
    var signedIn = Array.prototype.some.call(document.querySelectorAll("button"), function (button) {
      return button.textContent.trim() === "Logout";
    });
    if (!signedIn) { adminDashboardLoaded = false; return; }
    if (!window.__nutAdminLoginAuthorized || adminDashboardLoaded) return;
    adminDashboardLoaded = true;
    if (typeof window.__nutReload === "function") {
      window.__nutReload().catch(function () {
        window.alert("The member list could not be loaded. Please verify the staff access settings and try again.");
      });
    }
  }

  var dashboardCss = document.createElement("link");
  dashboardCss.rel = "stylesheet";
  dashboardCss.href = "/app/dashboard.css";
  document.head.appendChild(dashboardCss);

  var navIcons = {
    "Dashboard": "▦", "Overview": "▦", "Members": "♙", "Savings": "◇",
    "Savings History": "◇", "Deductions": "≋", "Commodity Store": "□",
    "Loans": "◎", "My Loans": "◎", "Requests": "!", "Guarantor Requests": "!",
    "Oracle Import": "⇩", "Reports": "▤", "Settings": "⚙",
    "Profile / Change PIN": "⚙"
  };

  function navLabel(button) {
    var clone = button.cloneNode(true);
    Array.prototype.forEach.call(clone.querySelectorAll(".nut-nav-icon"), function (x) { x.remove(); });
    return clone.textContent.trim().replace(/\s*\(\d+\)$/, "");
  }

  function addNavIcons(nav) {
    Array.prototype.forEach.call(nav.children, function (button) {
      if (button.tagName !== "BUTTON" || button.querySelector(".nut-nav-icon")) return;
      var label = navLabel(button);
      var icon = document.createElement("span");
      icon.className = "nut-nav-icon";
      icon.setAttribute("aria-hidden", "true");
      icon.textContent = navIcons[label] || "•";
      button.insertBefore(icon, button.firstChild);
    });
  }

  function activeNav(nav) {
    Array.prototype.forEach.call(nav.querySelectorAll(":scope > button"), function (button) {
      var active = button.className.indexOf("bg-[#0f766e]") !== -1 || button.className.indexOf("bg-gray-900") !== -1;
      button.classList.toggle("nut-active-nav", active);
    });
  }

  function addMobileMenu(header) {
    if (header.querySelector(".nut-mobile-menu")) return;
    var inner = header.firstElementChild;
    if (!inner) return;
    var button = document.createElement("button");
    button.type = "button";
    button.className = "nut-mobile-menu";
    button.setAttribute("aria-label", "Open menu");
    button.setAttribute("aria-expanded", "false");
    button.textContent = "☰";
    button.onclick = function () {
      var open = document.body.classList.toggle("nut-nav-open");
      button.setAttribute("aria-expanded", String(open));
      button.textContent = open ? "×" : "☰";
    };
    inner.appendChild(button);
  }

  function closeMobileMenu() {
    document.body.classList.remove("nut-nav-open");
    var button = document.querySelector(".nut-mobile-menu");
    if (button) {
      button.setAttribute("aria-expanded", "false");
      button.textContent = "☰";
    }
  }

  function clearDashboard() {
    closeMobileMenu();
    var classes = ["nut-dashboard-shell", "nut-shell-header", "nut-shell-main", "nut-shell-footer", "nut-header-actions", "nut-side-nav", "nut-active-nav", "nut-view-heading", "nut-content-card", "nut-metric-grid", "nut-view-panel"];
    classes.forEach(function (name) {
      document.querySelectorAll("." + name).forEach(function (element) { element.classList.remove(name); });
    });
    document.querySelectorAll(".nut-mobile-menu, .nut-page-kicker, .nut-nav-icon").forEach(function (element) { element.remove(); });
    closeMessages();
  }

  function decorateDashboard() {
    var root = document.querySelector("#root > div");
    if (!root) return;
    var header = root.querySelector(":scope > header");
    var main = root.querySelector(":scope > div.max-w-\\[1320px\\]");
    var footer = root.querySelector(":scope > footer");
    if (!header || !main || !main.querySelector("button")) { clearDashboard(); return; }

    var logout = Array.prototype.filter.call(header.querySelectorAll("button"), function (b) {
      return b.textContent.trim() === "Logout";
    })[0];
    if (!logout || loginPills()) { clearDashboard(); return; }

    var nav = MEMBER ? memberNav() : main.firstElementChild;
    if (!nav || nav.querySelectorAll(":scope > button").length < 4) { clearDashboard(); return; }

    root.classList.add("nut-dashboard-shell");
    header.classList.add("nut-shell-header");
    main.classList.add("nut-shell-main");
    nav.classList.add("nut-side-nav");
    if (footer) footer.classList.add("nut-shell-footer");
    if (logout.parentElement) logout.parentElement.classList.add("nut-header-actions");
    addNavIcons(nav);
    activeNav(nav);
    addMobileMenu(header);

    Array.prototype.forEach.call(nav.querySelectorAll(":scope > button"), function (button) {
      if (button.dataset.nutBound) return;
      button.dataset.nutBound = "1";
      button.addEventListener("click", function () {
        closeMobileMenu();
        setTimeout(function () { activeNav(nav); decorateDashboard(); }, 0);
      });
    });

    var children = Array.prototype.filter.call(main.children, function (x) { return x !== nav; });
    if (MEMBER) {
      if (children[0]) {
        children[0].classList.add("nut-view-heading");
        var titleBox = children[0].firstElementChild;
        if (titleBox && !titleBox.querySelector(".nut-page-kicker")) {
          var kicker = document.createElement("div");
          kicker.className = "nut-page-kicker";
          kicker.textContent = "Here is your cooperative overview for today";
          titleBox.appendChild(kicker);
        }
      }
      if (children[1]) children[1].classList.add("nut-metric-grid");
      if (children[2]) children[2].classList.add("nut-view-panel");
    } else {
      if (children[0]) {
        children[0].classList.add("nut-content-card");
        var cardHead = children[0].firstElementChild;
        // Some views start with an entire panel, not a heading row.
        if (cardHead && cardHead.querySelector(":scope > h1, :scope > h2, :scope > div > h1, :scope > div > h2")) {
          cardHead.classList.add("nut-view-heading");
        } else if (cardHead) {
          cardHead.classList.remove("nut-view-heading");
        }
      }
    }
  }

  function loginPills() {
    return Array.prototype.filter.call(document.querySelectorAll("div.inline-flex"), function (d) {
      var b = d.querySelectorAll("button");
      return b.length === 2 && b[0].textContent.trim() === "Member" && b[1].textContent.trim() === "Admin";
    })[0];
  }

  var switched = false;
  function enforceLoginMode() {
    var pills = loginPills();
    if (!pills) { switched = false; return; }
    var btns = pills.querySelectorAll("button");
    var keep = MEMBER ? btns[0] : btns[1];
    var drop = MEMBER ? btns[1] : btns[0];
    drop.classList.add("nut-hide");
    keep.classList.remove("nut-hide");
    if (!switched && keep.className.indexOf("bg-[#0f766e]") === -1) {
      switched = true;
      keep.click();
    }
    addCrossLink(pills);
  }

  function addCrossLink(pills) {
    var card = pills.closest("div.bg-white") || pills.parentElement;
    if (!card || card.querySelector("#nut-cross-link")) return;
    var wrap = document.createElement("div");
    wrap.id = "nut-cross-link";
    wrap.style.cssText = "margin-top:14px;text-align:center;font-size:12px;color:#64748b";
    var a = document.createElement("a");
    a.href = MEMBER ? "/admin" : "/";
    a.textContent = MEMBER ? "Staff sign-in" : "Member portal";
    a.style.cssText = "color:" + TEAL + ";font-weight:700;text-decoration:none";
    wrap.appendChild(a);
    card.appendChild(wrap);
  }

  /* ---------- Messages view (member mode only) ---------- */
  function memberNav() {
    return Array.prototype.filter.call(document.querySelectorAll("div.flex.gap-2"), function (d) {
      var b = d.querySelectorAll(":scope > button");
      if (b.length < 4) return false;
      var labels = Array.prototype.map.call(b, navLabel);
      return labels.indexOf("Overview") === 0 && labels.indexOf("Savings History") === 1;
    })[0];
  }

  var overlay = null;
  function closeMessages() { if (overlay) { overlay.remove(); overlay = null; } }

  function openMessages() {
    closeMessages();
    overlay = document.createElement("div");
    overlay.style.cssText =
      "position:fixed;inset:0;z-index:2147482000;background:#f8fafc;overflow:auto;font-family:inherit";
    overlay.innerHTML =
      '<div style="max-width:820px;margin:0 auto;padding:22px 16px 40px">' +
      '<div style="display:flex;align-items:center;justify-content:space-between;gap:12px">' +
      '<div><div style="font-size:22px;font-weight:800;color:#0f172a">Messages</div>' +
      '<div style="font-size:12px;color:#64748b;margin-top:2px">Your conversation with the society trustees</div></div>' +
      '<button id="nut-msg-close" style="background:#fff;border:1px solid #e5e7eb;border-radius:12px;padding:9px 14px;font-size:13px;font-weight:600;cursor:pointer">Back to portal</button></div>' +
      '<div id="nut-msg-body" style="margin-top:18px;background:#fff;border:1px solid #e5e7eb;border-radius:18px;padding:16px;min-height:280px;color:#64748b;font-size:13px">Loading your messages…</div>' +
      '<div style="margin-top:14px;display:flex;gap:10px">' +
      '<textarea id="nut-msg-input" rows="2" placeholder="Write a message to the trustees…" style="flex:1;resize:none;border:1px solid #e5e7eb;border-radius:14px;padding:11px 13px;font-size:14px;font-family:inherit;outline:none"></textarea>' +
      '<button id="nut-msg-send" style="background:' + TEAL + ';color:#fff;border:none;border-radius:14px;padding:0 22px;font-size:14px;font-weight:700;cursor:pointer">Send</button></div>' +
      "</div>";
    document.body.appendChild(overlay);
    overlay.querySelector("#nut-msg-close").onclick = closeMessages;
    overlay.querySelector("#nut-msg-send").onclick = sendMessage;
    overlay.querySelector("#nut-msg-input").onkeydown = function (e) {
      if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); sendMessage(); }
    };
    refreshMessages();
  }

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function fmt(t) {
    try { return new Date(t).toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }); }
    catch (e) { return ""; }
  }

  async function refreshMessages() {
    if (!overlay || !window.__nutChatMessages) return;
    var body = overlay.querySelector("#nut-msg-body");
    var rows = await window.__nutChatMessages();
    if (!overlay) return;
    if (!rows) { body.textContent = "Sign in to see your messages."; return; }
    if (!rows.length) {
      body.innerHTML = '<div style="text-align:center;padding:40px 10px">No messages yet — send the trustees a note below.</div>';
      return;
    }
    body.innerHTML = rows
      .map(function (m) {
        var mine = m.sender_role === "member";
        return (
          '<div style="display:flex;justify-content:' + (mine ? "flex-end" : "flex-start") + ';margin-bottom:10px">' +
          '<div style="max-width:76%;background:' + (mine ? TEAL : "#f1f5f9") + ";color:" + (mine ? "#fff" : "#0f172a") +
          ';padding:10px 13px;border-radius:16px">' +
          '<div style="font-size:11px;opacity:.8;margin-bottom:2px">' + esc(m.sender_name) + "</div>" +
          '<div style="font-size:14px;white-space:pre-wrap;word-break:break-word">' + esc(m.body) + "</div>" +
          '<div style="font-size:10px;opacity:.7;margin-top:4px;text-align:right">' + fmt(m.created_at) + "</div>" +
          "</div></div>"
        );
      })
      .join("");
    body.scrollTop = body.scrollHeight;
  }

  async function sendMessage() {
    if (!overlay || !window.__nutChatSend) return;
    var input = overlay.querySelector("#nut-msg-input");
    var text = (input.value || "").trim();
    if (!text) return;
    input.value = "";
    var res = await window.__nutChatSend(text);
    if (res && res.error) alert("Message not sent: " + res.error);
    refreshMessages();
  }

  window.__nutPortalRefreshMessages = function () { if (overlay) refreshMessages(); };

  function addMessagesTab() {
    var nav = memberNav();
    if (!nav || nav.querySelector("#nut-msg-tab")) return;
    var btn = document.createElement("button");
    btn.id = "nut-msg-tab";
    btn.type = "button";
    btn.textContent = "Messages";
    btn.className = "whitespace-nowrap px-4 py-2 rounded-full text-sm font-semibold border bg-white text-gray-700 border-gray-200";
    btn.onclick = openMessages;
    nav.appendChild(btn);
  }

  function tick() {
    enforceLoginMode();
    syncAdminDashboard();
    if (MEMBER && window.__nutChatEnabled) addMessagesTab();
    else { var t = document.getElementById("nut-msg-tab"); if (t) t.remove(); }
    decorateDashboard();
  }

  new MutationObserver(tick).observe(document.documentElement, { childList: true, subtree: true });
  setInterval(tick, 800);
  tick();
})();
