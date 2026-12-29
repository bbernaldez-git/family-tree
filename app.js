// ==========================================
// 1. CONFIGURATION
// ==========================================
const CONFIG = {
  APPS_SCRIPT_URL: "https://script.google.com/macros/s/AKfycbzU44NEIQ9v_OGdv7noIDUMFDqkbNUfRwpywsas3vRcnISNeXvzq3J7NQPVsktVB9OnVg/exec",
  CLOUDINARY_CLOUD_NAME: "di1fg6nu",
  CLOUDINARY_UPLOAD_PRESET: "family_tree_unsigned",
  FAMILY_NAME: "PRIMOBER",
  LIVING_BANNER_URL: "https://res.cloudinary.com/di1fg6nu/image/upload/v1797295520/image_4e979e1.jpg"
};

const THEME_STORAGE_KEY = "family_tree_theme";
const FILTER_STORAGE_KEY = "family_tree_filter";
const BRANCH_TONE_COUNT = 6;
const TOTAL_FORM_STEPS = 3;
const MAX_GAME_ROUNDS = 10;

let allMembers = [];
let allWallNotes = [];
let expandedWallTargets = new Set();
let activeTreeFilter = "all";
let expandedBranchIds = new Set();
let hasInitializedDefaultExpansion = false;
let recentlyExpandedBranchId = "";
let selectedRole = "Descendant";
let currentZoom = 1;
let currentFormStep = 1;
let viewerId = localStorage.getItem("family_tree_me_id") || "";
let viewerPin = sessionStorage.getItem("family_tree_me_pin") || "";
let isAdmin = sessionStorage.getItem("family_tree_is_admin") === "true";
let adminToken = sessionStorage.getItem("family_tree_admin_token") || "";
let selectedLoginMemberId = "";
let loginModalTab = "member";

let gameState = {
  score: 0,
  streak: 0,
  round: 0,
  maxRounds: MAX_GAME_ROUNDS,
  sessionPool: [],
  usedQuestionIds: new Set(),
  currentTarget: null,
  options: [],
  answered: false
};

// ==========================================
// 2. THEME, FILTER, DATE FORMATTING & INITIALIZATION
// ==========================================
function getPreferredTheme() {
  const saved = localStorage.getItem(THEME_STORAGE_KEY);
  if (saved === "light" || saved === "dark") return saved;
  return window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches
    ? "dark"
    : "light";
}

function applyTheme(theme) {
  const mode = theme === "dark" ? "dark" : "light";
  document.documentElement.setAttribute("data-theme", mode);
  const btn = document.getElementById("theme-toggle-btn");
  if (btn) {
    btn.textContent = mode === "dark" ? "☀️" : "🌙";
    btn.title = mode === "dark" ? "Switch to light mode" : "Switch to dark mode";
    btn.setAttribute("aria-label", btn.title);
  }
}

function toggleTheme() {
  const current = document.documentElement.getAttribute("data-theme") || getPreferredTheme();
  const next = current === "dark" ? "light" : "dark";
  localStorage.setItem(THEME_STORAGE_KEY, next);
  applyTheme(next);
}

function setTreeFilter(filterMode) {
  const valid = ["all", "living", "deceased"];
  activeTreeFilter = valid.includes(filterMode) ? filterMode : "all";
  try {
    sessionStorage.setItem(FILTER_STORAGE_KEY, activeTreeFilter);
  } catch (e) {}

  document.querySelectorAll("#tree-filter-bar .filter-pill").forEach(btn => {
    btn.classList.toggle("active", btn.getAttribute("data-filter") === activeTreeFilter);
  });

  renderTree();
}

function matchesActiveTreeFilter(member) {
  if (!member) return false;
  const deceased = isDeceased(member);
  if (activeTreeFilter === "living") return !deceased;
  if (activeTreeFilter === "deceased") return deceased;
  return true;
}

function syncMobileSearchActions() {
  const isMobile = window.matchMedia("(max-width: 600px)").matches;
  const searchWrap = document.querySelector(".search-wrap");
  const headerActions = document.querySelector(".header-actions");
  if (!searchWrap || !headerActions) return;

  let mobileBar = document.getElementById("mobile-search-actions");
  if (!mobileBar) {
    mobileBar = document.createElement("div");
    mobileBar.id = "mobile-search-actions";
    mobileBar.className = "mobile-search-actions";
    searchWrap.appendChild(mobileBar);
  }

  const qrBtn =
    headerActions.querySelector('button[onclick*="openQrModal"]') ||
    mobileBar.querySelector('button[onclick*="openQrModal"]');
  const joinBtn =
    headerActions.querySelector('button[onclick*="openJoinForm"]') ||
    mobileBar.querySelector('button[onclick*="openJoinForm"]');

  if (isMobile) {
    if (qrBtn && qrBtn.parentElement !== mobileBar) mobileBar.appendChild(qrBtn);
    if (joinBtn && joinBtn.parentElement !== mobileBar) mobileBar.appendChild(joinBtn);
  } else {
    if (qrBtn && qrBtn.parentElement !== headerActions) headerActions.appendChild(qrBtn);
    if (joinBtn && joinBtn.parentElement !== headerActions) headerActions.appendChild(joinBtn);
  }
}

function initTreeDragToPan() {
  const viewport = document.querySelector(".tree-viewport");
  if (!viewport || viewport.dataset.dragPanInit === "true") return;
  viewport.dataset.dragPanInit = "true";

  let isPointerDown = false;
  let hasDragged = false;
  let startX = 0;
  let startY = 0;
  let startScrollLeft = 0;
  let startScrollTop = 0;

  viewport.addEventListener("mousedown", (e) => {
    if (e.button !== 0) return;
    if (e.target.closest(".member-card, .branch-toggle-btn, button, a, input, select")) return;

    isPointerDown = true;
    hasDragged = false;
    startX = e.clientX;
    startY = e.clientY;
    startScrollLeft = viewport.scrollLeft;
    startScrollTop = window.scrollY;
    viewport.classList.add("is-dragging");
  });

  window.addEventListener("mousemove", (e) => {
    if (!isPointerDown) return;
    const dx = e.clientX - startX;
    const dy = e.clientY - startY;

    if (Math.abs(dx) > 4 || Math.abs(dy) > 4) {
      hasDragged = true;
    }

    if (hasDragged) {
      viewport.scrollLeft = startScrollLeft - dx;
      window.scrollTo({
        top: Math.max(0, startScrollTop - dy),
        behavior: "auto"
      });
    }
  });

  window.addEventListener("mouseup", () => {
    if (!isPointerDown) return;
    isPointerDown = false;
    viewport.classList.remove("is-dragging");

    if (hasDragged) {
      const suppressClick = (clickEvt) => {
        clickEvt.stopPropagation();
      };
      viewport.addEventListener("click", suppressClick, { capture: true, once: true });
      setTimeout(() => {
        viewport.removeEventListener("click", suppressClick, { capture: true });
      }, 50);
    }
  });
}

function formatBirthDate(dateStr) {
  if (!dateStr) return "";
  const raw = String(dateStr).trim();
  if (!raw) return "";

  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    return raw;
  }

  const stripped = raw
    .replace(/\s+\d{2}:\d{2}:\d{2}.*$/, "")
    .trim();

  const parsed = Date.parse(stripped || raw);
  if (!Number.isNaN(parsed)) {
    const d = new Date(parsed);
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, "0");
    const dd = String(d.getDate()).padStart(2, "0");
    return `${yyyy}-${mm}-${dd}`;
  }

  return stripped || raw;
}

function getOrdinalSuffix(day) {
  const n = Number(day);
  if (!Number.isInteger(n) || n < 1 || n > 31) return "";
  const mod100 = n % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${n}th`;
  switch (n % 10) {
    case 1: return `${n}st`;
    case 2: return `${n}nd`;
    case 3: return `${n}rd`;
    default: return `${n}th`;
  }
}

function formatMonthDay(dateStr) {
  const clean = formatBirthDate(dateStr);
  if (!clean) return "";

  const months = [
    "January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December"
  ];

  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(clean);
  if (match) {
    const monthIdx = Number(match[2]) - 1;
    const dayNum = Number(match[3]);
    const ordDay = getOrdinalSuffix(dayNum);
    if (months[monthIdx] && ordDay) {
      return `${ordDay} of ${months[monthIdx]}`;
    }
  }

  const parsed = Date.parse(clean);
  if (!Number.isNaN(parsed)) {
    const d = new Date(parsed);
    const ordDay = getOrdinalSuffix(d.getUTCDate());
    if (ordDay) {
      return `${ordDay} of ${months[d.getUTCMonth()]}`;
    }
  }

  return clean;
}

function getBirthYear(birthDateStr) {
  if (!birthDateStr) return null;
  const raw = String(birthDateStr).trim();
  if (/^\d{4}$/.test(raw)) {
    const yr = Number(raw);
    return yr >= 1800 && yr <= 2100 ? yr : null;
  }
  const clean = formatBirthDate(raw);
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(clean);
  if (!match) return null;
  const yr = Number(match[1]);
  return yr >= 1800 && yr <= 2100 ? yr : null;
}

function getPassedDateRaw(member) {
  if (!member) return "";
  return String(
    member.PassedDate ??
    member.DeathDate ??
    member.DateOfDeath ??
    member.Passed ??
    ""
  ).trim();
}

function getPassedYear(member) {
  const raw = getPassedDateRaw(member);
  if (!raw) return null;
  if (/^\d{4}$/.test(raw)) {
    const yr = Number(raw);
    return yr >= 1800 && yr <= 2100 ? yr : null;
  }
  return getBirthYear(raw);
}

function formatPassedDate(member) {
  const raw = getPassedDateRaw(member);
  if (!raw) return "";
  if (/^\d{4}$/.test(raw)) return raw;
  const formatted = formatBirthDate(raw);
  const md = formatMonthDay(formatted);
  const yr = getBirthYear(formatted);
  if (md && yr) return `${md}, ${yr}`;
  return md || formatted || raw;
}

function formatLifespanBadge(member) {
  const birthYr = getBirthYear(member.BirthDate);
  const passedYr = getPassedYear(member);
  if (birthYr && passedYr) return `${birthYr}–${passedYr}`;
  if (passedYr) return `Passed ${passedYr}`;
  const passedFormatted = formatPassedDate(member);
  return passedFormatted || "In Loving Memory";
}

function isDeceased(member) {
  if (!member) return false;
  const flag = String(
    member.IsDeceased ??
    member.Deceased ??
    member.Status ??
    ""
  ).trim().toLowerCase();
  return (
    flag === "true" ||
    flag === "yes" ||
    flag === "1" ||
    flag === "deceased" ||
    flag === "passed" ||
    Boolean(getPassedDateRaw(member))
  );
}

function hasValidName(member) {
  if (!member) return false;
  return Boolean(String(member.FullName || "").trim() || String(member.Nickname || "").trim());
}

function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

window.addEventListener("DOMContentLoaded", async () => {
  applyTheme(getPreferredTheme());
  try {
    const savedFilter = sessionStorage.getItem(FILTER_STORAGE_KEY);
    if (savedFilter) activeTreeFilter = savedFilter;
  } catch (e) {}

  document.querySelectorAll("#tree-filter-bar .filter-pill").forEach(btn => {
    btn.classList.toggle("active", btn.getAttribute("data-filter") === activeTreeFilter);
  });

  const titleEl = document.getElementById("header-title");
  if (titleEl) titleEl.textContent = CONFIG.FAMILY_NAME;
  syncMobileSearchActions();
  initTreeDragToPan();
  window.addEventListener("resize", syncMobileSearchActions);

  loadGalleryState();
  loadNotificationsState();
  syncGalleryFromServer();
  syncNotificationsFromServer();
  setInterval(() => { syncGalleryFromServer(); syncNotificationsFromServer(); }, 30000);
  await fetchMembers();

  const params = new URLSearchParams(window.location.search);
  if (params.get("action") === "join") {
    openJoinForm();
  }
});

async function fetchMembers() {
  try {
    const res = await fetch(`${CONFIG.APPS_SCRIPT_URL}?action=getTreeData`, { cache: "no-store" });
    const data = await res.json();
    const seenIds = new Set();

    allWallNotes = Array.isArray(data.wallNotes) ? data.wallNotes : [];
    allMembers = (data.members || [])
      .filter(hasValidName)
      .filter(m => {
        const id = String(m.MemberID || "").trim();
        if (!id || seenIds.has(id)) return false;
        seenIds.add(id);
        return true;
      })
      .map(m => ({
        ...m,
        MemberID: String(m.MemberID).trim(),
        FullName: String(m.FullName || m.Nickname || "").trim(),
        Nickname: String(m.Nickname || m.NickName || m.nickName || m.Nick || m.Alias || "").trim(),
        BirthDate: formatBirthDate(m.BirthDate),
        PassedDate: getPassedDateRaw(m),
        MemorialNote: String(m.MemorialNote || m.Tribute || "").trim(),
        LifeBio: String(m.LifeBio || m.Bio || m.Memories || "").trim(),
        PhotoCaption: String(m.PhotoCaption || m.Caption || "").trim()
      }));

    if (!hasInitializedDefaultExpansion && allMembers.length > 0) {
      initDefaultBranchExpansion();
      hasInitializedDefaultExpansion = true;
    }

    if (viewerId && !allMembers.some(m => m.MemberID === viewerId)) {
      viewerId = "";
      viewerPin = "";
      localStorage.removeItem("family_tree_me_id");
      sessionStorage.removeItem("family_tree_me_pin");
    }

    renderTree();
    renderViewerStatus();
    populateLineageOptions();
    populateFormHelpers();
setTimeout(() => centerOnPrimitivoAndMonica(false, "auto"), 60);
  } catch (err) {
    console.error(err);
    alert("Could not load family tree. Check your Apps Script deployment.");
  } finally {
    const loader = document.getElementById("loader");
    if (loader) loader.style.display = "none";
  }
}

// ==========================================
// 3. TREE RENDERING ENGINE (WITH ROOT + CHILDREN EXPANDED, POP-DOWN DESCENDANTS, BIRTH ORDER & BRANCH COLORING)
// ==========================================
function parseBirthDateValue(dateStr) {
  const clean = formatBirthDate(dateStr);
  if (!clean) return Number.POSITIVE_INFINITY;
  const parsed = Date.parse(clean);
  return Number.isNaN(parsed) ? Number.POSITIVE_INFINITY : parsed;
}

function compareBirthDates(a, b) {
  const timeA = parseBirthDateValue(a.BirthDate);
  const timeB = parseBirthDateValue(b.BirthDate);
  if (timeA !== timeB) return timeA - timeB;
  return (formatBirthDate(a.BirthDate) || "9999").localeCompare(formatBirthDate(b.BirthDate) || "9999");
}

function getDirectChildrenOf(parentPerson) {
  if (!parentPerson) return [];
  const spouses = allMembers.filter(m => m.Role === "Spouse" && m.RelatedToID === parentPerson.MemberID);
  const parentGroupIds = new Set([
    parentPerson.MemberID,
    ...spouses.map(s => s.MemberID).filter(Boolean)
  ]);

  const seenChildIds = new Set();
  return allMembers
    .filter(m => {
      if (m.Role !== "Descendant") return false;
      if (!parentGroupIds.has(m.RelatedToID)) return false;
      if (!m.MemberID || seenChildIds.has(m.MemberID)) return false;
      seenChildIds.add(m.MemberID);
      return true;
    })
    .sort(compareBirthDates);
}

function getMemberGenerationLevel(person, visited = new Set()) {
  if (!person || visited.has(person.MemberID)) return 1;
  visited.add(person.MemberID);
  if (person.Role === "Root" || !person.RelatedToID) return 1;

  const anchor = allMembers.find(m => m.MemberID === person.RelatedToID);
  if (!anchor) return 1;

  if (person.Role === "Spouse") {
    return getMemberGenerationLevel(anchor, visited);
  }
  return getMemberGenerationLevel(anchor, visited) + 1;
}

function initDefaultBranchExpansion() {
  expandedBranchIds.clear();
  allMembers.forEach(m => {
    const gen = getMemberGenerationLevel(m);
    if (gen === 1) {
      expandedBranchIds.add(m.MemberID);
      const spouses = allMembers.filter(sp => sp.Role === "Spouse" && sp.RelatedToID === m.MemberID);
      spouses.forEach(sp => expandedBranchIds.add(sp.MemberID));
    }
  });
}

function isBranchExpanded(person, spouses = []) {
  if (expandedBranchIds.has(person.MemberID)) return true;
  return spouses.some(sp => expandedBranchIds.has(sp.MemberID));
}

let activeBranchCollapseTimer = null;
let isBranchToggleAnimating = false;

function toggleBranchExpansion(memberId, event) {
  if (event) event.stopPropagation();
  if (isBranchToggleAnimating) return;

  const person = allMembers.find(m => m.MemberID === memberId);
  if (!person) return;

  const spouses = allMembers.filter(m => m.Role === "Spouse" && m.RelatedToID === person.MemberID);
  const groupIds = [person.MemberID, ...spouses.map(s => s.MemberID)];
  const currentlyExpanded = isBranchExpanded(person, spouses);

  if (activeBranchCollapseTimer) {
    clearTimeout(activeBranchCollapseTimer);
    activeBranchCollapseTimer = null;
  }

  if (currentlyExpanded) {
    const parentCard = document.getElementById(`node-${memberId}`);
    const branchLi = parentCard ? parentCard.closest("li") : null;
    const childUl = branchLi ? branchLi.querySelector(":scope > ul") : null;

    const finalizeCollapse = () => {
      if (activeBranchCollapseTimer) {
        clearTimeout(activeBranchCollapseTimer);
        activeBranchCollapseTimer = null;
      }
      groupIds.forEach(id => expandedBranchIds.delete(id));
      if (recentlyExpandedBranchId === memberId) recentlyExpandedBranchId = "";
      isBranchToggleAnimating = false;
      renderTree();
    };

    if (childUl) {
      isBranchToggleAnimating = true;
      childUl.classList.remove("pop-down-enter");
      childUl.classList.add("branch-collapsing");

      const onEnd = (ev) => {
        if (ev && ev.target !== childUl) return;
        childUl.removeEventListener("transitionend", onEnd);
        finalizeCollapse();
      };
      childUl.addEventListener("transitionend", onEnd, { once: true });
      activeBranchCollapseTimer = setTimeout(finalizeCollapse, 300);
      return;
    }

    finalizeCollapse();
    return;
  }

  groupIds.forEach(id => expandedBranchIds.add(id));
  recentlyExpandedBranchId = memberId;
  renderTree();

  requestAnimationFrame(() => {
    setTimeout(() => {
      const node = document.getElementById(`node-${memberId}`);
      if (node) {
        node.scrollIntoView({ behavior: "smooth", block: "nearest", inline: "center" });
      }
    }, 60);
  });
}

function expandAncestorsForMember(memberId) {
  let current = allMembers.find(m => m.MemberID === memberId);
  const visited = new Set();

  while (current && !visited.has(current.MemberID)) {
    visited.add(current.MemberID);
    if (!current.RelatedToID) break;

    const parent = allMembers.find(m => m.MemberID === current.RelatedToID);
    if (!parent) break;

    expandedBranchIds.add(parent.MemberID);
    const parentSpouses = allMembers.filter(m => m.Role === "Spouse" && m.RelatedToID === parent.MemberID);
    parentSpouses.forEach(sp => expandedBranchIds.add(sp.MemberID));

    current = parent;
  }
}

function renderTree() {
  const container = document.getElementById("tree-root");
  if (!container) return;

  if (!allMembers.length) {
    container.innerHTML = "<p style='padding:40px; color:var(--muted);'>No members yet. Tap '+ Join Tree' to start!</p>";
    return;
  }

  const roots = allMembers.filter(m => m.Role === "Root" || !m.RelatedToID);
  const branchesHtml = roots
    .map((root, idx) => buildBranchHTML(root, null, null, idx))
    .filter(Boolean)
    .join("");

  if (!branchesHtml) {
    const emptyLabel = activeTreeFilter === "deceased"
      ? "No memorial entries marked as deceased yet."
      : "No living entries match this filter.";
    container.innerHTML = `<p style='padding:40px; color:var(--muted);'>${emptyLabel}</p>`;
    return;
  }

  container.innerHTML = `<ul>${branchesHtml}</ul>`;
  recentlyExpandedBranchId = "";
}

function buildBranchHTML(person, birthOrderInfo, activeTone = null, siblingIndex = 0) {
  const spouses = allMembers.filter(m => m.Role === "Spouse" && m.RelatedToID === person.MemberID);
  const children = getDirectChildrenOf(person);
  const isExpanded = isBranchExpanded(person, spouses);

  const childBranches = isExpanded
    ? children
        .map((child, idx) => {
          const orderMeta = children.length > 1 ? { index: idx, total: children.length } : null;
          return buildBranchHTML(child, orderMeta, activeTone, idx);
        })
        .filter(Boolean)
    : [];

  const visibleSpouses = spouses.filter(matchesActiveTreeFilter);
  const personMatches = matchesActiveTreeFilter(person);

  if (!personMatches && visibleSpouses.length === 0 && childBranches.length === 0) {
    return "";
  }

  const safeId = String(person.MemberID).replace(/'/g, "\'");
  const toggleButtonHtml = children.length > 0
    ? `
      <button
        type="button"
        class="branch-toggle-btn ${isExpanded ? "is-open" : "is-collapsed"}"
        title="${isExpanded ? "Collapse descendants" : "Pop down descendants"}"
        onclick="toggleBranchExpansion('${safeId}', event)"
      >
        ${isExpanded ? `▴ Hide (${children.length})` : `▾ ${children.length} ${children.length === 1 ? "child" : "children"}`}
      </button>
    `
    : "";

  let nodeHTML = `<div class="couple-group ${children.length > 0 ? "has-children" : ""} ${isExpanded && childBranches.length > 0 ? "is-branch-expanded" : "is-branch-collapsed"}">`;
  if (personMatches) {
    nodeHTML += buildCardHTML(person, birthOrderInfo);
  }
  visibleSpouses.forEach(sp => {
    const needsConnector = personMatches || nodeHTML.includes("member-card");
    nodeHTML += `${needsConnector ? `<div class="couple-link"></div>` : ""}` + buildCardHTML(sp, null);
  });
  nodeHTML += `${toggleButtonHtml}</div>`;

  const popClass = recentlyExpandedBranchId === person.MemberID ? "pop-down-enter" : "";
  const childrenHTML = childBranches.length > 0 ? `<ul class="${popClass}">${childBranches.join("")}</ul>` : "";
  return `<li>${nodeHTML}${childrenHTML}</li>`;
}

function getInitials(name) {
  return (name || "?")
    .trim()
    .split(/\s+/)
    .map(part => part[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();
}

function getBirthOrderBadge(orderInfo) {
  if (!orderInfo || orderInfo.total < 2) return "";
  if (orderInfo.index === 0) {
    return `<span class="order-badge special">Panganay</span>`;
  }
  if (orderInfo.index === orderInfo.total - 1) {
    return `<span class="order-badge special">Bunso</span>`;
  }
  return `<span class="order-badge">#${orderInfo.index + 1}</span>`;
}

