const $ = s => document.querySelector(s);
const state = { token: localStorage.getItem('token') || null, user: null, classes: [] };

async function api(path, opts = {}) {
  const res = await fetch('/api' + path, {
    ...opts,
    headers: {
      'Content-Type': 'application/json',
      ...(state.token ? { Authorization: 'Bearer ' + state.token } : {}),
      ...(opts.headers || {}),
    },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Something went wrong.');
  return data;
}

// ---------- Login ----------
$('#loginForm').addEventListener('submit', async e => {
  e.preventDefault();
  $('#loginErr').textContent = '';
  try {
    const data = await api('/auth/login', { method: 'POST', body: {
      email: $('#email').value, password: $('#password').value,
    }});
    state.token = data.token;
    localStorage.setItem('token', data.token);
    await boot();
  } catch (err) { $('#loginErr').textContent = err.message; }
});

$('#logoutBtn').addEventListener('click', () => {
  localStorage.removeItem('token');
  location.reload();
});

// ---------- Nav per role ----------
const NAV = {
  admin: ['Overview', 'Students', 'Accounts', 'Attendance', 'Results', 'Fees', 'Notices', 'My Account'],
  teacher: ['Overview', 'Students', 'Attendance', 'Results', 'Notices', 'My Account'],
  parent: ['Overview', 'Attendance', 'Results', 'Fees', 'Notices', 'My Account'],
  student: ['Overview', 'Attendance', 'Results', 'Fees', 'Notices', 'My Account'],
};

async function boot() {
  try {
    const { user } = await api('/auth/me');
    state.user = user;
  } catch { localStorage.removeItem('token'); return; }
  $('#login').classList.add('hidden');
  $('#shell').classList.remove('hidden');
  $('#roleLabel').textContent = state.user.role;
  try { state.classes = (await api('/classes')).classes; } catch { state.classes = []; }

  const nav = $('#navLinks');
  nav.innerHTML = '';
  NAV[state.user.role].forEach((label, i) => {
    const b = document.createElement('button');
    b.textContent = label;
    b.onclick = () => { setActive(b); render(label); };
    nav.appendChild(b);
    if (i === 0) { b.classList.add('active'); }
  });
  render(NAV[state.user.role][0]);
}
function setActive(btn) {
  document.querySelectorAll('#navLinks button').forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
}

function msg(text, ok = true) {
  return `<p class="msg ${ok ? 'ok' : 'err'}">${text}</p>`;
}

// ---------- Router ----------
async function render(view) {
  const main = $('#main');
  main.innerHTML = '<p>Loading…</p>';
  try {
    if (view === 'Overview') return renderOverview(main);
    if (view === 'Students') return renderStudents(main);
    if (view === 'Accounts') return renderAccounts(main);
    if (view === 'Attendance') return renderAttendance(main);
    if (view === 'Results') return renderResults(main);
    if (view === 'Fees') return renderFees(main);
    if (view === 'Notices') return renderNotices(main);
    if (view === 'My Account') return renderMyAccount(main);
  } catch (err) {
    main.innerHTML = `<h1>${view}</h1>` + msg(err.message, false);
  }
}

async function myStudents() {
  const { students } = await api('/students');
  return students;
}

function studentPicker(students, id = 'studentPick') {
  return `<select id="${id}"><option value="">Select a learner…</option>${
    students.map(s => `<option value="${s.id}">${s.name} — ${s.class_name || 'Unassigned'}</option>`).join('')
  }</select>`;
}

// ---------- Overview ----------
async function renderOverview(main) {
  const u = state.user;
  let extra = '';
  if (u.role === 'admin') {
    const { users } = await api('/users');
    const students = await myStudents();
    extra = `<div class="card"><h2>School at a glance</h2>
      <p>${students.length} enrolled learners · ${users.length} system accounts across admin, teacher, parent and student roles.</p></div>`;
  } else {
    const students = await myStudents();
    extra = `<div class="card"><h2>Your learners</h2>
      <table><tr><th>Name</th><th>Class</th><th>Admission No.</th></tr>
      ${students.map(s => `<tr><td>${s.name}</td><td>${s.class_name || '—'}</td><td>${s.admission_no}</td></tr>`).join('') || '<tr><td colspan="3">None linked yet — ask the admin office.</td></tr>'}
      </table></div>`;
  }
  main.innerHTML = `<h1>Welcome, ${u.name}</h1>${extra}`;
}

// ---------- Students (admin + teacher) ----------
async function renderStudents(main) {
  const students = await myStudents();
  const isAdmin = state.user.role === 'admin';
  main.innerHTML = `<h1>Students</h1>
    ${isAdmin ? `<div class="card"><h2>Enrol a learner</h2>
      <form id="addStudent" class="row">
        <div><label>Full Name<input name="name" required></label></div>
        <div><label>Admission No.<input name="admission_no" required></label></div>
        <div><label>Class<select name="class_id">${state.classes.map(c => `<option value="${c.id}">${c.name}</option>`).join('')}</select></label></div>
        <div><button class="btn" type="submit">Enrol</button></div>
      </form><div id="addStudentMsg"></div></div>` : ''}
    <div class="card"><h2>Learner list</h2>
      <table><tr><th>Name</th><th>Admission No.</th><th>Class</th></tr>
      ${students.map(s => `<tr><td>${s.name}</td><td>${s.admission_no}</td><td>${s.class_name || '—'}</td></tr>`).join('') || '<tr><td colspan="3">No learners yet.</td></tr>'}
      </table></div>`;
  if (isAdmin) {
    $('#addStudent').addEventListener('submit', async e => {
      e.preventDefault();
      const f = Object.fromEntries(new FormData(e.target));
      try { await api('/students', { method: 'POST', body: f }); renderStudents(main); }
      catch (err) { $('#addStudentMsg').innerHTML = msg(err.message, false); }
    });
  }
}

// ---------- Accounts (admin only) ----------
async function renderAccounts(main) {
  const { users } = await api('/users');
  main.innerHTML = `<h1>Accounts</h1>
    <div class="card"><h2>Create an account</h2>
      <form id="addUser" class="row">
        <div><label>Full Name<input name="name" required></label></div>
        <div><label>Email<input type="email" name="email" required></label></div>
        <div><label>Temporary Password<input name="password" required></label></div>
        <div><label>Role<select name="role"><option value="teacher">Teacher</option><option value="parent">Parent</option><option value="student">Student</option><option value="admin">Admin</option></select></label></div>
        <div><button class="btn" type="submit">Create</button></div>
      </form><div id="addUserMsg"></div></div>
    <div class="card"><h2>All accounts</h2>
      <table><tr><th>Name</th><th>Email</th><th>Role</th></tr>
      ${users.map(u => `<tr><td>${u.name}</td><td>${u.email}</td><td>${u.role}</td></tr>`).join('')}
      </table></div>
    <div class="card"><h2>Link a learner to a parent or student login</h2>
      <p style="color:var(--mute);font-size:.88rem;margin-bottom:12px">Go to Students, enrol the learner first, then use the API or ask us to add an edit form here if you need it from the dashboard directly.</p>
    </div>`;
  $('#addUser').addEventListener('submit', async e => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.target));
    try { await api('/users', { method: 'POST', body: f }); renderAccounts(main); }
    catch (err) { $('#addUserMsg').innerHTML = msg(err.message, false); }
  });
}

