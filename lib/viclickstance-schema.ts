export const PROJECT_TITLE = "ViClickStance: A Vietnamese Multimodal Dataset for Fine-grained Linguistic Strategies in Clickbait Headlines";

export const SOURCE_OF_TRUTH = [
  "Proposal.docx",
  "01 - Data Collection Guideline.docx",
  "02 - Data Processing Guideline.docx",
  "03 - Annotation Guideline.docx"
] as const;

export const WORKFLOW = [
  "Proposal & Guidelines",
  "Data Collection",
  "Data Processing",
  "Annotation",
  "Quality Control",
  "Adjudication",
  "Final Dataset v1.0",
  "Archive"
] as const;

export const DATASET_CONFIG = {
  rawTarget: "11,000 – 12,000",
  initialValidTarget: "~9,000",
  finalTarget: "8,000",
  sourceCount: 10,
  categoryCount: 10,
  publishWindow: "01/08/2025 – 31/07/2026",
  imageSuccessMinimum: "90%",
  proposalBaseline: {
    rawRange: "5,000 – 10,000",
    recommendedValid: "~8,000",
    minSources: 8,
    minCategories: 6,
    minThumbnailValid: "85%"
  }
} as const;

export const OFFICIAL_SOURCE_ID_PATTERN = /^SRC(0[1-9]|1[0-2])$/;

export const DATASET_SCHEMA = {
  articlesRaw: ["raw_id", "source_id", "source_name", "source_domain", "article_url", "canonical_url", "headline_raw", "lead_raw", "body_excerpt_raw", "body_word_count", "category_raw", "subcategory_raw", "project_category", "publish_datetime_raw", "publish_datetime_iso", "updated_datetime_iso", "timezone", "crawl_datetime_iso", "author_raw", "article_type", "language", "thumbnail_url", "image_file_name", "image_alt", "image_caption", "image_credit", "html_file_name", "http_status", "page_status", "paywall_flag", "sponsored_flag", "collector_id", "crawl_batch_id", "collection_note"],
  imageManifest: ["raw_id", "image_url", "local_image_path", "image_extension", "mime_type", "image_width", "image_height", "file_size_bytes", "sha256", "download_status", "is_main_image", "is_placeholder", "image_note"],
  crawlLog: ["request_id", "raw_id", "requested_url", "final_url", "request_datetime", "http_status", "retry_count", "content_type", "elapsed_ms", "error_type", "error_message", "crawler_version"],
  processedSamples: ["sample_id", "raw_id", "processing_version", "processing_datetime", "source_id", "source_name", "source_domain", "article_url", "final_url", "canonical_url_clean", "headline_raw", "headline_annotation", "headline_model", "lead_raw", "lead_clean", "body_excerpt_clean", "headline_char_count", "headline_word_count", "language_detected", "language_confidence", "category_raw", "subcategory_raw", "project_category", "publish_datetime_iso", "updated_datetime_iso", "publish_month", "original_image_path", "standard_image_path", "thumbnail_image_path", "image_width", "image_height", "image_file_size", "image_sha256", "image_phash", "image_status", "image_duplicate_cluster_id", "duplicate_status", "duplicate_type", "duplicate_cluster_id", "suspected_republication", "event_cluster_id", "text_quality_status", "image_quality_status", "metadata_quality_status", "overall_status", "rejection_reason", "reviewer_id", "processing_note"],
  annotationOutput: ["sample_id", "clickbait_label", "HED", "BST", "ATT", "SLF", "FSD", "CGB", "EI", "clickbait_evidence", "strategy_evidence", "confidence", "needs_review", "annotation_note"],
  finalDataset: ["sample_id", "source_id", "source_name", "source_domain", "article_url", "headline_annotation", "project_category", "publish_datetime_iso", "standard_image_path", "clickbait_label", "HED", "BST", "ATT", "SLF", "FSD", "CGB", "EI", "clickbait_evidence", "strategy_evidence", "final_confidence", "finalized_by", "finalized_at"]
} as const;

export const STORAGE_PATHS = {
  management: "00_Management",
  documents: "01_Documents",
  rawData: "02_Raw_Data",
  processedData: "03_Processed_Data",
  annotation: "04_Annotation",
  qualityControl: "05_Quality_Control",
  finalDataset: "06_Final_Dataset/ViClickStance_v1.0.csv",
  archive: "07_Archive"
} as const;

