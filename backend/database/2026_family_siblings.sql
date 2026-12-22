CREATE TABLE IF NOT EXISTS parent_family_access (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  token_hash CHAR(64) NOT NULL UNIQUE,
  family_id INT UNSIGNED NOT NULL,
  guardian_id INT UNSIGNED NOT NULL,
  expires_at DATETIME NOT NULL,
  used_at DATETIME NULL,
  request_hash CHAR(64) NULL,
  child_id INT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX family_access_expiry (expires_at),
  FOREIGN KEY (family_id) REFERENCES families(id),
  FOREIGN KEY (guardian_id) REFERENCES guardians(id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS public_family_rate_limits (
  rate_key CHAR(64) NOT NULL,
  window_start BIGINT NOT NULL,
  attempts INT UNSIGNED NOT NULL DEFAULT 1,
  PRIMARY KEY (rate_key,window_start)
) ENGINE=InnoDB;
