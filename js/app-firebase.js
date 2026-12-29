// ── 날짜 헬퍼 (시간대 안전) ────────────────────────────────
const ymd = d => {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
};
const today = () => ymd(new Date());

// "YYYY-MM-DD" 문자열을 new Date(string)으로 바로 넘기면 스펙상 UTC 자정으로 해석된다.
// 한국(UTC+9)에서는 이게 실제로 그 날짜의 09:00으로 취급되는 셈이라, new Date(y,m,d)로 만든
// 로컬 자정 Date와 비교할 때(챌린지 시작일 경계, 주차 계산 등) 미묘하게 어긋날 수 있다.
// 항상 이 함수로 파싱하면 "그 날짜의 로컬 자정"으로 일관되게 처리된다.
function parseLocalDate(dateStr) {
  const [y, m, d] = String(dateStr).split('-').map(Number);
  return new Date(y, m - 1, d);
}

function ymdOffset(days) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return ymd(d);
}

const TEXT_SIZE_LEVELS = ['', 'text-lg', 'text-xl'];
const TEXT_SIZE_LABELS = { '': '', 'text-lg': '크게', 'text-xl': '아주크게' };
function applyTextSize(level) {
  document.body.classList.remove('text-lg', 'text-xl');
  if (level) document.body.classList.add(level);
  const ind = document.getElementById('text-size-indicator');
  if (ind) ind.textContent = level ? `(${TEXT_SIZE_LABELS[level]})` : '';
}
(function initTextSize() {
  const saved = localStorage.getItem('textSizeLevel') || '';
  const apply = () => applyTextSize(TEXT_SIZE_LEVELS.includes(saved) ? saved : '');
  if (document.body) apply();
  else document.addEventListener('DOMContentLoaded', apply);
})();
window.cycleTextSize = function() {
  const current = TEXT_SIZE_LEVELS.find(l => l && document.body.classList.contains(l)) || '';
  const idx = (TEXT_SIZE_LEVELS.indexOf(current) + 1) % TEXT_SIZE_LEVELS.length;
  const next = TEXT_SIZE_LEVELS[idx];
  applyTextSize(next);
  try { localStorage.setItem('textSizeLevel', next); } catch (e) {}
};

function applyTheme(mode) {
  if (mode) document.documentElement.setAttribute('data-theme', mode);
  else document.documentElement.removeAttribute('data-theme');
  const btn = document.getElementById('theme-toggle-btn');
  if (!btn) return;
  const isDark = mode === 'dark' || (!mode && window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
  btn.textContent = isDark ? '☀️' : '🌙';
}
(function initTheme() {
  let saved = null;
  try { saved = localStorage.getItem('themeMode'); } catch (e) {}
  const apply = () => applyTheme(saved);
  if (document.body) apply();
  else document.addEventListener('DOMContentLoaded', apply);
})();
window.toggleTheme = function() {
  const currentlyDark = document.documentElement.getAttribute('data-theme') === 'dark'
    || (!document.documentElement.getAttribute('data-theme') && window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
  const next = currentlyDark ? 'light' : 'dark';
  applyTheme(next);
  try { localStorage.setItem('themeMode', next); } catch (e) {}
};

// 기본값(새 사용자·옛 문서에 없는 필드를 채울 때 씀)
function defaultUserData() {
  return {
    startDate: today(),
    completedDays: {},
    journals: {},
    practiceSeconds: {},
    onboarded: false,
    growthMilestonesShown: [],
    streakFreezes: {},
    streakFreezeUsedWeeks: {},
    longestStreak: 0
  };
}

// 서버에서 기록을 제대로 불러왔는지: 'pending'(불러오는 중) | 'ok' | 'failed'
// 'ok'일 때만 서버에 씁니다. 불러오기에 실패한 채로 저장하면, 화면의 빈 기록이
// 서버의 진짜 기록을 덮어쓸 수 있기 때문입니다.
let dataLoadState = 'pending';
function canWrite() { return dataLoadState === 'ok'; }

// 저장이 막혔거나 실패했을 때 상황에 맞는 안내를 띄웁니다.
function alertSaveFailed(defaultMsg) {
  if (dataLoadState === 'failed') {
    alert('⚠️ 서버에서 기록을 불러오지 못해서, 기록을 지키기 위해 저장을 멈춰 두었어요.\n인터넷 연결을 확인한 뒤 위쪽의 「불러오기 실패」 표시를 누르거나 앱을 다시 열어 주세요.');
  } else if (dataLoadState === 'pending') {
    alert('아직 기록을 불러오는 중이에요. 잠시 후 다시 눌러 주세요.');
  } else {
    alert(defaultMsg);
  }
}

let userData = {
  startDate: today(),
  completedDays: {},
  journals: {},
  practiceSeconds: {},
  onboarded: false,
  growthMilestonesShown: [], // 이미 보여준 성장 마일스톤 배너(5,10,20...) 기록 — 중복 표시 방지
  streakFreezes: {},         // 자동으로 동결된 날짜 { 'YYYY-MM-DD': true } — 스트릭 계산에만 쓰이고 통계엔 영향 없음
  streakFreezeUsedWeeks: {}, // 이미 프리즈를 쓴 주차 { 1: true, ... } — 주당 1회 제한
  longestStreak: 0           // 역대 최장 스트릭(PR)
};

function setSyncStatus(status) {
  const badge = document.getElementById('sync-badge');
  const text  = document.getElementById('sync-text');
  if (!badge) return;
  // 불러오기에 실패한 상태라면, 다른 동작이 '동기화됨'으로 덮어쓰지 않게 경고를 유지합니다.
  if (dataLoadState === 'failed' && status !== 'syncing') status = 'error';
  badge.className = 'sync-badge ' + status;
  text.textContent = status === 'syncing' ? '동기화 중...'
    : status === 'error' ? '⚠ 불러오기 실패 · 눌러서 다시 시도'
    : '동기화됨';
  badge.onclick = status === 'error' ? () => location.reload() : null;
  badge.style.cursor = status === 'error' ? 'pointer' : '';
}

// 성공하면 true, 여러 번 시도해도 실패하면 false.
// 실패하면 dataLoadState='failed'가 되어 이후 모든 저장이 막힙니다(빈 기록으로 덮어쓰기 방지).
window.loadUserData = async function(uid) {
  dataLoadState = 'pending';
  setSyncStatus('syncing');
  const ref = window._doc(window._db, 'users', uid);
  const MAX_LOAD_TRIES = 3;
  for (let attempt = 1; attempt <= MAX_LOAD_TRIES; attempt++) {
    try {
      const snap = await window._getDoc(ref);
      if (snap.exists()) {
        // 옛 문서에 없는 필드는 기본값으로 채우고, 있는 값은 그대로 씁니다.
        const d = snap.data() || {};
        const base = defaultUserData();
        userData = { ...base, ...d };
        for (const k of ['completedDays', 'journals', 'practiceSeconds', 'streakFreezes', 'streakFreezeUsedWeeks']) {
          if (!userData[k] || typeof userData[k] !== 'object') userData[k] = {};
        }
        if (!Array.isArray(userData.growthMilestonesShown)) userData.growthMilestonesShown = [];
        userData.longestStreak = userData.longestStreak || 0;
      } else {
        // 서버가 "문서 없음"이라고 분명히 답한 경우에만 새 기록을 만듭니다(처음 쓰는 사용자).
        userData = defaultUserData();
        await window._setDoc(ref, userData);
      }
      dataLoadState = 'ok';
      setSyncStatus('synced');
      return true;
    } catch (e) {
      console.error(`데이터 로드 오류 (시도 ${attempt}/${MAX_LOAD_TRIES}):`, e);
      if (attempt < MAX_LOAD_TRIES) await new Promise(r => setTimeout(r, 1000 * attempt));
    }
  }
  dataLoadState = 'failed';
  setSyncStatus('error');
  alert('⚠️ 서버에서 연습 기록을 불러오지 못했어요.\n\n기존 기록을 지키기 위해 지금은 저장을 멈춰 둘게요. (기록은 서버에 그대로 있어요)\n인터넷 연결을 확인한 뒤 위쪽의 「불러오기 실패」 표시를 누르거나 앱을 다시 열어 주세요.');
  return false;
};

// 저장 성공 시 true, 실패 시 false를 반환합니다.
// (이전에는 실패해도 조용히 넘어가서, 호출한 쪽이 "성공했다"고 착각하는 문제가 있었습니다)
async function saveUserData() {
  const user = window._currentUser;
  if (!user) return false;
  if (!canWrite()) { console.warn('기록을 불러오지 못한 상태라 저장하지 않았습니다.'); return false; }
  try {
    setSyncStatus('syncing');
    const ref = window._doc(window._db, 'users', user.uid);
    await window._setDoc(ref, userData);
    setSyncStatus('synced');
    return true;
  } catch(e) {
    console.error('저장 오류:', e);
    setSyncStatus('synced'); // 배지는 계속 정상 표시하되, 실제 실패는 아래에서 처리
    return false;
  }
}

// 1분마다 도는 자동저장 전용 — practiceSeconds 필드 하나만 부분 갱신합니다.
// (전체 저장(setDoc)은 84일치 journals·completedDays 등을 매번 통째로 다시 보내는데,
//  자동저장은 훨씬 자주 실행되므로 updateDoc으로 해당 필드만 보내 트래픽/쓰기 비용을 줄입니다)
// 문서가 아직 없는 경우(updateDoc 실패)에는 전체 저장으로 자동 대체합니다.
async function saveUserDataPartial(fields) {
  const user = window._currentUser;
  if (!user) return false;
  if (!canWrite()) return false;
  try {
    setSyncStatus('syncing');
    const ref = window._doc(window._db, 'users', user.uid);
    await window._updateDoc(ref, fields);
    setSyncStatus('synced');
    return true;
  } catch (e) {
    // 문서가 아직 없거나(신규 사용자) 기타 사유로 실패하면, 안전하게 전체 저장으로 재시도
    console.warn('부분 저장 실패 — 전체 저장으로 재시도합니다:', e);
    return await saveUserData();
  }
}

const MAX_BACKUPS = 10;

async function createBackupSnapshot(kind) {
  const user = window._currentUser;
  if (!user) return null;
  if (!canWrite()) return null;
  try {
    const ts = new Date();
    const stamp = ymd(ts) + '_' + String(ts.getHours()).padStart(2,'0') + String(ts.getMinutes()).padStart(2,'0') + String(ts.getSeconds()).padStart(2,'0');
    const backupId = `${kind}-${stamp}`;
    const ref = window._doc(window._db, 'users', user.uid, 'backups', backupId);
    await window._setDoc(ref, {
      kind,
      savedAt: ts.toISOString(),
      startDate: userData.startDate || null,
      completedDays: userData.completedDays || {},
      journals: userData.journals || {},
      practiceSeconds: userData.practiceSeconds || {},
      streakFreezes: userData.streakFreezes || {},
      streakFreezeUsedWeeks: userData.streakFreezeUsedWeeks || {},
      longestStreak: userData.longestStreak || 0,
    });
    return backupId;
  } catch (e) {
    console.error('자동 백업 저장 오류:', e);
    return null;
  }
}

async function pruneOldBackups() {
  const user = window._currentUser;
  if (!user) return;
  if (!canWrite()) return;
  try {
    const col = window._collection(window._db, 'users', user.uid, 'backups');
    const snap = await window._getDocs(col);
    const docs = [];
    snap.forEach(d => docs.push({ id: d.id, savedAt: (d.data() || {}).savedAt || '' }));
    docs.sort((a, b) => b.savedAt.localeCompare(a.savedAt));
    const toDelete = docs.slice(MAX_BACKUPS);
    for (const d of toDelete) {
      try { await window._deleteDoc(window._doc(window._db, 'users', user.uid, 'backups', d.id)); }
      catch (e) { console.error('오래된 백업 삭제 오류:', e); }
    }
  } catch (e) {
    console.error('백업 정리 오류:', e);
  }
}

async function maybeAutoBackup() {
  const last = userData.lastAutoBackup;
  const gap = last ? Math.round((parseLocalDate(today()) - parseLocalDate(last)) / 864e5) : 999;
  if (gap < 7) return;
  const id = await createBackupSnapshot('auto');
  if (id) {
    userData.lastAutoBackup = today();
    await saveUserData();
    pruneOldBackups();
  }
}

async function renderBackupList() {
  const el = document.getElementById('backup-list');
  if (!el) return;
  const user = window._currentUser;
  if (!user) { el.innerHTML = '<div class="backup-empty">로그인이 필요합니다</div>'; return; }
  el.innerHTML = '<div class="backup-empty">불러오는 중...</div>';
  try {
    const col = window._collection(window._db, 'users', user.uid, 'backups');
    const snap = await window._getDocs(col);
    const docs = [];
    snap.forEach(d => docs.push({ id: d.id, ...d.data() }));
    if (docs.length === 0) {
      el.innerHTML = '<div class="backup-empty">아직 자동 백업이 없어요. 앱을 사용하면서 7일마다 자동으로 쌓여요.</div>';
      return;
    }
    docs.sort((a, b) => (b.savedAt || '').localeCompare(a.savedAt || ''));
    el.innerHTML = docs.map(b => {
      const dt = b.savedAt ? new Date(b.savedAt) : null;
      const dateStr = dt ? `${dt.getFullYear()}.${String(dt.getMonth()+1).padStart(2,'0')}.${String(dt.getDate()).padStart(2,'0')} ${String(dt.getHours()).padStart(2,'0')}:${String(dt.getMinutes()).padStart(2,'0')}` : b.id;
      const doneCnt = Object.values(b.completedDays || {}).filter(Boolean).length;
      const badge = b.kind === 'prereset' ? '<span class="backup-item-badge">초기화 직전</span>' : '';
      return `<div class="backup-item">
        <div class="backup-item-info">
          <div class="backup-item-date">${dateStr}${badge}</div>
          <div class="backup-item-meta">완료 ${doneCnt}일 기록됨</div>
        </div>
        <button class="btn-backup-restore" onclick="restoreFromBackup('${b.id}')">이 시점으로 복원</button>
      </div>`;
    }).join('');
  } catch (e) {
    console.error('백업 목록 조회 오류:', e);
    el.innerHTML = '<div class="backup-empty">백업 목록을 불러오지 못했어요.</div>';
  }
}

window.restoreFromBackup = async function(backupId) {
  const user = window._currentUser;
  if (!user) return;
  if (!canWrite()) { alertSaveFailed(''); return; }
  if (!confirm('이 백업 시점으로 복원하면 현재 기록이 이 백업 내용으로 덮어써집니다.\n(복원 전 상태도 자동으로 한 번 더 백업해둘게요)\n\n정말 복원하시겠어요?')) return;
  try {
    await createBackupSnapshot('prerestore');
    const ref = window._doc(window._db, 'users', user.uid, 'backups', backupId);
    const snap = await window._getDoc(ref);
    if (!snap.exists()) { alert('백업 데이터를 찾을 수 없어요.'); return; }
    const b = snap.data();
    userData.startDate = b.startDate || today();
    userData.completedDays = b.completedDays || {};
    userData.journals = b.journals || {};
    userData.practiceSeconds = b.practiceSeconds || {};
    userData.streakFreezes = b.streakFreezes || {};
    userData.streakFreezeUsedWeeks = b.streakFreezeUsedWeeks || {};
    userData.longestStreak = b.longestStreak || 0;
    if (!(await saveUserData())) {
      alert('⚠️ 복원 내용을 저장하지 못했어요. 인터넷 연결을 확인하고 다시 시도해주세요.');
      location.reload();
      return;
    }
    alert('✅ 복원되었습니다!');
    location.reload();
  } catch (e) {
    console.error('복원 오류:', e);
    alert('복원 중 문제가 생겼어요. 다시 시도해주세요.');
  }
};

window.loginWithGoogle = async function() {
  const btn     = document.getElementById('btn-login');
  const loading = document.getElementById('login-loading');
  btn.style.display     = 'none';
  loading.style.display = 'block';
  try {
    const provider = new window._GoogleAuthProvider();
    await window._signInWithPopup(window._auth, provider);
  } catch(e) {
    if (e.code === 'auth/popup-blocked' ||
        e.code === 'auth/popup-closed-by-user' ||
        e.code === 'auth/cancelled-popup-request') {
      try {
        const provider = new window._GoogleAuthProvider();
        await window._signInWithRedirect(window._auth, provider);
      } catch(e2) {
        console.error('redirect 오류:', e2);
        btn.style.display     = 'flex';
        loading.style.display = 'none';
        alert('로그인 중 오류가 발생했습니다. 다시 시도해주세요.');
      }
    } else {
      console.error('로그인 오류:', e.code);
      btn.style.display     = 'flex';
      loading.style.display = 'none';
    }
  }
};

window.logout = async function() {
  if (confirm('로그아웃 하시겠습니까?')) {
    await window._signOut(window._auth);
  }
};

window.startReset = function() {
  const cntEl = document.getElementById('reset-count');
  if (cntEl) cntEl.textContent = `${doneCount()}일치`;
  const input = document.getElementById('reset-confirm-input');
  if (input) input.value = '';
  const btn = document.getElementById('reset-final-btn');
  if (btn) btn.disabled = true;
  document.getElementById('reset-modal').classList.remove('hidden');
};
window.closeResetModal = function() {
  document.getElementById('reset-modal').classList.add('hidden');
};
window.checkResetInput = function() {
  const input = document.getElementById('reset-confirm-input');
  const btn = document.getElementById('reset-final-btn');
  if (!input || !btn) return;
  btn.disabled = (input.value.trim() !== '초기화');
};
window.confirmReset = async function() {
  const input = document.getElementById('reset-confirm-input');
  if (!input || input.value.trim() !== '초기화') return;
  closeResetModal();
  await createBackupSnapshot('prereset');
  await doReset();
  alert('✅ 초기화 완료! 오늘부터 Day 1입니다.\n(혹시 실수였다면, 통계 탭의 "자동 백업 기록"에서 방금 전 상태로 복원할 수 있어요)');
};

async function doReset() {
  if (!canWrite()) { alertSaveFailed(''); return; }
  userData = { startDate: today(), completedDays: {}, journals: {}, practiceSeconds: {}, onboarded: true, streakFreezes: {}, streakFreezeUsedWeeks: {}, longestStreak: 0 };
  await saveUserData();
  clearInterval(runIv); runIv = null; tRun = false; releaseWakeLock();
  tSec = timerTotal; swSec = 0; swSecAutoSaved = 0;
  breakShown = false; tDoneShown = false;
  setTimerBtnLabel('시작');
  document.getElementById('timer-done').classList.remove('show');
  tUpd(); swUpd(); practiceUpd();
  document.getElementById('weakness-input').value = '';
  document.getElementById('feedback-input').value = '';
  autoGrowTextarea(document.getElementById('feedback-input'));
  selfScore = null; selfCheckOld = null;
  document.getElementById('nextfix-input').value = '';
  if (typeof renderSelfCheck === 'function') renderSelfCheck();
  const preview = document.getElementById('upload-preview');
  if (preview) { preview.src = ''; preview.style.display = 'none'; preview.classList.add('collapsed'); }
  uploadedImg = null;
  uploadedThumb = null;
  galleryCache = null;
  journalDate = today();
  const hint = document.getElementById('upload-preview-hint');
  if (hint) hint.classList.remove('show');
  const ai = document.getElementById('ai-result');
  if (ai) { ai.innerHTML = ''; ai.classList.remove('show'); }
  const n = inRound(currentMissionAbs()), { w, d } = wkDay(n);
  selW = w; selD = d;
  updateDash();
  initWeekTabs();
  renderMission();
  renderCalendar();
  if (typeof renderStats === 'function') renderStats();
}

const dayFromStart = () => {
  const d = Math.floor((parseLocalDate(today()) - parseLocalDate(userData.startDate)) / 864e5) + 1;
  return Math.min(Math.max(d, 1), 84);
};
const wkDay    = n => ({ w: Math.min(Math.ceil(n/7), 12), d: Math.min(((n-1)%7)+1, 7) });

// ── 진도: 날짜가 아니라 "완료한 날 수"로 다음 미션을 정함 ─────────────
// 쉬어 간 날이 있어도 미션을 건너뛰지 않고 이어서 합니다. 85번째 완료부터는 2회차(복습)로 Day 1부터 다시 돕니다.
// 미션 번호는 회차를 포함한 절대 번호(abs)로 다루고, 화면에는 회차 안의 Day(1~84)로 보여 줍니다.
const roundOf = abs => Math.floor((Math.max(abs, 1) - 1) / 84) + 1;
const inRound = abs => ((Math.max(abs, 1) - 1) % 84) + 1;
function doneBefore(ds) {
  const cd = userData.completedDays || {};
  return Object.keys(cd).filter(k => cd[k] && k < ds).length;
}
function currentMissionAbs() {
  const t = today(), j = (userData.journals || {})[t];
  if (j && j.missionDay) return j.missionDay;   // 오늘 이미 저장한 미션
  return doneBefore(t) + 1;
}
// 그날 한 미션: 저장된 번호 → 오늘(또는 앞으로)이면 지금 미션 → 예전 기록은 날짜 기준(그때 화면에 보이던 미션)
function missionAbsFor(ds) {
  const j = (userData.journals || {})[ds];
  if (j && j.missionDay) return j.missionDay;
  if (ds >= today()) return currentMissionAbs();
  return dayNumOf(ds);
}
const missionDayFor = ds => inRound(missionAbsFor(ds));
function missionDayField(t) {
  const existing = (userData.journals || {})[t] || {};
  if (existing.missionDay) return { missionDay: existing.missionDay };
  return t === today() ? { missionDay: currentMissionAbs() } : {};
}
const doneCount = () => Object.keys(userData.completedDays || {}).length;

const BOTTOM_TABS = ['mission', 'journal', 'calendar', 'stats'];

window.switchTab = function(name) {
  document.body.classList.toggle('on-mission', name === 'mission');   // 진행 카드·배너는 「오늘」 탭에서만
  document.querySelectorAll('.tab-content').forEach(t => t.classList.remove('active'));
  const tab = document.getElementById('tab-' + name);
  if (tab) tab.classList.add('active');

  document.querySelectorAll('.bn-item').forEach(b => b.classList.remove('active'));
  const bnItem = document.querySelector(`.bn-item[data-tab="${name}"]`);
  if (bnItem) {
    bnItem.classList.add('active');
  } else {
    const more = document.getElementById('bn-more');
    if (more) more.classList.add('active');
  }

  window.scrollTo({ top: 0, behavior: 'smooth' });

  if (name === 'calendar') renderCalendar();
  if (name === 'gallery') renderGallery();
  if (name === 'stats') renderStats();
};

window.openMoreSheet = function() {
  document.getElementById('more-sheet').classList.remove('hidden');
  updateNotifToggleUI();
};
window.closeMoreSheet = function() {
  document.getElementById('more-sheet').classList.add('hidden');
};

window.toggleAccordion = function(id) {
  const el = document.getElementById(id);
  if (el) el.classList.toggle('open');
};

function updateDash() {
  const abs = currentMissionAbs(), r = roundOf(abs), n = inRound(abs), { w } = wkDay(n), done = doneCount();
  document.getElementById('dash-week').textContent = r > 1 ? `${r}회차 · ${w}` : w;
  document.getElementById('dash-day').textContent  = n;
  document.getElementById('dash-done').textContent = done;
  const inThisRound = Math.max(0, Math.min(84, done - 84 * (r - 1)));
  const pct = Math.round(inThisRound / 84 * 100);
  document.getElementById('pct-text').textContent = pct + '%';
  document.getElementById('progress-fill').style.width = pct + '%';
  const lbl = document.getElementById('pct-label');
  if (lbl) lbl.textContent = r > 1 ? `${r}회차(복습) 진행률` : '전체 진행률';
  const note = document.getElementById('dash-note');
  const cal = Math.floor((parseLocalDate(today()) - parseLocalDate(userData.startDate || today())) / 864e5) + 1;
  if (note) note.textContent = (r === 1 && cal > n) ? `시작한 지 ${cal}일째 — 쉬어 간 날이 있어도 미션은 건너뛰지 않고 이어서 해요` : '';
}

let reminderDismissed = false;

// 어제부터 거꾸로 세어, 며칠간 연속으로 안 했는지 계산 (오늘은 세지 않음)
function consecutiveMissedDays() {
  const cd = userData.completedDays || {};
  let missed = 0;
  for (let i = 1; i <= 365; i++) {
    const key = ymdOffset(-i);
    if (cd[key]) return missed;
    missed++;
    if (userData.startDate && key < userData.startDate) return missed;
  }
  return missed;
}

// ── 리마인더 배너 (개선됨) ──────────────────────────────────
// ① 오늘 이미 완료 → 축하  ② 오늘 안함+어제 완료 → 격려  ③ 어제도 안함 → 복귀 유도  ④ 신규 사용자 → 숨김
function maybeShowReminder() {
  const banner = document.getElementById('reminder-banner');
  if (!banner || reminderDismissed) return;

  const iconEl = document.getElementById('reminder-banner-icon');
  const textEl = document.getElementById('reminder-banner-text');

  const cd = userData.completedDays || {};
  const dates = Object.keys(cd).filter(k => cd[k]);

  if (dates.length === 0) {
    banner.classList.remove('show');
    return;
  }

  const t = today();
  const yesterday = ymdOffset(-1);
  const doneToday = !!cd[t];
  const doneYesterday = !!cd[yesterday];
  const streak = (typeof computeStreak === 'function') ? computeStreak() : 0;
  const missed = consecutiveMissedDays();

  let icon, msg;

  if (doneToday) {
    if (streak >= 50) { icon = '🏆'; msg = `${streak}일 연속! 완주가 눈앞에 있어요. 정말 대단해요.`; }
    else if (streak >= 30) { icon = '💪'; msg = `${streak}일 연속 실천! 이제 안 하는 게 오히려 어색할 정도예요.`; }
    else if (streak >= 14) { icon = '⭐'; msg = `${streak}일 연속 완주 중! 이제 근육이 진짜로 기억하기 시작해요.`; }
    else if (streak >= 7)  { icon = '🔥'; msg = `${streak}일 연속! 일주일을 넘겼으니 습관이 잡히는 중이에요.`; }
    else if (streak >= 3)  { icon = '🌿'; msg = `${streak}일 연속 실천 중! 손이 리듬을 찾기 시작해요.`; }
    else { icon = '✨'; msg = '오늘 미션 완료! 내일 또 만나요.'; }
  }
  else if (doneYesterday) {
    if (streak >= 30) { icon = '💪'; msg = `${streak}일 연속 실천 중! 오늘도 이 흐름을 이어가볼까요?`; }
    else if (streak >= 14) { icon = '🔥'; msg = `${streak}일 연속 이어오셨네요! 오늘도 10분만 함께해요.`; }
    else if (streak >= 7)  { icon = '⭐'; msg = `일주일 넘게 이어오셨네요! 오늘도 10분만 함께해요.`; }
    else if (streak >= 3)  { icon = '🌿'; msg = `${streak}일 연속 실천 중! 오늘도 좋은 흐름 이어가세요.`; }
    else { icon = '☀️'; msg = '어제도 완주하셨네요! 오늘도 10분만 함께해요.'; }
  }
  else if (missed === 1) { icon = '🌱'; msg = '어제는 쉬셨네요. 오늘 10분만 다시 이어가볼까요?'; }
  else if (missed <= 3)  { icon = '🌤️'; msg = `${missed}일 동안 연습을 못하셨어요. 지금 시작해도 전혀 늦지 않았어요!`; }
  else if (missed <= 7)  { icon = '💌'; msg = `${missed}일 만이에요! 잠깐 5분이라도 다시 시작해보면 어떨까요?`; }
  else { icon = '🌿'; msg = '오랜만이에요. 부담 갖지 마시고, 오늘은 한 글자만 써봐도 충분해요.'; }

  fillReminderBanner(banner, iconEl, textEl, icon, msg);

  if (!doneToday && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
    try {
      new Notification('12주 악필 교정 챌린저', { body: msg, icon: 'icon-192.png', tag: 'daily-reminder' });
    } catch (e) { console.error('알림 표시 오류:', e); }
  }
}

function fillReminderBanner(banner, iconEl, textEl, icon, msg) {
  iconEl.textContent = icon;
  textEl.textContent = msg;
  banner.classList.add('show');
}

window.dismissReminder = function() {
  reminderDismissed = true;
  const banner = document.getElementById('reminder-banner');
  if (banner) banner.classList.remove('show');
};

// ── 성장 마일스톤 배너 ─────────────────────────────────────
// 완료 일수가 5/10/20/40/84일에 도달하면, "변화를 확인해보라"고 한 번씩 알려줍니다.
// (배지 시스템의 마일스톤[3,7,14,30,50,84]과는 별개 — 이건 "성장 리포트 확인 유도"가 목적)
const GROWTH_MILESTONES = [5, 10, 20, 40, 84];

function maybeShowGrowthMilestone() {
  const banner = document.getElementById('growth-milestone-banner');
  if (!banner) return;
  const done = doneCount();
  const shown = userData.growthMilestonesShown || [];
  const hit = GROWTH_MILESTONES.find(m => done >= m && !shown.includes(m));
  if (!hit) { banner.classList.remove('show'); return; }
  const textEl = document.getElementById('growth-milestone-text');
  if (textEl) textEl.textContent = `연습 ${hit}일째! 지금까지 얼마나 달라졌는지 AI 분석으로 확인해볼까요?`;
  banner.classList.add('show');
  // 표시한 즉시 기록해서, 새로고침해도 같은 배너가 반복되지 않게 함
  userData.growthMilestonesShown = [...shown, hit];
  saveUserData();
}

window.dismissGrowthMilestone = function() {
  const banner = document.getElementById('growth-milestone-banner');
  if (banner) banner.classList.remove('show');
};

// ── 성장 리포트 (AI 사진 비교 분석) ─────────────────────────
// 첫날 사진과 최근 사진을 함께 Claude에게 보내, 구체적으로 무엇이 달라졌는지 분석받습니다.
// 누적된 "오늘 발견한 불규칙한 부분" 메모를 날짜순으로 모읍니다.
// (짧은 메모 여러 개를 모아 AI가 반복되는 패턴을 짚어낼 수 있게)
function collectWeaknessEntries() {
  const jn = userData.journals || {};
  return Object.keys(jn)
    .filter(ds => jn[ds] && jn[ds].weakness && jn[ds].weakness.trim())
    .sort()
    .map(ds => ({ ds, text: jn[ds].weakness.trim() }))
    .slice(-60); // 너무 길어지지 않도록 최근 60개까지만
}

window.openGrowthReport = async function() {
  const btn = document.getElementById('btn-growth-report');
  const origText = btn ? btn.textContent : '';
  if (btn) { btn.disabled = true; btn.textContent = '⏳ 분석 준비 중...'; }
  try {
    // 사진 목록 확보 (갤러리 캐시가 있으면 재사용, 없으면 새로 조회)
    let items = galleryCache;
    if (!items) {
      if (window._currentUser) {
        const colRef = window._collection(window._db, 'users', window._currentUser.uid, 'journalPhotos');
        const snap = await window._getDocs(colRef);
        items = [];
        snap.forEach(d => { const data = d.data(); if (data && data.photo) items.push({ ds: d.id, photo: data.photo, benchmark: !!((userData.journals || {})[d.id] || {}).benchmark }); });
        items.sort((a, b) => b.ds.localeCompare(a.ds));
        galleryCache = items;
      } else {
        items = [];
      }
    }
    const pair = comparePair(items);
    const hasPhotoData = !!pair;
    const latest = hasPhotoData ? pair.latest : null;
    const first  = hasPhotoData ? pair.first : null;
    const isBench = hasPhotoData && pair.bench;

    const weaknessEntries = collectWeaknessEntries();
    const hasWeaknessData = weaknessEntries.length >= 3;

    if (!hasPhotoData && !hasWeaknessData) {
      alert('아직 분석할 데이터가 부족해요.\n다음 중 하나를 채워주시면 분석해드릴게요:\n· 사진과 함께 일지를 2번 이상(서로 다른 날짜) 저장\n· "오늘 발견한 불규칙한 부분"을 3번 이상 작성');
      return;
    }

    if (btn) btn.textContent = '⏳ AI가 분석 중...';

    const totalSec = Object.values(userData.practiceSeconds || {}).reduce((a, b) => a + b, 0);
    const totalDays = doneCount();
    const trend = computeSelfCheckTrend();

    // 데이터 상황에 맞춰 프롬프트를 유연하게 구성 (사진만/메모만/둘 다)
    const uc = [];
    let taskLines = [];
    if (hasPhotoData) {
      const b1 = first.photo.split(',')[1], mt1 = first.photo.split(';')[0].split(':')[1] || 'image/jpeg';
      const b2 = latest.photo.split(',')[1], mt2 = latest.photo.split(';')[0].split(':')[1] || 'image/jpeg';
      uc.push({ type: 'text', text: `[사진 1 — ${first.ds}]` });
      uc.push({ type: 'image', source: { type: 'base64', media_type: mt1, data: b1 } });
      uc.push({ type: 'text', text: `[사진 2 — ${latest.ds}]` });
      uc.push({ type: 'image', source: { type: 'base64', media_type: mt2, data: b2 } });
      taskLines.push(isBench
        ? `위 두 장은 같은 학습자가 같은 문장 「${BENCH_SENTENCE}」를 같은 조건(연습 전, 같은 펜)으로 ${first.ds}와 ${latest.ds}에 쓴 기준 측정 사진입니다. 같은 글자끼리 비교해 크기·간격·기울기·받침 자리가 어떻게 달라졌는지 구체적으로 분석해주세요.`
        : `위 두 장은 같은 학습자가 서로 다른 날짜(${first.ds} → ${latest.ds})에 쓴 손글씨 연습 사진입니다. 연습 내용이 서로 다를 수 있으니, 공통으로 비교할 수 있는 점(크기·간격·기울기·획의 안정감)만 비교해 무엇이 달라졌는지 분석해주세요.`);
    }
    if (hasWeaknessData) {
      const listText = weaknessEntries.map(e => `- (${e.ds}) ${e.text}`).join('\n');
      uc.push({ type: 'text', text: `[학습자가 날짜별로 직접 기록한 "오늘 발견한 불규칙한 부분" 메모]\n${listText}` });
      taskLines.push('위 메모들을 살펴보고, 여러 날짜에 걸쳐 반복적으로 등장하는 약점 패턴이 있다면 짚어주세요. (예: 특정 자음/획/균형 문제가 계속 언급되는지)');
    }

    let instruction = `당신은 한국어 손글씨 교정 전문 AI 코치입니다. ${taskLines.join(' ')}\n\n다음 형식으로 350자 내외:\n`;
    if (hasPhotoData) instruction += `✨ **가장 눈에 띄는 변화**: 1가지\n📈 **좋아진 점**: 1~2가지 (구체적으로)\n`;
    if (hasWeaknessData) instruction += `🔁 **반복되는 약점 패턴**: 데이터에 근거해 1가지 (패턴이 뚜렷하지 않으면 "특별한 반복 패턴은 안 보여요, 골고루 발전 중입니다"처럼 솔직하게)\n`;
    instruction += `🎯 **다음에 집중할 점**: 1가지\n🌱 **응원 한마디**: 따뜻한 한 문장\n\n친근하고 격려적인 톤으로, 반드시 제공된 자료(사진/메모)에 근거해서 분석해주세요. 근거 없이 추측하지 마세요.`;
    uc.push({ type: 'text', text: instruction });

    let reportText = null, lastErr = null;
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        reportText = await requestAIFeedback(uc);
        break;
      } catch (err) {
        lastErr = err;
        console.error(`성장 리포트 오류 (시도 ${attempt}/3):`, err);
        if (attempt < 3 && err.retryable !== false) await sleep(1500 * attempt);
        else break;
      }
    }

    if (!reportText) {
      alert('😥 AI 분석에 실패했어요. 잠시 후 다시 시도해주세요.\n(' + (lastErr ? lastErr.message : '알 수 없는 오류') + ')');
      return;
    }

    const fmt = s => { const h = Math.floor(s/3600), m = Math.floor((s%3600)/60); return h > 0 ? `${h}시간 ${m}분` : `${m}분`; };
    const reportHtml = formatFeedbackHtml(reportText);
    const photoBlock = hasPhotoData ? `
      <div class="compare-row" style="margin-bottom:16px">
        <div class="compare-col"><img src="${first.photo}" alt="시작 사진"><div class="compare-label"><strong>시작</strong> · ${first.ds}</div></div>
        <div class="compare-col"><img src="${latest.photo}" alt="최근 사진"><div class="compare-label"><strong>최근</strong> · ${latest.ds}</div></div>
      </div>` : '';
    const dateRangeLabel = hasPhotoData ? `${first.ds} → ${latest.ds}`
      : (weaknessEntries.length ? `${weaknessEntries[0].ds} → ${weaknessEntries[weaknessEntries.length-1].ds}` : '');

    document.getElementById('growth-modal-body').innerHTML = `
      <div class="modal-title" style="margin-bottom:4px">✨ 나의 성장 리포트</div>
      <div class="modal-date" style="margin-bottom:16px">${dateRangeLabel}</div>
      ${photoBlock}
      <div class="modal-section">
        <div class="modal-section-label">📊 함께 보는 숫자</div>
        <div class="modal-section-body">완료 ${totalDays}일 · 총 연습시간 ${fmt(totalSec)}${trend ? ' · ' + trend : ''}${hasWeaknessData ? ` · 취약점 메모 ${weaknessEntries.length}개 분석` : ''}</div>
      </div>
      <div class="modal-section">
        <div class="modal-section-label">🤖 AI 분석</div>
        <div class="modal-section-body">${reportHtml}</div>
      </div>`;
    document.getElementById('growth-modal').classList.remove('hidden');
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = origText; }
  }
};

