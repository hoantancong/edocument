/**
 * AuthService.gs — Xác thực danh tính & Phân quyền Zero-Leakage RBAC tại Server
 * Nguyên tắc:
 * 1. Ở chế độ Production (DEMO_MODE = false), danh tính LUÔN lấy từ Session.getActiveUser().getEmail().
 *    Mọi tham số demoEmail từ client đều bị bỏ qua hoàn toàn.
 * 2. Lọc quyền canUserAccessDoc() thực hiện 100% ở phía server trước khi trả dữ liệu.
 */

function resolveCurrentUser(demoEmail) {
  const cfg = getAppConfig();
  let email = '';

  if (cfg.demoMode) {
    // Chỉ cho phép chuyển vai mẫu trong chế độ Demo/Test nộp bài
    email = String(demoEmail || 'mai@demo.org').trim().toLowerCase();
  } else {
    // Production: Bắt buộc dùng Google Workspace SSO, không nhận email từ client
    email = String(Session.getActiveUser().getEmail() || '').trim().toLowerCase();
  }

  if (!email) {
    return null;
  }

  const users = getCachedBundle().users;
  let found = users.find(u => String(u.email || '').trim().toLowerCase() === email);

  // Tự phục hồi trong DEMO_MODE: nếu email mặc định (mai@demo.org) đã được đổi sang Gmail thật,
  // tự động chọn nhân sự ACTIVE đầu tiên trong tab Users thay vì báo lỗi trắng trang.
  if (!found && cfg.demoMode) {
    found = users.find(u => String(u.status || '').trim().toUpperCase() === 'ACTIVE');
    if (found) {
      email = String(found.email || '').trim().toLowerCase();
    }
  }

  if (!found) {
    return null;
  }

  const status = String(found.status || '').trim().toUpperCase();
  if (status !== 'ACTIVE') {
    // Tài khoản đã nghỉ việc / INACTIVE -> chặn ngay lập tức
    logActivity(email, 'ACCESS_DENIED_INACTIVE', 'Tài khoản không hoạt động', 0);
    return null;
  }

  const groupIds = String(found.group_ids || '')
    .split(',')
    .map(g => g.trim())
    .filter(Boolean);

  return {
    user_id: String(found.user_id || ''),
    email: email,
    full_name: String(found.full_name || email),
    title: String(found.title || ''),
    role: String(found.role || 'STAFF').trim().toUpperCase(),
    group_ids: groupIds,
    status: status,
  };
}

/**
 * Kiểm tra quyền XEM tài liệu (Zero-Leakage Filter)
 */
function canUserAccessDoc(user, doc) {
  if (!user || user.status !== 'ACTIVE') return false;
  if (!doc) return false;

  const docStatus = String(doc.status || '').trim().toUpperCase();
  if (docStatus === 'ARCHIVED') return false;

  const scope = String(doc.visibility_scope || '').trim().toUpperCase();
  if (scope === 'PUBLIC') return true;

  if (scope === 'GROUP_ONLY') {
    const allowedGroup = String(doc.allowed_group_id || '').trim();
    return allowedGroup !== '' && user.group_ids.indexOf(allowedGroup) !== -1;
  }

  return false;
}

/**
 * Kiểm tra quyền TẠO / CẬP NHẬT tài liệu (RBAC + Group Scope)
 */
function canUserEditDoc(user, visibilityScope, allowedGroupId) {
  if (!user || user.status !== 'ACTIVE') return false;
  if (user.role === 'ADMIN') return true;

  const scope = String(visibilityScope || 'PUBLIC').trim().toUpperCase();
  const groupId = String(allowedGroupId || 'GRP_ALL').trim();

  if (user.role === 'EDITOR') {
    // Chị Lan (Hành chính) / Chị Hà (HR): sửa được tài liệu PUBLIC hoặc thuộc nhóm mình
    if (scope === 'PUBLIC') return true;
    return user.group_ids.indexOf(groupId) !== -1;
  }

  if (user.role === 'LEAD') {
    // Anh Nam / Anh Đức: chỉ sửa được tài liệu thuộc phòng/dự án mình phụ trách
    if (scope === 'GROUP_ONLY') {
      return user.group_ids.indexOf(groupId) !== -1;
    }
    return false;
  }

  return false;
}

/**
 * Kiểm tra quyền GHIM Onboarding (Anh Nam, Editor, Admin)
 */
function canUserPinOnboarding(user, doc) {
  if (!user || !doc) return false;
  if (!canUserAccessDoc(user, doc)) return false;
  if (user.role === 'ADMIN' || user.role === 'EDITOR') return true;
  if (user.role === 'LEAD') {
    return String(doc.visibility_scope).toUpperCase() === 'GROUP_ONLY' &&
           user.group_ids.indexOf(String(doc.allowed_group_id)) !== -1;
  }
  return false;
}

/**
 * Danh sách vai mẫu trả về cho thanh chuyển nhanh (CHỈ hoạt động khi DEMO_MODE = true)
 */
function getDemoPersonasList() {
  const cfg = getAppConfig();
  if (!cfg.demoMode) return [];
  const users = getCachedBundle().users;
  return users
    .filter(u => String(u.status || '').toUpperCase() === 'ACTIVE')
    .map(u => ({
      email: String(u.email),
      full_name: String(u.full_name),
      role: String(u.role),
      title: String(u.title),
    }));
}

function logActivity(userEmail, action, detail, resultCount) {
  try {
    const sheet = getSheetByNameStrict(TABS.LOGS);
    sheet.appendRow([
      formatDateTime(new Date()),
      String(userEmail || 'anonymous'),
      String(action || ''),
      String(detail || '').slice(0, 300),
      typeof resultCount === 'number' ? resultCount : 0,
    ]);
  } catch (e) {
    Logger.log('Log error: ' + e.toString());
  }
}
