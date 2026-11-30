// Estado de la aplicación
let catalogData = []; // Colecciones completas
let selectedCollection = 'ambar';
let showOnlyIgnored = false;
let statusFilter = 'all'; // 'all' | 'pending' | 'updated'
let c2dFilter = 'all'; // 'all' | 'with_c2d' | 'missing_c2d'
let searchQuery = '';
let openFolders = new Set(); // IDs de carpetas desplegadas
let cartItems = {}; // { file_id: { file, design, qty: 1 } }
let activePasteDesignId = null;
const gcodeInfoCache = new Map();
const gcodePendingRequests = new Map();
let currentModalGcodeInfo = null;
let currentModalContext = null; // { designId, filePath, fileName }
let currentModalTab = 'view'; // 'view' | 'edit'
let gcodePassesEditMode = 'keep'; // 'keep' | 'passes' | 'stepdown'

// Elementos DOM
const searchInput = document.getElementById('searchInput');
const clearSearch = document.getElementById('clearSearch');
const btnRefresh = document.getElementById('btnRefresh');
const btnSyncWindows = document.getElementById('btnSyncWindows');
const btnToggleIgnored = document.getElementById('btnToggleIgnored');
const ignoredCount = document.getElementById('ignoredCount');
const btnToggleCart = document.getElementById('btnToggleCart');
const cartDrawer = document.getElementById('cartDrawer');
const btnCloseDrawer = document.getElementById('btnCloseDrawer');
const cartItemsList = document.getElementById('cartItemsList');
const cartEmptyState = document.getElementById('cartEmptyState');
const cartCount = document.getElementById('cartCount');
const drawerItemCount = document.getElementById('drawerItemCount');
const totalPiecesCount = document.getElementById('totalPiecesCount');
const btnClearCart = document.getElementById('btnClearCart');
const btnCopyClipboard = document.getElementById('btnCopyClipboard');
const btnDownloadTxt = document.getElementById('btnDownloadTxt');
const toast = document.getElementById('toast');
const gcodeModal = document.getElementById('gcodeModal');
const gcodeModalTitle = document.getElementById('gcodeModalTitle');
const gcodeModalSubtitle = document.getElementById('gcodeModalSubtitle');
const gcodeModalBody = document.getElementById('gcodeModalBody');
const btnCopyGcodeSpecs = document.getElementById('btnCopyGcodeSpecs');
const btnGcodeTabView = document.getElementById('btnGcodeTabView');
const btnGcodeTabEdit = document.getElementById('btnGcodeTabEdit');
const gcodeFormAnnouncer = document.getElementById('gcodeFormAnnouncer');

// Secciones principales
const heroAmbar = document.getElementById('heroAmbar');
const heroGuissel = document.getElementById('heroGuissel');
const tabOtros = document.getElementById('tabOtros');
const currentCollectionTitle = document.getElementById('currentCollectionTitle');
const currentFoldersCount = document.getElementById('currentFoldersCount');
const foldersList = document.getElementById('foldersList');

// Estadísticas y filtros Rojo/Verde
const statFolders = document.getElementById('statFolders');
const statDesigns = document.getElementById('statDesigns');
const statPending = document.getElementById('statPending');
const statReady = document.getElementById('statReady');
const statWithC2d = document.getElementById('statWithC2d');
const statMissingC2d = document.getElementById('statMissingC2d');
const statAmbarFolders = document.getElementById('statAmbarFolders');
const statAmbarDesigns = document.getElementById('statAmbarDesigns');
const statGuisselFolders = document.getElementById('statGuisselFolders');
const statGuisselDesigns = document.getElementById('statGuisselDesigns');

const btnFilterAll = document.getElementById('btnFilterAll');
const btnFilterPending = document.getElementById('btnFilterPending');
const btnFilterReady = document.getElementById('btnFilterReady');
const countFilterAll = document.getElementById('countFilterAll');
const countFilterPending = document.getElementById('countFilterPending');
const countFilterReady = document.getElementById('countFilterReady');

const btnFilterC2dAll = document.getElementById('btnFilterC2dAll');
const btnFilterC2dYes = document.getElementById('btnFilterC2dYes');
const btnFilterC2dNo = document.getElementById('btnFilterC2dNo');
const countC2dAll = document.getElementById('countC2dAll');
const countC2dYes = document.getElementById('countC2dYes');
const countC2dNo = document.getElementById('countC2dNo');

