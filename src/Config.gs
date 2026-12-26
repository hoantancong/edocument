/**
 * Config.gs — Cấu hình tập trung, Unified CacheService & Memoization trong cùng 1 request
 * Giúp giảm thời gian đổi vai / tải trang từ 2-3 giây xuống ~0.4-0.7 giây.
 */

const TABS = {
  USERS: 'Users',
  GROUPS: 'Groups',
  DOCUMENTS: 'Documents',
  VERSIONS: 'Doc_Versions',
  LOGS: 'Activity_Search_Logs',
  OUTBOX: 'Event_Outbox',
};

const CACHE_KEY_BUNDLE = 'KNOWLEDGE_HUB_BUNDLE_V2';
const CACHE_TTL_SECONDS = 600; // 10 phút

// Memoization trong phạm vi 1 execution context (tránh gọi SpreadsheetApp.openById() nhiều lần)
let _ssMemo = null;
let _bundleMemo = null;

function getAppConfig() {
  const props = PropertiesService.getScriptProperties();
  return {
    dbSheetId: props.getProperty('DB_SHEET_ID') || '',
    apiSecretKey: props.getProperty('API_SECRET_KEY') || '',
    n8nWebhookUrl: props.getProperty('N8N_WEBHOOK_URL') || '',
    orgNotifyEmail: props.getProperty('ORG_NOTIFY_EMAIL') || '',
    demoMode: (props.getProperty('DEMO_MODE') || 'true').toLowerCase() === 'true',
  };
}

function getSpreadsheet() {
  if (_ssMemo) return _ssMemo;
  const cfg = getAppConfig();
  _ssMemo = cfg.dbSheetId ? SpreadsheetApp.openById(cfg.dbSheetId) : SpreadsheetApp.getActiveSpreadsheet();
  return _ssMemo;
}

function getSheetByNameStrict(name) {
  const ss = getSpreadsheet();
  const sheet = ss.getSheetByName(name);
  if (!sheet) {
    throw new Error('Không tìm thấy tab "' + name + '". Vui lòng chạy hàm setupDatabaseAndDemoData() trước.');
  }
  return sheet;
}

function sheetToObjects(sheetName) {
  const sheet = getSheetByNameStrict(sheetName);
  const values = sheet.getDataRange().getValues();
  if (values.length < 2) return [];
  const headers = values[0].map(h => String(h).trim());
  const rows = [];
  for (let i = 1; i < values.length; i++) {
    const row = values[i];
    if (row.every(cell => cell === '' || cell === null)) continue;
    const obj = { _rowIndex: i + 1 };
    for (let j = 0; j < headers.length; j++) {
      obj[headers[j]] = row[j];
    }
    rows.push(obj);
  }
  return rows;
}

/**
 * UNIFIED CACHE: Đọc gộp Users + Groups + Documents 1 lần duy nhất và lưu CacheService (10 phút).
 * Mọi lệnh đổi vai / tải trang chỉ tốn 1 lần đọc Cache (~10ms) thay vì 3-4 lần đọc Google Sheets (~2000ms).
 */
function getCachedBundle() {
  if (_bundleMemo) return _bundleMemo;

  const cache = CacheService.getScriptCache();
  const raw = cache.get(CACHE_KEY_BUNDLE);
  if (raw) {
    try {
      _bundleMemo = JSON.parse(raw);
      return _bundleMemo;
    } catch (e) {}
  }

  const bundle = {
    users: sheetToObjects(TABS.USERS),
    groups: sheetToObjects(TABS.GROUPS),
    documents: sheetToObjects(TABS.DOCUMENTS),
  };

  try {
    const serialized = JSON.stringify(bundle);
    // CacheService giới hạn 100KB/key -> chỉ cache khi dưới 95KB
    if (serialized.length < 95000) {
      cache.put(CACHE_KEY_BUNDLE, serialized, CACHE_TTL_SECONDS);
    }
  } catch (e) {
    Logger.log('Cache put skipped: ' + e.toString());
  }

  _bundleMemo = bundle;
  return bundle;
}

function invalidateDocsCache() {
  _bundleMemo = null;
  CacheService.getScriptCache().remove(CACHE_KEY_BUNDLE);
}

function normalizeVietnamese(str) {
  return String(str || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function formatDateTime(dateObj) {
  return Utilities.formatDate(dateObj || new Date(), 'Asia/Ho_Chi_Minh', 'yyyy-MM-dd HH:mm:ss');
}

function formatDateOnly(dateObj) {
  return Utilities.formatDate(dateObj || new Date(), 'Asia/Ho_Chi_Minh', 'yyyy-MM-dd');
}

function addDays(dateObj, days) {
  const d = new Date((dateObj || new Date()).getTime());
  d.setDate(d.getDate() + days);
  return d;
}

function toBool(val) {
  if (typeof val === 'boolean') return val;
  return String(val || '').trim().toUpperCase() === 'TRUE';
}

function generateId(prefix) {
  const ts = Utilities.formatDate(new Date(), 'Asia/Ho_Chi_Minh', 'yyyyMMddHHmmss');
  const rand = Math.floor(100 + Math.random() * 900);
  return prefix + '-' + ts + '-' + rand;
}
