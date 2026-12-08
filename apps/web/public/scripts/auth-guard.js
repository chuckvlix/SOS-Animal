(() => {
  const script = document.currentScript;
  const mode = script && script.dataset ? script.dataset.guard : "citizen";
  const fallback = (script && script.dataset && script.dataset.fallback) || "/login";

  function parseActivePayload() {
    const raw = window.localStorage.getItem("sos_animal_access_token");
    if (!raw || !raw.trim()) {
      return null;
    }
    const parts = raw.trim().split(".");
    if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) {
      return null;
    }
    const base64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), "=");
    const parsed = JSON.parse(window.atob(padded));
    if (
      parsed &&
      typeof parsed.sub === "string" &&
      parsed.sub.trim() &&
      typeof parsed.exp === "number" &&
      Number.isFinite(parsed.exp) &&
      parsed.exp * 1000 > Date.now()
    ) {
      return parsed;
    }
    return null;
  }

  try {
    const activePayload = parseActivePayload();
    const nextUrl = `/login?next=${encodeURIComponent(window.location.pathname + window.location.search)}`;

    if (mode === "panel-index") {
      if (!activePayload) {
        window.location.replace("/login?next=%2Fpanel%2Fdenuncias");
        return;
      }
      window.location.replace(activePayload.role === "admin" ? "/panel/denuncias" : "/");
      return;
    }

    if (!activePayload) {
      window.location.replace(nextUrl);
      return;
    }

    if (mode === "admin" && activePayload.role !== "admin") {
      window.location.replace("/");
    }
  } catch {
    window.location.replace(mode === "panel-index" ? "/" : fallback);
  }
})();
