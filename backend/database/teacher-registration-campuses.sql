-- Abuja continues using the existing Mabushi regional campus and its records.
INSERT INTO campuses(name, code, timezone)
SELECT 'TPK Global', 'PETRA-LEKKI', 'Africa/Lagos'
WHERE NOT EXISTS (SELECT 1 FROM campuses WHERE code='PETRA-LEKKI');
