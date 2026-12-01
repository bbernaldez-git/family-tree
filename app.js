/* =====================================================================
   BERNALDEZ FAMILY TREE - CLIENT APPLICATION
   Features:
   - Loads members & "Did You Know?" facts from backend API (GAS or Vercel/Postgres)
   - Renders hierarchical family tree with multiple root lines & spouse/partner links
   - Shows birth-order badge (#1, #2, #3...) & "You" badge for signed-in viewer
   - Top search bar with live dropdown & tree auto-focus/highlight
   - Zoom controls (+, -, 1:1) & light/dark theme toggle
   - Slide-over profile drawer (photo, birth info, address, contact, hobbies, sports)
   - Step-by-step "Join Tree" wizard modal (Child/Descendant vs Spouse/Partner)
   - Viewer session badge + Logout/Switch Account + Edit Profile modal
   - QR code modal for easy family sharing
   - Family Trivia Game ("Guess the Relative", Personal Age, Children Count & Birth Order)
   ===================================================================== */

const API_URL = "/api/tree";

let allMembers = [];
let didYouKnowFacts = [];
let dykIndex = 0;
let currentZoom = 1;
let viewerId = "";
let viewerSessionToken = "";
let isSubmitting = false;

let gameState = {
  score: 0,
  streak: 0,
  round: 0,
  recentIds: [],
  currentTarget: null,
  options: [],
  answered: false
};

// ==========================================
// 1. INITIALIZATION & THEME
// ==========================================
document.addEventListener("DOMContentLoaded", () => {
  initTheme();
  loadSavedViewerSession();
  bindEvents();
  loadTreeData();
});

function initTheme() {
  const saved = localStorage.getItem("bernaldez_theme") || "light";
  applyTheme(saved);
}

function applyTheme(theme) {
  document.documentElement.setAttribute("data-theme", theme);
  localStorage.setItem("bernaldez_theme", theme);
  const btn = document.getElementById("theme-toggle");
  if (btn) {
    btn.textContent = theme === "dark" ? "☀️" : "🌙";
    btn.title = theme === "dark" ? "Switch to light mode" : "Switch to dark mode";
  }
}

function loadSavedViewerSession() {
  viewerId = (localStorage.getItem("bernaldez_viewer_id") || "").trim();
  viewerSessionToken = (localStorage.getItem("bernaldez_viewer_token") || "").trim();
  renderViewerSessionUI();
}

function saveViewerSession(memberId, token) {
  viewerId = (memberId || "").trim();
  if (token) {
    viewerSessionToken = token.trim();
    localStorage.setItem("bernaldez_viewer_token", viewerSessionToken);
  }
  if (viewerId) {
    localStorage.setItem("bernaldez_viewer_id", viewerId);
  } else {
    localStorage.removeItem("bernaldez_viewer_id");
  }
  renderViewerSessionUI();
}

function clearViewerSession() {
  viewerId = "";
  viewerSessionToken = "";
  localStorage.removeItem("bernaldez_viewer_id");
  localStorage.removeItem("bernaldez_viewer_token");
  renderViewerSessionUI();
  if (allMembers.length) {
    renderTree(allMembers);
  }
}

function renderViewerSessionUI() {
  const headerActions = document.querySelector(".header-actions");
  if (!headerActions) return;

  let badge = document.getElementById("viewer-session-bar");
  if (!viewerId) {
    if (badge) badge.remove();
    return;
  }

  const me = allMembers.find(m => m.MemberID === viewerId);
  const label = me ? (me.Nickname || me.FullName) : viewerId;

  if (!badge) {
    badge = document.createElement("div");
    badge.id = "viewer-session-bar";
    badge.style.cssText =
      "display:inline-flex;align-items:center;gap:6px;padding:4px 10px;border-radius:999px;" +
      "background:var(--primary-light);color:var(--primary);font-size:0.78rem;font-weight:600;";
    headerActions.prepend(badge);
  }

  badge.innerHTML = `
    <span title="Signed in as ${escapeHtml(me ? me.FullName : viewerId)}">👤 ${escapeHtml(label)}</span>
    <button type="button" id="edit-me-btn" style="border:none;background:var(--surface);color:var(--primary);border-radius:999px;padding:2px 8px;font-size:0.72rem;font-weight:600;cursor:pointer;">Edit</button>
    <button type="button" id="logout-viewer-btn" style="border:none;background:transparent;color:inherit;font-weight:700;cursor:pointer;padding:0 2px;" title="Log out of this profile">Logout</button>
  `;

  document.getElementById("edit-me-btn").onclick = () => openEditMyProfileModal();
  document.getElementById("logout-viewer-btn").onclick = () => {
    clearViewerSession();
    showToast("Logged out. You can still browse the tree or join again.");
  };
}

