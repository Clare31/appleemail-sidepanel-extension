(function attachAppleEmailSidepanel(windowScope) {
  const dom = {
    dropZone: document.getElementById('drop-zone'),
    fileInput: document.getElementById('file-input'),
    selectFileBtn: document.getElementById('select-file-btn'),
    importBtn: document.getElementById('import-btn'),
    pendingSummary: document.getElementById('pending-summary'),
    importErrors: document.getElementById('import-errors'),
    syncStatus: document.getElementById('sync-status'),
    countActive: document.getElementById('count-active'),
    countTrash: document.getElementById('count-trash'),
    currentEmail: document.getElementById('current-email'),
    accountList: document.getElementById('account-list'),
    trashDetails: document.getElementById('trash-details'),
    trashSummary: document.getElementById('trash-summary'),
    trashList: document.getElementById('trash-list'),
    clearTrashBtn: document.getElementById('clear-trash-btn'),
    accountCardTemplate: document.getElementById('account-card-template'),
  };

  let state = AppleEmailStorage.normalizeState({});
  let pendingImport = null;

  function setSyncStatus(text) {
    dom.syncStatus.textContent = text;
  }

  function formatDateTime(timestamp) {
    const numeric = Number(timestamp);
    if (!Number.isFinite(numeric) || numeric <= 0) {
      return '未更新';
    }
    return new Date(numeric).toLocaleString('zh-CN', {
      hour12: false,
    });
  }

  function setPendingImport(nextPending) {
    pendingImport = nextPending;
    dom.importBtn.disabled = !pendingImport?.accounts?.length;
    if (!pendingImport) {
      dom.pendingSummary.textContent = '暂未选择文件。';
      dom.importErrors.hidden = true;
      dom.importErrors.textContent = '';
      return;
    }

    dom.pendingSummary.textContent = `${pendingImport.fileName || '未命名文件'}：待导入 ${pendingImport.accounts.length} 个邮箱。`;
    if (pendingImport.errors.length > 0) {
      dom.importErrors.hidden = false;
      dom.importErrors.textContent = pendingImport.errors.join('\n');
    } else {
      dom.importErrors.hidden = true;
      dom.importErrors.textContent = '';
    }
  }

  async function sendMessage(type, payload = {}) {
    const response = await chrome.runtime.sendMessage({ type, payload });
    if (!response?.ok) {
      throw new Error(response?.error || '请求失败');
    }
    return response;
  }

  function createButton(label, className, onClick) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = className;
    button.textContent = label;
    button.addEventListener('click', onClick);
    return button;
  }

  function fallbackCopyText(value) {
    const textarea = document.createElement('textarea');
    textarea.value = String(value || '');
    textarea.setAttribute('readonly', 'readonly');
    textarea.style.position = 'fixed';
    textarea.style.top = '-9999px';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();

    try {
      return document.execCommand('copy');
    } finally {
      textarea.remove();
    }
  }

  function renderMetaLines(container, lines) {
    container.textContent = '';
    lines.forEach((line) => {
      const row = document.createElement('div');
      row.textContent = line;
      container.appendChild(row);
    });
  }

  async function copyText(value, successText) {
    const text = String(value || '');
    let copied = false;

    if (navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(text);
        copied = true;
      } catch {
      }
    }

    if (!copied) {
      copied = fallbackCopyText(text);
    }

    if (!copied) {
      throw new Error('复制失败，请重试。');
    }

    setSyncStatus(successText);
    setTimeout(() => {
      if (dom.syncStatus.textContent === successText) {
        setSyncStatus('已同步');
      }
    }, 1800);
  }

  async function hydrateState() {
    setSyncStatus('加载中...');
    const response = await sendMessage('GET_STATE');
    state = AppleEmailStorage.normalizeState(response.state || {});
    render();
    setSyncStatus('已同步');
  }

  function renderEmpty(container, text) {
    container.innerHTML = '';
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    empty.textContent = text;
    container.appendChild(empty);
  }

  function renderAccountCard(account, { trashMode = false } = {}) {
    const node = dom.accountCardTemplate.content.firstElementChild.cloneNode(true);
    node.classList.toggle('is-current', Boolean(account.current));
    node.classList.toggle('is-trash', Boolean(trashMode));
    node.classList.toggle('is-registered', Boolean(account.registered) && !trashMode);

    const emailNode = node.querySelector('.account-email');
    const noteNode = node.querySelector('.account-note');
    const badgeNode = node.querySelector('.account-badge');
    const metaNode = node.querySelector('.account-meta');
    const codeValueNode = node.querySelector('.code-value');
    const errorNode = node.querySelector('.account-error');
    const actionsNode = node.querySelector('.account-actions');

    emailNode.textContent = account.email;
    noteNode.textContent = account.passwordOrNote ? `备注：${account.passwordOrNote}` : '备注：未填写';
    badgeNode.textContent = trashMode
      ? '垃圾箱'
      : (account.current ? '当前使用' : (account.registered ? '已注册' : '待使用'));
    badgeNode.classList.toggle('is-trash', trashMode);
    badgeNode.classList.toggle('is-registered', Boolean(account.registered) && !trashMode && !account.current);
    renderMetaLines(metaNode, [
      `更新：${formatDateTime(account.latestCodeAt || account.lastPolledAt)}`,
      ...(account.registered ? [`注册：已注册（${formatDateTime(account.registeredAt)}）`] : []),
    ]);
    codeValueNode.textContent = account.latestCode || '待收码';

    if (account.lastError) {
      errorNode.hidden = false;
      errorNode.textContent = account.lastError;
    } else {
      errorNode.hidden = true;
      errorNode.textContent = '';
    }

    if (trashMode) {
      actionsNode.appendChild(createButton('恢复邮箱', 'btn btn-secondary', async () => {
        setSyncStatus('恢复中...');
        const response = await sendMessage('RESTORE_ACCOUNT_FROM_TRASH', { accountId: account.id });
        state = AppleEmailStorage.normalizeState(response.state || {});
        render();
        setSyncStatus('已恢复');
      }));
      actionsNode.appendChild(createButton('彻底删除', 'btn btn-danger', async () => {
        setSyncStatus('删除中...');
        const response = await sendMessage('DELETE_ACCOUNT', { accountId: account.id });
        state = AppleEmailStorage.normalizeState(response.state || {});
        render();
        setSyncStatus('已删除');
      }));
      return node;
    }

    actionsNode.appendChild(createButton('复制邮箱', 'btn btn-primary', async () => {
      setSyncStatus('复制并切换中...');
      const copyPromise = copyText(account.email, '邮箱已复制');
      const response = await sendMessage('SET_CURRENT_ACCOUNT', { accountId: account.id });
      state = AppleEmailStorage.normalizeState(response.state || {});
      render();
      await copyPromise;
    }));

    actionsNode.appendChild(createButton('设为当前', 'btn btn-secondary', async () => {
      setSyncStatus('切换中...');
      const response = await sendMessage('SET_CURRENT_ACCOUNT', { accountId: account.id });
      state = AppleEmailStorage.normalizeState(response.state || {});
      render();
      setSyncStatus(response.warning ? `已切换，${response.warning}` : '已切换');
    }));

    actionsNode.appendChild(createButton('刷新验证码', 'btn btn-secondary', async () => {
      setSyncStatus('刷新验证码中...');
      const response = await sendMessage('POLL_ACCOUNT_NOW', { accountId: account.id });
      state = AppleEmailStorage.normalizeState(response.state || {});
      render();
      setSyncStatus(response.account?.latestCode ? '验证码已更新' : '已刷新');
    }));

    actionsNode.appendChild(createButton('复制验证码', 'btn btn-secondary', async () => {
      if (!account.latestCode) {
        setSyncStatus('当前没有可复制的验证码');
        return;
      }
      await copyText(account.latestCode, '验证码已复制');
    }));

    actionsNode.appendChild(createButton('移入垃圾箱', 'btn btn-danger', async () => {
      setSyncStatus('移入垃圾箱中...');
      const response = await sendMessage('MOVE_ACCOUNT_TO_TRASH', { accountId: account.id });
      state = AppleEmailStorage.normalizeState(response.state || {});
      render();
      setSyncStatus('已移入垃圾箱');
    }));

    return node;
  }

  function render() {
    const activeAccounts = state.accounts.filter((account) => !account.inTrash);
    const trashAccounts = state.accounts.filter((account) => account.inTrash);
    const currentAccount = activeAccounts.find((account) => account.current) || null;

    dom.countActive.textContent = String(activeAccounts.length);
    dom.countTrash.textContent = String(trashAccounts.length);
    dom.currentEmail.textContent = currentAccount?.email || '未选择';
    dom.trashSummary.textContent = `${trashAccounts.length} 个邮箱`;
    dom.clearTrashBtn.disabled = trashAccounts.length === 0;

    dom.accountList.innerHTML = '';
    dom.trashList.innerHTML = '';

    if (!activeAccounts.length) {
      renderEmpty(dom.accountList, '还没有有效邮箱，先导入 txt 文件。');
    } else {
      activeAccounts.forEach((account) => {
        dom.accountList.appendChild(renderAccountCard(account));
      });
    }

    if (!trashAccounts.length) {
      renderEmpty(dom.trashList, '垃圾箱为空。');
    } else {
      trashAccounts.forEach((account) => {
        dom.trashList.appendChild(renderAccountCard(account, { trashMode: true }));
      });
    }
  }

  async function readFile(file) {
    const text = await file.text();
    const parsed = AppleEmailParser.parseTokenText(text);
    setPendingImport({
      fileName: file.name,
      accounts: parsed.accounts,
      errors: parsed.errors,
    });
    dom.fileInput.value = '';
  }

  function bindDropZone() {
    ['dragenter', 'dragover'].forEach((eventName) => {
      dom.dropZone.addEventListener(eventName, (event) => {
        event.preventDefault();
        dom.dropZone.classList.add('is-dragover');
      });
    });

    ['dragleave', 'drop'].forEach((eventName) => {
      dom.dropZone.addEventListener(eventName, (event) => {
        event.preventDefault();
        if (eventName === 'drop') {
          const file = event.dataTransfer?.files?.[0];
          if (file) {
            readFile(file).catch((error) => setSyncStatus(error.message));
          }
        }
        dom.dropZone.classList.remove('is-dragover');
      });
    });
  }

  function bindEvents() {
    bindDropZone();

    dom.selectFileBtn.addEventListener('click', () => {
      dom.fileInput.click();
    });

    dom.fileInput.addEventListener('change', async () => {
      const file = dom.fileInput.files?.[0];
      if (!file) {
        return;
      }
      await readFile(file);
    });

    dom.importBtn.addEventListener('click', async () => {
      if (!pendingImport?.accounts?.length) {
        return;
      }
      setSyncStatus('导入中...');
      const response = await sendMessage('IMPORT_ACCOUNTS', {
        fileName: pendingImport.fileName,
        accounts: pendingImport.accounts,
      });
      state = AppleEmailStorage.normalizeState(response.state || {});
      render();
      setPendingImport(null);
      setSyncStatus(`已导入 ${response.importedCount} 个，跳过 ${response.skippedCount} 个`);
    });

    dom.clearTrashBtn.addEventListener('click', async () => {
      setSyncStatus('清空垃圾箱中...');
      const response = await sendMessage('CLEAR_TRASH');
      state = AppleEmailStorage.normalizeState(response.state || {});
      render();
      setSyncStatus('垃圾箱已清空');
    });

    chrome.storage.onChanged.addListener(async (changes, areaName) => {
      if (areaName !== 'local' || !changes[AppleEmailStorage.STORAGE_KEY]) {
        return;
      }
      state = AppleEmailStorage.normalizeState(changes[AppleEmailStorage.STORAGE_KEY].newValue || {});
      render();
      setSyncStatus('已同步');
    });
  }

  bindEvents();
  hydrateState().catch((error) => {
    setSyncStatus(error.message || '加载失败');
  });
})(window);
