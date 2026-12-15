// ==========================================
// 1. CONFIGURATION & APPLICATION STATE
// ==========================================
const API_URL = "https://script.google.com/macros/s/AKfycbw1Mr9rcVp9PzEjFv90-fYzIHO6JeKoMf_krsIaQrdg3wN3LfHi0SreqDFNkXDFk4JNZQ/exec";

const VIEWER_STORAGE_KEY = "primober_viewer_id_v1";
const VIEWER_PIN_KEY = "primober_viewer_pin_v1";
const VIEWER_MODE_KEY = "primober_viewer_mode_v1";
const ADMIN_AUTH_KEY = "primober_admin_authed_v1";
const ADMIN_TOKEN_KEY = "primober_admin_token_v1";
const THEME_STORAGE_KEY = "primober_theme_v1";
const WALL_LAST_SEEN_KEY = "primober_wall_last_seen_v1";

const MAX_GAME_ROUNDS = 10;

let allMembers = [];
let viewerId = "";
let viewerPin = "";
let isAdminMode = false;
let adminToken = "";
let currentZoom = 1;
let currentFormRole = "Descendant";
let currentWizardStep = 1;
let editingMemberId = null;
let activeStatusFilter = "all";
let activeGenerationFilter = "";
let activeBranchFilter = "";

const collapsedBranchIds = new Set();

const DEFAULT_PREFILLED_WIZARD = {
  parentId: "M004",
  birthOrder: "4",
  gender: "Male",
  city: "San Jose del Monte",
  hobbies: "Basketball, Music",
  sports: "Basketball"
};

let notesCacheByMember = {};
let allNotesCache = [];
let wallLastSeenMap = loadWallLastSeenMap();

let gameState = {
  score: 0,
  streak: 0,
  round: 0,
  maxRounds: MAX_GAME_ROUNDS,
  usedQuestionIds: new Set(),
  sessionPool: [],
  currentTarget: null,
  options: [],
  answered: false
};

function isApiSuccess(data) {
  return Boolean(data && (data.ok === true || data.status === "success"));
}

function getApiError(data, fallback = "Request failed") {
  if (!data) return fallback;
  return data.error || data.message || fallback;
}

function normalizeMemberRecord(raw) {
  if (!raw || typeof raw !== "object") return null;
  const m = { ...raw };
  m.MemberID = String(m.MemberID ?? m.memberId ?? m.ID ?? "").trim();
  m.Role = String(m.Role ?? m.role ?? "").trim();
  m.RelatedToID = String(m.RelatedToID ?? m.relatedToId ?? m.ParentID ?? "").trim();
  m.FullName = String(m.FullName ?? m.fullName ?? m.Name ?? "").trim();
  m.Nickname = String(m.Nickname ?? m.NickName ?? m.nickname ?? "").trim();
  m.Gender = String(m.Gender ?? m.gender ?? "").trim();
  m.BirthDate = m.BirthDate ?? m.birthDate ?? "";
  m.BirthOrder = m.BirthOrder ?? m.birthOrder ?? "";
  m.Phone = String(m.Phone ?? m.phone ?? "").trim();
  m.FacebookURL = String(m.FacebookURL ?? m.facebookUrl ?? m.Facebook ?? "").trim();
  m.City = String(m.City ?? m.city ?? "").trim();
  m.Occupation = String(m.Occupation ?? m.occupation ?? "").trim();
  m.Hobbies = String(m.Hobbies ?? m.hobbies ?? "").trim();
  m.Sports = String(m.Sports ?? m.sports ?? "").trim();
  m.PhotoURL = String(m.PhotoURL ?? m.photoUrl ?? m.Photo ?? "").trim();
  m.Bio = String(m.Bio ?? m.bio ?? "").trim();
  return m.MemberID ? m : null;
}

function normalizeWallNote(n) {
  if (!n) return null;
  const authorId = String(n.AuthorID || n.AuthorMemberID || "").trim();
  const relationshipLabel = String(n.RelationshipLabel || n.RelationLabel || "").trim();
  return {
    ...n,
    AuthorID: authorId,
    AuthorMemberID: authorId,
    RelationshipLabel: relationshipLabel,
    RelationLabel: relationshipLabel
  };
}

// ==========================================
// 2. THEME & INITIALIZATION
// ==========================================
function loadSavedTheme() {
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    return saved === "dark" ? "dark" : "light";
  } catch (_) {
    return "light";
  }
}

function applyTheme(theme) {
  const safeTheme = theme === "dark" ? "dark" : "light";
  document.documentElement.setAttribute("data-theme", safeTheme);
  document.body.setAttribute("data-theme", safeTheme);
  try {
    localStorage.setItem(THEME_STORAGE_KEY, safeTheme);
  } catch (_) {}

  const btn = document.getElementById("theme-toggle-btn");
  if (btn) {
    btn.textContent = safeTheme === "dark" ? "☀️" : "🌙";
    btn.title = safeTheme === "dark" ? "Switch to Light Mode" : "Switch to Dark Mode";
    btn.setAttribute("aria-label", btn.title);
  }
}

function toggleTheme() {
  const current = document.documentElement.getAttribute("data-theme") || "light";
  applyTheme(current === "dark" ? "light" : "dark");
}

