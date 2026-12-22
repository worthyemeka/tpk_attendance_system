-- Grants are provisioned by the operator, never through campus role settings.
CREATE TABLE IF NOT EXISTS staff_workspace_roles (
  staff_user_id INT UNSIGNED PRIMARY KEY,
  is_minister TINYINT(1) NOT NULL DEFAULT 0,
  global_admin TINYINT(1) NOT NULL DEFAULT 0,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (staff_user_id) REFERENCES staff_users(id) ON DELETE CASCADE
) ENGINE=InnoDB;
