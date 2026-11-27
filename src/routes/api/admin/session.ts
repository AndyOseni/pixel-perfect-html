import { createFileRoute } from "@tanstack/react-router";

const encoder = new TextEncoder();

function jsonResponse(body: unknown, status: number, headers?: HeadersInit) {
  const responseHeaders = new Headers(headers);
  responseHeaders.set("Content-Type", "application/json; charset=utf-8");
  responseHeaders.set("Cache-Control", "no-store");
  return new Response(JSON.stringify(body), { status, headers: responseHeaders });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export const Route = createFileRoute("/api/admin/session")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { adminSessionCookie, createAdminSessionToken, isSameOriginRequest, matchesSecret } = await import("@/lib/admin-proxy.server");
        if (!isSameOriginRequest(request)) return jsonResponse({ error: "Request not allowed." }, 403);

        const loginPassword = process.env["NUT_ADMIN_LOGIN_PASSWORD"];
        const edgeSecret = process.env["NUT_ADMIN_EDGE_SECRET"];
        const sessionSecret = process.env["NUT_ADMIN_SESSION_SECRET"];
        if (!loginPassword || loginPassword.length < 12 || !edgeSecret || !sessionSecret) {
          return jsonResponse({ error: "Staff sign-in is not securely configured." }, 503);
        }

        let body: unknown;
        try {
          const text = await request.text();
          if (text.length > 8_192) return jsonResponse({ error: "Request too large." }, 413);
          body = JSON.parse(text);
        } catch {
          return jsonResponse({ error: "Invalid sign-in request." }, 400);
        }
        if (!isRecord(body) || typeof body["username"] !== "string" || typeof body["password"] !== "string") {
          return jsonResponse({ error: "Enter your staff username and password." }, 400);
        }

        const expectedUsername = process.env["NUT_ADMIN_USERNAME"] || "admin";
        const usernameMatches = body["username"].trim().toLowerCase() === expectedUsername.trim().toLowerCase();
        const passwordMatches = await matchesSecret(body["password"], loginPassword);
        if (!usernameMatches || !passwordMatches) return jsonResponse({ error: "Staff username or password is incorrect." }, 401);

        const token = await createAdminSessionToken(sessionSecret);
        return jsonResponse({ ok: true }, 200, { "Set-Cookie": adminSessionCookie(request, token) });
      },
      DELETE: async ({ request }) => {
        const { adminSessionCookie, isSameOriginRequest } = await import("@/lib/admin-proxy.server");
        if (!isSameOriginRequest(request)) return jsonResponse({ error: "Request not allowed." }, 403);
        return jsonResponse({ ok: true }, 200, { "Set-Cookie": adminSessionCookie(request, "", true) });
      },
    },
  },
});