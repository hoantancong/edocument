/**
 * DocumentService.gs — Nghiệp vụ Tra cứu, Onboarding, Quản lý Phiên bản & Cập nhật nhanh
 * Mọi hàm gọi từ frontend đều đi qua AuthService để đảm bảo Zero-Leakage.
 */

function getAllDocumentsCached() {
  return getCachedBundle().documents;
}

function getGroupNameMap() {
  const groups = getCachedBundle().groups;
  const map = {};
  groups.forEach(g => {
    map[String(g.group_id)] = String(g.group_name);
  });
  return map;
}

/**
 * Chuẩn hóa đối tượng tài liệu an toàn để gửi về Client (loại bỏ cột nội bộ như _rowIndex)
 */
function sanitizeDocForClient(doc, user, groupMap) {
  const todayStr = formatDateOnly(new Date());
  const nextReview = String(doc.next_review_date || '').slice(0, 10);
  const isReviewDue = nextReview !== '' && nextReview < todayStr;
  return {
    doc_id: String(doc.doc_id),
    title: String(doc.title),
    summary: String(doc.summary || ''),
    keywords: String(doc.keywords || ''),
    category: String(doc.category || 'Khác'),
    visibility_scope: String(doc.visibility_scope || 'PUBLIC'),
    allowed_group_id: String(doc.allowed_group_id || 'GRP_ALL'),
    group_name: groupMap[String(doc.allowed_group_id)] || 'Toàn tổ chức',
    current_version: String(doc.current_version || 'v1.0'),
    status: String(doc.status || 'ACTIVE'),
    file_url: String(doc.file_url || ''),
    is_onboarding: toBool(doc.is_onboarding),
    onboarding_order: Number(doc.onboarding_order || 99),
    owner_email: String(doc.owner_email || ''),
    last_updated_at: String(doc.last_updated_at || ''),
    next_review_date: nextReview,
    is_review_due: isReviewDue,
    open_count: Number(doc.open_count || 0),
    can_edit: canUserEditDoc(user, doc.visibility_scope, doc.allowed_group_id),
    can_pin: canUserPinOnboarding(user, doc),
  };
}

/**
 * 1. Lấy dữ liệu khởi tạo màn hình chính (đã lọc Zero-Leakage tại server)
 */
function getDashboardData(demoEmail) {
  const cfg = getAppConfig();
  const user = resolveCurrentUser(demoEmail);
  if (!user) {
    return { ok: false, error: 'UNAUTHORIZED', message: 'Tài khoản chưa được cấp quyền hoặc đã ngừng hoạt động.' };
  }

  const allDocs = getAllDocumentsCached();
  const groupMap = getGroupNameMap();

  // ZERO-LEAKAGE FILTER: Loại bỏ hoàn toàn tài liệu không có quyền TRƯỚC KHI tạo payload
  const visibleDocs = allDocs
    .filter(d => canUserAccessDoc(user, d))
    .map(d => sanitizeDocForClient(d, user, groupMap));

  const onboardingDocs = visibleDocs
    .filter(d => d.is_onboarding)
    .sort((a, b) => a.onboarding_order - b.onboarding_order);

  const categoriesSet = {};
  visibleDocs.forEach(d => { categoriesSet[d.category] = true; });
  const categories = Object.keys(categoriesSet).sort();

  // Nhóm mà user có quyền tạo/cập nhật tài liệu (cho modal Chị Lan / Chị Hà / Anh Đức / Anh Nam)
  const editableGroups = [];
  if (user.role === 'ADMIN' || user.role === 'EDITOR') {
    editableGroups.push({ group_id: 'GRP_ALL', group_name: 'Toàn tổ chức (Công khai)', scope: 'PUBLIC' });
  }
  user.group_ids.forEach(gid => {
    if (gid !== 'GRP_ALL' && (user.role === 'ADMIN' || user.role === 'EDITOR' || user.role === 'LEAD')) {
      editableGroups.push({
        group_id: gid,
        group_name: (groupMap[gid] || gid) + ' (Chỉ nội bộ nhóm)',
        scope: 'GROUP_ONLY',
      });
    }
  });

  const reviewDueDocs = visibleDocs.filter(d => d.is_review_due && d.can_edit);

  // Danh sách phòng ban/dự án trả về cho modal Tạo nhân sự mới (chỉ gửi khi user có quyền ADMIN/EDITOR)
  const canManageStaff = canUserManageStaff(user);
  const allGroupsForStaff = canManageStaff
    ? getCachedBundle().groups
        .filter(g => String(g.group_id) !== 'GRP_ALL')
        .map(g => ({ group_id: String(g.group_id), group_name: String(g.group_name), group_type: String(g.group_type) }))
    : [];

  return {
    ok: true,
    demoMode: cfg.demoMode,
    demoPersonas: getDemoPersonasList(),
    user: user,
    onboardingDocs: onboardingDocs,
    documents: visibleDocs,
    categories: categories,
    editableGroups: editableGroups,
    reviewDueCount: reviewDueDocs.length,
    canCreateAny: editableGroups.length > 0,
    canManageStaff: canManageStaff,
    allGroups: allGroupsForStaff,
  };
}

