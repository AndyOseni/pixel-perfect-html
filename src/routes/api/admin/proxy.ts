import { createFileRoute } from "@tanstack/react-router";

const FALLBACK_SUPABASE_URL = "https://toccfmjgrctmxswephwf.supabase.co";
const FALLBACK_PUBLISHABLE_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InRvY2NmbWpncmN0bXhzd2VwaHdmIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODU2Nzk1ODYsImV4cCI6MjEwMTI1NTU4Nn0.sQPD4zjCzTkK8TMQOOi__z7Y4We0i4Gq9l56cJi_CP4";
const ALLOWED_FUNCTIONS = new Set(["admin-get-members", "admin-update-member"]);

function jsonResponse(body: unknown, status: number, headers?: HeadersInit) {
  const responseHeaders = new Headers(headers);
  responseHeaders.set("Content-Type", "application/json; charset=utf-8");
  responseHeaders.set("Cache-Control", "no-store");
  return new Response(JSON.stringify(body), { status, headers: responseHeaders });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export const Route = createFileRoute("/api/admin/proxy")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { hasValidAdminSession, isSameOriginRequest } = await import("@/lib/admin-proxy.server");
        if (!isSameOriginRequest(request)) return jsonResponse({ error: "Request not allowed." }, 403);

        const sessionSecret = process.env["NUT_ADMIN_SESSION_SECRET"];
        const edgeSecret = process.env["NUT_ADMIN_EDGE_SECRET"];
        if (!sessionSecret || !edgeSecret) return jsonResponse({ error: "Staff access is not securely configured." }, 503);
        if (!(await hasValidAdminSession(request, sessionSecret))) return jsonResponse({ error: "Staff sign-in required." }, 401);

        let body: unknown;
        try {
          const text = await request.text();
          if (text.length > 262_144) return jsonResponse({ error: "Request too large." }, 413);
          body = JSON.parse(text);
        } catch {
          return jsonResponse({ error: "Invalid request." }, 400);
        }
        if (!isRecord(body) || typeof body["functionName"] !== "string" || !ALLOWED_FUNCTIONS.has(body["functionName"])) {
          return jsonResponse({ error: "Requested staff action is not available." }, 400);
        }
        const payload = isRecord(body["payload"]) ? body["payload"] : {};
        const functionName = body["functionName"];
        const supabaseUrl = (process.env["SUPABASE_URL"] || FALLBACK_SUPABASE_URL).replace(/\/+$/, "");
        const apiKey = process.env["SUPABASE_PUBLISHABLE_KEY"] || process.env["VITE_SUPABASE_ANON_KEY"] || FALLBACK_PUBLISHABLE_KEY;
        const headers = new Headers({
          apikey: apiKey,
          "Content-Type": "application/json",
          "x-admin-secret": edgeSecret,
        });
        if (!apiKey.startsWith("sb_")) headers.set("Authorization", `Bearer ${apiKey}`);

        try {
          const upstream = await fetch(`${supabaseUrl}/functions/v1/${functionName}`, {
            method: "POST",
            headers,
            body: JSON.stringify(payload),
            redirect: "manual",
          });
          if (upstream.status >= 300 && upstream.status < 400) return jsonResponse({ error: "Staff service unavailable." }, 502);
          const responseText = await upstream.text();
          return new Response(responseText, {
            status: upstream.status,
            headers: {
              "Content-Type": upstream.headers.get("content-type") || "application/json; charset=utf-8",
              "Cache-Control": "no-store",
            },
          });
        } catch (error) {
          console.error("Admin proxy request failed", error instanceof Error ? error.name : "unknown error");
          return jsonResponse({ error: "Staff service unavailable." }, 502);
        }
      },
    },
  },
});