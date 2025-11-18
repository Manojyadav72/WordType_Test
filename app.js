/* app.js - Patched: Firebase auth + Firestore + certificate generation
   Notes:
   - index.html must include Firebase v8 SDK and firebase.initializeApp(firebaseConfig) BEFORE this script.
   - This file fixes modal show/hide, result popup visibility and close behavior.
*/

// ----------------- DOM -----------------
const targetEl = document.getElementById("text");
const timeEl = document.getElementById("time");
const wpmEl = document.getElementById("wpm");
const accuracyEl = document.getElementById("accuracy");
const restartBtn = document.getElementById("restartBtn");
const timeSelect = document.getElementById("timeSelect");

const resultPopup = document.getElementById("resultPopup");
const resultTime = document.getElementById("resultTime");
const resultWpm = document.getElementById("resultWpm");
const resultAccuracy = document.getElementById("resultAccuracy");
const resultErrors = document.getElementById("resultErrors");
const closePopup = document.getElementById("closePopup");
const generateCertificateBtn = document.getElementById("generateCertificate");

const loginBtn = document.getElementById("loginBtn");
const currentUserBadge = document.getElementById("currentUserBadge");
const authModal = document.getElementById("authModal");
const signinForm = document.getElementById("signinForm");
const signupForm = document.getElementById("signupForm");
const showSignup = document.getElementById("showSignup");
const showSignin = document.getElementById("showSignin");
const closeAuth = document.getElementById("closeAuth");
const authStatus = document.getElementById("authStatus");
const authTitle = document.getElementById("authTitle");

const signinIdentifier = document.getElementById("signinIdentifier");
const signinPassword = document.getElementById("signinPassword");

const signupName = document.getElementById("signupName");
const signupUsername = document.getElementById("signupUsername");
const signupEmail = document.getElementById("signupEmail");
const signupPassword = document.getElementById("signupPassword");
const signupConfirm = document.getElementById("signupConfirm");

const googleSignInBtn = document.getElementById("googleSignIn");

const leaderboardBtn = document.getElementById("leaderboardBtn");
const leaderboardModal = document.getElementById("leaderboardModal");
const closeLeaderboard = document.getElementById("closeLeaderboard");
const leaderboardList = document.getElementById("leaderboardList");
const clearScoresBtn = document.getElementById("clearScores");

const userDropdown = document.getElementById("userDropdown");
const udName = document.getElementById("udName");
const udUsername = document.getElementById("udUsername");
const udEmail = document.getElementById("udEmail");
const logoutBtn = document.getElementById("logoutBtn");

const certCanvas = document.getElementById("certCanvas");

// ----------------- Firebase references -----------------
const auth = firebase.auth();
const db = firebase.firestore();

const SCORES_COL = "typing_scores";

// ----------------- App state -----------------
const passages = [
  "the morning air feels fresh and pure as the sun slowly rises above the fields children walk to school with bright eyes and happy thoughts eager to learn and grow farmers work in the soil with care planting seeds that will feed many people birds sing together while the cool breeze moves gently across the trees",
  "workers travel to offices with determination and energy to complete their goals the afternoon brings warmth and effort as tasks continue with steady focus evening arrives softly with families meeting and sharing food laughter and stories the night sky spreads calm silence filled with stars guiding everyone toward rest and hope",
  "life is a journey where each day brings lessons and chances to become stronger the rising sun paints the sky with light and fills hearts with courage and faith children learn from books and teachers while also discovering joy through play and friendship",
  "farmers grow crops with hard work giving food and life to the people of towns workers and traders build progress in cities where energy and movement never stop the afternoon heat reminds everyone of patience and the value of steady action for every hopeful soul tomorrow",
  "nature shows its beauty through shining rivers tall trees and endless skies full of wonder morning arrives with golden rays that spread across fields homes and hearts with joy children play laugh and learn while their minds grow strong with knowledge and curiosity farmers and workers give effort and time so that life continues with balance and growth",
  "the afternoon hours are filled with strength determination and the desire to achieve goals as the sun sets the colors of the sky remind everyone of peace and calm families unite in love sharing food and stories that strengthen bonds and trust the night falls softly bringing rest silence and the light of stars guiding tomorrow"
];