function getDeceasedYearSpan(m) {
  const birthYr = String(getBirthYear(m.BirthDate) || "").trim();
  const deathYr = String(getPassedYear(m) || "").trim();
  if (birthYr && deathYr) return `${birthYr} - ${deathYr}`;
  if (deathYr) return `? - ${deathYr}`;
  if (birthYr) return `${birthYr} - ?`;
  return "In Loving Memory";
}

function buildCardHTML(m, birthOrderInfo) {
  const initials = getInitials(m.FullName);
  const avatar = m.PhotoURL
    ? `<img src="${escapeHtml(m.PhotoURL)}" class="avatar" alt="${escapeHtml(m.FullName)}" />`
    : `<div class="avatar">${escapeHtml(initials)}</div>`;
  const deceased = isDeceased(m);
  const isMe = !deceased && m.MemberID === viewerId;
  const orderBadge = getBirthOrderBadge(birthOrderInfo);
  const safeId = String(m.MemberID).replace(/'/g, "\'");
  const deceasedAttr = deceased ? `data-deceased="true"` : "";

  const unreadCount = getUnreadNotesForMember(m.MemberID).length;
  const unreadBadgeHtml = unreadCount > 0
    ? `<span class="unread-note-badge ${isMe ? 'has-me-offset' : ''}" title="${unreadCount} unread note${unreadCount === 1 ? '' : 's'}">💬 ${unreadCount}</span>`
    : "";

  const cleanNick = String(m.Nickname || "").trim();
  const cleanFull = String(m.FullName || "").trim();
  const showLivingNickname = !deceased && cleanNick && cleanNick.toLowerCase() !== cleanFull.toLowerCase();

  const subtitleHtml = deceased
    ? `<div class="card-lifespan">${escapeHtml(getDeceasedYearSpan(m))}</div>`
    : (showLivingNickname ? `<div class="card-nickname">“${escapeHtml(cleanNick)}”</div>` : "");

  return `
    <div class="member-card ${isMe ? 'is-me' : ''} ${deceased ? 'is-deceased' : ''} ${unreadCount > 0 ? 'has-unread-notes' : ''}" id="node-${escapeHtml(m.MemberID)}" data-member-id="${escapeHtml(m.MemberID)}" ${deceasedAttr} onclick="event.stopPropagation(); openProfile('${safeId}')">
      ${orderBadge}
      ${isMe ? '<span class="me-badge">You</span>' : ''}
      ${unreadBadgeHtml}
      ${avatar}
      <div class="card-name">${escapeHtml(m.FullName)}</div>
      ${subtitleHtml}
    </div>
  `;
}

// ==========================================
// 4. WELCOME BANNER & "DID YOU KNOW?" ENGINE
// ==========================================
function showWelcomeBanner(member) {
  const displayName = member.Nickname || member.FullName || "relative";
  let banner = document.getElementById("welcome-banner");

  if (!banner) {
    banner = document.createElement("div");
    banner.id = "welcome-banner";
    banner.style.cssText = [
      "display:flex",
      "align-items:center",
      "justify-content:space-between",
      "gap:10px",
      "padding:10px 14px",
      "margin:8px auto 0",
      "max-width:920px",
      "background:var(--primary-light, #e6efe7)",
      "color:var(--ink, #1f2923)",
      "border:1px solid var(--primary, #2f5233)",
      "border-radius:10px",
      "font-size:0.86rem",
      "z-index:16"
    ].join(";");

    const searchWrap = document.querySelector(".search-wrap");
    if (searchWrap && searchWrap.parentNode) {
      searchWrap.parentNode.insertBefore(banner, searchWrap);
    } else {
      document.body.prepend(banner);
    }
  }

  banner.innerHTML = `
    <div>
      <strong>Welcome to ${escapeHtml(CONFIG.FAMILY_NAME)}, ${escapeHtml(displayName)}!</strong>
      Browse the tree to explore your family and clan members—tap any card to view profiles, hobbies, sports, and connections.
    </div>
    <button type="button" onclick="dismissWelcomeBanner()" style="background:transparent;border:none;font-size:1.15rem;cursor:pointer;color:inherit;padding:2px 6px;" aria-label="Dismiss welcome message">×</button>
  `;
  banner.style.display = "flex";
}

function dismissWelcomeBanner() {
  const banner = document.getElementById("welcome-banner");
  if (banner) banner.style.display = "none";
}

function isImmediateFamily(personA, personB) {
  if (!personA || !personB || personA.MemberID === personB.MemberID) return true;

  if (
    (personA.Role === "Spouse" && personA.RelatedToID === personB.MemberID) ||
    (personB.Role === "Spouse" && personB.RelatedToID === personA.MemberID) ||
    (personA.Role === "Spouse" && personB.Role === "Spouse" && personA.RelatedToID && personA.RelatedToID === personB.RelatedToID)
  ) {
    return true;
  }

  const label = getRelationshipLabel(personA, personB);
  return ["Mom", "Dad", "Daughter", "Son", "Sister", "Brother"].includes(label);
}

function getRelationshipLabel(me, other) {
  if (!me || !other || me.MemberID === other.MemberID) return "relative";

  const getDirectParentId = (id) => {
    const m = allMembers.find(x => x.MemberID === id);
    if (!m) return null;
    if (m.Role === "Descendant") return m.RelatedToID || null;
    if (m.Role === "Spouse") {
      const partner = allMembers.find(x => x.MemberID === m.RelatedToID);
      return partner && partner.Role === "Descendant" ? (partner.RelatedToID || null) : null;
    }
    return null;
  };

  const isSpouseOf = (candidate, anchorId) => {
    if (!candidate || !anchorId) return false;
    if (candidate.Role === "Spouse" && candidate.RelatedToID === anchorId) return true;
    const anchor = allMembers.find(x => x.MemberID === anchorId);
    return Boolean(anchor && anchor.Role === "Spouse" && anchor.RelatedToID === candidate.MemberID);
  };

  const myParent = getDirectParentId(me.MemberID);
  const otherParent = getDirectParentId(other.MemberID);
  const myGrandparent = myParent ? getDirectParentId(myParent) : null;
  const otherGrandparent = otherParent ? getDirectParentId(otherParent) : null;

  if (myParent && (myParent === other.MemberID || isSpouseOf(other, myParent))) {
    return other.Gender === "Female" ? "Mom" : "Dad";
  }

  if (otherParent && (otherParent === me.MemberID || isSpouseOf(me, otherParent))) {
    return other.Gender === "Female" ? "Daughter" : "Son";
  }

  if (myParent && myParent === otherParent) {
    return other.Gender === "Female" ? "Sister" : "Brother";
  }

  if (myGrandparent && (myGrandparent === other.MemberID || isSpouseOf(other, myGrandparent))) {
    return other.Gender === "Female" ? "Lola" : "Lolo";
  }

  const getDirectChildrenIds = (parentId) => {
    const parent = allMembers.find(x => x.MemberID === parentId);
    if (!parent) return [];
    const spouses = allMembers.filter(s =>
      (s.Role === "Spouse" && s.RelatedToID === parentId) ||
      (parent.Role === "Spouse" && parent.RelatedToID === s.MemberID)
    );
    const parentGroupIds = new Set([
      parentId,
      parent.RelatedToID || null,
      ...spouses.map(s => s.MemberID)
    ].filter(Boolean));
    return allMembers
      .filter(c => c.Role === "Descendant" && parentGroupIds.has(c.RelatedToID))
      .map(c => c.MemberID);
  };
  const myChildrenIds = getDirectChildrenIds(me.MemberID);
  if (myChildrenIds.length > 0) {
    const otherParentId = getDirectParentId(other.MemberID);
    const otherDirectRel = other.Role === "Descendant" ? other.RelatedToID : null;
    if (
      (otherParentId && myChildrenIds.includes(otherParentId)) ||
      (otherDirectRel && myChildrenIds.includes(otherDirectRel))
    ) {
      return other.Gender === "Female" ? "Granddaughter" : "Grandson";
    }
  }

  if (myGrandparent && otherParent && myGrandparent === otherParent) {
    return other.Gender === "Female" ? "Tita / Aunt" : "Tito / Uncle";
  }
  if (myGrandparent && other.Role === "Spouse" && other.RelatedToID) {
    const partnerParent = getDirectParentId(other.RelatedToID);
    if (myGrandparent === partnerParent) {
      return other.Gender === "Female" ? "Tita / Aunt" : "Tito / Uncle";
    }
  }

  if (myGrandparent && myGrandparent === otherGrandparent) return "Cousin";
  return "relative";
}

function getFamilyRoleSummary(member) {
  if (!member) return "";
  if (member.Role === "Root" || !member.RelatedToID) {
    return member.Gender === "Female" ? "Family Root Matriarch" : "Family Root Patriarch";
  }
  if (member.Role === "Spouse") {
    const partner = allMembers.find(m => m.MemberID === member.RelatedToID);
    const partnerName = partner ? (partner.Nickname || partner.FullName) : "a family member";
    return `Spouse / Partner of ${partnerName}`;
  }
  const parents = getParentsOf(member);
  if (parents.length > 0) {
    const parentNames = parents.map(p => p.Nickname || p.FullName).join(" & ");
    return `Child of ${parentNames}`;
  }
  return "Bernaldez Descendant";
}

// ==========================================
// 5. PROFILE DRAWER, LOOKUP+PIN LOGIN & DELETE
// ==========================================
function clearAdminSession() {
  isAdmin = false;
  adminToken = "";
  sessionStorage.removeItem("family_tree_is_admin");
  sessionStorage.removeItem("family_tree_admin_token");
}

const WALL_SEEN_STORAGE_KEY = "family_tree_wall_seen_v1";

function getWallSeenMap() {
  try {
    const raw = localStorage.getItem(WALL_SEEN_STORAGE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch (e) {
    return {};
  }
}

function saveWallSeenMap(map) {
  try {
    localStorage.setItem(WALL_SEEN_STORAGE_KEY, JSON.stringify(map));
  } catch (e) {}
}

function getLatestNoteTimestamp(memberId) {
  const notes = getNotesForMember(memberId);
  if (!notes.length) return 0;
  let maxTs = 0;
  notes.forEach(n => {
    const ts = Date.parse(n.CreatedAt || "");
    if (!Number.isNaN(ts) && ts > maxTs) maxTs = ts;
  });
  return maxTs || Date.now();
}

function getUnreadNotesForMember(memberId) {
  const notes = getNotesForMember(memberId);
  if (!notes.length) return [];
  const seenMap = getWallSeenMap();
  const lastSeen = Number(seenMap[memberId] || 0);
  return notes.filter(n => {
    if (viewerId && n.AuthorMemberID === viewerId) return false;
    const ts = Date.parse(n.CreatedAt || "");
    if (Number.isNaN(ts)) return lastSeen === 0;
    return ts > lastSeen;
  });
}

function markMemberNotesAsRead(memberId) {
  const notes = getNotesForMember(memberId);
  if (!notes.length) return;
  const seenMap = getWallSeenMap();
  const latestTs = getLatestNoteTimestamp(memberId);
  seenMap[memberId] = Math.max(Number(seenMap[memberId] || 0), latestTs, Date.now());
  saveWallSeenMap(seenMap);
}

function renderViewerStatus() {
  const me = allMembers.find(m => m.MemberID === viewerId);
  const actionsWrap = document.querySelector(".header-actions");
  if (!actionsWrap) return;

  let bar = document.getElementById("viewer-session-bar");
  if (!bar) {
    bar = document.createElement("div");
    bar.id = "viewer-session-bar";
    bar.style.cssText = [
      "display:inline-flex",
      "align-items:center",
      "gap:5px",
      "padding:4px 8px",
      "border-radius:999px",
      "background:var(--primary-light, #e6efe7)",
      "color:var(--primary, #2f5233)",
      "font-size:0.76rem",
      "white-space:nowrap"
    ].join(";");
    actionsWrap.prepend(bar);
  }

  if (isAdmin && adminToken) {
    bar.style.background = "var(--accent-bg, #f3ead8)";
    bar.style.color = "var(--accent-ink, #6e4f1d)";
    bar.innerHTML = `
      <span>🛡️ <strong>Admin</strong></span>
      <button type="button" onclick="logoutViewer()" style="background:var(--surface);color:var(--ink);border:1px solid var(--border);border-radius:999px;padding:2px 7px;font-size:0.72rem;font-weight:600;">Logout</button>
    `;
  } else if (me) {
    bar.style.background = "var(--primary-light, #e6efe7)";
    bar.style.color = "var(--primary, #2f5233)";
    const label = me.Nickname || me.FullName;
    const myUnreadCount = getUnreadNotesForMember(me.MemberID).length;
    const safeMeId = String(me.MemberID).replace(/'/g, "\\'");
    const unreadPillHtml = myUnreadCount > 0
      ? `<button type="button" class="topbar-unread-pill" title="You have ${myUnreadCount} unread note${myUnreadCount === 1 ? "" : "s"}" onclick="focusMember('${safeMeId}', true)">💬 ${myUnreadCount}</button>`
      : "";
    bar.innerHTML = `
      <span style="cursor:pointer;" title="View your profile & wall" onclick="focusMember('${safeMeId}', true)"><strong>${escapeHtml(label)}</strong></span>
      ${unreadPillHtml}
      <button type="button" onclick="logoutViewer()" style="background:var(--surface);color:var(--ink);border:1px solid var(--border);border-radius:999px;padding:2px 7px;font-size:0.72rem;font-weight:600;">Logout</button>
    `;
  } else {
    bar.style.background = "var(--primary-light, #e6efe7)";
    bar.style.color = "var(--primary, #2f5233)";
    bar.innerHTML = `
      <button type="button" onclick="openLoginModal()" style="background:var(--surface);color:var(--primary);border:1px solid var(--border);border-radius:999px;padding:2px 8px;font-size:0.74rem;font-weight:600;">👤 Login</button>
    `;
  }
}

function getMemberPin(member) {
  if (!member) return "";
  return String(member.Pin ?? member.PIN ?? member.ProfilePIN ?? "").trim();
}

function findMatchingMembers(query) {
  const q = (query || "").trim().toLowerCase();
  if (!q) return [];
  return allMembers.filter(m => {
    if (isDeceased(m)) return false;
    const nick = (m.Nickname || "").trim().toLowerCase();
    const full = (m.FullName || "").trim().toLowerCase();
    const email = (m.Email || "").trim().toLowerCase();
    return nick === q || full === q || email === q || nick.includes(q) || full.includes(q);
  });
}

function switchLoginTab(tab) {
  loginModalTab = tab === "admin" ? "admin" : "member";
  const memberTabBtn = document.getElementById("tab-login-member");
  const adminTabBtn = document.getElementById("tab-login-admin");
  const memberPanel = document.getElementById("login-panel-member");
  const adminPanel = document.getElementById("login-panel-admin");
  const heading = document.getElementById("login-modal-heading");
  const sub = document.getElementById("login-modal-sub");

  if (memberTabBtn) memberTabBtn.classList.toggle("active", loginModalTab === "member");
  if (adminTabBtn) adminTabBtn.classList.toggle("active", loginModalTab === "admin");
  if (memberPanel) memberPanel.style.display = loginModalTab === "member" ? "block" : "none";
  if (adminPanel) adminPanel.style.display = loginModalTab === "admin" ? "block" : "none";

  if (heading) {
    heading.textContent = loginModalTab === "admin" ? "Admin Access" : "Find Your Profile";
  }
  if (sub) {
    sub.textContent = loginModalTab === "admin"
      ? "Enter the alphanumeric admin password to edit or manage all entries on the family tree."
      : "Enter your nickname, full name, or email. PIN is only needed if your profile has one.";
  }

  setTimeout(() => {
    const focusTarget = document.getElementById(loginModalTab === "admin" ? "AdminPasswordInput" : "LoginLookup");
    if (focusTarget) focusTarget.focus();
  }, 30);
}

function openLoginModal(prefillMember = null, defaultTab = "member") {
  const usablePrefill = prefillMember && !isDeceased(prefillMember) ? prefillMember : null;
  selectedLoginMemberId = usablePrefill ? usablePrefill.MemberID : "";
  loginModalTab = usablePrefill ? "member" : (defaultTab === "admin" ? "admin" : "member");
  const prefillValue = usablePrefill ? (usablePrefill.Nickname || usablePrefill.FullName || "") : "";
  const savedPin = usablePrefill ? getMemberPin(usablePrefill) : "";
  const pinRequired = usablePrefill ? Boolean(usablePrefill.HasPIN || savedPin) : false;

  document.getElementById("profile-drawer-content").innerHTML = `
    <button type="button" class="close-drawer" onclick="document.getElementById('profile-overlay').style.display='none'">×</button>

    <div class="role-toggle" style="margin-top:4px;margin-bottom:14px;">
      <button type="button" id="tab-login-member" class="role-btn ${loginModalTab === "member" ? "active" : ""}" onclick="switchLoginTab('member')">👤 Relative Profile</button>
      <button type="button" id="tab-login-admin" class="role-btn ${loginModalTab === "admin" ? "active" : ""}" onclick="switchLoginTab('admin')">🛡️ Admin Access</button>
    </div>

    <h2 id="login-modal-heading" style="margin:0 0 4px;">${loginModalTab === "admin" ? "Admin Access" : "Find Your Profile"}</h2>
    <p id="login-modal-sub" class="modal-sub" style="margin-bottom:14px;">
      ${loginModalTab === "admin"
        ? "Enter the alphanumeric admin password to edit or manage all entries on the family tree."
        : "Enter your nickname, full name, or email. PIN is only needed if your profile has one."}
    </p>

    <div id="login-panel-member" style="display:${loginModalTab === "member" ? "block" : "none"};">
      <form id="login-form" onsubmit="submitLogin(event)">
        <div class="form-group" style="position:relative;">
          <label for="LoginLookup">Nickname, Full Name, or Email *</label>
          <input
            type="text"
            id="LoginLookup"
            value="${prefillValue.replace(/"/g, "&quot;")}"
            placeholder="e.g., Berns, Lolo, or name@email.com"
            required
            autocomplete="off"
            oninput="onLoginLookupInput(this.value)"
          />
          <div id="login-match-box" style="display:none;border:1px solid var(--border);border-radius:8px;background:var(--surface);margin-top:4px;max-height:160px;overflow-y:auto;"></div>
        </div>

        <div class="form-group">
          <label id="login-pin-label" for="LoginPin">${pinRequired ? "PIN Number *" : "PIN Number (Optional)"}</label>
          <input
            type="password"
            id="LoginPin"
            inputmode="numeric"
            pattern="[0-9]{4,8}"
            placeholder="4–8 digit PIN"
            ${pinRequired ? "required" : ""}
            autocomplete="off"
          />
        </div>

        <div id="login-status-note" style="color:var(--muted);font-size:0.8rem;margin-bottom:8px;min-height:16px;">
          ${usablePrefill ? (pinRequired ? "PIN required for this profile." : "No PIN set—sign in directly or add a PIN.") : ""}
        </div>
        <div id="login-error" style="color:#dc2626;font-size:0.82rem;margin-bottom:8px;min-height:18px;"></div>
        <button type="submit" id="login-submit-btn" class="btn-primary full-width">Continue to Tree</button>
      </form>
    </div>

    <div id="login-panel-admin" style="display:${loginModalTab === "admin" ? "block" : "none"};">
      <form id="admin-login-form" onsubmit="submitAdminLogin(event)">
        <div class="form-group">
          <label for="AdminPasswordInput">Admin Password *</label>
          <input
            type="password"
            id="AdminPasswordInput"
            placeholder="Enter alphanumeric admin password"
            required
            autocomplete="current-password"
          />
        </div>
        <div id="admin-login-error" style="color:#dc2626;font-size:0.82rem;margin-bottom:8px;min-height:18px;"></div>
        <button type="submit" id="admin-login-submit-btn" class="btn-primary full-width">🛡️ Sign In as Admin</button>
      </form>
    </div>
  `;
  document.getElementById("profile-overlay").style.display = "flex";
  if (!usablePrefill) {
    setTimeout(() => {
      const inp = document.getElementById(loginModalTab === "admin" ? "AdminPasswordInput" : "LoginLookup");
      if (inp) inp.focus();
    }, 30);
  }
}

async function submitAdminLogin(e) {
  e.preventDefault();
  const passInput = document.getElementById("AdminPasswordInput");
  const errorEl = document.getElementById("admin-login-error");
  const btn = document.getElementById("admin-login-submit-btn");

  const enteredPassword = (passInput?.value || "").trim();
  if (!enteredPassword) {
    if (errorEl) errorEl.textContent = "Please enter the admin password.";
    return;
  }

  btn.disabled = true;
  btn.textContent = "Verifying...";
  if (errorEl) errorEl.textContent = "";

  try {
    const res = await fetch(CONFIG.APPS_SCRIPT_URL, {
      method: "POST",
      body: JSON.stringify({
        action: "adminLogin",
        AdminPassword: enteredPassword
      })
    });
    const result = await res.json();

    if ((result.status === "success" || result.ok) && result.adminToken) {
      isAdmin = true;
      adminToken = String(result.adminToken);
      sessionStorage.setItem("family_tree_is_admin", "true");
      sessionStorage.setItem("family_tree_admin_token", adminToken);

      document.getElementById("profile-overlay").style.display = "none";
      renderViewerStatus();
      renderTree();
    } else {
      if (errorEl) {
        errorEl.textContent = result.message || result.error || "Invalid admin password.";
      }
    }
  } catch (err) {
    console.error(err);
    if (errorEl) errorEl.textContent = "Admin sign-in failed. Please try again.";
  } finally {
    btn.disabled = false;
    btn.textContent = "🛡️ Sign In as Admin";
  }
}

function onLoginLookupInput(val) {
  selectedLoginMemberId = "";
  const box = document.getElementById("login-match-box");
  const noteEl = document.getElementById("login-status-note");
  const pinLabel = document.getElementById("login-pin-label");
  const pinInput = document.getElementById("LoginPin");

  const q = (val || "").trim().toLowerCase();
  if (!box || q.length < 2) {
    if (box) box.style.display = "none";
    if (noteEl) noteEl.textContent = "";
    if (pinLabel) pinLabel.textContent = "PIN Number (Optional)";
    if (pinInput) pinInput.required = false;
    return;
  }

  const exactMatches = allMembers.filter(m => {
    if (isDeceased(m)) return false;
    const nick = (m.Nickname || "").trim().toLowerCase();
    const full = (m.FullName || "").trim().toLowerCase();
    const email = (m.Email || "").trim().toLowerCase();
    return nick === q || full === q || email === q;
  });

  const matches = exactMatches.length ? exactMatches : findMatchingMembers(q).slice(0, 5);
  if (!matches.length) {
    box.style.display = "none";
    if (noteEl) noteEl.textContent = "No matching living profile found yet—check spelling or ask a relative.";
    return;
  }

  if (matches.length === 1 && exactMatches.length === 1) {
    selectLoginCandidate(matches[0].MemberID, false);
    box.style.display = "none";
    return;
  }

  box.innerHTML = matches.map(m => {
    const sub = [m.Nickname, m.City].filter(Boolean).join(" • ");
    return `
      <button
        type="button"
        style="display:flex;justify-content:space-between;align-items:center;width:100%;text-align:left;background:var(--surface);color:var(--ink);border:none;border-bottom:1px solid var(--border);padding:8px 10px;font-size:0.84rem;"
        onclick="selectLoginCandidate('${m.MemberID}', true)"
      >
        <span><strong>${escapeHtml(m.FullName)}</strong>${sub ? ` <span style="color:var(--muted);">(${escapeHtml(sub)})</span>` : ""}</span>
        <span style="color:var(--primary);font-weight:600;">Pick</span>
      </button>
    `;
  }).join("");
  box.style.display = "block";
}

function selectLoginCandidate(memberId, fillInput = true) {
  const m = allMembers.find(x => x.MemberID === memberId);
  if (!m || isDeceased(m)) return;
  selectedLoginMemberId = m.MemberID;

  const input = document.getElementById("LoginLookup");
  const box = document.getElementById("login-match-box");
  const noteEl = document.getElementById("login-status-note");
  const pinLabel = document.getElementById("login-pin-label");
  const pinInput = document.getElementById("LoginPin");

  if (fillInput && input) {
    input.value = m.Nickname || m.FullName;
  }
  if (box) box.style.display = "none";

  const pinRequired = Boolean(m.HasPIN || getMemberPin(m));
  if (pinLabel) {
    pinLabel.textContent = pinRequired ? "PIN Number *" : "PIN Number (Optional)";
  }
  if (pinInput) {
    pinInput.required = pinRequired;
  }
  if (noteEl) {
    noteEl.textContent = pinRequired
      ? `Profile found: ${m.FullName}. Enter your PIN to sign in.`
      : `Profile found: ${m.FullName}. No PIN set—sign in directly or add a PIN.`;
  }
}

async function submitLogin(e) {
  e.preventDefault();
  const lookupInput = document.getElementById("LoginLookup");
  const pinInput = document.getElementById("LoginPin");
  const errorEl = document.getElementById("login-error");
  const btn = document.getElementById("login-submit-btn");

  const query = (lookupInput.value || "").trim();
  const enteredPin = (pinInput.value || "").trim();

  if (!query) {
    errorEl.textContent = "Please enter your nickname, full name, or email.";
    return;
  }

  let candidate = selectedLoginMemberId
    ? allMembers.find(m => m.MemberID === selectedLoginMemberId)
    : null;

  if (!candidate) {
    const qLower = query.toLowerCase();
    const exact = allMembers.filter(m => {
      if (isDeceased(m)) return false;
      const nick = (m.Nickname || "").trim().toLowerCase();
      const full = (m.FullName || "").trim().toLowerCase();
      const email = (m.Email || "").trim().toLowerCase();
      return nick === qLower || full === qLower || email === qLower;
    });

    if (exact.length === 1) {
      candidate = exact[0];
    } else if (exact.length > 1) {
      onLoginLookupInput(query);
      errorEl.textContent = "Multiple relatives match—tap your profile from the list above.";
      return;
    } else {
      const partial = findMatchingMembers(query);
      if (partial.length === 1) {
        candidate = partial[0];
      } else if (partial.length > 1) {
        onLoginLookupInput(query);
        errorEl.textContent = "Tap your name from the matching profiles above.";
        return;
      }
    }
  }

  if (!candidate) {
    errorEl.textContent = "Could not find that nickname, name, or email.";
    return;
  }

  const savedPin = getMemberPin(candidate);
  if (savedPin && enteredPin !== savedPin) {
    errorEl.textContent = "Incorrect PIN for this profile.";
    return;
  }

  btn.disabled = true;
  btn.textContent = "Signing in...";
  errorEl.textContent = "";

  try {
    const res = await fetch(CONFIG.APPS_SCRIPT_URL, {
      method: "POST",
      body: JSON.stringify({
        action: "profileLogin",
        MemberID: candidate.MemberID,
        Lookup: query,
        ProfilePIN: enteredPin
      })
    });
    const result = await res.json();

    if (result.status === "success" || result.ok) {
      clearAdminSession();
      viewerId = result.memberId || candidate.MemberID;
      localStorage.setItem("family_tree_me_id", viewerId);
      if (enteredPin) {
        viewerPin = enteredPin;
        sessionStorage.setItem("family_tree_me_pin", viewerPin);
      } else {
        viewerPin = "";
        sessionStorage.removeItem("family_tree_me_pin");
      }
      document.getElementById("profile-overlay").style.display = "none";
      await fetchMembers();
      setTimeout(() => centerOnPrimitivoAndMonica(false, "smooth"), 60);
    } else {
      errorEl.textContent = result.message || result.error || "Could not sign in.";
    }
  } catch (err) {
    console.error(err);
    errorEl.textContent = "Sign-in request failed. Please try again.";
  } finally {
    btn.disabled = false;
    btn.textContent = "Continue to Tree";
  }
}

function logoutViewer() {
  viewerId = "";
  viewerPin = "";
  localStorage.removeItem("family_tree_me_id");
  sessionStorage.removeItem("family_tree_me_pin");
  clearAdminSession();
  const overlay = document.getElementById("profile-overlay");
  if (overlay) overlay.style.display = "none";
  renderViewerStatus();
  renderTree();
}

async function deleteMember(memberId, isSelfRemoval = false) {
  const target = allMembers.find(m => m.MemberID === memberId);
  if (!target) return;

  const hasAdminAccess = Boolean(isAdmin && adminToken);

  if (!hasAdminAccess && isSelfRemoval && target.MemberID !== viewerId) {
    alert("You can only remove your own signed-in profile.");
    return;
  }

  const linkedRelatives = allMembers.filter(m => m.RelatedToID === memberId);
  if (linkedRelatives.length > 0) {
    const names = linkedRelatives.map(r => r.Nickname || r.FullName).join(", ");
    alert(
      `Cannot remove ${target.FullName} while other members (${names}) are linked to this profile. Update or remove their relationship first.`
    );
    return;
  }

  const label = `${target.FullName}${target.Nickname ? ` (${target.Nickname})` : ""}`;
  const confirmed = confirm(
    isSelfRemoval && !hasAdminAccess
      ? `Remove your profile (${label}) from the family tree? This will delete your entry and cannot be undone.`
      : `Remove ${label} from the family tree? This cannot be undone.`
  );
  if (!confirmed) return;

  let pinToSend = viewerPin;
  if (!hasAdminAccess && !pinToSend && (target.HasPIN || getMemberPin(target))) {
    pinToSend = (prompt(`Enter PIN for ${label} to confirm removal:`) || "").trim();
    if (!pinToSend) return;
  }

  try {
    const res = await fetch(CONFIG.APPS_SCRIPT_URL, {
      method: "POST",
      body: JSON.stringify({
        action: "delete",
        MemberID: memberId,
        ActorMemberID: viewerId,
        ProfilePIN: hasAdminAccess ? "" : pinToSend,
        isAdmin: hasAdminAccess,
        adminToken: hasAdminAccess ? adminToken : ""
      })
    });
    const result = await res.json();

    if (result.status === "success" || result.ok) {
      if (viewerId === memberId) {
        viewerId = "";
        viewerPin = "";
        localStorage.removeItem("family_tree_me_id");
        sessionStorage.removeItem("family_tree_me_pin");
      }
      document.getElementById("profile-overlay").style.display = "none";
      await fetchMembers();
    } else {
      alert("Error removing entry: " + (result.message || result.error || "Unknown error"));
    }
  } catch (err) {
    console.error(err);
    alert("Could not remove entry. Please try again.");
  }
}

function removeMe() {
  if (!viewerId) return;
  deleteMember(viewerId, true);
}

function getPrimitivoMember() {
  return (
    allMembers.find(m => {
      const full = String(m.FullName || "").trim().toLowerCase();
      const nick = String(m.Nickname || "").trim().toLowerCase();
      return (
        full === "primitivo bernaldez" ||
        full.startsWith("primitivo ") ||
        nick === "lolo" ||
        nick.startsWith("lolo ")
      );
    }) ||
    allMembers.find(m => m.Role === "Root" || !m.RelatedToID) ||
    null
  );
}

function centerOnPrimitivoAndMonica(shouldOpenProfile = false, scrollBehavior = "smooth") {
  const primitivo = getPrimitivoMember();
  if (!primitivo) return;

  const node = document.getElementById(`node-${primitivo.MemberID}`);
  const viewport = document.querySelector(".tree-viewport");

  if (node) {
    document.querySelectorAll(".member-card").forEach(c => c.classList.remove("highlighted"));
    node.classList.add("highlighted");

    const coupleGroup = node.closest(".couple-group") || node;
    const targetRect = coupleGroup.getBoundingClientRect();

    if (viewport && viewport.scrollWidth > viewport.clientWidth) {
      const vpRect = viewport.getBoundingClientRect();
      const targetCenterX =
        targetRect.left - vpRect.left + viewport.scrollLeft + targetRect.width / 2;
      viewport.scrollTo({
        left: Math.max(0, targetCenterX - viewport.clientWidth / 2),
        behavior: scrollBehavior
      });
    }

    const pageCenterY = targetRect.top + window.scrollY + targetRect.height / 2;
    window.scrollTo({
      top: Math.max(0, pageCenterY - window.innerHeight * 0.35),
      behavior: scrollBehavior
    });
  }

  if (shouldOpenProfile) {
    openProfile(primitivo.MemberID);
  }
}

function focusMember(memberId, shouldOpenProfile = true) {
  const target = allMembers.find(m => m.MemberID === memberId);
  if (target) {
    if (!matchesActiveTreeFilter(target)) {
      setTreeFilter("all");
    }
    expandAncestorsForMember(memberId);
    renderTree();
  }

  const node = document.getElementById(`node-${memberId}`);
  if (node) {
    document.querySelectorAll(".member-card").forEach(c => c.classList.remove("highlighted"));
    node.classList.add("highlighted");
    node.scrollIntoView({ behavior: "smooth", block: "center", inline: "center" });
  }
  if (shouldOpenProfile) {
    openProfile(memberId);
  }
}

function openProfile(memberId) {
  const m = allMembers.find(x => x.MemberID === memberId);
  if (!m) return;

  const deceased = isDeceased(m);
  const lifespanBadge = deceased ? formatLifespanBadge(m) : "";
  const passedFormatted = deceased ? formatPassedDate(m) : "";
  const roleSummary = getFamilyRoleSummary(m);
  const initials = getInitials(m.FullName);
  const avatar = m.PhotoURL
    ? `<img src="${escapeHtml(m.PhotoURL)}" class="profile-avatar ${deceased ? 'deceased-avatar' : ''}" alt="${escapeHtml(m.FullName)}" title="Tap to view full photo" onclick="openPhotoLightbox('${escapeHtml(m.PhotoURL).replace(/'/g, "\\'")}', '${escapeHtml(m.FullName).replace(/'/g, "\\'")}')" />`
    : `<div class="profile-avatar ${deceased ? 'deceased-avatar' : ''}">${escapeHtml(initials)}</div>`;

  let socials = {};
  try { socials = JSON.parse(m.Socials || "{}"); } catch (e) {}

  const hobbies = (m.Hobbies || "").split(",").map(s => s.trim()).filter(Boolean);
  const sports = (m.Sports || "").split(",").map(s => s.trim()).filter(Boolean);
  const hasAdminAccess = Boolean(isAdmin && adminToken);
  const isMe = !deceased && m.MemberID === viewerId;
  const canEdit = hasAdminAccess || isMe || deceased;
  const bdayMonthDay = formatMonthDay(m.BirthDate);
  const birthYr = getBirthYear(m.BirthDate);
  const passedYr = deceased ? getPassedYear(m) : null;

  let ageAtPassingText = "";
  if (deceased && birthYr && passedYr && passedYr >= birthYr) {
    ageAtPassingText = ` (Age ${passedYr - birthYr})`;
  }

  const inlineMetaParts = [];
  if (deceased && lifespanBadge && lifespanBadge !== "In Loving Memory") {
    inlineMetaParts.push(`${escapeHtml(lifespanBadge)}${escapeHtml(ageAtPassingText)}`);
  }
  if (roleSummary) {
    inlineMetaParts.push(escapeHtml(roleSummary));
  }
  if (!deceased && m.Occupation) {
    inlineMetaParts.push(`💼 ${escapeHtml(m.Occupation)}`);
  }
  if (!deceased && m.City) {
    inlineMetaParts.push(`📍 ${escapeHtml(m.City)}`);
  }

  const detailMetaParts = [];
  if (deceased && m.Occupation) {
    detailMetaParts.push(`💼 ${escapeHtml(m.Occupation)}`);
  }
  if (bdayMonthDay) {
    detailMetaParts.push(`🎂 Born: ${escapeHtml(bdayMonthDay)}${birthYr ? ` (${birthYr})` : ''}`);
  }
  if (deceased && passedFormatted) {
    detailMetaParts.push(`🕊️ Passed: ${escapeHtml(passedFormatted)}`);
  }
  if (deceased && m.City) {
    detailMetaParts.push(`📍 ${escapeHtml(m.City)}`);
  }

  const botanicalSvg = `
    <svg class="profile-hero-botanical" viewBox="0 0 420 130" preserveAspectRatio="none" aria-hidden="true">
      <g fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round">
        <path d="M-10,115 C35,85 65,45 95,8" />
        <path d="M22,92 C8,76 6,58 18,46 C30,58 32,76 22,92 Z" />
        <path d="M46,68 C32,52 32,34 45,22 C56,34 57,52 46,68 Z" />
        <path d="M68,42 C56,28 58,12 70,2 C80,12 80,28 68,42 Z" />
        <path d="M38,80 C56,74 72,80 78,94 C62,96 48,92 38,80 Z" />
        <path d="M60,56 C78,50 94,56 100,70 C84,72 70,68 60,56 Z" />
        <path d="M430,118 C382,86 352,46 322,6" />
        <path d="M398,94 C412,78 414,60 402,48 C390,60 388,78 398,94 Z" />
        <path d="M374,70 C388,54 388,36 375,24 C364,36 363,54 374,70 Z" />
        <path d="M350,44 C362,30 360,14 348,4 C338,14 338,30 350,44 Z" />
        <path d="M380,82 C362,76 346,82 340,96 C356,98 370,94 380,82 Z" />
        <path d="M358,58 C340,52 324,58 318,72 C334,74 348,70 358,58 Z" />
      </g>
    </svg>
  `;

  const cardHeaderBannerUrl = String(CONFIG.LIVING_BANNER_URL || "").trim() || "https://res.cloudinary.com/di1fg6nu/image/upload/v1797295520/image_4e979e1.jpg";
  const bannerContent = `<img class="profile-hero-banner-img" src="${escapeHtml(cardHeaderBannerUrl)}" alt="Primitivo Monica Bernaldez Clan - PRIMOBER" />`;

  let html = `
    <div class="profile-sticky-header profile-hero-card ${deceased ? 'is-memorial-hero' : 'is-living-hero'}">
      <div class="profile-hero-banner ${deceased ? 'is-memorial-banner' : 'is-living-banner'}">
        ${bannerContent}
        ${deceased ? `<div class="memorial-corner-pill">🕊️ In Loving Memory</div>` : ''}
        <button class="close-drawer hero-close-btn" onclick="document.getElementById('profile-overlay').style.display='none'">×</button>
      </div>

      <div class="profile-hero-identity">
        <div class="profile-hero-avatar-wrap">
          ${avatar}
        </div>
        <h2 class="profile-hero-name">${escapeHtml(m.FullName)}</h2>
        ${m.Nickname ? `<div class="profile-sub profile-hero-nick">“${escapeHtml(m.Nickname)}”</div>` : ''}
        ${inlineMetaParts.length ? `<div class="profile-meta-inline">${inlineMetaParts.join(' <span class="meta-dot">•</span> ')}</div>` : ''}
        ${detailMetaParts.length ? `<div class="profile-meta-subline">${detailMetaParts.join(' <span class="meta-dot">•</span> ')}</div>` : ''}
      </div>

      <div class="action-row profile-hero-actions">
        ${!deceased && m.Phone ? `<a href="tel:${escapeHtml(m.Phone)}" class="action-pill icon-only-pill" title="Call" aria-label="Call">📞</a><a href="sms:${escapeHtml(m.Phone)}" class="action-pill icon-only-pill" title="SMS" aria-label="SMS">💬</a>` : ''}
        ${!deceased && m.Email ? `<a href="mailto:${escapeHtml(m.Email)}" class="action-pill icon-only-pill" title="Email" aria-label="Email">✉️</a>` : ''}
        ${canEdit ? `<button type="button" class="action-pill icon-only-pill" title="Edit Profile" aria-label="Edit Profile" onclick="openEditForm('${escapeHtml(m.MemberID)}')">✏️</button>` : ''}
        ${(!deceased && (hasAdminAccess || isMe) && canAddChildForMember(m)) ? `<button type="button" class="action-pill icon-only-pill" title="Add a child" aria-label="Add a child" onclick="openQuickAddRelation('${escapeHtml(m.MemberID)}', 'Descendant')">👶+</button>` : ''}
        ${(!deceased && (hasAdminAccess || isMe) && canAddSpouseForMember(m)) ? `<button type="button" class="action-pill icon-only-pill" title="Add a spouse" aria-label="Add a spouse" onclick="openQuickAddRelation('${escapeHtml(m.MemberID)}', 'Spouse')">💍+</button>` : ''}
        ${
          hasAdminAccess
            ? `<button type="button" class="action-pill icon-only-pill" style="background:#fee2e2; color:#991b1b;" title="Delete Entry" aria-label="Delete Entry" onclick="deleteMember('${escapeHtml(m.MemberID)}', false)">🗑️</button>`
            : isMe
              ? `
                <button type="button" class="action-pill icon-only-pill" style="background:var(--accent-bg); color:var(--ink);" title="Logout" aria-label="Logout" onclick="logoutViewer()">🚪</button>
                <button type="button" class="action-pill icon-only-pill" style="background:#fee2e2; color:#991b1b;" title="Remove me" aria-label="Remove me" onclick="removeMe()">🗑️</button>
              `
              : (!deceased ? `<button type="button" class="action-pill icon-only-pill" style="background:var(--primary-light); color:var(--primary);" title="This is me" aria-label="This is me" onclick="openLoginModal(allMembers.find(x => x.MemberID === '${escapeHtml(m.MemberID)}'))">👤</button>` : '')
        }
      </div>
    </div>

    <div class="profile-scroll-body">
      ${deceased && m.PhotoCaption ? `<div class="profile-caption">📷 ${escapeHtml(m.PhotoCaption)}</div>` : ''}
      ${deceased && m.MemorialNote ? `<div class="profile-tribute">“${escapeHtml(m.MemorialNote)}”</div>` : ''}
      ${deceased && m.LifeBio ? `<div class="section-label">Life Highlights & Memories</div><p class="profile-bio">${escapeHtml(m.LifeBio)}</p>` : ''}
  `;

  if (hobbies.length) {
    html += `<div class="section-label">Hobbies</div><div class="tag-list">${hobbies.map(h => `<span class="tag">${escapeHtml(h)}</span>`).join("")}</div>`;
  }
  if (sports.length) {
    html += `<div class="section-label">Sports</div><div class="tag-list">${sports.map(s => `<span class="tag">${escapeHtml(s)}</span>`).join("")}</div>`;
  }
  if (socials.fb || socials.ig) {
    html += `<div class="section-label">Social Profiles</div><div class="action-row">`;
    if (socials.fb) {
      const fbUrl = socials.fb.startsWith("http") ? socials.fb : `https://facebook.com/${socials.fb.replace(/^@/, "")}`;
      html += `<a href="${escapeHtml(fbUrl)}" target="_blank" rel="noopener noreferrer" class="action-pill">Facebook: ${escapeHtml(socials.fb)}</a>`;
    }
    if (socials.ig) {
      const igUrl = socials.ig.startsWith("http") ? socials.ig : `https://instagram.com/${socials.ig.replace(/^@/, "")}`;
      html += `<a href="${escapeHtml(igUrl)}" target="_blank" rel="noopener noreferrer" class="action-pill">Instagram: ${escapeHtml(socials.ig)}</a>`;
    }
    html += `</div>`;
  }

  const unreadNoteIds = new Set(getUnreadNotesForMember(m.MemberID).map(n => n.NoteID));
  html += renderWallNotesSection(m, unreadNoteIds);
  html += `</div>`;

  document.getElementById("profile-drawer-content").innerHTML = html;
  document.getElementById("profile-overlay").style.display = "flex";

  if (unreadNoteIds.size > 0) {
    markMemberNotesAsRead(m.MemberID);
    renderViewerStatus();
    setTimeout(() => renderTree(), 0);
  }
}

// ==========================================
// 5B. FAMILY WALL & NOTES (ALL PROFILES + PIN)
// ==========================================
function formatRelativeTime(isoStr) {
  if (!isoStr) return "Just now";
  const ts = Date.parse(isoStr);
  if (Number.isNaN(ts)) return "Recently";
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return "Just now";
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins} ${mins === 1 ? "min" : "mins"} ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} ${hours === 1 ? "hour" : "hours"} ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days} ${days === 1 ? "day" : "days"} ago`;
  const weeks = Math.floor(days / 7);
  if (weeks < 5) return `${weeks} ${weeks === 1 ? "week" : "weeks"} ago`;
  const months = Math.floor(days / 30);
  if (months < 12) return `${months} ${months === 1 ? "month" : "months"} ago`;
  const years = Math.floor(days / 365);
  return `${years} ${years === 1 ? "year" : "years"} ago`;
}

function getNotesForMember(targetMemberId) {
  return allWallNotes
    .filter(n => n.TargetMemberID === targetMemberId)
    .sort((a, b) => new Date(b.CreatedAt) - new Date(a.CreatedAt));
}

function toggleExpandWallNotes(targetMemberId) {
  if (expandedWallTargets.has(targetMemberId)) {
    expandedWallTargets.delete(targetMemberId);
  } else {
    expandedWallTargets.add(targetMemberId);
  }
  openProfile(targetMemberId);
}

function renderWallNotesSection(targetMember, unreadNoteIds = new Set()) {
  const targetId = targetMember.MemberID;
  const notes = getNotesForMember(targetId);
  const isExpanded = expandedWallTargets.has(targetId);
  const visibleNotes = isExpanded ? notes : notes.slice(0, 2);
  const hasAdminAccess = Boolean(isAdmin && adminToken);
  const safeTargetId = String(targetId).replace(/'/g, "\\'");
  const newCount = unreadNoteIds.size;

  const listHtml = notes.length
    ? visibleNotes.map(note => {
        const canDeleteNote = hasAdminAccess || (viewerId && note.AuthorMemberID === viewerId);
        const safeNoteId = String(note.NoteID).replace(/'/g, "\\'");
        const isUnread = unreadNoteIds.has(note.NoteID);
        return `
          <div class="wall-note-card ${isUnread ? "is-unread" : ""}">
            <div class="wall-note-top">
              <div class="wall-note-author-wrap">
                ${isUnread ? `<span class="wall-new-pill">NEW</span>` : ""}
                <span>From: <strong>${escapeHtml(note.AuthorName || "Relative")}</strong></span>
                ${note.RelationLabel ? `<span class="wall-note-rel">${escapeHtml(note.RelationLabel)}</span>` : ""}
                ${note.Verified ? `<span class="wall-verified-badge" title="PIN Verified Relative">✓</span>` : ""}
              </div>
              <div class="wall-note-meta">
                <span>${escapeHtml(formatRelativeTime(note.CreatedAt))}</span>
                ${canDeleteNote ? `<button type="button" class="wall-note-delete" title="Delete note" onclick="deleteWallNote('${safeNoteId}', '${safeTargetId}')">×</button>` : ""}
              </div>
            </div>
            <p class="wall-note-message">${escapeHtml(note.Message)}</p>
          </div>
        `;
      }).join("")
    : `<div class="wall-empty">No notes yet for ${escapeHtml(targetMember.Nickname || targetMember.FullName)}. Be the first to leave a message!</div>`;

  const viewAllHtml = !isExpanded && notes.length > 2
    ? `<button type="button" class="wall-view-all-btn" onclick="toggleExpandWallNotes('${safeTargetId}')">View all ${notes.length} notes</button>`
    : (isExpanded && notes.length > 2
      ? `<button type="button" class="wall-view-all-btn" onclick="toggleExpandWallNotes('${safeTargetId}')">Show fewer notes</button>`
      : "");

  return `
    <div class="wall-section" id="wall-section-${escapeHtml(targetId)}">
      <div class="wall-header">
        <h3 class="wall-heading">💬 Family Wall & Notes</h3>
        <div style="display:inline-flex;align-items:center;gap:6px;">
          ${newCount > 0 ? `<span class="wall-new-header-pill">${newCount} new</span>` : ""}
          <span class="wall-count-pill">${notes.length} ${notes.length === 1 ? "note" : "notes"}</span>
        </div>
      </div>
      <div class="wall-list">${listHtml}</div>
      ${viewAllHtml}
      <button type="button" class="btn-primary wall-leave-btn" onclick="openLeaveNoteModal('${safeTargetId}')">✍️ Leave a Note</button>
    </div>
  `;
}

function openLeaveNoteModal(targetMemberId) {
  const target = allMembers.find(m => m.MemberID === targetMemberId);
  if (!target) return;

  const targetLabel = target.Nickname || target.FullName;
  const livingRelatives = allMembers
    .filter(m => !isDeceased(m) && m.MemberID !== target.MemberID)
    .sort((a, b) => (a.Nickname || a.FullName).localeCompare(b.Nickname || b.FullName));

  const fallbackPool = livingRelatives.length
    ? livingRelatives
    : allMembers.filter(m => !isDeceased(m));

  const defaultAuthorId = viewerId && fallbackPool.some(m => m.MemberID === viewerId)
    ? viewerId
    : (fallbackPool[0] ? fallbackPool[0].MemberID : "");

  const optionsHtml = fallbackPool.map(rel => {
    const relTag = getRelationshipLabel(target, rel);
    const displayName = rel.Nickname ? `${rel.FullName} (${rel.Nickname})` : rel.FullName;
    const suffix = relTag && relTag !== "relative" ? ` (${relTag})` : "";
    return `<option value="${escapeHtml(rel.MemberID)}" ${rel.MemberID === defaultAuthorId ? "selected" : ""}>${escapeHtml(displayName + suffix)}</option>`;
  }).join("");

  const safeTargetId = String(target.MemberID).replace(/'/g, "\\'");

  document.getElementById("profile-drawer-content").innerHTML = `
    <button type="button" class="close-drawer" onclick="openProfile('${safeTargetId}')">×</button>
    <h2 style="margin:0 0 14px;">Leave a Note for ${escapeHtml(targetLabel)}</h2>

    <form id="leave-note-form" onsubmit="submitWallNote(event, '${safeTargetId}')">
      <div class="form-group">
        <label for="NoteAuthorSelect">Your Name (Relative) *</label>
        <select id="NoteAuthorSelect" required>
          <option value="">-- Select your name --</option>
          ${optionsHtml}
        </select>
      </div>

      <div class="form-group">
        <label for="NoteAuthorPin">PIN (Required to verify & post) *</label>
        <input
          type="password"
          id="NoteAuthorPin"
          inputmode="numeric"
          pattern="[0-9]{4,8}"
          placeholder="Enter your 4–8 digit PIN"
          value="${escapeHtml(viewerPin || "")}"
          required
          autocomplete="off"
        />
      </div>

      <div class="form-group">
        <label for="NoteMessageInput">Your Message / Memory *</label>
        <textarea
          id="NoteMessageInput"
          class="wall-textarea"
          placeholder="Write a memory, greeting, or note for ${escapeHtml(targetLabel)}..."
          required
        ></textarea>
      </div>

      <div id="note-form-error" style="color:#dc2626; font-size:0.82rem; min-height:18px; margin-bottom:8px;"></div>

      <button type="submit" id="post-note-btn" class="btn-primary wall-leave-btn">Post Note to Family Wall</button>
    </form>
  `;
  document.getElementById("profile-overlay").style.display = "flex";
}

async function submitWallNote(e, targetMemberId) {
  e.preventDefault();
  const authorSelect = document.getElementById("NoteAuthorSelect");
  const pinInput = document.getElementById("NoteAuthorPin");
  const msgInput = document.getElementById("NoteMessageInput");
  const errEl = document.getElementById("note-form-error");
  const btn = document.getElementById("post-note-btn");

  const authorId = (authorSelect?.value || "").trim();
  const enteredPin = (pinInput?.value || "").trim();
  const message = (msgInput?.value || "").trim();

  if (!authorId) {
    if (errEl) errEl.textContent = "Please select your name from the list.";
    return;
  }
  if (!enteredPin || !/^[0-9]{4,8}$/.test(enteredPin)) {
    if (errEl) errEl.textContent = "Please enter your valid 4–8 digit PIN before posting.";
    return;
  }
  if (!message) {
    if (errEl) errEl.textContent = "Please enter a message or note.";
    return;
  }

  const authorMember = allMembers.find(m => m.MemberID === authorId);
  const targetMember = allMembers.find(m => m.MemberID === targetMemberId);
  const authorDisplayName = authorMember ? (authorMember.FullName || authorMember.Nickname || "") : "";
  const relLabel = authorMember && targetMember ? getRelationshipLabel(targetMember, authorMember) : "";
  const formattedRel = relLabel && relLabel !== "relative" ? relLabel : "";

  btn.disabled = true;
  btn.textContent = "Verifying & Posting...";
  if (errEl) errEl.textContent = "";

  try {
    const res = await fetch(CONFIG.APPS_SCRIPT_URL, {
      method: "POST",
      body: JSON.stringify({
        action: "addWallNote",
        TargetMemberID: targetMemberId,
        AuthorMemberID: authorId,
        AuthorName: authorDisplayName,
        FullName: authorDisplayName,
        Nickname: authorMember ? (authorMember.Nickname || "") : "",
        RelationLabel: formattedRel,
        Message: message,
        ProfilePIN: enteredPin,
        isAdmin: Boolean(isAdmin && adminToken),
        adminToken: isAdmin && adminToken ? adminToken : ""
      })
    });
    const result = await res.json();

    if ((result.status === "success" || result.ok) && result.note) {
      allWallNotes.unshift(result.note);
      markMemberNotesAsRead(targetMemberId);
      if (!viewerId) {
        viewerId = authorId;
        localStorage.setItem("family_tree_me_id", viewerId);
      }
      if (viewerId === authorId) {
        viewerPin = enteredPin;
        sessionStorage.setItem("family_tree_me_pin", viewerPin);
      }
      openProfile(targetMemberId);
    } else {
      if (errEl) {
        errEl.textContent = result.message || result.error || "Could not verify PIN or post note.";
      }
    }
  } catch (err) {
    console.error(err);
    if (errEl) errEl.textContent = "Network error while posting note. Please try again.";
  } finally {
    btn.disabled = false;
    btn.textContent = "Post Note to Family Wall";
  }
}

async function deleteWallNote(noteId, targetMemberId) {
  const hasAdminAccess = Boolean(isAdmin && adminToken);
  const confirmed = confirm("Delete this note from the family wall?");
  if (!confirmed) return;

  try {
    const res = await fetch(CONFIG.APPS_SCRIPT_URL, {
      method: "POST",
      body: JSON.stringify({
        action: "deleteWallNote",
        NoteID: noteId,
        ActorMemberID: viewerId,
        ProfilePIN: viewerPin,
        isAdmin: hasAdminAccess,
        adminToken: hasAdminAccess ? adminToken : ""
      })
    });
    const result = await res.json();
    if (result.status === "success" || result.ok) {
      allWallNotes = allWallNotes.filter(n => n.NoteID !== noteId);
      openProfile(targetMemberId);
    } else {
      alert(result.message || "Could not delete note.");
    }
  } catch (err) {
    console.error(err);
    alert("Failed to delete note.");
  }
}

// ==========================================
// 6. STEP WIZARD FORM + CLOUDINARY UPLOAD
// ==========================================
function toggleDeceasedFields(forceState = null) {
  const checkbox = document.getElementById("IsDeceased");
  const wrap = document.getElementById("deceased-details-wrap");
  if (!checkbox || !wrap) return;

  if (typeof forceState === "boolean") {
    checkbox.checked = forceState;
  }
  wrap.style.display = checkbox.checked ? "block" : "none";
}

function showFormStep(step) {
  currentFormStep = Math.min(Math.max(1, step), TOTAL_FORM_STEPS);
  const errEl = document.getElementById("wizard-error");
  if (errEl) errEl.textContent = "";

  document.querySelectorAll("#join-form .form-step").forEach(el => {
    const s = Number(el.getAttribute("data-step"));
    el.style.display = s === currentFormStep ? "block" : "none";
  });

  document.querySelectorAll("#join-form .wizard-step-pill").forEach(pill => {
    const s = Number(pill.getAttribute("data-step-indicator"));
    pill.classList.toggle("active", s === currentFormStep);
    pill.classList.toggle("done", s < currentFormStep);
  });

  const prevBtn = document.getElementById("wizard-prev-btn");
  const nextBtn = document.getElementById("wizard-next-btn");
  const submitBtn = document.getElementById("submit-btn");

  if (prevBtn) prevBtn.style.display = currentFormStep > 1 ? "inline-flex" : "none";
  if (nextBtn) nextBtn.style.display = currentFormStep < TOTAL_FORM_STEPS ? "inline-flex" : "none";
  if (submitBtn) submitBtn.style.display = currentFormStep === TOTAL_FORM_STEPS ? "inline-flex" : "none";
}

function validateFormStep(step) {
  const errEl = document.getElementById("wizard-error");
  const setErr = (msg) => {
    if (errEl) errEl.textContent = msg;
    else alert(msg);
  };

  if (step === 1) {
    const editId = document.getElementById("EditMemberID")?.value;
    const existingMember = editId ? allMembers.find(x => x.MemberID === editId) : null;
    const isRoot = Boolean(existingMember && existingMember.Role === "Root");
    const relVal = document.getElementById("RelatedToID")?.value || "";
    if (!isRoot && !relVal) {
      setErr("Please select a parent or spouse/partner first.");
      return false;
    }
  }

  if (step === 2) {
    const fullName = (document.getElementById("FullName")?.value || "").trim();
    const nickname = (document.getElementById("Nickname")?.value || "").trim();
    if (!fullName && !nickname) {
      setErr("Please enter a Full Name or Nickname.");
      return false;
    }
  }

  if (errEl) errEl.textContent = "";
  return true;
}

function nextFormStep() {
  if (!validateFormStep(currentFormStep)) return;
  showFormStep(currentFormStep + 1);
}

function prevFormStep() {
  showFormStep(currentFormStep - 1);
}

function jumpToFormStep(targetStep) {
  if (targetStep <= currentFormStep) {
    showFormStep(targetStep);
    return;
  }
  for (let s = currentFormStep; s < targetStep; s++) {
    if (!validateFormStep(s)) return;
  }
  showFormStep(targetStep);
}

function populateLineageOptions() {
  const select = document.getElementById("LineageBranch");
  if (!select) return;

  const currentVal = select.value;
  const roots = allMembers.filter(m => m.Role === "Root" || !m.RelatedToID);
  const rootIds = roots.map(r => r.MemberID);
  const gen1Children = allMembers
    .filter(m => m.Role === "Descendant" && rootIds.includes(m.RelatedToID))
    .sort(compareBirthDates);

  const options = ['<option value="">-- Select whose descendant you are --</option>'];
  gen1Children.forEach(child => {
    const label = child.Nickname ? `${child.FullName} (${child.Nickname})` : child.FullName;
    options.push(`<option value="${child.MemberID}">${label}</option>`);
  });
  roots.forEach(r => {
    const label = r.Nickname ? `${r.FullName} (${r.Nickname}) — Root` : `${r.FullName} — Root`;
    options.push(`<option value="${r.MemberID}">${label}</option>`);
  });

  select.innerHTML = options.join("");
  if (currentVal) select.value = currentVal;
}

function onLineageBranchChange() {
  const branchSelect = document.getElementById("LineageBranch");
  const relSelect = document.getElementById("RelatedToID");
  if (!branchSelect || !relSelect || !branchSelect.value) return;

  const branchId = branchSelect.value;
  const branchSpouses = allMembers.filter(m => m.Role === "Spouse" && m.RelatedToID === branchId);
  const parentPool = [branchId, ...branchSpouses.map(s => s.MemberID)];
  const descendantsInBranch = allMembers.filter(
    m => m.Role === "Descendant" && (m.MemberID === branchId || parentPool.includes(m.RelatedToID))
  );

  const validIds = new Set([...parentPool, ...descendantsInBranch.map(d => d.MemberID)]);
  const candidates = allMembers.filter(m => validIds.has(m.MemberID));

  if (candidates.length) {
    relSelect.innerHTML = candidates.map(m =>
      `<option value="${m.MemberID}">${m.FullName} ${m.Nickname ? `(${m.Nickname})` : ''}</option>`
    ).join("");
    if (validIds.has(branchId)) relSelect.value = branchId;
  }
}

function openJoinForm() {
  const form = document.getElementById("join-form");
  if (form) form.reset();
  document.getElementById("EditMemberID").value = "";
  document.getElementById("form-heading").textContent = "Join the Family Tree";
  document.getElementById("form-sub").textContent = "Add yourself or a relative step by step. Sensitive details and PIN are optional.";
  document.getElementById("photo-label").textContent = "Profile Photo (Optional)";
  document.getElementById("submit-btn").textContent = "✓ Save to Family Tree";
  document.getElementById("role-toggle-wrap").style.display = "grid";
  document.getElementById("relation-group").style.display = "block";
  document.getElementById("RelatedToID").required = false;

  const passedField = document.getElementById("PassedDate");
  if (passedField) passedField.value = "";
  const tributeField = document.getElementById("MemorialNote");
  if (tributeField) tributeField.value = "";
  const bioField = document.getElementById("LifeBio");
  if (bioField) bioField.value = "";
  const captionField = document.getElementById("PhotoCaption");
  if (captionField) captionField.value = "";
  toggleDeceasedFields(false);

  const pinGroup = document.getElementById("pin-group");
  const pinInput = document.getElementById("MemberPin");
  const pinLabel = document.querySelector("label[for='MemberPin']");
  if (pinGroup) pinGroup.style.display = "flex";
  if (pinLabel) {
    pinLabel.textContent = "PIN (Optional — 4–8 digits)";
  }
  if (pinInput) {
    pinInput.required = false;
    pinInput.pattern = "[0-9]{4,8}";
    pinInput.placeholder = "Optional PIN";
  }

  setRole("Descendant");
  filterRelativeDropdown("");
  showFormStep(1);
  document.getElementById("form-overlay").style.display = "flex";
}

function openEditForm(memberId) {
  const m = allMembers.find(x => x.MemberID === memberId);
  if (!m) return;

  document.getElementById("profile-overlay").style.display = "none";
  document.getElementById("join-form").reset();

  document.getElementById("EditMemberID").value = m.MemberID;
  document.getElementById("form-heading").textContent = `Edit Profile: ${m.FullName}`;
  document.getElementById("form-sub").textContent = "Update details step by step. Optional fields can be left blank.";
  document.getElementById("photo-label").textContent = "Change Photo (Optional)";
  document.getElementById("submit-btn").textContent = "✓ Save Changes";

  const lineageGroup = document.getElementById("lineage-group");
  const lineageSelect = document.getElementById("LineageBranch");
  if (lineageGroup && lineageSelect) {
    lineageGroup.style.display = "none";
    lineageSelect.required = false;
  }

  if (m.Role === "Root") {
    document.getElementById("role-toggle-wrap").style.display = "none";
    document.getElementById("relation-group").style.display = "none";
    document.getElementById("RelatedToID").required = false;
  } else {
    document.getElementById("role-toggle-wrap").style.display = "grid";
    document.getElementById("relation-group").style.display = "block";
    document.getElementById("RelatedToID").required = false;
    setRole(m.Role || "Descendant");
    filterRelativeDropdown("", m.MemberID);
    document.getElementById("RelatedToID").value = m.RelatedToID;
  }

  document.getElementById("FullName").value = m.FullName || "";
  document.getElementById("Nickname").value = m.Nickname || "";
  document.getElementById("Gender").value = m.Gender || "Male";
  document.getElementById("BirthDate").value = formatBirthDate(m.BirthDate);
  document.getElementById("Occupation").value = m.Occupation || "";
  document.getElementById("Hobbies").value = m.Hobbies || "";
  document.getElementById("Sports").value = m.Sports || "";
  document.getElementById("Phone").value = m.Phone || "";
  document.getElementById("City").value = m.City || "";
  document.getElementById("Email").value = m.Email || "";

  const memberDeceased = isDeceased(m);
  const passedField = document.getElementById("PassedDate");
  if (passedField) passedField.value = formatBirthDate(getPassedDateRaw(m));
  const tributeField = document.getElementById("MemorialNote");
  if (tributeField) tributeField.value = m.MemorialNote || "";
  const bioField = document.getElementById("LifeBio");
  if (bioField) bioField.value = m.LifeBio || "";
  const captionField = document.getElementById("PhotoCaption");
  if (captionField) captionField.value = m.PhotoCaption || "";
  toggleDeceasedFields(memberDeceased);

  const pinGroup = document.getElementById("pin-group");
  const pinField = document.getElementById("MemberPin");
  const pinLabel = document.querySelector("label[for='MemberPin']");
  if (pinGroup) pinGroup.style.display = "flex";
  if (pinLabel) {
    pinLabel.textContent = "PIN (Optional — 4–8 digits)";
  }
  if (pinField) {
    pinField.required = false;
    pinField.value = getMemberPin(m);
  }

  let socials = {};
  try { socials = JSON.parse(m.Socials || "{}"); } catch (e) {}
  document.getElementById("SocialFB").value = socials.fb || "";
  document.getElementById("SocialIG").value = socials.ig || "";

  showFormStep(1);
  document.getElementById("form-overlay").style.display = "flex";
}

function setRole(role) {
  selectedRole = role;
  const isSpouse = role === "Spouse";
  const isEdit = Boolean(document.getElementById("EditMemberID")?.value);

  document.getElementById("btn-role-child").classList.toggle("active", !isSpouse);
  document.getElementById("btn-role-spouse").classList.toggle("active", isSpouse);

  const lineageGroup = document.getElementById("lineage-group");
  const lineageSelect = document.getElementById("LineageBranch");
  if (lineageGroup && lineageSelect) {
    lineageGroup.style.display = !isEdit && !isSpouse ? "flex" : "none";
    lineageSelect.required = false;
    if (isSpouse) {
      lineageSelect.value = "";
    }
  }

  document.getElementById("relation-label").textContent = isSpouse
    ? "Who is your Spouse / Partner in this family? *"
    : "Who is your Parent in this family? *";
}

function filterRelativeDropdown(query, excludeId = "") {
  const select = document.getElementById("RelatedToID");
  const currentVal = select.value;
  const q = query.toLowerCase();
  const filtered = allMembers.filter(m =>
    m.MemberID !== excludeId &&
    (m.FullName.toLowerCase().includes(q) || (m.Nickname || "").toLowerCase().includes(q))
  );
  select.innerHTML = filtered.map(m =>
    `<option value="${m.MemberID}">${m.FullName} ${m.Nickname ? `(${m.Nickname})` : ''}</option>`
  ).join("");
  if (currentVal && filtered.some(m => m.MemberID === currentVal)) {
    select.value = currentVal;
  }
}

function populateFormHelpers() {
  // Suggestion chips removed per request
}

function appendTag(inputId, val) {
  const input = document.getElementById(inputId);
  const existing = input.value.split(",").map(s => s.trim()).filter(Boolean);
  if (!existing.some(e => e.toLowerCase() === val.toLowerCase())) {
    existing.push(val);
    input.value = existing.join(", ");
  }
}

async function uploadToCloudinary(file) {
  if (!file || CONFIG.CLOUDINARY_CLOUD_NAME === "YOUR_CLOUDINARY_CLOUD_NAME") return "";
  const formData = new FormData();
  formData.append("file", file);
  formData.append("upload_preset", CONFIG.CLOUDINARY_UPLOAD_PRESET);

  const res = await fetch(`https://api.cloudinary.com/v1_1/${CONFIG.CLOUDINARY_CLOUD_NAME}/image/upload`, {
    method: "POST",
    body: formData
  });
  const data = await res.json();
  return data.secure_url || "";
}