document.addEventListener('DOMContentLoaded', () => {
  loadSavedCart();
  fetchCollections();
  setupEventListeners();
});

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function setupEventListeners() {
  let debounceTimer;
  searchInput.addEventListener('input', (e) => {
    clearTimeout(debounceTimer);
    searchQuery = e.target.value.trim();
    clearSearch.style.display = searchQuery ? 'block' : 'none';
    debounceTimer = setTimeout(() => {
      renderCurrentView();
    }, 250);
  });

  clearSearch.addEventListener('click', () => {
    searchInput.value = '';
    searchQuery = '';
    clearSearch.style.display = 'none';
    renderCurrentView();
  });

  btnRefresh.addEventListener('click', async () => {
    showToast('Re-escaneando carpetas, archivos y fotos...');
    btnRefresh.disabled = true;
    try {
      await fetch('/api/refresh-index', { method: 'POST' });
      await fetchCollections();
      showToast('¡Catálogo actualizado!');
    } catch (e) {
      showToast('Error al refrescar catálogo');
    } finally {
      btnRefresh.disabled = false;
    }
  });

  if (btnSyncWindows) {
    btnSyncWindows.addEventListener('click', syncWindowsPreviews);
  }

  btnToggleIgnored.addEventListener('click', () => {
    showOnlyIgnored = !showOnlyIgnored;
    btnToggleIgnored.classList.toggle('active', showOnlyIgnored);
    btnToggleIgnored.textContent = showOnlyIgnored ? '🔙 Ver Catálogo Activo' : `🗑️ Descartados (${ignoredCount.textContent})`;
    renderCurrentView();
  });

  btnToggleCart.addEventListener('click', () => cartDrawer.classList.toggle('open'));
  btnCloseDrawer.addEventListener('click', () => cartDrawer.classList.remove('open'));
  btnClearCart.addEventListener('click', clearCart);
  btnCopyClipboard.addEventListener('click', copyCartToClipboard);
  btnDownloadTxt.addEventListener('click', downloadCartTxt);

  // Escuchar pegado global Ctrl + V
  window.addEventListener('paste', handleGlobalPaste);

  document.addEventListener('click', (e) => {
    if (!e.target.closest('.preview-thumb-box')) {
      clearActivePasteBox();
    }
  });

  if (btnCopyGcodeSpecs) {
    btnCopyGcodeSpecs.addEventListener('click', copyModalGcodeSpecs);
  }
  if (btnGcodeTabView) {
    btnGcodeTabView.addEventListener('click', () => switchGcodeModalTab('view'));
  }
  if (btnGcodeTabEdit) {
    btnGcodeTabEdit.addEventListener('click', () => switchGcodeModalTab('edit'));
  }

  // Fallback light-dismiss en navegadores sin HTMLDialogElement.prototype.closedBy
  if (gcodeModal && !('closedBy' in HTMLDialogElement.prototype)) {
    const isOutside = (e) => {
      const r = gcodeModal.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    let pressedOutside = false;
    gcodeModal.addEventListener('pointerdown', (e) => {
      pressedOutside = isOutside(e);
    });
    gcodeModal.addEventListener('pointerup', (e) => {
      if (pressedOutside && isOutside(e)) gcodeModal.close();
      pressedOutside = false;
    });
  }
}

function setStatusFilter(mode) {
  statusFilter = mode;
  btnFilterAll.classList.toggle('active', mode === 'all');
  btnFilterPending.classList.toggle('active', mode === 'pending');
  btnFilterReady.classList.toggle('active', mode === 'updated');
  btnFilterAll.setAttribute('aria-pressed', String(mode === 'all'));
  btnFilterPending.setAttribute('aria-pressed', String(mode === 'pending'));
  btnFilterReady.setAttribute('aria-pressed', String(mode === 'updated'));
  renderCurrentView();
}

function setC2dFilter(mode) {
  c2dFilter = mode;
  if (btnFilterC2dAll) {
    btnFilterC2dAll.classList.toggle('active', mode === 'all');
    btnFilterC2dAll.setAttribute('aria-pressed', String(mode === 'all'));
  }
  if (btnFilterC2dYes) {
    btnFilterC2dYes.classList.toggle('active', mode === 'with_c2d');
    btnFilterC2dYes.setAttribute('aria-pressed', String(mode === 'with_c2d'));
  }
  if (btnFilterC2dNo) {
    btnFilterC2dNo.classList.toggle('active', mode === 'missing_c2d');
    btnFilterC2dNo.setAttribute('aria-pressed', String(mode === 'missing_c2d'));
  }
  renderCurrentView();
}

// Cargar colecciones desde el backend
async function fetchCollections() {
  try {
    const res = await fetch('/api/collections?filter_type=all');
    const data = await res.json();
    catalogData = data.collections || [];

    const totalPending = data.pending_designs_count ?? 0;
    const totalReady = data.updated_designs_count ?? 0;
    const totalWithC2d = data.with_c2d_designs_count ?? 0;
    const totalMissingC2d = data.missing_c2d_designs_count ?? 0;

    statFolders.textContent = `Carpetas: ${data.total_folders}`;
    statDesigns.textContent = `Diseños: ${data.total_designs}`;
    statPending.textContent = `🔴 Faltan: ${totalPending}`;
    statReady.textContent = `🟢 Listos: ${totalReady}`;
    if (statWithC2d) statWithC2d.textContent = `📐 Con .c2d: ${totalWithC2d}`;
    if (statMissingC2d) statMissingC2d.textContent = `⚠️ Sin .c2d: ${totalMissingC2d}`;
    ignoredCount.textContent = data.ignored_folders_count ?? 0;

    countFilterAll.textContent = totalPending + totalReady;
    countFilterPending.textContent = totalPending;
    countFilterReady.textContent = totalReady;

    const ambarCol = catalogData.find(c => c.id === 'ambar');
    if (ambarCol) {
      statAmbarFolders.textContent = `📁 ${ambarCol.folders_count} Formas`;
      statAmbarDesigns.textContent = `📐 ${ambarCol.total_designs} Diseños`;
    }

    const guisselCol = catalogData.find(c => c.id === 'guissel');
    if (guisselCol) {
      statGuisselFolders.textContent = `📁 ${guisselCol.folders_count} Formas`;
      statGuisselDesigns.textContent = `📐 ${guisselCol.total_designs} Diseños`;
    }

    renderCurrentView();
  } catch (e) {
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    const p = document.createElement('p');
    p.textContent = `Error cargando catálogo: ${e.message}`;
    empty.appendChild(p);
    foldersList.replaceChildren(empty);
  }
}

function selectCollection(colId) {
  selectedCollection = colId;
  heroAmbar.classList.toggle('active', colId === 'ambar');
  heroGuissel.classList.toggle('active', colId === 'guissel');
  tabOtros.classList.toggle('active', colId === 'otros');
  renderCurrentView();
}

function getFilteredDesignsForFolder(folder) {
  const q = searchQuery ? searchQuery.toLowerCase() : '';
  return (folder.designs || []).filter(d => {
    const matchIgnored = showOnlyIgnored ? d.is_ignored : !d.is_ignored;
    if (!matchIgnored) return false;

    if (statusFilter === 'pending' && d.is_updated) return false;
    if (statusFilter === 'updated' && !d.is_updated) return false;

    const hasC2d = Boolean(d.has_c2d);
    if (c2dFilter === 'with_c2d' && !hasC2d) return false;
    if (c2dFilter === 'missing_c2d' && hasC2d) return false;

    if (q) {
      const mFolder = folder.name.toLowerCase().includes(q);
      const mName = d.name.toLowerCase().includes(q);
      const mBroca = (d.available_brocas || []).some(b => b.toLowerCase().includes(q));
      const mDim = (d.available_dimensions || []).some(dm => dm.toLowerCase().includes(q));
      const mFile = (d.variants || []).some(fi => fi.name.toLowerCase().includes(q));
      const mC2d = (d.c2d_files || []).some(fn => fn.toLowerCase().includes(q));
      if (!(mFolder || mName || mBroca || mDim || mFile || mC2d)) return false;
    }
    return true;
  });
}

function renderCurrentView() {
  const currentCol = catalogData.find(c => c.id === selectedCollection);
  if (!currentCol) {
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    const p = document.createElement('p');
    p.textContent = 'Colección no encontrada';
    empty.appendChild(p);
    foldersList.replaceChildren(empty);
    return;
  }

  let statusLabel = '';
  if (statusFilter === 'pending') statusLabel += ' · 🔴 Solo Faltantes de Imagen';
  if (statusFilter === 'updated') statusLabel += ' · 🟢 Solo Listos con Foto Real';
  if (c2dFilter === 'with_c2d') statusLabel += ' · 📐 Solo con .c2d';
  if (c2dFilter === 'missing_c2d') statusLabel += ' · ⚠️ Solo sin .c2d';

  currentCollectionTitle.textContent = (showOnlyIgnored
    ? `Carpetas Descartadas de ${currentCol.title}`
    : `Formas y Diseños de ${currentCol.title}`) + statusLabel;

  // Actualizar contadores específicos de la colección actual en la barra de filtros
  let colAll = 0;
  let colPending = 0;
  let colReady = 0;
  let colWithC2d = 0;
  let colMissingC2d = 0;
  currentCol.folders.forEach(f => {
    if (showOnlyIgnored ? !f.is_ignored : f.is_ignored) return;
    (f.designs || []).forEach(d => {
      if (showOnlyIgnored ? !d.is_ignored : d.is_ignored) return;
      colAll++;
      if (d.is_updated) colReady++;
      else colPending++;
      if (d.has_c2d) colWithC2d++;
      else colMissingC2d++;
    });
  });
  countFilterAll.textContent = colAll;
  countFilterPending.textContent = colPending;
  countFilterReady.textContent = colReady;
  if (countC2dAll) countC2dAll.textContent = colAll;
  if (countC2dYes) countC2dYes.textContent = colWithC2d;
  if (countC2dNo) countC2dNo.textContent = colMissingC2d;

  const folders = currentCol.folders.filter(f => {
    if (showOnlyIgnored ? !f.is_ignored : f.is_ignored) return false;
    const filtered = getFilteredDesignsForFolder(f);
    if (filtered.length === 0) return false;
    return true;
  });

  currentFoldersCount.textContent = `${folders.length} formas / carpetas mostradas`;

  if (folders.length === 0) {
    let emptyMsg = 'No se encontraron carpetas con esos criterios.';
    if (c2dFilter === 'with_c2d') emptyMsg = 'No hay diseños con archivo .c2d en esta colección o con el filtro actual.';
    if (c2dFilter === 'missing_c2d') emptyMsg = '🎉 Todos los diseños mostrados ya cuentan con archivo .c2d en su carpeta.';
    if (statusFilter === 'pending') emptyMsg = '🎉 ¡Excelente! No falta ninguna imagen real en esta colección.';
    if (showOnlyIgnored) emptyMsg = 'No hay carpetas descartadas aquí.';
    foldersList.innerHTML = `
      <div class="empty-state">
        <svg viewBox="0 0 24 24" width="48" height="48" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
        <p>${escapeHtml(emptyMsg)}</p>
      </div>
    `;
    return;
  }

  foldersList.textContent = '';

  folders.forEach(folder => {
    const matchingDesigns = getFilteredDesignsForFolder(folder);
    const isOpen = openFolders.has(folder.folder_id) || Boolean(searchQuery) || statusFilter !== 'all' || c2dFilter !== 'all';

    const readyInFolder = Number((folder.designs || []).filter(d => !d.is_ignored && d.is_updated).length);
    const pendingInFolder = Number((folder.designs || []).filter(d => !d.is_ignored && !d.is_updated).length);
    const withC2dInFolder = Number((folder.designs || []).filter(d => !d.is_ignored && d.has_c2d).length);
    const missingC2dInFolder = Number((folder.designs || []).filter(d => !d.is_ignored && !d.has_c2d).length);
    const safeFolderId = escapeHtml(folder.folder_id);

    const wrapper = document.createElement('div');
    wrapper.className = 'folder-card-wrapper';
    wrapper.id = `folder-wrap-${folder.folder_id}`;

    const header = document.createElement('div');
    header.className = 'folder-card-header';
    header.innerHTML = `
      <div class="folder-info-left" onclick="toggleFolderAccordion('${safeFolderId}')">
        <div class="folder-icon-box">📁</div>
        <div class="folder-title-stack">
          <div class="folder-title-line">
            <span class="folder-name-title">${escapeHtml(folder.name)}</span>
            <span class="folder-designs-badge">${Number(matchingDesigns.length)} diseño(s) · ${Number(folder.total_files)} archivos</span>
          </div>
          <div class="folder-progress-badges">
            <span class="badge-ready-count">🟢 ${Number(readyInFolder)} Listo(s)</span>
            <span class="badge-pending-count">🔴 ${Number(pendingInFolder)} Falta(n)</span>
            <span class="badge-c2d-ok">📐 ${Number(withC2dInFolder)} con .c2d</span>
            <span class="badge-c2d-missing">⚠️ ${Number(missingC2dInFolder)} sin .c2d</span>
          </div>
        </div>
      </div>
      <div class="folder-actions-right">
        <button class="btn-secondary btn-sm" onclick="openFolderById('${safeFolderId}', event)" title="Abrir carpeta contenedora">
          📂 Abrir Carpeta
        </button>
        <button class="btn-expand-folder" id="btn-exp-${safeFolderId}" onclick="toggleFolderAccordion('${safeFolderId}')">
          ${escapeHtml(isOpen ? 'Ocultar ▲' : 'Ver Modelos ▼')}
        </button>
        <button class="btn-danger-outline" onclick="toggleFolderDiscard('${safeFolderId}', event)" title="Eliminar del catálogo (no del computador)">
          ${escapeHtml(folder.is_ignored ? '🔄 Restaurar' : '🗑️ Descartar')}
        </button>
      </div>
    `;

    const accordion = document.createElement('div');
    accordion.className = `folder-models-accordion ${isOpen ? 'open' : ''}`;
    accordion.id = `accordion-${folder.folder_id}`;

    if (isOpen) {
      renderFolderDesigns(folder, accordion, matchingDesigns);
    }

    wrapper.appendChild(header);
    wrapper.appendChild(accordion);
    foldersList.appendChild(wrapper);
  });
}

function toggleFolderAccordion(folderId) {
  const accordion = document.getElementById(`accordion-${folderId}`);
  const btn = document.getElementById(`btn-exp-${folderId}`);

  if (openFolders.has(folderId)) {
    openFolders.delete(folderId);
    if (accordion) accordion.classList.remove('open');
    if (btn) btn.textContent = 'Ver Modelos ▼';
  } else {
    openFolders.add(folderId);
    if (accordion) {
      accordion.classList.add('open');
      if (accordion.children.length === 0) {
        const folder = findFolderById(folderId);
        if (folder) renderFolderDesigns(folder, accordion, getFilteredDesignsForFolder(folder));
      }
    }
    if (btn) btn.textContent = 'Ocultar ▲';
  }
}

function renderFolderDesigns(folder, container, prefilteredDesigns) {
  container.textContent = '';

  const activeDesigns = prefilteredDesigns || getFilteredDesignsForFolder(folder);

  if (activeDesigns.length === 0) {
    const emptySmall = document.createElement('small');
    emptySmall.style.cssText = 'color:var(--text-dim); padding:10px;';
    emptySmall.textContent = 'No hay modelos disponibles con este filtro en esta carpeta.';
    container.appendChild(emptySmall);
    return;
  }

  activeDesigns.forEach(design => {
    const isReady = Boolean(design.is_updated);
    const statusClass = isReady ? 'card-status-ready' : 'card-status-pending';

    const card = document.createElement('div');
    card.className = `design-model-card ${statusClass} ${isDesignSelected(design) ? 'selected' : ''}`;
    card.id = `model-card-${design.id}`;

    const defaultVariant = design.primary_file || design.variants[0];

    const initialPhoto = (defaultVariant && defaultVariant.has_real_photo && defaultVariant.photo_path)
      ? defaultVariant.photo_path
      : (design.has_real_photo && design.photo_path ? design.photo_path : null);

    let thumbInner = '';
    let hintText = '';
    if (initialPhoto) {
      thumbInner = `
        <img src="/api/image?path=${encodeURIComponent(initialPhoto)}&t=${Date.now()}" alt="${escapeHtml(design.name)}" loading="lazy">
        <span class="thumb-tag tag-photo">📷 FOTO</span>
      `;
      hintText = isReady ? 'Foto real guardada (Ctrl+V cambia)' : 'Foto preliminar (Confirma o pega real)';
    } else if (defaultVariant && defaultVariant.has_gcode) {
      thumbInner = `
        <img src="/api/preview-svg?path=${encodeURIComponent(defaultVariant.path)}" alt="Vector Gcode" loading="lazy">
        <span class="thumb-tag tag-vector">📐 VECTOR</span>
      `;
      hintText = 'Solo vector G-code (Falta foto real)';
    } else {
      thumbInner = `
        <span style="font-size: 2rem;">📐</span>
        <span class="thumb-tag">SIN FOTO</span>
      `;
      hintText = 'Sin vista previa (Falta foto real)';
    }

    const safeDesignId = escapeHtml(design.id);
    const isBoxActive = (activePasteDesignId === design.id);
    const thumbHtml = `
      <div class="preview-thumb-box ${isBoxActive ? 'paste-active' : ''}"
           id="thumb-box-${safeDesignId}"
           onclick="selectBoxForPaste('${safeDesignId}', event)"
           title="Haz clic aquí y presiona Ctrl + V para pegar captura real">
        ${thumbInner}
        ${isBoxActive ? '<div class="paste-overlay-hint">📋 Pega con Ctrl + V</div>' : ''}
      </div>
    `;

    let brocasHtml = '';
    if (design.available_brocas && design.available_brocas.length > 0) {
      brocasHtml = `
        <div class="broca-pills-row">
          <span class="pills-label">Brocas:</span>
          ${design.available_brocas.map(b => `<span class="pill-broca">🔧 ${escapeHtml(b)}</span>`).join('')}
        </div>
      `;
    }

    let dimsHtml = '';
    if (design.available_dimensions && design.available_dimensions.length > 0) {
      dimsHtml = `
        <div class="dims-pills-row">
          <span class="pills-label">Medidas:</span>
          ${design.available_dimensions.map(d => `<span class="pill-dim">📏 ${escapeHtml(d)}</span>`).join('')}
        </div>
      `;
    }

    const selectOptions = (design.variants || []).map(v => {
      const label = `${v.broca} | ${v.dim_label} | ${v.name}`;
      const isPhoto = (v.has_real_photo && v.photo_path) ? '1' : '0';
      const pPath = v.photo_path || '';
      const safeVarId = escapeHtml(v.file_id);
      return `<option value="${safeVarId}" data-path="${escapeHtml(v.path)}" data-folder="${escapeHtml(v.folder_path || '')}" data-hasphoto="${isPhoto}" data-photopath="${escapeHtml(pPath)}" data-fileid="${safeVarId}" data-name="${escapeHtml(v.name)}">${escapeHtml(label)}</option>`;
    }).join('');

    const statusBanner = isReady
      ? `<span class="status-pill-ready">🟢 LISTO · IMAGEN REAL ACTUALIZADA</span>`
      : `<span class="status-pill-pending">🔴 FALTA ACTUALIZAR IMAGEN REAL</span>`;

    const c2dFilesList = design.c2d_files || [];
    const c2dCount = Number(design.c2d_count ?? c2dFilesList.length) || 0;
    const hasC2d = Boolean(design.has_c2d);
    const c2dTooltip = hasC2d
      ? `Archivo(s) .c2d en carpeta: ${c2dFilesList.join(', ')}`
      : 'No hay archivo .c2d en la carpeta de este diseño';
    const c2dBanner = hasC2d
      ? `<span class="c2d-pill c2d-pill-present" title="${escapeHtml(c2dTooltip)}">📐 .c2d EN CARPETA (${c2dCount})</span>`
      : `<span class="c2d-pill c2d-pill-missing" title="${escapeHtml(c2dTooltip)}">⚠️ SIN .c2d EN CARPETA</span>`;

    const ncCount = Number(design.nc_count ?? (design.variants || []).filter(v => v.has_gcode).length) || 0;
    const hasNc = Boolean(design.has_nc ?? ncCount > 0);
    const readinessStrip = `
      <div class="asset-readiness-row" aria-label="Archivos requeridos del diseño">
        <span class="asset-badge ${isReady ? 'asset-ok' : 'asset-miss'}">📷 Foto: ${isReady ? 'OK' : 'Falta'}</span>
        <span class="asset-badge ${hasC2d ? 'asset-ok' : 'asset-miss'}" title="${escapeHtml(c2dTooltip)}">📐 .c2d: ${hasC2d ? `OK (${c2dCount})` : 'Falta'}</span>
        <span class="asset-badge ${hasNc ? 'asset-ok' : 'asset-miss'}">⚙️ .nc: ${hasNc ? `OK (${ncCount})` : 'Falta'}</span>
      </div>
    `;

    card.innerHTML = `
      <div class="model-left">
        <input type="checkbox" class="model-checkbox" title="Seleccionar para corte" ${isDesignSelected(design) ? 'checked' : ''} onchange="toggleDesignSelection('${safeDesignId}')">
        <div class="model-details">
          <div class="model-status-banner-row">
            <div class="model-banner-pills">
              ${statusBanner}
              ${c2dBanner}
            </div>
            <button class="btn-status-toggle ${isReady ? 'btn-mark-pending' : 'btn-mark-ready'}"
                    onclick="toggleDesignUpdated('${safeDesignId}', ${!isReady})"
                    title="Cambiar estado visual rojo/verde manualmente">
              ${isReady ? '⏳ Marcar Pendiente (Rojo)' : '✅ Marcar Listo (Verde)'}
            </button>
          </div>

          <div class="model-title-row">
            <span class="model-title">${escapeHtml(design.name)}</span>
            <button class="btn-inline-rename" onclick="renameDesignFolder('${safeDesignId}')" title="Cambiar nombre de la carpeta del diseño">
              ✏️ Renombrar Diseño
            </button>
          </div>

          ${readinessStrip}
          ${brocasHtml}
          ${dimsHtml}

          <div class="variant-picker-row">
            <label style="font-size:0.75rem; color:var(--text-dim); font-weight:600; white-space:nowrap;">Archivo de corte:</label>
            <select class="variant-select" id="select-var-${safeDesignId}" onchange="changeDesignPreview('${safeDesignId}', this)">
              ${selectOptions}
            </select>
            <button class="btn-inline-rename" onclick="renameSelectedVariantFile('${safeDesignId}')" title="Cambiar el nombre real del archivo .nc o .c2d seleccionado">
              ✏️ Renombrar Archivo
            </button>
          </div>

          <div class="gcode-telemetry-strip" id="gcode-strip-${safeDesignId}">
            ${defaultVariant && defaultVariant.has_gcode ? '<span class="gcode-chip gcode-chip-muted">⏳ Leyendo código .nc...</span>' : '<span class="gcode-chip gcode-chip-muted">📐 Archivo CAD (sin G-code)</span>'}
          </div>

          <div class="model-actions-row">
            <button class="btn-primary btn-sm" onclick="openSelectedVariantInUGS('${safeDesignId}')">
              🚀 Abrir con UGS
            </button>
            <button class="btn-secondary btn-sm" onclick="openGcodeDetailsModal('${safeDesignId}', 'view')" title="Ver ficha técnica completa y código .nc del archivo seleccionado">
              📊 Detalle .nc
            </button>
            <button class="btn-secondary btn-sm" onclick="openGcodeDetailsModal('${safeDesignId}', 'edit')" title="Editar medidas, profundidad Z, RPM, avance y vueltas del archivo .nc">
              ✏️ Editar .nc
            </button>
            <button class="btn-secondary btn-sm" onclick="triggerScreenCapture('${safeDesignId}')" title="Tomar captura y asignar imagen real">
              📸 Capturar / Pegar
            </button>
            <button class="btn-secondary btn-sm" onclick="openSelectedVariantFolder('${safeDesignId}')" title="Abrir carpeta contenedora y seleccionar archivo">
              📁 Abrir Carpeta
            </button>
            <button class="btn-text-danger btn-sm" onclick="toggleDesignDiscard('${safeDesignId}')" title="Descartar este diseño individual">
              🗑️ Descartar
            </button>
          </div>
        </div>
      </div>
      <div class="model-right">
        ${thumbHtml}
        <small id="thumb-hint-${safeDesignId}" style="color:var(--text-dim); font-size:0.7rem; text-align:center;">
          ${escapeHtml(hintText)}
        </small>
      </div>
    `;

    container.appendChild(card);
    if (defaultVariant && defaultVariant.path && defaultVariant.has_gcode) {
      loadGcodeTelemetryForCard(design.id, defaultVariant.path);
    }
  });
}

function findFolderById(folderId) {
  for (const col of catalogData) {
    const f = col.folders.find(x => x.folder_id === folderId);
    if (f) return f;
  }
  return null;
}

function findDesignById(designId) {
  for (const col of catalogData) {
    for (const f of col.folders) {
      const d = f.designs.find(x => x.id === designId);
      if (d) return d;
    }
  }
  return null;
}

function getSelectedVariantMeta(designId) {
  const selectEl = document.getElementById(`select-var-${designId}`);
  const design = findDesignById(designId);
  if (selectEl && selectEl.selectedIndex >= 0) {
    const opt = selectEl.options[selectEl.selectedIndex];
    return {
      fileId: opt.dataset.fileid || null,
      filePath: opt.dataset.path || null,
      folderPath: opt.dataset.folder || (design ? design.folder_path : null),
      fileName: opt.dataset.name || opt.textContent,
    };
  }
  if (design && design.primary_file) {
    return {
      fileId: design.primary_file.file_id,
      filePath: design.primary_file.path,
      folderPath: design.primary_file.folder_path || design.folder_path,
      fileName: design.primary_file.name,
    };
  }
  return { fileId: null, filePath: null, folderPath: design ? design.folder_path : null, fileName: '' };
}

async function renameSelectedVariantFile(designId) {
  const meta = getSelectedVariantMeta(designId);
  if (!meta.filePath) {
    showToast('No hay archivo seleccionado para renombrar');
    return;
  }
  const currentName = meta.fileName || meta.filePath.split(/[/\\]/).pop();
  const nextName = window.prompt(
    `Escribe el nuevo nombre para el archivo:\n(${currentName})\n(Se conservará automáticamente la extensión si no la escribes)`,
    currentName
  );
  if (!nextName || nextName.trim() === currentName) return;

  try {
    const res = await fetch('/api/rename-file', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        file_path: meta.filePath,
        new_name: nextName.trim(),
        design_id: designId,
      }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.detail || 'Error al renombrar');
    showToast(`✅ Archivo renombrado a: ${data.new_name}`);
    await fetchCollections();
  } catch (e) {
    showToast(`❌ ${e.message}`);
  }
}