export const VALID_SEED_EXAMPLE = {
  source_id: "SRC01",
  source_name: "VnExpress",
  source_domain: "vnexpress.net",
  project_category: "NEWS_SOCIETY",
  raw_id: "VCS_SRC01_202508_00001",
  sample_id: "VCS0000001",
  image_file_name: "VCS_SRC01_202508_00001.jpg",
  html_file_name: "VCS_SRC01_202508_00001.html.gz",
  standard_image_path: "03_Processed_Data/Images_Valid/VCS0000001_std.jpg",
  final_dataset_file: "06_Final_Dataset/ViClickStance_v1.0.csv"
} as const;

export const OFFICIAL_SOURCES = [
  { id: "SRC01", name: "VnExpress", domain: "vnexpress.net", finalTarget: 800, group: "Báo chính thống", isActiveByDefault: true },
  { id: "SRC02", name: "Tuổi Trẻ Online", domain: "tuoitre.vn", finalTarget: 800, group: "Báo chính thống", isActiveByDefault: true },
  { id: "SRC03", name: "Thanh Niên", domain: "thanhnien.vn", finalTarget: 800, group: "Báo chính thống", isActiveByDefault: true },
  { id: "SRC04", name: "Dân Trí", domain: "dantri.com.vn", finalTarget: 800, group: "Báo tổng hợp", isActiveByDefault: true },
  { id: "SRC05", name: "VietNamNet", domain: "vietnamnet.vn", finalTarget: 800, group: "Báo tổng hợp", isActiveByDefault: true },
  { id: "SRC06", name: "Znews", domain: "znews.vn", finalTarget: 800, group: "Nguồn lịch sử — tạm dừng", isActiveByDefault: false, replacedBy: "SRC11" },
  { id: "SRC07", name: "Soha", domain: "soha.vn", finalTarget: 800, group: "Báo tổng hợp/đời sống", isActiveByDefault: true },
  { id: "SRC08", name: "24h", domain: "24h.com.vn", finalTarget: 800, group: "Nguồn lịch sử — tạm dừng", isActiveByDefault: false, replacedBy: "SRC12" },
  { id: "SRC09", name: "Kenh14", domain: "kenh14.vn", finalTarget: 800, group: "Giải trí/đời sống", isActiveByDefault: true },
  { id: "SRC10", name: "Nhân Dân", domain: "nhandan.vn", finalTarget: 800, group: "Báo chính thống", isActiveByDefault: true },
  { id: "SRC11", name: "Người Đưa Tin", domain: "nguoiduatin.vn", finalTarget: 800, group: "Nguồn dự phòng đã duyệt", isActiveByDefault: true, replaces: "SRC06" },
  { id: "SRC12", name: "Báo Lao Động", domain: "laodong.vn", finalTarget: 800, group: "Nguồn dự phòng đã duyệt", isActiveByDefault: true, replaces: "SRC08" }
] as const;

export const ACTIVE_COLLECTION_SOURCES = OFFICIAL_SOURCES.filter((source) => source.isActiveByDefault);

export type OfficialSourceId = typeof OFFICIAL_SOURCES[number]["id"];

const ALL_PROJECT_CATEGORY_CODES = ["NEWS_SOCIETY", "WORLD", "BUSINESS", "LAW", "EDUCATION", "HEALTH", "TECH_SCIENCE", "SPORTS", "ENTERTAINMENT", "LIFESTYLE"] as const;

export const SOURCE_CATEGORY_MATRIX: Record<OfficialSourceId, readonly string[]> = {
  SRC01: ALL_PROJECT_CATEGORY_CODES,
  SRC02: ALL_PROJECT_CATEGORY_CODES,
  SRC03: ALL_PROJECT_CATEGORY_CODES,
  SRC04: ALL_PROJECT_CATEGORY_CODES,
  SRC05: ALL_PROJECT_CATEGORY_CODES,
  SRC06: ALL_PROJECT_CATEGORY_CODES,
  SRC07: ALL_PROJECT_CATEGORY_CODES,
  SRC08: ALL_PROJECT_CATEGORY_CODES,
  SRC09: ALL_PROJECT_CATEGORY_CODES,
  SRC10: ALL_PROJECT_CATEGORY_CODES,
  SRC11: ["NEWS_SOCIETY", "WORLD", "BUSINESS", "LAW", "EDUCATION", "HEALTH", "TECH_SCIENCE", "LIFESTYLE"],
  SRC12: ALL_PROJECT_CATEGORY_CODES
};

export function officialSourceById(sourceId: string) {
  return OFFICIAL_SOURCES.find((source) => source.id === sourceId);
}

