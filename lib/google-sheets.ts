import "server-only";
import { ensureDriveFolderPath, getGoogleAccessToken } from "@/lib/google-drive";
import type { GuideReport } from "@/lib/guide-report";

const SHEETS_API = "https://sheets.googleapis.com/v4/spreadsheets";
const DRIVE_API = "https://www.googleapis.com/drive/v3/files";

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function sheetCell(value: unknown) {
  if (value === null || value === undefined) return "";
  if (typeof value === "number" || typeof value === "boolean") return value;
  const text = typeof value === "object" ? JSON.stringify(value) : String(value);
  return text.length > 45_000 ? `${text.slice(0, 44_980)}… [đã rút gọn]` : text;
}

function quoteSheet(name: string) {
  return `'${name.replaceAll("'", "''")}'`;
}

async function googleFetch<T>(url: string, init: RequestInit = {}, attempt = 0): Promise<T> {
  const accessToken = await getGoogleAccessToken();
  const response = await fetch(url, { ...init, headers: { Authorization: `Bearer ${accessToken}`, ...(init.headers ?? {}) } });
  const text = await response.text();
  const payload = text ? JSON.parse(text) as T & { error?: { message?: string } } : {} as T & { error?: { message?: string } };
  if (!response.ok) {
    if ((response.status === 429 || response.status >= 500) && attempt < 4) {
      await sleep(500 * (2 ** attempt));
      return googleFetch<T>(url, init, attempt + 1);
    }
    throw new Error(payload.error?.message ?? `Google API trả về lỗi ${response.status}.`);
  }
  return payload as T;
}

async function uploadValues(spreadsheetId: string, report: GuideReport) {
  const batches: Array<{ range: string; majorDimension: "ROWS"; values: unknown[][] }> = [];
  let batchCells = 0;
  async function flush() {
    if (!batches.length) return;
    await googleFetch(`${SHEETS_API}/${spreadsheetId}/values:batchUpdate`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ valueInputOption: "RAW", data: batches.splice(0) }) });
    batchCells = 0;
  }
  for (const sheet of report.sheets) {
    const maxColumns = Math.max(1, ...sheet.rows.map((row) => row.length));
    const rowsPerChunk = Math.max(50, Math.min(500, Math.floor(40_000 / maxColumns)));
    for (let offset = 0; offset < sheet.rows.length; offset += rowsPerChunk) {
      const values = sheet.rows.slice(offset, offset + rowsPerChunk).map((row) => row.map(sheetCell));
      const cells = values.length * maxColumns;
      if (batchCells + cells > 80_000) await flush();
      batches.push({ range: `${quoteSheet(sheet.name)}!A${offset + 1}`, majorDimension: "ROWS", values });
      batchCells += cells;
    }
  }
  await flush();
}

async function formatSheets(spreadsheetId: string, report: GuideReport) {
  const requests = report.sheets.flatMap((sheet, index) => {
    const columnCount = Math.max(1, ...sheet.rows.map((row) => row.length));
    const rowCount = Math.max(1, sheet.rows.length);
    return [
      { repeatCell: { range: { sheetId: index + 1, startRowIndex: 0, endRowIndex: 1, startColumnIndex: 0, endColumnIndex: columnCount }, cell: { userEnteredFormat: { backgroundColor: { red: 0.086, green: 0.235, blue: 0.467 }, textFormat: { foregroundColor: { red: 1, green: 1, blue: 1 }, bold: true }, horizontalAlignment: "CENTER", verticalAlignment: "MIDDLE", wrapStrategy: "WRAP" } }, fields: "userEnteredFormat" } },
      { setBasicFilter: { filter: { range: { sheetId: index + 1, startRowIndex: 0, endRowIndex: rowCount, startColumnIndex: 0, endColumnIndex: columnCount } } } },
      { autoResizeDimensions: { dimensions: { sheetId: index + 1, dimension: "COLUMNS", startIndex: 0, endIndex: Math.min(columnCount, 20) } } }
    ];
  });
  await googleFetch(`${SHEETS_API}/${spreadsheetId}:batchUpdate`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ requests }) });
}

async function moveToReportsFolder(spreadsheetId: string) {
  const folder = await ensureDriveFolderPath("00_Project_Management/Reports");
  const current = await googleFetch<{ parents?: string[] }>(`${DRIVE_API}/${spreadsheetId}?fields=parents&supportsAllDrives=true`);
  const params = new URLSearchParams({ addParents: folder.id, fields: "id,parents,webViewLink", supportsAllDrives: "true" });
  if (current.parents?.length) params.set("removeParents", current.parents.join(","));
  await googleFetch(`${DRIVE_API}/${spreadsheetId}?${params}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: "{}" });
  return folder;
}

export async function createGuideGoogleSheet(report: GuideReport) {
  const created = await googleFetch<{ spreadsheetId: string; spreadsheetUrl: string }>(SHEETS_API, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      properties: { title: report.title.slice(0, 100), locale: "vi_VN", timeZone: "Asia/Ho_Chi_Minh" },
      sheets: report.sheets.map((sheet, index) => ({ properties: { sheetId: index + 1, title: sheet.name, gridProperties: { rowCount: Math.max(100, sheet.rows.length + 20), columnCount: Math.max(10, ...sheet.rows.map((row) => row.length)), frozenRowCount: 1 } } }))
    })
  });
  await uploadValues(created.spreadsheetId, report);
  await formatSheets(created.spreadsheetId, report);
  let folderPath: string | null = null;
  let warning: string | null = null;
  try {
    await moveToReportsFolder(created.spreadsheetId);
    folderPath = "00_Project_Management/Reports";
  } catch (error) {
    warning = error instanceof Error ? `Sheet đã tạo nhưng chưa chuyển được vào folder báo cáo: ${error.message}` : "Sheet đã tạo nhưng chưa chuyển được vào folder báo cáo.";
  }
  return { spreadsheetId: created.spreadsheetId, url: created.spreadsheetUrl || `https://docs.google.com/spreadsheets/d/${created.spreadsheetId}/edit`, folderPath, warning };
}