/**
 * 2. Tìm kiếm tài liệu tiếng Việt không dấu tại Server (Zero-Leakage)
 */
function searchDocuments(query, category, demoEmail) {
  const user = resolveCurrentUser(demoEmail);
  if (!user) return { ok: false, error: 'UNAUTHORIZED', documents: [] };

  const normQuery = normalizeVietnamese(query);
  const catFilter = String(category || '').trim();
  const allDocs = getAllDocumentsCached();
  const groupMap = getGroupNameMap();

  // Bắt buộc lọc quyền TRƯỚC khi so khớp từ khóa
  const matched = allDocs
    .filter(d => canUserAccessDoc(user, d))
    .filter(d => {
      if (catFilter && catFilter !== 'ALL' && String(d.category) !== catFilter) return false;
      if (!normQuery) return true;
      const haystack = normalizeVietnamese(d.title + ' ' + d.summary + ' ' + d.keywords + ' ' + d.doc_id);
      const tokens = normQuery.split(' ').filter(Boolean);
      return tokens.every(tok => haystack.indexOf(tok) !== -1);
    })
    .map(d => sanitizeDocForClient(d, user, groupMap));

  if (normQuery) {
    logActivity(user.email, 'SEARCH', query, matched.length);
  }

  return { ok: true, documents: matched };
}

/**
 * Ghi log tìm kiếm chạy ngầm (không làm chậm giao diện tìm kiếm 0ms ở Client)
 */
function logClientSearch(query, resultCount, demoEmail) {
  const user = resolveCurrentUser(demoEmail);
  if (!user) return { ok: false };
  const q = String(query || '').trim();
  if (q) {
    logActivity(user.email, 'SEARCH', q, Number(resultCount || 0));
  }
  return { ok: true };
}

/**
 * 3. Xem chi tiết tài liệu + Kiểm tra IDOR + Cảnh báo bản cũ (Chị Hà)
 */
function getDocumentDetail(docId, requestedVersion, demoEmail) {
  const user = resolveCurrentUser(demoEmail);
  if (!user) return { ok: false, error: 'UNAUTHORIZED' };

  const cleanId = String(docId || '').trim();
  const allDocs = getAllDocumentsCached();
  const doc = allDocs.find(d => String(d.doc_id) === cleanId);

  // CHỐNG IDOR & ZERO-LEAKAGE: Nếu không tồn tại HOẶC không có quyền -> trả cùng 1 mã lỗi NOT_FOUND
  if (!doc || !canUserAccessDoc(user, doc)) {
    logActivity(user.email, 'ACCESS_DENIED', 'Attempted docId: ' + cleanId, 0);
    return { ok: false, error: 'NOT_FOUND', message: 'Không tìm thấy tài liệu yêu cầu.' };
  }

  const groupMap = getGroupNameMap();
  const safeDoc = sanitizeDocForClient(doc, user, groupMap);

  const allVersions = sheetToObjects(TABS.VERSIONS)
    .filter(v => String(v.doc_id) === cleanId)
    .map(v => ({
      version_number: String(v.version_number),
      change_note: String(v.change_note || ''),
      updated_by: String(v.updated_by || ''),
      updated_at: String(v.updated_at || ''),
      is_latest: toBool(v.is_latest),
    }))
    .reverse();

  const reqVer = String(requestedVersion || '').trim();
  const isOutdatedRequest = reqVer !== '' && reqVer !== safeDoc.current_version;

  logActivity(user.email, 'VIEW_DOC', cleanId + (reqVer ? '@' + reqVer : ''), 1);

  return {
    ok: true,
    document: safeDoc,
    versions: allVersions,
    isOutdatedRequest: isOutdatedRequest,
    requestedVersion: reqVer,
  };
}