let passageWords = [];
let currentChunk = 0;
const chunkSize = 25;

let idx = 0, started = false, timer, timeLeft = 60, errors = 0, typed = 0;

// ----------------- Utility -----------------
function trimLower(s) { return String(s || "").trim().toLowerCase(); }
function escapeHtml(s) { return String(s || "").replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }

// ----------------- Modal helpers (robust) -----------------
function openModal(modal) {
  if (!modal) return;
  modal.style.display = "flex";
  modal.style.zIndex = "100000";
  modal.setAttribute('aria-hidden', 'false');

  if (modal === authModal) {
    try {
      const last = localStorage.getItem("typing_test_last") || "";
      if (last && signinIdentifier) signinIdentifier.value = last;
    } catch (e) {}
    setTimeout(() => {
      const firstVisible = modal.querySelector('.auth-form:not(.hidden) input');
      if (firstVisible) {
        firstVisible.focus();
        try { firstVisible.setSelectionRange(firstVisible.value.length, firstVisible.value.length); } catch (e) {}
      }
    }, 30);
  }
}

function closeModal(modal) {
  if (!modal) return;
  modal.style.display = "none";
  modal.style.zIndex = "";
  modal.setAttribute('aria-hidden', 'true');
  try { focusTypingArea(); } catch (e) {}
}

// ----------------- Auth functions -----------------
async function createUserEmail(name, username, email, password) {
  const userCred = await auth.createUserWithEmailAndPassword(email, password);
  const uid = userCred.user.uid;
  await db.collection("users").doc(uid).set({
    name: name || "",
    username: username || "",
    email: email || ""
  });
  try { localStorage.setItem("typing_test_last", username || email); } catch (e) {}
  return userCred;
}

async function signInEmail(identifier, password) {
  try {
    const userCred = await auth.signInWithEmailAndPassword(identifier, password);
    try { localStorage.setItem("typing_test_last", identifier); } catch (e) {}
    return userCred;
  } catch (err) {
    const snapshot = await db.collection("users").where("username", "==", identifier).limit(1).get();
    if (!snapshot.empty) {
      const data = snapshot.docs[0].data();
      if (data && data.email) {
        const res = await auth.signInWithEmailAndPassword(data.email, password);
        try { localStorage.setItem("typing_test_last", data.email); } catch (e) {}
        return res;
      }
    }
    throw err;
  }
}

function signOut() { auth.signOut(); }

function signInWithGoogle() {
  const provider = new firebase.auth.GoogleAuthProvider();
  auth.signInWithPopup(provider)
    .then(async (result) => {
      const user = result.user;
      if (user) {
        const doc = await db.collection("users").doc(user.uid).get();
        if (!doc.exists) {
          await db.collection("users").doc(user.uid).set({
            name: user.displayName || "",
            username: (user.displayName || "").replace(/\s+/g, '').toLowerCase(),
            email: user.email || ""
          });
        }
        try { localStorage.setItem("typing_test_last", user.email || user.displayName); } catch (e) {}
      }
    })
    .catch(err => {
      console.error("Google sign-in error:", err);
      authStatus.textContent = (err.message || "Google sign-in failed.");
    });
}

