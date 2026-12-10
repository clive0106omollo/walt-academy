require('dotenv').config();
const path = require('path');
const bcrypt = require('bcryptjs');
const fs = require('fs');
const Database = require('better-sqlite3');

fs.mkdirSync(path.join(__dirname, 'data'), { recursive: true });

const db = new Database(path.join(__dirname, 'data', 'walt.db'));
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin','teacher','parent','student')),
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS classes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE
);

CREATE TABLE IF NOT EXISTS teacher_classes (
  teacher_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
  PRIMARY KEY (teacher_id, class_id)
);

CREATE TABLE IF NOT EXISTS students (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  admission_no TEXT NOT NULL UNIQUE,
  class_id INTEGER REFERENCES classes(id),
  parent_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  user_id INTEGER UNIQUE REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS fee_invoices (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  term TEXT NOT NULL,
  amount_due REAL NOT NULL,
  due_date TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS fee_payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  invoice_id INTEGER NOT NULL REFERENCES fee_invoices(id) ON DELETE CASCADE,
  amount REAL NOT NULL,
  method TEXT,
  paid_at TEXT DEFAULT (datetime('now')),
  recorded_by INTEGER REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS attendance (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('present','absent','late')),
  recorded_by INTEGER REFERENCES users(id),
  UNIQUE(student_id, date)
);

CREATE TABLE IF NOT EXISTS results (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  term TEXT NOT NULL,
  subject TEXT NOT NULL,
  score REAL,
  grade TEXT,
  remarks TEXT,
  recorded_by INTEGER REFERENCES users(id),
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS notices (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  audience TEXT NOT NULL CHECK (audience IN ('all','teachers','parents','students')),
  created_by INTEGER REFERENCES users(id),
  created_at TEXT DEFAULT (datetime('now'))
);
`);

function seed() {
  const classNames = ['Playgroup', 'PP1', 'PP2', 'Grade 1', 'Grade 2', 'Grade 3',
    'Grade 4', 'Grade 5', 'Grade 6', 'Grade 7', 'Grade 8', 'Grade 9'];
  const insertClass = db.prepare('INSERT OR IGNORE INTO classes (name) VALUES (?)');
  classNames.forEach(n => insertClass.run(n));

  const adminEmail = process.env.ADMIN_EMAIL || 'admin@waltacademy.test';
  const adminPassword = process.env.ADMIN_PASSWORD || 'ChangeMe123!';
  const existingAdmin = db.prepare('SELECT id FROM users WHERE email = ?').get(adminEmail);
  if (!existingAdmin) {
    const hash = bcrypt.hashSync(adminPassword, 10);
    db.prepare('INSERT INTO users (name, email, password_hash, role) VALUES (?,?,?,?)')
      .run('Head Administrator', adminEmail, hash, 'admin');
    console.log(`Seeded admin account: ${adminEmail} / ${adminPassword} (change this password after first login)`);
  }
}

// ---------- Fee management (v2): multi-year fee structure, profiles, receipts ----------
function addColumn(table, col, ddl) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all().map(c => c.name);
  if (!cols.includes(col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${ddl}`);
}
addColumn('students', 'parent_name', 'TEXT');
addColumn('students', 'parent_phone', 'TEXT');
addColumn('students', 'status', "TEXT DEFAULT 'Active'");
addColumn('students', 'gender', 'TEXT');
addColumn('students', 'admission_date', 'TEXT');
addColumn('classes', 'sort_order', 'INTEGER');

