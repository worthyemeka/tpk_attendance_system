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

/** Global Admins can manage campus Super Admins and grant global workspace access. */
function workspace_admin_control_actor(PDO $db): array {
    $actor=api_actor($db);
    if($actor['access_level']!=='TPK_SUPER_ADMIN'||!($actor['globalAdmin']??false))api_error('FORBIDDEN','Global Admin access is required.',403);
    if(!api_table_exists($db,'staff_workspace_roles'))api_error('ADMIN_CONTROL_UNAVAILABLE','Global role storage is not available yet.',503);
    return $actor;
}

function workspace_admin_control(PDO $db): never {
    workspace_admin_control_actor($db);
    $campus=trim((string)($_GET['campus']??''));
    if($campus!==''&&!in_array($campus,WORKSPACE_CAMPUSES,true))api_error('CAMPUS_NOT_FOUND','Choose one of the configured Petra campuses.',422);
    $codes=$campus!==''?[$campus]:WORKSPACE_CAMPUSES;
    $marks=implode(',',array_fill(0,count($codes),'?'));
    $sql="SELECT s.id,s.email,s.campus_id AS campusId,cp.code AS campusCode,cp.name AS campusName,
      s.access_level AS accessLevel,s.account_status AS accountStatus,s.team_status AS teamStatus,
      s.is_active AS active,p.profile_image_url AS profileImageUrl,
      COALESCE(NULLIF(TRIM(CONCAT(COALESCE(p.title,''),' ',COALESCE(p.first_name,''),' ',COALESCE(p.last_name,''))),''),s.name) AS name,
      COALESCE(wr.global_admin,0) AS globalAdmin,COALESCE(wr.is_minister,0) AS minister
      FROM staff_users s JOIN campuses cp ON cp.id=s.campus_id LEFT JOIN teacher_profiles p ON p.staff_user_id=s.id
      LEFT JOIN staff_workspace_roles wr ON wr.staff_user_id=s.id
      WHERE cp.code IN ($marks) AND s.access_level<>'EVENT_VOLUNTEER'
      ORDER BY cp.name,globalAdmin DESC,s.access_level,s.name";
    $query=$db->prepare($sql);$query->execute($codes);$items=$query->fetchAll();
    foreach($items as &$item){
        $item['id']=(int)$item['id'];$item['campusId']=(int)$item['campusId'];
        $item['active']=(bool)$item['active'];$item['globalAdmin']=(bool)$item['globalAdmin'];$item['minister']=(bool)$item['minister'];
        $item['canManage']=$item['active']&&$item['accountStatus']==='VERIFIED'&&$item['teamStatus']!=='INACTIVE';
    }
    unset($item);
    $campuses=$db->prepare("SELECT id,name,code FROM campuses WHERE code IN ($marks) ORDER BY name,id");$campuses->execute($codes);
    api_ok(['items'=>$items,'campuses'=>$campuses->fetchAll(),'campusFilter'=>$campus]);
}

