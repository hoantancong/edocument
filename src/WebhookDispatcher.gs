/**
 * WebhookDispatcher.gs — Event Outbox Pattern & Tự động hóa GAS thuần / Sẵn sàng cắm n8n Phase 2
 * - Phase 1 (không có N8N_WEBHOOK_URL): Dùng MailApp & Time-driven Trigger của GAS.
 * - Phase 2 (điền N8N_WEBHOOK_URL trong ScriptProperties): Tự động bắn JSON Webhook thời gian thực sang n8n!
 */

function dispatchEvent(eventType, dataObj) {
  const cfg = getAppConfig();
  const outboxSheet = getSheetByNameStrict(TABS.OUTBOX);
  const eventId = generateId('EVT');
  const nowStr = formatDateTime(new Date());

  const envelope = {
    event_id: eventId,
    event_type: eventType,
    timestamp: nowStr,
    data: dataObj || {},
  };

  let status = 'PENDING';
  let retryCount = 0;

  if (cfg.n8nWebhookUrl) {
    // PHASE 2: Đẩy sự kiện thời gian thực sang n8n
    try {
      const resp = UrlFetchApp.fetch(cfg.n8nWebhookUrl, {
        method: 'post',
        contentType: 'application/json',
        payload: JSON.stringify({ api_key: cfg.apiSecretKey, event: envelope }),
        muteHttpExceptions: true,
      });
      const code = resp.getResponseCode();
      status = (code >= 200 && code < 300) ? 'SENT_TO_N8N' : 'FAILED';
      if (status === 'FAILED') retryCount = 1;
    } catch (e) {
      status = 'FAILED';
      retryCount = 1;
      Logger.log('n8n Webhook error: ' + e.toString());
    }
  } else {
    // PHASE 1 (GAS THUẦN): Tự xử lý thông báo email nếu bật notify_staff & có ORG_NOTIFY_EMAIL
    if (eventType === 'POLICY_UPDATED' && dataObj && dataObj.notify_staff && dataObj.visibility_scope === 'PUBLIC' && cfg.orgNotifyEmail) {
      try {
        MailApp.sendEmail({
          to: cfg.orgNotifyEmail,
          subject: '[Cập nhật quy trình] ' + dataObj.title + ' (' + dataObj.version + ')',
          body: 'Xin chào anh/chị,\n\n' +
                'Tài liệu "' + dataObj.title + '" vừa được cập nhật lên phiên bản ' + dataObj.version + '.\n' +
                'Nội dung thay đổi: ' + (dataObj.change_note || 'Cập nhật mới nhất') + '\n' +
                'Người cập nhật: ' + dataObj.updated_by + '\n\n' +
                'Vui lòng luôn tra cứu bản mới nhất trên Cổng Quy trình Nội bộ.',
        });
      } catch (e) {
        Logger.log('MailApp error: ' + e.toString());
      }
    }
    status = 'HANDLED_BY_GAS';
  }

  outboxSheet.appendRow([eventId, nowStr, eventType, JSON.stringify(envelope), status, retryCount]);
  return { event_id: eventId, status: status };
}

/**
 * Job chạy định kỳ (hàng tuần) chống "bỏ quên tài liệu sau 2 tháng"
 * Quét toàn bộ tài liệu quá hạn next_review_date và gửi nhắc nhở cho đúng Owner (hoặc đẩy sang n8n).
 */
function runWeeklyFreshnessCheck() {
  const todayStr = formatDateOnly(new Date());
  const docs = sheetToObjects(TABS.DOCUMENTS);
  const dueDocs = docs.filter(d => {
    const st = String(d.status || '').toUpperCase();
    const rev = String(d.next_review_date || '').slice(0, 10);
    return st === 'ACTIVE' && rev !== '' && rev <= todayStr;
  });

  if (dueDocs.length === 0) {
    Logger.log('Không có tài liệu nào quá hạn rà soát.');
    return { dueCount: 0 };
  }

  const cfg = getAppConfig();
  dueDocs.forEach(d => {
    dispatchEvent('DOC_REVIEW_DUE', {
      doc_id: String(d.doc_id),
      title: String(d.title),
      owner_email: String(d.owner_email),
      next_review_date: String(d.next_review_date).slice(0, 10),
    });

    // Nếu chạy GAS thuần (không có n8n) & không phải email demo -> gửi email nhắc Owner
    if (!cfg.n8nWebhookUrl && d.owner_email && !String(d.owner_email).endsWith('@demo.org')) {
      try {
        MailApp.sendEmail({
          to: String(d.owner_email),
          subject: '[Nhắc rà soát tài liệu] ' + d.title,
          body: 'Chào bạn,\n\nTài liệu "' + d.title + '" (' + d.doc_id + ') đã đến hạn rà soát định kỳ (' +
                String(d.next_review_date).slice(0, 10) + ').\n' +
                'Hãy mở Cổng Quy trình Nội bộ và bấm [Vẫn còn hiệu lực] hoặc [Cập nhật bản mới] trong 30 giây nhé!',
        });
      } catch (e) {}
    }
  });

  Logger.log('Đã nhắc rà soát ' + dueDocs.length + ' tài liệu.');
  return { dueCount: dueDocs.length };
}

/**
 * Chạy 1 lần để gắn Trigger tự động rà soát tài liệu vào sáng Thứ Hai hàng tuần (8:00)
 */
function installAutomatedTriggers() {
  ScriptApp.getProjectTriggers().forEach(t => {
    if (t.getHandlerFunction() === 'runWeeklyFreshnessCheck') {
      ScriptApp.deleteTrigger(t);
    }
  });
  ScriptApp.newTrigger('runWeeklyFreshnessCheck')
    .timeBased()
    .onWeekDay(ScriptApp.WeekDay.MONDAY)
    .atHour(8)
    .create();
  Logger.log('Đã cài đặt Trigger nhắc rà soát tự động mỗi sáng Thứ Hai 8:00!');
}