window.closeGrowthModal = function() {
  document.getElementById('growth-modal').classList.add('hidden');
};

// 초반 기록과 최근 기록의 자가진단(😊/😐/😥) 경향을 비교해서 한 줄로 요약
// (데이터가 너무 적으면 조용히 null 반환 — 억지로 만들어내지 않음)
function computeSelfCheckTrend() {
  const jn = userData.journals || {};
  const entries = Object.keys(jn)
    .filter(ds => jn[ds] && (jn[ds].score || jn[ds].selfCheck))
    .sort()
    .map(ds => jn[ds].score ? { s: jn[ds].score } : jn[ds].selfCheck);
  if (entries.length < 4) return null;
  // 1~5점은 0~1로, 예전 3단계는 1/0.5/0으로 바꿔 함께 비교
  const score = v => (v && v.s) ? (v.s - 1) / 4 : v === 'good' ? 1 : v === 'soso' ? 0.5 : 0;
  const n = Math.min(3, Math.floor(entries.length / 2));
  const early = entries.slice(0, n);
  const recent = entries.slice(-n);
  const earlyAvg = Math.round(early.reduce((a, b) => a + score(b), 0) / early.length * 100);
  const recentAvg = Math.round(recent.reduce((a, b) => a + score(b), 0) / recent.length * 100);
  if (recentAvg <= earlyAvg) return `자가진단 안정도 ${recentAvg}%`;
  return `자가진단 긍정 비율 ${earlyAvg}% → ${recentAvg}%`;
}

function updateNotifToggleUI() {
  const title = document.getElementById('notif-toggle-title');
  const desc = document.getElementById('notif-toggle-desc');
  if (!title || !desc) return;
  if (typeof Notification === 'undefined') {
    title.textContent = '리마인더 알림 (미지원)';
    desc.textContent = '이 브라우저는 알림 기능을 지원하지 않아요';
    return;
  }
  if (Notification.permission === 'granted') {
    title.textContent = '리마인더 알림 켜짐 ✓';
    desc.textContent = '앱을 열 때 며칠 못했으면 OS 알림으로도 알려드려요';
  } else if (Notification.permission === 'denied') {
    title.textContent = '리마인더 알림 (차단됨)';
    desc.textContent = '브라우저 설정에서 알림 권한을 허용해주세요';
  } else {
    title.textContent = '리마인더 알림 켜기';
    desc.textContent = '앱을 열 때 며칠 못했으면 알려드려요';
  }
}

window.toggleNotificationPref = async function() {
  if (typeof Notification === 'undefined') {
    alert('이 브라우저는 알림 기능을 지원하지 않아요.');
    return;
  }
  if (Notification.permission === 'denied') {
    alert('알림이 차단되어 있어요. 브라우저(또는 홈 화면 앱) 설정에서 이 사이트의 알림 권한을 허용한 뒤 다시 시도해주세요.');
    return;
  }
  if (Notification.permission === 'granted') {
    try {
      new Notification('12주 악필 교정 챌린저', { body: '리마인더 알림이 켜져 있어요! 👍', icon: 'icon-192.png' });
    } catch (e) {}
    return;
  }
  try {
    const perm = await Notification.requestPermission();
    updateNotifToggleUI();
    if (perm === 'granted') {
      new Notification('12주 악필 교정 챌린저', { body: '리마인더 알림이 켜졌어요! 며칠 연습을 못하면 앱을 열 때 알려드릴게요.', icon: 'icon-192.png' });
    }
  } catch (e) {
    console.error('알림 권한 요청 오류:', e);
  }
};

let selW = 1, selD = 1;

function initWeekTabs() {
  const c = document.getElementById('week-tabs');
  c.innerHTML = '';
  for (let w = 1; w <= 12; w++) {
    const b = document.createElement('button');
    b.className = 'week-tab' + (w === selW ? ' active' : '');
    b.textContent = w + '주차';
    b.onclick = () => {
      selW = w; selD = 1; initWeekTabs(); renderMission(); renderWorksheet();
      const acc = document.getElementById('acc-weeks');
      if (acc) acc.classList.remove('open');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    };
    c.appendChild(b);
  }
}

// 본보기 글씨체: 획 굵기가 일정한 고운돋움(펜으로 쓰는 정자에 가까움)이 기본, 명조는 선택
let practiceFont = (() => { try { return localStorage.getItem('practiceFont') === 'serif' ? 'serif' : 'gowun'; } catch (e) { return 'gowun'; } })();
const FONT_FAMILY = {
  gowun: "'Gowun Dodum', 'Noto Sans KR', sans-serif",
  serif: "'Noto Serif KR', serif"
};

window.setPracticeFont = function(f) {
  practiceFont = f;
  try { localStorage.setItem('practiceFont', f); } catch (e) {}
  document.querySelectorAll('.font-btn').forEach(b => b.classList.remove('active'));
  const active = document.querySelector(`.font-btn[onclick*="${f}"]`);
  if (active) active.classList.add('active');
  renderGridExamples();
};

function renderGridExamples() {
  const fam = FONT_FAMILY[practiceFont] || FONT_FAMILY.serif;
  document.querySelectorAll('.grid-example').forEach(box => {
    const text = box.dataset.text || '';
    const size = parseInt(box.dataset.size || '44', 10);
    box.innerHTML = '';
    [...text].forEach(ch => {
      const isSpace = ch === ' ';
      const cell = document.createElement('div');
      cell.className = 'grid-cell' + (isSpace ? ' space' : '');
      cell.style.width = (isSpace ? Math.round(size * 0.4) : size) + 'px';   // 띄어쓰기는 좁은 빈 간격
      cell.style.height = size + 'px';
      if (!isSpace) {
        const guide = document.createElement('div');
        guide.className = 'grid-guide';
        cell.appendChild(guide);
        const g = document.createElement('span');
        g.textContent = ch;
        g.style.fontFamily = fam;
        g.style.fontSize = Math.round(size * 0.72) + 'px';
        cell.appendChild(g);
      }
      box.appendChild(cell);
    });
  });
}

