function csvEscape(value: unknown) {
  const text = String(value ?? "");
  return /[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

export function buildBatchCsv(batch: any, assignments: any[], collectionBatches: any[]) {
  const rows = [
    ["section", "field", "value"],
    ["batch", "code", batch.project_batch_code],
    ["batch", "target", batch.target_count],
    ["batch", "sources", (batch.source_ids ?? []).join("|")],
    ["batch", "categories", (batch.category_codes ?? []).join("|")],
    ["batch", "months", `${batch.month_start}..${batch.month_end}`],
    ["batch", "deadline", batch.deadline],
    ["batch", "status", batch.status],
    [],
    ["stage", "member_code", "range_start", "range_end", "target", "due_date", "folder_path"],
    ...assignments.map((item) => [item.stage, item.member_code, item.range_start, item.range_end, item.target_count ?? item.range_end - item.range_start + 1, item.due_date, item.folder_path]),
    [],
    ["collection_batch", "source_id", "month", "category", "member_code", "range_start", "range_end", "target"],
    ...collectionBatches.map((item) => [item.crawl_batch_id, item.source_id, item.batch_month, item.project_category, item.assignee_code, item.range_start, item.range_end, item.target_count])
  ];
  return rows.map((row) => row.map(csvEscape).join(",")).join("\n");
}
