import { z } from "zod";
import { after } from "next/server";
import { syncAnnotationDrive } from "@/lib/annotation-drive-sync";
import { requireApiProfile } from "@/lib/api-auth";
import { annotationMembers } from "@/lib/project-personnel";
import { supabaseAdmin } from "@/lib/supabase-admin";

export const maxDuration = 60;

const strategyKeys = ["HED", "BST", "ATT", "SLF", "FSD", "CGB", "EI"] as const;

type StrategyKey = (typeof strategyKeys)[number];
type AssignmentRow = {
  id: string;
  annotation_batch_id: string;
  sample_id: string;
  annotator_id: string | null;
  status: string;
  assigned_at: string;
  due_at: string | null;
  submitted_at: string | null;
  assignment_note: string | null;
};

type ProcessedSample = {
  sample_id: string;
  headline_annotation: string;
};

const annotationPayloadSchema = z.object({
  assignmentId: z.string().uuid(),
  sampleId: z.string().min(1),
  clickbaitLabel: z.union([z.literal(0), z.literal(1)]),
  HED: z.union([z.literal(0), z.literal(1)]).default(0),
  BST: z.union([z.literal(0), z.literal(1)]).default(0),
  ATT: z.union([z.literal(0), z.literal(1)]).default(0),
  SLF: z.union([z.literal(0), z.literal(1)]).default(0),
  FSD: z.union([z.literal(0), z.literal(1)]).default(0),
  CGB: z.union([z.literal(0), z.literal(1)]).default(0),
  EI: z.union([z.literal(0), z.literal(1)]).default(0),
  clickbaitEvidence: z.string().optional().default(""),
  strategyEvidence: z.string().optional().default(""),
  confidence: z.union([z.literal(1), z.literal(2), z.literal(3)]),
  needsReview: z.union([z.literal(0), z.literal(1)]).default(0),
  annotationNote: z.string().optional().default("")
});

const postSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("claim-random"), actingMemberCode: z.string().regex(/^A\d{2}$/i).optional() }),
  z.object({ action: z.literal("save-draft"), payload: annotationPayloadSchema.partial({ clickbaitLabel: true, confidence: true }) }),
  z.object({ action: z.literal("submit"), payload: annotationPayloadSchema })
]);

type AnnotationActingProfile = { id: string; full_name: string | null };

function dateKey() {
  return new Date().toISOString().slice(0, 10).replaceAll("-", "");
}

function annotationBatchId() {
  return `ANN_RANDOM_${dateKey()}`;
}

function sampleHash(sampleId: string) {
  let hash = 2166136261;
  for (const char of sampleId) {
    hash ^= char.charCodeAt(0);
    hash = Math.imul(hash, 16777619);
  }
  return Math.abs(hash);
}

function requiredAnnotators(sampleId: string) {
  return sampleHash(sampleId) % 5 === 0 ? 3 : 2;
}

function shuffle<T>(items: T[]) {
  return [...items].sort(() => Math.random() - 0.5);
}

function codeFromProfileName(name: string | null) {
  return name?.match(/^(A\d{2})\b/i)?.[1]?.toUpperCase() ?? null;
}

function splitEvidence(value: string) {
  return value.split(/[\n;|]+/).map((item) => item.trim()).filter(Boolean);
}

function evidenceAppearsInHeadline(headline: string, evidence: string) {
  const normalizedHeadline = headline.toLocaleLowerCase("vi-VN");
  return splitEvidence(evidence).every((span) => normalizedHeadline.includes(span.toLocaleLowerCase("vi-VN")));
}

function normalizeAnnotationRow(row: any) {
  if (!row) return row;
  return {
    ...row,
    HED: row.HED ?? row.hed ?? 0,
    BST: row.BST ?? row.bst ?? 0,
    ATT: row.ATT ?? row.att ?? 0,
    SLF: row.SLF ?? row.slf ?? 0,
    FSD: row.FSD ?? row.fsd ?? 0,
    CGB: row.CGB ?? row.cgb ?? 0,
    EI: row.EI ?? row.ei ?? 0
  };
}