let _jspdfLoading = null;
function ensureJsPDFLoaded() {
  if (window.jspdf && window.jspdf.jsPDF) return Promise.resolve();
  if (_jspdfLoading) return _jspdfLoading;
  _jspdfLoading = new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js';
    s.onload = () => resolve();
    s.onerror = () => reject(new Error('PDF 라이브러리를 불러오지 못했습니다. 인터넷 연결을 확인해주세요.'));
    document.head.appendChild(s);
  });
  return _jspdfLoading;
}

// ── 따라쓰기 연습지 PDF (인쇄용 실습지와 같은 형식) ─────────────────
// A4 한 장: 머리말 → 어제의 숙제 → Part 1 선긋기 → Part 2 단어 → 약점 1개 집중 → Part 3 문장 → 자가 점검.
// 칸 크기: 단어 16mm(1~6주)·14mm(7주~), 문장 12mm 고정. 긴 문장은 띄어쓰기에서 줄을 나눕니다.
const PDF_PX = 8;                      // 1mm = 8px (A4 = 1680 × 2376px)
const PDF_CW = 186;                    // 내용 너비(mm)
const TRACE_DARK = '#a3a3a3', TRACE_LIGHT = '#cfcfcf';   // 흑백 인쇄에서도 보이는 회색
const PDF_SANS = "'Noto Sans KR', 'Apple SD Gothic Neo', sans-serif";

// 따라 쓸 줄 만들기: '/'는 줄바꿈, 공백은 단어 구분. 칸 크기에 맞춰 줄을 나눔.
function pdfLines(text) {
  return String(text || '').split('/').map(s => s.trim().split(/\s+/).filter(Boolean)).filter(a => a.length);
}
function pdfWrap(lines, cell) {
  const out = [];
  lines.forEach(words => {
    let cur = [], w = 0;
    words.forEach(word => {
      const len = [...word].length * cell, need = len + (cur.length ? cell * 0.5 : 0);
      if (cur.length && w + need > PDF_CW) { out.push(cur); cur = []; w = 0; }
      if (cur.length) { cur.push(' '); w += cell * 0.5; }
      cur.push(...word); w += len;
    });
    if (cur.length) out.push(cur);
  });
  return out;
}
const pdfFits = (lines, cell) => lines.every(ln => ln.reduce((w, c) => w + (c === ' ' ? cell * 0.5 : cell), 0) <= PDF_CW + 0.01);

// 미션의 Part 2: 복습 날은 그 주 1~6일차 단어에서 2개씩, 자유 쓰기 날은 본보기 없음
function missionWords(w, d) {
  const md = WEEKS[w].days[d - 1];
  if (md.p2review) {
    const words = [];
    WEEKS[w].days.slice(0, 6).forEach(x => { const ws = pdfLines(x.p2).flat(); words.push(...ws.slice(0, 2)); });
    return [words];
  }
  return pdfLines(md.p2);
}

function pdfLayout(w, d) {
  const md = WEEKS[w].days[d - 1];
  const p2 = missionWords(w, d), p3 = pdfLines(md.p3);
  let c3pref = 12;
  if (/작은 글씨/.test(md.p1)) c3pref = 8;
  if (/큰 글씨/.test(md.p1)) c3pref = 17;
  const c2pref = w <= 6 ? 16 : 14;
  const BUDGET = 124;     // Part 2 + Part 3 칸에 쓸 수 있는 높이(mm) — 84일 모두 넘치지 않는지 시험으로 확인
  const rowH = c => c + 1.8;
  const c3s = [c3pref, 11, 10].filter((c, i, a) => c <= c3pref && a.indexOf(c) === i);
  const c2s = [c2pref, 14, 13, 12, 11, 10].filter((c, i, a) => c <= c2pref && a.indexOf(c) === i);
  for (const c3 of c3s) for (const c2 of c2s)
    for (const [t2, b2] of [[2, 2], [2, 1], [1, 2], [1, 1]])
      for (const [t3, b3, ex3] of [[2, 1, 1], [2, 1, 0], [1, 1, 1], [1, 1, 0]]) {
        const l2 = pdfWrap(p2, c2), l3 = pdfWrap(p3, c3);
        if (!pdfFits(l2, c2) || !pdfFits(l3, c3)) continue;
        const n2 = md.p2free ? 3 : l2.length * (t2 + b2);
        const n3 = md.p3free ? 3 : l3.length * (t3 + b3) + ex3;
        if (n2 * rowH(c2) + n3 * rowH(c3) <= BUDGET)
          return { md, l2, l3, c2, t2, b2, c3, t3, b3, ex3 };
      }
  // 아주 긴 경우: 가장 작은 설정
  const c2 = 10, c3 = 10;
  return { md, l2: pdfWrap(p2, c2), l3: pdfWrap(p3, c3), c2, t2: 1, b2: 1, c3, t3: 1, b3: 1, ex3: 0 };
}

function p1Patterns(p1) {
  const rules = [['circle', /원|타원|곡선|ㅇ|ㅁ/], ['diag', /대각|사선|45|기울/], ['vert', /수직|세로|ㅣ|중심축|중심선|중앙선|일자/],
    ['horiz', /수평|가로|ㅡ|일자|기준선|아랫줄|윗줄|줄 간격|정렬/], ['zigzag', /L|Z|지그재그|방향 전환|전환점|흘림|연결|리듬|속도/],
    ['press', /압력|강필|약필|강약|두꺼운|가볍게|필압/]];
  const out = [];
  rules.forEach(([n, rx]) => { if (rx.test(p1) && !out.includes(n)) out.push(n); });
  return (out.length ? out : ['horiz']).slice(0, 2);
}

function buildTracingCanvas(w, d, homeworkText) {
  const P = PDF_PX, mm = v => v * P;
  const L = pdfLayout(w, d), mw = WEEKS[w], md = L.md;
  const dn = (w - 1) * 7 + d;
  const fam = FONT_FAMILY[practiceFont] || FONT_FAMILY.gowun;
  const cv = document.createElement('canvas');
  cv.width = mm(210); cv.height = mm(297);
  const ctx = cv.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cv.width, cv.height);
  const X0 = 12; let y = 12;
  function text(s, x, yy, size, opt = {}) {
    ctx.font = `${opt.weight || 400} ${mm(size)}px ${opt.font || PDF_SANS}`;
    ctx.fillStyle = opt.color || '#222'; ctx.textAlign = opt.align || 'left'; ctx.textBaseline = 'alphabetic';
    let str = String(s);
    if (opt.maxW) { while (str.length > 1 && ctx.measureText(str).width > mm(opt.maxW)) str = str.slice(0, -2) + '…'; }
    ctx.fillText(str, mm(x), mm(yy));
    return ctx.measureText(str).width / P;
  }
  function line(x1, y1, x2, y2, color, wmm, dash) {
    ctx.strokeStyle = color; ctx.lineWidth = Math.max(1, mm(wmm)); ctx.setLineDash(dash ? dash.map(mm) : []);
    ctx.beginPath(); ctx.moveTo(mm(x1), mm(y1)); ctx.lineTo(mm(x2), mm(y2)); ctx.stroke(); ctx.setLineDash([]);
  }
  function tag(label, x, yy, color) {
    ctx.font = `700 ${mm(2.8)}px ${PDF_SANS}`;
    const tw = ctx.measureText(label).width / P + 3.6;
    ctx.fillStyle = color; ctx.beginPath(); ctx.roundRect(mm(x), mm(yy - 3.6), mm(tw), mm(4.8), mm(1)); ctx.fill();
    text(label, x + 1.8, yy, 2.8, { weight: 700, color: '#fff' });
    return tw;
  }
  function section(label, color, title, desc) {
    const tw = tag(label, X0, y + 4, color);
    text(title, X0 + tw + 2, y + 4, 3.7, { weight: 700, maxW: PDF_CW - tw - 2 });
    if (desc) text(desc, X0, y + 8.6, 2.9, { color: '#555', maxW: PDF_CW });
    y += desc ? 10.5 : 6.5;
  }
  function cell(x, yy, c, ch, mode, thirds) {
    ctx.strokeStyle = '#9a9a9a'; ctx.lineWidth = Math.max(1, mm(0.25)); ctx.setLineDash([]);
    ctx.strokeRect(mm(x), mm(yy), mm(c), mm(c));
    line(x + c / 2, yy, x + c / 2, yy + c, '#d4d4d4', 0.2);
    line(x, yy + c / 2, x + c, yy + c / 2, '#d4d4d4', 0.2);
    if (thirds) { line(x, yy + c / 3, x + c, yy + c / 3, '#c9c9c9', 0.18, [0.6, 0.6]); line(x, yy + c * 2 / 3, x + c, yy + c * 2 / 3, '#c9c9c9', 0.18, [0.6, 0.6]); }
    if (ch && mode !== 'blank') {
      const jamo = ch >= 'ㄱ' && ch <= 'ㆎ';
      ctx.font = `${mm(c * 0.74 * (jamo ? 1.3 : 1))}px ${fam}`;
      ctx.fillStyle = mode === 't1' ? TRACE_DARK : TRACE_LIGHT; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(ch, mm(x + c / 2), mm(yy + c / 2 + c * 0.03));
    }
  }
  function row(chars, c, mode, thirds) {
    let x = X0;
    if (mode === 'full') { const n = Math.floor(PDF_CW / c); for (let i = 0; i < n; i++) { cell(x, y, c, null, 'blank', thirds); x += c; } }
    else chars.forEach(ch => { if (ch === ' ') { x += c * 0.5; return; } cell(x, y, c, ch, mode, thirds); x += c; });
    y += c + 1.8;
  }
  function rows(lines, c, t, b, ex, free, thirds) {
    if (free) { for (let i = 0; i < 3; i++) row([], c, 'full', thirds); return; }
    lines.forEach(ln => { row(ln, c, 't1', thirds); if (t >= 2) row(ln, c, 't2', thirds); for (let i = 0; i < b; i++) row(ln, c, 'blank', thirds); });
    for (let i = 0; i < ex; i++) row([], c, 'full', thirds);
  }
  const thirds = w <= 3;

  // 머리말
  text(`Day ${dn}`, X0, y + 8, 9, { weight: 700, color: '#1B4332' });
  ctx.font = `700 ${mm(9)}px ${PDF_SANS}`; const dw = ctx.measureText(`Day ${dn}`).width / P;
  text(' / 84', X0 + dw, y + 8, 4, { color: '#555' });
  text(`${w}주차 ${d}일차 · ${mw.title}`, X0, y + 13.5, 3.4, { color: '#333', maxW: 110 });
  text('날짜 ____________', X0 + PDF_CW, y + 6, 3.2, { align: 'right', color: '#333' });
  text('펜 ________  시간 ___:___ ~ ___:___', X0 + PDF_CW, y + 12.5, 3.2, { align: 'right', color: '#333' });
  y += 16; line(X0, y, X0 + PDF_CW, y, '#2D6A4F', 0.5); y += 5;
  text(`관찰 포인트  ${mw.focus} — ${mw.question}`, X0, y, 3.1, { color: '#333', maxW: PDF_CW }); y += 2;
  ctx.fillStyle = '#F3F6F4'; ctx.beginPath(); ctx.roundRect(mm(X0), mm(y), mm(PDF_CW), mm(6.5), mm(1.5)); ctx.fill();
  text(`어제의 숙제  ${homeworkText ? homeworkText : '________________________________________'}`, X0 + 2, y + 4.5, 3.1, { color: '#333', maxW: PDF_CW - 4 });
  y += 9.5;

  // Part 1 선긋기
  section('Part 1 · 선긋기', '#2D6A4F', md.p1, `${md.p1d} 위 흐린 선을 따라 긋고, 아래 점 칸에 이어서 긋기`);
  const boxH = 26, bx = X0, by = y;
  ctx.strokeStyle = '#bbb'; ctx.lineWidth = Math.max(1, mm(0.25)); ctx.beginPath(); ctx.roundRect(mm(bx), mm(by), mm(PDF_CW), mm(boxH), mm(1.5)); ctx.stroke();
  ctx.fillStyle = '#c4c4c4';
  for (let gx = 0; gx <= PDF_CW; gx += 5) for (let gy = 1; gy <= boxH - 1; gy += 5) { ctx.beginPath(); ctx.arc(mm(bx + gx), mm(by + gy), mm(0.28), 0, Math.PI * 2); ctx.fill(); }
  const pats = p1Patterns(md.p1), segW = PDF_CW / pats.length;
  ctx.strokeStyle = TRACE_LIGHT; ctx.lineCap = 'round';
  pats.forEach((pt, i) => {
    const x0 = bx + i * segW + 2, x1 = bx + (i + 1) * segW - 4, t0 = by + 2.5, t1 = by + 12.5;
    ctx.lineWidth = mm(0.45); ctx.beginPath();
    if (pt === 'horiz') [4, 7.5, 11].forEach(v => { ctx.moveTo(mm(x0), mm(by + v)); ctx.lineTo(mm(x1), mm(by + v)); });
    if (pt === 'vert') for (let x = x0; x <= x1; x += 5) { ctx.moveTo(mm(x), mm(t0)); ctx.lineTo(mm(x), mm(t1)); }
    if (pt === 'diag') for (let x = x0; x + 10 <= x1; x += 5) { ctx.moveTo(mm(x), mm(t1)); ctx.lineTo(mm(x + 10), mm(t0)); }
    if (pt === 'circle') for (let x = x0 + 5; x + 5 <= x1; x += 11) { ctx.moveTo(mm(x + 4.6), mm(by + 7.5)); ctx.arc(mm(x), mm(by + 7.5), mm(4.6), 0, Math.PI * 2); }
    if (pt === 'zigzag') { let up = true; ctx.moveTo(mm(x0), mm(t0)); for (let x = x0; x <= x1; x += 5) { ctx.lineTo(mm(x), mm(up ? t0 : t1)); up = !up; } }
    ctx.stroke();
    if (pt === 'press') for (let x = x0; x + 14 <= x1; x += 18) { line(x, by + 7.5, x + 14, by + 7.5, TRACE_LIGHT, 1.4); line(x + 1, by + 10.8, x + 13, by + 10.8, TRACE_LIGHT, 0.3); }
  });
  line(bx, by + boxH / 2 + 1, bx + PDF_CW, by + boxH / 2 + 1, '#e2e2e2', 0.25, [1, 1]);
  y += boxH + 3;

  // Part 2 단어
  const p2title = md.p2review ? '이번 주 단어 복습 (1~6일차에서 2개씩)' : md.p2;
  section('Part 2 · 단어', '#40916C', p2title, md.p2d);
  rows(L.l2, L.c2, L.t2, L.b2, 0, md.p2free, thirds); y += 1.5;

  // 약점 1개 집중
  section('약점 1개 집중', '#B5651D', '', 'Part 2에서 가장 어색한 글자·획 ______ 를 10번 이상 쓰고, 가장 잘된 것에 ○');
  { let x = X0; const n = Math.floor(PDF_CW / 15.5); for (let i = 0; i < n; i++) { cell(x, y, 14, null, 'blank', false); x += 15.5; } y += 16; }

  // Part 3 문장
  section('Part 3 · 문장', '#52796F', md.p3, md.p3d);
  rows(L.l3, L.c3, L.t3, L.b3, L.ex3, md.p3free, thirds);

  // 남는 공간은 문장 빈 줄로 채움(아래 점검란 위까지)
  const footY = 297 - 12 - 24;
  cv._contentBottom = y;   // 시험용: 내용이 점검란을 침범하지 않는지 확인
  while (!md.p3free && y + L.c3 + 1.8 <= footY - 2) row([], L.c3, 'full', thirds);

  // 자가 점검
  y = footY; line(X0, y, X0 + PDF_CW, y, '#999', 0.25); y += 4.5;
  const crit = (typeof WEEK_CRITERIA !== 'undefined' && WEEK_CRITERIA[w]) || [];
  text(`자가 점검  관찰 포인트를 얼마나 지켰나요?   ① ② ③ ④ ⑤`, X0, y, 3.1, { weight: 700 }); y += 5;
  if (crit.length) { text(crit.map(c => '☐ ' + c).join('   '), X0, y, 2.8, { color: '#444', maxW: PDF_CW }); y += 5; }
  text('내일 고칠 점 1가지  ______________________________________________', X0, y, 3.1, { weight: 700 }); y += 5;
  text(`다 쓰면 이 장 전체를 밝은 곳에서 찍어 앱 「일지」에 올리세요. (Day ${dn})`, X0, y, 2.8, { color: '#555' });
  return cv;
}

window.downloadTracingPDF = async function() {
  const btn = document.getElementById('btn-pdf-download');
  if (btn) { btn.disabled = true; btn.textContent = '⏳ 만드는 중...'; }
  try {
    await ensureJsPDFLoaded();
    const md = WEEKS[selW].days[selD - 1];
    const fam = FONT_FAMILY[practiceFont] || FONT_FAMILY.gowun;
    // 본보기 글씨체를 미리 불러와야 캔버스에 제대로 그려짐
    if (document.fonts && document.fonts.load) {
      try { await Promise.all([document.fonts.load(`40px ${fam}`, md.p2 + md.p3), document.fonts.load(`20px ${PDF_SANS}`, '가나다')]); } catch (e) {}
    }
    // 오늘 미션을 받는 경우에만 어제의 숙제를 채워 넣음
    let hw = '';
    const cur = currentMissionAbs(), { w: cw, d: cd } = wkDay(inRound(cur));
    if (cw === selW && cd === selD) {
      const ds = lastJournalBefore(today());
      if (ds) { const j = userData.journals[ds]; hw = j.nextFix || extractTip(j.feedback) || ''; }
    }
    const canvas = buildTracingCanvas(selW, selD, hw);
    const dayNum = (selW - 1) * 7 + selD;
    const { jsPDF } = window.jspdf;
    const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    pdf.addImage(canvas.toDataURL('image/jpeg', 0.92), 'JPEG', 0, 0, 210, 297);
    pdf.save(`악필교정_Day${dayNum}_실습지.pdf`);
  } catch (err) {
    console.error('PDF 생성 오류:', err);
    alert('연습지를 만드는 중 문제가 생겼어요. 인터넷 연결을 확인하고 다시 시도해주세요.\n(' + err.message + ')');
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = '🖨️ 오늘의 실습지 PDF 받기 (A4)'; }
  }
};

// 화면·실습지에 쓸 Part 2 글자와 제목(복습 날은 그 주 단어, 자유 쓰기 날은 본보기 없음)
function part2Text(w, d) {
  const md = WEEKS[w].days[d - 1];
  if (md.p2review) return { title: '이번 주 단어 복습 (1~6일차에서 2개씩)', trace: missionWords(w, d).flat().join(' ') };
  if (md.p2free) return { title: md.p2, trace: '' };
  return { title: md.p2, trace: md.p2 };
}

