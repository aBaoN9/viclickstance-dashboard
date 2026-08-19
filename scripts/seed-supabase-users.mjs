import { createClient } from "@supabase/supabase-js";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const envPath = resolve(rootDir, ".env.local");
const outputPath = resolve(rootDir, "supabase", "seeded-auth-accounts.local.json");

function loadEnvFile(path) {
  if (!existsSync(path)) return;
  const lines = readFileSync(path, "utf8").split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const index = trimmed.indexOf("=");
    if (index === -1) continue;
    const key = trimmed.slice(0, index).trim();
    const value = trimmed.slice(index + 1).trim().replace(/^['"]|['"]$/g, "");
    if (!process.env[key]) process.env[key] = value;
  }
}

loadEnvFile(envPath);

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!supabaseUrl || !serviceRoleKey) {
  throw new Error("Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in .env.local");
}

const supabase = createClient(supabaseUrl, serviceRoleKey, {
  auth: { autoRefreshToken: false, persistSession: false }
});

const sharedPassword = "VCS@2026!";

const accounts = [
  { code: "PM01", email: "pm01@vcs.vn", password: sharedPassword, fullName: "PM01 · Quản lý dự án", role: "PROJECT_MANAGER", team: "Management" },
  { code: "C01", email: "c01@vcs.vn", password: sharedPassword, fullName: "C01 · Collector 01", role: "COLLECTION_MEMBER", team: "Collection" },
  { code: "C02", email: "c02@vcs.vn", password: sharedPassword, fullName: "C02 · Collector 02", role: "COLLECTION_MEMBER", team: "Collection" },
  { code: "C03", email: "c03@vcs.vn", password: sharedPassword, fullName: "C03 · Collector 03", role: "COLLECTION_MEMBER", team: "Collection" },
  { code: "C04", email: "c04@vcs.vn", password: sharedPassword, fullName: "C04 · Collector 04", role: "COLLECTION_MEMBER", team: "Collection" },
  { code: "P01", email: "p01@vcs.vn", password: sharedPassword, fullName: "P01 · Processor 01", role: "PROCESSING_MEMBER", team: "Processing" },
  { code: "P02", email: "p02@vcs.vn", password: sharedPassword, fullName: "P02 · Processor 02", role: "PROCESSING_MEMBER", team: "Processing" },
  { code: "P03", email: "p03@vcs.vn", password: sharedPassword, fullName: "P03 · Processor 03", role: "PROCESSING_MEMBER", team: "Processing" },
  { code: "P04", email: "p04@vcs.vn", password: sharedPassword, fullName: "P04 · Processor 04", role: "PROCESSING_MEMBER", team: "Processing" },
  { code: "A01", email: "a01@vcs.vn", password: sharedPassword, fullName: "A01 · Annotator 01", role: "ANNOTATION_MEMBER", team: "Annotation" },
  { code: "A02", email: "a02@vcs.vn", password: sharedPassword, fullName: "A02 · Annotator 02", role: "ANNOTATION_MEMBER", team: "Annotation" },
  { code: "A03", email: "a03@vcs.vn", password: sharedPassword, fullName: "A03 · Annotator 03", role: "ANNOTATION_MEMBER", team: "Annotation" },
  { code: "A04", email: "a04@vcs.vn", password: sharedPassword, fullName: "A04 · Annotator 04", role: "ANNOTATION_MEMBER", team: "Annotation" },
  { code: "A05", email: "a05@vcs.vn", password: sharedPassword, fullName: "A05 · Annotator 05", role: "ANNOTATION_MEMBER", team: "Annotation" },
  { code: "A06", email: "a06@vcs.vn", password: sharedPassword, fullName: "A06 · Annotator 06", role: "ANNOTATION_MEMBER", team: "Annotation" },
  { code: "A07", email: "a07@vcs.vn", password: sharedPassword, fullName: "A07 · Annotator 07", role: "ANNOTATION_MEMBER", team: "Annotation" }
];

const memberRows = accounts
  .filter((account) => account.code !== "PM01")
  .map((account) => ({
    member_id: account.code,
    name: account.fullName.replace(`${account.code} · `, ""),
    role: account.code.startsWith("C") ? "Collector" : account.code.startsWith("P") ? "Processor" : "Annotator",
    team: account.team,
    responsibility: account.code.startsWith("C")
      ? "Thu thập bài theo batch được giao"
      : account.code.startsWith("P")
        ? "Xử lý dữ liệu theo batch được giao"
        : "Gán nhãn headline theo batch được giao",
    assigned_sources: null,
    assigned_batches: null,
    note: `${account.team} ${account.code}`
  }));

async function findUserByAccount(account) {
  let page = 1;
  while (true) {
    const { data, error } = await supabase.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw error;
    const legacyEmail = `${account.code.toLowerCase()}@viclickstance.local`;
    const user = data.users.find((item) => {
      const email = item.email?.toLowerCase();
      return email === account.email.toLowerCase()
        || email === legacyEmail
        || item.user_metadata?.code === account.code;
    });
    if (user) return user;
    if (data.users.length < 1000) return null;
    page += 1;
  }
}

async function upsertAuthUser(account) {
  const existingUser = await findUserByAccount(account);
  if (existingUser) {
    const { data, error } = await supabase.auth.admin.updateUserById(existingUser.id, {
      email: account.email,
      password: account.password,
      email_confirm: true,
      user_metadata: { code: account.code, full_name: account.fullName, role: account.role, team: account.team }
    });
    if (error) throw error;
    return { user: data.user, action: "updated" };
  }

  const { data, error } = await supabase.auth.admin.createUser({
    email: account.email,
    password: account.password,
    email_confirm: true,
    user_metadata: { code: account.code, full_name: account.fullName, role: account.role, team: account.team }
  });
  if (error) throw error;
  return { user: data.user, action: "created" };
}

const seeded = [];

for (const account of accounts) {
  const { user, action } = await upsertAuthUser(account);
  const { error: profileError } = await supabase.from("profiles").upsert({
    id: user.id,
    full_name: account.fullName,
    role: account.role,
    team_name: account.team,
    is_active: true,
    updated_at: new Date().toISOString()
  }, { onConflict: "id" });
  if (profileError) throw profileError;
  seeded.push({ code: account.code, email: account.email, password: account.password, role: account.role, team: account.team, action });
}

let memberAssignmentStatus = "skipped";
const { error: memberError } = await supabase.from("member_assignments").upsert(memberRows, { onConflict: "member_id" });
if (memberError) {
  memberAssignmentStatus = `skipped: ${memberError.message}`;
} else {
  memberAssignmentStatus = `seeded ${memberRows.length}`;
}

writeFileSync(outputPath, JSON.stringify({ generatedAt: new Date().toISOString(), accounts: seeded, memberAssignments: memberAssignmentStatus }, null, 2), "utf8");

console.log(`Seeded ${seeded.length} auth accounts. Member assignments: ${memberAssignmentStatus}.`);
for (const account of seeded) {
  console.log(`${account.action.padEnd(7)} ${account.code.padEnd(4)} ${account.email.padEnd(30)} ${account.role}`);
}
console.log(`Credentials saved to ${outputPath}`);
