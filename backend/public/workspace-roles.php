<?php
declare(strict_types=1);

const WORKSPACE_CAMPUSES = ['PETRA-LEKKI', 'PETRA-MABUSHI'];

/** Small, operator-managed list. Titles never confer permissions. */
function workspace_badges(PDO $db): array {
    static $roles = null;
    if ($roles !== null) return $roles;
    try {
        $rows = $db->query('SELECT staff_user_id, is_minister, global_admin FROM staff_workspace_roles');
    } catch (PDOException $e) {
        if ($e->getCode() === '42S02') return []; // Before migration.
        throw $e;
    }
    $roles = [];
    foreach ($rows as $row) {
        $roles[(int)$row['staff_user_id']] = ['minister'=>(bool)$row['is_minister'], 'globalAdmin'=>(bool)$row['global_admin']];
    }
    return $roles;
}

function workspace_role(PDO $db, int $id, string $level): array {
    $role = workspace_badges($db)[$id] ?? ['minister'=>false, 'globalAdmin'=>false];
    $role['globalAdmin'] = $role['globalAdmin'] && $level === 'TPK_SUPER_ADMIN';
    $role['badge'] = $role['minister'] ? 'minister' : ($level === 'TPK_SUPER_ADMIN' ? 'admin' : 'teacher');
    return $role;
}

function workspace_actor(PDO $db, array $actor): array {
    $actor += workspace_role($db, (int)$actor['id'], $actor['access_level']);
    $code = $_SERVER['HTTP_X_TPK_CAMPUS'] ?? '';
    if ($code === '') return $actor;
    if (!$actor['globalAdmin'] || !in_array($code, WORKSPACE_CAMPUSES, true)) {
        api_error('FORBIDDEN','Access to this campus is unavailable.',403);
    }
    $q=$db->prepare('SELECT id FROM campuses WHERE code=?');
    $q->execute([$code]);
    $campus=$q->fetchColumn();
    if (!$campus) api_error('CAMPUS_NOT_FOUND','Campus unavailable.',404);
    $actor['home_campus_id']=$actor['campus_id'];
    $actor['campus_id']=(int)$campus;
    return $actor;
}

function workspace_overview(PDO $db): never {
    $actor=api_actor($db);
    if (!$actor['globalAdmin']) api_error('FORBIDDEN','Global access required.',403);
    header('Cache-Control: private, no-store');
    $summary=$db->prepare("SELECT cp.id,cp.code,
      (SELECT COUNT(*) FROM children ch JOIN families f ON f.id=ch.family_id WHERE f.campus_id=cp.id AND ch.is_active=1) AS children,
      (SELECT COUNT(*) FROM families f WHERE f.campus_id=cp.id) AS families,
      (SELECT COUNT(*) FROM classes c WHERE c.campus_id=cp.id AND c.is_active=1) AS classrooms,
      (SELECT COUNT(*) FROM staff_users s WHERE s.campus_id=cp.id AND s.is_active=1 AND s.account_status='VERIFIED'
       AND s.team_status<>'INACTIVE' AND s.access_level<>'EVENT_VOLUNTEER') AS teachers
      FROM campuses cp WHERE cp.code IN (?,?) ORDER BY cp.code");
    $summary->execute(WORKSPACE_CAMPUSES);
    $campuses=$summary->fetchAll(PDO::FETCH_ASSOC);
    $admins=$db->prepare("SELECT s.id,s.name,p.title,p.profile_image_url AS photo FROM staff_users s
      JOIN teacher_profiles p ON s.id=p.staff_user_id WHERE s.campus_id=? AND s.is_active=1
      AND s.team_status<>'INACTIVE' AND s.access_level='TPK_SUPER_ADMIN' AND s.account_status='VERIFIED' ORDER BY s.name");
    foreach ($campuses as &$campus) {
        $admins->execute([$campus['id']]);
        $campus['admins']=[];
        foreach ($admins as $person) {
            $person+=workspace_role($db,(int)$person['id'],'TPK_SUPER_ADMIN');
            if ($person['minister']) $person['title']='Min.';
            $campus['admins'][]=$person;
        }
        unset($campus['id']);
        foreach (['children','families','teachers','classrooms'] as $key) $campus[$key]=(int)$campus[$key];
    }
    unset($campus);
    api_ok(['campuses'=>$campuses]);
}
