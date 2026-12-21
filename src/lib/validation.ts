import { NextResponse } from "next/server";
import { z } from "zod";
import { DATE_KEY_RE } from "@/lib/time";

export { z };

/** Accepts an ISO string or epoch ms and yields a valid Date. */
export const zDateTime = z
  .union([z.string().min(1), z.number().finite()])
  .transform((v, ctx) => {
    const d = new Date(v);
    if (isNaN(d.getTime())) {
      ctx.addIssue({ code: "custom", message: "Invalid date/time" });
      return z.NEVER;
    }
    return d;
  });

export const zDateKey = z.string().regex(DATE_KEY_RE, "Expected YYYY-MM-DD");

export const zEmail = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email("Invalid email address"));

export const zPassword = z
  .string()
  .min(8, "Password must be at least 8 characters")
  .max(200, "Password is too long");

type ParseResult<T> = { ok: true; data: T } | { ok: false; response: NextResponse };

/**
 * Parse and validate a JSON request body.
 * Usage:
 *   const parsed = await parseJson(req, Schema);
 *   if (!parsed.ok) return parsed.response;
 */
export async function parseJson<S extends z.ZodType>(
  req: Request,
  schema: S,
): Promise<ParseResult<z.output<S>>> {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return {
      ok: false,
      response: NextResponse.json({ error: "Invalid JSON body" }, { status: 400 }),
    };
  }
  const result = schema.safeParse(raw);
  if (!result.success) {
    const first = result.error.issues[0];
    const path = first?.path?.length ? `${first.path.join(".")}: ` : "";
    return {
      ok: false,
      response: NextResponse.json(
        { error: `${path}${first?.message ?? "Invalid request"}`, issues: result.error.issues },
        { status: 400 },
      ),
    };
  }
  return { ok: true, data: result.data };
}