async function renameDesignFolder(designId) {
  const design = findDesignById(designId);
  if (!design || !design.folder_path) {
    showToast('No se encontró la carpeta del diseño');
    return;
  }
  const currentFolderName = design.folder_path.split(/[/\\]/).pop() || design.name;
  const nextName = window.prompt(
    `Escribe el nuevo nombre para la carpeta del diseño:\n(${currentFolderName})`,
    currentFolderName
  );
  if (!nextName || nextName.trim() === currentFolderName) return;

  try {
    const res = await fetch('/api/rename-design-folder', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        folder_path: design.folder_path,
        new_name: nextName.trim(),
        design_id: designId,
      }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.detail || 'Error al renombrar carpeta');
    showToast(`✅ Carpeta renombrada a: ${data.new_name}`);
    await fetchCollections();
  } catch (e) {
    showToast(`❌ ${e.message}`);
  }
}

async function toggleDesignUpdated(designId, targetState) {
  try {
    const res = await fetch('/api/toggle-design-updated', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ design_id: designId, force_state: targetState }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.detail || 'Error cambiando estado');
    showToast(data.is_updated ? '🟢 Marcado como LISTO (Verde)' : '🔴 Marcado como PENDIENTE (Rojo)');
    await fetchCollections();
  } catch (e) {
    showToast(`❌ ${e.message}`);
  }
}

async function syncWindowsPreviews() {
  showToast('Sincronizando imágenes reales a las carpetas de diseño...');
  if (btnSyncWindows) btnSyncWindows.disabled = true;
  try {
    const res = await fetch('/api/sync-windows-previews', { method: 'POST' });
    const data = await res.json();
    showToast(data.message || '¡Fotos sincronizadas para Windows Explorer!');
    await fetchCollections();
  } catch (e) {
    showToast('Error sincronizando imágenes');
  } finally {
    if (btnSyncWindows) btnSyncWindows.disabled = false;
  }
}