export function sourceMatchesGuide(sourceId: string, sourceDomain: string) {
  const expected = officialSourceById(sourceId);
  return Boolean(expected && expected.domain.toLowerCase() === sourceDomain.trim().toLowerCase());
}

export function sourceCategoryAllowed(sourceId: string, categoryCode: string) {
  const allowed = SOURCE_CATEGORY_MATRIX[sourceId as OfficialSourceId];
  return Boolean(allowed?.includes(categoryCode));
}

export const OFFICIAL_CATEGORIES = [
  { code: "NEWS_SOCIETY", name: "Thời sự", note: "Chính trị trong nước, xã hội, giao thông, dân sinh" },
  { code: "WORLD", name: "Quốc tế", note: "Chính trị quốc tế, quân sự, quan hệ quốc tế" },
  { code: "BUSINESS", name: "Kinh doanh", note: "Kinh tế, tài chính, doanh nghiệp, thị trường" },
  { code: "LAW", name: "Pháp luật", note: "Vụ án, tòa án, điều tra, an ninh" },
  { code: "EDUCATION", name: "Giáo dục", note: "Trường học, tuyển sinh, thi cử, đào tạo" },
  { code: "HEALTH", name: "Sức khỏe", note: "Y tế, bệnh tật, điều trị, dinh dưỡng" },
  { code: "TECH_SCIENCE", name: "Công nghệ", note: "Công nghệ, AI, thiết bị số, khoa học" },
  { code: "ENTERTAINMENT", name: "Giải trí", note: "Sao, phim, âm nhạc, văn hóa đại chúng" },
  { code: "SPORTS", name: "Thể thao", note: "Bóng đá, thể thao trong nước/quốc tế" },
  { code: "LIFESTYLE", name: "Đời sống", note: "Gia đình, tiêu dùng, xu hướng, cộng đồng" }
] as const;

export const STRATEGY_LABELS = [
  { code: "HED", name: "Headline Emotional Drama", short: "Kịch tính hóa cảm xúc" },
  { code: "BST", name: "Benefit/Secret Teasing", short: "Gợi bí mật/lợi ích" },
  { code: "ATT", name: "Attention Trigger", short: "Kích hoạt chú ý" },
  { code: "SLF", name: "Sensational Lexical Framing", short: "Từ ngữ giật gân" },
  { code: "FSD", name: "Forward-reference/Suspense Device", short: "Treo thông tin" },
  { code: "CGB", name: "Curiosity Gap Building", short: "Tạo khoảng trống tò mò" },
  { code: "EI", name: "Exaggeration/Intensifier", short: "Phóng đại/nhấn mạnh" }
] as const;

export const APP_ROLES = [
  "PROJECT_MANAGER",
  "STUDENT_LEADER",
  "COLLECTION_MEMBER",
  "PROCESSING_MEMBER",
  "ANNOTATION_MEMBER"
] as const;

export const LEAD_SCOPES = [
  "COLLECTION",
  "PROCESSING",
  "ANNOTATION"
] as const;

export const PROCESSING_VERSIONS = [
  { version: "v0.1", name: "Kiểm tra schema", output: "schema validation report" },
  { version: "v0.3", name: "Làm sạch headline/metadata", output: "master_processed draft" },
  { version: "v0.6", name: "Ảnh, duplicate, event clustering", output: "decision log + clusters" },
  { version: "v0.9", name: "Annotation-ready candidate", output: "candidate review" },
  { version: "v1.0", name: "Annotation-ready frozen", output: "master_annotation_ready_v1.0.csv" }
] as const;

export const APP_STATUSES = {
  collection: ["NEW", "CRAWLED", "IMAGE_DOWNLOADED", "VALIDATED", "REJECTED"],
  processing: ["PENDING", "VALID", "REJECTED", "DUPLICATE", "NEEDS_REVIEW", "READY_FOR_ANNOTATION"],
  annotation: ["NOT_STARTED", "DRAFT", "SUBMITTED", "NEEDS_REVIEW", "CONFLICT"],
  adjudication: ["OPEN", "IN_REVIEW", "RESOLVED", "ESCALATED"]
} as const;

export const REJECTION_REASONS = [
  "Không tải được ảnh",
  "Ảnh là logo hoặc placeholder",
  "URL không còn truy cập được",
  "Thiếu ngày xuất bản",
  "Tiêu đề không phải tiếng Việt",
  "Bài quảng cáo hoặc nội dung tài trợ",
  "Trang không phải bài báo độc lập"
] as const;