function getSecondaryDescendantCenterId(memberId, fallbackRelatedId = "") {
  const member = allMembers.find(m => m.MemberID === memberId);
  const startId = (member && member.RelatedToID) || fallbackRelatedId || "";
  if (!startId) return memberId;

  const chain = [];
  let curr = allMembers.find(m => m.MemberID === startId);
  const guard = new Set();

  while (curr && !guard.has(curr.MemberID)) {
    guard.add(curr.MemberID);
    chain.unshift(curr);
    if (curr.Role === "Spouse" && curr.RelatedToID) {
      curr = allMembers.find(m => m.MemberID === curr.RelatedToID);
    } else if (curr.Role === "Descendant" && curr.RelatedToID) {
      curr = allMembers.find(m => m.MemberID === curr.RelatedToID);
    } else {
      break;
    }
  }

  if (chain.length >= 2) {
    return chain[1].MemberID;
  }
  return startId || memberId;
}

async function submitMember(e) {
  e.preventDefault();
  if (!validateFormStep(1) || !validateFormStep(2)) return;

  const btn = document.getElementById("submit-btn");
  const editId = document.getElementById("EditMemberID").value;
  const isEdit = Boolean(editId);

  const fullName = document.getElementById("FullName").value.trim();
  const nickname = document.getElementById("Nickname").value.trim();
  if (!fullName && !nickname) {
    alert("Please enter a Full Name or Nickname before saving.");
    showFormStep(2);
    return;
  }

  const pinInput = document.getElementById("MemberPin");
  const enteredPin = pinInput ? pinInput.value.trim() : "";
  if (enteredPin && !/^[0-9]{4,8}$/.test(enteredPin)) {
    alert("PIN must be 4–8 digits (or leave it blank to skip).");
    showFormStep(3);
    return;
  }

  btn.disabled = true;
  btn.textContent = isEdit ? "Updating..." : "Saving...";

  await new Promise(resolve => requestAnimationFrame(resolve));

  try {
    const fileInput = document.getElementById("PhotoFile");
    const photoUrl = fileInput.files && fileInput.files[0] ? await uploadToCloudinary(fileInput.files[0]) : "";
    const existingMember = isEdit ? allMembers.find(x => x.MemberID === editId) : null;
    const lineageInput = document.getElementById("LineageBranch");
    const deceasedCheckbox = document.getElementById("IsDeceased");
    const passedInput = document.getElementById("PassedDate");
    const tributeInput = document.getElementById("MemorialNote");
    const bioInput = document.getElementById("LifeBio");
    const captionInput = document.getElementById("PhotoCaption");

    const passedRaw = passedInput ? passedInput.value.trim() : "";
    const passedFormatted = passedRaw ? formatBirthDate(passedRaw) : "";
    const memberIsDeceased = Boolean(
      (deceasedCheckbox && deceasedCheckbox.checked) ||
      passedFormatted ||
      (!deceasedCheckbox && !passedInput && existingMember && isDeceased(existingMember))
    );

    const hasAdminAccess = Boolean(isAdmin && adminToken);
    const payload = {
      action: isEdit ? "update" : "create",
      MemberID: editId,
      ActorMemberID: viewerId,
      ProfilePIN: isEdit ? (hasAdminAccess ? "" : viewerPin) : enteredPin,
      isAdmin: hasAdminAccess,
      adminToken: hasAdminAccess ? adminToken : "",
      Role: isEdit && existingMember && existingMember.Role === "Root" ? "Root" : selectedRole,
      RelatedToID: isEdit && existingMember && existingMember.Role === "Root" ? "" : document.getElementById("RelatedToID").value,
      LineageBranch: selectedRole === "Descendant" && lineageInput ? lineageInput.value : "",
      FullName: fullName || nickname,
      Nickname: nickname,
      Gender: document.getElementById("Gender").value,
      BirthDate: formatBirthDate(document.getElementById("BirthDate").value),
      PassedDate: memberIsDeceased ? passedFormatted : "",
      IsDeceased: memberIsDeceased,
      MemorialNote: memberIsDeceased && tributeInput ? tributeInput.value.trim() : "",
      LifeBio: memberIsDeceased && bioInput ? bioInput.value.trim() : "",
      PhotoCaption: memberIsDeceased && captionInput ? captionInput.value.trim() : "",
      PhotoURL: photoUrl,
      Occupation: document.getElementById("Occupation").value.trim(),
      Hobbies: document.getElementById("Hobbies").value.trim(),
      Sports: document.getElementById("Sports").value.trim(),
      Phone: document.getElementById("Phone").value.trim(),
      Email: document.getElementById("Email").value.trim(),
      City: document.getElementById("City").value.trim(),
      Pin: isEdit ? (enteredPin || getMemberPin(existingMember)) : enteredPin,
      Socials: {
        fb: document.getElementById("SocialFB").value.trim(),
        ig: document.getElementById("SocialIG").value.trim()
      }
    };

    const res = await fetch(CONFIG.APPS_SCRIPT_URL, {
      method: "POST",
      body: JSON.stringify(payload)
    });
    const result = await res.json();

    if (result.status === "success" || result.ok) {
      const hasAdminSession = Boolean(isAdmin && adminToken);
      if (!hasAdminSession) {
        if (!isEdit && !memberIsDeceased) {
          viewerId = result.memberId;
          localStorage.setItem("family_tree_me_id", viewerId);
          if (enteredPin) {
            viewerPin = enteredPin;
            sessionStorage.setItem("family_tree_me_pin", viewerPin);
          }
        } else if (isEdit && enteredPin && !memberIsDeceased) {
          viewerPin = enteredPin;
          sessionStorage.setItem("family_tree_me_pin", viewerPin);
        }
      }
      document.getElementById("join-form").reset();
      toggleDeceasedFields(false);
      document.getElementById("form-overlay").style.display = "none";
      await fetchMembers();

      if (!isEdit) {
        pushFamilyNotification({ type: "member", title: "New Family Member Joined", message: `${payload.FullName || payload.Nickname} joined PRIMOBER.`, targetMemberId: result.memberId || "" });
        const createdMember = allMembers.find(m => m.MemberID === result.memberId) || {
          FullName: payload.FullName,
          Nickname: payload.Nickname,
          RelatedToID: payload.RelatedToID
        };
        const secondaryDescendantId = getSecondaryDescendantCenterId(result.memberId, payload.RelatedToID);
        if (secondaryDescendantId) {
          expandAncestorsForMember(secondaryDescendantId);
          renderTree();
          focusMember(secondaryDescendantId, false);
        } else {
          focusMember(result.memberId, false);
        }
        showWelcomeBanner(createdMember);
      } else {
        focusMember(result.memberId, true);
      }
    } else {
      alert("Error: " + (result.message || result.error || "Could not save member."));
    }
  } catch (err) {
    console.error(err);
    alert("Submission failed. Please try again.");
  } finally {
    btn.disabled = false;
    btn.textContent = isEdit ? "✓ Save Changes" : "✓ Save to Family Tree";
  }
}

