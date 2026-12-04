/* PromptBox popup logic — 100% English UI, search, edit, copy, pin & variable chips */
const FREE_PROMPTS = 20;
const FREE_CUSTOM_FOLDERS = 5;

const DEFAULT_FOLDERS = [
  { id: 'general', name: 'General', preset: true },
  { id: 'coding', name: 'Coding', preset: true },
  { id: 'writing', name: 'Writing', preset: true }
];

const DEFAULT_PROMPTS = [
  {
    id: '1',
    title: 'Code review & refactor',
    folder: 'coding',
    pinned: true,
    text: 'Review the following [Language=TypeScript] code for bugs, edge cases, and performance bottlenecks, then provide a clean refactored version:\n\n[code]'
  },
  {
    id: '2',
    title: 'Polish & rewrite text',
    folder: 'writing',
    pinned: true,
    text: 'Rewrite the following text in a [Tone:Professional|Concise|Friendly|Academic] tone while preserving its exact meaning:\n\n[text]'
  },
  {
    id: '3',
    title: 'Key takeaways summary',
    folder: 'general',
    pinned: false,
    text: 'Summarize the core conclusions, key trade-offs, and concrete next steps from the text below into 5 clear bullet points:\n\n'
  },
  {
    id: '4',
    title: 'Explain from first principles',
    folder: 'general',
    pinned: false,
    text: 'Explain this topic step by step from first principles, using a concrete real-world example and avoiding unnecessary jargon:\n\n'
  }
];

let prompts = [];
let folders = [];
let pro = false;
let activeFolder = 'all';
let searchQuery = '';
let editingId = null;

const $ = (id) => document.getElementById(id);
const editorBox = $('editor-box');
const editorHead = $('editor-head');
const editorLabel = $('editor-label');
const cancelEditBtn = $('cancel-edit-btn');
const titleInput = $('title-input');
const textInput = $('text-input');
const addBtn = $('add-btn');
const searchInput = $('search-input');
const listEl = $('prompt-list');
const quotaEl = $('quota');
const planBadge = $('plan-badge');
const upgradeBtn = $('upgrade-btn');
const folderBar = $('folder-bar');
const folderSelect = $('folder-select');
const exportBtn = $('export-btn');
const importBtn = $('import-btn');
const importFile = $('import-file');
const licenseInput = $('license-input');
const licenseBtn = $('license-btn');
const licenseNote = $('license-note');

const VAR_RE = /\[[^\[\]\n]{1,80}\]/;

const LEGACY_FOLDER_MAP = { '\u901a\u7528': 'General', '\u7f16\u7a0b': 'Coding', '\u5199\u4f5c': 'Writing' };

function normalizeFolders(rawFolders) {
  if (!Array.isArray(rawFolders) || !rawFolders.length) return DEFAULT_FOLDERS;
  return rawFolders.map((f) => {
    if (f && f.preset && LEGACY_FOLDER_MAP[f.name]) {
      return { ...f, name: LEGACY_FOLDER_MAP[f.name] };
    }
    return f;
  });
}

function load() {
  return new Promise((resolve) => {
    chrome.storage.local.get(['prompts', 'folders', 'pb_pro'], (res) => {
      prompts = Array.isArray(res.prompts) && res.prompts.length ? res.prompts : DEFAULT_PROMPTS;
      folders = normalizeFolders(res.folders);
      pro = res.pb_pro === true;
      if (!res.prompts || !res.folders) {
        chrome.storage.local.set({ prompts, folders });
      }
      render();
      resolve();
    });
  });
}

function save(cb) {
  chrome.storage.local.set({ prompts, folders }, cb || render);
}

function folderName(id) {
  const f = folders.find((x) => x.id === id);
  return f ? f.name : 'General';
}

function sortPrompts(list) {
  return list.slice().sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0));
}

// ---------- render ----------
function render() {
  renderPlan();
  renderFolders();
  renderSelect();
  renderEditorState();
  renderList();
}

