/**
 * UserManagementService.gs — Quy trình Tạo mới Tài khoản Nhân sự cho Phòng Hành chính / Nhân sự
 *
 * TÍNH NĂNG:
 * 1. Phân quyền chặt: Chỉ ADMIN hoặc EDITOR (Hành chính/HR) mới được tạo nhân sự mới.
 * 2. Chống leo thang đặc quyền: EDITOR không thể tự tạo tài khoản ADMIN.
 * 3. Kiểm tra trùng lặp 2 lớp (LockService bảo vệ đồng thời):
 *    - Lớp 1 (Chặn cứng): Trùng Email (bất kể ACTIVE hay INACTIVE).
 *    - Lớp 2 (Cảnh báo xác nhận): Trùng Họ tên tiếng Việt không dấu (tránh tạo 1 người 2 email).
 * 4. Tự sinh mã NV (U021...), lưu tab Users, tự tạo Personal Google Sheet Chỉ Đọc theo đúng phòng ban,
 *    gửi Email chào mừng (nếu là Gmail thật) và ghi sự kiện USER_ONBOARDED vào Event_Outbox (cho n8n).
 */

function canUserManageStaff(user) {
  if (!user || user.status !== 'ACTIVE') return false;
  return user.role === 'ADMIN' || user.role === 'EDITOR';
}

