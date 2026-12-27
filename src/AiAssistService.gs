/**
 * AiAssistService.gs — Trợ lý AI hỗ trợ Chị Lan / Chị Hà khi đăng hoặc cập nhật tài liệu
 *
 * TÍNH NĂNG:
 * - Đọc nội dung trực tiếp từ Google Docs mới (và Google Docs bản cũ nếu đang cập nhật phiên bản).
 * - Gọi Gemini API (đọc GEMINI_API_KEY từ ScriptProperties) để tự động sinh:
 *     1. summary     : Tóm tắt 2-3 dòng dễ hiểu trên điện thoại.
 *     2. keywords    : Từ khóa tìm kiếm tiếng Việt không dấu + từ đồng nghĩa đời thường.
 *     3. change_note : So sánh các điểm thay đổi chính so với bản cũ.
 *
 * BẢO MẬT CHILD-SAFE & ZERO-LEAKAGE:
 * - TUYỆT ĐỐI CHẶN gửi lên AI nếu contains_pii === true HOẶC visibility_scope === 'GROUP_ONLY'!
 * - Nếu chưa cấu hình GEMINI_API_KEY, tự động chuyển sang trích xuất cục bộ (Smart Fallback) để không lỗi demo.
 */

function generateDocMetadataWithAI(payload, demoEmail) {
  const user = resolveCurrentUser(demoEmail);
  if (!user || ['ADMIN', 'EDITOR', 'LEAD'].indexOf(user.role) === -1) {
    return { ok: false, message: 'Bạn không có quyền sử dụng tính năng AI hỗ trợ xuất bản.' };
  }

  const scope = String(payload.visibility_scope || 'PUBLIC').trim().toUpperCase();
  const containsPii = toBool(payload.contains_pii);

  // HÀNG RÀO BẢO MẬT AI: Không bao giờ gửi tài liệu mật phòng ban hoặc chứa PII/trẻ em lên AI ngoài!
  if (containsPii) {
    return {
      ok: false,
      message: '⛔ Đã chặn AI: Tài liệu có đánh dấu chứa dữ liệu nhạy cảm / PII. Tuyệt đối không gửi lên AI!',
    };
  }
  if (scope === 'GROUP_ONLY') {
    return {
      ok: false,
      message: '⛔ Đã chặn AI: Ô "Phạm vi bảo mật" đang chọn là NỘI BỘ NHÓM (GROUP_ONLY). Để bảo mật Zero-Leakage, AI chỉ phân tích tài liệu "Toàn tổ chức (Công khai)" — hãy đổi Phạm vi bảo mật sang "Toàn tổ chức (Công khai)" (hoặc chuyển sang vai trò ADMIN/EDITOR) rồi bấm lại!',
    };
  }

  const title = String(payload.title || '').trim();
  const newUrl = String(payload.file_url || '').trim();
  const docId = String(payload.doc_id || '').trim();

  if (!newUrl) {
    return { ok: false, message: 'Vui lòng dán Đường dẫn Google Docs vào ô "Đường dẫn file chuẩn" trước khi bấm AI!' };
  }

  // 1. Đọc nội dung văn bản của Google Docs mới
  const newText = readGoogleDocTextSafe_(newUrl, 12000);

  // 2. Nếu đang cập nhật phiên bản mới (docId tồn tại), đọc thêm nội dung bản cũ để so sánh
  let oldText = '';
  let oldVersion = '';
  if (docId) {
    const allDocs = getAllDocumentsCached();
    const existing = allDocs.find(d => String(d.doc_id) === docId);
    if (existing) {
      oldVersion = String(existing.current_version || 'v1.0');
      const oldUrl = String(existing.file_url || '').trim();
      if (oldUrl && oldUrl !== newUrl) {
        oldText = readGoogleDocTextSafe_(oldUrl, 8000);
      } else if (existing.summary) {
        oldText = 'Tóm tắt bản cũ (' + oldVersion + '): ' + existing.summary;
      }
    }
  }

  const props = PropertiesService.getScriptProperties();
  const apiKey = String(props.getProperty('GEMINI_API_KEY') || '').trim();
  const configuredModel = String(props.getProperty('GEMINI_MODEL') || 'gemini-flash-latest').trim();

  // 3. Nếu chưa cấu hình GEMINI_API_KEY -> dùng Smart Local Fallback (không gây lỗi khi Demo)
  if (!apiKey) {
    return buildLocalFallbackAiResult_(title, newText, oldText, oldVersion, docId !== '');
  }

  // 4. Gọi Gemini API với định dạng JSON có cấu trúc (có tự động dò model khả dụng nếu gặp 404)
  const prompt = [
    'Bạn là trợ lý chuyển đổi số cho một tổ chức phi lợi nhuận tại Việt Nam.',
    'Hãy phân tích tài liệu sau và trả về DUY NHẤT 1 JSON object có đúng 3 trường: "summary", "keywords", "change_note".',
    '- "summary": Tóm tắt 2-3 câu ngắn gọn, tiếng Việt dễ hiểu cho nhân viên không rành công nghệ đọc trên điện thoại.',
    '- "keywords": Chuỗi 6-10 từ khóa tiếng Việt KHÔNG DẤU, cách nhau bởi dấu phẩy, gồm cả từ đời thường nhân viên hay gõ khi tìm.',
    docId
      ? '- "change_note": So sánh bản MỚI với bản CŨ (' + oldVersion + ') và nêu ngắn gọn 1-2 dòng các điểm thay đổi quan trọng nhất.'
      : '- "change_note": Viết 1 dòng ngắn ghi chú phát hành lần đầu cho tài liệu này.',
    '',
    'TÊN TÀI LIỆU: ' + (title || '(Chưa nhập)'),
    oldText ? ('\n--- NỘI DUNG BẢN CŨ (' + oldVersion + ') ---\n' + oldText) : '',
    '\n--- NỘI DUNG BẢN MỚI ---\n' + (newText || '(Không đọc được nội dung trực tiếp từ link, hãy suy luận từ tên tài liệu)'),
  ].join('\n');

  try {
    const callResult = callGeminiWithAutoModelFallback_(apiKey, configuredModel, prompt);
    if (!callResult.ok) {
      const friendlyReason = formatFriendlyAiError_(callResult.code, callResult.model, callResult.rawMessage || callResult.message);
      // Tự động gửi cảnh báo kỹ thuật tới bộ phận IT (có cooldown 15 phút chống spam trong AlertService.gs)
      try {
        sendP0AlertEmail(
          'AI_GEMINI_ERR_' + String(callResult.code || 'UNKNOWN'),
          'Sự cố dịch vụ Gemini AI trên BlueDocument (HTTP ' + callResult.code + ')',
          'Người thao tác: ' + user.email +
          '\nModel: ' + (callResult.model || configuredModel) +
          '\nHTTP Code: ' + callResult.code +
          '\nChi tiết kỹ thuật: ' + String(callResult.message || '') +
          '\nKhuyến nghị IT: Kiểm tra hạn mức (Quota) / trạng thái Gemini API hoặc nâng cấp Pay-as-you-go trên Google AI Studio.',
          false
        );
      } catch (alertErr) {}

      // Nếu Google Gemini quá tải/hết hạn mức tạm thời -> vẫn tạm điền trích xuất cơ bản để không gián đoạn công việc
      if (callResult.code === 503 || callResult.code === 429 || callResult.code === 500) {
        const fb = buildLocalFallbackAiResult_(title, newText, oldText, oldVersion, docId !== '');
        fb.warning = true;
        fb.message = friendlyReason + ' (Hệ thống đã tạm điền tóm tắt cơ bản từ nội dung tài liệu để bạn tiếp tục công việc.)';
        return fb;
      }
      return { ok: false, message: friendlyReason };
    }

    const usedModel = callResult.model;
    const cleaned = String(callResult.text || '{}')
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();
    const jsonMatch = cleaned.match(/\{[\s\S]*\}/);
    const aiData = JSON.parse(jsonMatch ? jsonMatch[0] : (cleaned || '{}'));
    logActivity(user.email, 'AI_ASSIST_DOC', (docId || 'NEW') + ' | model=' + usedModel + ' | chars=' + newText.length, 1);

    return {
      ok: true,
      mode: 'GEMINI_AI',
      model: usedModel,
      chars_read: newText.length,
      summary: String(aiData.summary || '').trim(),
      keywords: String(aiData.keywords || '').trim(),
      change_note: String(aiData.change_note || '').trim(),
      message: '✨ Gemini AI (' + usedModel + ') đã đọc ' + newText.length + ' ký tự & tự động điền tóm tắt, từ khóa' + (docId ? ' + so sánh bản ' + oldVersion : '') + '!',
    };
  } catch (e) {
    return { ok: false, message: 'Không thể gọi Gemini AI: ' + e.toString().slice(0, 180) };
  }
}

