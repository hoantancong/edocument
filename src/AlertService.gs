/**
 * AlertService.gs — Hệ thống Cảnh báo Email P0 Khẩn cấp & Kiểm tra sức khỏe định kỳ (BlueDocument)
 *
 * CẤU HÌNH TRONG SCRIPT PROPERTIES:
 * - ALERT_EMAILS           : Danh sách email nhận cảnh báo, cách nhau bởi dấu phẩy (VD: it@bluedragon.org,admin@bluedragon.org)
 * - ALERT_COOLDOWN_MINUTES : (Tùy chọn, mặc định 15) Thời gian chống gửi trùng cùng 1 mã lỗi để tránh spam hộp thư.
 *
 * CÁCH DÙNG:
 * 1. Chạy hàm testP0AlertEmail() trong Apps Script Editor để xác nhận quyền gửi mail & kiểm tra hộp thư.
 * 2. (Khuyên dùng) Cài Trigger chạy hàm runP0SystemHealthCheck() mỗi 15 hoặc 30 phút để tự giám sát DB.
 */

function sendP0AlertEmail(alertKey, title, details, forceBypassCooldown) {
  try {
    const props = PropertiesService.getScriptProperties();
    const rawEmails = String(props.getProperty('ALERT_EMAILS') || '').trim();
    if (!rawEmails) {
      return { ok: false, skipped: true, reason: 'Chưa cấu hình ALERT_EMAILS trong Script Properties' };
    }

    const recipients = rawEmails
      .split(/[,;\s]+/)
      .map(e => e.trim())
      .filter(e => e.indexOf('@') > 0);
    if (recipients.length === 0) {
      return { ok: false, skipped: true, reason: 'ALERT_EMAILS không có địa chỉ email hợp lệ' };
    }

    const cooldownMin = Math.max(1, parseInt(props.getProperty('ALERT_COOLDOWN_MINUTES') || '15', 10) || 15);
    const cacheKey = 'P0_ALERT_' + String(alertKey || 'GENERAL').replace(/[^A-Za-z0-9_]/g, '_').slice(0, 60);
    const cache = CacheService.getScriptCache();

    if (!forceBypassCooldown && cache.get(cacheKey)) {
      return { ok: true, skipped: true, reason: 'Đang trong thời gian chống spam (' + cooldownMin + ' phút)' };
    }

    const nowStr = Utilities.formatDate(new Date(), 'Asia/Ho_Chi_Minh', 'yyyy-MM-dd HH:mm:ss');
    const subject = '[P0 KHẨN CẤP][BlueDocument] ' + String(title || 'Sự cố hệ thống');
    const detailStr = typeof details === 'string' ? details : JSON.stringify(details || {}, null, 2);

    const plainBody = [
      'CẢNH BÁO SỰ CỐ NGHIÊM TRỌNG (MỨC P0) — HỆ THỐNG BLUEDOCUMENT',
      '------------------------------------------------------------',
      'Thời gian : ' + nowStr + ' (GMT+7)',
      'Mã lỗi    : ' + String(alertKey || 'GENERAL'),
      'Tiêu đề   : ' + String(title || ''),
      '',
      'Chi tiết sự cố:',
      detailStr,
      '',
      'Hành động khuyến nghị:',
      '- Kiểm tra trạng thái Google Sheet DB_Kho_Quy_Trinh_Noi_Bo và quyền truy cập.',
      '- Kiểm tra tab Executions trong Google Apps Script để xem stack trace chi tiết.',
      '- Nếu là lỗi Offboard, kiểm tra thủ công quyền Drive/Personal Sheet của nhân sự liên quan.',
    ].join('\n');

    const htmlBody =
      '<div style="font-family:Arial,sans-serif;max-width:640px;border:2px solid #dc2626;border-radius:10px;overflow:hidden;">' +
        '<div style="background:#dc2626;color:#ffffff;padding:14px 18px;">' +
          '<div style="font-size:12px;letter-spacing:0.6px;opacity:0.9;">CẢNH BÁO MỨC P0 — KHẨN CẤP</div>' +
          '<div style="font-size:17px;font-weight:700;margin-top:4px;">🚨 [BlueDocument] ' + escapeHtmlAlert_(title) + '</div>' +
        '</div>' +
        '<div style="padding:16px 18px;color:#1e293b;font-size:14px;line-height:1.5;">' +
          '<p style="margin:0 0 8px;"><strong>Thời gian:</strong> ' + escapeHtmlAlert_(nowStr) + ' (GMT+7)</p>' +
          '<p style="margin:0 0 12px;"><strong>Mã cảnh báo:</strong> <code>' + escapeHtmlAlert_(alertKey) + '</code></p>' +
          '<div style="background:#fef2f2;border:1px solid #fecaca;border-radius:6px;padding:12px;font-family:Consolas,monospace;font-size:12.5px;white-space:pre-wrap;word-break:break-word;">' +
            escapeHtmlAlert_(detailStr) +
          '</div>' +
          '<p style="margin:14px 0 0;font-size:12.5px;color:#64748b;">' +
            'Email được gửi tự động bởi BlueDocument Watchdog. Cooldown chống spam: ' + cooldownMin + ' phút/mã lỗi.' +
          '</p>' +
        '</div>' +
      '</div>';

    MailApp.sendEmail({
      to: recipients.join(','),
      subject: subject,
      body: plainBody,
      htmlBody: htmlBody,
    });

    cache.put(cacheKey, nowStr, cooldownMin * 60);
    try {
      logActivity('system_watchdog', 'P0_ALERT_SENT', alertKey + ' -> ' + recipients.join(','), recipients.length);
    } catch (logErr) {}

    return { ok: true, sent_to: recipients };
  } catch (e) {
    Logger.log('sendP0AlertEmail failed: ' + e.toString());
    return { ok: false, message: e.toString() };
  }
}

