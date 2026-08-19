"use client";

import { FormEvent, useMemo, useState } from "react";
import { AlertCircle, CheckCircle2, Copy, FlaskConical, Loader2, Newspaper, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { DATASET_SCHEMA } from "@/lib/viclickstance-schema";

const rawFields = DATASET_SCHEMA.articlesRaw;
const crawlFields = DATASET_SCHEMA.crawlLog;
const imageFields = DATASET_SCHEMA.imageManifest;

type ExtractResponse = {
  success: boolean;
  message?: string;
  mode?: string;
  model?: string;
  values?: Record<string, string>;
  article?: Record<string, string>;
  crawlLog?: Record<string, string>;
  imageManifest?: Record<string, string>;
  filledFields?: string[];
  missingRawFields?: string[];
  warnings?: string[];
  diagnostics?: Record<string, unknown>;
  elapsedMs?: number;
};

const fieldLabels: Record<string, string> = {
  raw_id: "Raw ID",
  source_id: "Mã nguồn",
  source_name: "Tên nguồn",
  source_domain: "Domain nguồn",
  article_url: "URL bài báo",
  canonical_url: "Canonical URL",
  headline_raw: "Tiêu đề gốc",
  lead_raw: "Lead / sapo",
  body_excerpt_raw: "Trích đoạn thân bài",
  body_word_count: "Số từ thân bài",
  category_raw: "Chuyên mục gốc",
  subcategory_raw: "Chuyên mục con",
  project_category: "Nhóm chủ đề dự án",
  publish_datetime_raw: "Ngày đăng gốc",
  publish_datetime_iso: "Ngày đăng ISO",
  updated_datetime_iso: "Ngày cập nhật ISO",
  timezone: "Múi giờ",
  crawl_datetime_iso: "Thời điểm crawl",
  author_raw: "Tác giả",
  article_type: "Loại bài",
  language: "Ngôn ngữ",
  thumbnail_url: "Ảnh đại diện",
  image_file_name: "Tên file ảnh",
  image_alt: "Alt ảnh",
  image_caption: "Chú thích ảnh",
  image_credit: "Nguồn ảnh",
  html_file_name: "Tên file HTML",
  http_status: "HTTP status",
  page_status: "Trạng thái trang",
  paywall_flag: "Paywall",
  sponsored_flag: "Tài trợ/quảng cáo",
  collector_id: "Collector ID",
  crawl_batch_id: "Mã lô crawl",
  collection_note: "Ghi chú thu thập",
  request_id: "Request ID",
  requested_url: "URL đã yêu cầu",
  final_url: "URL cuối",
  request_datetime: "Thời điểm request",
  retry_count: "Số lần retry",
  content_type: "Content-Type",
  elapsed_ms: "Thời gian tải",
  error_type: "Loại lỗi",
  error_message: "Thông báo lỗi",
  crawler_version: "Crawler version",
  image_url: "URL ảnh",
  local_image_path: "Path ảnh local",
  image_extension: "Đuôi ảnh",
  mime_type: "MIME ảnh",
  image_width: "Rộng ảnh",
  image_height: "Cao ảnh",
  file_size_bytes: "Dung lượng ảnh",
  sha256: "SHA-256",
  download_status: "Trạng thái tải ảnh",
  is_main_image: "Ảnh chính",
  is_placeholder: "Ảnh placeholder",
  image_note: "Ghi chú ảnh"
};

export default function DeepSeekExtractTestPage() {
  const [url, setUrl] = useState("");
  const [collectorId, setCollectorId] = useState("LAB");
  const [crawlBatchId, setCrawlBatchId] = useState("DEEPSEEK_LAB");
  const [projectCategory, setProjectCategory] = useState("");
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);
  const [result, setResult] = useState<ExtractResponse | null>(null);

  const filledCount = result?.filledFields?.length ?? 0;
  const missingCount = result?.missingRawFields?.length ?? rawFields.length;
  const jsonPreview = useMemo(() => JSON.stringify(result?.article ?? {}, null, 2), [result]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoading(true);
    setCopied(false);
    setResult(null);

    try {
      const response = await fetch("/api/labs/deepseek-extract", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url, collectorId, crawlBatchId, projectCategory })
      });
      const rawText = await response.text();
      const payload = safeJsonParse(rawText);
      setResult(payload ?? {
        success: false,
        message: rawText.trim() || `API lab không trả JSON hợp lệ (HTTP ${response.status}).`,
        warnings: ["Nếu đang dùng VnExpress, hãy kiểm tra link có đầy đủ slug và mã bài, thường kết thúc bằng số hoặc .html."]
      });
    } catch (error) {
      setResult({
        success: false,
        message: error instanceof Error ? error.message : "Không gọi được API lab.",
        warnings: ["Kiểm tra dev server hoặc network."]
      });
    } finally {
      setLoading(false);
    }
  }

  async function copyArticleJson() {
    await navigator.clipboard.writeText(jsonPreview);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  }

  return (
    <main className="min-h-screen px-4 py-6 text-slate-950 sm:px-6 lg:px-8">
      <div className="mx-auto flex w-full max-w-7xl flex-col gap-5">
        <section className="overflow-hidden rounded-[2rem] border border-white/70 bg-slate-950 text-white shadow-[0_30px_90px_rgba(15,23,42,.18)]">
          <div className="grid gap-6 bg-[radial-gradient(circle_at_20%_10%,rgba(248,113,113,.34),transparent_24rem),linear-gradient(135deg,#111827,#7f1d1d_58%,#ef4444)] p-6 md:grid-cols-[1.3fr_.7fr] md:p-8">
            <div className="space-y-4">
              <div className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3 py-1 text-xs font-bold uppercase tracking-[.18em] text-rose-50">
                <FlaskConical className="h-4 w-4" /> DeepSeek extraction lab
              </div>
              <div>
                <h1 className="text-3xl font-black tracking-[-.05em] sm:text-4xl">Test tự điền thông tin bài báo</h1>
                <p className="mt-3 max-w-3xl text-sm leading-6 text-rose-50/85 sm:text-base">
                  Trang này là lab tách riêng tại <span className="font-bold">/deepseek-extract-test</span>, chỉ gọi API test và không ghi Supabase, không thay đổi dashboard hiện tại.
                </p>
              </div>
            </div>
            <div className="rounded-[1.5rem] border border-white/15 bg-white/10 p-4 text-sm text-rose-50/90 backdrop-blur">
              <div className="flex items-center gap-2 font-extrabold text-white"><ShieldCheck className="h-4 w-4" /> Vùng an toàn</div>
              <ul className="mt-3 space-y-2">
                <li>• Không nối menu web cũ.</li>
                <li>• Không lưu dữ liệu vào DB.</li>
                <li>• Production mặc định tắt endpoint lab.</li>
              </ul>
            </div>
          </div>
        </section>

        <form onSubmit={handleSubmit} className="grid gap-4 rounded-[1.7rem] border border-white/80 bg-white/85 p-4 shadow-card backdrop-blur lg:grid-cols-[minmax(28rem,1fr)_9rem_11rem_13rem_auto]">
          <label className="space-y-2 md:col-span-1">
            <span className="text-xs font-extrabold uppercase tracking-[.14em] text-slate-500">Link bài báo</span>
            <Input value={url} onChange={(event) => setUrl(event.target.value)} placeholder="https://vnexpress.net/ten-bai-viet-5108563.html" className="h-12 rounded-2xl font-mono text-sm" required />
            <span className="block truncate text-xs text-slate-400">Đang nhập: {url || "chưa có link"}</span>
          </label>
          <label className="space-y-2">
            <span className="text-xs font-extrabold uppercase tracking-[.14em] text-slate-500">Collector</span>
            <Input value={collectorId} onChange={(event) => setCollectorId(event.target.value)} className="h-12 rounded-2xl" />
          </label>
          <label className="space-y-2">
            <span className="text-xs font-extrabold uppercase tracking-[.14em] text-slate-500">Batch</span>
            <Input value={crawlBatchId} onChange={(event) => setCrawlBatchId(event.target.value)} className="h-12 rounded-2xl" />
          </label>
          <label className="space-y-2">
            <span className="text-xs font-extrabold uppercase tracking-[.14em] text-slate-500">Project category</span>
            <Input value={projectCategory} onChange={(event) => setProjectCategory(event.target.value)} placeholder="NEWS_SOCIETY" className="h-12 rounded-2xl" />
          </label>
          <div className="flex items-end">
            <Button type="submit" disabled={loading} className="h-12 w-full rounded-2xl px-6">
              {loading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Newspaper className="mr-2 h-4 w-4" />}
              Trích xuất
            </Button>
          </div>
        </form>

        {result && (
          <section className="grid gap-4 lg:grid-cols-[.85fr_1.15fr]">
            <div className="space-y-4">
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    {result.success ? <CheckCircle2 className="h-5 w-5 text-emerald-600" /> : <AlertCircle className="h-5 w-5 text-red-600" />}
                    Kết quả lab
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="grid grid-cols-3 gap-3 text-center text-sm">
                    <Metric label="Field đã điền" value={String(filledCount)} />
                    <Metric label="Raw còn thiếu" value={String(missingCount)} />
                    <Metric label="Thời gian" value={`${result.elapsedMs ?? 0}ms`} />
                  </div>
                  {result.message && <div className="rounded-2xl bg-red-50 p-3 text-sm font-semibold text-red-700">{result.message}</div>}
                  {!!result.warnings?.length && (
                    <div className="rounded-2xl bg-amber-50 p-3 text-sm text-amber-800">
                      <div className="font-extrabold">Cảnh báo</div>
                      <ul className="mt-2 space-y-1">
                        {result.warnings.map((warning) => <li key={warning}>• {warning}</li>)}
                      </ul>
                    </div>
                  )}
                  <div className="rounded-2xl bg-slate-50 p-3 text-xs text-slate-600">
                    <div><span className="font-bold">Mode:</span> {result.mode ?? "-"}</div>
                    <div><span className="font-bold">Model:</span> {result.model ?? "-"}</div>
                  </div>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle>JSON raw_articles</CardTitle>
                  <Button type="button" onClick={copyArticleJson} className="min-h-9 px-4 text-xs">
                    <Copy className="mr-2 h-3.5 w-3.5" /> {copied ? "Đã copy" : "Copy"}
                  </Button>
                </CardHeader>
                <CardContent>
                  <pre className="max-h-[28rem] overflow-auto rounded-2xl bg-slate-950 p-4 text-xs leading-5 text-slate-100">{jsonPreview}</pre>
                </CardContent>
              </Card>
            </div>

            <div className="space-y-4">
              <FieldGroup title="Raw articles theo guide" fields={rawFields} values={result.article} />
              <FieldGroup title="Crawl log" fields={crawlFields} values={result.crawlLog} />
              <FieldGroup title="Image manifest" fields={imageFields} values={result.imageManifest} />
            </div>
          </section>
        )}
      </div>
    </main>
  );
}

