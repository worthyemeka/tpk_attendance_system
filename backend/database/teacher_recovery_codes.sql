CREATE TABLE IF NOT EXISTS teacher_recovery_codes (
  staff_user_id INT UNSIGNED NOT NULL PRIMARY KEY,
  issued_by INT UNSIGNED NOT NULL,
  campus_id INT UNSIGNED NOT NULL,
  recipient_hash CHAR(64) NOT NULL,
  code_hash CHAR(64) NOT NULL,
  attempts TINYINT UNSIGNED NOT NULL DEFAULT 0,
  expires_at DATETIME NOT NULL,
  KEY recovery_expiry(expires_at)
) ENGINE=InnoDB;