function renderMission() {
  const mw = WEEKS[selW], md = mw.days[selD - 1];
  const p2 = part2Text(selW, selD);
  document.getElementById('mission-title').textContent = selW + '주차: ' + mw.title;
  document.getElementById('mission-badge').textContent = 'Day ' + ((selW-1)*7 + selD);
  document.getElementById('mission-body').innerHTML = `
    <div class="week-focus">
      <div class="week-focus-head">🔍 이번 주 관찰 포인트</div>
      <div class="week-focus-main">${mw.focus}</div>
      <div class="week-focus-q">"${mw.question}"</div>
    </div>
    <div class="font-switch">
      <span class="font-switch-label">✍️ 예시 글씨체</span>
      <button class="font-btn${practiceFont==='gowun'?' active':''}" onclick="setPracticeFont('gowun')">정자 (고운돋움)</button>
      <button class="font-btn${practiceFont==='serif'?' active':''}" onclick="setPracticeFont('serif')">명조 (인쇄체)</button>
    </div>
    <button class="btn-pdf-download" id="btn-pdf-download" onclick="downloadTracingPDF()">🖨️ 오늘의 실습지 PDF 받기 (A4)</button>
    <div class="mission-part">
      <div class="part-badge part-1">Part 1 · 선긋기</div>
      <h3>${md.p1}</h3><p>${md.p1d}</p>
    </div>
    <div class="mission-part">
      <div class="part-badge part-2">Part 2 · 단어</div>
      <h3>${p2.title}</h3><p>${md.p2d}</p>
      ${p2.trace ? `<div class="example-label">✍️ 이렇게 써보세요</div>
      <div class="grid-example" data-text="${p2.trace}" data-size="46"></div>` : ''}
    </div>
    <div class="mission-part">
      <div class="part-badge part-3">Part 3 · 문장</div>
      <h3>${md.p3.replace(/ \/ /g, ' · ')}</h3><p>${md.p3d}</p>
      ${md.p3free ? '' : `<div class="example-label">✍️ 이렇게 써보세요${/\//.test(md.p3) ? ' (「·」에서 줄을 바꿔 쓰기)' : ''}</div>
      <div class="grid-example" data-text="${md.p3.replace(/ \/ /g, ' ')}" data-size="38"></div>`}
    </div>
    <div class="day-pills">
      ${[1,2,3,4,5,6,7].map(d =>
        `<button class="day-pill${d===selD?' active':''}" onclick="selDay(${d})">${d}일</button>`
      ).join('')}
    </div>`;
  renderGridExamples();
  renderWorksheet();
  if (typeof renderSelfCheck === 'function') renderSelfCheck();
}
window.selDay = function(d) { selD = d; renderMission(); };

// 이제 미션 탭 안의 아코디언에 렌더됩니다 (이전엔 별도 탭이었음)
function renderWorksheet() {
  const target = document.getElementById('worksheet-content');
  if (!target) return;
  const mw = WEEKS[selW], md = mw.days[selD - 1];
  const dn = (selW - 1) * 7 + selD;
  const g  = WORKSHEET_GUIDE;
  let html = `
    <div class="ws-intro">
      <div class="ws-intro-icon">${mw.theme}</div>
      <div>
        <div class="ws-day">${selW}주차 ${selD}일차 · Day ${dn} / 84</div>
        <div class="ws-theme">${mw.title}</div>
        <p>${g.intro}</p>
      </div>
    </div><div class="ws-sections">`;
  g.sections.forEach((sec, i) => {
    // Part 1(선긋기)도 오늘의 미션 내용(md.p1, md.p1d)과 동일하게 맞춥니다.
    // 이전에는 Part 1만 매일 똑같은 고정 문구였는데, 이제 미션 탭과 일치합니다.
    const content = i === 0 ? md.p1 : i === 1 ? (part2Text(selW, selD).trace || md.p2) : md.p3.replace(/ \/ /g, ' · ');
    const todayHint = i === 0 ? md.p1d : null; // Part 1은 "어떻게" 안내를 스텝 위에 한 줄 더 보여줌
    html += `
      <div class="ws-section" style="--sec-color:${sec.color}">
        <div class="ws-sec-header">
          <span class="ws-sec-icon">${sec.icon}</span>
          <span class="ws-sec-label">${sec.label}</span>
          <span class="ws-sec-title">${sec.title}</span>
        </div>
        ${content ? `<div class="ws-example">${content}</div>` : ''}
        ${todayHint ? `<p class="ws-today-hint" style="font-size:12.5px;color:#40916C;background:#F0F9F0;border-radius:8px;padding:8px 12px;margin:8px 0;line-height:1.5">💡 ${todayHint}</p>` : ''}
        <ol class="ws-steps">${sec.steps.map(s => `<li>${s}</li>`).join('')}</ol>
      </div>`;
  });
  html += `</div>
    <div class="ws-checklist">
      <div class="ws-check-title">✅ 오늘의 자가 점검</div>
      <div class="ws-checks">
        ${[...((typeof WEEK_CRITERIA !== 'undefined' && WEEK_CRITERIA[selW]) || []), ...g.checklist].map(item => `
          <label class="ws-check-item">
            <input type="checkbox" onchange="checklistChange()">
            <span>${item}</span>
          </label>`).join('')}
      </div>
    </div>
    <div class="ws-print-tip">
      <span>💡</span>
      <span>이 화면을 보면서 A4 용지에 직접 연습하세요. 위의 「실습지 PDF 받기」로 받아 인쇄할 수도 있어요(iPhone: 공유 → 프린트).</span>
    </div>`;
  target.innerHTML = html;
}
window.checklistChange = function() {
  const checks = document.querySelectorAll('.ws-check-item input');
  if ([...checks].every(c => c.checked))
    document.querySelector('.ws-checklist').classList.add('all-done');
};

let breathPhase = 'idle', breathCount = 0;
window.startBreath = function() {
  if (breathPhase !== 'idle') return;
  breathCount = 0;
  document.getElementById('breath-circle').classList.remove('pulse');
  doBreath();
};
function doBreath() {
  const c = document.getElementById('breath-circle');
  const p = document.getElementById('breath-phase');
  const s = document.getElementById('breath-sub');
  if (breathCount >= BREATH_CYCLES) {
    c.textContent = '완료 ✓'; p.textContent = '마음이 차분해졌나요?'; s.textContent = '연습을 시작해봐요';
    breathPhase = 'idle';
    setTimeout(() => { c.textContent = '다시'; c.classList.add('pulse'); }, 2500);
    return;
  }
  breathPhase = 'inhale';
  c.classList.add('inhale'); c.textContent = '들숨';
  p.textContent = '코로 천천히 들이쉬세요... (4초)';
  s.textContent = `${breathCount + 1} / ${BREATH_CYCLES} 회`;
  setTimeout(() => {
    breathPhase = 'exhale'; c.classList.remove('inhale'); c.textContent = '날숨';
    p.textContent = '입으로 천천히 내쉬세요... (4초)';
    setTimeout(() => { breathCount++; doBreath(); }, 4000);
  }, 4000);
}

function setQuote() {
  document.getElementById('quote-text').innerHTML = QUOTES[dayFromStart() % QUOTES.length];
}

let warmupGuideIdx = -1;
let warmupGuideInterval = null;
let warmupGuideRemaining = 0;

window.startWarmupGuide = function() {
  document.getElementById('btn-warmup-guide').classList.add('hidden');
  document.getElementById('warmup-steps').classList.add('hidden');
  document.getElementById('warmup-guide-active').classList.remove('hidden');
  document.getElementById('mind-prep-line').classList.add('hidden');
  warmupGuideIdx = 0;
  renderWarmupGuideStep();
};

function renderWarmupGuideProgress() {
  const el = document.getElementById('warmup-guide-progress');
  if (!el) return;
  el.innerHTML = WARMUP_STEPS.map((_, i) => {
    const cls = i < warmupGuideIdx ? 'done' : (i === warmupGuideIdx ? 'current' : '');
    return `<span class="${cls}"></span>`;
  }).join('');
}

function renderWarmupGuideStep() {
  if (warmupGuideInterval) { clearInterval(warmupGuideInterval); warmupGuideInterval = null; }
  if (warmupGuideIdx >= WARMUP_STEPS.length) { finishWarmupGuide(); return; }
  const step = WARMUP_STEPS[warmupGuideIdx];
  document.getElementById('warmup-guide-icon').textContent = step.icon;
  document.getElementById('warmup-guide-title').textContent = step.title;
  document.getElementById('warmup-guide-desc').textContent = step.desc;
  warmupGuideRemaining = step.sec;
  document.getElementById('warmup-guide-timer').textContent = warmupGuideRemaining;
  renderWarmupGuideProgress();
  warmupGuideInterval = setInterval(() => {
    warmupGuideRemaining--;
    const t = document.getElementById('warmup-guide-timer');
    if (t) t.textContent = Math.max(0, warmupGuideRemaining);
    if (warmupGuideRemaining <= 0) {
      clearInterval(warmupGuideInterval); warmupGuideInterval = null;
      warmupGuideIdx++;
      renderWarmupGuideStep();
    }
  }, 1000);
}

window.skipWarmupStep = function() {
  warmupGuideIdx++;
  renderWarmupGuideStep();
};

window.stopWarmupGuide = function() {
  if (warmupGuideInterval) { clearInterval(warmupGuideInterval); warmupGuideInterval = null; }
  warmupGuideIdx = -1;
  document.getElementById('warmup-guide-active').classList.add('hidden');
  document.getElementById('warmup-steps').classList.remove('hidden');
  document.getElementById('btn-warmup-guide').classList.remove('hidden');
  document.getElementById('mind-prep-line').classList.add('hidden');
};

function finishWarmupGuide() {
  document.getElementById('warmup-guide-active').classList.add('hidden');
  document.getElementById('warmup-steps').classList.remove('hidden');
  const btn = document.getElementById('btn-warmup-guide');
  btn.classList.remove('hidden');
  btn.textContent = '✓ 손 풀기 완료! 다시 하려면 눌러주세요';
  const prep = document.getElementById('mind-prep-line');
  prep.textContent = MIND_PREP_LINE;
  prep.classList.remove('hidden');
  const circle = document.getElementById('breath-circle');
  if (circle) {
    circle.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setTimeout(() => { if (breathPhase === 'idle') window.startBreath(); }, 2500);
  }
}

// 타이머 길이: 기본 10분(600초), 바쁜 날 5분(300초). 5분으로 완료하면 일지에 short:true를 남깁니다.
let timerTotal = (() => { try { return localStorage.getItem('timerTotal') === '300' ? 300 : 600; } catch (e) { return 600; } })();
let tSec = timerTotal, tRun = false, runIv = null;
let breakShown = false, tDoneShown = false;
let swSec = 0;
let swSecAutoSaved = 0; // 지금까지 자동 저장으로 이미 클라우드에 반영된 초 (화면 표시용 swSec은 건드리지 않음)
// 시작/재개 시점의 실제 시각과 그때의 tSec/swSec 값을 기준점으로 저장.
// 매 틱마다 "1초씩 빼기/더하기"가 아니라 "지금 시각 - 기준 시각"으로 다시 계산해서,
// 아이폰이 화면을 잠그거나 다른 앱으로 전환해 setInterval이 멈췄다 늦게 돌아와도
// 실제 흐른 시간 그대로 정확하게 따라잡는다.
let runStartTs = 0, tSecAtStart = 600, swSecAtStart = 0;

const tFmt = s => String(Math.floor(s/60)).padStart(2,'0') + ':' + String(s%60).padStart(2,'0');
const swFmt = s => {
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return h > 0
    ? `${h}:${String(m).padStart(2,'0')}:${String(sec).padStart(2,'0')}`
    : `${String(m).padStart(2,'0')}:${String(sec).padStart(2,'0')}`;
};

const TIMER_RING_CIRC = 2 * Math.PI * 98; // 원 둘레 (반지름 98)
function tUpd() {
  document.getElementById('timer-display').textContent = tFmt(tSec);
  const flowTime = document.getElementById('flow-time');
  if (flowTime) flowTime.textContent = tFmt(tSec);
  const fabTime = document.getElementById('timer-fab-time');
  if (fabTime) fabTime.textContent = tFmt(tSec);
  const ring = document.getElementById('timer-ring-fill');
  if (ring) {
    const pct = tSec / timerTotal; // 남은 비율
    ring.style.strokeDasharray = TIMER_RING_CIRC;
    ring.style.strokeDashoffset = TIMER_RING_CIRC * (1 - pct);
  }
  document.getElementById('timer-display').className = 'timer-display'
    + (tRun ? ' running' : '') + (tSec <= 60 && tSec > 0 ? ' warning' : '');
}
function swUpd() {
  const el = document.getElementById('stopwatch-display');
  if (el) el.textContent = swFmt(swSec);
}
function practiceUpd() {
  const t = today();
  const ps = userData.practiceSeconds || {};
  // practiceSeconds에는 1분마다 자동 저장된 시간이 이미 들어 있으므로,
  // 스톱워치 중 '아직 저장되지 않은 부분'만 더합니다(예전에는 swSec 전체를 더해 두 번 세었음).
  const unsaved = Math.max(0, swSec - swSecAutoSaved);
  const todaySec = (ps[t] || 0) + unsaved;
  const totalSec = Object.values(ps).reduce((a, b) => a + b, 0) + unsaved;
  const now = new Date();
  let weekSec = unsaved;   // 오늘 포함 최근 7일
  for (let i = 0; i < 7; i++) {
    const d = new Date(now); d.setDate(d.getDate() - i);
    weekSec += ps[ymd(d)] || 0;
  }
  const fmt = s => {
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
    return h > 0 ? `${h}시간 ${m}분` : `${m}분`;
  };
  const el = document.getElementById('practice-stats');
  if (el) el.innerHTML =
    `오늘 <strong>${fmt(todaySec)}</strong> · 최근 7일 <strong>${fmt(weekSec)}</strong> · 전체 <strong>${fmt(totalSec)}</strong>`;
}

function setTimerBtnLabel(text) {
  const btn = document.getElementById('btn-timer');
  const fabBtn = document.getElementById('btn-timer-fab');
  if (btn) btn.textContent = text;
  if (fabBtn) fabBtn.textContent = text;
  const flowBtn = document.getElementById('flow-pause');
  if (flowBtn) flowBtn.textContent = text;
  updateTimerFab();
}

// 매초 불리는 게 아니라, "지금까지 실제로 얼마나 지났는지"를 벽시계로 다시 계산하는 함수.
// setInterval이 정확히 1000ms마다 불린다는 보장이 없어도(백그라운드에서 늦게 불려도) 항상 맞는 값이 나온다.
function timerTick() {
  const elapsed = Math.max(0, Math.round((Date.now() - runStartTs) / 1000));
  tSec = Math.max(0, tSecAtStart - elapsed);
  swSec = swSecAtStart + elapsed;

  if (!breakShown && timerTotal > 300 && tSec <= 300) { breakShown = true; showWristBreak(); }
  if (!tDoneShown && tSec <= 0) {
    tDoneShown = true;
    document.getElementById('timer-done').classList.add('show');
    beep();
  }
  if (swSec - swSecAutoSaved >= 60) autoSavePracticeTime();

  tUpd(); swUpd(); practiceUpd();
}

// ── 연습 중 화면 켜짐 유지(Wake Lock) ─────────────────────────
// 종이에 쓰는 동안 폰이 자동 잠금되면 예시 글씨가 사라지고 종료음도 못 들으므로,
// 타이머가 도는 동안만 화면을 켜 둡니다. 지원하지 않는 기기에서는 안내만 보여 줍니다.
let _wakeLock = null;
async function acquireWakeLock() {
  const hint = document.getElementById('wakelock-hint');
  try {
    if (!('wakeLock' in navigator)) throw new Error('unsupported');
    if (_wakeLock) return;
    _wakeLock = await navigator.wakeLock.request('screen');
    _wakeLock.addEventListener('release', () => { _wakeLock = null; });
    if (hint) hint.classList.remove('show');
  } catch (e) {
    _wakeLock = null;
    if (hint) hint.classList.add('show');
  }
}
function releaseWakeLock() {
  if (_wakeLock) { try { _wakeLock.release(); } catch (e) {} _wakeLock = null; }
}

function renderTimerMode() {
  const min = timerTotal / 60;
  document.querySelectorAll('.timer-mode-btn').forEach(b => b.classList.toggle('active', Number(b.dataset.m) === timerTotal));
  const set = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
  set('timer-sec-label', `${min}분 타이머`); set('timer-ring-label', `${min}분 타이머`); set('timer-done-min', min);
  const h = document.getElementById('short-hint'); if (h) h.classList.toggle('show', timerTotal === 300);
}
window.setTimerMode = function(total) {
  if (total === timerTotal) return;
  // 이미 시작한 타이머가 있으면 확인 후 바꿈(지금까지 연습한 시간은 그대로 기록됨)
  if (tRun || tSec !== timerTotal) {
    if (!confirm(`타이머를 ${total / 60}분으로 바꿀까요? 남은 시간이 다시 채워져요. (지금까지 연습한 시간은 그대로 기록돼요)`)) return;
    if (tRun) { clearInterval(runIv); runIv = null; tRun = false; releaseWakeLock(); setTimerBtnLabel('시작'); }
  }
  timerTotal = total;
  try { localStorage.setItem('timerTotal', String(total)); } catch (e) {}
  tSec = timerTotal; breakShown = false; tDoneShown = false;
  document.getElementById('timer-done').classList.remove('show');
  renderTimerMode(); tUpd();
};

window.timerToggle = function() {
  if (tRun) {
    clearInterval(runIv); runIv = null; tRun = false; releaseWakeLock();
    setTimerBtnLabel('계속');
  } else {
    setTimerBtnLabel('일시정지');
    tRun = true;
    runStartTs = Date.now();
    tSecAtStart = tSec;
    swSecAtStart = swSec;
    runIv = setInterval(timerTick, 1000);
    acquireWakeLock();
  }
  tUpd();
};

// 아이폰 화면을 잠갔다 켜거나 다른 앱에 갔다 돌아왔을 때, 다음 1초 틱을 기다리지 않고
// 그 즉시 실제 지난 시간만큼 화면을 바로 따라잡는다.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && tRun) { timerTick(); acquireWakeLock(); }  // 화면이 꺼지면 잠금이 풀리므로 다시 요청
});

// 스톱워치가 돌아가는 동안 60초마다 조용히 클라우드에 저장합니다.
// (사용자가 저장 버튼을 깜빡하고 탭을 닫아도, 지금까지 쌓인 시간은 최대 1분 오차로 이미 저장돼 있음)
// 화면상의 스톱워치·타이머는 계속 그대로 진행되며, 이건 백그라운드에서 조용히 일어납니다.
// 스톱워치의 "아직 저장 안 된 구간(swSec - swSecAutoSaved)"을 계산해서
// userData.practiceSeconds에 로컬로 반영합니다. (클라우드 저장은 별도)
// 화면에 보이는 swSec은 절대 건드리지 않고, swSecAutoSaved(저장 기준점)만 옮깁니다.
// 반환값: 실제로 반영한 초 (0이면 반영할 게 없었음)
function flushPracticeTimeToLocal() {
  const delta = swSec - swSecAutoSaved;
  if (delta <= 0) return 0;
  if (!userData.practiceSeconds) userData.practiceSeconds = {};
  const t = today();
  userData.practiceSeconds[t] = (userData.practiceSeconds[t] || 0) + delta;
  swSecAutoSaved = swSec;
  return delta;
}

let _autoSaveInFlight = false;
async function autoSavePracticeTime() {
  if (_autoSaveInFlight) return;
  if (!window._currentUser) return;
  if (swSec - swSecAutoSaved <= 0) return; // 반영할 새 시간이 없으면 넘어감
  _autoSaveInFlight = true;
  const delta = flushPracticeTimeToLocal();
  try {
    const t = today();
    // 문서 전체가 아니라 practiceSeconds의 오늘 날짜 필드 하나만 부분 갱신
    // (dot-notation 키: Firestore updateDoc이 중첩 필드 하나만 정확히 갱신하도록 함)
    const ok = await saveUserDataPartial({ [`practiceSeconds.${t}`]: userData.practiceSeconds[t] });
    if (!ok) {
      // 저장 실패 → 방금 반영한 만큼을 되돌려서, 다음 자동저장 때 다시 시도되게 함
      // (이전 버전은 실패해도 "저장됨"으로 표시해버려서 시간이 조용히 사라지는 문제가 있었습니다)
      userData.practiceSeconds[t] = Math.max(0, (userData.practiceSeconds[t] || 0) - delta);
      swSecAutoSaved -= delta;
      console.warn('연습 시간 자동 저장 실패 — 다음 저장 시도 때 재시도합니다.');
    }
  } catch (e) {
    console.error('연습 시간 자동 저장 오류:', e);
  } finally {
    _autoSaveInFlight = false;
  }
}

function commitPracticeTime() {
  flushPracticeTimeToLocal();
  swSec = 0;
  swSecAutoSaved = 0;
  swUpd(); practiceUpd();
}


window.timerReset = function() {
  clearInterval(runIv); runIv = null; tRun = false; releaseWakeLock();
  commitPracticeTime();
  saveUserData();
  tSec = timerTotal;
  breakShown = false; tDoneShown = false;
  window.closeWristBreak && window.closeWristBreak();
  setTimerBtnLabel('시작');
  document.getElementById('timer-done').classList.remove('show');
  tUpd();
  swUpd();
  practiceUpd();
};

function beep() {
  try {
    const a = new (window.AudioContext || window.webkitAudioContext)();
    [0, .25, .5].forEach(t => {
      const o = a.createOscillator(), g = a.createGain();
      o.connect(g); g.connect(a.destination);
      o.frequency.value = 880; o.type = 'sine';
      g.gain.setValueAtTime(.25, a.currentTime + t);
      g.gain.exponentialRampToValueAtTime(.001, a.currentTime + t + .35);
      o.start(a.currentTime + t); o.stop(a.currentTime + t + .35);
    });
  } catch(e) {}
}

function softChime() {
  try {
    const a = new (window.AudioContext || window.webkitAudioContext)();
    [[587.33, 0], [440, .3]].forEach(([freq, t]) => {
      const o = a.createOscillator(), g = a.createGain();
      o.connect(g); g.connect(a.destination);
      o.frequency.value = freq; o.type = 'sine';
      g.gain.setValueAtTime(.18, a.currentTime + t);
      g.gain.exponentialRampToValueAtTime(.001, a.currentTime + t + .5);
      o.start(a.currentTime + t); o.stop(a.currentTime + t + .5);
    });
  } catch(e) {}
}

function showWristBreak() {
  softChime();
  const el = document.getElementById('wrist-break');
  if (!el) return;
  el.classList.add('show');
  clearTimeout(window._wristBreakTimer);
  window._wristBreakTimer = setTimeout(() => el.classList.remove('show'), 12000);
}
window.closeWristBreak = function() {
  const el = document.getElementById('wrist-break');
  if (el) el.classList.remove('show');
  clearTimeout(window._wristBreakTimer);
};

let uploadedImg = null;
let uploadedThumb = null;

// 아이폰 최신 기종은 사진 한 장이 4000만 화소가 넘기도 합니다. 이런 대용량 사진을
// FileReader+<img> 방식(문자열로 변환 후 디코딩)으로 처리하면, iOS Safari가 메모리
// 부족으로 조용히 실패하면서 캔버스가 새까맣게 나오는 버그가 있습니다(에러 없이 실패).
// createImageBitmap()은 브라우저가 이미지를 직접 효율적으로 디코딩하는 네이티브 API라
// 이 문제가 없고, EXIF 방향 정보도 자동으로 바로잡아 줍니다(사진이 눕거나 거꾸로 나오는
// 문제도 함께 해결). 구형 브라우저에서 이 API가 없으면 기존 방식으로 자동 전환합니다.
function resizeImage(file, maxSize = 1200, quality = 0.8) {
  if (window.createImageBitmap) {
    return resizeImageViaBitmap(file, maxSize, quality).catch(err => {
      console.warn('createImageBitmap 처리 실패, 기존 방식으로 재시도합니다:', err);
      return resizeImageViaLegacyImg(file, maxSize, quality);
    });
  }
  return resizeImageViaLegacyImg(file, maxSize, quality);
}

async function resizeImageViaBitmap(file, maxSize, quality) {
  // imageOrientation: 'from-image' — EXIF 방향값을 읽어 자동으로 똑바로 세워줍니다.
  // (일부 구형 브라우저는 이 옵션 자체를 모를 수 있어 실패하면 옵션 없이 한 번 더 시도)
  let bitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch (e) {
    bitmap = await createImageBitmap(file);
  }
  try {
    let { width, height } = bitmap;
    if (width > height && width > maxSize) {
      height = Math.round(height * (maxSize / width));
      width = maxSize;
    } else if (height > maxSize) {
      width = Math.round(width * (maxSize / height));
      height = maxSize;
    }
    const canvas = document.createElement('canvas');
    canvas.width = width; canvas.height = height;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(bitmap, 0, 0, width, height);
    return canvas.toDataURL('image/jpeg', quality);
  } finally {
    if (bitmap.close) bitmap.close(); // 메모리 즉시 반환
  }
}

