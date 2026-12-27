/**
 * ViewSyncService.gs — Mô hình Bảng tính Google Sheets Cá nhân (Chỉ Đọc) cho từng Nhân viên
 *
 * QUY TRÌNH CHUẨN:
 * 1. Nhân viên mới được thêm vào tab Users (nhập Gmail thật + chọn phòng ban trong group_ids + tích need_sheet_view = TRUE).
 * 2. Chạy "provisionAndSyncAllPersonalSheets()" (hoặc để Trigger tự chạy):
 *    - Tự tạo 1 file Google Sheets riêng đặt trong thư mục "98_Personal_Employee_Sheets".
 *    - Khóa Drive PRIVATE + CHỈ cấp quyền VIEWER (chỉ đọc, không sửa/xóa) cho đúng Gmail nhân viên đó.
 *    - Đổ dữ liệu bằng đúng hàm Zero-Leakage canUserAccessDoc(user, doc):
 *        + Chỉ tài liệu mới nhất (ACTIVE).
 *        + Chỉ tài liệu công khai (PUBLIC) + tài liệu nội bộ đúng phòng ban của nhân viên đó.
 * 3. Khi nhân viên nghỉ việc (đổi status = INACTIVE): tự động thu hồi quyền Viewer ngay lập tức!
 * 4. Khi tài liệu gốc cập nhật (qua Web App hoặc sửa tay trên DB Sheet): tự động đồng bộ lại các file Sheets liên quan!
 */

const PROP_PUBLIC_VIEW_SHEET_ID = 'PUBLIC_VIEW_SHEET_ID';
const PERSONAL_SHEETS_FOLDER_NAME = '98_Personal_Employee_Sheets';

/**
 * CHẠY 1 CLICK: Cấp phát mới & Đồng bộ toàn bộ Personal Sheets cho các nhân viên được tích need_sheet_view = TRUE,
 * đồng thời tự động THU HỒI quyền với các nhân viên đã chuyển sang INACTIVE.
 */
function provisionAndSyncAllPersonalSheets() {
  const ss = getSpreadsheet();
  const usersSheet = ss.getSheetByName(TABS.USERS);
  const userRows = sheetToObjects(TABS.USERS);
  const allDocs = sheetToObjects(TABS.DOCUMENTS);
  const groupMap = getGroupNameMap();
  const containerFolder = getOrCreatePersonalSheetsFolder_();

  let syncedCount = 0;
  let revokedCount = 0;

  userRows.forEach(u => {
    const email = String(u.email || '').trim().toLowerCase();
    const status = String(u.status || '').trim().toUpperCase();
    const needView = toBool(u.need_sheet_view);
    let sheetId = String(u.personal_sheet_id || '').trim();

    // 1. OFFBOARDING TỰ ĐỘNG: Nếu nhân viên đã nghỉ việc (INACTIVE) mà còn file riêng -> thu hồi quyền ngay!
    if (status !== 'ACTIVE') {
      if (sheetId) {
        revokeViewerSafe_(sheetId, email);
        revokedCount++;
        Logger.log('[THU HỒI QUYỀN] Đã cắt quyền xem của ' + email + ' trên file ' + sheetId);
      }
      return;
    }

    if (!needView) return;

    // 2. TẠO MỚI HOẶC ĐỒNG BỘ FILE SHEETS CÁ NHÂN QUA HÀM DÙNG CHUNG
    const userObj = buildUserObject_(u);
    const res = provisionSinglePersonalSheet_(userObj, u._rowIndex, usersSheet, allDocs, groupMap, containerFolder, sheetId);
    syncedCount++;

    Logger.log(
      '[OK] ' + u.full_name + ' (' + email + ') | Nhóm: ' + u.group_ids +
      ' | Tài liệu được xem: ' + res.totalCount + ' (Đọc trước: ' + res.onboardingCount + ')' +
      ' | Link: ' + res.sheetUrl
    );
  });

  invalidateDocsCache();
  Logger.log('=== HOÀN TẤT: Đã đồng bộ ' + syncedCount + ' Personal Sheets | Thu hồi quyền: ' + revokedCount + ' ===');
  return { ok: true, syncedCount: syncedCount, revokedCount: revokedCount };
}

