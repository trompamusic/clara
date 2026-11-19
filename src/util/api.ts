import { FetchLike } from "./rateLimiter";

export class Api {
  constructor(private readonly authFetch?: FetchLike) {}

  request = async (
    path: string,
    init?: RequestInit,
    fetchFn = this.authFetch,
  ) => {
    if (!fetchFn) throw new Error("Sign in before using the Clara API");
    const base = process.env.REACT_APP_API_URL || window.location.origin;
    const url = new URL(base.replace(/\/$/, "") + path, window.location.origin);
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 5000);
    try {
      const response = await fetchFn(url.toString(), {
        ...init,
        signal: controller.signal,
      });
      if (!response.ok)
        throw new Error(`Clara API request failed (${response.status})`);
      return await response.json();
    } finally {
      window.clearTimeout(timeout);
    }
  };

  getBackendAuthenticationUrl = (profile: string, redirect_after: string) => {
    const data = new FormData();
    data.append("webid_or_provider", profile);
    data.append("redirect_after", redirect_after);
    return this.request(
      "/api/auth/request",
      { method: "POST", body: data },
      window.fetch,
    );
  };

  alignMidi = (
    score: string,
    file: Blob,
    label?: string,
    expansion?: string,
  ) => {
    const data = new FormData();

    data.append("file", file);
    data.append("midi_type", "midi");
    data.append("score", score);

    if (label) {
      data.append("label", label);
    }

    if (expansion) {
      data.append("expansion", expansion);
    }

    return this.request("/api/align", { method: "POST", body: data });
  };

  addScore = (score: string) => {
    return this.request("/api/add", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ score }),
    });
  };

  checkUserPermissions = () => {
    return this.request("/api/check_user_perms");
  };
}