// ==========================================
// 7. SEARCH, ZOOM & QR MODAL
// ==========================================
function handleSearch(query) {
  const box = document.getElementById("search-results");
  if (!box) return;
  const q = String(query || "").trim().toLowerCase();
  if (!q) {
    box.innerHTML = "";
    box.style.display = "none";
    return;
  }

  const matches = allMembers.filter(m => {
    const fields = [
      m.FullName,
      m.Nickname,
      m.Role,
      m.Occupation,
      m.Hobbies,
      m.Sports,
      m.City,
      m.MemorialNote,
      m.LifeBio
    ];
    return fields.some(field => String(field || "").toLowerCase().includes(q));
  });

  box.innerHTML = matches.length
    ? matches.slice(0, 12).map(m => {
        const deceasedTag = isDeceased(m)
          ? ` <span style="color:var(--muted); font-size:0.74rem; font-style:italic;">🕊️ ${escapeHtml(formatLifespanBadge(m))}</span>`
          : "";
        const subMeta = [m.Nickname ? `“${m.Nickname}”` : "", m.Occupation || "", m.City || ""]
          .filter(Boolean)
          .join(" • ");
        const safeId = String(m.MemberID || "").replace(/'/g, "\'");
        return `<div class="search-item" onclick="selectSearch('${safeId}')">
          <div><strong>${escapeHtml(m.FullName || "")}</strong>${deceasedTag}</div>
          ${subMeta ? `<div style="color:var(--muted); font-size:0.76rem; margin-top:2px;">${escapeHtml(subMeta)}</div>` : ""}
        </div>`;
      }).join("")
    : `<div class="search-item" style="color:var(--muted); cursor:default;">No matching family members found</div>`;

  box.style.display = "block";
}

function selectSearch(id) {
  const box = document.getElementById("search-results");
  const input = document.getElementById("search-input");
  if (box) box.style.display = "none";
  if (input) input.value = "";
  if (id) {
    focusMember(id, true);
  }
}

function applyZoom() {
  const canvas = document.getElementById("tree-canvas");
  if (canvas) canvas.style.transform = `scale(${currentZoom})`;
}

function adjustZoom(delta) {
  currentZoom = Math.min(Math.max(0.45, Number((currentZoom + delta).toFixed(2))), 1.6);
  applyZoom();
}

function resetZoom() {
  currentZoom = 1;
  applyZoom();
}

function renderStyledQr(box, text, darkColor) {
  if (!box) return;
  box.innerHTML = "";
  if (typeof QRCode !== "undefined") {
    new QRCode(box, {
      text: text,
      width: 176,
      height: 176,
      colorDark: darkColor || "#1f3d28",
      colorLight: "#ffffff",
      correctLevel: QRCode.CorrectLevel.H
    });
  }
}

function openQrModal() {
  const siteUrl = `${window.location.origin}${window.location.pathname}`;
  const joinUrl = `${siteUrl}?action=join`;

  renderStyledQr(document.getElementById("qrcode-site-box"), siteUrl, "#1f3d28");
  renderStyledQr(document.getElementById("qrcode-box"), joinUrl, "#2b543b");

  const siteCaption = document.getElementById("qr-site-url");
  const joinCaption = document.getElementById("qr-join-url");
  if (siteCaption) siteCaption.textContent = siteUrl;
  if (joinCaption) joinCaption.textContent = joinUrl;

  document.getElementById("qr-overlay").style.display = "flex";
}

function copyPrimoberUrl(kind, btnEl) {
  const siteUrl = `${window.location.origin}${window.location.pathname}`;
  const targetUrl = kind === "join" ? `${siteUrl}?action=join` : siteUrl;
  const prevLabel = btnEl ? btnEl.textContent : "";
  const showCopied = () => {
    if (!btnEl) return;
    btnEl.textContent = "Copied!";
    setTimeout(() => { btnEl.textContent = prevLabel || "Copy Link"; }, 1600);
  };
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(targetUrl).then(showCopied).catch(showCopied);
  } else {
    showCopied();
  }
}