/**
 * Hàm dùng chung tạo mới (nếu chưa có) + khóa quyền Viewer theo Gmail + đổ dữ liệu đúng phòng ban cho 1 nhân viên.
 * Được gọi bởi cả provisionAndSyncAllPersonalSheets() và createNewEmployee() trong UserManagementService.gs!
 */
function provisionSinglePersonalSheet_(userObj, rowIndex, usersSheetParam, allDocsParam, groupMapParam, folderParam, existingSheetId) {
  const ss = getSpreadsheet();
  const usersSheet = usersSheetParam || ss.getSheetByName(TABS.USERS);
  const allDocs = allDocsParam || sheetToObjects(TABS.DOCUMENTS);
  const groupMap = groupMapParam || getGroupNameMap();
  const containerFolder = folderParam || getOrCreatePersonalSheetsFolder_();

  let sheetId = String(existingSheetId || '').trim();
  let personalSs = null;

  if (sheetId) {
    try {
      personalSs = SpreadsheetApp.openById(sheetId);
    } catch (e) {
      personalSs = null;
    }
  }

  if (!personalSs) {
    const fileTitle = '[CHỈ XEM] BlueDocument - ' + userObj.full_name + ' (' + userObj.email + ')';
    personalSs = SpreadsheetApp.create(fileTitle);
    sheetId = personalSs.getId();
    const file = DriveApp.getFileById(sheetId);
    file.moveTo(containerFolder);

    // KHÓA BẢO MẬT DRIVE: Tắt link công khai + chỉ cấp quyền CHỈ XEM (Viewer) cho đúng Gmail nhân viên
    file.setSharing(DriveApp.Access.PRIVATE, DriveApp.Permission.NONE);
    file.setShareableByEditors(false);
    grantViewerIfRealEmail_(file, userObj.email);
    sendPersonalSheetWelcomeEmail_(userObj, personalSs.getUrl());

    if (rowIndex) {
      usersSheet.getRange(rowIndex, 9).setValue(sheetId);
      usersSheet.getRange(rowIndex, 10).setValue(personalSs.getUrl());
    }
    logActivity('system', 'PROVISION_PERSONAL_SHEET', userObj.email + ' -> ' + sheetId, 1);
  }

  const stats = syncPersonalSheetForUser_(userObj, personalSs, allDocs, groupMap);
  return {
    sheetId: sheetId,
    sheetUrl: personalSs.getUrl(),
    totalCount: stats.totalCount,
    onboardingCount: stats.onboardingCount,
  };
}

/**
 * Đồng bộ có chọn lọc khi 1 tài liệu thay đổi trên Web App:
 * Chỉ cập nhật Personal Sheets của những nhân viên đang ACTIVE, đã có file riêng VÀ có quyền xem tài liệu đó.
 */
function syncAffectedPersonalSheets_(visibilityScope, allowedGroupId) {
  const userRows = sheetToObjects(TABS.USERS);
  const allDocs = sheetToObjects(TABS.DOCUMENTS);
  const groupMap = getGroupNameMap();
  const scope = String(visibilityScope || 'PUBLIC').trim().toUpperCase();
  const groupId = String(allowedGroupId || 'GRP_ALL').trim();

  userRows.forEach(u => {
    const sheetId = String(u.personal_sheet_id || '').trim();
    if (!sheetId || String(u.status || '').toUpperCase() !== 'ACTIVE') return;

    const userObj = buildUserObject_(u);
    const isAffected = (scope === 'PUBLIC') || (userObj.group_ids.indexOf(groupId) !== -1);
    if (!isAffected) return;

    try {
      const personalSs = SpreadsheetApp.openById(sheetId);
      syncPersonalSheetForUser_(userObj, personalSs, allDocs, groupMap);
    } catch (e) {
      Logger.log('Sync personal sheet error (' + userObj.email + '): ' + e.toString());
    }
  });
}

/**
 * Đổ dữ liệu Zero-Leakage vào 1 file Google Sheets cá nhân của đúng nhân viên đó
 */
