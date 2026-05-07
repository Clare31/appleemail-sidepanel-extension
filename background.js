importScripts('modules/storage.js', 'modules/appleemail-api.js');

const POLL_ALARM_NAME = 'appleemail-sidepanel-poll-current';
const REGISTERED_ACCOUNT_SYNC_MESSAGE = 'UPSERT_REGISTERED_ACCOUNT';

async function loadState() {
  return AppleEmailStorage.getState();
}

async function saveState(nextState) {
  return AppleEmailStorage.setState(nextState);
}

function buildAccountsById(accounts = []) {
  return new Map((Array.isArray(accounts) ? accounts : []).map((account) => [account.id, account]));
}

async function schedulePolling() {
  const state = await loadState();
  const currentAccount = state.accounts.find((account) => account.id === state.currentAccountId && !account.inTrash);
  await chrome.alarms.clear(POLL_ALARM_NAME);
  if (!currentAccount) {
    return;
  }
  chrome.alarms.create(POLL_ALARM_NAME, { periodInMinutes: 0.1 });
}

async function updateStateAccounts(mutator) {
  const state = await loadState();
  const nextAccounts = mutator(state.accounts.map((account) => ({ ...account })));
  return saveState({
    ...state,
    accounts: nextAccounts,
  });
}

async function importAccounts(payload = {}) {
  const importedAccounts = Array.isArray(payload.accounts) ? payload.accounts : [];
  const state = await loadState();
  const existingEmails = new Set(state.accounts.map((account) => account.email));
  const nextAccounts = state.accounts.slice();
  let importedCount = 0;
  let skippedCount = 0;

  for (const rawAccount of importedAccounts) {
    const normalized = AppleEmailStorage.normalizeAccount(rawAccount);
    if (!normalized.email || existingEmails.has(normalized.email)) {
      skippedCount += 1;
      continue;
    }
    existingEmails.add(normalized.email);
    nextAccounts.push({
      ...normalized,
      current: false,
      inTrash: false,
      mailbox: 'INBOX',
      latestCode: '',
      latestCodeAt: 0,
      lastError: '',
      lastMessageId: '',
      lastPolledAt: 0,
    });
    importedCount += 1;
  }

  const nextState = await saveState({
    ...state,
    accounts: nextAccounts,
    lastImportedFileName: String(payload.fileName || '').trim(),
  });

  return {
    state: nextState,
    importedCount,
    skippedCount,
  };
}

async function setCurrentAccount(accountId) {
  const state = await loadState();
  const nextCurrentId = String(accountId || '').trim();
  const nextState = await saveState({
    ...state,
    currentAccountId: nextCurrentId,
    accounts: state.accounts.map((account) => ({
      ...account,
      current: account.id === nextCurrentId && !account.inTrash,
    })),
  });
  await schedulePolling();
  return nextState;
}

async function moveAccountToTrash(accountId) {
  const state = await loadState();
  const nextCurrentId = state.currentAccountId === accountId ? '' : state.currentAccountId;
  const nextState = await saveState({
    ...state,
    currentAccountId: nextCurrentId,
    accounts: state.accounts.map((account) => {
      if (account.id !== accountId) {
        return {
          ...account,
          current: account.id === nextCurrentId,
        };
      }
      return {
        ...account,
        current: false,
        inTrash: true,
      };
    }),
  });
  await schedulePolling();
  return nextState;
}

async function restoreAccountFromTrash(accountId) {
  const state = await loadState();
  const nextState = await saveState({
    ...state,
    accounts: state.accounts.map((account) => {
      if (account.id !== accountId) {
        return account;
      }
      return {
        ...account,
        inTrash: false,
      };
    }),
  });
  return nextState;
}

async function deleteAccount(accountId) {
  const state = await loadState();
  const nextCurrentId = state.currentAccountId === accountId ? '' : state.currentAccountId;
  const nextState = await saveState({
    ...state,
    currentAccountId: nextCurrentId,
    accounts: state.accounts.filter((account) => account.id !== accountId),
  });
  await schedulePolling();
  return nextState;
}

async function clearTrash() {
  const state = await loadState();
  const nextState = await saveState({
    ...state,
    accounts: state.accounts.filter((account) => !account.inTrash),
  });
  return nextState;
}

function normalizeRegisteredAccountPayload(payload = {}) {
  return {
    email: String(payload.email || '').trim().toLowerCase(),
    passwordOrNote: String(payload.passwordOrNote || '').trim(),
    clientId: String(payload.clientId || '').trim(),
    refreshToken: String(payload.refreshToken || '').trim(),
    registeredAt: Number(payload.registeredAt) > 0 ? Number(payload.registeredAt) : Date.now(),
    registeredSource: String(payload.registeredSource || '').trim(),
  };
}

