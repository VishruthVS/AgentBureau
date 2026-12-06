import { NextResponse } from "next/server";
import { body, fail } from "@/lib/api";
import { authorizeControl } from "@/lib/control-auth";
import { agentShieldFlow } from "@/lib/flows";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: Request) {
  if (!authorizeControl(req)) return NextResponse.json({ error: "unauthorized_control_request" }, { status: 401 });
  try {
    const input = await body<{ payee?: string; amount?: string; category?: string; execute?: boolean; acknowledgeRiskDeny?: boolean }>(req);
    if (!input.payee || !/^0x[0-9a-fA-F]{40}$/.test(input.payee)) return NextResponse.json({ error: "invalid_payee" }, { status: 400 });
    if (!input.amount || !/^\d+$/.test(input.amount) || BigInt(input.amount) <= 0n) return NextResponse.json({ error: "amount_must_be_positive_base_units" }, { status: 400 });
    return NextResponse.json(await agentShieldFlow({ payee: input.payee, amount: input.amount, category: input.category, execute: Boolean(input.execute), acknowledgeRiskDeny: input.acknowledgeRiskDeny === true }));
  } catch (err) { return fail(err); }
}