function downloadQrPng(boxId, filename) {
  const box = document.getElementById(boxId);
  if (!box) return;
  const canvas = box.querySelector("canvas");
  const img = box.querySelector("img");
  let dataUrl = "";
  if (canvas && typeof canvas.toDataURL === "function") {
    dataUrl = canvas.toDataURL("image/png");
  } else if (img && img.src) {
    dataUrl = img.src;
  }
  if (!dataUrl) return;
  const link = document.createElement("a");
  link.href = dataUrl;
  link.download = filename || "primober-qr.png";
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}
function closeOverlay(e, id) {
  if (e.target.id === id) document.getElementById(id).style.display = "none";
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

function getSpousesOf(person) {
  if (!person) return [];
  if (person.Role === "Spouse" && person.RelatedToID) {
    const primary = allMembers.find(m => m.MemberID === person.RelatedToID);
    const coSpouses = allMembers.filter(
      m => m.Role === "Spouse" && m.RelatedToID === person.RelatedToID && m.MemberID !== person.MemberID
    );
    return [primary, ...coSpouses].filter(Boolean);
  }
  return allMembers.filter(m => m.Role === "Spouse" && m.RelatedToID === person.MemberID);
}

function getParentsOf(person) {
  if (!person) return [];
  if (person.Role === "Descendant" && person.RelatedToID) {
    const anchor = allMembers.find(m => m.MemberID === person.RelatedToID);
    if (!anchor) return [];
    const anchorSpouses = getSpousesOf(anchor);
    return [anchor, ...anchorSpouses];
  }
  if (person.Role === "Spouse" && person.RelatedToID) {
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
      const siblings = getDirectChildrenOf(gp);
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
    if (m.Role === "Spouse") return;
    const children = getDirectChildrenOf(m);
    if (!children.length) return;

    const spouses = getSpousesOf(m);
    const groupKey = [m.MemberID, ...spouses.map(s => s.MemberID)].sort().join("|");
    if (seenParentGroups.has(groupKey)) return;
    seenParentGroups.add(groupKey);

    const coupleLabel = formatCoupleDisplay(m);
    const isRoot = m.Role === "Root" || !m.RelatedToID;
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
    if (m.Role !== "Descendant" || !m.RelatedToID) return;
    const parentAnchor = allMembers.find(p => p.MemberID === m.RelatedToID);
    if (!parentAnchor) return;

    const siblings = getDirectChildrenOf(parentAnchor);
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
    if (parent.Role === "Spouse") return;
    const spouses = getSpousesOf(parent);
    const groupKey = [parent.MemberID, ...spouses.map(s => s.MemberID)].sort().join("|");
    if (seenParentGroups.has(groupKey)) return;
    seenParentGroups.add(groupKey);

    const siblings = getDirectChildrenOf(parent).filter(s => getBirthYear(s.BirthDate) !== null);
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

  if (member.Role === "Root") {
    clues.push({ label: "Generation", value: "Family Root / Elder" });
  } else if (member.Role === "Spouse") {
    clues.push({ label: "Tree Role", value: "Married / Partner in the clan" });
  } else if (member.Role === "Descendant") {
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
      <div>
        <h2 style="margin:0;">🏆 Trivia Complete!</h2>
        <div class="modal-sub" style="margin:2px 0 0;">You finished all ${totalPlayed} non-repeating questions</div>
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

  if (nextQ.mode === "birth-year") {
    gameState.currentTarget = {
      ...nextQ.target,
      _gameMode: "birth-year",
      _correctBirthYear: nextQ.birthYear
    };
    gameState.options = nextQ.options;

    container.innerHTML = `
      <div class="game-header">
        <div>
          <h2 style="margin:0;">${nextQ.title}</h2>
          <div class="modal-sub" style="margin:2px 0 0;">${roundLabel} • ${escapeHtml(nextQ.prompt)}</div>
        </div>
        <div class="game-stats">
          <span class="game-pill">⭐ ${gameState.score} pts</span>
          <span class="game-pill">🔥 ${gameState.streak}</span>
        </div>
      </div>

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
      <div class="game-header">
        <div>
          <h2 style="margin:0;">${nextQ.title}</h2>
          <div class="modal-sub" style="margin:2px 0 0;">${roundLabel} • ${escapeHtml(nextQ.prompt)}</div>
        </div>
        <div class="game-stats">
          <span class="game-pill">⭐ ${gameState.score} pts</span>
          <span class="game-pill">🔥 ${gameState.streak}</span>
        </div>
      </div>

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
      <div class="game-header">
        <div>
          <h2 style="margin:0;">🎮 Sibling Year Gap</h2>
          <div class="modal-sub" style="margin:2px 0 0;">${roundLabel} • ${escapeHtml(nextQ.prompt)}</div>
        </div>
        <div class="game-stats">
          <span class="game-pill">⭐ ${gameState.score} pts</span>
          <span class="game-pill">🔥 ${gameState.streak}</span>
        </div>
      </div>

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
      <div class="game-header">
        <div>
          <h2 style="margin:0;">🎮 Children Count</h2>
          <div class="modal-sub" style="margin:2px 0 0;">${roundLabel} • ${escapeHtml(nextQ.prompt)}</div>
        </div>
        <div class="game-stats">
          <span class="game-pill">⭐ ${gameState.score} pts</span>
          <span class="game-pill">🔥 ${gameState.streak}</span>
        </div>
      </div>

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
      <div class="game-header">
        <div>
          <h2 style="margin:0;">🎮 Birth Order</h2>
          <div class="modal-sub" style="margin:2px 0 0;">${roundLabel} • ${escapeHtml(nextQ.prompt)}</div>
        </div>
        <div class="game-stats">
          <span class="game-pill">⭐ ${gameState.score} pts</span>
          <span class="game-pill">🔥 ${gameState.streak}</span>
        </div>
      </div>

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
    <div class="game-header">
      <div>
        <h2 style="margin:0;">🎮 Guess the Relative</h2>
        <div class="modal-sub" style="margin:2px 0 0;">${roundLabel} • Pick who matches the clues</div>
      </div>
      <div class="game-stats">
        <span class="game-pill">⭐ ${gameState.score} pts</span>
        <span class="game-pill">🔥 ${gameState.streak}</span>
      </div>
    </div>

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
  if (mode === "birth-year") correctOptionId = `yr-${target._correctBirthYear}`;
  if (mode === "sibling-gap") correctOptionId = `gap-${target._correctGap}`;
  if (mode === "children-count") correctOptionId = `count-${target._correctCount}`;
  if (mode === "birth-order") correctOptionId = target._correctOptionId;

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

    if (mode === "age") {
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
  focusMember(memberId, true);
}

let lightboxPlaylist = [];
let lightboxCurrentIndex = -1;

function buildGalleryLightboxPlaylist(activeUrl = "") {
  const list = [];
  const seen = new Set();
  const evt = (typeof galleryEvents !== "undefined")
    ? (galleryEvents.find(x => x.id === activeGalleryEventId) || galleryEvents[0])
    : null;
  const sourceItems = (evt && Array.isArray(evt.media) && evt.media.length)
    ? evt.media
    : (typeof getAllGalleryMediaFlat === "function" ? getAllGalleryMediaFlat() : []);

  sourceItems.forEach(item => {
    if (!item || !item.url || seen.has(item.url)) return;
    seen.add(item.url);
    list.push({
      url: item.url,
      mediaType: item.mediaType === "video" ? "video" : "image",
      caption: item.caption || evt?.title || "Family Memory",
      contributor: item.contributor || ""
    });
  });

  if (activeUrl && !seen.has(activeUrl)) {
    const isVid = /\.(mp4|webm|mov|m4v)(\?|$)/i.test(activeUrl);
    list.unshift({ url: activeUrl, mediaType: isVid ? "video" : "image", caption: "Family Memory", contributor: "" });
  }
  return list;
}

function closePhotoLightbox() {
  const box = document.getElementById("photo-lightbox");
  if (!box) return;
  const vid = box.querySelector("video");
  if (vid) {
    try { vid.pause(); } catch (_) {}
  }
  box.style.display = "none";
}

function stepPhotoLightbox(delta, event) {
  if (event) event.stopPropagation();
  if (!lightboxPlaylist.length) return;
  const len = lightboxPlaylist.length;
  lightboxCurrentIndex = (lightboxCurrentIndex + delta + len) % len;
  renderPhotoLightboxSlide();
}

function renderPhotoLightboxSlide() {
  const box = document.getElementById("photo-lightbox");
  if (!box || !lightboxPlaylist.length) return;
  const item = lightboxPlaylist[lightboxCurrentIndex] || lightboxPlaylist[0];
  const hasMultiple = lightboxPlaylist.length > 1;
  const captionParts = [item.caption, item.contributor ? `Shared by ${item.contributor}` : ""].filter(Boolean);
  const captionLine = captionParts.join(" • ");

  const mediaEl = item.mediaType === "video"
    ? `<video src="${escapeHtml(item.url)}" class="photo-lightbox-video" controls autoplay playsinline onclick="event.stopPropagation();"></video>`
    : `<img src="${escapeHtml(item.url)}" class="photo-lightbox-img" alt="${escapeHtml(item.caption || "Family Photo")}" onclick="event.stopPropagation();" />`;

  box.innerHTML = `
    <button type="button" class="lightbox-close-btn" onclick="closePhotoLightbox()" aria-label="Close viewer">✕</button>
    ${hasMultiple ? `<button type="button" class="lightbox-nav-btn is-prev" onclick="stepPhotoLightbox(-1, event)" aria-label="Previous media">‹</button>` : ""}
    <div class="lightbox-stage" onclick="closePhotoLightbox()">
      ${mediaEl}
      <div class="lightbox-footer" onclick="event.stopPropagation();">
        ${captionLine ? `<div class="photo-lightbox-caption">${escapeHtml(captionLine)}</div>` : ""}
        ${hasMultiple ? `<div class="lightbox-counter">${lightboxCurrentIndex + 1} / ${lightboxPlaylist.length}</div>` : ""}
      </div>
    </div>
    ${hasMultiple ? `<button type="button" class="lightbox-nav-btn is-next" onclick="stepPhotoLightbox(1, event)" aria-label="Next media">›</button>` : ""}
  `;
}

function openPhotoLightbox(photoUrl, captionText) {
  if (!photoUrl) return;
  let box = document.getElementById("photo-lightbox");
  if (!box) {
    box = document.createElement("div");
    box.id = "photo-lightbox";
    box.className = "photo-lightbox-overlay";
    box.onclick = () => closePhotoLightbox();
    document.body.appendChild(box);
  }

  lightboxPlaylist = buildGalleryLightboxPlaylist(photoUrl);
  const foundIdx = lightboxPlaylist.findIndex(x => x.url === photoUrl);
  lightboxCurrentIndex = foundIdx >= 0 ? foundIdx : 0;
  if (captionText && lightboxPlaylist[lightboxCurrentIndex] && !lightboxPlaylist[lightboxCurrentIndex].caption) {
    lightboxPlaylist[lightboxCurrentIndex].caption = captionText;
  }

  renderPhotoLightboxSlide();
  box.style.display = "flex";
}

if (!window.__primoberLightboxKeyBound) {
  window.__primoberLightboxKeyBound = true;
  document.addEventListener("keydown", (e) => {
    const box = document.getElementById("photo-lightbox");
    if (!box || box.style.display === "none" || !box.style.display) return;
    if (e.key === "ArrowLeft") stepPhotoLightbox(-1, e);
    else if (e.key === "ArrowRight") stepPhotoLightbox(1, e);
    else if (e.key === "Escape") closePhotoLightbox();
  });
}


// ==========================================
// GALLERY EVENTS, MEDIA CONTRIBUTIONS & NOTIFICATIONS
// ==========================================
const GALLERY_STORAGE_KEY = "primober_gallery_v1";
const NOTIF_STORAGE_KEY = "primober_notifications_v1";
const NOTIF_READ_KEY = "primober_notifications_read_v1";

let galleryEvents = [];
let activeGalleryEventId = "";
let familyNotifications = [];
let readNotificationIds = new Set();

function loadGalleryState() {
  try {
    const raw = localStorage.getItem(GALLERY_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    if (parsed && Array.isArray(parsed.events) && parsed.events.length) {
      galleryEvents = parsed.events;
    } else {
      galleryEvents = [];
    }
  } catch (e) {
    galleryEvents = [];
  }
  prunePrimoberGatheringsEvent();
      if (!activeGalleryEventId && galleryEvents.length) {
    activeGalleryEventId = galleryEvents[0].id;
  }
}

function saveGalleryState() {
  try {
    localStorage.setItem(GALLERY_STORAGE_KEY, JSON.stringify({ events: galleryEvents }));
  } catch (e) {}
}

function loadNotificationsState() {
  try {
    const rawRead = localStorage.getItem(NOTIF_READ_KEY);
    readNotificationIds = new Set(rawRead ? JSON.parse(rawRead) : []);
  } catch (e) {
    readNotificationIds = new Set();
  }
  try {
    const raw = localStorage.getItem(NOTIF_STORAGE_KEY);
    const list = raw ? JSON.parse(raw) : [];
    familyNotifications = Array.isArray(list) ? list : [];
  } catch (e) {
    familyNotifications = [];
  }
  renderNotificationBadge();
}

function saveNotificationsState() {
  try {
    localStorage.setItem(NOTIF_STORAGE_KEY, JSON.stringify(familyNotifications.slice(0, 80)));
    localStorage.setItem(NOTIF_READ_KEY, JSON.stringify(Array.from(readNotificationIds)));
  } catch (e) {}
  renderNotificationBadge();
}

function pushFamilyNotification({ type, title, message, targetEventId = "", targetMemberId = "" }) {
  const item = {
    id: "notif-" + Date.now() + "-" + Math.random().toString(36).slice(2, 7),
    type: type || "activity",
    title: String(title || "Family Update").trim(),
    message: String(message || "").trim(),
    createdAt: new Date().toISOString(),
    targetEventId,
    targetMemberId
  };
  familyNotifications.unshift(item);
  saveNotificationsState();

  if (typeof CONFIG !== "undefined" && CONFIG.APPS_SCRIPT_URL) {
    fetch(CONFIG.APPS_SCRIPT_URL, {
      method: "POST",
      body: JSON.stringify({ action: "addNotification", notification: item })
    }).catch(() => {});
  }
}

function renderNotificationBadge() {
  const badge = document.getElementById("notif-badge");
  if (!badge) return;
  const unread = familyNotifications.filter(n => !readNotificationIds.has(n.id)).length;
  if (unread > 0) {
    badge.textContent = unread > 99 ? "99+" : String(unread);
    badge.style.display = "inline-flex";
  } else {
    badge.style.display = "none";
  }
}

function toggleNotificationDrawer() {
  const overlay = document.getElementById("notif-overlay");
  if (!overlay) return;
  if (overlay.style.display === "flex") {
    closeNotificationDrawer();
  } else {
    renderNotificationList();
    overlay.style.display = "flex";
  }
}

function closeNotificationDrawer() {
  const overlay = document.getElementById("notif-overlay");
  if (overlay) overlay.style.display = "none";
}

function markAllNotificationsRead() {
  familyNotifications.forEach(n => readNotificationIds.add(n.id));
  saveNotificationsState();
  renderNotificationList();
}

function handleNotificationClick(notifId) {
  readNotificationIds.add(notifId);
  saveNotificationsState();
  const notif = familyNotifications.find(n => n.id === notifId);
  closeNotificationDrawer();
  if (!notif) return;
  if (notif.targetEventId) {
    activeGalleryEventId = notif.targetEventId;
    openGalleryModal();
  } else if (notif.targetMemberId && typeof openProfile === "function") {
    openProfile(notif.targetMemberId);
  }
}

function renderNotificationList() {
  const listEl = document.getElementById("notif-list");
  if (!listEl) return;
  if (!familyNotifications.length) {
    listEl.innerHTML = `<div class="notif-empty">No notifications yet. New members, gallery events, and photo/video uploads will appear here.</div>`;
    return;
  }
  listEl.innerHTML = familyNotifications.map(n => {
    const isUnread = !readNotificationIds.has(n.id);
    const icon = n.type === "member" ? "🌱" : (n.type === "event" ? "📅" : "🖼️");
    const timeLabel = n.createdAt ? new Date(n.createdAt).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "";
    return `
      <div class="notif-item ${isUnread ? "is-unread" : ""}" onclick="handleNotificationClick('${escapeHtml(n.id)}')">
        <div class="notif-icon">${icon}</div>
        <div class="notif-body">
          <div class="notif-title">${escapeHtml(n.title)}</div>
          <div class="notif-msg">${escapeHtml(n.message)}</div>
          <div class="notif-time">${escapeHtml(timeLabel)}</div>
        </div>
      </div>
    `;
  }).join("");
}

function openGalleryModal() {
  loadGalleryState();
  const overlay = document.getElementById("gallery-overlay");
  if (!overlay) return;
  const viewer = (typeof allMembers !== "undefined" && typeof viewerId !== "undefined")
    ? allMembers.find(m => m.MemberID === viewerId)
    : null;
  const contribInput = document.getElementById("GalleryContributor");
  if (contribInput && viewer && !contribInput.value) {
    contribInput.value = viewer.Nickname || viewer.FullName || "";
  }
  renderGalleryEventsBar();
  renderGalleryMediaGrid();
  overlay.style.display = "flex";
}

function closeGalleryModal() {
  const overlay = document.getElementById("gallery-overlay");
  if (overlay) overlay.style.display = "none";
}

function toggleCreateEventForm(forceState) {
  const form = document.getElementById("create-event-form");
  if (!form) return;
  const show = typeof forceState === "boolean" ? forceState : form.style.display === "none";
  form.style.display = show ? "block" : "none";
  if (show) {
    const dateInput = document.getElementById("EventDate");
    if (dateInput && !dateInput.value) {
      dateInput.value = new Date().toISOString().slice(0, 10);
    }
  }
}

function createGalleryEvent(e) {
  e.preventDefault();
  const title = (document.getElementById("EventTitle")?.value || "").trim();
  if (!title) return;
  const date = (document.getElementById("EventDate")?.value || "").trim();
  const description = (document.getElementById("EventDesc")?.value || "").trim();
  const newEvt = {
    id: "evt-" + Date.now(),
    title,
    date,
    description,
    media: []
  };
  galleryEvents.unshift(newEvt);
  activeGalleryEventId = newEvt.id;
  saveGalleryState();
  if (typeof CONFIG !== "undefined" && CONFIG.APPS_SCRIPT_URL) {
    postWithRetry({ action: "createGalleryEvent", event: newEvt });
  }
  document.getElementById("create-event-form")?.reset();
  toggleCreateEventForm(false);
  renderGalleryEventsBar();
  renderGalleryMediaGrid();

  pushFamilyNotification({
    type: "event",
    title: "New Gallery Event",
    message: `"${title}"${date ? ` (${date})` : ""} was created. Add photos and videos!`,
    targetEventId: newEvt.id
  });
}

function selectGalleryEvent(eventId) {
  activeGalleryEventId = eventId;
  renderGalleryEventsBar();
  renderGalleryMediaGrid();
}

function renderGalleryEventsBar() {
  const bar = document.getElementById("gallery-events-bar");
  if (!bar) return;
  bar.innerHTML = galleryEvents.map(evt => {
    const active = evt.id === activeGalleryEventId;
    const count = Array.isArray(evt.media) ? evt.media.length : 0;
    return `
      <button type="button" class="gallery-event-pill ${active ? "active" : ""}" onclick="selectGalleryEvent('${escapeHtml(evt.id)}')">
        <span>${escapeHtml(evt.title)}</span>
        <span class="gallery-event-count">${count}</span>
      </button>
    `;
  }).join("");
}

async function uploadGalleryFileToCloudinary(file) {
  const isVideo = file.type && file.type.startsWith("video/");
  const resourceType = isVideo ? "video" : "image";
  if (typeof CONFIG !== "undefined" && CONFIG.CLOUDINARY_CLOUD_NAME && CONFIG.CLOUDINARY_UPLOAD_PRESET) {
    try {
      const formData = new FormData();
      formData.append("file", file);
      formData.append("upload_preset", CONFIG.CLOUDINARY_UPLOAD_PRESET);
      const res = await fetch(`https://api.cloudinary.com/v1_1/${CONFIG.CLOUDINARY_CLOUD_NAME}/${resourceType}/upload`, {
        method: "POST",
        body: formData
      });
      const data = await res.json();
      if (data && data.secure_url) {
        return { url: data.secure_url, mediaType: isVideo ? "video" : "image" };
      }
    } catch (err) {
      console.warn("Cloudinary gallery upload fallback:", err);
    }
  }
  const objectUrl = URL.createObjectURL(file);
  return { url: objectUrl, mediaType: isVideo ? "video" : "image" };
}