// ----------------- Auth state listener -----------------
auth.onAuthStateChanged(async (user) => {
  if (user) {
    const doc = await db.collection("users").doc(user.uid).get();
    const profile = doc.exists ? doc.data() : { name: user.displayName || "", username: user.email || "", email: user.email || "" };
    currentUserBadge.textContent = profile.name || profile.username || profile.email || "";
    udName.textContent = profile.name || "";
    udUsername.textContent = profile.username || profile.email || "";
    udEmail.textContent = profile.email || "";
    loadText();
    renderLeaderboard();
  } else {
    currentUserBadge.textContent = "";
    udName.textContent = "Name";
    udUsername.textContent = "Username";
    udEmail.textContent = "email@example.com";

    // Ensure any user-only UI is hidden
    hideUserDropdown();       // <- important
    closeModal(authModal);    // <- in case auth modal remained open
    closeModal(leaderboardModal); // optional
    resultPopup.style.display = 'none';
    resultPopup.setAttribute('aria-hidden','true');
  }
});

// ----------------- Leaderboard & Firestore -----------------
async function saveScoreToFirestore(user, scoreObj) {
  if (!user) return;
  const uid = user.uid;
  const docRef = db.collection(SCORES_COL).doc(uid);
  const doc = await docRef.get();
  if (!doc.exists) {
    await docRef.set({
      uid,
      name: scoreObj.name || user.displayName || "",
      email: scoreObj.email || user.email || "",
      username: scoreObj.username || "",
      wpm: scoreObj.wpm || 0,
      accuracy: scoreObj.accuracy || 0,
      date: scoreObj.date || new Date().toLocaleString()
    });
  } else {
    const cur = doc.data();
    if ((scoreObj.wpm > (cur.wpm || 0)) || (scoreObj.wpm === (cur.wpm || 0) && scoreObj.accuracy > (cur.accuracy || 0))) {
      await docRef.update({
        name: scoreObj.name || cur.name || "",
        wpm: scoreObj.wpm || 0,
        accuracy: scoreObj.accuracy || 0,
        date: scoreObj.date || new Date().toLocaleString()
      });
    }
  }
}

async function fetchAllScores() {
  const snap = await db.collection(SCORES_COL).get();
  return snap.docs.map(d => d.data());
}

async function renderLeaderboard() {
  try {
    const scores = await fetchAllScores();
    scores.sort((a, b) => {
      const da = (b.wpm || 0) - (a.wpm || 0);
      if (da !== 0) return da;
      return (b.accuracy || 0) - (a.accuracy || 0);
    });

    if (!scores.length) {
      leaderboardList.innerHTML = "<p style='text-align:center; color:#ffd89a;'>No scores yet</p>";
      return;
    }

    leaderboardList.innerHTML = "";
    scores.forEach((s, i) => {
      const row = document.createElement("div");
      row.className = "score-row";

      let badgeHTML = "";
      if (i === 0) badgeHTML = `<span class="lb-badge gold" title="1st">🥇</span>`;
      else if (i === 1) badgeHTML = `<span class="lb-badge silver" title="2nd">🥈</span>`;
      else if (i === 2) badgeHTML = `<span class="lb-badge bronze" title="3rd">🥉</span>`;
      else badgeHTML = `<span style="width:28px;display:inline-block;margin-right:10px;"></span>`;

      const left = document.createElement("div");
      left.className = "score-left";
      left.innerHTML = `${badgeHTML}<div><strong>${i + 1}. ${escapeHtml(s.name || s.username || s.email)}</strong><div style="font-size:12px;color:#ffd89a;">${s.date || ""}</div></div>`;

      const right = document.createElement("div");
      right.style.textAlign = "right";
      right.innerHTML = `<div>WPM: ${s.wpm}</div><div>Acc: ${s.accuracy}%</div>`;

      row.appendChild(left);
      row.appendChild(right);
      leaderboardList.appendChild(row);
    });
  } catch (err) {
    console.error("renderLeaderboard error:", err);
    leaderboardList.innerHTML = "<p style='text-align:center; color:#ffd89a;'>Unable to load leaderboard</p>";
  }
}

// clear scores (dev only)
if (clearScoresBtn) {
  clearScoresBtn.addEventListener("click", async () => {
    if (!confirm("Clear all saved scores from Firestore? (requires permission)")) return;
    const snap = await db.collection(SCORES_COL).get();
    const batch = db.batch();
    snap.docs.forEach(doc => batch.delete(doc.ref));
    await batch.commit();
    renderLeaderboard();
  });
}

