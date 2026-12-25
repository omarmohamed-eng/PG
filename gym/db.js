// قاعدة البيانات: SQLite المدمجة في Node. كل جدول فيه gym_id لفصل بيانات كل صالة.
const { DatabaseSync } = require('node:sqlite');
const path = require('node:path');
const fs = require('node:fs');

function open(file) {
  const dbFile = file || process.env.GYM_DB || path.join(__dirname, 'data', 'gym.db');
  if (dbFile !== ':memory:') fs.mkdirSync(path.dirname(dbFile), { recursive: true });
  const db = new DatabaseSync(dbFile);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  db.exec(`
    CREATE TABLE IF NOT EXISTS gyms (
      id INTEGER PRIMARY KEY, name TEXT NOT NULL, city TEXT, phone TEXT,
      currency TEXT NOT NULL DEFAULT 'ر.س', created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY, gym_id INTEGER NOT NULL REFERENCES gyms(id),
      role TEXT NOT NULL CHECK (role IN ('owner','coach','member')),
      name TEXT NOT NULL, phone TEXT NOT NULL UNIQUE, password_hash TEXT NOT NULL,
      coach_id INTEGER REFERENCES users(id), gender TEXT, goal TEXT, specialty TEXT,
      diet TEXT, active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id),
      expires_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS plans (
      id INTEGER PRIMARY KEY, gym_id INTEGER NOT NULL REFERENCES gyms(id),
      name TEXT NOT NULL, days INTEGER NOT NULL, price REAL NOT NULL,
      active INTEGER NOT NULL DEFAULT 1
    );
    CREATE TABLE IF NOT EXISTS subscriptions (
      id INTEGER PRIMARY KEY, gym_id INTEGER NOT NULL REFERENCES gyms(id),
      member_id INTEGER NOT NULL REFERENCES users(id), plan_id INTEGER REFERENCES plans(id),
      plan_name TEXT NOT NULL, start_date TEXT NOT NULL, end_date TEXT NOT NULL,
      price REAL NOT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS payments (
      id INTEGER PRIMARY KEY, gym_id INTEGER NOT NULL REFERENCES gyms(id),
      member_id INTEGER NOT NULL REFERENCES users(id),
      subscription_id INTEGER REFERENCES subscriptions(id),
      amount REAL NOT NULL, method TEXT NOT NULL DEFAULT 'نقدي',
      paid_on TEXT NOT NULL, note TEXT
    );
    CREATE TABLE IF NOT EXISTS checkins (
      id INTEGER PRIMARY KEY, gym_id INTEGER NOT NULL REFERENCES gyms(id),
      member_id INTEGER NOT NULL REFERENCES users(id),
      day TEXT NOT NULL, at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE (member_id, day)
    );
    CREATE TABLE IF NOT EXISTS workouts (
      id INTEGER PRIMARY KEY, gym_id INTEGER NOT NULL REFERENCES gyms(id),
      member_id INTEGER NOT NULL REFERENCES users(id), coach_id INTEGER REFERENCES users(id),
      title TEXT NOT NULL, day TEXT, exercises TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS workout_logs (
      id INTEGER PRIMARY KEY, workout_id INTEGER NOT NULL REFERENCES workouts(id) ON DELETE CASCADE,
      member_id INTEGER NOT NULL REFERENCES users(id), day TEXT NOT NULL,
      UNIQUE (workout_id, day)
    );
    CREATE TABLE IF NOT EXISTS progress (
      id INTEGER PRIMARY KEY, gym_id INTEGER NOT NULL REFERENCES gyms(id),
      member_id INTEGER NOT NULL REFERENCES users(id), day TEXT NOT NULL,
      weight REAL, body_fat REAL, note TEXT
    );
    CREATE TABLE IF NOT EXISTS classes (
      id INTEGER PRIMARY KEY, gym_id INTEGER NOT NULL REFERENCES gyms(id),
      coach_id INTEGER REFERENCES users(id), title TEXT NOT NULL,
      day TEXT NOT NULL, time TEXT NOT NULL, capacity INTEGER NOT NULL DEFAULT 15
    );
    CREATE TABLE IF NOT EXISTS bookings (
      id INTEGER PRIMARY KEY, class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
      member_id INTEGER NOT NULL REFERENCES users(id),
      UNIQUE (class_id, member_id)
    );
    CREATE INDEX IF NOT EXISTS idx_users_gym ON users(gym_id, role);
    CREATE INDEX IF NOT EXISTS idx_subs_member ON subscriptions(member_id, end_date);
    CREATE INDEX IF NOT EXISTS idx_pay_gym ON payments(gym_id, paid_on);
    CREATE INDEX IF NOT EXISTS idx_chk_gym ON checkins(gym_id, day);
  `);
  // أعمدة أضيفت بعد النسخة الأولى
  const addColumn = (table, col, type) => {
    if (!db.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${type}`);
  };
  addColumn('users', 'photo', 'BLOB');
  addColumn('users', 'photo_v', 'INTEGER NOT NULL DEFAULT 0');
  addColumn('users', 'code', 'TEXT');
  addColumn('workouts', 'focus', "TEXT NOT NULL DEFAULT ''");
  addColumn('classes', 'photo', "TEXT NOT NULL DEFAULT ''");
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_users_code ON users(code)');
  // مزايا يناير: التجميد، أوقات الرجال والسيدات، هات صاحبك، طلبات التجديد، متابعة الغياب
  addColumn('gyms', 'freeze_max', 'INTEGER NOT NULL DEFAULT 30');
  addColumn('gyms', 'risk_days', 'INTEGER NOT NULL DEFAULT 10');
  addColumn('gyms', 'referral_days', 'INTEGER NOT NULL DEFAULT 7');
  addColumn('users', 'bonus_days', 'INTEGER NOT NULL DEFAULT 0');
  db.exec(`
    CREATE TABLE IF NOT EXISTS freezes (
      id INTEGER PRIMARY KEY, gym_id INTEGER NOT NULL REFERENCES gyms(id),
      member_id INTEGER NOT NULL REFERENCES users(id), subscription_id INTEGER NOT NULL REFERENCES subscriptions(id),
      start_date TEXT NOT NULL, days INTEGER NOT NULL, reason TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL CHECK (status IN ('pending','approved','rejected','cancelled')),
      created_at TEXT NOT NULL DEFAULT (datetime('now')), decided_at TEXT
    );
    CREATE TABLE IF NOT EXISTS gender_hours (
      id INTEGER PRIMARY KEY, gym_id INTEGER NOT NULL REFERENCES gyms(id),
      weekday INTEGER NOT NULL CHECK (weekday BETWEEN 0 AND 6),
      gender TEXT NOT NULL CHECK (gender IN ('ذكر','أنثى')), start TEXT NOT NULL, end TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS invites (
      id INTEGER PRIMARY KEY, gym_id INTEGER NOT NULL REFERENCES gyms(id),
      referrer_id INTEGER NOT NULL REFERENCES users(id), name TEXT NOT NULL, phone TEXT NOT NULL,
      token TEXT NOT NULL UNIQUE, status TEXT NOT NULL DEFAULT 'sent' CHECK (status IN ('sent','visited','joined')),
      visit_day TEXT, joined_member_id INTEGER REFERENCES users(id), reward_days INTEGER, rewarded_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS renew_requests (
      id INTEGER PRIMARY KEY, gym_id INTEGER NOT NULL REFERENCES gyms(id),
      member_id INTEGER NOT NULL REFERENCES users(id), plan_id INTEGER NOT NULL REFERENCES plans(id),
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','done','rejected','cancelled')),
      created_at TEXT NOT NULL DEFAULT (datetime('now')), decided_at TEXT
    );
    CREATE TABLE IF NOT EXISTS outreach (
      id INTEGER PRIMARY KEY, gym_id INTEGER NOT NULL REFERENCES gyms(id),
      member_id INTEGER NOT NULL REFERENCES users(id), day TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_freeze_member ON freezes(member_id, status);
    CREATE INDEX IF NOT EXISTS idx_hours_gym ON gender_hours(gym_id, gender, weekday);
    CREATE INDEX IF NOT EXISTS idx_inv_gym ON invites(gym_id, status);
    CREATE INDEX IF NOT EXISTS idx_renew_gym ON renew_requests(gym_id, status);
  `);
  // الدفعة الكبيرة: متجر، مصروفات، تدريب شخصي، أكواد خصم، عملاء محتملين، تنبيهات، تحديات،
  // قائمة انتظار الحصص، قياسات InBody، قوالب تمارين، عقد إلكتروني، سجل العمليات
  addColumn('payments', 'kind', "TEXT NOT NULL DEFAULT 'sub'");
  addColumn('subscriptions', 'discount', 'REAL NOT NULL DEFAULT 0');
  addColumn('subscriptions', 'code', "TEXT NOT NULL DEFAULT ''");
  addColumn('renew_requests', 'code', "TEXT NOT NULL DEFAULT ''");
  addColumn('progress', 'muscle', 'REAL');
  addColumn('progress', 'water', 'REAL');
  addColumn('progress', 'visceral', 'REAL');
  addColumn('progress', 'waist', 'REAL');
  addColumn('gyms', 'contract', "TEXT NOT NULL DEFAULT ''");
  addColumn('users', 'signed_at', 'TEXT');
  addColumn('users', 'signature', 'BLOB');
  db.exec(`
    CREATE TABLE IF NOT EXISTS products (
      id INTEGER PRIMARY KEY, gym_id INTEGER NOT NULL REFERENCES gyms(id), name TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT '', price REAL NOT NULL, cost REAL NOT NULL DEFAULT 0,
      stock INTEGER NOT NULL DEFAULT 0, min_stock INTEGER NOT NULL DEFAULT 5, active INTEGER NOT NULL DEFAULT 1
    );
    CREATE TABLE IF NOT EXISTS sales (
      id INTEGER PRIMARY KEY, gym_id INTEGER NOT NULL REFERENCES gyms(id), member_id INTEGER REFERENCES users(id),
      total REAL NOT NULL, cost REAL NOT NULL DEFAULT 0, method TEXT NOT NULL, day TEXT NOT NULL,
      at TEXT NOT NULL DEFAULT (datetime('now')), by_user INTEGER REFERENCES users(id)
    );
    CREATE TABLE IF NOT EXISTS sale_items (
      id INTEGER PRIMARY KEY, sale_id INTEGER NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
      product_id INTEGER REFERENCES products(id), name TEXT NOT NULL, qty INTEGER NOT NULL, price REAL NOT NULL
    );
    CREATE TABLE IF NOT EXISTS expenses (
      id INTEGER PRIMARY KEY, gym_id INTEGER NOT NULL REFERENCES gyms(id), category TEXT NOT NULL,
      amount REAL NOT NULL, day TEXT NOT NULL, note TEXT NOT NULL DEFAULT ''
    );
    CREATE TABLE IF NOT EXISTS pt_packages (
      id INTEGER PRIMARY KEY, gym_id INTEGER NOT NULL REFERENCES gyms(id), name TEXT NOT NULL,
      sessions INTEGER NOT NULL, price REAL NOT NULL, commission REAL NOT NULL DEFAULT 40, active INTEGER NOT NULL DEFAULT 1
    );
    CREATE TABLE IF NOT EXISTS pt_subs (
      id INTEGER PRIMARY KEY, gym_id INTEGER NOT NULL REFERENCES gyms(id), member_id INTEGER NOT NULL REFERENCES users(id),
      coach_id INTEGER NOT NULL REFERENCES users(id), name TEXT NOT NULL, sessions INTEGER NOT NULL,
      price REAL NOT NULL, commission REAL NOT NULL, created_day TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS pt_sessions (
      id INTEGER PRIMARY KEY, pt_sub_id INTEGER NOT NULL REFERENCES pt_subs(id), day TEXT NOT NULL,
      note TEXT NOT NULL DEFAULT '', at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS codes (
      id INTEGER PRIMARY KEY, gym_id INTEGER NOT NULL REFERENCES gyms(id), code TEXT NOT NULL,
      kind TEXT NOT NULL CHECK (kind IN ('pct','amount')), value REAL NOT NULL, max_uses INTEGER NOT NULL DEFAULT 0,
      used INTEGER NOT NULL DEFAULT 0, expires TEXT, active INTEGER NOT NULL DEFAULT 1, UNIQUE (gym_id, code)
    );
    CREATE TABLE IF NOT EXISTS leads (
      id INTEGER PRIMARY KEY, gym_id INTEGER NOT NULL REFERENCES gyms(id), name TEXT NOT NULL, phone TEXT NOT NULL,
      source TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new','contacted','trial','won','lost')),
      note TEXT NOT NULL DEFAULT '', next_day TEXT, member_id INTEGER REFERENCES users(id),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS notifications (
      id INTEGER PRIMARY KEY, gym_id INTEGER NOT NULL REFERENCES gyms(id), user_id INTEGER NOT NULL REFERENCES users(id),
      icon TEXT NOT NULL DEFAULT 'bell', title TEXT NOT NULL, body TEXT NOT NULL DEFAULT '', link TEXT NOT NULL DEFAULT '',
      key TEXT, read INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS challenges (
      id INTEGER PRIMARY KEY, gym_id INTEGER NOT NULL REFERENCES gyms(id), title TEXT NOT NULL,
      kind TEXT NOT NULL CHECK (kind IN ('checkins','workouts')), target INTEGER NOT NULL,
      start_day TEXT NOT NULL, end_day TEXT NOT NULL, reward TEXT NOT NULL DEFAULT '', photo TEXT NOT NULL DEFAULT ''
    );
    CREATE TABLE IF NOT EXISTS class_waitlist (
      id INTEGER PRIMARY KEY, class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
      member_id INTEGER NOT NULL REFERENCES users(id), UNIQUE (class_id, member_id)
    );
    CREATE TABLE IF NOT EXISTS class_attendance (
      id INTEGER PRIMARY KEY, class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
      member_id INTEGER NOT NULL REFERENCES users(id), day TEXT NOT NULL, UNIQUE (class_id, member_id, day)
    );
    CREATE TABLE IF NOT EXISTS progress_photos (
      id INTEGER PRIMARY KEY, gym_id INTEGER NOT NULL REFERENCES gyms(id), member_id INTEGER NOT NULL REFERENCES users(id),
      day TEXT NOT NULL, photo BLOB NOT NULL
    );
    CREATE TABLE IF NOT EXISTS workout_sessions (
      id INTEGER PRIMARY KEY, gym_id INTEGER NOT NULL REFERENCES gyms(id), member_id INTEGER NOT NULL REFERENCES users(id),
      workout_id INTEGER REFERENCES workouts(id) ON DELETE SET NULL, title TEXT NOT NULL DEFAULT '', day TEXT NOT NULL,
      duration INTEGER NOT NULL DEFAULT 0, volume REAL NOT NULL DEFAULT 0, sets INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS workout_sets (
      id INTEGER PRIMARY KEY, session_id INTEGER NOT NULL REFERENCES workout_sessions(id) ON DELETE CASCADE, member_id INTEGER NOT NULL REFERENCES users(id),
      day TEXT NOT NULL, exercise TEXT NOT NULL, set_no INTEGER NOT NULL, weight REAL NOT NULL DEFAULT 0, reps INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS workout_sets_member ON workout_sets (member_id, exercise);
    CREATE TABLE IF NOT EXISTS workout_templates (
      id INTEGER PRIMARY KEY, gym_id INTEGER NOT NULL REFERENCES gyms(id), coach_id INTEGER REFERENCES users(id),
      title TEXT NOT NULL, focus TEXT NOT NULL DEFAULT '', exercises TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS audit (
      id INTEGER PRIMARY KEY, gym_id INTEGER NOT NULL REFERENCES gyms(id), user_id INTEGER REFERENCES users(id),
      method TEXT NOT NULL, path TEXT NOT NULL, at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_notif_key ON notifications(user_id, key);
    CREATE INDEX IF NOT EXISTS idx_notif_user ON notifications(user_id, read);
    CREATE INDEX IF NOT EXISTS idx_sales_gym ON sales(gym_id, day);
    CREATE INDEX IF NOT EXISTS idx_exp_gym ON expenses(gym_id, day);
    CREATE INDEX IF NOT EXISTS idx_audit_gym ON audit(gym_id, at);
    CREATE INDEX IF NOT EXISTS idx_leads_gym ON leads(gym_id, status);
  `);
  // موظفين الاستقبال، الأجهزة، تقييم المدربين، الإقرار الصحي، أعياد الميلاد، الفاتورة الضريبية
  addColumn('users', 'perm', "TEXT NOT NULL DEFAULT ''");
  addColumn('users', 'birthday', 'TEXT');
  addColumn('users', 'health', "TEXT NOT NULL DEFAULT ''");
  addColumn('gyms', 'vat_number', "TEXT NOT NULL DEFAULT ''");
  addColumn('gyms', 'vat_rate', 'REAL NOT NULL DEFAULT 15');
  addColumn('gyms', 'country', "TEXT NOT NULL DEFAULT 'SA'");
  db.exec(`
    CREATE TABLE IF NOT EXISTS equipment (
      id INTEGER PRIMARY KEY, gym_id INTEGER NOT NULL REFERENCES gyms(id), name TEXT NOT NULL, area TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'ok' CHECK (status IN ('ok','broken','maintenance')),
      last_service TEXT, every_days INTEGER NOT NULL DEFAULT 90, note TEXT NOT NULL DEFAULT '', active INTEGER NOT NULL DEFAULT 1
    );
    CREATE TABLE IF NOT EXISTS equipment_logs (
      id INTEGER PRIMARY KEY, equipment_id INTEGER NOT NULL REFERENCES equipment(id), day TEXT NOT NULL,
      kind TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', cost REAL NOT NULL DEFAULT 0, by_user INTEGER REFERENCES users(id)
    );
    CREATE TABLE IF NOT EXISTS coach_ratings (
      id INTEGER PRIMARY KEY, gym_id INTEGER NOT NULL REFERENCES gyms(id), coach_id INTEGER NOT NULL REFERENCES users(id),
      member_id INTEGER NOT NULL REFERENCES users(id), stars INTEGER NOT NULL CHECK (stars BETWEEN 1 AND 5),
      comment TEXT NOT NULL DEFAULT '', month TEXT NOT NULL, UNIQUE (coach_id, member_id, month)
    );
  `);
  // الأكل: ملف الجسم، يوميات الأكل، النظام الغذائي، المية، الوجبات المفضلة
  // والشات مع المدرب، وروابط فيديو التمارين
  db.exec(`
    CREATE TABLE IF NOT EXISTS body_profiles (
      member_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, gym_id INTEGER NOT NULL REFERENCES gyms(id),
      sex TEXT NOT NULL, age INTEGER NOT NULL, height REAL NOT NULL, weight REAL NOT NULL,
      activity TEXT NOT NULL, goal TEXT NOT NULL, kcal INTEGER NOT NULL, protein INTEGER NOT NULL, carbs INTEGER NOT NULL, fat INTEGER NOT NULL,
      water INTEGER NOT NULL DEFAULT 8, set_by INTEGER, updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS food_logs (
      id INTEGER PRIMARY KEY, gym_id INTEGER NOT NULL REFERENCES gyms(id), member_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      day TEXT NOT NULL, meal TEXT NOT NULL, food_id TEXT NOT NULL, name TEXT NOT NULL, grams REAL NOT NULL,
      kcal REAL NOT NULL, protein REAL NOT NULL, carbs REAL NOT NULL, fat REAL NOT NULL, source TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_food_member ON food_logs(member_id, day);
    CREATE TABLE IF NOT EXISTS meal_plans (
      member_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, gym_id INTEGER NOT NULL REFERENCES gyms(id),
      meals TEXT NOT NULL, by_user INTEGER, note TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS plan_checks (
      member_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, day TEXT NOT NULL, meal TEXT NOT NULL, PRIMARY KEY (member_id, day, meal)
    );
    CREATE TABLE IF NOT EXISTS water_logs (
      member_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, day TEXT NOT NULL, cups INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (member_id, day)
    );
    CREATE TABLE IF NOT EXISTS meal_favs (
      id INTEGER PRIMARY KEY, member_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, name TEXT NOT NULL, items TEXT NOT NULL,
      uses INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS messages (
      id INTEGER PRIMARY KEY, gym_id INTEGER NOT NULL REFERENCES gyms(id), from_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      to_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, body TEXT NOT NULL DEFAULT '', photo BLOB,
      read INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_msg_pair ON messages(from_id, to_id, id);
    CREATE INDEX IF NOT EXISTS idx_msg_to ON messages(to_id, read);
    CREATE TABLE IF NOT EXISTS exercise_videos (
      gym_id INTEGER NOT NULL REFERENCES gyms(id), name TEXT NOT NULL, url TEXT NOT NULL, PRIMARY KEY (gym_id, name)
    );
  `);
  addColumn('gyms', 'youtube', "TEXT NOT NULL DEFAULT ''");
  addColumn('workout_sessions', 'kind', "TEXT NOT NULL DEFAULT ''");
  // v6: الشكاوى، التنبيهات والحملات والعروض، البرامج الجاهزة، العادات اليومية، الموسيقى
  db.exec(`
    CREATE TABLE IF NOT EXISTS complaints (
      id INTEGER PRIMARY KEY, gym_id INTEGER NOT NULL REFERENCES gyms(id), member_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      about TEXT NOT NULL, target_id INTEGER, target_name TEXT NOT NULL DEFAULT '', body TEXT NOT NULL, photo BLOB,
      status TEXT NOT NULL DEFAULT 'new', reply TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT
    );
    CREATE TABLE IF NOT EXISTS offers (
      id INTEGER PRIMARY KEY, gym_id INTEGER NOT NULL REFERENCES gyms(id), kind TEXT NOT NULL DEFAULT 'offer', title TEXT NOT NULL,
      body TEXT NOT NULL DEFAULT '', price REAL, old_price REAL, code TEXT NOT NULL DEFAULT '', photo TEXT NOT NULL DEFAULT '',
      until TEXT, active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS offer_requests (
      id INTEGER PRIMARY KEY, gym_id INTEGER NOT NULL REFERENCES gyms(id), offer_id INTEGER NOT NULL REFERENCES offers(id),
      member_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, status TEXT NOT NULL DEFAULT 'new',
      created_at TEXT NOT NULL DEFAULT (datetime('now')), UNIQUE (offer_id, member_id)
    );
    CREATE TABLE IF NOT EXISTS campaigns (
      id INTEGER PRIMARY KEY, gym_id INTEGER NOT NULL REFERENCES gyms(id), by_user INTEGER NOT NULL REFERENCES users(id),
      title TEXT NOT NULL, body TEXT NOT NULL DEFAULT '', segment TEXT NOT NULL, days INTEGER, offer_id INTEGER,
      send_at TEXT, sent_at TEXT, sent INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS auto_rules (
      gym_id INTEGER NOT NULL REFERENCES gyms(id), key TEXT NOT NULL, on_ INTEGER NOT NULL DEFAULT 1,
      title TEXT NOT NULL, body TEXT NOT NULL DEFAULT '', offer_id INTEGER, PRIMARY KEY (gym_id, key)
    );
    CREATE TABLE IF NOT EXISTS habit_logs (
      member_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, day TEXT NOT NULL, key TEXT NOT NULL, value REAL NOT NULL DEFAULT 1,
      PRIMARY KEY (member_id, day, key)
    );
    CREATE TABLE IF NOT EXISTS program_enroll (
      member_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, program TEXT NOT NULL, start_day TEXT NOT NULL
    );
  `);
  addColumn('messages', 'audio', 'BLOB');
  addColumn('messages', 'audio_ms', 'INTEGER');
  addColumn('notifications', 'cat', "TEXT NOT NULL DEFAULT ''");
  addColumn('notifications', 'campaign_id', 'INTEGER');
  addColumn('users', 'notif_off', "TEXT NOT NULL DEFAULT ''");
  addColumn('users', 'habits', "TEXT NOT NULL DEFAULT ''");
  addColumn('users', 'home', "TEXT NOT NULL DEFAULT ''");
  addColumn('users', 'playlist', "TEXT NOT NULL DEFAULT ''");
  addColumn('gyms', 'playlist', "TEXT NOT NULL DEFAULT ''");
  addColumn('body_profiles', 'style', "TEXT NOT NULL DEFAULT 'balanced'");
  addColumn('workouts', 'program', "TEXT NOT NULL DEFAULT ''");
  // v8: الهوية والتخصيص، الباقات المرنة، تمارين المدرب، الجري، الاستشفاء، الإصابات، القياسات، المجتمع، الفعاليات، النقاط، زميل التمرين، الحجوزات، الضيوف
  db.exec(`
    CREATE TABLE IF NOT EXISTS custom_exercises (
      id INTEGER PRIMARY KEY, gym_id INTEGER NOT NULL REFERENCES gyms(id), by_user INTEGER NOT NULL REFERENCES users(id),
      name TEXT NOT NULL, muscle TEXT NOT NULL DEFAULT 'full', equip TEXT NOT NULL DEFAULT '', steps TEXT NOT NULL DEFAULT '',
      tips TEXT NOT NULL DEFAULT '', video TEXT NOT NULL DEFAULT '', photo BLOB, active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS runs (
      id INTEGER PRIMARY KEY, gym_id INTEGER NOT NULL REFERENCES gyms(id), member_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      day TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'run', meters REAL NOT NULL, secs INTEGER NOT NULL, path TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS recovery (
      member_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, day TEXT NOT NULL,
      soreness INTEGER NOT NULL, energy INTEGER NOT NULL, stress INTEGER NOT NULL, PRIMARY KEY (member_id, day)
    );
    CREATE TABLE IF NOT EXISTS injuries (
      id INTEGER PRIMARY KEY, member_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, area TEXT NOT NULL,
      note TEXT NOT NULL DEFAULT '', since TEXT NOT NULL, healed_at TEXT
    );
    CREATE TABLE IF NOT EXISTS measures (
      id INTEGER PRIMARY KEY, gym_id INTEGER NOT NULL REFERENCES gyms(id), member_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      day TEXT NOT NULL, chest REAL, arm REAL, waist REAL, hips REAL, thigh REAL, calf REAL, neck REAL
    );
    CREATE TABLE IF NOT EXISTS posts (
      id INTEGER PRIMARY KEY, gym_id INTEGER NOT NULL REFERENCES gyms(id), user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      kind TEXT NOT NULL DEFAULT 'post', body TEXT NOT NULL DEFAULT '', photo BLOB, pinned INTEGER NOT NULL DEFAULT 0,
      hidden INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS post_likes (
      post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, PRIMARY KEY (post_id, user_id)
    );
    CREATE TABLE IF NOT EXISTS post_comments (
      id INTEGER PRIMARY KEY, post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      body TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS events (
      id INTEGER PRIMARY KEY, gym_id INTEGER NOT NULL REFERENCES gyms(id), title TEXT NOT NULL, body TEXT NOT NULL DEFAULT '',
      photo TEXT NOT NULL DEFAULT 'group', day TEXT NOT NULL, time TEXT NOT NULL DEFAULT '18:00', place TEXT NOT NULL DEFAULT '',
      cap INTEGER NOT NULL DEFAULT 0, price REAL NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS event_rsvp (
      event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE, member_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL DEFAULT (datetime('now')), PRIMARY KEY (event_id, member_id)
    );
    CREATE TABLE IF NOT EXISTS points (
      id INTEGER PRIMARY KEY, gym_id INTEGER NOT NULL REFERENCES gyms(id), member_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      pts INTEGER NOT NULL, reason TEXT NOT NULL, ref TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now')), UNIQUE (member_id, ref)
    );
    CREATE TABLE IF NOT EXISTS rewards (
      id INTEGER PRIMARY KEY, gym_id INTEGER NOT NULL REFERENCES gyms(id), title TEXT NOT NULL, body TEXT NOT NULL DEFAULT '',
      cost INTEGER NOT NULL, icon TEXT NOT NULL DEFAULT 'gift', stock INTEGER, active INTEGER NOT NULL DEFAULT 1
    );
    CREATE TABLE IF NOT EXISTS redemptions (
      id INTEGER PRIMARY KEY, gym_id INTEGER NOT NULL REFERENCES gyms(id), member_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      reward_id INTEGER NOT NULL REFERENCES rewards(id), title TEXT NOT NULL, cost INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'new',
      code TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS buddy_requests (
      id INTEGER PRIMARY KEY, gym_id INTEGER NOT NULL REFERENCES gyms(id), from_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      to_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, status TEXT NOT NULL DEFAULT 'new',
      created_at TEXT NOT NULL DEFAULT (datetime('now')), UNIQUE (from_id, to_id)
    );
    CREATE TABLE IF NOT EXISTS facilities (
      id INTEGER PRIMARY KEY, gym_id INTEGER NOT NULL REFERENCES gyms(id), name TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'court',
      slot_min INTEGER NOT NULL DEFAULT 60, open TEXT NOT NULL DEFAULT '06:00', close TEXT NOT NULL DEFAULT '23:00',
      cap INTEGER NOT NULL DEFAULT 1, price REAL NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1
    );
    CREATE TABLE IF NOT EXISTS fac_bookings (
      id INTEGER PRIMARY KEY, gym_id INTEGER NOT NULL REFERENCES gyms(id), facility_id INTEGER NOT NULL REFERENCES facilities(id),
      member_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, day TEXT NOT NULL, start TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')), UNIQUE (facility_id, day, start, member_id)
    );
    CREATE TABLE IF NOT EXISTS guest_passes (
      id INTEGER PRIMARY KEY, gym_id INTEGER NOT NULL REFERENCES gyms(id), member_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      guest_name TEXT NOT NULL, guest_phone TEXT NOT NULL DEFAULT '', day TEXT NOT NULL, code TEXT NOT NULL UNIQUE, used_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  addColumn('gyms', 'brand_color', "TEXT NOT NULL DEFAULT ''");
  addColumn('gyms', 'logo', 'BLOB');
  addColumn('gyms', 'logo_v', 'INTEGER NOT NULL DEFAULT 0');
  addColumn('gyms', 'app_name', "TEXT NOT NULL DEFAULT ''");
  addColumn('gyms', 'login_photo', "TEXT NOT NULL DEFAULT 'gym'");
  addColumn('gyms', 'tagline', "TEXT NOT NULL DEFAULT ''");
  addColumn('gyms', 'dash', "TEXT NOT NULL DEFAULT ''");
  addColumn('gyms', 'fields', "TEXT NOT NULL DEFAULT '[]'");
  addColumn('gyms', 'guest_max', 'INTEGER NOT NULL DEFAULT 2');
  addColumn('users', 'prefs', "TEXT NOT NULL DEFAULT ''");
  addColumn('users', 'fields', "TEXT NOT NULL DEFAULT '{}'");
  addColumn('users', 'buddy', "TEXT NOT NULL DEFAULT ''");
  addColumn('plans', 'kind', "TEXT NOT NULL DEFAULT 'time'");
  addColumn('plans', 'visits', 'INTEGER');
  addColumn('plans', 'hours', "TEXT NOT NULL DEFAULT ''");
  addColumn('plans', 'note', "TEXT NOT NULL DEFAULT ''");
  addColumn('subscriptions', 'visits_left', 'INTEGER');
  addColumn('workouts', 'own', 'INTEGER NOT NULL DEFAULT 0');
  return db;
}

module.exports = { open };