function syncPersonalSheetForUser_(userObj, personalSs, allDocs, groupMap) {
  // Dùng đúng hàm canUserAccessDoc() của AuthService.gs -> đảm bảo Zero-Leakage tuyệt đối!
  const visibleDocs = allDocs.filter(d => canUserAccessDoc(userObj, d));
  const onboardingDocs = visibleDocs
    .filter(d => toBool(d.is_onboarding))
    .sort((a, b) => Number(a.onboarding_order || 99) - Number(b.onboarding_order || 99));

  const groupLabels = userObj.group_ids
    .filter(g => g !== 'GRP_ALL')
    .map(g => groupMap[g] || g)
    .join(', ') || 'Toàn tổ chức';

  const nowStr = formatDateTime(new Date());

  renderFriendlyTab_(
    personalSs,
    'Tra_Cuu_Quy_Trinh',
    'BLUEDOCUMENT CÁ NHÂN: ' + userObj.full_name.toUpperCase() + ' (' + groupLabels + ') — Cập nhật: ' + nowStr,
    'Trang CHỈ ĐỌC dành riêng cho ' + userObj.email + ' • Nhấn Ctrl + F để tìm nhanh • Bấm "📄 MỞ TÀI LIỆU" để mở bản mới nhất.',
    visibleDocs,
    groupMap
  );

  renderFriendlyTab_(
    personalSs,
    'Can_Doc_Truoc',
    'TÀI LIỆU CẦN ĐỌC TRƯỚC — ' + userObj.full_name.toUpperCase() + ' (Cập nhật: ' + nowStr + ')',
    'Các quy trình cốt lõi của tổ chức và đúng nhóm/dự án bạn tham gia (' + groupLabels + ').',
    onboardingDocs,
    groupMap
  );

  ['Sheet1', 'Trang tính1'].forEach(defaultName => {
    const s = personalSs.getSheetByName(defaultName);
    if (s && personalSs.getSheets().length > 1) {
      personalSs.deleteSheet(s);
    }
  });

  return { totalCount: visibleDocs.length, onboardingCount: onboardingDocs.length };
}

/**
 * CHẠY 1 LẦN: Gắn Trigger onEdit lên file Google Sheets DB gốc.
 * Hễ Admin sửa trực tiếp tab Documents hoặc Users -> tự xóa cache Web App & đồng bộ lại Personal Sheets ngay!
 */
function installDbAutoSyncTrigger() {
  const ss = getSpreadsheet();
  ScriptApp.getProjectTriggers().forEach(t => {
    if (t.getHandlerFunction() === 'onAdminEditDbSheet') {
      ScriptApp.deleteTrigger(t);
    }
  });
  ScriptApp.newTrigger('onAdminEditDbSheet')
    .forSpreadsheet(ss)
    .onEdit()
    .create();
  Logger.log('Đã gắn Trigger onAdminEditDbSheet: mọi chỉnh sửa trên DB gốc sẽ tự động đồng bộ!');
}

function onAdminEditDbSheet(e) {
  if (!e || !e.range) return;
  const sheetName = e.range.getSheet().getName();
  if (sheetName !== TABS.DOCUMENTS && sheetName !== TABS.USERS) return;

  invalidateDocsCache();
  try {
    syncSeniorViewSheet();
    provisionAndSyncAllPersonalSheets();
  } catch (err) {
    Logger.log('AutoSync onEdit error: ' + err.toString());
  }
}

/* ======================== BẢNG TÍNH CHUNG TOÀN TỔ CHỨC (PUBLIC VIEW) ======================== */

function createAndSyncSeniorViewSheet() {
  const props = PropertiesService.getScriptProperties();
  let viewId = props.getProperty(PROP_PUBLIC_VIEW_SHEET_ID);
  let viewSs = null;

  if (viewId) {
    try { viewSs = SpreadsheetApp.openById(viewId); } catch (e) { viewSs = null; }
  }

  if (!viewSs) {
    viewSs = SpreadsheetApp.create('[CHỈ XEM] BlueDocument Toàn Tổ Chức');
    viewId = viewSs.getId();
    props.setProperty(PROP_PUBLIC_VIEW_SHEET_ID, viewId);
    try {
      const groups = sheetToObjects(TABS.GROUPS);
      const pubGroup = groups.find(g => String(g.group_id) === 'GRP_ALL');
      if (pubGroup && pubGroup.drive_folder_id) {
        DriveApp.getFileById(viewId).moveTo(DriveApp.getFolderById(String(pubGroup.drive_folder_id)));
      }
    } catch (e) {}
  }

  const res = syncSeniorViewSheet();
  Logger.log('=== FILE SHEETS CHUNG TOÀN TỔ CHỨC (PUBLIC) ===');
  Logger.log('Link chia sẻ (VIEWER): ' + viewSs.getUrl());
  return { ok: true, url: viewSs.getUrl(), publicCount: res.publicCount, onboardingCount: res.onboardingCount };
}

