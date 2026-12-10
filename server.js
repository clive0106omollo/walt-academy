require('dotenv').config();
const express = require('express');
const path = require('path');
require('./db'); // ensures tables exist + admin seeded before routes load

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

app.use('/api/auth', require('./routes/auth'));
app.use('/api/users', require('./routes/users'));
app.use('/api/classes', require('./routes/classes'));
app.use('/api/students', require('./routes/students'));
app.use('/api/fees', require('./routes/fees'));
app.use('/api/finance', require('./routes/finance'));
app.use('/api/attendance', require('./routes/attendance'));
app.use('/api/results', require('./routes/results'));
app.use('/api/notices', require('./routes/notices'));

app.get('/api/health', (req, res) => res.json({ ok: true }));

// Website lives at /, the portal (login + dashboard) at /portal/. Unknown paths fall back sensibly.
app.get(/^\/portal(\/.*)?$/, (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'portal', 'index.html'));
});
app.get(/^(?!\/api).*/, (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

const PORT = process.env.PORT || 4000;
app.listen(PORT, () => console.log(`Walt Academy backend running on http://localhost:${PORT}`));