function resizeImageViaLegacyImg(file, maxSize, quality) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = ev => {
      const img = new Image();
      img.onload = () => {
        let { width, height } = img;
        if (width > height && width > maxSize) {
          height = Math.round(height * (maxSize / width));
          width = maxSize;
        } else if (height > maxSize) {
          width = Math.round(width * (maxSize / height));
          height = maxSize;
        }
        const canvas = document.createElement('canvas');
        canvas.width = width; canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.onerror = reject;
      img.src = ev.target.result;
    };
    r.onerror = reject;
    r.readAsDataURL(file);
  });
}

window.togglePreviewSize = function() {
  document.getElementById('upload-preview').classList.toggle('collapsed');
};

// 캔버스 픽셀을 몇 군데 샘플링해서, 사진이 새까맣게(또는 완전히 단색으로) 처리됐는지 감지합니다.
// (드물게 아이폰에서 이미지 디코딩이 조용히 실패하면, 오류 없이 새까만 사진이 만들어질 수 있어
//  사용자가 눈치채지 못한 채 AI에 새까만 사진을 보내는 걸 막기 위한 안전장치입니다)
function isLikelyBlankImage(dataUrl) {
  return new Promise(resolve => {
    const img = new Image();
    img.onload = () => {
      try {
        const c = document.createElement('canvas');
        c.width = 20; c.height = 20;
        c.getContext('2d').drawImage(img, 0, 0, 20, 20);
        const data = c.getContext('2d').getImageData(0, 0, 20, 20).data;
        let sum = 0;
        for (let i = 0; i < data.length; i += 4) sum += data[i] + data[i+1] + data[i+2];
        // 400개 픽셀의 RGB 평균이 거의 0(새까맣다)이면 실패로 간주
        resolve(sum / (data.length / 4) < 3);
      } catch (e) { resolve(false); } // 판별 자체가 안 되면 일단 통과시킴(과도한 차단 방지)
    };
    img.onerror = () => resolve(false);
    img.src = dataUrl;
  });
}

document.getElementById('file-input').addEventListener('change', e => processPhotoFile(e.target.files[0]));
// 사진 파일 → 미리보기·AI용(uploadedImg)과 저장용(uploadedThumb). 성공하면 true.
async function processPhotoFile(f) {
  if (!f) return false;
  document.getElementById('upload-filename').textContent = f.name;
  try {
    uploadedImg   = await resizeImage(f, 1200, 0.8);
    const blank = await isLikelyBlankImage(uploadedImg);
    if (blank) {
      uploadedImg = null; uploadedThumb = null;
      alert('😥 사진이 새까맣게 처리됐어요 (이 기기에서 가끔 생기는 문제예요).\n\n아래 방법 중 하나로 다시 시도해주세요:\n① 같은 사진으로 한 번 더 선택\n② 사진 앱에서 살짝 잘라내기(크롭) 후 다시 시도\n③ 그래도 안 되면 스크린샷으로 찍은 사진으로 시도');
      document.getElementById('upload-filename').textContent = '';
      return false;
    }
    uploadedThumb = await resizeImage(f, 700, 0.6);
    const img = document.getElementById('upload-preview');
    img.src = uploadedImg; img.style.display = 'block'; img.classList.add('collapsed');
    document.getElementById('upload-preview-hint').classList.add('show');
    return true;
  } catch (err) {
    console.error('이미지 처리 오류:', err);
    alert('이미지를 처리하는 중 오류가 발생했습니다. 다른 사진으로 시도해주세요.');
    return false;
  }
}

// ① 연습 완료 저장 — 자가진단 + 연습시간(스톱워치)만으로 오늘 스탬프를 찍습니다.
// 사진이나 AI 피드백이 전혀 없어도 이 버튼만 누르면 "오늘 완료"로 인정됩니다.
window.savePracticeCompletion = async function() {
  const btn = document.getElementById('btn-save-practice');
  const origText = btn.textContent;
  btn.disabled = true;
  btn.textContent = '⏳ 저장 중...';
  const t = journalDate;
  if (!userData.journals)     userData.journals = {};
  if (!userData.completedDays) userData.completedDays = {};
  if (!userData.practiceSeconds) userData.practiceSeconds = {};

  // 스톱워치가 돌아가고 있으면 정지 후 시간 반영 (자동저장된 부분은 제외하고 나머지만)
  if (tRun) {
    clearInterval(runIv); runIv = null; tRun = false; releaseWakeLock();
    setTimerBtnLabel('시작');
  }
  flushPracticeTimeToLocal();
  swSec = 0;
  swSecAutoSaved = 0;
  swUpd(); practiceUpd();

  // 기존 일지 내용(사진/피드백)이 있으면 그대로 유지하고, 자가진단 값만 갱신
  const existing = userData.journals[t] || {};
  userData.journals[t] = {
    ...existing,
    ...selfCheckFields(),
    ...missionDayField(t),
    nextFix: document.getElementById('nextfix-input').value.trim(),
    short: timerTotal === 300 && t === today(),
    savedAt: new Date().toISOString()
  };
  userData.completedDays[t] = true;
  const ok = await saveUserData();

  btn.disabled = false;
  btn.textContent = origText;

  if (!ok) {
    // 저장이 실제로 실패했을 때는 "완료" 대신 명확한 오류를 보여줍니다
    // (이전에는 실패해도 무조건 "저장 완료"가 떠서 사용자가 실패를 알 방법이 없었습니다)
    alertSaveFailed('⚠️ 저장에 실패했어요. 인터넷 연결을 확인하고 다시 시도해주세요.\n(입력하신 내용은 화면에 그대로 남아있으니 다시 눌러주시면 됩니다)');
    return false;
  }

  updateDash(); renderCalendar(); renderHomework();
  if (t === today()) { const rb = document.getElementById('reminder-banner'); if (rb) { rb.classList.remove('show'); rb.dataset.want = ''; } }
  const ok2 = document.getElementById('save-ok-practice');
  ok2.classList.add('show');
  setTimeout(() => ok2.classList.remove('show'), 3000);
  celebrateStamp();
  renderTodayHero();
  return true;
};

// ② 사진 & 피드백 저장 — 선택 사항. 완료(스탬프) 여부와 무관하게 언제든 추가·수정 가능합니다.
// (아직 그날 연습 완료를 안 한 상태에서 이걸 먼저 눌러도, 자연스럽게 그날도 완료로 처리됩니다 —
//  "AI 피드백까지 받았다"는 것 자체가 이미 그날 연습했다는 뜻이니까요.)
window.saveJournal = async function() {
  const btn = document.getElementById('btn-save');
  const origText = btn.textContent;
  btn.disabled = true;
  btn.textContent = uploadedThumb ? '📤 사진 저장 중...' : '💾 저장 중...';
  const t = journalDate;
  if (!userData.journals)     userData.journals = {};
  if (!userData.completedDays) userData.completedDays = {};
  if (!userData.practiceSeconds) userData.practiceSeconds = {};

  // savePracticeCompletion과 동일하게, 여기서도 돌아가는 타이머/스톱워치가 있으면 함께 정지하고 반영합니다.
  // (이전에는 이 버튼만 눌렀을 때 타이머가 계속 돌아가는 비대칭 동작이 있었습니다)
  if (tRun) {
    clearInterval(runIv); runIv = null; tRun = false; releaseWakeLock();
    setTimerBtnLabel('시작');
  }
  flushPracticeTimeToLocal();
  swSec = 0;
  swSecAutoSaved = 0;
  swUpd(); practiceUpd();

  let hasPhoto = (userData.journals[t] && userData.journals[t].hasPhoto) || false;
  let photoFailed = false;
  if (uploadedThumb && window._currentUser && canWrite()) {
    try {
      const photoRef = window._doc(window._db, 'users', window._currentUser.uid, 'journalPhotos', t);
      const savedPhoto = uploadedThumb;
      await window._setDoc(photoRef, { photo: savedPhoto, savedAt: new Date().toISOString() });
      hasPhoto = true;
      uploadedThumb = null;
      if (galleryCache) {
        const idx = galleryCache.findIndex(it => it.ds === t);
        if (idx >= 0) galleryCache[idx].photo = savedPhoto;
        else { galleryCache.unshift({ ds: t, photo: savedPhoto }); galleryCache.sort((a, b) => b.ds.localeCompare(a.ds)); }
      }
    } catch (e) {
      console.error('사진 저장 오류:', e);
      photoFailed = true;   // uploadedThumb는 남겨 두어 다시 누르면 재시도
    }
  }
  const existing = userData.journals[t] || {};
  userData.journals[t] = {
    ...existing,
    weakness: document.getElementById('weakness-input').value,
    feedback: document.getElementById('feedback-input').value,
    nextFix: document.getElementById('nextfix-input').value.trim(),
    benchmark: !!document.getElementById('bench-input').checked,
    ...missionDayField(t),
    ...(selfScore ? selfCheckFields() : {}),
    hasPhoto: hasPhoto,
    savedAt:  new Date().toISOString()
  };
  // 사진/피드백을 저장했다는 건 그날 이미 연습했다는 뜻이므로, 완료 표시도 함께 남김
  // (다만 "연습 완료로 저장" 버튼과 달리 축하 스탬프 연출은 생략 — 그건 연습 완료 시점에만)
  userData.completedDays[t] = true;
  const ok = await saveUserData();

  btn.disabled = false;
  btn.textContent = origText;

  if (!ok) {
    alertSaveFailed('⚠️ 저장에 실패했어요. 인터넷 연결을 확인하고 다시 시도해주세요.\n(사진이 이미 업로드됐다면 그건 남아있고, 텍스트만 다시 저장하면 됩니다)');
    return false;
  }

  updateDash(); renderCalendar(); renderHomework();
  if (galleryCache) galleryCache.forEach(it => { if (it.ds === t) it.benchmark = userData.journals[t].benchmark; });
  if (t === today()) { const rb = document.getElementById('reminder-banner'); if (rb) { rb.classList.remove('show'); rb.dataset.want = ''; } }
  if (photoFailed) {
    alert('⚠️ 글은 저장됐지만 사진은 저장하지 못했어요.\n인터넷 연결을 확인한 뒤 「사진·메모 보관」을 한 번 더 눌러 주세요. (사진은 화면에 그대로 있어요)');
    return false;
  }
  const ok2 = document.getElementById('save-ok');
  ok2.classList.add('show');
  setTimeout(() => ok2.classList.remove('show'), 3000);
  renderTodayHero();
  return true;
};

function celebrateStamp() {
  const el = document.getElementById('stamp-celebrate');
  if (!el) return;
  const flower = document.getElementById('stamp-flower');
  const streak = (typeof computeStreak === 'function') ? computeStreak() : 0;
  const cap = document.getElementById('stamp-caption');
  if (cap) {
    cap.textContent = streak >= 2
      ? `${streak}일 연속 달성! 대단해요 🔥`
      : '오늘도 완료! 수고했어요 🎉';
  }
  el.classList.remove('hidden');
  if (flower) { flower.style.animation = 'none'; void flower.offsetWidth; flower.style.animation = ''; }
  if (typeof beep === 'function') beep();
  clearTimeout(window._stampTimer);
  window._stampTimer = setTimeout(() => el.classList.add('hidden'), 2200);
}

let journalDate = today();

window.setJournalToday = function() {
  journalDate = today();
  const input = document.getElementById('journal-date');
  if (input) input.value = journalDate;
  loadJournal();
};

window.onJournalDateChange = function() {
  const input = document.getElementById('journal-date');
  if (!input || !input.value) return;
  if (input.value > today()) {
    alert('아직 오지 않은 날짜는 선택할 수 없어요.');
    input.value = journalDate;
    return;
  }
  journalDate = input.value;
  loadJournal();
};

function dayNumOf(ds) {
  const start = parseLocalDate(userData.startDate || ds);
  const dt = new Date(ds);
  return Math.min(Math.max(Math.floor((dt - start) / 864e5) + 1, 1), 84);
}

async function loadJournal() {
  const t = journalDate;
  const j = (userData.journals || {})[t] || {};
  document.getElementById('weakness-input').value = j.weakness || '';
  document.getElementById('feedback-input').value = stripMarkdown(j.feedback || '');
  autoGrowTextarea(document.getElementById('feedback-input'));
  selfScore = j.score || null;
  selfCheckOld = (!j.score && j.selfCheck) ? j.selfCheck : null;
  document.getElementById('nextfix-input').value = j.nextFix || '';
  document.getElementById('bench-input').checked = !!j.benchmark;
  renderSelfCheck();

  const input = document.getElementById('journal-date');
  if (input) { input.value = t; input.max = today(); }

  const note = document.getElementById('journal-date-note');
  const btnToday = document.getElementById('btn-journal-today');
  if (note) {
    if (t !== today()) {
      const dn = missionDayFor(t);
      const { w, d } = wkDay(dn);
      note.innerHTML = `📅 <strong>${t}</strong> (Day ${dn}/84 · ${w}주차 ${d}일차)의 일지를 작성/수정 중이에요. 저장하면 그날 기록으로 반영됩니다.`;
      note.classList.add('show');
      if (btnToday) btnToday.style.display = '';
    } else {
      note.classList.remove('show');
      if (btnToday) btnToday.style.display = 'none';
    }
  }

  uploadedImg = null;
  uploadedThumb = null;
  const preview = document.getElementById('upload-preview');
  const hint = document.getElementById('upload-preview-hint');
  const fname = document.getElementById('upload-filename');
  if (preview) { preview.src = ''; preview.style.display = 'none'; preview.classList.add('collapsed'); }
  if (hint) hint.classList.remove('show');
  if (fname) fname.textContent = '';
  const ai = document.getElementById('ai-result');
  if (ai) { ai.innerHTML = ''; ai.classList.remove('show'); }

  if (j.hasPhoto && window._currentUser) {
    try {
      const cached = galleryCache && galleryCache.find(it => it.ds === t);
      let photo = cached ? cached.photo : null;
      if (!photo) {
        const ref = window._doc(window._db, 'users', window._currentUser.uid, 'journalPhotos', t);
        const snap = await window._getDoc(ref);
        if (snap.exists()) photo = snap.data().photo;
      }
      if (photo && journalDate === t) {
        uploadedImg = photo;
        uploadedThumb = null;
        if (preview) { preview.src = photo; preview.style.display = 'block'; preview.classList.add('collapsed'); }
        if (hint) hint.classList.add('show');
        if (fname) fname.textContent = '저장된 사진을 불러왔어요';
      }
    } catch (e) {
      console.error('저장된 사진 불러오기 오류:', e);
    }
  }
}

// 자가 진단: 관찰 포인트를 얼마나 지켰는지 1~5점(score). 예전 기록의 3단계(selfCheck)도 그대로 읽습니다.
let selfScore = null;      // 1~5
let selfCheckOld = null;   // 예전 3단계 값(점수가 없는 옛 기록 표시용)
function selfCheckLabel(v) {
  return { good: '😊 잘됨', soso: '😐 보통', hard: '😥 아쉬움' }[v] || '-';
}
function scoreLabel(j) {
  if (j.score) return `${j.score}점 / 5점`;
  return j.selfCheck ? selfCheckLabel(j.selfCheck) : '';
}
// 저장할 값: 점수와 함께, 예전 화면·통계와 맞도록 3단계 값도 같이 둡니다.
function selfCheckFields() {
  if (!selfScore) return { score: null };
  return { score: selfScore, selfCheck: selfScore >= 4 ? 'good' : selfScore === 3 ? 'soso' : 'hard' };
}
function renderSelfCheck() {
  const dn = (typeof journalDate !== 'undefined') ? missionDayFor(journalDate) : 1;
  const { w } = wkDay(dn);
  const mw = WEEKS[w] || WEEKS[selW];
  const q = document.getElementById('selfcheck-q');
  if (q && mw) q.innerHTML = `관찰 포인트 <strong>「${mw.focus}」</strong>를 얼마나 지켰나요?`;
  const crit = document.getElementById('selfcheck-criteria');
  const list = (typeof WEEK_CRITERIA !== 'undefined' && WEEK_CRITERIA[w]) || [];
  if (crit) crit.innerHTML = list.length ? '점검 기준: ' + list.map(c => '· ' + escHtml(c)).join(' ') : '';
  document.querySelectorAll('.selfcheck-opt').forEach(b => {
    b.classList.toggle('selected', Number(b.dataset.v) === selfScore);
  });
  const old = document.getElementById('selfcheck-old');
  if (old) old.textContent = (!selfScore && selfCheckOld) ? `이전 기록: ${selfCheckLabel(selfCheckOld)} (점수를 고르면 새로 저장돼요)` : '';
}
window.selectSelfCheck = function(v) {
  selfScore = (selfScore === v) ? null : v;
  renderSelfCheck();
};

window.ackFinish = function() {
  userData.finishAck = true;
  saveUserDataPartial({ finishAck: true });
  renderHomework();
};

// ── 안내는 한 번에 하나만 ────────────────────────────────────
// 오늘 화면 위쪽 안내가 여러 개 쌓이지 않도록 중요한 순서대로 하나만 보여 줍니다.
// 완주 > 기준 측정 > 성장 분석 제안 > 어제의 숙제 > 복귀 안내
function showOneNotice() {
  const order = ['finish-card', 'bench-card', 'growth-milestone-banner', 'homework-card', 'reminder-banner'];
  let shown = false;
  order.forEach(id => {
    const el = document.getElementById(id); if (!el) return;
    const isCard = el.classList.contains('homework-card');
    const wants = isCard ? el.dataset.want === '1' : el.dataset.want === '1' || el.classList.contains('show');
    if (!isCard) el.dataset.want = wants ? '1' : '';
    const on = wants && !shown;
    if (isCard) el.classList.toggle('hidden', !on); else el.classList.toggle('show', on);
    if (on) shown = true;
  });
}
// 닫기(✕)를 누른 배너는 다시 나오지 않게
['reminder-banner', 'growth-milestone-banner'].forEach(id => document.addEventListener('click', e => {
  const el = document.getElementById(id);
  if (el && e.target.closest && e.target.closest('#' + id + ' .reminder-banner-close')) { el.dataset.want = ''; setTimeout(showOneNotice, 0); }
}, true));

// ── 어제의 숙제 · 기준 측정 안내 ─────────────────────────────
// 피드백이 다음 날 연습으로 이어지도록, 가장 최근 일지의 "내일 고칠 점"·약점·AI의 다음 연습 팁을
// 오늘 화면 맨 위에 보여 줍니다.
function extractTip(feedback) {
  if (!feedback) return '';
  const m = String(feedback).match(/다음 연습 팁\**\s*[:：]\s*\**\s*(.+)/);
  return m ? m[1].replace(/\*\*/g, '').trim() : '';
}
function extractImprove(feedback) {
  if (!feedback) return '';
  const m = String(feedback).match(/개선 포인트\**\s*[:：]\s*\**\s*(.+)/);
  return m ? m[1].replace(/\*\*/g, '').trim() : '';
}
function lastJournalBefore(ds) {
  const jn = userData.journals || {};
  const keys = Object.keys(jn).filter(k => k < ds && jn[k] && (jn[k].nextFix || jn[k].weakness || extractTip(jn[k].feedback))).sort();
  return keys.length ? keys[keys.length - 1] : null;
}
function benchmarkDates() {
  const jn = userData.journals || {};
  return Object.keys(jn).filter(k => jn[k] && jn[k].benchmark).sort();
}
function renderHomework() {
  const card = document.getElementById('homework-card');
  const bcard = document.getElementById('bench-card');
  if (!card || !bcard) return;
  const t = today();
  const ds = lastJournalBefore(t);
  if (ds) {
    const j = userData.journals[ds];
    const tip = extractTip(j.feedback);
    const rows = [];
    if (j.nextFix) rows.push(`<div class="hw-row"><b>고칠 점</b> ${escHtml(j.nextFix)}</div>`);
    if (j.weakness) rows.push(`<div class="hw-row"><b>약점 메모</b> ${escHtml(j.weakness)}</div>`);
    if (tip) rows.push(`<div class="hw-row"><b>AI 팁</b> ${escHtml(tip)}</div>`);
    const [, m, d] = ds.split('-').map(Number);
    card.innerHTML = `<div class="hw-title">📌 ${ds === ymdOffset(-1) ? '어제' : `${m}/${d}`}의 숙제</div>${rows.join('')}
      <div class="hw-sub">오늘 연습에서 이것부터 확인해 보세요. 오늘 일지의 「내일 고칠 점」이 내일 여기에 나와요.</div>`;
    card.dataset.want = '1';
  } else {
    card.dataset.want = '';
  }
  // 84일 완주 축하(한 번 확인하면 숨김)
  const fcard = document.getElementById('finish-card');
  if (fcard) {
    if (doneCount() >= 84 && !userData.finishAck) {
      fcard.innerHTML = `<div class="hw-title">🎉 84일 완주를 축하해요!</div>
        <div class="hw-row">마지막 <b>기준 문장 측정(4회차)</b>을 하고, 「통계 → 사진 모아보기」에서 첫 측정과 비교해 보세요.</div>
        <div class="hw-row">내일부터는 <b>2회차(복습)</b>로 Day 1부터 다시 이어집니다. 기록은 모두 그대로 남아요.</div>
        <button type="button" class="btn btn-primary" style="width:100%;margin-top:10px" onclick="ackFinish()">2회차(복습)로 계속하기</button>`;
      fcard.dataset.want = '1';
    } else fcard.dataset.want = '';
  }

  // 기준 측정: 완료 0·28·56·84일 시점마다 1번씩
  // 가장 최근에 넘은 측정 시점(완료 0·28·56·84일) 뒤에 측정 기록이 없을 때만 그 회차를 안내합니다.
  // (도중에 시작한 사용자에게 지난 회차까지 몰아서 요청하지 않음)
  const done = doneCount();
  const k = BENCH_AT.filter(n => done >= n).length - 1;          // 지금 해당하는 회차(0부터)
  const cdates = Object.keys(userData.completedDays || {}).filter(x => userData.completedDays[x]).sort();
  const since = BENCH_AT[k] === 0 ? '' : (cdates[BENCH_AT[k] - 1] || '');   // 그 시점에 도달한 날
  const measured = benchmarkDates().some(x => x >= since);
  const todayIsBench = !!((userData.journals || {})[t] || {}).benchmark;
  if (k >= 0 && !measured && !todayIsBench) {
    const nth = k + 1;
    bcard.innerHTML = `<div class="hw-title">📏 기준 문장 측정 ${nth}회차 (총 4회)</div>
      <div class="hw-row">오늘 연습 <b>전에</b>, 늘 쓰던 펜으로 「${BENCH_SENTENCE}」를 평소 속도로 3번 써 주세요.</div>
      <div class="hw-row">연습을 마친 뒤 기록 화면에서 이 종이를 찍고 <b>「📏 기준 문장 측정 사진이에요」</b>에 체크하면 끝이에요.</div>
      <div class="hw-sub">같은 문장·같은 조건으로 4번(첫날, 28·56·84일 완료 뒤) 써서, 사진 모아보기에서 변화를 정확히 비교합니다.</div>`;
    bcard.dataset.want = '1';
  } else {
    bcard.dataset.want = '';
  }
  showOneNotice();
  if (typeof renderTodayHero === 'function' && document.getElementById('today-hero')) renderTodayHero();
}