/**
 * 4. Tạo mới hoặc Xuất bản phiên bản mới (< 1 phút cho Chị Lan / Chị Hà / Anh Đức / Anh Nam)
 */
function saveOrUpdateDocument(payload, demoEmail) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const user = resolveCurrentUser(demoEmail);
    if (!user) return { ok: false, error: 'UNAUTHORIZED' };

    const isUpdate = Boolean(payload.doc_id);
    const scope = String(payload.visibility_scope || 'PUBLIC').trim().toUpperCase();
    const groupId = scope === 'PUBLIC' ? 'GRP_ALL' : String(payload.allowed_group_id || '').trim();

    if (!canUserEditDoc(user, scope, groupId)) {
      logActivity(user.email, 'ACCESS_DENIED_EDIT', payload.doc_id || payload.title || 'NEW', 0);
      return { ok: false, error: 'FORBIDDEN', message: 'Bạn không có quyền cập nhật tài liệu thuộc nhóm này.' };
    }

    const title = String(payload.title || '').trim();
    const fileUrl = String(payload.file_url || '').trim();
    if (!title || !fileUrl) {
      return { ok: false, error: 'INVALID_INPUT', message: 'Vui lòng nhập đầy đủ Tên tài liệu và Đường dẫn file.' };
    }

    const docsSheet = getSheetByNameStrict(TABS.DOCUMENTS);
    const verSheet = getSheetByNameStrict(TABS.VERSIONS);
    const nowStr = formatDateTime(new Date());
    const nextReview = formatDateOnly(addDays(new Date(), 180));
    const containsPii = toBool(payload.contains_pii);
    // HÀNG RÀO AN TOÀN AI: Chỉ cho phép AI index khi PUBLIC và không chứa PII/dữ liệu trẻ em
    const aiIndexable = (scope === 'PUBLIC' && !containsPii);

    let finalDocId = '';
    let finalVersion = 'v1.0';
    let eventType = 'DOC_PUBLISHED';

    if (isUpdate) {
      const allDocs = sheetToObjects(TABS.DOCUMENTS);
      const existing = allDocs.find(d => String(d.doc_id) === String(payload.doc_id));
      if (!existing || !canUserEditDoc(user, existing.visibility_scope, existing.allowed_group_id)) {
        return { ok: false, error: 'FORBIDDEN', message: 'Không thể cập nhật tài liệu này.' };
      }

      finalDocId = String(existing.doc_id);
      finalVersion = bumpVersion(String(existing.current_version || 'v1.0'));
      eventType = 'POLICY_UPDATED';

      // Đánh dấu các phiên bản cũ trong Doc_Versions thành is_latest = FALSE
      const verValues = verSheet.getDataRange().getValues();
      for (let i = 1; i < verValues.length; i++) {
        if (String(verValues[i][1]) === finalDocId && toBool(verValues[i][7])) {
          verSheet.getRange(i + 1, 8).setValue(false);
        }
      }

      // Cập nhật dòng hiện có trong Documents
      const r = existing._rowIndex;
      docsSheet.getRange(r, 2).setValue(title);
      docsSheet.getRange(r, 3).setValue(String(payload.summary || existing.summary || ''));
      docsSheet.getRange(r, 4).setValue(String(payload.keywords || existing.keywords || ''));
      docsSheet.getRange(r, 5).setValue(String(payload.category || existing.category || 'Khác'));
      docsSheet.getRange(r, 8).setValue(finalVersion);
      docsSheet.getRange(r, 9).setValue('ACTIVE');
      docsSheet.getRange(r, 10).setValue(fileUrl);
      docsSheet.getRange(r, 15).setValue(nowStr);
      docsSheet.getRange(r, 16).setValue(nextReview);
      docsSheet.getRange(r, 17).setValue(containsPii);
      docsSheet.getRange(r, 18).setValue(aiIndexable);
    } else {
      finalDocId = generateId('DOC');
      docsSheet.appendRow([
        finalDocId,
        title,
        String(payload.summary || ''),
        String(payload.keywords || normalizeVietnamese(title)),
        String(payload.category || 'Khác'),
        scope,
        groupId,
        finalVersion,
        'ACTIVE',
        fileUrl,
        extractDriveFileId(fileUrl),
        toBool(payload.is_onboarding),
        Number(payload.onboarding_order || 10),
        user.email,
        nowStr,
        nextReview,
        containsPii,
        aiIndexable,
        0,
      ]);
    }

    // Ghi lịch sử phiên bản mới
    verSheet.appendRow([
      generateId('VER'),
      finalDocId,
      finalVersion,
      fileUrl,
      String(payload.change_note || (isUpdate ? 'Cập nhật phiên bản mới' : 'Phát hành lần đầu')),
      user.email,
      nowStr,
      true,
    ]);

    invalidateDocsCache();
    logActivity(user.email, isUpdate ? 'UPDATE_DOC' : 'CREATE_DOC', finalDocId + ' -> ' + finalVersion, 1);

    // Tự động đồng bộ sang File Google Sheets View chung & các Personal Sheets bị ảnh hưởng
    if (scope === 'PUBLIC') {
      try { syncSeniorViewSheet(); } catch (e) {}
    }
    try { syncAffectedPersonalSheets_(scope, groupId); } catch (e) {}

    // Đẩy sự kiện vào Event_Outbox (tự gửi MailApp ở Phase 1 hoặc bắn Webhook n8n ở Phase 2)
    dispatchEvent(eventType, {
      doc_id: finalDocId,
      title: title,
      version: finalVersion,
      change_note: String(payload.change_note || ''),
      visibility_scope: scope,
      allowed_group_id: groupId,
      ai_indexable: aiIndexable,
      updated_by: user.email,
      notify_staff: toBool(payload.notify_staff),
    });

    return { ok: true, doc_id: finalDocId, version: finalVersion, message: 'Đã xuất bản ' + finalVersion + ' thành công!' };
  } finally {
    lock.releaseLock();
  }
}