function createNewEmployee(payload, demoEmail) {
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);

  try {
    const actor = resolveCurrentUser(demoEmail);
    if (!canUserManageStaff(actor)) {
      logActivity(actor ? actor.email : 'anonymous', 'ACCESS_DENIED_USER_CREATE', String(payload && payload.email || ''), 0);
      return { ok: false, error: 'FORBIDDEN', message: 'Bạn không có quyền tạo tài khoản nhân sự mới.' };
    }

    const fullName = String(payload.full_name || '').replace(/\s+/g, ' ').trim();
    const email = String(payload.email || '').trim().toLowerCase();
    const title = String(payload.title || '').trim();
    const role = String(payload.role || 'STAFF').trim().toUpperCase();
    const needSheetView = payload.need_sheet_view !== false;
    const sendWelcomeEmail = Boolean(payload.send_welcome_email);
    const confirmSameName = Boolean(payload.confirm_same_name);

    // 1. Validate dữ liệu cơ bản
    if (!fullName || fullName.length < 2) {
      return { ok: false, error: 'INVALID_INPUT', message: 'Vui lòng nhập đầy đủ Họ và tên nhân sự.' };
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return { ok: false, error: 'INVALID_EMAIL', message: 'Địa chỉ Email không đúng định dạng (VD: ten.nhanvien@gmail.com).' };
    }
    if (['STAFF', 'LEAD', 'EDITOR', 'ADMIN'].indexOf(role) === -1) {
      return { ok: false, error: 'INVALID_ROLE', message: 'Vai trò không hợp lệ.' };
    }
    if (role === 'ADMIN' && actor.role !== 'ADMIN') {
      return { ok: false, error: 'FORBIDDEN_ROLE', message: 'Chỉ tài khoản ADMIN mới được phép cấp vai trò ADMIN.' };
    }

    // Kiểm tra danh sách phòng ban hợp lệ từ tab Groups
    const validGroups = sheetToObjects(TABS.GROUPS).map(g => String(g.group_id));
    const selectedGroups = Array.isArray(payload.group_ids)
      ? payload.group_ids.map(g => String(g).trim()).filter(g => g && validGroups.indexOf(g) !== -1)
      : [];

    const finalGroups = ['GRP_ALL'];
    selectedGroups.forEach(g => {
      if (finalGroups.indexOf(g) === -1) finalGroups.push(g);
    });
    const groupIdsStr = finalGroups.join(',');

    // 2. KIỂM TRA TRÙNG LẶP THÔNG TIN (đọc trực tiếp từ Sheet mới nhất bên trong LockService)
    const usersSheet = getSheetByNameStrict(TABS.USERS);
    const existingUsers = sheetToObjects(TABS.USERS);

    // 2A. Chặn cứng trùng Email
    const dupEmail = existingUsers.find(u => String(u.email || '').trim().toLowerCase() === email);
    if (dupEmail) {
      logActivity(actor.email, 'CREATE_EMPLOYEE_DUP_EMAIL', email, 0);
      return {
        ok: false,
        error: 'DUPLICATE_EMAIL',
        message: 'Email "' + email + '" đã tồn tại trên hệ thống (Mã NV: ' + dupEmail.user_id + ' — ' +
                 dupEmail.full_name + ', Trạng thái: ' + dupEmail.status + '). Không thể tạo trùng!',
      };
    }

    // 2B. Cảnh báo trùng Họ tên (so sánh không dấu) nếu chưa xác nhận
    const normNewName = normalizeVietnamese(fullName);
    const dupName = existingUsers.find(u => normalizeVietnamese(u.full_name) === normNewName);
    if (dupName && !confirmSameName) {
      return {
        ok: false,
        error: 'DUPLICATE_NAME_WARNING',
        message: 'Đã có nhân sự trùng họ tên "' + dupName.full_name + '" (' + dupName.email + ' — Mã ' + dupName.user_id +
                 '). Nếu đây là người khác trùng tên, hãy bấm "Xác nhận vẫn tạo".',
      };
    }

    // 3. Tự sinh mã nhân viên tiếp theo (U021, U022...)
    const nextUserId = generateNextUserId_(existingUsers);

    // 4. Ghi nhân viên mới vào tab Users
    usersSheet.appendRow([
      nextUserId,
      email,
      fullName,
      title || 'Nhân viên',
      role,
      groupIdsStr,
      'ACTIVE',
      needSheetView,
      '',
      '',
    ]);
    const newRowIndex = usersSheet.getLastRow();

    const newUserObj = {
      user_id: nextUserId,
      email: email,
      full_name: fullName,
      title: title || 'Nhân viên',
      role: role,
      group_ids: finalGroups,
      status: 'ACTIVE',
    };

    // 5. Tự động cấp quyền mở thư mục Google Drive đúng phòng ban & tạo Personal Google Sheet
    try { syncDriveFolderAccessForUser_(email, finalGroups, true); } catch (e) {}
    let sheetResult = { sheetId: '', sheetUrl: '', totalCount: 0, onboardingCount: 0 };
    if (needSheetView) {
      sheetResult = provisionSinglePersonalSheet_(newUserObj, newRowIndex, usersSheet);
    }

    // 6. Gửi Email chào mừng (nếu bật và là Gmail thật)
    let emailSent = false;
    if (sendWelcomeEmail && !email.endsWith('@demo.org')) {
      try {
        MailApp.sendEmail({
          to: email,
          subject: '[Chào mừng] Tài khoản & Kho Quy trình Cá nhân của ' + fullName,
          body: 'Chào ' + fullName + ',\n\n' +
                'Phòng Hành chính vừa tạo tài khoản Kho Quy trình Nội bộ cho bạn:\n' +
                '- Mã nhân viên: ' + nextUserId + '\n' +
                '- Email đăng nhập: ' + email + '\n' +
                '- Nhóm/Phòng ban: ' + groupIdsStr + '\n' +
                (sheetResult.sheetUrl ? '- Bảng tính Google Sheets tra cứu cá nhân (Chỉ đọc): ' + sheetResult.sheetUrl + '\n' : '') +
                '\nBạn hãy đăng nhập bằng đúng Gmail trên để tra cứu các quy trình mới nhất nhé!',
        });
        emailSent = true;
      } catch (e) {
        Logger.log('Welcome email error: ' + e.toString());
      }
    }

    invalidateDocsCache();
    logActivity(actor.email, 'CREATE_EMPLOYEE', nextUserId + ' | ' + email + ' | ' + groupIdsStr, 1);

    // Đẩy sự kiện USER_ONBOARDED sang Event_Outbox (sẵn sàng cho n8n Phase 2)
    dispatchEvent('USER_ONBOARDED', {
      user_id: nextUserId,
      email: email,
      full_name: fullName,
      role: role,
      group_ids: finalGroups,
      personal_sheet_url: sheetResult.sheetUrl,
      created_by: actor.email,
    });

    return {
      ok: true,
      user_id: nextUserId,
      email: email,
      full_name: fullName,
      personal_sheet_url: sheetResult.sheetUrl,
      visible_doc_count: sheetResult.totalCount,
      email_sent: emailSent,
      message: 'Đã tạo thành công nhân sự ' + fullName + ' (' + nextUserId + ')' +
               (sheetResult.sheetUrl ? ' và cấp phát Bảng tính cá nhân (' + sheetResult.totalCount + ' tài liệu)!' : '!'),
    };
  } finally {
    lock.releaseLock();
  }
}

function generateNextUserId_(existingUsers) {
  let maxNum = 0;
  existingUsers.forEach(u => {
    const m = String(u.user_id || '').match(/^U(\d+)$/i);
    if (m) {
      const n = Number(m[1]);
      if (n > maxNum) maxNum = n;
    }
  });
  const next = maxNum + 1;
  return 'U' + (next < 10 ? '00' : (next < 100 ? '0' : '')) + next;
}
