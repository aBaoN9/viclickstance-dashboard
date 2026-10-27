import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";

const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const outputPath = resolve(rootDir, "supabase", "annotation-support-accounts.local.json");
const envArg = process.argv.indexOf("--env");
const envPath = envArg >= 0 ? process.argv[envArg + 1] : resolve(rootDir, ".env.local");
const apply = process.argv.includes("--apply");

if (!envPath || !existsSync(envPath)) throw new Error("Provide an existing .env.local with --env.");
for (const line of readFileSync(envPath, "utf8").split(/\r?\n/)) {
  const match = line.trim().match(/^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/);
  if (!match || process.env[match[1]]) continue;
  process.env[match[1]] = match[2].trim().replace(/^['"]|['"]$/g, "");
}

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) throw new Error("Missing Supabase URL or service role key.");
const supabase = createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });
const accounts = Array.from({ length: 5 }, (_, index) => {
  const number = String(index + 8).padStart(2, "0");
  return { code: `A${number}`, email: `a${number}@vcs.vn`, name: `A${number} · Annotator ${number}` };
});

async function listUsers() {
  const users = [];
  for (let page = 1; ; page += 1) {
    const { data, error } = await supabase.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw error;
    users.push(...data.users);
    if (data.users.length < 200) return users;
  }
}

function saveManifest(manifest) {
  writeFileSync(outputPath, JSON.stringify(manifest, null, 2), { encoding: "utf8", flag: "w" });
}

const users = await listUsers();
const byEmail = new Map(users.map((user) => [user.email?.toLowerCase(), user]));
const existingManifest = existsSync(outputPath) ? JSON.parse(readFileSync(outputPath, "utf8")) : null;
const existingEntries = new Map((existingManifest?.accounts ?? []).map((account) => [account.code, account]));
for (const account of accounts) {
  const existingUser = byEmail.get(account.email);
  const entry = existingEntries.get(account.code);
  if (existingUser && (!entry || entry.id !== existingUser.id)) {
    throw new Error(`${account.code} already exists outside this script; refusing to change it.`);
  }
}

console.log(accounts.map((account) => `${account.code}: ${byEmail.has(account.email) ? "already created" : "to create"}`).join("\n"));
if (!apply) {
  console.log("Dry run only. Pass --apply to create the missing accounts.");
  process.exit(0);
}

const manifest = existingManifest ?? {
  generatedAt: new Date().toISOString(),
  accounts: accounts.map((account) => ({
    ...account,
    password: `${randomBytes(24).toString("base64url")}aA1!`,
    status: "planned"
  }))
};
if (manifest.accounts.length !== accounts.length || accounts.some((account) => !manifest.accounts.some((entry) => entry.code === account.code && entry.email === account.email && entry.password))) {
  throw new Error("Local credential manifest is incomplete; refusing to continue.");
}
if (!existingManifest) saveManifest(manifest);

for (const account of manifest.accounts) {
  let user = byEmail.get(account.email);
  if (!user && account.id) throw new Error(`${account.code} was previously created but is now missing; refusing to recreate it.`);
  if (!user) {
    const { data, error } = await supabase.auth.admin.createUser({
      email: account.email,
      password: account.password,
      email_confirm: true,
      user_metadata: { code: account.code, full_name: account.name, role: "ANNOTATION_MEMBER", team: "Annotation" }
    });
    if (error) throw error;
    user = data.user;
    account.id = user.id;
    account.status = "created";
    saveManifest(manifest);
  }
  const { error: profileError } = await supabase.from("profiles").upsert({
    id: user.id,
    full_name: account.name,
    role: "ANNOTATION_MEMBER",
    team_name: "Annotation",
    is_active: true,
    updated_at: new Date().toISOString()
  }, { onConflict: "id" });
  if (profileError) throw profileError;
  const { error: memberError } = await supabase.from("member_assignments").upsert({
    member_id: account.code,
    name: `Annotator ${account.code.slice(1)}`,
    role: "Annotator",
    team: "Annotation",
    responsibility: "Gán nhãn headline theo batch được giao",
    assigned_sources: null,
    assigned_batches: null,
    note: `Annotation ${account.code}`
  }, { onConflict: "member_id" });
  if (memberError) throw memberError;
  account.id = user.id;
  account.status = "ready";
  saveManifest(manifest);
  console.log(`${account.code}: ready`);
}
console.log(`Credentials stored locally at ${outputPath}`);

