const sqlite3 = require('sqlite3').verbose();
const path = require('path');

class Database {
  constructor() {
    this.dbPath = path.join(__dirname, '..', 'bot_database.db');
    this.db = null;
  }

  async initialize() {
    return new Promise((resolve, reject) => {
      this.db = new sqlite3.Database(this.dbPath, (err) => {
        if (err) {
          console.error('Error opening database:', err.message);
          reject(err);
        } else {
          this.createTables().then(resolve).catch(reject);
        }
      });
    });
  }

  async createTables() {
    const queries = [
      // Per-server auto-deafen settings
      `CREATE TABLE IF NOT EXISTS auto_deafen_settings (
        guild_id TEXT PRIMARY KEY,
        enabled INTEGER DEFAULT 0,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
      )`,

      // Excluded users (won't be auto-deafened)
      `CREATE TABLE IF NOT EXISTS auto_deafen_excluded_users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        guild_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        reason TEXT,
        added_by TEXT,
        added_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(guild_id, user_id)
      )`,

      // Excluded roles (members with these roles won't be auto-deafened)
      `CREATE TABLE IF NOT EXISTS auto_deafen_excluded_roles (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        guild_id TEXT NOT NULL,
        role_id TEXT NOT NULL,
        reason TEXT,
        added_by TEXT,
        added_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(guild_id, role_id)
      )`,

      // Action logs
      `CREATE TABLE IF NOT EXISTS auto_deafen_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        guild_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        action TEXT NOT NULL, -- 'deafen' | 'undeafen'
        reason TEXT,
        timestamp DATETIME DEFAULT CURRENT_TIMESTAMP
      )`
    ];

    for (const q of queries) {
      await this.run(q);
    }
  }

  run(sql, params = []) {
    return new Promise((resolve, reject) => {
      this.db.run(sql, params, function (err) {
        if (err) return reject(err);
        resolve({ id: this.lastID, changes: this.changes });
      });
    });
  }

  get(sql, params = []) {
    return new Promise((resolve, reject) => {
      this.db.get(sql, params, (err, row) => {
        if (err) return reject(err);
        resolve(row);
      });
    });
  }

  all(sql, params = []) {
    return new Promise((resolve, reject) => {
      this.db.all(sql, params, (err, rows) => {
        if (err) return reject(err);
        resolve(rows);
      });
    });
  }

  // Settings
  async getAutoDeafenSettings(guildId) {
    const sql = 'SELECT * FROM auto_deafen_settings WHERE guild_id = ?';
    return await this.get(sql, [guildId]);
  }

  async setAutoDeafenEnabled(guildId, enabled) {
    const sql = `
      INSERT INTO auto_deafen_settings (guild_id, enabled, updated_at)
      VALUES (?, ?, CURRENT_TIMESTAMP)
      ON CONFLICT(guild_id) DO UPDATE SET
        enabled = excluded.enabled,
        updated_at = CURRENT_TIMESTAMP
    `;
    return await this.run(sql, [guildId, enabled ? 1 : 0]);
  }

  // Excluded users
  async addExcludedUser(guildId, userId, reason = null, addedBy = null) {
    const sql = `
      INSERT INTO auto_deafen_excluded_users (guild_id, user_id, reason, added_by)
      VALUES (?, ?, ?, ?)
    `;
    return await this.run(sql, [guildId, userId, reason, addedBy]);
  }

  async removeExcludedUser(guildId, userId) {
    const sql = 'DELETE FROM auto_deafen_excluded_users WHERE guild_id = ? AND user_id = ?';
    return await this.run(sql, [guildId, userId]);
  }

  async getExcludedUsers(guildId) {
    const sql = 'SELECT * FROM auto_deafen_excluded_users WHERE guild_id = ?';
    return await this.all(sql, [guildId]);
  }

  async isUserExcluded(guildId, userId) {
    const sql = 'SELECT COUNT(*) as count FROM auto_deafen_excluded_users WHERE guild_id = ? AND user_id = ?';
    const r = await this.get(sql, [guildId, userId]);
    return (r && r.count) > 0;
  }

  // Excluded roles
  async addExcludedRole(guildId, roleId, reason = null, addedBy = null) {
    const sql = `
      INSERT INTO auto_deafen_excluded_roles (guild_id, role_id, reason, added_by)
      VALUES (?, ?, ?, ?)
    `;
    return await this.run(sql, [guildId, roleId, reason, addedBy]);
  }

  async removeExcludedRole(guildId, roleId) {
    const sql = 'DELETE FROM auto_deafen_excluded_roles WHERE guild_id = ? AND role_id = ?';
    return await this.run(sql, [guildId, roleId]);
  }

  async getExcludedRoles(guildId) {
    const sql = 'SELECT * FROM auto_deafen_excluded_roles WHERE guild_id = ?';
    return await this.all(sql, [guildId]);
  }

  async hasExcludedRole(guildId, userRoles) {
    if (!userRoles || userRoles.length === 0) return false;
    const placeholders = userRoles.map(() => '?').join(',');
    const sql = `SELECT role_id FROM auto_deafen_excluded_roles WHERE guild_id = ? AND role_id IN (${placeholders})`;
    const rows = await this.all(sql, [guildId, ...userRoles]);
    return rows && rows.length > 0;
  }

  // Logs
  async logAutoDeafenAction(guildId, userId, action, reason = null) {
    const sql = 'INSERT INTO auto_deafen_logs (guild_id, user_id, action, reason) VALUES (?, ?, ?, ?)';
    return await this.run(sql, [guildId, userId, action, reason]);
  }

  async getAutoDeafenLogs(guildId, limit = 100) {
    const sql = 'SELECT * FROM auto_deafen_logs WHERE guild_id = ? ORDER BY timestamp DESC LIMIT ?';
    return await this.all(sql, [guildId, limit]);
  }

  async getAutoDeafenStats(guildId) {
    const sql = `
      SELECT 
        COUNT(CASE WHEN action = 'deafen' THEN 1 END) AS deafen_count,
        COUNT(CASE WHEN action = 'undeafen' THEN 1 END) AS undeafen_count,
        COUNT(*) AS total_actions
      FROM auto_deafen_logs
      WHERE guild_id = ?
    `;
    return await this.get(sql, [guildId]);
  }

  close() {
    return new Promise((resolve, reject) => {
      if (!this.db) return resolve();
      this.db.close((err) => {
        if (err) return reject(err);
        resolve();
      });
    });
  }
}

module.exports = new Database();