function syncSeniorViewSheet() {
  const props = PropertiesService.getScriptProperties();
  const viewId = props.getProperty(PROP_PUBLIC_VIEW_SHEET_ID);
  if (!viewId) return { skipped: true, publicCount: 0, onboardingCount: 0 };

  let viewSs;
  try { viewSs = SpreadsheetApp.openById(viewId); } catch (e) { return { skipped: true, publicCount: 0, onboardingCount: 0 }; }

  const allDocs = sheetToObjects(TABS.DOCUMENTS);
  const groupMap = getGroupNameMap();
  const publicDocs = allDocs.filter(d =>
    String(d.status || '').trim().toUpperCase() === 'ACTIVE' &&
    String(d.visibility_scope || '').trim().toUpperCase() === 'PUBLIC'
  );
  const onboardingDocs = publicDocs
    .filter(d => toBool(d.is_onboarding))
    .sort((a, b) => Number(a.onboarding_order || 99) - Number(b.onboarding_order || 99));

  const nowStr = formatDateTime(new Date());
  renderFriendlyTab_(
    viewSs, 'Tra_Cuu_Quy_Trinh',
    'BLUEDOCUMENT TOÀN TỔ CHỨC (Cập nhật: ' + nowStr + ')',
    'Nhấn Ctrl + F để tìm nhanh • Bấm "📄 MỞ TÀI LIỆU" để mở bản mới nhất.',
    publicDocs, groupMap
  );
  renderFriendlyTab_(
    viewSs, 'Can_Doc_Truoc',
    'TÀI LIỆU CỐT LÕI CẦN ĐỌC TRƯỚC (Cập nhật: ' + nowStr + ')',
    'Danh sách chính sách & quy trình quan trọng nhất toàn tổ chức.',
    onboardingDocs, groupMap
  );
  ['Sheet1', 'Trang tính1'].forEach(n => {
    const s = viewSs.getSheetByName(n);
    if (s && viewSs.getSheets().length > 1) viewSs.deleteSheet(s);
  });

  return { ok: true, publicCount: publicDocs.length, onboardingCount: onboardingDocs.length };
}

/* ======================== HELPERS NỘI BỘ (ẨN KHỎI DROPDOWN RUN) ======================== */

function buildUserObject_(u) {
  return {
    user_id: String(u.user_id || ''),
    email: String(u.email || '').trim().toLowerCase(),
    full_name: String(u.full_name || ''),
    title: String(u.title || ''),
    role: String(u.role || 'STAFF').trim().toUpperCase(),
    group_ids: String(u.group_ids || '').split(',').map(g => g.trim()).filter(Boolean),
    status: String(u.status || '').trim().toUpperCase(),
  };
}

function getOrCreatePersonalSheetsFolder_() {
  const rootName = 'BlueDragon_KnowledgeHub_Demo_Docs';
  const rootIt = DriveApp.getFoldersByName(rootName);
  const rootFolder = rootIt.hasNext() ? rootIt.next() : DriveApp.createFolder(rootName);
  const subIt = rootFolder.getFoldersByName(PERSONAL_SHEETS_FOLDER_NAME);
  return subIt.hasNext() ? subIt.next() : rootFolder.createFolder(PERSONAL_SHEETS_FOLDER_NAME);
}