// ---------- Attendance ----------
async function renderAttendance(main) {
  const students = await myStudents();
  const canMark = ['admin', 'teacher'].includes(state.user.role);
  main.innerHTML = `<h1>Attendance</h1>
    ${canMark ? `<div class="card"><h2>Mark attendance</h2>
      <form id="markForm" class="row">
        <div>${studentPicker(students)}</div>
        <div><label>Date<input type="date" name="date" required value="${new Date().toISOString().slice(0,10)}"></label></div>
        <div><label>Status<select name="status"><option value="present">Present</option><option value="absent">Absent</option><option value="late">Late</option></select></label></div>
        <div><button class="btn" type="submit">Save</button></div>
      </form><div id="markMsg"></div></div>` : ''}
    <div class="card"><h2>View a learner's record</h2>
      <div class="row"><div>${studentPicker(students, 'viewPick')}</div><div><button class="btn outline" id="loadAttendance">Show</button></div></div>
      <div id="attTable"></div>
    </div>`;
  if (canMark) {
    $('#markForm').addEventListener('submit', async e => {
      e.preventDefault();
      const f = Object.fromEntries(new FormData(e.target));
      f.student_id = $('#studentPick').value;
      if (!f.student_id) return $('#markMsg').innerHTML = msg('Pick a learner first.', false);
      try { await api('/attendance', { method: 'POST', body: f }); $('#markMsg').innerHTML = msg('Attendance saved.'); }
      catch (err) { $('#markMsg').innerHTML = msg(err.message, false); }
    });
  }
  $('#loadAttendance').addEventListener('click', async () => {
    const id = $('#viewPick').value;
    if (!id) return;
    const { records } = await api(`/attendance/student/${id}`);
    $('#attTable').innerHTML = `<table><tr><th>Date</th><th>Status</th></tr>
      ${records.map(r => `<tr><td>${r.date}</td><td><span class="badge ${r.status}">${r.status}</span></td></tr>`).join('') || '<tr><td colspan="2">No records yet.</td></tr>'}</table>`;
  });
}