async function submitGalleryMedia(e) {
  e.preventDefault();
  const fileInput = document.getElementById("GalleryFile");
  const files = fileInput && fileInput.files ? Array.from(fileInput.files) : [];
  if (!files.length) return;

  const evt = galleryEvents.find(x => x.id === activeGalleryEventId) || galleryEvents[0];
  if (!evt) return;

  const btn = document.getElementById("gallery-upload-btn");
  const statusEl = document.getElementById("gallery-upload-status");
  const contributor = (document.getElementById("GalleryContributor")?.value || "").trim() || "Family Member";
  const caption = (document.getElementById("GalleryCaption")?.value || "").trim();

  if (btn) btn.disabled = true;
  evt.media = Array.isArray(evt.media) ? evt.media : [];

  let uploadedCount = 0;
  let videoCount = 0;

  try {
    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      if (statusEl) statusEl.textContent = `Uploading ${i + 1} of ${files.length}...`;

      const uploaded = await uploadGalleryFileToCloudinary(file);
      const mediaItem = {
        id: "media-" + Date.now() + "-" + i,
        url: uploaded.url,
        mediaType: uploaded.mediaType,
        caption,
        contributor,
        createdAt: new Date().toISOString()
      };

      evt.media.unshift(mediaItem);
      uploadedCount += 1;
      if (uploaded.mediaType === "video") videoCount += 1;

      if (typeof CONFIG !== "undefined" && CONFIG.APPS_SCRIPT_URL) {
        postWithRetry({ action: "addGalleryMedia", eventId: evt.id, media: mediaItem });
      }
    }

    saveGalleryState();
    document.getElementById("gallery-upload-form")?.reset();
    if (statusEl) {
      statusEl.textContent = uploadedCount === 1 ? "Uploaded!" : `Uploaded ${uploadedCount} files!`;
    }
    renderGalleryEventsBar();
    renderGalleryMediaGrid();

    const summaryType = videoCount === uploadedCount ? "video" : (videoCount === 0 ? "photo" : "media");
    pushFamilyNotification({
      type: "gallery",
      title: uploadedCount === 1
        ? (videoCount === 1 ? "New Video in Gallery" : "New Photo in Gallery")
        : `New ${uploadedCount} Memories in Gallery`,
      message: uploadedCount === 1
        ? `${contributor} added a ${summaryType} to "${evt.title}"${caption ? `: “${caption}”` : "."}`
        : `${contributor} added ${uploadedCount} files to "${evt.title}"${caption ? `: “${caption}”` : "."}`,
      targetEventId: evt.id
    });
  } finally {
    if (btn) btn.disabled = false;
    setTimeout(() => {
      if (statusEl) statusEl.textContent = "";
    }, 2500);
  }
}

