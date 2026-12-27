/**
 * ApiRouter.gs — Điểm vào Web App (doGet) & JSON REST API bảo mật cho n8n / AI (doPost)
 */

function doGet(e) {
  try {
    const params = (e && e.parameter) ? e.parameter : {};
    const template = HtmlService.createTemplateFromFile('Index');
    template.initialDocId = String(params.doc || '');
    template.initialVersion = String(params.v || '');

    return template.evaluate()
      .setTitle('BlueDocument — Quy trình & Chính sách Nội bộ')
      .addMetaTag('viewport', 'width=device-width, initial-scale=1, maximum-scale=1')
      .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.DEFAULT);
  } catch (err) {
    sendP0AlertEmail('DOGET_CRASH', 'Web App BlueDocument bị lỗi không tải được trang', err.toString(), false);
    throw err;
  }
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
      const health = runP0SystemHealthCheck();
      if (!health.ok) {
        return jsonOut({
          status: 'error',
          service: 'gas-knowledge-hub',
          db_ok: false,
          issues: health.issues,
          timestamp: formatDateTime(new Date()),
        });
      }
      return jsonOut({
        status: 'ok',
        service: 'gas-knowledge-hub',
        db_ok: true,
        timestamp: formatDateTime(new Date()),
      });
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

    // ==================== 3 HANDLER CHUẨN NHẬN ĐỒNG BỘ TỪ BLUECORE ====================

    if (action === 'CORE_DEPT_SYNC') {
      const d = body.data || body;
      const deptId = String(d.dept_id || '').trim();
      const deptName = String(d.dept_name || '').trim();
      const deptType = String(d.dept_type || 'DEPARTMENT').trim().toUpperCase();
      if (!deptId || !deptName) return jsonOut({ status: 'error', message: 'Missing dept_id or dept_name' });

      const sheet = getSheetByNameStrict(TABS.GROUPS);
      const groups = sheetToObjects(TABS.GROUPS);
      const found = groups.find(g => String(g.group_id) === deptId);
      if (found) {
        sheet.getRange(found._rowIndex, 2).setValue(deptName);
        sheet.getRange(found._rowIndex, 3).setValue(deptType);
      } else {
        sheet.appendRow([deptId, deptName, deptType, '', '']);
      }
      invalidateDocsCache();
      logActivity('bluecore_sync', 'CORE_DEPT_SYNC', deptId + ' | ' + deptName, 1);
      return jsonOut({ status: 'ok', action: 'CORE_DEPT_SYNC', dept_id: deptId });
    }

    if (action === 'CORE_USER_UPSERT') {
      const d = body.data || body;
      const empId = String(d.employee_id || '').trim();
      const email = String(d.email || '').trim().toLowerCase();
      const fullName = String(d.full_name || '').trim();
      const title = String(d.title || 'Nhân viên').trim();
      const role = String(d.app_role || 'STAFF').trim().toUpperCase();
      const status = String(d.status || 'ACTIVE').trim().toUpperCase();
      const deptIds = Array.isArray(d.dept_ids) ? d.dept_ids : ['GRP_ALL'];
      const groupIdsStr = deptIds.join(',');
      const needSheetView = Boolean(d.app_options && d.app_options.need_sheet_view);

      if (!email) return jsonOut({ status: 'error', message: 'Missing email' });

      const sheet = getSheetByNameStrict(TABS.USERS);
      const users = sheetToObjects(TABS.USERS);
      const found = users.find(u => String(u.email || '').trim().toLowerCase() === email);

      let targetRowIndex = 0;
      let existingSheetId = '';
      if (found) {
        targetRowIndex = found._rowIndex;
        existingSheetId = String(found.personal_sheet_id || '').trim();
        sheet.getRange(targetRowIndex, 1).setValue(empId || found.user_id);
        sheet.getRange(targetRowIndex, 3).setValue(fullName || found.full_name);
        sheet.getRange(targetRowIndex, 4).setValue(title);
        sheet.getRange(targetRowIndex, 5).setValue(role);
        sheet.getRange(targetRowIndex, 6).setValue(groupIdsStr);
        sheet.getRange(targetRowIndex, 7).setValue(status);
        sheet.getRange(targetRowIndex, 8).setValue(needSheetView);
      } else {
        sheet.appendRow([empId || generateId('U'), email, fullName || email, title, role, groupIdsStr, status, needSheetView, '', '']);
        targetRowIndex = sheet.getLastRow();
      }

      // Tự động cấp phát hoặc đồng bộ Personal Google Sheet đúng theo phòng ban mới!
      let personalSheetUrl = '';
      if (status === 'ACTIVE' && (needSheetView || existingSheetId)) {
        try {
          const userObj = {
            user_id: empId || '',
            email: email,
            full_name: fullName || email,
            title: title,
            role: role,
            group_ids: deptIds,
            status: status,
          };
          const ps = provisionSinglePersonalSheet_(userObj, targetRowIndex, sheet, null, null, null, existingSheetId);
          personalSheetUrl = ps.sheetUrl;
        } catch (psErr) {
          logActivity('bluecore_sync', 'PERSONAL_SHEET_WARN', email + ': ' + psErr.toString(), 0);
        }
      }

      // Tự động cấp/cập nhật quyền mở file trên thư mục Google Drive đúng phòng ban (Lớp bảo vệ thứ 2)
      try { syncDriveFolderAccessForUser_(email, deptIds, status === 'ACTIVE'); } catch (dfErr) {}

      invalidateDocsCache();
      logActivity('bluecore_sync', 'CORE_USER_UPSERT', email + ' | ' + role + ' | ' + groupIdsStr, 1);
      return jsonOut({ status: 'ok', action: 'CORE_USER_UPSERT', email: email, personal_sheet_url: personalSheetUrl });
    }

    if (action === 'CORE_USER_OFFBOARDED') {
      const d = body.data || body;
      const email = String(d.email || '').trim().toLowerCase();
      if (!email) return jsonOut({ status: 'error', message: 'Missing email' });

      const sheet = getSheetByNameStrict(TABS.USERS);
      const users = sheetToObjects(TABS.USERS);
      const found = users.find(u => String(u.email || '').trim().toLowerCase() === email);
      let revokedSheet = false;

      if (found) {
        sheet.getRange(found._rowIndex, 7).setValue('INACTIVE');
        const sheetId = String(found.personal_sheet_id || '').trim();
        if (sheetId) {
          revokeViewerSafe_(sheetId, email);
          revokedSheet = true;
        }
      }

      // Tự động gỡ quyền mở file trên TẤT CẢ thư mục Google Drive ngay khi Offboard
      try {
        syncDriveFolderAccessForUser_(email, [], false);
      } catch (dfErr) {
        sendP0AlertEmail(
          'OFFBOARD_DRIVE_REVOKE_FAIL_' + email,
          'Lỗi thu hồi quyền Google Drive khi Offboard nhân sự',
          'Email nhân sự: ' + email + '\nLỗi: ' + dfErr.toString(),
          true
        );
      }

      // Kiểm tra tài liệu "mồ côi Owner" để cảnh báo bàn giao
      const orphanedDocs = sheetToObjects(TABS.DOCUMENTS)
        .filter(doc => String(doc.status).toUpperCase() === 'ACTIVE' && String(doc.owner_email).trim().toLowerCase() === email)
        .map(doc => String(doc.doc_id));
      if (orphanedDocs.length > 0) {
        logActivity('bluecore_sync', 'OWNER_NEEDED_ALERT', email + ' -> ' + orphanedDocs.join(','), orphanedDocs.length);
      }

      invalidateDocsCache();
      logActivity('bluecore_sync', 'CORE_USER_OFFBOARDED', email + ' | revokedSheet=' + revokedSheet, 1);
      return jsonOut({
        status: 'ok',
        action: 'CORE_USER_OFFBOARDED',
        email: email,
        revoked_personal_sheet: revokedSheet,
        orphaned_docs: orphanedDocs,
      });
    }

    if (action === 'CORE_FULL_SYNC') {
      // Đồng bộ toàn bộ Phòng ban & Nhân sự từ BlueCore sang BlueDocument trong 1 request (thay thế danh sách demo cũ!)
      const d = body.data || body;
      const incomingDepts = Array.isArray(d.departments) ? d.departments : [];
      const incomingUsers = Array.isArray(d.users) ? d.users : [];

      // 1. Đồng bộ tab Groups (giữ lại drive_folder_id nếu đã có)
      const grpSheet = getSheetByNameStrict(TABS.GROUPS);
      const oldGroups = sheetToObjects(TABS.GROUPS);
      const oldFolderMap = {};
      oldGroups.forEach(g => { oldFolderMap[String(g.group_id)] = String(g.drive_folder_id || ''); });

      if (incomingDepts.length > 0) {
        if (grpSheet.getLastRow() > 1) {
          grpSheet.getRange(2, 1, grpSheet.getLastRow() - 1, grpSheet.getLastColumn()).clearContent();
        }
        const grpRows = incomingDepts.map(dept => [
          String(dept.dept_id),
          String(dept.dept_name),
          String(dept.dept_type || 'DEPARTMENT'),
          String(dept.head_employee_id || ''),
          oldFolderMap[String(dept.dept_id)] || '',
        ]);
        grpSheet.getRange(2, 1, grpRows.length, 5).setValues(grpRows);
      }

      // 2. Đồng bộ tab Users (giữ lại personal_sheet_id & personal_sheet_url nếu email đã từng có)
      const usrSheet = getSheetByNameStrict(TABS.USERS);
      const oldUsers = sheetToObjects(TABS.USERS);
      const oldPsMap = {};
      oldUsers.forEach(u => {
        oldPsMap[String(u.email || '').trim().toLowerCase()] = {
          id: String(u.personal_sheet_id || ''),
          url: String(u.personal_sheet_url || ''),
        };
      });

      if (incomingUsers.length > 0) {
        // Đảm bảo đủ 10 cột header & xóa Data Validation cũ có thể chặn role tùy biến từ BlueCore
        const userHeaders = ['user_id', 'email', 'full_name', 'title', 'role', 'group_ids', 'status', 'need_sheet_view', 'personal_sheet_id', 'personal_sheet_url'];
        usrSheet.getRange(1, 1, 1, 10).setValues([userHeaders]);
        usrSheet.getRange(2, 1, Math.max(usrSheet.getMaxRows() - 1, incomingUsers.length), 10).clearDataValidations();

        const usrRows = incomingUsers.map(u => {
          const em = String(u.email || '').trim().toLowerCase();
          const prev = oldPsMap[em] || { id: '', url: '' };
          const needSheet = Boolean(u.app_options && u.app_options.need_sheet_view);
          return [
            String(u.employee_id || ''),
            em,
            String(u.full_name || em),
            String(u.title || 'Nhân viên'),
            String(u.app_role || 'STAFF').trim().toUpperCase(),
            Array.isArray(u.dept_ids) ? u.dept_ids.join(',') : 'GRP_ALL',
            String(u.status || 'ACTIVE').trim().toUpperCase(),
            needSheet,
            prev.id,
            prev.url,
          ];
        });

        // Ghi đè dữ liệu mới TRƯỚC, sau đó mới xóa các dòng thừa phía dưới (tránh bao giờ bị trống tab Users!)
        usrSheet.getRange(2, 1, usrRows.length, 10).setValues(usrRows);
        const lastRow = usrSheet.getLastRow();
        const newEndRow = 1 + usrRows.length;
        if (lastRow > newEndRow) {
          usrSheet.getRange(newEndRow + 1, 1, lastRow - newEndRow, usrSheet.getLastColumn()).clearContent();
        }
        SpreadsheetApp.flush();

        // Đồng bộ quyền mở thư mục Google Drive & cấp Personal Sheet nếu bật need_sheet_view
        const personalSheetsMap = {};
        incomingUsers.forEach((u, idx) => {
          const em = String(u.email || '').trim().toLowerCase();
          const prev = oldPsMap[em] || { id: '', url: '' };
          if (prev.url) personalSheetsMap[em] = prev.url;

          const isAct = String(u.status || 'ACTIVE').trim().toUpperCase() === 'ACTIVE';
          const gids = Array.isArray(u.dept_ids) ? u.dept_ids : ['GRP_ALL'];
          const needSheet = Boolean(u.app_options && u.app_options.need_sheet_view);

          if (isAct && needSheet && !prev.id) {
            try {
              const userObj = {
                user_id: String(u.employee_id || ''),
                email: em,
                full_name: String(u.full_name || em),
                title: String(u.title || 'Nhân viên'),
                role: String(u.app_role || 'STAFF').trim().toUpperCase(),
                group_ids: gids,
                status: 'ACTIVE',
              };
              const ps = provisionSinglePersonalSheet_(userObj, 2 + idx, usrSheet, null, null, null, '');
              if (ps && ps.sheetUrl) personalSheetsMap[em] = ps.sheetUrl;
            } catch (psErr) {
              logActivity('bluecore_sync', 'PERSONAL_SHEET_WARN', em + ': ' + psErr.toString(), 0);
            }
          }

          if (em && !em.endsWith('@demo.org')) {
            try { syncDriveFolderAccessForUser_(em, gids, isAct); } catch (e) {}
          }
        });

        invalidateDocsCache();
        logActivity('bluecore_sync', 'CORE_FULL_SYNC', 'Groups=' + incomingDepts.length + ', Users=' + incomingUsers.length, incomingUsers.length);
        return jsonOut({
          status: 'ok',
          action: 'CORE_FULL_SYNC',
          synced_groups: incomingDepts.length,
          synced_users: incomingUsers.length,
          personal_sheets: personalSheetsMap,
        });
      }

      invalidateDocsCache();
      logActivity('bluecore_sync', 'CORE_FULL_SYNC', 'Groups=' + incomingDepts.length + ', Users=' + incomingUsers.length, incomingUsers.length);
      return jsonOut({
        status: 'ok',
        action: 'CORE_FULL_SYNC',
        synced_groups: incomingDepts.length,
        synced_users: incomingUsers.length,
        personal_sheets: {},
      });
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
    sendP0AlertEmail(
      'DOPOST_CRASH',
      'Lỗi nghiêm trọng API doPost trên BlueDocument',
      'Lỗi: ' + err.toString() + '\nPayload snippet: ' + String((e && e.postData && e.postData.contents) || '').slice(0, 300),
      false
    );
    return jsonOut({ status: 'error', message: err.toString() });
  } finally {
    lock.releaseLock();
  }
}

function jsonOut(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