async function resolveActingAnnotator(actingMemberCode: string | null | undefined) {
  const code = actingMemberCode?.trim().toUpperCase();
  if (!code) throw new Error("Chọn tài khoản A01-A07 trước khi lấy mẫu random.");
  const member = annotationMembers.find((item) => item.code === code);
  if (!member) throw new Error("Mã nhân sự gán nhãn không hợp lệ.");

  const { data: usersData, error: usersError } = await supabaseAdmin!.auth.admin.listUsers({ page: 1, perPage: 200 });
  if (usersError) throw new Error(usersError.message);
  const user = usersData.users.find((item) => item.email?.toLowerCase() === member.email.toLowerCase());
  if (!user) throw new Error(`Chưa tìm thấy tài khoản Auth cho ${code} (${member.email}).`);

  const byId = await supabaseAdmin!
    .from("profiles")
    .select("id, full_name, role, is_active")
    .eq("id", user.id)
    .maybeSingle();
  if (byId.error) throw new Error(byId.error.message);
  if (byId.data?.is_active && byId.data.role === "ANNOTATION_MEMBER") return { id: byId.data.id, full_name: byId.data.full_name };

  const byName = await supabaseAdmin!
    .from("profiles")
    .select("id, full_name, role, is_active")
    .ilike("full_name", `${code}%`)
    .limit(1)
    .maybeSingle();
  if (byName.error) throw new Error(byName.error.message);
  if (byName.data?.is_active && byName.data.role === "ANNOTATION_MEMBER") return { id: byName.data.id, full_name: byName.data.full_name };

  throw new Error(`Profile của ${code} chưa tồn tại, chưa bật, hoặc chưa có role ANNOTATION_MEMBER.`);
}

async function loadAssignments(profileId: string, isManagerView: boolean) {
  let query = supabaseAdmin!
    .from("annotation_assignments")
    .select("id, annotation_batch_id, sample_id, annotator_id, status, assigned_at, due_at, submitted_at, assignment_note")
    .order("assigned_at", { ascending: false })
    .limit(isManagerView ? 300 : 100);
  if (!isManagerView) query = query.eq("annotator_id", profileId);
  const { data: assignments, error } = await query;
  if (error) throw new Error(error.message);
  const rows = (assignments ?? []) as AssignmentRow[];
  const sampleIds = [...new Set(rows.map((row) => row.sample_id))];
  const assignmentIds = rows.map((row) => row.id);
  const annotatorIds = [...new Set(rows.map((row) => row.annotator_id).filter(Boolean))] as string[];

  const [samplesResult, draftsResult, submissionsResult, profilesResult, usersResult] = await Promise.all([
    sampleIds.length
      ? supabaseAdmin!.from("processed_samples").select("sample_id, headline_annotation").in("sample_id", sampleIds)
      : Promise.resolve({ data: [], error: null }),
    assignmentIds.length
      ? supabaseAdmin!.from("annotation_drafts").select("*").in("assignment_id", assignmentIds)
      : Promise.resolve({ data: [], error: null }),
    assignmentIds.length
      ? supabaseAdmin!.from("annotation_submissions").select("*").in("assignment_id", assignmentIds)
      : Promise.resolve({ data: [], error: null }),
    annotatorIds.length
      ? supabaseAdmin!.from("profiles").select("id, full_name").in("id", annotatorIds)
      : Promise.resolve({ data: [], error: null }),
    annotatorIds.length
      ? supabaseAdmin!.auth.admin.listUsers({ page: 1, perPage: 200 })
      : Promise.resolve({ data: { users: [] }, error: null })
  ]);
  if (samplesResult.error) throw new Error(samplesResult.error.message);
  if (draftsResult.error) throw new Error(draftsResult.error.message);
  if (submissionsResult.error) throw new Error(submissionsResult.error.message);
  if (profilesResult.error) throw new Error(profilesResult.error.message);
  if (usersResult.error) throw new Error(usersResult.error.message);

  const sampleById = new Map(((samplesResult.data ?? []) as ProcessedSample[]).map((sample) => [sample.sample_id, sample]));
  const draftByAssignment = new Map((draftsResult.data ?? []).map((draft: any) => [draft.assignment_id, normalizeAnnotationRow(draft)]));
  const submissionByAssignment = new Map((submissionsResult.data ?? []).map((submission: any) => [submission.assignment_id, normalizeAnnotationRow(submission)]));
  const profileById = new Map((profilesResult.data ?? []).map((profile: any) => [profile.id, profile]));
  const emailById = new Map((usersResult.data.users ?? []).map((user) => [user.id, user.email ?? null]));

  return rows.map((row) => ({
    ...(() => {
      const annotator = row.annotator_id ? profileById.get(row.annotator_id) : null;
      const emailCode = emailById.get(row.annotator_id ?? "")?.match(/^([a-z]\d{2})@/i)?.[1]?.toUpperCase() ?? null;
      return { annotatorCode: codeFromProfileName(annotator?.full_name ?? null) ?? emailCode ?? "--", annotatorName: annotator?.full_name ?? null };
    })(),
    id: row.id,
    annotationBatchId: row.annotation_batch_id,
    sampleId: row.sample_id,
    headline: sampleById.get(row.sample_id)?.headline_annotation ?? "",
    annotatorId: row.annotator_id,
    status: row.status,
    assignedAt: row.assigned_at,
    dueAt: row.due_at,
    submittedAt: row.submitted_at,
    note: row.assignment_note,
    requiredAnnotators: requiredAnnotators(row.sample_id),
    draft: draftByAssignment.get(row.id) ?? null,
    submission: submissionByAssignment.get(row.id) ?? null
  }));
}

