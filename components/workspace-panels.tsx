"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { AlertTriangle, ArrowRight, CheckCircle2, Clipboard, Database, ExternalLink, FileCheck2, FileText, Fingerprint, GitCompareArrows, Globe2, Images, LockKeyhole, PackageCheck, PenTool, RefreshCw, ShieldCheck, Sparkles, UploadCloud } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { DashboardContent } from "@/components/dashboard-content";
import { QualityControlWorkspace } from "@/components/quality-control-workspace";
import { ProjectDataPreview } from "@/components/project-data-preview";
import { SystemHealthPanel } from "@/components/system-health-panel";
import { DailyMemberReport } from "@/components/daily-member-report";
import { GuideReportExport } from "@/components/guide-report-export";
import { MemberProgressPanel } from "@/components/member-progress-panel";
import { ACTIVE_COLLECTION_SOURCES, APP_ROLES, APP_STATUSES, DATASET_SCHEMA, LEAD_SCOPES, OFFICIAL_CATEGORIES, OFFICIAL_SOURCES, PROCESSING_VERSIONS, REJECTION_REASONS, SOURCE_OF_TRUTH, STORAGE_PATHS, STRATEGY_LABELS, WORKFLOW } from "@/lib/viclickstance-schema";
import { type AuthProfile } from "@/lib/auth-roles";
import { annotationMembers, collectionMembers, processingMembers, projectMembers, type ProjectMember } from "@/lib/project-personnel";
import { canonicalDatasetTables, dataFoundationPrinciples, driveLakeZones, scaleStorageEstimates, storageImplementationSteps, supabaseStorageBuckets, warehouseTableGroups } from "@/lib/data-warehouse-blueprint";
import { workspaceTabs, type WorkspaceSection } from "@/lib/workspace-tabs";
import { cn } from "@/lib/utils";

const stageTone = ["from-sky-500 to-cyan-400", "from-emerald-500 to-teal-400", "from-indigo-500 to-blue-400", "from-violet-500 to-fuchsia-400", "from-amber-500 to-orange-400"];

const collectionFiles = [
  { name: "articles_raw.csv", fields: DATASET_SCHEMA.articlesRaw.length, path: "02_Raw_Data/Articles_Raw", icon: FileText },
  { name: "image_manifest.csv", fields: DATASET_SCHEMA.imageManifest.length, path: "02_Raw_Data/Image_Manifest", icon: Images },
  { name: "crawl_log.csv", fields: DATASET_SCHEMA.crawlLog.length, path: "02_Raw_Data/Crawl_Logs", icon: UploadCloud }
];

type CollectionSource = {
  id: string;
  name: string;
  domain: string;
  finalTarget: number;
  isActive?: boolean;
  isGuideAligned?: boolean;
  expectedName?: string | null;
  expectedDomain?: string | null;
  allowedCategories?: string[];
};

type CollectionCategory = {
  code: string;
  name: string;
  note: string;
  isActive?: boolean;
};

type CollectionBatch = {
  id: string;
  projectBatchId?: string | null;
  projectBatchCode?: string | null;
  projectBatchTitle?: string | null;
  projectBatchTarget?: number | null;
  projectBatchMonthStart?: string | null;
  projectBatchMonthEnd?: string | null;
  projectBatchDeadline?: string | null;
  sourceId: string;
  month: string;
  category: string;
  target: number;
  nextSequence: number;
  assignee: string;
  status?: string;
  collected?: number;
  rangeStart?: number;
  rangeEnd?: number;
};

type CollectionBalanceItem = {
  key: string;
  label: string;
  target: number;
  collected: number;
  batches: number;
};

type CollectionAssignee = {
  code: string;
  name: string;
  email: string | null;
};

type CollectionConfig = {
  sources: CollectionSource[];
  categories: CollectionCategory[];
  activeCollectors: CollectionAssignee[];
  batches: CollectionBatch[];
};

const collectionBatches = [
  { id: "COL_SRC01_202508_NEWS_SOCIETY_B01", sourceId: "SRC01", month: "2025-08", category: "NEWS_SOCIETY", target: 25, nextSequence: 9, assignee: "C01", collected: 8 },
  { id: "COL_SRC02_202510_EDUCATION_B01", sourceId: "SRC02", month: "2025-10", category: "EDUCATION", target: 25, nextSequence: 18, assignee: "C03", collected: 17 },
  { id: "COL_SRC06_202508_TECH_SCIENCE_B01", sourceId: "SRC06", month: "2025-08", category: "TECH_SCIENCE", target: 25, nextSequence: 12, assignee: "C02", collected: 11 },
  { id: "COL_SRC09_202603_BUSINESS_B01", sourceId: "SRC09", month: "2026-03", category: "BUSINESS", target: 25, nextSequence: 6, assignee: "C04", collected: 5 }
] as const;

const collectionExtractFields = [
  { file: "articles_raw.csv", field: "raw_id", note: "Tạo từ lô đã khóa: VCS_<SOURCE_ID>_<YYYYMM>_<SEQUENCE>", mode: "batch" },
  { file: "articles_raw.csv", field: "source_id", note: "Mã nguồn trong registry SRC01–SRC12", mode: "batch" },
  { file: "articles_raw.csv", field: "source_name", note: "Tên nguồn báo", mode: "auto" },
  { file: "articles_raw.csv", field: "source_domain", note: "Domain nguồn", mode: "auto" },
  { file: "articles_raw.csv", field: "article_url", note: "URL thu thập được", mode: "auto" },
  { file: "articles_raw.csv", field: "canonical_url", note: "Canonical URL sau khi chuẩn hóa", mode: "auto" },
  { file: "articles_raw.csv", field: "headline_raw", note: "Tiêu đề đúng như trên trang", mode: "manual" },
  { file: "articles_raw.csv", field: "lead_raw", note: "Đoạn dẫn hoặc mô tả ngắn", mode: "manual" },
  { file: "articles_raw.csv", field: "body_excerpt_raw", note: "500–1.000 ký tự đầu của nội dung", mode: "manual" },
  { file: "articles_raw.csv", field: "category_raw", note: "Category gốc của báo", mode: "manual" },
  { file: "articles_raw.csv", field: "subcategory_raw", note: "Subcategory gốc nếu có", mode: "manual" },
  { file: "articles_raw.csv", field: "project_category", note: "Một trong 10 category chuẩn; mặc định theo lô", mode: "batch" },
  { file: "articles_raw.csv", field: "publish_datetime_raw", note: "Ngày giờ đúng như trên trang", mode: "manual" },
  { file: "articles_raw.csv", field: "publish_datetime_iso", note: "Ngày giờ định dạng ISO 8601", mode: "manual" },
  { file: "articles_raw.csv", field: "thumbnail_url", note: "URL ảnh chính", mode: "manual" },
  { file: "articles_raw.csv", field: "image_file_name", note: "Tên ảnh đã tải theo raw_id", mode: "batch" },
  { file: "articles_raw.csv", field: "html_file_name", note: "Tên HTML lưu nội bộ", mode: "batch" },
  { file: "image_manifest.csv", field: "raw_id", note: "Liên kết với bài viết", mode: "batch" },
  { file: "image_manifest.csv", field: "image_url", note: "URL ảnh gốc", mode: "manual" },
  { file: "image_manifest.csv", field: "local_image_path", note: "Đường dẫn ảnh trong Drive", mode: "batch" },
  { file: "image_manifest.csv", field: "image_extension", note: "jpg, jpeg, png hoặc webp; AVIF được hệ thống chuyển sang JPEG", mode: "upload" },
  { file: "image_manifest.csv", field: "mime_type", note: "MIME type thực tế", mode: "upload" },
  { file: "image_manifest.csv", field: "image_width", note: "Chiều rộng tối thiểu 300 px", mode: "upload" },
  { file: "image_manifest.csv", field: "image_height", note: "Chiều cao tối thiểu 200 px", mode: "upload" },
  { file: "image_manifest.csv", field: "file_size_bytes", note: "Kích thước file tối thiểu 10 KB", mode: "upload" },
  { file: "image_manifest.csv", field: "download_status", note: "success, failed hoặc review", mode: "upload" },
  { file: "crawl_log.csv", field: "request_id", note: "Mã request khi đưa vào kho", mode: "batch" },
  { file: "crawl_log.csv", field: "requested_url", note: "URL crawler yêu cầu", mode: "auto" },
  { file: "crawl_log.csv", field: "crawler_version", note: "Phiên bản crawler", mode: "auto" }
] as const;

const collectionStoreTargets = [
  { name: "articles_raw.csv", path: "02_Raw_Data/<SOURCE>/<YYYY-MM>/metadata/", note: "Lưu metadata gốc của bài" },
  { name: "image_manifest.csv", path: "02_Raw_Data/<SOURCE>/<YYYY-MM>/images/", note: "Lưu đường dẫn/hash/trạng thái ảnh" },
  { name: "<raw_id>.html.gz", path: "02_Raw_Data/<SOURCE>/<YYYY-MM>/html/", note: "Lưu HTML gốc để truy xuất lỗi" },
  { name: "crawl_log.csv", path: "02_Raw_Data/<SOURCE>/<YYYY-MM>/logs/", note: "Chỉ ghi khi request/lưu vào kho" }
] as const;

const initialCollectionSavedSamples = [
  { rawId: "VCS_SRC01_202508_00041", source: "VnExpress", files: "articles_raw.csv, image_manifest.csv, HTML, crawl_log.csv", status: "Đã lưu" },
  { rawId: "VCS_SRC06_202508_00018", source: "Znews", files: "articles_raw.csv, crawl_log.csv", status: "Cần bổ sung ảnh" }
];

type CollectionView = "info" | "status" | "collect" | "saved";
type CollectionWizardStep = "article" | "image" | "log" | "review";
type CollectionManagerView = "overview" | "main" | "children" | "balance";
type CollectionChildGroupMode = "project" | "source" | "category";

type CollectionManualFields = {
  sourceId: string;
  sourceName: string;
  sourceDomain: string;
  articleUrl: string;
  canonicalUrl: string;
  headlineRaw: string;
  leadRaw: string;
  bodyExcerptRaw: string;
  bodyWordCount: string;
  categoryRaw: string;
  subcategoryRaw: string;
  projectCategory: string;
  publishDatetimeRaw: string;
  publishDatetimeIso: string;
  updatedDatetimeIso: string;
  timezone: string;
  crawlDatetimeIso: string;
  authorRaw: string;
  articleType: string;
  language: string;
  thumbnailUrl: string;
  imageAlt: string;
  imageCaption: string;
  imageCredit: string;
  articleHttpStatus: string;
  pageStatus: string;
  paywallFlag: string;
  sponsoredFlag: string;
  collectorId: string;
  crawlBatchId: string;
  collectionNote: string;
  imageUrl: string;
  imageExtension: string;
  mimeType: string;
  imageWidth: string;
  imageHeight: string;
  fileSizeBytes: string;
  sha256: string;
  downloadStatus: string;
  isMainImage: string;
  isPlaceholder: string;
  imageNote: string;
  requestedUrl: string;
  finalUrl: string;
  requestDatetime: string;
  crawlHttpStatus: string;
  retryCount: string;
  contentType: string;
  elapsedMs: string;
  errorType: string;
  errorMessage: string;
  crawlerVersion: string;
};

type CollectionRows = {
  articlesRaw: Record<string, string>;
  imageManifest: Record<string, string>;
  crawlLog: Record<string, string>;
};

type SavedCollectionSample = {
  rawId: string;
  source: string;
  files: string;
  status: string;
  canonicalUrl?: string;
  batchId?: string;
  category?: string;
  imageFileName?: string;
  htmlFileName?: string;
  savedAt?: string;
  drive?: {
    basePath?: string;
    metadataFolderUrl?: string;
    htmlFolderUrl?: string;
    imagesFolderUrl?: string;
    fileCount?: number;
    files?: Array<{ name: string; url?: string }>;
    driveWarning?: string;
  };
};

type SavedCollectionRecord = {
  raw: {
    raw_id: string;
    source_id?: string | null;
    source_name?: string | null;
    source_domain?: string | null;
    article_url?: string | null;
    canonical_url?: string | null;
    headline_raw?: string | null;
    lead_raw?: string | null;
    body_excerpt_raw?: string | null;
    category_raw?: string | null;
    subcategory_raw?: string | null;
    project_category?: string | null;
    publish_datetime_raw?: string | null;
    publish_datetime_iso?: string | null;
    updated_datetime_iso?: string | null;
    timezone?: string | null;
    crawl_datetime_iso?: string | null;
    author_raw?: string | null;
    article_type?: string | null;
    language?: string | null;
    thumbnail_url?: string | null;
    image_file_name?: string | null;
    html_file_name?: string | null;
    http_status?: number | null;
    page_status?: string | null;
    collection_note?: string | null;
    collector_id?: string | null;
    crawl_batch_id?: string | null;
    drive_html_path?: string | null;
    drive_metadata_path?: string | null;
    drive_upload_status?: string | null;
    drive_error?: string | null;
    drive_uploaded_at?: string | null;
    created_at?: string | null;
    updated_at?: string | null;
  };
  image?: {
    image_url?: string | null;
    local_image_path?: string | null;
    image_extension?: string | null;
    mime_type?: string | null;
    image_width?: number | null;
    image_height?: number | null;
    file_size_bytes?: number | null;
    download_status?: string | null;
    is_main_image?: number | boolean | null;
    is_placeholder?: number | boolean | null;
    image_note?: string | null;
  } | null;
  crawlLog?: {
    request_id?: string | null;
    requested_url?: string | null;
    final_url?: string | null;
    request_datetime?: string | null;
    http_status?: number | null;
    retry_count?: number | null;
    content_type?: string | null;
    elapsed_ms?: number | null;
    error_type?: string | null;
    error_message?: string | null;
    crawler_version?: string | null;
  } | null;
  batch?: {
    crawl_batch_id?: string | null;
    project_batch_id?: string | null;
    source_id?: string | null;
    batch_month?: string | null;
    project_category?: string | null;
    target_count?: number | null;
    assignee_code?: string | null;
    range_start?: number | null;
    range_end?: number | null;
    status?: string | null;
  } | null;
};

type CollectionField = {
  key: keyof CollectionManualFields;
  label: string;
  placeholder?: string;
  textarea?: boolean;
};

type ExtractionNotice = {
  mode: string;
  provider?: string;
  model?: string;
  cacheHit?: boolean;
  aiSuccess: boolean;
  filledFields: string[];
  technicalFilledFields: string[];
  warnings: string[];
  elapsedMs: number;
};

type CollectionHandoffIssue = {
  severity: "BLOCKER" | "WARNING";
  code: string;
  message: string;
  rawId?: string;
  path?: string;
};

type CollectionHandoffCheck = {
  batchId: string;
  target: number;
  rawCount: number;
  imageCount: number;
  crawlLogCount: number;
  htmlCount: number;
  driveSuccessCount: number;
  manualQcRequired: number;
  manualQcMarked: number;
  canHandoff: boolean;
  issues: CollectionHandoffIssue[];
  rawIds: string[];
  driveAudit?: { checked: boolean; total: number; missing: number; unknown?: number; paths: Array<{ path: string; exists: boolean; error?: string }> };
};

const COLLECTION_DRAFT_KEY = "viclickstance_collection_current_draft";
const COLLECTION_ACTIVE_STATE_KEY = "viclickstance_collection_active_state";
const collectionViewIds: CollectionView[] = ["info", "status", "collect", "saved"];
const collectionWizardStepIds: CollectionWizardStep[] = ["article", "image", "log", "review"];
function isCollectionWizardStep(value: unknown): value is CollectionWizardStep {
  return typeof value === "string" && collectionWizardStepIds.includes(value as CollectionWizardStep);
}

function getCollectionActiveStateKey(memberCode: string | null | undefined) {
  return `${COLLECTION_ACTIVE_STATE_KEY}:${memberCode || "manager"}`;
}

function isCollectionView(value: unknown): value is CollectionView {
  return typeof value === "string" && collectionViewIds.includes(value as CollectionView);
}
function driveUploadBadge(status?: string | null) {
  if (status === "SUCCESS") return { label: "Drive OK", className: "bg-emerald-50 text-emerald-700" };
  if (status === "FAILED") return { label: "Drive lỗi", className: "bg-rose-50 text-rose-700" };
  if (status === "SKIPPED") return { label: "Chưa đẩy Drive", className: "bg-amber-50 text-amber-700" };
  return { label: "Chưa đồng bộ Drive", className: "bg-slate-100 text-slate-600" };
}

function normalizeCollectionBatchStatus(status?: string | null) {
  return String(status ?? "OPEN").trim().toUpperCase().replace(/\s+/g, "_");
}

function isCollectionBatchSent(status?: string | null) {
  return ["READY_FOR_PROCESSING", "PARTIAL_PROCESSING", "PROCESSING", "PROCESSED", "READY_FOR_ANNOTATION"].includes(normalizeCollectionBatchStatus(status));
}

function isCollectionBatchWritable(status?: string | null) {
  return ["OPEN", "IN_PROGRESS", "NEED_MORE"].includes(normalizeCollectionBatchStatus(status));
}

function collectionBatchStatusLabel(status?: string | null) {
  const normalized = normalizeCollectionBatchStatus(status);
  if (normalized === "READY_FOR_PROCESSING") return "Đã gửi xử lý";
  if (normalized === "PARTIAL_PROCESSING") return "Đã gửi một phần";
  if (normalized === "PROCESSING") return "Đang xử lý";
  if (normalized === "PROCESSED") return "Đã xử lý";
  if (normalized === "READY_FOR_ANNOTATION") return "Chờ gán nhãn";
  if (normalized === "NEED_MORE") return "Cần bổ sung";
  if (normalized === "SUGGESTED") return "Đề xuất";
  return "Đang thu thập";
}

const collectionPublishStart = new Date("2025-08-01T00:00:00+07:00").getTime();
const collectionPublishEnd = new Date("2026-07-31T23:59:59+07:00").getTime();

const collectionFieldKeys = [
  "sourceId", "sourceName", "sourceDomain", "articleUrl", "canonicalUrl", "headlineRaw", "leadRaw", "bodyExcerptRaw", "bodyWordCount", "categoryRaw", "subcategoryRaw", "projectCategory", "publishDatetimeRaw", "publishDatetimeIso", "updatedDatetimeIso", "timezone", "crawlDatetimeIso", "authorRaw", "articleType", "language", "thumbnailUrl", "imageAlt", "imageCaption", "imageCredit", "articleHttpStatus", "pageStatus", "paywallFlag", "sponsoredFlag", "collectorId", "crawlBatchId", "collectionNote", "imageUrl", "imageExtension", "mimeType", "imageWidth", "imageHeight", "fileSizeBytes", "sha256", "downloadStatus", "isMainImage", "isPlaceholder", "imageNote", "requestedUrl", "finalUrl", "requestDatetime", "crawlHttpStatus", "retryCount", "contentType", "elapsedMs", "errorType", "errorMessage", "crawlerVersion"
] as const satisfies ReadonlyArray<keyof CollectionManualFields>;

const collectionFixedFieldKeys = [
  "sourceId",
  "sourceName",
  "sourceDomain",
  "projectCategory",
  "collectorId",
  "crawlBatchId"
] as const satisfies ReadonlyArray<keyof CollectionManualFields>;

const collectionFixedFieldSet = new Set<keyof CollectionManualFields>(collectionFixedFieldKeys);

const collectionCsvFieldMap: Record<keyof CollectionManualFields, { file: "articles_raw.csv" | "image_manifest.csv" | "crawl_log.csv"; csv: string }> = {
  sourceId: { file: "articles_raw.csv", csv: "source_id" },
  sourceName: { file: "articles_raw.csv", csv: "source_name" },
  sourceDomain: { file: "articles_raw.csv", csv: "source_domain" },
  articleUrl: { file: "articles_raw.csv", csv: "article_url" },
  canonicalUrl: { file: "articles_raw.csv", csv: "canonical_url" },
  headlineRaw: { file: "articles_raw.csv", csv: "headline_raw" },
  leadRaw: { file: "articles_raw.csv", csv: "lead_raw" },
  bodyExcerptRaw: { file: "articles_raw.csv", csv: "body_excerpt_raw" },
  bodyWordCount: { file: "articles_raw.csv", csv: "body_word_count" },
  categoryRaw: { file: "articles_raw.csv", csv: "category_raw" },
  subcategoryRaw: { file: "articles_raw.csv", csv: "subcategory_raw" },
  projectCategory: { file: "articles_raw.csv", csv: "project_category" },
  publishDatetimeRaw: { file: "articles_raw.csv", csv: "publish_datetime_raw" },
  publishDatetimeIso: { file: "articles_raw.csv", csv: "publish_datetime_iso" },
  updatedDatetimeIso: { file: "articles_raw.csv", csv: "updated_datetime_iso" },
  timezone: { file: "articles_raw.csv", csv: "timezone" },
  crawlDatetimeIso: { file: "articles_raw.csv", csv: "crawl_datetime_iso" },
  authorRaw: { file: "articles_raw.csv", csv: "author_raw" },
  articleType: { file: "articles_raw.csv", csv: "article_type" },
  language: { file: "articles_raw.csv", csv: "language" },
  thumbnailUrl: { file: "articles_raw.csv", csv: "thumbnail_url" },
  imageAlt: { file: "articles_raw.csv", csv: "image_alt" },
  imageCaption: { file: "articles_raw.csv", csv: "image_caption" },
  imageCredit: { file: "articles_raw.csv", csv: "image_credit" },
  articleHttpStatus: { file: "articles_raw.csv", csv: "http_status" },
  pageStatus: { file: "articles_raw.csv", csv: "page_status" },
  paywallFlag: { file: "articles_raw.csv", csv: "paywall_flag" },
  sponsoredFlag: { file: "articles_raw.csv", csv: "sponsored_flag" },
  collectorId: { file: "articles_raw.csv", csv: "collector_id" },
  crawlBatchId: { file: "articles_raw.csv", csv: "crawl_batch_id" },
  collectionNote: { file: "articles_raw.csv", csv: "collection_note" },
  imageUrl: { file: "image_manifest.csv", csv: "image_url" },
  imageExtension: { file: "image_manifest.csv", csv: "image_extension" },
  mimeType: { file: "image_manifest.csv", csv: "mime_type" },
  imageWidth: { file: "image_manifest.csv", csv: "image_width" },
  imageHeight: { file: "image_manifest.csv", csv: "image_height" },
  fileSizeBytes: { file: "image_manifest.csv", csv: "file_size_bytes" },
  sha256: { file: "image_manifest.csv", csv: "sha256" },
  downloadStatus: { file: "image_manifest.csv", csv: "download_status" },
  isMainImage: { file: "image_manifest.csv", csv: "is_main_image" },
  isPlaceholder: { file: "image_manifest.csv", csv: "is_placeholder" },
  imageNote: { file: "image_manifest.csv", csv: "image_note" },
  requestedUrl: { file: "crawl_log.csv", csv: "requested_url" },
  finalUrl: { file: "crawl_log.csv", csv: "final_url" },
  requestDatetime: { file: "crawl_log.csv", csv: "request_datetime" },
  crawlHttpStatus: { file: "crawl_log.csv", csv: "http_status" },
  retryCount: { file: "crawl_log.csv", csv: "retry_count" },
  contentType: { file: "crawl_log.csv", csv: "content_type" },
  elapsedMs: { file: "crawl_log.csv", csv: "elapsed_ms" },
  errorType: { file: "crawl_log.csv", csv: "error_type" },
  errorMessage: { file: "crawl_log.csv", csv: "error_message" },
  crawlerVersion: { file: "crawl_log.csv", csv: "crawler_version" }
};

const articleFieldGroups: Array<{ title: string; hint: string; fields: CollectionField[] }> = [
  { title: "Nguồn & URL", hint: "Hệ thống tự nhận diện, nhưng vẫn cho sửa nếu cần.", fields: [
    { key: "sourceId", label: "source_id", placeholder: "SRC01" },
    { key: "sourceName", label: "source_name", placeholder: "VnExpress" },
    { key: "sourceDomain", label: "source_domain", placeholder: "vnexpress.net" },
    { key: "articleUrl", label: "article_url", placeholder: "URL bài báo" },
    { key: "canonicalUrl", label: "canonical_url", placeholder: "URL canonical" }
  ] },
  { title: "Nội dung bài", hint: "Không thêm field gán nhãn ở bước thu thập.", fields: [
    { key: "headlineRaw", label: "headline_raw", placeholder: "Tiêu đề gốc" },
    { key: "leadRaw", label: "lead_raw", placeholder: "Đoạn dẫn gốc" },
    { key: "bodyExcerptRaw", label: "body_excerpt_raw", placeholder: "500-1000 ký tự đầu", textarea: true },
    { key: "bodyWordCount", label: "body_word_count", placeholder: "Số từ nội dung" },
    { key: "authorRaw", label: "author_raw", placeholder: "Tác giả nếu có" }
  ] },
  { title: "Ngày & phân loại", hint: "Ngày xuất bản phải nằm trong 01/08/2025–31/07/2026.", fields: [
    { key: "categoryRaw", label: "category_raw", placeholder: "Chuyên mục gốc" },
    { key: "subcategoryRaw", label: "subcategory_raw", placeholder: "Chuyên mục con" },
    { key: "projectCategory", label: "project_category" },
    { key: "publishDatetimeRaw", label: "publish_datetime_raw", placeholder: "Ngày giờ gốc" },
    { key: "publishDatetimeIso", label: "publish_datetime_iso", placeholder: "2025-08-01T07:30:00+07:00" },
    { key: "updatedDatetimeIso", label: "updated_datetime_iso", placeholder: "Nếu có" },
    { key: "timezone", label: "timezone", placeholder: "Asia/Ho_Chi_Minh" },
    { key: "crawlDatetimeIso", label: "crawl_datetime_iso", placeholder: "Thời điểm crawl" }
  ] },
  { title: "Ảnh, flag & người thu thập", hint: "Flag chỉ là metadata gốc, không phải nhãn clickbait.", fields: [
    { key: "articleType", label: "article_type", placeholder: "article" },
    { key: "language", label: "language", placeholder: "vi" },
    { key: "thumbnailUrl", label: "thumbnail_url", placeholder: "Ảnh chính/og:image" },
    { key: "imageAlt", label: "image_alt", placeholder: "Alt ảnh" },
    { key: "imageCaption", label: "image_caption", placeholder: "Caption ảnh" },
    { key: "imageCredit", label: "image_credit", placeholder: "Nguồn ảnh" },
    { key: "articleHttpStatus", label: "http_status", placeholder: "200" },
    { key: "pageStatus", label: "page_status", placeholder: "valid / review / rejected / error" },
    { key: "paywallFlag", label: "paywall_flag", placeholder: "false/review/true" },
    { key: "sponsoredFlag", label: "sponsored_flag", placeholder: "false/review/true" },
    { key: "collectorId", label: "collector_id", placeholder: "C01" },
    { key: "crawlBatchId", label: "crawl_batch_id", placeholder: "COL_SRC01_202508..." },
    { key: "collectionNote", label: "collection_note", placeholder: "Ghi chú thu thập", textarea: true }
  ] }
];

const imageFieldGroups: Array<{ title: string; hint: string; fields: CollectionField[] }> = [
  { title: "Nguồn ảnh", hint: "Có thể lấy từ Firecrawl, og:image hoặc nhập tay.", fields: [
    { key: "imageUrl", label: "image_url", placeholder: "URL ảnh gốc" },
    { key: "imageExtension", label: "image_extension", placeholder: "jpg/png/webp; AVIF tự chuyển JPEG" },
    { key: "mimeType", label: "mime_type", placeholder: "image/jpeg" },
    { key: "downloadStatus", label: "download_status", placeholder: "success/review/failed" }
  ] },
  { title: "Kích thước & hash", hint: "Upload ảnh để tự điền width, height, size và sha256.", fields: [
    { key: "imageWidth", label: "image_width", placeholder: "Chiều rộng" },
    { key: "imageHeight", label: "image_height", placeholder: "Chiều cao" },
    { key: "fileSizeBytes", label: "file_size_bytes", placeholder: "Dung lượng byte" },
    { key: "sha256", label: "sha256", placeholder: "Hash file" }
  ] },
  { title: "Cờ kiểm ảnh", hint: "Giữ ảnh chính và đánh dấu placeholder nếu nghi ngờ logo/ảnh trống.", fields: [
    { key: "isMainImage", label: "is_main_image", placeholder: "true" },
    { key: "isPlaceholder", label: "is_placeholder", placeholder: "false" },
    { key: "imageNote", label: "image_note", placeholder: "Ghi chú ảnh", textarea: true }
  ] }
];

const logFieldGroups: Array<{ title: string; hint: string; fields: CollectionField[] }> = [
  { title: "Request", hint: "Log để audit crawler, retry và lỗi truy cập.", fields: [
    { key: "requestedUrl", label: "requested_url", placeholder: "URL yêu cầu" },
    { key: "finalUrl", label: "final_url", placeholder: "URL cuối sau redirect" },
    { key: "requestDatetime", label: "request_datetime", placeholder: "ISO datetime" },
    { key: "crawlHttpStatus", label: "http_status", placeholder: "200" },
    { key: "retryCount", label: "retry_count", placeholder: "0" },
    { key: "contentType", label: "content_type", placeholder: "text/html" },
    { key: "elapsedMs", label: "elapsed_ms", placeholder: "Thời gian crawl" },
    { key: "errorType", label: "error_type", placeholder: "Để trống nếu không lỗi" },
    { key: "errorMessage", label: "error_message", placeholder: "Thông báo lỗi nếu có", textarea: true },
    { key: "crawlerVersion", label: "crawler_version", placeholder: "firecrawl-adapter-v0.1" }
  ] }
];

const collectionFieldLabelMap = Object.fromEntries(
  [...articleFieldGroups, ...imageFieldGroups, ...logFieldGroups].flatMap((group) => group.fields.map((field) => [field.key, field.label]))
) as Record<keyof CollectionManualFields, string>;

const annotationSample = {
  id: "VCS0006812",
  rawId: "VCS_SRC06_202605_006812",
  headline: "Lý do iPhone 17 khiến dân tình đứng ngồi không yên",
  source: "Znews",
  category: "TECH_SCIENCE"
};

type AppRole = (typeof APP_ROLES)[number];
type LeadScope = (typeof LEAD_SCOPES)[number];

type RoleProfile = {
  label: string;
  subtitle: string;
  headline: string;
  tone: string;
  metric: string;
  assignments: { name: string; detail: string; progress: number; color: string }[];
  weeklyAssignments?: { member: string; batch: string; scope: string; target: string; deadline: string; status: string }[];
  risks: string[];
  actions: string[];
  dailyFlow: string[];
};

const roleProfiles: Record<AppRole, RoleProfile> = {
  PROJECT_MANAGER: {
    label: "Quản lý dự án",
    subtitle: "Ra quyết định, duyệt thay đổi và kiểm soát rủi ro toàn bộ dataset.",
    headline: "Trung tâm duyệt việc, rủi ro và chốt dữ liệu",
    tone: "from-blue-600 to-cyan-500",
    metric: "18 việc cần duyệt",
    assignments: [
      { name: "Checklist chốt dữ liệu", detail: "Khóa schema, QC, phân xử, export", progress: 64, color: "bg-blue-500" },
      { name: "Rà soát chất lượng tuần", detail: "độ đồng thuận, xung đột, ảnh hợp lệ", progress: 82, color: "bg-emerald-500" },
      { name: "Sổ theo dõi rủi ro", detail: "quota/nguồn/chuyên mục/deadline", progress: 58, color: "bg-amber-500" }
    ],
    risks: ["Ảnh hợp lệ dưới 90% ở SRC08", "Conflict tăng trong nhóm strategy CGB/EI", "Category LAW thiếu mẫu so với quota"],
    actions: ["Duyệt yêu cầu xử lý", "Mở cổng chốt dữ liệu", "Xuất báo cáo tuần", "Gửi quyết định chuẩn"],
    dailyFlow: ["Kiểm tra rủi ro", "Duyệt vấn đề", "Rà soát QC", "Chốt quyết định"]
  },
  STUDENT_LEADER: {
    label: "Lead nhóm nhỏ",
    subtitle: "Điều phối batch hằng ngày, chia việc và kiểm tra trước khi gửi lên quản lý.",
    headline: "Bảng điều phối batch, blocker và standup",
    tone: "from-indigo-600 to-violet-500",
    metric: "7 batch đang điều phối",
    assignments: [
      { name: "Annotation batches", detail: "ANN-B25-014 → ANN-B25-018", progress: 71, color: "bg-violet-500" },
      { name: "Collection review", detail: "schema + image manifest", progress: 88, color: "bg-emerald-500" },
      { name: "Mẫu cần xử lý", detail: "crawler, category, duplicate", progress: 45, color: "bg-amber-500" }
    ],
    risks: ["Một thành viên annotation còn 42 mẫu quá hạn", "SRC06 đổi layout crawler", "2 batch thiếu crawl_log"],
    actions: ["Chia batch", "Ghi mẫu cần xử lý", "Gửi báo cáo ngày", "Đẩy mẫu sang QC"],
    dailyFlow: ["Nhận blocker", "Chia việc", "Review batch", "Báo cáo PM"]
  },
  COLLECTION_MEMBER: {
    label: "Nhân sự Thu thập",
    subtitle: "Thu thập raw data đúng nguồn, category, publish window và schema đã chốt.",
    headline: "Queue thu thập theo nguồn/category và validation raw",
    tone: "from-cyan-500 to-sky-500",
    metric: "186 raw cần validate",
    assignments: [
      { name: "articles_raw.csv", detail: "Không thêm field annotation", progress: 76, color: "bg-cyan-500" },
      { name: "image_manifest.csv", detail: "download_status + sha256", progress: 69, color: "bg-blue-500" },
      { name: "crawl_log.csv", detail: "http_status/page_status", progress: 84, color: "bg-emerald-500" }
    ],
    risks: ["URL không còn truy cập được", "Ảnh logo/placeholder", "Bài sponsored/paywall phải ghi collection_note"],
    actions: ["Import CSV", "Upload ảnh", "Chạy validation", "Ghi collection_note"],
    dailyFlow: ["Crawl", "Tải ảnh", "Validate", "Gửi lead review"]
  },
  PROCESSING_MEMBER: {
    label: "Nhân sự Xử lý",
    subtitle: "Chuyển raw approved sang processed, không chỉnh sửa raw data.",
    headline: "Workbench làm sạch, dedup, image QC và event clustering",
    tone: "from-blue-500 to-indigo-500",
    metric: "312 mẫu cần xử lý",
    assignments: [
      { name: "Schema validation v0.1", detail: "field order + required fields", progress: 100, color: "bg-emerald-500" },
      { name: "Headline normalization v0.3", detail: "Unicode NFC + whitespace", progress: 83, color: "bg-blue-500" },
      { name: "Event clustering v0.6", detail: "avoid train/val/test leakage", progress: 52, color: "bg-amber-500" }
    ],
    risks: ["headline_annotation không được đổi sau annotation", "event leakage nếu cluster muộn", "duplicate_status thiếu lý do"],
    actions: ["Chạy QC ảnh", "Ghi processing_note", "Mark duplicate", "Tạo v0.9 candidate"],
    dailyFlow: ["Validate", "Normalize", "Dedup", "Freeze candidate"]
  },
  ANNOTATION_MEMBER: {
    label: "Nhân sự Gán nhãn",
    subtitle: "Gán clickbait, 7 strategy labels, evidence span và confidence.",
    headline: "Annotation queue tập trung vào headline_annotation",
    tone: "from-fuchsia-500 to-violet-500",
    metric: "64 mẫu còn lại",
    assignments: [
      { name: "Not started", detail: "Mẫu chưa mở", progress: 38, color: "bg-slate-400" },
      { name: "Draft", detail: "Autosave chưa submit", progress: 22, color: "bg-amber-500" },
      { name: "Submitted", detail: "Đã nộp chờ QC", progress: 74, color: "bg-emerald-500" }
    ],
    risks: ["Evidence span phải xuất hiện chính xác", "confidence=1 cần adjudication", "Mỗi mẫu chỉ có một owner annotation"],
    actions: ["Mở mẫu tiếp theo", "Lưu nháp", "Submit", "Đánh needs_review"],
    dailyFlow: ["Đọc headline", "Chọn label", "Chọn evidence", "Submit"]
  },

};

const leadScopeProfiles: Record<LeadScope, RoleProfile> = {
  COLLECTION: {
    label: "Lead Thu thập",
    subtitle: "Quản lý nhóm thu thập: nguồn báo, category, publish window, raw CSV và ảnh thumbnail.",
    headline: "Điều phối raw batches, quota nguồn và validation collection",
    tone: "from-cyan-600 to-blue-500",
    metric: "3 batch raw cần review",
    assignments: [
      { name: "Nguồn & quota", detail: "10 nguồn hoạt động trong registry SRC01–SRC12", progress: 78, color: "bg-cyan-500" },
      { name: "Raw schema review", detail: "articles_raw/image_manifest/crawl_log", progress: 86, color: "bg-blue-500" },
      { name: "Collection blockers", detail: "URL chết, ảnh lỗi, sponsored/paywall", progress: 52, color: "bg-amber-500" }
    ],
    weeklyAssignments: [
      { member: "Minh", batch: "COL-B25-016", scope: "SRC01/SRC03 · 08–09/2025", target: "260 raw", deadline: "Thứ 4", status: "Đang làm" },
      { member: "Lan", batch: "COL-B25-017", scope: "SRC02/SRC04 · 10–11/2025", target: "260 raw", deadline: "Thứ 5", status: "Lỗi 18 ảnh" },
      { member: "An", batch: "COL-B25-018", scope: "SRC05/SRC06 · 12/2025", target: "320 raw", deadline: "Thứ 6", status: "Chờ review" }
    ],
    risks: ["Nguồn dự phòng phải được PM duyệt", "Không thêm field annotation vào raw", "Thiếu crawl_log sẽ chặn batch sang Processing"],
    actions: ["Giao batch thu thập", "Review raw", "Đẩy sang Processing", "Ghi lỗi crawler"],
    dailyFlow: ["Check quota", "Review raw", "Gỡ blocker", "Handoff Processing"]
  },
  PROCESSING: {
    label: "Lead Xử lý",
    subtitle: "Quản lý nhóm xử lý: schema validation, normalize headline, dedup, image QC và event clustering.",
    headline: "Điều phối processed batches và version freeze v0.1 → v1.0",
    tone: "from-indigo-600 to-blue-500",
    metric: "2 candidate cần freeze",
    assignments: [
      { name: "Version pipeline", detail: "v0.1/v0.3/v0.6/v0.9/v1.0", progress: 74, color: "bg-indigo-500" },
      { name: "Decision log", detail: "rejection_reason + processing_note", progress: 69, color: "bg-blue-500" },
      { name: "Annotation-ready gate", detail: "freeze trước khi gán nhãn", progress: 58, color: "bg-amber-500" }
    ],
    weeklyAssignments: [
      { member: "Khoa", batch: "PROC-B25-012", scope: "raw approved 1201–1500", target: "300 mẫu", deadline: "Thứ 4", status: "Đang làm" },
      { member: "Vy", batch: "PROC-B25-013", scope: "raw approved 1501–1800", target: "300 mẫu", deadline: "Thứ 5", status: "Có blocker" },
      { member: "Tú", batch: "PROC-B25-014", scope: "raw approved 1801–2020", target: "220 mẫu", deadline: "Thứ 6", status: "Chờ freeze" }
    ],
    risks: ["Không sửa raw approved", "headline_annotation không đổi sau freeze", "Event cluster phải có trước split train/val/test"],
    actions: ["Giao xử lý", "Freeze v0.9", "Trả về Collection", "Mở decision log"],
    dailyFlow: ["Validate", "Review dedup", "Check event", "Freeze candidate"]
  },
  ANNOTATION: {
    label: "Lead Gán nhãn",
    subtitle: "Quản lý nhóm gán nhãn: chia assignment, theo dõi draft/submitted, deadline và needs_review.",
    headline: "Điều phối annotation queue, workload annotator và handoff case khó",
    tone: "from-violet-600 to-fuchsia-500",
    metric: "3 batch annotation tuần này",
    assignments: [
      { name: "Annotation workload", detail: "not started/draft/submitted", progress: 67, color: "bg-violet-500" },
      { name: "Submitted queue", detail: "mẫu đã nộp chờ lead xem nhanh", progress: 61, color: "bg-blue-500" },
      { name: "Needs review", detail: "case khó cần PM/lead xem lại", progress: 46, color: "bg-red-500" }
    ],
    weeklyAssignments: [
      { member: "Mai", batch: "ANN-B25-015", scope: "VCS0006201–VCS0006380", target: "180 mẫu", deadline: "Thứ 5", status: "Đang làm" },
      { member: "Hoàng", batch: "ANN-B25-016", scope: "VCS0006381–VCS0006540", target: "160 mẫu", deadline: "Thứ 6", status: "Trễ 12 mẫu" },
      { member: "Linh", batch: "ANN-B25-017", scope: "VCS0006541–VCS0006720", target: "180 mẫu", deadline: "Thứ 6", status: "Đang làm" }
    ],
    risks: ["Mỗi mẫu chỉ có một owner annotation", "Không đổi headline_annotation", "Evidence span phải khớp headline_annotation"],
    actions: ["Giao batch annotation", "Gửi reminder", "Tổng hợp needs_review", "Báo cáo tiến độ"],
    dailyFlow: ["Chia mẫu", "Theo dõi draft", "Nhắc deadline", "Gửi report"]
  }
};

const taskPersonas = [
  { id: "PROJECT_MANAGER", role: "PROJECT_MANAGER", profile: roleProfiles.PROJECT_MANAGER },
  { id: "LEAD_COLLECTION", role: "STUDENT_LEADER", scope: "COLLECTION", profile: leadScopeProfiles.COLLECTION },
  { id: "LEAD_PROCESSING", role: "STUDENT_LEADER", scope: "PROCESSING", profile: leadScopeProfiles.PROCESSING },
  { id: "LEAD_ANNOTATION", role: "STUDENT_LEADER", scope: "ANNOTATION", profile: leadScopeProfiles.ANNOTATION },
  { id: "COLLECTION_MEMBER", role: "COLLECTION_MEMBER", profile: roleProfiles.COLLECTION_MEMBER },
  { id: "PROCESSING_MEMBER", role: "PROCESSING_MEMBER", profile: roleProfiles.PROCESSING_MEMBER },
  { id: "ANNOTATION_MEMBER", role: "ANNOTATION_MEMBER", profile: roleProfiles.ANNOTATION_MEMBER },
] as const;

type TaskPersonaId = (typeof taskPersonas)[number]["id"];

function PanelHero({ section }: { section: string }) {
  const tab = workspaceTabs.find((item) => item.id === section) ?? workspaceTabs[0];
  const Icon = tab.icon;
  return (
    <Card className="overflow-hidden border-blue-100 bg-[radial-gradient(circle_at_0_0,rgba(59,130,246,.12),transparent_34%),linear-gradient(135deg,#ffffff,rgba(239,246,255,.82))]">
      <CardContent className="grid gap-4 p-5 md:grid-cols-[minmax(0,1fr)_auto] md:items-center">
        <div className="flex min-w-0 items-start gap-4">
          <div className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-primary text-white shadow-[0_18px_40px_rgba(15,42,89,.22)]"><Icon className="h-6 w-6" /></div>
          <div className="min-w-0">
            <Badge className="mb-2 bg-blue-50 text-blue-700">Workspace ViClickStance</Badge>
            <h2 className="text-[clamp(1.2rem,3vw,1.75rem)] font-extrabold tracking-[-0.03em] text-slate-950">{tab.label}</h2>
            <p className="mt-1 max-w-3xl text-sm leading-6 text-slate-600">{tab.description}</p>
          </div>
        </div>
        <div className="grid gap-2 rounded-2xl border border-white/80 bg-white/75 p-3 text-xs font-semibold text-slate-600 shadow-sm backdrop-blur">
          <span className="text-slate-400">Storage map</span>
          <span className="text-primary">{section === "collection" ? STORAGE_PATHS.rawData : section === "processing" ? STORAGE_PATHS.processedData : section === "annotation" ? STORAGE_PATHS.annotation : section === "final-dataset" ? STORAGE_PATHS.finalDataset : STORAGE_PATHS.management}</span>
        </div>
      </CardContent>
    </Card>
  );
}

function WorkflowRail() {
  return (
    <Card>
      <CardHeader><CardTitle>Luồng chuẩn của dự án</CardTitle></CardHeader>
      <CardContent className="grid gap-3 md:grid-cols-4 xl:grid-cols-8">
        {WORKFLOW.map((stage, index) => (
          <div key={stage} className="group grid gap-2 rounded-2xl border border-slate-100 bg-slate-50/70 p-3 transition hover:-translate-y-0.5 hover:bg-white hover:shadow-card">
            <div className={cn("h-1.5 rounded-full bg-gradient-to-r", stageTone[index % stageTone.length])} />
            <span className="text-[0.68rem] font-bold uppercase tracking-[0.16em] text-slate-400">Bước {index + 1}</span>
            <strong className="text-sm leading-snug text-slate-900">{stage}</strong>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

function TasksPanel() {
  const [activePersonaId, setActivePersonaId] = useState<TaskPersonaId>("PROJECT_MANAGER");
  const activePersona = taskPersonas.find((persona) => persona.id === activePersonaId) ?? taskPersonas[0];
  const profile = activePersona.profile;

  return (
    <div className="content-frame tasks-fit grid gap-4">
      <PanelHero section="tasks" />
      <Card className="overflow-hidden border-blue-100 bg-[radial-gradient(circle_at_100%_0,rgba(59,130,246,.16),transparent_24rem),linear-gradient(135deg,#ffffff,rgba(248,250,252,.88))]">
        <CardContent className="grid gap-5 p-5 xl:grid-cols-[minmax(0,1fr)_22rem] xl:items-center">
          <div className="min-w-0">
            <Badge className="bg-slate-900 text-white">Xem theo vai trò</Badge>
            <h2 className="mt-3 text-[clamp(1.35rem,3vw,2.25rem)] font-black leading-tight tracking-[-0.04em] text-slate-950">{profile.headline}</h2>
            <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-600">{profile.subtitle} Nội dung tab thay đổi theo role nhưng vẫn dùng chung workflow, batch, schema và storage mapping ViClickStance.</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Badge className="bg-blue-50 text-blue-700">role: {activePersona.role}</Badge>
              {"scope" in activePersona ? <Badge className="bg-violet-50 text-violet-700">phạm vi nhóm: {activePersona.scope}</Badge> : null}
            </div>
          </div>
          <div className={cn("rounded-3xl bg-gradient-to-br p-5 text-white shadow-[0_24px_60px_rgba(15,42,89,.18)]", profile.tone)}>
            <span className="text-xs font-bold uppercase tracking-[0.18em] text-white/70">Trạng thái hiện tại</span>
            <strong className="mt-3 block text-3xl font-black">{profile.metric}</strong>
            <p className="mt-2 text-sm text-white/80">{profile.label}</p>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="flex flex-wrap gap-2 p-4">
          {taskPersonas.map((persona) => (
            <button
              key={persona.id}
              onClick={() => setActivePersonaId(persona.id)}
              className={cn("rounded-full border px-3 py-2 text-xs font-bold transition", activePersonaId === persona.id ? "border-blue-200 bg-blue-600 text-white shadow-sm" : "border-slate-200 bg-white text-slate-600 hover:border-blue-200 hover:text-blue-700")}
            >
              {persona.profile.label}
            </button>
          ))}
        </CardContent>
      </Card>

      <section className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="grid gap-4">
          {profile.weeklyAssignments ? (
            <Card>
              <CardHeader><CardTitle>Việc tuần này & phân công thành viên</CardTitle></CardHeader>
              <CardContent>
                <div className="dashboard-table-wrap reference-scrollbar">
                  <table className="w-full min-w-[46rem] border-collapse text-sm">
                    <thead>
                      <tr className="border-b text-left text-xs font-bold text-slate-500">
                        <th className="py-3">Thành viên</th>
                        <th>Phạm vi</th>
                        <th>Batch</th>
                        <th>Target</th>
                        <th>Deadline</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {profile.weeklyAssignments.map((item) => (
                        <tr key={item.member + item.batch} className="border-b border-slate-100 last:border-0">
                          <td className="py-3 font-bold text-slate-900">{item.member}</td>
                          <td className="py-3 text-slate-700">{item.scope}</td>
                          <td className="py-3 font-mono text-xs text-primary">{item.batch}</td>
                          <td className="py-3 font-semibold text-slate-700">{item.target}</td>
                          <td className="py-3 text-slate-500">{item.deadline}</td>
                          <td className="py-3"><Badge className="bg-blue-50 text-blue-700">{item.status}</Badge></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </CardContent>
            </Card>
          ) : (
            <section className="grid gap-4 lg:grid-cols-3">
              {profile.assignments.map((assignment) => (
                <Card key={assignment.name} className="p-5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h3 className="font-black text-slate-950">{assignment.name}</h3>
                      <p className="mt-1 text-xs leading-5 text-slate-500">{assignment.detail}</p>
                    </div>
                    <span className="text-lg font-black text-primary">{assignment.progress}%</span>
                  </div>
                  <Progress value={assignment.progress} indicatorClassName={assignment.color} className="mt-5" />
                </Card>
              ))}
            </section>
          )}

          <Card>
            <CardHeader><CardTitle>Blocker cần chú ý</CardTitle></CardHeader>
            <CardContent className="grid gap-3 md:grid-cols-4">
              {profile.risks.map((risk) => (
                <div key={risk} className="rounded-2xl bg-amber-50 p-4 text-sm font-semibold leading-6 text-amber-900">
                  <AlertTriangle className="mb-3 h-5 w-5 text-amber-500" />
                  {risk}
                </div>
              ))}
            </CardContent>
          </Card>
        </div>

        <aside className="grid content-start gap-4">
          <Card className="p-5">
            <h3 className="text-base font-black text-slate-950">Thao tác nhanh</h3>
            <div className="mt-4 grid gap-2">
              {profile.actions.map((action, index) => <Button key={action} className={cn(index === 0 ? "bg-primary" : "bg-slate-900")}>{action}</Button>)}
            </div>
          </Card>

          <Card>
            <CardHeader><CardTitle>Luồng làm việc hôm nay</CardTitle></CardHeader>
            <CardContent className="grid gap-2">
              {profile.dailyFlow.map((step, index) => (
                <div key={step} className="grid grid-cols-[2rem_minmax(0,1fr)] items-center gap-3 rounded-xl bg-slate-50 p-2 text-sm font-semibold">
                  <span className={cn("grid h-8 w-8 place-items-center rounded-full bg-gradient-to-br text-xs text-white", stageTone[index])}>{index + 1}</span>
                  <span>{step}</span>
                </div>
              ))}
            </CardContent>
          </Card>
        </aside>
      </section>
    </div>
  );
}

const trackerStats = [
  { title: "Tiến độ dự án tổng thể", value: "70.8%", note: "↑ 8.2% so với tuần trước", tone: "bg-blue-50 text-blue-600", icon: FileText },
  { title: "Mốc đang hoạt động", value: "3 / 8", note: "Đang triển khai đúng hạn", tone: "bg-emerald-50 text-emerald-600", icon: Database },
  { title: "Công việc quá hạn", value: "5", note: "Cần xử lý sớm", tone: "bg-amber-50 text-amber-600", icon: AlertTriangle },
  { title: "Tỷ lệ hoàn thành đội nhóm", value: "85.6%", note: "↑ 6.4% so với tuần trước", tone: "bg-violet-50 text-violet-600", icon: ShieldCheck }
];

const trackerStages = [
  ["Proposal &\nGuidelines", 100, "done"], ["Data\nCollection", 95, "done"], ["Data\nProcessing", 96, "done"], ["Annotation", 85, "active"],
  ["Quality\nControl", 60, "warning"], ["Adjudication", 25, "todo"], ["Final Dataset\nv1.0", 0, "todo"], ["Archive", 0, "todo"]
] as const;

const milestones = [
  ["Hoàn thành Proposal & Guidelines", "15/01/2025", "Đã hoàn thành", "done"], ["Hoàn thành thu thập đủ 12,000 mẫu", "20/02/2025", "Đã hoàn thành", "done"],
  ["Hoàn thành xử lý dữ liệu (QC1)", "05/03/2025", "Đã hoàn thành", "done"], ["Hoàn thành gán nhãn 8,000 mẫu", "20/05/2025", "Đang thực hiện", "active"],
  ["Hoàn thành Quality Control", "30/05/2025", "Sắp tới", "warning"], ["Hoàn thành Adjudication", "15/06/2025", "Sắp tới", "todo"],
  ["Phát hành Final Dataset v1.0", "30/06/2025", "Sắp tới", "todo"], ["Archive & Tổng kết dự án", "10/07/2025", "Sắp tới", "todo"]
] as const;

const categoryProgress = [
  ["Thu thập dữ liệu", "VnExpress Team", "Đang thực hiện", "22/05/2025", 95, "bg-emerald-500"],
  ["Xử lý dữ liệu", "Tuổi Trẻ Online Team", "Đang thực hiện", "10/05/2025", 96, "bg-emerald-500"],
  ["Gán nhãn", "Znews Team", "Đang thực hiện", "20/05/2025", 85, "bg-blue-500"],
  ["Quality Control", "Kênh14 Team", "Đang thực hiện", "30/05/2025", 60, "bg-orange-500"],
  ["Phân xử (Adjudication)", "CafeF Team", "Chưa bắt đầu", "15/06/2025", 25, "bg-slate-400"],
  ["Final Dataset v1.0", "PMO", "Chưa bắt đầu", "30/06/2025", 0, "bg-slate-300"],
  ["Archive", "PMO", "Chưa bắt đầu", "10/07/2025", 0, "bg-slate-300"]
] as const;

const teamEfficiency = [
  { team: "Thu thập", shortName: "Collect", members: 4, assigned: 48, completed: 44, onTime: 42, qualityPass: 93, efficiency: 88 },
  { team: "Xử lý", shortName: "Process", members: 4, assigned: 42, completed: 39, onTime: 37, qualityPass: 95, efficiency: 89 },
  { team: "Gán nhãn", shortName: "Annotate", members: 7, assigned: 84, completed: 68, onTime: 64, qualityPass: 91, efficiency: 79 }
] as const;

const riskItems = [
  { area: "Gán nhãn", level: "Cao", score: 21, reason: "Trễ nhịp so với deadline tuần", tone: "bg-red-500" },
  { area: "Quality checkpoint", level: "Trung bình", score: 14, reason: "Cần rà checklist trước khi phân xử", tone: "bg-orange-500" },
  { area: "Nguồn dữ liệu", level: "Thấp", score: 7, reason: "Quota còn thiếu nhưng chưa chạm hạn", tone: "bg-amber-400" }
] as const;

const recentActivity: Array<[string, string, string, string]> = [];

const rightUpcoming = [
  ["4", "Hoàn thành gán nhãn 8,000 mẫu", "20/05/2025", "5 ngày nữa", "bg-blue-500"],
  ["5", "Hoàn thành Quality Control", "30/05/2025", "15 ngày nữa", "bg-orange-500"],
  ["6", "Hoàn thành Adjudication", "15/06/2025", "31 ngày nữa", "bg-slate-400"],
  ["7", "Phát hành Final Dataset v1.0", "30/06/2025", "46 ngày nữa", "bg-slate-400"]
] as const;

function ProjectTrackerPanel() {
  return (
    <div className="content-frame tracker-fit grid gap-2">
      <section className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,12.5rem),1fr))] items-stretch gap-2">
        {trackerStats.map(({ title, value, note, tone, icon: Icon }) => (
          <Card key={title} className="h-full p-2.5">
            <div className="flex h-full items-start gap-3">
              <div className={cn("grid h-9 w-9 shrink-0 place-items-center rounded-xl", tone)}><Icon className="h-5 w-5" /></div>
              <div className="min-w-0">
                <p className="text-sm font-bold text-slate-700">{title}</p>
                <strong className="mt-0.5 block text-xl font-black leading-tight text-slate-950">{value}</strong>
                <p className="mt-1 truncate text-[0.7rem] leading-4 text-slate-500">{note}</p>
              </div>
            </div>
          </Card>
        ))}
      </section>

      <Card className="p-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-black text-slate-950">Tiến độ theo giai đoạn</h3>
          <span className="rounded-full bg-blue-50 px-3 py-1 text-[0.7rem] font-bold text-blue-600">Timeline 8 tuần</span>
        </div>
        <div className="mt-2 grid grid-cols-[repeat(auto-fit,minmax(min(100%,6.5rem),1fr))] items-start gap-2 lg:grid-cols-8">
          {trackerStages.map(([label, value, status], index) => (
            <div key={label} className="grid justify-items-stretch gap-2 text-center text-xs">
              <div className="grid grid-cols-[1fr_auto_1fr] items-center">
                <span className={cn("h-0.5", index === 0 ? "bg-transparent" : status === "done" ? "bg-emerald-400" : status === "active" ? "bg-orange-400" : "bg-slate-300")} />
                <span className={cn("grid h-7 w-7 place-items-center rounded-full text-white", status === "done" ? "bg-emerald-500" : status === "active" ? "bg-blue-500" : status === "warning" ? "bg-orange-500" : "bg-slate-300")}><CheckCircle2 className="h-4 w-4" /></span>
                <span className={cn("h-0.5", index === trackerStages.length - 1 ? "bg-transparent" : status === "done" ? "bg-emerald-400" : status === "active" ? "bg-orange-400" : "bg-slate-300")} />
              </div>
              <span className="min-h-7 whitespace-pre-line text-[0.7rem] font-semibold leading-3 text-slate-800">{label}</span>
              <b className={cn(status === "done" ? "text-emerald-500" : status === "active" ? "text-blue-500" : status === "warning" ? "text-orange-500" : "text-slate-500")}>{value}%</b>
            </div>
          ))}
        </div>
      </Card>

      <section className="grid items-stretch gap-2 lg:grid-cols-[minmax(18rem,.72fr)_minmax(0,1.28fr)]">
        <Card className="grid h-full content-start p-2.5">
          <h3 className="text-sm font-black text-slate-950">Mốc quan trọng (Milestones)</h3>
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            {milestones.map(([title, date, state, status], index) => (
              <div key={title} className="grid grid-cols-[1.1rem_minmax(0,1fr)] items-start gap-1.5 rounded-lg bg-slate-50/80 p-1.5 text-xs">
                <span className={cn("grid h-4 w-4 place-items-center rounded-full text-[.55rem] font-black text-white", status === "done" ? "bg-emerald-500" : status === "active" ? "bg-blue-500" : status === "warning" ? "bg-orange-500" : "bg-slate-400")}>{status === "done" ? "✓" : index + 1}</span>
                <span className="min-w-0"><b className="block truncate text-slate-800">{title}</b><small className={cn("block truncate text-[0.68rem]", status === "active" ? "text-blue-500" : "text-slate-500")}>{state} · {date}</small></span>
              </div>
            ))}
          </div>
        </Card>

        <Card className="grid h-full content-start p-2.5">
          <h3 className="text-sm font-black text-slate-950">Tiến độ công việc theo hạng mục</h3>
          <div className="mt-2 dashboard-table-wrap reference-scrollbar">
            <table className="w-full min-w-[40rem] table-fixed text-xs">
              <thead><tr className="border-b text-left text-slate-500"><th className="w-[12rem] py-1.5">Hạng mục</th><th className="w-[8rem]">Chủ sở hữu</th><th className="w-[8rem]">Trạng thái</th><th className="w-[7rem]">Hạn hoàn thành</th><th>Tiến độ</th></tr></thead>
              <tbody>{categoryProgress.map(([name, owner, state, date, value, color]) => <tr key={name} className="border-b border-slate-100 last:border-0"><td className="py-1.5 font-bold text-slate-800"><span className="two-line">{name}</span></td><td className="text-slate-600">{owner}</td><td><Badge className={state === "Đang thực hiện" ? "bg-blue-50 text-blue-600" : "bg-slate-100 text-slate-500"}>{state}</Badge></td><td className="text-slate-600">{date}</td><td><div className="flex items-center gap-2"><Progress value={value} indicatorClassName={color} className="h-1.5" /><b className="shrink-0">{value}%</b></div></td></tr>)}</tbody>
            </table>
          </div>
        </Card>
      </section>

      <section className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,18rem),1fr))] items-stretch gap-2 lg:grid-cols-3">
        <Card className="grid h-full min-h-[14.5rem] grid-rows-[auto_1fr_auto] p-3">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h3 className="text-sm font-black text-slate-950">Hiệu suất đội nhóm (7 ngày qua)</h3>
              <p className="mt-1 text-[0.68rem] font-medium text-slate-500">Tính theo việc hoàn thành đúng hạn / việc được giao.</p>
            </div>
            <Badge className="bg-emerald-50 text-emerald-700">3 nhóm</Badge>
          </div>
          <div className="mt-2 min-h-0">
            <ResponsiveContainer width="100%" height="100%" minHeight={112}>
              <BarChart data={teamEfficiency} layout="vertical" margin={{ top: 4, right: 20, bottom: 0, left: 8 }}>
                <CartesianGrid horizontal={false} stroke="#e2e8f0" />
                <XAxis type="number" domain={[0, 100]} hide />
                <YAxis type="category" dataKey="team" width={66} tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: "#334155", fontWeight: 700 }} />
                <Tooltip cursor={{ fill: "rgba(59,130,246,.08)" }} formatter={(value, name) => [String(value) + "%", name === "efficiency" ? "Hiệu suất" : name]} labelFormatter={(label) => "Nhóm " + label} />
                <Bar dataKey="efficiency" radius={[0, 8, 8, 0]} fill="#2563eb" barSize={14} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <div className="mt-2 grid grid-cols-3 gap-1.5 text-center text-[0.66rem] font-bold text-slate-500">
            {teamEfficiency.map((item) => <div key={item.team} className="rounded-lg bg-slate-50 px-2 py-1"><b className="block text-slate-900">{item.completed}/{item.assigned}</b>{item.shortName}</div>)}
          </div>
        </Card>
        <Card className="grid h-full min-h-[14.5rem] content-start p-3">
          <h3 className="text-sm font-black text-slate-950">Hoạt động gần đây</h3>
          <div className="mt-2 grid gap-2">
            {recentActivity.length ? recentActivity.map(([title, desc, time, tone]) => <div key={title} className="grid grid-cols-[1.8rem_minmax(0,1fr)_4.5rem] gap-1.5 text-xs"><span className={cn("grid h-6 w-6 place-items-center rounded-lg", tone)}><FileText className="h-3.5 w-3.5" /></span><span className="min-w-0"><b className="block truncate text-slate-800">{title}</b><small className="truncate text-slate-500">{desc}</small></span><span className="text-right text-slate-400">{time}</span></div>) : <div className="rounded-xl bg-slate-50 p-3 text-xs font-semibold text-slate-500">Chưa có hoạt động thật.</div>}
          </div>
        </Card>
        <Card className="grid h-full min-h-[14.5rem] grid-rows-[auto_auto_1fr] p-3">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h3 className="text-sm font-black text-slate-950">Bảng rủi ro cần theo dõi</h3>
              <p className="mt-1 text-[0.68rem] font-medium text-slate-500">Điểm = ảnh hưởng × khả năng + gần hạn.</p>
            </div>
            <Badge className="bg-red-50 text-red-600">1 cao</Badge>
          </div>
          <div className="mt-2 grid grid-cols-3 gap-1.5 text-center text-[0.66rem] font-bold">
            <span className="rounded-lg bg-red-50 px-2 py-1 text-red-600">Cao ≥ 18</span>
            <span className="rounded-lg bg-orange-50 px-2 py-1 text-orange-600">TB 10–17</span>
            <span className="rounded-lg bg-amber-50 px-2 py-1 text-amber-600">Thấp &lt; 10</span>
          </div>
          <div className="mt-2 grid gap-2 text-xs">
            {riskItems.map((risk) => <div key={risk.area} className="rounded-xl bg-slate-50 p-2">
              <div className="flex items-center justify-between gap-2"><b className="truncate text-slate-900">{risk.area}</b><span className="shrink-0 font-black text-slate-800">{risk.score}</span></div>
              <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-200"><span className={cn("block h-full rounded-full", risk.tone)} style={{ width: Math.min(risk.score / 25 * 100, 100) + "%" }} /></div>
              <p className="mt-1 truncate text-[0.68rem] font-medium text-slate-500">{risk.level} · {risk.reason}</p>
            </div>)}
          </div>
        </Card>
      </section>
    </div>
  );
}

export function ProjectTrackerRightPanel() {
  return <><Card className="p-4"><h3 className="text-base font-black text-slate-950">Thông tin của tôi</h3><div className="mt-4 grid justify-items-center text-center"><div className="grid h-20 w-20 place-items-center rounded-full bg-blue-100 text-4xl">👨🏻‍💼</div><Badge className="mt-2 bg-emerald-50 text-emerald-700">● Online</Badge><strong className="mt-3 text-lg text-primary">Gia Bảo</strong><p className="text-xs font-semibold text-slate-500">PROJECT_MANAGER</p></div><Button className="mt-4 w-full">Xem hồ sơ cá nhân</Button></Card><Card className="p-4"><div className="flex items-center justify-between"><h3 className="font-black">Mốc sắp tới</h3><a className="text-xs text-blue-600">Xem tất cả</a></div><div className="mt-3 grid gap-2">{rightUpcoming.map(([no, title, date, left, color]) => <div key={title} className="grid grid-cols-[1.6rem_minmax(0,1fr)_4rem] gap-2 rounded-xl bg-slate-50 p-2 text-xs"><span className={`grid h-6 w-6 place-items-center rounded-full text-white ${color}`}>{no}</span><span><b className="block text-slate-800">{title}</b><small>{date}</small></span><span className="text-right text-slate-500">{left}</span></div>)}</div></Card><Card className="p-4"><div className="flex items-center justify-between"><h3 className="font-black">Cảnh báo rủi ro</h3><a className="text-xs text-blue-600">Xem tất cả</a></div><div className="mt-3 grid gap-2 text-xs">{["5 task quá hạn cần xử lý", "Tiến độ QC chậm 10% so với kế hoạch", "Nguồn CafeF còn thiếu 1,500 mẫu"].map((risk) => <div key={risk} className="rounded-xl bg-red-50 p-3 font-semibold text-slate-800"><AlertTriangle className="mr-2 inline h-4 w-4 text-red-500" />{risk}<a className="float-right text-blue-600">Xem</a></div>)}</div></Card><Card className="p-4"><h3 className="font-black">Check-in tuần này</h3><p className="mt-1 text-xs text-slate-400">19/05 - 25/05</p><div className="mt-3 grid gap-3 text-xs font-semibold">{[["Tổng công việc",42,52,"bg-blue-500"],["Hoàn thành",36,52,"bg-emerald-500"],["Quá hạn",5,52,"bg-red-500"],["Tỷ lệ hoàn thành",85.6,100,"bg-violet-500"]].map(([label,value,total,color]) => <div key={label as string}><p>{label}<b className="float-right">{value}{label === "Tỷ lệ hoàn thành" ? "%" : ` / ${total}`}</b></p><Progress value={Number(value) / Number(total) * 100} indicatorClassName={color as string} className="mt-2 h-1.5" /></div>)}</div></Card></>;
}

function CollectionPanel({ accessToken, profile, activeMember }: { accessToken?: string; profile?: AuthProfile; activeMember?: ProjectMember | null }) {
  const fallbackSources = useMemo<CollectionSource[]>(() => OFFICIAL_SOURCES.map((source) => ({ id: source.id, name: source.name, domain: source.domain, finalTarget: source.finalTarget, isActive: source.isActiveByDefault })), []);
  const fallbackCategories = useMemo<CollectionCategory[]>(() => OFFICIAL_CATEGORIES.map((category) => ({ code: category.code, name: category.name, note: category.note, isActive: true })), []);
  const fallbackBatches = useMemo<CollectionBatch[]>(() => collectionBatches.map((batch) => ({ ...batch })), []);
  const fallbackBatchSequences = useMemo(() => createCollectionSequenceMap(fallbackBatches), [fallbackBatches]);
  const [collectionConfig, setCollectionConfig] = useState<CollectionConfig | null>(null);
  const [configMessage, setConfigMessage] = useState("Đang tải cấu hình thu thập...");
  const [isConfigLoading, setIsConfigLoading] = useState(false);
  const [selectedBatchId, setSelectedBatchId] = useState<string>(fallbackBatches[0].id);
  const [selectedProjectBatchId, setSelectedProjectBatchId] = useState("");
  const [batchSequences, setBatchSequences] = useState<Record<string, number>>(fallbackBatchSequences);
  const [articleUrl, setArticleUrl] = useState("");
  const [submittedUrl, setSubmittedUrl] = useState("");
  const [hasChecked, setHasChecked] = useState(false);
  const [saveMessage, setSaveMessage] = useState("");
  const [draftMessage, setDraftMessage] = useState("");
  const [isExtracting, setIsExtracting] = useState(false);
  const [extractElapsedSeconds, setExtractElapsedSeconds] = useState(0);
  const [isSaving, setIsSaving] = useState(false);
  const [extractNotice, setExtractNotice] = useState<ExtractionNotice | null>(null);
  const [extractDialogOpen, setExtractDialogOpen] = useState(false);
  const [autoFilledFields, setAutoFilledFields] = useState<Array<keyof CollectionManualFields>>([]);
  const [savedSamples, setSavedSamples] = useState<SavedCollectionSample[]>([]);
  const [savedRecords, setSavedRecords] = useState<SavedCollectionRecord[]>([]);
  const [savedRecordsMessage, setSavedRecordsMessage] = useState("");
  const [isSavedRecordsLoading, setIsSavedRecordsLoading] = useState(false);
  const [imageMeta, setImageMeta] = useState<{ name: string; size: number; type: string; extension: string; width: number; height: number; status: "success" | "review" | "failed"; note: string } | null>(null);
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imageInputKey, setImageInputKey] = useState(0);
  const [selectedSavedSample, setSelectedSavedSample] = useState<SavedCollectionSample | null>(null);
  const [selectedSavedSampleDetailMessage, setSelectedSavedSampleDetailMessage] = useState("");
  const [selectedSavedRecord, setSelectedSavedRecord] = useState<SavedCollectionRecord | null>(null);
  const [isSavedRecordEditing, setIsSavedRecordEditing] = useState(false);
  const [savedRecordDraft, setSavedRecordDraft] = useState<Record<string, string>>({});
  const [savedRecordEditMessage, setSavedRecordEditMessage] = useState("");
  const [isSavingSavedRecordEdit, setIsSavingSavedRecordEdit] = useState(false);
  const [savedRecordReplacementReason, setSavedRecordReplacementReason] = useState("");
  const [savedRecordReplacementImage, setSavedRecordReplacementImage] = useState<File | null>(null);
  const [savedRecordReplacementInputKey, setSavedRecordReplacementInputKey] = useState(0);
  const [confirmRawOpen, setConfirmRawOpen] = useState(false);
  const [confirmSubmitBatchOpen, setConfirmSubmitBatchOpen] = useState(false);
  const [collectionShortfallReason, setCollectionShortfallReason] = useState("");
  const [isSubmittingBatch, setIsSubmittingBatch] = useState(false);
  const [handoffChecks, setHandoffChecks] = useState<Record<string, CollectionHandoffCheck>>({});
  const [handoffErrors, setHandoffErrors] = useState<Record<string, string>>({});
  const [checkingHandoffBatchId, setCheckingHandoffBatchId] = useState("");
  const [retryingDriveRawId, setRetryingDriveRawId] = useState("");
  const [isBulkHandoffChecking, setIsBulkHandoffChecking] = useState(false);
  const [collectionRefreshToken, setCollectionRefreshToken] = useState(0);
  const [collectionView, setCollectionView] = useState<CollectionView>("info");
  const [collectionWizardStep, setCollectionWizardStep] = useState<CollectionWizardStep>("article");
  const [activeCollectionSlotSequence, setActiveCollectionSlotSequence] = useState<number | null>(null);
  const [manualFields, setManualFields] = useState<CollectionManualFields>(() => createInitialCollectionFields(fallbackBatches[0].category, fallbackBatches[0].assignee, fallbackBatches[0].id));
  const [batchDraft, setBatchDraft] = useState({ sourceId: fallbackBatches[0].sourceId, month: fallbackBatches[0].month, category: fallbackBatches[0].category, target: "25", assignee: "" });
  const [isCreatingBatch, setIsCreatingBatch] = useState(false);
  const [batchMessage, setBatchMessage] = useState("");
  const [startedBatchId, setStartedBatchId] = useState("");
  const [hasOpenedCollectionProjectBatch, setHasOpenedCollectionProjectBatch] = useState(false);
  const [restoredCollectionStateKey, setRestoredCollectionStateKey] = useState("");
  const [restoredDraftIdentity, setRestoredDraftIdentity] = useState("");
  const [collectionMonthFilter, setCollectionMonthFilter] = useState("ALL");
  const [collectionSourceFilter, setCollectionSourceFilter] = useState("ALL");
  const [collectionCategoryFilter, setCollectionCategoryFilter] = useState("ALL");
  const [collectionSortMode, setCollectionSortMode] = useState("id");
  const [collectionManagerView, setCollectionManagerView] = useState<CollectionManagerView>("overview");
  const [managerChildGroupMode, setManagerChildGroupMode] = useState<CollectionChildGroupMode>("project");
  const [managerFocusedProjectBatchId, setManagerFocusedProjectBatchId] = useState("");


  const savedRecordToDraft = (record: SavedCollectionRecord | null): Record<string, string> => {
    if (!record) return {};
    return {
      headline_raw: String(record.raw.headline_raw ?? ""),
      lead_raw: String(record.raw.lead_raw ?? ""),
      body_excerpt_raw: String(record.raw.body_excerpt_raw ?? ""),
      category_raw: String(record.raw.category_raw ?? ""),
      project_category: String(record.raw.project_category ?? ""),
      publish_datetime_raw: String(record.raw.publish_datetime_raw ?? record.raw.publish_datetime_iso ?? ""),
      publish_datetime_iso: String(record.raw.publish_datetime_iso ?? record.raw.publish_datetime_raw ?? ""),
      page_status: String(record.raw.page_status ?? "valid"),
      article_url: String(record.raw.article_url ?? ""),
      canonical_url: String(record.raw.canonical_url ?? ""),
      thumbnail_url: String(record.raw.thumbnail_url ?? ""),
      collection_note: String(record.raw.collection_note ?? ""),
      image_url: String(record.image?.image_url ?? record.raw.thumbnail_url ?? ""),
      download_status: String(record.image?.download_status ?? "success"),
      image_note: String(record.image?.image_note ?? ""),
      request_datetime: String(record.crawlLog?.request_datetime ?? record.raw.crawl_datetime_iso ?? ""),
      http_status: String(record.crawlLog?.http_status ?? record.raw.http_status ?? ""),
      elapsed_ms: String(record.crawlLog?.elapsed_ms ?? ""),
      crawler_version: String(record.crawlLog?.crawler_version ?? "manual-web-v1"),
      error_message: String(record.crawlLog?.error_message ?? "")
    };
  };

  const updateSavedRecordDraft = (field: string, value: string) => {
    setSavedRecordDraft((current) => ({ ...current, [field]: value }));
  };

  const updateSavedRecordArticleUrl = (value: string) => {
    setSavedRecordDraft((current) => {
      const originalCanonical = normalizeArticleUrl(String(selectedSavedRecord?.raw.canonical_url ?? selectedSavedRecord?.raw.article_url ?? ""));
      const currentCanonical = normalizeArticleUrl(current.canonical_url ?? "");
      return {
        ...current,
        article_url: value,
        canonical_url: !currentCanonical || currentCanonical === originalCanonical ? value : current.canonical_url
      };
    });
  };

  useEffect(() => {
    setSavedRecordDraft(savedRecordToDraft(selectedSavedRecord));
    setIsSavedRecordEditing(false);
    setSavedRecordEditMessage("");
    setSavedRecordReplacementReason("");
    setSavedRecordReplacementImage(null);
    setSavedRecordReplacementInputKey((current) => current + 1);
  }, [selectedSavedRecord?.raw.raw_id]);

  const handleSaveSavedRecordEdit = async () => {
    if (!selectedSavedRecord || !accessToken) return;
    if (!selectedSavedRecord.raw.updated_at) {
      setSavedRecordEditMessage("Raw thiếu mốc cập nhật an toàn. Hãy bấm Tải lại rồi thử lại.");
      return;
    }
    const originalArticleUrl = normalizeArticleUrl(String(selectedSavedRecord.raw.article_url ?? ""));
    const originalCanonicalUrl = normalizeArticleUrl(String(selectedSavedRecord.raw.canonical_url ?? selectedSavedRecord.raw.article_url ?? ""));
    const nextArticleUrl = normalizeArticleUrl(savedRecordDraft.article_url ?? "");
    const nextCanonicalUrl = normalizeArticleUrl(savedRecordDraft.canonical_url ?? savedRecordDraft.article_url ?? "");
    const isReplacingArticle = nextArticleUrl !== originalArticleUrl || nextCanonicalUrl !== originalCanonicalUrl;
    if (isReplacingArticle && savedRecordReplacementReason.trim().length < 10) {
      setSavedRecordEditMessage("Thay bài cần ghi lý do ít nhất 10 ký tự.");
      return;
    }
    if (isReplacingArticle && !savedRecordReplacementImage) {
      setSavedRecordEditMessage("Thay bài cần tải ảnh chính của bài mới.");
      return;
    }
    if (isReplacingArticle && !window.confirm(`Thay bài cho ${selectedSavedRecord.raw.raw_id}? raw_id, nguồn, tháng và category vẫn được giữ nguyên; bản cũ sẽ được backup trên Drive.`)) return;
    setIsSavingSavedRecordEdit(true);
    setSavedRecordEditMessage(isReplacingArticle ? "Đang tải bài mới, backup bản cũ và đồng bộ Drive..." : savedRecordReplacementImage ? "Đang xử lý ảnh mới, cập nhật manifest và đồng bộ Drive..." : "Đang lưu chỉnh sửa và đồng bộ Drive...");
    try {
      const imageUpload = savedRecordReplacementImage ? {
        base64: await fileToBase64(savedRecordReplacementImage),
        mimeType: savedRecordReplacementImage.type || "application/octet-stream",
        originalName: savedRecordReplacementImage.name
      } : null;
      const response = await fetch("/api/collection/raw-detail", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
        body: JSON.stringify({
          rawId: selectedSavedRecord.raw.raw_id,
          expectedUpdatedAt: selectedSavedRecord.raw.updated_at,
          mode: isReplacingArticle ? "REPLACE_ARTICLE" : "PATCH",
          replacementReason: isReplacingArticle ? savedRecordReplacementReason.trim() : "",
          raw: {
            headline_raw: savedRecordDraft.headline_raw,
            lead_raw: savedRecordDraft.lead_raw,
            body_excerpt_raw: savedRecordDraft.body_excerpt_raw,
            category_raw: savedRecordDraft.category_raw,
            project_category: savedRecordDraft.project_category,
            publish_datetime_raw: savedRecordDraft.publish_datetime_raw,
            publish_datetime_iso: savedRecordDraft.publish_datetime_iso,
            page_status: savedRecordDraft.page_status,
            article_url: savedRecordDraft.article_url,
            canonical_url: savedRecordDraft.canonical_url,
            thumbnail_url: savedRecordDraft.thumbnail_url,
            collection_note: savedRecordDraft.collection_note
          },
          image: {
            image_url: savedRecordDraft.image_url,
            download_status: savedRecordDraft.download_status,
            image_note: savedRecordDraft.image_note
          },
          crawlLog: {
            request_datetime: savedRecordDraft.request_datetime,
            http_status: savedRecordDraft.http_status,
            elapsed_ms: savedRecordDraft.elapsed_ms,
            crawler_version: savedRecordDraft.crawler_version,
            error_message: savedRecordDraft.error_message
          },
          imageUpload
        })
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok || !payload?.success) throw new Error(payload?.message || "Không lưu được chỉnh sửa raw.");
      const nextRecord: SavedCollectionRecord = { raw: payload.raw, image: payload.image, crawlLog: payload.crawlLog, batch: selectedSavedRecord.batch };
      setSelectedSavedRecord(nextRecord);
      setSavedRecords((records) => records.map((record) => record.raw.raw_id === nextRecord.raw.raw_id ? { ...record, ...nextRecord } : record));
      setIsSavedRecordEditing(false);
      setSavedRecordReplacementReason("");
      setSavedRecordReplacementImage(null);
      setSavedRecordReplacementInputKey((current) => current + 1);
      const backupNote = payload.backupPath ? ` Backup: ${payload.backupPath}.` : "";
      const statusNote = payload.driveStatusWarning ? ` Cảnh báo trạng thái Drive: ${payload.driveStatusWarning}` : "";
      setSavedRecordEditMessage(`${payload.message || "Đã cập nhật raw và đồng bộ Drive."}${backupNote}${statusNote}`);
      await loadSavedCollectionRecords();
      if (selectedBatch?.id) void runHandoffCheck(selectedBatch.id);
    } catch (error) {
      setSavedRecordEditMessage(error instanceof Error ? error.message : "Không lưu được chỉnh sửa raw.");
    } finally {
      setIsSavingSavedRecordEdit(false);
    }
  };

  const allSources = useMemo(() => collectionConfig?.sources?.length ? collectionConfig.sources : fallbackSources.map((source) => ({ ...source, isGuideAligned: true, expectedName: source.name, expectedDomain: source.domain })), [collectionConfig, fallbackSources]);
  const activeSources = useMemo(() => allSources.filter((source) => source.isActive !== false && source.isGuideAligned !== false), [allSources]);
  const activeCategories = useMemo(() => {
    const categories = collectionConfig?.categories.filter((category) => category.isActive !== false) ?? [];
    return categories.length ? categories : fallbackCategories;
  }, [collectionConfig, fallbackCategories]);
  const activeCollectorOptions = useMemo(() => collectionConfig?.activeCollectors ?? [], [collectionConfig]);
  const collectionActiveStateKey = useMemo(() => getCollectionActiveStateKey(activeMember?.code ?? profile?.id), [activeMember?.code, profile?.id]);
  const activeBatches = useMemo(() => {
    return collectionConfig?.batches.filter((batch) => batch.status !== "CLOSED") ?? [];
  }, [collectionConfig]);
  const isCollectionMemberView = profile?.role === "COLLECTION_MEMBER" && activeMember?.team === "Collection";
  const isCollectionManagerView = profile?.role === "PROJECT_MANAGER" || profile?.role === "STUDENT_LEADER";
  const baseScopedBatches = useMemo(() => isCollectionMemberView ? activeBatches.filter((batch) => batch.assignee.toUpperCase() === activeMember.code) : activeBatches, [activeBatches, activeMember, isCollectionMemberView]);
  const collectionFilterOptions = useMemo(() => ({
    months: Array.from(new Set(baseScopedBatches.map((batch) => batch.month))).sort(),
    sources: Array.from(new Set(baseScopedBatches.map((batch) => batch.sourceId))).sort(),
    categories: Array.from(new Set(baseScopedBatches.map((batch) => batch.category))).sort()
  }), [baseScopedBatches]);
  const projectBatchOptions = useMemo(() => {
    const map = new Map<string, { id: string; code: string; title: string; target: number; monthStart: string; monthEnd: string; deadline: string; childCount: number; childTarget: number; collected: number }>();
    baseScopedBatches.forEach((batch) => {
      const key = batch.projectBatchId || batch.id;
      const current = map.get(key) ?? {
        id: key,
        code: batch.projectBatchCode || key,
        title: batch.projectBatchTitle || batch.projectBatchCode || key,
        target: Number(batch.projectBatchTarget ?? 0),
        monthStart: batch.projectBatchMonthStart || batch.month,
        monthEnd: batch.projectBatchMonthEnd || batch.month,
        deadline: batch.projectBatchDeadline || "--",
        childCount: 0,
        childTarget: 0,
        collected: 0
      };
      current.childCount += 1;
      current.childTarget += batch.target;
      current.collected += getCollectionBatchCollected(batch);
      current.target = current.target || current.childTarget;
      map.set(key, current);
    });
    return Array.from(map.values()).sort((a, b) => b.code.localeCompare(a.code));
  }, [baseScopedBatches]);
  const shouldShowProjectBatchList = isCollectionMemberView && !hasOpenedCollectionProjectBatch;
  const activeProjectBatch = projectBatchOptions.find((batch) => batch.id === selectedProjectBatchId) ?? null;
  const scopedBatches = useMemo(() => baseScopedBatches.filter((batch) => {
    if (isCollectionMemberView && !hasOpenedCollectionProjectBatch) return false;
    if (isCollectionMemberView && selectedProjectBatchId && (batch.projectBatchId || batch.id) !== selectedProjectBatchId) return false;
    if (collectionMonthFilter !== "ALL" && batch.month !== collectionMonthFilter) return false;
    if (collectionSourceFilter !== "ALL" && batch.sourceId !== collectionSourceFilter) return false;
    if (collectionCategoryFilter !== "ALL" && batch.category !== collectionCategoryFilter) return false;
    return true;
  }), [baseScopedBatches, collectionCategoryFilter, collectionMonthFilter, collectionSourceFilter, hasOpenedCollectionProjectBatch, isCollectionMemberView, selectedProjectBatchId]);
  const visibleCollectionBatches = useMemo(() => [...scopedBatches].sort((left, right) => {
    if (collectionSortMode === "remaining") return (right.target - getCollectionBatchCollected(right)) - (left.target - getCollectionBatchCollected(left));
    if (collectionSortMode === "progress") return getCollectionBatchCollected(right) - getCollectionBatchCollected(left);
    if (collectionSortMode === "source") return `${left.sourceId}-${left.category}-${left.id}`.localeCompare(`${right.sourceId}-${right.category}-${right.id}`);
    return left.id.localeCompare(right.id);
  }), [collectionSortMode, scopedBatches]);
  const managerVisibleChildBatches = useMemo(() => {
    const focused = managerFocusedProjectBatchId ? visibleCollectionBatches.filter((batch) => (batch.projectBatchId || batch.id) === managerFocusedProjectBatchId) : visibleCollectionBatches;
    return focused;
  }, [managerFocusedProjectBatchId, visibleCollectionBatches]);
  const managerChildGroups = useMemo(() => {
    const map = new Map<string, { key: string; label: string; batches: CollectionBatch[]; target: number; collected: number }>();
    managerVisibleChildBatches.forEach((batch) => {
      const key = managerChildGroupMode === "source" ? batch.sourceId : managerChildGroupMode === "category" ? batch.category : batch.projectBatchId || batch.id;
      const label = managerChildGroupMode === "source" ? batch.sourceId : managerChildGroupMode === "category" ? batch.category : batch.projectBatchCode || batch.projectBatchId || batch.id;
      const current = map.get(key) ?? { key, label, batches: [], target: 0, collected: 0 };
      current.batches.push(batch);
      current.target += batch.target;
      current.collected += getCollectionBatchCollected(batch);
      map.set(key, current);
    });
    return Array.from(map.values()).sort((left, right) => left.label.localeCompare(right.label));
  }, [managerChildGroupMode, managerVisibleChildBatches]);
  const managerFocusedProjectBatch = projectBatchOptions.find((batch) => batch.id === managerFocusedProjectBatchId) ?? null;
  const collectionBalanceBatches = useMemo(() => scopedBatches.map((batch) => ({ ...batch, collected: getCollectionBatchCollected(batch) })), [scopedBatches]);
  const collectionBalance = useMemo(() => createCollectionBalanceSummary(collectionBalanceBatches, activeSources, activeCategories), [activeSources, activeCategories, collectionBalanceBatches]);

  const selectedBatch = scopedBatches.find((batch) => batch.id === selectedBatchId) ?? scopedBatches[0] ?? activeBatches[0] ?? fallbackBatches[0];
  const hasScopedBatch = scopedBatches.length > 0;
  const selectedBatchSent = isCollectionBatchSent(selectedBatch.status);
  const selectedBatchViewingSaved = isCollectionMemberView && startedBatchId === selectedBatch.id && selectedBatchSent;
  const selectedBatchStarted = !isCollectionMemberView || (startedBatchId === selectedBatch.id && !selectedBatchSent);
  const selectedBatchCanBrowse = selectedBatchStarted || selectedBatchViewingSaved;
  const batchSource = allSources.find((source) => source.id === selectedBatch.sourceId);
  const selectedBatchGuideBlocked = batchSource?.isActive === false || batchSource?.isGuideAligned === false;
  const batchCategory = activeCategories.find((category) => category.code === selectedBatch.category);
  const batchDraftSource = activeSources.find((source) => source.id === batchDraft.sourceId);
  const batchDraftCategory = activeCategories.find((category) => category.code === batchDraft.category);
  const batchDraftPreview = formatCollectionBatchPreview(batchDraft.sourceId, batchDraft.month, batchDraft.category);
  const selectedDraftAssignee = activeCollectorOptions.find((member) => member.code === batchDraft.assignee);
  const selectedBatchIsSuggested = selectedBatch.status === "SUGGESTED";
  const normalizedUrl = normalizeArticleUrl(manualFields.articleUrl || submittedUrl || articleUrl);
  const detectedSource = activeSources.find((source) => normalizedUrl.toLowerCase().includes(source.domain.toLowerCase()));
  const sourceId = manualFields.sourceId || detectedSource?.id || selectedBatch.sourceId;
  const nextSequence = batchSequences[selectedBatch.id] ?? selectedBatch.nextSequence;
  const selectedBatchStart = selectedBatch.rangeStart ?? 1;
  const selectedBatchCollected = Math.min(selectedBatch.target, getCollectionBatchCollected(selectedBatch));
  const selectedBatchRemaining = Math.max(0, selectedBatch.target - selectedBatchCollected);
  const selectedBatchProgress = selectedBatch.target > 0 ? Math.min(100, Math.round((selectedBatchCollected / selectedBatch.target) * 100)) : 0;
  const selectedBatchHandoffCheck = handoffChecks[selectedBatch.id] ?? null;
  const rawIdPreview = formatCollectionRawId(selectedBatch.sourceId, selectedBatch.month, nextSequence);
  const savedRecordByRawId = useMemo(() => new Map(savedRecords.map((record) => [String(record.raw.raw_id), record])), [savedRecords]);
  const savedRecordBySequence = useMemo(() => {
    const recordsBySequence = new Map<number, SavedCollectionRecord>();
    savedRecords.forEach((record) => {
      const sequence = parseCollectionRawSequence(record.raw.raw_id);
      if (sequence !== null) recordsBySequence.set(sequence, record);
    });
    return recordsBySequence;
  }, [savedRecords]);
  const handoffIssuesByRawId = useMemo(() => {
    const issueMap = new Map<string, CollectionHandoffIssue[]>();
    (selectedBatchHandoffCheck?.issues ?? []).forEach((issue) => {
      if (!issue.rawId) return;
      issueMap.set(issue.rawId, [...(issueMap.get(issue.rawId) ?? []), issue]);
    });
    return issueMap;
  }, [selectedBatchHandoffCheck]);
  const collectionRawSlots = useMemo(() => Array.from({ length: Math.max(0, selectedBatch.target) }, (_, index) => {
    const sequence = selectedBatchStart + index;
    const record = savedRecordBySequence.get(sequence) ?? null;
    const rawId = record?.raw.raw_id ?? formatCollectionRawId(selectedBatch.sourceId, selectedBatch.month, sequence);
    const issues = handoffIssuesByRawId.get(rawId) ?? [];
    const blocking = issues.some((issue) => issue.severity === "BLOCKER");
    return { sequence, rawId, record, issues, status: record ? blocking ? "ERROR" : selectedBatchHandoffCheck ? "PASS" : "SAVED" : "EMPTY" };
  }), [handoffIssuesByRawId, savedRecordBySequence, selectedBatch.month, selectedBatch.sourceId, selectedBatch.target, selectedBatchStart, selectedBatchHandoffCheck]);
  const firstEmptyCollectionSlot = collectionRawSlots.find((slot) => !slot.record);
  const activeCollectionSlot = activeCollectionSlotSequence ? collectionRawSlots.find((slot) => slot.sequence === activeCollectionSlotSequence) ?? null : null;
  const nextEmptyCollectionSlot = collectionRawSlots.find((slot) => !slot.record && slot.sequence > (activeCollectionSlotSequence ?? 0)) ?? firstEmptyCollectionSlot;
  const imageExtension = normalizeImageExtension(manualFields.imageExtension || imageMeta?.extension || "jpg");
  const imageFileName = rawIdPreview + "." + imageExtension;
  const htmlFileName = rawIdPreview + ".html.gz";
  const localImagePath = "02_Raw_Data/" + selectedBatch.sourceId + "/" + selectedBatch.month + "/images/" + imageFileName;
  const requestId = "REQ_" + rawIdPreview;
  const rows = buildCollectionRows({ manualFields, rawIdPreview, imageFileName, htmlFileName, localImagePath, requestId, selectedBatch, detectedSource, normalizedUrl, sources: activeSources });
  const validationErrors = getCollectionValidationErrorsV2({ normalizedUrl, detectedSourceId: detectedSource?.id, selectedBatchSourceId: selectedBatch.sourceId, rows, savedSamples, categories: activeCategories });
  const extractionGroups = groupExtractionFields(extractNotice?.filledFields ?? []);

  useEffect(() => {
    if (!isExtracting) {
      setExtractElapsedSeconds(0);
      return;
    }
    setExtractElapsedSeconds(0);
    const timer = window.setInterval(() => setExtractElapsedSeconds((seconds) => seconds + 1), 1000);
    return () => window.clearInterval(timer);
  }, [isExtracting]);

  useEffect(() => {
    try {
      const cached = window.localStorage.getItem("viclickstance_collection_saved_samples");
      const cachedSequences = window.localStorage.getItem("viclickstance_collection_batch_sequences");
      const cachedDraft = window.localStorage.getItem(COLLECTION_DRAFT_KEY);
      if (cached) setSavedSamples(JSON.parse(cached));
      if (cachedSequences) setBatchSequences({ ...fallbackBatchSequences, ...JSON.parse(cachedSequences) });
      if (cachedDraft) setDraftMessage("Có bản nháp đang lưu tạm, có thể khôi phục khi cần.");
    } catch {
      setSavedSamples([]);
      setBatchSequences(fallbackBatchSequences);
    }
  }, [fallbackBatchSequences]);

  useEffect(() => {
    if (!accessToken) {
      setConfigMessage("Đang dùng cấu hình dự phòng. Đăng nhập để tải cấu hình Supabase.");
      return;
    }

    let isMounted = true;
    async function loadCollectionConfig() {
      setIsConfigLoading(true);
      let lastMessage = "Không tải được cấu hình thu thập.";
      for (let attempt = 0; attempt < 3 && isMounted; attempt += 1) {
        try {
          const response = await fetch("/api/collection/config", { headers: { Authorization: `Bearer ${accessToken}` }, cache: "no-store" });
          const payload = await response.json().catch(() => ({}));
          if (!response.ok || !payload?.success) {
            lastMessage = payload?.message || `Không tải được cấu hình thu thập (HTTP ${response.status}).`;
            if (response.status >= 500 || response.status === 429) throw new Error(lastMessage);
            throw new Error(lastMessage);
          }
          const nextConfig: CollectionConfig = {
            sources: Array.isArray(payload.sources) ? payload.sources : [],
            categories: Array.isArray(payload.categories) ? payload.categories : [],
            activeCollectors: Array.isArray(payload.activeCollectors) ? payload.activeCollectors : [],
            batches: Array.isArray(payload.batches) ? payload.batches : []
          };
          if (!isMounted) return;
          setCollectionConfig(nextConfig);
          setBatchSequences((current) => mergeCollectionSequenceMap(current, nextConfig.batches));
          setBatchDraft((current) => current.assignee ? current : { ...current, assignee: nextConfig.activeCollectors[0]?.code ?? "" });
          setConfigMessage(`Supabase: ${nextConfig.sources.length} nguồn, ${nextConfig.categories.length} category, ${nextConfig.activeCollectors.length} collector đang bật, ${nextConfig.batches.length} batch.`);
          setIsConfigLoading(false);
          return;
        } catch (error) {
          lastMessage = error instanceof Error ? error.message : lastMessage;
          if (attempt < 2) await new Promise((resolve) => window.setTimeout(resolve, 350 * (attempt + 1)));
        }
      }
      if (isMounted) {
        setConfigMessage(`${lastMessage} Bạn có thể thử tải lại sau ít giây.`);
        setIsConfigLoading(false);
      }
    }

    loadCollectionConfig();
    return () => {
      isMounted = false;
    };
  }, [accessToken, collectionRefreshToken]);


  useEffect(() => {
    if (!accessToken || !selectedBatchCanBrowse || isCollectionManagerView || !["collect", "saved", "status"].includes(collectionView)) return;
    void loadSavedCollectionRecords(selectedBatch.id);
  }, [accessToken, collectionView, collectionRefreshToken, isCollectionManagerView, selectedBatch.id, selectedBatchCanBrowse]);

  useEffect(() => {
    if (!scopedBatches.some((batch) => batch.id === selectedBatchId)) {
      const nextBatch = scopedBatches[0] ?? activeBatches[0] ?? fallbackBatches[0];
      const nextSource = activeSources.find((source) => source.id === nextBatch.sourceId);
      setSelectedBatchId(nextBatch.id);
      setManualFields((current) => ({
        ...current,
        projectCategory: current.projectCategory || nextBatch.category,
        crawlBatchId: current.crawlBatchId || nextBatch.id,
        collectorId: current.collectorId || nextBatch.assignee,
        sourceId: current.sourceId || nextSource?.id || nextBatch.sourceId,
        sourceName: current.sourceName || nextSource?.name || "",
        sourceDomain: current.sourceDomain || nextSource?.domain || ""
      }));
    }
    setBatchSequences((current) => mergeCollectionSequenceMap(current, activeBatches));
  }, [activeBatches, activeSources, fallbackBatches, scopedBatches, selectedBatchId]);

  useEffect(() => {
    if (isCollectionManagerView || !selectedBatchCanBrowse) {
      if (collectionView !== "info") setCollectionView("info");
      return;
    }
    if (selectedBatchViewingSaved && collectionView !== "info" && collectionView !== "saved") setCollectionView("saved");
  }, [collectionView, isCollectionManagerView, selectedBatchCanBrowse, selectedBatchViewingSaved]);

  const updateManualField = (field: keyof CollectionManualFields, value: string) => {
    setManualFields((current) => ({ ...current, [field]: value }));
    setAutoFilledFields((current) => current.filter((item) => item !== field));
    setSaveMessage("");
  };

  const handleBatchChange = (batchId: string) => {
    const nextBatch = scopedBatches.find((batch) => batch.id === batchId) ?? scopedBatches[0] ?? activeBatches[0] ?? fallbackBatches[0];
    const nextSource = activeSources.find((source) => source.id === nextBatch.sourceId);
    setSelectedBatchId(batchId);
    setBatchDraft({ sourceId: nextBatch.sourceId, month: nextBatch.month, category: nextBatch.category, target: String(nextBatch.target), assignee: nextBatch.assignee });
    setManualFields((current) => ({
      ...current,
      projectCategory: nextBatch.category,
      crawlBatchId: nextBatch.id,
      collectorId: nextBatch.assignee,
      sourceId: nextSource?.id ?? nextBatch.sourceId,
      sourceName: nextSource?.name ?? current.sourceName,
      sourceDomain: nextSource?.domain ?? current.sourceDomain
    }));
    setActiveCollectionSlotSequence(null);
    setSaveMessage("");
  };


  const writeCollectionActiveState = (overrides: Partial<{ selectedBatchId: string; selectedProjectBatchId: string; startedBatchId: string; collectionView: CollectionView }> = {}) => {
    if (!isCollectionMemberView || !hasScopedBatch) return;
    window.localStorage.setItem(collectionActiveStateKey, JSON.stringify({
      selectedBatchId: overrides.selectedBatchId ?? selectedBatchId,
      selectedProjectBatchId: overrides.selectedProjectBatchId ?? selectedProjectBatchId,
      startedBatchId: overrides.startedBatchId ?? startedBatchId,
      collectionView: overrides.collectionView ?? collectionView,
      monthFilter: collectionMonthFilter,
      sourceFilter: collectionSourceFilter,
      categoryFilter: collectionCategoryFilter,
      savedAt: new Date().toISOString()
    }));
  };

  const handleCollectionViewChange = (view: CollectionView, options: { keepActiveSlot?: boolean } = {}) => {
    setCollectionView(view);
    if (view === "collect" && !options.keepActiveSlot) setActiveCollectionSlotSequence(null);
    writeCollectionActiveState({ collectionView: view, selectedProjectBatchId, startedBatchId: startedBatchId || selectedBatchId });
  };


  const handleStartCollectionBatch = (batchId: string) => {
    const nextBatch = baseScopedBatches.find((batch) => batch.id === batchId);
    const nextSource = allSources.find((source) => source.id === nextBatch?.sourceId);
    if (nextSource?.isActive === false) {
      setSaveMessage("Nguồn đang tạm dừng theo quyết định PM. Dữ liệu cũ vẫn được giữ nguyên.");
      return;
    }
    if (nextSource?.isGuideAligned === false) {
      setSaveMessage(`${batchId} đang tạm khóa: Supabase ghi ${nextSource?.name ?? "nguồn không xác định"}, guide yêu cầu ${nextSource?.expectedName ?? nextBatch?.sourceId ?? "nguồn khác"}. Quản lý đang xử lý migration nguồn.`);
      return;
    }
    if (isCollectionBatchSent(nextBatch?.status)) {
      setSaveMessage(`${batchId} đã gửi sang Xử lý, không mở thu thập tiếp.`);
      return;
    }
    const nextProjectBatchId = nextBatch?.projectBatchId || selectedProjectBatchId;
    if (nextProjectBatchId) setSelectedProjectBatchId(nextProjectBatchId);
    setHasOpenedCollectionProjectBatch(true);
    handleBatchChange(batchId);
    setStartedBatchId(batchId);
    setCollectionView("info");
    writeCollectionActiveState({ selectedProjectBatchId: nextProjectBatchId, selectedBatchId: batchId, startedBatchId: batchId, collectionView: "info" });
    setSaveMessage("Đã mở batch để thu thập. Các giá trị batch đã được cố định theo phân công.");
  };

  const handleViewSentCollectionBatch = (batchId: string) => {
    const nextBatch = baseScopedBatches.find((batch) => batch.id === batchId);
    const nextProjectBatchId = nextBatch?.projectBatchId || selectedProjectBatchId;
    if (nextProjectBatchId) setSelectedProjectBatchId(nextProjectBatchId);
    setHasOpenedCollectionProjectBatch(true);
    handleBatchChange(batchId);
    setStartedBatchId(batchId);
    setCollectionView("saved");
    writeCollectionActiveState({ selectedProjectBatchId: nextProjectBatchId, selectedBatchId: batchId, startedBatchId: batchId, collectionView: "saved" });
    setSaveMessage(`${batchId} đã gửi sang Xử lý. Đang mở Raw đã lưu để xem lại.`);
  };

  const handleSelectProjectBatch = (projectBatchId: string) => {
    const firstChildBatch = baseScopedBatches.find((batch) => (batch.projectBatchId || batch.id) === projectBatchId);
    setSelectedProjectBatchId(projectBatchId);
    setHasOpenedCollectionProjectBatch(true);
    setStartedBatchId("");
    setCollectionView("info");
    if (firstChildBatch) handleBatchChange(firstChildBatch.id);
    writeCollectionActiveState({ selectedProjectBatchId: projectBatchId, selectedBatchId: firstChildBatch?.id ?? "", startedBatchId: "", collectionView: "info" });
  };

  const handleBackToProjectBatches = () => {
    if (startedBatchId) {
      setStartedBatchId("");
      setCollectionView("info");
      writeCollectionActiveState({ selectedProjectBatchId, selectedBatchId, startedBatchId: "", collectionView: "info" });
      return;
    }
    setSelectedProjectBatchId("");
    setHasOpenedCollectionProjectBatch(false);
    setStartedBatchId("");
    setCollectionView("info");
    writeCollectionActiveState({ selectedProjectBatchId: "", selectedBatchId: "", startedBatchId: "", collectionView: "info" });
  };


  useEffect(() => {
    if (!isCollectionMemberView || !hasScopedBatch || restoredCollectionStateKey === collectionActiveStateKey) return;
    try {
      const cached = window.localStorage.getItem(collectionActiveStateKey);
      if (cached) {
        const state = JSON.parse(cached) as { selectedBatchId?: string; selectedProjectBatchId?: string; startedBatchId?: string; collectionView?: unknown; monthFilter?: string; sourceFilter?: string; categoryFilter?: string };
        if (state.monthFilter) setCollectionMonthFilter(state.monthFilter);
        if (state.sourceFilter) setCollectionSourceFilter(state.sourceFilter);
        if (state.categoryFilter) setCollectionCategoryFilter(state.categoryFilter);
      }
      setSelectedProjectBatchId("");
      setHasOpenedCollectionProjectBatch(false);
      setStartedBatchId("");
      setCollectionView("info");
    } catch {
      window.localStorage.removeItem(collectionActiveStateKey);
    } finally {
      setRestoredCollectionStateKey(collectionActiveStateKey);
    }
  }, [collectionActiveStateKey, hasScopedBatch, isCollectionMemberView, restoredCollectionStateKey]);

  useEffect(() => {
    if (!isCollectionMemberView || !hasScopedBatch || restoredCollectionStateKey !== collectionActiveStateKey) return;
    window.localStorage.setItem(collectionActiveStateKey, JSON.stringify({
      selectedBatchId,
      selectedProjectBatchId,
      startedBatchId,
      collectionView,
      monthFilter: collectionMonthFilter,
      sourceFilter: collectionSourceFilter,
      categoryFilter: collectionCategoryFilter,
      savedAt: new Date().toISOString()
    }));
  }, [collectionActiveStateKey, collectionCategoryFilter, collectionMonthFilter, collectionSourceFilter, collectionView, hasScopedBatch, isCollectionMemberView, restoredCollectionStateKey, selectedBatchId, selectedProjectBatchId, startedBatchId]);

  useEffect(() => {
    if (!isCollectionMemberView) return;
    const resetCollectionEntry = () => {
      window.localStorage.removeItem(collectionActiveStateKey);
      setSelectedProjectBatchId("");
      setHasOpenedCollectionProjectBatch(false);
      setStartedBatchId("");
      setCollectionView("info");
      setSelectedSavedRecord(null);
      setSaveMessage("");
      setRestoredCollectionStateKey(collectionActiveStateKey);
    };
    window.addEventListener("viclickstance:collection-section-open", resetCollectionEntry);
    return () => window.removeEventListener("viclickstance:collection-section-open", resetCollectionEntry);
  }, [collectionActiveStateKey, isCollectionMemberView]);

  useEffect(() => {
    if (!isCollectionMemberView || !hasScopedBatch || restoredCollectionStateKey !== collectionActiveStateKey) return;
    const persistBeforeLeaving = () => writeCollectionActiveState();
    const persistWhenHidden = () => {
      if (document.visibilityState === "hidden") persistBeforeLeaving();
    };
    window.addEventListener("pagehide", persistBeforeLeaving);
    window.addEventListener("blur", persistBeforeLeaving);
    document.addEventListener("visibilitychange", persistWhenHidden);
    return () => {
      persistBeforeLeaving();
      window.removeEventListener("pagehide", persistBeforeLeaving);
      window.removeEventListener("blur", persistBeforeLeaving);
      document.removeEventListener("visibilitychange", persistWhenHidden);
    };
  }, [collectionActiveStateKey, collectionCategoryFilter, collectionMonthFilter, collectionSourceFilter, collectionView, hasScopedBatch, isCollectionMemberView, restoredCollectionStateKey, selectedBatchId, startedBatchId]);

  useEffect(() => {
    if (!isCollectionMemberView || !selectedBatchStarted || restoredCollectionStateKey !== collectionActiveStateKey) return;
    const draftIdentity = collectionActiveStateKey + ":" + selectedBatch.id;
    if (restoredDraftIdentity === draftIdentity) return;
    try {
      const cachedDraft = window.localStorage.getItem(COLLECTION_DRAFT_KEY);
      if (cachedDraft) {
        const draft = JSON.parse(cachedDraft);
        if (!draft.selectedBatchId || draft.selectedBatchId === selectedBatch.id) {
          if (typeof draft.articleUrl === "string") setArticleUrl(draft.articleUrl);
          if (typeof draft.submittedUrl === "string") setSubmittedUrl(draft.submittedUrl);
          if (draft.manualFields) setManualFields({ ...createInitialCollectionFields(selectedBatch.category, selectedBatch.assignee, selectedBatch.id), ...draft.manualFields });
          if (draft.imageMeta) setImageMeta(draft.imageMeta);
          if (isCollectionView(draft.collectionView)) setCollectionView(draft.collectionView);
          if (isCollectionWizardStep(draft.collectionWizardStep)) setCollectionWizardStep(draft.collectionWizardStep);
          setDraftMessage("Đã tự khôi phục bản nháp đang làm trên trình duyệt.");
        }
      }
    } catch {
      window.localStorage.removeItem(COLLECTION_DRAFT_KEY);
    } finally {
      setRestoredDraftIdentity(draftIdentity);
    }
  }, [collectionActiveStateKey, restoredCollectionStateKey, restoredDraftIdentity, selectedBatch.id, selectedBatch.assignee, selectedBatch.category, selectedBatchStarted, isCollectionMemberView]);

  useEffect(() => {
    if (!isCollectionMemberView || !selectedBatchStarted || restoredCollectionStateKey !== collectionActiveStateKey || !restoredDraftIdentity) return;
    window.localStorage.setItem(COLLECTION_DRAFT_KEY, JSON.stringify({ selectedBatchId, articleUrl, submittedUrl, manualFields, imageMeta, collectionView, collectionWizardStep, autoFilledFields, savedAt: new Date().toISOString(), autosaved: true }));
  }, [articleUrl, autoFilledFields, collectionActiveStateKey, collectionView, collectionWizardStep, imageMeta, isCollectionMemberView, manualFields, restoredCollectionStateKey, restoredDraftIdentity, selectedBatchId, selectedBatchStarted, submittedUrl]);

  const updateBatchDraft = (field: keyof typeof batchDraft, value: string) => {
    setBatchDraft((current) => ({ ...current, [field]: value }));
    setBatchMessage("");
  };

  const handleCreateBatch = async () => {
    setBatchMessage("");
    if (!accessToken) {
      setBatchMessage("Bạn cần đăng nhập trước khi tạo lô thu thập.");
      return;
    }
    const target = Number(batchDraft.target);
    if (!batchDraft.sourceId || !batchDraft.month || !batchDraft.category || !selectedDraftAssignee || !Number.isInteger(target) || target <= 0) {
      setBatchMessage("Điền đủ nguồn, tháng, danh mục, chỉ tiêu và người phụ trách.");
      return;
    }

    setIsCreatingBatch(true);
    try {
      const response = await fetch("/api/collection/batch-create", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
        body: JSON.stringify({ sourceId: batchDraft.sourceId, month: batchDraft.month, category: batchDraft.category, target, assignee: selectedDraftAssignee.code })
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok || !payload?.success || !payload?.batch) throw new Error(payload?.message || "Không tạo được lô thu thập.");

      const createdBatch = payload.batch as CollectionBatch;
      const createdSource = activeSources.find((source) => source.id === createdBatch.sourceId);
      setCollectionConfig((current) => ({
        sources: current?.sources?.length ? current.sources : activeSources,
        categories: current?.categories?.length ? current.categories : activeCategories,
        activeCollectors: current?.activeCollectors ?? activeCollectorOptions,
        batches: [createdBatch, ...(current?.batches ?? []).filter((batch) => batch.id !== createdBatch.id)]
      }));
      setSelectedBatchId(createdBatch.id);
      setBatchSequences((current) => ({ ...current, [createdBatch.id]: createdBatch.nextSequence }));
      setManualFields((current) => ({
        ...current,
        projectCategory: createdBatch.category,
        crawlBatchId: createdBatch.id,
        collectorId: createdBatch.assignee,
        sourceId: createdSource?.id ?? createdBatch.sourceId,
        sourceName: createdSource?.name ?? current.sourceName,
        sourceDomain: createdSource?.domain ?? current.sourceDomain
      }));
      setBatchMessage(payload.message || `Đã tạo lô ${createdBatch.id}.`);
      setConfigMessage("Đã cập nhật lô thu thập từ Supabase.");
    } catch (error) {
      setBatchMessage(error instanceof Error ? error.message : "Không tạo được lô thu thập.");
    } finally {
      setIsCreatingBatch(false);
    }
  };

  const handleHandoffBatch = async (batchId: string) => {
    if (!accessToken) {
      setBatchMessage("Cần đăng nhập trước khi chuyển batch sang xử lý.");
      return;
    }
    setBatchMessage("Đang chuyển batch sang Xử lý...");
    try {
      const response = await fetch("/api/collection/batch-handoff", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
        body: JSON.stringify({ batchId })
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok || !payload?.success) throw new Error(payload?.message || "Không chuyển được batch sang xử lý.");
      setCollectionConfig((current) => current ? { ...current, batches: current.batches.map((batch) => batch.id === batchId ? { ...batch, status: "READY_FOR_PROCESSING" } : batch) } : current);
      setBatchMessage(payload.message || `Đã chuyển ${batchId} sang Xử lý.`);
    } catch (error) {
      setBatchMessage(error instanceof Error ? error.message : "Không chuyển được batch sang xử lý.");
    }
  };

  const getFilledManualFieldKeys = (values: Partial<CollectionManualFields>, filledFields: unknown) => {
    const explicitFields = Array.isArray(filledFields) ? filledFields : Object.keys(values);
    return explicitFields.filter((field): field is keyof CollectionManualFields => collectionFieldKeys.includes(field as keyof CollectionManualFields) && Boolean(values[field as keyof CollectionManualFields]));
  };

  useEffect(() => {
    if (!selectedSavedSample?.rawId || !accessToken) return;
    const rawId = selectedSavedSample.rawId;
    let isMounted = true;
    async function loadSavedSampleDetail() {
      setSelectedSavedSampleDetailMessage("Đang tải chi tiết từ Supabase...");
      try {
        const response = await fetch(`/api/collection/raw-detail?rawId=${encodeURIComponent(rawId)}`, { headers: { Authorization: `Bearer ${accessToken}` }, cache: "no-store" });
        const payload = await response.json().catch(() => ({}));
        if (!isMounted) return;
        if (!response.ok || !payload?.success) {
          setSelectedSavedSampleDetailMessage(payload?.message || "Chưa tìm thấy bài này trong Supabase.");
          return;
        }
        setSelectedSavedSample((current) => current?.rawId === rawId ? {
          ...current,
          source: payload.raw?.source_name || current.source,
          canonicalUrl: payload.raw?.canonical_url || payload.raw?.article_url || current.canonicalUrl,
          batchId: payload.raw?.crawl_batch_id || current.batchId,
          category: payload.raw?.project_category || current.category,
          imageFileName: payload.raw?.image_file_name || current.imageFileName,
          htmlFileName: payload.raw?.html_file_name || current.htmlFileName,
          files: payload.image ? "Supabase: raw_articles, image_manifest, crawl_logs" : current.files
        } : current);
        setSelectedSavedSampleDetailMessage("Đã tải chi tiết từ Supabase.");
      } catch {
        if (isMounted) setSelectedSavedSampleDetailMessage("Không tải được chi tiết từ Supabase.");
      }
    }
    void loadSavedSampleDetail();
    return () => { isMounted = false; };
  }, [accessToken, selectedSavedSample?.rawId]);

  const handleExtract = async () => {
    const nextUrl = normalizeArticleUrl(articleUrl);
    setSubmittedUrl(articleUrl.trim());
    setHasChecked(true);
    setSaveMessage("");
    setDraftMessage("");
    if (!nextUrl) {
      setExtractNotice({ mode: "validation", aiSuccess: false, filledFields: [], technicalFilledFields: [], warnings: ["URL bài viết chưa hợp lệ nên chưa thể trích xuất."], elapsedMs: 0 });
      setCollectionWizardStep("article");
        handleCollectionViewChange("collect", { keepActiveSlot: true });
      setExtractDialogOpen(true);
      return;
    }

    setIsExtracting(true);
    const extractController = new AbortController();
    const extractTimeout = window.setTimeout(() => extractController.abort(), 80000);
    try {
      const response = await fetch("/api/collection/extract", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
        signal: extractController.signal,
        body: JSON.stringify({ url: nextUrl, batchSourceId: selectedBatch.sourceId, projectCategory: manualFields.projectCategory || selectedBatch.category, collectorId: manualFields.collectorId || selectedBatch.assignee, crawlerVersion: manualFields.crawlerVersion })
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok || payload?.success === false) throw new Error(payload?.warnings?.[0] || "Không đọc được phản hồi trích xuất.");
      const mappedValues = omitCollectionFixedValues(toCollectionManualValues(payload?.values ?? {}));
      const selectedBatchSource = activeSources.find((source) => source.id === selectedBatch.sourceId);
      const nowIso = new Date().toISOString();
      const contentFilledFields = Array.isArray(payload?.contentFilledFields) ? payload.contentFilledFields : [];
      const nextAutoFilledFields = getFilledManualFieldKeys(mappedValues, contentFilledFields);
      setManualFields((current) => ({
        ...current,
        ...mappedValues,
        articleUrl: mappedValues.articleUrl || nextUrl,
        requestedUrl: mappedValues.requestedUrl || nextUrl,
        canonicalUrl: mappedValues.canonicalUrl || current.canonicalUrl || nextUrl,
        finalUrl: mappedValues.finalUrl || current.finalUrl || nextUrl,
        sourceId: selectedBatchSource?.id || selectedBatch.sourceId,
        sourceName: selectedBatchSource?.name || current.sourceName,
        sourceDomain: selectedBatchSource?.domain || current.sourceDomain,
        projectCategory: current.projectCategory || selectedBatch.category,
        collectorId: current.collectorId || selectedBatch.assignee,
        crawlBatchId: selectedBatch.id,
        crawlDatetimeIso: mappedValues.crawlDatetimeIso || current.crawlDatetimeIso || nowIso,
        requestDatetime: mappedValues.requestDatetime || current.requestDatetime || nowIso,
        imageUrl: mappedValues.imageUrl || current.imageUrl || mappedValues.thumbnailUrl || "",
        thumbnailUrl: mappedValues.thumbnailUrl || current.thumbnailUrl || mappedValues.imageUrl || ""
      }));
      setAutoFilledFields(nextAutoFilledFields);
      setExtractNotice({
        mode: payload?.mode ?? (response.ok ? "safe-url-metadata" : "validation"),
        provider: typeof payload?.provider === "string" ? payload.provider : "",
        model: typeof payload?.model === "string" ? payload.model : "",
        cacheHit: Boolean(payload?.cacheHit),
        aiSuccess: Boolean(payload?.aiSuccess),
        filledFields: nextAutoFilledFields,
        technicalFilledFields: Array.isArray(payload?.technicalFilledFields) ? payload.technicalFilledFields : [],
        warnings: Array.isArray(payload?.warnings) ? payload.warnings : response.ok ? [] : ["Không đọc được phản hồi trích xuất."],
        elapsedMs: Number(payload?.elapsedMs ?? 0)
      });
      setCollectionWizardStep("article");
      handleCollectionViewChange("collect", { keepActiveSlot: true });
      setExtractDialogOpen(true);
    } catch (error) {
      const message = error instanceof DOMException && error.name === "AbortError" ? "Trích xuất AI quá lâu nên hệ thống đã tự dừng. Có thể nhập tay hoặc thử lại sau." : error instanceof Error ? error.message : "Không gọi được bộ trích xuất AI.";
      setExtractNotice({ mode: "network-error", aiSuccess: false, filledFields: [], technicalFilledFields: [], warnings: [message], elapsedMs: 0 });
      setExtractDialogOpen(true);
    } finally {
      window.clearTimeout(extractTimeout);
      setIsExtracting(false);
    }
  };


  const loadSavedCollectionRecords = async (batchId = selectedBatch.id) => {
    if (!accessToken || !batchId) return;
    setIsSavedRecordsLoading(true);
    setSavedRecordsMessage("Đang tải bài đã lưu từ Supabase...");
    try {
      const params = new URLSearchParams({ batchId, limit: "200" });
      const response = await fetch(`/api/collection/saved?${params.toString()}`, { headers: { Authorization: `Bearer ${accessToken}` }, cache: "no-store" });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok || !payload?.success) throw new Error(payload?.message || "Không tải được danh sách raw đã lưu.");
      const items = Array.isArray(payload.items) ? payload.items as SavedCollectionRecord[] : [];
      setSavedRecords(items);
      setSavedRecordsMessage(items.length ? `Đã tải ${items.length} bài trong batch này.` : "Batch này chưa có bài đã lưu.");
    } catch (error) {
      setSavedRecords([]);
      setSavedRecordsMessage(error instanceof Error ? error.message : "Không tải được danh sách raw đã lưu.");
    } finally {
      setIsSavedRecordsLoading(false);
    }
  };

  const handleImageChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const selectedFile = event.target.files?.[0];
    if (!selectedFile) {
      setImageMeta(null);
      setImageFile(null);
      return;
    }
    setImageFile(selectedFile);
    const originalExtension = selectedFile.name.split(".").pop()?.toLowerCase() ?? "";
    const isAvif = originalExtension === "avif" || selectedFile.type.toLowerCase() === "image/avif";
    const extension = isAvif ? "avif" : normalizeImageExtension(originalExtension);
    let width = 0;
    let height = 0;
    let sha256 = "";
    let note = "Đã đọc metadata ảnh.";
    try {
      const bitmap = await createImageBitmap(selectedFile);
      width = bitmap.width;
      height = bitmap.height;
      bitmap.close();
    } catch {
      note = "Không mở được ảnh; cần tải lại hoặc đánh dấu failed.";
    }
    try {
      sha256 = await sha256File(selectedFile);
    } catch {
      note = note + " Chưa tính được sha256.";
    }
    const hasValidType = ["jpg", "jpeg", "png", "webp", "avif"].includes(extension) && (!selectedFile.type || selectedFile.type.startsWith("image/"));
    const hasValidSize = selectedFile.size >= 10 * 1024;
    const hasValidDimensions = width >= 300 && height >= 200 && Math.min(width, height) >= 200;
    const status = !hasValidType ? "failed" : !width || !height ? "review" : hasValidSize && hasValidDimensions ? "success" : "review";
    const statusNote = isAvif
      ? "Ảnh AVIF được chấp nhận; server sẽ chuyển sang JPEG và tính lại kích thước, dung lượng, SHA-256 trước khi lưu."
      : status === "success" ? "Ảnh đạt ngưỡng raw." : status === "review" ? width && height ? "Ảnh nhỏ hơn ngưỡng hoặc dung lượng thấp; cần review." : "Trình duyệt chưa đọc được kích thước ảnh; vẫn giữ file gốc để Role 2 kiểm tra." : note;
    setImageMeta({ name: selectedFile.name, size: selectedFile.size, type: selectedFile.type || "unknown", extension, width, height, status, note: statusNote });
    setManualFields((current) => ({
      ...current,
      imageExtension: isAvif ? "jpg" : extension,
      mimeType: isAvif ? "image/jpeg" : selectedFile.type || current.mimeType,
      imageWidth: width ? String(width) : current.imageWidth,
      imageHeight: height ? String(height) : current.imageHeight,
      fileSizeBytes: isAvif ? "" : String(selectedFile.size),
      sha256: isAvif ? "" : sha256 || current.sha256,
      downloadStatus: status,
      imageNote: statusNote
    }));
    setSaveMessage("");
  };

  const handleSaveDraft = () => {
    window.localStorage.setItem(COLLECTION_DRAFT_KEY, JSON.stringify({ selectedBatchId, activeCollectionSlotSequence, articleUrl, submittedUrl, manualFields, imageMeta, collectionView, collectionWizardStep, autoFilledFields, savedAt: new Date().toISOString() }));
    setDraftMessage("Đã lưu tạm bản nháp trên trình duyệt. Bản nháp vẫn có thể còn lỗi validation.");
  };

  const handleSaveDraftAndLeaveSlot = () => {
    handleSaveDraft();
    setActiveCollectionSlotSequence(null);
  };

  const handleRestoreDraft = () => {
    try {
      const cachedDraft = window.localStorage.getItem(COLLECTION_DRAFT_KEY);
      if (!cachedDraft) {
        setDraftMessage("Chưa có bản nháp để khôi phục.");
        return;
      }
      const draft = JSON.parse(cachedDraft);
      if (draft.selectedBatchId) setSelectedBatchId(draft.selectedBatchId);
      if (typeof draft.activeCollectionSlotSequence === "number") setActiveCollectionSlotSequence(draft.activeCollectionSlotSequence);
      if (draft.articleUrl) setArticleUrl(draft.articleUrl);
      if (draft.submittedUrl) setSubmittedUrl(draft.submittedUrl);
      if (draft.manualFields) setManualFields({ ...createInitialCollectionFields(selectedBatch.category, selectedBatch.assignee, selectedBatch.id), ...draft.manualFields });
      if (draft.imageMeta) setImageMeta(draft.imageMeta);
      if (draft.collectionView && isCollectionView(draft.collectionView)) setCollectionView(draft.collectionView);
      if (isCollectionWizardStep(draft.collectionWizardStep)) setCollectionWizardStep(draft.collectionWizardStep);
      setDraftMessage("Đã khôi phục bản nháp. Bạn có thể sửa/xóa từng field trước khi lưu chính thức.");
    } catch {
      setDraftMessage("Bản nháp bị lỗi định dạng, không khôi phục được.");
    }
  };

  const handleClearDraft = () => {
    window.localStorage.removeItem(COLLECTION_DRAFT_KEY);
    setArticleUrl("");
    setSubmittedUrl("");
    setExtractNotice(null);
    setExtractDialogOpen(false);
    setAutoFilledFields([]);
    setHasChecked(false);
    setSaveMessage("");
    setImageMeta(null);
    setImageFile(null);
    setImageInputKey((current) => current + 1);
    setManualFields({
      ...createInitialCollectionFields(selectedBatch.category, selectedBatch.assignee, selectedBatch.id),
      sourceId: batchSource?.id ?? selectedBatch.sourceId,
      sourceName: batchSource?.name ?? "",
      sourceDomain: batchSource?.domain ?? "",
      projectCategory: selectedBatch.category,
      collectorId: selectedBatch.assignee,
      crawlBatchId: selectedBatch.id
    });
    setDraftMessage("Đã xóa toàn bộ thông tin nhập, giữ lại giá trị mặc định của batch.");
  };

  const handleRequestSave = () => {
    setHasChecked(true);
    if (validationErrors.length) {
      setCollectionWizardStep("review");
      handleCollectionViewChange("collect", { keepActiveSlot: true });
      setSaveMessage("");
      return;
    }
    setConfirmRawOpen(true);
  };

  const handleSave = async () => {
    setConfirmRawOpen(false);
    setIsSaving(true);
    setSaveMessage("Đang ghi vào Supabase...");
    try {
      if (!accessToken) throw new Error("Bạn cần đăng nhập bằng tài khoản có quyền Thu thập để lưu vào Supabase.");
      const imageUpload = imageFile ? {
        base64: await fileToBase64(imageFile),
        mimeType: imageFile.type || rows.imageManifest.mime_type || "application/octet-stream",
        originalName: imageFile.name
      } : null;
      const response = await fetch("/api/collection/save", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
        body: JSON.stringify({ selectedBatch, nextSequence, rows, imageUpload })
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok || !payload?.success) {
        const serverSequence = Number(payload?.nextSequence);
        if (Number.isInteger(serverSequence) && serverSequence > 0) {
          setBatchSequences((current) => ({ ...current, [selectedBatch.id]: serverSequence }));
          setActiveCollectionSlotSequence(null);
        }
        throw new Error(payload?.message || "Không lưu được raw sample.");
      }

      const status = (payload.imageDownloadStatus || rows.imageManifest.download_status) === "review" ? "Cần kiểm ảnh" : "Đã lưu";
      const driveInfo = payload.drive ? { ...payload.drive, driveWarning: payload.driveWarning || undefined } : payload.driveWarning ? { driveWarning: payload.driveWarning } : undefined;
      const nextSaved: SavedCollectionSample[] = [{
        rawId: payload.rawId || rawIdPreview,
        source: rows.articlesRaw.source_name || sourceId,
        files: payload.drive ? `Supabase + Drive (${payload.drive.fileCount ?? 0} file)` : "Supabase",
        status,
        canonicalUrl: rows.articlesRaw.canonical_url,
        batchId: selectedBatch.id,
        category: selectedBatch.category,
        imageFileName: payload.imageFileName || imageFileName,
        htmlFileName,
        savedAt: new Date().toISOString(),
        drive: driveInfo
      }, ...savedSamples].slice(0, 6);
      const nextSequences = { ...batchSequences, [selectedBatch.id]: Number(payload.nextSequence ?? nextSequence + 1) };
      setSavedSamples(nextSaved);
      setBatchSequences(nextSequences);
      window.localStorage.setItem("viclickstance_collection_saved_samples", JSON.stringify(nextSaved));
      window.localStorage.setItem("viclickstance_collection_batch_sequences", JSON.stringify(nextSequences));
      window.localStorage.removeItem(COLLECTION_DRAFT_KEY);
      setDraftMessage("");
      setActiveCollectionSlotSequence(null);
      setSaveMessage(payload.message || `Đã ghi ${rawIdPreview} vào Supabase.`);
      void loadSavedCollectionRecords(selectedBatch.id);
    } catch (error) {
      setSaveMessage(error instanceof Error ? error.message : "Không lưu được raw sample vào Supabase.");
    } finally {
      setIsSaving(false);
    }
  };

  const handleSyncCollection = () => {
    setCollectionRefreshToken((current) => current + 1);
    setSaveMessage("Đang đồng bộ lại batch và thống kê từ Supabase...");
  };

  const runHandoffCheck = async (batchId = selectedBatch.id, driveAudit = true, allowPartial = false) => {
    if (!accessToken) {
      setSaveMessage("Cần đăng nhập để kiểm tra bàn giao.");
      return null;
    }
    setCheckingHandoffBatchId(batchId);
    try {
      const response = await fetch(`/api/collection/handoff-check?batchId=${encodeURIComponent(batchId)}&driveAudit=${driveAudit ? "1" : "0"}&allowPartial=${allowPartial ? "1" : "0"}`, { headers: { Authorization: `Bearer ${accessToken}` }, cache: "no-store" });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok || !payload?.success) throw new Error(payload?.message || "Không kiểm tra được bàn giao batch.");
      const result = payload as CollectionHandoffCheck & { success: true };
      setHandoffErrors((current) => { const next = { ...current }; delete next[batchId]; return next; });
      setHandoffChecks((current) => ({ ...current, [batchId]: result }));
      setSaveMessage(result.canHandoff ? "Batch đã đủ điều kiện bàn giao sang xử lý." : "Batch chưa đủ điều kiện bàn giao. Xem danh sách lỗi bên dưới.");
      return result;
    } catch (error) {
      const message = error instanceof Error ? error.message : "Không kiểm tra được bàn giao batch.";
      setHandoffChecks((current) => { const next = { ...current }; delete next[batchId]; return next; });
      setHandoffErrors((current) => ({ ...current, [batchId]: message }));
      setSaveMessage(message);
      return null;
    } finally {
      setCheckingHandoffBatchId((current) => current === batchId ? "" : current);
    }
  };

  const submitCollectionBatch = async (batchId: string, handoffType: "PARTIAL" | "FINAL", shortfallReason = "") => {
    const check = handoffType === "PARTIAL" ? await runHandoffCheck(batchId, true, true) : handoffChecks[batchId] ?? await runHandoffCheck(batchId);
    if (!check?.canHandoff) return;
    setIsSubmittingBatch(true);
    try {
      if (!accessToken) throw new Error("Cần đăng nhập để nộp batch.");
      const response = await fetch("/api/collection/submit-batch", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
        body: JSON.stringify({ batchId, handoffType, shortfallReason })
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok || !payload?.success) throw new Error(payload?.message || "Không nộp được batch.");
      const nextStatus = payload.collectionBatchStatus || "READY_FOR_PROCESSING";
      setCollectionConfig((current) => current ? { ...current, batches: current.batches.map((batch) => batch.id === batchId ? { ...batch, status: nextStatus } : batch) } : current);
      if (startedBatchId === batchId) {
        setStartedBatchId("");
        setCollectionView("info");
        writeCollectionActiveState({ selectedProjectBatchId, selectedBatchId: batchId, startedBatchId: "", collectionView: "info" });
      }
      setSaveMessage(payload.message || `Đã nộp ${batchId} sang Xử lý.`);
      setCollectionRefreshToken((current) => current + 1);
    } catch (error) {
      setSaveMessage(error instanceof Error ? error.message : "Không nộp được batch.");
    } finally {
      setIsSubmittingBatch(false);
    }
  };

  const handleSubmitBatch = async () => {
    const partial = selectedBatchCollected < selectedBatch.target;
    if (partial && collectionShortfallReason.trim().length < 5) {
      setSaveMessage("Hãy ghi rõ lý do không tìm đủ bài trước khi nộp số hiện có.");
      return;
    }
    setConfirmSubmitBatchOpen(false);
    await submitCollectionBatch(selectedBatch.id, partial ? "PARTIAL" : "FINAL", collectionShortfallReason.trim());
  };

  const handleSubmitCollectionBatch = async (batchId: string) => {
    const batch = visibleCollectionBatches.find((item) => item.id === batchId) ?? scopedBatches.find((item) => item.id === batchId);
    const collected = batch ? getCollectionBatchCollected(batch) : 0;
    const target = batch?.target ?? 0;
    if (!batch || collected <= 0) {
      setSaveMessage("Batch con chưa có raw hợp lệ để gửi sang Xử lý.");
      return;
    }
    const partial = collected < target;
    const shortfallReason = partial ? window.prompt(`Batch mới có ${collected}/${target} raw. Ghi lý do không tìm đủ bài để nộp số hiện có:`, "Không tìm đủ bài hợp lệ theo đúng nguồn, tháng và category.")?.trim() ?? "" : "";
    if (partial && shortfallReason.length < 5) {
      setSaveMessage("Đã hủy nộp vì chưa có lý do thiếu số lượng.");
      return;
    }
    const confirmed = window.confirm(`Gửi ${batchId} sang nhóm Xử lý? Batch này có ${collected}/${target} raw${partial ? " và sẽ được ghi nhận là nộp thiếu" : ""}.`);
    if (!confirmed) return;
    await submitCollectionBatch(batchId, partial ? "PARTIAL" : "FINAL", shortfallReason);
  };


  const handleBulkHandoffCheck = async (batches: CollectionBatch[]) => {
    const readyBatches = batches.filter((batch) => batch.target > 0 && getCollectionBatchCollected(batch) >= batch.target);
    if (!readyBatches.length) {
      setSaveMessage("Chưa có batch đủ raw để kiểm tra hàng loạt.");
      return;
    }
    setIsBulkHandoffChecking(true);
    let passed = 0;
    let failed = 0;
    try {
      for (const batch of readyBatches) {
        const result = await runHandoffCheck(batch.id, true);
        if (result?.canHandoff) passed += 1;
        else failed += 1;
      }
      setSaveMessage(`Đã kiểm tra ${readyBatches.length} batch: ${passed} đạt, ${failed} cần xem lại.`);
    } finally {
      setIsBulkHandoffChecking(false);
    }
  };
  const wizardSteps = [
    { id: "article", label: "Bài báo", note: "URL, tiêu đề, lead, category gốc" },
    { id: "image", label: "Ảnh", note: "Ảnh chính, caption, file name" },
    { id: "log", label: "Crawler log", note: "request, status, final URL" },
    { id: "review", label: "Kiểm tra & lưu", note: "checklist, preview CSV, lưu Raw" }
  ] as const satisfies ReadonlyArray<{ id: CollectionWizardStep; label: string; note: string }>;
  const currentWizardIndex = wizardSteps.findIndex((step) => step.id === collectionWizardStep);
  const isBatchReadyToSubmit = selectedBatchCollected > 0;
  const handleWizardStepChange = (step: CollectionWizardStep) => {
    setCollectionWizardStep(step);
    handleSaveDraft();
  };
  const handleWizardNext = () => {
    const nextStep = wizardSteps[Math.min(wizardSteps.length - 1, Math.max(0, currentWizardIndex) + 1)]?.id ?? "review";
    handleWizardStepChange(nextStep);
  };
  const handleWizardBack = () => {
    const previousStep = wizardSteps[Math.max(0, Math.max(0, currentWizardIndex) - 1)]?.id ?? "article";
    handleWizardStepChange(previousStep);
  };
  const handlePrepareNextRaw = () => {
    window.localStorage.removeItem(COLLECTION_DRAFT_KEY);
    setArticleUrl("");
    setSubmittedUrl("");
    setExtractNotice(null);
    setExtractDialogOpen(false);
    setAutoFilledFields([]);
    setHasChecked(false);
    setImageMeta(null);
    setImageFile(null);
    setImageInputKey((current) => current + 1);
    setCollectionWizardStep("article");
    setCollectionView("collect");
    setActiveCollectionSlotSequence(nextSequence);
    setManualFields({
      ...createInitialCollectionFields(selectedBatch.category, selectedBatch.assignee, selectedBatch.id),
      sourceId: batchSource?.id ?? selectedBatch.sourceId,
      sourceName: batchSource?.name ?? "",
      sourceDomain: batchSource?.domain ?? "",
      projectCategory: selectedBatch.category,
      collectorId: selectedBatch.assignee,
      crawlBatchId: selectedBatch.id
    });
  };

  const handleOpenCollectionRawSlot = (sequence: number) => {
    const existingRecord = savedRecordBySequence.get(sequence);
    if (existingRecord) {
      setSelectedSavedRecord(existingRecord);
      return;
    }
    const rawId = formatCollectionRawId(selectedBatch.sourceId, selectedBatch.month, sequence);
    const nextSequences = { ...batchSequences, [selectedBatch.id]: sequence };
    setBatchSequences(nextSequences);
    window.localStorage.setItem("viclickstance_collection_batch_sequences", JSON.stringify(nextSequences));
    window.localStorage.removeItem(COLLECTION_DRAFT_KEY);
    setArticleUrl("");
    setSubmittedUrl("");
    setExtractNotice(null);
    setExtractDialogOpen(false);
    setAutoFilledFields([]);
    setHasChecked(false);
    setImageMeta(null);
    setImageFile(null);
    setImageInputKey((current) => current + 1);
    setCollectionWizardStep("article");
    setCollectionView("collect");
    setActiveCollectionSlotSequence(sequence);
    setManualFields({
      ...createInitialCollectionFields(selectedBatch.category, selectedBatch.assignee, selectedBatch.id),
      sourceId: batchSource?.id ?? selectedBatch.sourceId,
      sourceName: batchSource?.name ?? "",
      sourceDomain: batchSource?.domain ?? "",
      projectCategory: selectedBatch.category,
      collectorId: selectedBatch.assignee,
      crawlBatchId: selectedBatch.id
    });
    setDraftMessage(`Đang mở slot ${rawId}. raw_id và thông tin batch đã được cố định.`);
  };

  const handleBeginCollection = () => {
    setCollectionView("collect");
    setActiveCollectionSlotSequence(null);
    setSelectedSavedRecord(null);
    setDraftMessage("Chọn một slot trống để bắt đầu nhập raw.");
  };

  const buildCollectionIssueLog = (batchId: string, issue?: CollectionHandoffIssue) => {
    const lines = [
      "[VCS COLLECTION HANDOFF ERROR]",
      `time: ${new Date().toISOString()}`,
      `batch_id: ${batchId}`
    ];
    if (issue) {
      lines.push(
        `raw_id: ${issue.rawId || "-"}`,
        `issue_code: ${issue.code}`,
        `severity: ${issue.severity}`,
        `path: ${issue.path || "-"}`,
        `message: ${issue.message}`,
        "action_suggestion: Mở raw lỗi, sửa dữ liệu nếu sai; nếu thiếu file Drive thì đồng bộ lại raw/file tương ứng."
      );
    } else {
      const check = handoffChecks[batchId];
      lines.push(
        `summary: ${check?.canHandoff ? "PASS" : "FAILED"}`,
        `raw_count: ${check?.rawCount ?? "-"}/${check?.target ?? "-"}`,
        `drive: ${check?.driveSuccessCount ?? "-"}/${check?.rawCount ?? "-"}`,
        `crawl_log: ${check?.crawlLogCount ?? "-"}/${check?.rawCount ?? "-"}`,
        `audit_missing: ${check?.driveAudit?.missing ?? "-"}`,
        "issues:",
        ...((check?.issues ?? []).map((item, index) => `${index + 1}. ${item.severity} ${item.code} raw=${item.rawId || "-"} path=${item.path || "-"} message=${item.message}`))
      );
    }
    return lines.join("\n");
  };

  const copyCollectionIssueLog = async (batchId: string, issue?: CollectionHandoffIssue) => {
    const text = buildCollectionIssueLog(batchId, issue);
    try {
      await navigator.clipboard?.writeText(text);
      setSaveMessage(issue ? `Đã copy log lỗi ${issue.code}.` : `Đã copy toàn bộ log lỗi của ${batchId}.`);
    } catch {
      setSaveMessage("Trình duyệt không cho copy tự động. Hãy bôi đen nội dung lỗi và copy thủ công.");
    }
  };

  const downloadCollectionIssueLog = (batchId: string) => {
    const text = buildCollectionIssueLog(batchId);
    const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${batchId}_handoff_errors.txt`;
    link.click();
    URL.revokeObjectURL(url);
    setSaveMessage(`Đã tải log lỗi của ${batchId}.`);
  };

  const handleRetryCollectionDrive = async (batchId: string, rawId: string) => {
    if (!accessToken || retryingDriveRawId) return;
    setRetryingDriveRawId(rawId);
    setSaveMessage(`Đang thử lưu lại ${rawId} lên Drive...`);
    try {
      const response = await fetch("/api/collection/retry-drive", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
        body: JSON.stringify({ rawId })
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok || !payload?.success) throw new Error(payload?.message || "Không thử lưu lại Drive được.");
      setSaveMessage(payload.message || `Đã lưu lại ${rawId} lên Drive.`);
      await loadSavedCollectionRecords(batchId);
      await runHandoffCheck(batchId, true);
    } catch (error) {
      setSaveMessage(error instanceof Error ? error.message : "Không thử lưu lại Drive được.");
    } finally {
      setRetryingDriveRawId("");
    }
  };

  const renderCollectionHandoffCheckCard = (batchId: string, check: CollectionHandoffCheck, compact = false) => (
    <div className={cn("grid gap-2 rounded-xl p-3 text-xs font-bold ring-1", check.canHandoff ? "bg-emerald-50 text-emerald-700 ring-emerald-100" : "bg-rose-50 text-rose-700 ring-rose-100")}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span>{check.canHandoff ? "Đủ điều kiện bàn giao" : "Chưa đủ điều kiện"} {"·"} Drive {check.driveSuccessCount}/{check.rawCount} {"·"} log {check.crawlLogCount}/{check.rawCount}{check.driveAudit?.checked ? <> {"·"} Audit {(check.driveAudit?.unknown ?? 0) > 0 ? `${check.driveAudit?.missing ?? 0} thiếu · ${check.driveAudit?.unknown} chưa xác minh` : (check.driveAudit?.missing ?? 0) === 0 ? "OK" : `${check.driveAudit?.missing ?? 0} thiếu`}</> : null}</span>
        {check.issues.length ? <div className="flex flex-wrap gap-2"><Button type="button" onClick={() => copyCollectionIssueLog(batchId)} className="h-7 bg-white px-2 text-[0.68rem] text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50">Copy log</Button><Button type="button" onClick={() => downloadCollectionIssueLog(batchId)} className="h-7 bg-white px-2 text-[0.68rem] text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50">Tải log</Button></div> : null}
      </div>
      {check.issues.length ? <div className="grid gap-2">
        {check.issues.slice(0, compact ? 3 : 8).map((issue, index) => {
          const retryableDriveIssue = Boolean(issue.rawId) && (issue.code === "DRIVE_NOT_READY" || (issue.code === "DRIVE_FILE_MISSING" && !check.issues.some((other) => other.rawId === issue.rawId && other.code === "DRIVE_NOT_READY")));
          return <div key={`${issue.code}-${issue.rawId ?? index}-${issue.path ?? issue.message}`} className="grid gap-1 rounded-lg bg-white/75 p-2 text-[0.68rem] text-slate-700 ring-1 ring-white"><div className="flex flex-wrap items-center justify-between gap-2"><b className={issue.severity === "BLOCKER" ? "text-rose-700" : "text-amber-700"}>{issue.severity === "BLOCKER" ? "Chặn" : "Cảnh báo"}: {issue.code}</b><div className="flex flex-wrap gap-2">{retryableDriveIssue ? <Button type="button" onClick={() => void handleRetryCollectionDrive(batchId, issue.rawId!)} disabled={Boolean(retryingDriveRawId)} className="h-6 bg-sky-600 px-2 text-[0.65rem] text-white hover:bg-sky-700">{retryingDriveRawId === issue.rawId ? "Đang lưu lại..." : "Thử lưu lại Drive"}</Button> : null}{issue.rawId && savedRecordByRawId.get(issue.rawId ?? "") ? <Button type="button" onClick={() => setSelectedSavedRecord(savedRecordByRawId.get(issue.rawId ?? "") ?? null)} className="h-6 bg-white px-2 text-[0.65rem] text-sky-700 ring-1 ring-sky-200 hover:bg-sky-50">Mở raw</Button> : null}<Button type="button" onClick={() => copyCollectionIssueLog(batchId, issue)} className="h-6 bg-white px-2 text-[0.65rem] text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50">Copy lỗi này</Button></div></div>{issue.rawId ? <span>raw_id: <b>{issue.rawId}</b></span> : null}{issue.path ? <span className="break-all">path: <b>{issue.path}</b></span> : null}<span className="break-words">{issue.message}</span></div>;
        })}
        {check.issues.length > (compact ? 3 : 8) ? <span className="text-[0.68rem] font-black">+{check.issues.length - (compact ? 3 : 8)} lỗi/cảnh báo khác. Bấm Tải log để gửi đầy đủ.</span> : null}
      </div> : null}
    </div>
  );

  const collectionTabs = [
    { id: "info", label: "Thông tin cố định" },
    { id: "status", label: "Trạng thái thu thập" },
    { id: "collect", label: "Thu thập bài báo" },
    { id: "saved", label: "Raw đã lưu" }
  ] as const satisfies ReadonlyArray<{ id: CollectionView; label: string }>;
  const collectionManagerTabs = [
    { id: "overview", label: "Tổng quan" },
    { id: "main", label: "Batch chính" },
    { id: "children", label: "Batch con" },
    { id: "balance", label: "Cân đối" }
  ] as const satisfies ReadonlyArray<{ id: CollectionManagerView; label: string }>;
  const visibleCollectionTabs = selectedBatchViewingSaved && !isCollectionManagerView ? collectionTabs.filter((tab) => tab.id === "info" || tab.id === "saved") : selectedBatchStarted && !isCollectionManagerView ? collectionTabs : [];
  const selectedSavedRecordOwnedByViewer = Boolean(selectedSavedRecord && (isCollectionManagerView || String(selectedSavedRecord.raw.collector_id ?? "").toUpperCase() === String(activeMember?.code ?? "").toUpperCase()));
  const selectedSavedRecordLocked = Boolean(selectedSavedRecord && (!isCollectionBatchWritable(selectedSavedRecord.batch?.status) || !selectedSavedRecordOwnedByViewer));
  const selectedSavedRecordReplacingArticle = Boolean(selectedSavedRecord && (
    normalizeArticleUrl(savedRecordDraft.article_url ?? "") !== normalizeArticleUrl(String(selectedSavedRecord.raw.article_url ?? ""))
    || normalizeArticleUrl(savedRecordDraft.canonical_url ?? savedRecordDraft.article_url ?? "") !== normalizeArticleUrl(String(selectedSavedRecord.raw.canonical_url ?? selectedSavedRecord.raw.article_url ?? ""))
  ));
  const selectedSavedRecordLockMessage = selectedSavedRecord && !selectedSavedRecordOwnedByViewer
    ? "Raw thuộc collector khác, bạn chỉ được xem lại."
    : "Batch đã gửi xử lý hoặc đã khóa, raw chỉ được xem lại.";

  return (
    <>
      <section className={cn("grid gap-4", isCollectionManagerView ? "xl:grid-cols-[minmax(0,1.12fr)_minmax(20rem,.88fr)]" : "xl:grid-cols-1")}> 
        <Card className="overflow-hidden">
          <CardHeader className="items-start gap-3">
            <div className="min-w-0">
              <CardTitle>Thu thập dữ liệu</CardTitle>
              <p className="mt-1 text-xs font-medium text-slate-500">Chọn batch được giao, dán URL và lưu raw data.</p>
            </div>
            {visibleCollectionTabs.length ? <div className="flex flex-wrap rounded-full bg-slate-100 p-1 text-xs font-black text-slate-500">
              {visibleCollectionTabs.map((tab) => <button key={tab.id} onClick={() => handleCollectionViewChange(tab.id)} className={cn("rounded-full px-3 py-2 transition", collectionView === tab.id && "bg-primary text-white shadow-[0_10px_20px_rgba(229,9,20,.16)]")}>{tab.label}</button>)}
            </div> : null}
            {isCollectionManagerView ? <div className="flex flex-wrap rounded-full bg-slate-100 p-1 text-xs font-black text-slate-500">
              {collectionManagerTabs.map((tab) => <button key={tab.id} onClick={() => setCollectionManagerView(tab.id)} className={cn("rounded-full px-3 py-2 transition", collectionManagerView === tab.id && "bg-primary text-white shadow-[0_10px_20px_rgba(229,9,20,.16)]")}>{tab.label}</button>)}
            </div> : null}
            <Badge className="bg-white text-slate-700">{isConfigLoading ? "Đang tải" : configMessage}</Badge>
          </CardHeader>
          <CardContent className="grid gap-4">
                {shouldShowProjectBatchList ? <div className="grid gap-3 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-100">
                  <div className="flex flex-wrap items-center justify-between gap-2"><div><p className="text-xs font-black uppercase tracking-wide text-sky-600">Batch chính được giao</p><p className="mt-1 text-sm font-semibold text-slate-500">Chọn batch chính để xem các batch con đã được hệ thống chia.</p></div><Badge className="bg-sky-50 text-sky-700">{projectBatchOptions.length} batch chính</Badge></div>
                  <div className="grid gap-2">
                    {projectBatchOptions.map((batch) => {
                      const batchTarget = batch.childTarget || batch.target;
                      const progress = batchTarget > 0 ? Math.min(100, Math.round((batch.collected / batchTarget) * 100)) : 0;
                      const deadlineStatus = getBatchDeadlineStatus(batch.deadline, batchTarget > 0 && batch.collected >= batchTarget);
                      return <button key={batch.id} onClick={() => handleSelectProjectBatch(batch.id)} className="w-full rounded-2xl bg-slate-50 p-4 text-left ring-1 ring-slate-100 transition hover:bg-sky-50 hover:ring-sky-200"><div className="flex items-start justify-between gap-2"><div><b className="block text-sm text-slate-950">{batch.code}</b><span className="mt-1 block text-xs font-semibold text-slate-500">{batch.monthStart} {"→"} {batch.monthEnd} {"·"} deadline {batch.deadline}</span></div><div className="flex flex-wrap justify-end gap-2">{deadlineStatus ? <Badge className={deadlineStatus.className}>{deadlineStatus.label}</Badge> : null}<Badge className="bg-white text-slate-700">{batch.childCount} batch con</Badge></div></div><div className="mt-3 flex justify-between text-xs font-bold text-slate-500"><span>{batch.collected}/{batchTarget} bài</span><span>{progress}%</span></div><Progress value={progress} className="mt-2 h-1.5" indicatorClassName="bg-sky-500" /></button>;
                    })}
                    {!projectBatchOptions.length ? <div className="rounded-2xl bg-slate-50 p-5 text-center text-sm font-semibold text-slate-500 md:col-span-2">Chưa có batch chính được giao.</div> : null}
                  </div>
                </div> : null}

                {(!isCollectionManagerView && selectedProjectBatchId && !selectedBatchStarted && !selectedBatchViewingSaved) ? <div className="grid gap-2 rounded-2xl bg-white p-3 shadow-sm ring-1 ring-slate-100 md:grid-cols-4">
                  <label className="grid gap-1 text-xs font-bold text-slate-500">Tháng<select value={collectionMonthFilter} onChange={(event) => setCollectionMonthFilter(event.target.value)} className="h-10 rounded-lg border border-input bg-white px-3 text-sm font-semibold text-slate-800 outline-none focus:ring-2 focus:ring-ring"><option value="ALL">Tất cả</option>{collectionFilterOptions.months.map((month) => <option key={month} value={month}>{month}</option>)}</select></label>
                  <label className="grid gap-1 text-xs font-bold text-slate-500">Nguồn<select value={collectionSourceFilter} onChange={(event) => setCollectionSourceFilter(event.target.value)} className="h-10 rounded-lg border border-input bg-white px-3 text-sm font-semibold text-slate-800 outline-none focus:ring-2 focus:ring-ring"><option value="ALL">Tất cả</option>{collectionFilterOptions.sources.map((source) => <option key={source} value={source}>{source}</option>)}</select></label>
                  <label className="grid gap-1 text-xs font-bold text-slate-500">Category<select value={collectionCategoryFilter} onChange={(event) => setCollectionCategoryFilter(event.target.value)} className="h-10 rounded-lg border border-input bg-white px-3 text-sm font-semibold text-slate-800 outline-none focus:ring-2 focus:ring-ring"><option value="ALL">Tất cả</option>{collectionFilterOptions.categories.map((category) => <option key={category} value={category}>{category}</option>)}</select></label>
                  <label className="grid gap-1 text-xs font-bold text-slate-500">Sắp xếp<select value={collectionSortMode} onChange={(event) => setCollectionSortMode(event.target.value)} className="h-10 rounded-lg border border-input bg-white px-3 text-sm font-semibold text-slate-800 outline-none focus:ring-2 focus:ring-ring"><option value="id">Tên batch</option><option value="remaining">Còn nhiều trước</option><option value="progress">Đã lưu nhiều trước</option><option value="source">Nguồn/category</option></select></label>
                </div> : null}

                {isCollectionMemberView && hasOpenedCollectionProjectBatch && selectedProjectBatchId ? <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-white p-3 shadow-sm ring-1 ring-slate-100"><Button onClick={handleBackToProjectBatches} className="h-9 bg-white px-4 text-xs text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50">{startedBatchId ? "← Batch con" : "← Batch chính"}</Button><div className="text-right text-xs font-semibold text-slate-500"><b className="block text-sm text-slate-950">{activeProjectBatch?.code ?? selectedProjectBatchId}</b>{scopedBatches.length} batch con trong batch chính này</div></div> : null}


                {isCollectionMemberView && hasScopedBatch && !selectedBatchStarted && !selectedBatchViewingSaved ? <div className="grid gap-2 rounded-2xl bg-white p-3 shadow-sm ring-1 ring-slate-100">
                  <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-xs font-bold uppercase tracking-wide text-slate-400">{"Công việc của tôi"}</p><div className="flex flex-wrap gap-2"><Button onClick={() => handleBulkHandoffCheck(visibleCollectionBatches)} disabled={isBulkHandoffChecking} className="h-8 bg-white px-3 text-xs text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50">{isBulkHandoffChecking ? "Đang kiểm..." : "Kiểm tra hàng loạt"}</Button><Badge className="bg-sky-50 text-sky-700">{scopedBatches.length} batch</Badge></div></div>
                  <div className="grid gap-2 md:grid-cols-2">{visibleCollectionBatches.map((batch) => {
                    const collected = getCollectionBatchCollected(batch);
                    const progress = batch.target > 0 ? Math.min(100, Math.round((collected / batch.target) * 100)) : 0;
                    const canSubmit = collected > 0;
                    const isSent = isCollectionBatchSent(batch.status);
                    const sourceConfig = allSources.find((source) => source.id === batch.sourceId);
                    const guideBlocked = sourceConfig?.isActive === false || sourceConfig?.isGuideAligned === false;
                    return <div key={batch.id} className={cn("rounded-xl p-3 text-xs ring-1", isSent ? "bg-emerald-50 ring-emerald-100" : "bg-slate-50 ring-transparent")}>
                      <div className="flex items-center justify-between gap-2"><b className="truncate text-slate-950">{batch.id}</b><Badge className={isSent ? "bg-emerald-600 text-white" : "bg-white text-slate-700"}>{isSent ? "Đã gửi" : batch.assignee}</Badge></div>
                      <p className="mt-1 text-slate-500">{batch.sourceId} {"·"} {batch.month} {"·"} {batch.category} {"·"} STT {batch.rangeStart ?? 1}{"→"}{batch.rangeEnd ?? batch.target}</p>
                      <div className="mt-2 flex justify-between font-bold text-slate-500"><span>{collected}/{batch.target}</span><span>{collectionBatchStatusLabel(batch.status)}</span></div>
                      <Progress value={progress} className="mt-2 h-1.5" indicatorClassName={isSent ? "bg-emerald-500" : "bg-sky-500"} />
                      {isSent ? <div className="mt-3 grid gap-2 rounded-xl bg-white/80 p-2 text-[0.68rem] font-bold text-emerald-700 ring-1 ring-emerald-100"><span>{"Batch này đã gửi sang nhóm Xử lý, không mở thu thập tiếp."}</span><Button onClick={() => handleViewSentCollectionBatch(batch.id)} className="h-8 w-fit bg-white px-3 text-xs text-emerald-700 ring-1 ring-emerald-200 hover:bg-emerald-50">{"Xem raw đã lưu"}</Button></div> : guideBlocked ? <div className="mt-3 rounded-xl bg-amber-50 p-3 text-[0.72rem] font-bold text-amber-800 ring-1 ring-amber-200"><span className="block">{sourceConfig?.isActive === false ? "Nguồn đang tạm dừng theo quyết định PM." : "Tạm khóa nguồn để sửa đúng guide."}</span><span className="mt-1 block font-semibold">{sourceConfig?.isActive === false ? "Không thu thập thêm; dữ liệu cũ vẫn được giữ nguyên." : <>Supabase: {sourceConfig?.name ?? batch.sourceId} · Guide: {sourceConfig?.expectedName ?? batch.sourceId}. Dữ liệu cũ vẫn được giữ nguyên.</>}</span></div> : <div className="mt-3 grid gap-2 sm:grid-cols-3"><Button onClick={() => handleStartCollectionBatch(batch.id)} className="h-9 w-full text-xs">{"Làm batch này"}</Button><Button onClick={() => runHandoffCheck(batch.id, true, collected < batch.target)} disabled={checkingHandoffBatchId === batch.id || !canSubmit} className="h-9 w-full bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50 text-xs">{checkingHandoffBatchId === batch.id ? "Đang kiểm..." : "Kiểm tra"}</Button><Button onClick={() => handleSubmitCollectionBatch(batch.id)} disabled={isSubmittingBatch || !canSubmit} className="h-9 w-full bg-white text-sky-700 ring-1 ring-sky-200 hover:bg-sky-50 text-xs">{canSubmit ? collected < batch.target ? `Nộp ${collected}/${batch.target}` : "Gửi xử lý" : "Chưa có raw"}</Button></div>}
                      {!isSent && handoffChecks[batch.id] ? <div className="mt-3">{renderCollectionHandoffCheckCard(batch.id, handoffChecks[batch.id], true)}</div> : !isSent && handoffErrors[batch.id] ? <div className="mt-3 rounded-xl bg-rose-50 p-2 text-[0.68rem] font-bold text-rose-700 ring-1 ring-rose-100">{handoffErrors[batch.id]}</div> : null}
                    </div>;
                  })}</div>
                </div> : null}

                {isCollectionManagerView && collectionManagerView === "overview" && hasScopedBatch ? <div className="grid gap-3 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-100">
                  <div className="flex flex-wrap items-start justify-between gap-3"><div><p className="text-xs font-black uppercase tracking-wide text-sky-600">{"Tổng quan thu thập"}</p><p className="mt-1 text-xs font-semibold text-slate-500">{"Theo dõi trạng thái thật từ các batch đã giao."}</p></div><Badge className="bg-emerald-50 text-emerald-700">Supabase</Badge></div>
                  <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4"><CollectionMetric label={"Batch chính"} value={`${projectBatchOptions.length}`} note={"đã giao"} /><CollectionMetric label="Batch con" value={`${scopedBatches.length}`} note={"sau bộ lọc"} /><CollectionMetric label="Target" value={`${collectionBalance.totalTarget} bài`} note="raw target" /><CollectionMetric label={"Đã lưu"} value={`${collectionBalance.totalCollected} bài`} note="raw_articles" /></div>
                  <Button onClick={handleSyncCollection} className="h-9 bg-white px-3 text-xs text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50">{"Tải lại tiến độ"}</Button>
                </div> : null}

                {isCollectionManagerView && collectionManagerView === "main" ? <div className="grid gap-3 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-100">
                  <div className="flex flex-wrap items-center justify-between gap-2"><div><p className="text-xs font-black uppercase tracking-wide text-sky-600">{"Batch chính"}</p><p className="mt-1 text-sm font-semibold text-slate-500">{"Chọn một batch chính để xem riêng các batch con."}</p></div><Badge className="bg-sky-50 text-sky-700">{projectBatchOptions.length} {"batch chính"}</Badge></div>
                  <div className="grid gap-2 md:grid-cols-2">{projectBatchOptions.map((batch) => {
                    const batchTarget = batch.childTarget || batch.target;
                    const progress = batchTarget > 0 ? Math.min(100, Math.round((batch.collected / batchTarget) * 100)) : 0;
                    const deadlineStatus = getBatchDeadlineStatus(batch.deadline, batchTarget > 0 && batch.collected >= batchTarget);
                    return <button key={batch.id} onClick={() => { setManagerFocusedProjectBatchId(batch.id); setCollectionManagerView("children"); }} className={cn("rounded-2xl p-3 text-left ring-1 transition", managerFocusedProjectBatchId === batch.id ? "bg-sky-50 ring-sky-200" : "bg-slate-50 ring-slate-100 hover:bg-sky-50 hover:ring-sky-200")}><div className="flex items-start justify-between gap-2"><div><b className="block text-sm text-slate-950">{batch.code}</b><span className="mt-1 block text-xs font-semibold text-slate-500">{batch.monthStart} {"→"} {batch.monthEnd} {"·"} deadline {batch.deadline}</span></div><div className="flex flex-wrap justify-end gap-2">{deadlineStatus ? <Badge className={deadlineStatus.className}>{deadlineStatus.label}</Badge> : null}<Badge className="bg-white text-slate-700">{batch.childCount} batch con</Badge></div></div><div className="mt-3 flex justify-between text-xs font-bold text-slate-500"><span>{batch.collected}/{batchTarget} {"bài"}</span><span>{progress}%</span></div><Progress value={progress} className="mt-2 h-1.5" indicatorClassName="bg-sky-500" /></button>;
                  })}{!projectBatchOptions.length ? <div className="rounded-2xl bg-slate-50 p-5 text-center text-sm font-semibold text-slate-500 md:col-span-2">{"Chưa có batch chính."}</div> : null}</div>
                </div> : null}

                {isCollectionManagerView && collectionManagerView === "children" && hasScopedBatch ? <div className="grid gap-3 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-100">
                  <div className="flex flex-wrap items-center justify-between gap-2"><div><p className="text-xs font-black uppercase tracking-wide text-sky-600">Batch con</p><p className="mt-1 text-sm font-semibold text-slate-500">{managerFocusedProjectBatch ? managerFocusedProjectBatch.code : "Tất cả batch chính"}</p></div><div className="flex flex-wrap gap-2"><Button onClick={() => handleBulkHandoffCheck(managerVisibleChildBatches)} disabled={isBulkHandoffChecking} className="h-9 bg-white px-3 text-xs text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50">{isBulkHandoffChecking ? "Đang kiểm..." : "Kiểm tra hàng loạt"}</Button><Button onClick={() => setManagerFocusedProjectBatchId("")} className="h-9 bg-white px-3 text-xs text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50">{"Tất cả"}</Button><select value={managerChildGroupMode} onChange={(event) => setManagerChildGroupMode(event.target.value as CollectionChildGroupMode)} className="h-9 rounded-lg border border-input bg-white px-3 text-xs font-bold text-slate-700"><option value="project">{"Theo batch chính"}</option><option value="source">{"Theo nguồn"}</option><option value="category">Theo category</option></select></div></div>
                  <div className="grid gap-2 rounded-2xl bg-slate-50 p-3 md:grid-cols-4"><label className="grid gap-1 text-xs font-bold text-slate-500">{"Tháng"}<select value={collectionMonthFilter} onChange={(event) => setCollectionMonthFilter(event.target.value)} className="h-10 rounded-lg border border-input bg-white px-3 text-sm font-semibold text-slate-800"><option value="ALL">{"Tất cả"}</option>{collectionFilterOptions.months.map((month) => <option key={month} value={month}>{month}</option>)}</select></label><label className="grid gap-1 text-xs font-bold text-slate-500">{"Nguồn"}<select value={collectionSourceFilter} onChange={(event) => setCollectionSourceFilter(event.target.value)} className="h-10 rounded-lg border border-input bg-white px-3 text-sm font-semibold text-slate-800"><option value="ALL">{"Tất cả"}</option>{collectionFilterOptions.sources.map((source) => <option key={source} value={source}>{source}</option>)}</select></label><label className="grid gap-1 text-xs font-bold text-slate-500">Category<select value={collectionCategoryFilter} onChange={(event) => setCollectionCategoryFilter(event.target.value)} className="h-10 rounded-lg border border-input bg-white px-3 text-sm font-semibold text-slate-800"><option value="ALL">{"Tất cả"}</option>{collectionFilterOptions.categories.map((category) => <option key={category} value={category}>{category}</option>)}</select></label><label className="grid gap-1 text-xs font-bold text-slate-500">{"Sắp xếp"}<select value={collectionSortMode} onChange={(event) => setCollectionSortMode(event.target.value)} className="h-10 rounded-lg border border-input bg-white px-3 text-sm font-semibold text-slate-800"><option value="id">{"Tên batch"}</option><option value="remaining">{"Còn nhiều trước"}</option><option value="progress">{"Đã lưu nhiều trước"}</option><option value="source">{"Nguồn/category"}</option></select></label></div>
                  <div className="grid gap-3">{managerChildGroups.map((group) => { const groupProgress = group.target > 0 ? Math.min(100, Math.round((group.collected / group.target) * 100)) : 0; return <details key={group.key} open className="rounded-2xl bg-slate-50 p-3 ring-1 ring-slate-100"><summary className="cursor-pointer list-none"><div className="flex flex-wrap items-center justify-between gap-2"><b className="text-sm text-slate-950">{group.label}</b><div className="flex gap-2"><Badge className="bg-white text-slate-700">{group.batches.length} batch</Badge><Badge className="bg-sky-50 text-sky-700">{group.collected}/{group.target}</Badge></div></div><Progress value={groupProgress} className="mt-2 h-1.5" indicatorClassName="bg-sky-500" /></summary><div className="mt-3 grid gap-2 md:grid-cols-2">{group.batches.map((batch) => { const collected = getCollectionBatchCollected(batch); const progress = batch.target > 0 ? Math.min(100, Math.round((collected / batch.target) * 100)) : 0; return <div key={batch.id} className="rounded-xl bg-white p-3 text-xs shadow-sm ring-1 ring-slate-100"><div className="flex items-center justify-between gap-2"><b className="truncate text-slate-950">{batch.id}</b><Badge className="bg-slate-100 text-slate-600">{batch.assignee}</Badge></div><p className="mt-1 text-slate-500">{batch.sourceId} {"·"} {batch.month} {"·"} {batch.category} {"·"} STT {batch.rangeStart ?? 1}{"→"}{batch.rangeEnd ?? batch.target}</p><div className="mt-2 flex justify-between font-bold text-slate-500"><span>{collected}/{batch.target}</span><span>{batch.status ?? "OPEN"}</span></div><Progress value={progress} className="mt-2 h-1.5" indicatorClassName="bg-sky-500" />{collected > 0 && batch.status === "OPEN" ? <Button onClick={() => handleHandoffBatch(batch.id)} className="mt-3 h-9 w-full text-xs">{"Chuyển xử lý"}</Button> : null}</div>; })}</div></details>; })}{!managerChildGroups.length ? <div className="rounded-2xl bg-slate-50 p-5 text-center text-sm font-semibold text-slate-500">{"Không có batch con trong bộ lọc hiện tại."}</div> : null}</div>
                </div> : null}

                {isCollectionManagerView && collectionManagerView === "balance" && hasScopedBatch ? <div className="grid gap-3 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-100"><div className="flex items-center justify-between gap-2"><div><p className="text-xs font-bold uppercase tracking-wide text-slate-400">{"Cân đối phân công"}</p><p className="mt-1 text-sm font-semibold text-slate-500">{"Tổng"} {collectionBalance.totalTarget} {"bài"} {"·"} {"đã lưu"} {collectionBalance.totalCollected} {"bài."}</p></div><Badge className="bg-sky-50 text-sky-700">{collectionBalance.batchCount} batch</Badge></div><CollectionBalanceList title={"Theo tháng"} items={collectionBalance.months} /><CollectionBalanceChart title="Theo source" items={collectionBalance.sources} /><CollectionBalanceChart title="Theo category" items={collectionBalance.categories} /></div> : null}

                {!isCollectionManagerView && selectedBatchStarted && collectionView === "status" && hasScopedBatch ? <div className="grid gap-3 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-100"><div className="flex flex-wrap items-start justify-between gap-3"><div><p className="text-xs font-black uppercase tracking-wide text-sky-600">{"Batch đang làm"}</p><p className="mt-1 text-xs font-semibold text-slate-500">{"Các giá trị source, category, collector_id và batch_id được cố định theo phân công."}</p></div><Badge className="bg-emerald-50 text-emerald-700">Supabase</Badge></div><div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-5"><CollectionMetric label="Source" value={batchSource ? `${selectedBatch.sourceId} · ${batchSource.name}` : selectedBatch.sourceId} note={batchSource?.domain ?? "Registry SRC01–SRC12"} /><CollectionMetric label="Month" value={selectedBatch.month} note={"Tháng xuất bản"} /><CollectionMetric label="Category" value={selectedBatch.category} note={batchCategory?.name ?? "Category chuẩn"} /><CollectionMetric label="Target" value={`${selectedBatch.target} bài`} note={`STT ${selectedBatch.rangeStart ?? 1}–${selectedBatch.rangeEnd ?? selectedBatch.target}`} /><CollectionMetric label="Collector" value={selectedBatch.assignee} note={selectedBatch.id} /></div><div className="grid gap-2 rounded-xl bg-slate-50 p-3 md:grid-cols-[minmax(0,1fr)_auto] md:items-center"><div><div className="mb-2 flex items-center justify-between text-xs font-bold text-slate-500"><span>{"Đã lưu"} {selectedBatchCollected}/{selectedBatch.target}</span><span>{"Còn"} {selectedBatchRemaining} {"bài"}</span></div><Progress value={selectedBatchProgress} className="h-2" indicatorClassName={selectedBatchProgress >= 100 ? "bg-emerald-500" : "bg-sky-500"} /></div><Badge className="bg-white text-slate-700">Next raw ID: {String(nextSequence).padStart(5, "0")}</Badge></div></div> : null}

                {!isCollectionMemberView && !hasScopedBatch ? <Card className="p-4"><h3 className="text-base font-black text-slate-950">Chưa có batch được giao</h3><p className="mt-2 text-sm text-slate-600">Chưa có công việc được giao cho tài khoản này.</p></Card> : null}

            {!isCollectionManagerView && selectedBatchCanBrowse && collectionView === "info" ? <div className="grid gap-3 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-100">
              <div className="flex flex-wrap items-start justify-between gap-3"><div><p className="text-xs font-black uppercase tracking-wide text-sky-600">{"Thông tin cố định"}</p><p className="mt-1 text-xs font-semibold text-slate-500">{"Các giá trị này khóa theo batch, không xóa khi xóa form."}</p></div><Badge className="bg-emerald-50 text-emerald-700">Supabase</Badge></div>
              <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-5"><CollectionMetric label="source_id" value={batchSource ? `${selectedBatch.sourceId} · ${batchSource.name}` : selectedBatch.sourceId} note={batchSource?.domain ?? "Registry SRC01–SRC12"} /><CollectionMetric label="month" value={selectedBatch.month} note={"Tháng xuất bản"} /><CollectionMetric label="category" value={selectedBatch.category} note={batchCategory?.name ?? "Category chuẩn"} /><CollectionMetric label="target" value={`${selectedBatch.target} bài`} note={`STT ${selectedBatch.rangeStart ?? 1}–${selectedBatch.rangeEnd ?? selectedBatch.target}`} /><CollectionMetric label="collector_id" value={selectedBatch.assignee} note={selectedBatch.id} /></div>
              {selectedBatchGuideBlocked ? <div className="rounded-xl bg-amber-50 p-3 text-xs font-bold text-amber-800 ring-1 ring-amber-200"><span className="block">{batchSource?.isActive === false ? "Nguồn đang tạm dừng theo quyết định PM." : "Batch đang tạm khóa để sửa danh mục nguồn theo guide."}</span><span className="mt-1 block font-semibold">{batchSource?.isActive === false ? "Không thu thập thêm ở nguồn này; dữ liệu cũ vẫn được giữ nguyên và PM vẫn có thể xem." : <>Supabase đang ghi {batchSource?.name ?? selectedBatch.sourceId} ({batchSource?.domain ?? "--"}); guide yêu cầu {batchSource?.expectedName ?? selectedBatch.sourceId} ({batchSource?.expectedDomain ?? "--"}). Không xóa dữ liệu đã lưu.</>}</span></div> : batchSource ? <div className="flex flex-wrap gap-2"><Button onClick={() => window.open(`https://${batchSource.domain}`, "_blank", "noopener,noreferrer")} className="h-9 bg-white px-3 text-xs text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50"><ExternalLink className="mr-1 h-3.5 w-3.5" />Mở nguồn</Button>{sourceCategoryBrowseUrl(selectedBatch.sourceId, selectedBatch.category) ? <Button onClick={() => window.open(sourceCategoryBrowseUrl(selectedBatch.sourceId, selectedBatch.category), "_blank", "noopener,noreferrer")} className="h-9 bg-white px-3 text-xs text-emerald-700 ring-1 ring-emerald-200 hover:bg-emerald-50"><ExternalLink className="mr-1 h-3.5 w-3.5" />Mở đúng chuyên mục</Button> : null}<Button onClick={() => window.open(sourceArticleSearchUrl(batchSource.domain, selectedBatch.month, batchCategory?.name ?? selectedBatch.category), "_blank", "noopener,noreferrer")} className="h-9 bg-white px-3 text-xs text-sky-700 ring-1 ring-sky-200 hover:bg-sky-50"><Globe2 className="mr-1 h-3.5 w-3.5" />Tìm bài đúng tháng/category</Button></div> : null}
              <div className="grid gap-2 rounded-xl bg-slate-50 p-3 md:grid-cols-[minmax(0,1fr)_auto] md:items-center"><div><div className="mb-2 flex items-center justify-between text-xs font-bold text-slate-500"><span>{"Đã lưu"} {selectedBatchCollected}/{selectedBatch.target}</span><span>{selectedBatchSent ? "Đã gửi xử lý" : <> {"Còn"} {selectedBatchRemaining} {"bài"}</>}</span></div><Progress value={selectedBatchProgress} className="h-2" indicatorClassName={selectedBatchSent ? "bg-emerald-500" : selectedBatchProgress >= 100 ? "bg-emerald-500" : "bg-sky-500"} /></div>{selectedBatchSent ? <Badge className="bg-emerald-600 px-4 py-2 text-white">{"Đã gửi sang xử lý"}</Badge> : <Button onClick={handleBeginCollection} disabled={selectedBatchGuideBlocked} className="h-9 px-4 text-xs">{selectedBatchGuideBlocked ? "Batch đang tạm khóa" : "Bắt đầu thu thập"}</Button>}</div>
            </div> : null}

            {!isCollectionManagerView && selectedBatchStarted && collectionView === "collect" ? <div className="grid gap-4">
              {activeCollectionSlot ? <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-100">
                <div className="flex flex-wrap items-start justify-between gap-3"><div><p className="text-xs font-black uppercase tracking-wide text-sky-600">{"Thu thập bài báo"}</p><h3 className="mt-1 text-lg font-black text-slate-950">{wizardSteps[currentWizardIndex]?.label ?? "Bài báo"}</h3><p className="mt-1 text-xs font-semibold text-slate-500">{wizardSteps[currentWizardIndex]?.note}</p></div><Badge className="bg-slate-100 text-slate-700">Step {Math.max(1, currentWizardIndex + 1)}/4</Badge></div>
                <div className="mt-4 grid gap-2 md:grid-cols-4">{wizardSteps.map((step, index) => <button key={step.id} type="button" onClick={() => handleWizardStepChange(step.id)} className={cn("rounded-2xl border px-3 py-2 text-left text-xs font-black transition", collectionWizardStep === step.id ? "border-primary bg-rose-50 text-primary" : index < currentWizardIndex ? "border-emerald-100 bg-emerald-50 text-emerald-700" : "border-slate-200 bg-white text-slate-600")}>{index + 1}. {step.label}<span className="mt-1 block font-semibold opacity-70">{step.note}</span></button>)}</div>
              </div> : null}
              <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-100">
                <div className="flex flex-wrap items-center justify-between gap-2"><div><p className="text-xs font-black uppercase tracking-wide text-sky-600">{"Danh sách slot raw"}</p><p className="mt-1 text-sm font-semibold text-slate-500">{"Chọn ô trống để nhập đúng raw_id; ô đã lưu có thể mở lại để xem/sửa."}</p></div><Badge className="bg-slate-100 text-slate-700">{selectedBatchCollected}/{selectedBatch.target} slot</Badge></div>
                <div className="mt-3 grid max-h-[18rem] gap-2 overflow-auto pr-1 md:grid-cols-2 xl:grid-cols-3 reference-scrollbar">
                  {collectionRawSlots.map((slot) => {
                    const isActiveSlot = activeCollectionSlotSequence === slot.sequence && !slot.record;
                    const statusBadge = slot.status === "EMPTY" ? { label: "Chưa có mẫu", className: "bg-slate-100 text-slate-600" } : slot.status === "ERROR" ? { label: "Cần sửa", className: "bg-rose-50 text-rose-700" } : slot.status === "PASS" ? { label: "Đạt kiểm tra", className: "bg-emerald-50 text-emerald-700" } : { label: "Đã lưu", className: "bg-sky-50 text-sky-700" };
                    return <button key={slot.rawId} type="button" onClick={() => handleOpenCollectionRawSlot(slot.sequence)} className={cn("grid gap-2 rounded-2xl border p-3 text-left transition", isActiveSlot ? "border-sky-300 bg-sky-50" : slot.status === "ERROR" ? "border-rose-200 bg-rose-50/60 hover:bg-rose-50" : "border-slate-100 bg-slate-50 hover:bg-sky-50")}><div className="flex items-start justify-between gap-2"><div className="min-w-0"><b className="block truncate text-xs text-slate-950">{slot.rawId}</b><span className="mt-1 block text-[0.68rem] font-semibold text-slate-500">STT {slot.sequence}</span></div><Badge className={statusBadge.className}>{statusBadge.label}</Badge></div>{slot.record ? <p className="truncate text-xs font-semibold text-slate-600">{slot.record.raw.headline_raw || slot.record.raw.article_url || "Đã lưu raw"}</p> : <div className="flex items-center gap-2 rounded-xl bg-white px-3 py-2 text-xs font-black text-slate-500 ring-1 ring-slate-100"><span className="grid h-6 w-6 place-items-center rounded-full bg-slate-100 text-base leading-none">+</span><span>Làm mẫu ở slot này</span></div>}{slot.issues.length ? <div className="grid gap-1 text-[0.68rem] font-bold text-rose-700">{slot.issues.slice(0, 2).map((issue) => <span key={`${slot.rawId}-${issue.code}-${issue.path ?? issue.message}`} className="truncate">{issue.code}: {issue.path || issue.message}</span>)}</div> : null}</button>;
                  })}
                </div>
              </div>
              {activeCollectionSlot ? <>
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-sky-50 p-3 text-sm font-bold text-sky-800 ring-1 ring-sky-100"><div><span className="text-xs uppercase tracking-wide text-sky-600">Đang làm slot</span><b className="mt-1 block text-slate-950">{activeCollectionSlot.rawId}</b><span className="text-xs font-semibold text-sky-700">STT {activeCollectionSlot.sequence} · {selectedBatch.id}</span></div><div className="flex flex-wrap gap-2"><Button type="button" onClick={() => setActiveCollectionSlotSequence(null)} className="h-9 bg-white px-3 text-xs text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50">← Danh sách slot</Button><Button type="button" onClick={() => handleOpenCollectionRawSlot(nextEmptyCollectionSlot?.sequence ?? nextSequence)} className="h-9 px-3 text-xs">Slot trống tiếp theo</Button></div></div>
                {collectionWizardStep === "article" ? <div className="grid gap-4"><div className="grid gap-3 rounded-2xl bg-slate-50 p-3 ring-1 ring-slate-100 md:grid-cols-[minmax(0,1fr)_auto] md:items-end"><div className="min-w-0"><label className="text-xs font-black uppercase tracking-wide text-slate-600">{"URL bài viết"}</label><Input value={articleUrl} onChange={(event) => setArticleUrl(event.target.value)} placeholder={"Dán link bài báo công khai..."} className="mt-2 h-11 bg-white" /></div><div className="flex flex-wrap gap-2"><Button onClick={handleExtract} disabled={isExtracting} className="shrink-0">{isExtracting ? "Đang trích xuất AI..." : "Trích xuất AI"}</Button><Button onClick={handleClearDraft} className="shrink-0 bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50">{"Xóa form"}</Button></div></div>{isExtracting ? <AiExtractionStatus seconds={extractElapsedSeconds} /> : null}{extractNotice ? <ExtractionNoticeCard notice={extractNotice} groups={extractionGroups} /> : null}<CollectionFieldGroups groups={articleFieldGroups} manualFields={manualFields} updateManualField={updateManualField} categories={activeCategories} autoFilledFields={autoFilledFields} disabledFields={collectionFixedFieldKeys} /></div> : null}
              {collectionWizardStep === "image" ? <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_18rem]"><CollectionFieldGroups groups={imageFieldGroups} manualFields={manualFields} updateManualField={updateManualField} categories={activeCategories} autoFilledFields={autoFilledFields} /><Card className="p-4"><h3 className="text-sm font-black text-slate-950">{"Upload ảnh để tự điền"}</h3><div className="mt-3 grid gap-2 text-xs font-semibold text-slate-500"><input key={imageInputKey} type="file" accept="image/jpeg,image/png,image/webp,image/avif,.jpg,.jpeg,.png,.webp,.avif" onChange={handleImageChange} className="block w-full text-sm" /><p>{imageMeta ? `File gốc: ${imageMeta.name} - ${imageMeta.width}x${imageMeta.height} - ${imageMeta.extension}` : "Chưa có file ảnh"}</p>{imageMeta?.extension === "avif" ? <p className="rounded-xl bg-sky-50 p-3 text-sky-700">AVIF sẽ được server chuyển sang JPEG; metadata và SHA-256 được tính lại từ file JPEG trước khi ghi Supabase/Drive.</p> : null}<p className="rounded-xl bg-emerald-50 p-3 text-emerald-700">{"Tên lưu chuẩn: "}<b>{imageFileName}</b></p><p className="rounded-xl bg-slate-50 p-3">local_image_path: <b className="text-slate-800">{localImagePath}</b></p></div></Card></div> : null}
              {collectionWizardStep === "log" ? <CollectionFieldGroups groups={logFieldGroups} manualFields={manualFields} updateManualField={updateManualField} categories={activeCategories} autoFilledFields={autoFilledFields} /> : null}
              {collectionWizardStep === "review" ? <div className="grid gap-4 xl:grid-cols-[minmax(0,.95fr)_minmax(0,1.05fr)]"><div className="grid gap-3"><Card className="p-4"><h3 className="text-sm font-black text-slate-950">{"Checklist trước khi lưu"}</h3><div className="mt-3 grid gap-2 text-xs">{validationErrors.length ? validationErrors.map((error) => <div key={error} className="rounded-xl bg-rose-50 px-3 py-2 font-semibold text-rose-700">{error}</div>) : <div className="rounded-xl bg-emerald-50 px-3 py-2 font-semibold text-emerald-700">{"Đạt các kiểm tra bắt buộc của bước thu thập."}</div>}</div></Card><Card className="p-4"><h3 className="text-sm font-black text-slate-950">{"Lưu bài thu thập"}</h3><div className="mt-3 grid gap-2 sm:grid-cols-2"><Button onClick={handleSaveDraft} className="bg-slate-900 hover:bg-slate-800">{"Lưu nháp"}</Button><Button onClick={handleRestoreDraft} className="bg-white text-primary ring-1 ring-rose-200 hover:bg-rose-50">{"Khôi phục bản nháp"}</Button><Button onClick={handleClearDraft} className="bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50">{"Xóa form"}</Button><Button onClick={handleRequestSave} disabled={isSaving}>{isSaving ? "Đang lưu..." : "Lưu 1 bài vào Raw"}</Button></div><p className="mt-3 text-xs font-semibold text-slate-500">{draftMessage || saveMessage || "Lưu nháp chỉ giữ form đang nhập. Lưu 1 bài vào Raw mới tính tiến độ và ghi Supabase/Drive."}</p></Card></div><div className="grid gap-3"><CollectionCsvPreview title="articles_raw.csv" row={rows.articlesRaw} /><CollectionCsvPreview title="image_manifest.csv" row={rows.imageManifest} /><CollectionCsvPreview title="crawl_log.csv" row={rows.crawlLog} /></div></div> : null}
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-white p-3 shadow-sm ring-1 ring-slate-100"><Button onClick={handleSaveDraftAndLeaveSlot} className="bg-slate-900 text-xs hover:bg-slate-800">{"Lưu nháp & rời đi"}</Button><div className="flex flex-wrap gap-2"><Button type="button" onClick={() => setActiveCollectionSlotSequence(null)} className="bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50 text-xs">{"Danh sách slot"}</Button><Button onClick={handleWizardBack} disabled={currentWizardIndex <= 0} className="bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50 text-xs">{"Quay lại"}</Button>{collectionWizardStep !== "review" ? <Button onClick={handleWizardNext} className="text-xs">{"Lưu nháp & tiếp tục"}</Button> : <Button onClick={handleRequestSave} disabled={isSaving} className="text-xs">{isSaving ? "Đang lưu..." : "Lưu 1 bài vào Raw"}</Button>}</div></div>
              </> : <div className="rounded-2xl bg-slate-50 p-5 text-center text-sm font-semibold text-slate-500 ring-1 ring-slate-100">Chọn một slot trống ở trên để mở form thu thập. Slot đã lưu thì bấm vào để xem hoặc sửa raw.</div>}
            </div> : null}

            {!isCollectionManagerView && selectedBatchCanBrowse && collectionView === "saved" ? <div className="grid gap-4"><div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-100"><div><p className="text-xs font-black uppercase tracking-wide text-sky-600">{"Raw đã lưu"}</p><p className="mt-1 text-sm font-semibold text-slate-500">{selectedBatch.id} {"·"} {savedRecords.length} {"bài"}</p></div><div className="flex flex-wrap gap-2">{selectedBatchSent ? <Badge className="bg-emerald-50 text-emerald-700">{"Đã gửi xử lý"}</Badge> : null}<Button onClick={() => loadSavedCollectionRecords()} disabled={isSavedRecordsLoading} className="h-9 bg-white px-3 text-xs text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50">{isSavedRecordsLoading ? "Đang tải..." : "Tải lại"}</Button></div></div>{savedRecordsMessage ? <div className={cn("rounded-2xl p-3 text-sm font-bold", savedRecordsMessage.includes("Không") ? "bg-amber-50 text-amber-700" : "bg-sky-50 text-sky-700")}>{savedRecordsMessage}</div> : null}<div className="grid gap-3">{savedRecords.length ? savedRecords.map((record) => { const driveBadge = driveUploadBadge(record.raw.drive_upload_status); return <button key={record.raw.raw_id} type="button" onClick={() => setSelectedSavedRecord(record)} className="grid gap-3 rounded-2xl border border-slate-100 bg-white p-4 text-left shadow-sm transition hover:border-sky-200 hover:bg-sky-50/50 md:grid-cols-[minmax(0,1fr)_12rem]"><div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><b className="truncate text-sm text-slate-950">{record.raw.raw_id}</b><Badge className="bg-emerald-50 text-emerald-700">{record.raw.page_status || "VALID"}</Badge><Badge className={driveBadge.className}>{driveBadge.label}</Badge><Badge className="bg-slate-100 text-slate-600">{record.raw.project_category || selectedBatch.category}</Badge></div><p className="mt-2 truncate text-sm font-bold text-slate-800">{record.raw.headline_raw || "Chưa có tiêu đề"}</p><p className="mt-1 truncate text-xs font-semibold text-slate-500">{record.raw.canonical_url || record.raw.article_url || "Chưa có URL"}</p></div><div className="grid gap-1 text-xs font-semibold text-slate-500"><span>{"Ảnh"}: <b className="text-slate-800">{record.raw.image_file_name || "--"}</b></span><span>{"Trạng thái ảnh"}: <b className="text-slate-800">{record.image?.download_status || "--"}</b></span><span>{"Lưu lúc"}: <b className="text-slate-800">{record.raw.created_at ? new Date(record.raw.created_at).toLocaleString("vi-VN") : "--"}</b></span><span className="font-black text-sky-700">{"Xem chi tiết"}</span></div></button>; }) : <div className="rounded-2xl bg-slate-50 p-6 text-center text-sm font-semibold text-slate-500">{"Chưa có bài nào trong batch này."}</div>}</div></div> : null}

            {(selectedBatchCanBrowse || isCollectionManagerView) ? <div className="rounded-2xl bg-slate-50 p-3 text-sm text-slate-600">
              <b className="text-slate-950">{scopedBatches.length ? selectedBatch.id : "Chưa có batch"}</b>
              <span className="ml-2">· {saveMessage || draftMessage || (scopedBatches.length ? `Source ${batchSource?.name ?? selectedBatch.sourceId} · HTML ${htmlFileName}` : "Tạo batch thật để bắt đầu thu thập")}</span>
            </div> : null}
          </CardContent>
        </Card>

        {(!isCollectionManagerView && selectedBatchStarted && collectionView === "status") ? <Card>
          <CardHeader><CardTitle>Trạng thái thu thập</CardTitle></CardHeader>
          <CardContent className="grid gap-3">
            {!hasScopedBatch ? <div className="rounded-2xl bg-slate-50 p-5 text-center text-sm font-semibold text-slate-500">Chưa có batch thật trong bộ lọc hiện tại.</div> : <>
              <div className="grid gap-2 rounded-2xl bg-white p-3 shadow-sm ring-1 ring-slate-100">
                <p className="text-xs font-bold uppercase tracking-wide text-slate-400">Batch hiện tại</p>
                <div className="flex flex-wrap gap-2">{[selectedBatch.id, selectedBatch.sourceId, selectedBatch.month, selectedBatch.category, selectedBatch.assignee].map((item) => <Badge key={item} className="bg-rose-50 text-primary">{item}</Badge>)}</div>
              </div>
              <div className="grid gap-2 rounded-2xl bg-white p-3 shadow-sm ring-1 ring-slate-100">
                <p className="text-xs font-bold uppercase tracking-wide text-slate-400">Phạm vi được giao</p>
                <p className="text-sm font-semibold text-slate-600">STT {selectedBatch.rangeStart ?? 1}{"→"}{selectedBatch.rangeEnd ?? selectedBatch.target} {"·"} {selectedBatch.target} bài {"·"} đã lưu {selectedBatchCollected}.</p>
                <div className="flex flex-wrap gap-2">
                  <Button onClick={handleSyncCollection} className="h-9 bg-white px-3 text-xs text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50">{"Tải lại tiến độ"}</Button>
                  {selectedBatchStarted && !isCollectionManagerView ? <Button onClick={() => { setCollectionShortfallReason(""); setConfirmSubmitBatchOpen(true); void runHandoffCheck(selectedBatch.id, true, selectedBatchCollected < selectedBatch.target); }} disabled={isSubmittingBatch || !isBatchReadyToSubmit} className="h-9 px-3 text-xs">{isSubmittingBatch ? "Đang gửi..." : isBatchReadyToSubmit ? selectedBatchCollected < selectedBatch.target ? `Nộp ${selectedBatchCollected}/${selectedBatch.target} bài` : "Gửi batch con sang xử lý" : "Chưa có bài để nộp"}</Button> : null}
                </div>
              </div>
              <div className="grid gap-2 rounded-2xl bg-white p-3 shadow-sm ring-1 ring-slate-100">
                <div className="flex items-center justify-between gap-2"><p className="text-xs font-bold uppercase tracking-wide text-slate-400">Cân đối phân công</p><Badge className="bg-sky-50 text-sky-700">{collectionBalance.batchCount} batch</Badge></div>
                <p className="text-sm font-semibold text-slate-600">Raw target {collectionBalance.totalTarget} bài {"·"} collected {collectionBalance.totalCollected} bài.</p>
                <CollectionBalanceList title="Theo tháng" items={collectionBalance.months} />
                <CollectionBalanceChart title="Theo source" items={collectionBalance.sources} />
                <CollectionBalanceChart title="Theo category" items={collectionBalance.categories} />
              </div>
              {selectedBatchStarted && !isCollectionManagerView ? <div className="grid gap-2 rounded-2xl bg-white p-3 shadow-sm ring-1 ring-slate-100">
                <p className="text-xs font-bold uppercase tracking-wide text-slate-400">Validation summary</p>
                <p className="text-sm text-slate-600">{validationErrors.length ? `${validationErrors.length} lỗi cần xử lý trước khi lưu.` : "Không thấy lỗi bắt buộc, có thể lưu chính thức."}</p>
              </div> : null}
              {savedSamples.length ? <div className="grid gap-2 rounded-2xl bg-white p-3 shadow-sm ring-1 ring-slate-100">
                <p className="text-xs font-bold uppercase tracking-wide text-slate-400">Đã lưu gần đây</p>
                {savedSamples.map((sample) => <button key={sample.rawId} onClick={() => { setSelectedSavedSample(sample); setSelectedSavedSampleDetailMessage(""); }} className="rounded-xl border border-slate-100 px-3 py-2 text-left text-xs transition hover:border-sky-200 hover:bg-sky-50">
                  <b className="block truncate text-slate-800">{sample.rawId}</b>
                  <span className="block truncate text-slate-500">{sample.source} {"·"} {sample.status}</span>
                </button>)}
              </div> : null}
            </>}
          </CardContent>
        </Card> : null}
      </section>
      {confirmRawOpen ? <div className="fixed inset-0 z-50 grid place-items-center bg-slate-950/45 p-4 backdrop-blur-sm" role="dialog" aria-modal="true">
        <div className="w-full max-w-2xl rounded-3xl bg-white p-5 shadow-2xl ring-1 ring-slate-200">
          <div className="flex items-start justify-between gap-3"><div><p className="text-xs font-black uppercase tracking-wide text-rose-600">{"Xác nhận lưu vào Raw"}</p><h3 className="mt-1 text-lg font-black text-slate-950">{"Lưu bài này vào Raw?"}</h3></div><Button onClick={() => setConfirmRawOpen(false)} className="h-9 bg-white px-3 text-xs text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50">{"Đóng"}</Button></div>
          <div className="mt-4 grid gap-2 text-sm font-semibold text-slate-600 md:grid-cols-2">
            <div className="rounded-2xl bg-slate-50 p-3">raw_id: <b className="text-slate-950">{rawIdPreview}</b></div>
            <div className="rounded-2xl bg-slate-50 p-3">batch: <b className="text-slate-950">{selectedBatch.id}</b></div>
            <div className="rounded-2xl bg-slate-50 p-3">source: <b className="text-slate-950">{selectedBatch.sourceId}</b></div>
            <div className="rounded-2xl bg-slate-50 p-3">category: <b className="text-slate-950">{selectedBatch.category}</b></div>
            <div className="rounded-2xl bg-slate-50 p-3 md:col-span-2">headline: <b className="text-slate-950">{rows.articlesRaw.headline_raw || "--"}</b></div>
          </div>
          <div className="mt-4 rounded-2xl bg-emerald-50 p-3 text-sm font-semibold text-emerald-800">{"Sau khi xác nhận, bài này được tính vào tiến độ batch và ghi vào Supabase/Drive: articles_raw.csv, image_manifest.csv, crawl_log.csv, html/"}{htmlFileName}{", images/"}{imageFileName}{"."}</div>
          <div className="mt-4 flex flex-wrap justify-end gap-2"><Button onClick={() => setConfirmRawOpen(false)} className="bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50">{"Hủy"}</Button><Button onClick={handleSave} disabled={isSaving}>{isSaving ? "Đang lưu..." : "Xác nhận lưu vào Raw"}</Button></div>
        </div>
      </div> : null}
      {confirmSubmitBatchOpen ? <div className="fixed inset-0 z-50 grid place-items-center bg-slate-950/45 p-4 backdrop-blur-sm" role="dialog" aria-modal="true">
        <div className="w-full max-w-lg rounded-3xl bg-white p-5 shadow-2xl ring-1 ring-slate-200">
          <div className="flex items-start justify-between gap-3"><div><p className="text-xs font-black uppercase tracking-wide text-sky-600">{"Gửi sang xử lý"}</p><h3 className="mt-1 text-lg font-black text-slate-950">{"Gửi các bài đã lưu của batch này sang nhóm xử lý?"}</h3></div><Button onClick={() => setConfirmSubmitBatchOpen(false)} className="h-9 bg-white px-3 text-xs text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50">{"Đóng"}</Button></div>
          <div className="mt-4 grid gap-2 text-sm font-semibold text-slate-600"><div className="rounded-2xl bg-slate-50 p-3">{"Batch con: "}<b className="text-slate-950">{selectedBatch.id}</b></div><div className="grid gap-2 sm:grid-cols-3"><div className="rounded-2xl bg-slate-50 p-3">{"Đã lưu: "}<b className="text-slate-950">{selectedBatchCollected}/{selectedBatch.target}</b></div><div className="rounded-2xl bg-sky-50 p-3 text-sky-800">{"Sẽ gửi: "}<b className="text-sky-950">{selectedBatchCollected}</b></div><div className="rounded-2xl bg-emerald-50 p-3 text-emerald-800">{"Còn lại: "}<b className="text-emerald-950">{Math.max(0, selectedBatch.target - selectedBatchCollected)}</b></div></div>{selectedBatchCollected < selectedBatch.target ? <label className="grid gap-1 rounded-2xl bg-amber-50 p-3 text-xs font-black text-amber-900 ring-1 ring-amber-200">{"Lý do nộp thiếu"}<textarea value={collectionShortfallReason} onChange={(event) => setCollectionShortfallReason(event.target.value)} rows={3} placeholder="Ví dụ: Không tìm đủ bài hợp lệ đúng nguồn, tháng và category." className="resize-none rounded-xl border border-amber-200 bg-white p-3 text-sm font-semibold text-slate-700 outline-none focus:border-amber-400" /><span className="font-semibold text-amber-700">{"Batch sẽ được ghi nhận là đã gửi một phần và khóa thu thập."}</span></label> : null}<div className="rounded-2xl bg-slate-50 p-3">{"Chỉ các raw hiện có đã qua kiểm tra mới được gửi sang xử lý."}</div>{selectedBatchHandoffCheck ? renderCollectionHandoffCheckCard(selectedBatch.id, selectedBatchHandoffCheck, false) : <Button onClick={() => runHandoffCheck(selectedBatch.id, true, selectedBatchCollected < selectedBatch.target)} disabled={checkingHandoffBatchId === selectedBatch.id} className="h-10 bg-white text-slate-800 ring-1 ring-slate-200 hover:bg-slate-50">{checkingHandoffBatchId === selectedBatch.id ? "Đang kiểm tra..." : "Kiểm tra bàn giao"}</Button>}<div className="rounded-2xl bg-emerald-50 p-3 text-emerald-800 ring-1 ring-emerald-100"><b className="text-emerald-950">{"Gửi và khóa batch con"}</b><span className="mt-1 block text-xs">{"Sau khi xác nhận, số raw hiện có chuyển sang nhóm Xử lý và batch không mở thu thập tiếp."}</span></div></div>
          <div className="mt-4 flex flex-wrap justify-end gap-2"><Button onClick={() => setConfirmSubmitBatchOpen(false)} className="bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50">{"Hủy"}</Button><Button onClick={handleSubmitBatch} disabled={isSubmittingBatch || selectedBatchCollected <= 0 || !selectedBatchHandoffCheck?.canHandoff}>{isSubmittingBatch ? "Đang gửi..." : "Gửi sang xử lý"}</Button></div>
        </div>
      </div> : null}

      {selectedSavedRecord ? <div className="fixed inset-0 z-50 grid place-items-center bg-slate-950/45 p-4 backdrop-blur-sm" role="dialog" aria-modal="true">
        <div className="max-h-[88vh] w-full max-w-4xl overflow-auto rounded-3xl bg-white p-5 shadow-2xl ring-1 ring-slate-200">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-black uppercase tracking-wide text-sky-600">{"Chi tiết raw đã lưu"}</p>
              <h3 className="mt-1 break-all text-lg font-black text-slate-950">{selectedSavedRecord.raw.raw_id}</h3>
              <p className="mt-1 text-xs font-semibold text-slate-500">{selectedSavedRecordLocked ? selectedSavedRecordLockMessage : isSavedRecordEditing ? "Đang sửa raw; hệ thống sẽ đồng bộ cả Supabase và Drive." : "Xem chi tiết raw đã lưu."}</p>
            </div>
            <div className="flex flex-wrap justify-end gap-2">
              {selectedSavedRecordLocked ? <Badge className="bg-emerald-50 text-emerald-700">{"Chỉ xem"}</Badge> : isSavedRecordEditing ? <Button onClick={() => { setSavedRecordDraft(savedRecordToDraft(selectedSavedRecord)); setSavedRecordReplacementReason(""); setSavedRecordReplacementImage(null); setSavedRecordReplacementInputKey((current) => current + 1); setIsSavedRecordEditing(false); setSavedRecordEditMessage(""); }} disabled={isSavingSavedRecordEdit} className="h-9 bg-white px-3 text-xs text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50">{"Hủy sửa"}</Button> : <Button onClick={() => setIsSavedRecordEditing(true)} className="h-9 bg-white px-3 text-xs text-sky-700 ring-1 ring-sky-200 hover:bg-sky-50">{"Sửa raw"}</Button>}
              {!selectedSavedRecordLocked && isSavedRecordEditing ? <Button onClick={handleSaveSavedRecordEdit} disabled={isSavingSavedRecordEdit} className="h-9 px-3 text-xs">{isSavingSavedRecordEdit ? "Đang lưu..." : selectedSavedRecordReplacingArticle ? "Thay bài an toàn" : "Lưu sửa"}</Button> : null}
              <Button onClick={() => setSelectedSavedRecord(null)} className="h-9 bg-white px-3 text-xs text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50">{"Đóng"}</Button>
            </div>
          </div>
          {savedRecordEditMessage ? <div className={cn("mt-4 rounded-2xl p-3 text-xs font-black", savedRecordEditMessage.startsWith("Đã") ? "bg-emerald-50 text-emerald-700" : savedRecordEditMessage.startsWith("Đang") ? "bg-sky-50 text-sky-700" : "bg-amber-50 text-amber-700")}>{savedRecordEditMessage}</div> : null}
          {isSavedRecordEditing && selectedSavedRecordReplacingArticle ? <div className="mt-4 grid gap-3 rounded-2xl bg-amber-50 p-4 ring-1 ring-amber-200">
            <div><p className="text-sm font-black text-amber-900">Đang thay sang bài báo khác</p><p className="mt-1 text-xs font-semibold leading-5 text-amber-800">Hệ thống giữ nguyên <code>raw_id</code>, nguồn, tháng và category; tải HTML/ảnh mới; backup bản cũ trên Drive. Chức năng bị khóa nếu raw đã sang Role 2.</p></div>
            <label className="grid gap-1 text-xs font-bold text-amber-900"><span className="uppercase tracking-wide">Lý do thay bài</span><textarea value={savedRecordReplacementReason} onChange={(event) => setSavedRecordReplacementReason(event.target.value)} placeholder="Ví dụ: URL cũ sai bài hoặc ảnh/HTML không thuộc bài gốc..." className="min-h-20 rounded-lg border border-amber-200 bg-white px-3 py-2 text-sm font-semibold text-slate-800 outline-none focus:ring-2 focus:ring-amber-300" /></label>
            <label className="grid gap-1 text-xs font-bold text-amber-900"><span className="uppercase tracking-wide">Ảnh chính của bài mới</span><input key={savedRecordReplacementInputKey} type="file" accept="image/jpeg,image/png,image/webp,image/avif,.jpg,.jpeg,.png,.webp,.avif" onChange={(event) => setSavedRecordReplacementImage(event.target.files?.[0] ?? null)} className="rounded-lg border border-amber-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700" /><span className="font-semibold normal-case text-amber-700">{savedRecordReplacementImage ? `${savedRecordReplacementImage.name} · ${Math.max(1, Math.round(savedRecordReplacementImage.size / 1024))} KB` : "Bắt buộc khi đổi URL; AVIF sẽ được chuyển sang JPG."}</span></label>
          </div> : null}
          <div className="mt-4 grid gap-4">
            <section className="rounded-2xl bg-slate-50 p-4 ring-1 ring-slate-100">
              <div className="flex flex-wrap items-center justify-between gap-2"><h4 className="text-sm font-black text-slate-950">{"Bài báo"}</h4><Badge className="bg-white text-slate-700">{selectedSavedRecord.raw.page_status || "VALID"}</Badge></div>
              {isSavedRecordEditing ? <div className="mt-3 grid gap-3 md:grid-cols-2">
                <EditableSavedRawField label="headline_raw" value={savedRecordDraft.headline_raw} onChange={(value) => updateSavedRecordDraft("headline_raw", value)} wide />
                <EditableSavedRawField label="lead_raw" value={savedRecordDraft.lead_raw} onChange={(value) => updateSavedRecordDraft("lead_raw", value)} wide />
                <EditableSavedRawField label="body_excerpt_raw" value={savedRecordDraft.body_excerpt_raw} onChange={(value) => updateSavedRecordDraft("body_excerpt_raw", value)} textarea wide />
                <EditableSavedRawField label="category_raw" value={savedRecordDraft.category_raw} onChange={(value) => updateSavedRecordDraft("category_raw", value)} />
                <ReadonlyRawField label="project_category (giữ nguyên)" value={selectedSavedRecord.raw.project_category} />
                <EditableSavedRawField label="publish_datetime_raw" value={savedRecordDraft.publish_datetime_raw} onChange={(value) => updateSavedRecordDraft("publish_datetime_raw", value)} />
                <EditableSavedRawField label="publish_datetime_iso" value={savedRecordDraft.publish_datetime_iso} onChange={(value) => updateSavedRecordDraft("publish_datetime_iso", value)} />
                <EditableSavedRawField label="page_status" value={savedRecordDraft.page_status} onChange={(value) => updateSavedRecordDraft("page_status", value)} />
                <EditableSavedRawField label="article_url" value={savedRecordDraft.article_url} onChange={updateSavedRecordArticleUrl} wide />
                <EditableSavedRawField label="canonical_url" value={savedRecordDraft.canonical_url} onChange={(value) => updateSavedRecordDraft("canonical_url", value)} wide />
                <EditableSavedRawField label="collection_note" value={savedRecordDraft.collection_note} onChange={(value) => updateSavedRecordDraft("collection_note", value)} textarea wide />
              </div> : <div className="mt-3 grid gap-3 md:grid-cols-2">
                <ReadonlyRawField label="headline_raw" value={selectedSavedRecord.raw.headline_raw} wide />
                <ReadonlyRawField label="lead_raw" value={selectedSavedRecord.raw.lead_raw} wide />
                <ReadonlyRawField label="body_excerpt_raw" value={selectedSavedRecord.raw.body_excerpt_raw} wide />
                <ReadonlyRawField label="source_id" value={selectedSavedRecord.raw.source_id} />
                <ReadonlyRawField label="project_category" value={selectedSavedRecord.raw.project_category} />
                <ReadonlyRawField label="publish_datetime_raw" value={selectedSavedRecord.raw.publish_datetime_raw} />
                <ReadonlyRawField label="publish_datetime_iso" value={selectedSavedRecord.raw.publish_datetime_iso} />
                <ReadonlyRawField label="crawl_batch_id" value={selectedSavedRecord.raw.crawl_batch_id} wide />
                <ReadonlyRawLink label="article_url" value={selectedSavedRecord.raw.article_url} />
                <ReadonlyRawLink label="canonical_url" value={selectedSavedRecord.raw.canonical_url} />
              </div>}
            </section>
            <section className="rounded-2xl bg-slate-50 p-4 ring-1 ring-slate-100">
              <div className="flex flex-wrap items-center justify-between gap-2"><h4 className="text-sm font-black text-slate-950">{"Ảnh"}</h4><Badge className="bg-white text-slate-700">{selectedSavedRecord.image?.download_status || "--"}</Badge></div>
              {isSavedRecordEditing ? <div className="mt-3 grid gap-3 md:grid-cols-2">
                <ReadonlyRawField label="image_file_name" value={selectedSavedRecord.raw.image_file_name} />
                <ReadonlyRawField label="local_image_path" value={selectedSavedRecord.image?.local_image_path} />
                <EditableSavedRawField label="image_url" value={savedRecordDraft.image_url} onChange={(value) => updateSavedRecordDraft("image_url", value)} wide />
                <EditableSavedRawField label="download_status" value={savedRecordDraft.download_status} onChange={(value) => updateSavedRecordDraft("download_status", value)} />
                <EditableSavedRawField label="image_note" value={savedRecordDraft.image_note} onChange={(value) => updateSavedRecordDraft("image_note", value)} wide />
                {!selectedSavedRecordReplacingArticle ? <label className="grid gap-1 text-xs font-bold text-slate-600 md:col-span-2"><span className="uppercase tracking-wide">Tải ảnh thay thế</span><input key={savedRecordReplacementInputKey} type="file" accept="image/jpeg,image/png,image/webp,image/avif,.jpg,.jpeg,.png,.webp,.avif" onChange={(event) => setSavedRecordReplacementImage(event.target.files?.[0] ?? null)} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700" /><span className="font-semibold normal-case text-slate-500">{savedRecordReplacementImage ? `${savedRecordReplacementImage.name} · ${Math.max(1, Math.round(savedRecordReplacementImage.size / 1024))} KB` : "Không bắt buộc. Chọn file khi ảnh cũ sai hoặc manifest chưa cập nhật; AVIF sẽ được chuyển sang JPG."}</span></label> : null}
              </div> : <div className="mt-3 grid gap-3 md:grid-cols-2">
                <ReadonlyRawField label="image_file_name" value={selectedSavedRecord.raw.image_file_name} />
                <ReadonlyRawField label="local_image_path" value={selectedSavedRecord.image?.local_image_path} />
                <ReadonlyRawLink label="image_url" value={selectedSavedRecord.image?.image_url} />
                <ReadonlyRawField label="image_size" value={selectedSavedRecord.image ? `${selectedSavedRecord.image.image_width || "--"}x${selectedSavedRecord.image.image_height || "--"}` : "--"} />
              </div>}
            </section>
            <section className="rounded-2xl bg-slate-50 p-4 ring-1 ring-slate-100">
              <h4 className="text-sm font-black text-slate-950">Crawler log</h4>
              {isSavedRecordEditing ? <div className="mt-3 grid gap-3 md:grid-cols-3">
                <EditableSavedRawField label="request_datetime" value={savedRecordDraft.request_datetime} onChange={(value) => updateSavedRecordDraft("request_datetime", value)} />
                <EditableSavedRawField label="http_status" value={savedRecordDraft.http_status} onChange={(value) => updateSavedRecordDraft("http_status", value)} />
                <EditableSavedRawField label="elapsed_ms" value={savedRecordDraft.elapsed_ms} onChange={(value) => updateSavedRecordDraft("elapsed_ms", value)} />
                <EditableSavedRawField label="crawler_version" value={savedRecordDraft.crawler_version} onChange={(value) => updateSavedRecordDraft("crawler_version", value)} />
                <EditableSavedRawField label="error_message" value={savedRecordDraft.error_message} onChange={(value) => updateSavedRecordDraft("error_message", value)} textarea wide />
              </div> : <div className="mt-3 grid gap-3 md:grid-cols-3">
                <ReadonlyRawField label="http_status" value={selectedSavedRecord.crawlLog?.http_status} />
                <ReadonlyRawField label="elapsed_ms" value={selectedSavedRecord.crawlLog?.elapsed_ms ? `${selectedSavedRecord.crawlLog.elapsed_ms} ms` : "--"} />
                <ReadonlyRawField label="crawler_version" value={selectedSavedRecord.crawlLog?.crawler_version} />
                <ReadonlyRawField label="error_message" value={selectedSavedRecord.crawlLog?.error_message} wide />
              </div>}
            </section>
            <section className="rounded-2xl bg-slate-50 p-4 ring-1 ring-slate-100">
              <div className="flex flex-wrap items-center justify-between gap-2"><h4 className="text-sm font-black text-slate-950">{"Lưu trữ"}</h4><Badge className={driveUploadBadge(selectedSavedRecord.raw.drive_upload_status).className}>{driveUploadBadge(selectedSavedRecord.raw.drive_upload_status).label}</Badge></div>
              <div className="mt-3 grid gap-3 md:grid-cols-2">
                <ReadonlyRawField label="drive_metadata_path" value={selectedSavedRecord.raw.drive_metadata_path} />
                <ReadonlyRawField label="drive_html_path" value={selectedSavedRecord.raw.drive_html_path} />
                <ReadonlyRawField label="drive_error" value={selectedSavedRecord.raw.drive_error} wide />
              </div>
            </section>
          </div>
        </div>
      </div> : null}
      {selectedSavedSample ? <div className="fixed inset-0 z-50 grid place-items-center bg-slate-950/45 p-4 backdrop-blur-sm" role="dialog" aria-modal="true">
        <div className="w-full max-w-xl rounded-3xl bg-white p-5 shadow-2xl ring-1 ring-slate-200">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-black uppercase tracking-wide text-sky-600">Chi tiết bài đã lưu</p>
              <h3 className="mt-1 text-lg font-black text-slate-950">{selectedSavedSample.rawId}</h3>
            </div>
            <Button onClick={() => setSelectedSavedSample(null)} className="h-9 bg-white px-3 text-xs text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50">Đóng</Button>
          </div>
          <div className="mt-4 grid gap-2 text-sm font-semibold text-slate-600">
            {selectedSavedSampleDetailMessage ? <div className={cn("rounded-2xl p-3 text-xs font-black", selectedSavedSampleDetailMessage.startsWith("Đã") ? "bg-emerald-50 text-emerald-700" : selectedSavedSampleDetailMessage.startsWith("Đang") ? "bg-sky-50 text-sky-700" : "bg-amber-50 text-amber-700")}>{selectedSavedSampleDetailMessage}</div> : null}
            <div className="rounded-2xl bg-slate-50 p-3">Batch: <b className="text-slate-950">{selectedSavedSample.batchId ?? "--"}</b></div>
            <div className="rounded-2xl bg-slate-50 p-3">Category: <b className="text-slate-950">{selectedSavedSample.category ?? "--"}</b></div>
            <div className="rounded-2xl bg-slate-50 p-3">Ảnh chuẩn: <b className="text-slate-950">{selectedSavedSample.imageFileName ?? "--"}</b></div>
            <div className="rounded-2xl bg-slate-50 p-3">HTML: <b className="text-slate-950">{selectedSavedSample.htmlFileName ?? "--"}</b></div>
            <div className="rounded-2xl bg-slate-50 p-3">Kho: <b className="text-slate-950">{selectedSavedSample.files}</b></div>
            {selectedSavedSample.canonicalUrl ? <a href={selectedSavedSample.canonicalUrl} target="_blank" rel="noreferrer" className="rounded-2xl bg-sky-50 p-3 font-black text-sky-700">Mở bài gốc</a> : null}
            {selectedSavedSample.drive?.metadataFolderUrl ? <a href={selectedSavedSample.drive.metadataFolderUrl} target="_blank" rel="noreferrer" className="rounded-2xl bg-emerald-50 p-3 font-black text-emerald-700">Mở metadata trên Drive</a> : null}
            {selectedSavedSample.drive?.imagesFolderUrl ? <a href={selectedSavedSample.drive.imagesFolderUrl} target="_blank" rel="noreferrer" className="rounded-2xl bg-emerald-50 p-3 font-black text-emerald-700">Mở images trên Drive</a> : null}
            {selectedSavedSample.drive?.driveWarning ? <div className="rounded-2xl bg-amber-50 p-3 font-black text-amber-700">Drive: {selectedSavedSample.drive.driveWarning}</div> : null}
          </div>
        </div>
      </div> : null}
      {extractDialogOpen && extractNotice ? <div className="fixed inset-0 z-50 grid place-items-center bg-slate-950/45 p-4 backdrop-blur-sm" role="dialog" aria-modal="true">
        <div className="w-full max-w-lg rounded-3xl bg-white p-5 shadow-2xl ring-1 ring-slate-200">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-black uppercase tracking-wide text-emerald-600">Trích xuất AI</p>
              <h3 className="mt-1 text-lg font-black text-slate-950">Đã điền {extractNotice.filledFields.length} thông tin</h3>
            </div>
            <Button onClick={() => setExtractDialogOpen(false)} className="h-9 bg-white px-3 text-xs text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50">Đóng</Button>
          </div>
          <div className="mt-4 grid gap-3">
            {extractNotice.filledFields.length ? <div className="rounded-2xl bg-emerald-50 p-3 ring-1 ring-emerald-100"><p className="text-xs font-black uppercase tracking-wide text-emerald-700">Đã tự điền</p><div className="mt-2 flex flex-wrap gap-2">{extractNotice.filledFields.map((field) => <Badge key={field} className="bg-white text-emerald-700">{collectionFieldLabelMap[field as keyof CollectionManualFields] ?? field}</Badge>)}</div></div> : <div className="rounded-2xl bg-amber-50 p-3 text-sm font-semibold text-amber-800 ring-1 ring-amber-100">Chưa có field nào được tự điền.</div>}
            {extractNotice.warnings.length ? <div className="rounded-2xl bg-amber-50 p-3 ring-1 ring-amber-100"><p className="text-xs font-black uppercase tracking-wide text-amber-700">Cần xem lại</p><ul className="mt-2 grid gap-1 text-sm font-semibold text-amber-800">{extractNotice.warnings.map((warning) => <li key={warning}>- {warning}</li>)}</ul></div> : null}
            <p className="text-xs font-semibold text-slate-500">Các field tự điền được gắn nhãn màu xanh. Khi nhân sự sửa field, nhãn đó sẽ tự ẩn.</p>
          </div>
        </div>
      </div> : null}
    </>
  );
}

function LegacyCollectionPanel() {
  const initialBatchSequences = Object.fromEntries(collectionBatches.map((batch) => [batch.id, batch.nextSequence]));
  const [selectedBatchId, setSelectedBatchId] = useState<string>(collectionBatches[0].id);
  const [batchSequences, setBatchSequences] = useState<Record<string, number>>(initialBatchSequences);
  const [articleUrl, setArticleUrl] = useState("https://vnexpress.net/vi-du-bai-bao-2025.html");
  const [submittedUrl, setSubmittedUrl] = useState("https://vnexpress.net/vi-du-bai-bao-2025.html");
  const [manualOpen, setManualOpen] = useState(false);
  const [hasChecked, setHasChecked] = useState(false);
  const [saveMessage, setSaveMessage] = useState("");
  const [savedSamples, setSavedSamples] = useState(initialCollectionSavedSamples);
  const [imageMeta, setImageMeta] = useState<{ name: string; size: number; type: string; extension: string; width: number; height: number; status: "success" | "review" | "failed"; note: string } | null>(null);
  const [collectionView, setCollectionView] = useState<"quick" | "fields" | "storage">("quick");
  const [manualFields, setManualFields] = useState<{ headlineRaw: string; leadRaw: string; bodyExcerptRaw: string; categoryRaw: string; subcategoryRaw: string; projectCategory: string; publishDatetimeRaw: string; publishDatetimeIso: string; thumbnailUrl: string; downloadStatus: string }>({ headlineRaw: "", leadRaw: "", bodyExcerptRaw: "", categoryRaw: "", subcategoryRaw: "", projectCategory: collectionBatches[0].category, publishDatetimeRaw: "", publishDatetimeIso: "", thumbnailUrl: "", downloadStatus: "success" });
  const selectedBatch = collectionBatches.find((batch) => batch.id === selectedBatchId) ?? collectionBatches[0];
  const batchSource = OFFICIAL_SOURCES.find((source) => source.id === selectedBatch.sourceId);
  const normalizedUrl = normalizeArticleUrl(submittedUrl);
  const detectedSource = OFFICIAL_SOURCES.find((source) => normalizedUrl.toLowerCase().includes(source.domain.toLowerCase()));
  const sourceId = detectedSource?.id ?? "SRC--";
  const selectedProjectCategory = manualFields.projectCategory || selectedBatch.category;
  const nextSequence = batchSequences[selectedBatch.id] ?? selectedBatch.nextSequence;
  const rawIdPreview = formatCollectionRawId(selectedBatch.sourceId, selectedBatch.month, nextSequence);
  const imageExtension = imageMeta?.extension && ["jpg", "jpeg", "png", "webp", "avif"].includes(imageMeta.extension) ? imageMeta.extension : "jpg";
  const imageFileName = rawIdPreview + "." + imageExtension;
  const htmlFileName = rawIdPreview + ".html.gz";
  const localImagePath = "02_Raw_Data/" + selectedBatch.sourceId + "/" + selectedBatch.month + "/images/" + imageFileName;
  const requestId = "REQ_" + rawIdPreview;
  const validationErrors = getCollectionValidationErrors({ normalizedUrl, detectedSourceId: detectedSource?.id, selectedBatchSourceId: selectedBatch.sourceId, selectedProjectCategory, manualFields, imageMeta });

  useEffect(() => {
    try {
      const cached = window.localStorage.getItem("viclickstance_collection_saved_samples");
      const cachedSequences = window.localStorage.getItem("viclickstance_collection_batch_sequences");
      if (cached) setSavedSamples(JSON.parse(cached));
      if (cachedSequences) setBatchSequences({ ...initialBatchSequences, ...JSON.parse(cachedSequences) });
    } catch {
      setSavedSamples(initialCollectionSavedSamples);
      setBatchSequences(initialBatchSequences);
    }
  }, []);

  const updateManualField = (field: keyof typeof manualFields, value: string) => {
    setManualFields((current) => ({ ...current, [field]: value }));
    setSaveMessage("");
  };

  const handleBatchChange = (batchId: string) => {
    const nextBatch = collectionBatches.find((batch) => batch.id === batchId) ?? collectionBatches[0];
    setSelectedBatchId(batchId);
    setManualFields((current) => ({ ...current, projectCategory: nextBatch.category }));
    setSaveMessage("");
  };

  const handleExtract = () => {
    setSubmittedUrl(articleUrl.trim());
    setHasChecked(true);
    setSaveMessage("");
    if (validationErrors.length) setManualOpen(true);
  };

  const handleManualOpen = () => {
    setManualOpen(true);
    setHasChecked(true);
    setCollectionView("fields");
    setSaveMessage("");
  };



  const handleImageChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const selectedFile = event.target.files?.[0];
    if (!selectedFile) {
      setImageMeta(null);
      return;
    }
    const extension = selectedFile.name.split(".").pop()?.toLowerCase() ?? "";
    let width = 0;
    let height = 0;
    let note = "Đã đọc metadata ảnh.";
    try {
      const bitmap = await createImageBitmap(selectedFile);
      width = bitmap.width;
      height = bitmap.height;
      bitmap.close();
    } catch {
      note = "Không mở được ảnh; cần tải lại hoặc đánh dấu failed.";
    }
    const hasValidType = ["jpg", "jpeg", "png", "webp", "avif"].includes(extension) && (!selectedFile.type || selectedFile.type.startsWith("image/"));
    const hasValidSize = selectedFile.size >= 10 * 1024;
    const hasValidDimensions = width >= 300 && height >= 200 && Math.min(width, height) >= 200;
    const status = !hasValidType ? "failed" : !width || !height ? "review" : hasValidSize && hasValidDimensions ? "success" : "review";
    const statusNote = status === "success" ? "Ảnh đạt ngưỡng raw." : status === "review" ? width && height ? "Ảnh nhỏ hơn ngưỡng hoặc dung lượng thấp; cần review." : "Trình duyệt chưa đọc được kích thước ảnh; vẫn giữ file gốc để Role 2 kiểm tra." : note;
    setImageMeta({ name: selectedFile.name, size: selectedFile.size, type: selectedFile.type || "unknown", extension, width, height, status, note: statusNote });
    setManualFields((current) => ({ ...current, downloadStatus: status }));
    setSaveMessage("");
  };

  const handleSave = () => {
    setHasChecked(true);
    if (validationErrors.length) {
      setManualOpen(true);
      setSaveMessage("");
      return;
    }
    const status = imageMeta?.status === "review" ? "Cần kiểm ảnh" : "Đã lưu";
    const nextSaved = [{ rawId: rawIdPreview, source: detectedSource?.name ?? sourceId, files: "articles_raw.csv, image_manifest.csv, HTML, crawl_log.csv", status }, ...savedSamples].slice(0, 6);
    const nextSequences = { ...batchSequences, [selectedBatch.id]: nextSequence + 1 };
    setSavedSamples(nextSaved);
    setBatchSequences(nextSequences);
    window.localStorage.setItem("viclickstance_collection_saved_samples", JSON.stringify(nextSaved));
    window.localStorage.setItem("viclickstance_collection_batch_sequences", JSON.stringify(nextSequences));
    setSaveMessage("Đã đưa vào kho raw tạm thời của web và giữ sequence tiếp theo cho lô này. Khi thiết kế kho dữ liệu thật, thao tác này sẽ ghi transaction vào đúng bảng/file.");
  };

  const collectionTabs = [
    { id: "quick", label: "Thu thập nhanh" },
    { id: "fields", label: "Biểu mẫu raw" },
    { id: "storage", label: "Kho & lưu" }
  ] as const;

  return (
    <>
      <PanelHero section="collection" />
      <section className="grid gap-4 xl:grid-cols-[minmax(0,1.08fr)_minmax(20rem,.92fr)]">
        <Card className="overflow-hidden">
          <CardHeader className="items-start gap-3">
            <div className="min-w-0">
              <CardTitle>Thu thập dữ liệu</CardTitle>
              <p className="mt-1 text-xs font-medium text-slate-500">Chia thành 3 tab con để thao tác gọn hơn, giảm cuộn và tránh dồn quá nhiều form lên một màn.</p>
            </div>
            <div className="flex rounded-full bg-slate-100 p-1 text-xs font-black text-slate-500">
              {collectionTabs.map((tab) => (
                <button key={tab.id} onClick={() => setCollectionView(tab.id)} className={cn("rounded-full px-3 py-2 transition", collectionView === tab.id && "bg-primary text-white shadow-[0_10px_20px_rgba(229,9,20,.16)]")}>
                  {tab.label}
                </button>
              ))}
            </div>
          </CardHeader>
          <CardContent className="grid gap-4">
            {collectionView === "quick" ? (
              <div className="grid gap-4">
                <div className="grid gap-3 rounded-2xl bg-rose-50/70 p-3 ring-1 ring-rose-100 lg:grid-cols-[minmax(0,.85fr)_minmax(0,1.15fr)]">
                  <label className="grid gap-1 text-xs font-black uppercase tracking-wide text-primary">Lô đang làm<select value={selectedBatchId} onChange={(event) => handleBatchChange(event.target.value)} className="h-11 rounded-lg border border-input bg-white px-3 text-sm font-semibold normal-case tracking-normal text-slate-800 outline-none focus:ring-2 focus:ring-ring">{collectionBatches.map((batch) => <option key={batch.id} value={batch.id}>{batch.id} · {batch.assignee}</option>)}</select></label>
                  <div className="grid gap-2 rounded-xl bg-white/80 p-2 text-xs font-semibold text-slate-600 sm:grid-cols-4">
                    <span><b className="block text-slate-950">{selectedBatch.sourceId}</b>Source</span>
                    <span><b className="block text-slate-950">{selectedBatch.month}</b>Month</span>
                    <span><b className="block truncate text-slate-950">{selectedBatch.category}</b>Category</span>
                    <span><b className="block text-slate-950">{String(nextSequence).padStart(5, "0")}</b>Next ID</span>
                  </div>
                </div>

                <div className="grid gap-3 rounded-2xl bg-slate-50 p-3 ring-1 ring-slate-100 md:grid-cols-[minmax(0,1fr)_auto] md:items-end">
                  <div className="min-w-0">
                    <label className="text-xs font-black uppercase tracking-wide text-slate-600">URL bài viết</label>
                    <Input value={articleUrl} onChange={(event) => setArticleUrl(event.target.value)} placeholder="Dán link bài báo công khai..." className="mt-2 h-11 bg-white" />
                  </div>
                  <div className="flex flex-wrap gap-2 md:justify-end">
                    <Button onClick={handleExtract} className="shrink-0">Trích xuất AI</Button>
                    <Button onClick={handleManualOpen} className="shrink-0 bg-white text-primary ring-1 ring-rose-200 hover:bg-rose-50">Nhập thủ công</Button>
                  </div>
                </div>

                <div className="grid gap-3 md:grid-cols-4">
                  <div className="rounded-2xl bg-white p-3 shadow-sm ring-1 ring-slate-100"><p className="text-xs font-bold uppercase tracking-wide text-slate-400">Nguồn nhận diện</p><b className="mt-2 block text-slate-950">{detectedSource?.name ?? "Chưa rõ"}</b><p className="mt-1 text-xs text-slate-500">{detectedSource?.domain ?? "Cần URL hợp lệ"}</p></div>
                  <div className="rounded-2xl bg-white p-3 shadow-sm ring-1 ring-slate-100"><p className="text-xs font-bold uppercase tracking-wide text-slate-400">Raw preview</p><b className="mt-2 block truncate text-slate-950">{rawIdPreview}</b><p className="mt-1 text-xs text-slate-500">{imageFileName}</p></div>
                  <div className="rounded-2xl bg-white p-3 shadow-sm ring-1 ring-slate-100"><p className="text-xs font-bold uppercase tracking-wide text-slate-400">Trạng thái</p><b className="mt-2 block text-slate-950">{hasChecked ? (validationErrors.length ? `${validationErrors.length} cần sửa` : "Sẵn sàng lưu") : "Chưa kiểm"}</b><p className="mt-1 text-xs text-slate-500">{requestId}</p></div>
                  <div className="rounded-2xl bg-white p-3 shadow-sm ring-1 ring-slate-100"><p className="text-xs font-bold uppercase tracking-wide text-slate-400">Ảnh upload</p><b className="mt-2 block capitalize text-slate-950">{imageMeta?.status ?? "Chưa có"}</b><p className="mt-1 text-xs text-slate-500">{imageMeta?.note ?? "image_manifest.csv"}</p></div>
                </div>

                <div className="grid gap-2 rounded-2xl bg-white p-3 shadow-sm ring-1 ring-slate-100">
                  <p className="text-xs font-bold uppercase tracking-wide text-slate-400">Bản đồ file</p>
                  <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
                    {collectionFiles.map((file) => <div key={file.name} className="rounded-xl bg-slate-50 p-3"><b className="block truncate text-slate-950">{file.name}</b><p className="text-xs text-slate-500">{file.path}</p></div>)}
                  </div>
                </div>
              </div>
            ) : null}

            {collectionView === "fields" ? (
              <div className="grid gap-4 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,.9fr)]">
                <div className="grid gap-3 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-100 md:grid-cols-2">
                  <ManualInput label="headline_raw" value={manualFields.headlineRaw} onChange={(value) => updateManualField("headlineRaw", value)} placeholder="Tiêu đề gốc" />
                  <ManualInput label="lead_raw" value={manualFields.leadRaw} onChange={(value) => updateManualField("leadRaw", value)} placeholder="Đoạn dẫn gốc" />
                  <div className="md:col-span-2"><ManualTextarea label="body_excerpt_raw" value={manualFields.bodyExcerptRaw} onChange={(value) => updateManualField("bodyExcerptRaw", value)} placeholder="500-1000 ký tự đầu" /></div>
                  <ManualInput label="category_raw" value={manualFields.categoryRaw} onChange={(value) => updateManualField("categoryRaw", value)} placeholder="Chuyên mục gốc" />
                  <ManualInput label="subcategory_raw" value={manualFields.subcategoryRaw} onChange={(value) => updateManualField("subcategoryRaw", value)} placeholder="Chuyên mục con" />
                  <label className="grid gap-1 text-xs font-bold text-slate-500">project_category<select value={manualFields.projectCategory} onChange={(event) => updateManualField("projectCategory", event.target.value)} className="h-10 rounded-lg border border-input bg-white px-3 text-sm font-semibold text-slate-800 outline-none focus:ring-2 focus:ring-ring">{OFFICIAL_CATEGORIES.map((cat) => <option key={cat.code} value={cat.code}>{cat.code} - {cat.name}</option>)}</select></label>
                  <ManualInput label="publish_datetime_raw" value={manualFields.publishDatetimeRaw} onChange={(value) => updateManualField("publishDatetimeRaw", value)} placeholder="Ngày giờ gốc" />
                  <ManualInput label="publish_datetime_iso" value={manualFields.publishDatetimeIso} onChange={(value) => updateManualField("publishDatetimeIso", value)} placeholder="ISO 8601" />
                  <ManualInput label="thumbnail_url" value={manualFields.thumbnailUrl} onChange={(value) => updateManualField("thumbnailUrl", value)} placeholder="Ảnh chính hoặc og:image" />
                </div>

                <div className="grid gap-3">
                  <Card className="p-4">
                    <h3 className="text-sm font-black text-slate-950">Checklist</h3>
                    <div className="mt-3 grid gap-2 text-xs">
                      {validationErrors.length ? validationErrors.map((error) => <div key={error} className="rounded-xl bg-rose-50 px-3 py-2 font-semibold text-rose-700">{error}</div>) : <div className="rounded-xl bg-emerald-50 px-3 py-2 font-semibold text-emerald-700">Tất cả field chính đã sẵn sàng.</div>}
                    </div>
                  </Card>
                  <Card className="p-4">
                    <h3 className="text-sm font-black text-slate-950">Upload ảnh</h3>
                    <div className="mt-3 grid gap-2 text-xs font-semibold text-slate-500">
                      <input type="file" accept="image/*" onChange={handleImageChange} className="block w-full text-sm" />
                      <p>{imageMeta ? `${imageMeta.name} · ${imageMeta.width}×${imageMeta.height} · ${imageMeta.extension}` : "Chưa có file ảnh"}</p>
                    </div>
                  </Card>
                </div>
              </div>
            ) : null}

            {collectionView === "storage" ? (
              <div className="grid gap-4 xl:grid-cols-[minmax(0,.9fr)_minmax(0,1.1fr)]">
                <Card>
                  <CardHeader><CardTitle>Hệ thống sẽ đưa vào đâu?</CardTitle></CardHeader>
                  <CardContent className="grid gap-2">
                    {collectionStoreTargets.map((target) => <div key={target.name} className="grid gap-2 rounded-2xl bg-white p-3 shadow-sm ring-1 ring-slate-100 sm:grid-cols-[minmax(0,.65fr)_minmax(0,1fr)] sm:items-center"><span className="min-w-0"><b className="block truncate text-slate-950">{target.name}</b><small className="text-slate-500">{target.note}</small></span><code className="truncate rounded-lg bg-slate-50 px-2 py-1 text-[0.68rem] font-bold text-slate-600">{target.path}</code></div>)}
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader className="items-center"><CardTitle>Lưu vào kho dữ liệu</CardTitle><Badge className="bg-rose-50 text-primary">Khóa theo lô</Badge></CardHeader>
                  <CardContent className="grid gap-3">
                    <div className="grid gap-3 rounded-2xl bg-slate-50 p-3 md:grid-cols-3">
                      <div><span className="text-xs font-bold text-slate-500">Batch ID</span><b className="block truncate text-slate-950">{selectedBatch.id}</b></div>
                      <div><span className="text-xs font-bold text-slate-500">Raw target</span><b className="block text-slate-950">{selectedBatch.target}</b></div>
                      <div><span className="text-xs font-bold text-slate-500">Collector</span><b className="block text-slate-950">{selectedBatch.assignee}</b></div>
                    </div>
                    <Button onClick={handleSave} className="w-full">Đưa vào kho raw</Button>
                    <div className="grid gap-2">
                      <p className="text-xs font-bold uppercase tracking-wide text-slate-400">Đã lưu gần đây</p>
                      {savedSamples.map((sample) => <div key={sample.rawId} className="grid gap-2 rounded-xl border border-slate-100 px-3 py-2 text-xs sm:grid-cols-[minmax(0,.9fr)_7rem_minmax(0,1fr)_7rem] sm:items-center"><b className="truncate text-slate-800">{sample.rawId}</b><span className="text-slate-500">{sample.source}</span><span className="truncate text-slate-500">{sample.files}</span><Badge className={sample.status === "Đã lưu" ? "bg-emerald-50 text-emerald-700" : sample.status === "Cần kiểm ảnh" ? "bg-violet-50 text-violet-700" : "bg-amber-50 text-amber-700"}>{sample.status}</Badge></div>)}
                    </div>
                  </CardContent>
                </Card>
              </div>
            ) : null}

            <div className="rounded-2xl bg-slate-50 p-3 text-sm text-slate-600">
              <b className="text-slate-950">{selectedBatch.id}</b>
              <span className="ml-2">· {saveMessage || `Source ${batchSource?.name ?? selectedBatch.sourceId} · local path ${localImagePath}`}</span>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>Trạng thái nhập</CardTitle></CardHeader>
          <CardContent className="grid gap-3">
            <div className="grid gap-2 rounded-2xl bg-white p-3 shadow-sm ring-1 ring-slate-100">
              <p className="text-xs font-bold uppercase tracking-wide text-slate-400">Nhãn kiểm tra</p>
              <div className="flex flex-wrap gap-2">{[sourceId, selectedProjectCategory, imageMeta?.status ?? "pending"].map((item) => <Badge key={item} className="bg-rose-50 text-primary">{item}</Badge>)}</div>
            </div>
            <div className="grid gap-2 rounded-2xl bg-white p-3 shadow-sm ring-1 ring-slate-100">
              <p className="text-xs font-bold uppercase tracking-wide text-slate-400">Validation summary</p>
              <p className="text-sm text-slate-600">{validationErrors.length ? `${validationErrors.length} lỗi cần xử lý trước khi lưu.` : "Không thấy lỗi bắt buộc, có thể lưu thử."}</p>
            </div>
            <div className="grid gap-2 rounded-2xl bg-white p-3 shadow-sm ring-1 ring-slate-100">
              <p className="text-xs font-bold uppercase tracking-wide text-slate-400">Manual mode</p>
              {manualOpen ? <p className="text-sm text-slate-600">Bật biểu mẫu thủ công để bổ sung field thiếu hoặc chỉnh metadata ảnh.</p> : <button onClick={handleManualOpen} className="rounded-2xl border border-dashed border-slate-200 bg-slate-50 p-4 text-left text-sm font-semibold text-slate-600 transition hover:border-rose-200 hover:bg-rose-50">Nếu hệ thống chưa lấy đủ headline, ngày hoặc ảnh, bấm để mở biểu mẫu thủ công.</button>}
            </div>
          </CardContent>
        </Card>
      </section>
    </>
  );
}

function createInitialCollectionFields(projectCategory: string, collectorId: string, crawlBatchId: string): CollectionManualFields {
  return {
    sourceId: "",
    sourceName: "",
    sourceDomain: "",
    articleUrl: "",
    canonicalUrl: "",
    headlineRaw: "",
    leadRaw: "",
    bodyExcerptRaw: "",
    bodyWordCount: "",
    categoryRaw: "",
    subcategoryRaw: "",
    projectCategory,
    publishDatetimeRaw: "",
    publishDatetimeIso: "",
    updatedDatetimeIso: "",
    timezone: "Asia/Ho_Chi_Minh",
    crawlDatetimeIso: "",
    authorRaw: "",
    articleType: "article",
    language: "vi",
    thumbnailUrl: "",
    imageAlt: "",
    imageCaption: "",
    imageCredit: "",
    articleHttpStatus: "",
    pageStatus: "valid",
    paywallFlag: "false",
    sponsoredFlag: "false",
    collectorId,
    crawlBatchId,
    collectionNote: "",
    imageUrl: "",
    imageExtension: "",
    mimeType: "",
    imageWidth: "",
    imageHeight: "",
    fileSizeBytes: "",
    sha256: "",
    downloadStatus: "",
    isMainImage: "true",
    isPlaceholder: "false",
    imageNote: "",
    requestedUrl: "",
    finalUrl: "",
    requestDatetime: "",
    crawlHttpStatus: "",
    retryCount: "0",
    contentType: "text/html",
    elapsedMs: "",
    errorType: "",
    errorMessage: "",
    crawlerVersion: "firecrawl-adapter-v0.1"
  };
}

function toCollectionManualValues(values: Record<string, unknown>) {
  const picked: Partial<CollectionManualFields> = {};
  for (const key of collectionFieldKeys) {
    const value = values[key] ?? values[collectionCsvFieldMap[key]?.csv];
    if (typeof value === "string" && value.trim()) picked[key] = value.trim() as never;
    if (typeof value === "number" && Number.isFinite(value)) picked[key] = String(value) as never;
  }
  return picked;
}

function omitCollectionFixedValues(values: Partial<CollectionManualFields>) {
  const editable: Partial<CollectionManualFields> = {};
  for (const [key, value] of Object.entries(values) as Array<[keyof CollectionManualFields, string | undefined]>) {
    if (!collectionFixedFieldSet.has(key) && value) editable[key] = value as never;
  }
  return editable;
}

function createCollectionSequenceMap(batches: CollectionBatch[]) {
  return Object.fromEntries(batches.map((batch) => [batch.id, batch.nextSequence]));
}

function mergeCollectionSequenceMap(current: Record<string, number>, batches: CollectionBatch[]) {
  const next = { ...current };
  for (const batch of batches) {
    const currentValue = Number(next[batch.id]);
    next[batch.id] = Number.isFinite(currentValue) ? Math.max(currentValue, batch.nextSequence) : batch.nextSequence;
  }
  return next;
}

function createSuggestedCollectionBatches(sources: CollectionSource[], categories: CollectionCategory[], assigneeCodes: string[] = collectionMembers.map((member) => member.code)) {
  const sourceList = sources.length ? sources : ACTIVE_COLLECTION_SOURCES.map((source) => ({ id: source.id, name: source.name, domain: source.domain, finalTarget: source.finalTarget, isActive: true }));
  const categoryList = categories.length ? categories : OFFICIAL_CATEGORIES.map((category) => ({ code: category.code, name: category.name, note: category.note, isActive: true }));
  const activeAssignees = assigneeCodes.length ? assigneeCodes : ["C01"];
  return sourceList.slice(0, 4).map((source, index) => {
    const category = categoryList[index % Math.max(categoryList.length, 1)]?.code ?? "NEWS_SOCIETY";
    const month = `2025-${String(8 + index).padStart(2, "0")}`;
    return {
      id: `COL_${source.id}_${month.replace("-", "")}_${category}_B01`,
      sourceId: source.id,
      month,
      category,
      target: 25,
      nextSequence: 1,
      assignee: activeAssignees[index % activeAssignees.length],
      status: "SUGGESTED",
      collected: 0
    } satisfies CollectionBatch;
  });
}

function getCollectionBatchCollected(batch: CollectionBatch) {
  return Math.max(0, Number(batch.collected ?? 0));
}

function createCollectionBalanceSummary(batches: CollectionBatch[], sources: CollectionSource[], categories: CollectionCategory[]) {
  const sourceNames = new Map(sources.map((source) => [source.id, source.name]));
  const categoryNames = new Map(categories.map((category) => [category.code, category.name]));
  const sourceGroups = new Map<string, CollectionBalanceItem>();
  const categoryGroups = new Map<string, CollectionBalanceItem>();
  const monthGroups = new Map<string, CollectionBalanceItem>();

  const addToGroup = (groups: Map<string, CollectionBalanceItem>, key: string, label: string, batch: CollectionBatch) => {
    const current = groups.get(key) ?? { key, label, target: 0, collected: 0, batches: 0 };
    current.target += batch.target;
    current.collected += Math.min(batch.target, getCollectionBatchCollected(batch));
    current.batches += 1;
    groups.set(key, current);
  };

  for (const batch of batches) {
    addToGroup(sourceGroups, batch.sourceId, `${batch.sourceId} · ${sourceNames.get(batch.sourceId) ?? "Nguồn"}`, batch);
    addToGroup(categoryGroups, batch.category, `${batch.category} · ${categoryNames.get(batch.category) ?? "Category"}`, batch);
    addToGroup(monthGroups, batch.month, batch.month, batch);
  }

  const sourceItems = sources.map((source) => sourceGroups.get(source.id) ?? { key: source.id, label: `${source.id} · ${source.name}`, target: 0, collected: 0, batches: 0 });
  const categoryItems = categories.map((category) => categoryGroups.get(category.code) ?? { key: category.code, label: `${category.code} · ${category.name}`, target: 0, collected: 0, batches: 0 });
  const sortByMonth = (items: CollectionBalanceItem[]) => items.sort((a, b) => a.key.localeCompare(b.key));

  return {
    batchCount: batches.length,
    totalTarget: batches.reduce((sum, batch) => sum + batch.target, 0),
    totalCollected: batches.reduce((sum, batch) => sum + Math.min(batch.target, getCollectionBatchCollected(batch)), 0),
    sources: sourceItems,
    categories: categoryItems,
    months: sortByMonth([...monthGroups.values()]).slice(0, 4)
  };
}

function buildCollectionRows({ manualFields, rawIdPreview, imageFileName, htmlFileName, localImagePath, requestId, selectedBatch, detectedSource, normalizedUrl, sources }: { manualFields: CollectionManualFields; rawIdPreview: string; imageFileName: string; htmlFileName: string; localImagePath: string; requestId: string; selectedBatch: CollectionBatch; detectedSource?: CollectionSource; normalizedUrl: string; sources: CollectionSource[] }): CollectionRows {
  const source = detectedSource ?? sources.find((item) => item.id === selectedBatch.sourceId);
  const articleUrl = manualFields.articleUrl || normalizedUrl;
  const canonicalUrl = manualFields.canonicalUrl || articleUrl;
  const imageUrl = manualFields.imageUrl || manualFields.thumbnailUrl;
  return {
    articlesRaw: {
      raw_id: rawIdPreview,
      source_id: manualFields.sourceId || source?.id || selectedBatch.sourceId,
      source_name: manualFields.sourceName || source?.name || "",
      source_domain: manualFields.sourceDomain || source?.domain || "",
      article_url: articleUrl,
      canonical_url: canonicalUrl,
      headline_raw: manualFields.headlineRaw,
      lead_raw: manualFields.leadRaw,
      body_excerpt_raw: manualFields.bodyExcerptRaw,
      body_word_count: manualFields.bodyWordCount || countWords(manualFields.bodyExcerptRaw),
      category_raw: manualFields.categoryRaw,
      subcategory_raw: manualFields.subcategoryRaw,
      project_category: manualFields.projectCategory || selectedBatch.category,
      publish_datetime_raw: manualFields.publishDatetimeRaw,
      publish_datetime_iso: manualFields.publishDatetimeIso,
      updated_datetime_iso: manualFields.updatedDatetimeIso,
      timezone: manualFields.timezone,
      crawl_datetime_iso: manualFields.crawlDatetimeIso,
      author_raw: manualFields.authorRaw,
      article_type: manualFields.articleType,
      language: manualFields.language,
      thumbnail_url: manualFields.thumbnailUrl || imageUrl,
      image_file_name: imageFileName,
      image_alt: manualFields.imageAlt,
      image_caption: manualFields.imageCaption,
      image_credit: manualFields.imageCredit,
      html_file_name: htmlFileName,
      http_status: manualFields.articleHttpStatus || manualFields.crawlHttpStatus,
      page_status: manualFields.pageStatus,
      paywall_flag: manualFields.paywallFlag,
      sponsored_flag: manualFields.sponsoredFlag,
      collector_id: manualFields.collectorId,
      crawl_batch_id: manualFields.crawlBatchId || selectedBatch.id,
      collection_note: manualFields.collectionNote
    },
    imageManifest: {
      raw_id: rawIdPreview,
      image_url: imageUrl,
      local_image_path: localImagePath,
      image_extension: normalizeImageExtension(manualFields.imageExtension || imageFileName.split(".").pop() || "jpg"),
      mime_type: manualFields.mimeType,
      image_width: manualFields.imageWidth,
      image_height: manualFields.imageHeight,
      file_size_bytes: manualFields.fileSizeBytes,
      sha256: manualFields.sha256,
      download_status: manualFields.downloadStatus,
      is_main_image: manualFields.isMainImage,
      is_placeholder: manualFields.isPlaceholder,
      image_note: manualFields.imageNote
    },
    crawlLog: {
      request_id: requestId,
      raw_id: rawIdPreview,
      requested_url: manualFields.requestedUrl || articleUrl,
      final_url: manualFields.finalUrl || canonicalUrl,
      request_datetime: manualFields.requestDatetime || manualFields.crawlDatetimeIso,
      http_status: manualFields.crawlHttpStatus || manualFields.articleHttpStatus,
      retry_count: manualFields.retryCount,
      content_type: manualFields.contentType,
      elapsed_ms: manualFields.elapsedMs,
      error_type: manualFields.errorType,
      error_message: manualFields.errorMessage,
      crawler_version: manualFields.crawlerVersion
    }
  };
}

function getCollectionValidationErrorsV2({ normalizedUrl, detectedSourceId, selectedBatchSourceId, rows, savedSamples, categories }: { normalizedUrl: string; detectedSourceId?: string; selectedBatchSourceId: string; rows: CollectionRows; savedSamples: Array<{ canonicalUrl?: string; rawId: string }>; categories: CollectionCategory[] }) {
  const errors: string[] = [];
  const article = rows.articlesRaw;
  const image = rows.imageManifest;
  const log = rows.crawlLog;
  if (!article.raw_id) errors.push("Thiếu raw_id.");
  if (!normalizedUrl) errors.push("URL bài viết chưa hợp lệ.");
  if (normalizedUrl) {
    const parsed = new URL(normalizedUrl);
    if (parsed.pathname === "" || parsed.pathname === "/") errors.push("Không được lưu trang chủ; cần URL bài viết riêng.");
    if (/\/(tag|tags|search|tim-kiem|category|chuyen-muc)(\/|$)/i.test(parsed.pathname)) errors.push("Không được lưu trang tag, tìm kiếm hoặc category.");
  }
  if (!detectedSourceId) errors.push("Domain chưa thuộc danh mục nguồn đã duyệt.");
  if (detectedSourceId && detectedSourceId !== selectedBatchSourceId) errors.push("URL không thuộc source của lô đang chọn; hãy đổi lô hoặc đổi URL.");
  if (!article.canonical_url) errors.push("Thiếu canonical_url.");
  if (article.canonical_url && savedSamples.some((sample) => sample.canonicalUrl === article.canonical_url)) errors.push("canonical_url bị trùng trong lô lưu gần đây.");
  if (!article.headline_raw.trim()) errors.push("Thiếu headline_raw.");
  if (!article.lead_raw.trim()) errors.push("Thiếu lead_raw.");
  if (!article.body_excerpt_raw.trim()) errors.push("Thiếu body_excerpt_raw.");
  if (!article.category_raw.trim()) errors.push("Thiếu category_raw.");
  if (!OFFICIAL_CATEGORIES.some((category) => category.code === article.project_category)) errors.push("project_category chưa thuộc danh mục chuẩn.");
  if (!article.publish_datetime_iso) {
    errors.push("Thiếu publish_datetime_iso.");
  } else {
    const publishTime = Date.parse(article.publish_datetime_iso);
    if (Number.isNaN(publishTime)) errors.push("publish_datetime_iso không phải ngày ISO hợp lệ.");
    if (!Number.isNaN(publishTime) && (publishTime < collectionPublishStart || publishTime > collectionPublishEnd)) errors.push("publish_datetime_iso ngoài khoảng 01/08/2025–31/07/2026.");
  }
  if (!article.html_file_name) errors.push("Thiếu html_file_name để lưu HTML gốc.");
  if (!image.image_url.trim()) errors.push("Thiếu image_url gốc trong image_manifest.csv.");
  if (!image.local_image_path.trim()) errors.push("Thiếu local_image_path.");
  if (!image.download_status.trim()) errors.push("Thiếu download_status của ảnh.");
  if (image.download_status === "failed") errors.push("Ảnh đang failed; cần tải lại hoặc ghi rõ lý do loại.");
  if (image.image_extension && !["jpg", "jpeg", "png", "webp", "avif"].includes(image.image_extension)) errors.push("Ảnh phải có định dạng jpg, jpeg, png, webp hoặc avif.");
  if (!log.request_id || !log.requested_url || !log.request_datetime) errors.push("crawl_log.csv thiếu request_id, requested_url hoặc request_datetime.");
  return errors;
}

function CollectionFieldLabel({ label, autoFilled }: { label: string; autoFilled?: boolean }) {
  return <span className="flex flex-wrap items-center gap-2">{label}{autoFilled ? <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[0.65rem] font-black text-emerald-700">hệ thống tự điền</span> : null}</span>;
}

function CollectionFieldGroups({ groups, manualFields, updateManualField, categories, autoFilledFields = [], disabledFields = [] }: { groups: Array<{ title: string; hint: string; fields: CollectionField[] }>; manualFields: CollectionManualFields; updateManualField: (field: keyof CollectionManualFields, value: string) => void; categories: CollectionCategory[]; autoFilledFields?: Array<keyof CollectionManualFields>; disabledFields?: ReadonlyArray<keyof CollectionManualFields> }) {
  const disabledSet = new Set(disabledFields);
  return <div className="grid gap-3">{groups.map((group) => <Card key={group.title} className="p-4"><div className="mb-3 flex flex-wrap items-start justify-between gap-2"><div><h3 className="text-sm font-black text-slate-950">{group.title}</h3><p className="mt-1 text-xs font-semibold text-slate-500">{group.hint}</p></div><Badge className="bg-slate-100 text-slate-600">Field cố định bị khóa</Badge></div><div className="grid gap-3 md:grid-cols-2">{group.fields.map((field) => <CollectionFieldControl key={field.key} field={field} value={manualFields[field.key]} onChange={(value) => updateManualField(field.key, value)} categories={categories} autoFilled={autoFilledFields.includes(field.key)} disabled={disabledSet.has(field.key)} />)}</div></Card>)}</div>;
}

function CollectionFieldControl({ field, value, onChange, categories, autoFilled, disabled }: { field: CollectionField; value: string; onChange: (value: string) => void; categories: CollectionCategory[]; autoFilled?: boolean; disabled?: boolean }) {
  const label = <span className="flex flex-wrap items-center gap-2"><CollectionFieldLabel label={field.label} autoFilled={autoFilled} />{disabled ? <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[0.65rem] font-black text-slate-500">Cố định</span> : null}</span>;
  const controlClassName = cn("h-10 bg-white text-sm font-semibold text-slate-800", disabled && "cursor-not-allowed bg-slate-100 text-slate-500");
  if (field.key === "projectCategory") {
    return <label className="grid gap-1 text-xs font-bold text-slate-500">{label}<select value={value} onChange={(event) => onChange(event.target.value)} disabled={disabled} className={cn("h-10 rounded-lg border border-input bg-white px-3 text-sm font-semibold text-slate-800 outline-none focus:ring-2 focus:ring-ring", disabled && "cursor-not-allowed bg-slate-100 text-slate-500")}><option value="">Chọn category chuẩn</option>{categories.map((cat) => <option key={cat.code} value={cat.code}>{cat.code} - {cat.name}</option>)}</select></label>;
  }
  if (field.textarea) return <label className="grid gap-1 text-xs font-bold text-slate-500 md:col-span-2">{label}<textarea value={value} onChange={(event) => onChange(event.target.value)} disabled={disabled} placeholder={field.placeholder} className={cn("min-h-24 rounded-lg border border-input bg-white px-3 py-2 text-sm font-semibold text-slate-800 outline-none focus:ring-2 focus:ring-ring", disabled && "cursor-not-allowed bg-slate-100 text-slate-500")} /></label>;
  return <label className="grid gap-1 text-xs font-bold text-slate-500">{label}<Input value={value} onChange={(event) => onChange(event.target.value)} disabled={disabled} placeholder={field.placeholder} className={controlClassName} /></label>;
}
function CollectionMetric({ label, value, note }: { label: string; value: string; note: string }) {
  return <div className="rounded-2xl bg-white p-3 shadow-sm ring-1 ring-slate-100"><p className="text-xs font-bold uppercase tracking-wide text-slate-400">{label}</p><b className="mt-2 block truncate text-slate-950">{value}</b><p className="mt-1 truncate text-xs text-slate-500">{note}</p></div>;
}

function EditableSavedRawField({ label, value, onChange, wide, textarea }: { label: string; value?: string; onChange: (value: string) => void; wide?: boolean; textarea?: boolean }) {
  return <label className={cn("grid gap-1 text-xs font-bold text-slate-500", wide && "md:col-span-2")}><span className="uppercase tracking-wide">{label}</span>{textarea ? <textarea value={value ?? ""} onChange={(event) => onChange(event.target.value)} className="min-h-24 rounded-lg border border-input bg-white px-3 py-2 text-sm font-semibold text-slate-800 outline-none focus:ring-2 focus:ring-ring" /> : <Input value={value ?? ""} onChange={(event) => onChange(event.target.value)} className="h-10 bg-white text-sm font-semibold text-slate-800" />}</label>;
}

function ReadonlyRawField({ label, value, wide }: { label: string; value?: string | number | null; wide?: boolean }) {
  const displayValue = value === null || value === undefined || value === "" ? "--" : String(value);
  return <div className={cn("rounded-xl bg-white p-3 ring-1 ring-slate-100", wide && "md:col-span-2")}><p className="text-xs font-black uppercase tracking-wide text-slate-400">{label}</p><p className="mt-1 break-all text-sm font-bold text-slate-900">{displayValue}</p></div>;
}

function ReadonlyRawLink({ label, value }: { label: string; value?: string | null }) {
  return <div className="rounded-xl bg-white p-3 ring-1 ring-slate-100"><p className="text-xs font-black uppercase tracking-wide text-slate-400">{label}</p>{value ? <a href={value} target="_blank" rel="noreferrer" className="mt-1 block break-all text-sm font-bold text-sky-700">{value}</a> : <p className="mt-1 text-sm font-bold text-slate-900">--</p>}</div>;
}

function CollectionBalanceList({ title, items }: { title: string; items: CollectionBalanceItem[] }) {
  return <div className="mt-2 grid gap-2 rounded-xl bg-slate-50 p-3"><div className="flex items-center justify-between text-xs font-bold text-slate-500"><span>{title}</span><span>{items.length} nhóm</span></div>{items.length ? items.map((item) => <div key={item.key} className="grid gap-1"><div className="flex items-center justify-between gap-2 text-xs"><b className="truncate text-slate-800">{item.label}</b><span className="shrink-0 text-slate-500">{item.collected}/{item.target}</span></div><Progress value={item.target > 0 ? Math.min(100, Math.round((item.collected / item.target) * 100)) : 0} className="h-1.5" indicatorClassName="bg-sky-500" /></div>) : <p className="text-xs font-semibold text-slate-500">Chưa có batch đang mở.</p>}</div>;
}

function CollectionBalanceChart({ title, items }: { title: string; items: CollectionBalanceItem[] }) {
  const maxValue = Math.max(1, ...items.map((item) => Math.max(item.target, item.collected)));
  return <div className="mt-2 rounded-xl bg-slate-50 p-3"><div className="flex items-center justify-between text-xs font-bold text-slate-500"><span>{title}</span><span>{items.length} {"cột"}</span></div><div className="mt-3 grid min-h-40 grid-cols-5 items-end gap-2 md:grid-cols-10">{items.map((item) => { const height = Math.max(8, Math.round((Math.max(item.collected, item.target) / maxValue) * 112)); const fillHeight = item.target > 0 ? Math.max(4, Math.round((item.collected / item.target) * height)) : 4; const shortLabel = item.label.split(" · ").pop() || item.key; return <div key={item.key} className="grid justify-items-center gap-1"><div className="flex h-32 w-full max-w-8 items-end rounded-t-xl bg-white ring-1 ring-slate-100"><div className="w-full rounded-t-xl bg-sky-500" style={{ height: `${fillHeight}px` }} /></div><b className="max-w-16 truncate text-[0.62rem] text-slate-700" title={item.label}>{shortLabel}</b><span className="text-[0.6rem] font-bold text-slate-400">{item.collected}/{item.target}</span></div>; })}</div></div>; 
}

function AiExtractionStatus({ seconds }: { seconds: number }) {
  const stage = seconds < 8 ? "Đang tải bài báo" : seconds < 48 ? "DeepSeek đang đọc và trích xuất" : "Đang chờ DeepSeek hoàn tất";
  const percent = Math.min(95, Math.max(12, Math.round((seconds / 60) * 100)));
  return <Card className="border-sky-100 bg-sky-50/70 p-4 shadow-none">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h3 className="text-sm font-black text-sky-900">Trích xuất AI đang hoạt động</h3>
        <p className="mt-1 text-xs font-semibold text-sky-700">{stage} · {seconds}s</p>
      </div>
      <Badge className="animate-pulse bg-white text-sky-700">AI running</Badge>
    </div>
    <Progress value={percent} className="mt-3 h-2 bg-white" indicatorClassName="bg-sky-500" />
    <p className="mt-2 text-xs font-semibold text-slate-500">Một số bài dài hoặc trang báo chặn đọc sẽ lâu hơn bình thường. Cứ để tab mở, hệ thống sẽ tự trả kết quả hoặc báo cần nhập tay.</p>
  </Card>;
}
function ExtractionNoticeCard({ notice, groups }: { notice: ExtractionNotice; groups: Record<string, string[]> }) {
  const total = Object.values(groups).reduce((sum, fields) => sum + fields.length, 0);
  const succeeded = notice.aiSuccess && total > 0;
  const providerText = notice.provider === "deepseek" ? "DeepSeek" : notice.mode;
  return <Card className={cn("p-4", succeeded ? "border-emerald-100 bg-emerald-50/70" : "border-amber-200 bg-amber-50/80")}><div className="flex flex-wrap items-start justify-between gap-3"><div><h3 className={cn("text-sm font-black", succeeded ? "text-emerald-800" : "text-amber-900")}>{succeeded ? `AI đã điền ${total} trường nội dung` : "AI chưa điền được nội dung bài"}</h3><p className={cn("mt-1 text-xs font-semibold", succeeded ? "text-emerald-700" : "text-amber-800")}>{succeeded ? `Nguồn: ${providerText}${notice.cacheHit ? " · dùng kết quả đã có" : ""} · ${notice.elapsedMs} ms. Bạn vẫn cần kiểm tra lại trước khi lưu.` : `Hệ thống chỉ giữ ${notice.technicalFilledFields.length} trường kỹ thuật an toàn như URL, thời gian và trạng thái request; các ô nội dung cần thử lại hoặc nhập tay.`}</p></div><Badge className={cn("bg-white", succeeded ? "text-emerald-700" : "text-amber-800")}>{succeeded ? "AI thành công" : "Cần kiểm tra"}</Badge></div>{succeeded ? <div className="mt-3 grid gap-2 md:grid-cols-3">{Object.entries(groups).map(([file, fields]) => <div key={file} className="rounded-xl bg-white/80 p-3"><b className="text-xs text-slate-900">{file}</b><p className="mt-1 text-[0.7rem] font-semibold leading-5 text-slate-500">{fields.length ? fields.join(", ") : "Chưa điền"}</p></div>)}</div> : null}{notice.warnings.length ? <div className="mt-3 grid gap-2">{notice.warnings.map((warning) => <p key={warning} className="rounded-xl bg-white/80 px-3 py-2 text-xs font-semibold text-amber-800 ring-1 ring-amber-100">{warning}</p>)}</div> : null}</Card>;
}

function CollectionCsvPreview({ title, row }: { title: string; row: Record<string, string> }) {
  return <Card className="p-4"><h3 className="text-sm font-black text-slate-950">{title}</h3><div className="mt-3 max-h-64 overflow-auto rounded-2xl bg-slate-950 p-3 text-[0.68rem] font-semibold text-slate-100"><div className="grid gap-1">{Object.entries(row).map(([field, value]) => <div key={field} className="grid grid-cols-[9.5rem_minmax(0,1fr)] gap-2"><span className="text-slate-400">{field}</span><span className="truncate">{value || "—"}</span></div>)}</div></div></Card>;
}

function groupExtractionFields(fields: string[]) {
  const groups: Record<string, string[]> = { "articles_raw.csv": [], "image_manifest.csv": [], "crawl_log.csv": [] };
  for (const field of fields) {
    const key = field as keyof CollectionManualFields;
    const map = collectionCsvFieldMap[key];
    if (map) groups[map.file].push(map.csv);
  }
  return groups;
}

function normalizeImageExtension(value: string) {
  const normalized = value.toLowerCase().replace(/^\./, "");
  return normalized === "jpeg" ? "jpg" : normalized || "jpg";
}

function countWords(value: string) {
  return value.trim() ? String(value.trim().split(/\s+/).filter(Boolean).length) : "";
}

async function sha256File(file: File) {
  const buffer = await file.arrayBuffer();
  const hash = await crypto.subtle.digest("SHA-256", buffer);
  return Array.from(new Uint8Array(hash)).map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function fileToBase64(file: File) {
  const buffer = await file.arrayBuffer();
  let binary = "";
  const bytes = new Uint8Array(buffer);
  for (let index = 0; index < bytes.byteLength; index += 1) binary += String.fromCharCode(bytes[index]);
  return btoa(binary);
}

function ManualInput({ label, value, onChange, placeholder, type = "text" }: { label: string; value: string; onChange: (value: string) => void; placeholder?: string; type?: string }) {
  return <label className="grid gap-1 text-xs font-bold text-slate-500">{label}<Input type={type} value={value} onChange={(event) => onChange(event.target.value)} placeholder={placeholder} className="h-10 bg-white text-sm font-semibold text-slate-800" /></label>;
}

function ManualTextarea({ label, value, onChange, placeholder, minRows = 4 }: { label: string; value: string; onChange: (value: string) => void; placeholder?: string; minRows?: number }) {
  return <label className="grid gap-1 text-xs font-bold text-slate-500">{label}<textarea value={value} onChange={(event) => onChange(event.target.value)} placeholder={placeholder} rows={minRows} className="min-h-24 rounded-lg border border-input bg-white px-3 py-2 text-sm font-semibold leading-6 text-slate-800 outline-none focus:ring-2 focus:ring-ring" /></label>;
}

function normalizeArticleUrl(value: string) {
  try {
    const url = new URL(value.trim());
    url.hash = "";
    return url.toString().replace(/\/$/, "");
  } catch {
    return "";
  }
}

function sourceArticleSearchUrl(domain: string, month: string, categoryLabel: string) {
  const [year, monthNumber] = month.split("-").map(Number);
  const nextMonth = new Date(Date.UTC(year, monthNumber, 1));
  const before = `${nextMonth.getUTCFullYear()}-${String(nextMonth.getUTCMonth() + 1).padStart(2, "0")}-01`;
  const query = `site:${domain} after:${month}-01 before:${before} ${categoryLabel}`;
  return `https://www.google.com/search?q=${encodeURIComponent(query)}`;
}

function formatCollectionRawId(sourceId: string, month: string, sequence: number) {
  return "VCS_" + sourceId + "_" + month.replace("-", "") + "_" + String(sequence).padStart(5, "0");
}

function parseCollectionRawSequence(rawId: string) {
  const match = String(rawId).match(/_(\d{5})$/);
  return match ? Number(match[1]) : null;
}

function formatCollectionBatchPreview(sourceId: string, month: string, category: string) {
  return `COL_${sourceId || "SRC"}_${(month || "YYYY-MM").replace("-", "")}_${category || "CATEGORY"}_Bxx`;
}

function getCollectionValidationErrors({ normalizedUrl, detectedSourceId, selectedBatchSourceId, selectedProjectCategory, manualFields, imageMeta }: { normalizedUrl: string; detectedSourceId?: string; selectedBatchSourceId: string; selectedProjectCategory: string; manualFields: { headlineRaw: string; leadRaw: string; bodyExcerptRaw: string; categoryRaw: string; subcategoryRaw: string; projectCategory: string; publishDatetimeRaw: string; publishDatetimeIso: string; thumbnailUrl: string; downloadStatus: string }; imageMeta: { status: "success" | "review" | "failed"; extension: string; width: number; height: number; size: number; type: string } | null }) {
  const errors: string[] = [];
  if (!normalizedUrl) errors.push("URL bài viết chưa hợp lệ.");
  if (normalizedUrl) {
    const parsed = new URL(normalizedUrl);
    if (parsed.pathname === "" || parsed.pathname === "/") errors.push("Không được lưu trang chủ; cần URL bài viết riêng.");
    if (/\/(tag|tags|search|tim-kiem|category|chuyen-muc)(\/|$)/i.test(parsed.pathname)) errors.push("Không được lưu trang tag, tìm kiếm hoặc category.");
  }
  if (!detectedSourceId) errors.push("Domain chưa thuộc danh mục nguồn đã duyệt.");
  if (detectedSourceId && detectedSourceId !== selectedBatchSourceId) errors.push("URL không thuộc source của lô đang chọn; hãy đổi lô hoặc đổi URL.");
  if (!manualFields.headlineRaw.trim()) errors.push("Thiếu headline_raw.");
  if (!manualFields.leadRaw.trim()) errors.push("Thiếu lead_raw.");
  if (!manualFields.bodyExcerptRaw.trim()) errors.push("Thiếu body_excerpt_raw.");
  if (!manualFields.categoryRaw.trim()) errors.push("Thiếu category_raw.");
  if (!selectedProjectCategory) errors.push("Thiếu project_category chuẩn.");
  if (!manualFields.publishDatetimeIso) errors.push("Thiếu publish_datetime_iso.");
  if (!manualFields.thumbnailUrl.trim()) errors.push("Thiếu thumbnail_url hoặc image_url gốc.");
  if (!imageMeta) errors.push("Chưa upload ảnh chính cho image_manifest.csv.");
  if (imageMeta?.status === "failed") errors.push("Ảnh upload không hợp lệ hoặc không mở được.");
  if (imageMeta && !["jpg", "jpeg", "png", "webp"].includes(imageMeta.extension)) errors.push("Ảnh phải có định dạng jpg, jpeg, png hoặc webp.");
  return errors;
}

function ProcessingPanel({ accessToken, profile, activeMember }: { accessToken?: string; profile?: AuthProfile; activeMember?: ProjectMember | null }) {
  const processingMember = activeMember?.team === "Processing" ? activeMember : processingMembers.find((member) => profile?.full_name?.startsWith(member.code));
  const isProcessingMemberView = profile?.role === "PROCESSING_MEMBER";
  type ProcessingAssignment = { id: string; processingRunId?: string; runCode?: string | null; rawBatch: string; collectionBatchId?: string | null; projectBatchId?: string | null; projectBatchCode?: string | null; projectBatchTitle?: string | null; projectBatchTarget?: number | null; projectBatchStatus?: string | null; projectBatchDeadline?: string | null; handoffType?: string | null; runSequence?: number | null; rawSnapshotId?: string | null; assignee: string; collector?: string; input: number; valid: number; review: number; rejected: number; status: string; source: string; sourceActive?: boolean; sourceSuspendedReason?: string | null; month: string; category: string; target?: number };
  type ProcessorStat = { code: string; name: string; assigned: number; processing: number; heldBatches: number; heldRaw: number; submitted: number; valid: number; review: number; rejected: number; processed: number };
  type ProcessingRecord = { raw: Record<string, string | number | null>; image: Record<string, string | number | null> | null; processed: Record<string, string | number | null> | null };
  type ProcessingDraft = { headlineAnnotation: string; leadClean: string; bodyExcerptClean: string; projectCategory: string; overallStatus: "VALID" | "REVIEW" | "REJECTED"; textQualityStatus: "PASS" | "REVIEW" | "REJECT"; imageQualityStatus: "PASS" | "REVIEW" | "REJECT"; metadataQualityStatus: "PASS" | "REVIEW" | "REJECT"; duplicateStatus: "UNIQUE" | "REVIEW" | "DUPLICATE"; rejectionReason: string; processingNote: string };
  type ProcessingPhase = "intake" | "schema" | "text-metadata" | "image" | "dedup-event" | "review";
  type ProcessingView = "list" | "group-info" | "runs" | "batch-info" | "detail" | "work";
  type ProcessingExportKind = "raw" | "image" | "checklist" | "processed" | "annotation-ready" | "mapping" | "summary" | "statistics" | "rejection" | "dedup" | "image-report" | "event-clusters" | "duplicate-clusters";
  type ProcessingDriveOutput = { id?: string; name?: string; webViewLink?: string; mimeType?: string };

  const [processingAssignments, setProcessingAssignments] = useState<ProcessingAssignment[]>([]);
  const [activeProcessors, setActiveProcessors] = useState<ProjectMember[]>(processingMembers.filter((member) => member.availability === "Đang hoạt động"));
  const [processorStats, setProcessorStats] = useState<ProcessorStat[]>([]);
  const [isProcessingLoading, setIsProcessingLoading] = useState(false);
  const [processingLoadMessage, setProcessingLoadMessage] = useState("Đang tải batch xử lý...");
  const [processingAssignee, setProcessingAssignee] = useState(processingMember?.code ?? "P01");
  const [selectedAssignmentId, setSelectedAssignmentId] = useState("");
  const [selectedProcessingParentId, setSelectedProcessingParentId] = useState("");
  const [processingBatchFilter, setProcessingBatchFilter] = useState("all");
  const [processingSortMode, setProcessingSortMode] = useState<"priority" | "recent" | "completed" | "progress">("priority");
  const [processingView, setProcessingView] = useState<ProcessingView>("list");
  const [processingRecords, setProcessingRecords] = useState<ProcessingRecord[]>([]);
  const [processingRecordDrafts, setProcessingRecordDrafts] = useState<Record<string, ProcessingDraft>>({});
  const [selectedProcessingRawId, setSelectedProcessingRawId] = useState("");
  const [isProcessingRecordsLoading, setIsProcessingRecordsLoading] = useState(false);
  const [processingPhase, setProcessingPhase] = useState<ProcessingPhase>("intake");
  const [processingMessage, setProcessingMessage] = useState("");
  const [processingSaveState, setProcessingSaveState] = useState<Record<string, "saving" | "saved" | "error">>({});
  const [processingPostSaveAction, setProcessingPostSaveAction] = useState<{ savedRawId: string; nextRawId: string } | null>(null);
  const [processingDriveOutputs, setProcessingDriveOutputs] = useState<ProcessingDriveOutput[]>([]);

  function groupProcessingAssignments(items: ProcessingAssignment[]) {
    const groups = new Map<string, ProcessingAssignment[]>();
    for (const item of items) {
      const groupId = item.projectBatchCode || item.projectBatchId || item.collectionBatchId || item.rawBatch;
      groups.set(groupId, [...(groups.get(groupId) ?? []), item]);
    }
    return Array.from(groups.entries()).map(([id, assignments]) => {
      const input = assignments.reduce((sum, item) => sum + item.input, 0);
      const valid = assignments.reduce((sum, item) => sum + item.valid, 0);
      const review = assignments.reduce((sum, item) => sum + item.review, 0);
      const rejected = assignments.reduce((sum, item) => sum + item.rejected, 0);
      const done = valid + review + rejected;
      const categories = Array.from(new Set(assignments.map((item) => item.category).filter(Boolean)));
      const sources = Array.from(new Set(assignments.map((item) => item.source).filter(Boolean)));
      const months = Array.from(new Set(assignments.map((item) => item.month).filter(Boolean)));
      const collectors = Array.from(new Set(assignments.map((item) => item.collector).filter(Boolean)));
      const projectBatch = assignments.find((item) => item.projectBatchCode || item.projectBatchId);
      const locked = assignments.filter((item) => Boolean(item.assignee)).length;
      const submitted = assignments.filter((item) => item.status === "READY_FOR_ANNOTATION" || item.status === "PROCESSED").length;
      const processing = assignments.filter((item) => item.status === "PROCESSING" || item.status === "RUNNING").length;
      return {
        id,
        label: projectBatch?.projectBatchCode || id,
        title: projectBatch?.projectBatchTitle || "",
        target: projectBatch?.projectBatchTarget ?? input,
        deadline: projectBatch?.projectBatchDeadline || "",
        assignments,
        input,
        valid,
        review,
        rejected,
        done,
        progress: input > 0 ? Math.min(100, Math.round((done / input) * 100)) : 0,
        sources,
        months,
        categories,
        collectors,
        locked,
        unlocked: assignments.length - locked,
        processing,
        submitted
      };
    });
  }

  const baseVisibleAssignments = isProcessingMemberView && processingMember ? processingAssignments.filter((item) => item.assignee === processingMember.code || (!item.assignee && item.status === "READY")) : processingAssignments;
  function matchesProcessingFilter(item: ProcessingAssignment, filter: string) {
    if (filter === "unlocked") return !item.assignee && item.status === "READY";
    if (filter === "mine") return item.assignee === (processingMember?.code ?? processingAssignee);
    if (filter === "processing") return item.status === "PROCESSING" || item.status === "RUNNING";
    if (filter === "submitted") return item.status === "READY_FOR_ANNOTATION" || item.status === "PROCESSED";
    if (filter === "review") return item.status === "REVIEW" || item.review > 0;
    return true;
  }
  const processingFilterCounts = {
    all: baseVisibleAssignments.length,
    unlocked: baseVisibleAssignments.filter((item) => matchesProcessingFilter(item, "unlocked")).length,
    mine: baseVisibleAssignments.filter((item) => matchesProcessingFilter(item, "mine")).length,
    processing: baseVisibleAssignments.filter((item) => matchesProcessingFilter(item, "processing")).length,
    submitted: baseVisibleAssignments.filter((item) => matchesProcessingFilter(item, "submitted")).length,
    review: baseVisibleAssignments.filter((item) => matchesProcessingFilter(item, "review")).length
  };
  const visibleAssignments = baseVisibleAssignments.filter((item) => matchesProcessingFilter(item, processingBatchFilter));
  const processingBatchGroups = groupProcessingAssignments(visibleAssignments);
  const sortedProcessingBatchGroups = useMemo(() => {
    const statusRank = (group: (typeof processingBatchGroups)[number]) => {
      if (group.unlocked > 0) return 0;
      if (group.processing > 0 || group.done < group.input) return 1;
      if (group.input > 0 && group.done >= group.input) return 2;
      return 1;
    };
    return [...processingBatchGroups].sort((left, right) => {
      if (processingSortMode === "recent") {
        const deadlineTime = (group: typeof left) => {
          const deadlines = group.assignments.map((item) => Date.parse(item.projectBatchDeadline || "")).filter(Number.isFinite);
          return deadlines.length ? Math.min(...deadlines) : Number.MAX_SAFE_INTEGER;
        };
        return deadlineTime(left) - deadlineTime(right) || left.label.localeCompare(right.label);
      }
      if (processingSortMode === "completed") {
        const leftComplete = left.input > 0 && left.done >= left.input ? 1 : 0;
        const rightComplete = right.input > 0 && right.done >= right.input ? 1 : 0;
        return rightComplete - leftComplete || right.progress - left.progress || left.label.localeCompare(right.label);
      }
      if (processingSortMode === "progress") return right.progress - left.progress || left.label.localeCompare(right.label);
      return statusRank(left) - statusRank(right) || left.progress - right.progress || left.label.localeCompare(right.label);
    });
  }, [processingBatchGroups, processingSortMode]);
  const processingGroupStatus = (group: (typeof processingBatchGroups)[number]) => {
    if (group.unlocked > 0) return { label: `${group.unlocked} chưa nhận`, className: "bg-emerald-50 text-emerald-700" };
    if (group.input > 0 && group.done >= group.input) return { label: "Đã hoàn tất", className: "bg-slate-100 text-slate-600" };
    return { label: "Làm tiếp", className: "bg-blue-50 text-blue-700" };
  };
  const selectedProcessingGroup = processingBatchGroups.find((group) => group.id === selectedProcessingParentId) ?? sortedProcessingBatchGroups[0] ?? null;
  const selectedAssignment = visibleAssignments.find((item) => item.id === selectedAssignmentId) ?? selectedProcessingGroup?.assignments[0] ?? visibleAssignments[0] ?? null;
  const selectedProcessingRecord = processingRecords.find((record) => String(record.raw.raw_id) === selectedProcessingRawId) ?? null;
  const selectedRawId = selectedProcessingRecord ? String(selectedProcessingRecord.raw.raw_id) : "";
  const selectedDraft = selectedProcessingRecord ? (processingRecordDrafts[selectedRawId] ?? createProcessingDraft(selectedProcessingRecord)) : null;
  const assignmentDone = selectedAssignment ? selectedAssignment.valid + selectedAssignment.review + selectedAssignment.rejected : 0;
  const assignmentProgress = selectedAssignment && selectedAssignment.input > 0 ? Math.round((assignmentDone / selectedAssignment.input) * 100) : 0;
  const selectedAssignmentLockedByOther = Boolean(selectedAssignment?.assignee && selectedAssignment.assignee !== processingMember?.code);
  const selectedAssignmentSubmitted = Boolean(selectedAssignment && (selectedAssignment.status === "READY_FOR_ANNOTATION" || selectedAssignment.status === "PROCESSED"));
  const canEditSelectedProcessing = !selectedAssignmentSubmitted && (!isProcessingMemberView || !selectedAssignmentLockedByOther);
  const processingPhases: Array<{ id: ProcessingPhase; label: string; hint: string }> = [
    { id: "intake", label: "Tiếp nhận", hint: "Nhận snapshot raw, kiểm đủ metadata, ảnh, crawl log và quyền không sửa raw gốc." },
    { id: "schema", label: "Schema", hint: "Kiểm trường bắt buộc, kiểu dữ liệu, raw_id, URL, ngày và category." },
    { id: "text-metadata", label: "Text & metadata", hint: "Chuẩn hóa URL, category, ngày giờ, headline_annotation, headline_model và lead." },
    { id: "image", label: "Ảnh", hint: "Kiểm ảnh hợp lệ, placeholder, ảnh khớp bài, đường dẫn ảnh chuẩn hóa và hash." },
    { id: "dedup-event", label: "Trùng lặp & sự kiện", hint: "Kiểm exact/near duplicate, cụm trùng và event_cluster_id để tránh leakage." },
    { id: "review", label: "Review & nộp", hint: "Kết luận VALID/REVIEW/REJECTED, ghi decision log/report và bàn giao annotation-ready." }
  ];
  const requiredRawFields = ["raw_id", "source_id", "source_name", "source_domain", "article_url", "headline_raw", "category_raw", "project_category", "publish_datetime_iso", "thumbnail_url", "image_file_name", "collector_id", "crawl_batch_id"];
  const expectedReports = ["Processing_Summary", "Processing_Issue_Log", "Rejection_Report", "Image_Report", "Deduplication_Report", "Data_Statistics"];
  const blockedActions = ["Sửa raw gốc", "Đổi raw_id", "Gán nhãn clickbait", "Chia train/validation/test", "Xóa mẫu lỗi khỏi archive"];
  const qualityStatusOptions = [
    { value: "PASS", label: "PASS — phần đó đạt, không cần sửa thêm" },
    { value: "REVIEW", label: "REVIEW — cần kiểm tra thủ công trước khi đi tiếp" },
    { value: "REJECT", label: "REJECT — phần đó không đạt, cần loại hoặc trả lại" }
  ] as const;
  const imageQualityStatusOptions = [
    { value: "PASS", label: "PASS — ảnh mở được và thuộc đúng bài" },
    { value: "REVIEW", label: "REVIEW — chưa đủ căn cứ hoặc ảnh dưới ngưỡng" },
    { value: "REJECT", label: "REJECT — ảnh sai bài, placeholder hoặc file lỗi" }
  ] as const;
  const overallStatusOptions = [
    { value: "VALID", label: "VALID — mẫu sạch, được đưa sang annotation-ready" },
    { value: "REVIEW", label: "REVIEW — mẫu cần người khác kiểm tra lại" },
    { value: "REJECTED", label: "REJECTED — mẫu bị loại và lưu vào báo cáo loại" }
  ] as const;
  const duplicateStatusOptions = [
    { value: "UNIQUE", label: "UNIQUE — chưa phát hiện trùng" },
    { value: "REVIEW", label: "REVIEW — nghi trùng, cần kiểm tra thủ công" },
    { value: "DUPLICATE", label: "DUPLICATE — trùng, không đưa sang annotation-ready" }
  ] as const;
  const processingExportFiles: Array<{ kind: ProcessingExportKind; label: string; note: string }> = [
    { kind: "processed", label: "master_processed_v0.1.csv", note: "Tất cả mẫu đã xử lý trong run" },
    { kind: "annotation-ready", label: "master_annotation_ready_v0.9.csv", note: "Chỉ gồm mẫu VALID" },
    { kind: "mapping", label: "sample_id_raw_id_mapping.csv", note: "Ánh xạ sample_id với raw_id" },
    { kind: "summary", label: "Processing_Summary.csv", note: "Tổng vào, hợp lệ, review, loại" },
    { kind: "statistics", label: "Data_Statistics.csv", note: "Phân bố source, category, tháng" },
    { kind: "rejection", label: "Rejection_Report.csv", note: "Mẫu REJECTED và lý do loại" },
    { kind: "dedup", label: "Deduplication_Report.csv", note: "Mẫu REVIEW/DUPLICATE khi kiểm trùng" },
    { kind: "image-report", label: "Image_Quality_Report.csv", note: "Tình trạng ảnh sau xử lý" },
    { kind: "event-clusters", label: "event_clusters.csv", note: "Cụm sự kiện cho mẫu VALID" },
    { kind: "duplicate-clusters", label: "duplicate_clusters.csv", note: "Cụm trùng lặp hoặc nghi trùng" },
    { kind: "raw", label: "raw_articles_snapshot.csv", note: "Dữ liệu raw đầu vào của run" },
    { kind: "image", label: "image_manifest_snapshot.csv", note: "Manifest ảnh raw đầu vào" },
    { kind: "checklist", label: "processing_checklist.csv", note: "Checklist bước xử lý" }
  ];

  function createProcessingDraft(record: ProcessingRecord): ProcessingDraft {
    return { headlineAnnotation: String(record.processed?.headline_annotation ?? record.raw.headline_raw ?? ""), leadClean: String(record.processed?.lead_clean ?? record.raw.lead_raw ?? ""), bodyExcerptClean: String(record.processed?.body_excerpt_clean ?? record.raw.body_excerpt_raw ?? ""), projectCategory: String(record.processed?.project_category ?? record.raw.project_category ?? ""), overallStatus: (record.processed?.overall_status as ProcessingDraft["overallStatus"]) ?? "REVIEW", textQualityStatus: (record.processed?.text_quality_status as ProcessingDraft["textQualityStatus"]) ?? "REVIEW", imageQualityStatus: (record.processed?.image_quality_status as ProcessingDraft["imageQualityStatus"]) ?? "REVIEW", metadataQualityStatus: (record.processed?.metadata_quality_status as ProcessingDraft["metadataQualityStatus"]) ?? "REVIEW", duplicateStatus: (record.processed?.duplicate_status as ProcessingDraft["duplicateStatus"]) ?? "UNIQUE", rejectionReason: String(record.processed?.rejection_reason ?? ""), processingNote: String(record.processed?.processing_note ?? "") };
  }

  function updateProcessingDraft(rawId: string, patch: Partial<ProcessingDraft>) {
    const record = processingRecords.find((item) => String(item.raw.raw_id) === rawId);
    if (!record) return;
    setProcessingRecordDrafts((current) => ({ ...current, [rawId]: { ...(current[rawId] ?? createProcessingDraft(record)), ...patch } }));
    setProcessingSaveState((current) => {
      if (!current[rawId]) return current;
      const { [rawId]: _removed, ...rest } = current;
      return rest;
    });
  }

  function textValue(value: unknown) { return value === null || value === undefined || value === "" ? "--" : String(value); }
  function copyProcessingText(label: string, value: unknown) {
    const text = value === null || value === undefined ? "" : String(value).trim();
    if (!text) { setProcessingMessage(label + " chưa có dữ liệu để copy."); return; }
    void navigator.clipboard?.writeText(text);
    setProcessingMessage("Đã copy " + label + ".");
  }
  function openProcessingUrl(label: string, value: unknown) {
    const url = value === null || value === undefined ? "" : String(value).trim();
    if (!/^https?:\/\//i.test(url)) { setProcessingMessage(label + " chưa có URL hợp lệ để mở."); return; }
    window.open(url, "_blank", "noopener,noreferrer");
  }
  function processingArticleUrl(record: ProcessingRecord) { return String(record.raw.article_url ?? record.raw.canonical_url ?? "").trim(); }
  function processingImageUrl(record: ProcessingRecord) { return String(record.image?.image_url ?? record.raw.thumbnail_url ?? "").trim(); }
  function shouldCopyProcessingField(field: string) {
    return ["raw_id", "article_url", "canonical_url", "thumbnail_url", "image_url", "local_image_path", "sha256", "headline_raw", "image_file_name", "html_file_name"].includes(field);
  }
  function shouldOpenProcessingField(field: string, value: unknown) {
    return ["article_url", "canonical_url", "thumbnail_url", "image_url"].includes(field) && /^https?:\/\//i.test(String(value ?? ""));
  }
  function processingQuickGuide(phase: ProcessingPhase) {
    const guides: Record<ProcessingPhase, { goal: string; checks: string[]; next: string }> = {
      intake: { goal: "Xác nhận batch có đủ snapshot raw để bắt đầu xử lý.", checks: ["Có batch nguồn và raw_id đang xem.", "Có metadata, ảnh hoặc log cần thiết.", "Raw gốc chỉ đọc, không sửa trực tiếp."], next: "Nếu thiếu raw/ảnh/log, ghi REVIEW ở bước 6 và nêu rõ phần thiếu." },
      schema: { goal: "Kiểm các field raw bắt buộc có đủ và đúng kiểu.", checks: ["Mở article_url để đối chiếu bài gốc.", "Kiểm raw_id, source, thời gian, category và headline_raw.", "Copy chỉ dùng cho URL, raw_id, hash hoặc text dài cần đối chiếu."], next: "Sửa phần có thể chuẩn hóa ở bước 3; thiếu dữ liệu gốc thì để REVIEW." },
      "text-metadata": { goal: "Tạo bản text/metadata processed sạch nhưng không bịa thêm nội dung.", checks: ["Giữ headline_annotation đúng tiêu đề cần gán nhãn.", "Làm sạch lead/body excerpt nếu có rác kỹ thuật.", "Chọn text_quality_status và metadata_quality_status."], next: "PASS nếu ổn; REVIEW nếu còn nghi ngờ hoặc cần người khác kiểm lại." },
      image: { goal: "Tách kiểm tra kỹ thuật khỏi xác nhận ảnh thuộc đúng bài.", checks: ["Mở cả bài gốc và ảnh để đối chiếu; download_status=success chỉ có nghĩa là file mở được.", "PASS nếu ảnh nằm trong bài hoặc là og:image do chính trang bài đó khai báo; ảnh minh họa/tư liệu vẫn được chấp nhận.", "REVIEW nếu chưa đủ căn cứ; REJECT nếu ảnh thuộc bài khác, khu vực bài liên quan, logo/avatar/banner/placeholder/tracking hoặc file hỏng."], next: "Chỉ chọn PASS sau khi đã xác nhận ảnh thuộc đúng bài. Không upload thay ảnh raw ở bước này." },
      "dedup-event": { goal: "Kiểm bài trùng hoặc cùng sự kiện để tránh leakage.", checks: ["So headline/URL/nội dung với mẫu nghi trùng.", "Ghi note nếu nghi near-duplicate hoặc same event.", "Chọn duplicate_status phù hợp."], next: "UNIQUE để đi tiếp; REVIEW/DUPLICATE nếu cần kiểm hoặc loại." },
      review: { goal: "Kết luận mẫu và lưu bản processed.", checks: ["VALID chỉ khi text, metadata, ảnh và trùng lặp đều ổn.", "REVIEW/REJECTED phải có note hoặc lý do.", "Lưu bản processed trước khi nộp batch."], next: "VALID đi annotation-ready; REVIEW vào issue log; REJECTED vào rejection report." }
    };
    return guides[phase];
  }
  function statusClass(value: string) { if (["VALID", "PASS", "UNIQUE", "success"].includes(value)) return "bg-emerald-50 text-emerald-700"; if (["REJECTED", "REJECT", "DUPLICATE", "failed"].includes(value)) return "bg-rose-50 text-rose-700"; return "bg-amber-50 text-amber-700"; }
  function rawFieldCompleteness(record: ProcessingRecord) { return requiredRawFields.filter((field) => Boolean(record.raw[field])).length; }
  function processingAssignmentLabel(item: ProcessingAssignment) { return (item.rawBatch || item.id) + " · " + item.input + " raw"; }
  function processingLockText(item: ProcessingAssignment) { return item.assignee ? `Đang xử lý bởi ${item.assignee}` : "Batch chưa được khóa"; }
  function processingActionText(item: ProcessingAssignment) { if (item.status === "READY_FOR_ANNOTATION" || item.status === "PROCESSED") return "Xem lại"; if (item.assignee === processingMember?.code) return "Làm tiếp"; if (item.assignee) return "Xem thông tin"; if (item.sourceActive === false) return "Nguồn tạm dừng"; return "Nhận batch này"; }
  function getProcessingRecordStatus(record: ProcessingRecord) {
    const rawId = String(record.raw.raw_id);
    if (processingSaveState[rawId] === "saved" || record.processed) return "PROCESSED";
    if (processingSaveState[rawId] === "saving") return "SAVING";
    if (processingSaveState[rawId] === "error") return "ERROR";
    return "READY";
  }
  function handleOpenProcessingGroup(groupId: string) {
    const group = processingBatchGroups.find((item) => item.id === groupId);
    setSelectedProcessingParentId(groupId);
    setSelectedAssignmentId(group?.assignments[0]?.id ?? "");
    setProcessingView("group-info");
    setProcessingPhase("intake");
    setProcessingDriveOutputs([]);
  }
  function handleShowProcessingRuns() {
    setProcessingView("runs");
    setProcessingPhase("intake");
  }
  function handleOpenProcessingBatch(item: ProcessingAssignment) {
    setSelectedProcessingParentId(item.projectBatchCode || item.projectBatchId || item.collectionBatchId || item.rawBatch);
    setSelectedAssignmentId(item.id);
    setProcessingView("batch-info");
    setProcessingPhase("intake");
    setProcessingDriveOutputs([]);
  }
  function handleShowProcessingDetail() {
    setProcessingView("detail");
    setProcessingPhase("intake");
  }
  function handleStartProcessingWork(rawId?: string) {
    if (!selectedAssignment) return;
    if (selectedAssignmentSubmitted) { setProcessingMessage("Batch đã nộp, chỉ xem lại dữ liệu."); return; }
    if (selectedAssignmentLockedByOther) { setProcessingMessage("Batch đang do " + selectedAssignment.assignee + " xử lý. Bạn chỉ có thể xem thông tin."); return; }
    if (isProcessingMemberView && !selectedAssignment.assignee && selectedAssignment.status === "READY") { setProcessingMessage("Bấm Nhận batch này trước khi mở workspace xử lý."); return; }
    const nextRawId = rawId || selectedProcessingRawId || String(processingRecords.find((record) => !record.processed)?.raw.raw_id ?? processingRecords[0]?.raw.raw_id ?? "");
    if (nextRawId) setSelectedProcessingRawId(nextRawId);
    setProcessingView("work");
    setProcessingPhase("intake");
  }
  async function handleClaimProcessingBatch() {
    if (!selectedAssignment) return;
    if (selectedAssignment.sourceActive === false) { setProcessingMessage(selectedAssignment.sourceSuspendedReason || "Nguồn đang tạm dừng theo quyết định PM."); return; }
    const ok = await handleAssignProcessing(selectedAssignment.rawBatch);
    if (!ok) return;
    setProcessingView("detail");
    setProcessingPhase("intake");
  }
  function handleBackProcessing() {
    if (processingView === "work") { setProcessingView("detail"); return; }
    if (processingView === "detail") { setProcessingView("batch-info"); return; }
    if (processingView === "batch-info") { setProcessingView("runs"); return; }
    if (processingView === "runs") { setProcessingView("group-info"); return; }
    if (processingView === "group-info") { setProcessingView("list"); return; }
  }
  function processingPhaseChecks(record: ProcessingRecord | null, draft: ProcessingDraft | null): Array<{ label: string; ok: boolean; note: string }> {
    if (!record) return [];
    const rawOk = rawFieldCompleteness(record) >= requiredRawFields.length;
    const hasImage = Boolean(record.image?.local_image_path || record.raw.image_file_name || record.raw.thumbnail_url);
    const urlOk = Boolean(normalizeArticleUrl(String(record.raw.article_url ?? record.raw.canonical_url ?? "")));
    const dateOk = Boolean(record.raw.publish_datetime_iso);
    const headline = String(draft?.headlineAnnotation ?? record.raw.headline_raw ?? "").trim();
    const isReview = draft?.overallStatus === "REVIEW";
    const isRejected = draft?.overallStatus === "REJECTED";
    const checksByPhase: Record<ProcessingPhase, Array<{ label: string; ok: boolean; note: string }>> = {
      intake: [
        { label: "Có raw snapshot và batch nguồn", ok: Boolean(selectedAssignment?.rawBatch), note: selectedAssignment?.rawBatch ?? "--" },
        { label: "Đủ metadata, ảnh và crawl log", ok: rawOk && hasImage, note: `${rawFieldCompleteness(record)}/${requiredRawFields.length} field · ảnh ${hasImage ? "có" : "thiếu"}` },
        { label: "Raw gốc chỉ đọc", ok: true, note: "Mọi sửa đổi lưu vào processed_samples" }
      ],
      schema: [
        { label: "raw_id duy nhất", ok: Boolean(record.raw.raw_id), note: String(record.raw.raw_id ?? "--") },
        { label: "URL bài viết hợp lệ", ok: urlOk, note: String(record.raw.article_url ?? record.raw.canonical_url ?? "--") },
        { label: "Ngày xuất bản và category có dữ liệu", ok: dateOk && Boolean(record.raw.project_category || draft?.projectCategory), note: `${record.raw.publish_datetime_iso ?? "--"} · ${draft?.projectCategory || record.raw.project_category || "--"}` }
      ],
      "text-metadata": [
        { label: "headline_annotation giữ dấu hiệu clickbait", ok: headline.length > 0, note: `${headline.length} ký tự` },
        { label: "lead/body excerpt được chuẩn hóa", ok: Boolean(draft?.leadClean || record.raw.lead_raw) && Boolean(draft?.bodyExcerptClean || record.raw.body_excerpt_raw), note: "Không biên tập lại ý nghĩa headline" },
        { label: "metadata_quality_status đã chọn", ok: Boolean(draft?.metadataQualityStatus), note: draft?.metadataQualityStatus ?? "--" }
      ],
      image: [
        { label: "Hệ thống: có tham chiếu ảnh raw", ok: hasImage, note: String(record.image?.download_status ?? record.raw.image_file_name ?? "--") },
        { label: "Người xử lý: ảnh thuộc đúng bài", ok: draft?.imageQualityStatus === "PASS", note: draft?.imageQualityStatus === "PASS" ? "Đã đối chiếu bài gốc" : "Cần mở bài gốc và ảnh để đối chiếu" },
        { label: "Có thông tin kích thước/hash nếu tải được", ok: Boolean(record.image?.image_width || record.image?.sha256 || record.raw.image_file_name), note: `${record.image?.image_width ?? "--"}x${record.image?.image_height ?? "--"}` },
      ],
      "dedup-event": [
        { label: "duplicate_status đã rà", ok: Boolean(draft?.duplicateStatus), note: draft?.duplicateStatus ?? "--" },
        { label: "Near duplicate / same event cần ghi note nếu nghi ngờ", ok: draft?.duplicateStatus === "UNIQUE" || Boolean(draft?.processingNote), note: draft?.duplicateStatus === "UNIQUE" ? "UNIQUE" : "Cần note" },
        { label: "event_cluster_id sẽ xuất report", ok: true, note: "Xuất trong event_clusters.csv khi có processed VALID" }
      ],
      review: [
        { label: "overall_status đã kết luận", ok: Boolean(draft?.overallStatus), note: draft?.overallStatus ?? "--" },
        { label: "REVIEW/REJECTED có lý do hoặc note", ok: (!isReview && !isRejected) || Boolean(draft?.rejectionReason || draft?.processingNote), note: draft?.rejectionReason || draft?.processingNote || "--" },
        { label: "VALID mới đi annotation-ready", ok: draft?.overallStatus !== "VALID" || (draft.textQualityStatus === "PASS" && draft.imageQualityStatus === "PASS" && draft.metadataQualityStatus === "PASS" && draft.duplicateStatus !== "DUPLICATE"), note: draft?.overallStatus ?? "--" }
      ]
    };
    return checksByPhase[processingPhase];
  }

  function processingRecordSubmitIssues(record: ProcessingRecord) {
    const rawId = String(record.raw.raw_id);
    const draft = processingRecordDrafts[rawId] ?? createProcessingDraft(record);
    const issues: string[] = [];
    const hasImage = Boolean(record.image?.local_image_path || record.raw.image_file_name || record.raw.thumbnail_url);
    if (!record.processed && processingSaveState[rawId] !== "saved") issues.push("chưa lưu processed");
    if (!draft.headlineAnnotation.trim()) issues.push("thiếu headline_annotation");
    if (!draft.projectCategory.trim()) issues.push("thiếu project_category");
    if (!record.raw.publish_datetime_iso) issues.push("thiếu ngày xuất bản");
    if (!normalizeArticleUrl(String(record.raw.article_url ?? record.raw.canonical_url ?? ""))) issues.push("thiếu URL hợp lệ");
    if (draft.overallStatus === "VALID") {
      if (draft.textQualityStatus !== "PASS") issues.push("VALID cần text PASS");
      if (draft.imageQualityStatus !== "PASS") issues.push("VALID cần image PASS");
      if (draft.metadataQualityStatus !== "PASS") issues.push("VALID cần metadata PASS");
      if (draft.duplicateStatus === "DUPLICATE") issues.push("VALID không được DUPLICATE");
      if (!hasImage) issues.push("VALID thiếu ảnh");
    }
    if (draft.overallStatus === "REVIEW" && !draft.processingNote.trim() && !draft.rejectionReason.trim()) issues.push("REVIEW cần note");
    if (draft.overallStatus === "REJECTED" && !draft.rejectionReason.trim()) issues.push("REJECTED cần lý do loại");
    return issues;
  }

  function processingBatchSubmitChecks(processedCount: number) {
    const issueRows = processingRecords.map((record) => ({ rawId: String(record.raw.raw_id), issues: processingRecordSubmitIssues(record) })).filter((row) => row.issues.length);
    const validRows = processingRecords.filter((record) => {
      const rawId = String(record.raw.raw_id);
      const draft = processingRecordDrafts[rawId] ?? createProcessingDraft(record);
      return draft.overallStatus === "VALID";
    });
    return [
      { label: "Đủ bản processed", ok: processingRecords.length > 0 && processedCount >= processingRecords.length, note: `${processedCount}/${processingRecords.length} raw đã lưu` },
      { label: "Không còn lỗi chặn", ok: issueRows.length === 0, note: issueRows.length ? `${issueRows.length} raw cần sửa trước khi nộp` : "Có thể nộp batch" },
      { label: "Mẫu VALID sẵn sàng gán nhãn", ok: true, note: `${validRows.length} mẫu sẽ đi annotation-ready` },
      { label: "REVIEW/REJECT có log", ok: issueRows.every((row) => !row.issues.some((issue) => issue.includes("note") || issue.includes("lý do"))), note: "Mẫu không đạt phải có note/lý do" }
    ];
  }

  function processingBatchIssuePreview() {
    return processingRecords.map((record) => ({ rawId: String(record.raw.raw_id), issues: processingRecordSubmitIssues(record) })).filter((row) => row.issues.length).slice(0, 5);
  }


  useEffect(() => {
    if (!accessToken) { setProcessingAssignments([]); setProcessingLoadMessage("Cần đăng nhập để tải batch xử lý."); return; }
    let isMounted = true;
    async function loadProcessingAssignments() {
      setIsProcessingLoading(true);
      try {
        const response = await fetch("/api/processing/assignments", { headers: { Authorization: "Bearer " + accessToken }, cache: "no-store" });
        const payload = await response.json().catch(() => ({}));
        if (!response.ok || !payload?.success) throw new Error(payload?.message || "Không tải được batch xử lý.");
        if (!isMounted) return;
        setProcessingAssignments(Array.isArray(payload.assignments) ? payload.assignments : []);
        setActiveProcessors(Array.isArray(payload.processors) ? payload.processors : processingMembers.filter((member) => member.availability === "Đang hoạt động"));
        setProcessorStats(Array.isArray(payload.processorStats) ? payload.processorStats : []);
        setProcessingLoadMessage((payload.assignments?.length ?? 0) ? "Đã tải batch xử lý từ Supabase." : "Chưa có batch xử lý trong kho.");
      } catch (error) {
        if (!isMounted) return;
        setProcessingAssignments([]);
        setProcessorStats([]);
        setProcessingLoadMessage(error instanceof Error ? error.message : "Không tải được batch xử lý.");
      } finally {
        if (isMounted) setIsProcessingLoading(false);
      }
    }
    void loadProcessingAssignments();
    return () => { isMounted = false; };
  }, [accessToken]);

  useEffect(() => {
    if (!visibleAssignments.length) { if (selectedAssignmentId) setSelectedAssignmentId(""); return; }
    if (!selectedAssignmentId || !visibleAssignments.some((item) => item.id === selectedAssignmentId)) {
      const next = visibleAssignments[0];
      setSelectedAssignmentId(next.id);
      setSelectedProcessingParentId(next.projectBatchCode || next.projectBatchId || next.collectionBatchId || next.rawBatch);
    }
  }, [selectedAssignmentId, visibleAssignments]);

  useEffect(() => {
    const selectedRawBatch = selectedAssignment?.rawBatch ?? "";
    if (!selectedRawBatch || !accessToken) { setProcessingRecords([]); setProcessingRecordDrafts({}); return; }
    let isMounted = true;
    async function loadProcessingRecords() {
      setIsProcessingRecordsLoading(true);
      try {
        const response = await fetch("/api/processing/records?batchId=" + encodeURIComponent(selectedRawBatch), { headers: { Authorization: "Bearer " + accessToken }, cache: "no-store" });
        const payload = await response.json().catch(() => ({}));
        if (!response.ok || !payload?.success) throw new Error(payload?.message || "Không tải được dữ liệu raw để xử lý.");
        if (!isMounted) return;
        const nextRecords = Array.isArray(payload.records) ? payload.records : [];
        setProcessingRecords(nextRecords);
        setSelectedProcessingRawId((current) => current && nextRecords.some((record: ProcessingRecord) => String(record.raw.raw_id) === current) ? current : String(nextRecords[0]?.raw?.raw_id ?? ""));
        setProcessingRecordDrafts(Object.fromEntries(nextRecords.map((record: ProcessingRecord) => [String(record.raw.raw_id), createProcessingDraft(record)])));
        setProcessingSaveState({});
        setProcessingMessage(nextRecords.length ? "Đã tải " + nextRecords.length + " raw_id để xử lý trực tiếp trên web." : "Batch này chưa có raw_id nào trong Supabase để xử lý.");
      } catch (error) {
        if (!isMounted) return;
        setProcessingRecords([]);
        setProcessingRecordDrafts({});
        setProcessingMessage(error instanceof Error ? error.message : "Không tải được dữ liệu raw để xử lý.");
      } finally {
        if (isMounted) setIsProcessingRecordsLoading(false);
      }
    }
    void loadProcessingRecords();
    return () => { isMounted = false; };
  }, [accessToken, selectedAssignment?.rawBatch]);

  const handleAssignProcessing = async (batchCode = selectedAssignment?.rawBatch ?? "") => {
    if (!batchCode || !accessToken) return false;
    const nextAssignee = isProcessingMemberView ? processingMember?.code ?? processingAssignee : processingAssignee;
    if (!nextAssignee) {
      setProcessingMessage("Chưa xác định được processor.");
      return false;
    }
    setProcessingMessage(isProcessingMemberView ? "Đang nhận batch xử lý..." : "Đang giao batch xử lý...");
    const response = await fetch("/api/processing/assign", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + accessToken },
      body: JSON.stringify({ batchId: batchCode, assignee: nextAssignee })
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok || !payload?.success) {
      setProcessingMessage(payload?.message || "Không nhận được batch xử lý.");
      return false;
    }
    setProcessingAssignments((current) => current.map((item) => item.rawBatch === batchCode ? { ...item, assignee: nextAssignee, status: "PROCESSING" } : item));
    setProcessingMessage(payload.message || "Đã khóa batch cho " + nextAssignee + ".");
    return true;
  };
  const handleReturnReviewToCollection = async () => {
    if (!selectedAssignment || !accessToken) return;
    const rawIds = processingRecords.filter((record) => ["REVIEW", "REJECTED"].includes(String(record.processed?.overall_status ?? ""))).map((record) => String(record.raw.raw_id));
    const returnCount = rawIds.length || Math.max(selectedAssignment.review, selectedReturnToCollection);
    if (returnCount <= 0) { setProcessingMessage("Batch này chưa có mẫu REVIEW/REJECTED để yêu cầu Role 1 sửa."); return; }
    const confirmed = window.confirm("Gửi " + returnCount + " yêu cầu sửa của " + selectedAssignment.rawBatch + " cho PM duyệt? Chưa có raw hay batch nào bị thay đổi. Sau khi duyệt, hệ thống sẽ cấp batch sửa riêng và raw_id mới.");
    if (!confirmed) return;
    setProcessingMessage("Đang gửi yêu cầu sửa cho PM...");
    const response = await fetch("/api/processing/return-to-collection", { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + accessToken }, body: JSON.stringify({ batchId: selectedAssignment.rawBatch, rawIds, issueType: "REVIEW_DATA", reason: "Nhóm Xử lý yêu cầu Role 1 tạo raw thay thế vì dữ liệu/ảnh/metadata chưa đạt." }) });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok || !payload?.success) { setProcessingMessage(payload?.message || "Không gửi được yêu cầu sửa."); return; }
    setProcessingMessage(payload.message || "Đã gửi yêu cầu sửa cho PM duyệt.");
  };

  const handleSaveProcessedRecord = async (rawId: string) => {
    if (!selectedAssignment || !accessToken) return;
    const record = processingRecords.find((item) => String(item.raw.raw_id) === rawId);
    const draft = processingRecordDrafts[rawId] ?? (record ? createProcessingDraft(record) : null);
    if (!draft) return;
    setProcessingPostSaveAction(null);
    setProcessingSaveState((current) => ({ ...current, [rawId]: "saving" }));
    setProcessingMessage("Đang lưu xử lý cho " + rawId + "...");
    const response = await fetch("/api/processing/records", { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + accessToken }, body: JSON.stringify({ batchId: selectedAssignment.rawBatch, rawId, ...draft }) });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok || !payload?.success) { setProcessingMessage(payload?.message || "Không lưu được bản xử lý."); setProcessingSaveState((current) => ({ ...current, [rawId]: "error" })); return; }
    const nextRecord = processingRecords.find((item) => {
      const itemRawId = String(item.raw.raw_id);
      return itemRawId !== rawId && !item.processed && processingSaveState[itemRawId] !== "saved";
    });
    const nextRawId = nextRecord ? String(nextRecord.raw.raw_id) : "";
    const successMessage = payload.message || "Đã lưu xử lý cho " + rawId + ".";
    setProcessingSaveState((current) => ({ ...current, [rawId]: "saved" }));
    setProcessingRecords((current) => current.map((item) => String(item.raw.raw_id) === rawId ? { ...item, processed: { ...(item.processed ?? {}), sample_id: payload.sampleId, raw_id: rawId, headline_annotation: draft.headlineAnnotation, lead_clean: draft.leadClean, body_excerpt_clean: draft.bodyExcerptClean, project_category: draft.projectCategory, overall_status: draft.overallStatus, text_quality_status: draft.textQualityStatus, image_quality_status: draft.imageQualityStatus, metadata_quality_status: draft.metadataQualityStatus, duplicate_status: draft.duplicateStatus, rejection_reason: draft.rejectionReason, processing_note: draft.processingNote } } : item));
    if (nextRawId) {
      setProcessingPostSaveAction({ savedRawId: rawId, nextRawId });
      setProcessingMessage(successMessage + " Chọn làm raw tiếp theo hoặc quay về danh sách raw.");
    } else {
      setSelectedProcessingRawId("");
      setProcessingPostSaveAction(null);
      setProcessingView("detail");
      setProcessingMessage(successMessage + " Đã xử lý hết raw trong batch; kiểm checklist rồi nộp batch nếu đủ điều kiện.");
    }
  };

  const handleContinueNextProcessingRaw = () => {
    if (!processingPostSaveAction?.nextRawId) return;
    const nextRawId = processingPostSaveAction.nextRawId;
    setSelectedProcessingRawId(nextRawId);
    setProcessingPhase("intake");
    setProcessingPostSaveAction(null);
    setProcessingMessage("Đang làm " + nextRawId + ".");
  };

  const handleBackToProcessingRawList = () => {
    setSelectedProcessingRawId("");
    setProcessingPostSaveAction(null);
    setProcessingView("detail");
    setProcessingMessage("Đã quay về danh sách raw. Chọn raw khác hoặc nộp batch khi checklist đã đạt.");
  };

  const handleSubmitProcessingBatch = async () => {
    if (!selectedAssignment || !accessToken) return;
    const confirmed = window.confirm(`Nộp batch xử lý ${selectedAssignment.rawBatch}? Hệ thống sẽ khóa kết quả processed và đưa mẫu VALID vào annotation-ready.`);
    if (!confirmed) return;
    setProcessingMessage("Đang nộp batch xử lý...");
    const response = await fetch("/api/processing/submit-batch", { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + accessToken }, body: JSON.stringify({ batchId: selectedAssignment.rawBatch }) });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok || !payload?.success) { setProcessingMessage(payload?.message || "Không nộp được batch xử lý."); return; }
    const driveFiles = Array.isArray(payload?.drive?.files) ? payload.drive.files as ProcessingDriveOutput[] : [];
    setProcessingDriveOutputs(driveFiles);
    setProcessingAssignments((current) => current.map((item) => item.id === selectedAssignment.id ? { ...item, status: "READY_FOR_ANNOTATION", valid: payload.validCount ?? item.valid } : item));
    setProcessingMessage(payload.message || "Đã nộp batch xử lý.");
    setProcessingView("detail");
  };

  const downloadProcessingFile = async (kind: ProcessingExportKind) => {
    if (!selectedAssignment || !accessToken) return;
    const response = await fetch("/api/processing/export?batchId=" + encodeURIComponent(selectedAssignment.rawBatch) + "&kind=" + kind, { headers: { Authorization: "Bearer " + accessToken } });
    if (!response.ok) { const payload = await response.json().catch(() => ({})); setProcessingMessage(payload?.message || "Không xuất được CSV phụ trợ."); return; }
    const blob = await response.blob();
    const url = window.URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = selectedAssignment.rawBatch + "_" + kind + ".csv";
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.URL.revokeObjectURL(url);
    setProcessingMessage(kind === "raw" ? "Đã xuất raw CSV phụ trợ." : kind === "image" ? "Đã xuất image manifest phụ trợ." : "Đã xuất checklist xử lý.");
  };

  const processingTotals = processingAssignments.reduce((sum, item) => ({
    input: sum.input + item.input,
    valid: sum.valid + item.valid,
    review: sum.review + item.review,
    rejected: sum.rejected + item.rejected
  }), { input: 0, valid: 0, review: 0, rejected: 0 });
  const selectedReturnToCollection = processingRecords.filter((record) => ["REVIEW", "REJECTED"].includes(String(record.processed?.overall_status ?? ""))).length;
  const processingFinalPathItems = [
    { file: "master_processed_v1.0.csv", source: "Tất cả bản processed đã lưu" },
    { file: "master_annotation_ready_v1.0.csv", source: "Chỉ nhận mẫu VALID" },
    { file: "sample_id_raw_id_mapping.csv", source: "Mapping sample_id → raw_id" },
    { file: "Rejection_Report.csv", source: "Mẫu REJECTED và lý do loại" },
    { file: "Processing_Issue_Log.csv", source: "Mẫu REVIEW cần xử lý tiếp" },
    { file: "event_clusters.csv / duplicate_clusters.csv", source: "Cụm sự kiện và cụm trùng" }
  ];
  const processingBatchFilterOptions = [
    { value: "all", label: "Tất cả" },
    { value: "unlocked", label: "Chưa khóa" },
    { value: "mine", label: isProcessingMemberView ? "Của tôi" : "Theo processor" },
    { value: "processing", label: "Đang xử lý" },
    { value: "submitted", label: "Đã nộp" },
    { value: "review", label: "Cần review" }
  ];

  if (!selectedAssignment && !processingAssignments.length) {
    return <><PanelHero section="processing" /><Card><CardHeader><CardTitle>Xử lý dữ liệu</CardTitle></CardHeader><CardContent><div className="grid min-h-[12rem] place-items-center rounded-2xl bg-slate-50 p-6 text-center"><div><b className="text-slate-800">Chưa có batch xử lý</b><p className="mt-2 text-sm text-slate-500">{isProcessingLoading ? "Đang tải từ Supabase..." : processingLoadMessage}</p></div></div></CardContent></Card></>;
  }


  const publicProcessorRows = processorStats.length ? processorStats : activeProcessors.map((member) => ({ code: member.code, name: member.name, assigned: 0, processing: 0, heldBatches: 0, heldRaw: 0, submitted: 0, valid: 0, review: 0, rejected: 0, processed: 0 }));

  if (!isProcessingMemberView) {
    const processorRows = publicProcessorRows;
    const showClearFilter = processingBatchFilter !== "all";
    return (
      <>
        <PanelHero section="processing" />
        <section className="grid gap-4">
          <Card>
            <CardHeader className="items-start gap-3">
              <div><CardTitle>Điều phối xử lý</CardTitle><p className="mt-2 text-sm leading-6 text-slate-500">Theo dõi batch lớn, batch con, trạng thái khóa và đầu ra xử lý.</p></div>
              <div className="flex flex-wrap gap-2">{processingView !== "list" ? <Button onClick={handleBackProcessing} className="h-9 bg-white px-4 text-xs text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50">{processingView === "detail" || processingView === "batch-info" ? "← Batch con" : "← Batch lớn"}</Button> : null}{showClearFilter ? <Button onClick={() => setProcessingBatchFilter("all")} className="h-9 bg-white px-4 text-xs text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50">Bỏ lọc</Button> : null}</div>
            </CardHeader>
            <CardContent className="grid gap-4">
              {processingMessage ? <div className="rounded-2xl bg-white px-4 py-3 text-sm font-semibold text-slate-600 shadow-sm ring-1 ring-slate-100">{processingMessage}</div> : null}
              <div className="flex flex-wrap items-center justify-between gap-2"><div className="flex flex-wrap gap-2">{processingBatchFilterOptions.map((option) => <button key={option.value} type="button" onClick={() => setProcessingBatchFilter(option.value)} className={cn("rounded-full px-3 py-2 text-xs font-black ring-1 transition", processingBatchFilter === option.value ? "bg-blue-600 text-white ring-blue-600" : "bg-white text-slate-600 ring-slate-200 hover:bg-blue-50")}>{option.label} <span className="ml-1 opacity-70">{processingFilterCounts[option.value as keyof typeof processingFilterCounts] ?? 0}</span></button>)}</div><label className="flex items-center gap-1 text-xs font-bold text-slate-500"><span>Sắp xếp</span><select value={processingSortMode} onChange={(event) => setProcessingSortMode(event.target.value as typeof processingSortMode)} className="h-9 rounded-lg border border-slate-200 bg-white px-2 text-xs font-semibold text-slate-700 outline-none focus:ring-2 focus:ring-blue-200"><option value="priority">Ưu tiên việc cần làm</option><option value="recent">Hạn gần nhất</option><option value="completed">Đã hoàn tất trước</option><option value="progress">Tiến độ cao → thấp</option></select></label></div>
              <Card className="p-4"><div className="flex flex-wrap items-center justify-between gap-2"><div><h3 className="font-black text-slate-950">Lượng việc processor đang giữ</h3><p className="mt-1 text-xs font-semibold text-slate-500">Chỉ tính batch đang PROCESSING/RUNNING; không tính batch đã nộp.</p></div><Badge className="bg-blue-50 text-blue-700">{processorRows.length} processor</Badge></div><div className="mt-3 grid gap-2 md:grid-cols-4">{processorRows.map((item) => { const tone = item.heldRaw > 50 ? "bg-rose-50 ring-rose-200" : item.heldRaw > 20 ? "bg-amber-50 ring-amber-200" : "bg-emerald-50 ring-emerald-200"; return <div key={item.code} className={cn("rounded-2xl p-3 ring-1", tone)}><div className="flex items-center justify-between gap-2"><b className="font-mono text-sm text-slate-950">{item.code}</b><Badge className="bg-white text-slate-700">Đang giữ {item.heldBatches} batch</Badge></div><p className="mt-1 truncate text-xs font-semibold text-slate-500">{item.name}</p><b className="mt-3 block text-xl text-slate-950">{item.heldRaw} raw</b><div className="mt-2 flex justify-between text-[11px] font-bold text-slate-500"><span>Đã nộp {item.submitted} batch</span><span>Processed {item.processed}</span></div></div>; })}</div></Card>
              {processingView === "list" ? <div className="grid gap-4"><div className="grid gap-3 md:grid-cols-5"><CollectionMetric label="Batch lớn" value={String(processingBatchGroups.length)} note="Theo batch PM giao" /><CollectionMetric label="Batch con" value={String(visibleAssignments.length)} note="Sau bộ lọc" /><CollectionMetric label="Đầu vào" value={processingTotals.input.toLocaleString("vi-VN")} note="raw được bàn giao" /><CollectionMetric label="VALID" value={processingTotals.valid.toLocaleString("vi-VN")} note="Đi gán nhãn" /><CollectionMetric label="REVIEW/REJECT" value={(processingTotals.review + processingTotals.rejected).toLocaleString("vi-VN")} note="Không đi thẳng" /></div><Card className="p-4"><div className="flex flex-wrap items-center justify-between gap-2"><div><h3 className="font-black text-slate-950">Batch lớn</h3><p className="mt-1 text-xs font-semibold text-slate-500">Chọn batch lớn để xem batch con xử lý.</p></div><Badge className="bg-blue-50 text-blue-700">{isProcessingLoading ? "Đang tải" : processingBatchGroups.length + " batch lớn"}</Badge></div><div className="mt-4 grid gap-3">{sortedProcessingBatchGroups.map((group) => <button key={group.id} type="button" onClick={() => handleOpenProcessingGroup(group.id)} className={cn("rounded-2xl border p-4 text-left transition", selectedProcessingParentId === group.id ? "border-blue-200 bg-blue-50" : "border-slate-100 bg-white hover:border-blue-200 hover:bg-blue-50/50")}><div className="flex flex-wrap items-start justify-between gap-2"><div><b className="font-mono text-sm text-slate-950">{group.label}</b><p className="mt-1 text-xs font-semibold text-slate-500">{group.sources.join(", ") || "--"} {"·"} {group.months.join(", ") || "--"} {"·"} {group.categories.length} category {group.target ? `· target ${group.target}` : ""}</p></div><div className="flex flex-wrap gap-2"><Badge className="bg-white text-slate-700">{group.assignments.length} batch con</Badge><Badge className={processingGroupStatus(group).className}>{processingGroupStatus(group).label}</Badge></div></div><div className="mt-3 flex justify-between text-xs font-bold text-slate-500"><span>{group.done}/{group.input} processed</span><span>{group.progress}%</span></div><Progress value={group.progress} className="mt-2 h-1.5" indicatorClassName="bg-blue-500" /><div className="mt-3 grid gap-2 text-xs font-bold text-slate-500 md:grid-cols-4"><span>Đang xử lý: {group.processing}</span><span>Đã nộp: {group.submitted}</span><span>VALID: {group.valid}</span><span>REVIEW/REJECT: {group.review + group.rejected}</span></div></button>)}{!processingBatchGroups.length ? <div className="rounded-2xl bg-slate-50 p-8 text-center"><b className="text-slate-800">Không có batch theo bộ lọc hiện tại</b><div className="mt-3"><Button onClick={() => setProcessingBatchFilter("all")} className="h-9 bg-white px-4 text-xs text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50">Bỏ lọc</Button></div></div> : null}</div></Card></div> : null}

              {processingView === "group-info" && selectedProcessingGroup ? <Card className="p-4"><div className="flex flex-wrap items-start justify-between gap-3"><div><p className="text-xs font-black uppercase tracking-wide text-blue-600">Thông tin batch lớn</p><h3 className="mt-1 font-mono text-lg font-black text-slate-950">{selectedProcessingGroup.label}</h3><p className="mt-2 text-sm font-semibold text-slate-500">{selectedProcessingGroup.sources.join(", ") || "--"} {"·"} {selectedProcessingGroup.months.join(", ") || "--"} {"·"} {selectedProcessingGroup.categories.length} category</p></div><div className="flex flex-wrap gap-2"><Button onClick={handleBackProcessing} className="bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50">← Batch lớn</Button><Button onClick={handleShowProcessingRuns}>Xem batch con</Button></div></div><div className="mt-4 grid gap-3 md:grid-cols-5"><CollectionMetric label="Batch con" value={String(selectedProcessingGroup.assignments.length)} note="Trong batch lớn" /><CollectionMetric label="Raw" value={String(selectedProcessingGroup.input)} note="Đầu vào" /><CollectionMetric label="Đã xử lý" value={String(selectedProcessingGroup.done)} note="Có processed" /><CollectionMetric label="Chưa khóa" value={String(selectedProcessingGroup.unlocked)} note="Có thể nhận" /><CollectionMetric label="Tiến độ" value={selectedProcessingGroup.progress + "%"} note="Theo processed" /></div><Progress value={selectedProcessingGroup.progress} className="mt-4 h-2" indicatorClassName="bg-blue-500" /></Card> : null}

              {processingView === "batch-info" && selectedAssignment ? <Card className="p-4"><div className="flex flex-wrap items-start justify-between gap-3"><div><p className="text-xs font-black uppercase tracking-wide text-blue-600">Thông tin batch con</p><h3 className="mt-1 font-mono text-lg font-black text-slate-950">{selectedAssignment.rawBatch}</h3><p className="mt-2 text-sm font-semibold text-slate-500">{selectedAssignment.source} {"·"} {selectedAssignment.month} {"·"} {selectedAssignment.category} {"·"} collector {selectedAssignment.collector || "--"}</p></div><div className="flex flex-wrap gap-2"><Badge className={statusClass(selectedAssignment.status)}>{selectedAssignment.status}</Badge><Badge className="bg-white text-slate-700">{processingLockText(selectedAssignment)}</Badge></div></div><div className="mt-4 grid gap-3 md:grid-cols-5"><CollectionMetric label="Raw" value={String(selectedAssignment.input)} note="Đầu vào" /><CollectionMetric label="VALID" value={String(selectedAssignment.valid)} note="Đi gán nhãn" /><CollectionMetric label="REVIEW" value={String(selectedAssignment.review)} note="Cần xem lại" /><CollectionMetric label="REJECTED" value={String(selectedAssignment.rejected)} note="Loại" /><CollectionMetric label="Processor" value={selectedAssignment.assignee || "Chưa khóa"} note={selectedAssignment.assignee ? "Đang xử lý" : "Chưa ai nhận"} /></div><div className="mt-4 flex flex-wrap gap-2"><Button onClick={handleBackProcessing} className="bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50">← Batch con</Button><Button onClick={handleShowProcessingDetail}>Xem raw trong batch</Button></div></Card> : null}

              {processingView === "runs" ? <div className="grid gap-4">{selectedProcessingGroup ? <div className="sticky top-3 z-10 rounded-2xl border border-blue-100 bg-white/95 p-4 shadow-sm backdrop-blur"><div className="flex flex-wrap items-start justify-between gap-2"><div><b className="font-mono text-sm text-slate-950">{selectedProcessingGroup.label}</b><p className="mt-1 text-xs font-semibold text-slate-500">{selectedProcessingGroup.assignments.length} batch con · {selectedProcessingGroup.input} raw · {selectedProcessingGroup.done} processed</p></div><Badge className="bg-blue-50 text-blue-700">{selectedProcessingGroup.progress}%</Badge></div><Progress value={selectedProcessingGroup.progress} className="mt-3 h-1.5" indicatorClassName="bg-blue-500" /></div> : null}<div className="grid gap-3">{(selectedProcessingGroup?.assignments ?? []).map((item) => { const done = item.valid + item.review + item.rejected; const progress = item.input > 0 ? Math.min(100, Math.round((done / item.input) * 100)) : 0; return <button key={item.id} type="button" onClick={() => handleOpenProcessingBatch(item)} className={cn("rounded-2xl border p-4 text-left transition", selectedAssignment?.id === item.id ? "border-blue-200 bg-blue-50" : "border-slate-100 bg-white hover:border-blue-200 hover:bg-blue-50/50")}><div className="flex flex-wrap items-start justify-between gap-2"><div><b className="font-mono text-sm text-blue-700">{item.rawBatch}</b><p className="mt-1 text-xs font-semibold text-slate-500">{item.source} {"·"} {item.month} {"·"} {item.category} {"·"} collector {item.collector || "--"}</p></div><div className="flex flex-wrap gap-2"><Badge className={statusClass(item.status)}>{item.status}</Badge><Badge className="bg-white text-slate-700">{processingLockText(item)}</Badge></div></div><div className="mt-3 flex justify-between text-xs font-bold text-slate-500"><span>{done}/{item.input} mẫu</span><span>{progress}%</span></div><Progress value={progress} className="mt-2 h-1.5" indicatorClassName="bg-blue-500" /></button>; })}{!selectedProcessingGroup ? <div className="rounded-2xl bg-slate-50 p-8 text-center"><b className="text-slate-800">Không có batch con theo bộ lọc hiện tại</b><div className="mt-3 flex justify-center gap-2"><Button onClick={() => setProcessingBatchFilter("all")} className="h-9 bg-white px-4 text-xs text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50">Bỏ lọc</Button><Button onClick={() => setProcessingView("list")} className="h-9 px-4 text-xs">Batch lớn</Button></div></div> : null}</div></div> : null}
              {processingView === "detail" && selectedAssignment ? <div className="grid gap-4"><div className="sticky top-3 z-10 rounded-2xl border border-blue-100 bg-white/95 p-4 shadow-sm backdrop-blur"><div className="flex flex-wrap items-start justify-between gap-3"><div><b className="font-mono text-sm text-slate-950">{selectedAssignment.rawBatch}</b><p className="mt-1 text-xs font-semibold text-slate-500">{selectedAssignment.source} {"·"} {selectedAssignment.month} {"·"} {selectedAssignment.category}</p></div><div className="flex flex-wrap gap-2"><Badge className={statusClass(selectedAssignment.status)}>{selectedAssignment.status}</Badge><Badge className="bg-white text-slate-700">{processingLockText(selectedAssignment)}</Badge></div></div><div className="mt-3 grid gap-3 md:grid-cols-5"><CollectionMetric label="Raw" value={String(selectedAssignment.input)} note="Đầu vào" /><CollectionMetric label="Đã xử lý" value={String(assignmentDone)} note="Có kết luận" /><CollectionMetric label="VALID" value={String(selectedAssignment.valid)} note="Đi gán nhãn" /><CollectionMetric label="REVIEW" value={String(selectedAssignment.review)} note="Cần xem lại" /><CollectionMetric label="REJECTED" value={String(selectedAssignment.rejected)} note="Loại" /></div></div><Card className="p-4"><div className="flex flex-wrap items-center justify-between gap-2"><div><h3 className="font-black text-slate-950">Raw trong batch</h3><p className="mt-1 text-xs font-semibold text-slate-500">Bấm raw để xem dữ liệu đầu vào của batch xử lý.</p></div><Badge className="bg-blue-50 text-blue-700">{processingRecords.length} raw</Badge></div>{isProcessingRecordsLoading ? <div className="mt-3 rounded-2xl bg-slate-50 p-6 text-center text-sm font-semibold text-slate-500">Đang tải raw trong batch...</div> : <div className="mt-3 grid gap-2">{processingRecords.map((record, index) => { const rawId = String(record.raw.raw_id); const status = getProcessingRecordStatus(record); return <button key={rawId} type="button" onClick={() => { setSelectedProcessingRawId(rawId); setProcessingView("work"); }} className={cn("grid gap-3 rounded-2xl border p-4 text-left transition md:grid-cols-[4rem_minmax(0,1fr)_10rem] md:items-center", selectedProcessingRawId === rawId ? "border-blue-200 bg-blue-50" : "border-slate-100 bg-white hover:border-blue-200")}><div className="font-mono text-xs font-black text-blue-700">#{index + 1}</div><div className="min-w-0"><b className="block truncate text-sm text-slate-950">{rawId}</b><p className="mt-1 truncate text-xs font-semibold text-slate-500">{textValue(record.raw.headline_raw)}</p><p className="mt-1 text-[11px] font-semibold text-slate-400">{textValue(record.raw.article_url)}</p></div><Badge className={statusClass(status)}>{status}</Badge></button>; })}{!processingRecords.length ? <div className="rounded-2xl bg-slate-50 p-6 text-center text-sm font-semibold text-slate-500">Batch này chưa có raw item.</div> : null}</div>}</Card><Card className="p-4"><div className="flex flex-wrap items-center justify-between gap-2"><div><h3 className="font-black text-slate-950">File xử lý</h3><p className="mt-1 text-xs font-semibold text-slate-500">Xuất file phụ trợ của batch con đang chọn.</p></div><Badge className="bg-slate-100 text-slate-600">{selectedAssignment.rawBatch}</Badge></div><div className="mt-3 grid gap-2 md:grid-cols-3">{processingExportFiles.map((file) => <button key={file.kind} type="button" onClick={() => downloadProcessingFile(file.kind)} className="rounded-2xl border border-slate-200 bg-slate-50 p-3 text-left transition hover:border-blue-200 hover:bg-blue-50"><span className="block text-xs font-black text-slate-900">{file.label}</span><span className="mt-1 block text-[11px] font-semibold text-slate-500">{file.note}</span></button>)}</div></Card></div> : null}
            </CardContent>
          </Card>
        </section>
      </>
    );
  }

  const selectedPhaseChecks = processingPhaseChecks(selectedProcessingRecord, selectedDraft);
  const processedCount = processingRecords.filter((record) => record.processed || processingSaveState[String(record.raw.raw_id)] === "saved").length;
  const readyCount = Math.max(0, processingRecords.length - processedCount);
  const processingSubmitChecks = processingBatchSubmitChecks(processedCount);
  const processingSubmitIssuePreview = processingBatchIssuePreview();
  const canSubmitProcessingBatch = canEditSelectedProcessing && processingRecords.length > 0 && processingSubmitChecks.every((check) => check.ok);
  const phaseIndex = Math.max(0, processingPhases.findIndex((phase) => phase.id === processingPhase));
  const goNextPhase = () => setProcessingPhase(processingPhases[Math.min(processingPhases.length - 1, phaseIndex + 1)]?.id ?? "review");
  const goPreviousPhase = () => setProcessingPhase(processingPhases[Math.max(0, phaseIndex - 1)]?.id ?? "intake");

  return (
    <>
      <PanelHero section="processing" />
      <section className="grid gap-4">
        {processingMessage ? <div className="rounded-2xl bg-white px-4 py-3 text-sm font-semibold text-slate-600 shadow-sm ring-1 ring-slate-100">{processingMessage}</div> : null}

        {processingView === "list" ? <Card>
          <CardHeader className="items-start justify-between gap-3 md:flex">
            <div><CardTitle>Batch xử lý</CardTitle><p className="mt-2 text-sm leading-6 text-slate-500">Chọn batch lớn trước, sau đó chọn batch con để nhận hoặc xem lại.</p></div>
            <Badge className="bg-blue-50 text-blue-700">{isProcessingLoading ? "Đang tải" : processingBatchGroups.length + " batch lớn"}</Badge>
          </CardHeader>
          <CardContent className="grid gap-4">
            <div className="grid gap-3 md:grid-cols-4"><CollectionMetric label="Batch lớn" value={String(processingBatchGroups.length)} note="Nhóm theo batch thu thập" /><CollectionMetric label="Batch con" value={String(visibleAssignments.length)} note="Có thể nhận/xem" /><CollectionMetric label="Raw đầu vào" value={processingTotals.input.toLocaleString("vi-VN")} note="Từ snapshot" /><CollectionMetric label="Cần xử lý" value={(processingTotals.input - processingTotals.valid - processingTotals.review - processingTotals.rejected).toLocaleString("vi-VN")} note="Chưa có processed" /></div>
            <Card className="p-4"><div className="flex flex-wrap items-center justify-between gap-2"><div><h3 className="font-black text-slate-950">Lượng việc mọi người đang giữ</h3><p className="mt-1 text-xs font-semibold text-slate-500">Dùng để cân nhắc trước khi nhận thêm; hệ thống chưa tự thu hồi hoặc khóa nhận.</p></div><Badge className="bg-blue-50 text-blue-700">{publicProcessorRows.length} processor</Badge></div><div className="mt-3 grid gap-2 md:grid-cols-4">{publicProcessorRows.map((item) => { const tone = item.heldRaw > 50 ? "bg-rose-50 ring-rose-200" : item.heldRaw > 20 ? "bg-amber-50 ring-amber-200" : "bg-emerald-50 ring-emerald-200"; return <div key={item.code} className={cn("rounded-2xl p-3 ring-1", tone)}><div className="flex items-center justify-between gap-2"><b className="font-mono text-sm text-slate-950">{item.code}</b><Badge className="bg-white text-slate-700">{item.heldBatches} batch</Badge></div><b className="mt-3 block text-xl text-slate-950">{item.heldRaw} raw đang giữ</b><div className="mt-2 flex justify-between text-[11px] font-bold text-slate-500"><span>Đã nộp {item.submitted}</span><span>Processed {item.processed}</span></div></div>; })}</div></Card>
            <div className="flex flex-wrap gap-2">{processingBatchFilterOptions.map((option) => <button key={option.value} type="button" onClick={() => setProcessingBatchFilter(option.value)} className={cn("rounded-full px-3 py-2 text-xs font-black ring-1 transition", processingBatchFilter === option.value ? "bg-blue-600 text-white ring-blue-600" : "bg-white text-slate-600 ring-slate-200 hover:bg-blue-50")}>{option.label} <span className="ml-1 opacity-70">{processingFilterCounts[option.value as keyof typeof processingFilterCounts] ?? 0}</span></button>)}</div>
            <div className="grid gap-3">{sortedProcessingBatchGroups.map((group) => <button key={group.id} type="button" onClick={() => handleOpenProcessingGroup(group.id)} className={cn("rounded-2xl border p-4 text-left transition", selectedProcessingParentId === group.id ? "border-blue-200 bg-blue-50" : "border-slate-100 bg-white hover:border-blue-200 hover:bg-blue-50/50")}><div className="flex flex-wrap items-start justify-between gap-2"><div><b className="font-mono text-sm text-slate-950">{group.label}</b><p className="mt-1 text-xs font-semibold text-slate-500">{group.sources.join(", ") || "--"} {"·"} {group.months.join(", ") || "--"} {"·"} {group.categories.length} category {"·"} collector {group.collectors.join(", ") || "--"}</p></div><div className="flex flex-wrap gap-2"><Badge className="bg-white text-slate-700">{group.assignments.length} batch con</Badge><Badge className={processingGroupStatus(group).className}>{processingGroupStatus(group).label}</Badge></div></div><div className="mt-3 flex justify-between text-xs font-bold text-slate-500"><span>{group.done}/{group.input} processed</span><span>{group.progress}%</span></div><Progress value={group.progress} className="mt-2 h-1.5" indicatorClassName="bg-blue-500" /><div className="mt-3 grid gap-2 text-xs font-bold text-slate-500 md:grid-cols-4"><span>Đang xử lý: {group.processing}</span><span>Đã nộp: {group.submitted}</span><span>VALID: {group.valid}</span><span>REVIEW/REJECT: {group.review + group.rejected}</span></div></button>)}{!processingBatchGroups.length ? <div className="rounded-2xl bg-slate-50 p-8 text-center"><b className="text-slate-800">Không có batch theo bộ lọc hiện tại</b><div className="mt-3"><Button onClick={() => setProcessingBatchFilter("all")} className="h-9 bg-white px-4 text-xs text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50">Bỏ lọc</Button></div></div> : null}</div>
          </CardContent>
        </Card> : null}


        {processingView === "group-info" && selectedProcessingGroup ? <Card className="p-4"><div className="flex flex-wrap items-start justify-between gap-3"><div><p className="text-xs font-black uppercase tracking-wide text-blue-600">Thông tin batch lớn</p><h3 className="mt-1 font-mono text-lg font-black text-slate-950">{selectedProcessingGroup.label}</h3><p className="mt-2 text-sm font-semibold text-slate-500">{selectedProcessingGroup.sources.join(", ") || "--"} {"·"} {selectedProcessingGroup.months.join(", ") || "--"} {"·"} {selectedProcessingGroup.categories.length} category</p></div><div className="flex flex-wrap gap-2"><Button onClick={handleBackProcessing} className="bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50">← Batch lớn</Button><Button onClick={handleShowProcessingRuns}>Xem batch con</Button></div></div><div className="mt-4 grid gap-3 md:grid-cols-5"><CollectionMetric label="Batch con" value={String(selectedProcessingGroup.assignments.length)} note="Trong batch lớn" /><CollectionMetric label="Raw" value={String(selectedProcessingGroup.input)} note="Đầu vào" /><CollectionMetric label="Đã xử lý" value={String(selectedProcessingGroup.done)} note="Có processed" /><CollectionMetric label="Chưa khóa" value={String(selectedProcessingGroup.unlocked)} note="Có thể nhận" /><CollectionMetric label="Tiến độ" value={selectedProcessingGroup.progress + "%"} note="Theo processed" /></div><Progress value={selectedProcessingGroup.progress} className="mt-4 h-2" indicatorClassName="bg-blue-500" /></Card> : null}

        {processingView === "runs" && !selectedProcessingGroup ? <Card><CardContent className="p-8 text-center"><b className="text-slate-800">Không có batch con theo bộ lọc hiện tại</b><div className="mt-3 flex justify-center gap-2"><Button onClick={() => setProcessingBatchFilter("all")} className="h-9 bg-white px-4 text-xs text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50">Bỏ lọc</Button><Button onClick={() => setProcessingView("list")} className="h-9 px-4 text-xs">Batch lớn</Button></div></CardContent></Card> : null}

        {processingView === "runs" && selectedProcessingGroup ? <Card>
          <CardHeader className="items-start justify-between gap-3 md:flex">
            <div><CardTitle>{selectedProcessingGroup.label}</CardTitle><p className="mt-2 text-sm leading-6 text-slate-500">Danh sách batch con xử lý trong batch lớn này.</p></div>
            <Button onClick={handleBackProcessing} className="bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50">{"← Batch lớn"}</Button>
          </CardHeader>
          <CardContent className="grid gap-3">
            <div className="grid gap-3 md:grid-cols-4"><CollectionMetric label="Batch con" value={String(selectedProcessingGroup.assignments.length)} note="Trong batch lớn" /><CollectionMetric label="Raw" value={String(selectedProcessingGroup.input)} note="Tổng đầu vào" /><CollectionMetric label="Đã xử lý" value={String(selectedProcessingGroup.done)} note="Có processed" /><CollectionMetric label="Chưa khóa" value={String(selectedProcessingGroup.unlocked)} note="Có thể nhận" /></div>
            <div className="grid gap-3">{selectedProcessingGroup.assignments.map((item) => { const done = item.valid + item.review + item.rejected; const progress = item.input > 0 ? Math.min(100, Math.round((done / item.input) * 100)) : 0; const lockedByOther = Boolean(item.assignee && item.assignee !== processingMember?.code); return <button key={item.id} type="button" onClick={() => handleOpenProcessingBatch(item)} className={cn("rounded-2xl border p-4 text-left transition", selectedAssignment?.id === item.id ? "border-blue-200 bg-blue-50" : "border-slate-100 bg-white hover:border-blue-200 hover:bg-blue-50/50")}><div className="flex flex-wrap items-start justify-between gap-2"><div><b className="font-mono text-sm text-slate-950">{item.rawBatch}</b><p className="mt-1 text-xs font-semibold text-slate-500">{item.source} {"·"} {item.month} {"·"} {item.category} {"·"} collector {item.collector || "--"}</p></div><div className="flex flex-wrap gap-2"><Badge className={statusClass(item.status)}>{item.status}</Badge>{item.sourceActive === false ? <Badge className="bg-amber-50 text-amber-800">Nguồn tạm dừng</Badge> : null}<Badge className="bg-white text-slate-700">{processingLockText(item)}</Badge></div></div><div className="mt-3 flex justify-between text-xs font-bold text-slate-500"><span>{done}/{item.input} processed</span><span>{progress}%</span></div><Progress value={progress} className="mt-2 h-1.5" indicatorClassName="bg-blue-500" /><div className="mt-3 flex justify-end"><span className={cn("rounded-xl px-3 py-2 text-xs font-black", lockedByOther || item.sourceActive === false ? "bg-slate-100 text-slate-500" : "bg-blue-600 text-white")}>{processingActionText(item)}</span></div></button>; })}</div>
          </CardContent>
        </Card> : null}


        {processingView === "batch-info" && selectedAssignment ? <Card><CardHeader className="items-start justify-between gap-3 md:flex"><div><p className="text-xs font-black uppercase tracking-wide text-blue-600">Thông tin batch con</p><CardTitle>{selectedAssignment.rawBatch}</CardTitle><p className="mt-2 text-sm leading-6 text-slate-500">{selectedAssignment.source} {"·"} {selectedAssignment.month} {"·"} {selectedAssignment.category} {"·"} collector {selectedAssignment.collector || "--"}</p></div><div className="flex flex-wrap gap-2"><Badge className={statusClass(selectedAssignment.status)}>{selectedAssignment.status}</Badge>{selectedAssignment.sourceActive === false ? <Badge className="bg-amber-50 text-amber-800">Nguồn tạm dừng</Badge> : null}<Badge className="bg-white text-slate-700">{processingLockText(selectedAssignment)}</Badge></div></CardHeader><CardContent className="grid gap-4">{selectedAssignment.sourceActive === false ? <div className="rounded-2xl bg-amber-50 p-3 text-sm font-bold text-amber-800 ring-1 ring-amber-200">{selectedAssignment.sourceSuspendedReason || "Nguồn đang tạm dừng theo quyết định PM."} Dữ liệu hiện có chỉ dùng để xem lại.</div> : null}<div className="grid gap-3 md:grid-cols-5"><CollectionMetric label="Raw" value={String(selectedAssignment.input)} note="Đầu vào" /><CollectionMetric label="VALID" value={String(selectedAssignment.valid)} note="Đi gán nhãn" /><CollectionMetric label="REVIEW" value={String(selectedAssignment.review)} note="Cần xem lại" /><CollectionMetric label="REJECTED" value={String(selectedAssignment.rejected)} note="Loại" /><CollectionMetric label="Processor" value={selectedAssignment.assignee || "Chưa khóa"} note={selectedAssignment.assignee ? "Đang xử lý" : "Chưa ai nhận"} /></div><div className="flex flex-wrap gap-2"><Button onClick={handleBackProcessing} className="bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50">← Batch con</Button>{!selectedAssignment.assignee && selectedAssignment.status === "READY" ? <Button onClick={handleClaimProcessingBatch} disabled={selectedAssignment.sourceActive === false}>{processingActionText(selectedAssignment)}</Button> : <Button onClick={handleShowProcessingDetail}>{processingActionText(selectedAssignment)}</Button>}</div></CardContent></Card> : null}

        {processingView === "detail" && selectedAssignment ? <Card>
          <CardHeader className="items-start justify-between gap-3 md:flex">
            <div><CardTitle>{selectedAssignment.rawBatch}</CardTitle><p className="mt-2 text-sm leading-6 text-slate-500">Danh sách raw trong batch. Bấm làm batch để khóa và mở workspace xử lý.</p></div>
            <div className="flex flex-wrap gap-2"><Button onClick={handleBackProcessing} className="bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50">{"← Danh sách batch"}</Button><Button onClick={() => selectedAssignment.assignee ? handleStartProcessingWork() : void handleClaimProcessingBatch()} disabled={selectedAssignmentSubmitted || Boolean(selectedAssignment.assignee && selectedAssignment.assignee !== processingMember?.code)}>{processingActionText(selectedAssignment)}</Button><Button onClick={handleSubmitProcessingBatch} disabled={!canSubmitProcessingBatch} className="bg-emerald-600 hover:bg-emerald-500">Nộp batch xử lý</Button></div>
          </CardHeader>
          <CardContent className="grid gap-4">
            <div className="grid gap-3 md:grid-cols-4"><CollectionMetric label="Raw" value={String(processingRecords.length)} note="Trong snapshot" /><CollectionMetric label="Đã xử lý" value={String(processedCount)} note="Có processed" /><CollectionMetric label="Còn lại" value={String(readyCount)} note="Chờ xử lý" /><CollectionMetric label="Processor" value={selectedAssignment.assignee || "Chưa khóa"} note={selectedAssignment.assignee ? "Processor đang xử lý" : "Batch chưa được khóa"} /></div>
            <Card className="border-slate-100 bg-slate-50/70 p-4 shadow-none"><div className="flex flex-wrap items-start justify-between gap-2"><div><h3 className="text-sm font-black text-slate-950">Checklist nộp batch</h3><p className="mt-1 text-xs font-semibold text-slate-500">Guide 02: batch chỉ nộp khi đã có processed, VALID sạch và REVIEW/REJECT có log.</p></div><Badge className={canSubmitProcessingBatch ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"}>{canSubmitProcessingBatch ? "Sẵn sàng nộp" : "Cần kiểm tra"}</Badge></div><div className="mt-3 grid gap-2 md:grid-cols-4">{processingSubmitChecks.map((check) => <div key={check.label} className={cn("rounded-2xl p-3 text-xs font-bold", check.ok ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700")}><CheckCircle2 className="mr-2 inline h-4 w-4" />{check.label}<span className="mt-1 block font-semibold text-slate-500">{check.note}</span></div>)}</div>{processingSubmitIssuePreview.length ? <div className="mt-3 grid gap-2">{processingSubmitIssuePreview.map((row) => <button key={row.rawId} type="button" onClick={() => handleStartProcessingWork(row.rawId)} className="rounded-xl bg-white px-3 py-2 text-left text-xs font-bold text-amber-700 ring-1 ring-amber-100"><b className="font-mono text-slate-950">{row.rawId}</b><span className="ml-2">{row.issues.join("; ")}</span></button>)}</div> : null}{processingDriveOutputs.length ? <div className="mt-3 grid gap-2"><b className="text-xs font-black uppercase tracking-wide text-emerald-700">File Drive đã tạo</b><div className="grid gap-2 md:grid-cols-2">{processingDriveOutputs.map((file) => file.webViewLink ? <a key={file.id || file.name} href={file.webViewLink} target="_blank" rel="noreferrer" className="rounded-xl bg-white px-3 py-2 text-xs font-bold text-emerald-700 ring-1 ring-emerald-100">{file.name || "Mở file Drive"}</a> : <span key={file.id || file.name} className="rounded-xl bg-white px-3 py-2 text-xs font-bold text-slate-600 ring-1 ring-slate-100">{file.name || file.id || "Drive output"}</span>)}</div></div> : null}</Card>
            {isProcessingRecordsLoading ? <div className="rounded-2xl bg-slate-50 p-6 text-center text-sm font-semibold text-slate-500">Đang tải raw trong batch...</div> : <div className="grid gap-2">{processingRecords.map((record, index) => { const rawId = String(record.raw.raw_id); const status = getProcessingRecordStatus(record); return <button key={rawId} type="button" onClick={() => handleStartProcessingWork(rawId)} className={cn("grid gap-3 rounded-2xl border p-4 text-left transition md:grid-cols-[4rem_minmax(0,1fr)_10rem] md:items-center", selectedProcessingRawId === rawId ? "border-blue-200 bg-blue-50" : "border-slate-100 bg-white hover:border-blue-200")}><div className="font-mono text-xs font-black text-blue-700">#{index + 1}</div><div className="min-w-0"><b className="block truncate text-sm text-slate-950">{rawId}</b><p className="mt-1 truncate text-xs font-semibold text-slate-500">{textValue(record.raw.headline_raw)}</p><p className="mt-1 text-[11px] font-semibold text-slate-400">{textValue(record.raw.article_url)}</p></div><Badge className={statusClass(status)}>{status}</Badge></button>; })}{!processingRecords.length ? <div className="rounded-2xl bg-slate-50 p-6 text-center text-sm font-semibold text-slate-500">Batch này chưa có raw item.</div> : null}</div>}
          </CardContent>
        </Card> : null}

        {processingView === "work" && selectedAssignment && selectedProcessingRecord && selectedDraft ? <Card>
          <CardHeader className="items-start justify-between gap-3 md:flex">
            <div><CardTitle>Workspace xử lý</CardTitle><p className="mt-2 text-sm leading-6 text-slate-500">{selectedAssignment.rawBatch} {"·"} {selectedRawId}</p></div>
            <div className="flex flex-wrap gap-2"><Button onClick={handleBackProcessing} className="bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50">← Raw trong batch</Button><Badge className={statusClass(getProcessingRecordStatus(selectedProcessingRecord))}>{getProcessingRecordStatus(selectedProcessingRecord)}</Badge></div>
          </CardHeader>
          <CardContent className="grid gap-4">
            <div className="grid gap-2 md:grid-cols-6">{processingPhases.map((phase, index) => <button key={phase.id} type="button" onClick={() => setProcessingPhase(phase.id)} className={cn("rounded-2xl border p-3 text-left transition", processingPhase === phase.id ? "border-blue-200 bg-blue-50 text-blue-800" : "border-slate-100 bg-white text-slate-500 hover:border-blue-200")}><span className="text-[11px] font-black uppercase tracking-wide">{"Bước "}{index + 1}</span><b className="mt-1 block text-sm">{phase.label}</b></button>)}</div>
            <Card className="border-blue-100 bg-blue-50/40 p-4 shadow-none"><div className="flex flex-wrap items-start justify-between gap-3"><div><p className="text-xs font-black uppercase tracking-wide text-blue-600">{processingPhases[phaseIndex]?.label}</p><h3 className="mt-1 text-lg font-black text-slate-950">{processingPhases[phaseIndex]?.hint}</h3></div><div className="flex gap-2"><Button onClick={goPreviousPhase} disabled={phaseIndex === 0} className="bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50">{"Trước"}</Button><Button onClick={goNextPhase} disabled={phaseIndex === processingPhases.length - 1}>{"Tiếp"}</Button></div></div><details className="mt-4 rounded-2xl bg-white/80 p-3 text-sm font-semibold text-slate-600 ring-1 ring-blue-100"><summary className="cursor-pointer text-sm font-black text-blue-700">Xem hướng dẫn nhanh</summary><div className="mt-3 grid gap-3 md:grid-cols-[minmax(0,.9fr)_minmax(0,1.1fr)]"><div><b className="text-slate-950">Mục tiêu</b><p className="mt-1 leading-6">{processingQuickGuide(processingPhase).goal}</p><b className="mt-3 block text-slate-950">Nếu chưa ổn</b><p className="mt-1 leading-6">{processingQuickGuide(processingPhase).next}</p></div><div><b className="text-slate-950">Cần kiểm</b><ul className="mt-2 grid gap-1">{processingQuickGuide(processingPhase).checks.map((item) => <li key={item} className="rounded-xl bg-slate-50 px-3 py-2">{item}</li>)}</ul></div></div></details><div className="mt-4 rounded-2xl bg-white/70 p-3 ring-1 ring-blue-100"><div className="flex flex-wrap items-center justify-between gap-2"><b className="text-sm text-slate-950">Hệ thống kiểm tra</b><div className="flex flex-wrap gap-2 text-[11px] font-bold text-slate-500"><span className="rounded-full bg-emerald-50 px-2 py-1 text-emerald-700">Xanh: ổn</span><span className="rounded-full bg-amber-50 px-2 py-1 text-amber-700">Vàng: cần xem lại</span><span className="rounded-full bg-rose-50 px-2 py-1 text-rose-700">Đỏ: lỗi nặng</span></div></div><p className="mt-2 text-xs font-semibold text-slate-500">Nếu chưa ổn: sửa ở bước phù hợp nếu sửa được; nếu thiếu dữ liệu gốc thì để REVIEW và ghi note ở bước 6.</p><div className="mt-3 grid gap-2 md:grid-cols-3">{selectedPhaseChecks.map((check) => <div key={check.label} className={cn("rounded-2xl p-3 text-xs font-bold", check.ok ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700")}><CheckCircle2 className="mr-2 inline h-4 w-4" />{check.label}<span className="mt-1 block font-semibold text-slate-500">{check.note}</span></div>)}</div></div></Card>

            {processingPhase === "intake" ? <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_18rem]"><Card className="p-4"><div className="flex flex-wrap items-start justify-between gap-2"><div><h3 className="font-black text-slate-950">Snapshot đầu vào</h3><p className="mt-1 text-sm font-semibold text-slate-500">Snapshot raw · chỉ đọc · chỉnh sửa lưu ở processed.</p></div><Badge className="bg-blue-50 text-blue-700">{selectedAssignment.rawSnapshotId ? "Có snapshot" : "Theo batch"}</Badge></div><div className="mt-4 grid gap-3 md:grid-cols-3"><CollectionMetric label="Batch xử lý" value={selectedAssignment.rawBatch} note="processing run" /><CollectionMetric label="Raw trong batch" value={String(processingRecords.length)} note="raw_articles" /><CollectionMetric label="Ảnh" value={processingImageUrl(selectedProcessingRecord) ? "Có" : "Thiếu"} note="image_manifest" /></div><div className="mt-4 grid gap-2 text-xs font-semibold text-slate-600 md:grid-cols-2"><div className="rounded-xl bg-slate-50 px-3 py-2"><span className="block text-slate-400">raw_id đang xem</span><b className="break-words text-slate-800">{selectedRawId}</b></div><div className="rounded-xl bg-slate-50 px-3 py-2"><span className="block text-slate-400">crawl_batch_id</span><b className="break-words text-slate-800">{textValue(selectedProcessingRecord.raw.crawl_batch_id)}</b></div><div className="rounded-xl bg-slate-50 px-3 py-2"><span className="block text-slate-400">source/category</span><b className="break-words text-slate-800">{textValue(selectedProcessingRecord.raw.source_id)} {"·"} {textValue(selectedProcessingRecord.raw.project_category)}</b></div><div className="rounded-xl bg-slate-50 px-3 py-2"><span className="block text-slate-400">snapshot path</span><b className="break-words text-slate-800">03_Processed_Data/01_Input_Snapshots</b></div></div></Card><Card className="p-4"><h3 className="font-black text-slate-950">Không được làm</h3><div className="mt-3 grid gap-2">{blockedActions.map((item) => <div key={item} className="rounded-xl bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700">{item}</div>)}</div></Card></div> : null}

            {processingPhase === "schema" ? <Card className="p-4"><div className="flex flex-wrap items-start justify-between gap-2"><div><h3 className="font-black text-slate-950">Schema raw chỉ đọc</h3><p className="mt-1 text-sm font-semibold text-slate-500">Kiểm từng field từ snapshot raw. Field cần sửa sẽ được xử lý ở bản processed.</p></div><Badge className="bg-slate-100 text-slate-600">{rawFieldCompleteness(selectedProcessingRecord)}/{requiredRawFields.length} field</Badge></div><div className="mt-3 grid gap-2 text-xs font-semibold text-slate-600 md:grid-cols-2">{requiredRawFields.map((field) => { const value = selectedProcessingRecord.raw[field]; const canCopy = shouldCopyProcessingField(field); const canOpen = shouldOpenProcessingField(field, value); return <div key={field} className="rounded-xl bg-slate-50 px-3 py-2"><div className="flex items-center justify-between gap-2"><span className="block text-slate-400">{field}</span><Badge className={value ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"}>{value ? "Có" : "Thiếu"}</Badge></div><b className="mt-1 block break-words text-slate-800">{textValue(value)}</b>{canCopy || canOpen ? <div className="mt-2 flex flex-wrap gap-2">{canCopy ? <Button type="button" onClick={() => copyProcessingText(field, value)} className="h-7 bg-white px-2 text-[11px] text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50">Copy</Button> : null}{canOpen ? <Button type="button" onClick={() => openProcessingUrl(field, value)} className="h-7 bg-white px-2 text-[11px] text-blue-700 ring-1 ring-blue-100 hover:bg-blue-50"><ExternalLink className="mr-1 h-3 w-3" />Mở link</Button> : null}</div> : null}</div>; })}</div></Card> : null}

            {processingPhase === "text-metadata" ? <Card className="p-4"><h3 className="font-black text-slate-950">Text & metadata processed</h3><div className="mt-4 grid gap-3 md:grid-cols-2"><ManualTextarea label="headline_annotation" value={selectedDraft.headlineAnnotation} onChange={(value) => updateProcessingDraft(selectedRawId, { headlineAnnotation: value })} minRows={5} /><ManualTextarea label="lead_clean" value={selectedDraft.leadClean} onChange={(value) => updateProcessingDraft(selectedRawId, { leadClean: value })} minRows={5} /><div className="md:col-span-2"><ManualTextarea label="body_excerpt_clean" value={selectedDraft.bodyExcerptClean} onChange={(value) => updateProcessingDraft(selectedRawId, { bodyExcerptClean: value })} minRows={8} /></div><label className="grid gap-1 text-xs font-bold text-slate-500">project_category<select value={selectedDraft.projectCategory} onChange={(event) => updateProcessingDraft(selectedRawId, { projectCategory: event.target.value })} className="h-10 rounded-lg border border-input bg-white px-3 text-sm font-semibold text-slate-800">{OFFICIAL_CATEGORIES.map((cat) => <option key={cat.code} value={cat.code}>{cat.code} - {cat.name}</option>)}</select></label><label className="grid gap-1 text-xs font-bold text-slate-500">metadata_quality_status<select value={selectedDraft.metadataQualityStatus} onChange={(event) => updateProcessingDraft(selectedRawId, { metadataQualityStatus: event.target.value as ProcessingDraft["metadataQualityStatus"] })} className="h-10 rounded-lg border border-input bg-white px-3 text-sm font-semibold text-slate-800">{qualityStatusOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label><label className="grid gap-1 text-xs font-bold text-slate-500">text_quality_status<select value={selectedDraft.textQualityStatus} onChange={(event) => updateProcessingDraft(selectedRawId, { textQualityStatus: event.target.value as ProcessingDraft["textQualityStatus"] })} className="h-10 rounded-lg border border-input bg-white px-3 text-sm font-semibold text-slate-800">{qualityStatusOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label></div></Card> : null}

            {processingPhase === "image" ? <Card className="p-4"><div className="flex flex-wrap items-start justify-between gap-2"><div><h3 className="font-black text-slate-950">Ảnh</h3><p className="mt-1 text-sm font-semibold text-slate-500">Đối chiếu ảnh với chính trang bài báo; không thay ảnh raw gốc tại bước này.</p></div><div className="flex flex-wrap gap-2">{processingArticleUrl(selectedProcessingRecord) ? <Button type="button" onClick={() => openProcessingUrl("article_url", processingArticleUrl(selectedProcessingRecord))} className="h-9 bg-white px-3 text-xs text-blue-700 ring-1 ring-blue-100 hover:bg-blue-50"><ExternalLink className="mr-1 h-3 w-3" />Mở bài gốc</Button> : null}{processingImageUrl(selectedProcessingRecord) ? <Button type="button" onClick={() => openProcessingUrl("image_url", processingImageUrl(selectedProcessingRecord))} className="h-9 bg-white px-3 text-xs text-blue-700 ring-1 ring-blue-100 hover:bg-blue-50"><ExternalLink className="mr-1 h-3 w-3" />Mở ảnh</Button> : null}{processingImageUrl(selectedProcessingRecord) ? <Button type="button" onClick={() => copyProcessingText("image_url", processingImageUrl(selectedProcessingRecord))} className="h-9 bg-white px-3 text-xs text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50">Copy URL</Button> : null}</div></div><div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,.9fr)_minmax(0,1.1fr)]"><div className="overflow-hidden rounded-2xl bg-slate-50 ring-1 ring-slate-100">{processingImageUrl(selectedProcessingRecord) ? <img src={processingImageUrl(selectedProcessingRecord)} alt={String(selectedProcessingRecord.raw.headline_raw ?? "Ảnh bài báo")} className="max-h-[24rem] w-full object-contain" /> : <div className="grid min-h-[16rem] place-items-center p-6 text-center text-sm font-semibold text-slate-500">Chưa có URL ảnh để preview.</div>}</div><div className="grid content-start gap-3"><label className="grid gap-1 text-xs font-bold text-slate-500">image_quality_status<select value={selectedDraft.imageQualityStatus} onChange={(event) => updateProcessingDraft(selectedRawId, { imageQualityStatus: event.target.value as ProcessingDraft["imageQualityStatus"] })} className="h-10 rounded-lg border border-input bg-white px-3 text-sm font-semibold text-slate-800">{imageQualityStatusOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label><div className="rounded-xl bg-blue-50 p-3 text-xs font-semibold leading-5 text-blue-800"><b>PASS:</b> ảnh nằm trong bài hoặc là <code>og:image</code> do chính trang bài đó khai báo. Ảnh minh họa, ảnh tư liệu hoặc không mô tả sát headline vẫn được chấp nhận.</div><div className="rounded-xl bg-rose-50 p-3 text-xs font-semibold leading-5 text-rose-800"><b>Không PASS:</b> ảnh thuộc bài khác/khu vực bài liên quan, logo báo, avatar, banner, placeholder, tracking pixel hoặc file hỏng. Chưa chắc thì chọn REVIEW, không đoán.</div><div className="grid gap-2 text-xs font-semibold text-slate-600 md:grid-cols-2">{["image_url", "local_image_path", "image_width", "image_height", "file_size_bytes", "sha256", "download_status", "is_main_image", "is_placeholder"].map((field) => { const value = selectedProcessingRecord.image?.[field] ?? (field === "image_url" ? selectedProcessingRecord.raw.thumbnail_url : null); const canCopy = shouldCopyProcessingField(field); const canOpen = shouldOpenProcessingField(field, value); return <div key={field} className="rounded-xl bg-slate-50 px-3 py-2"><span className="block text-slate-400">{field}</span><b className="break-words text-slate-800">{textValue(value)}</b>{canCopy || canOpen ? <div className="mt-2 flex flex-wrap gap-2">{canCopy ? <Button type="button" onClick={() => copyProcessingText(field, value)} className="h-7 bg-white px-2 text-[11px] text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50">Copy</Button> : null}{canOpen ? <Button type="button" onClick={() => openProcessingUrl(field, value)} className="h-7 bg-white px-2 text-[11px] text-blue-700 ring-1 ring-blue-100 hover:bg-blue-50">Mở</Button> : null}</div> : null}</div>; })}</div><span className="rounded-xl bg-slate-50 p-3 text-xs font-semibold text-slate-500"><code>download_status=success</code> chỉ xác nhận file tải/mở được, không tự chứng minh ảnh thuộc đúng bài. Nếu REVIEW/REJECT, ghi căn cứ ở bước Review; raw gốc vẫn giữ nguyên.</span></div></div></Card> : null}

            {processingPhase === "dedup-event" ? <Card className="p-4"><h3 className="font-black text-slate-950">{"Trùng lặp & sự kiện"}</h3><div className="mt-4 grid gap-3 md:grid-cols-2"><label className="grid gap-1 text-xs font-bold text-slate-500">duplicate_status<select value={selectedDraft.duplicateStatus} onChange={(event) => updateProcessingDraft(selectedRawId, { duplicateStatus: event.target.value as ProcessingDraft["duplicateStatus"] })} className="h-10 rounded-lg border border-input bg-white px-3 text-sm font-semibold text-slate-800">{duplicateStatusOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label><ManualTextarea label="dedup_event_note" value={selectedDraft.processingNote} onChange={(value) => updateProcessingDraft(selectedRawId, { processingNote: value })} placeholder={"Ghi URL/headline nghi trùng, cùng sự kiện, hoặc lý do giữ mẫu..."} /></div><div className="mt-4 grid gap-2 md:grid-cols-2">{["duplicate_clusters.csv", "event_clusters.csv"].map((file) => <div key={file} className="rounded-2xl bg-slate-50 p-3 text-xs font-bold text-slate-600"><GitCompareArrows className="mr-2 inline h-4 w-4 text-blue-600" />{file}</div>)}</div></Card> : null}

            {processingPhase === "review" ? <Card className="p-4"><div className="flex flex-wrap items-start justify-between gap-3"><div><h3 className="font-black text-slate-950">Kết luận mẫu</h3><p className="mt-1 text-sm font-semibold text-slate-500">VALID đi annotation-ready; REVIEW trả Thu thập/duyệt lại; REJECTED vào báo cáo loại.</p></div><Button onClick={() => handleSaveProcessedRecord(selectedRawId)} disabled={!canEditSelectedProcessing || processingSaveState[selectedRawId] === "saving"}>{processingSaveState[selectedRawId] === "saving" ? "Đang lưu..." : processingSaveState[selectedRawId] === "saved" ? "Đã lưu" : "Lưu bản processed"}</Button></div><div className="mt-4 grid gap-3 md:grid-cols-2"><label className="grid gap-1 text-xs font-bold text-slate-500">overall_status<select value={selectedDraft.overallStatus} onChange={(event) => updateProcessingDraft(selectedRawId, { overallStatus: event.target.value as ProcessingDraft["overallStatus"] })} className="h-10 rounded-lg border border-input bg-white px-3 text-sm font-semibold text-slate-800">{overallStatusOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label><label className="grid gap-1 text-xs font-bold text-slate-500">rejection_reason<select value={selectedDraft.rejectionReason} onChange={(event) => updateProcessingDraft(selectedRawId, { rejectionReason: event.target.value })} className="h-10 rounded-lg border border-input bg-white px-3 text-sm font-semibold text-slate-800"><option value="">Không loại</option>{REJECTION_REASONS.map((reason) => <option key={reason} value={reason}>{reason}</option>)}</select></label><ManualTextarea label="processing_note / decision_log" value={selectedDraft.processingNote} onChange={(value) => updateProcessingDraft(selectedRawId, { processingNote: value })} placeholder="Ghi quyết định xử lý, lý do review/reject hoặc điểm cần nhóm trưởng duyệt..." /></div>{processingPostSaveAction?.savedRawId === selectedRawId ? <div className="mt-4 rounded-2xl border border-emerald-100 bg-emerald-50 p-4"><b className="text-sm font-black text-emerald-800">Đã lưu raw này</b><p className="mt-1 text-xs font-semibold text-emerald-700">Bạn muốn làm tiếp raw kế tiếp hay quay về danh sách raw của batch?</p><div className="mt-3 flex flex-wrap gap-2"><Button onClick={handleContinueNextProcessingRaw} className="bg-emerald-600 text-white hover:bg-emerald-700">Làm raw tiếp theo</Button><Button onClick={handleBackToProcessingRawList} className="bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50">Về danh sách raw</Button></div></div> : null}<div className="mt-4 grid gap-2 md:grid-cols-3">{expectedReports.map((report) => <button key={report} type="button" onClick={() => downloadProcessingFile(report === "Processing_Summary" ? "summary" : report === "Rejection_Report" ? "rejection" : report === "Image_Report" ? "image-report" : report === "Deduplication_Report" ? "dedup" : "checklist")} className="rounded-2xl bg-slate-50 p-3 text-left text-xs font-bold text-slate-600 hover:bg-blue-50"><FileCheck2 className="mr-2 inline h-4 w-4 text-blue-600" />{report}</button>)}</div></Card> : null}
          </CardContent>
        </Card> : null}
        {isProcessingMemberView && selectedAssignment && selectedReturnToCollection > 0 ? <Card className="border-amber-200 bg-amber-50/70 p-4"><div className="flex flex-wrap items-center justify-between gap-3"><div><h3 className="font-black text-amber-950">Cần Role 1 sửa dữ liệu gốc?</h3><p className="mt-1 text-xs font-semibold leading-5 text-amber-800">Gửi yêu cầu cho PM duyệt. Hệ thống không sửa raw cũ; khi được duyệt sẽ cấp batch sửa 1 raw với raw_id mới.</p></div><Button onClick={handleReturnReviewToCollection} className="bg-amber-600 text-white hover:bg-amber-700">Gửi {selectedReturnToCollection} yêu cầu cho PM</Button></div></Card> : null}
      </section>
    </>
  );

}

function AnnotationPanel({ accessToken, profile, activeMember }: { accessToken?: string; profile?: AuthProfile; activeMember?: ProjectMember | null }) {
  type AnnotationTab = "batches" | "label" | "review" | "progress";
  type BinaryLabel = 0 | 1;
  type ConfidenceValue = 1 | 2 | 3;
  type AnnotationDraftState = {
    clickbaitLabel: BinaryLabel;
    HED: BinaryLabel;
    BST: BinaryLabel;
    ATT: BinaryLabel;
    SLF: BinaryLabel;
    FSD: BinaryLabel;
    CGB: BinaryLabel;
    EI: BinaryLabel;
    clickbaitEvidence: string;
    strategyEvidence: string;
    confidence: ConfidenceValue;
    needsReview: BinaryLabel;
    annotationNote: string;
  };
  type AnnotationAssignment = {
    id: string;
    annotationBatchId: string;
    sampleId: string;
    headline: string;
    status: "NOT_STARTED" | "IN_PROGRESS" | "SUBMITTED" | "REVIEWED";
    assignedAt: string;
    annotatorId: string | null;
    annotatorCode: string;
    annotatorName: string | null;
    dueAt: string | null;
    submittedAt: string | null;
    requiredAnnotators: number;
    draft: Record<string, unknown> | null;
    submission: Record<string, unknown> | null;
  };
  type ManagerSample = {
    sampleId: string;
    headline: string;
    publishMonth: string | null;
    projectBatchId: string | null;
    projectBatchCode: string | null;
    projectBatchTitle: string | null;
    projectBatchMonthStart: string | null;
    projectBatchMonthEnd: string | null;
    requiredAnnotators: number;
  };
  type ManagerAssignment = {
    id: string;
    annotation_batch_id: string;
    sample_id: string;
    annotator_id: string | null;
    status: string;
    assigned_at: string;
    due_at: string | null;
    submitted_at: string | null;
    assignment_note: string | null;
    annotatorCode: string;
    annotatorName: string | null;
    confidence: number | null;
    needsReview: boolean;
  };
  type ManagerOverview = {
    generatedAt: string;
    samples: ManagerSample[];
    assignments: ManagerAssignment[];
    projectBatches: Array<{ id: string; code: string | null; title: string | null; monthStart: string | null; monthEnd: string | null; status: string | null }>;
  };
  type AnnotationStats = { readySamples: number; assignments: number; submitted: number; notStarted: number; inProgress: number; reviewQueue: number };

  const annotationMember = activeMember?.team === "Annotation" ? activeMember : annotationMembers.find((member) => profile?.full_name?.startsWith(member.code));
  const isManagerView = profile?.role === "PROJECT_MANAGER" || profile?.role === "STUDENT_LEADER";
  const canAnnotate = profile?.role === "ANNOTATION_MEMBER";
  const annotationActingMemberCode = activeMember?.team === "Annotation" ? activeMember.code : "";
  const annotationTabs: Array<{ id: AnnotationTab; label: string; hint: string }> = [
    { id: "batches", label: "Hàng mẫu", hint: "Mẫu đã nhận, nháp và mẫu đã nộp." },
    { id: "label", label: "Gán nhãn", hint: "Chỉ xem headline, không xem nguồn hay nhãn người khác." },
    { id: "review", label: "Cần xem lại", hint: "Mẫu confidence thấp hoặc needs_review = 1." },
    { id: "progress", label: "Tiến độ", hint: "Số mẫu đã nhận, đang làm và đã nộp." }
  ];
  const strategyOptions: Array<{ key: keyof Pick<AnnotationDraftState, "HED" | "BST" | "ATT" | "SLF" | "FSD" | "CGB" | "EI">; label: string; name: string; note: string; question: string }> = [
    { key: "HED", label: "HED", name: "Hedges", note: "Giảm mức cam kết", question: "Headline có làm giảm độ chắc chắn không?" },
    { key: "BST", label: "BST", name: "Boosters", note: "Tăng mức chắc chắn", question: "Headline có khẳng định rất mạnh không?" },
    { key: "ATT", label: "ATT", name: "Attitude", note: "Thái độ/đánh giá", question: "Headline có đánh giá tốt, xấu, đáng lo không?" },
    { key: "SLF", label: "SLF", name: "Self-mention", note: "Tự đề cập", question: "Người viết hoặc tòa soạn tự xuất hiện không?" },
    { key: "FSD", label: "FSD", name: "Forward reference", note: "Trỏ về phần sau", question: "Headline có hứa hẹn nội dung sẽ giải thích phía sau không?" },
    { key: "CGB", label: "CGB", name: "Curiosity gap", note: "Khoảng trống tò mò", question: "Headline có giấu/nhử thông tin để kích tò mò không?" },
    { key: "EI", label: "EI", name: "Emotional intensifier", note: "Cảm xúc mạnh", question: "Headline có dùng từ cảm xúc cường độ cao không?" }
  ];
  const annotatorChecklist = [
    "Chỉ dựa trên headline_annotation.",
    "Không dùng nguồn báo, URL, category, ảnh hoặc lead.",
    "Gán clickbait độc lập với bảy strategy.",
    "Strategy nào bằng 1 thì evidence phải là cụm xuất hiện trong headline.",
    "Nếu còn phân vân, chọn confidence = 1 và needs_review = 1."
  ];

  const [annotationTab, setAnnotationTab] = useState<AnnotationTab>("batches");
  const [annotationAssignments, setAnnotationAssignments] = useState<AnnotationAssignment[]>([]);
  const [annotationStats, setAnnotationStats] = useState<AnnotationStats>({ readySamples: 0, assignments: 0, submitted: 0, notStarted: 0, inProgress: 0, reviewQueue: 0 });
  const [annotationDrafts, setAnnotationDrafts] = useState<Record<string, AnnotationDraftState>>({});
  const [managerOverview, setManagerOverview] = useState<ManagerOverview | null>(null);
  const [managerBatchFilter, setManagerBatchFilter] = useState("ALL");
  const [managerMonthFilter, setManagerMonthFilter] = useState("ALL");
  const [managerStatusFilter, setManagerStatusFilter] = useState("ALL");
  const [managerAnnotatorFilter, setManagerAnnotatorFilter] = useState("ALL");
  const [selectedAnnotationId, setSelectedAnnotationId] = useState("");
  const [annotationMessage, setAnnotationMessage] = useState("Đang tải việc gán nhãn...");
  const [annotationErrorId, setAnnotationErrorId] = useState("");
  const [isAnnotationLoading, setIsAnnotationLoading] = useState(false);
  const [isAnnotationSaving, setIsAnnotationSaving] = useState(false);
  const [lastSubmittedAnnotationId, setLastSubmittedAnnotationId] = useState("");

  const selectedAssignment = annotationAssignments.find((assignment) => assignment.id === selectedAnnotationId) ?? annotationAssignments.find((assignment) => assignment.status !== "SUBMITTED" && assignment.status !== "REVIEWED") ?? annotationAssignments[0] ?? null;
  const selectedDraft = selectedAssignment ? annotationDrafts[selectedAssignment.id] : null;
  const reviewAssignments = annotationAssignments.filter((assignment) => {
    const draft = annotationDrafts[assignment.id];
    return draft?.needsReview === 1 || draft?.confidence === 1;
  });
  const managerAssignmentsBySample = useMemo(() => {
    const groups = new Map<string, ManagerAssignment[]>();
    for (const assignment of managerOverview?.assignments ?? []) {
      groups.set(assignment.sample_id, [...(groups.get(assignment.sample_id) ?? []), assignment]);
    }
    return groups;
  }, [managerOverview]);
  const managerSampleRows = useMemo(() => {
    const now = Date.now();
    return (managerOverview?.samples ?? []).map((sample) => {
      const assignments = managerAssignmentsBySample.get(sample.sampleId) ?? [];
      const submittedAssignments = assignments.filter((assignment) => assignment.status === "SUBMITTED" || assignment.status === "REVIEWED");
      const heldAssignments = assignments.filter((assignment) => {
        if (assignment.status === "SUBMITTED" || assignment.status === "REVIEWED") return false;
        const assignedAt = Date.parse(assignment.assigned_at);
        return Number.isFinite(assignedAt) && now - assignedAt >= 24 * 60 * 60 * 1000;
      });
      const reviewAssignments = assignments.filter((assignment) => assignment.needsReview || assignment.confidence === 1);
      const lastActivityAt = assignments.reduce<string | null>((latest, assignment) => {
        const candidate = assignment.submitted_at || assignment.assigned_at;
        if (!candidate) return latest;
        return !latest || Date.parse(candidate) > Date.parse(latest) ? candidate : latest;
      }, null);
      const covered = submittedAssignments.length >= sample.requiredAnnotators;
      const state = assignments.length === 0 ? "UNCLAIMED" : covered ? "COVERED" : "IN_PROGRESS";
      return {
        ...sample,
        assignments,
        assignmentCount: assignments.length,
        submittedCount: submittedAssignments.length,
        covered,
        state,
        heldCount: heldAssignments.length,
        reviewCount: reviewAssignments.length,
        needsAttention: heldAssignments.length > 0 || reviewAssignments.length > 0,
        annotatorCodes: [...new Set(assignments.map((assignment) => assignment.annotatorCode).filter((code) => code !== "--"))],
        lastActivityAt
      };
    });
  }, [managerAssignmentsBySample, managerOverview]);
  const managerBatchOptions = useMemo(() => {
    const options = new Map<string, string>();
    for (const sample of managerOverview?.samples ?? []) {
      if (sample.projectBatchId) options.set(sample.projectBatchId, sample.projectBatchCode || sample.projectBatchTitle || sample.projectBatchId);
    }
    return [...options.entries()].sort((a, b) => a[1].localeCompare(b[1], "vi"));
  }, [managerOverview]);
  const managerMonthOptions = useMemo(() => [...new Set((managerOverview?.samples ?? []).map((sample) => sample.publishMonth).filter(Boolean) as string[])].sort(), [managerOverview]);
  const filteredManagerSamples = useMemo(() => managerSampleRows.filter((sample) => {
    if (managerBatchFilter !== "ALL" && sample.projectBatchId !== managerBatchFilter) return false;
    if (managerMonthFilter !== "ALL" && sample.publishMonth !== managerMonthFilter) return false;
    if (managerAnnotatorFilter !== "ALL") {
      if (managerAnnotatorFilter === "UNASSIGNED" && sample.assignmentCount > 0) return false;
      if (managerAnnotatorFilter !== "UNASSIGNED" && !sample.annotatorCodes.includes(managerAnnotatorFilter)) return false;
    }
    if (managerStatusFilter === "UNCLAIMED" && sample.state !== "UNCLAIMED") return false;
    if (managerStatusFilter === "IN_PROGRESS" && sample.state !== "IN_PROGRESS") return false;
    if (managerStatusFilter === "COVERED" && sample.state !== "COVERED") return false;
    if (managerStatusFilter === "ATTENTION" && !sample.needsAttention) return false;
    return true;
  }), [managerAnnotatorFilter, managerBatchFilter, managerMonthFilter, managerSampleRows, managerStatusFilter]);
  const managerCoverage = useMemo(() => {
    const readySamples = filteredManagerSamples.length;
    const assignedSamples = filteredManagerSamples.filter((sample) => sample.assignmentCount > 0).length;
    const coveredSamples = filteredManagerSamples.filter((sample) => sample.covered).length;
    const doubleCovered = filteredManagerSamples.filter((sample) => sample.requiredAnnotators === 2 && sample.covered).length;
    const tripleCovered = filteredManagerSamples.filter((sample) => sample.requiredAnnotators === 3 && sample.covered).length;
    const requiredAssignments = filteredManagerSamples.reduce((sum, sample) => sum + sample.requiredAnnotators, 0);
    const submittedAssignments = filteredManagerSamples.reduce((sum, sample) => sum + Math.min(sample.submittedCount, sample.requiredAnnotators), 0);
    const attentionSamples = filteredManagerSamples.filter((sample) => sample.needsAttention).length;
    return { readySamples, assignedSamples, coveredSamples, doubleCovered, tripleCovered, requiredAssignments, submittedAssignments, attentionSamples };
  }, [filteredManagerSamples]);
  const managerProjectProgress = useMemo(() => {
    const groups = new Map<string, typeof filteredManagerSamples>();
    for (const sample of filteredManagerSamples) {
      const key = sample.projectBatchId || "UNMAPPED";
      groups.set(key, [...(groups.get(key) ?? []), sample]);
    }
    return [...groups.entries()].map(([projectBatchId, samples]) => ({
      projectBatchId,
      code: samples[0]?.projectBatchCode || (projectBatchId === "UNMAPPED" ? "Chưa liên kết batch" : projectBatchId),
      title: samples[0]?.projectBatchTitle || "",
      months: [...new Set(samples.map((sample) => sample.publishMonth).filter(Boolean))].join(", "),
      ready: samples.length,
      assigned: samples.filter((sample) => sample.assignmentCount > 0).length,
      covered: samples.filter((sample) => sample.covered).length,
      submitted: samples.reduce((sum, sample) => sum + Math.min(sample.submittedCount, sample.requiredAnnotators), 0),
      required: samples.reduce((sum, sample) => sum + sample.requiredAnnotators, 0),
      attention: samples.filter((sample) => sample.needsAttention).length,
      lastActivityAt: samples.reduce<string | null>((latest, sample) => !sample.lastActivityAt ? latest : !latest || Date.parse(sample.lastActivityAt) > Date.parse(latest) ? sample.lastActivityAt : latest, null)
    })).sort((a, b) => b.ready - a.ready);
  }, [filteredManagerSamples]);
  const managerWorkload = useMemo(() => {
    const weekAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
    return annotationMembers.map((member) => {
      const assignments = (managerOverview?.assignments ?? []).filter((assignment) => assignment.annotatorCode === member.code);
      const submitted = assignments.filter((assignment) => assignment.status === "SUBMITTED" || assignment.status === "REVIEWED");
      const open = assignments.filter((assignment) => assignment.status !== "SUBMITTED" && assignment.status !== "REVIEWED");
      const lastSevenDays = submitted.filter((assignment) => assignment.submitted_at && Date.parse(assignment.submitted_at) >= weekAgo).length;
      const review = assignments.filter((assignment) => assignment.needsReview || assignment.confidence === 1).length;
      const lastActivityAt = assignments.reduce<string | null>((latest, assignment) => {
        const candidate = assignment.submitted_at || assignment.assigned_at;
        return !candidate ? latest : !latest || Date.parse(candidate) > Date.parse(latest) ? candidate : latest;
      }, null);
      return { member, total: assignments.length, submitted: submitted.length, open: open.length, lastSevenDays, review, lastActivityAt };
    });
  }, [managerOverview]);
  const managerAttentionQueue = useMemo(() => filteredManagerSamples.filter((sample) => sample.needsAttention || (sample.assignmentCount > 0 && !sample.covered)).sort((a, b) => {
    const score = (sample: typeof a) => sample.reviewCount * 100 + sample.heldCount * 10 + (sample.covered ? 0 : 1);
    return score(b) - score(a);
  }).slice(0, 12), [filteredManagerSamples]);
  const managerTechnicalBatches = useMemo(() => {
    const groups = new Map<string, ManagerAssignment[]>();
    for (const assignment of managerOverview?.assignments ?? []) groups.set(assignment.annotation_batch_id, [...(groups.get(assignment.annotation_batch_id) ?? []), assignment]);
    return [...groups.entries()].sort((a, b) => b[0].localeCompare(a[0]));
  }, [managerOverview]);
  const currentPositiveStrategies = selectedDraft ? strategyOptions.filter((strategy) => selectedDraft[strategy.key] === 1).map((strategy) => strategy.label) : [];

  function draftFromAssignment(assignment: AnnotationAssignment): AnnotationDraftState {
    const source = assignment.submission ?? assignment.draft ?? {};
    const value = (key: string, fallback: number | string) => source[key] ?? fallback;
    const confidence = Number(value("confidence", 3)) as ConfidenceValue;
    return {
      clickbaitLabel: Number(value("clickbait_label", 0)) as BinaryLabel,
      HED: Number(value("HED", 0)) as BinaryLabel,
      BST: Number(value("BST", 0)) as BinaryLabel,
      ATT: Number(value("ATT", 0)) as BinaryLabel,
      SLF: Number(value("SLF", 0)) as BinaryLabel,
      FSD: Number(value("FSD", 0)) as BinaryLabel,
      CGB: Number(value("CGB", 0)) as BinaryLabel,
      EI: Number(value("EI", 0)) as BinaryLabel,
      clickbaitEvidence: String(value("clickbait_evidence", "")),
      strategyEvidence: String(value("strategy_evidence", "")),
      confidence,
      needsReview: Number(value("needs_review", confidence === 1 ? 1 : 0)) as BinaryLabel,
      annotationNote: String(value("annotation_note", ""))
    };
  }

  function annotationStatusClass(status: string) {
    if (status === "SUBMITTED" || status === "REVIEWED") return "bg-emerald-50 text-emerald-700";
    if (status === "IN_PROGRESS") return "bg-violet-50 text-violet-700";
    return "bg-slate-100 text-slate-600";
  }

  function annotationStatusLabel(status: string) {
    if (status === "SUBMITTED") return "Đã nộp";
    if (status === "REVIEWED") return "Đã QC";
    if (status === "IN_PROGRESS") return "Đang làm";
    return "Chưa làm";
  }

  async function loadAnnotationAssignments(nextSelectedId?: string, preferOpen = false) {
    if (!accessToken) return;
    setIsAnnotationLoading(true);
    try {
      const endpoint = "/api/annotation/assignments" + (annotationActingMemberCode ? "?actingMemberCode=" + encodeURIComponent(annotationActingMemberCode) : "");
      const response = await fetch(endpoint, { headers: { Authorization: "Bearer " + accessToken }, cache: "no-store" });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok || !payload?.success) {
        setAnnotationMessage(payload?.message || "Không tải được dữ liệu gán nhãn.");
        return;
      }
      const assignments = (payload.assignments ?? []) as AnnotationAssignment[];
      setAnnotationAssignments(assignments);
      setManagerOverview((payload.managerOverview ?? null) as ManagerOverview | null);
      setAnnotationStats(payload.stats ?? { readySamples: 0, assignments: 0, submitted: 0, notStarted: 0, inProgress: 0, reviewQueue: 0 });
      setAnnotationDrafts(Object.fromEntries(assignments.map((assignment) => [assignment.id, draftFromAssignment(assignment)])));
      const preferred = preferOpen ? "" : nextSelectedId || selectedAnnotationId;
      const nextSelected = assignments.find((assignment) => assignment.id === preferred)?.id ?? assignments.find((assignment) => assignment.status !== "SUBMITTED" && assignment.status !== "REVIEWED")?.id ?? assignments[0]?.id ?? "";
      setSelectedAnnotationId(nextSelected);
      setAnnotationMessage(isManagerView ? "Đã tải toàn bộ dữ liệu điều phối Role 3." : assignments.length ? "Dữ liệu gán nhãn đã sẵn sàng." : "Chưa có mẫu gán nhãn. Bấm lấy mẫu random khi đã có mẫu VALID.");
    } catch {
      setAnnotationMessage("Kết nối bị gián đoạn khi tải hàng mẫu. Bấm làm mới để thử lại.");
    } finally {
      setIsAnnotationLoading(false);
    }
  }

  useEffect(() => {
    if (accessToken) void loadAnnotationAssignments();
  }, [accessToken, profile?.id, annotationActingMemberCode]);

  function updateAnnotationDraft(key: keyof AnnotationDraftState, value: string | number) {
    if (!selectedAssignment) return;
    setAnnotationDrafts((current) => {
      const previous = current[selectedAssignment.id] ?? draftFromAssignment(selectedAssignment);
      const next = { ...previous, [key]: value } as AnnotationDraftState;
      if (key === "confidence" && Number(value) === 1) next.needsReview = 1;
      return { ...current, [selectedAssignment.id]: next };
    });
  }

  function openAnnotationAssignment(assignmentId: string) {
    setSelectedAnnotationId(assignmentId);
    setLastSubmittedAnnotationId("");
    setAnnotationTab("label");
  }

  async function handleClaimRandom() {
    if (!accessToken) return;
    setIsAnnotationSaving(true);
    setAnnotationErrorId("");
    setAnnotationMessage("Hệ thống đang tìm mẫu phù hợp...");
    const requestId = window.crypto?.randomUUID?.() ?? `annotation-${Date.now()}`;
    try {
      let lastFailure: { message: string; requestId: string } | null = null;
      for (let attempt = 1; attempt <= 2; attempt += 1) {
        const controller = new AbortController();
        const timeout = window.setTimeout(() => controller.abort(), 15_000);
        try {
          const response = await fetch("/api/annotation/assignments", {
            method: "POST",
            headers: { "Content-Type": "application/json", Authorization: "Bearer " + accessToken, "x-request-id": requestId },
            body: JSON.stringify({ action: "claim-random", ...(annotationActingMemberCode ? { actingMemberCode: annotationActingMemberCode } : {}) }),
            signal: controller.signal
          });
          const payload = await response.json().catch(() => ({}));
          if (response.ok && payload?.success) {
            setAnnotationErrorId("");
            setAnnotationMessage(payload.message || "Đã lấy mẫu random.");
            setLastSubmittedAnnotationId("");
            await loadAnnotationAssignments(payload.assignmentId);
            setAnnotationTab("label");
            return;
          }
          lastFailure = { message: payload?.message || "Không lấy được mẫu random.", requestId: payload?.requestId || requestId };
          if (attempt === 1 && [429, 502, 503, 504].includes(response.status)) {
            setAnnotationMessage("Kết nối đang chậm, hệ thống tự thử lại lần cuối...");
            await new Promise((resolve) => window.setTimeout(resolve, 700));
            continue;
          }
          break;
        } catch (error) {
          lastFailure = {
            message: error instanceof DOMException && error.name === "AbortError" ? "Lấy mẫu quá 15 giây." : "Kết nối bị gián đoạn khi lấy mẫu.",
            requestId
          };
          if (attempt === 1) {
            setAnnotationMessage("Kết nối đang chậm, hệ thống tự thử lại lần cuối...");
            await new Promise((resolve) => window.setTimeout(resolve, 700));
            continue;
          }
        } finally {
          window.clearTimeout(timeout);
        }
      }
      const finalRequestId = lastFailure?.requestId || requestId;
      setAnnotationErrorId(finalRequestId);
      setAnnotationMessage(`${lastFailure?.message || "Không lấy được mẫu random."} Không có mẫu nào bị mất.`);
    } finally {
      setIsAnnotationSaving(false);
    }
  }

  async function handleSaveAnnotation(action: "save-draft" | "submit") {
    if (!accessToken || !selectedAssignment || !selectedDraft) return;
    setIsAnnotationSaving(true);
    setAnnotationErrorId("");
    const payload = {
      assignmentId: selectedAssignment.id,
      sampleId: selectedAssignment.sampleId,
      ...selectedDraft,
      needsReview: selectedDraft.confidence === 1 ? 1 : selectedDraft.needsReview
    };
    const response = await fetch("/api/annotation/assignments", { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + accessToken }, body: JSON.stringify({ action, payload }) });
    const data = await response.json().catch(() => ({}));
    setIsAnnotationSaving(false);
    if (!response.ok || !data?.success) {
      setAnnotationErrorId(data?.requestId || "");
      setAnnotationMessage(data?.message || "Không lưu được gán nhãn.");
      return;
    }
    setAnnotationMessage(data.message || "Đã lưu gán nhãn.");
    setLastSubmittedAnnotationId(action === "submit" ? selectedAssignment.id : "");
    await loadAnnotationAssignments(action === "submit" ? "" : selectedAssignment.id, action === "submit");
  }

  const AssignmentCard = ({ assignment, index }: { assignment: AnnotationAssignment; index: number }) => (
    <button key={assignment.id} type="button" onClick={() => openAnnotationAssignment(assignment.id)} className={cn("rounded-2xl border p-4 text-left transition", selectedAnnotationId === assignment.id ? "border-violet-200 bg-violet-50" : "border-slate-100 bg-white hover:border-violet-200 hover:bg-violet-50/50")}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="font-mono text-xs font-black text-violet-700">#{index + 1} · {assignment.sampleId}</p>
          <h3 className="mt-2 line-clamp-2 text-sm font-black text-slate-950">{assignment.headline || "Headline chưa tải được"}</h3>
        </div>
        <Badge className={annotationStatusClass(assignment.status)}>{annotationStatusLabel(assignment.status)}</Badge>
      </div>
      <div className="mt-3 flex flex-wrap gap-2 text-[11px] font-bold text-slate-500">
        <span>{assignment.annotationBatchId}</span>
        <span>Yêu cầu {assignment.requiredAnnotators} annotator</span>
        {assignment.submittedAt ? <span>Nộp {new Date(assignment.submittedAt).toLocaleString("vi-VN")}</span> : null}
      </div>
    </button>
  );

  if (isManagerView) {
    return (
      <>
        <PanelHero section="annotation" />
        <section className="grid gap-4">
          <Card>
            <CardHeader className="items-center justify-between gap-3 md:flex">
              <div>
                <div className="flex flex-wrap items-center gap-2"><CardTitle>Điều phối gán nhãn</CardTitle><Badge className="bg-violet-50 text-violet-700">Toàn dataset</Badge></div>
                <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-500">Theo dõi độ phủ mẫu, số lượt gán, tiến độ theo batch lớn và các trường hợp cần PM chú ý. Bộ lọc chỉ thay đổi cách xem, không thay đổi dữ liệu.</p>
              </div>
              <div className="flex flex-wrap items-center gap-2"><Badge className="bg-slate-100 text-slate-700">{managerOverview?.generatedAt ? `Cập nhật ${new Date(managerOverview.generatedAt).toLocaleString("vi-VN")}` : annotationMessage}</Badge><Button type="button" onClick={() => void loadAnnotationAssignments()} disabled={isAnnotationLoading} className="bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50">{isAnnotationLoading ? "Đang tải..." : "Làm mới"}</Button></div>
            </CardHeader>
            <CardContent className="grid gap-4">
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                <StatTile label="Mẫu trong dataset" value={managerCoverage.readySamples} />
                <StatTile label="Mẫu đã có người nhận" value={managerCoverage.assignedSamples} />
                <StatTile label="Mẫu đủ lượt gán" value={managerCoverage.coveredSamples} />
                <StatTile label="Mẫu cần chú ý" value={managerCoverage.attentionSamples} />
              </div>
              <div className="grid gap-3 rounded-2xl bg-slate-50 p-4 ring-1 ring-slate-100 md:grid-cols-4">
                <ManagerMetric label="Độ phủ 2 annotator" value={`${managerCoverage.doubleCovered.toLocaleString("vi-VN")} mẫu`} note="đủ 2/2 lượt" />
                <ManagerMetric label="Độ phủ 3 annotator" value={`${managerCoverage.tripleCovered.toLocaleString("vi-VN")} mẫu`} note="đủ 3/3 lượt" />
                <ManagerMetric label="Lượt đã nộp" value={`${managerCoverage.submittedAssignments.toLocaleString("vi-VN")} / ${managerCoverage.requiredAssignments.toLocaleString("vi-VN")}`} note="không tính lượt dư" />
                <ManagerMetric label="Chưa nhận mẫu" value={(managerCoverage.readySamples - managerCoverage.assignedSamples).toLocaleString("vi-VN")} note="còn trong pool random" />
              </div>
              <div className="grid gap-3 rounded-2xl border border-slate-200 bg-white p-4">
                <div className="flex flex-wrap items-center justify-between gap-2"><div><h3 className="font-black text-slate-950">Bộ lọc quan sát</h3><p className="mt-1 text-xs font-semibold text-slate-500">Mặc định xem toàn dataset; chọn một batch để soi riêng khi cần.</p></div><Button type="button" onClick={() => { setManagerBatchFilter("ALL"); setManagerMonthFilter("ALL"); setManagerStatusFilter("ALL"); setManagerAnnotatorFilter("ALL"); }} className="bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50">Xóa bộ lọc</Button></div>
                <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                  <ManagerFilter label="Batch lớn" value={managerBatchFilter} onChange={setManagerBatchFilter}><option value="ALL">Tất cả batch lớn</option>{managerBatchOptions.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</ManagerFilter>
                  <ManagerFilter label="Tháng dữ liệu" value={managerMonthFilter} onChange={setManagerMonthFilter}><option value="ALL">Tất cả tháng</option>{managerMonthOptions.map((month) => <option key={month} value={month}>{month}</option>)}</ManagerFilter>
                  <ManagerFilter label="Trạng thái" value={managerStatusFilter} onChange={setManagerStatusFilter}><option value="ALL">Tất cả trạng thái</option><option value="UNCLAIMED">Chưa có người nhận</option><option value="IN_PROGRESS">Đang thiếu lượt</option><option value="COVERED">Đủ lượt gán</option><option value="ATTENTION">Cần chú ý</option></ManagerFilter>
                  <ManagerFilter label="Annotator" value={managerAnnotatorFilter} onChange={setManagerAnnotatorFilter}><option value="ALL">Tất cả annotator</option><option value="UNASSIGNED">Chưa có người nhận</option>{annotationMembers.map((member) => <option key={member.code} value={member.code}>{member.code} · {member.name}</option>)}</ManagerFilter>
                </div>
              </div>
              <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_22rem]">
                <Card className="p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2"><div><h3 className="font-black text-slate-950">Tiến độ theo batch lớn</h3><p className="mt-1 text-xs font-semibold text-slate-500">Độ phủ mẫu và lượt đã nộp được tách riêng để tránh nhầm một mẫu có 2–3 assignment.</p></div><Badge className="bg-white text-violet-700">{managerProjectProgress.length} batch</Badge></div>
                  <div className="mt-4 grid gap-2">{managerProjectProgress.length ? managerProjectProgress.map((batch) => <ManagerProjectBatchCard key={batch.projectBatchId} batch={batch} />) : <EmptyAnnotationState title="Chưa có dữ liệu batch" note="Chưa có mẫu VALID hoặc chưa tải được dữ liệu điều phối." />}</div>
                </Card>
                <div className="grid content-start gap-4">
                  <Card className="p-4"><h3 className="font-black text-slate-950">Workload annotator</h3><p className="mt-1 text-xs font-semibold text-slate-500">Tổng assignment, đã nộp, còn mở và output 7 ngày gần nhất.</p><div className="mt-3 grid gap-2">{managerWorkload.map((workload) => <ManagerWorkloadCard key={workload.member.code} workload={workload} />)}</div></Card>
                  <Card className="p-4"><h3 className="font-black text-slate-950">Tóm tắt trạng thái</h3><div className="mt-3 grid gap-2 text-xs font-semibold text-slate-600"><div className="flex justify-between rounded-xl bg-slate-50 px-3 py-2"><span>Đang thiếu lượt</span><b>{filteredManagerSamples.filter((sample) => sample.state === "IN_PROGRESS").length}</b></div><div className="flex justify-between rounded-xl bg-slate-50 px-3 py-2"><span>Chưa có người nhận</span><b>{filteredManagerSamples.filter((sample) => sample.state === "UNCLAIMED").length}</b></div><div className="flex justify-between rounded-xl bg-slate-50 px-3 py-2"><span>Cần chú ý</span><b>{managerCoverage.attentionSamples}</b></div></div></Card>
                </div>
              </div>
              <Card className="p-4"><div className="flex flex-wrap items-center justify-between gap-2"><div><h3 className="font-black text-slate-950">Hàng cần chú ý</h3><p className="mt-1 text-xs font-semibold text-slate-500">Ưu tiên mẫu thiếu lượt, quá lâu chưa hoàn tất hoặc annotator đánh dấu cần review.</p></div><Badge className="bg-amber-50 text-amber-700">{managerAttentionQueue.length} mẫu hiển thị</Badge></div><div className="mt-3 grid gap-2">{managerAttentionQueue.length ? managerAttentionQueue.map((sample) => <ManagerAttentionCard key={sample.sampleId} sample={sample} />) : <EmptyAnnotationState title="Không có mẫu cần chú ý" note="Theo bộ lọc hiện tại, chưa phát hiện mẫu cần PM theo dõi." />}</div></Card>
              <details className="rounded-2xl border border-slate-200 bg-slate-50 p-4"><summary className="cursor-pointer text-sm font-black text-slate-950">Dấu vết kỹ thuật — ANN_RANDOM_*</summary><p className="mt-2 text-xs font-semibold leading-5 text-slate-500">Đây là mã batch theo ngày do cơ chế lấy mẫu random sinh ra. PM chỉ mở phần này khi cần truy vết, không dùng nó thay thế batch lớn trong báo cáo.</p><div className="mt-3 grid gap-2">{managerTechnicalBatches.length ? managerTechnicalBatches.map(([batchId, assignments]) => <div key={batchId} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white px-3 py-2 text-xs font-semibold"><span className="font-mono text-slate-700">{batchId}</span><span className="text-slate-500">{assignments.length} assignment · {assignments.filter((assignment) => assignment.status === "SUBMITTED" || assignment.status === "REVIEWED").length} đã nộp</span></div>) : <span className="text-xs font-semibold text-slate-500">Chưa có batch kỹ thuật.</span>}</div></details>
            </CardContent>
          </Card>
        </section>
      </>
    );
  }

  return (
    <>
      <div className="annotation-member-hero"><PanelHero section="annotation" /></div>
      <section className="annotation-member-layout grid gap-4 xl:grid-cols-[18rem_minmax(0,1fr)]">
        <Card className="annotation-member-sidebar">
          <CardHeader>
            <CardTitle>Gán nhãn</CardTitle>
            {annotationMember ? <p className="mt-2 text-xs font-semibold text-slate-500">Tài khoản: {annotationMember.code} · {annotationMember.name}</p> : null}
          </CardHeader>
          <CardContent className="grid gap-3">
            {annotationTabs.map((tab) => <button key={tab.id} type="button" onClick={() => setAnnotationTab(tab.id)} className={cn("rounded-2xl p-3 text-left ring-1 transition", annotationTab === tab.id ? "bg-violet-50 ring-violet-200" : "bg-white ring-slate-100 hover:bg-slate-50")}><b className="text-sm text-slate-950">{tab.label}</b><p className="mt-1 text-xs leading-5 text-slate-500">{tab.hint}</p></button>)}
            <Button onClick={handleClaimRandom} disabled={!canAnnotate || isAnnotationSaving || isAnnotationLoading} className="bg-violet-600 hover:bg-violet-500">{isAnnotationSaving ? "Đang lấy mẫu..." : "Lấy mẫu random"}</Button>
            <div className="rounded-2xl bg-slate-50 p-3 text-xs font-semibold text-slate-500"><p>{annotationMessage}</p>{annotationErrorId ? <button type="button" onClick={() => void navigator.clipboard?.writeText(annotationErrorId)} className="mt-2 inline-flex min-h-9 items-center gap-2 rounded-xl bg-white px-3 text-slate-700 ring-1 ring-slate-200 hover:bg-slate-100"><Clipboard className="h-3.5 w-3.5" />Copy mã lỗi {annotationErrorId.slice(0, 13)}</button> : null}</div>
          </CardContent>
        </Card>

        <Card className="annotation-member-workspace">
          <div className="annotation-mobile-toolbar hidden">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <b className="block truncate text-sm text-slate-950">Role 3 · Gán nhãn</b>
                <span className="block truncate text-[10px] font-semibold text-slate-500">{annotationMember ? `${annotationMember.code} · ${annotationMember.name}` : "Chế độ compact"}</span>
              </div>
              <Button type="button" size="sm" onClick={handleClaimRandom} disabled={!canAnnotate || isAnnotationSaving || isAnnotationLoading} className="h-9 min-h-9 shrink-0 bg-violet-600 px-3 text-xs hover:bg-violet-500">{isAnnotationSaving ? "Đang lấy..." : "Lấy mẫu"}</Button>
            </div>
            <div className="grid grid-cols-4 gap-1.5">
              {annotationTabs.map((tab) => <button key={tab.id} type="button" onClick={() => setAnnotationTab(tab.id)} className={cn("min-h-9 rounded-xl px-1.5 text-[10px] font-black ring-1 transition", annotationTab === tab.id ? "bg-violet-600 text-white ring-violet-600" : "bg-white text-slate-600 ring-slate-200")}>{tab.label === "Cần xem lại" ? "Xem lại" : tab.label}</button>)}
            </div>
            <p className="truncate rounded-lg bg-slate-50 px-2 py-1.5 text-[10px] font-semibold text-slate-500">{annotationMessage}</p>
          </div>
          <CardHeader className="annotation-member-card-header items-center justify-between gap-3 md:flex">
            <div>
              <CardTitle>{annotationTabs.find((tab) => tab.id === annotationTab)?.label ?? "Gán nhãn"}</CardTitle>
              <p className="mt-2 text-sm leading-6 text-slate-500">Mỗi mẫu được gán độc lập bởi ít nhất 2 annotator; khoảng 20% mẫu cần 3 annotator.</p>
            </div>
            <Badge className="bg-violet-50 text-violet-700">{isAnnotationLoading ? "Đang tải" : annotationStats.inProgress + " mẫu đang làm"}</Badge>
          </CardHeader>
          <CardContent className="annotation-member-card-content grid gap-4">
            {annotationTab === "batches" ? (
              <div className="grid gap-4">
                <div className="grid gap-3 md:grid-cols-3">
                  <StatTile label="Đã nhận" value={annotationStats.assignments} />
                  <StatTile label="Đang làm" value={annotationStats.inProgress} />
                  <StatTile label="Đã nộp" value={annotationStats.submitted} />
                </div>
                {annotationAssignments.length ? <p className="rounded-2xl bg-slate-50 px-4 py-3 text-xs font-semibold text-slate-500">Danh sách bên dưới hiển thị {annotationAssignments.length.toLocaleString("vi-VN")} mẫu gần nhất trên tổng {annotationStats.assignments.toLocaleString("vi-VN")} mẫu đã nhận.</p> : null}
                <div className="grid gap-2">
                  {annotationAssignments.length ? annotationAssignments.map((assignment, index) => <AssignmentCard key={assignment.id} assignment={assignment} index={index} />) : <EmptyAnnotationState title="Chưa có mẫu" note="Bấm lấy mẫu random để nhận headline từ annotation-ready pool." />}
                </div>
              </div>
            ) : null}

            {annotationTab === "label" ? selectedAssignment && selectedDraft ? (
              <>
              <div className="annotation-mobile-label hidden">
                {lastSubmittedAnnotationId ? <div className="rounded-xl bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-700">Đã nộp nhãn thành công.</div> : null}
                <div className="annotation-mobile-headline rounded-2xl bg-slate-950 px-3 py-2.5 text-white">
                  <div className="flex items-center justify-between gap-2">
                    <p className="truncate font-mono text-[10px] font-black text-violet-200">{selectedAssignment.sampleId}</p>
                    <Badge className={annotationStatusClass(selectedAssignment.status)}>{annotationStatusLabel(selectedAssignment.status)}</Badge>
                  </div>
                  <h3 className="mt-1.5 max-h-[4.8rem] overflow-y-auto text-[0.94rem] font-black leading-[1.28]">{selectedAssignment.headline || "Headline chưa tải được"}</h3>
                </div>

                <div className="grid grid-cols-[1.15fr_.85fr] gap-2">
                  <div className="rounded-xl bg-white p-2 ring-1 ring-slate-200">
                    <span className="block text-[10px] font-black uppercase tracking-wide text-slate-500">Clickbait</span>
                    <div className="mt-1.5 grid grid-cols-2 gap-1">
                      {[0, 1].map((value) => <button key={value} type="button" onClick={() => updateAnnotationDraft("clickbaitLabel", value as BinaryLabel)} className={cn("h-8 rounded-lg text-xs font-black ring-1", selectedDraft.clickbaitLabel === value ? value === 1 ? "bg-rose-600 text-white ring-rose-600" : "bg-emerald-600 text-white ring-emerald-600" : "bg-slate-50 text-slate-500 ring-slate-200")}>{value} · {value ? "Có" : "Không"}</button>)}
                    </div>
                  </div>
                  <div className="rounded-xl bg-white p-2 ring-1 ring-slate-200">
                    <span className="block text-[10px] font-black uppercase tracking-wide text-slate-500">Tin cậy</span>
                    <div className="mt-1.5 grid grid-cols-3 gap-1">
                      {[3, 2, 1].map((value) => <button key={value} type="button" onClick={() => updateAnnotationDraft("confidence", value as ConfidenceValue)} className={cn("h-8 rounded-lg text-xs font-black ring-1", selectedDraft.confidence === value ? "bg-violet-600 text-white ring-violet-600" : "bg-slate-50 text-slate-500 ring-slate-200")}>{value}</button>)}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-4 gap-1.5">
                  {strategyOptions.map((strategy) => {
                    const active = selectedDraft[strategy.key] === 1;
                    return <button key={strategy.key} type="button" aria-pressed={active} onClick={() => updateAnnotationDraft(strategy.key, active ? 0 : 1)} className={cn("grid min-h-[3.45rem] content-center rounded-xl px-1 py-1.5 text-center ring-1 transition", active ? "bg-violet-600 text-white ring-violet-600" : "bg-white text-slate-700 ring-slate-200")}><b className="text-[11px] leading-none">{strategy.label}</b><span className={cn("mt-1 text-[9px] font-bold leading-none", active ? "text-violet-100" : "text-slate-400")}>{active ? "1 · Có" : "0 · Không"}</span></button>;
                  })}
                </div>

                {selectedDraft.clickbaitLabel === 1 || currentPositiveStrategies.length ? <div className="grid grid-cols-2 gap-2">
                  {selectedDraft.clickbaitLabel === 1 ? <label className="grid gap-1 text-[10px] font-black text-slate-500">Evidence clickbait<textarea value={selectedDraft.clickbaitEvidence} onChange={(event) => updateAnnotationDraft("clickbaitEvidence", event.target.value)} placeholder="Cụm từ trong headline" className="min-h-[3.6rem] resize-none rounded-xl border border-input bg-white p-2 text-xs font-semibold text-slate-800" /></label> : <div />}
                  {currentPositiveStrategies.length ? <label className="grid gap-1 text-[10px] font-black text-slate-500">Evidence {currentPositiveStrategies.join(", ")}<textarea value={selectedDraft.strategyEvidence} onChange={(event) => updateAnnotationDraft("strategyEvidence", event.target.value)} placeholder="Tách bằng dấu ;" className="min-h-[3.6rem] resize-none rounded-xl border border-input bg-white p-2 text-xs font-semibold text-slate-800" /></label> : null}
                </div> : null}

                <div className="grid grid-cols-[.8fr_1.2fr] gap-2">
                  <button type="button" onClick={() => updateAnnotationDraft("needsReview", selectedDraft.needsReview === 1 ? 0 : 1)} className={cn("h-9 rounded-xl text-[10px] font-black ring-1", selectedDraft.needsReview === 1 ? "bg-amber-500 text-white ring-amber-500" : "bg-white text-slate-600 ring-slate-200")}>{selectedDraft.needsReview === 1 ? "Cần review" : "Không review"}</button>
                  <input value={selectedDraft.annotationNote} onChange={(event) => updateAnnotationDraft("annotationNote", event.target.value)} placeholder="Ghi chú nếu mẫu khó..." className="h-9 rounded-xl border border-input bg-white px-2 text-xs font-semibold text-slate-800" />
                </div>

                <div className="annotation-mobile-actions grid grid-cols-4 gap-1.5 bg-white/95 py-2 backdrop-blur">
                  <Button type="button" size="sm" onClick={() => setAnnotationTab("batches")} className="h-9 min-h-9 bg-white px-1 text-[10px] text-slate-700 ring-1 ring-slate-200 shadow-none hover:bg-slate-50">Hàng mẫu</Button>
                  <Button type="button" size="sm" onClick={() => handleSaveAnnotation("save-draft")} disabled={isAnnotationSaving || selectedAssignment.status === "SUBMITTED" || selectedAssignment.status === "REVIEWED"} className="h-9 min-h-9 px-1 text-[10px]">Lưu nháp</Button>
                  <Button type="button" size="sm" onClick={() => handleSaveAnnotation("submit")} disabled={isAnnotationSaving || selectedAssignment.status === "SUBMITTED" || selectedAssignment.status === "REVIEWED"} className="h-9 min-h-9 bg-violet-600 px-1 text-[10px] hover:bg-violet-500">Nộp nhãn</Button>
                  <Button type="button" size="sm" onClick={handleClaimRandom} disabled={!canAnnotate || isAnnotationSaving || isAnnotationLoading} className="h-9 min-h-9 bg-slate-900 px-1 text-[10px] hover:bg-slate-800">Mẫu tiếp</Button>
                </div>
              </div>

              <div className="hidden gap-4 md:grid">
                {lastSubmittedAnnotationId ? <div className="rounded-2xl bg-emerald-50 p-4 text-sm font-semibold text-emerald-700">Đã nộp nhãn. Bạn có thể về hàng mẫu hoặc lấy mẫu random tiếp theo.</div> : null}
                <div className="rounded-3xl bg-slate-950 p-5 text-white">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="font-mono text-xs font-black text-violet-200">{selectedAssignment.sampleId}</p>
                      <h3 className="mt-3 text-2xl font-black leading-snug">{selectedAssignment.headline || "Headline chưa tải được"}</h3>
                    </div>
                    <Badge className={annotationStatusClass(selectedAssignment.status)}>{annotationStatusLabel(selectedAssignment.status)}</Badge>
                  </div>
                  <p className="mt-3 text-xs font-semibold text-slate-300">Theo guide, annotator chỉ dùng headline này. Source, URL, category, lead, ảnh và nhãn người khác được ẩn.</p>
                </div>

                <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_18rem]">
                  <div className="grid gap-3 md:grid-cols-2">
                    <div className="grid gap-1 text-xs font-bold text-slate-500">
                      <span>clickbait_label</span>
                      <span className="font-semibold text-slate-400">Nhãn chính: headline có dụ nhấp không?</span>
                      <div role="group" aria-label="Nhãn clickbait" className="grid grid-cols-2 gap-2">
                        {[0, 1].map((value) => <button key={value} type="button" aria-pressed={selectedDraft.clickbaitLabel === value} onClick={() => updateAnnotationDraft("clickbaitLabel", value as BinaryLabel)} className={cn("min-h-11 rounded-xl px-3 text-sm font-bold ring-1 transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-600", selectedDraft.clickbaitLabel === value ? value === 1 ? "bg-rose-600 text-white ring-rose-600" : "bg-emerald-600 text-white ring-emerald-600" : "bg-white text-slate-700 ring-slate-200 hover:bg-slate-50")}>{value} — {value ? "clickbait" : "non-clickbait"}</button>)}
                      </div>
                    </div>
                    <div className="grid gap-1 text-xs font-bold text-slate-500">
                      <span>confidence</span>
                      <span className="font-semibold text-slate-400">3 rõ ràng · 2 hơi mơ hồ · 1 cần review</span>
                      <div role="group" aria-label="Mức tin cậy" className="grid grid-cols-3 gap-2">
                        {([3, 2, 1] as const).map((value) => <button key={value} type="button" aria-pressed={selectedDraft.confidence === value} onClick={() => updateAnnotationDraft("confidence", value)} className={cn("min-h-11 rounded-xl px-2 text-sm font-bold ring-1 transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-600", selectedDraft.confidence === value ? "bg-violet-600 text-white ring-violet-600" : "bg-white text-slate-700 ring-slate-200 hover:bg-slate-50")}>{value} — {value === 3 ? "Rõ" : value === 2 ? "Mơ hồ" : "Review"}</button>)}
                      </div>
                    </div>
                  </div>
                  <div className="rounded-2xl bg-violet-50 p-4 text-xs leading-5 text-violet-800">
                    <b>Checklist trước khi nộp</b>
                    <ul className="mt-2 grid gap-1">
                      {annotatorChecklist.map((item) => <li key={item}>• {item}</li>)}
                    </ul>
                  </div>
                </div>

                <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-4">
                  {strategyOptions.map((strategy) => {
                    const active = selectedDraft[strategy.key] === 1;
                    return <div key={strategy.key} className="rounded-2xl border border-slate-200 bg-white p-3"><span className="block text-sm font-black text-slate-950">{strategy.label} · {strategy.name}</span><span className="mt-1 block min-h-8 text-[11px] font-semibold text-slate-500">{strategy.note}</span><span className="mt-1 block min-h-10 text-[11px] leading-5 text-slate-400">{strategy.question}</span><button type="button" aria-label={`${strategy.label} · ${strategy.name}: ${active ? "Có" : "Không"}`} aria-pressed={active} onClick={() => updateAnnotationDraft(strategy.key, active ? 0 : 1)} className={cn("mt-2 min-h-11 w-full rounded-lg px-2 text-xs font-bold ring-1 transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-600", active ? "bg-violet-600 text-white ring-violet-600" : "bg-slate-50 text-slate-700 ring-slate-200 hover:bg-slate-100")}>{active ? "1 — Có" : "0 — Không"}</button></div>;
                  })}
                </div>

                <div className="grid gap-3 md:grid-cols-2">
                  <label className="grid gap-1 text-xs font-bold text-slate-500">clickbait_evidence<span className="font-semibold text-slate-400">Bắt buộc nếu clickbait_label = 1; copy đúng cụm trong headline.</span><textarea value={selectedDraft.clickbaitEvidence} onChange={(event) => updateAnnotationDraft("clickbaitEvidence", event.target.value)} placeholder="Ví dụ: hé lộ sự thật" className="min-h-24 rounded-xl border border-input bg-white p-3 text-sm font-semibold text-slate-800" /></label>
                  <label className="grid gap-1 text-xs font-bold text-slate-500">strategy_evidence<span className="font-semibold text-slate-400">Bắt buộc nếu có strategy = 1: {currentPositiveStrategies.length ? currentPositiveStrategies.join(", ") : "chưa chọn strategy dương"}.</span><textarea value={selectedDraft.strategyEvidence} onChange={(event) => updateAnnotationDraft("strategyEvidence", event.target.value)} placeholder="Tách nhiều cụm bằng dấu ; nếu cần" className="min-h-24 rounded-xl border border-input bg-white p-3 text-sm font-semibold text-slate-800" /></label>
                  <div className="grid gap-1 text-xs font-bold text-slate-500"><span>needs_review</span><span className="font-semibold text-slate-400">Đánh dấu 1 khi còn phân vân hoặc confidence = 1.</span><div role="group" aria-label="Cần review" className="grid grid-cols-2 gap-2">{[0, 1].map((value) => <button key={value} type="button" aria-pressed={selectedDraft.needsReview === value} onClick={() => updateAnnotationDraft("needsReview", value as BinaryLabel)} className={cn("min-h-11 rounded-xl px-3 text-sm font-bold ring-1 transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-600", selectedDraft.needsReview === value ? value === 1 ? "bg-amber-500 text-white ring-amber-500" : "bg-slate-700 text-white ring-slate-700" : "bg-white text-slate-700 ring-slate-200 hover:bg-slate-50")}>{value} — {value ? "Cần review" : "Không review"}</button>)}</div></div>
                  <label className="grid gap-1 text-xs font-bold text-slate-500">annotation_note<span className="font-semibold text-slate-400">Ghi chú ngắn nếu mẫu khó hoặc có điểm cần báo.</span><input value={selectedDraft.annotationNote} onChange={(event) => updateAnnotationDraft("annotationNote", event.target.value)} className="h-11 rounded-xl border border-input bg-white px-3 text-sm font-semibold text-slate-800" /></label>
                </div>

                <div className="flex flex-wrap gap-2">
                  <Button onClick={() => setAnnotationTab("batches")} className="bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50">← Hàng mẫu</Button>
                  <Button onClick={() => handleSaveAnnotation("save-draft")} disabled={isAnnotationSaving || selectedAssignment.status === "SUBMITTED" || selectedAssignment.status === "REVIEWED"}>Lưu nháp</Button>
                  <Button onClick={() => handleSaveAnnotation("submit")} disabled={isAnnotationSaving || selectedAssignment.status === "SUBMITTED" || selectedAssignment.status === "REVIEWED"} className="bg-violet-600 hover:bg-violet-500">Nộp nhãn</Button>
                  <Button onClick={handleClaimRandom} disabled={!canAnnotate || isAnnotationSaving || isAnnotationLoading} className="bg-slate-900 hover:bg-slate-800">Lấy mẫu tiếp</Button>
                </div>
              </div>
              </>
            ) : <EmptyAnnotationState title="Chưa chọn headline" note="Chọn một mẫu trong hàng mẫu hoặc bấm lấy mẫu random." /> : null}

            {annotationTab === "review" ? <div className="grid gap-2">{reviewAssignments.length ? reviewAssignments.map((assignment, index) => <AssignmentCard key={assignment.id} assignment={assignment} index={index} />) : <EmptyAnnotationState title="Chưa có mẫu cần xem lại" note="Mẫu confidence = 1 hoặc needs_review = 1 sẽ xuất hiện tại đây." />}</div> : null}

            {annotationTab === "progress" ? <div className="grid gap-3 md:grid-cols-3"><StatTile label="Annotation-ready" value={annotationStats.readySamples} /><StatTile label="Assignment" value={annotationStats.assignments} /><StatTile label="Đã nộp" value={annotationStats.submitted} /><StatTile label="Chưa bắt đầu" value={annotationStats.notStarted} /><StatTile label="Đang làm" value={annotationStats.inProgress} /><StatTile label="Hàng review" value={annotationStats.reviewQueue} /></div> : null}
          </CardContent>
        </Card>
      </section>
    </>
  );
}

function ManagerMetric({ label, value, note }: { label: string; value: string; note: string }) {
  return <div><p className="text-xs font-black uppercase tracking-wide text-slate-500">{label}</p><b className="mt-1 block text-xl text-slate-950">{value}</b><span className="text-xs font-semibold text-slate-500">{note}</span></div>;
}

const sourceCategoryPaths: Record<string, Record<string, string>> = {
  SRC12: {
    NEWS_SOCIETY: "thoi-su",
    WORLD: "the-gioi",
    BUSINESS: "kinh-doanh",
    LAW: "phap-luat",
    EDUCATION: "giao-duc",
    HEALTH: "suc-khoe",
    TECH_SCIENCE: "cong-nghe",
    SPORTS: "the-thao",
    ENTERTAINMENT: "van-hoa-giai-tri",
    LIFESTYLE: "gia-dinh-hon-nhan"
  }
};

function sourceCategoryBrowseUrl(sourceId: string, projectCategory: string) {
  const path = sourceCategoryPaths[sourceId]?.[projectCategory];
  return path ? `https://laodong.vn/${path}` : "";
}

function ManagerFilter({ label, value, onChange, children }: { label: string; value: string; onChange: (value: string) => void; children: ReactNode }) {
  return <label className="grid gap-1 text-xs font-bold text-slate-500">{label}<select value={value} onChange={(event) => onChange(event.target.value)} className="h-10 rounded-lg border border-input bg-white px-3 text-sm font-semibold text-slate-800">{children}</select></label>;
}

function ManagerProjectBatchCard({ batch }: { batch: { projectBatchId: string; code: string; title: string; months: string; ready: number; assigned: number; covered: number; submitted: number; required: number; attention: number; lastActivityAt: string | null } }) {
  const coverage = batch.ready ? Math.round((batch.covered / batch.ready) * 100) : 0;
  const submission = batch.required ? Math.round((batch.submitted / batch.required) * 100) : 0;
  return <div className="rounded-2xl bg-slate-50 p-3 ring-1 ring-slate-100"><div className="flex flex-wrap items-start justify-between gap-2"><div><b className="font-mono text-xs text-slate-950">{batch.code}</b><p className="mt-1 text-xs font-semibold text-slate-500">{batch.title || "Chưa có tên batch"}{batch.months ? ` · ${batch.months}` : ""}</p></div><Badge className={batch.attention ? "bg-amber-50 text-amber-700" : "bg-emerald-50 text-emerald-700"}>{batch.covered}/{batch.ready} mẫu đủ lượt</Badge></div><div className="mt-3 grid gap-2 text-xs font-bold text-slate-600"><div><div className="mb-1 flex justify-between"><span>Độ phủ mẫu</span><span>{coverage}%</span></div><Progress value={coverage} className="h-1.5" indicatorClassName="bg-violet-500" /></div><div><div className="mb-1 flex justify-between"><span>Lượt đã nộp</span><span>{batch.submitted}/{batch.required} · {submission}%</span></div><Progress value={submission} className="h-1.5" indicatorClassName="bg-emerald-500" /></div></div><div className="mt-2 flex flex-wrap justify-between gap-2 text-[11px] font-semibold text-slate-500"><span>{batch.assigned}/{batch.ready} mẫu đã có người nhận</span><span>{batch.lastActivityAt ? `Cuối ${new Date(batch.lastActivityAt).toLocaleString("vi-VN")}` : "Chưa có hoạt động"}</span></div>{batch.attention ? <p className="mt-1 text-[11px] font-bold text-amber-700">{batch.attention} mẫu cần chú ý</p> : null}</div>;
}

function ManagerWorkloadCard({ workload }: { workload: { member: ProjectMember; total: number; submitted: number; open: number; lastSevenDays: number; review: number; lastActivityAt: string | null } }) {
  const progress = workload.total ? Math.round((workload.submitted / workload.total) * 100) : 0;
  return <div className="rounded-xl bg-slate-50 p-3"><div className="flex justify-between gap-2 text-xs font-bold"><span>{workload.member.code} · {workload.member.name}</span><span>{workload.submitted}/{workload.total}</span></div><Progress value={progress} className="mt-2 h-1.5" indicatorClassName="bg-violet-500" /><div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[11px] font-semibold text-slate-500"><span>Đang mở {workload.open}</span><span>7 ngày {workload.lastSevenDays}</span>{workload.review ? <span className="text-amber-700">Review {workload.review}</span> : null}</div><span className="mt-1 block text-[10px] font-semibold text-slate-400">{workload.lastActivityAt ? `Hoạt động cuối ${new Date(workload.lastActivityAt).toLocaleString("vi-VN")}` : "Chưa có hoạt động"}</span></div>;
}

function ManagerAttentionCard({ sample }: { sample: { sampleId: string; headline: string; projectBatchCode: string | null; publishMonth: string | null; requiredAnnotators: number; submittedCount: number; covered: boolean; heldCount: number; reviewCount: number; annotatorCodes: string[] } }) {
  return <div className="grid gap-2 rounded-xl bg-amber-50/60 p-3 ring-1 ring-amber-100 md:grid-cols-[minmax(0,1fr)_auto]"><div><div className="flex flex-wrap items-center gap-2"><b className="font-mono text-xs text-slate-950">{sample.sampleId}</b><Badge className={sample.covered ? "bg-violet-50 text-violet-700" : "bg-rose-50 text-rose-700"}>{sample.covered ? "Có review" : `${sample.submittedCount}/${sample.requiredAnnotators} lượt`}</Badge></div><p className="mt-1 line-clamp-2 text-sm font-semibold text-slate-800">{sample.headline || "Headline chưa tải được"}</p><p className="mt-1 text-[11px] font-semibold text-slate-500">{sample.projectBatchCode || "Chưa liên kết batch"}{sample.publishMonth ? ` · ${sample.publishMonth}` : ""} · {sample.annotatorCodes.length ? sample.annotatorCodes.join(", ") : "Chưa có người nhận"}</p></div><div className="text-left text-xs font-bold text-amber-800 md:text-right"><div>{sample.heldCount ? `${sample.heldCount} đang mở lâu` : ""}</div><div>{sample.reviewCount ? `${sample.reviewCount} cần review` : ""}</div></div></div>;
}

function EmptyAnnotationState({ title, note }: { title: string; note: string }) {
  return <div className="grid min-h-[12rem] place-items-center rounded-2xl bg-slate-50 p-6 text-center"><div><b className="text-slate-800">{title}</b><p className="mt-2 max-w-[32rem] text-sm leading-6 text-slate-500">{note}</p></div></div>;
}

function StatTile({ label, value }: { label: string; value: number }) {
  return <div className="rounded-2xl bg-slate-50 p-4"><p className="text-xs font-black uppercase tracking-wide text-slate-500">{label}</p><b className="mt-2 block text-2xl text-slate-950">{value.toLocaleString("vi-VN")}</b></div>;
}


type QcSampleRow = {
  sampleId: string;
  headline: string;
  sourceId: string;
  sourceName: string;
  category: string;
  publishMonth: string | null;
  requiredAnnotators: number;
  submittedCount: number;
  hasEnoughSubmissions: boolean;
  hasConflict: boolean;
  needsManualReview: boolean;
  qcStatus: "PASS" | "REVIEW" | "REJECT" | null;
  issueType: string | null;
  issueNote: string | null;
  conflictId: string | null;
  conflictStatus: "OPEN" | "RESOLVED" | "ARCHIVED" | null;
  finalReady: boolean;
};

type QcSummary = {
  counts: {
    validProcessed: number;
    enoughAnnotations: number;
    waitingAnnotations: number;
    qcPass: number;
    qcReview: number;
    qcReject: number;
    openConflicts: number;
    resolvedConflicts: number;
    finalReady: number;
    decisions: number;
  };
  samples: QcSampleRow[];
  generatedAt: string;
};

type ProcessingQcDecision = {
  decision: "APPROVE_VALID" | "CONFIRM_REJECTED";
  decidedAt: string;
  decidedBy: string;
  note: string;
  rejectionReason: string | null;
};

type ProcessingQcRow = {
  sampleId: string;
  rawId: string;
  sourceId: string;
  sourceName: string;
  category: string;
  headlineRaw: string;
  headlineAnnotation: string;
  canonicalUrl: string;
  projectCategoryStatus: string;
  textQualityStatus: string;
  imageQualityStatus: string;
  metadataQualityStatus: string;
  duplicateStatus: string;
  overallStatus: "VALID" | "REVIEW" | "REJECTED";
  rejectionReason: string | null;
  processingNote: string | null;
  processorCode: string;
  runCode: string | null;
  runStatus: string | null;
  downstreamLocked: boolean;
  decision: ProcessingQcDecision | null;
  updatedAt: string;
};

type ProcessingQcSummary = {
  counts: {
    pending: number;
    pendingReview: number;
    pendingRejected: number;
    downstreamLocked: number;
    resolved: number;
  };
  pending: ProcessingQcRow[];
  resolved: ProcessingQcRow[];
  generatedAt: string;
};

function QualityPanel({ accessToken, profile }: { accessToken?: string; profile?: AuthProfile }) {
  const isManagerView = profile?.role === "PROJECT_MANAGER" || profile?.role === "STUDENT_LEADER";
  const [summary, setSummary] = useState<QcSummary | null>(null);
  const [processingQc, setProcessingQc] = useState<ProcessingQcSummary | null>(null);
  const [qcTab, setQcTab] = useState<"processing" | "overview" | "ready" | "conflict" | "final">("overview");
  const [qcMessage, setQcMessage] = useState("");
  const [isQcLoading, setIsQcLoading] = useState(false);
  const [selectedConflictId, setSelectedConflictId] = useState("");
  const [decisionNote, setDecisionNote] = useState("Chốt sau khi so nhãn giữa annotator.");
  const [selectedProcessingQcSampleId, setSelectedProcessingQcSampleId] = useState("");
  const [processingQcDecision, setProcessingQcDecision] = useState<"APPROVE_VALID" | "CONFIRM_REJECTED">("APPROVE_VALID");
  const [processingQcRejectionReason, setProcessingQcRejectionReason] = useState("");
  const [processingQcDecisionNote, setProcessingQcDecisionNote] = useState("Đã đối chiếu raw, bản processed và tiêu chí Guide 02.");
  const [processingQcMessage, setProcessingQcMessage] = useState("");
  const [isProcessingQcLoading, setIsProcessingQcLoading] = useState(false);

  const loadQcSummary = async () => {
    if (!accessToken) return;
    setIsQcLoading(true);
    const response = await fetch("/api/qc/summary", { headers: { Authorization: "Bearer " + accessToken } });
    const payload = await response.json().catch(() => ({}));
    setIsQcLoading(false);
    if (!response.ok || !payload?.success) { setQcMessage(payload?.message || "Không tải được QC."); return; }
    setSummary(payload as QcSummary);
    setSelectedConflictId((current) => current || payload.samples?.find((item: QcSampleRow) => item.conflictStatus === "OPEN")?.conflictId || "");
    setQcMessage("");
  };

  const loadProcessingQc = async () => {
    if (!accessToken || !isManagerView) return;
    setIsProcessingQcLoading(true);
    const response = await fetch("/api/processing/qc-queue", { headers: { Authorization: "Bearer " + accessToken }, cache: "no-store" });
    const payload = await response.json().catch(() => ({}));
    setIsProcessingQcLoading(false);
    if (!response.ok || !payload?.success) { setProcessingQcMessage(payload?.message || "Không tải được hàng đợi Role 2."); return; }
    setProcessingQc(payload as ProcessingQcSummary);
    setSelectedProcessingQcSampleId((current) => payload.pending?.some((item: ProcessingQcRow) => item.sampleId === current) ? current : payload.pending?.[0]?.sampleId || "");
    setProcessingQcMessage("");
  };

  useEffect(() => { void loadQcSummary(); }, [accessToken]);
  useEffect(() => { void loadProcessingQc(); }, [accessToken, isManagerView]);

  const runQc = async () => {
    if (!accessToken) return;
    const confirmed = window.confirm("Chạy QC tự động cho các mẫu đã đủ annotator? Hệ thống sẽ ghi qc_reviews và mở conflict_cases nếu nhãn lệch hoặc annotator bật needs_review.");
    if (!confirmed) return;
    setQcMessage("Đang chạy QC...");
    const response = await fetch("/api/qc/run", { method: "POST", headers: { Authorization: "Bearer " + accessToken } });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok || !payload?.success) { setQcMessage(payload?.message || "Không chạy được QC."); return; }
    setQcMessage("QC xong: PASS " + payload.pass + ", REVIEW " + payload.review + ", bỏ qua " + payload.skipped + ".");
    await loadQcSummary();
  };

  const adjudicateConflict = async () => {
    if (!accessToken || !selectedConflictId) return;
    const confirmed = window.confirm("Đóng conflict này và ghi quyết định phân xử? Nếu không nhập nhãn riêng, hệ thống dùng majority vote hiện có.");
    if (!confirmed) return;
    setQcMessage("Đang lưu phân xử...");
    const response = await fetch("/api/qc/adjudicate", { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + accessToken }, body: JSON.stringify({ conflictCaseId: selectedConflictId, decisionNote }) });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok || !payload?.success) { setQcMessage(payload?.message || "Không lưu được phân xử."); return; }
    setQcMessage("Đã phân xử " + payload.sampleId + ".");
    setSelectedConflictId("");
    await loadQcSummary();
  };

  const decideProcessingQc = async () => {
    if (!accessToken || !selectedProcessingQcSampleId) return;
    const selected = processingQc?.pending.find((item) => item.sampleId === selectedProcessingQcSampleId);
    if (!selected) return;
    if (selected.downstreamLocked) { setProcessingQcMessage("Mẫu đã đi Role 3/QC nên bị khóa để bảo vệ dữ liệu sau."); return; }
    if (processingQcDecision === "CONFIRM_REJECTED" && !processingQcRejectionReason) { setProcessingQcMessage("Xác nhận loại cần chọn rejection_reason theo Guide 02."); return; }
    const actionLabel = processingQcDecision === "APPROVE_VALID" ? "duyệt mẫu thành VALID" : "xác nhận loại mẫu";
    if (!window.confirm(`Xác nhận ${actionLabel} ${selected.sampleId}?`)) return;
    setProcessingQcMessage("Đang lưu quyết định Role 2...");
    const response = await fetch("/api/processing/qc-queue", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + accessToken },
      body: JSON.stringify({
        sampleId: selected.sampleId,
        expectedUpdatedAt: selected.updatedAt,
        decision: processingQcDecision,
        rejectionReason: processingQcDecision === "CONFIRM_REJECTED" ? processingQcRejectionReason : null,
        decisionNote: processingQcDecisionNote
      })
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok || !payload?.success) { setProcessingQcMessage(payload?.message || "Không lưu được quyết định Role 2."); return; }
    setProcessingQcMessage(payload.message || `Đã chốt ${payload.sampleId}.`);
    setProcessingQcRejectionReason("");
    await loadProcessingQc();
  };

  const counts = summary?.counts ?? { validProcessed: 0, enoughAnnotations: 0, waitingAnnotations: 0, qcPass: 0, qcReview: 0, qcReject: 0, openConflicts: 0, resolvedConflicts: 0, finalReady: 0, decisions: 0 };
  const rows = summary?.samples ?? [];
  const readyRows = rows.filter((item) => item.hasEnoughSubmissions);
  const conflictRows = rows.filter((item) => item.conflictStatus === "OPEN" || item.qcStatus === "REVIEW");
  const finalRows = rows.filter((item) => item.finalReady);
  const selectedConflict = conflictRows.find((item) => item.conflictId === selectedConflictId) ?? conflictRows[0] ?? null;
  const processingQcCounts = processingQc?.counts ?? { pending: 0, pendingReview: 0, pendingRejected: 0, downstreamLocked: 0, resolved: 0 };
  const processingQcRows = processingQc?.pending ?? [];
  const selectedProcessingQc = processingQcRows.find((item) => item.sampleId === selectedProcessingQcSampleId) ?? processingQcRows[0] ?? null;

  useEffect(() => {
    if (!selectedProcessingQc) return;
    setProcessingQcDecision(selectedProcessingQc.overallStatus === "REJECTED" ? "CONFIRM_REJECTED" : "APPROVE_VALID");
    setProcessingQcRejectionReason(selectedProcessingQc.rejectionReason ?? "");
  }, [selectedProcessingQc?.sampleId]);

  return (
    <>
      <PanelHero section="quality-control" />
      <section className="grid gap-4">
        <Card>
          <CardHeader className="items-start gap-3">
            <div><CardTitle>QC & phân xử</CardTitle><p className="mt-2 text-sm leading-6 text-slate-500">Duyệt REVIEW/REJECT của Role 2, kiểm đồng thuận nhãn Role 3 và chốt dữ liệu final.</p></div>
            <div className="flex flex-wrap gap-2"><Button type="button" onClick={() => { void loadQcSummary(); void loadProcessingQc(); }} disabled={!accessToken || isQcLoading || isProcessingQcLoading} className="min-h-10 bg-white px-4 text-xs text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50">{isQcLoading || isProcessingQcLoading ? "Đang tải" : "Làm mới"}</Button>{isManagerView ? <Button type="button" onClick={runQc} disabled={!accessToken} className="min-h-10 px-4 text-xs">Chạy QC nhãn</Button> : null}</div>
          </CardHeader>
          <CardContent className="grid gap-4">
            <div className="grid gap-3 md:grid-cols-3 xl:grid-cols-6">{isManagerView ? <CollectionMetric label="Role 2 chờ duyệt" value={processingQcCounts.pending.toLocaleString("vi-VN")} note={`${processingQcCounts.pendingReview} REVIEW · ${processingQcCounts.pendingRejected} REJECTED`} /> : null}<CollectionMetric label="Đủ nhãn" value={counts.enoughAnnotations.toLocaleString("vi-VN")} note="Mẫu đạt 2/3 annotator" /><CollectionMetric label="PASS" value={counts.qcPass.toLocaleString("vi-VN")} note="Có thể vào final" /><CollectionMetric label="REVIEW nhãn" value={counts.qcReview.toLocaleString("vi-VN")} note="Cần phân xử" /><CollectionMetric label="Conflict" value={counts.openConflicts.toLocaleString("vi-VN")} note="Case đang mở" /><CollectionMetric label="Final-ready" value={counts.finalReady.toLocaleString("vi-VN")} note="Đủ điều kiện xuất" /></div>
            {qcMessage ? <div className="rounded-2xl bg-white px-4 py-3 text-sm font-semibold text-slate-600 shadow-sm ring-1 ring-slate-100">{qcMessage}</div> : null}
            <div className="flex flex-wrap gap-2">{[{ id: "overview", label: "Tổng quan" }, ...(isManagerView ? [{ id: "processing", label: `Duyệt Role 2 (${processingQcCounts.pending})` }] : []), { id: "ready", label: "Mẫu cần QC nhãn" }, { id: "conflict", label: "Conflict nhãn" }, { id: "final", label: "Sẵn sàng final" }].map((tab) => <button key={tab.id} type="button" onClick={() => setQcTab(tab.id as typeof qcTab)} className={cn("rounded-full px-4 py-2 text-xs font-black transition", qcTab === tab.id ? "bg-primary text-white shadow-sm" : "bg-slate-100 text-slate-600 hover:bg-slate-200")}>{tab.label}</button>)}</div>
            {qcTab === "overview" ? <div className="grid gap-3 md:grid-cols-3"><QcInfoCard title="Coverage" value={counts.validProcessed ? Math.round((counts.enoughAnnotations / counts.validProcessed) * 100) + "%" : "0%"} note={counts.waitingAnnotations + " mẫu còn thiếu annotator"} /><QcInfoCard title="Phân xử" value={counts.decisions.toLocaleString("vi-VN")} note={counts.resolvedConflicts + " conflict đã đóng"} /><QcInfoCard title="Đường ra" value={counts.finalReady.toLocaleString("vi-VN")} note="Ghi vào final_dataset_records khi export" /></div> : null}
            {qcTab === "processing" && isManagerView ? <section className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_24rem]"><ProcessingQcTable rows={processingQcRows} selectedSampleId={selectedProcessingQc?.sampleId ?? ""} onSelect={setSelectedProcessingQcSampleId} /><Card className="p-4"><div className="flex items-start justify-between gap-2"><div><h3 className="font-black text-slate-950">Quyết định Role 2</h3><p className="mt-1 text-xs font-semibold text-slate-500">Guide 02 trang 27–29: nhóm trưởng duyệt trường hợp tranh luận.</p></div><Badge className="bg-amber-50 text-amber-700">{processingQcCounts.downstreamLocked} khóa</Badge></div>{processingQcMessage ? <div className="mt-3 rounded-xl bg-slate-50 p-3 text-xs font-semibold text-slate-600">{processingQcMessage}</div> : null}{selectedProcessingQc ? <div className="mt-3 grid gap-3"><div className="rounded-xl bg-slate-50 p-3"><b className="font-mono text-xs text-blue-700">{selectedProcessingQc.sampleId} · {selectedProcessingQc.rawId}</b><p className="mt-2 text-sm font-bold leading-6 text-slate-900">{selectedProcessingQc.headlineAnnotation || selectedProcessingQc.headlineRaw}</p><p className="mt-2 text-xs font-semibold text-slate-500">{selectedProcessingQc.sourceId} · {selectedProcessingQc.category} · {selectedProcessingQc.processorCode}</p>{selectedProcessingQc.canonicalUrl ? <a href={selectedProcessingQc.canonicalUrl} target="_blank" rel="noreferrer" className="mt-2 inline-flex items-center gap-1 text-xs font-bold text-blue-600">Mở bài gốc <ExternalLink className="h-3.5 w-3.5" /></a> : null}</div><div className="grid grid-cols-2 gap-2 text-xs">{[["Text", selectedProcessingQc.textQualityStatus], ["Image", selectedProcessingQc.imageQualityStatus], ["Metadata", selectedProcessingQc.metadataQualityStatus], ["Duplicate", selectedProcessingQc.duplicateStatus]].map(([label, value]) => <div key={label} className={cn("rounded-xl p-2 font-bold", qcValueClass(value))}>{label}: {value}</div>)}</div><div className="rounded-xl bg-amber-50 p-3 text-xs font-semibold leading-5 text-amber-800">{selectedProcessingQc.processingNote || "Chưa có processing_note."}</div>{selectedProcessingQc.downstreamLocked ? <div className="rounded-xl bg-rose-50 p-3 text-xs font-bold text-rose-700">Mẫu đã có dữ liệu Role 3/QC nên chỉ được xem, không được sửa tại đây.</div> : <><label className="grid gap-1 text-xs font-bold text-slate-500">Quyết định<select value={processingQcDecision} onChange={(event) => setProcessingQcDecision(event.target.value as typeof processingQcDecision)} className="h-10 rounded-lg border border-input bg-white px-3 text-sm font-semibold text-slate-800"><option value="APPROVE_VALID">Duyệt thành VALID</option><option value="CONFIRM_REJECTED">Xác nhận REJECTED</option></select></label>{processingQcDecision === "CONFIRM_REJECTED" ? <label className="grid gap-1 text-xs font-bold text-slate-500">rejection_reason<select value={processingQcRejectionReason} onChange={(event) => setProcessingQcRejectionReason(event.target.value)} className="h-10 rounded-lg border border-input bg-white px-3 text-sm font-semibold text-slate-800"><option value="">Chọn mã lý do</option>{REJECTION_REASONS.map((reason) => <option key={reason} value={reason}>{reason}</option>)}</select></label> : null}<ManualTextarea label="decision_note" value={processingQcDecisionNote} onChange={setProcessingQcDecisionNote} placeholder="Ghi căn cứ đã kiểm tra và quyết định cuối." /><Button type="button" onClick={decideProcessingQc} disabled={!processingQcDecisionNote.trim()} className="w-full">Lưu quyết định Role 2</Button></>}</div> : <div className="mt-3 rounded-xl bg-slate-50 p-4 text-sm font-semibold text-slate-500">Không còn mẫu Role 2 chờ duyệt.</div>}</Card></section> : null}
            {qcTab === "ready" ? <QcSampleTable rows={readyRows} empty="Không có mẫu đủ nhãn." /> : null}
            {qcTab === "conflict" ? <section className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]"><QcSampleTable rows={conflictRows} empty="Không có conflict." /><Card className="p-4"><h3 className="font-black text-slate-950">Phân xử</h3><label className="mt-3 grid gap-1 text-xs font-bold text-slate-500">Conflict<select value={selectedConflictId} onChange={(event) => setSelectedConflictId(event.target.value)} className="h-10 rounded-lg border border-input bg-white px-3 text-sm font-semibold text-slate-800 outline-none focus:ring-2 focus:ring-ring"><option value="">Chọn conflict</option>{conflictRows.filter((item) => item.conflictId).map((item) => <option key={item.conflictId ?? item.sampleId} value={item.conflictId ?? ""}>{item.sampleId} {"·"} {item.issueType ?? item.conflictStatus}</option>)}</select></label><div className="mt-3 rounded-xl bg-slate-50 p-3 text-xs font-semibold leading-5 text-slate-600">{selectedConflict ? selectedConflict.headline : "--"}</div><textarea value={decisionNote} onChange={(event) => setDecisionNote(event.target.value)} className="mt-3 min-h-24 w-full rounded-xl border border-input bg-white px-3 py-2 text-sm font-semibold text-slate-800 outline-none focus:ring-2 focus:ring-ring" /><Button type="button" onClick={adjudicateConflict} disabled={!isManagerView || !selectedConflictId} className="mt-3 w-full">Lưu phân xử</Button></Card></section> : null}
            {qcTab === "final" ? <QcSampleTable rows={finalRows} empty="Không có mẫu final-ready." /> : null}
          </CardContent>
        </Card>
      </section>
    </>
  );
}

function QcInfoCard({ title, value, note }: { title: string; value: string; note: string }) {
  return <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-100"><p className="text-xs font-black uppercase tracking-wide text-slate-400">{title}</p><b className="mt-2 block text-2xl font-black text-slate-950">{value}</b><span className="mt-1 block text-xs font-semibold text-slate-500">{note}</span></div>;
}

function QcSampleTable({ rows, empty }: { rows: QcSampleRow[]; empty: string }) {
  if (!rows.length) return <div className="rounded-2xl bg-slate-50 p-6 text-center text-sm font-semibold text-slate-500">{empty}</div>;
  return <div className="dashboard-table-wrap reference-scrollbar"><table className="w-full min-w-[56rem] text-sm"><thead><tr className="border-b text-left text-xs text-slate-500"><th className="py-3">Sample</th><th>Headline</th><th>Nguồn</th><th>Category</th><th>Nhãn</th><th>QC</th><th>Conflict</th></tr></thead><tbody>{rows.map((row) => <tr key={row.sampleId} className="border-b border-slate-100"><td className="py-3 font-mono text-xs font-bold text-blue-700">{row.sampleId}</td><td className="max-w-[24rem] truncate font-semibold text-slate-800">{row.headline}</td><td>{row.sourceId}</td><td>{row.category}</td><td>{row.submittedCount}/{row.requiredAnnotators}</td><td><Badge className={row.qcStatus === "PASS" ? "bg-emerald-50 text-emerald-700" : row.qcStatus === "REVIEW" ? "bg-amber-50 text-amber-700" : row.qcStatus === "REJECT" ? "bg-rose-50 text-rose-700" : "bg-slate-100 text-slate-600"}>{row.qcStatus ?? "WAIT"}</Badge></td><td><Badge className={row.conflictStatus === "OPEN" ? "bg-amber-50 text-amber-700" : row.conflictStatus === "RESOLVED" ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-600"}>{row.conflictStatus ?? "--"}</Badge></td></tr>)}</tbody></table></div>;
}

function qcValueClass(value: string) {
  if (["VALID", "PASS", "UNIQUE"].includes(value)) return "bg-emerald-50 text-emerald-700";
  if (["REJECTED", "REJECT", "DUPLICATE"].includes(value)) return "bg-rose-50 text-rose-700";
  return "bg-amber-50 text-amber-700";
}

function ProcessingQcTable({ rows, selectedSampleId, onSelect }: { rows: ProcessingQcRow[]; selectedSampleId: string; onSelect: (sampleId: string) => void }) {
  if (!rows.length) return <div className="rounded-2xl bg-slate-50 p-6 text-center text-sm font-semibold text-slate-500">Không còn mẫu Role 2 chờ duyệt.</div>;
  return <div className="dashboard-table-wrap reference-scrollbar"><table className="w-full min-w-[62rem] text-sm"><thead><tr className="border-b text-left text-xs text-slate-500"><th className="py-3">Sample / raw</th><th>Headline</th><th>Nguồn</th><th>Processor</th><th>Text</th><th>Image</th><th>Metadata</th><th>Kết luận</th><th>Khóa</th></tr></thead><tbody>{rows.map((row) => <tr key={row.sampleId} onClick={() => onSelect(row.sampleId)} className={cn("cursor-pointer border-b border-slate-100 transition hover:bg-blue-50/60", selectedSampleId === row.sampleId ? "bg-blue-50" : "bg-white")}><td className="py-3"><b className="block font-mono text-xs text-blue-700">{row.sampleId}</b><span className="mt-1 block font-mono text-[0.68rem] text-slate-500">{row.rawId}</span></td><td className="max-w-[22rem] truncate font-semibold text-slate-800">{row.headlineAnnotation || row.headlineRaw}</td><td>{row.sourceId}</td><td>{row.processorCode}</td><td><Badge className={qcValueClass(row.textQualityStatus)}>{row.textQualityStatus}</Badge></td><td><Badge className={qcValueClass(row.imageQualityStatus)}>{row.imageQualityStatus}</Badge></td><td><Badge className={qcValueClass(row.metadataQualityStatus)}>{row.metadataQualityStatus}</Badge></td><td><Badge className={qcValueClass(row.overallStatus)}>{row.overallStatus}</Badge></td><td><Badge className={row.downstreamLocked ? "bg-rose-50 text-rose-700" : "bg-emerald-50 text-emerald-700"}>{row.downstreamLocked ? "Role 3" : "Có thể duyệt"}</Badge></td></tr>)}</tbody></table></div>;
}

function AdjudicationPanel() {
  return <QualityPanel />;
}

function SchemaPanel() {
  return (
    <>
      <PanelHero section="schema" />
      <section className="grid gap-4 xl:grid-cols-[18rem_minmax(0,1fr)]">
        <Card><CardHeader><CardTitle>Dataset tables</CardTitle></CardHeader><CardContent className="grid gap-2">{Object.entries(DATASET_SCHEMA).map(([table, fields]) => <div key={table} className="rounded-xl bg-slate-50 p-3"><strong className="text-primary">{table}</strong><p className="text-xs text-slate-500">{fields.length} field dataset gốc</p></div>)}</CardContent></Card>
        <Card><CardHeader><CardTitle>Data dictionary preview</CardTitle></CardHeader><CardContent><div className="dashboard-table-wrap reference-scrollbar"><table className="w-full min-w-[48rem] text-sm"><thead><tr className="border-b text-left text-xs text-slate-500"><th className="py-3">Bảng</th><th>Field</th><th>Loại</th><th>Nguồn</th><th>Ghi chú</th></tr></thead><tbody>{Object.entries(DATASET_SCHEMA).flatMap(([table, fields]) => fields.slice(0, 6).map((field) => ({ table, field }))).map((row) => <tr key={`${row.table}-${row.field}`} className="border-b border-slate-100"><td className="py-3 font-semibold text-primary">{row.table}</td><td className="font-mono text-xs text-slate-800">{row.field}</td><td>dataset</td><td>Guideline/Prompt</td><td className="text-slate-500">Không đổi tên field</td></tr>)}</tbody></table></div></CardContent></Card>
      </section>
    </>
  );
}

function SourcePlanPanel() {
  const totalTarget = ACTIVE_COLLECTION_SOURCES.reduce((sum, source) => sum + source.finalTarget, 0);

  return (
    <>
      <PanelHero section="source-plan" />
      <section className="grid gap-4 xl:grid-cols-[minmax(0,1.15fr)_minmax(20rem,.85fr)]">
        <Card className="overflow-hidden">
          <CardHeader className="items-center">
            <div>
              <CardTitle>10 nguồn hoạt động · 2 nguồn lịch sử</CardTitle>
              <p className="mt-1 text-xs font-medium text-slate-500">SRC06/SRC08 được giữ để truy vết dữ liệu cũ; SRC11/SRC12 là nguồn dự phòng đã duyệt.</p>
            </div>
            <Badge className="bg-blue-50 text-blue-700">Mục tiêu mềm {totalTarget.toLocaleString("vi-VN")}</Badge>
          </CardHeader>
          <CardContent className="grid gap-2">
            {OFFICIAL_SOURCES.map((source) => {
              const homepage = "https://" + source.domain;
              const share = source.isActiveByDefault ? Math.round(source.finalTarget / totalTarget * 100) : 0;
              return (
                <a key={source.id} href={homepage} target="_blank" rel="noreferrer" className="group grid grid-cols-[3.6rem_minmax(0,1fr)_6rem_2rem] items-center gap-3 rounded-2xl bg-white p-3 shadow-sm ring-1 ring-slate-100 transition hover:-translate-y-0.5 hover:bg-blue-50/45 hover:ring-blue-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400">
                  <span className="grid h-10 w-10 place-items-center rounded-xl bg-blue-50 text-xs font-black text-blue-700">{source.id.replace("SRC", "S")}</span>
                  <span className="min-w-0">
                    <strong className="block truncate text-slate-950">{source.name}</strong>
                    <span className="mt-0.5 flex min-w-0 items-center gap-1.5 text-xs font-medium text-slate-500"><Globe2 className="h-3.5 w-3.5 shrink-0" /><span className="truncate">{source.domain}</span><span className="hidden shrink-0 sm:inline">· {source.group}</span></span>
                  </span>
                  <span className="min-w-0">
                    <b className="block text-right text-sm text-slate-900">{source.isActiveByDefault ? source.finalTarget.toLocaleString("vi-VN") : "Lịch sử"}</b>
                    <span className="mt-1 block h-1.5 overflow-hidden rounded-full bg-slate-100"><span className="block h-full rounded-full bg-blue-500" style={{ width: share + "%" }} /></span>
                  </span>
                  <span className="grid h-8 w-8 place-items-center rounded-full bg-slate-50 text-slate-400 transition group-hover:bg-blue-600 group-hover:text-white"><ExternalLink className="h-4 w-4" /></span>
                </a>
              );
            })}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <div>
              <CardTitle>10 category chuẩn hóa</CardTitle>
              <p className="mt-1 text-xs font-medium text-slate-500">Category dùng để chia nguồn/tháng/hạng mục, tránh giao trùng việc.</p>
            </div>
          </CardHeader>
          <CardContent className="grid gap-2 sm:grid-cols-2 xl:grid-cols-1">
            {OFFICIAL_CATEGORIES.map((cat) => <div key={cat.code} className="rounded-2xl bg-slate-50 p-3 ring-1 ring-slate-100"><strong className="text-primary">{cat.code}</strong><span className="ml-2 font-semibold text-slate-900">{cat.name}</span><p className="mt-1 text-xs leading-5 text-slate-500">{cat.note}</p></div>)}
          </CardContent>
        </Card>
      </section>
    </>
  );
}

type DataFoundationTableStatus = {
  table: string;
  group: string;
  label: string;
  count: number;
  status: "ok" | "error";
  message: string | null;
};

type DataFoundationSummary = {
  success: boolean;
  project: { url: string; ref: string };
  generatedAt: string;
  health: "connected" | "needs_attention";
  totals: Record<string, number>;
  tables: DataFoundationTableStatus[];
  errors: DataFoundationTableStatus[];
};

const foundationLayerFilters = [
  { value: "all", label: "Tất cả", hint: "Xem toàn bộ flow" },
  { value: "drive", label: "Drive", hint: "Chỉ folder / file" },
  { value: "warehouse", label: "Supabase", hint: "Chỉ bảng thật" },
  { value: "output", label: "Output", hint: "Chỉ file đầu ra" }
] as const;

function formatNumber(value: number | undefined) {
  return Number(value ?? 0).toLocaleString("vi-VN");
}

function DataFoundationPanel({ accessToken }: { accessToken?: string }) {
  const [summary, setSummary] = useState<DataFoundationSummary | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [selectedLayer, setSelectedLayer] = useState<(typeof foundationLayerFilters)[number]["value"]>("all");

  const loadSummary = async () => {
    if (!accessToken) {
      setMessage("Cần đăng nhập để kiểm tra kho dữ liệu.");
      return;
    }
    setIsLoading(true);
    setMessage("Đang kiểm tra kết nối...");
    try {
      const response = await fetch("/api/data-foundation/summary", {
        headers: { Authorization: `Bearer ${accessToken}` },
        cache: "no-store"
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok || !payload?.success) throw new Error(payload?.message || "Không đọc được trạng thái kho dữ liệu.");
      setSummary(payload as DataFoundationSummary);
      setMessage(payload.health === "connected" ? "Kho dữ liệu đang kết nối ổn định." : "Có bảng cần kiểm tra quyền hoặc schema.");
    } catch (error) {
      setSummary(null);
      setMessage(error instanceof Error ? error.message : "Không kiểm tra được kho dữ liệu.");
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    void loadSummary();
  }, [accessToken]);

  const healthLabel = summary?.health === "connected" ? "Đã kết nối" : summary ? "Cần kiểm tra" : "Chưa có dữ liệu";
  const totalRecords = Object.values(summary?.totals ?? {}).reduce((sum, value) => sum + value, 0);
  const selectedLayerLabel = foundationLayerFilters.find((filter) => filter.value === selectedLayer)?.label ?? "Tất cả";
  const tableStatusByName = new Map((summary?.tables ?? []).map((table) => [table.table, table] as const));
  const getTableBadge = (tableName: string) => {
    const table = tableStatusByName.get(tableName);
    if (!table) return "--";
    return table.status === "error" ? "ERR" : formatNumber(table.count);
  };
  const foundationStageCards = [
    {
      id: "control",
      step: "01",
      title: "Quản trị & danh mục",
      drive: "00_Management/ · 01_Documents/",
      note: "Batch lớn, phân việc, nguồn, category và tài liệu guide.",
      tables: ["project_batches", "batch_stage_assignments", "official_sources", "project_categories", "schema_dictionary"],
      outputs: [
        { file: "Project_Tracker.xlsx", fields: ["project_batch_code", "target_count", "deadline", "status"] },
        { file: "Source_Plan.xlsx", fields: ["source_id", "source_name", "domain", "final_target"] }
      ]
    },
    {
      id: "raw",
      step: "02",
      title: "Raw data",
      drive: "02_Raw_Data/",
      note: "Role 1 lưu bài gốc, ảnh, HTML và log crawl.",
      tables: ["collection_batches", "raw_articles", "image_manifest", "crawl_logs"],
      outputs: [
        { file: "articles_raw.csv", fields: DATASET_SCHEMA.articlesRaw },
        { file: "image_manifest.csv", fields: DATASET_SCHEMA.imageManifest },
        { file: "crawl_log.csv", fields: DATASET_SCHEMA.crawlLog }
      ]
    },
    {
      id: "processing",
      step: "03",
      title: "Processed data",
      drive: "03_Processed_Data/",
      note: "Role 2 tạo snapshot, kiểm tra lỗi, chuẩn hóa mẫu hợp lệ.",
      tables: ["raw_snapshots", "processing_runs", "processed_samples", "event_clusters"],
      outputs: [
        { file: "master_processed_v1.0.csv", fields: DATASET_SCHEMA.processedSamples }
      ]
    },
    {
      id: "annotation-qc",
      step: "04",
      title: "Annotation & QC",
      drive: "04_Annotation/ · 05_Quality_Control/",
      note: "Role 3 gán nhãn, QC rà conflict và phân xử nếu cần.",
      tables: ["annotation_batches", "annotation_assignments", "annotation_submissions", "qc_reviews", "conflict_cases", "adjudication_decisions"],
      outputs: [
        { file: "annotation_output.csv", fields: DATASET_SCHEMA.annotationOutput },
        { file: "qc_decision_log.csv", fields: ["sample_id", "qc_status", "issue_type", "decision_id", "decided_by", "decided_at"] }
      ]
    },
    {
      id: "final",
      step: "05",
      title: "Final dataset",
      drive: "06_Final_Dataset/ · 07_Archive/",
      note: "PM đóng băng version cuối, xuất dataset và lưu archive.",
      tables: ["dataset_versions", "final_dataset_records", "export_jobs"],
      outputs: [
        { file: "ViClickStance_v1.0.csv", fields: DATASET_SCHEMA.finalDataset },
        { file: "Dataset package", fields: ["data_dictionary", "datasheet", "statistics", "changelog"] }
      ]
    }
  ];
  return (
    <>
      <PanelHero section="data-foundation" />
      <section className="grid gap-4">
        <Card className="p-5">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <Badge className={summary?.health === "connected" ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"}>{healthLabel}</Badge>
                <Badge className="bg-blue-50 text-blue-700">Chỉ xem</Badge>
                <Badge className="bg-slate-100 text-slate-700">{selectedLayerLabel}</Badge>
              </div>
              <h2 className="mt-3 text-2xl font-black tracking-tight text-slate-950">Kho dữ liệu thật</h2>
              <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-600">Gom theo 5 giai đoạn để thấy nhanh: dữ liệu nằm ở Drive nào, bảng Supabase nào, và file đó có những field gì.</p>
              <p className="mt-2 text-xs font-semibold text-slate-500">{message || "Sẵn sàng kiểm tra."} · {summary?.generatedAt ? new Date(summary.generatedAt).toLocaleString("vi-VN") : "Chưa có thời điểm cập nhật"}</p>
            </div>
            <Button onClick={loadSummary} disabled={isLoading} className="min-h-10 px-4 py-2 text-xs bg-emerald-600 hover:bg-emerald-500">
              <RefreshCw className="mr-2 h-3.5 w-3.5" />
              {isLoading ? "Đang tải..." : "Làm mới"}
            </Button>
          </div>
          <div className="mt-5 grid gap-3 md:grid-cols-2 xl:grid-cols-4">
            <FoundationMetric title="Tổng bản ghi" value={formatNumber(totalRecords)} note="Cộng từ các bảng Supabase đọc được." tone="blue" />
            <FoundationMetric title="Bảng thật" value={formatNumber(summary?.tables.length)} note="Không giả lập số liệu." tone="emerald" />
            <FoundationMetric title="Tầng Drive" value={`${driveLakeZones.length} zone`} note="00_Management đến 07_Archive." tone="violet" />
            <FoundationMetric title="File chuẩn" value={`${canonicalDatasetTables.length} file`} note="Raw, processed, annotation, final." tone="amber" />
          </div>
        </Card>

        <Card className="border-slate-200 bg-white shadow-sm">
          <CardHeader className="items-start gap-3 lg:flex lg:flex-row lg:items-center lg:justify-between">
            <div>
              <CardTitle>Luồng dữ liệu theo giai đoạn</CardTitle>
              <p className="mt-1 text-xs font-medium text-slate-500">Mỗi giai đoạn hiện thẳng bảng, file và field; không dùng canvas kéo qua kéo lại nữa.</p>
            </div>
            <div className="flex flex-wrap gap-2">
              {foundationLayerFilters.map((filter) => (
                <Button
                  key={filter.value}
                  onClick={() => setSelectedLayer(filter.value)}
                  className={cn(
                    "min-h-9 px-3 py-1.5 text-xs",
                    selectedLayer === filter.value
                      ? "bg-slate-950 text-white hover:bg-slate-800"
                      : "bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50"
                  )}
                >
                  {filter.label}
                </Button>
              ))}
            </div>
          </CardHeader>
          <CardContent className="grid gap-4">
            {foundationStageCards.map((stage) => {
              const visible = selectedLayer === "all" || (selectedLayer === "drive" && ["control", "raw"].includes(stage.id)) || (selectedLayer === "warehouse" && ["control", "raw", "processing", "annotation-qc", "final"].includes(stage.id)) || (selectedLayer === "output" && ["raw", "processing", "annotation-qc", "final"].includes(stage.id));
              return (
                <div key={stage.id} className={cn("rounded-[1.4rem] border p-4 transition", visible ? "border-slate-200 bg-slate-50 shadow-sm" : "border-slate-200/70 bg-slate-50/60 opacity-45")}>
                  <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
                    <div>
                      <div className="flex items-center gap-2">
                        <Badge className="bg-slate-950 text-white">{stage.step}</Badge>
                        <h3 className="text-base font-black text-slate-950">{stage.title}</h3>
                      </div>
                      <p className="mt-1 text-xs font-semibold text-slate-500">{stage.note}</p>
                    </div>
                    <Badge className="w-fit bg-white text-slate-700 ring-1 ring-slate-200">{stage.outputs.reduce((sum, output) => sum + output.fields.length, 0)} field</Badge>
                  </div>

                  <div className="mt-4 grid gap-3 lg:grid-cols-[minmax(0,.75fr)_minmax(0,1.25fr)]">
                    <div className="rounded-2xl bg-white p-3 ring-1 ring-slate-100">
                      <p className="text-[10px] font-black uppercase tracking-[0.18em] text-slate-400">Drive</p>
                      <p className="mt-2 rounded-xl bg-sky-50 px-3 py-2 text-xs font-bold text-sky-700">{stage.drive}</p>

                      <p className="mt-3 text-[10px] font-black uppercase tracking-[0.18em] text-slate-400">Bảng Supabase</p>
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {stage.tables.map((tableName) => (
                          <span key={tableName} className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-bold text-emerald-800 ring-1 ring-emerald-100">
                            {tableName}
                            <b className="rounded-full bg-white px-1.5 text-slate-700">{getTableBadge(tableName)}</b>
                          </span>
                        ))}
                      </div>
                    </div>

                    <div className="rounded-2xl bg-white p-3 ring-1 ring-slate-100">
                      <p className="text-[10px] font-black uppercase tracking-[0.18em] text-slate-400">File đầu ra & field</p>
                      <div className="mt-2 grid gap-3">
                        {stage.outputs.map((output) => (
                          <div key={output.file} className="rounded-2xl bg-slate-50 p-3 ring-1 ring-slate-100">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <b className="text-sm text-slate-950">{output.file}</b>
                              <Badge className="bg-white text-slate-700">{output.fields.length} field</Badge>
                            </div>
                            <div className="mt-2 flex flex-wrap gap-1.5">
                              {output.fields.map((field) => (
                                <span key={field} className="rounded-full bg-white px-2 py-1 text-[10px] font-semibold text-slate-600 ring-1 ring-slate-100">
                                  {field}
                                </span>
                              ))}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </CardContent>
        </Card>

        <div className="grid gap-4 lg:grid-cols-3">
          <Card>
            <CardHeader><CardTitle>Điểm cần nhớ</CardTitle></CardHeader>
            <CardContent className="grid gap-2 text-xs text-slate-600">
              {dataFoundationPrinciples.map((principle) => <div key={principle} className="rounded-2xl bg-slate-50 p-3 leading-5">{principle}</div>)}
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle>Drive zones</CardTitle></CardHeader>
            <CardContent className="flex flex-wrap gap-2">
              {driveLakeZones.map((zone) => (
                <span key={zone.path} className="rounded-full bg-sky-50 px-3 py-1.5 text-xs font-bold text-sky-700 ring-1 ring-sky-100" title={`${zone.owner} · ${zone.contents}`}>
                  {zone.path}
                </span>
              ))}
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle>Supabase buckets</CardTitle></CardHeader>
            <CardContent className="flex flex-wrap gap-2 text-xs">
              {supabaseStorageBuckets.map((bucket) => (
                <span key={bucket.bucket} className="rounded-full bg-blue-50 px-3 py-1.5 font-bold text-blue-700 ring-1 ring-blue-100" title={`${bucket.use} · ${bucket.driveMapping}`}>
                  {bucket.bucket}
                </span>
              ))}
            </CardContent>
          </Card>
        </div>
      </section>
    </>
  );
}

function FoundationMetric({ title, value, note, tone }: { title: string; value: string; note: string; tone: "blue" | "emerald" | "violet" | "amber" }) {
  const toneClass = tone === "emerald" ? "from-emerald-500 to-teal-400" : tone === "violet" ? "from-violet-500 to-fuchsia-400" : tone === "amber" ? "from-amber-500 to-orange-400" : "from-sky-500 to-blue-400";
  return <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-100"><div className={cn("mb-3 h-1.5 rounded-full bg-gradient-to-r", toneClass)} /><p className="text-xs font-bold uppercase tracking-wide text-slate-400">{title}</p><b className="mt-2 block truncate text-2xl font-black text-slate-950">{value}</b><p className="mt-1 two-line text-xs font-semibold leading-5 text-slate-500">{note}</p></div>;
}

function GuidelinesPanel() {
  return (
    <>
      <PanelHero section="guidelines" />
      <section className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {SOURCE_OF_TRUTH.map((doc, index) => <Card key={doc} className="p-5"><div className="mb-4 grid h-11 w-11 place-items-center rounded-xl bg-blue-50 text-blue-600"><LockKeyhole className="h-5 w-5" /></div><strong>{doc}</strong><p className="mt-2 text-xs leading-5 text-slate-500">Source of truth #{index + 1}. UI chỉ phản ánh cấu hình đã chốt, không thay đổi field dataset.</p></Card>)}
      </section>
      <WorkflowRail />
    </>
  );
}


function FinalDatasetPanel({ accessToken, profile }: { accessToken?: string; profile?: AuthProfile }) {
  const isManagerView = profile?.role === "PROJECT_MANAGER" || profile?.role === "STUDENT_LEADER";
  const [version, setVersion] = useState("v1.0-draft");
  const [message, setMessage] = useState("");
  const [isExporting, setIsExporting] = useState(false);

  const exportFinalDataset = async () => {
    if (!accessToken) return;
    const confirmed = window.confirm("Tạo bản final " + version + " từ các mẫu QC PASS và conflict đã phân xử? Hệ thống sẽ ghi dataset_versions, final_dataset_records và export_jobs.");
    if (!confirmed) return;
    setIsExporting(true);
    setMessage("Đang tạo final dataset...");
    const response = await fetch("/api/final/export", { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + accessToken }, body: JSON.stringify({ version, freeze: false }) });
    const payload = await response.json().catch(() => ({}));
    setIsExporting(false);
    if (!response.ok || !payload?.success) { setMessage(payload?.message || "Không tạo được final dataset."); return; }
    setMessage("Đã ghi " + payload.recordCount + " mẫu vào " + payload.datasetPath + ".");
  };

  return (
    <>
      <PanelHero section="final-dataset" />
      <section className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <Card><CardHeader><CardTitle>Schema final v1.0</CardTitle></CardHeader><CardContent><div className="grid gap-2 md:grid-cols-3">{DATASET_SCHEMA.finalDataset.map((field) => <span key={field} className="rounded-xl bg-slate-50 px-3 py-2 font-mono text-xs text-slate-700">{field}</span>)}</div></CardContent></Card>
        <Card className="p-5"><PackageCheck className="h-8 w-8 text-emerald-500" /><h3 className="mt-4 text-lg font-black text-slate-950">{STORAGE_PATHS.finalDataset}</h3><label className="mt-4 grid gap-1 text-xs font-bold text-slate-500">Version<Input value={version} onChange={(event) => setVersion(event.target.value)} className="h-10 bg-white text-sm font-semibold text-slate-800" /></label><Button type="button" disabled={!isManagerView || !accessToken || isExporting} onClick={exportFinalDataset} className="mt-4 w-full">{isExporting ? "Đang export" : "Tạo final dataset"}</Button>{message ? <div className="mt-3 rounded-2xl bg-slate-50 p-3 text-xs font-semibold leading-5 text-slate-600">{message}</div> : null}</Card>
      </section>
      <Card>
        <CardHeader><CardTitle>Đường ghi file</CardTitle></CardHeader>
        <CardContent className="grid gap-3 md:grid-cols-3">
          {["dataset_versions", "final_dataset_records", "export_jobs"].map((item) => <div key={item} className="rounded-2xl border border-slate-100 bg-white p-4 text-sm font-semibold shadow-sm">{item}</div>)}
        </CardContent>
      </Card>
      <ProjectDataPreview accessToken={accessToken} profile={profile} />
    </>
  );
}

function GenericPanel({ section }: { section: Exclude<WorkspaceSection, "dashboard" | "tasks" | "data-foundation" | "personnel" | "collection" | "processing" | "annotation" | "quality-control" | "adjudication" | "schema" | "source-plan" | "guidelines" | "final-dataset"> }) {
  const tab = workspaceTabs.find((item) => item.id === section)!;
  return (
    <>
      <PanelHero section={section} />
      <section className="grid gap-4 lg:grid-cols-3">
        {["Việc cần làm", "Luồng dữ liệu", "Kiểm soát truy vết"].map((title, index) => <Card key={title} className="p-5"><div className={cn("mb-4 grid h-11 w-11 place-items-center rounded-xl bg-gradient-to-br text-white", stageTone[index])}>{index === 0 ? <ListIcon /> : index === 1 ? <Fingerprint className="h-5 w-5" /> : <Sparkles className="h-5 w-5" />}</div><h3 className="font-black text-slate-950">{title}</h3><p className="mt-2 text-sm leading-6 text-slate-600">{tab.description}. Panel này dùng cùng schema/workflow ViClickStance và sẵn sàng nối Supabase khi có dữ liệu thật.</p></Card>)}
      </section>
      <WorkflowRail />
    </>
  );
}

function ListIcon() {
  return <FileCheck2 className="h-5 w-5" />;
}

type PersonnelApiMember = {
  id: string;
  code: string;
  email: string | null;
  name: string;
  role: string;
  roleLabel: string;
  team: string;
  teamLabel: string;
  defaultSection: string;
  isActive: boolean;
  assignedCount: number;
  completedCount: number;
};

type PersonnelSummary = {
  total: number;
  active: number;
  assigned: number;
  completed: number;
  teams: Record<string, number>;
};

type BatchAssignmentItem = {
  id: string;
  stage: "COLLECTION" | "PROCESSING" | "ANNOTATION";
  memberCode: string;
  rangeStart: number;
  rangeEnd: number;
  target: number;
  status: string;
  dueDate: string;
  folderPath: string;
  fileManifest?: {
    files?: string[];
    drive?: { folderId?: string; folderUrl?: string };
    driveSync?: { status?: "PENDING" | "SYNCING" | "SUCCESS" | "FAILED"; error?: string; requiresAuth?: boolean };
  };
};

type AssignmentBatchItem = {
  id: string;
  code: string;
  title: string;
  target: number;
  sourceIds: string[];
  categoryCodes: string[];
  monthStart: string;
  monthEnd: string;
  deadline: string;
  status: string;
  createdAt: string;
  assignments: BatchAssignmentItem[];
  collectionBatches?: Array<{
    id: string;
    sourceId: string;
    month: string;
    category: string;
    target: number;
    assignee: string;
    rangeStart?: number;
    rangeEnd?: number;
    status: string;
    rawCount?: number;
    storedRawCount?: number;
    excludedRawCount?: number;
    lastSavedAt?: string | null;
    recentRaw?: Array<{ rawId: string; headline?: string | null; url?: string | null; createdAt?: string | null; collectorId?: string | null }>;
  }>;
  processingProgress?: Array<{
    code: string;
    plannedTarget: number;
    runCount: number;
    activeRuns: number;
    submittedRuns: number;
    input: number;
    processed: number;
    valid: number;
    review: number;
    rejected: number;
    lastActivityAt?: string | null;
    runs: Array<{
      id: string;
      code?: string | null;
      collectionBatchId?: string | null;
      status: string;
      input: number;
      processed: number;
      valid: number;
      review: number;
      rejected: number;
    }>;
  }>;
};

function buildMonthRange(startMonth: string, endMonth: string) {
  if (!startMonth || !endMonth) return [];
  const [startYear, startIndex] = startMonth.split("-").map(Number);
  const [endYear, endIndex] = endMonth.split("-").map(Number);
  if (!startYear || !startIndex || !endYear || !endIndex) return [];
  const startDate = new Date(startYear, startIndex - 1, 1);
  const endDate = new Date(endYear, endIndex - 1, 1);
  if (startDate > endDate) return [];
  const months: string[] = [];
  const cursor = new Date(startDate);
  while (cursor <= endDate && months.length < 12) {
    months.push(cursor.getFullYear() + "-" + String(cursor.getMonth() + 1).padStart(2, "0"));
    cursor.setMonth(cursor.getMonth() + 1);
  }
  return months;
}

function defaultBatchDeadline() {
  const date = new Date();
  date.setDate(date.getDate() + 7);
  return date.toISOString().slice(0, 10);
}

function getBatchDeadlineStatus(deadline: string, completed: boolean) {
  if (completed || !/^\d{4}-\d{2}-\d{2}$/.test(deadline)) return null;
  const deadlineParts = deadline.split("-").map(Number);
  const todayParts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).formatToParts(new Date());
  const todayValues = Object.fromEntries(todayParts.map((part) => [part.type, part.value]));
  const deadlineDay = Date.UTC(deadlineParts[0], deadlineParts[1] - 1, deadlineParts[2]);
  const todayDay = Date.UTC(Number(todayValues.year), Number(todayValues.month) - 1, Number(todayValues.day));
  const daysRemaining = Math.round((deadlineDay - todayDay) / 86400000);

  if (daysRemaining < 0) return { label: `Trễ ${Math.abs(daysRemaining)} ngày`, className: "bg-rose-100 text-rose-700 ring-1 ring-rose-200" };
  if (daysRemaining === 0) return { label: "Hạn hôm nay", className: "bg-amber-100 text-amber-800 ring-1 ring-amber-200" };
  return { label: `Còn ${daysRemaining} ngày`, className: "bg-sky-100 text-sky-700 ring-1 ring-sky-200" };
}

function clampSampleTarget(value: number) {
  if (!Number.isFinite(value)) return 1;
  return Math.min(15000, Math.max(1, Math.round(value)));
}

function monthBoundaryLabel(month: string, boundary: "start" | "end") {
  if (!month) return "--/--/----";
  const [yearText, monthText] = month.split("-");
  const year = Number(yearText);
  const monthIndex = Number(monthText) - 1;
  if (!Number.isFinite(year) || !Number.isFinite(monthIndex)) return "--/--/----";
  const date = boundary === "start" ? new Date(year, monthIndex, 1) : new Date(year, monthIndex + 1, 0);
  return date.toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit", year: "numeric" });
}

function splitPreview(total: number, codes: string[]) {
  if (!codes.length || total <= 0) return [];
  const base = Math.floor(total / codes.length);
  let start = 1;
  return codes.map((code, index) => {
    const count = index === codes.length - 1 ? total - base * (codes.length - 1) : base;
    const end = start + Math.max(0, count) - 1;
    const item = { code, start, end, count: Math.max(0, count) };
    start = end + 1;
    return item;
  }).filter((item) => item.count > 0);
}

function personnelRoleLabel(role: string) {
  if (role === "COLLECTION_MEMBER") return "Thành viên thu thập";
  if (role === "PROCESSING_MEMBER") return "Thành viên xử lý";
  if (role === "ANNOTATION_MEMBER") return "Thành viên gán nhãn";
  return role;
}

function personnelTeamLabel(team: string) {
  if (team === "Collection") return "Thu thập";
  if (team === "Processing") return "Xử lý";
  if (team === "Annotation") return "Gán nhãn";
  return team;
}

function stageLabel(stage: string) {
  if (stage === "COLLECTION") return "Thu thập";
  if (stage === "PROCESSING") return "Xử lý";
  return "Gán nhãn";
}
const batchOutputExpectations = [
  {
    stage: "Thu thập",
    folder: "02_Raw_Data/{batch}/{Cxx}",
    files: ["articles_raw.csv", "image_manifest.csv", "crawl_log.csv", "html/", "images/"],
    result: "Dữ liệu raw, ảnh, HTML và log thu thập để chuyển sang xử lý."
  },
  {
    stage: "Xử lý",
    folder: "03_Processed_Data/{batch}/{Pxx}",
    files: ["raw_snapshot_manifest.csv", "schema_validation_report.csv", "metadata_normalized.csv", "dedup_report.csv", "master_annotation_ready.csv"],
    result: "Dữ liệu đã kiểm schema, chuẩn hóa, lọc lỗi/trùng và sẵn sàng tạo batch annotation."
  },
  {
    stage: "Gán nhãn",
    folder: "04_Annotation/{batch}/{Axx}",
    files: ["annotation_assignments.csv", "annotation_drafts.csv", "annotation_submissions.csv", "annotation_decision_log.csv"],
    result: "Phiếu gán nhãn, bản nháp, bản nộp và log quyết định để đưa sang QC."
  }
];

function BatchExpectedOutputs({ batchCode }: { batchCode: string }) {
  return (
    <div className="rounded-2xl bg-white p-3 shadow-sm ring-1 ring-slate-100">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <b className="text-sm text-slate-950">Kỳ vọng đầu ra</b>
          <p className="mt-1 text-xs font-semibold text-slate-500">Khi batch hoàn thành, Drive có đủ folder/file theo từng khâu.</p>
        </div>
        <Badge className="bg-emerald-50 text-emerald-700">Drive</Badge>
      </div>
      <div className="mt-3 grid gap-2 md:grid-cols-3">
        {batchOutputExpectations.map((item) => (
          <div key={item.stage} className="rounded-xl bg-slate-50 p-3">
            <div className="flex items-center justify-between gap-2">
              <b className="text-xs text-slate-900">{item.stage}</b>
              <span className="text-[0.68rem] font-bold text-slate-400">{item.files.length} mục</span>
            </div>
            <p className="mt-1 truncate font-mono text-[0.68rem] font-semibold text-slate-500">{item.folder.replace("{batch}", batchCode)}</p>
            <p className="mt-2 text-xs font-semibold leading-5 text-slate-600">{item.result}</p>
            <p className="mt-2 line-clamp-2 text-[0.68rem] font-semibold text-slate-400">{item.files.join(", ")}</p>
          </div>
        ))}
      </div>
    </div>
  );
}


function BatchCollectionProgress({ batch }: { batch: AssignmentBatchItem }) {
  const collectionBatches = batch.collectionBatches ?? [];
  const collectionAssignments = batch.assignments.filter((assignment) => assignment.stage === "COLLECTION");
  const collectorCodes = Array.from(new Set([...collectionAssignments.map((assignment) => assignment.memberCode), ...collectionBatches.map((item) => item.assignee)].filter(Boolean))).sort();
  const rows = collectorCodes.map((code) => {
    const assigned = collectionBatches.filter((item) => item.assignee === code);
    const target = assigned.reduce((sum, item) => sum + Number(item.target ?? 0), 0);
    const saved = assigned.reduce((sum, item) => sum + Number(item.rawCount ?? 0), 0);
    const completed = assigned.filter((item) => Number(item.rawCount ?? 0) >= Number(item.target ?? 0)).length;
    const recentRaw = assigned.flatMap((item) => (item.recentRaw ?? []).map((raw) => ({ ...raw, batchId: item.id, category: item.category }))).sort((left, right) => String(right.createdAt ?? "").localeCompare(String(left.createdAt ?? ""))).slice(0, 5);
    const lastSavedAt = recentRaw[0]?.createdAt ?? null;
    return { code, assigned, target, saved, completed, recentRaw, lastSavedAt };
  });
  const totalTarget = collectionBatches.reduce((sum, item) => sum + Number(item.target ?? 0), 0);
  const totalSaved = collectionBatches.reduce((sum, item) => sum + Number(item.rawCount ?? 0), 0);
  const totalStored = collectionBatches.reduce((sum, item) => sum + Number(item.storedRawCount ?? item.rawCount ?? 0), 0);
  const totalExcluded = collectionBatches.reduce((sum, item) => sum + Number(item.excludedRawCount ?? 0), 0);

  return (
    <div className="rounded-2xl bg-white p-3 shadow-sm ring-1 ring-slate-100">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <b className="text-sm text-slate-950">{"Tiến độ thu thập theo nhân sự"}</b>
          <p className="mt-1 text-xs font-semibold text-slate-500">{totalSaved}/{totalTarget} {"bài đủ điều kiện"} {"·"} {totalStored} đã lưu {"·"} {totalExcluded} loại trừ</p>
        </div>
        <Badge className="bg-sky-50 text-sky-700">{"Dữ liệu thật"}</Badge>
      </div>
      <div className="mt-3 grid gap-2 md:grid-cols-3">
        {rows.map((row) => {
          const progress = row.target > 0 ? Math.min(100, Math.round((row.saved / row.target) * 100)) : 0;
          return (
            <details key={row.code} className="rounded-xl bg-slate-50 p-3 open:bg-white open:ring-1 open:ring-sky-100">
              <summary className="cursor-pointer list-none">
                <div className="flex items-center justify-between gap-2">
                  <b className="text-sm text-slate-950">{row.code}</b>
                  <Badge className={progress >= 100 ? "bg-emerald-50 text-emerald-700" : row.saved > 0 ? "bg-sky-50 text-sky-700" : "bg-slate-100 text-slate-600"}>{row.saved}/{row.target}</Badge>
                </div>
                <Progress value={progress} className="mt-2 h-1.5" indicatorClassName={progress >= 100 ? "bg-emerald-500" : "bg-sky-500"} />
                <div className="mt-2 grid grid-cols-2 gap-2 text-[0.68rem] font-bold text-slate-500">
                  <span>{row.assigned.length} batch con</span>
                  <span className="text-right">{row.completed} {"hoàn tất"}</span>
                </div>
                <p className="mt-1 truncate text-[0.68rem] font-semibold text-slate-400">{"Lưu gần nhất"}: {row.lastSavedAt ? new Date(row.lastSavedAt).toLocaleString("vi-VN") : "chưa có"}</p>
              </summary>
              <div className="mt-3 grid gap-2">
                {row.assigned.map((item) => <div key={item.id} className="rounded-lg bg-slate-50 p-2 text-[0.68rem] font-semibold text-slate-600"><div className="flex justify-between gap-2"><b className="truncate text-slate-900">{item.category}</b><span>{item.rawCount ?? 0}/{item.target}{item.excludedRawCount ? ` · ${item.excludedRawCount} loại` : ""}</span></div><p className="truncate text-slate-400">{item.id}</p></div>)}
                {row.recentRaw.length ? <div className="rounded-lg bg-sky-50 p-2"><b className="text-[0.68rem] text-sky-800">{"Bài đã lưu gần đây"}</b><div className="mt-1 grid gap-1">{row.recentRaw.map((raw) => <a key={raw.rawId} href={raw.url ?? undefined} target="_blank" rel="noreferrer" className="truncate text-[0.68rem] font-semibold text-sky-700">{raw.rawId} {"·"} {raw.headline || raw.category}</a>)}</div></div> : null}
              </div>
            </details>
          );
        })}
      </div>
      {!rows.length ? <div className="mt-3 rounded-xl bg-slate-50 p-4 text-center text-sm font-semibold text-slate-500">{"Chưa có phân công thu thập."}</div> : null}
    </div>
  );
}


function BatchProcessingProgress({ batch }: { batch: AssignmentBatchItem }) {
  const rows = batch.processingProgress ?? [];
  const [sortMode, setSortMode] = useState<"priority" | "recent" | "completed" | "progress">("priority");
  const totalInput = rows.reduce((sum, row) => sum + row.input, 0);
  const totalProcessed = rows.reduce((sum, row) => sum + row.processed, 0);
  const totalRuns = rows.reduce((sum, row) => sum + row.runCount, 0);

  const sortedRows = useMemo(() => {
    const statusRank = (row: (typeof rows)[number]) => {
      if (row.runCount === 0 || row.activeRuns > 0 || row.processed < row.input) return 0;
      if (row.processed >= row.input && row.input > 0) return 2;
      return 1;
    };
    return [...rows].sort((left, right) => {
      if (sortMode === "recent") return String(right.lastActivityAt ?? "").localeCompare(String(left.lastActivityAt ?? ""));
      if (sortMode === "completed") {
        const leftComplete = left.input > 0 && left.processed >= left.input ? 1 : 0;
        const rightComplete = right.input > 0 && right.processed >= right.input ? 1 : 0;
        return rightComplete - leftComplete || right.processed - left.processed;
      }
      if (sortMode === "progress") {
        const leftRatio = left.input > 0 ? left.processed / left.input : 0;
        const rightRatio = right.input > 0 ? right.processed / right.input : 0;
        return rightRatio - leftRatio || left.code.localeCompare(right.code);
      }
      return statusRank(left) - statusRank(right) || left.processed - right.processed || left.code.localeCompare(right.code);
    });
  }, [rows, sortMode]);

  const runStatusLabel = (status: string) => {
    if (status === "PROCESSING") return "Đang xử lý";
    if (status === "READY_FOR_ANNOTATION") return "Đã nộp";
    if (status === "READY") return "Chưa khóa";
    return status || "Chưa rõ";
  };

  return (
    <div className="rounded-2xl bg-white p-3 shadow-sm ring-1 ring-slate-100">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <b className="text-sm text-slate-950">Tiến độ xử lý theo nhân sự</b>
          <p className="mt-1 text-xs font-semibold text-slate-500">{totalProcessed}/{totalInput} processed · {totalRuns} batch con đã được nhận</p>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2">
          <label className="flex items-center gap-1 text-[0.68rem] font-bold text-slate-500">
            <span>Sắp xếp</span>
            <select value={sortMode} onChange={(event) => setSortMode(event.target.value as typeof sortMode)} className="h-8 rounded-lg border border-slate-200 bg-white px-2 text-[0.68rem] font-semibold text-slate-700 outline-none focus:ring-2 focus:ring-violet-200">
              <option value="priority">Ưu tiên việc cần làm</option>
              <option value="recent">Mới cập nhật</option>
              <option value="completed">Đã hoàn tất trước</option>
              <option value="progress">Theo tiến độ cao → thấp</option>
            </select>
          </label>
          <Badge className="bg-violet-50 text-violet-700">Dữ liệu thật</Badge>
        </div>
      </div>
      <div className="mt-3 grid gap-2 md:grid-cols-2 xl:grid-cols-4">
        {sortedRows.map((row) => {
          const progress = row.input > 0 ? Math.min(100, Math.round((row.processed / row.input) * 100)) : 0;
          return (
            <details key={row.code} className="rounded-xl bg-slate-50 p-3 open:bg-white open:ring-1 open:ring-violet-100">
              <summary className="cursor-pointer list-none">
                <div className="flex items-center justify-between gap-2">
                  <b className="text-sm text-slate-950">{row.code}</b>
                  <Badge className={progress >= 100 && row.input > 0 ? "bg-emerald-50 text-emerald-700" : row.processed > 0 ? "bg-violet-50 text-violet-700" : "bg-slate-100 text-slate-600"}>{row.processed}/{row.input}</Badge>
                </div>
                <Progress value={progress} className="mt-2 h-1.5" indicatorClassName={progress >= 100 ? "bg-emerald-500" : "bg-violet-500"} />
                <div className="mt-2 grid grid-cols-3 gap-1 text-center text-[0.66rem] font-bold text-slate-500">
                  <span>{row.runCount} đã nhận</span>
                  <span>{row.activeRuns} đang làm</span>
                  <span>{row.submittedRuns} đã nộp</span>
                </div>
                <div className="mt-2 flex flex-wrap gap-1">
                  <Badge className="bg-emerald-50 text-emerald-700">VALID {row.valid}</Badge>
                  <Badge className="bg-amber-50 text-amber-700">REVIEW {row.review}</Badge>
                  <Badge className="bg-rose-50 text-rose-700">REJECTED {row.rejected}</Badge>
                </div>
                <p className="mt-2 truncate text-[0.68rem] font-semibold text-slate-400">Hoạt động gần nhất: {row.lastActivityAt ? new Date(row.lastActivityAt).toLocaleString("vi-VN") : "chưa có"}</p>
                {row.plannedTarget > 0 ? <p className="mt-1 text-[0.65rem] font-semibold text-slate-400">Kế hoạch tham chiếu: {row.plannedTarget} mẫu</p> : null}
              </summary>
              <div className="mt-3 grid gap-2">
                {row.runs.map((run) => (
                  <div key={run.id} className="rounded-lg bg-slate-50 p-2 text-[0.68rem] font-semibold text-slate-600">
                    <div className="flex items-center justify-between gap-2">
                      <b className="truncate text-slate-900">{run.code || run.collectionBatchId || run.id}</b>
                      <span>{run.processed}/{run.input}</span>
                    </div>
                    <p className="mt-1 truncate text-slate-400">{run.collectionBatchId || "Chưa có batch nguồn"} · {runStatusLabel(run.status)}</p>
                    <p className="mt-1 text-slate-500">VALID {run.valid} · REVIEW {run.review} · REJECTED {run.rejected}</p>
                  </div>
                ))}
                {!row.runs.length ? <div className="rounded-lg bg-slate-50 p-3 text-center text-[0.7rem] font-semibold text-slate-500">Chưa nhận batch xử lý nào.</div> : null}
              </div>
            </details>
          );
        })}
      </div>
      {!rows.length ? <div className="mt-3 rounded-xl bg-slate-50 p-4 text-center text-sm font-semibold text-slate-500">Chưa có nhân sự xử lý trong batch này.</div> : null}
    </div>
  );
}

function PersonnelPanel({ accessToken }: { accessToken?: string }) {
  const [members, setMembers] = useState<PersonnelApiMember[]>([]);
  const [summary, setSummary] = useState<PersonnelSummary>({ total: 0, active: 0, assigned: 0, completed: 0, teams: {} });
  const [batches, setBatches] = useState<AssignmentBatchItem[]>([]);
  const [selectedHistoryId, setSelectedHistoryId] = useState("");
  const [showHistory, setShowHistory] = useState(false);
  const [isLoadingPersonnel, setIsLoadingPersonnel] = useState(false);
  const [personnelMessage, setPersonnelMessage] = useState("");
  const [updatingProfileId, setUpdatingProfileId] = useState("");
  const [deletingBatchId, setDeletingBatchId] = useState("");
  const [planTarget, setPlanTarget] = useState(1000);
  const [planSourceIds, setPlanSourceIds] = useState<string[]>(() => ACTIVE_COLLECTION_SOURCES.map((source) => source.id));
  const [planCategoryCodes, setPlanCategoryCodes] = useState<string[]>(() => OFFICIAL_CATEGORIES.map((category) => category.code));
  const [planStartMonth, setPlanStartMonth] = useState("2025-08");
  const [planEndMonth, setPlanEndMonth] = useState("2025-08");
  const [planDeadline, setPlanDeadline] = useState(defaultBatchDeadline);
  const [planCollectors, setPlanCollectors] = useState<string[]>([]);
  const [planProcessors, setPlanProcessors] = useState<string[]>([]);
  const [planAnnotators, setPlanAnnotators] = useState<string[]>([]);
  const [isReviewingPlan, setIsReviewingPlan] = useState(false);
  const [isCreatingPlan, setIsCreatingPlan] = useState(false);
  const [syncingDriveBatchId, setSyncingDriveBatchId] = useState("");
  const [planMessage, setPlanMessage] = useState("");
  const [personnelSubTab, setPersonnelSubTab] = useState<"create" | "history" | "members">("history");

  const loadPersonnel = async () => {
    if (!accessToken) {
      setPersonnelMessage("Cần đăng nhập tài khoản quản lý.");
      return;
    }
    setIsLoadingPersonnel(true);
    try {
      const [personnelResponse, batchResponse] = await Promise.all([
        fetch("/api/personnel", { headers: { Authorization: "Bearer " + accessToken } }),
        fetch("/api/assignment-batches", { headers: { Authorization: "Bearer " + accessToken } })
      ]);
      const personnelPayload = await personnelResponse.json().catch(() => ({}));
      const batchPayload = await batchResponse.json().catch(() => ({}));
      const loadErrors: string[] = [];
      if (personnelResponse.ok && personnelPayload?.success) {
        setMembers(Array.isArray(personnelPayload.members) ? personnelPayload.members.filter((member: PersonnelApiMember) => member.team !== "Management") : []);
        setSummary(personnelPayload.summary ?? { total: 0, active: 0, assigned: 0, completed: 0, teams: {} });
      } else {
        loadErrors.push(personnelPayload?.message || "Không tải được nhân sự.");
      }
      if (batchResponse.ok && batchPayload?.success) {
        setBatches(Array.isArray(batchPayload.batches) ? batchPayload.batches : []);
      } else {
        loadErrors.push(batchPayload?.message || "Không tải được lịch sử batch.");
      }
      setPersonnelMessage(loadErrors.length ? loadErrors.join(" ") : "Dữ liệu đã được tải từ Supabase.");
    } catch (error) {
      setPersonnelMessage(error instanceof Error ? error.message : "Không tải được dữ liệu.");
    } finally {
      setIsLoadingPersonnel(false);
    }
  };

  useEffect(() => {
    loadPersonnel();
  }, [accessToken]);

  const activeCollectors = useMemo(() => members.filter((member) => member.team === "Collection" && member.isActive && /^C\d{2}$/.test(member.code)), [members]);
  const activeProcessors = useMemo(() => members.filter((member) => member.team === "Processing" && member.isActive && /^P\d{2}$/.test(member.code)), [members]);
  const activeAnnotators = useMemo(() => members.filter((member) => member.team === "Annotation" && member.isActive && /^A\d{2}$/.test(member.code)), [members]);
  const selectedMonths = useMemo(() => buildMonthRange(planStartMonth, planEndMonth), [planStartMonth, planEndMonth]);
  const estimatedChildBatches = planSourceIds.length * planCategoryCodes.length * selectedMonths.length * Math.max(1, planCollectors.length);
  const selectedHistory = batches.find((batch) => batch.id === selectedHistoryId) ?? batches[0] ?? null;
  const selectedDriveReady = selectedHistory?.assignments.filter((assignment) => Boolean(assignment.fileManifest?.drive?.folderId)).length ?? 0;
  const selectedDriveTotal = selectedHistory?.assignments.length ?? 0;
  const planStartDateLabel = monthBoundaryLabel(planStartMonth, "start");
  const planEndDateLabel = monthBoundaryLabel(planEndMonth, "end");

  useEffect(() => {
    const syncSelected = (current: string[], available: PersonnelApiMember[]) => {
      const codes = available.map((member) => member.code);
      const retained = current.filter((code) => codes.includes(code));
      return retained.length ? retained : codes;
    };
    setPlanCollectors((current) => syncSelected(current, activeCollectors));
    setPlanProcessors((current) => syncSelected(current, activeProcessors));
    setPlanAnnotators((current) => syncSelected(current, activeAnnotators));
  }, [activeCollectors, activeProcessors, activeAnnotators]);

  const toggleArrayValue = (values: string[], value: string) => values.includes(value) ? values.filter((item) => item !== value) : [...values, value];

  const handleTogglePersonnel = async (member: PersonnelApiMember) => {
    if (!accessToken) return;
    setUpdatingProfileId(member.id);
    setPersonnelMessage("");
    try {
      const response = await fetch("/api/personnel/toggle", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + accessToken },
        body: JSON.stringify({ profileId: member.id, isActive: !member.isActive })
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok || !payload?.success) throw new Error(payload?.message || "Không cập nhật được trạng thái.");
      setMembers((current) => current.map((item) => item.id === member.id ? { ...item, isActive: !member.isActive } : item));
      setPersonnelMessage(payload.message || "Đã cập nhật nhân sự.");
    } catch (error) {
      setPersonnelMessage(error instanceof Error ? error.message : "Không cập nhật được trạng thái.");
    } finally {
      setUpdatingProfileId("");
    }
  };

  const validatePlan = () => {
    if (!planSourceIds.length || !planCategoryCodes.length || !selectedMonths.length) return "Chọn nguồn, category và tháng trước khi giao batch.";
    if (!planDeadline) return "Chọn deadline cho batch.";
    if (!planCollectors.length || !planProcessors.length || !planAnnotators.length) return "Chọn nhân sự cho cả 3 khâu.";
    return "";
  };

  const handleOpenReview = () => {
    const message = validatePlan();
    if (message) {
      setPlanMessage(message);
      setIsReviewingPlan(false);
      return;
    }
    setPlanMessage("");
    setIsReviewingPlan(true);
  };

  const handleCreateAssignmentBatch = async () => {
    const message = validatePlan();
    if (message || !accessToken) {
      setPlanMessage(message || "Cần đăng nhập tài khoản quản lý.");
      return;
    }
    setIsCreatingPlan(true);
    setPlanMessage("Đang giao batch...");
    try {
      const response = await fetch("/api/assignment-batches", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + accessToken },
        body: JSON.stringify({ totalTarget: planTarget, sourceIds: planSourceIds, categoryCodes: planCategoryCodes, monthStart: planStartMonth, monthEnd: planEndMonth, deadline: planDeadline, collectors: planCollectors, processors: planProcessors, annotators: planAnnotators })
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok || !payload?.success) throw new Error(payload?.message || "Không giao được batch.");
      setPlanMessage(payload.message || "Đã giao batch.");
      setIsReviewingPlan(false);
      await loadPersonnel();
      if (payload.batch?.id) {
        setSelectedHistoryId(payload.batch.id);
        setShowHistory(true);
      }
    } catch (error) {
      setPlanMessage(error instanceof Error ? error.message : "Không giao được batch.");
    } finally {
      setIsCreatingPlan(false);
    }
  };

  const handleExportBatch = async (batchId: string) => {
    if (!accessToken) return;
    const response = await fetch(`/api/assignment-batches/export?batchId=${encodeURIComponent(batchId)}`, { headers: { Authorization: "Bearer " + accessToken } });
    if (!response.ok) {
      const payload = await response.json().catch(() => ({}));
      setPersonnelMessage(payload?.message || "Không xuất được batch.");
      return;
    }
    const blob = await response.blob();
    const url = window.URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${batches.find((batch) => batch.id === batchId)?.code ?? "batch"}_info.csv`;
    link.click();
    window.URL.revokeObjectURL(url);
  };

  const handleSyncBatchDrive = async (batchId: string) => {
    if (!accessToken) return;
    setSyncingDriveBatchId(batchId);
    setPersonnelMessage("Đang đồng bộ các thư mục Drive còn thiếu...");
    try {
      const response = await fetch("/api/assignment-batches/drive-sync", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + accessToken },
        body: JSON.stringify({ batchId })
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok && response.status !== 207) throw new Error(payload?.message || "Không đồng bộ lại được Drive.");
      const summary = payload?.result?.summary;
      setPersonnelMessage(summary ? `Drive đã sẵn sàng ${summary.ready}/${summary.total} thư mục.` : payload?.message || "Đã chạy đồng bộ Drive.");
      await loadPersonnel();
    } catch (error) {
      setPersonnelMessage(error instanceof Error ? error.message : "Không đồng bộ lại được Drive.");
    } finally {
      setSyncingDriveBatchId("");
    }
  };


  const handleDeleteBatch = async (batch: AssignmentBatchItem) => {
    if (!accessToken) return;
    const confirmed = window.confirm(`Xoá batch ${batch.code}? Chỉ xoá được nếu batch chưa có dữ liệu thu thập.`);
    if (!confirmed) return;
    setDeletingBatchId(batch.id);
    setPersonnelMessage("Đang xóa batch...");
    try {
      const response = await fetch(`/api/assignment-batches?batchId=${encodeURIComponent(batch.id)}`, {
        method: "DELETE",
        headers: { Authorization: "Bearer " + accessToken }
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok || !payload?.success) throw new Error(payload?.message || "Không xoá được batch.");
      setPersonnelMessage(payload.message || "Đã xóa batch.");
      setSelectedHistoryId("");
      await loadPersonnel();
    } catch (error) {
      setPersonnelMessage(error instanceof Error ? error.message : "Không xoá được batch.");
    } finally {
      setDeletingBatchId("");
    }
  };

  const handleForceDeleteBatch = async (batch: AssignmentBatchItem) => {
    if (!accessToken) return;
    const confirmCode = window.prompt(`Xóa cưỡng bức sẽ backup batch ${batch.code} lên Drive trong 14 ngày rồi xóa toàn bộ dữ liệu liên quan. Nhập đúng mã batch để tiếp tục:`);
    if (confirmCode !== batch.code) {
      if (confirmCode !== null) setPersonnelMessage("Mã xác nhận không khớp, chưa xóa batch.");
      return;
    }
    const finalConfirm = window.confirm(`Xác nhận lần cuối: backup và xóa cưỡng bức ${batch.code}? Dữ liệu sẽ biến mất khỏi workspace hiện tại.`);
    if (!finalConfirm) return;
    setDeletingBatchId(batch.id);
    setPersonnelMessage("Đang backup và xóa cưỡng bức batch...");
    try {
      const params = new URLSearchParams({ batchId: batch.id, mode: "force", confirmCode: batch.code, retentionDays: "14" });
      const response = await fetch(`/api/assignment-batches?${params.toString()}`, {
        method: "DELETE",
        headers: { Authorization: "Bearer " + accessToken }
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok || !payload?.success) throw new Error(payload?.message || "Không xóa cưỡng bức được batch.");
      const backupNote = payload.backup?.folderName ? ` Backup: ${payload.backup.folderName}.` : "";
      setPersonnelMessage((payload.message || "Đã xóa cưỡng bức batch.") + backupNote);
      setSelectedHistoryId("");
      await loadPersonnel();
    } catch (error) {
      setPersonnelMessage(error instanceof Error ? error.message : "Không xóa cưỡng bức được batch.");
    } finally {
      setDeletingBatchId("");
    }
  };
  const teamGroups = [
    { team: "Collection", label: "Thu thập", members: members.filter((member) => member.team === "Collection") },
    { team: "Processing", label: "Xử lý", members: members.filter((member) => member.team === "Processing") },
    { team: "Annotation", label: "Gán nhãn", members: members.filter((member) => member.team === "Annotation") }
  ];

  const stageSelectors = [
    { title: "Nhóm thu thập", members: activeCollectors, selected: planCollectors, setSelected: setPlanCollectors },
    { title: "Nhóm xử lý", members: activeProcessors, selected: planProcessors, setSelected: setPlanProcessors },
    { title: "Nhóm gán nhãn", members: activeAnnotators, selected: planAnnotators, setSelected: setPlanAnnotators }
  ];

  const previewStages = [
    { label: "Thu thập", rows: splitPreview(planTarget, planCollectors) },
    { label: "Xử lý", rows: splitPreview(planTarget, planProcessors) },
    { label: "Gán nhãn", rows: splitPreview(planTarget, planAnnotators) }
  ];

  const visibleHistoryBatches = showHistory ? batches : batches.slice(0, 4);
  const personnelStats = [
    { label: "Nhân sự", value: String(members.length), note: `${members.filter((member) => member.isActive).length} đang bật` },
    { label: "Batch", value: String(batches.length), note: "Đã giao" },
    { label: "Mẫu", value: planTarget.toLocaleString("vi-VN"), note: "Đang soạn" },
    { label: "Lô con", value: String(estimatedChildBatches), note: "Dự kiến" }
  ];

  const subTabs = [
    { id: "create", label: "Tạo batch" },
    { id: "history", label: "Lịch sử batch" },
    { id: "members", label: "Nhân sự" }
  ] as const;

  return (
    <>
      <PanelHero section="personnel" />
      <section className="grid gap-4">
        <Card>
          <CardHeader className="items-start justify-between gap-3 md:flex">
            <div>
              <CardTitle>{"Nhân sự & giao việc"}</CardTitle>
              <p className="mt-1 text-sm text-slate-500">{"Quản lý nhân sự, tạo batch và theo dõi tiến độ giao việc."}</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button onClick={loadPersonnel} disabled={isLoadingPersonnel} className="h-9 px-4 text-xs">{isLoadingPersonnel ? "Đang tải..." : "Làm mới"}</Button>
            </div>
          </CardHeader>
          <CardContent className="grid gap-4">
            <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
              {personnelStats.map((item) => <CollectionMetric key={item.label} label={item.label} value={item.value} note={item.note} />)}
            </div>
            <div className="flex flex-wrap gap-2 rounded-2xl bg-slate-50 p-2 ring-1 ring-slate-100">
              {subTabs.map((tab) => <button key={tab.id} type="button" onClick={() => setPersonnelSubTab(tab.id)} className={cn("rounded-xl px-4 py-2 text-sm font-black transition", personnelSubTab === tab.id ? "bg-white text-primary shadow-sm ring-1 ring-rose-100" : "text-slate-500 hover:bg-white hover:text-slate-900")}>{tab.label}</button>)}
            </div>
            {personnelMessage ? <div className="rounded-2xl bg-blue-50 p-3 text-sm font-bold text-blue-700 ring-1 ring-blue-100">{personnelMessage}</div> : null}
          </CardContent>
        </Card>

        {personnelSubTab === "create" ? <Card>
          <CardHeader>
            <CardTitle>{"Tạo batch"}</CardTitle>
            <p className="text-sm text-slate-500">{"Chọn phạm vi dữ liệu và nhân sự cho 3 khâu."}</p>
          </CardHeader>
          <CardContent className="grid gap-4">
            <div className="rounded-2xl bg-sky-50 p-4 ring-1 ring-sky-100">
              <div className="grid gap-3 md:grid-cols-4">
                <label className="grid gap-1 text-xs font-bold text-slate-500">{"Số mẫu"}<input type="range" min={1} max={15000} step={1} value={planTarget} onChange={(event) => { setPlanTarget(clampSampleTarget(Number(event.target.value))); setIsReviewingPlan(false); }} /><Input type="number" min={1} max={15000} value={planTarget} onChange={(event) => { setPlanTarget(clampSampleTarget(Number(event.target.value))); setIsReviewingPlan(false); }} className="h-10 bg-white text-sm font-semibold" /></label>
                <label className="grid gap-1 text-xs font-bold text-slate-500">{"Từ tháng"}<Input type="month" value={planStartMonth} onChange={(event) => { setPlanStartMonth(event.target.value); setIsReviewingPlan(false); }} className="h-10 bg-white text-sm font-semibold" /></label>
                <label className="grid gap-1 text-xs font-bold text-slate-500">{"Đến tháng"}<Input type="month" value={planEndMonth} onChange={(event) => { setPlanEndMonth(event.target.value); setIsReviewingPlan(false); }} className="h-10 bg-white text-sm font-semibold" /></label>
                <label className="grid gap-1 text-xs font-bold text-slate-500">Deadline<Input type="date" value={planDeadline} onChange={(event) => { setPlanDeadline(event.target.value); setIsReviewingPlan(false); }} className="h-10 bg-white text-sm font-semibold" /></label>
              </div>
              <div className="mt-3 flex flex-wrap gap-2 text-xs font-bold text-slate-500"><span>{planTarget.toLocaleString("vi-VN")} {"mẫu đang soạn"}</span><span>{selectedMonths.length} {"tháng"}</span><span>{planSourceIds.length} {"nguồn"}</span><span>{planCategoryCodes.length} category</span><span>{estimatedChildBatches} {"lô con dự kiến"}</span></div>
            </div>

            <details className="rounded-2xl bg-white p-4 ring-1 ring-slate-100" open>
              <summary className="cursor-pointer text-sm font-black text-slate-900">{"Nguồn & category"}</summary>
              <div className="mt-3 grid gap-4 lg:grid-cols-2">
                <div className="grid gap-2"><div className="flex items-center justify-between"><b className="text-xs text-slate-500">{"Nguồn đang hoạt động"}</b><Button onClick={() => { setPlanSourceIds(planSourceIds.length === ACTIVE_COLLECTION_SOURCES.length ? [] : ACTIVE_COLLECTION_SOURCES.map((source) => source.id)); setIsReviewingPlan(false); }} className="h-8 bg-white px-3 text-xs text-slate-700 ring-1 ring-slate-200">{planSourceIds.length === ACTIVE_COLLECTION_SOURCES.length ? "Bỏ chọn" : "Chọn hết"}</Button></div><div className="grid max-h-52 gap-1 overflow-auto text-xs font-semibold text-slate-600">{ACTIVE_COLLECTION_SOURCES.map((source) => <label key={source.id} className="flex items-center gap-2 rounded-lg px-2 py-1 hover:bg-slate-50"><input type="checkbox" checked={planSourceIds.includes(source.id)} onChange={() => { setPlanSourceIds((current) => toggleArrayValue(current, source.id)); setIsReviewingPlan(false); }} />{source.id} {"·"} {source.name}</label>)}</div></div>
                <div className="grid gap-2"><div className="flex items-center justify-between"><b className="text-xs text-slate-500">Category</b><Button onClick={() => { setPlanCategoryCodes(planCategoryCodes.length === OFFICIAL_CATEGORIES.length ? [] : OFFICIAL_CATEGORIES.map((category) => category.code)); setIsReviewingPlan(false); }} className="h-8 bg-white px-3 text-xs text-slate-700 ring-1 ring-slate-200">{planCategoryCodes.length === OFFICIAL_CATEGORIES.length ? "Bỏ chọn" : "Chọn hết"}</Button></div><div className="grid max-h-52 gap-1 overflow-auto text-xs font-semibold text-slate-600">{OFFICIAL_CATEGORIES.map((category) => <label key={category.code} className="flex items-center gap-2 rounded-lg px-2 py-1 hover:bg-slate-50"><input type="checkbox" checked={planCategoryCodes.includes(category.code)} onChange={() => { setPlanCategoryCodes((current) => toggleArrayValue(current, category.code)); setIsReviewingPlan(false); }} />{category.code}</label>)}</div></div>
              </div>
            </details>

            <div className="grid gap-3 xl:grid-cols-3">{stageSelectors.map((stage) => <div key={stage.title} className="rounded-2xl bg-white p-4 ring-1 ring-slate-100"><div className="flex items-center justify-between"><b className="text-sm text-slate-950">{stage.title}</b><Badge className="bg-slate-100 text-slate-600">{stage.selected.length}</Badge></div><div className="mt-3 grid gap-2 text-xs font-semibold text-slate-600">{stage.members.map((member) => <label key={member.code} className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2"><span>{member.code} {"·"} {member.name}</span><input type="checkbox" checked={stage.selected.includes(member.code)} onChange={() => { stage.setSelected((current) => toggleArrayValue(current, member.code)); setIsReviewingPlan(false); }} /></label>)}{!stage.members.length ? <div className="rounded-xl bg-slate-50 p-3 text-slate-500">{"Chưa có nhân sự đang bật."}</div> : null}</div></div>)}</div>

            <div className="grid gap-3 xl:grid-cols-3">{previewStages.map((stage) => <div key={stage.label} className="rounded-2xl bg-slate-50 p-4"><b className="text-sm text-slate-950">{stage.label}</b><div className="mt-2 grid gap-1 text-xs font-semibold text-slate-600">{stage.rows.map((row) => <div key={row.code} className="flex justify-between"><span>{row.code}</span><span>{row.start}{"\u2192"}{row.end} {"\u00b7"} {row.count} {"m\u1eabu"}</span></div>)}{!stage.rows.length ? <span className="text-slate-400">{"Chưa chọn nhân sự."}</span> : null}</div></div>)}</div>
            {isReviewingPlan ? <div className="rounded-2xl bg-amber-50 p-4 text-sm font-semibold text-amber-800 ring-1 ring-amber-100"><b>{"Xác nhận trước khi giao"}</b><p className="mt-1">{planTarget.toLocaleString("vi-VN")} {"mẫu"} {"·"} {planStartDateLabel} {"→"} {planEndDateLabel} {"·"} {planSourceIds.length} {"nguồn"} {"·"} {planCategoryCodes.length} category.</p><p className="mt-1">{"Xác nhận để tạo batch trong Supabase và folder/file tương ứng trên Drive."}</p></div> : null}
            {planMessage ? <p className="rounded-2xl bg-slate-50 px-3 py-2 text-sm font-semibold text-slate-600">{planMessage}</p> : null}
            <div className="grid gap-2 sm:grid-cols-2"><Button onClick={handleOpenReview} className="h-11 bg-white text-slate-800 ring-1 ring-slate-200 hover:bg-slate-50">{"Rà soát"}</Button><Button onClick={handleCreateAssignmentBatch} disabled={isCreatingPlan || !isReviewingPlan} className="h-11">{isCreatingPlan ? "Đang giao..." : "Giao batch"}</Button></div>
          </CardContent>
        </Card> : null}

        {personnelSubTab === "history" ? <Card>
          <CardHeader className="items-center justify-between gap-3 md:flex"><CardTitle>{"Lịch sử batch"}</CardTitle><Button onClick={() => setShowHistory((value) => !value)} className="h-9 bg-white px-4 text-xs text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50">{showHistory ? "Thu gọn" : "Xem tất cả"}</Button></CardHeader>
          <CardContent className="grid gap-3">
            <div className="grid max-h-72 gap-2 overflow-auto pr-1">
              {visibleHistoryBatches.length ? visibleHistoryBatches.map((batch) => <button key={batch.id} onClick={() => { setSelectedHistoryId(batch.id); setShowHistory(true); }} className={cn("rounded-2xl p-3 text-left ring-1 transition", selectedHistory?.id === batch.id ? "border-l-4 border-primary bg-gradient-to-r from-rose-50 to-sky-50 ring-2 ring-primary/35 shadow-[0_14px_36px_rgba(229,9,20,.12)]" : "bg-white ring-slate-100 hover:bg-slate-50")}><div className="flex items-center justify-between gap-2"><b className="text-sm text-slate-950">{batch.code}</b><span className="flex items-center gap-2">{selectedHistory?.id === batch.id ? <Badge className="bg-primary text-white">{"Đang chọn"}</Badge> : null}<Badge className="bg-white text-slate-700">{batch.status}</Badge></span></div><p className="mt-1 text-xs font-semibold text-slate-500">{batch.target} {"mẫu"} {"·"} {monthBoundaryLabel(batch.monthStart, "start")}{"→"}{monthBoundaryLabel(batch.monthEnd, "end")} {"·"} deadline {batch.deadline}</p></button>) : <div className="rounded-2xl bg-slate-50 p-5 text-center text-sm font-semibold text-slate-500">{"Chưa có batch nào."}</div>}
            </div>
            {selectedHistory ? <div className="rounded-2xl bg-slate-50 p-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="flex flex-wrap items-center gap-2"><b className="text-slate-950">{selectedHistory.code}</b><Badge className={selectedDriveReady === selectedDriveTotal ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"}>Drive {selectedDriveReady}/{selectedDriveTotal}</Badge></div>
                  <p className="mt-1 text-xs font-semibold text-slate-500">{selectedHistory.sourceIds.join(", ")} {"·"} {selectedHistory.categoryCodes.length} category</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {selectedDriveReady < selectedDriveTotal ? <Button onClick={() => handleSyncBatchDrive(selectedHistory.id)} disabled={syncingDriveBatchId === selectedHistory.id} className="h-9 bg-amber-500 text-xs text-white hover:bg-amber-400"><RefreshCw className={cn("mr-2 h-4 w-4", syncingDriveBatchId === selectedHistory.id && "animate-spin")} />{syncingDriveBatchId === selectedHistory.id ? "Đang đồng bộ" : "Đồng bộ Drive"}</Button> : null}
                  <Button onClick={() => handleExportBatch(selectedHistory.id)} className="h-9 text-xs">{"Xuất thông tin batch"}</Button>
                  <Button onClick={() => handleDeleteBatch(selectedHistory)} disabled={deletingBatchId === selectedHistory.id} className="h-9 bg-white text-rose-600 ring-1 ring-rose-200 hover:bg-rose-50 text-xs">{deletingBatchId === selectedHistory.id ? "Đang xóa..." : "Xóa batch"}</Button>
                  <Button onClick={() => handleForceDeleteBatch(selectedHistory)} disabled={deletingBatchId === selectedHistory.id} className="h-9 bg-rose-600 text-white hover:bg-rose-700 text-xs">{"Xóa cưỡng bức"}</Button>
                </div>
              </div>
              <div className="mt-3 grid gap-2">{["COLLECTION", "PROCESSING", "ANNOTATION"].map((stage) => <details key={stage} className="rounded-xl bg-white p-3 shadow-sm ring-1 ring-slate-100"><summary className="cursor-pointer text-sm font-black text-slate-950">{stageLabel(stage)}</summary><div className="mt-2 grid gap-2">{selectedHistory.assignments.filter((item) => item.stage === stage).map((item) => <div key={item.id} className="grid gap-1 rounded-xl bg-slate-50 p-2 text-xs font-semibold text-slate-600"><div className="flex justify-between"><b className="text-slate-900">{item.memberCode}</b><span className="flex items-center gap-2"><Badge className={item.fileManifest?.drive?.folderId ? "bg-emerald-50 text-emerald-700" : item.fileManifest?.driveSync?.status === "FAILED" ? "bg-rose-50 text-rose-700" : "bg-amber-50 text-amber-700"}>{item.fileManifest?.drive?.folderId ? "Đã lưu Drive" : item.fileManifest?.driveSync?.requiresAuth ? "Cần cấp lại quyền Drive" : item.fileManifest?.driveSync?.status === "FAILED" ? "Lỗi Drive" : "Đang đồng bộ"}</Badge><span>{item.target} {"mẫu"}</span></span></div><span>STT {item.rangeStart}{"→"}{item.rangeEnd}</span><span className="truncate text-slate-500">{item.folderPath}</span>{item.fileManifest?.driveSync?.error ? <span className="text-rose-600">{item.fileManifest.driveSync.error}</span> : null}</div>)}</div></details>)}</div>
              <div className="mt-3"><BatchCollectionProgress batch={selectedHistory} /></div><div className="mt-3"><BatchProcessingProgress batch={selectedHistory} /></div><div className="mt-3"><BatchExpectedOutputs batchCode={selectedHistory.code} /></div>
            </div> : null}
          </CardContent>
        </Card> : null}

        {personnelSubTab === "members" ? <Card>
          <CardHeader className="items-center justify-between gap-3 md:flex"><CardTitle>{"Nhân sự"}</CardTitle><Badge className="bg-blue-50 text-blue-700">{"Đang hoạt động"}</Badge></CardHeader>
          <CardContent>
            <div className="dashboard-table-wrap reference-scrollbar overflow-x-auto">
              <table className="w-full min-w-[56rem] border-collapse text-sm">
                <thead><tr className="border-b text-left text-xs text-slate-500"><th className="py-3 pr-4">{"Mã"}</th><th className="py-3 pr-4">{"Họ tên"}</th><th className="py-3 pr-4">{"Nhóm"}</th><th className="py-3 pr-4">{"Việc"}</th><th className="py-3 pr-4">{"Trạng thái"}</th><th className="py-3 pr-4">{"Thao tác"}</th></tr></thead>
                <tbody>{members.map((member) => <tr key={member.id} className="border-b border-slate-100 last:border-0"><td className="py-3 pr-4 font-mono text-xs font-semibold text-primary">{member.code}</td><td className="py-3 pr-4"><b className="block text-slate-950">{member.name}</b><span className="text-xs text-slate-500">{member.email || "--"}</span></td><td className="py-3 pr-4 text-slate-600">{personnelTeamLabel(member.team)}</td><td className="py-3 pr-4 text-slate-600">{member.assignedCount} giao {"·"} {member.completedCount} xong</td><td className="py-3 pr-4"><Badge className={member.isActive ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-600"}>{member.isActive ? "Đang bật" : "Đang tắt"}</Badge></td><td className="py-3 pr-4"><Button onClick={() => handleTogglePersonnel(member)} disabled={updatingProfileId === member.id} className={cn("h-9 px-4 text-xs", member.isActive ? "bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50" : "bg-emerald-600 hover:bg-emerald-500")}>{updatingProfileId === member.id ? "Đang lưu" : member.isActive ? "Tắt" : "Bật"}</Button></td></tr>)}{!members.length ? <tr><td colSpan={6} className="py-8 text-center text-sm font-semibold text-slate-500">{"Chưa có nhân sự trong Supabase."}</td></tr> : null}</tbody>
              </table>
            </div>
          </CardContent>
        </Card> : null}
      </section>
    </>
  );
}

export function WorkspacePanel({ activeSection, accessToken, profile, activeMember }: { activeSection: WorkspaceSection; accessToken?: string; profile?: AuthProfile; activeMember?: ProjectMember | null }) {
  if (activeSection === "dashboard") return <DashboardContent accessToken={accessToken} />;
  if (activeSection === "data-foundation") return <DataFoundationPanel accessToken={accessToken} />;
  if (activeSection === "personnel") return profile?.role === "PROJECT_MANAGER" ? <PersonnelPanel accessToken={accessToken} /> : <DashboardContent accessToken={accessToken} />;
  if (activeSection === "collection") return <CollectionPanel accessToken={accessToken} profile={profile} activeMember={activeMember} />;
  if (activeSection === "processing") return <ProcessingPanel accessToken={accessToken} profile={profile} activeMember={activeMember} />;
  if (activeSection === "annotation") return <AnnotationPanel accessToken={accessToken} profile={profile} activeMember={activeMember} />;
  if (activeSection === "my-progress") return <MemberProgressPanel accessToken={accessToken} profile={profile} activeMember={activeMember} />;
  if (activeSection === "system-health") return <><PanelHero section="system-health" /><SystemHealthPanel accessToken={accessToken} /><DailyMemberReport accessToken={accessToken} /><GuideReportExport accessToken={accessToken} /></>;
  if (activeSection === "quality-control") return <><PanelHero section="quality-control" /><QualityControlWorkspace accessToken={accessToken} profile={profile} /></>;
  if (activeSection === "final-dataset") return <FinalDatasetPanel accessToken={accessToken} profile={profile} />;
  return <DashboardContent accessToken={accessToken} />;
}

export function WorkspaceFooter() {
  return <footer className="pb-4 text-center text-xs text-slate-500">© 2025 ViClickStance Team. All rights reserved. <span className="float-right hidden xl:inline">v1.0.0</span></footer>;
}

