// ==========================================
// 2. EVENT BINDINGS
// ==========================================
function bindEvents() {
  const themeBtn = document.getElementById("theme-toggle");
  if (themeBtn) {
    themeBtn.addEventListener("click", () => {
      const current = document.documentElement.getAttribute("data-theme") || "light";
      applyTheme(current === "dark" ? "light" : "dark");
    });
  }

  const gameBtn = document.getElementById("open-game-btn");
  if (gameBtn) gameBtn.addEventListener("click", openFamilyGame);

  const mobileGameBtn = document.getElementById("mobile-game-btn");
  if (mobileGameBtn) mobileGameBtn.addEventListener("click", openFamilyGame);

  const openJoinBtn = document.getElementById("open-join-btn");
  if (openJoinBtn) openJoinBtn.addEventListener("click", () => openJoinModal());

  const mobileJoinBtn = document.getElementById("mobile-join-btn");
  if (mobileJoinBtn) mobileJoinBtn.addEventListener("click", () => openJoinModal());

  const closeJoinBtn = document.getElementById("close-join-btn");
  if (closeJoinBtn) closeJoinBtn.addEventListener("click", closeJoinModal);

  const joinOverlay = document.getElementById("join-overlay");
  if (joinOverlay) {
    joinOverlay.addEventListener("click", (e) => {
      if (e.target === joinOverlay) closeJoinModal();
    });
  }

  const gameOverlay = document.getElementById("game-overlay");
  if (gameOverlay) {
    gameOverlay.addEventListener("click", (e) => {
      if (e.target === gameOverlay) closeFamilyGame();
    });
  }

  const closeDrawerBtn = document.getElementById("close-drawer-btn");
  if (closeDrawerBtn) closeDrawerBtn.addEventListener("click", closeProfileDrawer);

  const drawerOverlay = document.getElementById("drawer-overlay");
  if (drawerOverlay) {
    drawerOverlay.addEventListener("click", (e) => {
      if (e.target === drawerOverlay) closeProfileDrawer();
    });
  }

  const qrBtn = document.getElementById("open-qr-btn");
  if (qrBtn) qrBtn.addEventListener("click", openQrModal);

  const closeQrBtn = document.getElementById("close-qr-btn");
  if (closeQrBtn) closeQrBtn.addEventListener("click", closeQrModal);

  const qrOverlay = document.getElementById("qr-overlay");
  if (qrOverlay) {
    qrOverlay.addEventListener("click", (e) => {
      if (e.target === qrOverlay) closeQrModal();
    });
  }

  const roleChildBtn = document.getElementById("role-child-btn");
  const roleSpouseBtn = document.getElementById("role-spouse-btn");
  if (roleChildBtn) roleChildBtn.addEventListener("click", () => setJoinRole("Descendant"));
  if (roleSpouseBtn) roleSpouseBtn.addEventListener("click", () => setJoinRole("Spouse"));

  const joinForm = document.getElementById("join-form");
  if (joinForm) joinForm.addEventListener("submit", handleJoinSubmit);

  const prevDyk = document.getElementById("prev-dyk");
  const nextDyk = document.getElementById("next-dyk");
  if (prevDyk) prevDyk.addEventListener("click", () => stepDidYouKnow(-1));
  if (nextDyk) nextDyk.addEventListener("click", () => stepDidYouKnow(1));

  const searchInput = document.getElementById("search-input");
  if (searchInput) {
    searchInput.addEventListener("input", handleSearchInput);
    searchInput.addEventListener("focus", handleSearchInput);
  }

  document.addEventListener("click", (e) => {
    const wrap = document.querySelector(".search-wrap");
    const results = document.getElementById("search-results");
    if (wrap && results && !wrap.contains(e.target)) {
      results.style.display = "none";
    }
  });

  const zoomIn = document.getElementById("zoom-in");
  const zoomOut = document.getElementById("zoom-out");
  const zoomReset = document.getElementById("zoom-reset");
  if (zoomIn) zoomIn.addEventListener("click", () => setZoom(currentZoom + 0.1));
  if (zoomOut) zoomOut.addEventListener("click", () => setZoom(currentZoom - 0.1));
  if (zoomReset) zoomReset.addEventListener("click", () => setZoom(1));
}

// ==========================================
// 3. DATA LOADING & "DID YOU KNOW?"
// ==========================================
async function loadTreeData() {
  const loader = document.getElementById("loader");
  try {
    const res = await fetch(`${API_URL}?action=getTreeData`, { cache: "no-store" });
    const data = await res.json();
    if (!data.ok) throw new Error(data.error || "Failed to load tree data");

    allMembers = Array.isArray(data.members) ? data.members : [];
    didYouKnowFacts = Array.isArray(data.didYouKnow) ? data.didYouKnow : [];

    if (viewerId && !allMembers.some(m => m.MemberID === viewerId)) {
      clearViewerSession();
    } else {
      renderViewerSessionUI();
    }

    if (loader) loader.style.display = "none";
    renderDidYouKnow();
    renderTree(allMembers);
  } catch (err) {
    console.error(err);
    if (loader) {
      loader.textContent = "Unable to load family tree right now. Please refresh.";
    }
  }
}

function renderDidYouKnow() {
  const banner = document.getElementById("dyk-banner");
  const textEl = document.getElementById("dyk-text");
  if (!banner || !textEl) return;

  if (!didYouKnowFacts.length) {
    banner.style.display = "none";
    return;
  }

  banner.style.display = "flex";
  const fact = didYouKnowFacts[dykIndex % didYouKnowFacts.length];
  const member = fact.MemberID ? allMembers.find(m => m.MemberID === fact.MemberID) : null;

  textEl.innerHTML = escapeHtml(fact.FactText || "");
  if (member) {
    const link = document.createElement("span");
    link.className = "dyk-link";
    link.textContent = `View ${member.Nickname || member.FullName}`;
    link.onclick = () => focusMember(member.MemberID, true);
    textEl.appendChild(link);
  }
}

function stepDidYouKnow(delta) {
  if (!didYouKnowFacts.length) return;
  dykIndex = (dykIndex + delta + didYouKnowFacts.length) % didYouKnowFacts.length;
  renderDidYouKnow();
}

// ==========================================
// 4. TREE RENDERING & SPOUSE / ORDER LOGIC
// ==========================================
function formatBirthDate(dateStr) {
  if (!dateStr) return "";
  const s = String(dateStr).trim();
  const isoMatch = /^(\d{4}-\d{2}-\d{2})/.exec(s);
  if (isoMatch) return isoMatch[1];
  const parsed = Date.parse(s);
  if (!Number.isNaN(parsed)) {
    return new Date(parsed).toISOString().slice(0, 10);
  }
  return s;
}

function formatMonthDay(dateStr) {
  const clean = formatBirthDate(dateStr);
  if (!clean) return "";

  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(clean);
  const months = [
    "January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December"
  ];

  if (match) {
    const monthIdx = Number(match[2]) - 1;
    const dayNum = Number(match[3]);
    if (months[monthIdx] && dayNum >= 1 && dayNum <= 31) {
      return `${months[monthIdx]} ${dayNum}`;
    }
  }

  const parsed = Date.parse(clean);
  if (!Number.isNaN(parsed)) {
    const d = new Date(parsed);
    return `${months[d.getUTCMonth()]} ${d.getUTCDate()}`;
  }

  return clean;
}

function compareBirthDates(a, b) {
  const da = formatBirthDate(a.BirthDate);
  const db = formatBirthDate(b.BirthDate);
  if (da && db && da !== db) return da.localeCompare(db);
  if (da && !db) return -1;
  if (!da && db) return 1;
  return String(a.FullName || "").localeCompare(String(b.FullName || ""));
}