db.exec(`
CREATE TABLE IF NOT EXISTS school_settings (
  key TEXT PRIMARY KEY,
  value TEXT
);

CREATE TABLE IF NOT EXISTS fee_terms (
  year INTEGER NOT NULL,
  term INTEGER NOT NULL CHECK (term IN (1,2,3)),
  opens TEXT, closes TEXT, due_by TEXT,
  PRIMARY KEY (year, term)
);

CREATE TABLE IF NOT EXISTS fee_structure (
  year INTEGER NOT NULL,
  term INTEGER NOT NULL CHECK (term IN (1,2,3)),
  class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
  tuition REAL NOT NULL DEFAULT 0,
  feeding REAL NOT NULL DEFAULT 0,
  maintenance REAL NOT NULL DEFAULT 0,
  education REAL NOT NULL DEFAULT 0,
  exam REAL NOT NULL DEFAULT 0,
  assessment_books REAL NOT NULL DEFAULT 0,
  weekend_tuition REAL NOT NULL DEFAULT 0,
  accommodation REAL NOT NULL DEFAULT 0,
  PRIMARY KEY (year, term, class_id)
);

CREATE TABLE IF NOT EXISTS transport_routes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE,
  vehicle_reg TEXT,
  driver TEXT,
  seats INTEGER,
  active INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS route_fees (
  route_id INTEGER NOT NULL REFERENCES transport_routes(id) ON DELETE CASCADE,
  year INTEGER NOT NULL,
  term INTEGER NOT NULL CHECK (term IN (1,2,3)),
  amount REAL NOT NULL DEFAULT 0,
  PRIMARY KEY (route_id, year, term)
);

-- One row per learner per year: the class they were in, and how they are charged.
-- opening_balance NULL means "carry forward last year's closing balance automatically".
CREATE TABLE IF NOT EXISTS student_fee_profiles (
  student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  year INTEGER NOT NULL,
  class_id INTEGER REFERENCES classes(id),
  fee_factor REAL NOT NULL DEFAULT 1,
  boarding INTEGER NOT NULL DEFAULT 0,
  weekend INTEGER NOT NULL DEFAULT 0,
  route_id INTEGER REFERENCES transport_routes(id) ON DELETE SET NULL,
  discount REAL NOT NULL DEFAULT 0,
  opening_balance REAL,
  PRIMARY KEY (student_id, year)
);

CREATE TABLE IF NOT EXISTS fee_receipts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  receipt_no TEXT NOT NULL UNIQUE,
  student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  year INTEGER NOT NULL,
  term INTEGER NOT NULL CHECK (term IN (1,2,3)),
  amount REAL NOT NULL CHECK (amount > 0),
  method TEXT NOT NULL DEFAULT 'Cash',
  reference TEXT,
  paid_on TEXT NOT NULL,
  recorded_by INTEGER REFERENCES users(id),
  created_at TEXT DEFAULT (datetime('now')),
  voided INTEGER NOT NULL DEFAULT 0,
  void_reason TEXT,
  voided_by INTEGER REFERENCES users(id),
  voided_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_receipts_year_term ON fee_receipts(year, term);
CREATE INDEX IF NOT EXISTS idx_receipts_student ON fee_receipts(student_id);
`);

// Class order drives promotion (Baby Class -> ... -> Grade 9) and sorting everywhere.
const CLASS_ORDER = ['Baby Class', 'Playgroup', 'PP1', 'PP2', 'Grade 1', 'Grade 2', 'Grade 3',
  'Grade 4', 'Grade 5', 'Grade 6', 'Grade 7', 'Grade 8', 'Grade 9'];
function ensureClassOrder() {
  const ins = db.prepare('INSERT OR IGNORE INTO classes (name) VALUES (?)');
  CLASS_ORDER.forEach(n => ins.run(n));
  const upd = db.prepare('UPDATE classes SET sort_order = ? WHERE name = ?');
  CLASS_ORDER.forEach((n, i) => upd.run((i + 1) * 10, n));
  db.prepare('UPDATE classes SET sort_order = 1000 + id WHERE sort_order IS NULL').run();
}
ensureClassOrder();

seed();

if (require.main === module && process.argv.includes('--seed-only')) {
  console.log('Seed complete.');
  process.exit(0);
}

module.exports = db;
module.exports.CLASS_ORDER = CLASS_ORDER;