const AI_WORKER_URL = 'https://handwriting-ai-coach.ljcletter.workers.dev';

async function requestAIFeedback(uc) {
  let res;
  try {
    res = await fetch(AI_WORKER_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: 'claude-sonnet-4-6', max_tokens: 1000, messages: [{ role: 'user', content: uc }] })
    });
  } catch (networkErr) {
    const e = new Error('네트워크 연결에 실패했습니다 (' + networkErr.message + ')');
    e.retryable = true;
    throw e;
  }

  const rawText = await res.text();
  let data = null;
  try { data = rawText ? JSON.parse(rawText) : null; } catch (_) {}

  const RETRYABLE_STATUSES = new Set([403, 408, 409, 425, 429, 500, 502, 503, 504, 529]);

  if (!res.ok) {
    const detail = (data && data.error && (data.error.message || JSON.stringify(data.error)))
      || rawText.slice(0, 200)
      || '(응답 본문 없음)';
    const e = new Error(`HTTP ${res.status}: ${detail}`);
    e.status = res.status;
    e.retryable = RETRYABLE_STATUSES.has(res.status);
    throw e;
  }
  if (data && data.error) {
    const e = new Error(data.error.message || JSON.stringify(data.error));
    e.retryable = true;
    throw e;
  }
  if (!data || !data.content) {
    const e = new Error('응답이 비어 있습니다: ' + rawText.slice(0, 200));
    e.retryable = true;
    throw e;
  }
  return data.content.map(i => i.text || '').join('');
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

window.getAIFeedback = async function() {
  const weak = document.getElementById('weakness-input').value.trim();
  const dn = missionDayFor(journalDate);
  const { w: jw, d: jd } = wkDay(dn);
  const mw = WEEKS[jw], md = mw.days[jd - 1];
  const isPast = journalDate !== today();
  const loadingEl = document.getElementById('ai-loading');
  const resultEl  = document.getElementById('ai-result');
  loadingEl.classList.add('show');
  loadingEl.textContent = '⏳ AI 코치가 글씨를 분석 중입니다...';
  resultEl.classList.remove('show');
  document.getElementById('btn-ai').disabled = true;

  const uc = [];
  if (uploadedImg) {
    const b = uploadedImg.split(',')[1];
    const mt = uploadedImg.split(';')[0].split(':')[1] || 'image/jpeg';
    uc.push({ type: 'image', source: { type: 'base64', media_type: mt, data: b } });
  }
  let pr = `당신은 한국어 손글씨 교정 전문 AI 코치입니다.\n대상 날짜: ${journalDate}${isPast ? ' (지난 연습에 대한 피드백)' : ''}\nDay ${dn}/84 (${jw}주차 ${jd}일차), 주제: ${mw.title}\n이번 주 관찰 포인트: ${mw.focus}\nPart 1: ${md.p1}\nPart 2: ${md.p2}\nPart 3: ${md.p3}`;
  if (userData.leftHanded) pr += `\n학습자는 왼손잡이입니다. 자세·종이 각도·번짐·기울기 조언은 왼손잡이 기준으로 해 주세요(획순은 같음).`;
  if ((userData.journals[journalDate] || {}).short) pr += `\n이날은 바쁜 날 5분 연습(선긋기와 약점 1개만)을 했습니다.`;
  if (weak) pr += `\n학습자가 발견한 불규칙 부분: ${weak}`;
  const crit = (typeof WEEK_CRITERIA !== 'undefined' && WEEK_CRITERIA[jw]) || [];
  if (crit.length) pr += `\n이번 주 점검 기준: ${crit.map((c, i) => `(${i + 1}) ${c}`).join(' ')}`;
  // 최근 기록(이 날짜 이전 3개): 지난 지적이 고쳐졌는지 확인하게 함
  const jn = userData.journals || {};
  const recent = Object.keys(jn).filter(k => k < journalDate && jn[k]).sort().slice(-3)
    .map(k => { const r = jn[k]; const parts = [];
      if (r.weakness) parts.push(`약점: ${r.weakness}`);
      const imp = extractImprove(r.feedback); if (imp) parts.push(`지난 개선 포인트: ${imp}`);
      if (r.nextFix) parts.push(`스스로 정한 고칠 점: ${r.nextFix}`);
      return parts.length ? `- ${k} ${parts.join(' / ')}` : ''; }).filter(Boolean);
  if (recent.length) pr += `\n\n최근 기록:\n${recent.join('\n')}`;
  pr += uploadedImg
    ? '\n\n업로드된 글씨 사진을 분석해 피드백을 제공해주세요. 최근 기록의 지적이 이번 사진에서 고쳐졌는지 먼저 판단하고, 점검 기준을 하나씩 확인해 주세요. 어느 글자의 어느 획인지 구체적으로 짚어 주세요. 사진이 흐리거나 잘려서 판단할 수 없는 부분은 추측하지 말고 판단할 수 없다고 말해 주세요.'
    : '\n\n(사진 없음 — 글씨를 보지 못했으므로 평가하지 말고, 해당 날짜 미션과 최근 기록을 바탕으로 연습 포인트와 격려를 제공해주세요.)';
  pr += `\n\n다음 형식으로 350자 내외:\n${uploadedImg && crit.length ? '📋 **기준 점검**: 기준마다 ○/△/× 한 줄\n' : ''}✅ **잘한 점**: 1~2가지\n🔍 **개선 포인트**: 가장 중요한 1가지(글자와 획을 짚어서)\n💡 **다음 연습 팁**: 내일 바로 할 수 있는 1가지\n🌱 **응원 한마디**: 따뜻한 한 문장\n\n친근하고 격려적인 톤으로.`;
  uc.push({ type: 'text', text: pr });

  const MAX_TRIES = 5;
  let lastErr = null;
  for (let attempt = 1; attempt <= MAX_TRIES; attempt++) {
    try {
      if (attempt > 1) {
        loadingEl.textContent = `⏳ 연결이 잠시 불안정해요. 다시 시도 중... (${attempt}/${MAX_TRIES})`;
      }
      const txt = await requestAIFeedback(uc);
      resultEl.innerHTML = renderMarkdownHtml(txt);
      resultEl.classList.add('show');
      document.getElementById('feedback-input').value = stripMarkdown(txt);
      autoGrowTextarea(document.getElementById('feedback-input'));
      loadingEl.classList.remove('show');
      document.getElementById('btn-ai').disabled = false;
      return;
    } catch (err) {
      lastErr = err;
      console.error(`AI 피드백 오류 (시도 ${attempt}/${MAX_TRIES}, status=${err.status || '-'}, retryable=${err.retryable}):`, err);
      const canRetry = err.retryable !== false;
      if (attempt < MAX_TRIES && canRetry) {
        const backoff = Math.min(1500 * Math.pow(1.7, attempt - 1), 8000);
        const jitter = Math.random() * 400;
        await sleep(backoff + jitter);
      } else if (!canRetry) {
        break;
      }
    }
  }

  const statusInfo = lastErr && lastErr.status ? ` [HTTP ${lastErr.status}]` : '';
  resultEl.innerHTML = '😥 AI 코치 연결에 실패했어요.<br>잠시 후 <strong>"✨ 피드백 받기"</strong>를 다시 눌러주세요.<br><span style="font-size:11px;color:var(--text3)">(오류' + statusInfo + ': ' + (lastErr ? lastErr.message : '알 수 없음') + ')</span>';
  resultEl.classList.add('show');
  loadingEl.classList.remove('show');
  document.getElementById('btn-ai').disabled = false;
};

let calY = new Date().getFullYear(), calM = new Date().getMonth();

// 아이폰 등에서 화면을 껐다 켜거나 다른 앱에 갔다 오면, 페이지가 완전히 새로고침되지 않고
// 그대로 메모리에 남아있는 경우가 많다. 그 사이 자정을 넘기면 calY/calM(캘린더가 보여주는 연/월)이
// "어제 기준 이번 달"에 그대로 멈춰있어서, 오늘 막 완료한 날짜가 캘린더에 안 보이는 문제가 생긴다.
// 화면이 다시 보일 때마다 날짜가 바뀌었는지 확인해서, 필요하면 오늘 기준으로 다시 맞춘다.
let _lastKnownToday = today();
let _lastKnownY = calY, _lastKnownM = calM;
function checkDateRollover() {
  const now = new Date();
  const t = ymd(now);
  if (t === _lastKnownToday) return;
  // 사용자가 일부러 다른 달을 보고 있었다면(예: 지난달 기록 확인 중) 그 화면은 건드리지 않는다.
  const wasViewingCurrentMonth = (calY === _lastKnownY && calM === _lastKnownM);
  _lastKnownToday = t;
  _lastKnownY = now.getFullYear();
  _lastKnownM = now.getMonth();
  if (wasViewingCurrentMonth) { calY = _lastKnownY; calM = _lastKnownM; }
  if (typeof updateDash === 'function') updateDash();
  if (typeof renderHomework === 'function') renderHomework();
  const calTab = document.getElementById('tab-calendar');
  if (calTab && calTab.classList.contains('active')) renderCalendar();
  const statsTab = document.getElementById('tab-stats');
  if (statsTab && statsTab.classList.contains('active') && typeof renderStats === 'function') renderStats();
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') checkDateRollover();
});
function renderCalendar() {
  const start = parseLocalDate(userData.startDate || today());
  const end   = new Date(start); end.setDate(end.getDate() + 83);
  document.getElementById('cal-title').textContent = calY + '년 ' + (calM+1) + '월';
  const first = new Date(calY, calM, 1), last = new Date(calY, calM+1, 0);
  const g = document.getElementById('cal-grid'); g.innerHTML = '';
  for (let i = 0; i < first.getDay(); i++) {
    const d = document.createElement('div'); d.className = 'cal-day empty'; g.appendChild(d);
  }
  for (let d = 1; d <= last.getDate(); d++) {
    const dt = new Date(calY, calM, d), ds = ymd(dt);
    const el = document.createElement('div');
    const inC  = dt >= start && dt <= end;
    const isT  = ds === today();
    const isDone = (userData.completedDays || {})[ds];
    const isFrozen = !isDone && (userData.streakFreezes || {})[ds];
    const sec = (userData.practiceSeconds || {})[ds] || 0;
    const min = Math.round(sec / 60);
    el.className = 'cal-day' + (isDone ? ' done' : isFrozen ? ' frozen' : inC ? ' challenge' : '') + (isT ? ' today' : '');
    el.innerHTML = `<div class="cal-day-content"><span class="cal-day-num">${d}</span>` +
      (isDone && min > 0 ? `<span class="cal-day-min">${min}분</span>` : '') + `</div>` +
      (isDone ? calFlowerSVG() : '') +
      (isFrozen ? `<span class="cal-day-frozen-icon" aria-hidden="true">❄️</span>` : '');
    if (isDone) {
      el.classList.add('clickable');
      el.title = '누르면 그날의 기록을 볼 수 있어요';
      el.onclick = () => showJournalDetail(ds);
    } else if (isFrozen) {
      el.title = '스트릭 프리즈로 보호된 날이에요 (주 1회 자동 적용)';
    }
    g.appendChild(el);
  }
  document.getElementById('cal-done-count').textContent = doneCount();
}

function calFlowerSVG() {
  return `<svg class="cal-flower" width="30" height="30" viewBox="0 0 100 100" aria-hidden="true">
    <g transform="translate(50,50)">
      <g fill="#2D6A4F" opacity="0.9">
        ${[0,45,90,135,180,225,270,315].map(a =>
          `<ellipse cx="0" cy="-30" rx="11" ry="18" transform="rotate(${a})"/>`).join('')}
      </g>
      <circle cx="0" cy="0" r="16" fill="#5E3FA0"/>
      <path d="M-7,0 L-2,6 L8,-6" stroke="#fff" stroke-width="3" fill="none" stroke-linecap="round" stroke-linejoin="round"/>
    </g>
  </svg>`;
}
window.calPrev = function() { if (calM===0){calY--;calM=11;}else calM--; renderCalendar(); };
window.calNext = function() { if (calM===11){calY++;calM=0;}else calM++; renderCalendar(); };

// 피드백 메모창(textarea)이 내용 길이에 맞춰 자동으로 늘어나도록.
// (고정 4줄 스크롤 안에 내용이 잘려서 다 못 읽고 넘어가는 문제 방지 — 너무 길면 max-height에서만 스크롤)
window.autoGrowTextarea = function(el) {
  if (!el) return;
  el.style.height = 'auto';
  const maxH = parseInt(getComputedStyle(el).maxHeight, 10) || 420;
  const next = Math.min(el.scrollHeight, maxH);
  el.style.height = next + 'px';
  el.classList.toggle('at-max', el.scrollHeight > maxH);
};

function escHtml(s) {
  return String(s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/\n/g, '<br>');
}

