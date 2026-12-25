USE tpk_attendance_system;

-- Tribe D is the single-year group for children who have turned two.
-- Apply to every campus already configured and keep the migration repeatable.
INSERT INTO classes (campus_id, name, age_label, color, min_age, max_age, display_order, is_active)
SELECT cp.id, 'Tribe D', 'Age 2', '#D7A53A', 2, 2, 1, 1
FROM campuses cp
WHERE NOT EXISTS (
  SELECT 1 FROM classes cl WHERE cl.campus_id=cp.id AND cl.name='Tribe D'
);

UPDATE classes SET age_label='Age 2',min_age=2,max_age=2,display_order=1,is_active=1
WHERE name='Tribe D';
UPDATE classes SET display_order=2 WHERE name='Tribe C';
UPDATE classes SET display_order=3 WHERE name='Tribe B';
UPDATE classes SET display_order=4 WHERE name='Tribe A';
UPDATE classes SET display_order=5 WHERE name='TribePetra Teens';