async function annotationStats(profileId: string, isManagerView: boolean) {
  const [readyResult, assignmentsResult, submissionsResult] = await Promise.all([
    supabaseAdmin!.from("processed_samples").select("sample_id", { count: "exact", head: true }).eq("overall_status", "VALID"),
    isManagerView
      ? supabaseAdmin!.from("annotation_assignments").select("id, status", { count: "exact" })
      : supabaseAdmin!.from("annotation_assignments").select("id, status", { count: "exact" }).eq("annotator_id", profileId),
    isManagerView
      ? supabaseAdmin!.from("annotation_submissions").select("id", { count: "exact", head: true })
      : supabaseAdmin!.from("annotation_submissions").select("id, annotation_assignments!inner(annotator_id)", { count: "exact", head: true }).eq("annotation_assignments.annotator_id", profileId)
  ]);
  const assignments = (assignmentsResult.data ?? []) as Array<{ status: string }>;
  return {
    readySamples: readyResult.count ?? 0,
    assignments: assignmentsResult.count ?? 0,
    submitted: submissionsResult.count ?? 0,
    notStarted: assignments.filter((item) => item.status === "NOT_STARTED").length,
    inProgress: assignments.filter((item) => item.status === "IN_PROGRESS").length,
    reviewQueue: assignments.filter((item) => item.status === "SUBMITTED" || item.status === "REVIEWED").length
  };
}

async function claimRandomAssignment(profileId: string, profileName: string | null) {
  const { data: readyRows, error: readyError } = await supabaseAdmin!
    .from("processed_samples")
    .select("sample_id, headline_annotation")
    .eq("overall_status", "VALID")
    .order("created_at", { ascending: false })
    .limit(1000);
  if (readyError) throw new Error(readyError.message);
  const readySamples = (readyRows ?? []) as ProcessedSample[];
  if (!readySamples.length) throw new Error("Chưa có mẫu VALID trong annotation-ready pool.");

  const sampleIds = readySamples.map((sample) => sample.sample_id);
  const { data: existingRows, error: existingError } = await supabaseAdmin!
    .from("annotation_assignments")
    .select("id, sample_id, annotator_id, status")
    .in("sample_id", sampleIds);
  if (existingError) throw new Error(existingError.message);

  const existing = (existingRows ?? []) as Array<{ id: string; sample_id: string; annotator_id: string | null; status: string }>;
  const ownOpen = existing.find((item) => item.annotator_id === profileId && item.status !== "SUBMITTED" && item.status !== "REVIEWED");
  if (ownOpen) return ownOpen.id;

  const bySample = new Map<string, typeof existing>();
  for (const item of existing) {
    const list = bySample.get(item.sample_id) ?? [];
    list.push(item);
    bySample.set(item.sample_id, list);
  }

  const candidates = shuffle(readySamples).filter((sample) => {
    const sampleAssignments = bySample.get(sample.sample_id) ?? [];
    const alreadyAssignedToMe = sampleAssignments.some((item) => item.annotator_id === profileId);
    return !alreadyAssignedToMe && sampleAssignments.length < requiredAnnotators(sample.sample_id);
  }).sort((left, right) => {
    const leftCount = bySample.get(left.sample_id)?.length ?? 0;
    const rightCount = bySample.get(right.sample_id)?.length ?? 0;
    return rightCount - leftCount;
  });
  if (!candidates.length) throw new Error("Hiện chưa còn mẫu ngẫu nhiên cần thêm annotator.");

  const batchId = annotationBatchId();
  await supabaseAdmin!.from("annotation_batches").upsert({
    annotation_batch_id: batchId,
    batch_status: "ASSIGNED",
    created_by: profileId,
    updated_at: new Date().toISOString()
  }, { onConflict: "annotation_batch_id" });

  const annotatorCode = codeFromProfileName(profileName) ?? "Axx";
  for (const picked of candidates.slice(0, 25)) {
    const required = requiredAnnotators(picked.sample_id);
    const { data: assignment, error } = await supabaseAdmin!
      .from("annotation_assignments")
      .insert({
        annotation_batch_id: batchId,
        sample_id: picked.sample_id,
        annotator_id: profileId,
        status: "IN_PROGRESS",
        assignment_note: `random_claim=${annotatorCode}; required_annotators=${required}`
      })
      .select("id")
      .single();
    if (error) {
      if (error.code === "23505") continue;
      throw new Error(error.message);
    }

    const { data: latestAssignments, error: latestError } = await supabaseAdmin!
      .from("annotation_assignments")
      .select("id, assigned_at")
      .eq("sample_id", picked.sample_id)
      .order("assigned_at", { ascending: true })
      .order("id", { ascending: true });
    if (latestError) throw new Error(latestError.message);
    const acceptedIds = (latestAssignments ?? []).slice(0, required).map((item) => item.id);
    if (acceptedIds.includes(assignment.id)) return assignment.id as string;
    await supabaseAdmin!.from("annotation_assignments").delete().eq("id", assignment.id);
  }
  throw new Error("Mẫu random vừa được người khác nhận trước. Bấm lấy mẫu lại giúp mình nha.");
}