// ----------------- Typing core -----------------
function loadText() {
  const passage = passages[Math.floor(Math.random() * passages.length)];
  passageWords = passage.split(" ");
  currentChunk = 0; idx = 0; errors = 0; typed = 0; started = false;
  clearInterval(timer);
  timeLeft = parseInt(timeSelect.value);
  timeEl.textContent = timeLeft;
  wpmEl.textContent = "0";
  accuracyEl.textContent = "100";
  loadChunk();
  focusTypingArea();
  
  timeSelect.addEventListener("change", () => {
  try { clearInterval(timer); } catch (e) {}
  if (resultPopup) {
    resultPopup.setAttribute('aria-hidden', 'true');
    resultPopup.style.display = 'none';
    resultPopup.style.zIndex = '';
  }
  idx = 0;
  errors = 0;
  typed = 0;
  started = false;
  timeLeft = parseInt(timeSelect.value);
  timeEl.textContent = timeLeft;
  wpmEl.textContent = "0";
  accuracyEl.textContent = "100";
  loadChunk();
  focusTypingArea();
});

}

function loadChunk() {
  targetEl.innerHTML = "";
  const chunkWords = passageWords.slice(currentChunk * chunkSize, (currentChunk + 1) * chunkSize);
  const text = chunkWords.join(" ");
  text.split("").forEach((ch, i) => {
    const span = document.createElement("span");
    span.textContent = ch;
    if (i === 0) span.classList.add("active");
    span.classList.add("char");
    targetEl.appendChild(span);
  });
  idx = 0;
}

function focusTypingArea() {
  try {
    targetEl.focus();
    if (document.activeElement && document.activeElement.tagName === "BUTTON") {
      document.activeElement.blur();
      targetEl.focus();
    }
  } catch (e) {}
}

function startTimer() {
  timer = setInterval(() => {
    timeLeft--;
    timeEl.textContent = timeLeft;
    if (timeLeft <= 0) {
      clearInterval(timer);
      showResults();
    }
  }, 1000);
}

function updateStats() {
  let minutes = (parseInt(timeSelect.value) - timeLeft) / 60;
  let wpm = Math.round((typed / 5) / minutes) || 0;
  let accuracy = typed ? Math.round(((typed - errors) / typed) * 100) : 100;
  wpmEl.textContent = wpm;
  accuracyEl.textContent = accuracy;
}

document.addEventListener("keydown", (e) => {
  const ae = document.activeElement;
  if (ae && (ae.tagName === "INPUT" || ae.tagName === "TEXTAREA" || ae.isContentEditable)) return;

  const currentUser = auth.currentUser;
  if (!currentUser) {
    if (e.key.length === 1 || e.key === "Backspace") {
      authStatus.textContent = "Please sign in to start typing.";
      authTitle.textContent = "Sign In";
      signupForm.classList.add("hidden");
      signinForm.classList.remove("hidden");
      openModal(authModal);
      e.preventDefault();
      return;
    }
  }

  if (e.key === "Escape") {
    if (!userDropdown.classList.contains("hidden")) hideUserDropdown();
    if (authModal.getAttribute('aria-hidden') === 'false') closeModal(authModal);
    if (leaderboardModal.getAttribute('aria-hidden') === 'false') closeModal(leaderboardModal);
    if (resultPopup.getAttribute('aria-hidden') === 'false') closeModal(resultPopup);
    return;
  }

  if (timeLeft <= 0) return;
  if (!started) { started = true; startTimer(); }

  const spans = targetEl.children;
  if (e.key.length === 1) {
    typed++;
    const expected = spans[idx]?.textContent || "";
    if (e.key === expected) {
      spans[idx].classList.remove("active", "incorrect");
      spans[idx].classList.add("correct");
    } else {
      spans[idx].classList.remove("active");
      spans[idx].classList.add("incorrect");
      errors++;
    }
    idx++;
    if (idx < spans.length) spans[idx].classList.add("active");
    else {
      currentChunk++;
      if (currentChunk * chunkSize < passageWords.length) loadChunk();
      else { clearInterval(timer); showResults(); }
    }
  } else if (e.key === "Backspace" && idx > 0) {
    spans[idx].classList.remove("active");
    idx--;
    spans[idx].classList.remove("correct", "incorrect");
    spans[idx].classList.add("active");
    typed--;
  }

  updateStats();
});

