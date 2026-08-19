import { z } from "zod";
import { requireApiProfile } from "@/lib/api-auth";
import { supabaseAdmin } from "@/lib/supabase-admin";

const toggleSchema = z.object({
  profileId: z.string().uuid(),
  isActive: z.boolean()
});

export async function POST(request: Request) {
  const auth = await requireApiProfile(request, ["PROJECT_MANAGER"]);
  if ("response" in auth) return auth.response;

  const parsed = toggleSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return Response.json({ success: false, message: "Th\u00f4ng tin nh\u00e2n s\u1ef1 ch\u01b0a h\u1ee3p l\u1ec7." }, { status: 400 });
  }

  if (parsed.data.profileId === auth.profile.id && !parsed.data.isActive) {
    return Response.json({ success: false, message: "Kh\u00f4ng th\u1ec3 t\u1ef1 t\u1eaft t\u00e0i kho\u1ea3n qu\u1ea3n l\u00fd \u0111ang \u0111\u0103ng nh\u1eadp." }, { status: 400 });
  }

  const { data, error } = await supabaseAdmin!
    .from("profiles")
    .update({ is_active: parsed.data.isActive, updated_at: new Date().toISOString() })
    .eq("id", parsed.data.profileId)
    .select("id, is_active")
    .single();

  if (error) {
    return Response.json({ success: false, message: error.message }, { status: 500 });
  }

  return Response.json({ success: true, message: parsed.data.isActive ? "\u0110\u00e3 b\u1eadt nh\u00e2n s\u1ef1." : "\u0110\u00e3 t\u1eaft nh\u00e2n s\u1ef1.", profile: data });
}