async function upsertRegisteredAccount(payload = {}, sender = {}) {
  const normalizedPayload = normalizeRegisteredAccountPayload(payload);
  if (!normalizedPayload.email) {
    throw new Error('缺少需要同步的邮箱地址。');
  }

  const state = await loadState();
  const existingIndex = state.accounts.findIndex((account) => account.email === normalizedPayload.email);
  const existingAccount = existingIndex >= 0 ? state.accounts[existingIndex] : null;
  if (
    !existingAccount
    && (!normalizedPayload.clientId || !normalizedPayload.refreshToken)
  ) {
    throw new Error('目标邮箱扩展中不存在该邮箱，且联动消息未提供可创建卡片所需的 clientId / refreshToken。');
  }

  const baseAccount = existingAccount || AppleEmailStorage.normalizeAccount({
    email: normalizedPayload.email,
    passwordOrNote: normalizedPayload.passwordOrNote,
    clientId: normalizedPayload.clientId,
    refreshToken: normalizedPayload.refreshToken,
    current: false,
    inTrash: false,
    mailbox: 'INBOX',
    latestCode: '',
    latestCodeAt: 0,
    lastError: '',
    lastMessageId: '',
    lastPolledAt: 0,
  });
  const nextAccount = AppleEmailStorage.normalizeAccount({
    ...baseAccount,
    passwordOrNote: normalizedPayload.passwordOrNote || baseAccount.passwordOrNote,
    clientId: normalizedPayload.clientId || baseAccount.clientId,
    refreshToken: normalizedPayload.refreshToken || baseAccount.refreshToken,
    registered: true,
    registeredAt: normalizedPayload.registeredAt,
    registeredSource: normalizedPayload.registeredSource || sender.id || baseAccount.registeredSource,
  });
  const nextAccounts = state.accounts.slice();
  if (existingIndex >= 0) {
    nextAccounts[existingIndex] = nextAccount;
  } else {
    nextAccounts.push(nextAccount);
  }

  const nextState = await saveState({
    ...state,
    accounts: nextAccounts,
  });
  return {
    state: nextState,
    account: nextState.accounts.find((account) => account.email === normalizedPayload.email) || null,
    created: existingIndex < 0,
  };
}

async function pollAccountNow(accountId) {
  const state = await loadState();
  const accountMap = buildAccountsById(state.accounts);
  const current = accountMap.get(String(accountId || '').trim() || state.currentAccountId);
  if (!current || current.inTrash) {
    throw new Error('当前邮箱不存在或已在垃圾箱中。');
  }

  const result = await AppleEmailApi.fetchLatestVerification(current);
  const nextAccounts = state.accounts.map((account) => {
    if (account.id !== current.id) {
      return account;
    }
    return {
      ...account,
      mailbox: result.mailbox || account.mailbox || 'INBOX',
      refreshToken: result.nextRefreshToken || account.refreshToken,
      latestCode: result.code || account.latestCode,
      latestCodeAt: result.receivedAt || (result.code ? Date.now() : account.latestCodeAt),
      lastMessageId: result.messageId || account.lastMessageId,
      lastError: '',
      lastPolledAt: Date.now(),
    };
  });

  const nextState = await saveState({
    ...state,
    accounts: nextAccounts,
  });

  return {
    state: nextState,
    account: nextState.accounts.find((account) => account.id === current.id) || null,
  };
}

async function pollCurrentAccountSafely() {
  const state = await loadState();
  if (!state.currentAccountId) {
    return;
  }

  try {
    await pollAccountNow(state.currentAccountId);
  } catch (error) {
    await updateStateAccounts((accounts) => accounts.map((account) => (
      account.id === state.currentAccountId
        ? {
            ...account,
            lastError: error.message,
            lastPolledAt: Date.now(),
          }
        : account
    )));
  }
}

chrome.runtime.onInstalled.addListener(async () => {
  await chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
  await schedulePolling();
});

chrome.runtime.onStartup.addListener(async () => {
  await schedulePolling();
});

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name !== POLL_ALARM_NAME) {
    return;
  }
  await pollCurrentAccountSafely();
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  (async () => {
    switch (message?.type) {
      case 'GET_STATE': {
        sendResponse({ ok: true, state: await loadState() });
        return;
      }
      case 'IMPORT_ACCOUNTS': {
        sendResponse({ ok: true, ...(await importAccounts(message.payload || {})) });
        return;
      }
      case 'SET_CURRENT_ACCOUNT': {
        const state = await setCurrentAccount(message.payload?.accountId);
        try {
          await pollAccountNow(message.payload?.accountId);
          sendResponse({ ok: true, state: await loadState() });
          return;
        } catch (error) {
          sendResponse({ ok: true, state, warning: error.message });
          return;
        }
      }
      case 'MOVE_ACCOUNT_TO_TRASH': {
        sendResponse({ ok: true, state: await moveAccountToTrash(message.payload?.accountId) });
        return;
      }
      case 'RESTORE_ACCOUNT_FROM_TRASH': {
        sendResponse({ ok: true, state: await restoreAccountFromTrash(message.payload?.accountId) });
        return;
      }
      case 'DELETE_ACCOUNT': {
        sendResponse({ ok: true, state: await deleteAccount(message.payload?.accountId) });
        return;
      }
      case 'CLEAR_TRASH': {
        sendResponse({ ok: true, state: await clearTrash() });
        return;
      }
      case 'POLL_ACCOUNT_NOW': {
        sendResponse({ ok: true, ...(await pollAccountNow(message.payload?.accountId)) });
        return;
      }
      default:
        sendResponse({ ok: false, error: '未知消息类型。' });
    }
  })().catch((error) => {
    sendResponse({ ok: false, error: error.message || '处理请求失败。' });
  });
  return true;
});

chrome.runtime.onMessageExternal.addListener((message, sender, sendResponse) => {
  (async () => {
    switch (message?.type) {
      case REGISTERED_ACCOUNT_SYNC_MESSAGE: {
        sendResponse({ ok: true, ...(await upsertRegisteredAccount(message.payload || {}, sender || {})) });
        return;
      }
      default:
        sendResponse({ ok: false, error: '未知外部消息类型。' });
    }
  })().catch((error) => {
    sendResponse({ ok: false, error: error.message || '处理外部请求失败。' });
  });
  return true;
});
