USE tpk_attendance_system;

CREATE TABLE campus_transfers (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  entity_type ENUM('CHILD','TEACHER') NOT NULL,
  source_entity_id INT UNSIGNED NOT NULL,
  destination_entity_id INT UNSIGNED NULL,
  source_campus_id INT UNSIGNED NOT NULL,
  destination_campus_id INT UNSIGNED NOT NULL,
  requested_by_staff_user_id INT UNSIGNED NOT NULL,
  request_reason VARCHAR(120) NOT NULL DEFAULT 'CAMPUS_TRANSFER',
  request_notes TEXT NULL,
  status ENUM('PENDING_SOURCE','PENDING_DESTINATION','COMPLETED','DECLINED_SOURCE','DECLINED_DESTINATION') NOT NULL DEFAULT 'PENDING_SOURCE',
  source_decided_by_staff_user_id INT UNSIGNED NULL,
  source_decision_at DATETIME NULL,
  destination_decided_by_staff_user_id INT UNSIGNED NULL,
  destination_decision_at DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  active_entity_key VARCHAR(70) GENERATED ALWAYS AS (CASE WHEN status IN ('PENDING_SOURCE','PENDING_DESTINATION') THEN CONCAT(entity_type,':',source_entity_id) ELSE NULL END) STORED,
  UNIQUE KEY transfer_one_pending_entity (active_entity_key),
  INDEX transfer_source_queue (source_campus_id,status,created_at),
  INDEX transfer_destination_queue (destination_campus_id,status,created_at),
  INDEX transfer_entity (entity_type,source_entity_id,status),
  CONSTRAINT fk_transfer_source_campus FOREIGN KEY (source_campus_id) REFERENCES campuses(id),
  CONSTRAINT fk_transfer_destination_campus FOREIGN KEY (destination_campus_id) REFERENCES campuses(id),
  CONSTRAINT fk_transfer_requester FOREIGN KEY (requested_by_staff_user_id) REFERENCES staff_users(id),
  CONSTRAINT fk_transfer_source_approver FOREIGN KEY (source_decided_by_staff_user_id) REFERENCES staff_users(id) ON DELETE SET NULL,
  CONSTRAINT fk_transfer_destination_approver FOREIGN KEY (destination_decided_by_staff_user_id) REFERENCES staff_users(id) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE campus_transfer_archives (
  transfer_id BIGINT UNSIGNED NOT NULL PRIMARY KEY,
  source_campus_id INT UNSIGNED NOT NULL,
  entity_type ENUM('CHILD','TEACHER') NOT NULL,
  source_entity_id INT UNSIGNED NOT NULL,
  snapshot_json JSON NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX transfer_archive_source (source_campus_id,entity_type,source_entity_id),
  CONSTRAINT fk_transfer_archive_request FOREIGN KEY (transfer_id) REFERENCES campus_transfers(id),
  CONSTRAINT fk_transfer_archive_campus FOREIGN KEY (source_campus_id) REFERENCES campuses(id)
) ENGINE=InnoDB;