function loadWallLastSeenMap() {
  try {
    const raw = localStorage.getItem(WALL_LAST_SEEN_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch (_) {
    return {};
  }
}

function saveWallLastSeenMap() {
  try {
    localStorage.setItem(WALL_LAST_SEEN_KEY, JSON.stringify(wallLastSeenMap));
  } catch (_) {}
}

function normalizeNoteTimestamp(val) {
  if (!val) return 0;
  const num = Number(val);
  if (!Number.isNaN(num) && num > 0) return num;
  const parsed = Date.parse(String(val));
  return Number.isNaN(parsed) ? 0 : parsed;
}

function markMemberNotesAsSeen(memberId, notes = []) {
  if (!memberId) return;
  const latest = notes.reduce(
    (maxTs, n) => Math.max(maxTs, normalizeNoteTimestamp(n.CreatedAt || n.Timestamp || n.Date)),
    Date.now()
  );
  wallLastSeenMap[memberId] = Math.max(wallLastSeenMap[memberId] || 0, latest);
  saveWallLastSeenMap();
}

function getUnreadNotesCount(memberId, notes = null) {
  if (!memberId) return 0;
  const list = Array.isArray(notes)
    ? notes
    : (notesCacheByMember[memberId] || allNotesCache.filter(n => (n.TargetMemberID || n.MemberID) === memberId));
  if (!list || !list.length) return 0;

  const lastSeen = wallLastSeenMap[memberId] || 0;
  if (!lastSeen) return list.length;

  return list.filter(n => normalizeNoteTimestamp(n.CreatedAt || n.Timestamp || n.Date) > lastSeen).length;
}

function getTotalUnreadNotesCount() {
  const seenIds = new Set(allMembers.map(m => m.MemberID));
  let total = 0;
  seenIds.forEach(id => {
    total += getUnreadNotesCount(id);
  });
  return total;
}

function updateUnreadBadgesUI() {
  const totalUnread = getTotalUnreadNotesCount();

  document.querySelectorAll(".member-card[data-member-id]").forEach(card => {
    const mid = card.getAttribute("data-member-id");
    const count = getUnreadNotesCount(mid);
    let badge = card.querySelector(".unread-note-badge");
    const hasMeBadge = Boolean(card.querySelector(".me-badge"));

    if (count > 0) {
      card.classList.add("has-unread-notes");
      if (!badge) {
        badge = document.createElement("span");
        badge.className = "unread-note-badge";
        card.appendChild(badge);
      }
      badge.classList.toggle("has-me-offset", hasMeBadge);
      badge.textContent = `💬 ${count} new`;
      badge.title = `${count} unread note${count > 1 ? "s" : ""}`;
    } else {
      card.classList.remove("has-unread-notes");
      if (badge) badge.remove();
    }
  });

  const bar = document.getElementById("viewer-session-bar");
  if (bar) {
    let pill = bar.querySelector("#topbar-unread-pill");
    if (totalUnread > 0) {
      if (!pill) {
        pill = document.createElement("button");
        pill.id = "topbar-unread-pill";
        pill.type = "button";
        pill.className = "topbar-unread-pill";
        pill.onclick = () => openLatestUnreadNoteProfile();
        bar.appendChild(pill);
      }
      pill.textContent = `💬 ${totalUnread} new`;
      pill.title = "Click to jump to a profile with unread notes";
    } else if (pill) {
      pill.remove();
    }
  }
}

function openLatestUnreadNoteProfile() {
  for (const m of allMembers) {
    if (getUnreadNotesCount(m.MemberID) > 0) {
      openProfileDrawer(m.MemberID);
      return;
    }
  }
}

function focusRootMember() {
  const root = getPrimitivoMember();
  if (root) {
    focusMember(root.MemberID);
  }
}

function updateFooterStats() {
  const membersEl = document.getElementById("footer-members-count");
  const branchesEl = document.getElementById("footer-branches-count");
  const branchSelect = document.getElementById("branch-filter");

  const directDescendants = allMembers.filter(m => String(m.Role).toLowerCase() === "descendant");
  const root = getPrimitivoMember();
  const topBranches = root ? getDirectChildrenOf(root.MemberID) : directDescendants;

  if (membersEl) {
    membersEl.textContent = `Total Members: ${allMembers.length}`;
  }
  if (branchesEl) {
    branchesEl.textContent = `Branches: ${topBranches.length}`;
  }
  if (branchSelect) {
    const prevVal = activeBranchFilter;
    branchSelect.innerHTML =
      `<option value="">Branches ▾</option>` +
      topBranches
        .map(b => `<option value="${escapeHtml(b.MemberID)}">${escapeHtml(b.Nickname || b.FullName)}</option>`)
        .join("");
    branchSelect.value = prevVal;
  }
}

function setTreeFilter(filterKey, btnEl) {
  activeStatusFilter = filterKey || "all";
  document.querySelectorAll(".filter-pill").forEach(btn => {
    btn.classList.toggle("active", btn === btnEl || btn.getAttribute("data-filter") === activeStatusFilter);
  });
  renderTree();
}

function applyGenerationFilter(genVal) {
  activeGenerationFilter = String(genVal || "");
  renderTree();
}

function applyBranchFilter(branchId) {
  activeBranchFilter = String(branchId || "");
  renderTree();
  if (activeBranchFilter) {
    focusMember(activeBranchFilter);
  }
}

function matchesActiveFilters(member, depth = 1) {
  if (activeStatusFilter === "living" && isDeceased(member)) return false;
  if (activeStatusFilter === "memorial" && !isDeceased(member)) return false;

  if (activeGenerationFilter) {
    const targetGen = Number(activeGenerationFilter);
    if (targetGen >= 4 && depth < 4) return false;
    if (targetGen < 4 && depth !== targetGen) return false;
  }

  return true;
}

document.addEventListener("DOMContentLoaded", () => {
  applyTheme(loadSavedTheme());
  restoreSessionState();
  setupPanAndZoom();
  setupSearch();
  setupAddMemberForm();
  loadAllNotesBackground();
  loadFamilyTree();
});

async function loadAllNotesBackground() {
  try {
    const res = await fetch(`${API_URL}?action=getAllNotes`, { cache: "no-store" });
    const data = await res.json();
    const rawNotes = Array.isArray(data?.notes) ? data.notes : (Array.isArray(data?.wallNotes) ? data.wallNotes : []);
    if (isApiSuccess(data) && Array.isArray(rawNotes)) {
      const normalized = rawNotes.map(normalizeWallNote).filter(Boolean);
      allNotesCache = normalized;
      const grouped = {};
      normalized.forEach(n => {
        const tid = n.TargetMemberID || n.MemberID;
        if (!tid) return;
        if (!grouped[tid]) grouped[tid] = [];
        grouped[tid].push(n);
      });
      notesCacheByMember = { ...grouped, ...notesCacheByMember };
      updateUnreadBadgesUI();
    }
  } catch (_) {}
}

function restoreSessionState() {
  try {
    viewerId = localStorage.getItem(VIEWER_STORAGE_KEY) || "";
    viewerPin = localStorage.getItem(VIEWER_PIN_KEY) || "";
    adminToken = localStorage.getItem(ADMIN_TOKEN_KEY) || "";
    const savedMode = localStorage.getItem(VIEWER_MODE_KEY) || "";
    const savedAdmin = localStorage.getItem(ADMIN_AUTH_KEY) === "true";

    if (savedAdmin) {
      isAdminMode = true;
    } else if (savedMode === "guest") {
      isAdminMode = false;
      adminToken = "";
      viewerId = "";
      viewerPin = "";
    }
  } catch (_) {}
  renderViewerSessionBar();
}

function persistSessionState() {
  try {
    if (viewerId) localStorage.setItem(VIEWER_STORAGE_KEY, viewerId);
    else localStorage.removeItem(VIEWER_STORAGE_KEY);

    if (viewerPin) localStorage.setItem(VIEWER_PIN_KEY, viewerPin);
    else localStorage.removeItem(VIEWER_PIN_KEY);

    if (isAdminMode) {
      localStorage.setItem(ADMIN_AUTH_KEY, "true");
      localStorage.setItem(VIEWER_MODE_KEY, "admin");
      if (adminToken) localStorage.setItem(ADMIN_TOKEN_KEY, adminToken);
    } else {
      localStorage.removeItem(ADMIN_AUTH_KEY);
      localStorage.removeItem(ADMIN_TOKEN_KEY);
      localStorage.setItem(VIEWER_MODE_KEY, viewerId ? "member" : "guest");
    }
  } catch (_) {}
}

async function promptAdminPin() {
  const enteredPin = window.prompt("Enter Admin PIN:");
  if (enteredPin === null) return false;
  const cleanPin = String(enteredPin).trim();
  if (!cleanPin) {
    alert("Admin PIN cannot be empty.");
    return false;
  }

  try {
    const res = await fetch(API_URL, {
      method: "POST",
      body: JSON.stringify({ action: "verifyAdminPin", pin: cleanPin })
    });
    const data = await res.json();
    if (isApiSuccess(data)) {
      adminToken = data.adminToken || "";
      return true;
    }
    alert(getApiError(data, "Invalid Admin PIN."));
    return false;
  } catch (err) {
    alert("Could not verify Admin PIN: " + err.message);
    return false;
  }
}

async function enterAdminMode() {
  if (isAdminMode) return true;
  const ok = await promptAdminPin();
  if (!ok) return false;
  isAdminMode = true;
  persistSessionState();
  renderViewerSessionBar();
  renderTree();
  return true;
}

function logoutSession() {
  isAdminMode = false;
  adminToken = "";
  viewerId = "";
  viewerPin = "";
  try {
    localStorage.removeItem(VIEWER_STORAGE_KEY);
    localStorage.removeItem(VIEWER_PIN_KEY);
    localStorage.removeItem(ADMIN_AUTH_KEY);
    localStorage.removeItem(ADMIN_TOKEN_KEY);
    localStorage.setItem(VIEWER_MODE_KEY, "guest");
  } catch (_) {}

  renderViewerSessionBar();
  renderTree();

  const drawer = document.getElementById("drawer-overlay");
  if (drawer && drawer.style.display !== "none") {
    const currentId = drawer.getAttribute("data-member-id");
    if (currentId) openProfileDrawer(currentId);
  }
}

function renderViewerSessionBar() {
  const actionsEl = document.querySelector(".header-actions");
  if (!actionsEl) return;

  let bar = document.getElementById("viewer-session-bar");
  if (!bar) {
    bar = document.createElement("div");
    bar.id = "viewer-session-bar";
    bar.style.cssText =
      "display:inline-flex;align-items:center;gap:6px;padding:4px 10px;border-radius:999px;background:var(--surface-subtle);border:1px solid var(--border);font-size:0.76rem;";
    actionsEl.prepend(bar);
  }

  const me = allMembers.find(m => m.MemberID === viewerId);

  if (isAdminMode) {
    bar.innerHTML = `
      <span style="color:var(--primary);font-weight:700;">🛡️ Admin</span>
      <button type="button" onclick="logoutSession()" style="border:none;background:transparent;color:var(--muted);cursor:pointer;font-size:0.74rem;text-decoration:underline;">Logout</button>
    `;
  } else if (me) {
    bar.innerHTML = `
      <span>Viewing as <strong>${escapeHtml(me.Nickname || me.FullName)}</strong></span>
      <button type="button" onclick="openViewerSelectModal()" style="border:none;background:transparent;color:var(--primary);cursor:pointer;font-size:0.74rem;text-decoration:underline;">Switch</button>
      <button type="button" onclick="logoutSession()" style="border:none;background:transparent;color:var(--muted);cursor:pointer;font-size:0.74rem;text-decoration:underline;">Logout</button>
    `;
  } else {
    bar.innerHTML = `
      <span style="color:var(--muted);">Guest</span>
      <button type="button" onclick="openViewerSelectModal()" style="border:none;background:transparent;color:var(--primary);cursor:pointer;font-weight:600;font-size:0.74rem;text-decoration:underline;">Set "This is me"</button>
      <button type="button" onclick="enterAdminMode()" style="border:none;background:transparent;color:var(--muted);cursor:pointer;font-size:0.74rem;text-decoration:underline;">Admin</button>
    `;
  }

  updateUnreadBadgesUI();
}

function openViewerSelectModal() {
  let modal = document.getElementById("viewer-select-modal");
  if (!modal) {
    modal = document.createElement("div");
    modal.id = "viewer-select-modal";
    modal.className = "overlay";
    modal.style.display = "none";
    modal.innerHTML = `
      <div class="modal-card" style="max-width:420px;">
        <button type="button" class="close-drawer" onclick="closeViewerSelectModal()">×</button>
        <h2 style="margin:0 0 6px;">Who are you in the family?</h2>
        <p class="modal-sub">Select your name and 4-digit PIN so you can post verified notes on family walls.</p>
        <div class="form-group">
          <label for="viewer-member-select">Select Family Member</label>
          <select id="viewer-member-select"></select>
        </div>
        <div class="form-group">
          <label for="viewer-pin-input">4-Digit Family PIN</label>
          <input id="viewer-pin-input" type="password" inputmode="numeric" maxlength="8" placeholder="e.g. 1234" />
        </div>
        <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:14px;">
          <button type="button" class="btn-secondary" onclick="clearViewerSelection()">Clear (Guest)</button>
          <button type="button" class="btn-primary" onclick="saveViewerSelection()">Save</button>
        </div>
      </div>
    `;
    document.body.appendChild(modal);
  }

  const select = modal.querySelector("#viewer-member-select");
  const sorted = [...allMembers].sort((a, b) => (a.FullName || "").localeCompare(b.FullName || ""));
  select.innerHTML =
    `<option value="">-- Choose your profile --</option>` +
    sorted
      .map(m => {
        const nick = m.Nickname ? ` (${m.Nickname})` : "";
        const selected = m.MemberID === viewerId ? "selected" : "";
        return `<option value="${escapeHtml(m.MemberID)}" ${selected}>${escapeHtml(m.FullName)}${escapeHtml(nick)}</option>`;
      })
      .join("");

  const pinInput = modal.querySelector("#viewer-pin-input");
  if (pinInput) pinInput.value = viewerPin || "";

  modal.style.display = "flex";
}

function closeViewerSelectModal() {
  const modal = document.getElementById("viewer-select-modal");
  if (modal) modal.style.display = "none";
}

function saveViewerSelection() {
  const select = document.getElementById("viewer-member-select");
  const pinInput = document.getElementById("viewer-pin-input");
  const chosenId = select ? select.value : "";
  const chosenPin = pinInput ? pinInput.value.trim() : "";

  if (!chosenId) {
    alert("Please select your name first.");
    return;
  }
  if (!/^\d{4,8}$/.test(chosenPin)) {
    alert("Please enter your 4-digit family PIN.");
    return;
  }

  viewerId = chosenId;
  viewerPin = chosenPin;
  isAdminMode = false;
  adminToken = "";
  persistSessionState();
  renderViewerSessionBar();
  closeViewerSelectModal();
  renderTree();
}

function clearViewerSelection() {
  logoutSession();
  closeViewerSelectModal();
}

// ==========================================
// 3. DATA LOADING & TREE HIERARCHY
// ==========================================
function ensureTreeRenderHost() {
  const canvas = document.getElementById("tree-canvas");
  let container = document.getElementById("tree-container");

  if (!container && canvas) {
    container = document.createElement("div");
    container.id = "tree-container";
    canvas.appendChild(container);
  }

  if (canvas) {
    const cs = window.getComputedStyle(canvas);
    if (cs.display === "none") canvas.style.display = "flex";
    if (parseFloat(cs.opacity) === 0) canvas.style.opacity = "1";
  }

  if (container) {
    const cs = window.getComputedStyle(container);
    if (cs.display === "none") container.style.display = "inline-block";
    if (parseFloat(cs.opacity) === 0) container.style.opacity = "1";
    if (!container.style.minHeight) container.style.minHeight = "240px";
  }

  return container;
}

async function loadFamilyTree() {
  const loader = document.getElementById("loader");
  const container = ensureTreeRenderHost();
  if (loader) loader.style.display = "block";
  if (container) container.innerHTML = "";

  try {
    const res = await fetch(`${API_URL}?action=getTree`, { cache: "no-store" });
    const data = await res.json();
    if (!isApiSuccess(data)) throw new Error(getApiError(data, "Failed to load family tree"));

    const list = Array.isArray(data.members) ? data.members : [];
    allMembers = list.map(normalizeMemberRecord).filter(Boolean);
    if (loader) loader.style.display = "none";
    renderViewerSessionBar();
    updateFooterStats();
    renderTree();
    loadAllNotesBackground();
  } catch (err) {
    if (loader) loader.style.display = "none";
    if (container) {
      container.innerHTML = `<p style="color:#dc2626;padding:24px;">Error loading tree: ${escapeHtml(err.message)}</p>`;
    }
  }
}

function getSpousesFor(memberId) {
  return allMembers.filter(m => String(m.Role).toLowerCase() === "spouse" && String(m.RelatedToID) === String(memberId));
}

function getDirectChildrenOf(parentId) {
  return allMembers
    .filter(m => String(m.Role).toLowerCase() === "descendant" && String(m.RelatedToID) === String(parentId))
    .sort((a, b) => {
      const orderA = Number(a.BirthOrder) || 999;
      const orderB = Number(b.BirthOrder) || 999;
      if (orderA !== orderB) return orderA - orderB;
      return String(a.BirthDate || "").localeCompare(String(b.BirthDate || ""));
    });
}

function countAllDescendants(memberId) {
  const direct = getDirectChildrenOf(memberId);
  let total = direct.length;
  direct.forEach(child => {
    total += countAllDescendants(child.MemberID);
  });
  return total;
}

function toggleBranchCollapse(event, memberId) {
  if (event) {
    event.preventDefault();
    event.stopPropagation();
  }
  if (!memberId) return;

  const willExpand = collapsedBranchIds.has(memberId);
  if (willExpand) {
    collapsedBranchIds.delete(memberId);
  } else {
    collapsedBranchIds.add(memberId);
  }

  renderTree({ animateBranchId: willExpand ? memberId : null });
}

function renderTree(options = {}) {
  const { animateBranchId = null } = options;
  const container = ensureTreeRenderHost();
  if (!container) return;

  const roots = allMembers.filter(
    m => String(m.Role || "").trim().toLowerCase() === "root" ||
      (!String(m.RelatedToID || "").trim() && String(m.Role || "").trim().toLowerCase() !== "spouse")
  );
  if (!roots.length) {
    container.innerHTML = `<p style="padding:24px;color:var(--muted);">No root family member found yet.</p>`;
    return;
  }

  const ul = document.createElement("ul");
  roots.forEach(root => {
    ul.appendChild(buildSubtreeNode(root, 1, animateBranchId));
  });

  container.innerHTML = "";
  container.appendChild(ul);
  updateUnreadBadgesUI();
}

function buildSubtreeNode(member, depth = 1, animateBranchId = null) {
  const li = document.createElement("li");
  const spouses = getSpousesFor(member.MemberID);
  const children = getDirectChildrenOf(member.MemberID);
  const hasChildren = children.length > 0;
  const isCollapsed = hasChildren && collapsedBranchIds.has(member.MemberID);

  const coupleDiv = document.createElement("div");
  coupleDiv.className = "couple-group";
  if (hasChildren) {
    coupleDiv.classList.add("has-children");
    coupleDiv.classList.add(isCollapsed ? "is-branch-collapsed" : "is-branch-expanded");
  }

  const primaryCard = createMemberCard(member, depth);
  if (!matchesActiveFilters(member, depth)) {
    primaryCard.style.opacity = "0.4";
  }
  coupleDiv.appendChild(primaryCard);

  spouses.forEach(sp => {
    const link = document.createElement("span");
    link.className = "couple-link";
    coupleDiv.appendChild(link);
    const spCard = createMemberCard(sp, depth);
    if (!matchesActiveFilters(sp, depth)) {
      spCard.style.opacity = "0.4";
    }
    coupleDiv.appendChild(spCard);
  });

  if (hasChildren) {
    const descCount = countAllDescendants(member.MemberID);
    const toggleBtn = document.createElement("button");
    toggleBtn.type = "button";
    toggleBtn.className = `branch-toggle-btn ${isCollapsed ? "is-collapsed" : "is-expanded"}`;
    toggleBtn.setAttribute("aria-expanded", String(!isCollapsed));
    toggleBtn.title = isCollapsed
      ? `Show ${descCount} descendant${descCount === 1 ? "" : "s"}`
      : `Hide ${descCount} descendant${descCount === 1 ? "" : "s"}`;
    toggleBtn.innerHTML = isCollapsed
      ? `<span>+ Show (${descCount})</span>`
      : `<span>− Hide (${descCount})</span>`;
    toggleBtn.addEventListener("click", e => {
      e.stopPropagation();
      toggleBranchCollapse(e, member.MemberID);
    });
    coupleDiv.appendChild(toggleBtn);
  }

  li.appendChild(coupleDiv);

  if (hasChildren && !isCollapsed) {
    const childUl = document.createElement("ul");
    if (animateBranchId && animateBranchId === member.MemberID) {
      childUl.classList.add("pop-down-enter");
    }
    children.forEach(ch => {
      childUl.appendChild(buildSubtreeNode(ch, depth + 1, animateBranchId));
    });
    li.appendChild(childUl);
  }

  return li;
}

function isDeceased(member) {
  if (!member) return false;
  if (member.IsDeceased === true || String(member.IsDeceased || "").trim().toUpperCase() === "TRUE") {
    return true;
  }
  const status = String(member.Status || member.LifeStatus || member.LivingStatus || "").trim().toLowerCase();
  if (["deceased", "passed", "passed away", "in memoriam", "late", "dead"].includes(status)) {
    return true;
  }
  const passedDate = getPassedDateRaw(member);
  return Boolean(passedDate && String(passedDate).trim());
}

function getPassedDateRaw(member) {
  if (!member) return "";
  return member.DateOfPassing || member.PassedDate || member.DeathDate || member.DateDied || "";
}

function extractYear(dateVal) {
  if (!dateVal) return null;
  const str = String(dateVal).trim();
  const isoMatch = /^(\d{4})[-/]\d{1,2}[-/]\d{1,2}/.exec(str);
  if (isoMatch) return Number(isoMatch[1]);

  const parsed = new Date(str);
  if (!Number.isNaN(parsed.getTime())) {
    return parsed.getFullYear();
  }

  const anyYear = /\b(18\d{2}|19\d{2}|20\d{2})\b/.exec(str);
  return anyYear ? Number(anyYear[1]) : null;
}

function getBirthYear(birthDateVal) {
  return extractYear(birthDateVal);
}

function getPassedYear(member) {
  return extractYear(getPassedDateRaw(member));
}

function formatLifespanYears(member) {
  if (!member || !isDeceased(member)) return "";
  const birthYr = getBirthYear(member.BirthDate);
  const passedYr = getPassedYear(member);
  if (birthYr && passedYr) return `${birthYr}–${passedYr}`;
  if (passedYr) return `Passed ${passedYr}`;
  if (birthYr) return `Born ${birthYr}`;
  return "In Loving Memory";
}

function createMemberCard(member, depth = 1) {
  const card = document.createElement("div");
  const deceased = isDeceased(member);
  const branchTone = ((Math.max(1, Number(depth) || 1) - 1) % 6) + 1;
  const memberId = String(member.MemberID || "").trim();

  card.className = "member-card";
  card.setAttribute("data-branch-tone", String(branchTone));
  if (deceased) card.classList.add("is-deceased");
  card.setAttribute("data-member-id", memberId);
  if (memberId && memberId === viewerId) {
    card.classList.add("is-me");
  }
  card.addEventListener("click", e => {
    e.stopPropagation();
    const clickedId = card.getAttribute("data-member-id");
    if (clickedId) openProfileDrawer(clickedId);
  });

  if (String(member.Role || "").toLowerCase() === "descendant" && member.BirthOrder) {
    const badge = document.createElement("span");
    const orderNum = Number(member.BirthOrder);
    const isBunso = String(member.IsBunso || "").toUpperCase() === "TRUE";
    badge.className = "order-badge" + (orderNum === 1 || isBunso ? " special" : "");
    badge.textContent = orderNum === 1 ? "#1 • Panganay" : isBunso ? `#${orderNum} • Bunso` : `#${orderNum}`;
    card.appendChild(badge);
  }

  if (memberId && memberId === viewerId) {
    const meBadge = document.createElement("span");
    meBadge.className = "me-badge";
    meBadge.textContent = "This is me";
    card.appendChild(meBadge);
  }

  const unreadCount = getUnreadNotesCount(memberId);
  if (unreadCount > 0) {
    card.classList.add("has-unread-notes");
    const unreadBadge = document.createElement("span");
    unreadBadge.className = "unread-note-badge" + (memberId === viewerId ? " has-me-offset" : "");
    unreadBadge.textContent = `💬 ${unreadCount} new`;
    unreadBadge.title = `${unreadCount} unread note${unreadCount > 1 ? "s" : ""}`;
    card.appendChild(unreadBadge);
  }

  card.appendChild(createAvatarElement(member, "avatar"));

  const nameEl = document.createElement("div");
  nameEl.className = "card-name";
  nameEl.textContent = member.FullName || "Unnamed";
  card.appendChild(nameEl);

  if (member.Nickname) {
    const nickEl = document.createElement("div");
    nickEl.className = "card-nickname";
    nickEl.textContent = `"${member.Nickname}"`;
    card.appendChild(nickEl);
  }

  if (deceased) {
    const memorialChip = document.createElement("div");
    memorialChip.className = "memorial-chip";
    memorialChip.textContent = `🕊️ ${formatLifespanYears(member)}`;
    card.appendChild(memorialChip);
  }

  return card;
}

function getInitials(name) {
  const parts = String(name || "?").trim().split(/\s+/);
  return ((parts[0]?.[0] || "") + (parts[1]?.[0] || "")).toUpperCase() || "?";
}

function createAvatarElement(member, className) {
  const photoUrl = normalizePhotoUrl(member.PhotoURL);
  if (photoUrl) {
    const img = document.createElement("img");
    img.className = className;
    if (isDeceased(member) && className.includes("profile-avatar")) {
      img.classList.add("deceased-avatar");
    }
    img.src = photoUrl;
    img.alt = member.FullName || "Member photo";
    img.loading = "lazy";
    img.onerror = function () {
      const fallback = document.createElement("div");
      fallback.className = className;
      if (isDeceased(member) && className.includes("profile-avatar")) {
        fallback.classList.add("deceased-avatar");
      }
      fallback.textContent = getInitials(member.FullName);
      this.replaceWith(fallback);
    };
    return img;
  }

  const div = document.createElement("div");
  div.className = className;
  if (isDeceased(member) && className.includes("profile-avatar")) {
    div.classList.add("deceased-avatar");
  }
  div.textContent = getInitials(member.FullName);
  return div;
}

function normalizePhotoUrl(url) {
  if (!url) return "";
  const clean = String(url).trim();
  if (!clean) return "";

  const driveMatch1 = /\/file\/d\/([a-zA-Z0-9_-]+)/.exec(clean);
  if (driveMatch1 && driveMatch1[1]) {
    return `https://drive.google.com/thumbnail?id=${driveMatch1[1]}&sz=w400`;
  }

  const driveMatch2 = /[?&]id=([a-zA-Z0-9_-]+)/.exec(clean);
  if (clean.includes("drive.google.com") && driveMatch2 && driveMatch2[1]) {
    return `https://drive.google.com/thumbnail?id=${driveMatch2[1]}&sz=w400`;
  }

  return clean;
}

// ==========================================
// 4. PROFILE DRAWER & FAMILY WALL NOTES
// ==========================================
function formatBirthDate(val) {
  if (!val) return "";
  const str = String(val).trim();
  const isoMatch = /^(\d{4}-\d{2}-\d{2})/.exec(str);
  if (isoMatch) return isoMatch[1];

  const parsed = new Date(str);
  if (!Number.isNaN(parsed.getTime())) {
    const yyyy = parsed.getFullYear();
    const mm = String(parsed.getMonth() + 1).padStart(2, "0");
    const dd = String(parsed.getDate()).padStart(2, "0");
    return `${yyyy}-${mm}-${dd}`;
  }
  return str;
}

function formatMonthDay(birthDateStr) {
  const clean = formatBirthDate(birthDateStr);
  if (!clean) return "";
  const match = /^\d{4}-(\d{2})-(\d{2})$/.exec(clean);
  if (!match) return "";
  const monthIdx = Number(match[1]) - 1;
  const dayNum = Number(match[2]);
  const months = [
    "January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December"
  ];
  const monthName = months[monthIdx];
  if (!monthName || dayNum < 1 || dayNum > 31) return "";
  return `${monthName} ${dayNum}`;
}

function getPrimitivoMember() {
  return (
    allMembers.find(m => m.MemberID === "M001" || m.MemberID === "P001") ||
    allMembers.find(m => /primitivo/i.test(String(m.FullName || ""))) ||
    allMembers.find(m => String(m.Role).toLowerCase() === "root") ||
    null
  );
}

function getBannerPhotoUrlForMember(member) {
  const ownPhoto = normalizePhotoUrl(member?.PhotoURL);
  if (ownPhoto) return ownPhoto;
  const primitivo = getPrimitivoMember();
  return normalizePhotoUrl(primitivo?.PhotoURL) || "";
}

function openPhotoLightbox(photoUrl, captionText = "") {
  if (!photoUrl) return;
  let overlay = document.getElementById("photo-lightbox-overlay");
  if (!overlay) {
    overlay = document.createElement("div");
    overlay.id = "photo-lightbox-overlay";
    overlay.className = "photo-lightbox-overlay";
    overlay.style.display = "none";
    overlay.onclick = () => closePhotoLightbox();
    overlay.innerHTML = `
      <img id="photo-lightbox-img" class="photo-lightbox-img" alt="Full size photo" />
      <div id="photo-lightbox-caption" class="photo-lightbox-caption"></div>
    `;
    document.body.appendChild(overlay);
  }

  const img = overlay.querySelector("#photo-lightbox-img");
  const cap = overlay.querySelector("#photo-lightbox-caption");
  img.src = photoUrl;
  img.alt = captionText || "Family member photo";
  cap.textContent = captionText ? `${captionText} — Click anywhere to close` : "Click anywhere to close";
  overlay.style.display = "flex";
}

function closePhotoLightbox() {
  const overlay = document.getElementById("photo-lightbox-overlay");
  if (overlay) overlay.style.display = "none";
}

function openProfileDrawer(memberId) {
  const cleanId = String(memberId || "").trim();
  const m = allMembers.find(x => String(x.MemberID || "").trim() === cleanId);
  if (!m) return;

  const overlay = document.getElementById("drawer-overlay");
  const content = document.getElementById("profile-content");
  if (!overlay || !content) return;

  overlay.setAttribute("data-member-id", cleanId);

  const hobbies = String(m.Hobbies || "").split(",").map(s => s.trim()).filter(Boolean);
  const sports = String(m.Sports || "").split(",").map(s => s.trim()).filter(Boolean);
  const bday = formatBirthDate(m.BirthDate);
  const passedDate = formatBirthDate(getPassedDateRaw(m));
  const deceased = isDeceased(m);
  const lifespanText = formatLifespanYears(m);
  const isMe = m.MemberID === viewerId;
  const photoUrl = normalizePhotoUrl(m.PhotoURL);
  const bannerPhotoUrl = getBannerPhotoUrlForMember(m);
  const canEditMember = isAdminMode;

  const avatarEl = createAvatarElement(m, "profile-avatar");
  if (photoUrl) {
    avatarEl.title = "Click to view full-size photo";
    avatarEl.onclick = e => {
      e.stopPropagation();
      openPhotoLightbox(photoUrl, m.FullName || "Family Member");
    };
  }

  const stickyHeader = document.createElement("div");
  stickyHeader.className = "profile-sticky-header profile-hero-card";

  const bannerDiv = document.createElement("div");
  bannerDiv.className = deceased ? "profile-hero-banner" : "profile-hero-banner is-living-banner";

  if (bannerPhotoUrl) {
    const bannerImg = document.createElement("img");
    bannerImg.className = "profile-hero-banner-img";
    bannerImg.src = bannerPhotoUrl;
    bannerImg.alt = "";
    bannerImg.setAttribute("aria-hidden", "true");
    bannerDiv.appendChild(bannerImg);
  }

  bannerDiv.innerHTML += `
    <svg class="profile-hero-botanical" viewBox="0 0 520 120" fill="none" aria-hidden="true">
      <path d="M-10 105 C35 72 62 36 86 6" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>
      <path d="M26 78 C8 74 -4 62 -4 46 C12 48 24 60 26 78 Z" fill="currentColor" opacity="0.55"/>
      <path d="M48 52 C30 48 20 36 22 20 C36 24 46 36 48 52 Z" fill="currentColor" opacity="0.55"/>
      <path d="M68 28 C54 22 48 10 54 -2 C66 4 72 14 68 28 Z" fill="currentColor" opacity="0.55"/>
      <path d="M530 105 C485 72 458 36 434 6" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>
      <path d="M494 78 C512 74 524 62 524 46 C508 48 496 60 494 78 Z" fill="currentColor" opacity="0.55"/>
      <path d="M472 52 C490 48 500 36 498 20 C484 24 474 36 472 52 Z" fill="currentColor" opacity="0.55"/>
      <path d="M452 28 C466 22 472 10 466 -2 C454 4 448 14 452 28 Z" fill="currentColor" opacity="0.55"/>
    </svg>
  `;
  stickyHeader.appendChild(bannerDiv);

  if (deceased) {
    const cornerPill = document.createElement("span");
    cornerPill.className = "memorial-corner-pill";
    cornerPill.textContent = `🕊️ ${lifespanText}`;
    stickyHeader.appendChild(cornerPill);
  }

  const identityDiv = document.createElement("div");
  identityDiv.className = "profile-hero-identity";

  const avatarWrap = document.createElement("div");
  avatarWrap.className = "profile-hero-avatar-wrap";
  avatarWrap.appendChild(avatarEl);
  identityDiv.appendChild(avatarWrap);

  const h2 = document.createElement("h2");
  h2.className = "profile-hero-name";
  h2.textContent = m.FullName || "Unnamed";
  identityDiv.appendChild(h2);

  if (m.Nickname) {
    const nickDiv = document.createElement("div");
    nickDiv.className = "profile-hero-nick";
    nickDiv.textContent = `"${m.Nickname}"`;
    identityDiv.appendChild(nickDiv);
  }

  const metaParts = [];
  if (m.Occupation) metaParts.push(`<span>${escapeHtml(m.Occupation)}</span>`);
  if (m.City) metaParts.push(`<span>${escapeHtml(m.City)}</span>`);
  if (!deceased && bday) metaParts.push(`<span>Born ${escapeHtml(bday)}</span>`);

  if (metaParts.length) {
    const metaInline = document.createElement("div");
    metaInline.className = "profile-meta-inline";
    metaInline.innerHTML = metaParts.join('<span class="meta-dot">•</span>');
    identityDiv.appendChild(metaInline);
  }

  const subParts = [];
  if (deceased) {
    if (bday) subParts.push(`Born ${escapeHtml(bday)}`);
    if (passedDate) subParts.push(`Passed ${escapeHtml(passedDate)}`);
  }
  if (m.Role) subParts.push(escapeHtml(m.Role));
  if (m.BirthOrder) subParts.push(`Order #${escapeHtml(String(m.BirthOrder))}`);

  if (subParts.length) {
    const subLine = document.createElement("div");
    subLine.className = "profile-meta-subline";
    subLine.innerHTML = subParts.join('<span class="meta-dot">•</span>');
    identityDiv.appendChild(subLine);
  }

  const actionRow = document.createElement("div");
  actionRow.className = "action-row profile-hero-actions";

  if (m.Phone) {
    const cleanPhone = String(m.Phone).replace(/[^+\d]/g, "");
    actionRow.innerHTML += `
      <a class="action-pill" href="tel:${escapeHtml(cleanPhone)}">📞 Call</a>
      <a class="action-pill" href="sms:${escapeHtml(cleanPhone)}">💬 SMS</a>
    `;
  }
  if (m.FacebookURL) {
    actionRow.innerHTML += `<a class="action-pill" href="${escapeHtml(m.FacebookURL)}" target="_blank" rel="noopener">🌐 Facebook</a>`;
  }
  if (!isMe) {
    actionRow.innerHTML += `<button type="button" class="action-pill" onclick="setAsMe('${escapeHtml(m.MemberID)}')">⭐ This is me</button>`;
  }
  if (canEditMember) {
    actionRow.innerHTML += `<button type="button" class="action-pill" onclick="openEditMemberModal('${escapeHtml(m.MemberID)}')">✏️ Edit</button>`;
    actionRow.innerHTML += `<button type="button" class="action-pill" style="color:#dc2626;" onclick="deleteMemberRecord('${escapeHtml(m.MemberID)}')">🗑️ Delete</button>`;
  }

  identityDiv.appendChild(actionRow);
  stickyHeader.appendChild(identityDiv);

  const scrollBody = document.createElement("div");
  scrollBody.className = "profile-scroll-body";

  if (photoUrl) {
    const cap = document.createElement("div");
    cap.className = "profile-caption";
    cap.textContent = "Tap photo to view full size";
    scrollBody.appendChild(cap);
  }

  if (deceased) {
    const tribute = document.createElement("div");
    tribute.className = "profile-tribute";
    tribute.textContent = `Forever remembered by the Bernaldez family (${lifespanText}).`;
    scrollBody.appendChild(tribute);
  }

  if (m.Bio) {
    const bio = document.createElement("p");
    bio.className = "profile-bio";
    bio.textContent = m.Bio;
    scrollBody.appendChild(bio);
  }

  if (hobbies.length) {
    scrollBody.innerHTML += `
      <div class="section-label">Hobbies</div>
      <div class="tag-list">${hobbies.map(h => `<span class="tag">${escapeHtml(h)}</span>`).join("")}</div>
    `;
  }

  if (sports.length) {
    scrollBody.innerHTML += `
      <div class="section-label">Sports</div>
      <div class="tag-list">${sports.map(s => `<span class="tag">${escapeHtml(s)}</span>`).join("")}</div>
    `;
  }

  const wallContainer = document.createElement("div");
  wallContainer.id = "profile-wall-section";
  wallContainer.className = "wall-section";
  wallContainer.innerHTML = `<div class="wall-empty">Loading family notes...</div>`;
  scrollBody.appendChild(wallContainer);

  content.innerHTML = "";
  content.appendChild(stickyHeader);
  content.appendChild(scrollBody);
  overlay.style.display = "flex";

  loadMemberNotes(cleanId);
}

function closeProfileDrawer() {
  const overlay = document.getElementById("drawer-overlay");
  if (overlay) {
    const mid = overlay.getAttribute("data-member-id");
    if (mid) {
      markMemberNotesAsSeen(mid, notesCacheByMember[mid] || []);
      updateUnreadBadgesUI();
    }
    overlay.style.display = "none";
  }
}

async function loadMemberNotes(memberId) {
  const wallEl = document.getElementById("profile-wall-section");
  if (!wallEl) return;

  if (Array.isArray(notesCacheByMember[memberId])) {
    renderMemberNotesWall(memberId, notesCacheByMember[memberId]);
  }

  try {
    const res = await fetch(`${API_URL}?action=getNotes&memberId=${encodeURIComponent(memberId)}`, {
      cache: "no-store"
    });
    const data = await res.json();
    if (!isApiSuccess(data)) throw new Error(getApiError(data, "Failed to load notes"));

    const rawNotes = Array.isArray(data.notes) ? data.notes : (Array.isArray(data.wallNotes) ? data.wallNotes : []);
    const notes = rawNotes.map(normalizeWallNote).filter(Boolean);
    notesCacheByMember[memberId] = notes;
    renderMemberNotesWall(memberId, notes);
  } catch (err) {
    if (!Array.isArray(notesCacheByMember[memberId])) {
      wallEl.innerHTML = `
        <div class="wall-header">
          <h3 class="wall-heading">💬 Family Wall &amp; Notes</h3>
        </div>
        <div class="wall-empty">Could not load notes right now.</div>
        <button type="button" class="btn-primary wall-leave-btn" onclick="openLeaveNoteModal('${escapeHtml(memberId)}')">
          ✍️ Leave a Note
        </button>
      `;
    }
  }
}

function renderMemberNotesWall(memberId, notes, showAll = false) {
  const wallEl = document.getElementById("profile-wall-section");
  if (!wallEl) return;

  const member = allMembers.find(m => m.MemberID === memberId);
  const firstName = (member?.Nickname || member?.FullName || "this relative").split(" ")[0];
  const lastSeen = wallLastSeenMap[memberId] || 0;
  const unreadCount = getUnreadNotesCount(memberId, notes);
  const visibleNotes = showAll ? notes : notes.slice(0, 3);
  const hiddenCount = Math.max(0, notes.length - visibleNotes.length);

  const notesHtml = notes.length
    ? `
      <div class="wall-list">
        ${visibleNotes.map(n => {
          const ts = normalizeNoteTimestamp(n.CreatedAt || n.Timestamp || n.Date);
          const isUnreadNote = lastSeen > 0 && ts > lastSeen;
          const authorId = n.AuthorID || n.AuthorMemberID || "";
          const relLabel = n.RelationshipLabel || n.RelationLabel || "";
          const canDelete = isAdminMode || (viewerId && authorId === viewerId);
          return `
            <div class="wall-note-card ${isUnreadNote ? "is-unread" : ""}">
              <div class="wall-note-top">
                <div class="wall-note-author-wrap">
                  <strong>${escapeHtml(n.AuthorName || "Family Member")}</strong>
                  ${relLabel ? `<span class="wall-note-rel">${escapeHtml(relLabel)}</span>` : ""}
                  ${isUnreadNote ? `<span class="wall-new-pill">NEW</span>` : ""}
                  ${authorId ? `<span class="wall-verified-badge" title="Verified Family Member">✓</span>` : ""}
                </div>
                <div class="wall-note-meta">
                  <span>${escapeHtml(formatNoteDate(n.CreatedAt))}</span>
                  ${canDelete ? `<button type="button" class="wall-note-delete" title="Delete note" onclick="deleteWallNote('${escapeHtml(n.NoteID)}', '${escapeHtml(memberId)}')">🗑️</button>` : ""}
                </div>
              </div>
              <p class="wall-note-message">${escapeHtml(n.Message || "")}</p>
            </div>
          `;
        }).join("")}
      </div>
      ${hiddenCount > 0 ? `<button type="button" class="wall-view-all-btn" onclick="expandAllMemberNotes('${escapeHtml(memberId)}')">View all ${notes.length} notes</button>` : ""}
    `
    : `<div class="wall-empty">No notes yet for ${escapeHtml(firstName)}. Be the first to leave a memory or greeting!</div>`;

  wallEl.innerHTML = `
    <div class="wall-header">
      <h3 class="wall-heading">
        💬 Family Wall &amp; Notes
        ${unreadCount > 0 ? `<span class="wall-new-header-pill">${unreadCount} new</span>` : ""}
      </h3>
      <span class="wall-count-pill">${notes.length} ${notes.length === 1 ? "note" : "notes"}</span>
    </div>
    ${notesHtml}
    <button type="button" class="btn-primary wall-leave-btn" onclick="openLeaveNoteModal('${escapeHtml(memberId)}')">
      ✍️ Leave a Note
    </button>
  `;
}

function expandAllMemberNotes(memberId) {
  const notes = notesCacheByMember[memberId] || [];
  renderMemberNotesWall(memberId, notes, true);
}

function formatNoteDate(val) {
  if (!val) return "";
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return String(val);
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

function openLeaveNoteModal(targetMemberId) {
  const target = allMembers.find(m => m.MemberID === targetMemberId);
  if (!target) return;

  let modal = document.getElementById("leave-note-modal");
  if (!modal) {
    modal = document.createElement("div");
    modal.id = "leave-note-modal";
    modal.className = "overlay";
    modal.style.display = "none";
    modal.innerHTML = `
      <div class="modal-card" style="max-width:440px;">
        <button type="button" class="close-drawer" onclick="closeLeaveNoteModal()">×</button>
        <h2 id="note-modal-title" style="margin:0 0 6px;">Leave a Note</h2>
        <p id="note-modal-sub" class="modal-sub"></p>
        <form id="leave-note-form">
          <input type="hidden" id="note-target-id" />
          <div class="form-group" id="note-author-select-group">
            <label for="note-author-member-select">Who is writing this note? *</label>
            <select id="note-author-member-select"></select>
          </div>
          <div class="form-group" id="note-author-name-group" style="display:none;">
            <label for="note-author-name">Your Name *</label>
            <input id="note-author-name" type="text" placeholder="e.g. Tito Ramon" />
          </div>
          <div class="form-group" id="note-pin-group">
            <label for="note-author-pin">4-Digit Family PIN *</label>
            <input id="note-author-pin" type="password" inputmode="numeric" maxlength="8" placeholder="Enter your 4-digit PIN" />
          </div>
          <div class="form-group">
            <label for="note-rel-label">Relationship Tag (optional)</label>
            <input id="note-rel-label" type="text" placeholder="e.g. Cousin, Tita, Tito, Brother, Apo" />
          </div>
          <div class="form-group">
            <label for="note-message">Message *</label>
            <textarea id="note-message" class="wall-textarea" required placeholder="Write a birthday wish, family memory, or tribute..."></textarea>
          </div>
          <button type="submit" id="note-submit-btn" class="btn-primary full-width">Post Note</button>
        </form>
      </div>
    `;
    document.body.appendChild(modal);
    document.getElementById("leave-note-form").addEventListener("submit", submitWallNote);
  }

  const titleEl = document.getElementById("note-modal-title");
  const subEl = document.getElementById("note-modal-sub");
  const targetInput = document.getElementById("note-target-id");
  const authorSelectGroup = document.getElementById("note-author-select-group");
  const authorSelect = document.getElementById("note-author-member-select");
  const authorNameGroup = document.getElementById("note-author-name-group");
  const authorNameInput = document.getElementById("note-author-name");
  const pinGroup = document.getElementById("note-pin-group");
  const pinInput = document.getElementById("note-author-pin");
  const relInput = document.getElementById("note-rel-label");
  const msgInput = document.getElementById("note-message");

  const displayTarget = target.Nickname ? `${target.FullName} (${target.Nickname})` : target.FullName;
  titleEl.textContent = `Leave a Note for ${target.Nickname || target.FullName}`;
  subEl.textContent = `Posting to ${displayTarget}'s family wall`;
  targetInput.value = targetMemberId;

  const sortedMembers = [...allMembers].sort((a, b) => (a.FullName || "").localeCompare(b.FullName || ""));
  authorSelect.innerHTML =
    `<option value="">-- Select your name --</option>` +
    sortedMembers
      .map(m => {
        const nick = m.Nickname ? ` (${m.Nickname})` : "";
        const sel = m.MemberID === viewerId ? "selected" : "";
        return `<option value="${escapeHtml(m.MemberID)}" ${sel}>${escapeHtml(m.FullName)}${escapeHtml(nick)}</option>`;
      })
      .join("");

  if (isAdminMode) {
    authorSelectGroup.style.display = "none";
    authorNameGroup.style.display = "flex";
    authorNameInput.value = "Admin";
    pinGroup.style.display = "none";
    pinInput.value = "";
  } else {
    authorSelectGroup.style.display = "flex";
    authorNameGroup.style.display = "none";
    authorNameInput.value = "";
    pinGroup.style.display = "flex";
    pinInput.value = viewerPin || "";
  }

  relInput.value = "";
  msgInput.value = "";
  modal.style.display = "flex";
}

function closeLeaveNoteModal() {
  const modal = document.getElementById("leave-note-modal");
  if (modal) modal.style.display = "none";
}

async function submitWallNote(e) {
  e.preventDefault();
  const btn = document.getElementById("note-submit-btn");
  const targetMemberId = document.getElementById("note-target-id").value;
  const authorSelect = document.getElementById("note-author-member-select");
  const authorNameInput = document.getElementById("note-author-name");
  const pinInput = document.getElementById("note-author-pin");
  const relInput = document.getElementById("note-rel-label");
  const msgInput = document.getElementById("note-message");

  const message = msgInput.value.trim();
  const relationshipLabel = relInput.value.trim();
  if (!message) return;

  let payload = {
    action: "addNote",
    targetMemberId,
    relationshipLabel,
    message
  };

  if (isAdminMode) {
    payload.authorId = "ADMIN";
    payload.authorName = authorNameInput.value.trim() || "Admin";
    payload.isAdmin = true;
    payload.adminToken = adminToken;
  } else {
    const selectedAuthorId = (authorSelect && authorSelect.value) || viewerId;
    const enteredPin = pinInput ? pinInput.value.trim() : "";

    if (!selectedAuthorId) {
      alert("Please select your name from the list.");
      return;
    }
    if (!/^\d{4,8}$/.test(enteredPin)) {
      alert("Please enter your 4-digit family PIN.");
      return;
    }

    const authorMember = allMembers.find(m => m.MemberID === selectedAuthorId);
    payload.authorId = selectedAuthorId;
    payload.authorName = authorMember ? (authorMember.Nickname || authorMember.FullName) : "Family Member";
    payload.pin = enteredPin;

    viewerId = selectedAuthorId;
    viewerPin = enteredPin;
    persistSessionState();
    renderViewerSessionBar();
    renderTree();
  }

  btn.disabled = true;
  btn.textContent = "Posting...";

  try {
    const res = await fetch(API_URL, {
      method: "POST",
      body: JSON.stringify(payload)
    });
    const data = await res.json();
    if (!isApiSuccess(data)) throw new Error(getApiError(data, "Failed to post note"));

    closeLeaveNoteModal();
    await loadMemberNotes(targetMemberId);
    await loadAllNotesBackground();
  } catch (err) {
    alert("Error posting note: " + err.message);
  } finally {
    btn.disabled = false;
    btn.textContent = "Post Note";
  }
}

async function deleteWallNote(noteId, memberId) {
  if (!noteId) return;
  if (!confirm("Delete this note?")) return;

  try {
    const res = await fetch(API_URL, {
      method: "POST",
      body: JSON.stringify({
        action: "deleteNote",
        noteId,
        authorId: isAdminMode ? "ADMIN" : viewerId,
        pin: isAdminMode ? "" : viewerPin,
        isAdmin: isAdminMode,
        adminToken: isAdminMode ? adminToken : ""
      })
    });
    const data = await res.json();
    if (!isApiSuccess(data)) throw new Error(getApiError(data, "Could not delete note"));

    await loadMemberNotes(memberId);
    await loadAllNotesBackground();
  } catch (err) {
    alert("Error deleting note: " + err.message);
  }
}

async function setAsMe(memberId) {
  if (isAdminMode) {
    viewerId = memberId;
    persistSessionState();
    renderViewerSessionBar();
    renderTree();
    openProfileDrawer(memberId);
    return;
  }

  const member = allMembers.find(m => m.MemberID === memberId);
  const label = member ? (member.Nickname || member.FullName) : "this profile";
  const enteredPin = window.prompt(`Enter your 4-digit family PIN to set "${label}" as "This is me":`);
  if (enteredPin === null) return;
  const cleanPin = String(enteredPin).trim();
  if (!/^\d{4,8}$/.test(cleanPin)) {
    alert("Please enter a valid 4-digit PIN.");
    return;
  }

  viewerId = memberId;
  viewerPin = cleanPin;
  persistSessionState();
  renderViewerSessionBar();
  renderTree();
  openProfileDrawer(memberId);
}

// ==========================================
// 5. SEARCH, PAN & ZOOM
// ==========================================
function setupSearch() {
  const input = document.getElementById("search-input");
  const resultsEl = document.getElementById("search-results");
  if (!input || !resultsEl) return;

  input.addEventListener("input", () => {
    const q = input.value.trim().toLowerCase();
    if (!q) {
      resultsEl.style.display = "none";
      resultsEl.innerHTML = "";
      return;
    }

    const matches = allMembers.filter(m =>
      [m.FullName, m.Nickname, m.Hobbies, m.Sports, m.Occupation, m.City]
        .filter(Boolean)
        .some(field => String(field).toLowerCase().includes(q))
    );

    if (!matches.length) {
      resultsEl.innerHTML = `<div class="search-item">No matching family members</div>`;
      resultsEl.style.display = "block";
      return;
    }

    resultsEl.innerHTML = matches
      .map(m => {
        const sub = [m.Nickname ? `"${m.Nickname}"` : "", m.City || "", m.Occupation || ""].filter(Boolean).join(" • ");
        return `<div class="search-item" onclick="focusMember('${escapeHtml(m.MemberID)}')">
          <strong>${escapeHtml(m.FullName)}</strong>${sub ? `<br><small style="color:var(--muted);">${escapeHtml(sub)}</small>` : ""}
        </div>`;
      })
      .join("");
    resultsEl.style.display = "block";
  });

  document.addEventListener("click", e => {
    if (!e.target.closest(".search-wrap")) {
      resultsEl.style.display = "none";
    }
  });
}

function expandAncestorsForMember(memberId) {
  let changed = false;
  let curr = allMembers.find(m => m.MemberID === memberId);
  const visited = new Set();

  while (curr && curr.RelatedToID && !visited.has(curr.MemberID)) {
    visited.add(curr.MemberID);
    const parentId = curr.RelatedToID;
    if (collapsedBranchIds.has(parentId)) {
      collapsedBranchIds.delete(parentId);
      changed = true;
    }
    curr = allMembers.find(m => m.MemberID === parentId);
  }

  return changed;
}

function focusMember(memberId) {
  const resultsEl = document.getElementById("search-results");
  if (resultsEl) resultsEl.style.display = "none";

  const expanded = expandAncestorsForMember(memberId);
  if (expanded) {
    renderTree();
  }

  document.querySelectorAll(".member-card.highlighted").forEach(el => el.classList.remove("highlighted"));
  const card = document.querySelector(`.member-card[data-member-id="${memberId}"]`);
  if (card) {
    card.classList.add("highlighted");
    card.scrollIntoView({ behavior: "smooth", block: "center", inline: "center" });
  }
  openProfileDrawer(memberId);
}

function setupPanAndZoom() {
  const viewport = document.getElementById("tree-viewport");
  if (!viewport) return;

  let isDragging = false;
  let startX = 0;
  let startY = 0;
  let scrollLeft = 0;
  let scrollTop = 0;

  viewport.addEventListener("mousedown", e => {
    if (e.target.closest(".member-card") || e.target.closest("button") || e.target.closest("a")) return;
    isDragging = true;
    viewport.classList.add("is-dragging");
    startX = e.pageX - viewport.offsetLeft;
    startY = e.pageY - viewport.offsetTop;
    scrollLeft = viewport.scrollLeft;
    scrollTop = viewport.scrollTop;
  });

  window.addEventListener("mouseup", () => {
    isDragging = false;
    viewport.classList.remove("is-dragging");
  });

  viewport.addEventListener("mousemove", e => {
    if (!isDragging) return;
    e.preventDefault();
    const x = e.pageX - viewport.offsetLeft;
    const y = e.pageY - viewport.offsetTop;
    viewport.scrollLeft = scrollLeft - (x - startX) * 1.2;
    viewport.scrollTop = scrollTop - (y - startY) * 1.2;
  });
}

function setZoom(val) {
  currentZoom = Math.min(1.5, Math.max(0.6, Number(val.toFixed(2))));
  const canvas = document.getElementById("tree-canvas");
  const label = document.getElementById("zoom-label");
  if (canvas) canvas.style.transform = `scale(${currentZoom})`;
  if (label) label.textContent = `${Math.round(currentZoom * 100)}%`;
}

function zoomIn() {
  setZoom(currentZoom + 0.1);
}

function zoomOut() {
  setZoom(currentZoom - 0.1);
}

function resetZoom() {
  activeStatusFilter = "all";
  activeGenerationFilter = "";
  activeBranchFilter = "";
  document.querySelectorAll(".filter-pill").forEach(btn => {
    btn.classList.toggle("active", btn.getAttribute("data-filter") === "all");
  });
  const genSelect = document.getElementById("generation-filter");
  const brSelect = document.getElementById("branch-filter");
  if (genSelect) genSelect.value = "";
  if (brSelect) brSelect.value = "";
  renderTree();

  setZoom(1);
  const viewport = document.getElementById("tree-viewport");
  if (viewport) {
    viewport.scrollTo({ left: 0, top: 0, behavior: "smooth" });
  }
}

// ==========================================
// 6. STEP WIZARD (ADD & EDIT FAMILY MEMBER)
// ==========================================
function setWizardStep(step) {
  const targetStep = Math.min(3, Math.max(1, Number(step) || 1));
  if (targetStep > 1 && !editingMemberId) {
    const fullNameInput = document.getElementById("m-fullname");
    if (fullNameInput && !fullNameInput.value.trim()) {
      fullNameInput.focus();
      alert("Please enter the Full Name first before moving to the next step.");
      return;
    }
  }

  currentWizardStep = targetStep;

  document.querySelectorAll(".form-step").forEach(el => {
    const s = Number(el.getAttribute("data-step"));
    el.style.display = s === currentWizardStep ? "block" : "none";
  });

  document.querySelectorAll(".wizard-step-pill").forEach(pill => {
    const s = Number(pill.getAttribute("data-step-pill"));
    pill.classList.toggle("active", s === currentWizardStep);
    pill.classList.toggle("done", s < currentWizardStep);
  });

  const prevBtn = document.getElementById("wizard-prev-btn");
  const nextBtn = document.getElementById("wizard-next-btn");
  const submitBtn = document.getElementById("submit-member-btn");

  if (prevBtn) prevBtn.style.display = currentWizardStep > 1 ? "inline-block" : "none";
  if (nextBtn) nextBtn.style.display = currentWizardStep < 3 ? "inline-block" : "none";
  if (submitBtn) submitBtn.style.display = currentWizardStep === 3 ? "inline-block" : "none";
}

function nextWizardStep() {
  setWizardStep(currentWizardStep + 1);
}

function prevWizardStep() {
  setWizardStep(currentWizardStep - 1);
}

function populateRelationshipDropdowns(selectedParentId = "", selectedSpouseTargetId = "") {
  const parentSelect = document.getElementById("m-parent");
  const spouseSelect = document.getElementById("m-spouse-of");

  const candidates = allMembers.filter(m => String(m.Role).toLowerCase() !== "spouse");
  const optionsHtml = candidates
    .map(m => {
      const nick = m.Nickname ? ` (${m.Nickname})` : "";
      return `<option value="${escapeHtml(m.MemberID)}">${escapeHtml(m.FullName)}${escapeHtml(nick)} [${escapeHtml(m.Role)}]</option>`;
    })
    .join("");

  if (parentSelect) {
    parentSelect.innerHTML = `<option value="">-- Select parent / branch head --</option>${optionsHtml}`;
    if (selectedParentId && candidates.some(c => c.MemberID === selectedParentId)) {
      parentSelect.value = selectedParentId;
    }
  }
  if (spouseSelect) {
    spouseSelect.innerHTML = `<option value="">-- Select family member married to --</option>${optionsHtml}`;
    if (selectedSpouseTargetId && candidates.some(c => c.MemberID === selectedSpouseTargetId)) {
      spouseSelect.value = selectedSpouseTargetId;
    }
  }
}

function applyDefaultWizardPrefills() {
  const parentSelect = document.getElementById("m-parent");
  const orderInput = document.getElementById("m-order");
  const genderSelect = document.getElementById("m-gender");
  const cityInput = document.getElementById("m-city");
  const hobbiesInput = document.getElementById("m-hobbies");
  const sportsInput = document.getElementById("m-sports");

  if (parentSelect && DEFAULT_PREFILLED_WIZARD.parentId) {
    const exists = Array.from(parentSelect.options).some(o => o.value === DEFAULT_PREFILLED_WIZARD.parentId);
    if (exists) parentSelect.value = DEFAULT_PREFILLED_WIZARD.parentId;
  }
  if (orderInput && !orderInput.value) orderInput.value = DEFAULT_PREFILLED_WIZARD.birthOrder;
  if (genderSelect && DEFAULT_PREFILLED_WIZARD.gender) genderSelect.value = DEFAULT_PREFILLED_WIZARD.gender;
  if (cityInput && !cityInput.value) cityInput.value = DEFAULT_PREFILLED_WIZARD.city;
  if (hobbiesInput && !hobbiesInput.value) hobbiesInput.value = DEFAULT_PREFILLED_WIZARD.hobbies;
  if (sportsInput && !sportsInput.value) sportsInput.value = DEFAULT_PREFILLED_WIZARD.sports;
}

async function openAddMemberModal() {
  const ok = await enterAdminMode();
  if (!ok) return;

  editingMemberId = null;
  const modal = document.getElementById("add-member-modal");
  const form = document.getElementById("add-member-form");
  const titleEl = document.getElementById("member-modal-title");
  const subEl = document.getElementById("member-modal-sub");
  const submitBtn = document.getElementById("submit-member-btn");
  const roleToggle = document.getElementById("role-toggle-group");

  if (titleEl) titleEl.textContent = "Join the Family Tree";
  if (subEl) subEl.textContent = "Complete the 3 quick steps below to add a family member.";
  if (submitBtn) submitBtn.textContent = "Save to Family Tree";
  if (roleToggle) roleToggle.style.display = "grid";

  if (form) form.reset();
  populateRelationshipDropdowns(DEFAULT_PREFILLED_WIZARD.parentId, "");
  setFormRole("Descendant");
  applyDefaultWizardPrefills();
  setWizardStep(1);
  if (modal) modal.style.display = "flex";
}

function openEditMemberModal(memberId) {
  if (!isAdminMode) {
    alert("Admin access is required to edit family members.");
    return;
  }
  const m = allMembers.find(x => x.MemberID === memberId);
  if (!m) return;

  editingMemberId = memberId;
  const modal = document.getElementById("add-member-modal");
  const form = document.getElementById("add-member-form");
  const titleEl = document.getElementById("member-modal-title");
  const subEl = document.getElementById("member-modal-sub");
  const submitBtn = document.getElementById("submit-member-btn");
  const roleToggle = document.getElementById("role-toggle-group");

  if (titleEl) titleEl.textContent = `Edit ${m.FullName || "Family Member"}`;
  if (subEl) subEl.textContent = `Editing profile (${m.MemberID})`;
  if (submitBtn) submitBtn.textContent = "Update Family Member";
  if (roleToggle) roleToggle.style.display = "none";

  if (form) form.reset();
  populateRelationshipDropdowns(
    String(m.Role).toLowerCase() === "descendant" ? (m.RelatedToID || "") : "",
    String(m.Role).toLowerCase() === "spouse" ? (m.RelatedToID || "") : ""
  );

  setFormRole(String(m.Role).toLowerCase() === "spouse" ? "Spouse" : "Descendant");

  document.getElementById("m-fullname").value = m.FullName || "";
  document.getElementById("m-nickname").value = m.Nickname || "";
  document.getElementById("m-gender").value = m.Gender || "Male";
  document.getElementById("m-birthdate").value = formatBirthDate(m.BirthDate);
  document.getElementById("m-order").value = m.BirthOrder || "";
  document.getElementById("m-phone").value = m.Phone || "";
  document.getElementById("m-fb").value = m.FacebookURL || "";
  document.getElementById("m-city").value = m.City || "";
  document.getElementById("m-occupation").value = m.Occupation || "";
  document.getElementById("m-hobbies").value = m.Hobbies || "";
  document.getElementById("m-sports").value = m.Sports || "";
  document.getElementById("m-photo-url").value = m.PhotoURL || "";
  document.getElementById("m-bio").value = m.Bio || "";

  setWizardStep(1);
  if (modal) modal.style.display = "flex";
}

function closeAddMemberModal() {
  editingMemberId = null;
  const roleToggle = document.getElementById("role-toggle-group");
  if (roleToggle) roleToggle.style.display = "grid";
  const modal = document.getElementById("add-member-modal");
  if (modal) modal.style.display = "none";
}

function setFormRole(role) {
  currentFormRole = role;
  document.getElementById("role-descendant-btn")?.classList.toggle("active", role === "Descendant");
  document.getElementById("role-spouse-btn")?.classList.toggle("active", role === "Spouse");

  const parentGroup = document.getElementById("parent-select-group");
  const spouseGroup = document.getElementById("spouse-select-group");
  const orderGroup = document.getElementById("birth-order-group");

  if (parentGroup) parentGroup.style.display = role === "Descendant" ? "flex" : "none";
  if (spouseGroup) spouseGroup.style.display = role === "Spouse" ? "flex" : "none";
  if (orderGroup) orderGroup.style.display = role === "Descendant" ? "flex" : "none";
}

function appendChipValue(inputId, chipText) {
  const input = document.getElementById(inputId);
  if (!input) return;
  const parts = input.value.split(",").map(s => s.trim()).filter(Boolean);
  if (!parts.some(p => p.toLowerCase() === chipText.toLowerCase())) {
    parts.push(chipText);
    input.value = parts.join(", ");
  }
}

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

async function compressImageFile(file, maxSize = 600, quality = 0.78) {
  const rawDataUrl = await readFileAsDataUrl(file);
  return new Promise(resolve => {
    const img = new Image();
    img.onload = () => {
      let { width, height } = img;
      if (width > maxSize || height > maxSize) {
        if (width > height) {
          height = Math.round((height * maxSize) / width);
          width = maxSize;
        } else {
          width = Math.round((width * maxSize) / height);
          height = maxSize;
        }
      }
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(img, 0, 0, width, height);
      resolve(canvas.toDataURL("image/jpeg", quality));
    };
    img.onerror = () => resolve(rawDataUrl);
    img.src = rawDataUrl;
  });
}

function setupAddMemberForm() {
  const form = document.getElementById("add-member-form");
  if (!form) return;

  form.addEventListener("submit", async e => {
    e.preventDefault();
    if (!isAdminMode) {
      alert("Admin access is required to save changes.");
      return;
    }

    const submitBtn = document.getElementById("submit-member-btn");
    const fullName = document.getElementById("m-fullname").value.trim();
    if (!fullName) {
      setWizardStep(1);
      document.getElementById("m-fullname").focus();
      alert("Full Name is required.");
      return;
    }

    const isEditing = Boolean(editingMemberId);
    const existingMember = isEditing ? allMembers.find(x => x.MemberID === editingMemberId) : null;
    const effectiveRole = isEditing && String(existingMember?.Role).toLowerCase() === "root"
      ? "Root"
      : currentFormRole;

    const relatedToId = effectiveRole === "Root"
      ? ""
      : effectiveRole === "Descendant"
        ? document.getElementById("m-parent").value
        : document.getElementById("m-spouse-of").value;

    if (effectiveRole !== "Root" && !relatedToId) {
      setWizardStep(1);
      alert(effectiveRole === "Descendant" ? "Please choose who this child belongs to." : "Please choose who this spouse is married to.");
      return;
    }

    submitBtn.disabled = true;
    submitBtn.textContent = isEditing ? "Updating..." : "Saving...";

    try {
      let photoBase64 = "";
      let photoName = "";
      const fileInput = document.getElementById("m-photo-file");
      if (fileInput && fileInput.files && fileInput.files[0]) {
        const file = fileInput.files[0];
        photoName = file.name.replace(/\.[^.]+$/, ".jpg");
        photoBase64 = await compressImageFile(file, 600, 0.78);
      }

      const payload = {
        action: isEditing ? "updateMember" : "addMember",
        memberId: isEditing ? editingMemberId : undefined,
        fullName,
        nickname: document.getElementById("m-nickname").value.trim(),
        gender: document.getElementById("m-gender").value,
        role: effectiveRole,
        relatedToId,
        birthDate: document.getElementById("m-birthdate").value,
        birthOrder: document.getElementById("m-order").value,
        phone: document.getElementById("m-phone").value.trim(),
        facebookUrl: document.getElementById("m-fb").value.trim(),
        city: document.getElementById("m-city").value.trim(),
        occupation: document.getElementById("m-occupation").value.trim(),
        hobbies: document.getElementById("m-hobbies").value.trim(),
        sports: document.getElementById("m-sports").value.trim(),
        photoUrl: document.getElementById("m-photo-url").value.trim(),
        bio: document.getElementById("m-bio").value.trim(),
        photoBase64,
        photoName,
        isAdmin: true,
        adminToken
      };

      const res = await fetch(API_URL, {
        method: "POST",
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (!isApiSuccess(data)) throw new Error(getApiError(data, "Failed to save member"));

      const savedId = isEditing ? editingMemberId : (data.memberId || data.MemberID);
      closeAddMemberModal();
      await loadFamilyTree();
      if (savedId) focusMember(savedId);
    } catch (err) {
      alert("Error saving member: " + err.message);
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = isEditing ? "Update Family Member" : "Save to Family Tree";
    }
  });
}

async function deleteMemberRecord(memberId) {
  if (!isAdminMode) {
    alert("Admin access is required to delete members.");
    return;
  }
  const m = allMembers.find(x => x.MemberID === memberId);
  if (!m) return;
  if (!confirm(`Delete ${m.FullName} (${memberId}) from the family tree?`)) return;

  try {
    const res = await fetch(API_URL, {
      method: "POST",
      body: JSON.stringify({
        action: "deleteMember",
        memberId,
        isAdmin: true,
        adminToken
      })
    });
    const data = await res.json();
    if (!isApiSuccess(data)) throw new Error(getApiError(data, "Failed to delete member"));

    closeProfileDrawer();
    await loadFamilyTree();
  } catch (err) {
    alert("Error deleting member: " + err.message);
  }
}

// ==========================================
// 7. QR CODE MODAL
// ==========================================
function openQrModal() {
  const modal = document.getElementById("qr-modal");
  const box = document.getElementById("qrcode-box");
  const urlLabel = document.getElementById("qr-url-text");
  if (!modal || !box) return;

  const shareUrl = window.location.href.split("#")[0];
  if (urlLabel) urlLabel.textContent = shareUrl;
  box.innerHTML = "";

  if (typeof QRCode !== "undefined") {
    new QRCode(box, {
      text: shareUrl,
      width: 196,
      height: 196,
      colorDark: "#1d2d24",
      colorLight: "#ffffff",
      correctLevel: QRCode.CorrectLevel.M
    });
  } else {
    box.innerHTML = `<p style="font-size:0.85rem;color:var(--muted);">Share link: ${escapeHtml(shareUrl)}</p>`;
  }

  modal.style.display = "flex";
}

function closeQrModal() {
  const modal = document.getElementById("qr-modal");
  if (modal) modal.style.display = "none";
}

function copyTreeLink() {
  const shareUrl = window.location.href.split("#")[0];
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(shareUrl).then(() => alert("Family tree link copied!"));
  } else {
    prompt("Copy this link:", shareUrl);
  }
}

// ==========================================
// 8. FAMILY TRIVIA GAME (10 NON-REPEATING RANDOM QUESTIONS)
// ==========================================
function getBirthMonthName(birthDateStr) {
  const clean = formatBirthDate(birthDateStr);
  if (!clean) return "";
  const parts = clean.split("-");
  const monthIdx = Number(parts[1]) - 1;
  const months = [
    "January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December"
  ];
  return months[monthIdx] || "";
}

function calculateAgeYears(birthDateStr) {
  const clean = formatBirthDate(birthDateStr);
  if (!clean) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(clean);
  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (!year || month < 1 || month > 12 || day < 1 || day > 31) return null;

  const now = new Date();
  let age = now.getFullYear() - year;
  const currentMonth = now.getMonth() + 1;
  const currentDay = now.getDate();

  if (currentMonth < month || (currentMonth === month && currentDay < day)) {
    age -= 1;
  }
  return age >= 0 && age <= 130 ? age : null;
}

function calculateAgeAtDeath(member) {
  if (!member || !isDeceased(member)) return null;
  const birthYr = getBirthYear(member.BirthDate);
  const passedYr = getPassedYear(member);
  if (birthYr === null || passedYr === null || passedYr < birthYr) return null;

  const birthClean = formatBirthDate(member.BirthDate);
  const passedClean = formatBirthDate(getPassedDateRaw(member));
  const bMatch = /^\d{4}-(\d{2})-(\d{2})$/.exec(birthClean);
  const pMatch = /^\d{4}-(\d{2})-(\d{2})$/.exec(passedClean);

  let age = passedYr - birthYr;
  if (bMatch && pMatch) {
    const bMD = `${bMatch[1]}-${bMatch[2]}`;
    const pMD = `${pMatch[1]}-${pMatch[2]}`;
    if (pMD < bMD) age -= 1;
  }
  return age >= 0 && age <= 130 ? age : null;
}

function getAgeAtDeathQuestions() {
  const questions = [];
  allMembers.forEach(m => {
    if (!isDeceased(m)) return;
    const ageAtDeath = calculateAgeAtDeath(m);
    if (ageAtDeath === null) return;

    const birthYr = getBirthYear(m.BirthDate);
    const passedYr = getPassedYear(m);
    const display = m.Nickname ? `${m.FullName} (${m.Nickname})` : m.FullName;
    const hints = [
      `<strong>Relative:</strong> ${escapeHtml(display)}`
    ];
    if (birthYr) hints.push(`<strong>Born:</strong> ${birthYr}`);
    if (passedYr) hints.push(`<strong>Passed:</strong> ${passedYr}`);

    questions.push({
      id: `age-at-death-${m.MemberID}`,
      mode: "age-at-death",
      target: m,
      ageAtDeath,
      birthYr,
      passedYr,
      title: "🎮 Age at Passing",
      prompt: `How old was ${display} when they passed away?`,
      hints
    });
  });
  return questions;
}

function getSpouseQuestions() {
  const questions = [];
  const allSpouseNames = Array.from(
    new Set(
      allMembers
        .filter(m => String(m.Role).toLowerCase() === "spouse" || getSpousesOf(m).length > 0)
        .map(m => m.FullName)
        .filter(Boolean)
    )
  );
  if (allSpouseNames.length < 4) return questions;

  allMembers.forEach(m => {
    if (String(m.Role).toLowerCase() === "spouse") return;
    const spouses = getSpousesOf(m);
    if (!spouses.length) return;
    const primarySpouse = spouses[0];
    const display = m.Nickname ? `${m.FullName} (${m.Nickname})` : m.FullName;
    const distractors = shuffleArray(
      allSpouseNames.filter(name => name !== primarySpouse.FullName)
    ).slice(0, 3);
    if (distractors.length < 3) return;

    const options = shuffleArray([primarySpouse.FullName, ...distractors]).map((name, idx) => ({
      id: `spouse-${encodeURIComponent(name)}-${idx}`,
      label: name
    }));
    const correctOpt = options.find(o => o.label === primarySpouse.FullName);

    questions.push({
      id: `spouse-${m.MemberID}-${primarySpouse.MemberID}`,
      mode: "spouse",
      target: m,
      spouseName: primarySpouse.FullName,
      correctOptionId: correctOpt.id,
      options,
      title: "🎮 Family Match",
      prompt: `Who is ${display} married to in the family tree?`,
      hints: [
        `<strong>Family Member:</strong> ${escapeHtml(display)}`,
        m.City ? `<strong>Location:</strong> ${escapeHtml(m.City)}` : ""
      ].filter(Boolean)
    });
  });

  return questions;
}

function getBirthMonthQuestions() {
  const questions = [];
  const allMonths = [
    "January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December"
  ];

  allMembers.forEach(m => {
    const monthName = getBirthMonthName(m.BirthDate);
    if (!monthName) return;

    const display = m.Nickname ? `${m.FullName} (${m.Nickname})` : m.FullName;
    const distractors = shuffleArray(allMonths.filter(mo => mo !== monthName)).slice(0, 3);
    const options = shuffleArray([monthName, ...distractors]).map((mo, idx) => ({
      id: `bmonth-${encodeURIComponent(mo)}-${idx}`,
      label: mo
    }));
    const correctOpt = options.find(o => o.label === monthName);

    const hints = [`<strong>Relative:</strong> ${escapeHtml(display)}`];
    if (m.Occupation) hints.push(`<strong>Occupation:</strong> ${escapeHtml(m.Occupation)}`);
    if (m.City) hints.push(`<strong>Location:</strong> ${escapeHtml(m.City)}`);

    questions.push({
      id: `bmonth-${m.MemberID}`,
      mode: "birth-month",
      target: m,
      birthMonth: monthName,
      correctOptionId: correctOpt.id,
      options,
      title: "🎮 Birth Month",
      prompt: `In which month is ${display}'s birthday?`,
      hints
    });
  });

  return questions;
}

function getHometownQuestions() {
  const questions = [];
  const allCities = Array.from(
    new Set(allMembers.map(m => String(m.City || "").trim()).filter(Boolean))
  );
  if (allCities.length < 4) return questions;

  allMembers.forEach(m => {
    const city = String(m.City || "").trim();
    if (!city) return;

    const display = m.Nickname ? `${m.FullName} (${m.Nickname})` : m.FullName;
    const distractors = shuffleArray(allCities.filter(c => c.toLowerCase() !== city.toLowerCase())).slice(0, 3);
    if (distractors.length < 3) return;

    const options = shuffleArray([city, ...distractors]).map((c, idx) => ({
      id: `city-${encodeURIComponent(c)}-${idx}`,
      label: c
    }));
    const correctOpt = options.find(o => o.label === city);

    const hints = [`<strong>Relative:</strong> ${escapeHtml(display)}`];
    if (m.Occupation) hints.push(`<strong>Occupation:</strong> ${escapeHtml(m.Occupation)}`);
    const hobbies = splitCsvItems(m.Hobbies);
    if (hobbies.length) hints.push(`<strong>Hobby:</strong> ${escapeHtml(hobbies.join(", "))}`);

    questions.push({
      id: `city-${m.MemberID}`,
      mode: "hometown",
      target: m,
      cityName: city,
      correctOptionId: correctOpt.id,
      options,
      title: "🎮 Family Place",
      prompt: `Where is ${display} based in the family directory?`,
      hints
    });
  });

  return questions;
}

function getRoleTypeQuestions() {
  const questions = [];
  const roleChoices = [
    { key: "Root", label: "Family Root / Elder" },
    { key: "Descendant", label: "Direct Bernaldez Descendant" },
    { key: "Spouse", label: "Married / Partner in the Clan" }
  ];

  allMembers.forEach(m => {
    const lower = String(m.Role || "").toLowerCase();
    const roleKey = lower === "root" ? "Root" : lower === "spouse" ? "Spouse" : lower === "descendant" ? "Descendant" : null;
    if (!roleKey) return;

    const correctChoice = roleChoices.find(r => r.key === roleKey);
    const display = m.Nickname ? `${m.FullName} (${m.Nickname})` : m.FullName;
    const options = shuffleArray(roleChoices).map((r, idx) => ({
      id: `roletype-${r.key}-${idx}`,
      label: r.label
    }));
    const correctOpt = options.find(o => o.label === correctChoice.label);

    const hints = [`<strong>Relative:</strong> ${escapeHtml(display)}`];
    if (m.City) hints.push(`<strong>Location:</strong> ${escapeHtml(m.City)}`);
    if (m.Occupation) hints.push(`<strong>Occupation:</strong> ${escapeHtml(m.Occupation)}`);

    questions.push({
      id: `roletype-${m.MemberID}`,
      mode: "role-type",
      target: m,
      roleLabel: correctChoice.label,
      correctOptionId: correctOpt.id,
      options,
      title: "🎮 Tree Role",
      prompt: `How does ${display} sit in the Bernaldez family tree?`,
      hints
    });
  });

  return questions;
}

function getSpousesOf(person) {
  if (!person) return [];
  if (String(person.Role).toLowerCase() === "spouse" && person.RelatedToID) {
    const primary = allMembers.find(m => m.MemberID === person.RelatedToID);
    const coSpouses = allMembers.filter(
      m => String(m.Role).toLowerCase() === "spouse" && m.RelatedToID === person.RelatedToID && m.MemberID !== person.MemberID
    );
    return [primary, ...coSpouses].filter(Boolean);
  }
  return allMembers.filter(m => String(m.Role).toLowerCase() === "spouse" && m.RelatedToID === person.MemberID);
}

function getParentsOf(person) {
  if (!person) return [];
  if (String(person.Role).toLowerCase() === "descendant" && person.RelatedToID) {
    const anchor = allMembers.find(m => m.MemberID === person.RelatedToID);
    if (!anchor) return [];
    const anchorSpouses = getSpousesOf(anchor);
    return [anchor, ...anchorSpouses];
  }
  if (String(person.Role).toLowerCase() === "spouse" && person.RelatedToID) {
    const partner = allMembers.find(m => m.MemberID === person.RelatedToID);
    return partner ? getParentsOf(partner) : [];
  }
  return [];
}

function getAuntsAndUnclesOf(person) {
  const parents = getParentsOf(person);
  const results = [];
  const seen = new Set();

  parents.forEach(parent => {
    const grandParents = getParentsOf(parent);
    grandParents.forEach(gp => {
      const siblings = getDirectChildrenOf(gp.MemberID);
      siblings.forEach(sib => {
        if (sib.MemberID === parent.MemberID) return;
        const group = [sib, ...getSpousesOf(sib)];
        group.forEach(rel => {
          if (!rel || !rel.MemberID || seen.has(rel.MemberID)) return;
          seen.add(rel.MemberID);
          results.push(rel);
        });
      });
    });
  });

  return results;
}

function formatBirthOrderLabel(index, total) {
  if (total <= 1) return "Only child";
  if (index === 0) return "Panganay (1st)";
  if (index === total - 1) return `Bunso (#${total})`;
  return `#${index + 1}`;
}

function formatCoupleDisplay(person) {
  const spouses = getSpousesOf(person).filter(s => s.MemberID !== person.MemberID);
  const aName = person.Nickname ? `${person.FullName} (${person.Nickname})` : person.FullName;
  if (!spouses.length) return aName;
  const sp = spouses[0];
  const bName = sp.Nickname ? `${sp.FullName} (${sp.Nickname})` : sp.FullName;
  return `${aName} & ${bName}`;
}

function getChildrenCountQuestions() {
  const questions = [];
  const seenParentGroups = new Set();

  allMembers.forEach(m => {
    if (String(m.Role).toLowerCase() === "spouse") return;
    const children = getDirectChildrenOf(m.MemberID);
    if (!children.length) return;

    const spouses = getSpousesOf(m);
    const groupKey = [m.MemberID, ...spouses.map(s => s.MemberID)].sort().join("|");
    if (seenParentGroups.has(groupKey)) return;
    seenParentGroups.add(groupKey);

    const coupleLabel = formatCoupleDisplay(m);
    const isRoot = String(m.Role).toLowerCase() === "root" || !m.RelatedToID;
    questions.push({
      mode: "children-count",
      id: `children-${m.MemberID}`,
      target: m,
      count: children.length,
      coupleLabel,
      isRoot,
      prompt: isRoot
        ? `How many children do root parents ${coupleLabel} have?`
        : `How many children does ${coupleLabel} have?`
    });
  });

  return questions;
}

function getBirthOrderQuestions() {
  const questions = [];

  allMembers.forEach(m => {
    if (String(m.Role).toLowerCase() !== "descendant" || !m.RelatedToID) return;
    const parentAnchor = allMembers.find(p => p.MemberID === m.RelatedToID);
    if (!parentAnchor) return;

    const siblings = getDirectChildrenOf(parentAnchor.MemberID);
    if (siblings.length < 2) return;

    const idx = siblings.findIndex(s => s.MemberID === m.MemberID);
    if (idx === -1) return;

    const memberLabel = m.Nickname ? `${m.FullName} (${m.Nickname})` : m.FullName;
    const parentLabel = formatCoupleDisplay(parentAnchor);
    const birthOrderLabel = formatBirthOrderLabel(idx, siblings.length);

    questions.push({
      mode: "birth-order",
      id: `order-${m.MemberID}`,
      target: m,
      orderIndex: idx,
      totalSiblings: siblings.length,
      correctOrderLabel: birthOrderLabel,
      memberLabel,
      parentLabel,
      prompt: `What is ${memberLabel}'s birth order among ${parentLabel}'s children?`
    });
  });

  return questions;
}

function getSiblingAgeGapQuestions() {
  const questions = [];
  const seenParentGroups = new Set();

  allMembers.forEach(parent => {
    if (String(parent.Role).toLowerCase() === "spouse") return;
    const spouses = getSpousesOf(parent);
    const groupKey = [parent.MemberID, ...spouses.map(s => s.MemberID)].sort().join("|");
    if (seenParentGroups.has(groupKey)) return;
    seenParentGroups.add(groupKey);

    const siblings = getDirectChildrenOf(parent.MemberID).filter(s => getBirthYear(s.BirthDate) !== null);
    if (siblings.length < 2) return;

    const parentLabel = formatCoupleDisplay(parent);

    for (let i = 0; i < siblings.length - 1; i++) {
      const older = siblings[i];
      const younger = siblings[i + 1];
      const olderYear = getBirthYear(older.BirthDate);
      const youngerYear = getBirthYear(younger.BirthDate);
      if (olderYear === null || youngerYear === null) continue;

      const yearGap = Math.max(1, Math.abs(youngerYear - olderYear));
      const olderLabel = older.Nickname ? `${older.FullName} (${older.Nickname})` : older.FullName;
      const youngerLabel = younger.Nickname ? `${younger.FullName} (${younger.Nickname})` : younger.FullName;

      questions.push({
        mode: "sibling-gap",
        id: `gap-${older.MemberID}-${younger.MemberID}`,
        target: younger,
        yearGap,
        olderLabel,
        youngerLabel,
        parentLabel,
        prompt: `What is the year gap between siblings ${olderLabel} and ${youngerLabel}?`
      });
    }
  });

  return questions;
}

function getTrickyViewerQuestions() {
  const me = allMembers.find(m => m.MemberID === viewerId);
  const currentYear = new Date().getFullYear();
  const myAge = me && !isDeceased(me) ? calculateAgeYears(me.BirthDate) : null;
  const meLabel = me ? (me.Nickname || me.FullName) : "you";

  const questions = [];
  const seenIds = new Set();

  const pushAgeQuestion = (person, relTitle, promptText) => {
    if (!person || !person.MemberID || isDeceased(person)) return;
    const age = calculateAgeYears(person.BirthDate);
    if (age === null) return;
    const qid = `tricky-age-${person.MemberID}-${relTitle}`;
    if (seenIds.has(qid)) return;
    seenIds.add(qid);

    const display = person.Nickname ? `${person.FullName} (${person.Nickname})` : person.FullName;
    questions.push({
      id: qid,
      mode: "age",
      target: person,
      age,
      title: "🎮 Tricky Family Age",
      prompt: promptText,
      hints: [
        `<strong>Relates to:</strong> ${escapeHtml(meLabel)} (your ${escapeHtml(relTitle)})`,
        `<strong>Relative:</strong> ${escapeHtml(display)}`,
        formatMonthDay(person.BirthDate) ? `<strong>Birthday:</strong> ${escapeHtml(formatMonthDay(person.BirthDate))}` : ""
      ].filter(Boolean)
    });
  };

  if (me) {
    const agePrefix = myAge !== null ? `If you are ${myAge} years old, ` : "";

    getParentsOf(me).forEach(parent => {
      if (isDeceased(parent)) return;
      const gender = String(parent.Gender || "").toLowerCase();
      const relWord = gender === "female" ? "mother" : gender === "male" ? "father" : "parent";
      const display = parent.Nickname ? `${parent.FullName} (${parent.Nickname})` : parent.FullName;
      pushAgeQuestion(
        parent,
        relWord,
        `${agePrefix}how old is your ${relWord} (${display})?`
      );
    });

    getAuntsAndUnclesOf(me).forEach(rel => {
      if (isDeceased(rel)) return;
      const gender = String(rel.Gender || "").toLowerCase();
      const relWord = gender === "female" ? "tita" : gender === "male" ? "tito" : "tito / tita";
      const display = rel.Nickname ? `${rel.FullName} (${rel.Nickname})` : rel.FullName;
      pushAgeQuestion(
        rel,
        relWord,
        `${agePrefix}how old is your ${relWord} (${display})?`
      );
    });

    const parents = getParentsOf(me);
    parents.forEach(p => {
      getParentsOf(p).forEach(gp => {
        if (isDeceased(gp)) return;
        const gender = String(gp.Gender || "").toLowerCase();
        const relWord = gender === "female" ? "lola" : gender === "male" ? "lolo" : "grandparent";
        const display = gp.Nickname ? `${gp.FullName} (${gp.Nickname})` : gp.FullName;
        pushAgeQuestion(
          gp,
          relWord,
          `${agePrefix}how old is your ${relWord} (${display})?`
        );
      });
    });
  }

  const primitivo = getPrimitivoMember();
  const birthYearTargets = [];
  if (primitivo) birthYearTargets.push({ person: primitivo, relLabel: "Lolo" });

  if (me) {
    getParentsOf(me).forEach(p => {
      const g = String(p.Gender || "").toLowerCase();
      birthYearTargets.push({ person: p, relLabel: g === "female" ? "Mother" : g === "male" ? "Father" : "Parent" });
    });
  }

  birthYearTargets.forEach(({ person, relLabel }) => {
    const birthYr = getBirthYear(person.BirthDate);
    if (!birthYr) return;
    const qid = `birth-year-${person.MemberID}`;
    if (seenIds.has(qid)) return;
    seenIds.add(qid);

    const display = person.Nickname ? `${person.FullName} (${person.Nickname})` : person.FullName;
    const currentAge = !isDeceased(person) ? calculateAgeYears(person.BirthDate) : null;
    const options = buildYearOptions(birthYr);

    questions.push({
      id: qid,
      mode: "birth-year",
      target: person,
      birthYear: birthYr,
      options,
      title: "🎮 Birth Year Puzzle",
      prompt: `What year was ${relLabel} (${display}) born?`,
      hints: [
        `<strong>Person:</strong> ${escapeHtml(display)}`,
        formatMonthDay(person.BirthDate) ? `<strong>Birthday:</strong> ${escapeHtml(formatMonthDay(person.BirthDate))}` : "",
        currentAge !== null ? `<strong>Age in ${currentYear}:</strong> ${currentAge} years old` : ""
      ].filter(Boolean)
    });
  });

  return questions;
}

function buildNumberOptions(correctCount) {
  const pool = new Set([correctCount]);
  const offsets = shuffleArray([-3, -2, -1, 1, 2, 3, 4]);

  for (const off of offsets) {
    if (pool.size >= 4) break;
    const cand = correctCount + off;
    if (cand >= 1 && cand <= 25) pool.add(cand);
  }

  let next = correctCount + 1;
  while (pool.size < 4) {
    if (next >= 1 && next <= 25) pool.add(next);
    next += 1;
  }

  return shuffleArray(Array.from(pool)).map(val => ({
    id: `count-${val}`,
    label: `${val} ${val === 1 ? "child" : "children"}`
  }));
}

function buildGapOptions(correctGap) {
  const pool = new Set([correctGap]);
  const deltas = shuffleArray([-3, -2, -1, 1, 2, 3, 4, 5]);

  for (const d of deltas) {
    if (pool.size >= 4) break;
    const cand = correctGap + d;
    if (cand >= 1 && cand <= 30) pool.add(cand);
  }

  let next = correctGap + 1;
  while (pool.size < 4) {
    if (next >= 1 && next <= 30) pool.add(next);
    next += 1;
  }

  return shuffleArray(Array.from(pool)).map(yr => ({
    id: `gap-${yr}`,
    label: `${yr} ${yr === 1 ? "year" : "years"} apart`
  }));
}

function buildBirthOrderOptions(correctIndex, totalSiblings) {
  const allLabels = [];
  for (let i = 0; i < totalSiblings; i++) {
    allLabels.push(formatBirthOrderLabel(i, totalSiblings));
  }

  const correctLabel = formatBirthOrderLabel(correctIndex, totalSiblings);
  const pool = new Set([correctLabel]);

  for (const lbl of shuffleArray(allLabels)) {
    if (pool.size >= 4) break;
    pool.add(lbl);
  }

  return shuffleArray(Array.from(pool)).map((lbl, idx) => ({
    id: `order-${encodeURIComponent(lbl)}-${idx}`,
    rawLabel: lbl,
    label: lbl
  }));
}

function buildAgeOptions(correctAge) {
  const deltas = shuffleArray([-8, -5, -3, -2, -1, 1, 2, 3, 5, 8]);
  const pool = new Set([correctAge]);

  for (const d of deltas) {
    if (pool.size >= 4) break;
    const candidate = correctAge + d;
    if (candidate >= 1 && candidate <= 120) {
      pool.add(candidate);
    }
  }

  let fallback = correctAge + 4;
  while (pool.size < 4) {
    if (fallback >= 1 && fallback <= 120) pool.add(fallback);
    fallback += 1;
  }

  return shuffleArray(Array.from(pool)).map(val => ({
    id: `age-${val}`,
    age: val,
    label: `${val} years old`
  }));
}

function buildYearOptions(correctYear) {
  const deltas = shuffleArray([-6, -4, -3, -2, -1, 1, 2, 3, 4, 6]);
  const pool = new Set([correctYear]);

  for (const d of deltas) {
    if (pool.size >= 4) break;
    const cand = correctYear + d;
    if (cand >= 1850 && cand <= 2030) {
      pool.add(cand);
    }
  }

  let fallback = correctYear + 5;
  while (pool.size < 4) {
    if (fallback >= 1850 && fallback <= 2030) pool.add(fallback);
    fallback += 1;
  }

  return shuffleArray(Array.from(pool)).map(yr => ({
    id: `yr-${yr}`,
    year: yr,
    label: `Born in ${yr}`
  }));
}

function splitCsvItems(val) {
  return String(val || "")
    .split(",")
    .map(s => s.trim())
    .filter(Boolean);
}

function buildCluesForMember(member) {
  const clues = [];

  const hobbies = splitCsvItems(member.Hobbies);
  if (hobbies.length) clues.push({ label: "Hobby", value: hobbies.join(", ") });

  const sports = splitCsvItems(member.Sports);
  if (sports.length) clues.push({ label: "Sport", value: sports.join(", ") });

  if (member.Occupation && String(member.Occupation).trim()) {
    clues.push({ label: "Occupation / Role", value: String(member.Occupation).trim() });
  }

  if (member.City && String(member.City).trim()) {
    clues.push({ label: "Location", value: String(member.City).trim() });
  }

  const birthMonth = getBirthMonthName(member.BirthDate);
  if (birthMonth) clues.push({ label: "Birth Month", value: birthMonth });

  const roleLower = String(member.Role || "").toLowerCase();
  if (roleLower === "root") {
    clues.push({ label: "Generation", value: "Family Root / Elder" });
  } else if (roleLower === "spouse") {
    clues.push({ label: "Tree Role", value: "Married / Partner in the clan" });
  } else if (roleLower === "descendant") {
    clues.push({ label: "Tree Role", value: "Direct Bernaldez Descendant" });
  }

  return clues;
}

function getPlayableMembers() {
  return allMembers.filter(m => buildCluesForMember(m).length >= 2);
}

function shuffleArray(list) {
  const arr = [...list];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function buildSessionQuestionPool() {
  const trickyQs = getTrickyViewerQuestions();
  const ageAtDeathQs = getAgeAtDeathQuestions();
  const spouseQs = getSpouseQuestions();
  const birthMonthQs = getBirthMonthQuestions();
  const hometownQs = getHometownQuestions();
  const roleTypeQs = getRoleTypeQuestions();
  const childrenQs = getChildrenCountQuestions();
  const orderQs = getBirthOrderQuestions();
  const gapQs = getSiblingAgeGapQuestions();
  const playable = getPlayableMembers();

  const whoQs = allMembers.length >= 2
    ? playable.map(target => ({
        mode: "who",
        id: `who-${target.MemberID}`,
        target
      }))
    : [];

  const buckets = shuffleArray([
    shuffleArray(ageAtDeathQs),
    shuffleArray(spouseQs),
    shuffleArray(birthMonthQs),
    shuffleArray(hometownQs),
    shuffleArray(roleTypeQs),
    shuffleArray(trickyQs),
    shuffleArray(gapQs),
    shuffleArray(childrenQs),
    shuffleArray(orderQs),
    shuffleArray(whoQs)
  ].filter(b => b.length > 0));

  const interleaved = [];
  let added = true;
  let idx = 0;

  while (added && interleaved.length < MAX_GAME_ROUNDS * 2) {
    added = false;
    for (const bucket of buckets) {
      if (idx < bucket.length) {
        interleaved.push(bucket[idx]);
        added = true;
      }
    }
    idx += 1;
  }

  const uniqueById = [];
  const seen = new Set();
  for (const item of interleaved) {
    if (!item || !item.id || seen.has(item.id)) continue;
    seen.add(item.id);
    uniqueById.push(item);
  }

  return shuffleArray(uniqueById).slice(0, MAX_GAME_ROUNDS);
}

function openFamilyGame() {
  const overlay = document.getElementById("game-overlay");
  if (!overlay) return;
  gameState.score = 0;
  gameState.streak = 0;
  gameState.round = 0;
  gameState.maxRounds = MAX_GAME_ROUNDS;
  gameState.usedQuestionIds = new Set();
  gameState.sessionPool = buildSessionQuestionPool();
  gameState.currentTarget = null;
  gameState.options = [];
  gameState.answered = false;
  overlay.style.display = "flex";
  startNextGameRound();
}

function closeFamilyGame() {
  const overlay = document.getElementById("game-overlay");
  if (overlay) overlay.style.display = "none";
}

function renderGameCompleteScreen(container) {
  const totalPlayed = gameState.round;
  container.innerHTML = `
    <div class="game-header">
      <div class="game-title-block">
        <h2 style="margin:0;">🏆 Trivia Complete!</h2>
        <div class="game-question-block">
          <div class="game-round-label">Session Finished</div>
          <div class="game-question-prompt">You finished all ${totalPlayed} non-repeating questions.</div>
        </div>
      </div>
      <div class="game-stats">
        <span class="game-pill">⭐ ${gameState.score} pts</span>
        <span class="game-pill">🔥 ${gameState.streak}</span>
      </div>
    </div>

    <div class="clue-box">
      <div class="section-label" style="margin-top:0;">Session Summary</div>
      <ul class="clue-list">
        <li><strong>Questions Played:</strong> ${totalPlayed}</li>
        <li><strong>Final Score:</strong> ${gameState.score} pts</li>
        <li><strong>Best Active Streak:</strong> ${gameState.streak}</li>
      </ul>
    </div>

    <div class="game-footer-actions">
      <button type="button" class="btn-secondary" onclick="closeFamilyGame()">Back to Tree</button>
      <button type="button" class="btn-primary" onclick="openFamilyGame()">🔄 Play 10 New Questions</button>
    </div>
  `;
}

function renderQuestionHeader(title, roundLabel, promptText) {
  return `
    <div class="game-header">
      <div class="game-title-block">
        <h2 style="margin:0;">${title}</h2>
        <div class="game-question-block">
          <div class="game-round-label">${escapeHtml(roundLabel)}</div>
          <div class="game-question-prompt">${escapeHtml(promptText)}</div>
        </div>
      </div>
      <div class="game-stats">
        <span class="game-pill">⭐ ${gameState.score} pts</span>
        <span class="game-pill">🔥 ${gameState.streak}</span>
      </div>
    </div>
  `;
}

function renderChoiceQuestionCard(container, nextQ, roundLabel, extraMeta = {}) {
  gameState.currentTarget = {
    ...nextQ.target,
    _gameMode: nextQ.mode,
    _correctOptionId: nextQ.correctOptionId,
    ...extraMeta
  };
  gameState.options = nextQ.options;

  container.innerHTML = `
    ${renderQuestionHeader(nextQ.title, roundLabel, nextQ.prompt)}

    <div class="clue-box">
      <div class="section-label" style="margin-top:0;">Clues</div>
      <ul class="clue-list">
        ${nextQ.hints.map(h => `<li>${h}</li>`).join("")}
      </ul>
    </div>

    <div class="game-options">
      ${nextQ.options.map(opt => `
        <button type="button" class="game-option-btn" data-option-id="${opt.id}" onclick="submitGameGuess('${opt.id}')">
          <span><strong>${escapeHtml(opt.label)}</strong></span>
          <span class="game-opt-arrow">→</span>
        </button>
      `).join("")}
    </div>
    <div id="game-feedback" class="game-feedback" style="display:none;"></div>
  `;
}

function startNextGameRound() {
  const container = document.getElementById("game-content");
  if (!container) return;

  if (gameState.round >= gameState.maxRounds) {
    renderGameCompleteScreen(container);
    return;
  }

  const nextQ = gameState.sessionPool.find(q => !gameState.usedQuestionIds.has(q.id));
  if (!nextQ) {
    if (gameState.round === 0) {
      container.innerHTML = `
        <h2 style="margin:0 0 8px;">🎮 Family Trivia</h2>
        <p class="modal-sub">Add more family details (like birthdates, hobbies, sports, or relationships) to unlock questions!</p>
        <button type="button" class="btn-primary full-width" onclick="closeFamilyGame()">Back to Tree</button>
      `;
    } else {
      renderGameCompleteScreen(container);
    }
    return;
  }

  gameState.usedQuestionIds.add(nextQ.id);
  gameState.round += 1;
  gameState.answered = false;

  const roundLabel = `Round ${gameState.round} of ${gameState.maxRounds}`;

  if (nextQ.mode === "age-at-death") {
    gameState.currentTarget = {
      ...nextQ.target,
      _gameMode: "age-at-death",
      _correctAgeAtDeath: nextQ.ageAtDeath
    };
    gameState.options = buildAgeOptions(nextQ.ageAtDeath);

    container.innerHTML = `
      ${renderQuestionHeader(nextQ.title, roundLabel, nextQ.prompt)}

      <div class="clue-box">
        <div class="section-label" style="margin-top:0;">Memorial Clues</div>
        <ul class="clue-list">
          ${nextQ.hints.map(h => `<li>${h}</li>`).join("")}
        </ul>
      </div>

      <div class="game-options">
        ${gameState.options.map(opt => `
          <button type="button" class="game-option-btn" data-option-id="${opt.id}" onclick="submitGameGuess('${opt.id}')">
            <span><strong>${escapeHtml(opt.label)}</strong></span>
            <span class="game-opt-arrow">→</span>
          </button>
        `).join("")}
      </div>
      <div id="game-feedback" class="game-feedback" style="display:none;"></div>
    `;
    return;
  }

  if (nextQ.mode === "spouse") {
    renderChoiceQuestionCard(container, nextQ, roundLabel, {
      _spouseName: nextQ.spouseName
    });
    return;
  }

  if (nextQ.mode === "birth-month") {
    renderChoiceQuestionCard(container, nextQ, roundLabel, {
      _birthMonth: nextQ.birthMonth
    });
    return;
  }

  if (nextQ.mode === "hometown") {
    renderChoiceQuestionCard(container, nextQ, roundLabel, {
      _cityName: nextQ.cityName
    });
    return;
  }

  if (nextQ.mode === "role-type") {
    renderChoiceQuestionCard(container, nextQ, roundLabel, {
      _roleLabel: nextQ.roleLabel
    });
    return;
  }

  if (nextQ.mode === "birth-year") {
    gameState.currentTarget = {
      ...nextQ.target,
      _gameMode: "birth-year",
      _correctBirthYear: nextQ.birthYear
    };
    gameState.options = nextQ.options;

    container.innerHTML = `
      ${renderQuestionHeader(nextQ.title, roundLabel, nextQ.prompt)}

      <div class="clue-box">
        <div class="section-label" style="margin-top:0;">Hint</div>
        <ul class="clue-list">
          ${nextQ.hints.map(h => `<li>${h}</li>`).join("")}
        </ul>
      </div>

      <div class="game-options">
        ${gameState.options.map(opt => `
          <button type="button" class="game-option-btn" data-option-id="${opt.id}" onclick="submitGameGuess('${opt.id}')">
            <span><strong>${escapeHtml(opt.label)}</strong></span>
            <span class="game-opt-arrow">→</span>
          </button>
        `).join("")}
      </div>
      <div id="game-feedback" class="game-feedback" style="display:none;"></div>
    `;
    return;
  }

  if (nextQ.mode === "age") {
    gameState.currentTarget = {
      ...nextQ.target,
      _gameMode: "age",
      _correctAge: nextQ.age
    };
    gameState.options = buildAgeOptions(nextQ.age);

    container.innerHTML = `
      ${renderQuestionHeader(nextQ.title, roundLabel, nextQ.prompt)}

      <div class="clue-box">
        <div class="section-label" style="margin-top:0;">Hint</div>
        <ul class="clue-list">
          ${nextQ.hints.map(h => `<li>${h}</li>`).join("")}
        </ul>
      </div>

      <div class="game-options">
        ${gameState.options.map(opt => `
          <button type="button" class="game-option-btn" data-option-id="${opt.id}" onclick="submitGameGuess('${opt.id}')">
            <span><strong>${escapeHtml(opt.label)}</strong></span>
            <span class="game-opt-arrow">→</span>
          </button>
        `).join("")}
      </div>
      <div id="game-feedback" class="game-feedback" style="display:none;"></div>
    `;
    return;
  }

  if (nextQ.mode === "sibling-gap") {
    gameState.currentTarget = {
      ...nextQ.target,
      _gameMode: "sibling-gap",
      _correctGap: nextQ.yearGap,
      _olderLabel: nextQ.olderLabel,
      _youngerLabel: nextQ.youngerLabel
    };
    gameState.options = buildGapOptions(nextQ.yearGap);

    container.innerHTML = `
      ${renderQuestionHeader("🎮 Sibling Year Gap", roundLabel, nextQ.prompt)}

      <div class="clue-box">
        <div class="section-label" style="margin-top:0;">Clues</div>
        <ul class="clue-list">
          <li><strong>Older Sibling:</strong> ${escapeHtml(nextQ.olderLabel)}</li>
          <li><strong>Next Sibling:</strong> ${escapeHtml(nextQ.youngerLabel)}</li>
          <li><strong>Parents:</strong> ${escapeHtml(nextQ.parentLabel)}</li>
        </ul>
      </div>

      <div class="game-options">
        ${gameState.options.map(opt => `
          <button type="button" class="game-option-btn" data-option-id="${opt.id}" onclick="submitGameGuess('${opt.id}')">
            <span><strong>${escapeHtml(opt.label)}</strong></span>
            <span class="game-opt-arrow">→</span>
          </button>
        `).join("")}
      </div>
      <div id="game-feedback" class="game-feedback" style="display:none;"></div>
    `;
    return;
  }

  if (nextQ.mode === "children-count") {
    gameState.currentTarget = {
      ...nextQ.target,
      _gameMode: "children-count",
      _correctCount: nextQ.count,
      _coupleLabel: nextQ.coupleLabel
    };
    gameState.options = buildNumberOptions(nextQ.count);

    container.innerHTML = `
      ${renderQuestionHeader("🎮 Children Count", roundLabel, nextQ.prompt)}

      <div class="clue-box">
        <div class="section-label" style="margin-top:0;">Context</div>
        <ul class="clue-list">
          <li><strong>Parent / Couple:</strong> ${escapeHtml(nextQ.coupleLabel)}</li>
          <li><strong>Branch Type:</strong> ${nextQ.isRoot ? "Root Generation" : "Family Branch"}</li>
        </ul>
      </div>

      <div class="game-options">
        ${gameState.options.map(opt => `
          <button type="button" class="game-option-btn" data-option-id="${opt.id}" onclick="submitGameGuess('${opt.id}')">
            <span><strong>${escapeHtml(opt.label)}</strong></span>
            <span class="game-opt-arrow">→</span>
          </button>
        `).join("")}
      </div>
      <div id="game-feedback" class="game-feedback" style="display:none;"></div>
    `;
    return;
  }

  if (nextQ.mode === "birth-order") {
    const options = buildBirthOrderOptions(nextQ.orderIndex, nextQ.totalSiblings);
    const correctOpt = options.find(o => o.rawLabel === nextQ.correctOrderLabel) || options[0];

    gameState.currentTarget = {
      ...nextQ.target,
      _gameMode: "birth-order",
      _correctOptionId: correctOpt.id,
      _correctOrderLabel: nextQ.correctOrderLabel,
      _memberLabel: nextQ.memberLabel,
      _parentLabel: nextQ.parentLabel
    };
    gameState.options = options;
    const bdayMonthDay = formatMonthDay(nextQ.target.BirthDate);

    container.innerHTML = `
      ${renderQuestionHeader("🎮 Birth Order", roundLabel, nextQ.prompt)}

      <div class="clue-box">
        <div class="section-label" style="margin-top:0;">Clues</div>
        <ul class="clue-list">
          <li><strong>Parent / Couple:</strong> ${escapeHtml(nextQ.parentLabel)}</li>
          <li><strong>Total Siblings:</strong> ${nextQ.totalSiblings}</li>
          ${bdayMonthDay ? `<li><strong>Birthday:</strong> ${escapeHtml(bdayMonthDay)}</li>` : ""}
        </ul>
      </div>

      <div class="game-options">
        ${options.map(opt => `
          <button type="button" class="game-option-btn" data-option-id="${opt.id}" onclick="submitGameGuess('${opt.id}')">
            <span><strong>${escapeHtml(opt.label)}</strong></span>
            <span class="game-opt-arrow">→</span>
          </button>
        `).join("")}
      </div>
      <div id="game-feedback" class="game-feedback" style="display:none;"></div>
    `;
    return;
  }

  const target = nextQ.target;
  gameState.currentTarget = { ...target, _gameMode: "who" };

  const distractors = shuffleArray(
    allMembers.filter(m => m.MemberID !== target.MemberID)
  ).slice(0, Math.min(3, allMembers.length - 1));

  gameState.options = shuffleArray([target, ...distractors]);
  const clues = shuffleArray(buildCluesForMember(target)).slice(0, 4);

  container.innerHTML = `
    ${renderQuestionHeader("🎮 Guess the Relative", roundLabel, "Pick who matches the clues below.")}

    <div class="clue-box">
      <div class="section-label" style="margin-top:0;">Clues</div>
      <ul class="clue-list">
        ${clues.map(c => `<li><strong>${escapeHtml(c.label)}:</strong> ${escapeHtml(c.value)}</li>`).join("")}
      </ul>
    </div>

    <div class="game-options">
      ${gameState.options.map(opt => {
        const sub = opt.Nickname ? `<span class="game-opt-nick">"${escapeHtml(opt.Nickname)}"</span>` : "";
        return `
          <button
            type="button"
            class="game-option-btn"
            data-option-id="${opt.MemberID}"
            onclick="submitGameGuess('${opt.MemberID}')"
          >
            <span><strong>${escapeHtml(opt.FullName)}</strong> ${sub}</span>
            <span class="game-opt-arrow">→</span>
          </button>
        `;
      }).join("")}
    </div>

    <div id="game-feedback" class="game-feedback" style="display:none;"></div>
  `;
}

function submitGameGuess(chosenId) {
  if (gameState.answered || !gameState.currentTarget) return;
  gameState.answered = true;

  const target = gameState.currentTarget;
  const mode = target._gameMode;

  let correctOptionId = target.MemberID;
  if (mode === "age") correctOptionId = `age-${target._correctAge}`;
  if (mode === "age-at-death") correctOptionId = `age-${target._correctAgeAtDeath}`;
  if (mode === "birth-year") correctOptionId = `yr-${target._correctBirthYear}`;
  if (mode === "sibling-gap") correctOptionId = `gap-${target._correctGap}`;
  if (mode === "children-count") correctOptionId = `count-${target._correctCount}`;
  if (
    mode === "birth-order" ||
    mode === "spouse" ||
    mode === "birth-month" ||
    mode === "hometown" ||
    mode === "role-type"
  ) {
    correctOptionId = target._correctOptionId;
  }

  const isCorrect = chosenId === correctOptionId;

  if (isCorrect) {
    gameState.streak += 1;
    gameState.score += 10 + Math.min(gameState.streak - 1, 5) * 2;
  } else {
    gameState.streak = 0;
  }

  document.querySelectorAll(".game-option-btn").forEach(btn => {
    const id = btn.getAttribute("data-option-id");
    btn.disabled = true;
    if (id === correctOptionId) {
      btn.classList.add("correct");
    } else if (id === chosenId && !isCorrect) {
      btn.classList.add("wrong");
    }
  });

  const feedback = document.getElementById("game-feedback");
  if (feedback) {
    const label = target.Nickname ? `${target.FullName} (${target.Nickname})` : target.FullName;
    let message = "";

    if (mode === "age-at-death") {
      message = isCorrect
        ? `<strong>Spot on!</strong> ${escapeHtml(label)} was <strong>${target._correctAgeAtDeath} years old</strong> when they passed away.`
        : `<strong>Not quite!</strong> ${escapeHtml(label)} was <strong>${target._correctAgeAtDeath} years old</strong> when they passed away.`;
    } else if (mode === "spouse") {
      message = isCorrect
        ? `<strong>Spot on!</strong> ${escapeHtml(label)} is married to <strong>${escapeHtml(target._spouseName)}</strong>.`
        : `<strong>Not quite!</strong> ${escapeHtml(label)} is married to <strong>${escapeHtml(target._spouseName)}</strong>.`;
    } else if (mode === "birth-month") {
      message = isCorrect
        ? `<strong>Spot on!</strong> ${escapeHtml(label)}'s birthday is in <strong>${escapeHtml(target._birthMonth)}</strong>.`
        : `<strong>Not quite!</strong> ${escapeHtml(label)}'s birthday is in <strong>${escapeHtml(target._birthMonth)}</strong>.`;
    } else if (mode === "hometown") {
      message = isCorrect
        ? `<strong>Spot on!</strong> ${escapeHtml(label)} is in <strong>${escapeHtml(target._cityName)}</strong>.`
        : `<strong>Not quite!</strong> ${escapeHtml(label)} is in <strong>${escapeHtml(target._cityName)}</strong>.`;
    } else if (mode === "role-type") {
      message = isCorrect
        ? `<strong>Spot on!</strong> ${escapeHtml(label)} is a <strong>${escapeHtml(target._roleLabel)}</strong>.`
        : `<strong>Not quite!</strong> ${escapeHtml(label)} is a <strong>${escapeHtml(target._roleLabel)}</strong>.`;
    } else if (mode === "age") {
      message = isCorrect
        ? `<strong>Spot on!</strong> ${escapeHtml(label)} is <strong>${target._correctAge} years old</strong>.`
        : `<strong>Not quite!</strong> ${escapeHtml(label)} is <strong>${target._correctAge} years old</strong>.`;
    } else if (mode === "birth-year") {
      message = isCorrect
        ? `<strong>Spot on!</strong> ${escapeHtml(label)} was born in <strong>${target._correctBirthYear}</strong>.`
        : `<strong>Not quite!</strong> ${escapeHtml(label)} was born in <strong>${target._correctBirthYear}</strong>.`;
    } else if (mode === "sibling-gap") {
      const yrNoun = target._correctGap === 1 ? "year" : "years";
      message = isCorrect
        ? `<strong>Spot on!</strong> ${escapeHtml(target._olderLabel)} and ${escapeHtml(target._youngerLabel)} are <strong>${target._correctGap} ${yrNoun} apart</strong>.`
        : `<strong>Not quite!</strong> ${escapeHtml(target._olderLabel)} and ${escapeHtml(target._youngerLabel)} are <strong>${target._correctGap} ${yrNoun} apart</strong>.`;
    } else if (mode === "children-count") {
      const noun = target._correctCount === 1 ? "child" : "children";
      message = isCorrect
        ? `<strong>Spot on!</strong> ${escapeHtml(target._coupleLabel)} has <strong>${target._correctCount} ${noun}</strong>.`
        : `<strong>Not quite!</strong> ${escapeHtml(target._coupleLabel)} has <strong>${target._correctCount} ${noun}</strong>.`;
    } else if (mode === "birth-order") {
      message = isCorrect
        ? `<strong>Spot on!</strong> ${escapeHtml(target._memberLabel)} is <strong>${escapeHtml(target._correctOrderLabel)}</strong>.`
        : `<strong>Not quite!</strong> ${escapeHtml(target._memberLabel)} is <strong>${escapeHtml(target._correctOrderLabel)}</strong>.`;
    } else {
      message = isCorrect
        ? `<strong>Spot on!</strong> That's <strong>${escapeHtml(label)}</strong>.`
        : `<strong>Not quite!</strong> It was <strong>${escapeHtml(label)}</strong>.`;
    }

    const nextBtnLabel = gameState.round >= gameState.maxRounds
      ? "See Final Score →"
      : "Next Round →";

    feedback.style.display = "block";
    feedback.innerHTML = `
      <div style="margin-bottom:10px;">${message}</div>
      <div class="game-footer-actions">
        <button type="button" class="btn-secondary" onclick="locateGameWinnerOnTree('${target.MemberID}')">🌲 Show on Tree</button>
        <button type="button" class="btn-primary" onclick="startNextGameRound()">${nextBtnLabel}</button>
      </div>
    `;
  }
}

function locateGameWinnerOnTree(memberId) {
  closeFamilyGame();
  focusMember(memberId);
}

// ==========================================
// 9. UTILITIES
// ==========================================
function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
