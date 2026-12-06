import { NextResponse } from "next/server";
import { fail } from "@/lib/api";
import { buildAgentCard, publishIdentity } from "@/lib/identity";
import { identityFromEnv } from "@/lib/uaid";

export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json({ identity: identityFromEnv(), agentCard: buildAgentCard() });
}

export async function POST() {
  try {
    return NextResponse.json(await publishIdentity());
  } catch (err) {
    return fail(err);
  }
}