function getBranchToneForMember(member, membersById, memo = new Map()) {
  if (!member || !member.MemberID) return 1;
  if (memo.has(member.MemberID)) return memo.get(member.MemberID);

  if (member.Role === "Spouse" && member.RelatedToID) {
    const partner = membersById.get(member.RelatedToID);
    if (partner) {
      const tone = getBranchToneForMember(partner, membersById, memo);
      memo.set(member.MemberID, tone);
      return tone;
    }
  }

  if (member.Role === "Root" || !member.RelatedToID) {
    const tone = 1;
    memo.set(member.MemberID, tone);
    return tone;
  }

  const parent = membersById.get(member.RelatedToID);
  if (!parent) {
    memo.set(member.MemberID, 1);
    return 1;
  }

  const parentTone = getBranchToneForMember(parent, membersById, memo);
  if (parent.Role === "Root" || !parent.RelatedToID) {
    const siblings = allMembers
      .filter(m => m.Role === "Descendant" && m.RelatedToID === parent.MemberID)
      .sort(compareBirthDates);
    const idx = siblings.findIndex(s => s.MemberID === member.MemberID);
    const tone = idx >= 0 ? (idx % 6) + 1 : 1;
    memo.set(member.MemberID, tone);
    return tone;
  }

  memo.set(member.MemberID, parentTone);
  return parentTone;
}

function renderTree(members) {
  const container = document.getElementById("tree-root");
  if (!container) return;

  if (!members.length) {
    container.innerHTML = `<p style="text-align:center;color:var(--muted);">No family members yet. Click "+ Join Tree" to add the first member!</p>`;
    return;
  }

  const membersById = new Map();
  members.forEach(m => membersById.set(m.MemberID, m));

  const spousesByAnchor = new Map();
  const childrenByParent = new Map();
  const roots = [];

  members.forEach(m => {
    if (m.Role === "Spouse" && m.RelatedToID) {
      if (!spousesByAnchor.has(m.RelatedToID)) spousesByAnchor.set(m.RelatedToID, []);
      spousesByAnchor.get(m.RelatedToID).push(m);
    } else if (m.Role === "Descendant" && m.RelatedToID) {
      if (!childrenByParent.has(m.RelatedToID)) childrenByParent.set(m.RelatedToID, []);
      childrenByParent.get(m.RelatedToID).push(m);
    } else {
      roots.push(m);
    }
  });

  members.forEach(m => {
    if (m.Role !== "Spouse" && m.RelatedToID && !membersById.has(m.RelatedToID)) {
      roots.push(m);
    }
  });

  roots.sort(compareBirthDates);
  childrenByParent.forEach(list => list.sort(compareBirthDates));

  const toneMemo = new Map();

  function renderNode(person, birthOrderIndex, siblingCount) {
    const spouses = (spousesByAnchor.get(person.MemberID) || []).slice().sort(compareBirthDates);
    const groupIds = new Set([person.MemberID, ...spouses.map(s => s.MemberID)]);

    let combinedChildren = [];
    groupIds.forEach(id => {
      const ch = childrenByParent.get(id) || [];
      combinedChildren = combinedChildren.concat(ch);
    });

    const uniqueChildrenMap = new Map();
    combinedChildren.forEach(c => uniqueChildrenMap.set(c.MemberID, c));
    const children = Array.from(uniqueChildrenMap.values()).sort(compareBirthDates);

    const personTone = getBranchToneForMember(person, membersById, toneMemo);
    const personCard = buildCardHTML(person, birthOrderIndex, siblingCount, personTone);
    const spouseCards = spouses
      .map(sp => {
        const spTone = getBranchToneForMember(sp, membersById, toneMemo);
        return `<div class="couple-link"></div>` + buildCardHTML(sp, null, 0, spTone);
      })
      .join("");

    let childrenHTML = "";
    if (children.length) {
      const childLis = children
        .map((child, idx) => renderNode(child, idx, children.length))
        .join("");
      childrenHTML = `<ul>${childLis}</ul>`;
    }

    return `
      <li>
        <div class="couple-group">
          ${personCard}
          ${spouseCards}
        </div>
        ${childrenHTML}
      </li>
    `;
  }

  const rootLis = roots.map((r, i) => renderNode(r, i, roots.length)).join("");
  container.innerHTML = `<ul>${rootLis}</ul>`;
}

function buildCardHTML(person, birthOrderIndex, siblingCount, branchTone = 1) {
  const isMe = viewerId && person.MemberID === viewerId;
  const initials = getInitials(person.FullName);
  const safePhoto = sanitizeUrl(person.PhotoURL);

  const avatarHTML = safePhoto
    ? `<img class="avatar" src="${escapeAttr(safePhoto)}" alt="${escapeAttr(person.FullName)}" onerror="this.replaceWith(createInitialsAvatar('${escapeAttr(initials)}'))" />`
    : `<div class="avatar">${escapeHtml(initials)}</div>`;

  let orderBadgeHTML = "";
  if (typeof birthOrderIndex === "number" && siblingCount > 0) {
    const num = birthOrderIndex + 1;
    let label = `#${num}`;
    let specialClass = "";
    if (siblingCount > 1 && birthOrderIndex === 0) {
      label = `#1 • Panganay`;
      specialClass = "special";
    } else if (siblingCount > 1 && birthOrderIndex === siblingCount - 1) {
      label = `#${num} • Bunso`;
      specialClass = "special";
    }
    orderBadgeHTML = `<span class="order-badge ${specialClass}">${escapeHtml(label)}</span>`;
  }

  const meBadgeHTML = isMe ? `<span class="me-badge">You</span>` : "";
  const bdayMonthDay = formatMonthDay(person.BirthDate);

  return `
    <div
      class="member-card ${isMe ? "is-me" : ""}"
      data-member-id="${escapeAttr(person.MemberID)}"
      data-branch-tone="${branchTone}"
      onclick="openProfile('${escapeAttr(person.MemberID)}')"
    >
      ${orderBadgeHTML}
      ${meBadgeHTML}
      ${avatarHTML}
      <div class="card-name">${escapeHtml(person.FullName)}</div>
      ${person.Nickname ? `<div class="card-nickname">${escapeHtml(person.Nickname)}</div>` : ""}
      ${bdayMonthDay ? `<div class="card-nickname">🎂 ${escapeHtml(bdayMonthDay)}</div>` : ""}
    </div>
  `;
}

// ==========================================
// 5. SEARCH & AUTO-FOCUS
// ==========================================
function handleSearchInput(e) {
  const q = (e.target.value || "").trim().toLowerCase();
  const resultsEl = document.getElementById("search-results");
  if (!resultsEl) return;

  if (!q) {
    resultsEl.style.display = "none";
    resultsEl.innerHTML = "";
    return;
  }

  const matches = allMembers.filter(m => {
    const haystack = [
      m.FullName,
      m.Nickname,
      m.City,
      m.Province,
      m.Occupation,
      m.Hobbies,
      m.Sports
    ]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();
    return haystack.includes(q);
  });

  if (!matches.length) {
    resultsEl.innerHTML = `<div class="search-item" style="color:var(--muted);">No matching family member found.</div>`;
    resultsEl.style.display = "block";
    return;
  }

  resultsEl.innerHTML = matches
    .slice(0, 12)
    .map(m => {
      const sub = [m.Nickname ? `"${m.Nickname}"` : "", m.City || ""].filter(Boolean).join(" • ");
      return `
        <div class="search-item" onclick="selectSearchMember('${escapeAttr(m.MemberID)}')">
          <strong>${escapeHtml(m.FullName)}</strong>
          ${sub ? `<div style="font-size:0.76rem;color:var(--muted);">${escapeHtml(sub)}</div>` : ""}
        </div>
      `;
    })
    .join("");
  resultsEl.style.display = "block";
}