// ----------------- Results & saving (patched to ensure visible + closable) -----------------
async function showResults() {
  resultTime.textContent = parseInt(timeSelect.value);
  resultWpm.textContent = wpmEl.textContent;
  resultAccuracy.textContent = accuracyEl.textContent;
  resultErrors.textContent = errors;

  // show popup with high z-index
  resultPopup.setAttribute('aria-hidden', 'false');
  resultPopup.style.display = "flex";
  resultPopup.style.zIndex = "100000";
  resultPopup.style.alignItems = "center";
  resultPopup.style.justifyContent = "center";

  const user = auth.currentUser;
  if (!user) {
    generateCertificateBtn.style.display = "none";
    return;
  }

  const newScore = {
    email: user.email || "",
    name: user.displayName || "",
    username: "",
    wpm: parseInt(wpmEl.textContent) || 0,
    accuracy: parseInt(accuracyEl.textContent) || 0,
    date: new Date().toLocaleString()
  };

  try {
    const profileDoc = await db.collection("users").doc(user.uid).get();
    if (profileDoc.exists) {
      const p = profileDoc.data();
      newScore.name = newScore.name || p.name || "";
      newScore.username = p.username || "";
    }
  } catch (e) {
    console.warn("profile fetch failed", e);
  }

  try {
    await saveScoreToFirestore(user, newScore);
    await renderLeaderboard();
  } catch (e) {
    console.error("saving score failed:", e);
  }

  try {
    const doc = await db.collection(SCORES_COL).doc(user.uid).get();
    const cur = doc.exists ? doc.data() : null;
    if (cur && cur.wpm === newScore.wpm && cur.accuracy === newScore.accuracy) {
      generateCertificateBtn.style.display = "inline-block";
      generateCertificateBtn.dataset.name = newScore.name || user.email || "User";
      generateCertificateBtn.dataset.wpm = String(newScore.wpm);
      generateCertificateBtn.dataset.acc = String(newScore.accuracy);
      generateCertificateBtn.dataset.date = newScore.date;
    } else {
      generateCertificateBtn.style.display = "none";
    }
  } catch (e) {
    generateCertificateBtn.style.display = "none";
  }
}

// ----------------- Certificate generation -----------------
function drawCertificate(name, wpm, accuracy, dateStr) {
  const canvas = certCanvas;
  const ctx = canvas.getContext("2d");

  ctx.clearRect(0, 0, canvas.width, canvas.height);

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.strokeStyle = "#e6b86a";
  ctx.lineWidth = 12;
  ctx.strokeRect(30, 30, canvas.width - 60, canvas.height - 60);

  ctx.fillStyle = "#222";
  ctx.font = "bold 40px Inter, Arial";
  ctx.textAlign = "center";
  ctx.fillText("Certificate of Achievement", canvas.width / 2, 160);

  ctx.font = "18px Inter, Arial";
  ctx.fillText("This certifies that", canvas.width / 2, 220);

  ctx.font = "bold 36px Inter, Arial";
  ctx.fillStyle = "#ff8f00";
  ctx.fillText(name, canvas.width / 2, 280);

  ctx.fillStyle = "#333";
  ctx.font = "18px Inter, Arial";
  ctx.fillText(`Has achieved a highest typing score of`, canvas.width / 2, 330);
  ctx.font = "bold 28px Inter, Arial";
  ctx.fillText(`${wpm} WPM — ${accuracy}% Accuracy`, canvas.width / 2, 370);

  ctx.font = "16px Inter, Arial";
  ctx.fillStyle = "#444";
  ctx.fillText(`Date: ${dateStr}`, canvas.width / 2, 430);

  ctx.beginPath();
  ctx.moveTo(canvas.width / 2 - 160, 520);
  ctx.lineTo(canvas.width / 2 + 160, 520);
  ctx.strokeStyle = "#ccc";
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.font = "14px Inter, Arial";
  ctx.fillStyle = "#666";
  ctx.fillText("Typing Test — Certificate Authority", canvas.width / 2, 550);

  return canvas.toDataURL("image/png");
}