/**
 * 5. Ghim / Bỏ ghim tài liệu Onboarding (Anh Nam / Editor)
 */
function toggleOnboardingPin(docId, isPinned, demoEmail) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const user = resolveCurrentUser(demoEmail);
    if (!user) return { ok: false, error: 'UNAUTHORIZED' };
    const allDocs = sheetToObjects(TABS.DOCUMENTS);
    const doc = allDocs.find(d => String(d.doc_id) === String(docId));
    if (!doc || !canUserPinOnboarding(user, doc)) {
      return { ok: false, error: 'FORBIDDEN' };
    }
    const sheet = getSheetByNameStrict(TABS.DOCUMENTS);
    sheet.getRange(doc._rowIndex, 12).setValue(Boolean(isPinned));
    invalidateDocsCache();
    logActivity(user.email, 'TOGGLE_ONBOARDING', docId + '=' + isPinned, 1);
    if (String(doc.visibility_scope).toUpperCase() === 'PUBLIC') {
      try { syncSeniorViewSheet(); } catch (e) {}
    }
    try { syncAffectedPersonalSheets_(doc.visibility_scope, doc.allowed_group_id); } catch (e) {}
    return { ok: true };
  } finally {
    lock.releaseLock();
  }
}

/**
 * 6. Xác nhận 1 chạm "Tài liệu vẫn còn hiệu lực" (gia hạn 6 tháng cho Chị Lan/Owner)
 */
function confirmDocFreshness(docId, demoEmail) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const user = resolveCurrentUser(demoEmail);
    if (!user) return { ok: false, error: 'UNAUTHORIZED' };
    const allDocs = sheetToObjects(TABS.DOCUMENTS);
    const doc = allDocs.find(d => String(d.doc_id) === String(docId));
    if (!doc || !canUserEditDoc(user, doc.visibility_scope, doc.allowed_group_id)) {
      return { ok: false, error: 'FORBIDDEN' };
    }
    const nextReview = formatDateOnly(addDays(new Date(), 180));
    const sheet = getSheetByNameStrict(TABS.DOCUMENTS);
    sheet.getRange(doc._rowIndex, 15).setValue(formatDateTime(new Date()));
    sheet.getRange(doc._rowIndex, 16).setValue(nextReview);
    invalidateDocsCache();
    logActivity(user.email, 'CONFIRM_FRESHNESS', docId + ' -> ' + nextReview, 1);
    if (String(doc.visibility_scope).toUpperCase() === 'PUBLIC') {
      try { syncSeniorViewSheet(); } catch (e) {}
    }
    try { syncAffectedPersonalSheets_(doc.visibility_scope, doc.allowed_group_id); } catch (e) {}
    return { ok: true, next_review_date: nextReview };
  } finally {
    lock.releaseLock();
  }
}

