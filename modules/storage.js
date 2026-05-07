(function attachAppleEmailStorage(globalScope) {
  const STORAGE_KEY = 'appleemail-sidepanel-state';

  function createId() {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
    return `appleemail-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  }

  function normalizeAccount(rawAccount = {}) {
    return {
      id: String(rawAccount.id || createId()),
      email: String(rawAccount.email || '').trim().toLowerCase(),
      passwordOrNote: String(rawAccount.passwordOrNote || '').trim(),
      clientId: String(rawAccount.clientId || '').trim(),
      refreshToken: String(rawAccount.refreshToken || '').trim(),
      mailbox: String(rawAccount.mailbox || 'INBOX').trim() || 'INBOX',
      current: Boolean(rawAccount.current),
      inTrash: Boolean(rawAccount.inTrash),
      latestCode: String(rawAccount.latestCode || '').trim(),
      latestCodeAt: Number(rawAccount.latestCodeAt) > 0 ? Number(rawAccount.latestCodeAt) : 0,
      lastError: String(rawAccount.lastError || '').trim(),
      lastMessageId: String(rawAccount.lastMessageId || '').trim(),
      lastPolledAt: Number(rawAccount.lastPolledAt) > 0 ? Number(rawAccount.lastPolledAt) : 0,
      registered: Boolean(rawAccount.registered),
      registeredAt: Number(rawAccount.registeredAt) > 0 ? Number(rawAccount.registeredAt) : 0,
      registeredSource: String(rawAccount.registeredSource || '').trim(),
    };
  }

  function normalizeState(rawState = {}) {
    const accounts = Array.isArray(rawState.accounts)
      ? rawState.accounts.map((account) => normalizeAccount(account))
      : [];
    const currentAccountId = String(rawState.currentAccountId || '').trim();
    const effectiveCurrentId = accounts.some((account) => account.id === currentAccountId && !account.inTrash)
      ? currentAccountId
      : '';

    const normalizedAccounts = accounts.map((account) => ({
      ...account,
      current: Boolean(effectiveCurrentId) && account.id === effectiveCurrentId,
    }));

    return {
      accounts: normalizedAccounts,
      currentAccountId: effectiveCurrentId,
      pollIntervalMs: Number(rawState.pollIntervalMs) > 0 ? Number(rawState.pollIntervalMs) : 5000,
      lastImportedFileName: String(rawState.lastImportedFileName || '').trim(),
    };
  }

  async function getState() {
    const stored = await chrome.storage.local.get(STORAGE_KEY);
    return normalizeState(stored?.[STORAGE_KEY] || {});
  }

  async function setState(nextState) {
    const normalized = normalizeState(nextState);
    await chrome.storage.local.set({ [STORAGE_KEY]: normalized });
    return normalized;
  }

  globalScope.AppleEmailStorage = {
    STORAGE_KEY,
    createId,
    normalizeAccount,
    normalizeState,
    getState,
    setState,
  };
})(typeof self !== 'undefined' ? self : globalThis);