/**
 * Chạy thử trong Apps Script Editor để kiểm tra cấu hình ALERT_EMAILS & quyền gửi mail.
 */
function testP0AlertEmail() {
  const res = sendP0AlertEmail(
    'TEST_P0_BLUEDOC',
    'Kiểm tra hệ thống cảnh báo P0 thành công',
    'Đây là email thử nghiệm từ BlueDocument. Khi có lỗi nghiêm trọng (mất kết nối DB, lỗi đồng bộ BlueCore, lỗi thu hồi quyền Offboard), hệ thống sẽ gửi cảnh báo tương tự tới danh sách này.',
    true
  );
  Logger.log(JSON.stringify(res));
  return res;
}

/**
 * Hàm kiểm tra sức khỏe định kỳ (Gắn Time-driven Trigger mỗi 15-30 phút trong Apps Script).
 * Phát hiện mất kết nối Google Sheet DB hoặc mất tab quan trọng -> tự gửi mail P0 ngay lập tức.
 */
function runP0SystemHealthCheck() {
  const issues = [];
  try {
    const db = getDbSpreadsheet();
    const requiredTabs = [TABS.USERS, TABS.GROUPS, TABS.DOCUMENTS];
    requiredTabs.forEach(tabName => {
      const sh = db.getSheetByName(tabName);
      if (!sh) {
        issues.push('Thiếu sheet bắt buộc: ' + tabName);
      } else if (sh.getLastRow() < 1) {
        issues.push('Sheet ' + tabName + ' bị trống hoàn toàn (mất cả dòng tiêu đề)');
      }
    });
  } catch (e) {
    issues.push('Không thể mở Google Sheet Database (DB_SHEET_ID): ' + e.toString());
  }

  if (issues.length > 0) {
    sendP0AlertEmail('DB_HEALTH_FAIL', 'BlueDocument mất kết nối hoặc hỏng cấu trúc Database', issues.join('\n'), false);
    return { ok: false, issues: issues };
  }
  return { ok: true, checked_at: formatDateTime(new Date()) };
}

function escapeHtmlAlert_(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