function renderGalleryMediaGrid() {
  const grid = document.getElementById("gallery-media-grid");
  if (!grid) return;
  const evt = galleryEvents.find(x => x.id === activeGalleryEventId) || galleryEvents[0];
  if (!evt) {
    grid.innerHTML = `<div class="gallery-empty">Create an event above to start sharing photos and videos.</div>`;
    return;
  }

  const items = Array.isArray(evt.media) ? evt.media : [];
  const metaHtml = `<div class="gallery-event-meta"><strong>${escapeHtml(evt.title)}</strong>${evt.date ? ` • ${escapeHtml(evt.date)}` : ""}${evt.description ? ` — ${escapeHtml(evt.description)}` : ""}</div>`;

  if (!items.length) {
    grid.innerHTML = `${metaHtml}<div class="gallery-empty">No photos or videos in this event yet. Be the first to contribute!</div>`;
    return;
  }

  grid.innerHTML = metaHtml + `<div class="gallery-grid">` + items.map(item => {
    const mediaHtml = item.mediaType === "video"
      ? `<video src="${escapeHtml(item.url)}" controls playsinline preload="metadata" class="gallery-media-el"></video>`
      : `<img src="${escapeHtml(item.url)}" alt="${escapeHtml(item.caption || evt.title)}" class="gallery-media-el" onclick="openPhotoLightbox('${escapeHtml(item.url)}', '${escapeHtml(item.caption || "")}')" />`;
    return `
      <div class="gallery-item-card">
        ${mediaHtml}
        <div class="gallery-item-body">
          ${item.caption ? `<div class="gallery-item-caption">${escapeHtml(item.caption)}</div>` : ""}
          <div class="gallery-item-author">Shared by ${escapeHtml(item.contributor || "Family Member")}</div>
        </div>
      </div>
    `;
  }).join("") + `</div>`;
}


// Shared cross-device sync helpers (merges Apps Script sheet data with localStorage fallback)
async function syncGalleryFromServer() {
  if (typeof CONFIG === "undefined" || !CONFIG.APPS_SCRIPT_URL) return;
  try {
    const res = await fetch(`${CONFIG.APPS_SCRIPT_URL}?action=getGallery`, { cache: "no-store" });
    const data = await res.json();
    if (data && Array.isArray(data.events) && data.events.length) {
      const byId = new Map();
      galleryEvents.forEach(ev => byId.set(ev.id, ev));
      data.events.forEach(ev => {
        const existing = byId.get(ev.id);
        const serverMedia = Array.isArray(ev.media) ? ev.media : [];
        const localMedia = existing && Array.isArray(existing.media) ? existing.media : [];
        const mergedMap = new Map();
        [...serverMedia, ...localMedia].forEach(m => {
          if (m && m.id) mergedMap.set(m.id, m);
        });
        byId.set(ev.id, {
          ...ev,
          media: Array.from(mergedMap.values())
        });
      });
      galleryEvents = Array.from(byId.values());
      if (!activeGalleryEventId && galleryEvents.length) {
        activeGalleryEventId = galleryEvents[0].id;
      }
      prunePrimoberGatheringsEvent();
      saveGalleryState();
      renderGalleryEventsBar();
      renderGalleryMediaGrid();
    }
  } catch (_) {}
}

async function syncNotificationsFromServer() {
  if (typeof CONFIG === "undefined" || !CONFIG.APPS_SCRIPT_URL) return;
  try {
    const res = await fetch(`${CONFIG.APPS_SCRIPT_URL}?action=getNotifications`, { cache: "no-store" });
    const data = await res.json();
    if (data && Array.isArray(data.notifications) && data.notifications.length) {
      const merged = new Map();
      [...data.notifications, ...familyNotifications].forEach(n => {
        if (n && n.id) merged.set(n.id, n);
      });
      familyNotifications = Array.from(merged.values()).sort((a, b) =>
        String(b.createdAt || "").localeCompare(String(a.createdAt || ""))
      );
      saveNotificationsState();
      renderNotificationList();
    }
  } catch (_) {}
}


async function postWithRetry(payload, maxRetries = 2) {
  if (typeof CONFIG === "undefined" || !CONFIG.APPS_SCRIPT_URL) return false;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const res = await fetch(CONFIG.APPS_SCRIPT_URL, {
        method: "POST",
        body: JSON.stringify(payload)
      });
      if (res && res.ok) return true;
    } catch (_) {}
    if (attempt < maxRetries) {
      await new Promise(r => setTimeout(r, 450 * (attempt + 1)));
    }
  }
  return false;
}

async function refreshGalleryNow() {
  const statusEl = document.getElementById("gallery-upload-status");
  if (statusEl) statusEl.textContent = "Syncing...";
  await Promise.all([syncGalleryFromServer(), syncNotificationsFromServer()]);
  if (statusEl) {
    statusEl.textContent = "Synced!";
    setTimeout(() => {
      if (statusEl && statusEl.textContent === "Synced!") statusEl.textContent = "";
    }, 1500);
  }
}


// ==========================================
// DEDICATED FULL-PAGE GALLERY V2 + TREE PANEL
// ==========================================
let activePrimaryView = "tree";
let featuredMemoryIndex = 0;

function switchPrimaryView(viewName) {
  activePrimaryView = viewName === "gallery" ? "gallery" : "tree";
  const treeBtn = document.getElementById("tab-tree-btn");
  const galBtn = document.getElementById("tab-gallery-btn");
  const galleryView = document.getElementById("gallery-view");
  const treeViewport = document.querySelector(".tree-viewport");
  const toolbar = document.querySelector(".tree-toolbar, .search-bar-wrap, .canvas-controls");

  if (treeBtn) treeBtn.classList.toggle("is-active", activePrimaryView === "tree");
  if (galBtn) galBtn.classList.toggle("is-active", activePrimaryView === "gallery");

  if (galleryView) {
    galleryView.style.display = activePrimaryView === "gallery" ? "block" : "none";
  }
  if (treeViewport) {
    treeViewport.style.display = activePrimaryView === "tree" ? "" : "none";
  }
  if (toolbar) {
    toolbar.style.display = activePrimaryView === "tree" ? "" : "none";
  }

  if (activePrimaryView === "gallery") {
    loadGalleryState();
    renderGalleryShowcase();
    syncGalleryFromServer();
  }
}

function openGalleryModal() {
  switchPrimaryView("gallery");
}

function closeGalleryModal() {
  switchPrimaryView("tree");
}

function getAllGalleryMediaFlat() {
  const flat = [];
  (galleryEvents || []).forEach(evt => {
    const items = Array.isArray(evt.media) ? evt.media : [];
    items.forEach(item => {
      flat.push({
        ...item,
        eventId: evt.id,
        eventTitle: evt.title,
        eventDate: evt.date || ""
      });
    });
  });
  return flat;
}

