import { NextResponse } from "next/server";
import { missingFor, type EnvStage } from "./env";

export function configError(stage: EnvStage = "demo") {
  const missing = missingFor(stage);
  return configErrorFor(missing);
}

export function configErrorFor(missing: string[]) {
  return NextResponse.json(
    {
      error: "configuration_required",
      missing,
      hint: "Fill these in agenticmarket/.env. See .env.example and the Settings page.",
    },
    { status: 503 },
  );
}

export function fail(err: unknown, status = 500) {
  return NextResponse.json(
    {
      error: "flow_failed",
      message: err instanceof Error ? err.message : String(err),
    },
    { status },
  );
}

export async function body<T>(req: Request): Promise<T> {
  try {
    return (await req.json()) as T;
  } catch {
    throw new Error("Request body must be valid JSON");
  }
}