generateCertificateBtn.addEventListener("click", () => {
  const name = generateCertificateBtn.dataset.name || (auth.currentUser && (auth.currentUser.displayName || auth.currentUser.email)) || "User";
  const wpm = generateCertificateBtn.dataset.wpm || "0";
  const acc = generateCertificateBtn.dataset.acc || "0";
  const date = generateCertificateBtn.dataset.date || new Date().toLocaleString();

  const dataUrl = drawCertificate(name, wpm, acc, date);

  const a = document.createElement("a");
  a.href = dataUrl;
  a.download = `${(name || "User").replace(/\s+/g, '_')}_typing_certificate.png`;
  a.click();
});

// ----------------- UI event wiring -----------------
if (loginBtn) {
  loginBtn.addEventListener("click", () => {
    const user = auth.currentUser;
    if (user) { toggleUserDropdown(); return; }
    authStatus.textContent = "Please sign in to start typing.";
    authTitle.textContent = "Sign In";
    signinForm.classList.remove("hidden");
    signupForm.classList.add("hidden");
    openModal(authModal);
  });
}

if (closeAuth) closeAuth.addEventListener("click", () => { closeModal(authModal); authStatus.textContent = ""; });
if (showSignup) showSignup.addEventListener("click", (e) => { e.preventDefault(); authTitle.textContent = "Create Account"; signinForm.classList.add("hidden"); signupForm.classList.remove("hidden"); authStatus.textContent = ""; });
if (showSignin) showSignin.addEventListener("click", (e) => { e.preventDefault(); authTitle.textContent = "Sign In"; signupForm.classList.add("hidden"); signinForm.classList.remove("hidden"); authStatus.textContent = ""; });

if (googleSignInBtn) googleSignInBtn.addEventListener("click", (e) => { e.preventDefault(); signInWithGoogle(); });

if (signupForm) signupForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const name = (signupName.value || "").trim();
  const username = (signupUsername.value || "").trim();
  const email = (signupEmail.value || "").trim();
  const pass = signupPassword.value || "";
  const conf = signupConfirm.value || "";
  if (!name || !username || !email || !pass || !conf) { authStatus.textContent = "Please fill all fields."; return; }
  if (pass !== conf) { authStatus.textContent = "Passwords do not match."; return; }

  try {
    await createUserEmail(name, username, email, pass);
    authStatus.textContent = "Account created and signed in.";
    loadText();
    setTimeout(() => { closeModal(authModal); authStatus.textContent = ""; }, 600);
  } catch (err) {
    console.error("signup error", err);
    authStatus.textContent = err.message || "Signup failed.";
  }
});

if (signinForm) signinForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const identifier = (signinIdentifier.value || "").trim();
  const pass = signinPassword.value || "";
  if (!identifier || !pass) { authStatus.textContent = "Please enter both identifier and password."; return; }
  try {
    await signInEmail(identifier, pass);
    authStatus.textContent = "Signed in.";
    loadText();
    setTimeout(() => { closeModal(authModal); authStatus.textContent = ""; }, 450);
  } catch (err) {
    console.error("signin error", err);
    authStatus.textContent = err.message || "Sign in failed.";
  }
});

