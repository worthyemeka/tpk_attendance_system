<?php
declare(strict_types=1);

function tpk_family_phone(?string $value): ?string {
    $digits = preg_replace('/\D+/', '', (string)$value);
    if (preg_match('/^2340?([789]\d{9})$/', $digits, $parts)) return '0'.$parts[1];
    if (preg_match('/^[789]\d{9}$/', $digits)) return '0'.$digits;
    return preg_match('/^0\d{10}$/', $digits) ? $digits : null;
}

/** A shared number must never silently select a different household. */
function tpk_service_guardian(PDO $db, int $service, string $phone): ?array {
    $query=$db->prepare('SELECT g.id,g.family_id,g.first_name,g.phone,g.secondary_phone
        FROM guardians g JOIN families f ON f.id=g.family_id
        JOIN service_sessions ss ON ss.campus_id=f.campus_id
        WHERE ss.id=? AND f.is_active=1 ORDER BY g.is_primary DESC,g.id');
    $query->execute([$service]);
    $match=null;
    foreach ($query->fetchAll() as $row) {
        if (tpk_family_phone($row['phone'])!==$phone && tpk_family_phone($row['secondary_phone'])!==$phone) continue;
        if ($match && $match['family_id']!==$row['family_id']) return null;
        $match ??= $row;
    }
    return $match;
}