function renderPlan() {
  planBadge.textContent = pro ? 'PRO' : 'FREE';
  planBadge.className = 'badge ' + (pro ? 'pro' : 'free');
  quotaEl.textContent = pro
    ? 'Unlimited prompts · smart variables · JSON backup · lifetime license'
    : `${prompts.length}/${FREE_PROMPTS} prompts · ${folders.filter((f) => !f.preset).length}/${FREE_CUSTOM_FOLDERS} custom folders`;
  upgradeBtn.textContent = pro ? '✓ Pro Active' : 'Upgrade $6.99';

  if (pro) {
    licenseInput.hidden = true;
    licenseBtn.textContent = 'Deactivate this device';
    licenseNote.className = 'license-note ok';
    licenseNote.textContent =
      'Licensed ✓' +
      (PBPayment.getInstanceId() ? ' · device id …' + String(PBPayment.getInstanceId()).slice(-6) : '');
  } else {
    licenseInput.hidden = false;
    licenseBtn.textContent = 'Activate';
    licenseNote.className = 'license-note';
    licenseNote.textContent =
      'After checkout you\u2019ll receive a license key by email \u2014 paste it here to unlock Pro.';
  }
}

function renderEditorState() {
  if (editingId) {
    editorBox.classList.add('editing');
    editorHead.hidden = false;
    editorLabel.textContent = 'Editing prompt';
    addBtn.textContent = '✓ Update Prompt';
  } else {
    editorBox.classList.remove('editing');
    editorHead.hidden = true;
    addBtn.textContent = '+ Save Prompt';
  }
}

function renderFolders() {
  folderBar.innerHTML = '';
  const mk = (label, key, extra, cls) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'chip' + (activeFolder === key ? ' on' : '') + (cls ? ' ' + cls : '');
    b.innerHTML = label;
    if (extra) b.appendChild(extra);
    b.onclick = () => {
      if (!extra) {
        activeFolder = key;
        render();
      }
    };
    return b;
  };
  folderBar.appendChild(mk(`All <span class="cnt">${prompts.length}</span>`, 'all'));
  folders.forEach((f) => {
    const count = prompts.filter((p) => p.folder === f.id).length;
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'chip' + (activeFolder === f.id ? ' on' : '');
    b.innerHTML = `${esc(folderName(f.id))} <span class="cnt">${count}</span>`;
    b.onclick = () => {
      activeFolder = f.id;
      render();
    };
    if (!f.preset) {
      const fx = document.createElement('span');
      fx.className = 'fx';
      fx.textContent = '×';
      fx.title = 'Delete folder';
      fx.onclick = (e) => {
        e.stopPropagation();
        if (!confirm(`Delete folder "${f.name}"? Prompts inside will move to General.`)) return;
        folders = folders.filter((x) => x.id !== f.id);
        prompts.forEach((p) => {
          if (p.folder === f.id) p.folder = 'general';
        });
        if (activeFolder === f.id) activeFolder = 'all';
        save();
      };
      b.appendChild(fx);
    }
    folderBar.appendChild(b);
  });
  const add = document.createElement('button');
  add.type = 'button';
  add.className = 'chip add';
  add.textContent = '+ folder';
  add.title = pro ? 'New folder' : `New folder (free: max ${FREE_CUSTOM_FOLDERS} custom)`;
  add.onclick = newFolder;
  folderBar.appendChild(add);
}

function renderSelect() {
  const prev = folderSelect.value;
  folderSelect.innerHTML = '';
  folders.forEach((f) => {
    const o = document.createElement('option');
    o.value = f.id;
    o.textContent = f.name;
    folderSelect.appendChild(o);
  });
  if (prev && folders.some((f) => f.id === prev)) {
    folderSelect.value = prev;
  }
}