function workspace_admin_control_update(PDO $db,int $id): never {
    $actor=workspace_admin_control_actor($db);$input=api_input();
    if($id<1)api_error('VALIDATION_ERROR','Choose a staff member.',422);
    $access=(string)($input['accessLevel']??'');$global=(bool)($input['globalAdmin']??false);
    if(!in_array($access,['TPK_ADMIN','TPK_FOLLOW_UP_ADMIN','TPK_SUPER_ADMIN'],true))api_error('VALIDATION_ERROR','Choose a valid campus role.',422);
    if($global)$access='TPK_SUPER_ADMIN';
    if($id===(int)$actor['id'])api_error('FORBIDDEN','Use another Global Admin to change your own access.',403);
    $lookup=$db->prepare('SELECT campus_id FROM staff_users WHERE id=?');$lookup->execute([$id]);$campusId=$lookup->fetchColumn();
    if($campusId===false)api_error('STAFF_NOT_FOUND','This staff account was not found.',404);
    $campusCode=$db->prepare('SELECT code FROM campuses WHERE id=?');$campusCode->execute([(int)$campusId]);$code=(string)$campusCode->fetchColumn();
    if(!in_array($code,WORKSPACE_CAMPUSES,true))api_error('CAMPUS_NOT_FOUND','This staff account is not attached to a configured Petra campus.',409);
    $db->beginTransaction();
    try{
        // Lock both configured campus rows in a consistent order so concurrent
        // role edits cannot remove the final Global Admin across campuses.
        $campusLock=$db->prepare('SELECT id FROM campuses WHERE code IN (?,?) ORDER BY code FOR UPDATE');$campusLock->execute([WORKSPACE_CAMPUSES[0],WORKSPACE_CAMPUSES[1]]);
        $memberQuery=$db->prepare('SELECT access_level AS accessLevel,account_status AS accountStatus,team_status AS teamStatus,is_active AS active FROM staff_users WHERE id=? AND campus_id=? FOR UPDATE');
        $memberQuery->execute([$id,(int)$campusId]);$member=$memberQuery->fetch();
        if(!$member){$db->rollBack();api_error('STAFF_NOT_FOUND','This staff account changed campuses. Refresh and try again.',409);}
        if(!(bool)$member['active']||$member['accountStatus']!=='VERIFIED'||$member['teamStatus']==='INACTIVE'){$db->rollBack();api_error('STAFF_NOT_ELIGIBLE','Only active, verified team members can have campus admin access changed.',409);}
        $roleQuery=$db->prepare('SELECT global_admin AS globalAdmin FROM staff_workspace_roles WHERE staff_user_id=? FOR UPDATE');$roleQuery->execute([$id]);$wasGlobal=(bool)$roleQuery->fetchColumn();
        if($global&&(!(bool)$member['active']||$member['accountStatus']!=='VERIFIED'||$member['teamStatus']==='INACTIVE')){$db->rollBack();api_error('STAFF_NOT_ELIGIBLE','Only an active, verified team member can receive Global Admin access.',409);}
        if($wasGlobal&&!$global){
            $count=$db->prepare("SELECT COUNT(*) FROM staff_users s JOIN staff_workspace_roles wr ON wr.staff_user_id=s.id JOIN campuses cp ON cp.id=s.campus_id WHERE wr.global_admin=1 AND s.access_level='TPK_SUPER_ADMIN' AND s.is_active=1 AND s.account_status='VERIFIED' AND s.team_status<>'INACTIVE' AND cp.code IN (?,?) AND s.id<>?");
            $count->execute([WORKSPACE_CAMPUSES[0],WORKSPACE_CAMPUSES[1],$id]);
            if((int)$count->fetchColumn()<1){$db->rollBack();api_error('LAST_GLOBAL_ADMIN','Keep at least one active Global Admin in the workspace.',409);}
        }
        if($member['accessLevel']==='TPK_SUPER_ADMIN'&&$access!=='TPK_SUPER_ADMIN'){
            $count=$db->prepare("SELECT COUNT(*) FROM staff_users WHERE campus_id=? AND id<>? AND access_level='TPK_SUPER_ADMIN' AND is_active=1 AND account_status='VERIFIED' AND team_status<>'INACTIVE'");
            $count->execute([(int)$campusId,$id]);
            if((int)$count->fetchColumn()<1){$db->rollBack();api_error('LAST_CAMPUS_SUPER_ADMIN','Keep at least one active campus Super Admin.',409);}
        }
        $db->prepare('UPDATE staff_users SET access_level=? WHERE id=? AND campus_id=?')->execute([$access,$id,(int)$campusId]);
        $db->prepare('INSERT INTO staff_workspace_roles(staff_user_id,is_minister,global_admin) VALUES(?,0,?) ON DUPLICATE KEY UPDATE global_admin=VALUES(global_admin)')->execute([$id,$global?1:0]);
        api_audit($db,$actor,'GLOBAL_ADMIN_CONTROL_UPDATED','StaffUser',$id,['campusCode'=>$code,'accessLevel'=>$access,'globalAdmin'=>$global]);
        $db->commit();
    }catch(Throwable $error){if($db->inTransaction())$db->rollBack();throw $error;}
    api_ok(['id'=>$id,'campusCode'=>$code,'accessLevel'=>$access,'globalAdmin'=>$global]);
}