function grantViewerIfRealEmail_(file, email) {
  // Email giả @demo.org không tồn tại trên Google -> bỏ qua addViewer để không văng lỗi khi test mẫu
  if (!email || email.endsWith('@demo.org')) {
    Logger.log('   (Email mẫu ' + email + ': bỏ qua addViewer. Thay bằng Gmail thật để cấp quyền Viewer tự động!)');
    return;
  }
  try {
    file.addViewer(email);
    Logger.log('   -> Đã cấp quyền CHỈ XEM (Viewer) trên Drive cho Gmail: ' + email);
  } catch (e) {
    Logger.log('   -> Không thể cấp quyền Viewer cho ' + email + ': ' + e.toString());
  }
}

function sendPersonalSheetWelcomeEmail_(userObj, sheetUrl) {
  const email = String((userObj && userObj.email) || '').trim().toLowerCase();
  if (!email || email.endsWith('@demo.org') || !sheetUrl) return;
  try {
    const fullName = String((userObj && userObj.full_name) || email);
    const subject = '[BlueDocument] Bảng tính tra cứu quy trình cá nhân của bạn đã sẵn sàng';
    const plainBody = [
      'Xin chào ' + fullName + ',',
      '',
      'Hệ thống BlueDocument đã tạo sẵn bảng tính Google Sheets tra cứu quy trình & chính sách dành riêng cho bạn (chế độ chỉ đọc, luôn tự động cập nhật bản mới nhất).',
      '',
      'Mở bảng tính tại đây: ' + sheetUrl,
      '',
      'Mẹo sử dụng: Bạn có thể bấm biểu tượng Ngôi sao (Bookmark) trên trình duyệt hoặc tìm file "[CHỈ XEM] BlueDocument" trong Google Drive -> mục "Được chia sẻ với tôi".',
    ].join('\n');

    const htmlBody =
      '<div style="font-family:Arial,sans-serif;max-width:600px;border:1px solid #cbd5e1;border-radius:10px;overflow:hidden;">' +
        '<div style="background:#0f4c81;color:#fff;padding:16px 20px;font-size:16px;font-weight:700;">📄 BlueDocument — Bảng tính tra cứu cá nhân</div>' +
        '<div style="padding:18px 20px;color:#1e293b;font-size:14px;line-height:1.6;">' +
          '<p style="margin:0 0 12px;">Xin chào <strong>' + fullName + '</strong>,</p>' +
          '<p style="margin:0 0 14px;">Hệ thống đã tạo riêng cho bạn bảng tính Google Sheets tra cứu các quy trình &amp; chính sách mới nhất đúng theo phòng ban của bạn.</p>' +
          '<p style="margin:0 0 16px;"><a href="' + sheetUrl + '" style="display:inline-block;background:#0f4c81;color:#fff;text-decoration:none;padding:10px 18px;border-radius:8px;font-weight:700;">📊 MỞ BẢNG TÍNH BLUEDOCUMENT CÁ NHÂN</a></p>' +
          '<p style="margin:0;font-size:12.5px;color:#64748b;">Mẹo: Bạn có thể lưu dấu trang (Bookmark) link này hoặc mở trong <strong>Google Drive → Được chia sẻ với tôi</strong>.</p>' +
        '</div>' +
      '</div>';

    MailApp.sendEmail({ to: email, subject: subject, body: plainBody, htmlBody: htmlBody });
    logActivity('system', 'PERSONAL_SHEET_EMAIL_SENT', email, 1);
  } catch (e) {
    Logger.log('Welcome email skipped for ' + email + ': ' + e.toString());
  }
}

function revokeViewerSafe_(sheetId, email) {
  if (!sheetId || !email || email.endsWith('@demo.org')) return;
  try {
    DriveApp.getFileById(sheetId).removeViewer(email);
  } catch (e) {}
}

/**
 * TỰ ĐỘNG ĐỒNG BỘ QUYỀN MỞ FILE GOOGLE DRIVE (Lớp bảo vệ thứ 2) CHO 1 NHÂN VIÊN (Gmail thật)
 * - Nếu ACTIVE: Cấp quyền VIEWER cho thư mục GRP_ALL + các thư mục phòng ban trong allowedGroupIds;
 *               đồng thời GỠ quyền khỏi các thư mục phòng ban không còn thuộc về user (khi chuyển phòng!).
 * - Nếu INACTIVE (Offboard): Gỡ quyền VIEWER khỏi TẤT CẢ các thư mục trong tab Groups!
 */