/**
 * Gọi Gemini generateContent; nếu model mặc định/cấu hình trả về 404 (do Google ngừng cấp cho user mới),
 * tự động gọi ListModels trên chính API key hiện tại để chọn model Gemini Flash mới nhất khả dụng và lưu cache.
 */
function callGeminiWithAutoModelFallback_(apiKey, preferredModel, prompt) {
  const tStart = new Date().getTime();
  const MAX_RETRY_BUDGET_MS = 16000; // Tối đa 16 giây cho vòng retry để không bao giờ treo giao diện
  const cache = CacheService.getScriptCache();
  const cachedModel = cache.get('GEMINI_RESOLVED_MODEL');
  const firstModel = (preferredModel && preferredModel !== 'gemini-2.5-flash')
    ? preferredModel
    : (cachedModel || 'gemini-flash-latest');

  let attempt = invokeGeminiGenerateContent_(apiKey, firstModel, prompt);
  if (attempt.ok) {
    if (firstModel !== cachedModel) cache.put('GEMINI_RESOLVED_MODEL', firstModel, 21600);
    return attempt;
  }

  // Chỉ trả lỗi ngay nếu là lỗi xác thực / sai request (400, 401, 403); còn 404/429/500/503 -> thử tối đa 2 model dự phòng nhanh!
  const isRetryable = (attempt.code === 404 || attempt.code === 429 || attempt.code === 500 || attempt.code === 503);
  if (!isRetryable || (new Date().getTime() - tStart) > MAX_RETRY_BUDGET_MS) {
    return attempt;
  }

  // Ưu tiên flash-lite làm model dự phòng nhanh (ít bị 503 nhất ở gói miễn phí)
  const candidates = discoverAvailableGeminiModels_(apiKey, true);
  const tried = {};
  tried[firstModel] = true;
  let retries = 0;

  for (let i = 0; i < candidates.length && retries < 2; i++) {
    if ((new Date().getTime() - tStart) > MAX_RETRY_BUDGET_MS) break;
    const candidate = candidates[i];
    if (tried[candidate]) continue;
    tried[candidate] = true;
    retries++;

    const retry = invokeGeminiGenerateContent_(apiKey, candidate, prompt);
    if (retry.ok) {
      cache.put('GEMINI_RESOLVED_MODEL', candidate, 21600);
      return retry;
    }
    const retryableNext = (retry.code === 404 || retry.code === 429 || retry.code === 500 || retry.code === 503);
    if (!retryableNext) {
      return retry;
    }
  }

  return attempt;
}