// ---------- Results ----------
async function renderResults(main) {
  const students = await myStudents();
  const canAdd = ['admin', 'teacher'].includes(state.user.role);
  main.innerHTML = `<h1>Academic Results</h1>
    ${canAdd ? `<div class="card"><h2>Record a result</h2>
      <form id="resForm" class="row">
        <div>${studentPicker(students)}</div>
        <div><label>Term<input name="term" placeholder="Term 2, 2026" required></label></div>
        <div><label>Subject<input name="subject" required></label></div>
        <div><label>Score<input name="score" type="number" step="0.1"></label></div>
        <div><label>Grade<input name="grade"></label></div>
        <div><label>Remarks<input name="remarks"></label></div>
        <div><button class="btn" type="submit">Save</button></div>
      </form><div id="resMsg"></div></div>` : ''}
    <div class="card"><h2>View a learner's results</h2>
      <div class="row"><div>${studentPicker(students, 'viewPick')}</div><div><button class="btn outline" id="loadResults">Show</button></div></div>
      <div id="resTable"></div>
    </div>`;
  if (canAdd) {
    $('#resForm').addEventListener('submit', async e => {
      e.preventDefault();
      const f = Object.fromEntries(new FormData(e.target));
      f.student_id = $('#studentPick').value;
      if (!f.student_id) return $('#resMsg').innerHTML = msg('Pick a learner first.', false);
      try { await api('/results', { method: 'POST', body: f }); $('#resMsg').innerHTML = msg('Result saved.'); e.target.reset(); }
      catch (err) { $('#resMsg').innerHTML = msg(err.message, false); }
    });
  }
  $('#loadResults').addEventListener('click', async () => {
    const id = $('#viewPick').value;
    if (!id) return;
    const { results } = await api(`/results/student/${id}`);
    $('#resTable').innerHTML = `<table><tr><th>Term</th><th>Subject</th><th>Score</th><th>Grade</th><th>Remarks</th></tr>
      ${results.map(r => `<tr><td>${r.term}</td><td>${r.subject}</td><td>${r.score ?? '—'}</td><td>${r.grade || '—'}</td><td>${r.remarks || ''}</td></tr>`).join('') || '<tr><td colspan="5">No results yet.</td></tr>'}</table>`;
  });
}

// ---------- Fees ----------
// Full fee management (collection sheets, receipts, balances, statements) lives in fees.js
async function renderFees(main) { return renderFinance(main); }

// ---------- Notices ----------
async function renderNotices(main) {
  const { notices } = await api('/notices');
  const canPost = ['admin', 'teacher'].includes(state.user.role);
  const audienceOptions = state.user.role === 'admin'
    ? ['all', 'teachers', 'parents', 'students']
    : ['parents', 'students'];
  main.innerHTML = `<h1>Notices</h1>
    ${canPost ? `<div class="card"><h2>Post a notice</h2>
      <form id="noticeForm" class="row">
        <div><label>Title<input name="title" required></label></div>
        <div><label>Audience<select name="audience">${audienceOptions.map(a => `<option value="${a}">${a}</option>`).join('')}</select></label></div>
        <div style="flex:1 1 100%"><label>Message<textarea name="body" rows="3" required></textarea></label></div>
        <div><button class="btn" type="submit">Post</button></div>
      </form><div id="noticeMsg"></div></div>` : ''}
    <div class="card"><h2>Latest notices</h2>
      ${notices.map(n => `<div style="padding:12px 0;border-bottom:1px solid #eee"><strong>${n.title}</strong> <span style="color:var(--mute);font-size:.8rem">(${n.audience})</span><p>${n.body}</p></div>`).join('') || '<p>No notices yet.</p>'}
    </div>`;
  if (canPost) {
    $('#noticeForm').addEventListener('submit', async e => {
      e.preventDefault();
      const f = Object.fromEntries(new FormData(e.target));
      try { await api('/notices', { method: 'POST', body: f }); renderNotices(main); }
      catch (err) { $('#noticeMsg').innerHTML = msg(err.message, false); }
    });
  }
}

// ---------- My Account ----------
async function renderMyAccount(main) {
  const u = state.user;
  main.innerHTML = `<h1>My Account</h1>
    <div class="card"><p><strong>Name:</strong> ${u.name}</p><p><strong>Email:</strong> ${u.email}</p><p><strong>Role:</strong> ${u.role}</p></div>
    <div class="card"><h2>Change Password</h2>
      <form id="pwForm" class="row">
        <div><label>Current Password<input type="password" name="currentPassword" required></label></div>
        <div><label>New Password<input type="password" name="newPassword" required></label></div>
        <div><button class="btn" type="submit">Update</button></div>
      </form><div id="pwMsg"></div></div>`;
  $('#pwForm').addEventListener('submit', async e => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.target));
    try { await api('/users/me/password', { method: 'PUT', body: f }); $('#pwMsg').innerHTML = msg('Password updated.'); e.target.reset(); }
    catch (err) { $('#pwMsg').innerHTML = msg(err.message, false); }
  });
}

if (state.token) boot(); else { $('#login').classList.remove('hidden'); }