function selectSearchMember(memberId) {
  const resultsEl = document.getElementById("search-results");
  if (resultsEl) resultsEl.style.display = "none";
  focusMember(memberId, false);
}

function focusMember(memberId, shouldOpenDrawer = false) {
  document.querySelectorAll(".member-card.highlighted").forEach(el => {
    el.classList.remove("highlighted");
  });

  const card = document.querySelector(`.member-card[data-member-id="${CSS.escape(memberId)}"]`);
  if (card) {
    card.classList.add("highlighted");
    card.scrollIntoView({ behavior: "smooth", block: "center", inline: "center" });
  }

  if (shouldOpenDrawer) {
    openProfile(memberId);
  }
}

// ==========================================
// 6. ZOOM CONTROLS
// ==========================================
function setZoom(nextZoom) {
  currentZoom = Math.max(0.5, Math.min(1.6, Number(nextZoom.toFixed(2))));
  const canvas = document.getElementById("tree-canvas");
  const label = document.getElementById("zoom-reset");
  if (canvas) {
    canvas.style.transform = `scale(${currentZoom})`;
  }
  if (label) {
    label.textContent = `${Math.round(currentZoom * 100)}%`;
  }
}

// ==========================================
// 7. PROFILE DRAWER & EDIT OWN PROFILE
// ==========================================
function openProfile(memberId) {
  const m = allMembers.find(item => item.MemberID === memberId);
  if (!m) return;

  const overlay = document.getElementById("drawer-overlay");
  const content = document.getElementById("drawer-content");
  if (!overlay || !content) return;

  const isMe = viewerId && m.MemberID === viewerId;
  const initials = getInitials(m.FullName);
  const safePhoto = sanitizeUrl(m.PhotoURL);

  const avatarHTML = safePhoto
    ? `<img class="profile-avatar" src="${escapeAttr(safePhoto)}" alt="${escapeAttr(m.FullName)}" />`
    : `<div class="profile-avatar">${escapeHtml(initials)}</div>`;

  const locationStr = [m.City, m.Province].filter(Boolean).join(", ");
  const bdayMonthDay = formatMonthDay(m.BirthDate);

  const hobbies = String(m.Hobbies || "")
    .split(",")
    .map(s => s.trim())
    .filter(Boolean);
  const sports = String(m.Sports || "")
    .split(",")
    .map(s => s.trim())
    .filter(Boolean);

  const showContact = String(m.ShowContact || "").toUpperCase() === "TRUE";
  const cleanPhone = String(m.Phone || "").replace(/[^\d+]/g, "");
  const cleanFb = sanitizeUrl(m.FacebookURL);

  let actionsHTML = "";
  if (showContact && cleanPhone) {
    actionsHTML += `<a class="action-pill" href="tel:${escapeAttr(cleanPhone)}">📞 Call</a>`;
    const smsDigits = cleanPhone.replace(/[^\d]/g, "");
    if (smsDigits) {
      actionsHTML += `<a class="action-pill" href="sms:${escapeAttr(smsDigits)}">💬 SMS</a>`;
    }
  }
  if (cleanFb) {
    actionsHTML += `<a class="action-pill" href="${escapeAttr(cleanFb)}" target="_blank" rel="noopener noreferrer">🌐 Facebook</a>`;
  }
  if (isMe) {
    actionsHTML += `<button type="button" class="action-pill" onclick="closeProfileDrawer(); openEditMyProfileModal();">✏️ Edit My Profile</button>`;
  }

  content.innerHTML = `
    <div class="profile-header">
      ${avatarHTML}
      <div class="profile-title">
        <h2>${escapeHtml(m.FullName)} ${isMe ? `<span class="tag" style="margin-left:6px;vertical-align:middle;">You</span>` : ""}</h2>
        ${m.Nickname ? `<div class="profile-sub">"${escapeHtml(m.Nickname)}"</div>` : ""}
        <div class="profile-meta">
          ${m.Occupation ? `${escapeHtml(m.Occupation)}<br/>` : ""}
          ${locationStr ? `📍 ${escapeHtml(locationStr)}<br/>` : ""}
          ${bdayMonthDay ? `🎂 ${escapeHtml(bdayMonthDay)}` : ""}
        </div>
      </div>
    </div>

    ${actionsHTML ? `<div class="action-row">${actionsHTML}</div>` : ""}

    ${hobbies.length ? `
      <div class="section-label">Hobbies</div>
      <div class="tag-list">${hobbies.map(h => `<span class="tag">${escapeHtml(h)}</span>`).join("")}</div>
    ` : ""}

    ${sports.length ? `
      <div class="section-label">Sports</div>
      <div class="tag-list">${sports.map(s => `<span class="tag">${escapeHtml(s)}</span>`).join("")}</div>
    ` : ""}

    ${!hobbies.length && !sports.length && !locationStr && !m.Occupation ? `
      <p style="color:var(--muted);font-size:0.86rem;margin-top:12px;">No additional profile details shared yet.</p>
    ` : ""}
  `;

  overlay.style.display = "flex";
}

function closeProfileDrawer() {
  const overlay = document.getElementById("drawer-overlay");
  if (overlay) overlay.style.display = "none";
}