function formatFriendlyAiError_(code) {
  if (code === 429) {
    return '⚠️ Hạn mức Gemini API đã đạt giới hạn. Cảnh báo đã được gửi tự động đến bộ phận IT, vui lòng thử lại sau ít phút.';
  }
  if (code === 503 || code === 500) {
    return '⚠️ Dịch vụ AI hiện đang tạm thời quá tải. Cảnh báo đã được gửi đến bộ phận IT, vui lòng thử lại sau ít phút.';
  }
  if (code === 400 || code === 401 || code === 403 || code === 404) {
    return '⚠️ Dịch vụ AI hiện đang tạm ngưng để kiểm tra cấu hình. Cảnh báo đã được gửi đến bộ phận IT, vui lòng thử lại sau.';
  }
  return '⚠️ Dịch vụ AI tạm thời không phản hồi. Cảnh báo đã được gửi đến bộ phận IT, vui lòng thử lại sau.';
}

function invokeGeminiGenerateContent_(apiKey, modelName, prompt) {
  const cleanModel = String(modelName || '').replace(/^models\//, '').trim();
  const endpoint = 'https://generativelanguage.googleapis.com/v1beta/models/' +
    encodeURIComponent(cleanModel) + ':generateContent?key=' + encodeURIComponent(apiKey);

  const resp = UrlFetchApp.fetch(endpoint, {
    method: 'post',
    contentType: 'application/json',
    payload: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: {
        temperature: 0.2,
        responseMimeType: 'application/json',
      },
    }),
    muteHttpExceptions: true,
  });

  const code = resp.getResponseCode();
  const raw = resp.getContentText();
  if (code < 200 || code >= 300) {
    return {
      ok: false,
      code: code,
      model: cleanModel,
      message: 'Gemini API lỗi (HTTP ' + code + ' | model ' + cleanModel + '): ' + raw.slice(0, 220),
    };
  }

  const parsedResp = JSON.parse(raw);
  const parts = (parsedResp.candidates &&
                 parsedResp.candidates[0] &&
                 parsedResp.candidates[0].content &&
                 parsedResp.candidates[0].content.parts) || [];
  const textParts = parts.filter(p => p && p.text && !p.thought).map(p => String(p.text));
  const jsonText = textParts.length ? textParts.join('\n') : (parts[0] && parts[0].text ? String(parts[0].text) : '{}');

  return { ok: true, code: code, model: cleanModel, text: jsonText || '{}' };
}