function safeJsonParse(value: string): ExtractResponse | null {
  try {
    return JSON.parse(value) as ExtractResponse;
  } catch {
    return null;
  }
}
function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl border border-slate-100 bg-white p-3 shadow-sm">
      <div className="text-lg font-black tracking-[-.04em] text-slate-950">{value}</div>
      <div className="mt-1 text-[.7rem] font-bold uppercase tracking-[.12em] text-slate-400">{label}</div>
    </div>
  );
}

function FieldGroup({ title, fields, values }: { title: string; fields: readonly string[]; values?: Record<string, string> }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
      </CardHeader>
      <CardContent>
        <div className="overflow-hidden rounded-2xl border border-slate-100 bg-white">
          {fields.map((field) => {
            const value = values?.[field] ?? "";
            return (
              <div key={field} className="grid gap-2 border-b border-slate-100 p-3 text-sm last:border-b-0 md:grid-cols-[13rem_1fr]">
                <div>
                  <div className="font-extrabold text-slate-800">{fieldLabels[field] ?? field}</div>
                  <div className="text-xs text-slate-400">{field}</div>
                </div>
                <div className={value ? "whitespace-pre-wrap text-slate-700" : "text-slate-300"}>{value || "—"}</div>
              </div>
            );
          })}
        </div>
      </CardContent>
    </Card>
  );
}



