// Shared helpers for every GasGuardian page.

function showToast(message, type = 'success') {
  const container = document.createElement('div');
  container.className = 'toast-container';
  container.id = 'toast-container';
  const icon = type === 'success' ? '&#x2714;' : type === 'error' ? '&#x2718;' : '&#x2139;';
  container.innerHTML = `<div class="toast toast-${type}"><div class="toast-icon">${icon}</div><div class="toast-content"><div class="toast-message">${message}</div></div></div>`;
  document.body.appendChild(container);
  setTimeout(() => {
    container.classList.add('hiding');
    setTimeout(() => container.remove(), 300);
  }, 3000);
}

async function callAction(action, payload = {}) {
  const res = await fetch('/api/actions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action, ...payload }),
  });
  return res.json();
}

async function getJSON(url) {
  const res = await fetch(url);
  return res.json();
}

function toggleSidebar() {
  document.querySelector('.sidebar').classList.toggle('open');
  syncSidebarBackdrop();
}
function closeSidebar() {
  document.querySelector('.sidebar').classList.remove('open');
  syncSidebarBackdrop();
}
function syncSidebarBackdrop() {
  const sidebar = document.querySelector('.sidebar');
  if (!sidebar) return;
  let backdrop = document.querySelector('.sidebar-backdrop');
  if (!backdrop) {
    backdrop = document.createElement('div');
    backdrop.className = 'sidebar-backdrop';
    backdrop.onclick = closeSidebar;
    document.body.appendChild(backdrop);
  }
  backdrop.classList.toggle('show', sidebar.classList.contains('open'));
}
document.addEventListener('DOMContentLoaded', () => {
  // Tapping a sidebar link on mobile should close the menu, not leave it open over the page.
  document.querySelectorAll('.sidebar-item').forEach((item) => {
    item.addEventListener('click', () => { if (window.innerWidth <= 780) closeSidebar(); });
  });
});

function togglePasswordAt(btn) {
  const input = btn.previousElementSibling || btn.parentElement.querySelector('input');
  if (input.type === 'password') {
    input.type = 'text';
  } else {
    input.type = 'password';
  }
}

if (localStorage.getItem('theme') === 'dark') {
  document.addEventListener('DOMContentLoaded', () => document.body.classList.add('dark-theme'));
}
function toggleTheme() {
  document.body.classList.toggle('dark-theme');
  localStorage.setItem('theme', document.body.classList.contains('dark-theme') ? 'dark' : 'light');
}

function openProfileModal() { document.getElementById('profile-modal').classList.add('active'); }
function closeProfileModal() { document.getElementById('profile-modal').classList.remove('active'); }

function toggleNotifications() {
  const dd = document.getElementById('notification-dropdown');
  if (dd) dd.classList.toggle('active');
}

async function markAllRead() {
  await callAction('mark_notifications_read');
  document.querySelectorAll('#notification-list [data-unread="1"]').forEach((el) => {
    el.dataset.unread = '0';
    el.style.background = 'var(--bg-secondary)';
    el.style.borderLeftColor = 'var(--border-color)';
  });
  const badge = document.getElementById('notif-badge');
  if (badge) badge.style.display = 'none';
}

function renderNotifications(notifications) {
  const list = document.getElementById('notification-list');
  if (!list) return;
  if (!notifications || notifications.length === 0) {
    list.innerHTML = `<div style="padding: var(--space-6); text-align:center; color: var(--text-tertiary); font-size: var(--font-size-sm);">No notifications yet</div>`;
    return;
  }
  list.innerHTML = notifications
    .map(
      (n) => `<div data-unread="${n.is_read ? 0 : 1}" onclick="markOneRead(${n.id}, this)" style="cursor:pointer; padding: var(--space-4); border-radius: var(--radius); margin-bottom: var(--space-2); background: ${n.is_read ? 'var(--bg-secondary)' : 'var(--primary-50)'}; border-left: 3px solid ${n.is_read ? 'var(--border-color)' : 'var(--primary-500)'};">
        <div style="font-weight:600; font-size: var(--font-size-sm);">${escapeHtml(n.title)}</div>
        <div style="font-size: var(--font-size-sm); color: var(--text-secondary); margin-top: var(--space-1);">${escapeHtml(n.message)}</div>
        <div style="font-size: var(--font-size-xs); color: var(--text-tertiary); margin-top: var(--space-2);">${new Date(n.created_at).toLocaleString()}</div>
      </div>`
    )
    .join('');
}

async function markOneRead(id, el) {
  if (el.dataset.unread === '0') return;
  el.dataset.unread = '0';
  el.style.background = 'var(--bg-secondary)';
  el.style.borderLeftColor = 'var(--border-color)';
  await callAction('mark_notification_read_one', { notification_id: id });
  const remaining = document.querySelectorAll('#notification-list [data-unread="1"]').length;
  const badge = document.getElementById('notif-badge');
  if (badge) {
    if (remaining > 0) badge.textContent = remaining;
    else badge.style.display = 'none';
  }
}

function escapeHtml(str) {
  if (str === null || str === undefined) return '';
  return String(str).replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
}

function money(n) {
  return Number(n || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function dateShort(s) {
  return new Date(s).toLocaleDateString(undefined, { month: 'short', day: '2-digit', year: 'numeric' });
}

// ---- Camera / profile picture (used by admin, customer, supplier profile modals) ----
let videoStream = null;
function openCamera() { document.getElementById('camera-modal').classList.add('active'); startCamera(); }
function closeCamera() { document.getElementById('camera-modal').classList.remove('active'); stopCamera(); }
function startCamera() {
  const video = document.getElementById('camera-video');
  if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
    navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' } })
      .then((stream) => { videoStream = stream; video.srcObject = stream; video.play(); })
      .catch(() => alert('Camera access denied or not available'));
  } else {
    alert('Camera not supported in this browser');
  }
}
function stopCamera() {
  if (videoStream) { videoStream.getTracks().forEach((t) => t.stop()); videoStream = null; }
}
function capturePhoto() {
  const video = document.getElementById('camera-video');
  const canvas = document.getElementById('camera-canvas');
  canvas.width = video.videoWidth || 320;
  canvas.height = video.videoHeight || 240;
  canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);
  const imageData = canvas.toDataURL('image/jpeg', 0.8);
  const preview = document.getElementById('modal-profile-preview');
  preview.src = imageData;
  preview.style.display = 'block';
  const emoji = document.getElementById('modal-profile-emoji');
  if (emoji) emoji.style.display = 'none';
  document.getElementById('modal-profile-image-data').value = imageData;
  document.getElementById('modal-save-photo-btn').style.display = 'inline-block';
  closeCamera();
}
async function saveProfilePicture() {
  const imageData = document.getElementById('modal-profile-image-data').value;
  if (!imageData) { alert('Please capture a photo first'); return; }
  const r = await callAction('upload_profile_picture', { image_data: imageData });
  if (r.success) { alert('Profile picture updated!'); location.reload(); } else { alert(r.message || 'Failed to update profile picture'); }
}