async function toggleFolderDiscard(folderId, event) {
  if (event) event.stopPropagation();

  const el = document.getElementById(`folder-wrap-${folderId}`);
  if (el) {
    el.style.transition = 'all 0.25s ease';
    el.style.opacity = '0';
    el.style.transform = 'scale(0.95)';
    setTimeout(() => el.remove(), 250);
  }

  showToast('Carpeta descartada del catálogo (sin tocar tus archivos)');

  try {
    const res = await fetch('/api/toggle-folder-ignore', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ folder_id: folderId }),
    });
    const data = await res.json();
    ignoredCount.textContent = parseInt(ignoredCount.textContent || 0, 10) + (data.is_ignored ? 1 : -1);
    await fetchCollections();
  } catch (e) {
    showToast('Error al descartar carpeta');
  }
}

async function toggleDesignDiscard(designId) {
  const el = document.getElementById(`model-card-${designId}`);
  if (el) {
    el.style.transition = 'all 0.2s ease';
    el.style.opacity = '0';
    setTimeout(() => el.remove(), 200);
  }

  showToast('Diseño descartado del catálogo');

  try {
    await fetch('/api/toggle-design-ignore', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ design_id: designId }),
    });
    await fetchCollections();
  } catch (e) {
    showToast('Error al descartar diseño');
  }
}

function changeDesignPreview(designId, selectEl) {
  const opt = selectEl.options[selectEl.selectedIndex];
  if (!opt) return;

  const filePath = opt.dataset.path;
  const photoPath = opt.dataset.photopath;
  const hasPhoto = opt.dataset.hasphoto === '1';

  const box = document.getElementById(`thumb-box-${designId}`);
  const hintEl = document.getElementById(`thumb-hint-${designId}`);
  if (!box) return;

  if (hasPhoto && photoPath) {
    const img = document.createElement('img');
    img.src = `/api/image?path=${encodeURIComponent(photoPath)}&t=${Date.now()}`;
    img.alt = 'Foto del corte';
    img.loading = 'lazy';
    const tag = document.createElement('span');
    tag.className = 'thumb-tag tag-photo';
    tag.textContent = '📷 FOTO';
    box.replaceChildren(img, tag);
    if (hintEl) hintEl.textContent = 'Foto real asignada (Ctrl+V cambia)';
  } else if (filePath) {
    const img = document.createElement('img');
    img.src = `/api/preview-svg?path=${encodeURIComponent(filePath)}`;
    img.alt = 'Vector Gcode';
    img.loading = 'lazy';
    const tag = document.createElement('span');
    tag.className = 'thumb-tag tag-vector';
    tag.textContent = '📐 VECTOR';
    box.replaceChildren(img, tag);
    if (hintEl) hintEl.textContent = 'Solo vector G-code (Falta foto real)';
  }

  if (filePath) {
    loadGcodeTelemetryForCard(designId, filePath);
  }
}