function syncDriveFolderAccessForUser_(email, allowedGroupIds, isActive) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  if (!cleanEmail || cleanEmail.endsWith('@demo.org')) return { skipped: true };

  // Không tự removeViewer chính tài khoản Owner đang chạy script
  let ownerEmail = '';
  try { ownerEmail = String(Session.getEffectiveUser().getEmail() || '').trim().toLowerCase(); } catch (e) {}
  if (ownerEmail && cleanEmail === ownerEmail) return { skipped: 'owner' };

  const groups = sheetToObjects(TABS.GROUPS);
  const allowedSet = isActive ? (allowedGroupIds || []).map(g => String(g).trim()) : [];
  let granted = 0;
  let revoked = 0;

  groups.forEach(g => {
    const gid = String(g.group_id || '').trim();
    const folderId = String(g.drive_folder_id || '').trim();
    if (!folderId) return;

    try {
      const folder = DriveApp.getFolderById(folderId);
      const shouldHave = isActive && (gid === 'GRP_ALL' || allowedSet.indexOf(gid) !== -1);
      if (shouldHave) {
        folder.addViewer(cleanEmail);
        granted++;
      } else {
        folder.removeViewer(cleanEmail);
        revoked++;
      }
    } catch (e) {
      Logger.log('Drive folder perm warn (' + gid + ' / ' + cleanEmail + '): ' + e.toString());
    }
  });

  logActivity('drive_perm_sync', isActive ? 'DRIVE_GRANT_SYNC' : 'DRIVE_REVOKE_ALL', cleanEmail + ' (+' + granted + '/-' + revoked + ')', granted);
  return { ok: true, granted: granted, revoked: revoked };
}

/**
 * CHẠY 1 CLICK TRONG APPS SCRIPT EDITOR: Đồng bộ lại quyền mở thư mục Google Drive
 * cho TOÀN BỘ nhân sự dùng Gmail thật đang có trong tab Users!
 */
function syncAllDriveFolderPermissions() {
  const users = sheetToObjects(TABS.USERS);
  let count = 0;
  users.forEach(u => {
    const email = String(u.email || '').trim().toLowerCase();
    if (!email || email.endsWith('@demo.org')) return;
    const isActive = String(u.status || '').trim().toUpperCase() === 'ACTIVE';
    const gids = String(u.group_ids || '').split(',').map(x => x.trim()).filter(Boolean);
    syncDriveFolderAccessForUser_(email, gids, isActive);
    count++;
  });
  Logger.log('Đã đồng bộ quyền thư mục Google Drive cho ' + count + ' tài khoản Gmail thật!');
  return { ok: true, syncedUsers: count };
}

