import { NextResponse } from "next/server";
import { authorizeControl } from "@/lib/control-auth";
import { riskVaultPropose } from "@/lib/flows";
import { fail } from "@/lib/api";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: Request) {
  if (!authorizeControl(req)) return NextResponse.json({ error: "unauthorized_control_request" }, { status: 401 });
  try {
    const input = await req.json() as { target?: string; amount?: string; submit?: boolean; execute?: boolean };
    if (!input.target || !/^0x[0-9a-fA-F]{40}$/.test(input.target)) return NextResponse.json({ error: "invalid_target" }, { status: 400 });
    if (!input.amount || !/^\d+$/.test(input.amount) || BigInt(input.amount) <= 0n) return NextResponse.json({ error: "amount_must_be_positive_base_units" }, { status: 400 });
    if (input.execute && !input.submit) return NextResponse.json({ error: "execution_requires_submission" }, { status: 400 });
    return NextResponse.json(await riskVaultPropose({ target: input.target, amount: input.amount, submit: Boolean(input.submit), execute: Boolean(input.execute) }));
  } catch (err) { return fail(err); }
}
