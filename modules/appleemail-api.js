(function attachAppleEmailApi(globalScope) {
  const API_BASE_URL = 'https://www.appleemail.top';

  function extractVerificationCode(text) {
    const source = String(text || '');
    const labeledMatch = source.match(/(?:验证码|代码|code|verification code)[^0-9]{0,24}(\d{6})/i);
    if (labeledMatch) return labeledMatch[1];
    const fallbackMatch = source.match(/\b(\d{6})\b/);
    return fallbackMatch ? fallbackMatch[1] : '';
  }

  function parseTimestamp(value) {
    if (typeof value === 'number' && Number.isFinite(value)) {
      return value > 0 ? value : 0;
    }
    const timestamp = Date.parse(String(value || ''));
    return Number.isFinite(timestamp) ? timestamp : 0;
  }

  function getMessageId(message = {}) {
    return String(
      message.id
      || message.message_id
      || message.messageId
      || message.mid
      || ''
    ).trim();
  }

  function getReceivedAt(message = {}) {
    return parseTimestamp(
      message.receivedDateTime
      || message.received_at
      || message.receivedAt
      || message.date
      || message.created_at
      || message.createdAt
      || 0
    );
  }

  function getMessageText(message = {}) {
    const from = typeof message.from === 'string'
      ? message.from
      : message.from?.emailAddress?.address;
    return [
      message.subject,
      message.bodyPreview,
      message.preview,
      message.text,
      message.body,
      message.content,
      from,
    ].filter(Boolean).join(' ');
  }

  function extractMessages(payload) {
    if (Array.isArray(payload)) {
      return payload;
    }
    if (Array.isArray(payload?.messages)) {
      return payload.messages;
    }
    if (Array.isArray(payload?.data)) {
      return payload.data;
    }
    if (Array.isArray(payload?.list)) {
      return payload.list;
    }
    if (payload && typeof payload === 'object') {
      return [payload];
    }
    return [];
  }

  function getNextRefreshToken(payload) {
    return String(
      payload?.new_refresh_token
      || payload?.next_refresh_token
      || payload?.nextRefreshToken
      || payload?.refresh_token
      || ''
    ).trim();
  }

  function pickLatestVerification(messages = [], previousMessageId = '') {
    const candidates = messages
      .map((message) => {
        const code = String(
          message.code
          || message.verification_code
          || message.verificationCode
          || extractVerificationCode(getMessageText(message))
          || ''
        ).trim();
        if (!code) return null;
        return {
          message,
          code,
          messageId: getMessageId(message),
          receivedAt: getReceivedAt(message),
        };
      })
      .filter(Boolean)
      .sort((left, right) => right.receivedAt - left.receivedAt);

    const freshCandidate = candidates.find((candidate) => candidate.messageId && candidate.messageId !== previousMessageId);
    return freshCandidate || candidates[0] || null;
  }

  async function requestMailbox(account, mailbox) {
    const url = new URL(`${API_BASE_URL}/api/mail-all`);
    url.searchParams.set('refresh_token', account.refreshToken);
    url.searchParams.set('client_id', account.clientId);
    url.searchParams.set('email', account.email);
    url.searchParams.set('mailbox', mailbox);

    const response = await fetch(url.toString(), {
      method: 'GET',
      cache: 'no-store',
    });

    const text = await response.text();
    let payload;
    try {
      payload = text ? JSON.parse(text) : [];
    } catch {
      payload = text;
    }

    if (!response.ok) {
      const message = typeof payload === 'object' && payload
        ? (
            payload.message
            || payload.error
            || payload.msg
            || payload.data?.message
            || payload.data?.error
          )
        : '';
      throw new Error(message || `邮箱接口请求失败：HTTP ${response.status}`);
    }

    const messages = extractMessages(payload);
    const latest = pickLatestVerification(messages, account.lastMessageId);

    return {
      mailbox,
      code: latest?.code || '',
      messageId: latest?.messageId || '',
      receivedAt: latest?.receivedAt || 0,
      nextRefreshToken: getNextRefreshToken(payload),
      raw: payload,
    };
  }

  async function fetchLatestVerification(account) {
    const inboxResult = await requestMailbox(account, 'INBOX');
    if (inboxResult.code) {
      return inboxResult;
    }
    const junkResult = await requestMailbox(account, 'Junk');
    if (junkResult.nextRefreshToken && !inboxResult.nextRefreshToken) {
      inboxResult.nextRefreshToken = junkResult.nextRefreshToken;
    }
    return junkResult.code ? junkResult : inboxResult;
  }

  globalScope.AppleEmailApi = {
    API_BASE_URL,
    extractVerificationCode,
    fetchLatestVerification,
  };
})(typeof self !== 'undefined' ? self : globalThis);
