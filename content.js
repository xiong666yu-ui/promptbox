/* PromptBox content script — ChatGPT / Claude / Gemini / Perplexity / Grok / DeepSeek */
(function () {
  'use strict';

  const FREE_PROMPTS = 20;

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

  // Signature "/" + sparkle brand badge matching PromptBox's official icon
  const SLASH_SVG =
    '<svg class="pb-slash-ico" viewBox="0 0 24 24" width="15" height="15" aria-hidden="true">' +
    '<defs><linearGradient id="pb-sg" x1="0" y1="1" x2="1" y2="0">' +
    '<stop offset="0%" stop-color="#8b5cf6"/><stop offset="55%" stop-color="#38bdf8"/><stop offset="100%" stop-color="#67e8f9"/>' +
    '</linearGradient></defs>' +
    '<rect x="1" y="1" width="22" height="22" rx="6" fill="#131624" stroke="rgba(129,140,248,0.45)" stroke-width="1.3"/>' +
    '<path d="M9.2 18.5L15.4 5.5" stroke="url(#pb-sg)" stroke-width="2.6" stroke-linecap="round"/>' +
    '<path d="M17.8 6.8l.55 1.45 1.45.55-1.45.55-.55 1.45-.55-1.45-1.45-.55 1.45-.55z" fill="#67e8f9"/>' +
    '</svg>';

  const MULTILINE_NAMES = /^(code|text|context|draft|email|article|content|snippet|input|body|passage|transcript|diff|logs?|sql|json)$/i;

  let prompts = [];
  let folders = DEFAULT_FOLDERS;
  let pro = false;
  let activeEditor = null;
  let slashInfo = null;
  let menuEl = null;
  let menuIndex = 0;
  let actionsList = []; // unified navigable list: prompt items + optional quick-save action
  let varModal = null;
  let modalMode = null; // 'vars' | 'save'
  let pendingItem = null;
  let pendingVars = [];
  let toastEl = null;

  // ---------- state ----------
  function loadState() {
    chrome.storage.local.get(['prompts', 'folders', 'pb_pro'], (res) => {
      prompts = Array.isArray(res.prompts) && res.prompts.length ? res.prompts : DEFAULT_PROMPTS;
      folders = Array.isArray(res.folders) && res.folders.length ? res.folders : DEFAULT_FOLDERS;
      pro = res.pb_pro === true;
    });
  }
  chrome.storage.onChanged.addListener((changes) => {
    if (changes.prompts) prompts = changes.prompts.newValue || [];
    if (changes.folders) folders = changes.folders.newValue || DEFAULT_FOLDERS;
    if (changes.pb_pro) pro = changes.pb_pro.newValue === true;
  });
  PBPayment.init();
  loadState();

  function folderName(id) {
    const f = folders.find((x) => x.id === id);
    if (!f) return 'General';
    if (f.name === '\u901a\u7528') return 'General';
    if (f.name === '\u7f16\u7a0b') return 'Coding';
    if (f.name === '\u5199\u4f5c') return 'Writing';
    return f.name;
  }

  // ---------- utils ----------
  function esc(s) {
    return String(s).replace(/[&<>"']/g, (c) => (
      { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
    ));
  }
  function isEditable(el) {
    if (!el || !el.tagName) return false;
    return el.tagName === 'TEXTAREA' || el.isContentEditable;
  }
  function getText(el) {
    return el.tagName === 'TEXTAREA' ? el.value : (el.innerText || el.textContent || '');
  }
  function setTextareaValue(el, s) {
    const start = el.selectionStart ?? el.value.length;
    const end = el.selectionEnd ?? el.value.length;
    const next = el.value.slice(0, start) + s + el.value.slice(end);
    const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value').set;
    setter.call(el, next);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.selectionStart = el.selectionEnd = start + s.length;
  }
  function typeInto(el, s) {
    if (el.tagName === 'TEXTAREA') {
      setTextareaValue(el, s);
      return;
    }
    const lines = s.split('\n');
    for (let i = 0; i < lines.length; i++) {
      if (i > 0) document.execCommand('insertLineBreak');
      if (lines[i]) document.execCommand('insertText', false, lines[i]);
    }
  }

  /**
   * Smart variable syntax:
   *   [topic]                          -> single-line text input
   *   [Language=TypeScript]            -> single-line input with default value
   *   [Tone:Professional|Casual|Brief] -> dropdown <select>
   *   [code] / [text] / [notes...]     -> multi-line <textarea>
   */
  function parseVariables(text) {
    const out = [];
    const seen = new Set();
    const re = /\[([^\[\]\n]{1,80})\]/g;
    let m;
    while ((m = re.exec(text))) {
      const raw = m[1];
      if (seen.has(raw)) continue;
      seen.add(raw);

      const colonIdx = raw.indexOf(':');
      const eqIdx = raw.indexOf('=');

      if (colonIdx > 0 && raw.slice(colonIdx + 1).includes('|')) {
        const label = raw.slice(0, colonIdx).trim();
        const options = raw
          .slice(colonIdx + 1)
          .split('|')
          .map((o) => o.trim())
          .filter(Boolean);
        if (options.length) {
          out.push({ raw, label, kind: 'select', options, defaultValue: options[0] });
          continue;
        }
      }

      if (eqIdx > 0) {
        const label = raw.slice(0, eqIdx).trim();
        const defaultValue = raw.slice(eqIdx + 1).trim();
        const isMulti = MULTILINE_NAMES.test(label);
        out.push({ raw, label, kind: isMulti ? 'textarea' : 'text', defaultValue });
        continue;
      }

      const trimmed = raw.trim();
      const trailingDots = trimmed.endsWith('...');
      const cleanLabel = trailingDots ? trimmed.slice(0, -3).trim() || 'Details' : trimmed;
      const isMulti = trailingDots || MULTILINE_NAMES.test(cleanLabel);
      out.push({ raw, label: cleanLabel, kind: isMulti ? 'textarea' : 'text', defaultValue: '' });
    }
    return out;
  }

  const HAS_VAR = /\[[^\[\]\n]{1,80}\]/;

  // ---------- menu ----------
  function ensureMenu() {
    if (menuEl) return menuEl;
    menuEl = document.createElement('div');
    menuEl.id = 'promptbox-menu';
    document.body.appendChild(menuEl);
    return menuEl;
  }

  function positionMenu(menu, editor) {
    const r = editor.getBoundingClientRect();
    const w = Math.min(430, Math.max(300, r.width));
    menu.style.width = w + 'px';
    const left = Math.max(8, Math.min(r.left, window.innerWidth - w - 12));
    menu.style.left = left + 'px';
    const below = window.innerHeight - r.bottom;
    if (below > 360) {
      menu.style.top = (r.bottom + 6) + 'px';
      menu.style.bottom = 'auto';
    } else {
      menu.style.bottom = (window.innerHeight - r.top + 8) + 'px';
      menu.style.top = 'auto';
    }
  }

  function rankPrompts(kw) {
    const sorted = prompts.slice().sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0));
    if (!kw) return sorted.slice(0, 8);
    const starts = [];
    const titleMatch = [];
    const folderMatch = [];
    sorted.forEach((p) => {
      const t = p.title.toLowerCase();
      const fn = folderName(p.folder).toLowerCase();
      if (t.startsWith(kw)) starts.push(p);
      else if (t.includes(kw)) titleMatch.push(p);
      else if (fn.includes(kw)) folderMatch.push(p);
    });
    return starts.concat(titleMatch, folderMatch).slice(0, 8);
  }

  function showMenu(editor, keyword, draftBeforeSlash) {
    const kw = keyword.toLowerCase();
    const matched = rankPrompts(kw);
    actionsList = matched.map((item) => ({ type: 'prompt', item }));

    const canOfferSave = draftBeforeSlash && draftBeforeSlash.length >= 8 && (!kw || 'save'.startsWith(kw));
    if (canOfferSave) {
      actionsList.push({ type: 'save', draft: draftBeforeSlash });
    }

    const menu = ensureMenu();
    menu.innerHTML =
      '<div class="pb-menu-hd">' +
      '<span class="pb-menu-brand">' + SLASH_SVG + ' PROMPTBOX</span>' +
      '<span class="pb-menu-hint">↑↓ Navigate · ⏎ / Tab Insert</span>' +
      '</div>';

    if (!actionsList.length) {
      menuIndex = -1;
      menu.innerHTML +=
        '<div class="pb-empty">No matching prompt — click the PromptBox toolbar icon to add one</div>';
    } else {
      menuIndex = 0;
      actionsList.forEach((entry, i) => {
        const row = document.createElement('div');
        row.className =
          'promptbox-item' +
          (i === 0 ? ' pb-active' : '') +
          (entry.type === 'save' ? ' pb-save-row' : '');

        if (entry.type === 'prompt') {
          const item = entry.item;
          const pinHtml = item.pinned ? '<span class="pb-pin" title="Pinned">★</span>' : '';
          const varBadge = HAS_VAR.test(item.text)
            ? '<span class="pb-tag" title="Dynamic variables">⌗ vars' + (pro ? '' : ' · PRO') + '</span>'
            : '';
          const folderBadge = '<span class="pb-folder">' + esc(folderName(item.folder)) + '</span>';
          row.innerHTML =
            '<div class="pb-row">' +
            '<span class="pb-title">' + SLASH_SVG + pinHtml + '<span>' + esc(item.title) + '</span></span>' +
            '<span class="pb-badges">' + folderBadge + varBadge + '</span>' +
            '</div>' +
            '<div class="pb-preview">' + esc(item.text.replace(/\s+/g, ' ').slice(0, 92)) + '</div>';
        } else {
          const atCap = !pro && prompts.length >= FREE_PROMPTS;
          const capBadge = atCap ? '<span class="pb-tag">PRO</span>' : '<span class="pb-tag">+ Save</span>';
          row.innerHTML =
            '<div class="pb-row">' +
            '<span class="pb-title">' + SLASH_SVG + '<span>Save current draft to PromptBox</span></span>' +
            '<span class="pb-badges">' + capBadge + '</span>' +
            '</div>' +
            '<div class="pb-preview">Save "' + esc(entry.draft.replace(/\s+/g, ' ').slice(0, 72)) + '" to your prompt library</div>';
        }

        row.onmousedown = (e) => {
          e.preventDefault();
          e.stopPropagation();
          executeEntry(entry);
        };
        menu.appendChild(row);
      });
    }

    menu.style.display = 'block';
    positionMenu(menu, editor);
  }

  function hideMenu() {
    if (menuEl) menuEl.style.display = 'none';
    actionsList = [];
    menuIndex = 0;
  }

  function moveSel(dir) {
    if (!actionsList.length) return;
    menuIndex = (menuIndex + dir + actionsList.length) % actionsList.length;
    const rows = menuEl.querySelectorAll('.promptbox-item');
    rows.forEach((r, i) => r.classList.toggle('pb-active', i === menuIndex));
    if (rows[menuIndex]) rows[menuIndex].scrollIntoView({ block: 'nearest' });
  }

  // ---------- insert & execute ----------
  function stripTrailingSlashToken() {
    const ed = activeEditor;
    if (!ed || !isEditable(ed) || !slashInfo || slashInfo.len <= 0) return;
    ed.focus();
    if (ed.tagName === 'TEXTAREA') {
      const next = ed.value.slice(0, slashInfo.start).replace(/[ \t]+$/, '');
      const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(ed), 'value').set;
      setter.call(ed, next);
      ed.dispatchEvent(new Event('input', { bubbles: true }));
      ed.selectionStart = ed.selectionEnd = next.length;
    } else {
      for (let i = 0; i < slashInfo.len; i++) document.execCommand('delete');
    }
  }

  function copyFallback(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(
        () => showInfoToast('Copied to clipboard — press Ctrl+V to paste'),
        () => showInfoToast('Could not auto-insert; please copy from PromptBox popup')
      );
    } else {
      showInfoToast('Could not auto-insert; please copy from PromptBox popup');
    }
  }

  function insertFinal(text) {
    hideMenu();
    closeModal();
    const ed = activeEditor;
    if (!ed || !isEditable(ed)) {
      copyFallback(text);
      activeEditor = null;
      slashInfo = null;
      return;
    }
    ed.focus();
    const before = getText(ed) || '';
    const slashLen = slashInfo && slashInfo.len > 0 ? slashInfo.len : 0;
    if (slashLen > 0) {
      if (ed.tagName === 'TEXTAREA') {
        const next = ed.value.slice(0, slashInfo.start) + text;
        const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(ed), 'value').set;
        setter.call(ed, next);
        ed.dispatchEvent(new Event('input', { bubbles: true }));
        ed.selectionStart = ed.selectionEnd = slashInfo.start + text.length;
      } else {
        for (let i = 0; i < slashLen; i++) document.execCommand('delete');
        typeInto(ed, text);
      }
    } else {
      typeInto(ed, text);
    }
    const after = getText(ed) || '';
    if (ed.tagName !== 'TEXTAREA' && text.length > 0 && after.length <= before.length - slashLen) {
      copyFallback(text);
    }
    activeEditor = null;
    slashInfo = null;
  }

  function executeEntry(entry) {
    if (!entry) return;
    if (entry.type === 'save') {
      if (!pro && prompts.length >= FREE_PROMPTS) {
        stripTrailingSlashToken();
        hideMenu();
        showUpgradeToast(`Free tier saves up to ${FREE_PROMPTS} prompts — unlock unlimited with Pro`);
        return;
      }
      openQuickSaveModal(entry.draft);
      return;
    }
    const item = entry.item;
    if (HAS_VAR.test(item.text)) {
      const parsed = parseVariables(item.text);
      const hasAdvancedVar = parsed.some(
        (v) => v.kind === 'select' || v.kind === 'textarea' || Boolean(v.defaultValue)
      );
      if (hasAdvancedVar && !pro) {
        showUpgradeToast('Advanced variables (dropdowns, defaults & code blocks) are a Pro feature');
        return;
      }
      openVarModal(item);
      return;
    }
    insertFinal(item.text);
  }

  // ---------- smart variable & quick-save modals ----------
  function openVarModal(item) {
    closeModal();
    hideMenu();
    modalMode = 'vars';
    pendingItem = item;
    pendingVars = parseVariables(item.text);

    varModal = document.createElement('div');
    varModal.id = 'pb-var-modal';

    const fieldsHtml = pendingVars
      .map((v, idx) => {
        if (v.kind === 'select') {
          const opts = v.options
            .map((o) => '<option value="' + esc(o) + '">' + esc(o) + '</option>')
            .join('');
          return (
            '<label class="pb-var-label">' +
            esc(v.label) +
            '<select class="pb-var-input" data-idx="' + idx + '">' + opts + '</select></label>'
          );
        }
        if (v.kind === 'textarea') {
          return (
            '<label class="pb-var-label">' +
            esc(v.label) +
            '<textarea class="pb-var-input pb-var-textarea" data-idx="' +
            idx +
            '" placeholder="Paste or type ' +
            esc(v.label.toLowerCase()) +
            '…">' +
            esc(v.defaultValue || '') +
            '</textarea></label>'
          );
        }
        return (
          '<label class="pb-var-label">' +
          esc(v.label) +
          '<input class="pb-var-input" data-idx="' +
          idx +
          '" value="' +
          esc(v.defaultValue || '') +
          '" placeholder="Enter ' +
          esc(v.label.toLowerCase()) +
          '…" autocomplete="off"></label>'
        );
      })
      .join('');

    varModal.innerHTML =
      '<div class="pb-var-card">' +
      '<div class="pb-var-title">' + SLASH_SVG + '<span>' + esc(item.title) + '</span></div>' +
      fieldsHtml +
      '<div class="pb-var-foot">' +
      '<span class="pb-var-kbd">Ctrl+⏎ to insert · Esc to cancel</span>' +
      '<div class="pb-var-actions">' +
      '<button type="button" class="pb-var-cancel">Cancel</button>' +
      '<button type="button" class="pb-var-ok">Insert ⏎</button>' +
      '</div></div></div>';

    document.body.appendChild(varModal);
    varModal.querySelector('.pb-var-ok').onclick = () => submitModal();
    varModal.querySelector('.pb-var-cancel').onclick = () => closeModal();
    varModal.onclick = (e) => {
      if (e.target === varModal) closeModal();
    };
    const first = varModal.querySelector('.pb-var-input');
    if (first) {
      setTimeout(() => {
        first.focus();
        if (first.select && first.tagName === 'INPUT') first.select();
      }, 30);
    }
  }

  function openQuickSaveModal(draftText) {
    stripTrailingSlashToken();
    closeModal();
    hideMenu();
    modalMode = 'save';

    const folderOpts = folders
      .map((f) => '<option value="' + esc(f.id) + '">' + esc(folderName(f.id)) + '</option>')
      .join('');

    varModal = document.createElement('div');
    varModal.id = 'pb-var-modal';
    varModal.innerHTML =
      '<div class="pb-var-card">' +
      '<div class="pb-var-title">' + SLASH_SVG + '<span>Save Draft to PromptBox</span></div>' +
      '<label class="pb-var-label">Prompt title' +
      '<input class="pb-var-input" id="pb-qs-title" placeholder="e.g. API design reviewer" autocomplete="off"></label>' +
      '<label class="pb-var-label">Folder' +
      '<select class="pb-var-input" id="pb-qs-folder">' + folderOpts + '</select></label>' +
      '<label class="pb-var-label">Prompt text (tip: use [var] or [Tone:A|B] for placeholders)' +
      '<textarea class="pb-var-input pb-var-textarea" id="pb-qs-text">' + esc(draftText) + '</textarea></label>' +
      '<div class="pb-var-foot">' +
      '<span class="pb-var-kbd">Ctrl+⏎ to save</span>' +
      '<div class="pb-var-actions">' +
      '<button type="button" class="pb-var-cancel">Cancel</button>' +
      '<button type="button" class="pb-var-ok">Save Prompt</button>' +
      '</div></div></div>';

    document.body.appendChild(varModal);
    varModal.querySelector('.pb-var-ok').onclick = () => submitModal();
    varModal.querySelector('.pb-var-cancel').onclick = () => closeModal();
    varModal.onclick = (e) => {
      if (e.target === varModal) closeModal();
    };
    const titleInp = varModal.querySelector('#pb-qs-title');
    if (titleInp) setTimeout(() => titleInp.focus(), 30);
  }

  function submitModal() {
    if (!varModal) return;

    if (modalMode === 'save') {
      const titleInp = varModal.querySelector('#pb-qs-title');
      const folderSel = varModal.querySelector('#pb-qs-folder');
      const textInp = varModal.querySelector('#pb-qs-text');
      const title = (titleInp && titleInp.value.trim()) || '';
      const text = (textInp && textInp.value.trim()) || '';
      if (!title || !text) {
        if (titleInp && !title) titleInp.focus();
        return;
      }
      const next = [
        {
          id: Date.now().toString(),
          title,
          text,
          folder: (folderSel && folderSel.value) || 'general',
          pinned: false
        }
      ].concat(prompts);
      prompts = next;
      chrome.storage.local.set({ prompts: next });
      closeModal();
      showInfoToast('Saved "' + title + '" to PromptBox ✓');
      return;
    }

    if (!pendingItem) return;
    let text = pendingItem.text;
    varModal.querySelectorAll('.pb-var-input').forEach((inp) => {
      const idx = Number(inp.dataset.idx);
      const spec = pendingVars[idx];
      if (!spec) return;
      const val = (inp.value || '').trim() || spec.defaultValue || '[' + spec.label + ']';
      text = text.split('[' + spec.raw + ']').join(val);
    });
    insertFinal(text);
  }

  function closeModal() {
    if (varModal) {
      varModal.remove();
      varModal = null;
    }
    modalMode = null;
    pendingItem = null;
    pendingVars = [];
  }

  // ---------- toasts ----------
  function showUpgradeToast(msg) {
    hideMenu();
    if (toastEl) toastEl.remove();
    toastEl = document.createElement('div');
    toastEl.id = 'pb-toast';
    toastEl.innerHTML =
      SLASH_SVG +
      '<span>' + esc(msg) + ' — $6.99 one-time lifetime license.</span>' +
      '<button type="button">Upgrade</button>';
    toastEl.querySelector('button').onclick = () => {
      PBPayment.openUpgrade();
      toastEl.remove();
      toastEl = null;
    };
    document.body.appendChild(toastEl);
    setTimeout(() => {
      if (toastEl) {
        toastEl.remove();
        toastEl = null;
      }
    }, 8000);
  }

  function showInfoToast(msg) {
    if (toastEl) toastEl.remove();
    toastEl = document.createElement('div');
    toastEl.id = 'pb-toast';
    toastEl.innerHTML = SLASH_SVG + '<span>' + esc(msg) + '</span>';
    document.body.appendChild(toastEl);
    setTimeout(() => {
      if (toastEl) {
        toastEl.remove();
        toastEl = null;
      }
    }, 3200);
  }

  // ---------- events ----------
  document.addEventListener(
    'input',
    (e) => {
      const ed = e.target;
      if (!isEditable(ed)) return;
      const raw = getText(ed) || '';
      const m = raw.match(/(?:^|[\t\n\r ])\/([^\s/]*)$/);
      if (m) {
        activeEditor = ed;
        const slashStart = m.index + m[0].length - (m[1].length + 1);
        slashInfo = {
          start: slashStart,
          len: m[1].length + 1
        };
        const draftBefore = raw.slice(0, slashStart).trim();
        showMenu(ed, m[1], draftBefore);
      } else if (!varModal) {
        hideMenu();
      }
    },
    true
  );

  document.addEventListener(
    'keydown',
    (e) => {
      if (varModal) {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          closeModal();
        } else if (e.key === 'Enter' && !e.isComposing) {
          const isTextarea = e.target && e.target.tagName === 'TEXTAREA';
          if (!isTextarea || e.ctrlKey || e.metaKey) {
            e.preventDefault();
            e.stopPropagation();
            submitModal();
          }
        }
        return;
      }
      if (e.altKey && !e.ctrlKey && !e.metaKey && e.key.toLowerCase() === 'p') {
        const targetEd = isEditable(document.activeElement) ? document.activeElement : activeEditor;
        if (targetEd && isEditable(targetEd)) {
          e.preventDefault();
          e.stopPropagation();
          activeEditor = targetEd;
          slashInfo = { start: 0, len: 0 };
          showMenu(targetEd, '', (getText(targetEd) || '').trim());
          return;
        }
      }
      const menuOpen = menuEl && menuEl.style.display === 'block';
      if (!menuOpen) return;
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        e.stopPropagation();
        moveSel(1);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        e.stopPropagation();
        moveSel(-1);
      } else if ((e.key === 'Enter' || e.key === 'Tab') && !e.isComposing) {
        if (menuIndex >= 0 && actionsList[menuIndex]) {
          e.preventDefault();
          e.stopPropagation();
          executeEntry(actionsList[menuIndex]);
        }
      } else if (e.key === 'Escape') {
        e.preventDefault();
        hideMenu();
      }
    },
    true
  );

  document.addEventListener('click', (e) => {
    if (menuEl && !menuEl.contains(e.target)) hideMenu();
  });
})();