/**
 * 7. Ngừng áp dụng / Lưu trữ tài liệu (Archive) dành cho EDITOR / LEAD / ADMIN
 *    - Không xóa dòng khỏi DB để giữ dấu vết kiểm toán.
 *    - Chuyển status = ARCHIVED, ai_indexable = FALSE -> ẩn ngay khỏi Web App & Personal Sheets!
 */
function archiveDocument(docId, demoEmail) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const user = resolveCurrentUser(demoEmail);
    if (!user) return { ok: false, error: 'UNAUTHORIZED' };

    const allDocs = sheetToObjects(TABS.DOCUMENTS);
    const doc = allDocs.find(d => String(d.doc_id) === String(docId));
    if (!doc || !canUserEditDoc(user, doc.visibility_scope, doc.allowed_group_id)) {
      logActivity(user.email, 'ACCESS_DENIED_ARCHIVE', String(docId || ''), 0);
      return { ok: false, error: 'FORBIDDEN', message: 'Bạn không có quyền ngừng áp dụng tài liệu này.' };
    }

    const sheet = getSheetByNameStrict(TABS.DOCUMENTS);
    sheet.getRange(doc._rowIndex, 9).setValue('ARCHIVED'); // status = ARCHIVED
    sheet.getRange(doc._rowIndex, 18).setValue(false);     // khóa AI index
    sheet.getRange(doc._rowIndex, 15).setValue(formatDateTime(new Date()));

    invalidateDocsCache();
    logActivity(user.email, 'ARCHIVE_DOC', doc.doc_id + ' | ' + doc.title, 1);

    dispatchEvent('DOC_ARCHIVED', {
      doc_id: String(doc.doc_id),
      title: String(doc.title),
      archived_by: user.email,
      visibility_scope: String(doc.visibility_scope),
    });

    if (String(doc.visibility_scope).toUpperCase() === 'PUBLIC') {
      try { syncSeniorViewSheet(); } catch (e) {}
    }
    try { syncAffectedPersonalSheets_(doc.visibility_scope, doc.allowed_group_id); } catch (e) {}

    return { ok: true, message: 'Đã ngừng áp dụng và ẩn tài liệu "' + doc.title + '" khỏi toàn bộ nhân viên!' };
  } finally {
    lock.releaseLock();
  }
}

/**
 * 8. Thống kê số lần mở / tải tài liệu (chạy ngầm không làm chậm UX)
 */
function trackDocumentOpen(docId, demoEmail) {
  const lock = LockService.getScriptLock();
  lock.waitLock(5000);
  try {
    const user = resolveCurrentUser(demoEmail);
    if (!user) return { ok: false };

    const allDocs = sheetToObjects(TABS.DOCUMENTS);
    const doc = allDocs.find(d => String(d.doc_id) === String(docId));
    if (!doc || !canUserAccessDoc(user, doc)) {
      return { ok: false };
    }

    const sheet = getSheetByNameStrict(TABS.DOCUMENTS);
    const nextCount = Number(doc.open_count || 0) + 1;
    // Tự tương thích nếu DB cũ chưa có cột 19 (open_count)
    if (sheet.getLastColumn() < 19) {
      sheet.getRange(1, 19).setValue('open_count').setFontWeight('bold').setBackground('#0F3D6E').setFontColor('#FFFFFF');
    }
    sheet.getRange(doc._rowIndex, 19).setValue(nextCount);

    invalidateDocsCache();
    logActivity(user.email, 'OPEN_DOC', doc.doc_id + ' | ' + doc.title, 1);
    return { ok: true, open_count: nextCount };
  } finally {
    lock.releaseLock();
  }
}

function bumpVersion(verStr) {
  const m = String(verStr || 'v1.0').match(/v?(\d+)\.(\d+)/i);
  if (!m) return 'v1.1';
  return 'v' + m[1] + '.' + (Number(m[2]) + 1);
}

function extractDriveFileId(url) {
  const m = String(url || '').match(/[-\w]{25,}/);
  return m ? m[0] : '';
}