function openEditMyProfileModal() {
  if (!viewerId) return;
  const me = allMembers.find(m => m.MemberID === viewerId);
  if (!me) {
    showToast("Could not find your profile record.");
    return;
  }

  let modal = document.getElementById("edit-profile-overlay");
  if (!modal) {
    modal = document.createElement("div");
    modal.id = "edit-profile-overlay";
    modal.className = "overlay";
    modal.style.display = "none";
    document.body.appendChild(modal);
  }

  modal.innerHTML = `
    <div class="modal-card" style="max-width:480px;">
      <button type="button" class="close-drawer" id="close-edit-profile-btn" aria-label="Close">&times;</button>
      <h2 style="margin:0 0 4px;">Edit My Profile</h2>
      <p class="modal-sub">Update your details on the Bernaldez Family Tree.</p>

      <form id="edit-profile-form">
        <div class="form-group">
          <label for="edit-fullname">Full Name *</label>
          <input id="edit-fullname" type="text" required value="${escapeAttr(me.FullName || "")}" />
        </div>

        <div class="form-row">
          <div class="form-group">
            <label for="edit-nickname">Nickname</label>
            <input id="edit-nickname" type="text" value="${escapeAttr(me.Nickname || "")}" />
          </div>
          <div class="form-group">
            <label for="edit-birthdate">Birth Date</label>
            <input id="edit-birthdate" type="date" value="${escapeAttr(formatBirthDate(me.BirthDate) || "")}" />
          </div>
        </div>

        <div class="form-row">
          <div class="form-group">
            <label for="edit-city">City / Municipality</label>
            <input id="edit-city" type="text" value="${escapeAttr(me.City || "")}" />
          </div>
          <div class="form-group">
            <label for="edit-province">Province</label>
            <input id="edit-province" type="text" value="${escapeAttr(me.Province || "")}" />
          </div>
        </div>

        <div class="form-group">
          <label for="edit-occupation">Occupation / School</label>
          <input id="edit-occupation" type="text" value="${escapeAttr(me.Occupation || "")}" />
        </div>

        <div class="form-row">
          <div class="form-group">
            <label for="edit-hobbies">Hobbies (comma-separated)</label>
            <input id="edit-hobbies" type="text" value="${escapeAttr(me.Hobbies || "")}" />
          </div>
          <div class="form-group">
            <label for="edit-sports">Sports (comma-separated)</label>
            <input id="edit-sports" type="text" value="${escapeAttr(me.Sports || "")}" />
          </div>
        </div>

        <div class="form-row">
          <div class="form-group">
            <label for="edit-phone">Phone Number</label>
            <input id="edit-phone" type="text" value="${escapeAttr(me.Phone || "")}" />
          </div>
          <div class="form-group">
            <label for="edit-fb">Facebook URL</label>
            <input id="edit-fb" type="url" value="${escapeAttr(me.FacebookURL || "")}" />
          </div>
        </div>

        <div class="form-group">
          <label for="edit-photo-file">Replace Photo (optional)</label>
          <input id="edit-photo-file" type="file" accept="image/*" />
        </div>

        <div class="form-group" style="flex-direction:row;align-items:center;gap:8px;">
          <input id="edit-show-contact" type="checkbox" ${String(me.ShowContact || "").toUpperCase() === "TRUE" ? "checked" : ""} style="width:auto;" />
          <label for="edit-show-contact" style="margin:0;">Allow relatives to see my Call / SMS button</label>
        </div>

        <button type="submit" id="save-edit-profile-btn" class="btn-primary full-width">Save Changes</button>
      </form>
    </div>
  `;

  modal.style.display = "flex";
  document.getElementById("close-edit-profile-btn").onclick = () => {
    modal.style.display = "none";
  };
  modal.onclick = (e) => {
    if (e.target === modal) modal.style.display = "none";
  };

  document.getElementById("edit-profile-form").onsubmit = async (e) => {
    e.preventDefault();
    if (isSubmitting) return;
    isSubmitting = true;

    const saveBtn = document.getElementById("save-edit-profile-btn");
    const originalText = saveBtn.textContent;
    saveBtn.disabled = true;
    saveBtn.textContent = "Saving...";

    try {
      let photoBase64 = "";
      let photoMimeType = "";
      const fileInput = document.getElementById("edit-photo-file");
      if (fileInput && fileInput.files && fileInput.files[0]) {
        const file = fileInput.files[0];
        photoMimeType = file.type || "image/jpeg";
        photoBase64 = await readFileAsBase64(file);
      }

      const payload = {
        action: "updateMemberProfile",
        memberId: viewerId,
        sessionToken: viewerSessionToken,
        fullName: document.getElementById("edit-fullname").value.trim(),
        nickname: document.getElementById("edit-nickname").value.trim(),
        birthDate: document.getElementById("edit-birthdate").value.trim(),
        city: document.getElementById("edit-city").value.trim(),
        province: document.getElementById("edit-province").value.trim(),
        occupation: document.getElementById("edit-occupation").value.trim(),
        hobbies: document.getElementById("edit-hobbies").value.trim(),
        sports: document.getElementById("edit-sports").value.trim(),
        phone: document.getElementById("edit-phone").value.trim(),
        facebookURL: document.getElementById("edit-fb").value.trim(),
        showContact: document.getElementById("edit-show-contact").checked,
        photoBase64,
        photoMimeType
      };

      const res = await fetch(API_URL, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (!data.ok) throw new Error(data.error || "Could not update profile");

      modal.style.display = "none";
      await loadTreeData();
      showToast("Profile updated!");
      focusMember(viewerId, true);
    } catch (err) {
      showToast(err.message || "Failed to update profile");
    } finally {
      isSubmitting = false;
      saveBtn.disabled = false;
      saveBtn.textContent = originalText;
    }
  };
}

// ==========================================
// 8. FAMILY TRIVIA GAME (CLUES, AGE, CHILDREN COUNT & BIRTH ORDER)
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

function getDirectChildrenOf(parentPerson) {
  if (!parentPerson) return [];
  const spouses = getSpousesOf(parentPerson);
  const parentGroupIds = new Set([
    parentPerson.MemberID,
    ...spouses.map(s => s.MemberID),
    ...(parentPerson.RelatedToID ? [parentPerson.RelatedToID] : [])
  ]);

  return allMembers
    .filter(m => m.Role === "Descendant" && parentGroupIds.has(m.RelatedToID))
    .sort(compareBirthDates);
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

function getPersonalAgeQuestionsForViewer() {
  const me = allMembers.find(m => m.MemberID === viewerId);
  if (!me) return [];

  const questions = [];
  const addedKeys = new Set();

  const addAgeQuestion = (relative, roleTitle, promptText) => {
    if (!relative || !relative.MemberID) return;
    const age = calculateAgeYears(relative.BirthDate);
    if (age === null) return;

    const key = `${relative.MemberID}:${roleTitle}`;
    if (addedKeys.has(key)) return;
    addedKeys.add(key);

    questions.push({
      mode: "age",
      id: `age-${relative.MemberID}`,
      target: relative,
      age,
      roleTitle,
      prompt: promptText
    });
  };

  const parents = getParentsOf(me);
  parents.forEach(parent => {
    const isFemale = String(parent.Gender || "").toLowerCase() === "female";
    const isMale = String(parent.Gender || "").toLowerCase() === "male";
    const label = isFemale ? "mother" : isMale ? "father" : "parent";
    const display = parent.Nickname ? `${parent.FullName} (${parent.Nickname})` : parent.FullName;
    addAgeQuestion(parent, label, `How old is your ${label} (${display})?`);
  });

  const grandparents = [];
  parents.forEach(p => {
    getParentsOf(p).forEach(gp => {
      if (!grandparents.some(existing => existing.MemberID === gp.MemberID)) {
        grandparents.push(gp);
      }
    });
  });

  grandparents.forEach(gp => {
    const isFemale = String(gp.Gender || "").toLowerCase() === "female";
    const isMale = String(gp.Gender || "").toLowerCase() === "male";
    const title = isFemale ? "lola" : isMale ? "lolo" : "grandparent";
    const display = gp.Nickname ? `${gp.FullName} (${gp.Nickname})` : gp.FullName;
    addAgeQuestion(gp, title, `How old is your ${title} (${display})?`);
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

  const extraFallbacks = ["Panganay (1st)", "#2", "#3", "#4", "#5", "Bunso (#6)"];
  for (const fb of extraFallbacks) {
    if (pool.size >= 4) break;
    pool.add(fb);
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

function openFamilyGame() {
  const overlay = document.getElementById("game-overlay");
  if (!overlay) return;
  gameState.score = 0;
  gameState.streak = 0;
  gameState.round = 0;
  gameState.recentIds = [];
  overlay.style.display = "flex";
  startNextGameRound();
}

function closeFamilyGame() {
  const overlay = document.getElementById("game-overlay");
  if (overlay) overlay.style.display = "none";
}

function pickFreshItem(items, keyFn) {
  const fresh = items.filter(it => !gameState.recentIds.includes(keyFn(it)));
  const pool = fresh.length ? fresh : items;
  return pool[Math.floor(Math.random() * pool.length)];
}

function startNextGameRound() {
  const container = document.getElementById("game-content");
  if (!container) return;

  const ageQs = getPersonalAgeQuestionsForViewer();
  const childrenQs = getChildrenCountQuestions();
  const orderQs = getBirthOrderQuestions();
  const playable = getPlayableMembers();

  const availableModes = [];
  if (ageQs.length) availableModes.push("age");
  if (childrenQs.length) availableModes.push("children-count");
  if (orderQs.length) availableModes.push("birth-order");
  if (playable.length >= 2 && allMembers.length >= 2) availableModes.push("who");

  if (!availableModes.length) {
    container.innerHTML = `
      <h2 style="margin:0 0 8px;">🎮 Family Trivia</h2>
      <p class="modal-sub">Add more family details (like birthdates, hobbies, sports, or relationships) to unlock more rounds!</p>
      <button type="button" class="btn-primary full-width" onclick="closeFamilyGame()">Back to Tree</button>
    `;
    return;
  }

  gameState.round += 1;
  gameState.answered = false;

  const chosenMode = availableModes[(gameState.round - 1) % availableModes.length];

  if (chosenMode === "age") {
    const q = pickFreshItem(ageQs, item => item.id);
    gameState.recentIds = [...gameState.recentIds.slice(-5), q.id];
    gameState.currentTarget = {
      ...q.target,
      _gameMode: "age",
      _correctAge: q.age
    };
    const options = buildAgeOptions(q.age);
    gameState.options = options;
    const bdayMonthDay = formatMonthDay(q.target.BirthDate);

    container.innerHTML = `
      <div class="game-header">
        <div>
          <h2 style="margin:0;">🎮 Family Age Check</h2>
          <div class="modal-sub" style="margin:2px 0 0;">Round ${gameState.round} • ${escapeHtml(q.prompt)}</div>
        </div>
        <div class="game-stats">
          <span class="game-pill">⭐ ${gameState.score} pts</span>
          <span class="game-pill">🔥 ${gameState.streak}</span>
        </div>
      </div>

      <div class="clue-box">
        <div class="section-label" style="margin-top:0;">Hint</div>
        <ul class="clue-list">
          <li><strong>Relation to you:</strong> Your ${escapeHtml(q.roleTitle)}</li>
          ${bdayMonthDay ? `<li><strong>Birthday:</strong> ${escapeHtml(bdayMonthDay)}</li>` : ""}
          ${q.target.City ? `<li><strong>Location:</strong> ${escapeHtml(q.target.City)}</li>` : ""}
        </ul>
      </div>

      <div class="game-options">
        ${options.map(opt => `
          <button type="button" class="game-option-btn" data-option-id="${escapeAttr(opt.id)}" onclick="submitGameGuess('${escapeAttr(opt.id)}')">
            <span><strong>${escapeHtml(opt.label)}</strong></span>
            <span class="game-opt-arrow">→</span>
          </button>
        `).join("")}
      </div>
      <div id="game-feedback" class="game-feedback" style="display:none;"></div>
    `;
    return;
  }

  if (chosenMode === "children-count") {
    const q = pickFreshItem(childrenQs, item => item.id);
    gameState.recentIds = [...gameState.recentIds.slice(-5), q.id];
    gameState.currentTarget = {
      ...q.target,
      _gameMode: "children-count",
      _correctCount: q.count,
      _coupleLabel: q.coupleLabel
    };
    const options = buildNumberOptions(q.count);
    gameState.options = options;

    container.innerHTML = `
      <div class="game-header">
        <div>
          <h2 style="margin:0;">🎮 Children Count</h2>
          <div class="modal-sub" style="margin:2px 0 0;">Round ${gameState.round} • ${escapeHtml(q.prompt)}</div>
        </div>
        <div class="game-stats">
          <span class="game-pill">⭐ ${gameState.score} pts</span>
          <span class="game-pill">🔥 ${gameState.streak}</span>
        </div>
      </div>

      <div class="clue-box">
        <div class="section-label" style="margin-top:0;">Context</div>
        <ul class="clue-list">
          <li><strong>Parent / Couple:</strong> ${escapeHtml(q.coupleLabel)}</li>
          <li><strong>Branch Type:</strong> ${q.isRoot ? "Root Generation" : "Family Branch"}</li>
        </ul>
      </div>

      <div class="game-options">
        ${options.map(opt => `
          <button type="button" class="game-option-btn" data-option-id="${escapeAttr(opt.id)}" onclick="submitGameGuess('${escapeAttr(opt.id)}')">
            <span><strong>${escapeHtml(opt.label)}</strong></span>
            <span class="game-opt-arrow">→</span>
          </button>
        `).join("")}
      </div>
      <div id="game-feedback" class="game-feedback" style="display:none;"></div>
    `;
    return;
  }

  if (chosenMode === "birth-order") {
    const q = pickFreshItem(orderQs, item => item.id);
    gameState.recentIds = [...gameState.recentIds.slice(-5), q.id];
    const options = buildBirthOrderOptions(q.orderIndex, q.totalSiblings);
    const correctOpt = options.find(o => o.rawLabel === q.correctOrderLabel) || options[0];

    gameState.currentTarget = {
      ...q.target,
      _gameMode: "birth-order",
      _correctOptionId: correctOpt.id,
      _correctOrderLabel: q.correctOrderLabel,
      _memberLabel: q.memberLabel,
      _parentLabel: q.parentLabel
    };
    gameState.options = options;
    const bdayMonthDay = formatMonthDay(q.target.BirthDate);

    container.innerHTML = `
      <div class="game-header">
        <div>
          <h2 style="margin:0;">🎮 Birth Order</h2>
          <div class="modal-sub" style="margin:2px 0 0;">Round ${gameState.round} • ${escapeHtml(q.prompt)}</div>
        </div>
        <div class="game-stats">
          <span class="game-pill">⭐ ${gameState.score} pts</span>
          <span class="game-pill">🔥 ${gameState.streak}</span>
        </div>
      </div>

      <div class="clue-box">
        <div class="section-label" style="margin-top:0;">Clues</div>
        <ul class="clue-list">
          <li><strong>Parent / Couple:</strong> ${escapeHtml(q.parentLabel)}</li>
          <li><strong>Total Siblings:</strong> ${q.totalSiblings}</li>
          ${bdayMonthDay ? `<li><strong>Birthday:</strong> ${escapeHtml(bdayMonthDay)}</li>` : ""}
        </ul>
      </div>

      <div class="game-options">
        ${options.map(opt => `
          <button type="button" class="game-option-btn" data-option-id="${escapeAttr(opt.id)}" onclick="submitGameGuess('${escapeAttr(opt.id)}')">
            <span><strong>${escapeHtml(opt.label)}</strong></span>
            <span class="game-opt-arrow">→</span>
          </button>
        `).join("")}
      </div>
      <div id="game-feedback" class="game-feedback" style="display:none;"></div>
    `;
    return;
  }

  const target = pickFreshItem(playable, item => `who-${item.MemberID}`);
  gameState.recentIds = [...gameState.recentIds.slice(-5), `who-${target.MemberID}`];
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
        <div class="modal-sub" style="margin:2px 0 0;">Round ${gameState.round} • Pick who matches the clues</div>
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
            data-option-id="${escapeAttr(opt.MemberID)}"
            onclick="submitGameGuess('${escapeAttr(opt.MemberID)}')"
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

    feedback.style.display = "block";
    feedback.innerHTML = `
      <div style="margin-bottom:10px;">${message}</div>
      <div class="game-footer-actions">
        <button type="button" class="btn-secondary" onclick="locateGameWinnerOnTree('${escapeAttr(target.MemberID)}')">🌲 Show on Tree</button>
        <button type="button" class="btn-primary" onclick="startNextGameRound()">Next Round →</button>
      </div>
    `;
  }
}

function locateGameWinnerOnTree(memberId) {
  closeFamilyGame();
  focusMember(memberId, true);
}

// ==========================================
// 9. STEP-BY-STEP "JOIN TREE" WIZARD MODAL
// ==========================================
let currentJoinRole = "Descendant";
let currentWizardStep = 1;

function openJoinModal(defaultRole = "Descendant") {
  const overlay = document.getElementById("join-overlay");
  if (!overlay) return;

  const form = document.getElementById("join-form");
  if (form) form.reset();

  setJoinRole(defaultRole);
  populateParentSelect();
  setWizardStep(1);
  overlay.style.display = "flex";
}

function closeJoinModal() {
  const overlay = document.getElementById("join-overlay");
  if (overlay) overlay.style.display = "none";
}

function setJoinRole(role) {
  currentJoinRole = role === "Spouse" ? "Spouse" : "Descendant";

  const roleInput = document.getElementById("join-role");
  if (roleInput) roleInput.value = currentJoinRole;

  const childBtn = document.getElementById("role-child-btn");
  const spouseBtn = document.getElementById("role-spouse-btn");
  if (childBtn) childBtn.classList.toggle("active", currentJoinRole === "Descendant");
  if (spouseBtn) spouseBtn.classList.toggle("active", currentJoinRole === "Spouse");

  const parentLabel = document.getElementById("parent-select-label");
  const parentFilterWrap = document.getElementById("parent-filter-wrap");
  if (parentLabel) {
    parentLabel.textContent =
      currentJoinRole === "Descendant"
        ? "Who is your parent / connection in the tree? *"
        : "Who is your spouse / partner in the tree? *";
  }
  if (parentFilterWrap) {
    parentFilterWrap.style.display = currentJoinRole === "Descendant" ? "flex" : "none";
  }

  populateParentSelect();
}

function populateParentSelect() {
  const filterSelect = document.getElementById("parent-filter-select");
  const parentSelect = document.getElementById("parent-select");
  if (!parentSelect) return;

  const filterValue = filterSelect ? filterSelect.value : "";
  let candidates = allMembers.slice();

  if (currentJoinRole === "Descendant") {
    candidates = candidates.filter(m => m.Role !== "Spouse");
    if (filterValue) {
      const descendantsOfFilter = allMembers.filter(
        m => m.Role === "Descendant" && m.RelatedToID === filterValue
      );
      const allowedIds = new Set([filterValue, ...descendantsOfFilter.map(d => d.MemberID)]);
      candidates = candidates.filter(m => allowedIds.has(m.MemberID));
    }
  }

  candidates.sort((a, b) => String(a.FullName || "").localeCompare(String(b.FullName || "")));

  parentSelect.innerHTML =
    `<option value="">-- Select a family member --</option>` +
    candidates
      .map(m => {
        const nick = m.Nickname ? ` (${m.Nickname})` : "";
        return `<option value="${escapeAttr(m.MemberID)}">${escapeHtml(m.FullName + nick)}</option>`;
      })
      .join("");

  if (filterSelect) {
    const topBranches = allMembers.filter(m => m.Role === "Root" || !m.RelatedToID);
    const currentFilterVal = filterSelect.value;
    filterSelect.innerHTML =
      `<option value="">All branches</option>` +
      topBranches
        .map(b => {
          const nick = b.Nickname ? ` (${b.Nickname})` : "";
          return `<option value="${escapeAttr(b.MemberID)}">${escapeHtml(b.FullName + nick)}</option>`;
        })
        .join("");
    filterSelect.value = currentFilterVal;
    filterSelect.onchange = () => populateParentSelect();
  }
}

function setWizardStep(stepNum) {
  currentWizardStep = Math.max(1, Math.min(3, Number(stepNum) || 1));

  document.querySelectorAll(".form-step").forEach(stepEl => {
    const s = Number(stepEl.getAttribute("data-step"));
    stepEl.style.display = s === currentWizardStep ? "block" : "none";
  });

  document.querySelectorAll(".wizard-step-pill").forEach(pill => {
    const s = Number(pill.getAttribute("data-step"));
    pill.classList.toggle("active", s === currentWizardStep);
    pill.classList.toggle("done", s < currentWizardStep);
  });
}

function nextWizardStep() {
  if (currentWizardStep === 1) {
    const relId = (document.getElementById("parent-select")?.value || "").trim();
    if (!relId) {
      showToast("Please choose who you are connected to in the tree.");
      return;
    }
    setWizardStep(2);
    return;
  }

  if (currentWizardStep === 2) {
    const fullName = (document.getElementById("fullname")?.value || "").trim();
    if (!fullName) {
      showToast("Please enter your Full Name first.");
      return;
    }
    setWizardStep(3);
  }
}

function prevWizardStep() {
  setWizardStep(currentWizardStep - 1);
}

function addChipValue(inputId, value) {
  const input = document.getElementById(inputId);
  if (!input) return;

  const existing = input.value
    .split(",")
    .map(s => s.trim())
    .filter(Boolean);

  if (!existing.some(item => item.toLowerCase() === value.toLowerCase())) {
    existing.push(value);
    input.value = existing.join(", ");
  }
}

async function handleJoinSubmit(e) {
  e.preventDefault();
  if (isSubmitting) return;

  const relatedToId = (document.getElementById("parent-select")?.value || "").trim();
  const fullName = (document.getElementById("fullname")?.value || "").trim();

  if (!relatedToId) {
    setWizardStep(1);
    showToast("Please select your family connection.");
    return;
  }
  if (!fullName) {
    setWizardStep(2);
    showToast("Full Name is required.");
    return;
  }

  isSubmitting = true;
  const submitBtn = document.getElementById("submit-join-btn");
  const originalText = submitBtn ? submitBtn.textContent : "Join Tree";
  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.textContent = "Saving...";
  }

  try {
    let photoBase64 = "";
    let photoMimeType = "";
    const fileInput = document.getElementById("photo-file");
    if (fileInput && fileInput.files && fileInput.files[0]) {
      const file = fileInput.files[0];
      photoMimeType = file.type || "image/jpeg";
      photoBase64 = await readFileAsBase64(file);
    }

    const payload = {
      action: "addMember",
      role: currentJoinRole,
      relatedToId,
      fullName,
      nickname: (document.getElementById("nickname")?.value || "").trim(),
      gender: (document.getElementById("gender")?.value || "").trim(),
      birthDate: (document.getElementById("birthdate")?.value || "").trim(),
      city: (document.getElementById("city")?.value || "").trim(),
      province: (document.getElementById("province")?.value || "").trim(),
      occupation: (document.getElementById("occupation")?.value || "").trim(),
      hobbies: (document.getElementById("hobbies")?.value || "").trim(),
      sports: (document.getElementById("sports")?.value || "").trim(),
      phone: (document.getElementById("phone")?.value || "").trim(),
      facebookURL: (document.getElementById("facebook")?.value || "").trim(),
      showContact: Boolean(document.getElementById("show-contact")?.checked),
      photoBase64,
      photoMimeType
    };

    const res = await fetch(API_URL, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify(payload)
    });
    const data = await res.json();
    if (!data.ok) throw new Error(data.error || "Failed to add member");

    if (data.memberId) {
      saveViewerSession(data.memberId, data.sessionToken || "");
    }

    closeJoinModal();
    await loadTreeData();
    showToast(`Welcome to the Bernaldez Family Tree, ${fullName}!`);
    if (data.memberId) {
      focusMember(data.memberId, false);
    }
  } catch (err) {
    console.error(err);
    showToast(err.message || "Could not save profile. Please try again.");
  } finally {
    isSubmitting = false;
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.textContent = originalText;
    }
  }
}

// ==========================================
// 10. QR CODE MODAL
// ==========================================
function openQrModal() {
  const overlay = document.getElementById("qr-overlay");
  const box = document.getElementById("qrcode-box");
  const urlLabel = document.getElementById("qr-url-text");
  if (!overlay || !box) return;

  const shareUrl = window.location.href;
  if (urlLabel) urlLabel.textContent = shareUrl;
  box.innerHTML = "";

  if (typeof QRCode !== "undefined") {
    new QRCode(box, {
      text: shareUrl,
      width: 180,
      height: 180
    });
  } else {
    box.innerHTML = `<p style="font-size:0.84rem;color:var(--muted);">Share link: ${escapeHtml(shareUrl)}</p>`;
  }

  overlay.style.display = "flex";
}

function closeQrModal() {
  const overlay = document.getElementById("qr-overlay");
  if (overlay) overlay.style.display = "none";
}

// ==========================================
// 11. HELPERS & TOAST
// ==========================================
function getInitials(name) {
  const parts = String(name || "?").trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function createInitialsAvatar(initials) {
  const div = document.createElement("div");
  div.className = "avatar";
  div.textContent = initials;
  return div;
}

function sanitizeUrl(url) {
  const s = String(url || "").trim();
  if (!s) return "";
  if (/^https?:\/\//i.test(s) || s.startsWith("data:image/")) return s;
  return "";
}

function readFileAsBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || "");
      const commaIdx = result.indexOf(",");
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function escapeAttr(str) {
  return escapeHtml(str);
}

function showToast(message) {
  let toast = document.getElementById("app-toast");
  if (!toast) {
    toast = document.createElement("div");
    toast.id = "app-toast";
    toast.style.cssText =
      "position:fixed;bottom:22px;left:50%;transform:translateX(-50%);z-index:99;" +
      "background:var(--ink);color:var(--surface);padding:10px 16px;border-radius:10px;" +
      "font-size:0.86rem;font-weight:600;box-shadow:var(--shadow-lg);max-width:90vw;text-align:center;";
    document.body.appendChild(toast);
  }
  toast.textContent = message;
  toast.style.display = "block";

  clearTimeout(showToast._timer);
  showToast._timer = setTimeout(() => {
    toast.style.display = "none";
  }, 3200);
}
