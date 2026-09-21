import { appRoleLabels, type AppRole } from "@/lib/auth-roles";
import { requireApiProfile } from "@/lib/api-auth";
import { projectMembers } from "@/lib/project-personnel";
import { supabaseAdmin } from "@/lib/supabase-admin";

const teamLabels: Record<string, string> = {
  Management: "Qu\u1ea3n l\u00fd",
  Collection: "Thu th\u1eadp",
  Processing: "X\u1eed l\u00fd",
  Annotation: "G\u00e1n nh\u00e3n",
  QualityControl: "Ki\u1ec3m so\u00e1t ch\u1ea5t l\u01b0\u1ee3ng"
};

const roleToTeam: Partial<Record<AppRole, string>> = {
  PROJECT_MANAGER: "Management",
  COLLECTION_MEMBER: "Collection",
  PROCESSING_MEMBER: "Processing",
  ANNOTATION_MEMBER: "Annotation",
  QC_MEMBER: "QualityControl"
};

function codeFromEmail(email: string | null | undefined) {
  const local = email?.split("@")[0]?.toUpperCase() ?? "";
  if (/^(PM|C|P|A|Q)\d{2}$/.test(local)) return local;
  return "";
}

function rosterMember(code: string, email: string | null) {
  return projectMembers.find((member) => member.code === code || member.email.toLowerCase() === (email ?? "").toLowerCase()) ?? null;
}

async function countRows(table: string, column: string, value: string) {
  if (!value) return 0;
  const { count, error } = await supabaseAdmin!
    .from(table)
    .select("*", { count: "exact", head: true })
    .eq(column, value);
  if (error) return 0;
  return count ?? 0;
}

async function countProcessingSamples(profileId: string, code: string) {
  const { data: runs, error: runsError } = await supabaseAdmin!
    .from("processing_runs")
    .select("id,assigned_processor_code")
    .eq("assigned_processor_code", code);
  if (runsError) return 0;
  const runIds = (runs ?? []).map((run) => run.id).filter(Boolean);
  if (!runIds.length) return countRows("processed_samples", "reviewer_id", profileId);
  const { count, error } = await supabaseAdmin!
    .from("processed_samples")
    .select("*", { count: "exact", head: true })
    .in("processing_run_id", runIds);
  if (error) return 0;
  return count ?? 0;
}

async function countAnnotationSubmissions(profileId: string) {
  const { count, error } = await supabaseAdmin!
    .from("annotation_assignments")
    .select("*", { count: "exact", head: true })
    .eq("annotator_id", profileId)
    .in("status", ["SUBMITTED", "REVIEWED"]);
  if (error) return 0;
  return count ?? 0;
}

export async function GET(request: Request) {
  const auth = await requireApiProfile(request, ["PROJECT_MANAGER"]);
  if ("response" in auth) return auth.response;

  const [profilesResult, usersResult] = await Promise.all([
    supabaseAdmin!
      .from("profiles")
      .select("id, full_name, role, team_name, is_active, created_at")
      .order("created_at", { ascending: true }),
    supabaseAdmin!.auth.admin.listUsers({ page: 1, perPage: 200 })
  ]);

  if (profilesResult.error) {
    return Response.json({ success: false, message: profilesResult.error.message }, { status: 500 });
  }
  if (usersResult.error) {
    return Response.json({ success: false, message: usersResult.error.message }, { status: 500 });
  }

  const emailById = new Map((usersResult.data.users ?? []).map((user) => [user.id, user.email ?? null]));
  const staffProfiles = (profilesResult.data ?? []).filter((profile) => {
    const email = emailById.get(profile.id) ?? null;
    const code = codeFromEmail(email);
    return code === "PM01" || /^(C|P|A|Q)\d{2}$/.test(code) || profile.role === "PROJECT_MANAGER";
  });

  const members = await Promise.all(staffProfiles.map(async (profile) => {
    const role = profile.role as AppRole;
    const email = emailById.get(profile.id) ?? null;
    const code = codeFromEmail(email) || (role === "PROJECT_MANAGER" ? "PM01" : "");
    const roster = rosterMember(code, email);
    const team = profile.team_name || roster?.team || roleToTeam[role] || "Management";
    const assignedCount = team === "Collection"
      ? await countRows("batch_stage_assignments", "member_code", code)
      : team === "Processing"
        ? await countRows("batch_stage_assignments", "member_code", code)
        : team === "Annotation"
          ? await countRows("batch_stage_assignments", "member_code", code)
          : 0;
    const completedCount = team === "Collection"
      ? await countRows("raw_articles", "collector_id", code)
      : team === "Processing"
        ? await countProcessingSamples(profile.id, code)
        : team === "Annotation"
          ? await countAnnotationSubmissions(profile.id)
          : team === "QualityControl"
            ? await countRows("qc_reviews", "reviewer_id", profile.id)
            : 0;

    return {
      id: profile.id,
      code,
      email,
      name: profile.full_name || roster?.name || code,
      role,
      roleLabel: appRoleLabels[role] ?? role,
      team,
      teamLabel: teamLabels[team] ?? team,
      defaultSection: roster?.defaultSection ?? "dashboard",
      isActive: Boolean(profile.is_active),
      assignedCount,
      completedCount,
      createdAt: profile.created_at
    };
  }));

  const summary = members.reduce((acc, member) => {
    acc.total += 1;
    if (member.isActive) acc.active += 1;
    acc.assigned += member.assignedCount;
    acc.completed += member.completedCount;
    acc.teams[member.team] = (acc.teams[member.team] ?? 0) + 1;
    return acc;
  }, { total: 0, active: 0, assigned: 0, completed: 0, teams: {} as Record<string, number> });

  return Response.json({ success: true, members, summary });
}