function renderList() {
  listEl.innerHTML = '';
  const q = searchQuery.trim().toLowerCase();
  let shown = activeFolder === 'all' ? prompts : prompts.filter((p) => p.folder === activeFolder);
  if (q) {
    shown = shown.filter(
      (p) =>
        p.title.toLowerCase().includes(q) ||
        p.text.toLowerCase().includes(q) ||
        folderName(p.folder).toLowerCase().includes(q)
    );
  }
  shown = sortPrompts(shown);

  if (!shown.length) {
    listEl.innerHTML =
      '<div class="card" style="justify-content:center;color:var(--muted);font-size:12px">' +
      (q ? 'No prompts match your search' : 'No prompts in this folder yet') +
      '</div>';
    return;
  }

  shown.forEach((item) => {
    const card = document.createElement('div');
    card.className = 'card';

    const main = document.createElement('div');
    main.className = 'card-main';
    main.title = 'Click to view or edit prompt';
    const hasVar = VAR_RE.test(item.text);
    const tags = hasVar ? `<span class="ptag">⌗ vars${pro ? '' : ' · PRO'}</span>` : '';
    main.innerHTML =
      `<div class="card-title"><span class="slash-mark">/</span>${esc(item.title)} ${tags}</div>` +
      `<div class="card-meta">${esc(folderName(item.folder))} · ${esc(item.text.replace(/\s+/g, ' ').slice(0, 68))}</div>`;
    main.onclick = () => startEdit(item);

    const actions = document.createElement('div');
    actions.className = 'card-actions';

    const pinBtn = document.createElement('button');
    pinBtn.type = 'button';
    pinBtn.className = 'act-btn pin' + (item.pinned ? ' on' : '');
    pinBtn.textContent = item.pinned ? '★' : '☆';
    pinBtn.title = item.pinned ? 'Unpin prompt' : 'Pin to top of / menu';
    pinBtn.onclick = () => {
      item.pinned = !item.pinned;
      save();
    };

    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'act-btn';
    copyBtn.textContent = 'Copy';
    copyBtn.title = 'Copy prompt text to clipboard';
    copyBtn.onclick = async () => {
      try {
        await navigator.clipboard.writeText(item.text);
        copyBtn.textContent = '✓';
        copyBtn.classList.add('copied');
        setTimeout(() => {
          copyBtn.textContent = 'Copy';
          copyBtn.classList.remove('copied');
        }, 1200);
      } catch {
        /* ignore clipboard failure */
      }
    };

    const editBtn = document.createElement('button');
    editBtn.type = 'button';
    editBtn.className = 'act-btn';
    editBtn.textContent = 'Edit';
    editBtn.onclick = () => startEdit(item);

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'act-btn del';
    delBtn.textContent = '×';
    delBtn.title = 'Delete prompt';
    delBtn.onclick = () => {
      if (editingId === item.id) cancelEdit();
      prompts = prompts.filter((p) => p.id !== item.id);
      save();
    };

    actions.appendChild(pinBtn);
    actions.appendChild(copyBtn);
    actions.appendChild(editBtn);
    actions.appendChild(delBtn);

    card.appendChild(main);
    card.appendChild(actions);
    listEl.appendChild(card);
  });
}

function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));
}

