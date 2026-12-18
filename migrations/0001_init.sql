-- 经络：十四正经（十二正经 + 任督）与经外奇穴
CREATE TABLE IF NOT EXISTS meridians (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  short       TEXT NOT NULL,
  color       TEXT NOT NULL,
  yin_yang    TEXT NOT NULL,
  element     TEXT NOT NULL,
  description TEXT NOT NULL,
  flow        TEXT NOT NULL,
  sort_order  INTEGER NOT NULL DEFAULT 0
);

-- 穴位：坐标为前端 SVG 示意人体图（viewBox 0 0 200 420）上的标注位置，非解剖精确定位
CREATE TABLE IF NOT EXISTS acupoints (
  id              TEXT PRIMARY KEY,
  name            TEXT NOT NULL,
  pinyin          TEXT NOT NULL,
  code            TEXT NOT NULL,
  meridian_id     TEXT NOT NULL REFERENCES meridians(id),
  view            TEXT NOT NULL,           -- front | back
  side            TEXT NOT NULL,           -- both | mid（both 由前端镜像成对渲染）
  x               REAL NOT NULL,
  y               REAL NOT NULL,
  location        TEXT NOT NULL,
  indication      TEXT NOT NULL,
  massage         TEXT NOT NULL,
  moxa            TEXT NOT NULL,
  caution         TEXT NOT NULL,
  pregnancy_risk  INTEGER NOT NULL DEFAULT 0,
  common          INTEGER NOT NULL DEFAULT 0,
  tags            TEXT NOT NULL DEFAULT '[]'  -- JSON 数组字符串
);
CREATE INDEX IF NOT EXISTS idx_acupoints_meridian ON acupoints(meridian_id);
CREATE INDEX IF NOT EXISTS idx_acupoints_common ON acupoints(common);

-- 常见病与自我保健方案
CREATE TABLE IF NOT EXISTS conditions (
  id            TEXT PRIMARY KEY,
  name          TEXT NOT NULL,
  category      TEXT NOT NULL,
  summary       TEXT NOT NULL,
  symptoms      TEXT NOT NULL,
  massage_guide TEXT NOT NULL,
  moxa_guide    TEXT NOT NULL,
  caution       TEXT NOT NULL,
  suitable_moxa INTEGER NOT NULL DEFAULT 1,
  sort_order    INTEGER NOT NULL DEFAULT 0
);

-- 病症配穴（多对多，含取穴理由）
CREATE TABLE IF NOT EXISTS condition_points (
  condition_id TEXT NOT NULL REFERENCES conditions(id),
  acupoint_id  TEXT NOT NULL REFERENCES acupoints(id),
  sort_order   INTEGER NOT NULL DEFAULT 0,
  reason       TEXT NOT NULL,
  PRIMARY KEY (condition_id, acupoint_id)
);
CREATE INDEX IF NOT EXISTS idx_cp_acupoint ON condition_points(acupoint_id);

-- 免登录收藏：clientId 由浏览器 localStorage 生成，无需注册
CREATE TABLE IF NOT EXISTS favorites (
  client_id   TEXT NOT NULL,
  acupoint_id TEXT NOT NULL REFERENCES acupoints(id),
  created_at  INTEGER NOT NULL,
  PRIMARY KEY (client_id, acupoint_id)
);

-- 免登录学习进度：小测验最好成绩与已学穴位计数
CREATE TABLE IF NOT EXISTS study_progress (
  client_id  TEXT PRIMARY KEY,
  quiz_best  INTEGER NOT NULL DEFAULT 0,
  learned    INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL
);

-- 站点文案（免责声明等也由 D1 驱动，便于统一维护）
CREATE TABLE IF NOT EXISTS site_meta (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
