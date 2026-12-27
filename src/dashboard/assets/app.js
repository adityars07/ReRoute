(function () {
  "use strict";

  const statsTotal = document.getElementById("stat-total");
  const statsVerified = document.getElementById("stat-verified");
  const statsUnverified = document.getElementById("stat-unverified");
  const statsSaved = document.getElementById("stat-saved");
  const searchInput = document.getElementById("search-input");
  const statusFilter = document.getElementById("status-filter");
  const routeList = document.getElementById("route-list");
  const routeDetail = document.getElementById("route-detail");

  let selectedId = null;

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function clear(node) {
    while (node.firstChild) node.removeChild(node.firstChild);
  }

  async function loadStats() {
    const res = await fetch("/api/stats");
    const data = await res.json();
    statsTotal.textContent = String(data.totalRoutes || 0);
    statsVerified.textContent = String(data.verifiedRoutes || 0);
    statsUnverified.textContent = String(data.unverifiedRoutes || 0);
    statsSaved.textContent = String(data.estimatedToolCallsSaved || 0);
  }

  async function loadRoutes() {
    const params = new URLSearchParams();
    const q = searchInput.value.trim();
    const status = statusFilter.value;
    if (q) params.set("q", q);
    if (status) params.set("status", status);

    const res = await fetch("/api/routes?" + params.toString());
    const data = await res.json();
    clear(routeList);

    if (!data.routes || data.routes.length === 0) {
      routeList.appendChild(el("p", "muted", q ? "No routes above recall threshold." : "No routes saved yet."));
      return;
    }

    for (const item of data.routes) {
      const btn = el("button", "route-card" + (item.id === selectedId ? " active" : ""));
      btn.type = "button";
      btn.appendChild(el("div", "title", item.title));
      const meta = el("div", "meta");
      meta.appendChild(el("span", "badge badge-" + item.status, item.status));
      meta.appendChild(el("span", "", item.agent));
      if (typeof item.score === "number") {
        meta.appendChild(el("span", "", "score " + item.score.toFixed(2)));
      }
      meta.appendChild(el("span", "", "ok:" + item.successCount + " fail:" + item.failureCount));
      btn.appendChild(meta);
      btn.addEventListener("click", () => selectRoute(item.id));
      routeList.appendChild(btn);
    }
  }

  async function selectRoute(id) {
    selectedId = id;
    const res = await fetch("/api/routes/" + encodeURIComponent(id));
    if (!res.ok) {
      clear(routeDetail);
      routeDetail.appendChild(el("p", "muted", "Route not found."));
      return;
    }
    const route = await res.json();
    clear(routeDetail);

    const header = el("div", "detail-header");
    const left = el("div");
    left.appendChild(el("h2", "", route.title));
    left.appendChild(el("span", "badge badge-" + route.status, route.status));
    header.appendChild(left);

    const delBtn = el("button", "btn btn-danger", "Forget");
    delBtn.type = "button";
    delBtn.addEventListener("click", async () => {
      await fetch("/api/routes/" + encodeURIComponent(route.id), {
        method: "DELETE",
        headers: { "X-ReRoute-Local": "1" },
      });
      selectedId = null;
      clear(routeDetail);
      routeDetail.appendChild(el("p", "muted", "Route deleted."));
      await Promise.all([loadStats(), loadRoutes()]);
    });
    header.appendChild(delBtn);
    routeDetail.appendChild(header);

    routeDetail.appendChild(
      el("div", "kv", `ID: ${route.id} · Source: ${route.source} · Agent: ${route.agent} · Confidence: ${Number(route.confidence).toFixed(2)}`),
    );
    if (route.problemSummary) {
      routeDetail.appendChild(el("p", "", route.problemSummary));
    }
    if (route.errorSignature) {
      routeDetail.appendChild(el("div", "code-line", route.errorSignature));
    }
    if (route.testCommandLabel) {
      routeDetail.appendChild(el("div", "kv", `Test label (never executed): ${route.testCommandLabel}`));
    }

    const list = el("ul", "step-list");
    for (const step of route.steps || []) {
      const li = el("li", "step-item");
      li.appendChild(el("span", "step-kind", step.kind));
      li.appendChild(el("span", "", step.target || step.summary));
      if (step.summary && step.target) {
        li.appendChild(el("div", "muted", step.summary));
      }
      list.appendChild(li);
    }
    routeDetail.appendChild(list);
    await loadRoutes();
  }

  let debounce = null;
  searchInput.addEventListener("input", () => {
    clearTimeout(debounce);
    debounce = setTimeout(() => { void loadRoutes(); }, 180);
  });
  statusFilter.addEventListener("change", () => { void loadRoutes(); });

  void Promise.all([loadStats(), loadRoutes()]);
})();