async function fetchGcodeInfo(filePath) {
  if (!filePath) return null;
  if (gcodeInfoCache.has(filePath)) return gcodeInfoCache.get(filePath);
  if (gcodePendingRequests.has(filePath)) return gcodePendingRequests.get(filePath);

  const reqPromise = (async () => {
    try {
      const res = await fetch(`/api/gcode-info?path=${encodeURIComponent(filePath)}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      gcodeInfoCache.set(filePath, data);
      return data;
    } catch (e) {
      return null;
    } finally {
      gcodePendingRequests.delete(filePath);
    }
  })();

  gcodePendingRequests.set(filePath, reqPromise);
  return reqPromise;
}

function renderGcodeTelemetryStrip(stripEl, info) {
  if (!stripEl) return;
  if (!info) {
    stripEl.innerHTML = '<span class="gcode-chip gcode-chip-muted">⚠️ No se pudo leer el archivo .nc</span>';
    return;
  }
  if (!info.supported) {
    stripEl.innerHTML = `<span class="gcode-chip gcode-chip-muted">📐 ${escapeHtml(info.ext || 'CAD')} · Abre Detalle o UGS</span>`;
    return;
  }

  const chips = [];
  if (info.z_max_depth_mm > 0) {
    chips.push(`<span class="gcode-chip gcode-chip-z" title="Profundidad máxima en Z">⬇️ Z máx: ${escapeHtml(info.z_max_depth_mm)} mm</span>`);
  }
  if (info.contour_label && info.contour_label !== 'No determinado') {
    chips.push(`<span class="gcode-chip gcode-chip-dim" title="Ancho × Alto aproximado del contorno cortado">📐 Contorno: ${escapeHtml(info.contour_label)}</span>`);
  }
  if (info.outer_passes > 0 || (info.stepdown_label && info.stepdown_label !== 'No determinado')) {
    const passText = info.outer_passes > 0 ? `${info.outer_passes} vuelta(s)` : `${info.z_levels_count} niveles Z`;
    const stepText = info.stepdown_label && info.stepdown_label !== 'No determinado' ? ` (${info.stepdown_label})` : '';
    chips.push(`<span class="gcode-chip gcode-chip-passes" title="Pasadas exteriores y profundidad por pasada">🔁 ${escapeHtml(passText + stepText)}</span>`);
  }
  const spindleTxt = [info.spindle_code || '', info.rpm_label && info.rpm_label !== 'No especificado' ? info.rpm_label : ''].filter(Boolean).join(' · ');
  if (spindleTxt) {
    const dirHint = info.spindle_direction ? ` (${info.spindle_direction})` : '';
    chips.push(`<span class="gcode-chip gcode-chip-spindle" title="Husillo y revoluciones${escapeHtml(dirHint)}">🌀 ${escapeHtml(spindleTxt)}</span>`);
  }
  if (info.cut_feed_label && info.cut_feed_label !== 'No especificado') {
    chips.push(`<span class="gcode-chip gcode-chip-feed" title="Velocidad de avance de corte F">⚡ Avance: ${escapeHtml(info.cut_feed_label)}</span>`);
  }
  if (info.contour_direction_short && info.contour_direction_short !== 'No determinado') {
    chips.push(`<span class="gcode-chip" title="Sentido de recorrido del contorno exterior">🧭 ${escapeHtml(info.contour_direction_short)}</span>`);
  }
  if (info.est_time_min > 0) {
    chips.push(`<span class="gcode-chip gcode-chip-muted" title="Tiempo estimado de máquina">⏱️ ~${escapeHtml(info.est_time_label)}</span>`);
  }

  stripEl.innerHTML = chips.length > 0
    ? chips.join('')
    : '<span class="gcode-chip gcode-chip-muted">Sin parámetros de corte detectados</span>';
}

async function loadGcodeTelemetryForCard(designId, filePath) {
  const stripEl = document.getElementById(`gcode-strip-${designId}`);
  if (!stripEl || !filePath) return;

  if (!gcodeInfoCache.has(filePath)) {
    stripEl.innerHTML = '<span class="gcode-chip gcode-chip-muted">⏳ Analizando G-code...</span>';
  }
  const info = await fetchGcodeInfo(filePath);
  const currentStrip = document.getElementById(`gcode-strip-${designId}`);
  if (!currentStrip) return;

  const selected = getSelectedVariantMeta(designId);
  if (selected.filePath && selected.filePath !== filePath) {
    return;
  }
  renderGcodeTelemetryStrip(currentStrip, info);
}

async function openGcodeDetailsModal(designId, initialTab = 'view') {
  const meta = getSelectedVariantMeta(designId);
  if (!meta.filePath || !gcodeModal) {
    showToast('No hay archivo seleccionado para analizar');
    return;
  }

  const design = findDesignById(designId);
  currentModalContext = {
    designId,
    filePath: meta.filePath,
    fileName: meta.fileName || meta.filePath.split(/[/\\]/).pop(),
  };
  currentModalTab = initialTab === 'edit' ? 'edit' : 'view';
  updateGcodeTabButtons();

  gcodeModalTitle.textContent = design ? `Ficha Técnica · ${design.name}` : 'Ficha Técnica G-code';
  gcodeModalSubtitle.textContent = currentModalContext.fileName;
  gcodeModalBody.innerHTML = '<p style="color:var(--text-muted);">Analizando archivo G-code...</p>';
  currentModalGcodeInfo = null;

  if (!gcodeModal.open) {
    gcodeModal.showModal();
  }

  const info = await fetchGcodeInfo(meta.filePath);
  currentModalGcodeInfo = info;

  if (!info) {
    gcodeModalBody.innerHTML = '<p style="color:#f87171;">No se pudo obtener la información técnica de este archivo.</p>';
    return;
  }

  renderCurrentGcodeModalContent();
}

function updateGcodeTabButtons() {
  const isEdit = currentModalTab === 'edit';
  if (btnGcodeTabView) {
    btnGcodeTabView.classList.toggle('active', !isEdit);
    btnGcodeTabView.setAttribute('aria-pressed', String(!isEdit));
  }
  if (btnGcodeTabEdit) {
    btnGcodeTabEdit.classList.toggle('active', isEdit);
    btnGcodeTabEdit.setAttribute('aria-pressed', String(isEdit));
  }
}

function switchGcodeModalTab(tab) {
  currentModalTab = tab === 'edit' ? 'edit' : 'view';
  updateGcodeTabButtons();
  renderCurrentGcodeModalContent();
}

function renderCurrentGcodeModalContent() {
  const info = currentModalGcodeInfo;
  if (!info) return;

  if (!info.supported) {
    gcodeModalBody.innerHTML = `
      <div class="gcode-stat-box">
        <span class="gcode-stat-label">Formato del archivo</span>
        <span class="gcode-stat-value">${escapeHtml((info.ext || '').toUpperCase() || 'DESCONOCIDO')}</span>
        <span class="gcode-stat-sub">${escapeHtml(info.message || 'Formato no textual; abre en UGS o software CAD.')}</span>
      </div>
    `;
    return;
  }

  if (currentModalTab === 'edit') {
    renderGcodeEditForm(info);
  } else {
    renderGcodeViewBody(info);
  }
}

function renderGcodeViewBody(info) {
  const bboxTxt = info.bbox
    ? `X: ${info.bbox.min_x}..${info.bbox.max_x} mm | Y: ${info.bbox.min_y}..${info.bbox.max_y} mm`
    : 'Sin límites XY';

  const toolsTxt = (info.tools && info.tools.length) ? info.tools.join(', ') : 'No declarada';
  const zSafeTxt = info.safe_z_mm !== null && info.safe_z_mm !== undefined ? `Z seguro: +${info.safe_z_mm} mm` : 'Z seguro: N/D';
  const zLevelsHtml = (info.z_levels && info.z_levels.length)
    ? info.z_levels.map(z => `<span class="gcode-z-pill">${escapeHtml(z)} mm</span>`).join('')
    : '<span style="color:var(--text-dim); font-size:0.8rem;">Sin bajadas negativas en Z</span>';

  const commentsHtml = (info.comments && info.comments.length)
    ? `<div class="gcode-z-levels">${info.comments.map(c => `<span class="gcode-chip">${escapeHtml(c)}</span>`).join('')}</div>`
    : '<span style="color:var(--text-dim); font-size:0.8rem;">Sin comentarios en encabezado</span>';

  gcodeModalBody.innerHTML = `
    <div class="gcode-metrics-grid">
      <div class="gcode-stat-box">
        <span class="gcode-stat-label">Contorno (Ancho × Alto)</span>
        <span class="gcode-stat-value">${escapeHtml(info.contour_label)}</span>
        <span class="gcode-stat-sub">${escapeHtml(bboxTxt)}</span>
      </div>
      <div class="gcode-stat-box">
        <span class="gcode-stat-label">Profundidad Máxima Z</span>
        <span class="gcode-stat-value">${escapeHtml(info.z_max_depth_mm)} mm</span>
        <span class="gcode-stat-sub">Z mín: ${escapeHtml(info.min_z_mm)} mm · ${escapeHtml(zSafeTxt)}</span>
      </div>
      <div class="gcode-stat-box">
        <span class="gcode-stat-label">Vueltas y Pasada</span>
        <span class="gcode-stat-value">${escapeHtml(info.outer_passes)} vuelta(s) cont. ext.</span>
        <span class="gcode-stat-sub">${escapeHtml(info.stepdown_label)} · ${escapeHtml(info.closed_loops_count)} bucles · ${escapeHtml(info.z_entries_count)} entradas Z</span>
      </div>
      <div class="gcode-stat-box">
        <span class="gcode-stat-label">Broca / Husillo & RPM</span>
        <span class="gcode-stat-value">${escapeHtml(info.spindle_direction)}</span>
        <span class="gcode-stat-sub">Velocidad: ${escapeHtml(info.rpm_label)} · Herramienta: ${escapeHtml(toolsTxt)}</span>
      </div>
      <div class="gcode-stat-box">
        <span class="gcode-stat-label">Sentido Recorrido Contorno</span>
        <span class="gcode-stat-value">${escapeHtml(info.contour_direction)}</span>
        <span class="gcode-stat-sub">CW: ${escapeHtml(info.cw_loops)} bucles · CCW: ${escapeHtml(info.ccw_loops)} bucles</span>
      </div>
      <div class="gcode-stat-box">
        <span class="gcode-stat-label">Avance y Tiempo Estimado</span>
        <span class="gcode-stat-value">${escapeHtml(info.cut_feed_label)}</span>
        <span class="gcode-stat-sub">Bajada Z: ${escapeHtml(info.plunge_feed_label)} · Corte: ${escapeHtml(info.cut_distance_m)} m (~${escapeHtml(info.est_time_label)})</span>
      </div>
    </div>

    <div>
      <div class="gcode-section-heading">Niveles de Profundidad en Z (${escapeHtml(info.z_levels_count)})</div>
      <div class="gcode-z-levels">${zLevelsHtml}</div>
    </div>

    <div>
      <div class="gcode-section-heading">Metadatos y Comentarios (${escapeHtml(info.units)} · ${escapeHtml(info.coord_mode)} · ${escapeHtml(info.total_lines)} líneas)</div>
      ${commentsHtml}
    </div>

    <div>
      <div class="gcode-section-heading">Inicio del Código G (primeras líneas)</div>
      <pre class="gcode-code-pre" id="gcodePreviewHeadPre"></pre>
    </div>

    ${info.preview_tail ? `
      <div>
        <div class="gcode-section-heading">Final del Código G (últimas líneas)</div>
        <pre class="gcode-code-pre" id="gcodePreviewTailPre"></pre>
      </div>
    ` : ''}
  `;

  const headPre = document.getElementById('gcodePreviewHeadPre');
  if (headPre) headPre.textContent = info.preview_head || '';
  const tailPre = document.getElementById('gcodePreviewTailPre');
  if (tailPre) tailPre.textContent = info.preview_tail || '';
}

function renderGcodeEditForm(info) {
  gcodePassesEditMode = 'keep';
  const curW = info.width_mm > 0 ? info.width_mm : '';
  const curH = info.height_mm > 0 ? info.height_mm : '';
  const curZ = info.z_max_depth_mm > 0 ? info.z_max_depth_mm : '';
  const curSafeZ = info.safe_z_mm !== null && info.safe_z_mm !== undefined ? info.safe_z_mm : '';
  const curPasses = info.outer_passes > 0 ? info.outer_passes : '';
  const curStep = info.stepdown_mm > 0 ? info.stepdown_mm : '';
  const curRpm = info.rpm_max ? Math.round(info.rpm_max) : '';
  const curSpindle = info.spindle_code === 'M4' ? 'M4' : 'M3';
  const curCutFeed = (info.cut_feeds && info.cut_feeds.length) ? info.cut_feeds[info.cut_feeds.length - 1] : '';
  const curPlungeFeed = (info.plunge_feeds && info.plunge_feeds.length) ? info.plunge_feeds[0] : '';
  const hasGeomLock = Boolean(info.has_arcs || info.has_incremental || info.saw_g20);
  const defaultCopyStem = (currentModalContext?.fileName || 'diseno.nc').replace(/(\.[^.]+)$/, '_editado$1');

  gcodeModalBody.innerHTML = `
    ${hasGeomLock ? '<div class="gcode-warn-box">⚠️ Este archivo usa arcos G2/G3, modo incremental G91 o pulgadas G20. Solo habilitado editar RPM, sentido de broca, avance o Z seguro.</div>' : ''}
    <form id="gcodeEditForm" class="gcode-edit-form" method="POST" action="/api/gcode-edit" novalidate>
      <fieldset class="gcode-fieldset">
        <legend>Medidas de Contorno y Profundidad Z</legend>
        <div class="gcode-form-grid">
          <div class="gcode-form-group">
            <label for="editWidthMm">Ancho X aprox. (mm)</label>
            <input type="number" id="editWidthMm" name="width_mm" step="0.1" min="2" max="2000" value="${escapeHtml(curW)}" ${hasGeomLock ? 'disabled' : 'required'} aria-describedby="editWidthHint" data-error="editWidthErr">
            <span id="editWidthErr" class="gcode-field-error">❌ Ingresa un ancho válido entre 2 y 2000 mm.</span>
            <span id="editWidthHint" class="gcode-field-hint">Original: ${escapeHtml(curW || 'N/D')} mm</span>
          </div>
          <div class="gcode-form-group">
            <label for="editHeightMm">Alto Y aprox. (mm)</label>
            <input type="number" id="editHeightMm" name="height_mm" step="0.1" min="2" max="2000" value="${escapeHtml(curH)}" ${hasGeomLock ? 'disabled' : 'required'} aria-describedby="editHeightHint" data-error="editHeightErr">
            <span id="editHeightErr" class="gcode-field-error">❌ Ingresa un alto válido entre 2 y 2000 mm.</span>
            <span id="editHeightHint" class="gcode-field-hint">Original: ${escapeHtml(curH || 'N/D')} mm</span>
          </div>
          <div class="gcode-form-group">
            <label for="editZMaxMm">Profundidad máxima Z (mm)</label>
            <input type="number" id="editZMaxMm" name="z_max_depth_mm" step="0.05" min="0.1" max="50" value="${escapeHtml(curZ)}" ${hasGeomLock ? 'disabled' : 'required'} aria-describedby="editZMaxHint" data-error="editZMaxErr">
            <span id="editZMaxErr" class="gcode-field-error">❌ La profundidad Z debe estar entre 0.1 y 50 mm.</span>
            <span id="editZMaxHint" class="gcode-field-hint">Corte total hacia -Z (ej: 6.5 mm).</span>
          </div>
          <div class="gcode-form-group">
            <label for="editSafeZMm">Z seguro de retracción (mm)</label>
            <input type="number" id="editSafeZMm" name="safe_z_mm" step="0.1" min="0.5" max="80" value="${escapeHtml(curSafeZ)}" aria-describedby="editSafeZHint" data-error="editSafeZErr">
            <span id="editSafeZErr" class="gcode-field-error">❌ Z seguro debe estar entre 0.5 y 80 mm.</span>
            <span id="editSafeZHint" class="gcode-field-hint">Altura al desplazarse rápido G0.</span>
          </div>
          <div class="gcode-form-group">
            <label for="editOuterPasses">Vueltas contorno exterior</label>
            <input type="number" id="editOuterPasses" name="outer_passes" step="1" min="1" max="40" value="${escapeHtml(curPasses)}" ${hasGeomLock ? 'disabled' : ''} aria-describedby="editPassesHint" data-error="editPassesErr">
            <span id="editPassesErr" class="gcode-field-error">❌ Vueltas debe ser entero entre 1 y 40.</span>
            <span id="editPassesHint" class="gcode-field-hint">Calcula paso uniforme en Z máx.</span>
          </div>
          <div class="gcode-form-group">
            <label for="editStepdownMm">Profundidad por pasada (mm)</label>
            <input type="number" id="editStepdownMm" name="stepdown_mm" step="0.05" min="0.1" max="20" value="${escapeHtml(curStep)}" ${hasGeomLock ? 'disabled' : ''} aria-describedby="editStepHint" data-error="editStepErr">
            <span id="editStepErr" class="gcode-field-error">❌ Paso por pasada debe estar entre 0.1 y 20 mm.</span>
            <span id="editStepHint" class="gcode-field-hint">Si editas este campo, recalcula el N° de vueltas.</span>
          </div>
        </div>
        <div class="gcode-inline-choice" style="margin-top:8px;">
          <input type="checkbox" id="editKeepRatio" name="keep_ratio" checked ${hasGeomLock ? 'disabled' : ''}>
          <label for="editKeepRatio">🔒 Mantener proporción Ancho / Alto al escalar</label>
        </div>
      </fieldset>

      <fieldset class="gcode-fieldset">
        <legend>Broca, Husillo y Velocidades</legend>
        <div class="gcode-form-grid">
          <div class="gcode-form-group">
            <label for="editRpm">Velocidad husillo (RPM)</label>
            <input type="number" id="editRpm" name="rpm" step="100" min="1000" max="40000" value="${escapeHtml(curRpm)}" aria-describedby="editRpmHint" data-error="editRpmErr">
            <span id="editRpmErr" class="gcode-field-error">❌ RPM debe estar entre 1000 y 40000.</span>
            <span id="editRpmHint" class="gcode-field-hint">Comando S (ej: 20000).</span>
          </div>
          <div class="gcode-form-group">
            <label for="editCutFeed">Velocidad avance corte XY (mm/min)</label>
            <input type="number" id="editCutFeed" name="cut_feed_mm_min" step="5" min="10" max="15000" value="${escapeHtml(curCutFeed)}" aria-describedby="editCutFeedHint" data-error="editCutFeedErr">
            <span id="editCutFeedErr" class="gcode-field-error">❌ Avance de corte debe estar entre 10 y 15000 mm/min.</span>
            <span id="editCutFeedHint" class="gcode-field-hint">Avance modal F durante corte XY.</span>
          </div>
          <div class="gcode-form-group">
            <label for="editPlungeFeed">Velocidad bajada Z (mm/min)</label>
            <input type="number" id="editPlungeFeed" name="plunge_feed_mm_min" step="5" min="10" max="10000" value="${escapeHtml(curPlungeFeed)}" aria-describedby="editPlungeFeedHint" data-error="editPlungeFeedErr">
            <span id="editPlungeFeedErr" class="gcode-field-error">❌ Bajada Z debe estar entre 10 y 10000 mm/min.</span>
            <span id="editPlungeFeedHint" class="gcode-field-hint">Mantiene segura la inmersión vertical.</span>
          </div>
        </div>
        <div class="gcode-form-group" style="margin-top:12px;">
          <span style="font-size:0.82rem; font-weight:600; color:#e2e8f0;">Sentido de giro de la broca (husillo):</span>
          <div class="gcode-radio-stack">
            <div class="gcode-inline-choice">
              <input type="radio" id="spindleM3" name="spindle_code" value="M3" ${curSpindle === 'M3' ? 'checked' : ''}>
              <label for="spindleM3">M3 · Horario CW (estándar)</label>
            </div>
            <div class="gcode-inline-choice">
              <input type="radio" id="spindleM4" name="spindle_code" value="M4" ${curSpindle === 'M4' ? 'checked' : ''}>
              <label for="spindleM4">M4 · Antihorario CCW</label>
            </div>
          </div>
        </div>
      </fieldset>

      <fieldset class="gcode-fieldset">
        <legend>Sentido del Contorno y Modo de Guardado</legend>
        <div class="gcode-form-group">
          <span style="font-size:0.82rem; font-weight:600; color:#e2e8f0;">Sentido recorrido contorno exterior:</span>
          <div class="gcode-radio-stack">
            <div class="gcode-inline-choice">
              <input type="radio" id="dirKeep" name="contour_direction" value="" checked ${hasGeomLock ? 'disabled' : ''}>
              <label for="dirKeep">Sin cambiar (${escapeHtml(info.contour_direction_short || 'actual')})</label>
            </div>
            <div class="gcode-inline-choice">
              <input type="radio" id="dirCCW" name="contour_direction" value="CCW" ${hasGeomLock ? 'disabled' : ''}>
              <label for="dirCCW">CCW · Antihorario (Convencional ext.)</label>
            </div>
            <div class="gcode-inline-choice">
              <input type="radio" id="dirCW" name="contour_direction" value="CW" ${hasGeomLock ? 'disabled' : ''}>
              <label for="dirCW">CW · Horario (Climb ext.)</label>
            </div>
          </div>
        </div>

        <div class="gcode-form-group" style="margin-top:12px;">
          <span style="font-size:0.82rem; font-weight:600; color:#e2e8f0;">Guardado en disco:</span>
          <div class="gcode-radio-stack">
            <div class="gcode-inline-choice">
              <input type="radio" id="saveOverwrite" name="save_mode" value="overwrite" checked>
              <label for="saveOverwrite">Sobrescribir original (crea respaldo previo en .backups/)</label>
            </div>
            <div class="gcode-inline-choice">
              <input type="radio" id="saveCopy" name="save_mode" value="copy">
              <label for="saveCopy">Guardar como copia nueva (.nc)</label>
            </div>
          </div>
        </div>

        <div id="copyNameWrap" class="gcode-form-group" style="display:none; margin-top:10px;">
          <label for="editCopyName">Nombre del archivo nuevo (con o sin .nc)</label>
          <input type="text" id="editCopyName" name="copy_name" value="${escapeHtml(defaultCopyStem)}" pattern="[^\\\\/:*?&quot;&lt;&gt;|]+" autocorrect="off" autocapitalize="none" spellcheck="false" enterkeyhint="done" data-error="editCopyErr">
          <span id="editCopyErr" class="gcode-field-error">❌ Nombre inválido; no uses / \\ : * ? " &lt; &gt; |.</span>
        </div>
      </fieldset>

      <div id="gcodeDiffPreview"></div>

      <div class="gcode-edit-actions">
        <button type="button" id="btnPreviewGcodeEdits" class="btn-secondary">👁️ Vista Previa (Sin guardar)</button>
        <button type="submit" id="btnSaveGcodeEdits" class="btn-success">💾 Guardar Cambios en .nc</button>
      </div>
    </form>
  `;

  setupGcodeEditFormHandlers(info);
}

function setupGcodeEditFormHandlers(origInfo) {
  const form = document.getElementById('gcodeEditForm');
  if (!form) return;

  const wIn = document.getElementById('editWidthMm');
  const hIn = document.getElementById('editHeightMm');
  const ratioChk = document.getElementById('editKeepRatio');
  const zIn = document.getElementById('editZMaxMm');
  const passesIn = document.getElementById('editOuterPasses');
  const stepIn = document.getElementById('editStepdownMm');
  const passesHint = document.getElementById('editPassesHint');
  const stepHint = document.getElementById('editStepHint');
  const saveCopyRadio = document.getElementById('saveCopy');
  const saveOverRadio = document.getElementById('saveOverwrite');
  const copyWrap = document.getElementById('copyNameWrap');
  const copyNameIn = document.getElementById('editCopyName');
  const btnPreview = document.getElementById('btnPreviewGcodeEdits');

  const aspectRatio = (origInfo.width_mm > 0 && origInfo.height_mm > 0)
    ? (origInfo.width_mm / origInfo.height_mm)
    : null;

  if (wIn && hIn && ratioChk) {
    wIn.addEventListener('input', () => {
      if (ratioChk.checked && aspectRatio && parseFloat(wIn.value) > 0) {
        hIn.value = (parseFloat(wIn.value) / aspectRatio).toFixed(1);
      }
    });
    hIn.addEventListener('input', () => {
      if (ratioChk.checked && aspectRatio && parseFloat(hIn.value) > 0) {
        wIn.value = (parseFloat(hIn.value) * aspectRatio).toFixed(1);
      }
    });
  }

  const syncPassHints = () => {
    const zVal = parseFloat(zIn?.value || origInfo.z_max_depth_mm || 0);
    if (gcodePassesEditMode === 'passes' && passesIn && zVal > 0) {
      const pVal = parseInt(passesIn.value, 10);
      if (pVal > 0) {
        const calcStep = (zVal / pVal).toFixed(2);
        if (stepIn) stepIn.value = calcStep;
        if (passesHint) passesHint.textContent = `Aplicará ${pVal} vuelta(s) de ~${calcStep} mm`;
      }
    } else if (gcodePassesEditMode === 'stepdown' && stepIn && zVal > 0) {
      const sVal = parseFloat(stepIn.value);
      if (sVal > 0) {
        const calcP = Math.max(1, Math.ceil(zVal / sVal - 1e-6));
        if (passesIn) passesIn.value = String(calcP);
        if (stepHint) stepHint.textContent = `Recalculará ${calcP} vuelta(s) para ${zVal} mm`;
      }
    }
  };

  if (passesIn) {
    passesIn.addEventListener('input', () => {
      gcodePassesEditMode = 'passes';
      syncPassHints();
    });
  }
  if (stepIn) {
    stepIn.addEventListener('input', () => {
      gcodePassesEditMode = 'stepdown';
      syncPassHints();
    });
  }
  if (zIn) {
    zIn.addEventListener('input', syncPassHints);
  }

  const toggleCopyInput = () => {
    const isCopy = Boolean(saveCopyRadio && saveCopyRadio.checked);
    if (copyWrap) copyWrap.style.display = isCopy ? 'flex' : 'none';
    if (copyNameIn) copyNameIn.required = isCopy;
  };
  if (saveCopyRadio) saveCopyRadio.addEventListener('change', toggleCopyInput);
  if (saveOverRadio) saveOverRadio.addEventListener('change', toggleCopyInput);

  initFormInteractionValidation(form);

  if (btnPreview) {
    btnPreview.addEventListener('click', () => handleGcodeEditSubmit(origInfo, true));
  }
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    handleGcodeEditSubmit(origInfo, false);
  });
}

const _fallbackDirtyMap = new WeakMap();
let _announceTimer;
let _announcedField;

function _linkErrorId(el, show) {
  const errId = el.dataset?.error;
  if (!errId) return;
  const ids = (el.getAttribute('aria-describedby') || '').split(/\s+/).filter(id => id && id !== errId);
  if (show) ids.push(errId);
  if (ids.length) el.setAttribute('aria-describedby', ids.join(' '));
  else el.removeAttribute('aria-describedby');
}

function _announceFieldError(el) {
  if (!gcodeFormAnnouncer || !el.dataset?.error) return;
  const errEl = document.getElementById(el.dataset.error);
  if (!errEl) return;
  const lbl = el.labels?.[0] ? `${el.labels[0].textContent.trim()}: ` : '';
  clearTimeout(_announceTimer);
  gcodeFormAnnouncer.textContent = '';
  _announcedField = el;
  _announceTimer = setTimeout(() => {
    gcodeFormAnnouncer.textContent = lbl + errEl.textContent.replace(/\s+/g, ' ').trim();
  }, 500);
}

function initFormInteractionValidation(form) {
  const supportsUserInvalid = typeof CSS !== 'undefined' && CSS.supports('selector(:user-invalid)');
  const flagged = new WeakSet();
  const announced = new WeakSet();

  const updateControl = (el, announce) => {
    if (!el.matches?.('input, select, textarea')) return;
    const isValid = el.validity.valid;
    const isUserInvalid = supportsUserInvalid ? el.matches(':user-invalid') : !isValid;

    if (!supportsUserInvalid) {
      el.classList.toggle('user-invalid-fallback', !isValid);
    }
    if (isUserInvalid && !isValid) {
      el.setAttribute('aria-invalid', 'true');
      _linkErrorId(el, true);
      flagged.add(el);
      if (announce && !announced.has(el)) {
        _announceFieldError(el);
        announced.add(el);
      }
    } else if (flagged.has(el) || el.getAttribute('aria-invalid') !== 'true') {
      el.setAttribute('aria-invalid', 'false');
      _linkErrorId(el, false);
      flagged.delete(el);
      announced.delete(el);
      if (_announcedField === el && gcodeFormAnnouncer) {
        clearTimeout(_announceTimer);
        gcodeFormAnnouncer.textContent = '';
      }
    }
  };

  form.querySelectorAll('input, select, textarea').forEach(el => el.setAttribute('aria-invalid', 'false'));

  form.addEventListener('blur', (e) => {
    const el = e.target;
    if (!el.checkValidity) return;
    const st = _fallbackDirtyMap.get(el) || { interacted: false, blurred: false };
    st.blurred = true;
    _fallbackDirtyMap.set(el, st);
    if (supportsUserInvalid || st.interacted) updateControl(el, true);
  }, true);

  form.addEventListener('input', (e) => {
    const el = e.target;
    if (!el.checkValidity) return;
    const st = _fallbackDirtyMap.get(el) || { interacted: false, blurred: false };
    st.interacted = true;
    _fallbackDirtyMap.set(el, st);
    if (supportsUserInvalid || st.blurred) updateControl(el, false);
  });

  form.addEventListener('change', (e) => {
    const el = e.target;
    if (!el.checkValidity) return;
    _fallbackDirtyMap.set(el, { interacted: true, blurred: true });
    updateControl(el, true);
  });

  form.addEventListener('invalid', (e) => {
    const el = e.target;
    announced.add(el);
    _fallbackDirtyMap.set(el, { interacted: true, blurred: true });
    if (!supportsUserInvalid) el.classList.add('user-invalid-fallback');
    el.setAttribute('aria-invalid', 'true');
    _linkErrorId(el, true);
    flagged.add(el);
  }, true);
}

function collectGcodeEditPayload(origInfo, dryRun) {
  const numVal = (id) => {
    const el = document.getElementById(id);
    if (!el || el.disabled || el.value === '') return null;
    const n = Number(el.value);
    return Number.isFinite(n) ? n : null;
  };
  const approxDiff = (a, b, tol = 0.05) => a !== null && b !== null && b !== undefined && Math.abs(Number(a) - Number(b)) > tol;

  const wVal = numVal('editWidthMm');
  const hVal = numVal('editHeightMm');
  const zVal = numVal('editZMaxMm');
  const safeZVal = numVal('editSafeZMm');
  const passesVal = numVal('editOuterPasses');
  const stepVal = numVal('editStepdownMm');
  const rpmVal = numVal('editRpm');
  const cutFVal = numVal('editCutFeed');
  const plungeFVal = numVal('editPlungeFeed');

  const spindleEl = document.querySelector('input[name="spindle_code"]:checked');
  const dirEl = document.querySelector('input[name="contour_direction"]:checked');
  const saveModeEl = document.querySelector('input[name="save_mode"]:checked');
  const copyNameEl = document.getElementById('editCopyName');

  const spindleVal = spindleEl && spindleEl.value !== (origInfo.spindle_code || 'M3') ? spindleEl.value : null;
  const dirVal = dirEl && !dirEl.disabled && dirEl.value ? dirEl.value : null;

  let sendPasses = null;
  let sendStepdown = null;
  if (gcodePassesEditMode === 'passes' && passesVal !== null) {
    sendPasses = Math.round(passesVal);
  } else if (gcodePassesEditMode === 'stepdown' && stepVal !== null) {
    sendStepdown = stepVal;
  } else if (passesVal !== null && approxDiff(passesVal, origInfo.outer_passes, 0.1)) {
    sendPasses = Math.round(passesVal);
  } else if (stepVal !== null && approxDiff(stepVal, origInfo.stepdown_mm, 0.05)) {
    sendStepdown = stepVal;
  }

  return {
    file_path: currentModalContext.filePath,
    width_mm: approxDiff(wVal, origInfo.width_mm, 0.05) ? wVal : null,
    height_mm: approxDiff(hVal, origInfo.height_mm, 0.05) ? hVal : null,
    z_max_depth_mm: approxDiff(zVal, origInfo.z_max_depth_mm, 0.02) ? zVal : null,
    safe_z_mm: approxDiff(safeZVal, origInfo.safe_z_mm, 0.05) ? safeZVal : null,
    outer_passes: sendPasses,
    stepdown_mm: sendStepdown,
    rpm: approxDiff(rpmVal, origInfo.rpm_max, 0.5) ? rpmVal : null,
    spindle_code: spindleVal,
    cut_feed_mm_min: approxDiff(cutFVal, (origInfo.cut_feeds || []).slice(-1)[0], 0.5) ? cutFVal : null,
    plunge_feed_mm_min: approxDiff(plungeFVal, (origInfo.plunge_feeds || [])[0], 0.5) ? plungeFVal : null,
    contour_direction: dirVal,
    dry_run: dryRun,
    save_mode: saveModeEl ? saveModeEl.value : 'overwrite',
    copy_name: copyNameEl ? copyNameEl.value.trim() : null,
  };
}

async function handleGcodeEditSubmit(origInfo, dryRun) {
  const form = document.getElementById('gcodeEditForm');
  const previewBox = document.getElementById('gcodeDiffPreview');
  const saveBtn = document.getElementById('btnSaveGcodeEdits');
  const previewBtn = document.getElementById('btnPreviewGcodeEdits');
  if (!form || !currentModalContext) return;

  if (!form.checkValidity()) {
    const firstBad = form.querySelector(':invalid');
    if (firstBad) {
      firstBad.dispatchEvent(new Event('invalid', { cancelable: true }));
      firstBad.focus();
    }
    if (previewBox) {
      previewBox.innerHTML = '<div class="gcode-err-box">❌ Corrige los campos marcados en rojo antes de continuar.</div>';
    }
    return;
  }

  const payload = collectGcodeEditPayload(origInfo, dryRun);
  const hasAnyChange = [
    payload.width_mm, payload.height_mm, payload.z_max_depth_mm, payload.safe_z_mm,
    payload.outer_passes, payload.stepdown_mm, payload.rpm, payload.spindle_code,
    payload.cut_feed_mm_min, payload.plunge_feed_mm_min, payload.contour_direction,
  ].some(v => v !== null);

  if (!hasAnyChange && (dryRun || payload.save_mode === 'overwrite')) {
    if (previewBox) {
      previewBox.innerHTML = '<div class="gcode-warn-box">ℹ️ No modificaste ningún parámetro respecto al archivo actual.</div>';
    }
    return;
  }

  if (saveBtn) saveBtn.disabled = true;
  if (previewBtn) previewBtn.disabled = true;
  if (previewBox) {
    previewBox.innerHTML = `<p style="color:var(--text-muted); font-size:0.84rem;">⏳ ${dryRun ? 'Calculando vista previa y verificando G-code...' : 'Validando, respaldando y guardando .nc...'}</p>`;
  }

  try {
    const res = await fetch('/api/gcode-edit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.detail || 'Error al procesar el código .nc');
    }

    if (dryRun) {
      const b = data.before;
      const a = data.after;
      const warnsHtml = (data.warnings || []).map(w => `<div class="gcode-warn-box">⚠️ ${escapeHtml(w)}</div>`).join('');
      if (previewBox) {
        previewBox.innerHTML = `
          <div class="gcode-diff-panel">
            <div class="gcode-section-heading" style="margin:0; color:#7dd3fc;">✅ Vista Previa Verificada (sin cambios en disco aún)</div>
            ${warnsHtml}
            <table class="gcode-diff-table">
              <thead><tr><th>Parámetro</th><th>Actual</th><th>Nuevo</th></tr></thead>
              <tbody>
                <tr><td>Contorno aprox.</td><td>${escapeHtml(b.contour_label)}</td><td><strong>${escapeHtml(a.contour_label)}</strong></td></tr>
                <tr><td>Profundidad Z máx</td><td>${escapeHtml(b.z_max_depth_mm)} mm</td><td><strong>${escapeHtml(a.z_max_depth_mm)} mm</strong></td></tr>
                <tr><td>Vueltas / Paso</td><td>${escapeHtml(b.outer_passes)} · ${escapeHtml(b.stepdown_label)}</td><td><strong>${escapeHtml(a.outer_passes)} · ${escapeHtml(a.stepdown_label)}</strong></td></tr>
                <tr><td>Broca &amp; RPM</td><td>${escapeHtml(b.spindle_direction)} · ${escapeHtml(b.rpm_label)}</td><td><strong>${escapeHtml(a.spindle_direction)} · ${escapeHtml(a.rpm_label)}</strong></td></tr>
                <tr><td>Sentido contorno</td><td>${escapeHtml(b.contour_direction_short)}</td><td><strong>${escapeHtml(a.contour_direction_short)}</strong></td></tr>
                <tr><td>Avances F (corte / bajada)</td><td>${escapeHtml(b.cut_feed_label)} / ${escapeHtml(b.plunge_feed_label)}</td><td><strong>${escapeHtml(a.cut_feed_label)} / ${escapeHtml(a.plunge_feed_label)}</strong></td></tr>
                <tr><td>Tiempo estimado</td><td>~${escapeHtml(b.est_time_label)}</td><td><strong>~${escapeHtml(a.est_time_label)}</strong></td></tr>
              </tbody>
            </table>
          </div>
        `;
      }
    } else {
      const savedPath = data.saved_path;
      gcodeInfoCache.set(savedPath, data.after);
      currentModalGcodeInfo = data.after;
      const { designId } = currentModalContext;

      if (data.save_mode === 'copy') {
        showToast(`✅ Copia guardada: ${data.saved_name}`);
        currentModalContext.filePath = savedPath;
        currentModalContext.fileName = data.saved_name;
        gcodeModalSubtitle.textContent = data.saved_name;
        await fetchCollections();
      } else {
        showToast(`✅ .nc actualizado con respaldo en .backups (${data.saved_name})`);
        const stripEl = document.getElementById(`gcode-strip-${designId}`);
        if (stripEl) renderGcodeTelemetryStrip(stripEl, data.after);
        const box = document.getElementById(`thumb-box-${designId}`);
        if (box) {
          const img = box.querySelector('img');
          if (img && img.src.includes('/api/preview-svg')) {
            img.src = `/api/preview-svg?path=${encodeURIComponent(savedPath)}&t=${Date.now()}`;
          }
        }
      }
      switchGcodeModalTab('view');
    }
  } catch (err) {
    if (previewBox) {
      previewBox.innerHTML = `<div class="gcode-err-box">❌ ${escapeHtml(err.message)}</div>`;
    }
  } finally {
    if (saveBtn) saveBtn.disabled = false;
    if (previewBtn) previewBtn.disabled = false;
  }
}

function copyModalGcodeSpecs() {
  const info = currentModalGcodeInfo;
  if (!info || !info.supported) {
    showToast('Sin datos G-code para copiar');
    return;
  }
  const summary = [
    `Archivo: ${info.file_name}`,
    `Contorno aprox: ${info.contour_label}`,
    `Profundidad Z máx: ${info.z_max_depth_mm} mm (${info.z_levels_count} niveles)`,
    `Vueltas contorno ext.: ${info.outer_passes} | Profundidad por pasada: ${info.stepdown_label}`,
    `Husillo: ${info.spindle_direction} | RPM: ${info.rpm_label}`,
    `Sentido contorno: ${info.contour_direction}`,
    `Avance corte: ${info.cut_feed_label} | Bajada Z: ${info.plunge_feed_label}`,
    `Distancia corte: ${info.cut_distance_m} m | Tiempo est.: ${info.est_time_label}`,
  ].join('\n');

  navigator.clipboard.writeText(summary)
    .then(() => showToast('📋 Ficha técnica G-code copiada'))
    .catch(() => showToast('No se pudo copiar al portapapeles'));
}

function openSelectedVariantInUGS(designId) {
  const meta = getSelectedVariantMeta(designId);
  if (meta.filePath) {
    showToast(`Abriendo archivo en UGS: ${meta.fileName || meta.filePath.split(/[/\\]/).pop()}`);
    openInUGS(meta.filePath);
  } else {
    showToast('No se encontró archivo de corte para abrir');
  }
}

function openSelectedVariantFolder(designId) {
  const meta = getSelectedVariantMeta(designId);
  if (meta.folderPath || meta.filePath) {
    openFolder(meta.folderPath, meta.filePath);
  } else {
    showToast('No se encontró la carpeta contenedora');
  }
}

function openFolderById(folderId, event) {
  if (event) event.stopPropagation();
  const folder = findFolderById(folderId);
  if (folder && folder.folder_path) {
    openFolder(folder.folder_path, null);
  } else if (folder && folder.designs && folder.designs[0]) {
    openFolder(folder.designs[0].folder_path, null);
  } else {
    showToast('Carpeta no encontrada');
  }
}

function getSelectedVariantFileId(designId) {
  const selectEl = document.getElementById(`select-var-${designId}`);
  if (selectEl && selectEl.selectedIndex >= 0) {
    return selectEl.options[selectEl.selectedIndex].dataset.fileid || null;
  }
  return null;
}

function selectBoxForPaste(designId, event) {
  if (event) event.stopPropagation();
  clearActivePasteBox();
  activePasteDesignId = designId;

  const box = document.getElementById(`thumb-box-${designId}`);
  if (box) {
    box.classList.add('paste-active');
    const hint = document.createElement('div');
    hint.className = 'paste-overlay-hint';
    hint.id = `hint-${designId}`;
    hint.textContent = '📋 ¡Presiona Ctrl + V ahora!';
    box.appendChild(hint);
  }
  showToast('Cuadro seleccionado: presiona Ctrl + V para pegar la captura real');
}

function clearActivePasteBox() {
  if (activePasteDesignId) {
    const box = document.getElementById(`thumb-box-${activePasteDesignId}`);
    if (box) {
      box.classList.remove('paste-active');
      const hint = document.getElementById(`hint-${activePasteDesignId}`);
      if (hint) hint.remove();
    }
    activePasteDesignId = null;
  }
}

function handleGlobalPaste(e) {
  if (!activePasteDesignId) return;

  const items = (e.clipboardData || e.originalEvent.clipboardData).items;
  for (const index in items) {
    const item = items[index];
    if (item.kind === 'file' && item.type.startsWith('image/')) {
      const blob = item.getAsFile();
      const reader = new FileReader();
      reader.onload = async function(event) {
        uploadBase64Capture(event.target.result, activePasteDesignId);
      };
      reader.readAsDataURL(blob);
      e.preventDefault();
      break;
    }
  }
}

async function uploadBase64Capture(base64Data, designId) {
  showToast('Guardando foto real y sincronizando con la carpeta...');
  const meta = getSelectedVariantMeta(designId);
  try {
    const res = await fetch('/api/save-clipboard-capture', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        design_id: designId,
        file_id: meta.fileId,
        folder_path: meta.folderPath,
        file_path: meta.filePath,
        image_base64: base64Data,
      }),
    });
    const data = await res.json();
    if (data.success) {
      showToast('🟢 ¡Foto real guardada en catálogo y carpeta (Listo para Windows Explorer)!');
      clearActivePasteBox();
      await fetchCollections();
    }
  } catch (e) {
    showToast('Error guardando captura');
  }
}

async function triggerScreenCapture(designId) {
  const meta = getSelectedVariantMeta(designId);
  selectBoxForPaste(designId);
  showToast('Abriendo herramienta de recorte...');
  try {
    const res = await fetch('/api/trigger-screenshot', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        design_id: designId,
        file_id: meta.fileId,
        folder_path: meta.folderPath,
        file_path: meta.filePath,
      }),
    });
    const data = await res.json();
    if (data.success) {
      showToast('🟢 ¡Captura guardada en catálogo y carpeta!');
      clearActivePasteBox();
      await fetchCollections();
    } else if (data.windows_snip) {
      showToast(data.message);
    } else {
      showToast(data.message || 'Recorta y presiona Ctrl + V sobre la imagen');
    }
  } catch (e) {
    showToast('Recorta con Win+Shift+S y presiona Ctrl + V en el cuadro');
  }
}

async function openInUGS(filePath) {
  showToast('Abriendo en Universal Gcode Sender...');
  try {
    const res = await fetch('/api/open-ugs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ file_path: filePath }),
    });
    const data = await res.json();
    showToast(data.message || 'Abierto en UGS');
  } catch (e) {
    showToast('Error al abrir UGS');
  }
}

async function openFolder(folderPath, filePath) {
  try {
    const res = await fetch('/api/open-folder', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ folder_path: folderPath, file_path: filePath || null }),
    });
    const data = await res.json();
    showToast(data.message || 'Carpeta abierta');
  } catch (e) {
    showToast('Error al abrir carpeta');
  }
}

// Carrito de Corte con selección de variante
function toggleDesignSelection(designId) {
  const design = findDesignById(designId);
  if (!design) return;

  const selectEl = document.getElementById(`select-var-${designId}`);
  const selectedFileId = selectEl ? selectEl.value : (design.primary_file ? design.primary_file.file_id : null);
  const selectedVariant = design.variants.find(v => v.file_id === selectedFileId) || design.variants[0];

  if (!selectedVariant) return;

  if (cartItems[selectedVariant.file_id]) {
    delete cartItems[selectedVariant.file_id];
  } else {
    cartItems[selectedVariant.file_id] = {
      file: selectedVariant,
      design: design,
      qty: 1,
    };
  }

  saveCart();
  updateCartUI();
  updateCardSelectionStatus(designId);
}

function isDesignSelected(design) {
  if (!design.variants) return false;
  return design.variants.some(v => Boolean(cartItems[v.file_id]));
}

function updateCardSelectionStatus(designId) {
  const card = document.getElementById(`model-card-${designId}`);
  const design = findDesignById(designId);
  if (card && design) {
    card.classList.toggle('selected', isDesignSelected(design));
  }
}

function clearCart() {
  cartItems = {};
  saveCart();
  updateCartUI();
  renderCurrentView();
  showToast('Lista vaciada');
}

function updateCartUI() {
  const keys = Object.keys(cartItems);
  const count = keys.length;
  cartCount.textContent = count;
  drawerItemCount.textContent = `${count} seleccionados`;

  if (count === 0) {
    cartEmptyState.style.display = 'flex';
    cartItemsList.textContent = '';
    totalPiecesCount.textContent = '0';
    return;
  }

  cartEmptyState.style.display = 'none';
  cartItemsList.textContent = '';

  let totalPieces = 0;
  keys.forEach(fileId => {
    const item = cartItems[fileId];
    totalPieces += parseInt(item.qty || 1, 10);

    const row = document.createElement('div');
    row.className = 'cart-item-row';
    const dims = item.file.dim_label || 'Medida estándar';

    let thumbSrc = '/static/favicon.png';
    if (item.design.has_real_photo) {
      thumbSrc = `/api/image?path=${encodeURIComponent(item.design.photo_path)}`;
    } else if (item.file.has_gcode) {
      thumbSrc = `/api/preview-svg?path=${encodeURIComponent(item.file.path)}`;
    }

    const safeFileId = escapeHtml(fileId);
    const safeQty = Number.parseInt(item.qty || 1, 10) || 1;
    row.innerHTML = `
      <img src="${escapeHtml(thumbSrc)}" class="cart-item-thumb" alt="Thumb">
      <div class="cart-item-info">
        <span class="cart-item-title">${escapeHtml(item.design.name)}</span>
        <span class="cart-item-sub">[${escapeHtml(item.file.broca)}] ${escapeHtml(item.file.name)} (${escapeHtml(dims)})</span>
      </div>
      <div class="cart-item-qty">
        <label style="font-size:0.75rem; color:var(--text-dim);">Cant:</label>
        <input type="number" min="1" max="999" value="${safeQty}" onchange="updateItemQty('${safeFileId}', this.value)">
        <button class="btn-icon" onclick="removeCartItem('${safeFileId}')" title="Quitar">✕</button>
      </div>
    `;
    cartItemsList.appendChild(row);
  });

  totalPiecesCount.textContent = totalPieces;
}

function updateItemQty(fileId, val) {
  const q = Math.max(1, parseInt(val, 10) || 1);
  if (cartItems[fileId]) {
    cartItems[fileId].qty = q;
    saveCart();
    updateCartUI();
  }
}

function removeCartItem(fileId) {
  delete cartItems[fileId];
  saveCart();
  updateCartUI();
  renderCurrentView();
}

function saveCart() {
  localStorage.setItem('catalogo_cnc_cart', JSON.stringify(cartItems));
}

function loadSavedCart() {
  try {
    const saved = localStorage.getItem('catalogo_cnc_cart');
    if (saved) cartItems = JSON.parse(saved);
  } catch (e) {
    cartItems = {};
  }
  updateCartUI();
}

function copyCartToClipboard() {
  const keys = Object.keys(cartItems);
  if (keys.length === 0) {
    showToast('No hay diseños seleccionados para copiar');
    return;
  }

  let text = '===========================================\n';
  text += '       LISTA DE CORTE CNC SELECCIONADA      \n';
  text += '===========================================\n\n';

  let totalPcs = 0;
  keys.forEach((fileId, idx) => {
    const item = cartItems[fileId];
    const qty = item.qty || 1;
    totalPcs += parseInt(qty, 10);
    const dims = item.file.dim_label || 'Medida estándar';

    text += `${idx + 1}. [Cant: ${qty}] ${item.design.name}\n`;
    text += `   Broca: ${item.file.broca}\n`;
    text += `   Medidas: ${dims}\n`;
    const gInfo = gcodeInfoCache.get(item.file.path);
    if (gInfo && gInfo.supported) {
      text += `   Contorno .nc: ${gInfo.contour_label} | Z máx: ${gInfo.z_max_depth_mm} mm | Vueltas: ${gInfo.outer_passes} (${gInfo.stepdown_label})\n`;
      text += `   Husillo: ${gInfo.spindle_direction} · ${gInfo.rpm_label} | Avance: ${gInfo.cut_feed_label} | ${gInfo.contour_direction_short}\n`;
    }
    text += `   Archivo: ${item.file.name}\n`;
    text += `   Ruta: ${item.file.path}\n\n`;
  });

  text += '-------------------------------------------\n';
  text += `TOTAL DISEÑOS: ${keys.length} | TOTAL PIEZAS A CORTAR: ${totalPcs}\n`;
  text += '===========================================\n';

  navigator.clipboard.writeText(text).then(() => {
    showToast(`¡Lista copiada al portapapeles! (${totalPcs} piezas)`);
  }).catch(() => {
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    document.body.removeChild(ta);
    showToast('¡Lista copiada al portapapeles!');
  });
}

function downloadCartTxt() {
  const keys = Object.keys(cartItems);
  if (keys.length === 0) {
    showToast('No hay diseños seleccionados para descargar');
    return;
  }

  let text = 'LISTA DE CORTE CNC\n==================\n\n';
  keys.forEach((fileId, idx) => {
    const item = cartItems[fileId];
    const gInfo = gcodeInfoCache.get(item.file.path);
    text += `${idx + 1}. [Cant: ${item.qty || 1}] ${item.design.name} [Broca: ${item.file.broca}] (${item.file.dim_label})\n`;
    if (gInfo && gInfo.supported) {
      text += `   Contorno .nc: ${gInfo.contour_label} | Z máx: ${gInfo.z_max_depth_mm} mm | Vueltas: ${gInfo.outer_passes} (${gInfo.stepdown_label}) | ${gInfo.rpm_label} | ${gInfo.cut_feed_label}\n`;
    }
    text += `   Archivo: ${item.file.name}\n   Ruta: ${item.file.path}\n\n`;
  });

  const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `lista_corte_cnc_${new Date().toISOString().slice(0, 10)}.txt`;
  a.click();
  URL.revokeObjectURL(url);
}

let toastTimeout;
function showToast(msg) {
  toast.textContent = msg;
  toast.classList.add('show');
  clearTimeout(toastTimeout);
  toastTimeout = setTimeout(() => toast.classList.remove('show'), 3200);
}