// AI 피드백에 포함된 마크다운(#, ##, **, - )을 실제 스타일로 렌더링.
// 화면에 그대로 보여줄 때(ai-result 박스, 상세 모달, 성장 리포트) 사용.
function renderMarkdownHtml(s) {
  const bold = t => t.replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>');
  const escaped = String(s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return escaped
    .split('\n')
    .map(line => {
      const h = line.match(/^(#{1,6})\s+(.*)$/);
      if (h) {
        const size = h[1].length === 1 ? '15px' : h[1].length === 2 ? '14px' : '13px';
        return `<div style="font-weight:700;font-size:${size};margin:10px 0 4px;color:var(--text)">${bold(h[2])}</div>`;
      }
      const li = line.match(/^[-*]\s+(.*)$/);
      if (li) return `<div style="padding-left:14px;margin:2px 0">• ${bold(li[1])}</div>`;
      return bold(line);
    })
    .join('<br>');
}

// 마크다운 기호(#, **, -)를 걷어낸 순수 텍스트. 편집 가능한 <textarea>(피드백 메모)는
// 굵게/제목 같은 서식을 표시할 수 없으므로, 여기엔 기호가 남지 않은 버전을 넣는다.
function stripMarkdown(s) {
  return String(s)
    .replace(/^#{1,6}\s*/gm, '')
    .replace(/\*\*(.*?)\*\*/g, '$1')
    .replace(/^[-*]\s+/gm, '• ')
    .trim();
}

function formatFeedbackHtml(s) {
  return renderMarkdownHtml(s);
}

window.showJournalDetail = async function(ds) {
  const j   = (userData.journals || {})[ds] || {};
  const sec = (userData.practiceSeconds || {})[ds] || 0;

  const dateObj   = new Date(ds);
  const dateLabel = `${dateObj.getFullYear()}년 ${dateObj.getMonth() + 1}월 ${dateObj.getDate()}일`;

  const dn = missionDayFor(ds);
  const { w, d } = wkDay(dn);
  const mw = WEEKS[w];

  const min = Math.floor(sec / 60), s = sec % 60;
  const timeLabel = sec > 0 ? `${min}분 ${s}초` : '';

  document.getElementById('modal-body').innerHTML = `
    <div class="modal-date">${dateLabel} · Day ${dn}/84 (${w}주차 ${d}일차)</div>
    <div class="modal-title">${mw ? '✍️ ' + mw.title : ''}</div>
    ${j.hasPhoto ? `
    <div class="modal-section" id="modal-photo-section">
      <div class="modal-section-label">📷 그날 연습 사진</div>
      <div class="modal-section-body empty" id="modal-photo-body">⏳ 사진 불러오는 중...</div>
    </div>` : ''}
    <div class="modal-section">
      <div class="modal-section-label">⏱ 실제 연습 시간</div>
      <div class="modal-section-body${timeLabel ? '' : ' empty'}">${timeLabel || '기록된 연습 시간이 없어요'}</div>
    </div>
    ${(j.score || j.selfCheck) ? `
    <div class="modal-section">
      <div class="modal-section-label">🔍 자가 진단 (관찰 포인트)</div>
      <div class="modal-section-body">${scoreLabel(j)}</div>
    </div>` : ''}
    ${j.nextFix ? `
    <div class="modal-section">
      <div class="modal-section-label">📌 내일 고칠 점</div>
      <div class="modal-section-body">${escHtml(j.nextFix)}</div>
    </div>` : ''}
    ${j.benchmark ? `<div class="modal-section"><div class="modal-section-body">📏 기준 문장 측정 기록</div></div>` : ''}
    ${j.short ? `<div class="modal-section"><div class="modal-section-body">⏱ 바쁜 날 5분 연습</div></div>` : ''}
    <div class="modal-section">
      <div class="modal-section-label">✏️ 발견한 가장 불규칙한 부분</div>
      <div class="modal-section-body${j.weakness ? '' : ' empty'}">${j.weakness ? escHtml(j.weakness) : '작성된 메모가 없어요'}</div>
    </div>
    <div class="modal-section">
      <div class="modal-section-label">🤖 AI 코치 피드백</div>
      <div class="modal-section-body${j.feedback ? '' : ' empty'}">${j.feedback ? formatFeedbackHtml(j.feedback) : '저장된 피드백이 없어요'}</div>
    </div>
  `;
  document.getElementById('journal-modal').classList.remove('hidden');

  if (j.hasPhoto && window._currentUser) {
    const cached = galleryCache && galleryCache.find(it => it.ds === ds);
    if (cached) {
      const body = document.getElementById('modal-photo-body');
      if (body) body.outerHTML = `<img src="${cached.photo}" alt="그날의 연습 사진" style="width:100%;border-radius:8px;display:block">`;
      return;
    }
    try {
      const photoRef = window._doc(window._db, 'users', window._currentUser.uid, 'journalPhotos', ds);
      const snap = await window._getDoc(photoRef);
      const body = document.getElementById('modal-photo-body');
      if (!body) return;
      if (snap.exists() && snap.data().photo) {
        body.outerHTML = `<img src="${snap.data().photo}" alt="그날의 연습 사진" style="width:100%;border-radius:8px;display:block">`;
      } else {
        body.textContent = '사진을 불러올 수 없어요';
      }
    } catch (e) {
      console.error('사진 불러오기 오류:', e);
      const body = document.getElementById('modal-photo-body');
      if (body) body.textContent = '사진을 불러오는 중 오류가 발생했어요';
    }
  }
};

window.closeJournalModal = function() {
  document.getElementById('journal-modal').classList.add('hidden');
};

let galleryCache = null;

async function renderGallery() {
  const loadingEl = document.getElementById('gallery-loading');
  const emptyEl   = document.getElementById('gallery-empty');
  const gridEl    = document.getElementById('gallery-grid');

  if (galleryCache) {
    renderGalleryGrid(galleryCache);
    return;
  }
  if (!window._currentUser) return;

  loadingEl.classList.remove('hidden');
  emptyEl.classList.add('hidden');
  gridEl.innerHTML = '';

  try {
    const colRef = window._collection(window._db, 'users', window._currentUser.uid, 'journalPhotos');
    const snap = await window._getDocs(colRef);
    const items = [];
    snap.forEach(d => {
      const data = d.data();
      if (data && data.photo) items.push({ ds: d.id, photo: data.photo, benchmark: !!((userData.journals || {})[d.id] || {}).benchmark });
    });
    items.sort((a, b) => b.ds.localeCompare(a.ds));
    galleryCache = items;
    renderGalleryGrid(items);
  } catch (e) {
    console.error('갤러리 로드 오류:', e);
    loadingEl.textContent = '사진을 불러오는 중 오류가 발생했어요';
  }
}

function renderGalleryGrid(items) {
  const loadingEl = document.getElementById('gallery-loading');
  const emptyEl   = document.getElementById('gallery-empty');
  const gridEl    = document.getElementById('gallery-grid');
  const compareCard = document.getElementById('gallery-compare-card');

  loadingEl.classList.add('hidden');
  renderCompare(items, compareCard);
  if (items.length === 0) {
    emptyEl.classList.remove('hidden');
    gridEl.innerHTML = '';
    return;
  }
  emptyEl.classList.add('hidden');
  gridEl.innerHTML = items.map(({ ds, photo }) => {
    const dt = new Date(ds);
    const label = `${dt.getMonth() + 1}/${dt.getDate()}`;
    return `
      <div class="gallery-item" onclick="showJournalDetail('${ds}')">
        <img src="${photo}" alt="${label} 연습 사진" loading="lazy">
        <div class="gallery-date">${label}</div>
      </div>`;
  }).join('');
}

// 비교할 두 장: 기준 측정 사진이 2장 이상이면 그 처음과 마지막, 아니면 전체 사진의 처음과 마지막
function comparePair(items) {
  const bench = items.filter(it => it.benchmark);
  if (bench.length >= 2) return { first: bench[bench.length - 1], latest: bench[0], bench: true };
  if (items.length >= 2 && items[0].ds !== items[items.length - 1].ds) return { first: items[items.length - 1], latest: items[0], bench: false };
  return null;
}
function renderCompare(items, compareCard) {
  if (!compareCard) compareCard = document.getElementById('gallery-compare-card');
  const pair = comparePair(items);
  if (!pair) { compareCard.style.display = 'none'; return; }
  const { latest, first } = pair;
  const title = document.getElementById('compare-title');
  const note = document.getElementById('compare-note');
  if (title) title.textContent = pair.bench ? '📏 기준 문장 비교 (같은 문장·같은 조건)' : '📷 Before & After';
  if (note) note.textContent = pair.bench
    ? `「${BENCH_SENTENCE}」를 연습 전에 같은 펜으로 쓴 사진끼리 비교해요.`
    : '연습 내용이 다른 사진끼리라 비교가 정확하지 않을 수 있어요. 기준 문장 측정 사진이 2장 모이면 같은 문장끼리 비교해 드려요.';
  const fmt = ds => { const d = new Date(ds); return `${d.getMonth() + 1}/${d.getDate()}`; };

  document.getElementById('compare-row').innerHTML = `
    <div class="compare-col">
      <img src="${first.photo}" alt="첫날 연습 사진">
      <div class="compare-label"><strong>시작</strong> · ${fmt(first.ds)}</div>
    </div>
    <div class="compare-col">
      <img src="${latest.photo}" alt="최근 연습 사진">
      <div class="compare-label"><strong>최근</strong> · ${fmt(latest.ds)}</div>
    </div>`;
  compareCard.style.display = '';
}

function fmtHM(sec) {
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60);
  if (h > 0) return `${h}시간 ${m}분`;
  return `${m}분`;
}

// ── 스트릭 프리즈 (자동 주 1회) ──────────────────────────────
// 챌린지 시작일 기준 7일 블록마다, 그 주에 놓친 날이 있으면 가장 이른 날 하루를 자동으로
// '동결'해서 스트릭이 끊기지 않게 해준다. 주당 최대 1회, 안 쓰면 그냥 소멸(다음 주로 이월 안 됨).
// 중요: completedDays(실제 연습 기록)는 절대 건드리지 않는다 — 완료율·요일별 통계는 그대로 정확해야 하므로,
// 프리즈 여부는 별도의 streakFreezes에만 기록한다.
function maintainStreakFreezes() {
  if (!userData.startDate) return;
  userData.streakFreezes = userData.streakFreezes || {};
  userData.streakFreezeUsedWeeks = userData.streakFreezeUsedWeeks || {};
  const cd = userData.completedDays || {};
  const fz = userData.streakFreezes;
  const usedWeeks = userData.streakFreezeUsedWeeks;
  const start = parseLocalDate(userData.startDate);
  const yesterday = new Date(); yesterday.setDate(yesterday.getDate() - 1);
  let changed = false;

  for (let wi = 0; wi < 12; wi++) {
    const weekNum = wi + 1;
    if (usedWeeks[weekNum]) continue;
    const ws = new Date(start); ws.setDate(ws.getDate() + wi * 7);
    if (ws > yesterday) break; // 아직 시작 안 한 주 — 이후 주도 전부 미래이므로 중단

    for (let i = 0; i < 7; i++) {
      const dt = new Date(ws); dt.setDate(dt.getDate() + i);
      if (dt > yesterday) break; // 아직 안 지난 날
      const key = ymd(dt);
      if (!cd[key] && !fz[key]) {
        fz[key] = true;
        usedWeeks[weekNum] = true;
        changed = true;
        break;
      }
    }
  }
  if (changed) saveUserDataPartial({ streakFreezes: fz, streakFreezeUsedWeeks: usedWeeks });
}

function computeStreak() {
  maintainStreakFreezes();
  const cd = userData.completedDays || {};
  const fz = userData.streakFreezes || {};
  let d = new Date();
  if (!cd[ymd(d)] && !fz[ymd(d)]) d.setDate(d.getDate() - 1);
  let streak = 0;
  while (cd[ymd(d)] || fz[ymd(d)]) {
    streak++;
    d.setDate(d.getDate() - 1);
  }
  // 역대 최장 스트릭(PR) — 지난 기록 전체(완료일+프리즈)에서 가장 긴 연속을 계산해, 저장값보다 크면 갱신
  const days = Object.keys(cd).filter(k => cd[k]).concat(Object.keys(fz).filter(k => fz[k])).sort();
  let best = streak, run = 0, prev = null;
  [...new Set(days)].forEach(k => {
    const cur = parseLocalDate(k);
    run = (prev && Math.round((cur - prev) / 864e5) === 1) ? run + 1 : 1;
    if (run > best) best = run;
    prev = cur;
  });
  if (best > (userData.longestStreak || 0)) {
    userData.longestStreak = best;
    if (canWrite()) saveUserDataPartial({ longestStreak: best });
  }
  return streak;
}

function renderCumulativeChart(ps) {
  const box = document.getElementById('cumulative-chart');
  const totalEl = document.getElementById('cumulative-total');
  if (!box) return;

  const start = parseLocalDate(userData.startDate || today());
  const end = parseLocalDate(today());
  const dayCount = Math.max(Math.floor((end - start) / 864e5) + 1, 1);
  const N = Math.min(dayCount, 84);

  const pts = [];
  let cum = 0;
  for (let i = 0; i < N; i++) {
    const dt = new Date(start); dt.setDate(dt.getDate() + i);
    cum += (ps[ymd(dt)] || 0);
    pts.push({ dt, cumMin: Math.round(cum / 60) });
  }
  const totalMin = pts.length ? pts[pts.length - 1].cumMin : 0;
  if (totalEl) totalEl.textContent = fmtHM(totalMin * 60);

  if (totalMin === 0) {
    box.innerHTML = '<div style="text-align:center;color:var(--text3);font-size:12px;padding:24px 0">아직 쌓인 연습 시간이 없어요.<br>연습을 시작하면 그래프가 우상향해요! 🏔️</div>';
    return;
  }

  const W = 320, H = 150, padL = 32, padR = 10, padT = 12, padB = 24;
  const plotW = W - padL - padR, plotH = H - padT - padB;
  const maxCum = Math.max(totalMin, 10);
  const x = i => padL + (plotW * i / Math.max(N - 1, 1));
  const y = m => padT + plotH - (plotH * m / maxCum);

  const linePath = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(p.cumMin).toFixed(1)}`).join(' ');
  const areaPath = `${linePath} L${x(N-1).toFixed(1)},${(padT+plotH).toFixed(1)} L${x(0).toFixed(1)},${(padT+plotH).toFixed(1)} Z`;
  const grids = [0, Math.round(maxCum/2), maxCum];

  let svg = `<svg viewBox="0 0 ${W} ${H}" width="100%" style="display:block;overflow:visible">`;
  svg += `<defs><linearGradient id="cumGrad" x1="0" y1="0" x2="0" y2="1">`
       + `<stop offset="0%" style="stop-color:var(--green2);stop-opacity:0.35"/>`
       + `<stop offset="100%" style="stop-color:var(--green2);stop-opacity:0.02"/></linearGradient></defs>`;
  grids.forEach(g => {
    const gy = y(g);
    svg += `<line x1="${padL}" y1="${gy.toFixed(1)}" x2="${W-padR}" y2="${gy.toFixed(1)}" style="stroke:var(--border)" stroke-width="1"/>`;
    svg += `<text x="${padL-6}" y="${(gy+3).toFixed(1)}" text-anchor="end" font-size="9" style="fill:var(--text3)">${g}</text>`;
  });
  svg += `<path d="${areaPath}" fill="url(#cumGrad)"/>`;
  svg += `<path d="${linePath}" fill="none" style="stroke:var(--green)" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>`;
  const last = pts[pts.length - 1];
  svg += `<circle cx="${x(N-1).toFixed(1)}" cy="${y(last.cumMin).toFixed(1)}" r="4" style="fill:var(--green)"/>`;
  svg += `<circle cx="${x(N-1).toFixed(1)}" cy="${y(last.cumMin).toFixed(1)}" r="8" style="fill:var(--green)" opacity="0.15"/>`;
  [0, Math.floor((N-1)/2), N-1].forEach(i => {
    const p = pts[i];
    const label = `${p.dt.getMonth()+1}/${p.dt.getDate()}`;
    svg += `<text x="${x(i).toFixed(1)}" y="${(H-8).toFixed(1)}" text-anchor="middle" font-size="9" style="fill:var(--text3)">${label}</text>`;
  });
  svg += `</svg>`;
  box.innerHTML = svg;
}

function renderDailyLineChart(ps) {
  const box = document.getElementById('daily-line-chart');
  if (!box) return;
  const DAYS = 14;
  const pts = [];
  const base = new Date();
  for (let i = DAYS - 1; i >= 0; i--) {
    const dt = new Date(base); dt.setDate(dt.getDate() - i);
    const min = Math.round((ps[ymd(dt)] || 0) / 60);
    pts.push({ dt, min });
  }
  // 7일 이동평균 — 하루하루 들쭉날쭉한 값 대신 최근 추세가 좋아지는지/나빠지는지를 보여줌.
  // 화면에 보이는 14일보다 더 이전 기록도 ps에서 끌어와 평균에 반영한다(예: 창 첫날도 지난 7일 평균을 온전히 계산).
  const MA_WINDOW = 7;
  const maVals = pts.map(p => {
    let sum = 0;
    for (let k = 0; k < MA_WINDOW; k++) {
      const d = new Date(p.dt); d.setDate(d.getDate() - k);
      sum += (ps[ymd(d)] || 0);
    }
    return sum / MA_WINDOW / 60;
  });
  const maxMin = Math.max(...pts.map(p => p.min), ...maVals, 10);

  const W = 320, H = 150, padL = 28, padR = 10, padT = 12, padB = 24;
  const plotW = W - padL - padR, plotH = H - padT - padB;
  const x = i => padL + (plotW * i / (DAYS - 1));
  const y = m => padT + plotH - (plotH * m / maxMin);

  const linePath = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(p.min).toFixed(1)}`).join(' ');
  const maPath = maVals.map((m, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(m).toFixed(1)}`).join(' ');
  const areaPath = `${linePath} L${x(DAYS-1).toFixed(1)},${(padT+plotH).toFixed(1)} L${x(0).toFixed(1)},${(padT+plotH).toFixed(1)} Z`;
  const grids = [0, Math.round(maxMin/2), maxMin];

  let svg = `<svg viewBox="0 0 ${W} ${H}" width="100%" style="display:block;overflow:visible">`;
  grids.forEach(g => {
    const gy = y(g);
    svg += `<line x1="${padL}" y1="${gy.toFixed(1)}" x2="${W-padR}" y2="${gy.toFixed(1)}" style="stroke:var(--border)" stroke-width="1"/>`;
    svg += `<text x="${padL-6}" y="${(gy+3).toFixed(1)}" text-anchor="end" font-size="9" style="fill:var(--text3)">${g}</text>`;
  });
  svg += `<path d="${areaPath}" style="fill:var(--green-l)"/>`;
  // 목표 기준선 — 이 프로그램은 "매일 10분"이 목표라, 데이터 위에 점선으로 표시
  const GOAL_MIN = 10;
  if (GOAL_MIN <= maxMin) {
    const goalY = y(GOAL_MIN).toFixed(1);
    svg += `<line x1="${padL}" y1="${goalY}" x2="${W-padR}" y2="${goalY}" style="stroke:var(--green4)" stroke-width="1" stroke-dasharray="3,3"/>`;
    svg += `<text x="${padL+3}" y="${(parseFloat(goalY)-4).toFixed(1)}" font-size="8" style="fill:var(--green4)">목표 10분</text>`;
  }
  // 7일 평균 추세선 — 원본 데이터 선보다 얇고 옅은 점선으로, 뒤에 깔리도록 데이터 선보다 먼저 그림
  svg += `<path d="${maPath}" fill="none" style="stroke:var(--text2)" stroke-width="1.5" stroke-dasharray="5,3" stroke-linejoin="round" stroke-linecap="round" opacity="0.75"/>`;
  svg += `<path d="${linePath}" fill="none" style="stroke:var(--green)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`;
  pts.forEach((p, i) => {
    if (p.min > 0) {
      const label = `${p.dt.getMonth()+1}/${p.dt.getDate()} · ${p.min}분 (7일 평균 ${maVals[i].toFixed(1)}분)`;
      svg += `<circle cx="${x(i).toFixed(1)}" cy="${y(p.min).toFixed(1)}" r="3" style="fill:var(--green)"/>`;
      // 값은 상시 노출하지 않고, 점에 호버(또는 스크린리더 포커스)했을 때만 보이는 네이티브 툴팁으로 제공
      svg += `<circle cx="${x(i).toFixed(1)}" cy="${y(p.min).toFixed(1)}" r="10" fill="transparent" style="cursor:pointer"><title>${label}</title></circle>`;
    }
  });
  pts.forEach((p, i) => {
    if ((i % 3 === 0 && i <= DAYS - 3) || i === DAYS - 1) {   // 마지막 날 바로 앞 라벨은 겹치므로 생략
      const label = `${p.dt.getMonth()+1}/${p.dt.getDate()}`;
      svg += `<text x="${x(i).toFixed(1)}" y="${(H-8).toFixed(1)}" text-anchor="middle" font-size="9" style="fill:var(--text3)">${label}</text>`;
    }
  });
  svg += `</svg>`;

  const hasAny = pts.some(p => p.min > 0);
  box.innerHTML = hasAny ? svg : '<div style="text-align:center;color:var(--text3);font-size:12px;padding:24px 0">아직 연습 기록이 없어요.<br>연습하고 저장하면 그래프가 그려져요.</div>';
}

function renderStats() {
  const cd = userData.completedDays  || {};
  const ps = userData.practiceSeconds || {};
  const start = parseLocalDate(userData.startDate || today());
  renderBackupList();

  const totalSec = Object.values(ps).reduce((a, b) => a + b, 0);
  const daysWithTime = Object.values(ps).filter(s => s > 0).length;
  document.getElementById('stat-total-time').textContent = totalSec > 0 ? fmtHM(totalSec) : '0분';
  document.getElementById('stat-avg-time').textContent = daysWithTime ? Math.round(totalSec / 60 / daysWithTime) + '분' : '-';

  const streakNow = computeStreak();
  document.getElementById('stat-streak').textContent = streakNow + '일';
  const streakSub = document.getElementById('stat-streak-sub');
  if (streakSub) {
    const longest = userData.longestStreak || streakNow;
    streakSub.textContent = (streakNow > 0 && streakNow >= longest) ? '🏆 역대 최고 기록!' : `최고 ${longest}일`;
  }

  const n = Math.min(Math.max(dayFromStart(), 1), 84);
  const { w: curW } = wkDay(n);
  const curWeekStart = new Date(start); curWeekStart.setDate(curWeekStart.getDate() + (curW - 1) * 7);
  let weekSec = 0;
  for (let i = 0; i < 7; i++) {
    const dt = new Date(curWeekStart); dt.setDate(dt.getDate() + i);
    weekSec += ps[ymd(dt)] || 0;
  }
  document.getElementById('stat-week-time').textContent = Math.round(weekSec / 60) + '분';
  const calDays = Math.max(1, Math.floor((parseLocalDate(today()) - start) / 864e5) + 1);
  document.getElementById('stat-completion-rate').textContent = Math.min(100, Math.round(doneCount() / calDays * 100)) + '%';

  renderDailyLineChart(ps);
  renderCumulativeChart(ps);

  const weekMin = [];
  for (let wi = 0; wi < 12; wi++) {
    const ws = new Date(start); ws.setDate(ws.getDate() + wi * 7);
    let sec = 0;
    for (let i = 0; i < 7; i++) {
      const dt = new Date(ws); dt.setDate(dt.getDate() + i);
      sec += ps[ymd(dt)] || 0;
    }
    weekMin.push(Math.round(sec / 60));
  }
  const maxWeekMin = Math.max(...weekMin, 1);
  // "0"이 두 가지 의미로 섞여 보이던 문제 수정: 아직 도달하지 않은 미래 주차(예정)와
  // 이미 지나갔는데 안 한 주(진짜 0분)를 다른 모양으로 구분해서 보여준다.
  document.getElementById('week-chart').innerHTML = weekMin.map((m, i) => {
    const isFuture = (i + 1) > curW;
    const isToday = (i + 1) === curW;
    if (isFuture) {
      return `
    <div class="bar-col future">
      <div class="bar-value">예정</div>
      <div class="bar bar-ghost" style="height:22%"></div>
      <div class="bar-label">${i + 1}주</div>
    </div>`;
    }
    return `
    <div class="bar-col${isToday ? ' today' : ''}">
      <div class="bar-value">${m}분</div>
      <div class="bar" style="height:${m > 0 ? Math.max(m / maxWeekMin * 100, 4) : 3}%"></div>
      <div class="bar-label">${i + 1}주</div>
    </div>`;
  }).join('');

  const dowCount = [0, 0, 0, 0, 0, 0, 0];
  Object.keys(cd).forEach(ds => { if (cd[ds]) dowCount[new Date(ds).getDay()]++; });
  // 요일마다 프로그램 기간 동안 "이미 지나간 횟수"가 다를 수 있어(예: 화요일 3번 vs 수요일 4번),
  // 단순 완료 횟수로는 요일 간 비교가 왜곡됨 → 지나간 횟수 대비 완료율(%)로 정규화
  const dowOpportunity = [0, 0, 0, 0, 0, 0, 0];
  {
    const d = new Date(start);
    const endD = parseLocalDate(today());
    while (d <= endD) { dowOpportunity[d.getDay()]++; d.setDate(d.getDate() + 1); }
  }
  const dowLabels = ['일', '월', '화', '수', '목', '금', '토'];
  const todayDow = new Date().getDay();
  document.getElementById('dow-chart').innerHTML = dowCount.map((c, i) => {
    const opp = Math.max(dowOpportunity[i], 1);
    const pct = Math.round(c / opp * 100);
    return `
    <div class="bar-col${i === todayDow ? ' today' : ''}">
      <div class="bar-value" title="${c}/${dowOpportunity[i]}일 완료">${dowOpportunity[i] > 0 ? pct + '%' : ''}</div>
      <div class="bar" style="height:${dowOpportunity[i] > 0 ? Math.max(pct, 4) : 0}%"></div>
      <div class="bar-label">${dowLabels[i]}</div>
    </div>`;
  }).join('');

  const MILESTONES = [
    { days: 3,  icon: '🌱', label: '새싹' },
    { days: 7,  icon: '🔥', label: '일주일' },
    { days: 14, icon: '⭐', label: '2주 완주' },
    { days: 30, icon: '💪', label: '한 달' },
    { days: 50, icon: '🏆', label: '50일' },
    { days: 84, icon: '🎉', label: '전체 완주' }
  ];
  const totalDone = doneCount();
  document.getElementById('badge-grid').innerHTML = MILESTONES.map(m => `
    <div class="badge-item${totalDone >= m.days ? ' earned' : ''}">
      <div class="badge-icon">${m.icon}</div>
      <div class="badge-label">${m.label}<br>${m.days}일</div>
    </div>`).join('');

  const weekBadges = [];
  for (let wi = 0; wi < 12; wi++) {
    const ws = new Date(start); ws.setDate(ws.getDate() + wi * 7);
    let allDone = true;
    for (let i = 0; i < 7; i++) {
      const dt = new Date(ws); dt.setDate(dt.getDate() + i);
      if (!cd[ymd(dt)]) { allDone = false; break; }
    }
    weekBadges.push(allDone);
  }
  document.getElementById('week-badge-row').innerHTML = weekBadges.map((done, i) => `
    <div class="week-badge${done ? ' earned' : ''}" title="${i + 1}주차${done ? ' 완주!' : ''}">${i + 1}</div>`).join('');
}


// ── 오늘 시작 카드 + 단계별 연습 화면 ─────────────────────────────
// 「오늘」 첫 화면에는 미션 요약과 큰 시작 버튼만 두고, 연습은 전체 화면에서 한 단계씩 안내합니다.
// 저장은 기존 함수(savePracticeCompletion·saveJournal)를 그대로 써서 기록 방식은 바뀌지 않습니다.
const FLOW_LABEL = { ready: '준비', lines: '선긋기', words: '단어', weak: '약점', sentence: '문장', record: '기록' };
const ICON_PLAY = '<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 4.5v15l12-7.5z"/></svg>';
const ICON_CHEV = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true" style="color:var(--text3)"><path d="M9 6l6 6-6 6"/></svg>';
let flow = null;

function todayMission() {
  const n = inRound(currentMissionAbs()), { w, d } = wkDay(n);
  return { n, w, d, mw: WEEKS[w], md: WEEKS[w].days[d - 1] };
}
const p3Text = s => String(s || '').replace(/ \/ /g, ' · ');

function renderTodayHero() {
  const el = document.getElementById('today-hero'); if (!el) return;
  const { w, d, mw, md } = todayMission();
  const p2 = part2Text(w, d);
  const done = !!((userData.completedDays || {})[today()]);
  const row = (i, kind, text, min, hand) => `<div class="hero-row"><div class="hero-num">${i}</div>
    <div class="hero-row-main"><div class="hero-row-kind">${kind}</div><div class="hero-row-text"${hand ? ` style="font-family:${FONT_FAMILY[practiceFont] || FONT_FAMILY.gowun}"` : ''}>${escHtml(text)}</div></div>
    <div class="hero-min">${min}</div></div>`;
  el.innerHTML = `
    <div><div class="hero-eyebrow">오늘의 미션 · ${w}주차 ${d}일차</div>
      <div class="hero-title">${escHtml(mw.focus)}</div>
      <div class="hero-q">${escHtml(mw.question)}</div></div>
    ${done ? '<div class="hero-done">✅ 오늘 연습을 완료했어요. 한 번 더 해도 좋아요.</div>' : ''}
    <div>${row(1, '선긋기', md.p1, '2분')}${row(2, '단어 + 약점 1개', p2.title, '4분', !!p2.trace)}${row(3, '문장', p3Text(md.p3), '4분', !md.p3free)}</div>
    <button type="button" class="hero-start" onclick="openFlow(false)">${ICON_PLAY}${done ? '한 번 더 연습하기' : '오늘 연습 시작 · 10분'}</button>
    <button type="button" class="hero-short" onclick="openFlow(true)">바쁜 날이에요 — 5분만 하기</button>
    <div class="hero-links">
      <button type="button" class="hero-link" onclick="selW=${w}; selD=${d}; downloadTracingPDF()">오늘의 실습지 PDF 받기 (A4)${ICON_CHEV}</button>
    </div>`;
}

window.openFlow = function(short) {
  const want = short ? 300 : 600;
  if (want !== timerTotal) setTimerMode(want);   // 이미 시작한 타이머가 있으면 확인을 거침
  const { w, d } = todayMission();
  if (journalDate !== today()) setJournalToday();
  const steps = timerTotal === 300 ? ['lines', 'weak', 'record'] : ['ready', 'lines', 'words', 'weak', 'sentence', 'record'];
  flow = { w, d, steps, i: 0, started: false, aiBusy: false,
    weak: document.getElementById('weakness-input').value || '',
    nextFix: document.getElementById('nextfix-input').value || '' };
  document.getElementById('flow').classList.remove('hidden');
  document.body.classList.add('flow-open');
  if (steps[0] !== 'ready') flowStartTimer();
  renderFlow();
};

function flowStartTimer() {
  if (!flow || flow.started) return;
  flow.started = true;
  if (!tRun && tSec > 0) timerToggle();
}

window.closeFlow = function(done) {
  if (!flow) return;
  if (!done && tRun) {
    if (!confirm('연습을 잠시 멈출까요?\n지금까지 연습한 시간은 그대로 기록되고, 「오늘 연습 시작」으로 이어서 할 수 있어요.')) return;
    timerToggle();
  }
  document.getElementById('flow').classList.add('hidden');
  document.body.classList.remove('flow-open');
  flow = null;
  renderTodayHero();
};

window.flowGo = function(dir) {
  if (!flow) return;
  if (dir > 0 && flow.steps[flow.i] === 'record') { flowFinish(); return; }
  flow.i = Math.max(0, Math.min(flow.steps.length - 1, flow.i + dir));
  if (flow.steps[flow.i] !== 'ready') flowStartTimer();
  renderFlow();
  const body = document.getElementById('flow-body'); if (body) body.scrollTop = 0;
};
window.flowSet = function(key, val) { if (flow) flow[key] = val; };
window.flowScore = function(v) { selfScore = v; renderSelfCheck(); renderFlow(); };
window.flowPhoto = function() { document.getElementById('flow-file').click(); };
document.getElementById('flow-file').addEventListener('change', async e => {
  const f = e.target.files[0]; e.target.value = '';
  if (await processPhotoFile(f)) renderFlow();
});
window.flowAI = async function() {
  if (!flow || flow.aiBusy) return;
  flow.aiBusy = true; renderFlow();
  document.getElementById('weakness-input').value = flow.weak;
  try { await getAIFeedback(); } catch (e) { console.error(e); }
  if (!flow) return;
  flow.aiBusy = false; renderFlow();
};

function flowGrid(text, size, light) {
  return `<div class="grid-example${light ? ' trace-light' : ''}" data-text="${escHtml(text)}" data-size="${size}"></div>`;
}
function flowHomework() {
  const ds = lastJournalBefore(today()); if (!ds) return '';
  const j = userData.journals[ds];
  const t = j.nextFix || extractTip(j.feedback) || j.weakness;
  return t ? `<div class="flow-hw"><b>어제의 숙제</b>&nbsp; ${escHtml(t)}</div>` : '';
}
function flowCriteria() {
  const list = (typeof WEEK_CRITERIA !== 'undefined' && WEEK_CRITERIA[flow.w]) || [];
  return list.length ? `<div class="flow-box"><div class="flow-box-title">이번 주 점검 기준</div>${list.map(c => '· ' + escHtml(c)).join('<br>')}</div>` : '';
}
function flowNextCard() {
  const nx = flow.steps[flow.i + 1]; if (!nx || nx === 'record') return '';
  const what = { lines: '선긋기', words: '단어 따라 쓰기', weak: '가장 어색한 글자 하나를 10번 더', sentence: '문장 따라 쓰기' }[nx];
  return `<div class="flow-next-card"><div class="hero-num">${flow.i + 2}</div><div><div class="hero-row-kind">다음 단계</div>${what}</div></div>`;
}

function renderFlow() {
  if (!flow) return;
  const { w, d, steps, i } = flow, step = steps[i];
  const md = WEEKS[w].days[d - 1], p2 = part2Text(w, d);
  document.getElementById('flow-segs').innerHTML = steps.map((s, k) => `<div class="flow-seg${k <= i ? ' on' : ''}"></div>`).join('');
  document.getElementById('flow-steps').innerHTML = `${i + 1} / ${steps.length}단계 · ` + steps.map((s, k) => k === i ? `<b>${FLOW_LABEL[s]}</b>` : FLOW_LABEL[s]).join(' → ');
  const short = timerTotal === 300;
  let h = '';
  if (step === 'ready') {
    h = `<div class="flow-kind">준비 (1분, 건너뛰어도 돼요)</div><div class="flow-title">손과 마음 풀기</div>
      <div class="flow-box">${WARMUP_STEPS.map(s => '· ' + escHtml(s.title)).join('<br>')}<br>· 숨을 크게 세 번 쉬기</div>
      <div class="flow-note">「다음」을 누르면 ${timerTotal / 60}분 타이머가 시작돼요. 연습하는 동안 화면은 켜 둘게요.</div>${flowNextCard()}`;
  } else if (step === 'lines') {
    h = `<div class="flow-kind">Part 1 · 선긋기 (약 2분)${short ? ' — 바쁜 날 5분' : ''}</div><div class="flow-title">${escHtml(md.p1)}</div>
      <div class="flow-desc">${escHtml(md.p1d)}</div>${flowHomework()}
      <div class="flow-note">실습지의 Part 1 칸이나 공책에 그어요.</div>${flowNextCard()}`;
  } else if (step === 'words') {
    h = `<div class="flow-kind">Part 2 · 단어 (약 4분)</div><div class="flow-title" style="font-family:${FONT_FAMILY[practiceFont] || FONT_FAMILY.gowun}">${escHtml(p2.title)}</div>
      <div class="flow-desc">${escHtml(md.p2d)}${p2.trace ? ' 진한 회색 → 연한 회색을 따라 쓰고, 빈칸에 혼자 두 줄 써요.' : ''}</div>${flowHomework()}
      ${p2.trace ? flowGrid(p2.trace, 48) + flowGrid(p2.trace, 48, true) + '<div class="flow-note">이 본보기를 보면서 종이에 쓰세요.</div>' : ''}
      ${flowCriteria()}${flowNextCard()}`;
  } else if (step === 'weak') {
    h = `<div class="flow-kind">약점 1개 집중 (약 1분)</div><div class="flow-title">가장 어색한 글자 하나를 10번 더</div>
      <div class="flow-desc">오늘 쓴 것 중 가장 어색한 글자나 획을 하나 골라 10번 더 쓰고, 가장 잘된 것에 ○ 하세요.</div>
      <div><label class="flow-label" for="flow-weak">어색했던 글자·획 <span style="font-weight:400;font-size:13px;color:var(--text2)">(선택)</span></label>
      <input class="flow-input" id="flow-weak" maxlength="80" placeholder="예: ㄹ 받침이 커짐" value="${escHtml(flow.weak)}" oninput="flowSet('weak', this.value)"></div>
      ${flowNextCard()}`;
  } else if (step === 'sentence') {
    const t = p3Text(md.p3);
    h = `<div class="flow-kind">Part 3 · 문장 (약 4분)</div><div class="flow-title" style="font-family:${FONT_FAMILY[practiceFont] || FONT_FAMILY.gowun}">${escHtml(t)}</div>
      <div class="flow-desc">${escHtml(md.p3d)}${md.p3free ? '' : ' 따라 쓴 뒤, 빈 줄에 혼자 두 번 써요.'}${/ \/ /.test(md.p3) ? ' 「·」에서 줄을 바꿔 쓰세요.' : ''}</div>
      ${md.p3free ? '' : flowGrid(md.p3.replace(/ \/ /g, ' '), 40)}
      ${flowCriteria()}`;
  } else {
    const ps = (userData.practiceSeconds || {})[today()] || 0;
    const sec = ps + Math.max(0, swSec - swSecAutoSaved);
    const mw = WEEKS[w];
    const labels = ['거의 못', '조금', '절반', '대부분', '잘 지킴'];
    const fb = document.getElementById('feedback-input').value.trim();
    h = `<div><div class="flow-title">오늘 연습 끝!</div><div class="flow-desc">${Math.floor(sec / 60)}분 ${sec % 60}초 연습했어요${tSec <= 0 ? ' · 시간을 다 채웠어요' : ''}</div></div>
      <div><div class="flow-label">「${escHtml(mw.focus)}」, 얼마나 지켰나요?</div>
      <div class="flow-scores">${labels.map((l, k) => `<button type="button" class="flow-score${selfScore === k + 1 ? ' on' : ''}" aria-pressed="${selfScore === k + 1}" onclick="flowScore(${k + 1})">${k + 1}<span>${l}</span></button>`).join('')}</div></div>
      <div><label class="flow-label" for="flow-nextfix">내일 고칠 점 1가지</label>
      <input class="flow-input" id="flow-nextfix" maxlength="80" placeholder="예: 단어 사이를 글자 사이보다 넓게" value="${escHtml(flow.nextFix)}" oninput="flowSet('nextFix', this.value)">
      <div class="flow-note" style="margin-top:6px">내일 「오늘」 화면 맨 위에 숙제로 보여 드려요.</div></div>
      <div><div class="flow-label">실습지 사진 <span style="font-weight:400;font-size:13px;color:var(--text2)">(선택)</span></div>
      <button type="button" class="flow-photo" onclick="flowPhoto()">${uploadedImg ? `<img src="${uploadedImg}" alt="오늘 실습지 사진"><small>눌러서 다시 찍기</small>` : `<svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h3l2-3h6l2 3h3v13H4z"/><circle cx="12" cy="13" r="4"/></svg>카메라로 실습지 찍기<small>종이 전체가 들어오게 · 바로 위에서 · 밝은 곳에서</small>`}</button>
      ${document.getElementById('bench-card').dataset.want === '1' || document.getElementById('bench-input').checked ? `<label class="bench-check"><input type="checkbox" ${document.getElementById('bench-input').checked ? 'checked' : ''} onchange="document.getElementById('bench-input').checked=this.checked"> 📏 기준 문장 측정 사진이에요 <span>(「${BENCH_SENTENCE}」를 연습 전에 쓴 종이)</span></label>` : ''}
      ${uploadedImg ? `<button type="button" class="flow-ai" style="width:100%;margin-top:8px" onclick="flowAI()" ${flow.aiBusy ? 'disabled' : ''}>${flow.aiBusy ? '⏳ AI 코치가 보는 중...' : (fb ? '✨ AI 피드백 다시 받기' : '✨ AI 피드백 받기 (선택)')}</button>` : ''}
      ${fb ? `<div class="flow-box" style="margin-top:8px"><div class="flow-box-title">AI 코치</div><div class="flow-fb">${escHtml(fb)}</div></div>` : ''}</div>
      <div class="flow-note">사진 없이도 완료돼요. 나중에 일지에서 더할 수 있어요.</div>`;
  }
  document.getElementById('flow-body').innerHTML = h;
  renderGridExamples();
  const prev = document.getElementById('flow-prev'), next = document.getElementById('flow-next');
  prev.style.visibility = i === 0 ? 'hidden' : 'visible';
  next.disabled = false;
  next.textContent = step === 'record' ? '오늘 완료 · 스탬프 찍기' : (step === 'ready' ? `시작하기 · 다음: ${FLOW_LABEL[steps[i + 1]]}` : `다음: ${FLOW_LABEL[steps[i + 1]]}`);
}

async function flowFinish() {
  const next = document.getElementById('flow-next');
  next.disabled = true; next.textContent = '⏳ 저장 중...';
  document.getElementById('nextfix-input').value = flow.nextFix.trim();
  document.getElementById('weakness-input').value = flow.weak;
  renderSelfCheck();
  const ok = await savePracticeCompletion();
  if (!ok) { renderFlow(); return; }
  const fb = document.getElementById('feedback-input').value.trim();
  if (uploadedThumb || flow.weak.trim() || fb) {
    const ok2 = await saveJournal();
    if (!ok2) { renderFlow(); return; }   // 사진 저장 실패 등: 안내는 saveJournal이 띄움, 다시 누르면 재시도
  }
  closeFlow(true);
  switchTab('mission');
}

// 왼손잡이 설정(userData.leftHanded, 옛 문서에는 없음 → false)
function renderLeftHanded() {
  const on = !!userData.leftHanded;
  const cb = document.getElementById('lefty-input'); if (cb) cb.checked = on;
  const sec = document.getElementById('lefty-section'); if (sec) sec.classList.toggle('show', on);
}
window.setLeftHanded = async function(on) {
  userData.leftHanded = !!on;
  renderLeftHanded();
  if (!(await saveUserDataPartial({ leftHanded: !!on }))) alertSaveFailed('⚠️ 설정을 저장하지 못했어요. 인터넷 연결을 확인해 주세요.');
};

window.initApp = function() {
  renderTimerMode(); renderLeftHanded(); tUpd();
  setTimeout(renderTodayHero, 0);
  const n = inRound(currentMissionAbs()), {w, d} = wkDay(n);
  selW = w; selD = d;
  updateDash();
  initWeekTabs();
  renderMission();
  setQuote();
  loadJournal();
  renderCalendar();
  tUpd();
  swUpd();
  practiceUpd();
  renderHomework();
  maybeShowOnboard();
  maybeShowReminder();
  maybeShowGrowthMilestone();
  showOneNotice();
  maybeAutoBackup();
};

let onboardIdx = 0;
function maybeShowOnboard() {
  if (!canWrite()) return;
  if (userData.onboarded) return;
  if (doneCount() > 0) { userData.onboarded = true; saveUserData(); return; }
  onboardIdx = 0;
  renderOnboardDots();
  updateOnboardSlide();
  document.getElementById('onboard-modal').classList.remove('hidden');
}
function renderOnboardDots() {
  const total = document.querySelectorAll('.onboard-slide').length;
  const dots = document.getElementById('onboard-dots');
  let html = '';
  for (let i = 0; i < total; i++) html += `<div class="onboard-dot${i === 0 ? ' active' : ''}"></div>`;
  dots.innerHTML = html;
}
function updateOnboardSlide() {
  const slides = document.querySelectorAll('.onboard-slide');
  const dots = document.querySelectorAll('.onboard-dot');
  slides.forEach((s, i) => s.classList.toggle('active', i === onboardIdx));
  dots.forEach((dot, i) => dot.classList.toggle('active', i === onboardIdx));
  const isLast = onboardIdx === slides.length - 1;
  document.getElementById('onboard-next').textContent = isLast ? '시작하기' : '다음';
  document.getElementById('onboard-skip').style.visibility = isLast ? 'hidden' : 'visible';
}
window.onboardNext = function() {
  const total = document.querySelectorAll('.onboard-slide').length;
  if (onboardIdx < total - 1) {
    onboardIdx++;
    updateOnboardSlide();
  } else {
    closeOnboard();
  }
};
window.closeOnboard = function() {
  document.getElementById('onboard-modal').classList.add('hidden');
  userData.onboarded = true;
  saveUserData();
};

function downloadFile(filename, content, mime) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

window.exportJSON = function() {
  const backup = {
    _type: 'handwriting-coach-backup',
    _version: 1,
    _exportedAt: new Date().toISOString(),
    startDate: userData.startDate,
    completedDays: userData.completedDays || {},
    journals: userData.journals || {},
    practiceSeconds: userData.practiceSeconds || {},
    onboarded: userData.onboarded || false,
    streakFreezes: userData.streakFreezes || {},
    streakFreezeUsedWeeks: userData.streakFreezeUsedWeeks || {},
    longestStreak: userData.longestStreak || 0
  };
  const stamp = today().replace(/-/g, '');
  downloadFile(`악필교정_백업_${stamp}.json`, JSON.stringify(backup, null, 2), 'application/json');
};

window.exportText = function() {
  const cd = userData.completedDays  || {};
  const jn = userData.journals       || {};
  const ps = userData.practiceSeconds || {};
  const dates = Array.from(new Set([...Object.keys(cd), ...Object.keys(jn), ...Object.keys(ps)])).sort();

  let out = '12주 악필 교정 챌린저 — 나의 연습 기록\n';
  out += `내보낸 날짜: ${today()}\n`;
  out += `총 완료: ${doneCount()}일 / 84일\n`;
  out += '='.repeat(40) + '\n\n';

  if (dates.length === 0) {
    out += '아직 저장된 기록이 없습니다.\n';
  }

  const start = parseLocalDate(userData.startDate || today());
  dates.forEach(ds => {
    const dt = new Date(ds);
    const dn = missionDayFor(ds);
    const { w, d } = wkDay(dn);
    const sec = ps[ds] || 0;
    const min = Math.floor(sec / 60), s = sec % 60;
    const j = jn[ds] || {};

    out += `[${ds}] Day ${dn}/84 · ${w}주차 ${d}일차\n`;
    if (sec > 0) out += `  ⏱ 연습 시간: ${min}분 ${s}초\n`;
    if (j.score || j.selfCheck) out += `  🔍 자가 진단: ${scoreLabel(j)}\n`;
    if (j.benchmark) out += `  📏 기준 문장 측정\n`;
    if (j.nextFix) out += `  📌 내일 고칠 점: ${j.nextFix}\n`;
    if (j.weakness) out += `  ✏️ 불규칙한 부분: ${j.weakness}\n`;
    if (j.feedback) {
      const fb = j.feedback.replace(/\*\*/g, '').replace(/^#+\s*/gm, '');
      out += `  🤖 AI 피드백:\n`;
      fb.split('\n').forEach(line => { if (line.trim()) out += `     ${line.trim()}\n`; });
    }
    out += '\n';
  });

  const stamp = today().replace(/-/g, '');
  downloadFile(`악필교정_기록_${stamp}.txt`, out, 'text/plain;charset=utf-8');
};

document.getElementById('restore-input').addEventListener('change', async e => {
  const f = e.target.files[0];
  e.target.value = '';
  if (!f) return;
  try {
    const text = await f.text();
    const data = JSON.parse(text);
    if (!canWrite()) { alertSaveFailed(''); return; }
    if (data._type !== 'handwriting-coach-backup') {
      alert('올바른 백업 파일이 아니에요. 이 앱에서 내보낸 .json 파일을 선택해주세요.');
      return;
    }
    const cnt = Object.keys(data.completedDays || {}).length;
    if (!confirm(`백업 파일에서 ${cnt}일치 기록을 발견했어요.\n\n지금 기록을 이 백업 내용으로 덮어쓸까요?\n(덮어쓰기 전 지금 기록을 통계 탭의 백업 목록에 한 번 남겨 둘게요)`)) return;
    await createBackupSnapshot('prerestore');

    userData.startDate       = data.startDate || userData.startDate;
    userData.completedDays   = data.completedDays   || {};
    userData.journals        = data.journals        || {};
    userData.practiceSeconds = data.practiceSeconds || {};
    userData.onboarded       = data.onboarded !== undefined ? data.onboarded : true;
    // 이전 버전 백업(프리즈 필드가 없던 파일)이어도 안전하게 — 복원된 completedDays 기준으로 다음 렌더링 때 다시 계산됨
    userData.streakFreezes         = data.streakFreezes         || {};
    userData.streakFreezeUsedWeeks = data.streakFreezeUsedWeeks || {};
    userData.longestStreak         = data.longestStreak         || 0;

    if (!(await saveUserData())) {
      alert('⚠️ 복원 내용을 저장하지 못했어요. 인터넷 연결을 확인하고 다시 시도해주세요.');
      location.reload();
      return;
    }
    updateDash(); renderCalendar(); loadJournal();
    if (typeof renderStats === 'function') renderStats();
    galleryCache = null;
    alert('복원이 완료됐어요! 스탬프와 통계에서 기록을 확인해보세요.\n(사진은 백업에 포함되지 않아 별도로 남아있는 것만 표시됩니다)');
  } catch (err) {
    console.error('복원 오류:', err);
    alert('파일을 읽는 중 오류가 발생했어요. 올바른 백업 파일인지 확인해주세요.');
  }
});

// 타이머 카드가 스크롤로 화면 위쪽 밖으로 지나가면 하단에 미니 타이머 바를 띄운다.
// (10분 타이머 카드는 오늘 화면 맨 아래쪽이라, 매일 여는 화면에서 매번 끝까지
//  스크롤하지 않아도 시작/일시정지할 수 있도록 하기 위함)
// 미니 타이머 바: 타이머를 한 번이라도 시작했고(진행 중·일시정지), 타이머 카드가 화면에 안 보일 때만
let _timerCardVisible = false;
function updateTimerFab() {
  const fab = document.getElementById('timer-fab'); if (!fab) return;
  const started = tRun || (typeof tSec !== 'undefined' && tSec !== timerTotal);
  const on = started && !_timerCardVisible;
  fab.classList.toggle('show', on);
  document.body.classList.toggle('fab-on', on);
}
(function initTimerFab() {
  const card = document.getElementById('timer-card-modern');
  const fab  = document.getElementById('timer-fab');
  if (!card || !fab || !('IntersectionObserver' in window)) return;
  const io = new IntersectionObserver((entries) => {
    const e = entries[0];
    // 타이머 카드가 화면에 보이지 않으면(위로 지나갔든, 아직 아래에 있든) 미니 바를 띄웁니다.
    // 미션을 읽으며 쓰는 동안에도 맨 아래까지 내려가지 않고 시작·일시정지할 수 있게 하려는 것입니다.
    _timerCardVisible = e.isIntersecting;
    updateTimerFab();
  }, { threshold: 0 });
  io.observe(card);
})();
