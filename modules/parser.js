(function attachAppleEmailParser(globalScope) {
  function normalizeEmail(value) {
    return String(value || '').trim().toLowerCase();
  }

  function isValidEmail(value) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizeEmail(value));
  }

  function parseTokenLine(line, lineNumber) {
    const rawLine = String(line || '').trim();
    if (!rawLine) {
      return { skipped: true };
    }

    const parts = rawLine.split('----').map((part) => String(part || '').trim());
    if (parts.length < 4) {
      return {
        error: `第 ${lineNumber} 行格式无效，必须为 邮箱----密码/备注----client_id----refresh_token`,
      };
    }

    const email = normalizeEmail(parts[0]);
    const passwordOrNote = String(parts[1] || '').trim();
    const clientId = String(parts[2] || '').trim();
    const refreshToken = String(parts.slice(3).join('----') || '').trim();

    if (!isValidEmail(email)) {
      return { error: `第 ${lineNumber} 行邮箱格式无效` };
    }
    if (!clientId) {
      return { error: `第 ${lineNumber} 行缺少 client_id` };
    }
    if (!refreshToken) {
      return { error: `第 ${lineNumber} 行缺少 refresh_token` };
    }

    return {
      account: {
        email,
        passwordOrNote,
        clientId,
        refreshToken,
      },
    };
  }

  function parseTokenText(text) {
    const lines = String(text || '').split(/\r?\n/);
    const accounts = [];
    const errors = [];

    lines.forEach((line, index) => {
      const result = parseTokenLine(line, index + 1);
      if (result?.skipped) {
        return;
      }
      if (result?.error) {
        errors.push(result.error);
        return;
      }
      accounts.push(result.account);
    });

    return {
      accounts,
      errors,
      totalLines: lines.length,
    };
  }

  globalScope.AppleEmailParser = {
    normalizeEmail,
    isValidEmail,
    parseTokenLine,
    parseTokenText,
  };
})(typeof self !== 'undefined' ? self : globalThis);