function renderFriendlyTab_(ss, tabName, bannerTitle, tipText, docs, groupMap) {
  let sheet = ss.getSheetByName(tabName);
  if (!sheet) {
    sheet = ss.insertSheet(tabName);
  } else {
    if (sheet.getFilter()) sheet.getFilter().remove();
    sheet.clear();
  }

  const colCount = 9;
  const headers = [
    'STT', 'Phạm vi', 'Danh mục', 'Tên quy trình / Chính sách', 'Tóm tắt nhanh',
    'Phiên bản', 'Mở tài liệu (Bấm vào đây)', 'Ngày cập nhật', 'Người phụ trách'
  ];

  sheet.getRange(1, 1, 1, colCount).merge()
    .setValue(bannerTitle)
    .setBackground('#0F4C81').setFontColor('#FFFFFF').setFontWeight('bold').setFontSize(13)
    .setVerticalAlignment('middle');
  sheet.setRowHeight(1, 42);

  sheet.getRange(2, 1, 1, colCount).merge()
    .setValue(tipText)
    .setBackground('#EFF6FF').setFontColor('#1E3A8A').setFontSize(11)
    .setVerticalAlignment('middle');
  sheet.setRowHeight(2, 30);

  sheet.getRange(3, 1, 1, colCount)
    .setValues([headers])
    .setBackground('#1E293B').setFontColor('#FFFFFF').setFontWeight('bold').setFontSize(12)
    .setVerticalAlignment('middle');
  sheet.setRowHeight(3, 34);

  if (docs.length > 0) {
    // Đọc thêm Doc_Versions để fallback nếu cột file_url trên Documents bị trống nhưng bản mới nhất đã có link
    let latestVersionUrlMap = {};
    try {
      const vers = sheetToObjects(TABS.VERSIONS);
      vers.forEach(v => {
        if (toBool(v.is_latest) && String(v.file_url || '').trim()) {
          latestVersionUrlMap[String(v.doc_id)] = String(v.file_url).trim();
        }
      });
    } catch (e) {}

    const linkUrls = [];
    const rows = docs.map((d, idx) => {
      let safeUrl = String(d.file_url || '').trim();
      if (!safeUrl && String(d.drive_file_id || '').trim()) {
        safeUrl = 'https://drive.google.com/file/d/' + String(d.drive_file_id).trim() + '/view';
      }
      if (!safeUrl && latestVersionUrlMap[String(d.doc_id)]) {
        safeUrl = latestVersionUrlMap[String(d.doc_id)];
      }
      if (safeUrl && !/^https?:\/\//i.test(safeUrl)) {
        safeUrl = 'https://' + safeUrl;
      }
      linkUrls.push(safeUrl);

      const isPrivate = String(d.visibility_scope || '').toUpperCase() === 'GROUP_ONLY';
      const scopeLabel = isPrivate
        ? '🔒 Nội bộ: ' + ((groupMap && groupMap[String(d.allowed_group_id)]) || d.allowed_group_id)
        : '🌐 Toàn tổ chức';

      return [
        idx + 1,
        scopeLabel,
        String(d.category || ''),
        String(d.title || ''),
        String(d.summary || ''),
        '✓ ' + String(d.current_version || 'v1.0'),
        safeUrl ? '📄 MỞ TÀI LIỆU' : '(Chưa gắn link)',
        String(d.last_updated_at || '').slice(0, 10),
        String(d.owner_email || ''),
      ];
    });

    sheet.getRange(4, 1, rows.length, colCount)
      .setValues(rows).setFontSize(12).setVerticalAlignment('middle').setWrap(true);

    // Gắn siêu liên kết bằng RichTextValue (hoạt động ổn định 100% ở cả Locale Tiếng Việt & Tiếng Anh, không lỗi công thức!)
    const richLinks = linkUrls.map(url => {
      const builder = SpreadsheetApp.newRichTextValue();
      if (url) {
        builder.setText('📄 MỞ TÀI LIỆU').setLinkUrl(url);
      } else {
        builder.setText('(Chưa gắn link)');
      }
      return [builder.build()];
    });
    sheet.getRange(4, 7, rows.length, 1).setRichTextValues(richLinks);

    sheet.getRange(4, 1, rows.length, 1).setHorizontalAlignment('center');
    sheet.getRange(4, 4, rows.length, 1).setFontWeight('bold').setFontColor('#0F172A');
    sheet.getRange(4, 6, rows.length, 1)
      .setHorizontalAlignment('center').setBackground('#DCFCE7').setFontColor('#166534').setFontWeight('bold');
    sheet.getRange(4, 7, rows.length, 1)
      .setHorizontalAlignment('center').setFontWeight('bold').setFontColor('#0F4C81');
    sheet.getRange(4, 8, rows.length, 1).setHorizontalAlignment('center');

    for (let i = 0; i < rows.length; i++) {
      const r = 4 + i;
      sheet.setRowHeight(r, 38);
      if (String(docs[i].visibility_scope || '').toUpperCase() === 'GROUP_ONLY') {
        sheet.getRange(r, 2).setBackground('#EDE9FE').setFontColor('#5B21B6').setFontWeight('bold');
      }
      if (i % 2 === 1) {
        sheet.getRange(r, 3, 1, 3).setBackground('#F8FAFC');
        sheet.getRange(r, 7, 1, 3).setBackground('#F8FAFC');
      }
    }

    sheet.getRange(3, 1, rows.length + 1, colCount).createFilter();
  }

  const widths = [52, 200, 130, 300, 330, 105, 170, 120, 175];
  widths.forEach((w, idx) => sheet.setColumnWidth(idx + 1, w));
  sheet.setFrozenRows(3);
}