function discoverAvailableGeminiModels_(apiKey, preferLite) {
  try {
    const url = 'https://generativelanguage.googleapis.com/v1beta/models?pageSize=100&key=' + encodeURIComponent(apiKey);
    const resp = UrlFetchApp.fetch(url, { method: 'get', muteHttpExceptions: true });
    if (resp.getResponseCode() !== 200) return [];

    const data = JSON.parse(resp.getContentText() || '{}');
    const models = data.models || [];
    const valid = models
      .filter(m => {
        const methods = m.supportedGenerationMethods || [];
        if (methods.indexOf('generateContent') === -1) return false;
        const id = String(m.name || '').replace(/^models\//, '').toLowerCase();
        if (!id.startsWith('gemini-')) return false;
        // Bỏ các model chuyên dụng hình ảnh/âm thanh/embedding/cũ bị khóa
        if (/embedding|imagen|veo|tts|audio|image|robotics|computer-use|deep-research|1\.0|1\.5|2\.0/.test(id)) return false;
        return true;
      })
      .map(m => String(m.name || '').replace(/^models\//, ''));

    valid.sort((a, b) => scoreGeminiModel_(b, preferLite) - scoreGeminiModel_(a, preferLite));
    return valid;
  } catch (e) {
    return [];
  }
}

function scoreGeminiModel_(id, preferLite) {
  const s = String(id || '').toLowerCase();
  let score = 0;
  if (preferLite) {
    if (s === 'gemini-flash-lite-latest') score += 700;
    if (s.indexOf('flash-lite') !== -1) score += 450;
  }
  if (s === 'gemini-flash-latest') score += 500;
  if (s.indexOf('flash') !== -1) score += 200;
  if (!preferLite && s.indexOf('lite') !== -1) score -= 20;
  if (s.indexOf('preview') !== -1 || s.indexOf('exp') !== -1) score -= 10;
  const verMatch = s.match(/gemini-(\d+)(?:\.(\d+))?/);
  if (verMatch) {
    score += parseInt(verMatch[1], 10) * 50 + parseInt(verMatch[2] || '0', 10) * 5;
  }
  return score;
}

function readGoogleDocTextSafe_(url, maxChars) {
  const fileId = extractDriveFileId(url);
  if (!fileId) return '';
  const limit = maxChars || 10000;
  try {
    const doc = DocumentApp.openById(fileId);
    const text = doc.getBody().getText() || '';
    if (text.trim()) return text.replace(/\s+/g, ' ').trim().slice(0, limit);
  } catch (e) {}

  // Fallback cho Google Docs chia sẻ công khai (Anyone with link) của tài khoản khác
  try {
    const exportUrl = 'https://docs.google.com/document/d/' + encodeURIComponent(fileId) + '/export?format=txt';
    const resp = UrlFetchApp.fetch(exportUrl, { method: 'get', muteHttpExceptions: true });
    if (resp.getResponseCode() === 200) {
      const txt = resp.getContentText() || '';
      if (txt && txt.indexOf('<!DOCTYPE html') === -1 && txt.indexOf('<html') === -1) {
        return txt.replace(/\s+/g, ' ').trim().slice(0, limit);
      }
    }
  } catch (e2) {}

  return '';
}

function buildLocalFallbackAiResult_(title, newText, oldText, oldVersion, isUpdate) {
  const cleanText = String(newText || '').trim();
  const summary = cleanText
    ? cleanText.slice(0, 220) + (cleanText.length > 220 ? '...' : '')
    : ('Hướng dẫn chi tiết về ' + (title || 'quy trình nội bộ') + ' áp dụng cho toàn tổ chức.');

  // Sinh từ khóa không dấu từ tiêu đề
  const normTitle = normalizeVietnamese(title);
  const words = normTitle.split(' ').filter(w => w.length >= 3);
  const kwList = [];
  if (normTitle) kwList.push(normTitle);
  for (let i = 0; i < words.length - 1; i++) {
    const bigram = words[i] + ' ' + words[i + 1];
    if (kwList.indexOf(bigram) === -1) kwList.push(bigram);
  }
  const keywords = kwList.slice(0, 7).join(', ');

  let changeNote = 'Phát hành lần đầu: ' + (title || 'tài liệu mới');
  if (isUpdate) {
    if (oldText && cleanText && oldText !== cleanText) {
      const diffLen = cleanText.length - oldText.length;
      changeNote = 'Cập nhật so với bản ' + oldVersion + ' (thay đổi nội dung ' +
        (diffLen >= 0 ? '+' + diffLen : diffLen) + ' ký tự). [Thêm GEMINI_API_KEY vào Script Properties để AI so sánh chi tiết]';
    } else {
      changeNote = 'Cập nhật phiên bản mới thay thế bản ' + oldVersion + '.';
    }
  }

  return {
    ok: true,
    mode: 'LOCAL_FALLBACK',
    summary: summary,
    keywords: keywords,
    change_note: changeNote,
    message: '✨ Đã tự động trích xuất (chế độ cơ bản). Thêm GEMINI_API_KEY vào Script Properties để bật Gemini AI đầy đủ!',
  };
}
