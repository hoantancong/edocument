/**
 * ApiRouter.gs — Điểm vào Web App (doGet) & JSON REST API bảo mật cho n8n / AI (doPost)
 */

function doGet(e) {
  const params = (e && e.parameter) ? e.parameter : {};
  const template = HtmlService.createTemplateFromFile('Index');
  template.initialDocId = String(params.doc || '');
  template.initialVersion = String(params.v || '');

  return template.evaluate()
    .setTitle('Cổng Quy trình & Tri thức Nội bộ')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1, maximum-scale=1')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.DEFAULT);
}

function include(filename) {
  return HtmlService.createHtmlOutputFromFile(filename).getContent();
}

/**
 * JSON REST API cho n8n & AI RAG Phase 2
 * Lưu ý đặc thù GAS: doPost không đọc được Custom HTTP Headers -> xác thực bằng api_key trong JSON body qua HTTPS.
 */
function doPost(e) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const cfg = getAppConfig();
    const raw = (e && e.postData && e.postData.contents) ? e.postData.contents : '{}';
    const body = JSON.parse(raw);

    if (!cfg.apiSecretKey || String(body.api_key || '') !== cfg.apiSecretKey) {
      logActivity('api_caller', 'API_UNAUTHORIZED', String(body.action || ''), 0);
      return jsonOut({ status: 'error', code: 401, message: 'Unauthorized: invalid api_key' });
    }

    const action = String(body.action || '').trim().toUpperCase();

    if (action === 'HEALTH_CHECK') {
      return jsonOut({ status: 'ok', service: 'gas-knowledge-hub', timestamp: formatDateTime(new Date()) });
    }

    if (action === 'EXPORT_AI_INDEXABLE_DOCS') {
      // HÀNG RÀO CỨNG CHO AI RAG: Tuyệt đối chỉ trả PUBLIC + ACTIVE + không chứa PII + ai_indexable=TRUE
      const docs = sheetToObjects(TABS.DOCUMENTS)
        .filter(d =>
          String(d.status).toUpperCase() === 'ACTIVE' &&
          String(d.visibility_scope).toUpperCase() === 'PUBLIC' &&
          !toBool(d.contains_pii) &&
          toBool(d.ai_indexable)
        )
        .map(d => ({
          doc_id: String(d.doc_id),
          title: String(d.title),
          summary: String(d.summary),
          keywords: String(d.keywords),
          category: String(d.category),
          version: String(d.current_version),
          file_url: String(d.file_url),
          drive_file_id: String(d.drive_file_id),
          last_updated_at: String(d.last_updated_at),
        }));
      return jsonOut({ status: 'ok', count: docs.length, items: docs });
    }

    if (action === 'GET_DUE_REVIEWS') {
      const todayStr = formatDateOnly(new Date());
      const due = sheetToObjects(TABS.DOCUMENTS)
        .filter(d => String(d.status).toUpperCase() === 'ACTIVE' && String(d.next_review_date).slice(0, 10) <= todayStr)
        .map(d => ({
          doc_id: String(d.doc_id),
          title: String(d.title),
          owner_email: String(d.owner_email),
          next_review_date: String(d.next_review_date).slice(0, 10),
        }));
      return jsonOut({ status: 'ok', count: due.length, items: due });
    }

    if (action === 'SYNC_USER_STATUS') {
      // Đồng bộ Onboarding/Offboarding từ HR hoặc n8n
      const targetEmail = String(body.email || '').trim().toLowerCase();
      const newStatus = String(body.status || 'INACTIVE').trim().toUpperCase();
      const sheet = getSheetByNameStrict(TABS.USERS);
      const users = sheetToObjects(TABS.USERS);
      const found = users.find(u => String(u.email).trim().toLowerCase() === targetEmail);
      if (!found) return jsonOut({ status: 'error', message: 'User not found: ' + targetEmail });
      sheet.getRange(found._rowIndex, 7).setValue(newStatus);
      invalidateDocsCache();
      logActivity('n8n_sync', 'SYNC_USER_STATUS', targetEmail + ' -> ' + newStatus, 1);
      return jsonOut({ status: 'ok', email: targetEmail, new_status: newStatus });
    }

    if (action === 'GET_ANALYTICS_SUMMARY') {
      const logs = sheetToObjects(TABS.LOGS);
      const zeroResultSearches = logs
        .filter(l => String(l.action) === 'SEARCH' && Number(l.result_count) === 0)
        .map(l => String(l.detail))
        .slice(-30);
      const deniedAttempts = logs.filter(l => String(l.action).indexOf('ACCESS_DENIED') === 0).length;
      const topOpenedDocs = sheetToObjects(TABS.DOCUMENTS)
        .filter(d => String(d.status).toUpperCase() === 'ACTIVE')
        .map(d => ({ doc_id: String(d.doc_id), title: String(d.title), open_count: Number(d.open_count || 0) }))
        .sort((a, b) => b.open_count - a.open_count)
        .slice(0, 10);
      return jsonOut({
        status: 'ok',
        total_events: logs.length,
        denied_attempts: deniedAttempts,
        top_opened_docs: topOpenedDocs,
        recent_zero_result_searches: zeroResultSearches,
      });
    }

    return jsonOut({ status: 'error', message: 'Unsupported action: ' + action });
  } catch (err) {
    return jsonOut({ status: 'error', message: err.toString() });
  } finally {
    lock.releaseLock();
  }
}

function jsonOut(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
