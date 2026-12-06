import { NextResponse, type NextRequest } from "next/server";

/**
 * Serve the HCS-14 agent card at the conventional well-known URL. Next's App
 * Router does not route directories that begin with a dot, so rewrite instead
 * of nesting a route under `app/.well-known`.
 */
export function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;
  if (pathname === "/.well-known/agent.json") {
    return NextResponse.rewrite(new URL("/api/agent-json", req.url));
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/.well-known/agent.json"],
};