if (logoutBtn) logoutBtn.addEventListener("click", () => {
  const user = auth.currentUser;
  if (!user) return;
  if (confirm("Sign out " + (user.displayName || user.email) + "?")) {
    signOut();                
    hideUserDropdown();       
    closeModal(authModal);    
    // optional UX feedback
    alert("Signed out.");
  }
});


// dropdown positioning helpers
function showUserDropdown() {
  userDropdown.classList.remove("hidden");
  userDropdown.setAttribute("aria-hidden", "false");
  const btnRect = loginBtn.getBoundingClientRect();
  const ddRect = userDropdown.getBoundingClientRect();
  const vw = window.innerWidth, vh = window.innerHeight, margin = 8;
  let left = Math.round(btnRect.left + window.scrollX + (btnRect.width / 2) - (ddRect.width / 2));
  if (left < margin + window.scrollX) left = margin + window.scrollX;
  if (left + ddRect.width + margin > vw + window.scrollX) left = Math.max(margin + window.scrollX, vw + window.scrollX - ddRect.width - margin);
  let top = Math.round(btnRect.bottom + window.scrollY + 6);
  if (top + ddRect.height + margin > vh + window.scrollY) { top = Math.max(margin + window.scrollY, btnRect.top + window.scrollY - ddRect.height - 6); }
  userDropdown.style.left = left + "px"; userDropdown.style.top = top + "px";
  window.addEventListener("resize", positionDropdownOnResize); window.addEventListener("scroll", positionDropdownOnResize);
}
function hideUserDropdown() { userDropdown.classList.add("hidden"); userDropdown.setAttribute("aria-hidden", "true"); userDropdown.style.left = ""; userDropdown.style.top = ""; window.removeEventListener("resize", positionDropdownOnResize); window.removeEventListener("scroll", positionDropdownOnResize); }
function toggleUserDropdown() { if (userDropdown.classList.contains("hidden")) showUserDropdown(); else hideUserDropdown(); }
function positionDropdownOnResize() { if (!userDropdown.classList.contains("hidden")) showUserDropdown(); }

document.addEventListener("click", (e) => { if (!auth.currentUser) return; if (e.target.closest(".top-controls")) return; hideUserDropdown(); });

// leaderboard open/close
if (leaderboardBtn) leaderboardBtn.addEventListener("click", () => { renderLeaderboard(); openModal(leaderboardModal); });
if (closeLeaderboard) closeLeaderboard.addEventListener("click", () => closeModal(leaderboardModal));

// Restart and other controls
if (restartBtn) restartBtn.addEventListener("click", (e) => { e.preventDefault(); try { restartBtn.blur(); } catch (err) {} loadText(); resultPopup.setAttribute('aria-hidden', 'true'); resultPopup.style.display = "none"; resultPopup.style.zIndex = ""; focusTypingArea(); });
if (closePopup) {
  // ensure button won't submit
  closePopup.type = 'button';
  closePopup.addEventListener('click', (e) => {
    e.preventDefault(); e.stopPropagation();
    resultPopup.setAttribute('aria-hidden', 'true');
    resultPopup.style.display = 'none';
    resultPopup.style.marginTop = '5px';
    resultPopup.style.zIndex = '';
    try { focusTypingArea(); } catch (err) {}
  });
}

// allow clicking overlay to close
if (resultPopup) {
  resultPopup.addEventListener('click', (e) => {
    if (e.target === resultPopup) {
      if (closePopup) closePopup.click();
    }
  });
}

// ensure Escape key closes popup (already handled in keydown but ensure safe)
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    if (resultPopup && resultPopup.getAttribute('aria-hidden') === 'false') {
      if (closePopup) closePopup.click();
    }
  }
});

window.addEventListener("storage", (e) => { /* noop for compatibility */ });

// initial load
loadText();
renderLeaderboard();