async function assertAssignmentAccess(assignmentId: string, sampleId: string, profileId: string, isManagerView: boolean) {
  const { data, error } = await supabaseAdmin!
    .from("annotation_assignments")
    .select("id, sample_id, annotator_id")
    .eq("id", assignmentId)
    .eq("sample_id", sampleId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new Error("Không tìm thấy assignment gán nhãn.");
  if (!isManagerView && data.annotator_id !== profileId) throw new Error("Tài khoản này không phụ trách assignment này.");

  const { data: sample, error: sampleError } = await supabaseAdmin!
    .from("processed_samples")
    .select("sample_id, headline_annotation, overall_status")
    .eq("sample_id", sampleId)
    .maybeSingle();
  if (sampleError) throw new Error(sampleError.message);
  if (!sample || sample.overall_status !== "VALID") throw new Error("Mẫu này chưa thuộc annotation-ready pool.");
  return sample as ProcessedSample & { overall_status: string };
}

function toDbPayload(payload: z.infer<typeof annotationPayloadSchema> | Partial<z.infer<typeof annotationPayloadSchema>>) {
  return {
    assignment_id: payload.assignmentId,
    sample_id: payload.sampleId,
    clickbait_label: payload.clickbaitLabel ?? null,
    hed: payload.HED ?? 0,
    bst: payload.BST ?? 0,
    att: payload.ATT ?? 0,
    slf: payload.SLF ?? 0,
    fsd: payload.FSD ?? 0,
    cgb: payload.CGB ?? 0,
    ei: payload.EI ?? 0,
    clickbait_evidence: payload.clickbaitEvidence ?? "",
    strategy_evidence: payload.strategyEvidence ?? "",
    confidence: payload.confidence ?? null,
    needs_review: payload.needsReview ?? 0,
    annotation_note: payload.annotationNote ?? ""
  };
}

function validateSubmission(payload: z.infer<typeof annotationPayloadSchema>, headline: string) {
  const positiveStrategies = strategyKeys.filter((key) => payload[key] === 1);
  if (payload.confidence === 1 && payload.needsReview !== 1) return "confidence = 1 thì needs_review phải bằng 1.";
  if (payload.clickbaitLabel === 1 && !payload.clickbaitEvidence.trim()) return "Clickbait = 1 thì phải có clickbait_evidence.";
  if (positiveStrategies.length && !payload.strategyEvidence.trim()) return "Có strategy = 1 thì phải có strategy_evidence.";
  if (payload.clickbaitEvidence.trim() && !evidenceAppearsInHeadline(headline, payload.clickbaitEvidence)) return "clickbait_evidence phải xuất hiện chính xác trong headline.";
  if (payload.strategyEvidence.trim() && !evidenceAppearsInHeadline(headline, payload.strategyEvidence)) return "strategy_evidence phải xuất hiện chính xác trong headline.";
  return null;
}

function scheduleAnnotationDriveSync(assignmentId: string) {
  after(async () => {
    try {
      const result = await syncAnnotationDrive({ assignmentId });
      const failure = result.outcomes.find((item) => item.error);
      if (failure) console.error("Annotation Drive sync failed:", failure);
    } catch (error) {
      console.error("Annotation Drive sync failed:", error);
    }
  });
}

export async function GET(request: Request) {
  const auth = await requireApiProfile(request, ["PROJECT_MANAGER", "STUDENT_LEADER", "ANNOTATION_MEMBER"]);
  if ("response" in auth) return auth.response;
  const isManagerView = auth.profile.role === "PROJECT_MANAGER" || auth.profile.role === "STUDENT_LEADER";

  try {
    const actingMemberCode = new URL(request.url).searchParams.get("actingMemberCode");
    const actingProfile = isManagerView && actingMemberCode ? await resolveActingAnnotator(actingMemberCode) : null;
    const scopedProfileId = actingProfile?.id ?? auth.profile.id;
    const scopedManagerView = isManagerView && !actingProfile;
    const [assignments, stats] = await Promise.all([
      loadAssignments(scopedProfileId, scopedManagerView),
      annotationStats(scopedProfileId, scopedManagerView)
    ]);
    return Response.json({ success: true, assignments, stats, actingMemberCode: actingMemberCode?.toUpperCase() ?? null, policy: { defaultAnnotators: 2, tripleAnnotationRate: 20, randomMode: true } });
  } catch (error) {
    return Response.json({ success: false, message: error instanceof Error ? error.message : "Không tải được dữ liệu gán nhãn." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const auth = await requireApiProfile(request, ["PROJECT_MANAGER", "STUDENT_LEADER", "ANNOTATION_MEMBER"]);
  if ("response" in auth) return auth.response;
  const parsed = postSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ success: false, message: "Thông tin gán nhãn chưa hợp lệ.", issues: parsed.error.flatten() }, { status: 400 });
  const isManagerView = auth.profile.role === "PROJECT_MANAGER" || auth.profile.role === "STUDENT_LEADER";

  try {
    if (parsed.data.action === "claim-random") {
      const actingProfile = isManagerView ? await resolveActingAnnotator(parsed.data.actingMemberCode) : null;
      const claimProfile = actingProfile ?? auth.profile;
      const assignmentId = await claimRandomAssignment(claimProfile.id, claimProfile.full_name);
      scheduleAnnotationDriveSync(assignmentId);
      const actingMessage = actingProfile ? ` cho ${parsed.data.actingMemberCode?.toUpperCase()}` : "";
      return Response.json({ success: true, assignmentId, message: `Đã lấy một headline ngẫu nhiên${actingMessage}.` });
    }

    const sample = await assertAssignmentAccess(parsed.data.payload.assignmentId!, parsed.data.payload.sampleId!, auth.profile.id, isManagerView);
    const dbPayload = toDbPayload(parsed.data.payload);

    if (parsed.data.action === "save-draft") {
      const { error } = await supabaseAdmin!.from("annotation_drafts").upsert({ ...dbPayload, saved_at: new Date().toISOString() }, { onConflict: "assignment_id" });
      if (error) throw new Error(error.message);
      await supabaseAdmin!.from("annotation_assignments").update({ status: "IN_PROGRESS" }).eq("id", parsed.data.payload.assignmentId);
      scheduleAnnotationDriveSync(parsed.data.payload.assignmentId!);
      return Response.json({ success: true, message: "Đã lưu nháp gán nhãn." });
    }

    const validationError = validateSubmission(parsed.data.payload, sample.headline_annotation);
    if (validationError) return Response.json({ success: false, message: validationError }, { status: 400 });

    const { error } = await supabaseAdmin!.from("annotation_submissions").upsert({ ...dbPayload, submitted_at: new Date().toISOString() }, { onConflict: "assignment_id" });
    if (error) throw new Error(error.message);
    await supabaseAdmin!.from("annotation_assignments").update({ status: "SUBMITTED", submitted_at: new Date().toISOString() }).eq("id", parsed.data.payload.assignmentId);
    scheduleAnnotationDriveSync(parsed.data.payload.assignmentId!);
    return Response.json({ success: true, message: parsed.data.payload.needsReview ? "Đã nộp nhãn và đưa vào hàng cần review." : "Đã nộp nhãn." });
  } catch (error) {
    return Response.json({ success: false, message: error instanceof Error ? error.message : "Không lưu được gán nhãn." }, { status: 500 });
  }
}