// ---------- actions ----------
function startEdit(item) {
  editingId = item.id;
  titleInput.value = item.title;
  textInput.value = item.text;
  if (folders.some((f) => f.id === item.folder)) {
    folderSelect.value = item.folder;
  }
  renderEditorState();
  titleInput.focus();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function cancelEdit() {
  editingId = null;
  titleInput.value = '';
  textInput.value = '';
  renderEditorState();
}

cancelEditBtn.onclick = cancelEdit;

document.querySelectorAll('.vchip').forEach((btn) => {
  btn.onclick = () => {
    const ins = btn.dataset.ins || '[variable]';
    const start = textInput.selectionStart ?? textInput.value.length;
    const end = textInput.selectionEnd ?? textInput.value.length;
    textInput.value = textInput.value.slice(0, start) + ins + textInput.value.slice(end);
    textInput.focus();
    textInput.selectionStart = textInput.selectionEnd = start + ins.length;
  };
});

searchInput.oninput = () => {
  searchQuery = searchInput.value;
  renderList();
};

function newFolder() {
  const name = prompt('New folder name:');
  if (!name || !name.trim()) return;
  if (!pro && folders.filter((f) => !f.preset).length >= FREE_CUSTOM_FOLDERS) {
    alert(
      `Free version allows ${FREE_CUSTOM_FOLDERS} custom folders.\nUpgrade to Pro ($6.99 lifetime) for unlimited folders.`
    );
    return;
  }
  folders.push({ id: 'f' + Date.now(), name: name.trim().slice(0, 20), preset: false });
  save();
}

addBtn.onclick = () => {
  const title = titleInput.value.trim();
  const text = textInput.value.trim();
  if (!title || !text) {
    titleInput.focus();
    return;
  }

  if (editingId) {
    const target = prompts.find((p) => p.id === editingId);
    if (target) {
      target.title = title;
      target.text = text;
      target.folder = folderSelect.value;
    }
    editingId = null;
    save(() => {
      titleInput.value = '';
      textInput.value = '';
      render();
    });
    return;
  }

  if (!pro && prompts.length >= FREE_PROMPTS) {
    alert(
      `Free version allows ${FREE_PROMPTS} saved prompts.\nUpgrade to Pro ($6.99 lifetime) for unlimited prompts & advanced smart variables.`
    );
    return;
  }

  prompts.unshift({
    id: Date.now().toString(),
    title,
    text,
    folder: folderSelect.value,
    pinned: false
  });
  save(() => {
    titleInput.value = '';
    textInput.value = '';
    render();
  });
};

upgradeBtn.onclick = () => {
  PBPayment.openCheckout();
};

licenseBtn.onclick = async () => {
  if (pro) {
    licenseBtn.disabled = true;
    licenseBtn.textContent = 'Deactivating…';
    licenseNote.className = 'license-note';
    licenseNote.textContent = 'Releasing this device seat…';
    try {
      const result = await PBPayment.deactivate();
      licenseBtn.disabled = false;
      if (result.ok) {
        render();
      } else {
        licenseBtn.textContent = 'Deactivate this device';
        licenseNote.className = 'license-note err';
        licenseNote.textContent = result.error;
      }
    } catch {
      licenseBtn.disabled = false;
      licenseBtn.textContent = 'Deactivate this device';
      licenseNote.className = 'license-note err';
      licenseNote.textContent = 'Could not save the deactivation. Your local Pro status is unchanged; try again.';
    }
    return;
  }
  licenseBtn.disabled = true;
  licenseBtn.textContent = 'Verifying…';
  licenseNote.className = 'license-note';
  licenseNote.textContent = 'Contacting license server…';
  const r = await PBPayment.activateLicense(licenseInput.value);
  licenseBtn.disabled = false;
  if (r.ok) {
    licenseInput.value = '';
    render();
  } else {
    licenseBtn.textContent = 'Activate';
    licenseNote.className = 'license-note err';
    licenseNote.textContent = r.error;
  }
};

exportBtn.onclick = () => {
  const blob = new Blob([JSON.stringify({ app: 'promptbox', version: 2, prompts, folders }, null, 2)], {
    type: 'application/json'
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'promptbox-backup.json';
  a.click();
  URL.revokeObjectURL(url);
};

importBtn.onclick = () => {
  importFile.click();
};

importFile.onchange = () => {
  const f = importFile.files[0];
  if (!f) return;
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const data = JSON.parse(reader.result);
      const ps = Array.isArray(data) ? data : data.prompts;
      const fsIn = Array.isArray(data) ? null : data.folders;
      if (!Array.isArray(ps) || ps.some((p) => !p.title || typeof p.text !== 'string')) {
        throw new Error('expected {prompts:[{title,text}...]}');
      }
      if (!pro && prompts.length + ps.length > FREE_PROMPTS) {
        alert(`Import would exceed the free limit of ${FREE_PROMPTS} prompts.`);
        return;
      }
      const key = (p) => p.title + '|' + p.text;
      const have = new Set(prompts.map(key));
      const incoming = ps
        .filter((p) => !have.has(key(p)))
        .map((p) => ({
          id: Date.now().toString() + Math.random().toString(36).slice(2, 6),
          title: p.title,
          text: p.text,
          folder: p.folder || 'general',
          pinned: !!p.pinned
        }));
      if (fsIn) {
        fsIn.forEach((fo) => {
          if (fo && fo.id && fo.name && !folders.some((x) => x.id === fo.id)) {
            folders.push({ id: fo.id, name: fo.name, preset: !!fo.preset });
          }
        });
      }
      prompts = incoming.concat(prompts);
      save();
    } catch (e) {
      alert('Invalid backup file: ' + e.message);
    }
  };
  reader.readAsText(f);
  importFile.value = '';
};

function needPro(msg) {
  alert(msg + '\nUpgrade to Pro ($6.99 lifetime) to unlock it.');
  PBPayment.openCheckout();
}

chrome.storage.onChanged.addListener((changes) => {
  if (changes.prompts) {
    prompts = changes.prompts.newValue || [];
    render();
  }
  if (changes.pb_pro) {
    pro = changes.pb_pro.newValue === true;
    render();
  }
});

PBPayment.init().then(async () => {
  await load();
  const result = await PBPayment.validateStored();
  pro = PBPayment.isPro();
  render();
  if (!result.ok) {
    licenseNote.className = 'license-note err';
    licenseNote.textContent = pro
      ? 'Could not verify your license right now. Pro remains enabled; reopen the popup to retry.'
      : 'Could not verify your license right now. Check your connection and reopen the popup to retry.';
  } else if (result.invalidated) {
    licenseNote.className = 'license-note err';
    licenseNote.textContent = 'This saved license is no longer active. Enter a valid license key to activate Pro again.';
  }
});
