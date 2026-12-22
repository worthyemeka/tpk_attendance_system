<?php
declare(strict_types=1);

// Presentation only. The underlying operations retain their own role checks.
function api_module_visibility(PDO $db, string $method): never {
    $actor = api_actor($db, $method === 'PATCH');
    $campus = (int)$actor['campus_id'];
    $modules = ['check-in','pick-up','classrooms','children','guardians','families','team',
        'friendship','events','teacher-check-in','roster','classes','reports','relations',
        'discussions/classrooms','discussions/assembly','discussions/head-of-service','discussions/attendance'];
    $visible = array_fill_keys($modules, true);
    $visible['friendship'] = false;

    if ($method === 'PATCH') {
        $input = api_input();
        $key = $input['module'] ?? null;
        if (!is_string($key) || !isset($visible[$key]) || !is_bool($input['visible'] ?? null)) {
            api_error('INVALID_MODULE', 'Choose a dashboard module and its visibility.', 422);
        }
        $save = $db->prepare('INSERT INTO campus_module_visibility (campus_id,module_key,visible,updated_by)
            VALUES (?,?,?,?) ON DUPLICATE KEY UPDATE visible=VALUES(visible),updated_by=VALUES(updated_by)');
        $save->execute([$campus, $key, (int)$input['visible'], (int)$actor['id']]);
    }
    $rows = $db->prepare('SELECT module_key, visible FROM campus_module_visibility WHERE campus_id=?');
    $rows->execute([$campus]);
    foreach ($rows as $row) {
        if (isset($visible[$row['module_key']])) $visible[$row['module_key']] = (bool)$row['visible'];
    }
    header('Cache-Control: private, no-store');
    api_ok(['hidden' => array_keys($visible, false, true)]);
}