function renderFeaturedMemoryHero() {
  const hero = document.getElementById("featured-memory-hero");
  if (!hero) return;
  const allMedia = getAllGalleryMediaFlat().filter(m => m.mediaType !== "video" && m.url);
  if (!allMedia.length) {
    hero.innerHTML = `
      <div class="featured-hero-empty">
        <span class="era-badge">On This Day • PRIMOBER</span>
        <h2>Featured Family Memory</h2>
        <p>Upload your first reunion or vintage photo below to spotlight it in the hero banner.</p>
      </div>
    `;
    return;
  }

  const item = allMedia[featuredMemoryIndex % allMedia.length];
  const yearMatch = String(item.eventDate || item.createdAt || "").match(/(\d{4})/);
  const eraLabel = yearMatch ? `${yearMatch[1]} • ${item.eventTitle}` : item.eventTitle;
  const safeUrl = String(item.url || "").replace(/'/g, "\'");
  const safeCaption = String(item.caption || item.eventTitle || "").replace(/'/g, "\'");

  hero.innerHTML = `
    <img src="${escapeHtml(item.url)}" alt="${escapeHtml(item.caption || item.eventTitle)}" class="featured-hero-img" />
    <div class="featured-hero-scrim"></div>
    <div class="featured-hero-overlay">
      <div class="featured-hero-meta">
        <span class="era-badge">On This Day • ${escapeHtml(eraLabel)}</span>
        <button type="button" class="btn-secondary hero-cycle-btn" onclick="cycleFeaturedMemory()">Next Memory</button>
      </div>
      <h2 class="featured-hero-caption">${escapeHtml(item.caption || item.eventTitle || "Family Memory")}</h2>
      <div class="featured-hero-footer">
        <span class="featured-hero-author">Shared by ${escapeHtml(item.contributor || "Family Member")}</span>
        <button type="button" class="btn-primary" onclick="openPhotoLightbox('${safeUrl}', '${safeCaption}')">View Full Story</button>
      </div>
    </div>
  `;
}

function cycleFeaturedMemory() {
  featuredMemoryIndex += 1;
  renderFeaturedMemoryHero();
}

function renderAlbumShelves() {
  const shelf = document.getElementById("gallery-events-shelf");
  const selectEl = document.getElementById("GalleryEventSelect");
  if (selectEl) {
    selectEl.innerHTML = (galleryEvents || []).map(evt =>
      `<option value="${escapeHtml(evt.id)}" ${evt.id === activeGalleryEventId ? "selected" : ""}>${escapeHtml(evt.title)}</option>`
    ).join("");
    selectEl.onchange = () => {
      activeGalleryEventId = selectEl.value;
      renderAlbumShelves();
      renderGalleryMediaGrid();
    };
  }

  if (!shelf) return;
  shelf.innerHTML = (galleryEvents || []).map(evt => {
    const items = Array.isArray(evt.media) ? evt.media : [];
    const active = evt.id === activeGalleryEventId;
    const previews = [0, 1, 2].map(i => {
      const m = items[i];
      if (!m || !m.url) return `<div class="album-collage-slot empty"></div>`;
      if (m.mediaType === "video") {
        return `<video src="${escapeHtml(m.url)}" class="album-collage-slot" muted preload="metadata"></video>`;
      }
      return `<img src="${escapeHtml(m.url)}" alt="${escapeHtml(evt.title)}" class="album-collage-slot" />`;
    }).join("");

    return `
      <div class="album-shelf-card ${active ? "is-active" : ""}" onclick="selectGalleryEvent('${escapeHtml(evt.id)}')">
        <div class="album-collage">${previews}</div>
        <div class="album-card-body">
          <div class="album-card-title">${escapeHtml(evt.title)}</div>
          <div class="album-card-meta">${escapeHtml(evt.date || "Family Album")} • ${items.length} ${items.length === 1 ? "item" : "items"}</div>
          <button type="button" class="btn-secondary album-add-btn" onclick="event.stopPropagation(); quickAddToEvent('${escapeHtml(evt.id)}')">+ Add Photos</button>
        </div>
      </div>
    `;
  }).join("");
}

function quickAddToEvent(eventId) {
  activeGalleryEventId = eventId;
  renderAlbumShelves();
  renderGalleryMediaGrid();
  toggleGalleryUploadBar(true);
  const selectEl = document.getElementById("GalleryEventSelect");
  if (selectEl) selectEl.value = eventId;
}

function renderGalleryEventsBar() {
  renderAlbumShelves();
}

function renderGalleryMediaGrid() {
  const grid = document.getElementById("gallery-media-grid");
  if (!grid) return;
  const evt = (galleryEvents || []).find(x => x.id === activeGalleryEventId) || (galleryEvents && galleryEvents[0]);
  const items = evt && Array.isArray(evt.media) ? evt.media : [];

  if (!items.length) {
    grid.innerHTML = `<div class="gallery-empty">No photos or videos in <strong>${escapeHtml(evt ? evt.title : "this event")}</strong> yet. Drop files above to contribute!</div>`;
    return;
  }

  grid.innerHTML = items.map(item => {
    const safeUrl = String(item.url || "").replace(/'/g, "\'");
    const safeCaption = String(item.caption || evt.title || "").replace(/'/g, "\'");
    const mediaHtml = item.mediaType === "video"
      ? `<div class="masonry-video-wrap"><video src="${escapeHtml(item.url)}" controls playsinline preload="metadata" class="masonry-media-el"></video><button type="button" class="video-expand-btn" onclick="event.stopPropagation(); openPhotoLightbox('${safeUrl}', '${safeCaption}')">⛶ View</button></div>`
      : `<img src="${escapeHtml(item.url)}" alt="${escapeHtml(item.caption || evt.title)}" class="masonry-media-el" onclick="openPhotoLightbox('${safeUrl}', '${safeCaption}')" />`;
    return `
      <article class="masonry-card">
        ${mediaHtml}
        <div class="masonry-card-body">
          ${item.caption ? `<div class="masonry-caption">${escapeHtml(item.caption)}</div>` : ""}
          <div class="masonry-meta">${escapeHtml(evt.title)} • ${escapeHtml(item.contributor || "Family Member")}</div>
        </div>
      </article>
    `;
  }).join("");
}

function renderGalleryShowcase() {
  renderFeaturedMemoryHero();
  renderAlbumShelves();
  renderGalleryMediaGrid();
}

function openMemberGalleryPanel(memberId) {
  loadGalleryState();
  const panel = document.getElementById("member-gallery-panel");
  const titleEl = document.getElementById("member-gallery-panel-title");
  const bodyEl = document.getElementById("member-gallery-panel-body");
  if (!panel || !titleEl || !bodyEl) return;

  const member = (typeof allMembers !== "undefined")
    ? allMembers.find(m => String(m.MemberID) === String(memberId))
    : null;
  const label = member ? (member.Nickname || member.FullName) : "Relative";
  titleEl.textContent = `${label} — Photos & Videos`;

  const terms = [member && member.FullName, member && member.Nickname]
    .filter(Boolean)
    .map(s => String(s).trim().toLowerCase());

  const allMedia = getAllGalleryMediaFlat();
  const matched = terms.length
    ? allMedia.filter(item => {
        const hay = `${item.caption || ""} ${item.contributor || ""} ${item.eventTitle || ""}`.toLowerCase();
        return terms.some(t => t.length >= 2 && hay.includes(t));
      })
    : allMedia;

  const list = matched.length ? matched : allMedia.slice(0, 6);
  if (!list.length) {
    bodyEl.innerHTML = `<div class="gallery-empty">No gallery memories yet. Switch to Gallery to share photos and videos.</div>`;
  } else {
    bodyEl.innerHTML = `
      <div class="member-panel-note">${matched.length ? `Showing ${matched.length} tagged/matching memory item(s).` : "No direct tag matches yet — showing recent family memories."}</div>
      <div class="member-panel-grid">
        ${list.map(item => item.mediaType === "video"
          ? `<video src="${escapeHtml(item.url)}" controls playsinline preload="metadata" class="panel-thumb"></video>`
          : `<img src="${escapeHtml(item.url)}" alt="${escapeHtml(item.caption || label)}" class="panel-thumb" onclick="openPhotoLightbox('${escapeHtml(item.url)}', '${escapeHtml(item.caption || "")}')" />`
        ).join("")}
      </div>
    `;
  }
  panel.style.display = "flex";
}

function closeMemberGalleryPanel() {
  const panel = document.getElementById("member-gallery-panel");
  if (panel) panel.style.display = "none";
}


function prunePrimoberGatheringsEvent() {
  if (!Array.isArray(galleryEvents)) return;
  galleryEvents = galleryEvents.filter(ev => {
    const title = String((ev && ev.title) || "").trim().toLowerCase();
    const id = String((ev && ev.id) || "").trim().toLowerCase();
    return title !== "primober gatherings" && id !== "evt-default-1";
  });
  if (activeGalleryEventId === "evt-default-1" || !galleryEvents.some(ev => ev.id === activeGalleryEventId)) {
    activeGalleryEventId = galleryEvents.length ? galleryEvents[0].id : "";
  }
}

function toggleGalleryUploadBar(forceState) {
  const form = document.getElementById("gallery-upload-form");
  const btn = document.getElementById("toggle-upload-bar-btn");
  if (!form) return;
  const shouldShow = typeof forceState === "boolean" ? forceState : form.style.display === "none";
  form.style.display = shouldShow ? "flex" : "none";
  if (btn) btn.textContent = shouldShow ? "✕ Close Upload" : "📷 Drop Photos / Videos";
  if (shouldShow) {
    const selectEl = document.getElementById("GalleryEventSelect");
    if (selectEl && activeGalleryEventId) selectEl.value = activeGalleryEventId;
  }
}

// === v18 Profile Hero Icon Actions & 18+ Child/Spouse Gates ===
function getMemberAgeYears(member) {
  if (!member) return null;
  const raw = member.BirthDate || member.birthDate || member.BirthYear || member.birthYear || "";
  const s = String(raw).trim();
  if (!s) return null;
  let birthYear = null, birthMonth = 0, birthDay = 1;
  const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) {
    birthYear = Number(iso[1]); birthMonth = Number(iso[2]) - 1; birthDay = Number(iso[3]);
  } else if (/^\d{4}$/.test(s)) {
    birthYear = Number(s);
  } else {
    const d = new Date(s);
    if (!Number.isNaN(d.getTime())) {
      birthYear = d.getFullYear(); birthMonth = d.getMonth(); birthDay = d.getDate();
    }
  }
  if (!birthYear) return null;
  const now = new Date();
  let age = now.getFullYear() - birthYear;
  const mDiff = now.getMonth() - birthMonth;
  if (mDiff < 0 || (mDiff === 0 && now.getDate() < birthDay)) age--;
  return age;
}

function memberHasSpouse(memberId) {
  if (!memberId || !Array.isArray(allMembers)) return false;
  const targetId = String(memberId).trim();
  const me = allMembers.find(m => String(m.MemberID || "").trim() === targetId);
  const pointsOut = allMembers.some(
    m => String(m.Role || "").trim().toLowerCase() === "spouse" &&
         String(m.RelatedToID || "").trim() === targetId
  );
  const iAmSpouse = Boolean(
    me && String(me.Role || "").trim().toLowerCase() === "spouse" &&
    String(me.RelatedToID || "").trim()
  );
  return pointsOut || iAmSpouse;
}

function canAddChildForMember(member) {
  if (!member) return false;
  const age = getMemberAgeYears(member);
  if (age === null) return true;
  return age >= 18;
}

function canAddSpouseForMember(member) {
  if (!member) return false;
  const age = getMemberAgeYears(member);
  const isAdult = age === null ? true : age >= 18;
  return isAdult && !memberHasSpouse(member.MemberID);
}

function openQuickAddRelation(memberId, role) {
  const isAdminNow = Boolean(
    (typeof isAdmin !== "undefined" && isAdmin) ||
    (typeof adminToken !== "undefined" && adminToken)
  );
  const currentViewerId = (typeof viewerId !== "undefined" && viewerId)
    ? String(viewerId).trim()
    : (typeof loggedInMemberId !== "undefined" && loggedInMemberId ? String(loggedInMemberId).trim() : "");
  const isSelfNow = Boolean(currentViewerId && String(memberId || "").trim() === currentViewerId);
  if (!isAdminNow && !isSelfNow) {
    if (typeof showToast === "function") {
      showToast("Only the logged-in member or Admin can add relatives here.");
    }
    return;
  }
  const profileOverlay = document.getElementById("profile-overlay");
  if (profileOverlay) profileOverlay.style.display = "none";
  if (typeof openJoinForm === "function") openJoinForm();
  if (typeof setRole === "function") setRole(role);
  const relSelect = document.getElementById("RelatedToID");
  if (relSelect && memberId) {
    if (!Array.from(relSelect.options).some(o => o.value === memberId)) {
      const m = (allMembers || []).find(x => String(x.MemberID) === String(memberId));
      if (m) {
        const opt = document.createElement("option");
        opt.value = m.MemberID;
        opt.textContent = m.FullName;
        relSelect.appendChild(opt);
      }
    }
    relSelect.value = memberId;
  }
  if (typeof showFormStep === "function") showFormStep(2);
}

// === PRIMOBER Synced Progress Loader & Resilience Controller (v17) ===
(function initPrimoberLoaderController() {
  let watchdogTimer = null;

  function setProgress(pct, stageText, stepIndex) {
    const clamped = Math.max(0, Math.min(100, Number(pct) || 0));
    const bar = document.getElementById("primober-progress-bar");
    const pctEl = document.getElementById("primober-loader-pct");
    const stageEl = document.getElementById("primober-loader-stage");
    const stepLabelEl = document.getElementById("primober-loader-step-label");
    if (bar) bar.style.width = clamped + "%";
    if (pctEl) pctEl.textContent = Math.round(clamped) + "%";
    if (stageEl && stageText) stageEl.textContent = stageText;

    const steps = [
      { id: "loader-step-members", name: "Members" },
      { id: "loader-step-notes", name: "Wall Notes" },
      { id: "loader-step-gallery", name: "Archive" }
    ];
    const activeIdx = typeof stepIndex === "number" ? stepIndex : (clamped < 45 ? 0 : clamped < 80 ? 1 : 2);
    steps.forEach((s, idx) => {
      const el = document.getElementById(s.id);
      if (!el) return;
      el.classList.toggle("done", idx < activeIdx || clamped >= 100);
      el.classList.toggle("active", idx === activeIdx && clamped < 100);
    });
    if (stepLabelEl) {
      const current = steps[Math.min(activeIdx, steps.length - 1)];
      stepLabelEl.textContent = clamped >= 100
        ? "Ready · PRIMOBER"
        : `Step ${Math.min(activeIdx + 1, 3)} of 3 · ${current.name}`;
    }
  }

  function showLoader(stageText = "Loading family tree…", pct = 18, stepIndex = 0) {
    const loader = document.getElementById("primober-loader");
    const retry = document.getElementById("primober-loader-retry");
    if (retry) retry.hidden = true;
    if (loader) loader.classList.remove("is-hidden");
    setProgress(pct, stageText, stepIndex);

    clearTimeout(watchdogTimer);
    watchdogTimer = setTimeout(() => {
      const stillVisible = loader && !loader.classList.contains("is-hidden");
      if (stillVisible) {
        setProgress(65, "Taking longer than usual — you can retry or wait.", 1);
        if (retry) retry.hidden = false;
      }
    }, 12000);
  }

  function hideLoader() {
    clearTimeout(watchdogTimer);
    setProgress(100, "Family tree ready", 2);
    const loader = document.getElementById("primober-loader");
    if (!loader) return;
    setTimeout(() => loader.classList.add("is-hidden"), 220);
  }

  window.primoberLoader = { setProgress, showLoader, hideLoader };

  window.retryPrimoberTreeLoad = function() {
    showLoader("Retrying family archive…", 20, 0);
    if (typeof fetchMembers === "function") {
      Promise.resolve(fetchMembers()).finally(() => hideLoader());
    } else {
      window.location.reload();
    }
  };

  // Hook fetchMembers if present to advance progress across Members -> Wall Notes -> Archive
  if (typeof fetchMembers === "function" && !fetchMembers.__primoberWrapped) {
    const _origFetch = fetchMembers;
    fetchMembers = async function(...args) {
      showLoader("Fetching members from archive…", 28, 0);
      setTimeout(() => setProgress(62, "Syncing wall notes…", 1), 350);
      setTimeout(() => setProgress(86, "Preparing tree & archive…", 2), 750);
      try {
        const res = await _origFetch.apply(this, args);
        hideLoader();
        return res;
      } catch (err) {
        setProgress(45, "Could not load tree data. Tap Retry.", 0);
        const retry = document.getElementById("primober-loader-retry");
        if (retry) retry.hidden = false;
        throw err;
      }
    };
    fetchMembers.__primoberWrapped = true;
  }

  // Also hook renderTree as a safety net so the loader always dismisses once painted
  if (typeof renderTree === "function" && !renderTree.__primoberWrapped) {
    const _origRender = renderTree;
    renderTree = function(...args) {
      const out = _origRender.apply(this, args);
      hideLoader();
      return out;
    };
    renderTree.__primoberWrapped = true;
  }

  document.addEventListener("DOMContentLoaded", () => {
    showLoader("Connecting to family archive…", 15, 0);
    setTimeout(() => {
      if (typeof allMembers !== "undefined" && Array.isArray(allMembers) && allMembers.length > 0) {
        hideLoader();
      }
    }, 2500);
  });
})();


// === v21 User Guide Modal Controls ===
function openUserGuideModal() {
  const overlay = document.getElementById("user-guide-overlay");
  if (overlay) overlay.style.display = "flex";
}

function closeUserGuideModal() {
  const overlay = document.getElementById("user-guide-overlay");
  if (overlay) overlay.style.display = "none";
}

document.addEventListener("keydown", function(e) {
  if (e.key === "Escape") {
    closeUserGuideModal();
  }
});


// === v22 Bottom Navigation Active State Sync ===
function syncBottomNavActive(viewName) {
  const isGallery = String(viewName || "").toLowerCase() === "gallery";
  const treeBtn = document.getElementById("bottom-tab-tree-btn");
  const galleryBtn = document.getElementById("bottom-tab-gallery-btn");
  if (treeBtn) treeBtn.classList.toggle("is-active", !isGallery);
  if (galleryBtn) galleryBtn.classList.toggle("is-active", isGallery);
}

(function hookBottomNavViewSwitch() {
  if (typeof switchPrimaryView === "function" && !switchPrimaryView.__bottomNavWrapped) {
    const _origSwitch = switchPrimaryView;
    switchPrimaryView = function(viewName, ...rest) {
      const out = _origSwitch.apply(this, [viewName, ...rest]);
      syncBottomNavActive(viewName);
      return out;
    };
    switchPrimaryView.__bottomNavWrapped = true;
  }
})();


// === v23 Close Previous Modals/Drawers When Navigating via Menu ===
(function initPrimoberModalCoordinator() {
  function closeAllPrimoberModals(exceptId) {
    const selectors = [
      "#user-guide-overlay",
      "#qr-overlay",
      "#qr-modal",
      "#game-overlay",
      "#trivia-overlay",
      "#join-overlay",
      "#join-modal",
      "#profile-overlay",
      "#notification-drawer",
      "#notifications-drawer",
      "#notif-drawer",
      "#login-overlay",
      "#login-modal"
    ];
    selectors.forEach((sel) => {
      document.querySelectorAll(sel).forEach((el) => {
        if (!el || el.id === exceptId) return;
        el.classList.remove("open", "is-open", "active", "show");
        if (el.style) {
          el.style.display = "none";
        }
      });
    });
    if (typeof closeNotificationDrawer === "function" && exceptId !== "notification-drawer") {
      try { closeNotificationDrawer(); } catch (_) {}
    }
  }

  window.closeAllPrimoberModals = closeAllPrimoberModals;

  function wrapGlobalModalFn(fnName, targetOverlayId) {
    const fn = window[fnName];
    if (typeof fn !== "function" || fn.__v23Wrapped) return;
    const wrapped = function(...args) {
      closeAllPrimoberModals(targetOverlayId);
      return fn.apply(this, args);
    };
    wrapped.__v23Wrapped = true;
    window[fnName] = wrapped;
  }

  function applyWrappers() {
    wrapGlobalModalFn("openFamilyGame", "game-overlay");
    wrapGlobalModalFn("openTrivia", "trivia-overlay");
    wrapGlobalModalFn("openQrModal", "qr-overlay");
    wrapGlobalModalFn("openUserGuideModal", "user-guide-overlay");
    wrapGlobalModalFn("openJoinForm", "join-overlay");
    wrapGlobalModalFn("openProfile", "profile-overlay");
    wrapGlobalModalFn("openLoginModal", "login-overlay");
    wrapGlobalModalFn("toggleNotificationDrawer", "notification-drawer");
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", applyWrappers);
  } else {
    applyWrappers();
  }
  setTimeout(applyWrappers, 300);

  // Also intercept bottom-nav and header-actions clicks so any inline/delegated handlers close previous modals first
  document.addEventListener("click", function(e) {
    const trigger = e.target.closest("#primober-bottom-nav button, #primober-bottom-nav a, .header-actions button");
    if (!trigger) return;
    const id = trigger.id || "";
    let keepId = null;
    if (id.includes("trivia")) keepId = "game-overlay";
    else if (id.includes("qr")) keepId = "qr-overlay";
    else if (id.includes("guide")) keepId = "user-guide-overlay";
    else if (id.includes("join")) keepId = "join-overlay";
    else if (id.includes("notif")) keepId = "notification-drawer";
    closeAllPrimoberModals(keepId);
  }, true);
})();

(function(){ const gv = document.getElementById("gallery-view"); if (gv) gv.style.display = "none"; })();


(function removeQrTilesDom(){
  document.querySelectorAll(".qr-tile, .qr-dual-grid").forEach(el => el.remove());
})();
