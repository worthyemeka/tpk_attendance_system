<?php
declare(strict_types=1);

/* REST API v1. Apply database/v1_migration.sql before using these routes. */
require_once dirname(__DIR__) . '/config.php';
require_once __DIR__ . '/workspace-roles.php';
require_once dirname(__DIR__) . '/registration-eligibility.php';
require_once dirname(__DIR__) . '/record-edits.php';
require_once dirname(__DIR__) . '/roster-class-slots.php';
require_once __DIR__ . '/classrooms-context.php';
require_once __DIR__ . '/assembly-context.php';
require_once __DIR__ . '/classroom-interactions.php';
require_once __DIR__ . '/assembly-media.php';
require_once __DIR__ . '/sunday-schedule.php';
require_once __DIR__ . '/admin-registration.php';
require_once __DIR__ . '/curriculum.php';
require_once __DIR__ . '/notification-delivery.php';
require_once __DIR__ . '/teacher-attendance.php';
require_once __DIR__ . '/events.php';
require_once __DIR__ . '/people-privacy.php';
require_once __DIR__ . '/people-access.php';
require_once __DIR__ . '/transfers.php';

function api_ok(mixed $data, int $status = 200, ?array $meta = null): never {
    http_response_code($status); header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store, no-cache, must-revalidate, max-age=0');
    header('Pragma: no-cache');
    header('Access-Control-Allow-Origin: ' . tpk_cors_origin()); header('Vary: Origin');
    header('Access-Control-Allow-Headers: Content-Type, Authorization, X-TPK-User-Id, X-TPK-Campus');
    header('Access-Control-Allow-Methods: GET, POST, PUT, PATCH, DELETE, OPTIONS');
    if(isset($GLOBALS['tpk_response_actor'])&&$GLOBALS['tpk_response_actor']['access_level']!=='TPK_SUPER_ADMIN')$data=api_without_household_addresses($data);
    $payload = ['success' => true, 'data' => $data]; if ($meta) $payload['meta'] = $meta;
    echo json_encode($payload, JSON_UNESCAPED_SLASHES); exit;
}
function api_error(string $code, string $message, int $status = 400): never {
    http_response_code($status); header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store, no-cache, must-revalidate, max-age=0');
    header('Pragma: no-cache');
    header('Access-Control-Allow-Origin: ' . tpk_cors_origin()); header('Vary: Origin');
    echo json_encode(['success' => false, 'error' => ['code' => $code, 'message' => $message]], JSON_UNESCAPED_SLASHES); exit;
}
function api_input(): array { $v = json_decode(file_get_contents('php://input') ?: '{}', true); if (!is_array($v)) api_error('INVALID_JSON', 'Request body must be valid JSON.'); return $v; }
function api_path(): string { return rtrim(parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) ?: '/', '/'); }
function api_method(): string { return strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET'); }
function api_phone(?string $value): ?string { $v = preg_replace('/\D+/', '', (string)$value); if (!$v) return null; if (str_starts_with($v, '234') && strlen($v) === 13) $v = '0' . substr($v, 3); return strlen($v) === 11 && str_starts_with($v, '0') ? $v : null; }
function api_page(): array { $page=max(1,(int)($_GET['page']??1)); $limit=min(100,max(1,(int)($_GET['limit']??25))); return [$page,$limit,($page-1)*$limit]; }
function api_db(): PDO { return db(); }
/* New workspace tables are optional while older campuses are being upgraded.  Read
 * screens must still work with the core attendance schema during that transition. */
function api_table_exists(PDO $db, string $table): bool {
    static $cache=[]; if(array_key_exists($table,$cache))return $cache[$table];
    $s=$db->prepare('SELECT 1 FROM information_schema.tables WHERE table_schema=DATABASE() AND table_name=? LIMIT 1');$s->execute([$table]);
    return $cache[$table]=(bool)$s->fetchColumn();
}
function api_column_exists(PDO $db, string $table, string $column): bool {
    static $cache=[];$key="$table.$column";if(array_key_exists($key,$cache))return $cache[$key];
    $s=$db->prepare('SELECT 1 FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name=? AND column_name=? LIMIT 1');$s->execute([$table,$column]);
    return $cache[$key]=(bool)$s->fetchColumn();
}
function api_actor(PDO $db, bool $super = false): array {
    $authorization = $_SERVER['HTTP_AUTHORIZATION'] ?? '';
    if (!preg_match('/^Bearer\\s+([a-f0-9]{64})$/i', $authorization, $match)) api_error('UNAUTHENTICATED','Sign in is required.',401);
    $s=$db->prepare("SELECT s.id,s.campus_id,s.name,s.email,s.is_active,s.access_level,s.team_status,s.account_status FROM staff_sessions ss JOIN staff_users s ON s.id=ss.staff_user_id WHERE ss.token_hash=? AND ss.revoked_at IS NULL AND ss.expires_at>NOW() LIMIT 1");
    $s->execute([hash('sha256', $match[1])]); $user=$s->fetch();
    if (!$user) api_error('SESSION_EXPIRED','Your sign-in session has expired. Please sign in again.',401);
    if (!(bool)$user['is_active'] || $user['account_status'] !== 'VERIFIED' || $user['team_status'] === 'INACTIVE') api_error('UNAUTHENTICATED','Your account is not active. Please contact a TPK Super Admin.',401);
    $user=workspace_actor($db,$user);
    if ($super && $user['access_level'] !== 'TPK_SUPER_ADMIN') api_error('FORBIDDEN','TPK Super Admin access is required.',403);
    if($user['access_level']==='EVENT_VOLUNTEER'&&!event_volunteer_api_allowed(api_path(),api_method()))api_error('FORBIDDEN','Your account has access only to assigned event responsibilities.',403);
    /* There is no background worker on the PHP VM. On the first authenticated
       request after Sunday’s 2:00 PM cutoff, queue the idempotent absence tasks
       so Follow-Up Leads see them without needing a manual “close service” step. */
    if($user['access_level']!=='EVENT_VOLUNTEER')try { api_queue_post_cutoff_followups($db, (int)$user['campus_id']); } catch (Throwable $e) { error_log('[TPK absence follow-up queue] ' . $e->getMessage()); }
    $GLOBALS['tpk_response_actor']=$user;
    return $user;
}
function api_is_followup_lead(array $actor): bool {
    return in_array((string)$actor['access_level'], ['TPK_SUPER_ADMIN','TPK_FOLLOW_UP_ADMIN'], true);
}
function api_audit(PDO $db, array $actor, string $action, string $entity, int $id, array $meta=[]): void {
    audit($db,(int)$actor['campus_id'],$action,$entity,$id,$meta);
}
function api_permitted_class_ids(PDO $db, array $actor): ?array {
    if ($actor['access_level'] === 'TPK_SUPER_ADMIN') return null;
    $ids=[];
    if(api_table_exists($db,'roster_assignments')){$s=$db->prepare("SELECT DISTINCT class_id FROM roster_assignments WHERE user_id=? AND class_id IS NOT NULL AND assignment_date >= DATE_SUB(CURDATE(), INTERVAL 7 DAY) AND assignment_date <= DATE_ADD(CURDATE(), INTERVAL 30 DAY) AND status NOT IN ('CANCELLED','REPLACED')"); $s->execute([$actor['id']]);foreach($s->fetchAll() as $row) $ids[]=(int)$row['class_id'];}
    if (!$ids && api_table_exists($db,'staff_class_assignments')) { $s=$db->prepare('SELECT class_id FROM staff_class_assignments WHERE staff_user_id=? AND is_active=1'); $s->execute([$actor['id']]); foreach($s->fetchAll() as $row) $ids[]=(int)$row['class_id']; }
    return array_values(array_unique($ids));
}
function api_child_select(): string { return 'c.id,c.family_id AS familyId,c.first_name AS firstName,c.last_name AS lastName,c.date_of_birth AS dateOfBirth,c.gender,c.school_grade AS schoolGrade,c.class_id AS classId,COALESCE(c.joined_at,DATE(f.created_at)) AS joinedAt,c.is_active AS active,c.class_assignment_required AS classAssignmentRequired,c.is_first_visit AS isFirstVisit,cl.name AS className'; }
function api_child_age(?string $birthDate): ?int { if (!$birthDate) return null; try { return (new DateTimeImmutable($birthDate))->diff(new DateTimeImmutable('today'))->y; } catch (Throwable) { return null; } }
function api_child_profile_fields(array $child): array {
    $missing=[];
    if(empty($child['dateOfBirth']))$missing[]='Date of Birth';
    if(empty($child['gender']))$missing[]='Gender';
    if(empty($child['classId']))$missing[]='Class';
    if(empty($child['guardianId']))$missing[]='Primary Guardian';
    if(empty($child['guardianPhone']))$missing[]='Guardian Phone Number';
    return $missing;
}
function api_children_summary(PDO $db): never {
    $actor=api_actor($db);$allowed=null;$where=['f.campus_id=?'];$params=[$actor['campus_id']];
    if($allowed!==null){if(!$allowed)api_ok(['registeredChildren'=>0,'active'=>0,'presentThisSunday'=>0,'male'=>0,'female'=>0,'currentSundayDate'=>null]);$where[]='c.class_id IN ('.implode(',',array_fill(0,count($allowed),'?')).')';$params=array_merge($params,$allowed);}
    $filter=' WHERE '.implode(' AND ',$where);
    $sql="SELECT COUNT(*) AS registeredChildren,SUM(c.is_active=1) AS active,SUM(c.gender='MALE') AS male,SUM(c.gender='FEMALE') AS female FROM children c JOIN families f ON f.id=c.family_id$filter";
    $s=$db->prepare($sql);$s->execute($params);$row=$s->fetch()?:[];$registered=(int)($row['registeredChildren']??0);$currentSunday=api_latest_completed_sunday($db,(int)$actor['campus_id']);$present=0;if($currentSunday){$presence=$db->prepare("SELECT COUNT(DISTINCT a.child_id) FROM attendance a JOIN service_sessions ss ON ss.id=a.service_session_id JOIN children c ON c.id=a.child_id JOIN families f ON f.id=c.family_id WHERE f.campus_id=? AND ss.service_date=? AND a.status IN ('CHECKED_IN','PICKUP_REQUESTED','PICKED_UP')");$presence->execute([$actor['campus_id'],$currentSunday]);$present=(int)$presence->fetchColumn();}api_ok(['registeredChildren'=>$registered,'active'=>(int)($row['active']??0),'presentThisSunday'=>$present,'male'=>(int)($row['male']??0),'female'=>(int)($row['female']??0),'currentSundayDate'=>$currentSunday]);
}
function api_children_attendance_report(PDO $db): never {
    $actor=api_actor($db);
    $requested=trim((string)($_GET['date']??''));
    if($requested!==''&&!preg_match('/^\d{4}-\d{2}-\d{2}$/',$requested))api_error('VALIDATION_ERROR','Choose a valid attendance date.',422);
    $serviceDate=$requested!==''?$requested:api_latest_completed_sunday($db,(int)$actor['campus_id']);
    $service=null;
    if($serviceDate){
        $session=$db->prepare("SELECT MIN(id) AS id,MIN(name) AS name,MIN(service_type) AS serviceType,service_date AS serviceDate FROM service_sessions WHERE campus_id=? AND service_date=? AND service_type IS NOT NULL GROUP BY service_date");
        $session->execute([(int)$actor['campus_id'],$serviceDate]);$service=$session->fetch()?:null;
    }
    $presentIds=[];
    if($serviceDate){
        $presence=$db->prepare("SELECT DISTINCT a.child_id FROM attendance a JOIN service_sessions ss ON ss.id=a.service_session_id WHERE ss.campus_id=? AND ss.service_date=? AND a.status IN ('CHECKED_IN','PICKUP_REQUESTED','PICKED_UP')");
        $presence->execute([(int)$actor['campus_id'],$serviceDate]);
        foreach($presence->fetchAll() as $row)$presentIds[(int)$row['child_id']]=true;
    }
    $where=['f.campus_id=?','c.is_active=1'];$params=[(int)$actor['campus_id']];
    if($serviceDate){$where[]='(c.joined_at IS NULL OR c.joined_at<=?)';$params[]=$serviceDate;}
    $sql="SELECT c.id,c.first_name AS firstName,c.last_name AS lastName,c.class_id AS classId,cl.name AS className,COALESCE(NULLIF(TRIM(CONCAT_WS(' ',pg.first_name,pg.last_name)),''),'Not recorded') AS guardianName FROM children c JOIN families f ON f.id=c.family_id LEFT JOIN classes cl ON cl.id=c.class_id LEFT JOIN child_guardians pcg ON pcg.child_id=c.id AND pcg.is_primary=1 LEFT JOIN guardians pg ON pg.id=pcg.guardian_id WHERE ".implode(' AND ',$where)." ORDER BY COALESCE(cl.display_order,9999),cl.name,c.last_name,c.first_name";
    $rows=$db->prepare($sql);$rows->execute($params);$children=[];$present=[];$absent=[];
    foreach($rows->fetchAll() as $row){$child=['id'=>(int)$row['id'],'firstName'=>$row['firstName'],'lastName'=>$row['lastName'],'classId'=>$row['classId']!==null?(int)$row['classId']:null,'className'=>$row['className']?:'Unassigned','guardianName'=>$row['guardianName'],'status'=>isset($presentIds[(int)$row['id']])?'PRESENT':'ABSENT'];$children[]=$child;if($child['status']==='PRESENT')$present[]=$child;else$absent[]=$child;}
    $classRows=$db->prepare('SELECT id,name FROM classes WHERE campus_id=? ORDER BY display_order,name');$classRows->execute([(int)$actor['campus_id']]);$classes=[];
    foreach($classRows->fetchAll() as $class){$key=(string)(int)$class['id'];$classKeys[$key]=true;$classes[$key]=['id'=>(int)$class['id'],'name'=>$class['name'],'registered'=>0,'present'=>0,'absent'=>0,'presentChildren'=>[],'absentChildren'=>[]];}
    $classes['unassigned']=['id'=>null,'name'=>'Unassigned','registered'=>0,'present'=>0,'absent'=>0,'presentChildren'=>[],'absentChildren'=>[]];
    foreach($children as $child){$key=$child['classId']!==null?(string)$child['classId']:'unassigned';if(!isset($classes[$key]))$classes[$key]=['id'=>$child['classId'],'name'=>$child['className'],'registered'=>0,'present'=>0,'absent'=>0,'presentChildren'=>[],'absentChildren'=>[]];$classes[$key]['registered']++;if($child['status']==='PRESENT'){$classes[$key]['present']++;$classes[$key]['presentChildren'][]=$child;}else{$classes[$key]['absent']++;$classes[$key]['absentChildren'][]=$child;}}
    if(!$classes['unassigned']['registered'])unset($classes['unassigned']);
    api_ok(['serviceDate'=>$serviceDate,'serviceSession'=>$service?:null,'summary'=>['registered'=>count($children),'present'=>count($present),'absent'=>count($absent)],'present'=>$present,'absent'=>$absent,'classes'=>array_values($classes)]);
}
function api_directory_month(): array {
    $month=trim((string)($_GET['month']??''));
    if (!preg_match('/^\d{4}-\d{2}$/',$month)) $month=(new DateTimeImmutable('now',new DateTimeZone('Africa/Lagos')))->format('Y-m');
    $start=DateTimeImmutable::createFromFormat('!Y-m',$month,new DateTimeZone('Africa/Lagos'));
    if(!$start) $start=new DateTimeImmutable('first day of this month',new DateTimeZone('Africa/Lagos'));
    return [$start->format('Y-m'),$start->format('Y-m-01'),$start->modify('+1 month')->format('Y-m-01')];
}
function api_directory_attendance(PDO $db,array $childIds,string $start,string $end): array {
    if(!$childIds) return [[],[]];
    $marks=implode(',',array_fill(0,count($childIds),'?'));
    $sessions=$db->prepare("SELECT DISTINCT ss.service_date FROM service_sessions ss WHERE ss.service_date>=? AND ss.service_date<? ORDER BY ss.service_date DESC LIMIT 5");
    $sessions->execute([$start,$end]);$dates=array_column($sessions->fetchAll(),'service_date');
    $present=$db->prepare("SELECT a.child_id,ss.service_date FROM attendance a JOIN service_sessions ss ON ss.id=a.service_session_id WHERE a.child_id IN ($marks) AND ss.service_date>=? AND ss.service_date<? AND a.status IN ('CHECKED_IN','PICKUP_REQUESTED','PICKED_UP') GROUP BY a.child_id,ss.service_date");
    $present->execute(array_merge($childIds,[$start,$end]));$map=[];
    foreach($present->fetchAll() as $row)$map[(int)$row['child_id']][(string)$row['service_date']]=true;
    return [$dates,$map];
}
function api_latest_completed_sunday(PDO $db,int $campusId): ?string {
    $s=$db->prepare("SELECT MAX(service_date) FROM service_sessions WHERE campus_id=? AND service_type IS NOT NULL AND service_date<=CURDATE()");
    $s->execute([$campusId]);$date=$s->fetchColumn();return $date?:null;
}
function api_sunday_presence(PDO $db,array $childIds,?string $serviceDate): array {
    if(!$childIds||!$serviceDate)return [];
    $marks=implode(',',array_fill(0,count($childIds),'?'));
    $s=$db->prepare("SELECT DISTINCT a.child_id FROM attendance a JOIN service_sessions ss ON ss.id=a.service_session_id WHERE a.child_id IN ($marks) AND ss.service_date=? AND a.status IN ('CHECKED_IN','PICKUP_REQUESTED','PICKED_UP')");
    $s->execute(array_merge($childIds,[$serviceDate]));$present=[];
    foreach($s->fetchAll() as $row)$present[(int)$row['child_id']]=true;
    return $present;
}
function api_child_allowed(PDO $db, array $actor, int $id, bool $sharedView = false): array {
    $s=$db->prepare('SELECT '.api_child_select().' FROM children c JOIN families f ON f.id=c.family_id LEFT JOIN classes cl ON cl.id=c.class_id WHERE c.id=? AND f.campus_id=? LIMIT 1'); $s->execute([$id,$actor['campus_id']]); $child=$s->fetch();
    if (!$child) api_error('CHILD_NOT_FOUND','Child not found.',404);
    $allowed=$sharedView?null:api_permitted_class_ids($db,$actor); if ($allowed !== null && (!in_array((int)$child['classId'],$allowed,true))) api_error('FORBIDDEN','This child is outside your assigned classes.',403);
    return $child;
}
function api_list_campuses(PDO $db): never {
    $actor=api_actor($db);
    $query=$db->prepare('SELECT id,name,code,timezone FROM campuses WHERE id=?');
    $query->execute([$actor['campus_id']]);
    api_ok($query->fetchAll());
}
function api_campus(PDO $db, int $id): never {
    $actor=api_actor($db,api_method()==='PATCH');
    if ($id!==(int)$actor['campus_id']) api_error('CAMPUS_NOT_FOUND','Campus not found.',404);
    if (api_method()==='GET') { $s=$db->prepare('SELECT id,name,code,timezone FROM campuses WHERE id=?'); $s->execute([$id]); $row=$s->fetch(); if(!$row) api_error('CAMPUS_NOT_FOUND','Campus not found.',404); api_ok($row); }
    $v=api_input(); $allowed=array_intersect_key($v,array_flip(['name','timezone'])); if(!$allowed) api_error('VALIDATION_ERROR','No editable campus fields were supplied.',422);
    $set=[];$params=[]; foreach($allowed as $key=>$value){$set[]="$key=?";$params[]=$value;} $params[]=$id; $db->prepare('UPDATE campuses SET '.implode(',',$set).' WHERE id=?')->execute($params); api_audit($db,$actor,'CAMPUS_UPDATED','Campus',$id,$allowed); api_ok(['id'=>$id,'updated'=>true]);
}
function api_list_classes(PDO $db): never {
    $actor=api_actor($db); $allowed=null; $where=['c.is_active=1','c.campus_id=?'];$campusId=(int)$actor['campus_id'];
    if(isset($_GET['campusId'])){
        $requested=(int)$_GET['campusId'];
        if($requested<1)api_error('VALIDATION_ERROR','Choose a valid campus.',422);
        if($requested!==$campusId&&$actor['access_level']!=='TPK_SUPER_ADMIN')api_error('FORBIDDEN','Only a TPK Super Admin can load classes for another campus.',403);
        $campusId=$requested;
    }
    $params=[$campusId];
    if($allowed!==null){if(!$allowed)api_ok([]);$where[]='c.id IN ('.implode(',',array_fill(0,count($allowed),'?')).')';$params=array_merge($params,$allowed);}
    $s=$db->prepare('SELECT c.id,c.campus_id AS campusId,c.name,c.min_age AS minAge,c.max_age AS maxAge,c.age_label AS ageLabel,c.display_order AS displayOrder,c.is_active AS active FROM classes c WHERE '.implode(' AND ',$where).' ORDER BY c.display_order,c.name');$s->execute($params);api_ok($s->fetchAll());
}
function api_class(PDO $db,int $id): never {
    $actor=api_actor($db,api_method()!=='GET');
    $owned=$db->prepare('SELECT 1 FROM classes WHERE id=? AND campus_id=?');
    $owned->execute([$id,$actor['campus_id']]);
    if (!$owned->fetchColumn()) api_error('CLASS_NOT_FOUND','Record not found.',404);
     if(api_method()==='GET'){ $s=$db->prepare('SELECT id,campus_id AS campusId,name,min_age AS minAge,max_age AS maxAge,age_label AS ageLabel,display_order AS displayOrder,is_active AS active FROM classes WHERE id=? AND campus_id=?');$s->execute([$id,$actor['campus_id']]);$row=$s->fetch();if(!$row)api_error('CLASS_NOT_FOUND','Class not found.',404);api_ok($row); }
    $v=api_input();$allowed=array_intersect_key($v,array_flip(['name','minAge','maxAge','ageLabel','displayOrder','active']));if(!$allowed)api_error('VALIDATION_ERROR','No editable class fields were supplied.',422);$map=['minAge'=>'min_age','maxAge'=>'max_age','ageLabel'=>'age_label','displayOrder'=>'display_order','active'=>'is_active'];$sets=[];$params=[];foreach($allowed as $k=>$value){$sets[]=($map[$k]??$k).'=?';$params[]=$value;}$params[]=$id;$params[]=$actor['campus_id'];$db->prepare('UPDATE classes SET '.implode(',',$sets).' WHERE id=? AND campus_id=?')->execute($params);api_audit($db,$actor,'CLASS_UPDATED','Class',$id,$allowed);api_ok(['id'=>$id,'updated'=>true]);
}
function api_classroom_service(PDO $db,array $actor): ?array {
    $id=(int)($_GET['serviceSessionId']??0);$sql='SELECT id,name,service_type AS serviceType,service_date AS serviceDate,starts_at AS startsAt FROM service_sessions WHERE campus_id=?'.($id?' AND id=?':' AND service_type IS NOT NULL').' ORDER BY service_date DESC,starts_at DESC LIMIT 1';$s=$db->prepare($sql);$s->execute($id?[(int)$actor['campus_id'],$id]:[(int)$actor['campus_id']]);$row=$s->fetch();if($id&&!$row)api_error('SERVICE_SESSION_NOT_FOUND','This service is not available for your campus.',404);return $row?:null;
}
function api_classroom_allowed(PDO $db,array $actor,int $classId,bool $sharedView = false): array {
    $allowed=$sharedView?null:api_permitted_class_ids($db,$actor);if($allowed!==null&&!in_array($classId,$allowed,true))api_error('FORBIDDEN','This classroom is outside your permitted assignments.',403);$s=$db->prepare('SELECT id,campus_id AS campusId,name,age_label AS ageLabel,min_age AS minAge,max_age AS maxAge,is_active AS active FROM classes WHERE id=? AND campus_id=?');$s->execute([$classId,(int)$actor['campus_id']]);$class=$s->fetch();if(!$class)api_error('CLASS_NOT_FOUND','This classroom was not found.',404);return $class;
}
function api_can_manage_classroom(PDO $db,array $actor,int $classId,?int $sessionId): bool {
    if($actor['access_level']==='TPK_SUPER_ADMIN')return true;if(api_table_exists($db,'roster_assignments')){$s=$db->prepare('SELECT 1 FROM roster_assignments WHERE user_id=? AND class_id=? AND status NOT IN (\'CANCELLED\',\'REPLACED\')'.($sessionId?' AND service_session_id=?':'').' LIMIT 1');$s->execute($sessionId?[(int)$actor['id'],$classId,$sessionId]:[(int)$actor['id'],$classId]);if($s->fetchColumn())return true;}if(!api_table_exists($db,'staff_class_assignments'))return false;$s=$db->prepare('SELECT 1 FROM staff_class_assignments WHERE staff_user_id=? AND class_id=? AND is_active=1 LIMIT 1');$s->execute([(int)$actor['id'],$classId]);return(bool)$s->fetchColumn();
}
function api_classroom_teachers(PDO $db,int $classId,?array $service): array {
    $sessionId=(int)($service['id']??0);
    $serviceDate=(string)($service['serviceDate']??'');
    $serviceType=(string)($service['serviceType']??'');
    if(api_table_exists($db,'roster_assignments')&&api_table_exists($db,'duty_types')){
        // Prefer the precise selected session. Older data can contain duplicate
        // sessions for one Sunday, so fall back to the same date and service type.
        /* First Service may use a general team rather than one class teacher
           per room. That team genuinely serves each classroom, so surface it
           alongside any class-specific roster assignment. */
        $sql="SELECT MIN(ra.id) AS assignmentId,ra.user_id AS userId,MAX(ra.status) AS status,MAX(ra.confirmed_at) AS confirmedAt,MIN(dt.name) AS dutyName,COALESCE(NULLIF(TRIM(CONCAT(COALESCE(p.title,''),' ',COALESCE(p.first_name,''),' ',COALESCE(p.last_name,''))),''),u.name) AS name,p.profile_image_url AS profileImageUrl,p.whatsapp_number AS whatsappNumber,p.mobile_number AS mobileNumber FROM roster_assignments ra JOIN duty_types dt ON dt.id=ra.duty_type_id JOIN staff_users u ON u.id=ra.user_id LEFT JOIN teacher_profiles p ON p.staff_user_id=u.id LEFT JOIN service_sessions ss ON ss.id=ra.service_session_id WHERE (ra.class_id=? OR (?='FIRST_SERVICE' AND dt.code='FIRST_SERVICE_TEAM')) AND ra.status NOT IN ('CANCELLED','REPLACED') AND (ra.service_session_id=? OR (?<>'' AND ra.assignment_date=? AND ss.service_type=?)) GROUP BY ra.user_id,u.name,p.title,p.first_name,p.last_name,p.profile_image_url,p.whatsapp_number,p.mobile_number ORDER BY MAX(ra.status)='PRESENT' DESC,MIN(ra.id)";
        $s=$db->prepare($sql);$s->execute([$classId,$serviceType,$sessionId,$serviceDate,$serviceDate,$serviceType]);$rostered=$s->fetchAll();
        if($rostered)return $rostered;
    }
    // A current class assignment is the intentional fallback when a roster has
    // not yet been published for the selected service.
    if(!api_table_exists($db,'staff_class_assignments'))return [];
    $s=$db->prepare("SELECT NULL AS assignmentId,sca.staff_user_id AS userId,'ASSIGNED' AS status,NULL AS confirmedAt,'Class teacher' AS dutyName,COALESCE(NULLIF(TRIM(CONCAT(COALESCE(p.title,''),' ',COALESCE(p.first_name,''),' ',COALESCE(p.last_name,''))),''),u.name) AS name,p.profile_image_url AS profileImageUrl,p.whatsapp_number AS whatsappNumber,p.mobile_number AS mobileNumber FROM staff_class_assignments sca JOIN staff_users u ON u.id=sca.staff_user_id LEFT JOIN teacher_profiles p ON p.staff_user_id=u.id WHERE sca.class_id=? AND sca.is_active=1 AND u.is_active=1 ORDER BY u.name");$s->execute([$classId]);return $s->fetchAll();
}
function api_classrooms(PDO $db): never {
    $actor=api_actor($db);$service=api_classroom_service($db,$actor);$sessionId=(int)($service['id']??0);$allowed=null;$where=['c.campus_id=?','c.is_active=1'];$params=[(int)$actor['campus_id']];if($allowed!==null){if(!$allowed)api_ok(['serviceSession'=>$service,'summary'=>['activeClasses'=>0,'checkedIn'=>0,'teachersAssigned'=>0],'items'=>[]]);$where[]='c.id IN ('.implode(',',array_fill(0,count($allowed),'?')).')';$params=array_merge($params,$allowed);}if(($classId=(int)($_GET['classId']??0))>0){$where[]='c.id=?';$params[]=$classId;}if(($q=trim((string)($_GET['search']??'')))!==''){$where[]='(c.name LIKE ? OR EXISTS(SELECT 1 FROM children sc WHERE sc.class_id=c.id AND CONCAT(sc.first_name,\' \',sc.last_name) LIKE ?) OR EXISTS(SELECT 1 FROM roster_assignments sra JOIN staff_users su ON su.id=sra.user_id WHERE (sra.class_id=c.id OR (?=\'FIRST_SERVICE\' AND sra.class_id IS NULL)) AND sra.service_session_id=? AND su.name LIKE ?))';$params=array_merge($params,["%$q%","%$q%",$service['serviceType']??'', $sessionId,"%$q%"]);}
    $s=$db->prepare('SELECT c.id,c.name,c.age_label AS ageLabel,c.min_age AS minAge,c.max_age AS maxAge,COUNT(ch.id) AS registered FROM classes c LEFT JOIN children ch ON ch.class_id=c.id AND ch.is_active=1 WHERE '.implode(' AND ',$where).' GROUP BY c.id,c.name,c.age_label,c.min_age,c.max_age ORDER BY c.display_order,c.name');$s->execute($params);$items=[];$checked=0;$teachers=0;foreach($s->fetchAll() as $row){$classId=(int)$row['id'];$registered=(int)$row['registered'];$present=0;if($sessionId){$a=$db->prepare("SELECT COUNT(*) FROM attendance WHERE service_session_id=? AND class_id=? AND status IN ('CHECKED_IN','PICKUP_REQUESTED','PICKED_UP')");$a->execute([$sessionId,$classId]);$present=(int)$a->fetchColumn();}$row['registered']=$registered;$row['present']=$present;$row['absent']=$service?max(0,$registered-$present):0;$row['attendancePercentage']=$registered?(int)round($present/$registered*100):0;$row['teachers']=api_classroom_teachers($db,$classId,$service);$row['teacherCount']=count($row['teachers']);$row['status']=$row['teacherCount']?'ASSIGNED':'NO_TEACHER_ASSIGNED';$items[]=$row;$checked+=$present;$teachers+=$row['teacherCount'];}
    if(($status=trim((string)($_GET['status']??'')))!=='')$items=array_values(array_filter($items,fn($row)=>$row['status']===$status));api_ok(['serviceSession'=>$service,'summary'=>['activeClasses'=>count($items),'checkedIn'=>$checked,'teachersAssigned'=>$teachers],'items'=>$items]);
}
function api_classroom_monthly_attendance(PDO $db,array $actor,?array $service,string $start,string $end): array {
    $query=$db->prepare("SELECT id,name,service_date AS serviceDate FROM service_sessions WHERE campus_id=? AND (service_type=? OR id=?) AND service_date>=? AND service_date<? AND service_date<=CURDATE() ORDER BY service_date,starts_at,id");
    $query->execute([(int)$actor['campus_id'],$service['serviceType']??'SECOND_SERVICE',(int)($service['id']??0),$start,$end]);
    $sessions=$query->fetchAll();$bySession=[];$byDate=[];
    foreach($sessions as &$week){$week['id']=(int)$week['id'];$bySession[(string)$week['id']]=[];}unset($week);
    if($sessions){
        $ids=array_column($sessions,'id');
        $attendance=$db->prepare("SELECT service_session_id,child_id FROM attendance WHERE service_session_id IN (".implode(',',array_fill(0,count($ids),'?')).") AND status IN ('CHECKED_IN','PICKUP_REQUESTED','PICKED_UP')");
        $attendance->execute($ids);
        foreach($attendance->fetchAll() as $record)$bySession[(string)(int)$record['service_session_id']][]=(int)$record['child_id'];
        foreach($sessions as $week){$date=(string)$week['serviceDate'];$byDate[$date]=array_values(array_unique(array_merge($byDate[$date]??[],$bySession[(string)$week['id']])));}
    }
    return ['sessions'=>$sessions,'presentByDate'=>$byDate,'presentBySession'=>$bySession];
}
function api_classroom_detail(PDO $db,int $classId): never {
    if(!api_table_exists($db,'classroom_notes')||!api_table_exists($db,'roster_assignments')||!api_table_exists($db,'duty_types')){
        $actor=api_actor($db);$class=api_classroom_allowed($db,$actor,$classId,true);$service=api_classroom_service($db,$actor);$sessionId=(int)($service['id']??0);$children=$db->prepare("SELECT c.id,c.first_name AS firstName,c.last_name AS lastName,c.date_of_birth AS dateOfBirth,DATE(f.created_at) AS joinedAt,TRIM(CONCAT(COALESCE(g.first_name,''),' ',COALESCE(g.last_name,''))) AS guardianName,g.id AS guardianId,g.phone AS guardianPhone,CASE WHEN a.id IS NULL THEN 'ABSENT' ELSE 'PRESENT' END AS todayStatus FROM children c JOIN families f ON f.id=c.family_id LEFT JOIN child_guardians cg ON cg.child_id=c.id AND cg.is_primary=1 LEFT JOIN guardians g ON g.id=cg.guardian_id LEFT JOIN attendance a ON a.child_id=c.id AND a.service_session_id=? AND a.status IN ('CHECKED_IN','PICKUP_REQUESTED','PICKED_UP') WHERE c.class_id=? AND c.is_active=1 ORDER BY c.first_name,c.last_name");$children->execute([$sessionId?:0,$classId]);$rows=$children->fetchAll();foreach($rows as &$row){$row['age']=api_child_age($row['dateOfBirth']);$row['assignmentStatus']='—';}unset($row);$present=count(array_filter($rows,fn($r)=>$r['todayStatus']==='PRESENT'));[$resolved,$start,$end]=api_directory_month();api_ok(['class'=>$class,'serviceSession'=>$service,'canManage'=>false,'isSuperAdmin'=>$actor['access_level']==='TPK_SUPER_ADMIN','teachers'=>[],'children'=>$rows,'summary'=>['present'=>$present,'absent'=>max(0,count($rows)-$present),'registered'=>count($rows)],'assignment'=>null,'monthly'=>array_merge(['month'=>$resolved],api_classroom_monthly_attendance($db,$actor,$service,$start,$end)),'notes'=>[],'weeklyReviews'=>[]]);
    }
    $actor=api_actor($db);$class=api_classroom_allowed($db,$actor,$classId,true);$service=api_classroom_service($db,$actor);$sessionId=(int)($service['id']??0);$teachers=api_classroom_teachers($db,$classId,$service);
    $children=$db->prepare("SELECT c.id,c.first_name AS firstName,c.last_name AS lastName,c.date_of_birth AS dateOfBirth,COALESCE(c.joined_at,DATE(f.created_at)) AS joinedAt,TRIM(CONCAT(COALESCE(g.first_name,''),' ',COALESCE(g.last_name,''))) AS guardianName,g.id AS guardianId,g.phone AS guardianPhone,CASE WHEN a.id IS NULL THEN 'ABSENT' ELSE 'PRESENT' END AS todayStatus FROM children c JOIN families f ON f.id=c.family_id LEFT JOIN child_guardians cg ON cg.child_id=c.id AND cg.is_primary=1 LEFT JOIN guardians g ON g.id=cg.guardian_id LEFT JOIN attendance a ON a.child_id=c.id AND a.service_session_id=? AND a.status IN ('CHECKED_IN','PICKUP_REQUESTED','PICKED_UP') WHERE c.class_id=? AND c.is_active=1 ORDER BY c.first_name,c.last_name");$children->execute([$sessionId?:0,$classId]);$rows=$children->fetchAll();foreach($rows as &$row){$row['id']=(int)$row['id'];$row['age']=api_child_age($row['dateOfBirth']);}unset($row);$present=count(array_filter($rows,fn($r)=>$r['todayStatus']==='PRESENT'));
    [$resolved,$start,$end]=api_directory_month();$monthly=api_classroom_monthly_attendance($db,$actor,$service,$start,$end);$sessions=$monthly['sessions'];$notes=$db->prepare("SELECT n.id,n.note,n.created_at AS createdAt,COALESCE(NULLIF(TRIM(CONCAT(COALESCE(p.title,''),' ',COALESCE(p.first_name,''),' ',COALESCE(p.last_name,''))),''),u.name) AS author FROM classroom_notes n JOIN staff_users u ON u.id=n.created_by_staff_user_id LEFT JOIN teacher_profiles p ON p.staff_user_id=u.id WHERE n.class_id=? AND (n.service_session_id=? OR n.service_session_id IS NULL) ORDER BY n.created_at DESC");$notes->execute([$classId,$sessionId?:0]);
    $reviews=[];if(api_table_exists($db,'classroom_weekly_reviews')){$review=$db->prepare("SELECT r.id,r.service_session_id AS serviceSessionId,ss.service_date AS serviceDate,ss.name AS serviceName,r.worked_well AS workedWell,r.needs_improvement AS needsImprovement,r.created_at AS createdAt,r.created_by_staff_user_id AS authorId,p.profile_image_url AS authorProfileImageUrl,COALESCE(NULLIF(TRIM(CONCAT(COALESCE(p.title,''),' ',COALESCE(p.first_name,''),' ',COALESCE(p.last_name,''))),''),u.name) AS author FROM classroom_weekly_reviews r JOIN service_sessions ss ON ss.id=r.service_session_id JOIN staff_users u ON u.id=r.created_by_staff_user_id LEFT JOIN teacher_profiles p ON p.staff_user_id=u.id WHERE r.class_id=? AND ss.service_date>=? AND ss.service_date<? ORDER BY ss.service_date DESC,r.created_at DESC");$review->execute([$classId,$start,$end]);$reviews=$review->fetchAll();}
    $reviewable=[];foreach(array_merge($sessions,$service?[$service]:[]) as $candidate)if(api_review_allowed($db,$actor,$classId,(int)$candidate['id']))$reviewable[]=(int)$candidate['id'];
    api_ok(['reviewableServiceSessionIds'=>array_values(array_unique($reviewable)),'class'=>$class,'serviceSession'=>$service,'canManage'=>api_can_manage_classroom($db,$actor,$classId,$sessionId?:null),'isSuperAdmin'=>$actor['access_level']==='TPK_SUPER_ADMIN','teachers'=>$teachers,'children'=>$rows,'summary'=>['present'=>$present,'absent'=>max(0,count($rows)-$present),'registered'=>count($rows)],'assignment'=>null,'monthly'=>array_merge(['month'=>$resolved],$monthly),'notes'=>$notes->fetchAll(),'weeklyReviews'=>$reviews]);
}
function api_create_classroom_assignment(PDO $db,int $classId): never {$actor=api_actor($db);$class=api_classroom_allowed($db,$actor,$classId);$v=api_input();$sessionId=(int)($v['serviceSessionId']??0);if(!api_can_manage_classroom($db,$actor,$classId,$sessionId?:null))api_error('FORBIDDEN','You are not assigned to manage this classroom.',403);$title=trim((string)($v['title']??''));if($title==='')api_error('VALIDATION_ERROR','Assignment title is required.',422);$session=null;if($sessionId){$lookup=$db->prepare('SELECT service_date AS serviceDate FROM service_sessions WHERE id=? AND campus_id=?');$lookup->execute([$sessionId,(int)$actor['campus_id']]);$session=$lookup->fetch();if(!$session)api_error('SERVICE_SESSION_NOT_FOUND','This service is not available for your campus.',404);}$date=trim((string)($v['dateGiven']??($session['serviceDate']??date('Y-m-d'))));$s=$db->prepare('INSERT INTO classroom_assignments(campus_id,class_id,service_session_id,date_given,due_date,title,instructions,resource_url,created_by_staff_user_id) VALUES(?,?,?,?,?,?,?,?,?)');$s->execute([(int)$class['campusId'],$classId,$sessionId?:null,$date,trim((string)($v['dueDate']??''))?:null,$title,trim((string)($v['instructions']??''))?:null,trim((string)($v['resourceUrl']??''))?:null,(int)$actor['id']]);$id=(int)$db->lastInsertId();api_audit($db,$actor,'CLASSROOM_ASSIGNMENT_CREATED','ClassroomAssignment',$id,['classId'=>$classId,'serviceSessionId'=>$sessionId]);api_ok(['id'=>$id],201);}
function api_submission(PDO $db,int $assignmentId,int $childId): never {$actor=api_actor($db);$v=api_input();$lookup=$db->prepare('SELECT ca.class_id AS classId,ca.service_session_id AS serviceSessionId FROM classroom_assignments ca WHERE ca.id=?');$lookup->execute([$assignmentId]);$assignment=$lookup->fetch();if(!$assignment)api_error('ASSIGNMENT_NOT_FOUND','This assignment was not found.',404);api_classroom_allowed($db,$actor,(int)$assignment['classId']);if(!api_can_manage_classroom($db,$actor,(int)$assignment['classId'],(int)$assignment['serviceSessionId']))api_error('FORBIDDEN','You are not assigned to update this assignment.',403);$status=strtoupper(trim((string)($v['status']??'')));if(!in_array($status,['SUBMITTED','NOT_SUBMITTED','EXCUSED'],true))api_error('VALIDATION_ERROR','Choose a valid submission status.',422);$s=$db->prepare('INSERT INTO classroom_assignment_submissions(assignment_id,child_id,status,updated_by_staff_user_id) VALUES(?,?,?,?) ON DUPLICATE KEY UPDATE status=VALUES(status),updated_by_staff_user_id=VALUES(updated_by_staff_user_id)');$s->execute([$assignmentId,$childId,$status,(int)$actor['id']]);api_ok(['assignmentId'=>$assignmentId,'childId'=>$childId,'status'=>$status]);}
function api_create_classroom_note(PDO $db,int $classId): never {$actor=api_actor($db);$class=api_classroom_allowed($db,$actor,$classId);$v=api_input();$sessionId=(int)($v['serviceSessionId']??0);if(!api_can_manage_classroom($db,$actor,$classId,$sessionId?:null))api_error('FORBIDDEN','You are not assigned to add notes for this classroom.',403);$note=trim((string)($v['note']??''));if($note==='')api_error('VALIDATION_ERROR','Enter a class note.',422);$s=$db->prepare('INSERT INTO classroom_notes(campus_id,class_id,service_session_id,note,created_by_staff_user_id) VALUES(?,?,?,?,?)');$s->execute([(int)$class['campusId'],$classId,$sessionId?:null,$note,(int)$actor['id']]);api_ok(['id'=>(int)$db->lastInsertId()],201);}
function api_create_classroom_weekly_review(PDO $db,int $classId): never {$actor=api_actor($db);if(!api_table_exists($db,'classroom_weekly_reviews'))api_error('FEATURE_UNAVAILABLE','Weekly review storage is not ready yet.',503);$class=api_classroom_allowed($db,$actor,$classId,true);$v=api_input();$sessionId=(int)($v['serviceSessionId']??0);if(!$sessionId)api_error('VALIDATION_ERROR','Choose the Sunday this review is for.',422);$service=$db->prepare("SELECT id FROM service_sessions WHERE id=? AND campus_id=? AND service_type IS NOT NULL");$service->execute([$sessionId,(int)$actor['campus_id']]);if(!$service->fetch())api_error('SERVICE_SESSION_NOT_FOUND','That Sunday service is not available.',404);if(!api_review_allowed($db,$actor,$classId,$sessionId))api_error('FORBIDDEN','Only the assigned class team or service leadership can add this Sunday’s review.',403);$worked=trim((string)($v['workedWell']??''));$improve=trim((string)($v['needsImprovement']??''));if($worked===''&&$improve==='')api_error('VALIDATION_ERROR','Add what worked or what needs improvement.',422);$s=$db->prepare('INSERT INTO classroom_weekly_reviews(campus_id,class_id,service_session_id,worked_well,needs_improvement,created_by_staff_user_id) VALUES(?,?,?,?,?,?) ON DUPLICATE KEY UPDATE worked_well=VALUES(worked_well),needs_improvement=VALUES(needs_improvement),updated_at=CURRENT_TIMESTAMP');$s->execute([(int)$class['campusId'],$classId,$sessionId,$worked?:null,$improve?:null,(int)$actor['id']]);api_audit($db,$actor,'CLASSROOM_WEEKLY_REVIEW_SAVED','Classroom',$classId,['serviceSessionId'=>$sessionId]);api_ok(['saved'=>true]);}
function api_create_class(PDO $db): never { $actor=api_actor($db,true);$v=api_input();
    if ((int)($v['campusId']??0)!==(int)$actor['campus_id']) api_error('CAMPUS_NOT_FOUND','Campus not found.',404);
    foreach(['campusId','name','ageLabel'] as $key)if(empty($v[$key]))api_error('VALIDATION_ERROR',"$key is required.",422);$s=$db->prepare('INSERT INTO classes(campus_id,name,age_label,min_age,max_age,display_order) VALUES(?,?,?,?,?,?)');$s->execute([(int)$v['campusId'],$v['name'],$v['ageLabel'],$v['minAge']??null,$v['maxAge']??null,$v['displayOrder']??999]);$id=(int)$db->lastInsertId();api_audit($db,$actor,'CLASS_CREATED','Class',$id);api_ok(['id'=>$id],201); }
function api_list_children(PDO $db): never {
    $actor=api_actor($db);[$page,$limit,$offset]=api_page();$where=[];$params=[];$allowed=null;$currentSunday=api_latest_completed_sunday($db,(int)$actor['campus_id']);
    if($allowed!==null){if(!$allowed)api_ok([],200,['page'=>$page,'limit'=>$limit,'total'=>0,'totalPages'=>1]);$where[]='c.class_id IN ('.implode(',',array_fill(0,count($allowed),'?')).')';$params=array_merge($params,$allowed);}
    if(($q=trim((string)($_GET['search']??'')))!==''){$where[]='(c.first_name LIKE ? OR c.last_name LIKE ? OR EXISTS (SELECT 1 FROM child_guardians search_cg JOIN guardians search_g ON search_g.id=search_cg.guardian_id WHERE search_cg.child_id=c.id AND (search_g.first_name LIKE ? OR search_g.last_name LIKE ? OR search_g.phone LIKE ?)))';$params=array_merge($params,["%$q%","%$q%","%$q%","%$q%","%$q%"]);}
    $where[]='f.campus_id=?';$params[]=$actor['campus_id'];
    foreach(['classId'=>'c.class_id','gender'=>'c.gender'] as $query=>$column)if(isset($_GET[$query])&&$_GET[$query]!==''){$where[]="$column=?";$params[]=$_GET[$query];}
    if(isset($_GET['visitType'])&&$_GET['visitType']!==''){$attendanceBefore=$currentSunday?"EXISTS(SELECT 1 FROM attendance va JOIN service_sessions vs ON vs.id=va.service_session_id WHERE va.child_id=c.id AND va.status IN ('CHECKED_IN','PICKUP_REQUESTED','PICKED_UP') AND vs.service_date<?)":"EXISTS(SELECT 1 FROM attendance va WHERE va.child_id=c.id AND va.status IN ('CHECKED_IN','PICKUP_REQUESTED','PICKED_UP'))";$where[]=strtoupper((string)$_GET['visitType'])==='FIRST_TIMER'?"NOT ($attendanceBefore)":$attendanceBefore;if($currentSunday)$params[]=$currentSunday;}
    if(isset($_GET['active'])){$where[]='c.is_active=?';$params[]=filter_var($_GET['active'],FILTER_VALIDATE_BOOLEAN)?1:0;}
    if(isset($_GET['classAssignmentRequired'])){$where[]='c.class_assignment_required=?';$params[]=filter_var($_GET['classAssignmentRequired'],FILTER_VALIDATE_BOOLEAN)?1:0;}
    if(isset($_GET['ageMin'])&&$_GET['ageMin']!==''){$where[]='TIMESTAMPDIFF(YEAR,c.date_of_birth,CURDATE())>=?';$params[]=(int)$_GET['ageMin'];}
    if(isset($_GET['ageMax'])&&$_GET['ageMax']!==''){$where[]='TIMESTAMPDIFF(YEAR,c.date_of_birth,CURDATE())<=?';$params[]=(int)$_GET['ageMax'];}
    $profile=trim((string)($_GET['profileStatus']??''));
    $completeSql="c.date_of_birth IS NOT NULL AND c.gender IS NOT NULL AND c.class_id IS NOT NULL AND pg.id IS NOT NULL AND pg.phone IS NOT NULL AND pg.phone<>''";
    if($profile==='complete')$where[]=$completeSql;
    if($profile==='needs_info')$where[]="NOT ($completeSql)";
    $filter=$where?' WHERE '.implode(' AND ',$where):'';$sort=['id'=>'c.id','name'=>'c.first_name','firstName'=>'c.first_name','lastName'=>'c.last_name','dateOfBirth'=>'c.date_of_birth','age'=>'TIMESTAMPDIFF(YEAR,c.date_of_birth,CURDATE())','class'=>'cl.name','classId'=>'c.class_id','gender'=>'c.gender','guardian'=>'pg.first_name','lastAttended'=>'lastAttended'][$_GET['sort']??'name']??'c.first_name';$order=strtolower((string)($_GET['order']??'asc'))==='desc'?'DESC':'ASC';
    $countFilter=str_replace('pg.id','(SELECT cg.guardian_id FROM child_guardians cg WHERE cg.child_id=c.id AND cg.is_primary=1 LIMIT 1)',$filter);$countFilter=str_replace('pg.phone',"(SELECT g.phone FROM child_guardians cg JOIN guardians g ON g.id=cg.guardian_id WHERE cg.child_id=c.id AND cg.is_primary=1 LIMIT 1)",$countFilter);
    $count=$db->prepare("SELECT COUNT(*) FROM children c JOIN families f ON f.id=c.family_id$countFilter");$count->execute($params);$total=(int)$count->fetchColumn();
    $sql="SELECT ".api_child_select().",f.surname AS familySurname,f.family_code AS familyCode,
      pg.id AS guardianId,TRIM(CONCAT(COALESCE(pg.first_name,''),' ',COALESCE(pg.last_name,''))) AS guardianName,pg.phone AS guardianPhone,
      COALESCE(links.guardianNames,'—') AS guardianNames,COALESCE(links.guardianPhones,'—') AS guardianPhones,
      (SELECT MAX(ss.service_date) FROM attendance a JOIN service_sessions ss ON ss.id=a.service_session_id WHERE a.child_id=c.id AND a.status IN ('CHECKED_IN','PICKUP_REQUESTED','PICKED_UP')) AS lastAttended,
      COALESCE(pickups.authorisedPickupNames,'No additional authorised pickup') AS authorisedPickupNames
      FROM children c JOIN families f ON f.id=c.family_id LEFT JOIN classes cl ON cl.id=c.class_id
      LEFT JOIN child_guardians pcg ON pcg.child_id=c.id AND pcg.is_primary=1 LEFT JOIN guardians pg ON pg.id=pcg.guardian_id
      LEFT JOIN (SELECT cg.child_id,GROUP_CONCAT(DISTINCT TRIM(CONCAT(g.first_name,' ',g.last_name)) ORDER BY cg.is_primary DESC,g.first_name SEPARATOR ' · ') AS guardianNames,GROUP_CONCAT(DISTINCT g.phone ORDER BY cg.is_primary DESC,g.first_name SEPARATOR ' · ') AS guardianPhones FROM child_guardians cg JOIN guardians g ON g.id=cg.guardian_id GROUP BY cg.child_id) links ON links.child_id=c.id
      LEFT JOIN (SELECT family_id,GROUP_CONCAT(DISTINCT TRIM(CONCAT(first_name,' ',last_name)) ORDER BY first_name SEPARATOR ' · ') AS authorisedPickupNames FROM authorized_pickups WHERE is_active=1 GROUP BY family_id) pickups ON pickups.family_id=c.family_id$filter ORDER BY $sort $order,c.last_name LIMIT $limit OFFSET $offset";
    $s=$db->prepare($sql);$s->execute($params);$rows=$s->fetchAll();$childIds=array_map(fn($row)=>(int)$row['id'],$rows);[$month,$start,$end]=api_directory_month();[$dates,$present]=api_directory_attendance($db,$childIds,$start,$end);$thisSundayPresent=api_sunday_presence($db,$childIds,$currentSunday);
    foreach($rows as &$row){$childId=(int)$row['id'];$row['age']=api_child_age($row['dateOfBirth']);$row['sundaysPresent']=count($present[$childId]??[]);$row['attendanceDates']=$dates;$row['attendancePresentDates']=array_keys($present[$childId]??[]);}unset($row);
    // All staff share the regular directory; household addresses never enter teacher responses.
    api_ok(api_basic_teacher($actor)?api_without_household_addresses($rows):$rows,200,['page'=>$page,'limit'=>$limit,'total'=>$total,'totalPages'=>max(1,(int)ceil($total/$limit)),'month'=>$month,'attendanceDates'=>$dates,'currentSundayDate'=>$currentSunday]);
}
function api_child(PDO $db,int $id): never {
    $actor=api_actor($db,api_method()==='PATCH');$child=api_child_allowed($db,$actor,$id,api_method()==='GET');
    if(api_method()==='GET'){
        $care=$db->prepare('SELECT 1 FROM child_care_profiles WHERE child_id=?');$care->execute([$id]);$child['careInformationAvailable']=(bool)$care->fetchColumn();$child['age']=api_child_age($child['dateOfBirth']);$currentSunday=api_latest_completed_sunday($db,(int)$actor['campus_id']);$prior=$db->prepare("SELECT 1 FROM attendance a JOIN service_sessions ss ON ss.id=a.service_session_id WHERE a.child_id=? AND a.status IN ('CHECKED_IN','PICKUP_REQUESTED','PICKED_UP')".($currentSunday?" AND ss.service_date<?":"")." LIMIT 1");$prior->execute($currentSunday?[$id,$currentSunday]:[$id]);$child['visitType']=$prior->fetchColumn()?'RETURNING':'FIRST_TIMER';$child['currentSundayDate']=$currentSunday;$today=api_sunday_presence($db,[$id],$currentSunday);$child['currentSundayStatus']=!$currentSunday||empty($child['joinedAt'])||$child['joinedAt']>$currentSunday?'NOT_EXPECTED':(!empty($today[$id])?'PRESENT':'ABSENT');
        $guards=$db->prepare('SELECT g.id,g.first_name AS firstName,g.last_name AS lastName,g.phone AS primaryPhone,g.secondary_phone AS secondaryPhone,g.email,cg.relationship,cg.is_primary AS `primary`,cg.authorised_pickup AS authorisedPickup FROM child_guardians cg JOIN guardians g ON g.id=cg.guardian_id WHERE cg.child_id=? ORDER BY cg.is_primary DESC,g.first_name');$guards->execute([$id]);$child['guardians']=$guards->fetchAll();$child['guardianId']=$child['guardians'][0]['id']??null;$child['guardianPhone']=$child['guardians'][0]['primaryPhone']??null;
        $pickups=$db->prepare('SELECT id,first_name AS firstName,last_name AS lastName,phone,relationship FROM authorized_pickups WHERE family_id=? AND is_active=1 ORDER BY first_name');$pickups->execute([$child['familyId']]);$child['authorisedPickups']=$pickups->fetchAll();
        $history=$db->prepare("SELECT ss.service_date AS serviceDate,ss.name AS serviceName,a.status,a.checked_in_at AS checkedInAt FROM attendance a JOIN service_sessions ss ON ss.id=a.service_session_id WHERE a.child_id=? ORDER BY ss.service_date DESC LIMIT 12");$history->execute([$id]);$child['attendanceHistory']=$history->fetchAll();$child['lastAttended']=$child['attendanceHistory'][0]['serviceDate']??null;api_ok(api_basic_teacher($actor)?api_without_household_addresses($child):$child);
    }
    $v=api_input();try{tpk_save_child_edit($db,$actor,$id,$v);}catch(InvalidArgumentException $e){api_error('VALIDATION_ERROR',$e->getMessage(),422);}api_ok(['id'=>$id,'updated'=>true]);
}
function api_child_attendance(PDO $db,int $id): never {
    $actor=api_actor($db);$child=api_child_allowed($db,$actor,$id,true);[$month,$start,$end]=api_directory_month();
    $records=$db->prepare("SELECT ss.id AS serviceSessionId,ss.service_date AS serviceDate,ss.name AS serviceName,ss.service_type AS serviceType,a.status,a.checked_in_at AS checkedInAt,a.picked_up_at AS pickedUpAt FROM attendance a JOIN service_sessions ss ON ss.id=a.service_session_id WHERE a.child_id=? AND ss.service_date>=? AND ss.service_date<? ORDER BY ss.service_date DESC,ss.starts_at DESC");$records->execute([$id,$start,$end]);$byDate=[];foreach($records->fetchAll() as $record){if(!isset($byDate[$record['serviceDate']]))$byDate[$record['serviceDate']]=$record;}
    $sessions=$db->prepare("SELECT service_date AS serviceDate,MIN(name) AS serviceName,MIN(service_type) AS serviceType FROM service_sessions WHERE campus_id=? AND service_type IS NOT NULL AND service_date>=? AND service_date<? AND service_date<=CURDATE() GROUP BY service_date ORDER BY service_date DESC");$sessions->execute([(int)$actor['campus_id'],$start,$end]);$joinedAt=(string)($child['joinedAt']??'');$items=[];$present=0;$missed=0;
    foreach($sessions->fetchAll() as $session){if($joinedAt!==''&&$joinedAt>$session['serviceDate'])continue;if(isset($byDate[$session['serviceDate']])){$items[]=$byDate[$session['serviceDate']];$present++;}else{$items[]=['serviceDate'=>$session['serviceDate'],'serviceName'=>$session['serviceName'],'serviceType'=>$session['serviceType'],'status'=>'ABSENT','checkedInAt'=>null,'pickedUpAt'=>null];$missed++;}}
    api_ok(['month'=>$month,'sundaysPresent'=>$present,'sundaysMissed'=>$missed,'items'=>$items]);
}
function api_child_followups(PDO $db,int $id): never {
    $actor=api_actor($db);api_child_allowed($db,$actor,$id,true);try{$s=$db->prepare("SELECT t.id,t.task_type AS taskType,t.status,t.priority,t.notes,t.created_at AS createdAt,t.resolved_at AS resolvedAt,CONCAT(COALESCE(u.name,'')) AS assignedTeacher,ss.service_date AS serviceDate FROM follow_up_tasks t LEFT JOIN staff_users u ON u.id=t.assigned_to_staff_user_id LEFT JOIN service_sessions ss ON ss.id=t.service_session_id WHERE t.child_id=? AND t.campus_id=? ORDER BY t.created_at DESC");$s->execute([$id,$actor['campus_id']]);api_ok($s->fetchAll());}catch(Throwable){api_ok([]);}
}
function api_create_child(PDO $db): never {
    $actor=api_actor($db,true);$v=api_input();
    foreach(['familyId','firstName','lastName','gender'] as $field)if(empty($v[$field]))api_error('VALIDATION_ERROR',"$field is required.",422);
    if($ageError=tpk_registration_age_error([$v]))api_error($ageError['code'],$ageError['message'],422);
    $gender=strtoupper((string)$v['gender']);if(!in_array($gender,['MALE','FEMALE'],true))api_error('VALIDATION_ERROR','Choose Male or Female.',422);
    $classId=$v['classId']??null;$needs=$classId?0:1;
    $family=$db->prepare('SELECT 1 FROM families WHERE id=? AND campus_id=?');
    $family->execute([(int)$v['familyId'],$actor['campus_id']]);
    if (!$family->fetchColumn()) api_error('FAMILY_NOT_FOUND','Family not found.',404);
    if ($classId) {
        $class=$db->prepare('SELECT 1 FROM classes WHERE id=? AND campus_id=? AND is_active=1');
        $class->execute([$classId,$actor['campus_id']]);
        if (!$class->fetchColumn()) api_error('CLASS_NOT_FOUND','Class not found.',404);
    }
    $s=$db->prepare('INSERT INTO children(family_id,class_id,first_name,last_name,date_of_birth,gender,school_grade,joined_at,is_active,class_assignment_required) VALUES(?,?,?,?,?,?,?,CURDATE(),?,?)');
    $s->execute([(int)$v['familyId'],$classId,$v['firstName'],$v['lastName'],$v['dateOfBirth'],$gender,$v['schoolGrade']??null,1,$needs]);
    $id=(int)$db->lastInsertId();api_audit($db,$actor,'CHILD_CREATED','Child',$id);api_ok(['id'=>$id,'classAssignmentRequired'=>(bool)$needs],201);
}
function api_guardians(PDO $db): never { $actor=api_actor($db,true);[$page,$limit,$offset]=api_page();$q=trim((string)($_GET['search']??''));$params=[$actor['campus_id']];$filter=' WHERE f.campus_id=?';if($q!==''){$filter.=' AND (g.first_name LIKE ? OR g.last_name LIKE ? OR g.phone LIKE ? OR c.first_name LIKE ? OR c.last_name LIKE ?)';$params=array_merge($params,["%$q%","%$q%","%$q%","%$q%","%$q%"]);}$count=$db->prepare("SELECT COUNT(DISTINCT g.id) FROM guardians g JOIN families f ON f.id=g.family_id LEFT JOIN child_guardians cg ON cg.guardian_id=g.id LEFT JOIN children c ON c.id=cg.child_id$filter");$count->execute($params);$total=(int)$count->fetchColumn();$sql="SELECT g.id,g.family_id AS familyId,g.first_name AS firstName,g.last_name AS lastName,g.phone AS primaryPhone,g.email,g.relationship,g.is_primary AS primaryGuardian,g.is_authorized AS authorisedPickup,f.surname AS familySurname,COUNT(DISTINCT c.id) AS childrenCount,COALESCE(GROUP_CONCAT(DISTINCT TRIM(CONCAT(c.first_name,' ',c.last_name)) ORDER BY c.first_name SEPARATOR ' · '),'—') AS childrenNames,COALESCE(pickups.names,'No additional authorised pickup') AS authorisedPickupNames FROM guardians g JOIN families f ON f.id=g.family_id LEFT JOIN child_guardians cg ON cg.guardian_id=g.id LEFT JOIN children c ON c.id=cg.child_id LEFT JOIN (SELECT family_id,GROUP_CONCAT(DISTINCT TRIM(CONCAT(first_name,' ',last_name)) ORDER BY first_name SEPARATOR ' · ') AS names FROM authorized_pickups WHERE is_active=1 GROUP BY family_id) pickups ON pickups.family_id=f.id$filter GROUP BY g.id,f.surname,pickups.names ORDER BY g.first_name,g.last_name LIMIT $limit OFFSET $offset";$s=$db->prepare($sql);$s->execute($params);api_ok($s->fetchAll(),200,['page'=>$page,'limit'=>$limit,'total'=>$total,'totalPages'=>max(1,(int)ceil($total/$limit))]); }
function api_guardians_directory(PDO $db): never {
    $actor=api_actor($db); if(!api_can_view_people_directory($db,$actor))api_error('FORBIDDEN','People directory access is available to Super Admins, Follow-Up Leads and today’s service leads.',403); [$page,$limit,$offset]=api_page(); $params=[$actor['campus_id']]; $where=['f.campus_id=?'];
    $query=trim((string)($_GET['search']??''));
    if($query!=='') { $where[]='(g.first_name LIKE ? OR g.last_name LIKE ? OR g.phone LIKE ? OR g.secondary_phone LIKE ? OR c.first_name LIKE ? OR c.last_name LIKE ?)'; $needle='%'.$query.'%'; $params=array_merge($params,[$needle,$needle,$needle,$needle,$needle,$needle]); }
    if(($relationship=trim((string)($_GET['relationship']??'')))!=='') { $aliases=['Guardian'=>['Guardian','Parent / Guardian','Parent/Guardian']]; $values=$aliases[$relationship]??[$relationship]; $where[]='g.relationship IN ('.implode(',',array_fill(0,count($values),'?')).')'; $params=array_merge($params,$values); }
    if(($profile=trim((string)($_GET['profile']??'')))==='complete') $where[]="g.first_name<>'' AND g.last_name<>'' AND g.phone<>'' AND g.relationship<>'' AND COALESCE(f.home_address,'')<>''";
    if($profile==='needs_info') $where[]="(g.first_name='' OR g.last_name='' OR g.phone='' OR g.relationship='' OR COALESCE(f.home_address,'')='')";
    if(isset($_GET['active']) && $_GET['active']!=='') { $where[]='f.is_active=?'; $params[]=$_GET['active']==='1'?1:0; }
    if(($children=(int)($_GET['childrenCount']??0))>0) { $where[]='(SELECT COUNT(*) FROM child_guardians fcg WHERE fcg.guardian_id=g.id)>=?'; $params[]=$children; }
    if(($_GET['hasAdditionalPickup']??'')==='1') $where[]='EXISTS (SELECT 1 FROM authorized_pickups ap WHERE ap.family_id=f.id AND ap.is_active=1)';
    $filter=' WHERE '.implode(' AND ',$where); $sortMap=['name'=>'g.first_name','relationship'=>'g.relationship','children'=>'childrenCount','joined'=>'f.created_at']; $sort=$sortMap[$_GET['sort']??'name']??'g.first_name'; $order=strtolower((string)($_GET['order']??'asc'))==='desc'?'DESC':'ASC';
    $count=$db->prepare("SELECT COUNT(DISTINCT g.id) FROM guardians g JOIN families f ON f.id=g.family_id LEFT JOIN child_guardians cg ON cg.guardian_id=g.id LEFT JOIN children c ON c.id=cg.child_id$filter"); $count->execute($params); $total=(int)$count->fetchColumn();
    $sql="SELECT g.id,g.family_id AS familyId,g.first_name AS firstName,g.last_name AS lastName,g.phone AS primaryPhone,g.secondary_phone AS secondaryPhone,g.email,g.relationship,g.is_primary AS primaryGuardian,g.is_authorized AS authorisedPickup,f.surname AS familySurname,f.is_active AS active,f.home_address AS homeAddress,f.created_at AS joinedAt,COUNT(DISTINCT c.id) AS childrenCount,COALESCE(GROUP_CONCAT(DISTINCT TRIM(CONCAT(c.first_name,' ',c.last_name)) ORDER BY c.first_name SEPARATOR ' | '),'') AS childrenNames,COALESCE((SELECT COUNT(*) FROM authorized_pickups ap WHERE ap.family_id=f.id AND ap.is_active=1),0) AS additionalPickupCount FROM guardians g JOIN families f ON f.id=g.family_id LEFT JOIN child_guardians cg ON cg.guardian_id=g.id LEFT JOIN children c ON c.id=cg.child_id$filter GROUP BY g.id,f.id ORDER BY $sort $order,g.last_name LIMIT $limit OFFSET $offset";
    $rows=$db->prepare($sql); $rows->execute($params); $records=$rows->fetchAll();
    api_ok($records,200,['page'=>$page,'limit'=>$limit,'total'=>$total,'totalPages'=>max(1,(int)ceil($total/$limit))]);
}
function api_guardian_directory_summary(PDO $db): never {
    $actor=api_actor($db); if(!api_can_view_people_directory($db,$actor))api_error('FORBIDDEN','People directory access is available to Super Admins, Follow-Up Leads and today’s service leads.',403); $campus=(int)$actor['campus_id'];
    $guardians=$db->prepare('SELECT COUNT(*) FROM guardians g JOIN families f ON f.id=g.family_id WHERE f.campus_id=?'); $guardians->execute([$campus]);
    $children=$db->prepare('SELECT COUNT(DISTINCT cg.child_id) FROM child_guardians cg JOIN guardians g ON g.id=cg.guardian_id JOIN families f ON f.id=g.family_id WHERE f.campus_id=?'); $children->execute([$campus]);
    $pickups=$db->prepare('SELECT COUNT(*) FROM authorized_pickups ap JOIN families f ON f.id=ap.family_id WHERE f.campus_id=? AND ap.is_active=1'); $pickups->execute([$campus]);
    $needs=$db->prepare("SELECT COUNT(*) FROM guardians g JOIN families f ON f.id=g.family_id WHERE f.campus_id=? AND (g.first_name='' OR g.last_name='' OR g.phone='' OR g.relationship='' OR COALESCE(f.home_address,'')='')"); $needs->execute([$campus]);
    api_ok(['guardians'=>(int)$guardians->fetchColumn(),'linkedChildren'=>(int)$children->fetchColumn(),'authorisedPickupPeople'=>(int)$pickups->fetchColumn(),'needsInformation'=>(int)$needs->fetchColumn()]);
}
function api_guardian_relationships(PDO $db): never { $actor=api_actor($db); if(!api_can_view_people_directory($db,$actor))api_error('FORBIDDEN','People directory access is available to Super Admins, Follow-Up Leads and today’s service leads.',403); $s=$db->prepare("SELECT DISTINCT g.relationship FROM guardians g JOIN families f ON f.id=g.family_id WHERE f.campus_id=? AND TRIM(g.relationship)<>'' ORDER BY g.relationship"); $s->execute([$actor['campus_id']]); api_ok(array_values(array_filter(array_map(fn($r)=>$r['relationship'],$s->fetchAll())))); }
function api_guardian_directory_detail(PDO $db,int $id): never {
    $actor=api_actor($db); if(!api_can_view_people_directory($db,$actor))api_error('FORBIDDEN','People directory access is available to Super Admins, Follow-Up Leads and today’s service leads.',403); $s=$db->prepare('SELECT g.id,g.family_id AS familyId,g.first_name AS firstName,g.last_name AS lastName,g.phone AS primaryPhone,g.secondary_phone AS secondaryPhone,g.email,g.relationship,g.is_primary AS primaryGuardian,g.is_authorized AS authorisedPickup,f.surname AS familySurname,f.home_address AS homeAddress,f.is_active AS active,f.created_at AS joinedAt FROM guardians g JOIN families f ON f.id=g.family_id WHERE g.id=? AND f.campus_id=?'); $s->execute([$id,$actor['campus_id']]); $guardian=$s->fetch(); if(!$guardian)api_error('GUARDIAN_NOT_FOUND','Guardian not found.',404);
    $children=$db->prepare('SELECT c.id,c.first_name AS firstName,c.last_name AS lastName,cl.name AS className,c.date_of_birth AS dateOfBirth,c.is_active AS active FROM child_guardians cg JOIN children c ON c.id=cg.child_id LEFT JOIN classes cl ON cl.id=c.class_id WHERE cg.guardian_id=? ORDER BY c.first_name,c.last_name'); $children->execute([$id]); $guardian['children']=$children->fetchAll(); foreach($guardian['children'] as &$child)$child['age']=api_child_age($child['dateOfBirth']); unset($child);
    $pickups=$db->prepare('SELECT id,first_name AS firstName,last_name AS lastName,phone,relationship,is_active AS active FROM authorized_pickups WHERE family_id=? AND is_active=1 ORDER BY first_name,last_name'); $pickups->execute([(int)$guardian['familyId']]); $guardian['additionalPickupPeople']=$pickups->fetchAll(); api_ok($guardian);
}
function api_guardian(PDO $db,int $id): never {
    $actor=api_actor($db,true);$v=api_input();
    try{tpk_save_guardian_edit($db,$actor,$id,$v);}catch(OutOfBoundsException $e){api_error('GUARDIAN_NOT_FOUND',$e->getMessage(),404);}catch(InvalidArgumentException $e){api_error('VALIDATION_ERROR',$e->getMessage(),422);}
    api_ok(['id'=>$id,'updated'=>true]);
}
function api_families_v1(PDO $db): never { $actor=api_actor($db,true);$q=trim((string)($_GET['search']??''));$params=[$actor['campus_id']];$filter=' WHERE f.campus_id=?';if($q!==''){$filter.=' AND (f.surname LIKE ? OR f.phone LIKE ? OR f.family_code LIKE ?)';$params=array_merge($params,["%$q%","%$q%","%$q%"]);} $sql="SELECT f.id,f.family_code AS familyCode,f.surname,f.phone,f.email,COUNT(DISTINCT c.id) AS childrenCount,COALESCE(GROUP_CONCAT(DISTINCT TRIM(CONCAT(c.first_name,' ',c.last_name)) ORDER BY c.first_name SEPARATOR ' · '),'—') AS childrenNames,COALESCE(GROUP_CONCAT(DISTINCT TRIM(CONCAT(g.first_name,' ',g.last_name)) ORDER BY g.is_primary DESC,g.first_name SEPARATOR ' · '),'—') AS guardianNames,COALESCE(GROUP_CONCAT(DISTINCT g.phone ORDER BY g.is_primary DESC,g.first_name SEPARATOR ' · '),'—') AS guardianPhones FROM families f LEFT JOIN children c ON c.family_id=f.id AND c.is_active=1 LEFT JOIN guardians g ON g.family_id=f.id$filter GROUP BY f.id,f.family_code,f.surname,f.phone,f.email HAVING COUNT(DISTINCT c.id)>1 ORDER BY f.surname LIMIT 100";$s=$db->prepare($sql);$s->execute($params);api_ok($s->fetchAll()); }
function api_families_directory(PDO $db): never { $actor=api_actor($db);[$page,$limit,$offset]=api_page();$q=trim((string)($_GET['search']??''));$where=['f.campus_id=?'];$params=[$actor['campus_id']];if($q!==''){$where[]='(f.surname LIKE ? OR f.phone LIKE ? OR g.first_name LIKE ? OR g.last_name LIKE ? OR g.phone LIKE ? OR c.first_name LIKE ? OR c.last_name LIKE ?)';$params=array_merge($params,array_fill(0,7,"%$q%"));}if(($_GET['profile']??'')==='complete')$where[]="EXISTS(SELECT 1 FROM guardians pg WHERE pg.family_id=f.id AND pg.is_primary=1 AND pg.phone<>'' ) AND COALESCE(f.home_address,'')<>''";if(($_GET['profile']??'')==='needs_info')$where[]="(NOT EXISTS(SELECT 1 FROM guardians pg WHERE pg.family_id=f.id AND pg.is_primary=1 AND pg.phone<>'' ) OR COALESCE(f.home_address,'')='')";if(isset($_GET['active'])&&$_GET['active']!==''){$where[]='f.is_active=?';$params[]=(int)$_GET['active'];}$size=(string)($_GET['size']??'');if($size==='1')$where[]='(SELECT COUNT(*) FROM children fc WHERE fc.family_id=f.id AND fc.is_active=1)=1';if($size==='2')$where[]='(SELECT COUNT(*) FROM children fc WHERE fc.family_id=f.id AND fc.is_active=1)=2';if($size==='3')$where[]='(SELECT COUNT(*) FROM children fc WHERE fc.family_id=f.id AND fc.is_active=1)>=3';if(($_GET['multipleGuardians']??'')==='1')$where[]='(SELECT COUNT(*) FROM guardians fg WHERE fg.family_id=f.id)>=2';$filter=' WHERE '.implode(' AND ',$where);$count=$db->prepare("SELECT COUNT(DISTINCT f.id) FROM families f LEFT JOIN guardians g ON g.family_id=f.id LEFT JOIN children c ON c.family_id=f.id$filter");$count->execute($params);$total=(int)$count->fetchColumn();$order=strtolower((string)($_GET['order']??'asc'))==='desc'?'DESC':'ASC';$sql="SELECT f.id,f.surname AS familyName,f.family_code AS familyCode,f.phone,f.email,f.home_address AS homeAddress,f.notes,f.is_active AS active,f.created_at AS joinedAt,COUNT(DISTINCT c.id) AS childrenCount,COUNT(DISTINCT g.id) AS guardiansCount,COALESCE(GROUP_CONCAT(DISTINCT CONCAT(c.id,':',c.first_name,' ',c.last_name) ORDER BY c.first_name SEPARATOR ' | '),'') AS children,COALESCE(GROUP_CONCAT(DISTINCT CONCAT(g.id,':',g.first_name,' ',g.last_name) ORDER BY g.is_primary DESC,g.first_name SEPARATOR ' | '),'') AS guardians,COALESCE(MAX(CASE WHEN g.is_primary=1 THEN g.phone END),f.phone) AS primaryPhone,COALESCE(MAX(CASE WHEN g.is_primary=1 THEN CONCAT(g.first_name,' ',g.last_name) END),'') AS primaryGuardianName,(SELECT COUNT(*) FROM authorized_pickups ap WHERE ap.family_id=f.id AND ap.is_active=1) AS additionalPickupPeopleCount FROM families f LEFT JOIN guardians g ON g.family_id=f.id LEFT JOIN children c ON c.family_id=f.id AND c.is_active=1$filter GROUP BY f.id ORDER BY f.surname $order LIMIT $limit OFFSET $offset";$s=$db->prepare($sql);$s->execute($params);$rows=$s->fetchAll();foreach($rows as &$row)$row['profileStatus']=($row['primaryGuardianName']!==''&&$row['primaryPhone']!==''&&trim((string)$row['homeAddress'])!=='')?'COMPLETE':'NEEDS_INFO';unset($row);api_ok($rows,200,['page'=>$page,'limit'=>$limit,'total'=>$total,'totalPages'=>max(1,(int)ceil($total/$limit))]); }
function api_families_summary(PDO $db): never { $actor=api_actor($db);$campus=$actor['campus_id'];$families=$db->prepare('SELECT COUNT(*) FROM families WHERE campus_id=?');$families->execute([$campus]);$children=$db->prepare('SELECT COUNT(*) FROM children c JOIN families f ON f.id=c.family_id WHERE f.campus_id=? AND c.is_active=1');$children->execute([$campus]);$guardians=$db->prepare('SELECT COUNT(*) FROM guardians g JOIN families f ON f.id=g.family_id WHERE f.campus_id=?');$guardians->execute([$campus]);$needs=$db->prepare("SELECT COUNT(*) FROM families f WHERE f.campus_id=? AND (COALESCE(f.home_address,'')='' OR NOT EXISTS(SELECT 1 FROM guardians g WHERE g.family_id=f.id AND g.is_primary=1 AND g.phone<>''))");$needs->execute([$campus]);api_ok(['families'=>(int)$families->fetchColumn(),'children'=>(int)$children->fetchColumn(),'guardians'=>(int)$guardians->fetchColumn(),'needsInformation'=>(int)$needs->fetchColumn()]); }
function api_family_directory_detail(PDO $db,int $id): never { $actor=api_actor($db);$s=$db->prepare('SELECT id,surname AS familyName,family_code AS familyCode,phone,email,home_address AS homeAddress,notes,is_active AS active,created_at AS joinedAt FROM families WHERE id=? AND campus_id=?');$s->execute([$id,$actor['campus_id']]);$family=$s->fetch();if(!$family)api_error('FAMILY_NOT_FOUND','Family not found.',404);$children=$db->prepare('SELECT c.id,c.first_name AS firstName,c.last_name AS lastName,c.date_of_birth AS dateOfBirth,c.gender,c.class_id AS classId,c.is_active AS active,cl.name AS className FROM children c LEFT JOIN classes cl ON cl.id=c.class_id WHERE c.family_id=? ORDER BY c.first_name,c.last_name');$children->execute([$id]);$family['children']=$children->fetchAll();foreach($family['children'] as &$child)$child['age']=api_child_age($child['dateOfBirth']);unset($child);$guardians=$db->prepare('SELECT id,first_name AS firstName,last_name AS lastName,phone AS primaryPhone,secondary_phone AS secondaryPhone,email,relationship,is_primary AS primaryGuardian,is_authorized AS authorisedPickup FROM guardians WHERE family_id=? ORDER BY is_primary DESC,first_name,last_name');$guardians->execute([$id]);$family['guardians']=$guardians->fetchAll();$pickups=$db->prepare('SELECT id,first_name AS firstName,last_name AS lastName,phone,relationship FROM authorized_pickups WHERE family_id=? AND is_active=1 ORDER BY first_name,last_name');$pickups->execute([$id]);$family['additionalPickupPeople']=$pickups->fetchAll();$primaryRows=array_values(array_filter($family['guardians'],fn($g)=>(bool)$g['primaryGuardian']));$primary=$primaryRows[0]??($family['guardians'][0]??null);$family['profileStatus']=($primary&&!empty($primary['primaryPhone'])&&trim((string)$family['homeAddress'])!=='')?'COMPLETE':'NEEDS_INFO';api_ok($family); }
function api_child_guardians(PDO $db,int $childId): never { $actor=api_actor($db);api_child_allowed($db,$actor,$childId,true);$s=$db->prepare('SELECT g.id,g.first_name AS firstName,g.last_name AS lastName,g.phone AS primaryPhone,g.email,cg.relationship,cg.is_primary AS `primary`,cg.authorised_pickup AS authorisedPickup FROM child_guardians cg JOIN guardians g ON g.id=cg.guardian_id WHERE cg.child_id=?');$s->execute([$childId]);api_ok($s->fetchAll()); }
function api_profile(PDO $db,int $childId,string $table): never { $actor=api_actor($db,true);api_child_allowed($db,$actor,$childId);if(api_method()==='GET'){$s=$db->prepare("SELECT * FROM $table WHERE child_id=?");$s->execute([$childId]);api_ok($s->fetch()?:null);}$v=api_input();$valid=array_column($db->query("SHOW COLUMNS FROM $table")->fetchAll(),'Field');$fields=array_values(array_filter(array_keys($v),fn($key)=>in_array($key,$valid,true)&&!in_array($key,['child_id','created_at','updated_at'],true)));if(!$fields)api_error('VALIDATION_ERROR','No recognised profile fields were supplied.',422);$cols=implode(',', $fields);$marks=implode(',',array_fill(0,count($fields),'?'));$sets=implode(',',array_map(fn($f)=>"$f=VALUES($f)",$fields));$s=$db->prepare("INSERT INTO $table(child_id,$cols) VALUES(?,$marks) ON DUPLICATE KEY UPDATE $sets");$s->execute(array_merge([$childId],array_map(fn($f)=>$v[$f],$fields)));api_audit($db,$actor,'CHILD_PROFILE_UPDATED','Child',$childId,['profile'=>$table]);api_ok(['childId'=>$childId,'updated'=>true]); }
function api_public_lookup(PDO $db): never {
    $v=api_input();$phone=tpk_family_phone($v['phone']??null);$sessionId=(int)($v['serviceSessionId']??0);
    if(!$phone||!$sessionId)api_error('VALIDATION_ERROR','A valid phone number and service session are required.',422);
    $guardian=tpk_service_guardian($db,$sessionId,$phone);
    if(!$guardian)api_ok(['guardianFirstName'=>null,'children'=>[]]);$children=$db->prepare("SELECT c.id,c.first_name AS firstName,CONCAT(LEFT(c.last_name,1),'.') AS lastInitial,cl.name AS className,a.checked_in_at AS checkedInAt,CASE WHEN a.status IN ('CHECKED_IN','PICKED_UP') AND (a.source='ASSISTED' OR approved_request.id IS NOT NULL OR pickup.id IS NOT NULL) THEN TRUE ELSE FALSE END AS alreadyCheckedIn FROM child_guardians cg JOIN children c ON c.id=cg.child_id LEFT JOIN classes cl ON cl.id=c.class_id LEFT JOIN attendance a ON a.child_id=c.id AND a.service_session_id=? LEFT JOIN check_in_requests approved_request ON approved_request.id=a.check_in_request_id AND approved_request.status='APPROVED' LEFT JOIN service_pickup_codes pickup ON pickup.service_session_id=a.service_session_id AND pickup.family_id=c.family_id WHERE cg.guardian_id=? AND c.family_id=? AND c.is_active=1 ORDER BY c.first_name");$children->execute([$sessionId,$guardian['id'],$guardian['family_id']]);api_ok(['guardianFirstName'=>$guardian['first_name'],'children'=>$children->fetchAll()]); }
function api_sessions(PDO $db): never { $actor=api_actor($db);tpk_ensure_sunday_sessions($db,(int)$actor['campus_id']);$where=['campus_id=?',"service_type IS NOT NULL"];$params=[$actor['campus_id']];if(isset($_GET['date'])){$where[]='service_date=?';$params[]=$_GET['date'];}if(isset($_GET['service'])){$where[]='service_type=?';$params[]=$_GET['service'];}$s=$db->prepare('SELECT id,campus_id AS campusId,name,service_date AS serviceDate,service_type AS serviceType,starts_at AS startsAt,ends_at AS endsAt,is_open AS isOpen FROM service_sessions WHERE '.implode(' AND ',$where).' ORDER BY service_date DESC,starts_at DESC');$s->execute($params);api_ok($s->fetchAll()); }
function api_session(PDO $db,int $id): never { $actor=api_actor($db,api_method()!=='GET');
    $owned=$db->prepare('SELECT 1 FROM service_sessions WHERE id=? AND campus_id=?');
    $owned->execute([$id,$actor['campus_id']]);
    if (!$owned->fetchColumn()) api_error('SERVICE_SESSION_NOT_FOUND','Record not found.',404);
    if(api_method()==='GET'){$s=$db->prepare('SELECT id,campus_id AS campusId,name,service_date AS serviceDate,service_type AS serviceType,starts_at AS startsAt,ends_at AS endsAt,is_open AS isOpen FROM service_sessions WHERE id=? AND campus_id=?');$s->execute([$id,$actor['campus_id']]);$row=$s->fetch();if(!$row)api_error('SERVICE_SESSION_NOT_FOUND','Service session not found.',404);api_ok($row);}$v=api_input();$fields=['name','startsAt'=>'starts_at','endsAt'=>'ends_at','serviceDate'=>'service_date','serviceType'=>'service_type','isOpen'=>'is_open'];$sets=[];$params=[];foreach($fields as $input=>$col)if(array_key_exists($input,$v)){$sets[]=is_int($input)?"$col=?":"$col=?";$params[]=$v[$input];}if(!$sets)api_error('VALIDATION_ERROR','No editable service-session fields were supplied.',422);$params[]=$id;$params[]=$actor['campus_id'];$db->prepare('UPDATE service_sessions SET '.implode(',',$sets).' WHERE id=? AND campus_id=?')->execute($params);api_audit($db,$actor,'SERVICE_SESSION_UPDATED','ServiceSession',$id);api_ok(['id'=>$id,'updated'=>true]); }
function api_current_service(PDO $db, int $campusId): ?array {
    $zone=new DateTimeZone('Africa/Lagos');$now=new DateTimeImmutable('now',$zone);$weekday=(int)$now->format('w');$serviceDate=$weekday===0?$now->format('Y-m-d'):$now->modify('last sunday')->format('Y-m-d');
    /* The current-service endpoint is also the compatibility fallback for
       pages opened before the shared Sunday context has hydrated. On Monday
       through Saturday it must resolve the most recent Sunday, never today. */
    if($weekday===0)tpk_ensure_sunday_sessions($db,$campusId,$now);
    $s=$db->prepare("SELECT id,campus_id AS campusId,name,service_date AS serviceDate,service_type AS serviceType,starts_at AS startsAt,ends_at AS endsAt,is_open AS isOpen FROM service_sessions WHERE campus_id=? AND service_date=? AND service_type IS NOT NULL ORDER BY is_open DESC,starts_at ASC,id ASC LIMIT 1");$s->execute([$campusId,$serviceDate]);return $s->fetch()?:null;
}
function api_current_session(PDO $db): never { $actor=api_actor($db);api_ok(api_current_service($db,(int)$actor['campus_id'])); }
function api_prepare_sunday(PDO $db): never {
    $actor=api_actor($db,true);$v=api_input();$timezone=new DateTimeZone('Africa/Lagos');$today=new DateTimeImmutable('today',$timezone);$date=trim((string)($v['serviceDate']??''));
    if($date===''){ $days=(7-(int)$today->format('w'))%7; $serviceDate=$today->modify("+{$days} days"); }
    else {$serviceDate=DateTimeImmutable::createFromFormat('!Y-m-d',$date,$timezone);$errors=DateTimeImmutable::getLastErrors();if(!$serviceDate||($errors!==false&&($errors['warning_count']||$errors['error_count']))||$serviceDate->format('Y-m-d')!==$date)api_error('VALIDATION_ERROR','Choose a valid Sunday date.',422);}
    if($serviceDate->format('w')!=='0')api_error('VALIDATION_ERROR','Service preparation is available for Sundays only.',422);
    $prepared=tpk_ensure_sunday_sessions($db,(int)$actor['campus_id'],$serviceDate);
    api_ok(['serviceDate'=>$serviceDate->format('Y-m-d'),'sessions'=>$prepared],201);
}
function api_system_status(PDO $db): never {
    $actor=api_actor($db);
    $campus=$db->prepare('SELECT id,name,code,timezone FROM campuses WHERE id=?');$campus->execute([$actor['campus_id']]);
    $session=$db->prepare('SELECT id,name,service_date AS serviceDate,service_type AS serviceType,starts_at AS startsAt FROM service_sessions WHERE campus_id=? AND is_open=1 AND service_date=CURDATE() ORDER BY starts_at DESC LIMIT 1');$session->execute([$actor['campus_id']]);
    api_ok(['connected'=>true,'checkedAt'=>(new DateTimeImmutable('now',new DateTimeZone('Africa/Lagos')))->format(DATE_ATOM),'campus'=>$campus->fetch()?:null,'serviceSession'=>$session->fetch()?:null,'accessLevel'=>$actor['access_level'],'teamStatus'=>$actor['team_status']]);
}
/** Apply the display title to roster names without changing the stored legal name. */
function api_teacher_markers(PDO $db,array $rows,string $id='userId',string $name='teacherName'): array {
    foreach ($rows as &$row) {
        $role=workspace_role($db,(int)$row[$id],$row['accessLevel']);
        $row['badge']=$role['badge'];
        if ($role['minister']) $row[$name]='Min. '.preg_replace('/^(?:Auntie|Uncle|Min\.?)\s+/i','',$row[$name]);
        if (isset($row['assignmentId'])) unset($row['accessLevel']);
    }
    unset($row);
    return $rows;
}
function api_roster(PDO $db): never { $actor=api_actor($db,true);$where=['u.campus_id=?'];$params=[$actor['campus_id']];foreach(['userId'=>'ra.user_id','dutyTypeId'=>'ra.duty_type_id','classId'=>'ra.class_id','serviceSessionId'=>'ra.service_session_id'] as $key=>$col)if(isset($_GET[$key])){$where[]="$col=?";$params[]=(int)$_GET[$key];}if(isset($_GET['month'])){$where[]='MONTH(ra.assignment_date)=?';$params[]=(int)$_GET['month'];}if(isset($_GET['year'])){$where[]='YEAR(ra.assignment_date)=?';$params[]=(int)$_GET['year'];}$s=$db->prepare('SELECT ra.id,ra.user_id AS userId,ra.assignment_date AS assignmentDate,ra.service_session_id AS serviceSessionId,ra.class_id AS classId,ra.status,ra.confirmed_at AS confirmedAt,dt.name AS dutyName,dt.code AS dutyCode,c.name AS className,u.name AS teacherName FROM roster_assignments ra JOIN staff_users u ON u.id=ra.user_id JOIN teacher_profiles p ON p.staff_user_id=u.id JOIN duty_types dt ON dt.id=ra.duty_type_id LEFT JOIN classes c ON c.id=ra.class_id WHERE '.implode(' AND ',$where).' ORDER BY ra.assignment_date,ra.id');$s->execute($params);api_ok($s->fetchAll()); }
function api_roster_month_bounds(): array {
    $zone=new DateTimeZone('Africa/Lagos');$today=new DateTimeImmutable('today',$zone);$year=(int)($_GET['year']??$today->format('Y'));$month=(int)($_GET['month']??$today->format('n'));
    if($year<2020||$year>2100||$month<1||$month>12)api_error('VALIDATION_ERROR','Choose a valid roster month.',422);
    $from=new DateTimeImmutable(sprintf('%04d-%02d-01',$year,$month),$zone);return[$from,$from->modify('+1 month')];
}
function api_roster_month_locked(string $date): bool {
    $zone=new DateTimeZone('Africa/Lagos');
    try {$target=new DateTimeImmutable($date,$zone);} catch(Throwable $e) {return false;}
    return $target->format('Y-m')<(new DateTimeImmutable('first day of this month',$zone))->format('Y-m');
}
function api_roster_sundays(DateTimeImmutable $from,DateTimeImmutable $until): array {$days=[];$day=$from->modify('first sunday');while($day<$until){$days[]=$day->format('Y-m-d');$day=$day->modify('+7 days');}return $days;}
function api_roster_management(PDO $db): never {
    $actor=api_actor($db);tpk_ensure_sunday_sessions($db,(int)$actor['campus_id']);[$from,$until]=api_roster_month_bounds();$sundays=api_roster_sundays($from,$until);
    $teachers=$db->prepare("SELECT s.id,s.email,COALESCE(NULLIF(TRIM(CONCAT(COALESCE(p.title,''),' ',COALESCE(p.first_name,''),' ',COALESCE(p.last_name,''))),''),s.name) AS name,s.access_level AS accessLevel,COALESCE(op.onboarding_status,CASE WHEN s.team_status='PROBATION' THEN 'PROBATION' ELSE 'ONBOARDED' END) AS onboardingStatus,COALESCE(op.probation_started_at,DATE(s.joined_at)) AS probationStartedAt,COALESCE(op.probation_target_weeks,4) AS probationTargetWeeks,p.profile_image_url AS profileImageUrl,p.whatsapp_number AS whatsappNumber,p.mobile_number AS mobileNumber FROM staff_users s JOIN teacher_profiles p ON p.staff_user_id=s.id LEFT JOIN staff_onboarding_profiles op ON op.staff_user_id=s.id WHERE s.campus_id=? AND s.account_status='VERIFIED' AND s.is_active=1 AND s.team_status<>'INACTIVE' AND s.access_level<>'EVENT_VOLUNTEER' ORDER BY p.first_name,p.last_name,s.name");$teachers->execute([$actor['campus_id']]);
    $teacherRows=api_teacher_markers($db,$teachers->fetchAll(),'id','name');foreach($teacherRows as &$teacherRow)$teacherRow['teamStatus']=$teacherRow['onboardingStatus'];unset($teacherRow);$duties=$db->query("SELECT id,name,code,category,requires_class AS requiresClass FROM duty_types WHERE active=1 ORDER BY FIELD(category,'FIRST_SERVICE','SECOND_SERVICE','NON_TEACHING'),FIELD(code,'HEAD_OF_SERVICE','ASSISTANT_HEAD_OF_SERVICE_1','ASSISTANT_HEAD_OF_SERVICE_2') DESC,name")->fetchAll();
    $sessions=$db->prepare("SELECT id,name,service_date AS serviceDate,service_type AS serviceType,starts_at AS startsAt,is_open AS isOpen FROM service_sessions WHERE campus_id=? AND service_date>=? AND service_date<? AND service_type IS NOT NULL ORDER BY service_date,service_order,starts_at,id");$sessions->execute([$actor['campus_id'],$from->format('Y-m-d'),$until->format('Y-m-d')]);
    $classes=$db->prepare('SELECT id,name,age_label AS ageLabel FROM classes WHERE campus_id=? AND is_active=1 ORDER BY display_order,name');$classes->execute([$actor['campus_id']]);$classRows=$classes->fetchAll();
    $contactAdmin=$actor['access_level']==='TPK_SUPER_ADMIN'?1:0;$contactActor=(int)$actor['id'];
    $assignments=$db->prepare("SELECT ra.id,ra.user_id AS userId,ra.assignment_date AS assignmentDate,ra.service_session_id AS serviceSessionId,ra.class_id AS classId,ra.status,CASE WHEN dt.code='ATTENDANCE' THEN 'Attendance' ELSE dt.name END AS dutyName,dt.code AS dutyCode,dt.category AS dutyCategory,c.name AS className,COALESCE(NULLIF(TRIM(CONCAT(COALESCE(p.title,''),' ',COALESCE(p.first_name,''),' ',COALESCE(p.last_name,''))),''),u.name) AS teacherName,u.email,u.access_level AS accessLevel,COALESCE(op.onboarding_status,CASE WHEN u.team_status='PROBATION' THEN 'PROBATION' ELSE 'ONBOARDED' END) AS onboardingStatus,COALESCE(op.probation_started_at,DATE(u.joined_at)) AS probationStartedAt,COALESCE(op.probation_target_weeks,4) AS probationTargetWeeks,p.profile_image_url AS profileImageUrl,p.whatsapp_number AS whatsappNumber,p.mobile_number AS mobileNumber,CASE WHEN {$contactAdmin}=1 OR EXISTS(SELECT 1 FROM roster_assignments duty_lead JOIN duty_types ld ON ld.id=duty_lead.duty_type_id WHERE duty_lead.user_id={$contactActor} AND duty_lead.assignment_date=ra.assignment_date AND duty_lead.status NOT IN ('CANCELLED','REPLACED') AND ld.code IN ('HEAD_OF_SERVICE','ATTENDANCE','ASSISTANT_HEAD_OF_SERVICE_1','ASSISTANT_HEAD_OF_SERVICE_2')) THEN p.emergency_contact ELSE NULL END AS emergencyContact,CASE WHEN {$contactAdmin}=1 OR EXISTS(SELECT 1 FROM roster_assignments duty_lead JOIN duty_types ld ON ld.id=duty_lead.duty_type_id WHERE duty_lead.user_id={$contactActor} AND duty_lead.assignment_date=ra.assignment_date AND duty_lead.status NOT IN ('CANCELLED','REPLACED') AND ld.code IN ('HEAD_OF_SERVICE','ATTENDANCE','ASSISTANT_HEAD_OF_SERVICE_1','ASSISTANT_HEAD_OF_SERVICE_2')) THEN p.emergency_phone ELSE NULL END AS emergencyPhone,ss.name AS serviceName,ss.service_type AS serviceType FROM roster_assignments ra JOIN staff_users u ON u.id=ra.user_id JOIN teacher_profiles p ON p.staff_user_id=u.id LEFT JOIN staff_onboarding_profiles op ON op.staff_user_id=u.id JOIN duty_types dt ON dt.id=ra.duty_type_id LEFT JOIN classes c ON c.id=ra.class_id LEFT JOIN service_sessions ss ON ss.id=ra.service_session_id WHERE u.campus_id=? AND ra.assignment_date>=? AND ra.assignment_date<? AND ra.status NOT IN ('CANCELLED','REPLACED') ORDER BY ra.assignment_date,ss.starts_at,dt.name,u.name");$assignments->execute([$actor['campus_id'],$from->format('Y-m-d'),$until->format('Y-m-d')]);$assignmentRows=api_teacher_markers($db,$assignments->fetchAll());foreach($assignmentRows as &$assignmentRow)$assignmentRow['teamStatus']=$assignmentRow['onboardingStatus'];unset($assignmentRow);
    $state=$db->prepare('SELECT status,published_at AS publishedAt FROM roster_month_states WHERE campus_id=? AND roster_month=? LIMIT 1');$state->execute([$actor['campus_id'],$from->format('Y-m-d')]);$state=$state->fetch()?:['status'=>'DRAFT','publishedAt'=>null];
    $sessionRows=$sessions->fetchAll();
    $unfilled=tpk_roster_unfilled_slots($classRows,$sundays,$assignmentRows,$sessionRows);
    api_ok(['month'=>$from->format('Y-m'),'sundays'=>$sundays,'state'=>$state,'permissions'=>['isSuperAdmin'=>$actor['access_level']==='TPK_SUPER_ADMIN','locked'=>api_roster_month_locked($from->format('Y-m-d'))],'teachers'=>$teacherRows,'duties'=>$duties,'sessions'=>$sessionRows,'classes'=>$classRows,'assignments'=>$assignmentRows,'summary'=>['sundays'=>count($sundays),'teamMembers'=>count($teacherRows),'assignments'=>count($assignmentRows),'unfilled'=>$unfilled]]);
}
function api_roster_session(PDO $db,array $actor,string $date,string $type): int {
    $rows=tpk_ensure_sunday_sessions($db,(int)$actor['campus_id'],new DateTimeImmutable($date,new DateTimeZone('Africa/Lagos')));
    foreach($rows as $row)if(($row['service_type']??$row['serviceType']??'')===$type)return(int)$row['id'];
    if(count($rows)===1)return(int)$rows[0]['id'];
    api_error('SERVICE_NOT_CONFIGURED','Choose a configured service for this Sunday.',422);
}
function api_create_roster_assignment(PDO $db): never {
    $actor=api_actor($db,true);$v=api_input();$ids=array_values(array_unique(array_filter(array_map('intval',is_array($v['userIds']??null)?$v['userIds']:[($v['userId']??0)]))));$dutyTypeId=(int)($v['dutyTypeId']??0);$classId=(int)($v['classId']??0);$date=trim((string)($v['assignmentDate']??''));$sessionId=(int)($v['serviceSessionId']??0);$replaceId=(int)($v['replaceAssignmentId']??0);
    if(!$ids||!$dutyTypeId)api_error('VALIDATION_ERROR','Choose at least one teacher and a duty.',422);$duty=$db->prepare('SELECT id,name,code,category,requires_class FROM duty_types WHERE id=? AND active=1');$duty->execute([$dutyTypeId]);$duty=$duty->fetch();if(!$duty)api_error('DUTY_NOT_FOUND','Choose an active duty.',422);
    if(!$date&&$sessionId){$sessionDate=$db->prepare('SELECT service_date FROM service_sessions WHERE id=? AND campus_id=?');$sessionDate->execute([$sessionId,$actor['campus_id']]);$date=(string)$sessionDate->fetchColumn();}if(!$date||!preg_match('/^\d{4}-\d{2}-\d{2}$/',$date))api_error('VALIDATION_ERROR','Choose an assignment date.',422);if(api_roster_month_locked($date))api_error('ROSTER_MONTH_LOCKED','This roster month has ended. Assignments are read-only.',409);
    if($duty['category']!=='NON_TEACHING'){
        if((new DateTimeImmutable($date))->format('w')!=='0')api_error('VALIDATION_ERROR','Sunday duties must be assigned to a Sunday.');
        if($sessionId){$valid=$db->prepare('SELECT id FROM service_sessions WHERE id=? AND campus_id=? AND service_date=? AND service_type IS NOT NULL');$valid->execute([$sessionId,$actor['campus_id'],$date]);if(!$valid->fetch())api_error('SERVICE_NOT_CONFIGURED','Choose a configured service for this Sunday.',422);}
        else $sessionId=api_roster_session($db,$actor,$date,(string)($v['serviceType']??($duty['category']==='FIRST_SERVICE'?'FIRST_SERVICE':'SECOND_SERVICE')));
    }else{if(!in_array((new DateTimeImmutable($date))->format('w'),['4','6'],true))api_error('VALIDATION_ERROR','Non-teaching duties can only be assigned on Thursdays or Saturdays.',422);$sessionId=0;}
    if((bool)$duty['requires_class']&&!$classId)api_error('CLASS_REQUIRED','Choose a class for this teaching duty.',422);if($classId){$class=$db->prepare('SELECT id FROM classes WHERE id=? AND campus_id=? AND is_active=1');$class->execute([$classId,$actor['campus_id']]);if(!$class->fetch())api_error('CLASS_NOT_FOUND','Choose an active class at your campus.',422);}
    $serviceLeadership=['HEAD_OF_SERVICE','ASSISTANT_HEAD_OF_SERVICE_1','ASSISTANT_HEAD_OF_SERVICE_2'];if(in_array($duty['code'],$serviceLeadership,true)&&count($ids)>1)api_error('VALIDATION_ERROR','Only one teacher can hold each service-leadership role.',422);if(in_array($duty['code'],$serviceLeadership,true)){$head=$db->prepare("SELECT ra.id FROM roster_assignments ra JOIN duty_types dt ON dt.id=ra.duty_type_id WHERE ra.service_session_id=? AND dt.code=? AND ra.status NOT IN ('CANCELLED','REPLACED','ABSENT') LIMIT 1");$head->execute([$sessionId,$duty['code']]);$existingHead=(int)$head->fetchColumn();if($existingHead&&$existingHead!==$replaceId)api_error('SERVICE_LEADERSHIP_ALREADY_ASSIGNED','This service-leadership role is already assigned.',409);}
    $created=[];$db->beginTransaction();try{foreach($ids as $userId){$teacher=$db->prepare("SELECT s.id FROM staff_users s JOIN teacher_profiles p ON p.staff_user_id=s.id WHERE s.id=? AND s.campus_id=? AND s.account_status='VERIFIED' AND s.is_active=1 AND s.team_status<>'INACTIVE' AND s.access_level<>'EVENT_VOLUNTEER'");$teacher->execute([$userId,$actor['campus_id']]);if(!$teacher->fetch())api_error('TEACHER_NOT_AVAILABLE','Choose active verified TPK teachers.',422);$duplicate=$db->prepare('SELECT id FROM roster_assignments WHERE user_id=? AND assignment_date=? AND duty_type_id=? AND COALESCE(service_session_id,0)=? AND status NOT IN (\'CANCELLED\',\'REPLACED\') LIMIT 1');$duplicate->execute([$userId,$date,$dutyTypeId,$sessionId]);if($duplicate->fetch())continue;$insert=$db->prepare('INSERT INTO roster_assignments(user_id,assignment_date,service_session_id,duty_type_id,class_id,assigned_by) VALUES(?,?,?,?,?,?)');$insert->execute([$userId,$date,$sessionId?:null,$dutyTypeId,$classId?:null,$actor['id']]);$id=(int)$db->lastInsertId();$created[]=$id;api_audit($db,$actor,'ROSTER_ASSIGNMENT_CREATED','RosterAssignment',$id,['teacherId'=>$userId,'dutyCode'=>$duty['code'],'serviceSessionId'=>$sessionId]);}if($replaceId&&$created){$replace=$db->prepare("UPDATE roster_assignments ra JOIN staff_users s ON s.id=ra.user_id SET ra.status='REPLACED' WHERE ra.id=? AND s.campus_id=? AND ra.status NOT IN ('CANCELLED','REPLACED')");$replace->execute([$replaceId,$actor['campus_id']]);if(!$replace->rowCount())api_error('ASSIGNMENT_NOT_AVAILABLE','The assignment to replace is no longer available.',404);api_audit($db,$actor,'ROSTER_ASSIGNMENT_REPLACED','RosterAssignment',$replaceId,['replacementIds'=>$created]);}$db->commit();}catch(Throwable $e){if($db->inTransaction())$db->rollBack();throw $e;}
    api_ok(['ids'=>$created,'assignmentDate'=>$date,'dutyName'=>$duty['name'],'created'=>count($created)],201);
}
function api_cancel_roster_assignment(PDO $db,int $id): never {$actor=api_actor($db,true);$lookup=$db->prepare('SELECT ra.assignment_date FROM roster_assignments ra JOIN staff_users u ON u.id=ra.user_id WHERE ra.id=? AND u.campus_id=?');$lookup->execute([$id,$actor['campus_id']]);$assignment=$lookup->fetch();if(!$assignment)api_error('ASSIGNMENT_NOT_AVAILABLE','This assignment is no longer available.',404);if(api_roster_month_locked((string)$assignment['assignment_date']))api_error('ROSTER_MONTH_LOCKED','This roster month has ended. Assignments are read-only.',409);$s=$db->prepare('UPDATE roster_assignments SET status=\'CANCELLED\' WHERE id=? AND status NOT IN (\'CANCELLED\',\'REPLACED\')');$s->execute([$id]);if(!$s->rowCount())api_error('ASSIGNMENT_NOT_AVAILABLE','This assignment is no longer available.',404);api_audit($db,$actor,'ROSTER_ASSIGNMENT_CANCELLED','RosterAssignment',$id);api_ok(['id'=>$id,'cancelled'=>true]);}
function api_send_roster_publication_whatsapp(PDO $db,array $actor,string $month,string $date): array {
    $assignments=$db->prepare("SELECT ra.user_id AS userId,COALESCE(NULLIF(TRIM(CONCAT(COALESCE(p.title,''),' ',COALESCE(p.first_name,''),' ',COALESCE(p.last_name,''))),''),u.name) AS teacherName,COALESCE(NULLIF(p.whatsapp_number,''),NULLIF(p.mobile_number,''),'') AS phone,GROUP_CONCAT(DISTINCT CONCAT(DATE_FORMAT(ra.assignment_date,'%e %b'),' · ',COALESCE(ss.name,'TPK duty'),' · ',dt.name,IF(c.name IS NULL,'',CONCAT(' · ',c.name))) ORDER BY ra.assignment_date,ss.starts_at,dt.name SEPARATOR '; ') AS assignmentSummary FROM roster_assignments ra JOIN staff_users u ON u.id=ra.user_id JOIN duty_types dt ON dt.id=ra.duty_type_id LEFT JOIN teacher_profiles p ON p.staff_user_id=u.id LEFT JOIN service_sessions ss ON ss.id=ra.service_session_id LEFT JOIN classes c ON c.id=ra.class_id WHERE u.campus_id=? AND ra.assignment_date>=? AND ra.assignment_date<DATE_ADD(?,INTERVAL 1 MONTH) AND ra.status NOT IN ('CANCELLED','REPLACED') GROUP BY ra.user_id,u.name,p.title,p.first_name,p.last_name,p.whatsapp_number,p.mobile_number");
    $assignments->execute([(int)$actor['campus_id'],$date,$date]);
    $monthLabel=(new DateTimeImmutable($date))->format('F Y');
    $origin=rtrim((string)(getenv('TPK_FRONTEND_URL') ?: (getenv('FRONTEND_ORIGIN') ?: 'http://localhost:3000')),'/');
    $rosterUrl=$origin.'/account/roster?month='.rawurlencode($month);
    $upsert=$db->prepare("INSERT INTO roster_notification_dispatches(campus_id,staff_user_id,roster_month,status,provider_message) VALUES(?,?,?,'PENDING',NULL) ON DUPLICATE KEY UPDATE status='PENDING',provider_message=NULL,updated_at=CURRENT_TIMESTAMP");
    $mark=$db->prepare('UPDATE roster_notification_dispatches SET status=?,provider_message=? WHERE campus_id=? AND staff_user_id=? AND roster_month=?');
    $sent=0;$failed=0;
    foreach($assignments->fetchAll() as $teacher){
        $userId=(int)$teacher['userId'];$upsert->execute([(int)$actor['campus_id'],$userId,$date]);
        $phone=tpk_normalize_nigerian_phone((string)$teacher['phone']);
        if(!$phone){$failed++;$mark->execute(['FAILED','No verified WhatsApp or mobile number is available.',(int)$actor['campus_id'],$userId,$date]);continue;}
        $summary=trim((string)$teacher['assignmentSummary']);if(strlen($summary)>900)$summary=substr($summary,0,897).'...';
        try{
            $providerMessage=tpk_send_roster_whatsapp($phone,(string)$teacher['teacherName'],$monthLabel,$summary,$rosterUrl);
            $sent++;$mark->execute(['SENT',substr($providerMessage,0,500),(int)$actor['campus_id'],$userId,$date]);
        }catch(Throwable $error){
            $failed++;$mark->execute(['FAILED',substr($error->getMessage(),0,500),(int)$actor['campus_id'],$userId,$date]);
        }
    }
    return ['teachers'=>$sent+$failed,'sent'=>$sent,'failed'=>$failed];
}

function api_roster_teacher_reminder(PDO $db): never {
    $actor=api_actor($db);$v=api_input();$teacherId=(int)($v['teacherId']??0);$month=trim((string)($v['month']??''));$channel=strtoupper(trim((string)($v['channel']??'IN_APP')));
    if(!$teacherId||!preg_match('/^\d{4}-\d{2}$/',$month)||!in_array($channel,['IN_APP','WHATSAPP','EMAIL'],true))api_error('VALIDATION_ERROR','Choose a teacher, month, and delivery method.',422);
    if($actor['access_level']!=='TPK_SUPER_ADMIN'&&$teacherId!==(int)$actor['id'])api_error('FORBIDDEN','You can only send a reminder to yourself.',403);
    $date=$month.'-01';$teacher=$db->prepare("SELECT s.id,s.name,s.email,COALESCE(NULLIF(TRIM(CONCAT(COALESCE(p.title,''),' ',COALESCE(p.first_name,''),' ',COALESCE(p.last_name,''))),''),s.name) AS teacherName,COALESCE(NULLIF(p.whatsapp_number,''),NULLIF(p.mobile_number,''),'') AS phone FROM staff_users s LEFT JOIN teacher_profiles p ON p.staff_user_id=s.id WHERE s.id=? AND s.campus_id=? AND s.is_active=1 LIMIT 1");$teacher->execute([$teacherId,(int)$actor['campus_id']]);$person=$teacher->fetch();if(!$person)api_error('TEACHER_NOT_FOUND','This teacher is not available.',404);
    $assignments=$db->prepare("SELECT GROUP_CONCAT(DISTINCT CONCAT(DATE_FORMAT(ra.assignment_date,'%e %b'),' · ',COALESCE(ss.name,'TPK duty'),' · ',dt.name,IF(c.name IS NULL,'',CONCAT(' · ',c.name))) ORDER BY ra.assignment_date,ss.starts_at,dt.name SEPARATOR '; ') AS assignmentSummary,COUNT(DISTINCT ra.id) AS assignmentCount FROM roster_assignments ra JOIN duty_types dt ON dt.id=ra.duty_type_id LEFT JOIN service_sessions ss ON ss.id=ra.service_session_id LEFT JOIN classes c ON c.id=ra.class_id WHERE ra.user_id=? AND ra.assignment_date>=? AND ra.assignment_date<DATE_ADD(?,INTERVAL 1 MONTH) AND ra.status NOT IN ('CANCELLED','REPLACED')");$assignments->execute([$teacherId,$date,$date]);$roles=$assignments->fetch()?:[];$count=(int)($roles['assignmentCount']??0);if(!$count)api_error('ROSTER_EMPTY','This teacher has no roles for the selected month.',422);
    $monthLabel=(new DateTimeImmutable($date))->format('F Y');$summary=trim((string)$roles['assignmentSummary']);$origin=rtrim((string)(getenv('TPK_FRONTEND_URL') ?: (getenv('FRONTEND_ORIGIN') ?: 'http://localhost:3000')),'/');$href='/account/roster?month='.rawurlencode($month);$rosterUrl=$origin.$href;
    $body="Hi {$person['teacherName']}, please check your TPK board for your {$count} role".($count===1?'':'s')." and responsibilities for {$monthLabel}.";
    try{$insert=$db->prepare("INSERT INTO notifications(campus_id,staff_user_id,type,title,body,target_path,dedupe_key) VALUES(?,?,'ROSTER_REMINDER',?,?,?,?)");$insert->execute([(int)$actor['campus_id'],$teacherId,"{$monthLabel} roster reminder",$body,$href,'ROSTER_REMINDER:'.(int)$actor['campus_id'].':'.$teacherId.':'.$month.':'.$channel.':'.bin2hex(random_bytes(8))]);}catch(Throwable $e){api_error('NOTIFICATION_UNAVAILABLE','The in-app reminder could not be saved.',503);}
    $providerMessage=null;$contactUrl=null;
    if($channel==='WHATSAPP'){$phone=tpk_normalize_nigerian_phone((string)$person['phone']);if(!$phone)api_error('CONTACT_UNAVAILABLE','This teacher does not have a WhatsApp or mobile number.',422);$message="Hi {$person['teacherName']}, your TribePetra Kids {$monthLabel} roles and responsibilities are ready.\n\n{$summary}\n\nOpen your TPK board: {$rosterUrl}";$contactUrl='https://wa.me/'.ltrim($phone,'+').'?text='.rawurlencode($message);$providerMessage='WhatsApp link ready';}
    if($channel==='EMAIL'){if(!filter_var((string)$person['email'],FILTER_VALIDATE_EMAIL))api_error('CONTACT_UNAVAILABLE','This teacher does not have a valid email address.',422);$subject="Your TribePetra Kids {$monthLabel} roster";$message="Hi {$person['teacherName']},\n\nYour TribePetra Kids roles and responsibilities for {$monthLabel} are ready.\n\n{$summary}\n\nOpen your TPK board: {$rosterUrl}";$contactUrl='mailto:'.rawurlencode((string)$person['email']).'?subject='.rawurlencode($subject).'&body='.rawurlencode($message);$providerMessage='Email link ready';}
    api_audit($db,$actor,'ROSTER_REMINDER_SENT','StaffUser',$teacherId,['month'=>$month,'channel'=>$channel]);api_ok(['teacherId'=>$teacherId,'channel'=>$channel,'inAppNotificationCreated'=>true,'providerMessage'=>$providerMessage,'contactUrl'=>$contactUrl]);
}

function api_roster_month_state(PDO $db): never {
    $actor=api_actor($db,true);$v=api_input();$month=trim((string)($v['month']??''));$status=(string)($v['status']??'DRAFT');
    if(!preg_match('/^\d{4}-\d{2}$/',$month)||!in_array($status,['DRAFT','PUBLISHED'],true))api_error('VALIDATION_ERROR','Choose a valid roster month and state.',422);
    $date=$month.'-01';if(api_roster_month_locked($date))api_error('ROSTER_MONTH_LOCKED','This roster month has ended. Assignments are read-only.',409);
    $notifications=['teachers'=>0,'created'=>0,'emailsQueued'=>0];
    $db->beginTransaction();
    try {
        $db->prepare('INSERT INTO roster_month_states(campus_id,roster_month,status,published_at,published_by) VALUES(?,?,?,?,?) ON DUPLICATE KEY UPDATE status=VALUES(status),published_at=VALUES(published_at),published_by=VALUES(published_by)')->execute([(int)$actor['campus_id'],$date,$status,$status==='PUBLISHED'?date('Y-m-d H:i:s'):null,$status==='PUBLISHED'?(int)$actor['id']:null]);
        if($status==='PUBLISHED')$notifications=api_create_roster_publication_notifications($db,$actor,$month,$date);
        api_audit($db,$actor,'ROSTER_MONTH_'.$status,'RosterMonth',0,['month'=>$month]+$notifications);
        $db->commit();
    } catch(Throwable $error) {
        if($db->inTransaction())$db->rollBack();
        throw $error;
    }
    api_ok(['month'=>$month,'status'=>$status,'teachers'=>$notifications['teachers'],
        'inAppNotifications'=>$notifications['created'],'emailsQueued'=>$notifications['emailsQueued'],
        'emailConfigured'=>tpk_mail_ready(),'notificationsSent'=>0,'notificationsFailed'=>0,
        'notificationsSkipped'=>$status==='PUBLISHED' && $notifications['teachers']>0 && !$notifications['created']]);
}
function api_my_roster(PDO $db,string $scope): never { $actor=api_actor($db);$date=$scope==='today'?' AND ra.assignment_date=CURDATE()':($scope==='upcoming'?' AND ra.assignment_date>=CURDATE()':'');$s=$db->prepare("SELECT ra.id,ra.assignment_date AS assignmentDate,ra.service_session_id AS serviceSessionId,ra.status,ra.confirmed_at AS confirmedAt,dt.name AS dutyName,dt.code AS dutyCode,c.name AS className FROM roster_assignments ra JOIN duty_types dt ON dt.id=ra.duty_type_id LEFT JOIN classes c ON c.id=ra.class_id WHERE ra.user_id=?$date ORDER BY ra.assignment_date,ra.id");$s->execute([$actor['id']]);api_ok($s->fetchAll()); }
function api_confirm_presence(PDO $db,int $id): never { $actor=api_actor($db);$s=$db->prepare("UPDATE roster_assignments SET status='PRESENT',confirmed_at=NOW() WHERE id=? AND user_id=? AND status='ASSIGNED'");$s->execute([$id,$actor['id']]);if(!$s->rowCount())api_error('ASSIGNMENT_NOT_AVAILABLE','This assignment cannot be confirmed.',409);api_audit($db,$actor,'ROSTER_PRESENCE_CONFIRMED','RosterAssignment',$id);api_ok(['assignmentId'=>$id,'status'=>'PRESENT']); }
function api_dashboard(PDO $db): never {
    $actor=api_actor($db);$allowed=null;/* Every teacher sees the four-class attendance summary; child records remain permission-scoped elsewhere. */$where=['c.campus_id=?','c.is_active=1'];$params=[$actor['campus_id']];
    if($allowed!==null){if(!$allowed) $where[]='1=0'; else {$where[]='c.id IN ('.implode(',',array_fill(0,count($allowed),'?')).')';$params=array_merge($params,$allowed);}}
    $requestedSessionId=(int)($_GET['serviceSessionId']??0);$session=$db->prepare('SELECT id,name,service_type AS serviceType,service_date AS serviceDate FROM service_sessions WHERE campus_id=? AND id=? LIMIT 1');if($requestedSessionId){$session->execute([$actor['campus_id'],$requestedSessionId]);$activeSession=$session->fetch();if(!$activeSession)api_error('SERVICE_SESSION_NOT_FOUND','That service session is not available for this campus.',404);}else{$session=$db->prepare('SELECT id,name,service_type AS serviceType,service_date AS serviceDate FROM service_sessions WHERE campus_id=? AND is_open=1 AND service_date=CURDATE() ORDER BY starts_at DESC LIMIT 1');$session->execute([$actor['campus_id']]);$activeSession=$session->fetch();}$sessionId=(int)($activeSession['id']??0);
    $classes=$db->prepare('SELECT c.id,c.name,c.age_label AS ageLabel,COUNT(ch.id) AS total FROM classes c LEFT JOIN children ch ON ch.class_id=c.id AND ch.is_active=1 WHERE '.implode(' AND ',$where).' GROUP BY c.id,c.name,c.age_label ORDER BY c.display_order,c.name');$classes->execute($params);$rows=$classes->fetchAll();$checked=0;$picked=0;
    foreach($rows as &$row){$row['total']=(int)$row['total'];$row['checkedIn']=0;if($sessionId){$a=$db->prepare("SELECT status,COUNT(*) AS amount FROM attendance WHERE service_session_id=? AND class_id=? GROUP BY status");$a->execute([$sessionId,$row['id']]);foreach($a->fetchAll() as $state){$row['checkedIn']+=(int)$state['amount'];$checked+=(int)$state['amount'];if($state['status']==='PICKED_UP')$picked+=(int)$state['amount'];}}}unset($row);
    /* A teacher may carry more than one duty on the same Sunday (for example
       Attendance and Head of Service). Return the complete stack for the
       selected service date instead of hiding every assignment behind LIMIT 1. */
    $assignmentDate=(string)($activeSession['serviceDate']??date('Y-m-d'));
    $personal=$db->prepare("SELECT ra.id AS assignmentId,ra.assignment_date AS assignmentDate,ra.service_session_id AS serviceSessionId,dt.name AS dutyName,c.name AS className,ss.name AS serviceName,ss.service_type AS serviceType FROM roster_assignments ra JOIN duty_types dt ON dt.id=ra.duty_type_id LEFT JOIN classes c ON c.id=ra.class_id LEFT JOIN service_sessions ss ON ss.id=ra.service_session_id WHERE ra.user_id=? AND ra.status NOT IN ('CANCELLED','REPLACED') AND ra.assignment_date=? ORDER BY COALESCE(ss.starts_at,'00:00:00'),ra.id");$personal->execute([$actor['id'],$assignmentDate]);$personalAssignments=$personal->fetchAll();$personalAssignment=$personalAssignments[0]??null;
    $todayTeam=[];$upcoming=[];$needs=[];$relations=['total'=>0,'contacted'=>0,'pending'=>0];
    try{$roleNotices=$db->prepare("SELECT title,body,target_path AS targetPath FROM notifications WHERE campus_id=? AND staff_user_id=? AND type IN ('ROSTER_PUBLISHED','ROSTER_REMINDER') ORDER BY created_at DESC LIMIT 3");$roleNotices->execute([(int)$actor['campus_id'],(int)$actor['id']]);foreach($roleNotices->fetchAll() as $notice)$needs[]=['type'=>'ROSTER_ASSIGNMENT','severity'=>'MEDIUM','message'=>$notice['body']?:$notice['title'],'actionLabel'=>'View assignment','actionDestination'=>$notice['targetPath']];}catch(Throwable $e){}
    if($actor['access_level']==='TPK_SUPER_ADMIN'){
        $up=$db->prepare("SELECT ra.assignment_date AS assignmentDate,ss.id AS serviceSessionId,ss.name AS serviceName,COUNT(*) AS duties,COUNT(*) AS filled,COUNT(DISTINCT ra.user_id) AS teachers FROM roster_assignments ra JOIN service_sessions ss ON ss.id=ra.service_session_id WHERE ss.campus_id=? AND ra.status NOT IN ('CANCELLED','REPLACED') AND ra.assignment_date=(SELECT MIN(r.assignment_date) FROM roster_assignments r JOIN service_sessions s ON s.id=r.service_session_id WHERE s.campus_id=? AND r.assignment_date>=CURDATE() AND WEEKDAY(r.assignment_date)=6 AND r.status NOT IN ('CANCELLED','REPLACED')) GROUP BY ra.assignment_date,ss.id,ss.name,ss.starts_at ORDER BY ss.starts_at LIMIT 3");$up->execute([$actor['campus_id'],$actor['campus_id']]);$upcoming=$up->fetchAll();
        $need=$db->prepare("SELECT 'UNPICKED_UP' AS type,'URGENT' AS severity,CONCAT(COUNT(*),' children are still awaiting pickup') AS message,'Review Pick-Up' AS actionLabel,'/account/pick-up' AS actionDestination FROM attendance WHERE service_session_id=? AND status='CHECKED_IN' HAVING COUNT(*)>0");
        if($sessionId){try{$need->execute([$sessionId]);$needs=array_merge($needs,$need->fetchAll());}catch(Throwable $e){}}
        $task=$db->prepare("SELECT COUNT(*) AS total,SUM(status='RESOLVED') AS contacted,SUM(status IN ('OPEN','IN_PROGRESS')) AS pending FROM follow_up_tasks WHERE campus_id=?");try{$task->execute([$actor['campus_id']]);$relations=$task->fetch()?:$relations;}catch(Throwable $e){}
        $classNeed=$db->prepare("SELECT COUNT(*) FROM children c JOIN families f ON f.id=c.family_id WHERE f.campus_id=? AND c.class_assignment_required=1 AND c.is_active=1");$classNeed->execute([$actor['campus_id']]);$amount=(int)$classNeed->fetchColumn();if($amount)$needs[]=['type'=>'NEEDS_CLASS_ASSIGNMENT','severity'=>'HIGH','message'=>"{$amount} children need a class assignment",'actionLabel'=>'Assign Class','actionDestination'=>'/account/children'];
    }
    $team=$db->prepare("SELECT ra.id AS assignmentId,ra.user_id AS userId,u.access_level AS accessLevel,COALESCE(ss.service_type,'UNSCHEDULED') AS serviceType,ra.status,dt.name AS dutyName,COALESCE(NULLIF(TRIM(CONCAT(COALESCE(p.title,''),' ',COALESCE(p.first_name,''),' ',COALESCE(p.last_name,''))),''),u.name) AS teacherName,p.profile_image_url AS profileImageUrl FROM roster_assignments ra JOIN staff_users u ON u.id=ra.user_id JOIN duty_types dt ON dt.id=ra.duty_type_id LEFT JOIN teacher_profiles p ON p.staff_user_id=u.id LEFT JOIN service_sessions ss ON ss.id=ra.service_session_id WHERE u.campus_id=? AND ra.assignment_date=COALESCE((SELECT service_date FROM service_sessions WHERE id=?),CURDATE()) AND ra.status NOT IN ('CANCELLED','REPLACED') ORDER BY COALESCE(ss.service_type,'UNSCHEDULED'),dt.name,u.name");$team->execute([$actor['campus_id'],$sessionId?:null]);$todayTeam=api_teacher_markers($db,$team->fetchAll());
    $allClasses=$db->prepare('SELECT COUNT(*) FROM classes WHERE campus_id=? AND is_active=1');$allClasses->execute([$actor['campus_id']]);
    api_ok(['serviceSession'=>$activeSession?:null,'serviceSessionId'=>$sessionId?:null,'metrics'=>['checkedIn'=>$checked,'pickedUp'=>$picked,'stillPresent'=>$checked-$picked,'activeClasses'=>(int)$allClasses->fetchColumn()],'classes'=>$rows,'personalAssignment'=>$personalAssignment,'personalAssignments'=>$personalAssignments,'todayTeam'=>$todayTeam,'needsAttention'=>$needs,'childrenRelations'=>$relations,'upcomingRoster'=>$upcoming]);
}
function api_notifications(PDO $db): never {
    $actor=api_actor($db); api_reconcile_stale_checkin_requests($db,(int)$actor['campus_id']); $campus=(int)$actor['campus_id']; $isSuper=$actor['access_level']==='TPK_SUPER_ADMIN'; $followUpLead=api_is_followup_lead($actor);
    $allowed=api_permitted_class_ids($db,$actor); $items=[];
    if($reminder=api_teacher_wednesday_reminder())$items[]=$reminder;
    try{
        $saved=$db->prepare("SELECT id,type,title,body,target_path AS href FROM notifications WHERE campus_id=? AND staff_user_id=? AND type<>'FAMILY_CHAT_MESSAGE' ORDER BY created_at DESC LIMIT 50");
        $saved->execute([$campus,(int)$actor['id']]);
        foreach($saved->fetchAll() as $notice){
            $detail=(string)$notice['body'];
            // Older publications stored every assignment in the preview. Keep the bell readable.
            if($notice['type']==='ROSTER_PUBLISHED'&&strlen($detail)>180)$detail='Open your board to see your month’s roles and responsibilities.';
            $items[]=['id'=>'stored-'.(int)$notice['id'],'kind'=>str_contains($notice['type'],'BIRTHDAY')?'TEAM':(str_contains($notice['type'],'FOLLOWUP')||str_contains($notice['type'],'FOLLOW_UP')?'FOLLOW_UP':(str_contains($notice['type'],'SUNDAY')?'SERVICE':'ROSTER')),'severity'=>'MEDIUM','title'=>$notice['title'],'detail'=>$detail,'href'=>$notice['href']];
        }
    }catch(Throwable){}
    $requestedSessionId=(int)($_GET['serviceSessionId']??0);$sessionId=$requestedSessionId;
    if($sessionId){$session=$db->prepare('SELECT id,name,service_date AS serviceDate FROM service_sessions WHERE id=? AND campus_id=?');$session->execute([$sessionId,$campus]);$service=$session->fetch();if(!$service)api_error('SERVICE_SESSION_NOT_FOUND','That service session is not available for this campus.',404);}
    else {$service=api_current_service($db,$campus);$sessionId=(int)($service['id']??0);}
    if($sessionId&&$service){$where=['a.service_session_id=?','a.status IN (\'CHECKED_IN\',\'PICKUP_REQUESTED\')'];$params=[$sessionId];if($allowed!==null){if(!$allowed)$where[]='1=0';else{$where[]='a.class_id IN ('.implode(',',array_fill(0,count($allowed),'?')).')';$params=array_merge($params,$allowed);}}$still=$db->prepare('SELECT COUNT(*) FROM attendance a WHERE '.implode(' AND ',$where));$still->execute($params);$count=(int)$still->fetchColumn();if($count)$items[]=['id'=>"pickup-{$sessionId}-{$count}",'kind'=>'PICKUP','severity'=>'URGENT','title'=>"{$count} child".($count===1?' is':'ren are').' still awaiting pickup','detail'=>($service['name']??'Selected service').' · Safeguarding release is still outstanding','href'=>'/account/pick-up'];try{if(api_can_operate_checkin($db,$actor,$sessionId)){$pending=$db->prepare("SELECT COUNT(*) AS total,MAX(requested_at) AS latest FROM check_in_requests WHERE service_session_id=? AND status='PENDING'");$pending->execute([$sessionId]);$request=$pending->fetch()?:[];$requestCount=(int)($request['total']??0);if($requestCount){$latest=(string)($request['latest']??'pending');$items[]=['id'=>"pickup-code-request-{$sessionId}-{$latest}",'kind'=>'PICKUP','severity'=>'URGENT','title'=>"{$requestCount} parent ".($requestCount===1?'is':'are').' waiting for pickup-code approval','detail'=>($service['name']??'Selected service').' · Review the parent check-in request now','href'=>"/account/check-in?serviceSessionId={$sessionId}"];}}}catch(Throwable){}}
    try{api_followup_sync_cases($db,$campus);$where=['fc.campus_id=?',"fc.status IN ('NEEDS_FOLLOW_UP','COULDNT_REACH')"];$params=[$campus];if(!$followUpLead){$where[]='fc.owner_staff_user_id=?';$params[]=$actor['id'];}$filter=' WHERE '.implode(' AND ',$where);$cases=$db->prepare("SELECT COUNT(DISTINCT fc.id) AS cases,COUNT(DISTINCT cc.child_id) AS children FROM follow_up_cases fc JOIN follow_up_case_children cc ON cc.follow_up_case_id=fc.id$filter");$cases->execute($params);$follow=$cases->fetch()?:[];$caseCount=(int)($follow['cases']??0);$childCount=(int)($follow['children']??0);if($caseCount)$items[]=['id'=>"follow-up-{$caseCount}-{$childCount}",'kind'=>'FOLLOW_UP','severity'=>'HIGH','title'=>"{$childCount} child".($childCount===1?' needs':'ren need').' follow-up','detail'=>$followUpLead?"{$caseCount} family ".($caseCount===1?'case remains':'cases remain').' across the follow-up team':"{$caseCount} family ".($caseCount===1?'case is':'cases are').' assigned to you','href'=>'/account/relations'];}catch(Throwable){}
    if($isSuper){$classes=$db->prepare('SELECT COUNT(*) FROM children c JOIN families f ON f.id=c.family_id WHERE f.campus_id=? AND c.is_active=1 AND c.class_assignment_required=1');$classes->execute([$campus]);$count=(int)$classes->fetchColumn();if($count)$items[]=['id'=>"class-assignment-{$count}",'kind'=>'CLASS','severity'=>'HIGH','title'=>"{$count} child".($count===1?' needs':'ren need').' a class assignment','detail'=>'New registrations need a classroom before their next service','href'=>'/account/children'];$month=date('Y-m');try{$unfilled=$db->prepare("SELECT COUNT(*) FROM roster_duty_slots rds JOIN roster_month_states rms ON rms.campus_id=rds.campus_id AND rms.roster_month=? WHERE rds.campus_id=? AND rds.assignment_date>=? AND rds.assignment_date<DATE_ADD(?,INTERVAL 1 MONTH) AND rds.assignment_id IS NULL");$start=$month.'-01';$unfilled->execute([$start,$campus,$start,$start]);$count=(int)$unfilled->fetchColumn();if($count)$items[]=['id'=>"roster-gap-{$month}-{$count}",'kind'=>'ROSTER','severity'=>'MEDIUM','title'=>"{$count} roster ".($count===1?'duty is':'duties are').' unfilled','detail'=>'This month’s team plan still has open responsibilities','href'=>'/account/roster'];}catch(Throwable){}}
    /* Birthday reminders are generated at read time, so every active teammate sees
       the same greeting without relying on a fragile browser-only timer. */
    /* Check-in requests are operational notifications for the rostered service
       leads, not class-scoped pickup notices. Scan the selected service and, when
       no service was explicitly selected, both services for today's Lagos date. */
    try {
        $leadServices=[];
        if($requestedSessionId&&$service){$leadServices[]=$service;}
        else {
            $today=(new DateTimeImmutable('now',new DateTimeZone('Africa/Lagos')))->format('Y-m-d');
            $lead=$db->prepare('SELECT id,name,service_date AS serviceDate FROM service_sessions WHERE campus_id=? AND service_date=? AND service_type IS NOT NULL ORDER BY starts_at');
            $lead->execute([$campus,$today]);$leadServices=$lead->fetchAll();
        }
        foreach($leadServices as $leadService){
            $leadSessionId=(int)$leadService['id'];
            if(!api_can_operate_checkin($db,$actor,$leadSessionId))continue;
            $pending=$db->prepare("SELECT COUNT(*) AS total,MAX(requested_at) AS latest FROM check_in_requests WHERE service_session_id=? AND campus_id=? AND status='PENDING'");
            $pending->execute([$leadSessionId,$campus]);$request=$pending->fetch()?:[];$requestCount=(int)($request['total']??0);
            if($requestCount){$latest=(string)($request['latest']??'pending');$items[]=['id'=>"pickup-code-request-{$leadSessionId}-{$latest}",'kind'=>'PICKUP','severity'=>'URGENT','title'=>"{$requestCount} parent ".($requestCount===1?'is':'are').' waiting for pickup-code approval','detail'=>($leadService['name']??'Selected service').' · Review the parent check-in request now','href'=>"/account/check-in?serviceSessionId={$leadSessionId}"];}
        }
    } catch(Throwable) {}
    try{$birthdays=$db->prepare("SELECT s.id,COALESCE(NULLIF(TRIM(CONCAT(COALESCE(p.title,''),' ',COALESCE(p.first_name,''),' ',COALESCE(p.last_name,''))),''),s.name) AS teacherName FROM staff_users s JOIN teacher_profiles p ON p.staff_user_id=s.id WHERE s.campus_id=? AND s.is_active=1 AND p.birth_date IS NOT NULL AND DATE_FORMAT(p.birth_date,'%m-%d')=DATE_FORMAT(CURDATE(),'%m-%d') ORDER BY teacherName");$birthdays->execute([$campus]);foreach($birthdays->fetchAll() as $birthday){$items[]=['id'=>'birthday-'.(int)$birthday['id'].'-'.date('Ymd'),'kind'=>'TEAM','severity'=>'MEDIUM','title'=>'Happy birthday, '.$birthday['teacherName'].'!','detail'=>'Celebrate a member of the TribePetra Kids team today.','href'=>'/account/team?member='.(int)$birthday['id']];}}catch(Throwable){}
    /* An in-app prompt becomes visible to an onboarded colleague after their shared
       service has ended, until leadership completes that probation-week review. */
    try{$now=new DateTimeImmutable('now',new DateTimeZone('Africa/Lagos'));if($now->format('w')==='0'){$due=$db->prepare("SELECT ra2.user_id AS probationTeacherId,COALESCE(NULLIF(TRIM(CONCAT(COALESCE(tp.title,''),' ',COALESCE(tp.first_name,''),' ',COALESCE(tp.last_name,''))),''),trainee.name) AS teacherName,ra2.assignment_date AS serviceDate,ss.service_type AS serviceType FROM roster_assignments ra1 JOIN roster_assignments ra2 ON ra2.assignment_date=ra1.assignment_date AND COALESCE(ra2.service_session_id,0)=COALESCE(ra1.service_session_id,0) JOIN staff_users trainee ON trainee.id=ra2.user_id JOIN staff_onboarding_profiles trainee_onboarding ON trainee_onboarding.staff_user_id=trainee.id AND trainee_onboarding.onboarding_status='PROBATION' JOIN staff_onboarding_profiles reviewer_onboarding ON reviewer_onboarding.staff_user_id=ra1.user_id AND reviewer_onboarding.onboarding_status='ONBOARDED' LEFT JOIN teacher_profiles tp ON tp.staff_user_id=trainee.id LEFT JOIN service_sessions ss ON ss.id=ra2.service_session_id LEFT JOIN staff_probation_weekly_logs review ON review.staff_user_id=ra2.user_id AND review.service_date=ra2.assignment_date AND review.super_admin_signed_at IS NOT NULL WHERE ra1.user_id=? AND ra1.status NOT IN ('CANCELLED','REPLACED','ABSENT') AND ra2.status NOT IN ('CANCELLED','REPLACED','ABSENT') AND review.id IS NULL AND ra2.assignment_date=CURDATE()");$due->execute([$actor['id']]);foreach($due->fetchAll() as $review){$cutoff=($review['serviceType']??'')==='SECOND_SERVICE'?'12:30:00':'10:30:00';if($now>=new DateTimeImmutable($review['serviceDate'].' '.$cutoff,new DateTimeZone('Africa/Lagos')))$items[]=['id'=>'probation-sign-'.(int)$review['probationTeacherId'].'-'.$review['serviceDate'],'kind'=>'TEAM','severity'=>'HIGH','title'=>'Sign '.$review['teacherName']."’s onboarding review",'detail'=>'You served together today. Please add your attendance sign-off.','href'=>'/account/team?member='.(int)$review['probationTeacherId']];}}}catch(Throwable){}
    $unique=[];foreach($items as $item)$unique[$item['id']]=$item;$items=array_values($unique);$rank=['URGENT'=>0,'HIGH'=>1,'MEDIUM'=>2];usort($items,fn($a,$b)=>($rank[$a['severity']]??9)<=>($rank[$b['severity']]??9));api_ok(['items'=>$items,'scope'=>$isSuper?'CAMPUS':'ASSIGNED_CLASSES','serviceSessionId'=>$sessionId?:null]);
}
function api_is_head_of_service(PDO $db, array $actor, int $serviceSessionId): bool {
    $s=$db->prepare("SELECT 1
        FROM roster_assignments ra
        JOIN duty_types dt ON dt.id=ra.duty_type_id
        JOIN service_sessions target ON target.id=? AND target.campus_id=?
        LEFT JOIN service_sessions assigned ON assigned.id=ra.service_session_id
        WHERE ra.user_id=?
          /* Attendance is the operational head-of-service duty for check-in
             and attendance workflows, so it receives the same authority. */
          AND dt.code IN ('ATTENDANCE','HEAD_OF_SERVICE','ASSISTANT_HEAD_OF_SERVICE_1','ASSISTANT_HEAD_OF_SERVICE_2')
          AND ra.status NOT IN ('CANCELLED','REPLACED','ABSENT')
          AND ra.assignment_date=target.service_date
          AND (ra.service_session_id=? OR ra.service_session_id IS NULL OR assigned.service_type=target.service_type)
        LIMIT 1");
    $s->execute([$serviceSessionId,$actor['campus_id'],$actor['id'],$serviceSessionId]); return (bool)$s->fetchColumn();
}
function api_people_permissions(PDO $db): never {
    $actor=api_actor($db);api_ok(['canViewPeople'=>api_can_view_people_directory($db,$actor),'canEditPeople'=>$actor['access_level']==='TPK_SUPER_ADMIN']);
}
function api_can_view_checkin(PDO $db, array $actor, int $serviceSessionId): bool {
    $s=$db->prepare('SELECT 1 FROM service_sessions WHERE id=? AND campus_id=?');
    $s->execute([$serviceSessionId,$actor['campus_id']]);return (bool)$s->fetchColumn();
}
function api_can_operate_sunday(PDO $db, array $actor, int $serviceSessionId): bool {
    if($actor['access_level']==='TPK_SUPER_ADMIN')return true;
    $s=$db->prepare("SELECT 1 FROM roster_assignments ra JOIN duty_types dt ON dt.id=ra.duty_type_id JOIN service_sessions target ON target.id=? AND target.campus_id=? LEFT JOIN service_sessions assigned ON assigned.id=ra.service_session_id WHERE ra.user_id=? AND dt.code IN ('ASSEMBLY','ATTENDANCE','HEAD_OF_SERVICE','ASSISTANT_HEAD_OF_SERVICE_1','ASSISTANT_HEAD_OF_SERVICE_2') AND ra.status NOT IN ('CANCELLED','REPLACED','ABSENT') AND ra.assignment_date=target.service_date AND (ra.service_session_id=? OR ra.service_session_id IS NULL OR assigned.service_type=target.service_type) LIMIT 1");
    $s->execute([$serviceSessionId,$actor['campus_id'],$actor['id'],$serviceSessionId]);return(bool)$s->fetchColumn();
}
function api_checkin_window_open(PDO $db,int $serviceSessionId): bool {
    $s=$db->prepare("SELECT is_open FROM service_sessions WHERE id=? AND service_type IS NOT NULL");$s->execute([$serviceSessionId]);$service=$s->fetch();
    return (bool)($service && (int)$service['is_open'] === 1);
}
function api_can_operate_checkin(PDO $db,array $actor,int $serviceSessionId): bool { return $actor['access_level']==='TPK_SUPER_ADMIN'||api_is_head_of_service($db,$actor,$serviceSessionId); }
function api_can_assisted_checkin(PDO $db,array $actor,int $serviceSessionId): bool {
    /* Desk check-in is an authorised staff data-entry tool. Unlike public
       parent check-in, it must remain usable on weekdays and after the live
       Sunday window so staff can register children and repair records. */
    return $actor['access_level'] === 'TPK_SUPER_ADMIN' || api_is_head_of_service($db, $actor, $serviceSessionId);
}
/**
 * Repair requests created by the old service-selection bug. Before the
 * time-aware public check-in route shipped, requests made after the second
 * service opened could be stored against First Service. Keep the request and
 * its child links intact, but move still-pending requests to the real
 * same-day Second Service so the assigned Head/Assistants can approve them.
 */
function api_reconcile_stale_checkin_requests(PDO $db, int $campusId): void {
  $stmt = $db->prepare("UPDATE check_in_requests r
    JOIN service_sessions old_session ON old_session.id=r.service_session_id
    JOIN service_sessions second_session
      ON second_session.campus_id=r.campus_id
     AND second_session.service_date=old_session.service_date
     AND second_session.service_type='SECOND_SERVICE'
    SET r.service_session_id=second_session.id
    WHERE r.campus_id=?
      AND r.status='PENDING'
      AND old_session.service_type='FIRST_SERVICE'
      AND DATE(r.requested_at)=old_session.service_date
      AND r.requested_at>=second_session.starts_at");
  $stmt->execute([$campusId]);
}

function api_checkin_request_rows(PDO $db, int $sessionId): array {
    $s=$db->prepare("SELECT r.id,r.status,r.requested_at AS requestedAt,r.approved_at AS approvedAt,r.child_ids_json,r.request_token AS requestToken,g.first_name AS guardianFirstName,g.last_name AS guardianLastName,g.phone AS guardianPhone,f.surname,pc.display_code AS pickupCode,pc.qr_token AS qrToken FROM check_in_requests r JOIN guardians g ON g.id=r.guardian_id JOIN families f ON f.id=r.family_id LEFT JOIN service_pickup_codes pc ON pc.id=r.pickup_code_id WHERE r.service_session_id=? ORDER BY r.status='PENDING' DESC,r.requested_at DESC");
    $s->execute([$sessionId]);$rows=$s->fetchAll();
    foreach($rows as &$row){$ids=json_decode((string)$row['child_ids_json'],true);$ids=is_array($ids)?array_values(array_filter(array_map('intval',$ids))):[];$row['children']=[];if($ids){$marks=implode(',',array_fill(0,count($ids),'?'));$c=$db->prepare("SELECT id,first_name AS firstName,last_name AS lastName FROM children WHERE id IN ($marks) ORDER BY first_name");$c->execute($ids);$row['children']=$c->fetchAll();}unset($row['child_ids_json']);$row['ticketUrl']=!empty($row['qrToken'])?tpk_pickup_ticket_url($row['qrToken']):null;unset($row['qrToken']);}
    unset($row);return $rows;
}
function api_checkin_requests(PDO $db): never {
    $actor=api_actor($db);api_reconcile_stale_checkin_requests($db,(int)$actor['campus_id']);$sessionId=(int)($_GET['serviceSessionId']??0);
    if(!$sessionId){$session=api_current_service($db,(int)$actor['campus_id']);$sessionId=(int)($session['id']??0);}
    if(!$sessionId) api_ok(['serviceSessionId'=>null,'canApprove'=>false,'items'=>[]]);
    if(!api_can_view_checkin($db,$actor,$sessionId)) api_error('FORBIDDEN','This service is not available for your campus.',403);
    $canApprove=api_can_operate_checkin($db,$actor,$sessionId);
    if(!$canApprove) api_ok(['serviceSessionId'=>$sessionId,'canApprove'=>false,'items'=>[]]);
    api_ok(['serviceSessionId'=>$sessionId,'canApprove'=>$canApprove,'items'=>api_checkin_request_rows($db,$sessionId)]);
}
function api_approve_checkin_request(PDO $db, int $requestId): never {
    $actor=api_actor($db);api_reconcile_stale_checkin_requests($db,(int)$actor['campus_id']);$db->beginTransaction();
    try {
        $s=$db->prepare('SELECT r.*,ss.campus_id FROM check_in_requests r JOIN service_sessions ss ON ss.id=r.service_session_id WHERE r.id=? FOR UPDATE');$s->execute([$requestId]);$request=$s->fetch();
        if(!$request || (int)$request['campus_id']!==(int)$actor['campus_id']) { $db->rollBack(); api_error('CHECKIN_REQUEST_NOT_FOUND','This check-in request is not available.',404); }
        if(!api_can_operate_checkin($db,$actor,(int)$request['service_session_id'])) { $db->rollBack(); api_error('FORBIDDEN','You are not assigned to operate this service.',403); }
        if($request['status']!=='PENDING') { $db->rollBack(); api_error('CHECKIN_REQUEST_ALREADY_DECIDED','This request has already been '.$request['status'].'.',409); }
        $ids=json_decode((string)$request['child_ids_json'],true);$ids=is_array($ids)?array_values(array_filter(array_map('intval',$ids))):[];
        if(!$ids){$db->rollBack();api_error('CHECKIN_REQUEST_INVALID','This request has no children.',422);}
        $marks=implode(',',array_fill(0,count($ids),'?'));$children=$db->prepare("SELECT id,class_id,is_first_visit,first_name,last_name FROM children WHERE family_id=? AND id IN ($marks) AND is_active=1 FOR UPDATE");$children->execute(array_merge([(int)$request['family_id']],$ids));$rows=$children->fetchAll();
        if(count($rows)!==count($ids)){$db->rollBack();api_error('CHECKIN_REQUEST_INVALID','One or more children are no longer available for this request.',422);}
        foreach($rows as $child)if(!$child['class_id']){$db->rollBack();api_error('CLASS_ASSIGNMENT_REQUIRED',trim($child['first_name'].' '.$child['last_name']).' needs a class assignment before approval.',409);}
        /* A previous interrupted check-in can leave a duplicate attendance row
           without a timestamp. Approval repairs that row so the child becomes
           a normal, traceable arrival instead of remaining a ghost record. */
        foreach($rows as $child){$db->prepare("UPDATE attendance SET checked_in_at=COALESCE(checked_in_at,NOW()),check_in_request_id=? WHERE service_session_id=? AND child_id=? AND status='CHECKED_IN' AND checked_in_at IS NULL")->execute([$requestId,(int)$request['service_session_id'],(int)$child['id']]);}
        foreach($rows as $child){$db->prepare("INSERT INTO attendance(service_session_id,check_in_request_id,child_id,class_id,status,source,is_first_visit,checked_in_at) VALUES(?,?,?,?,'CHECKED_IN','PARENT_QR',?,NOW()) ON DUPLICATE KEY UPDATE check_in_request_id=VALUES(check_in_request_id),class_id=VALUES(class_id),source='PARENT_QR',is_first_visit=VALUES(is_first_visit),checked_in_at=COALESCE(checked_in_at,NOW()),status=IF(status='PICKED_UP',status,'CHECKED_IN')")->execute([(int)$request['service_session_id'],$requestId,(int)$child['id'],(int)$child['class_id'],(int)$child['is_first_visit']]);}
        $pickup=tpk_issue_pickup_code($db,(int)$request['service_session_id'],(int)$request['family_id'],(int)$request['guardian_id']);
        $db->prepare("UPDATE check_in_requests SET status='APPROVED',approved_at=NOW(),approved_by_staff_user_id=?,pickup_code_id=? WHERE id=?")->execute([$actor['id'],$pickup['id'],$requestId]);
        api_audit($db,$actor,'CHECKIN_REQUEST_APPROVED','CheckInRequest',$requestId,['pickupCode'=>$pickup['code'],'children'=>array_column($rows,'id')]);
        $phone=$db->prepare('SELECT phone,secondary_phone FROM guardians WHERE id=?');$phone->execute([(int)$request['guardian_id']]);$guardian=$phone->fetch()?:[];
        $db->commit();tpk_send_pickup_code($db,(int)$pickup['id'],[$guardian['phone']??null,$guardian['secondary_phone']??null],$pickup['code'],$pickup['ticketUrl']);
        api_ok(['id'=>$requestId,'status'=>'APPROVED','pickupCode'=>$pickup['code'],'pickupTicketUrl'=>$pickup['ticketUrl'],'childrenApproved'=>count($rows)]);
    } catch (Throwable $e) { if($db->inTransaction())$db->rollBack(); throw $e; }
}
function api_checkins(PDO $db): never {
    $actor=api_actor($db);$sessionId=(int)($_GET['serviceSessionId']??0);
    if(!$sessionId){$current=api_current_service($db,(int)$actor['campus_id']);$sessionId=(int)($current['id']??0);}
    if(!$sessionId)api_ok(['serviceSessionId'=>null,'canViewCheckin'=>false,'canOperate'=>false,'canAssistedCheckin'=>false,'items'=>[]]);
    if(!api_can_view_checkin($db,$actor,$sessionId))api_error('FORBIDDEN','This service is not available for your campus.',403);
    $canOperate=api_can_operate_checkin($db,$actor,$sessionId);
    $canAssistedCheckin=api_can_assisted_checkin($db,$actor,$sessionId);
    /* All campus teachers see arrivals. Mutations remain service-lead-only;
       pickup bearer tokens must never be exposed through the read-only table. */
    $allowed=null;
    $where=['a.service_session_id=?','a.checked_in_at IS NOT NULL',"a.status IN ('CHECKED_IN','PICKUP_REQUESTED','PICKED_UP')", "(a.source='ASSISTED' OR cir.status='APPROVED' OR a.check_in_request_id IS NULL)"];$params=[$sessionId];
    if($allowed!==null){if(!$allowed)api_ok(['serviceSessionId'=>$sessionId,'canViewCheckin'=>true,'canOperate'=>$canOperate,'canAssistedCheckin'=>$canAssistedCheckin,'items'=>[]]);$where[]='a.class_id IN ('.implode(',',array_fill(0,count($allowed),'?')).')';$params=array_merge($params,$allowed);}
    if(($q=trim((string)($_GET['search']??'')))!==''){$where[]='(c.first_name LIKE ? OR c.last_name LIKE ? OR g.first_name LIKE ? OR g.last_name LIKE ?)';$params=array_merge($params,["%$q%","%$q%","%$q%","%$q%"]);}
    $sql="SELECT a.id,c.id AS childId,c.first_name AS firstName,c.last_name AS lastName,c.gender,cl.name AS className,a.status,a.source,a.checked_in_at AS checkedInAt,a.is_first_visit AS firstVisit,g.first_name AS guardianFirstName,g.last_name AS guardianLastName,cir.id AS checkInRequestId,pc.qr_token AS ticketToken FROM attendance a JOIN children c ON c.id=a.child_id LEFT JOIN classes cl ON cl.id=a.class_id LEFT JOIN child_guardians cg ON cg.child_id=c.id AND cg.is_primary=1 LEFT JOIN guardians g ON g.id=cg.guardian_id LEFT JOIN check_in_requests cir ON cir.id=a.check_in_request_id LEFT JOIN service_pickup_codes pc ON pc.service_session_id=a.service_session_id AND pc.family_id=c.family_id WHERE ".implode(' AND ',$where).' ORDER BY a.checked_in_at DESC';$s=$db->prepare($sql);$s->execute($params);$items=$s->fetchAll();foreach($items as &$item){$item['checkInFormUrl']=$canOperate&&!empty($item['ticketToken'])?tpk_pickup_ticket_url($item['ticketToken']):null;unset($item['ticketToken']);}unset($item);api_ok(['serviceSessionId'=>$sessionId,'canViewCheckin'=>true,'canOperate'=>$canOperate,'canAssistedCheckin'=>$canAssistedCheckin,'items'=>$items]);
}
/** A staff-entered arrival is intentionally separate from the parent approval queue:
 * a logged-in TPK team member has checked the family in at the desk and can hand
 * the pickup ticket over immediately. */
function api_assisted_family_lookup(PDO $db): never {
    $actor=api_actor($db);$serviceId=(int)($_GET['serviceSessionId']??0);
    if(!api_can_assisted_checkin($db,$actor,$serviceId))api_error('FORBIDDEN','You are not authorised for desk check-in for this service.',403);
    $phone=api_phone($_GET['phone']??null);if(!$phone)api_error('VALIDATION_ERROR','Enter a complete Nigerian guardian phone number.',422);
    $rows=$db->prepare('SELECT g.id AS guardianId,g.family_id AS familyId,g.first_name AS firstName,g.last_name AS lastName,g.phone,g.secondary_phone,f.surname AS familyName FROM guardians g JOIN families f ON f.id=g.family_id WHERE f.campus_id=? AND f.is_active=1 ORDER BY g.is_primary DESC,g.id');
    $rows->execute([$actor['campus_id']]);$matches=[];$seen=[];
    foreach($rows->fetchAll() as $row){if(api_phone($row['phone'])!==$phone&&api_phone($row['secondary_phone']??null)!==$phone)continue;if(isset($seen[$row['familyId']]))continue;$seen[$row['familyId']]=true;unset($row['phone'],$row['secondary_phone']);$matches[]=$row;}
    api_ok($matches);
}
function api_assisted_checkin(PDO $db): never {
    $actor=api_actor($db);$v=api_input();$sessionId=(int)($v['serviceSessionId']??0);$guardian=$v['guardian']??[];$children=$v['children']??[];$pickupInput=$v['pickup']??['mode'=>'SELF'];$returningFamilyId=(int)($v['registeredFamilyId']??0);$returningGuardianId=(int)($v['registeredGuardianId']??0);
    if(!$sessionId||!is_array($guardian)||!is_array($children)||!$children)api_error('VALIDATION_ERROR','Choose a service and provide one or more children with their parent or guardian.',422);
    $session=$db->prepare("SELECT id,campus_id FROM service_sessions WHERE id=? AND campus_id=? AND service_type IS NOT NULL");$session->execute([$sessionId,$actor['campus_id']]);if(!$session->fetch())api_error('SERVICE_SESSION_NOT_FOUND','Choose First Service or Second Service.',422);if(!api_can_assisted_checkin($db,$actor,$sessionId))api_error('FORBIDDEN','Assisted check-in is available only to the Super Admin or the Head/Assistant assigned to this service.',403);
    // Returning check-in uses saved identities, never caller-supplied profile edits.
    if($returningFamilyId){
        $savedGuardian=$db->prepare('SELECT g.id,g.family_id,g.first_name AS firstName,g.last_name AS lastName,g.phone,g.secondary_phone AS secondaryPhone,g.email,g.relationship,f.home_address AS address FROM guardians g JOIN families f ON f.id=g.family_id WHERE g.id=? AND g.family_id=? AND f.campus_id=? AND f.is_active=1');
        $savedGuardian->execute([$returningGuardianId,$returningFamilyId,$actor['campus_id']]);$guardian=$savedGuardian->fetch();
        if(!$guardian)api_error('FAMILY_NOT_AVAILABLE','Choose a registered guardian at this campus.',422);
        $savedChildren=[];$seen=[];foreach($children as $child){
            $id=(int)($child['id']??0);if(!$id||isset($seen[$id]))api_error('VALIDATION_ERROR','Select each arriving child only once.',422);$seen[$id]=true;
            $savedChild=$db->prepare('SELECT id,first_name AS firstName,last_name AS lastName,date_of_birth AS dateOfBirth,gender,class_id AS classId FROM children WHERE id=? AND family_id=? AND is_active=1');
            $savedChild->execute([$id,$returningFamilyId]);$saved=$savedChild->fetch();if(!$saved)api_error('CHILD_NOT_AVAILABLE','Select an active child from this registered family.',422);$savedChildren[]=$saved;
        }$children=$savedChildren;
    }
    if($ageError=tpk_registration_age_error($children))api_error($ageError['code'],$ageError['message'],422);
    $first=trim((string)($guardian['firstName']??''));$last=trim((string)($guardian['lastName']??''));$relationship=trim((string)($guardian['relationship']??''));$phone=api_phone($guardian['phone']??null);$secondary=api_phone($guardian['secondaryPhone']??null);$email=trim((string)($guardian['email']??''));$address=trim((string)($guardian['address']??'') );
if(!$returningFamilyId&&(!$first||!$last||!$relationship||!$phone||!$address))api_error('VALIDATION_ERROR','Complete the parent or guardian fields, including a valid Nigerian phone number and home address.',422);if(!$returningFamilyId&&$email!==''&&!filter_var($email,FILTER_VALIDATE_EMAIL))api_error('VALIDATION_ERROR','Enter a valid email address or leave it blank.',422);
    $pickupMode=strtoupper((string)($pickupInput['mode']??'SELF'));if(!in_array($pickupMode,['SELF','OTHER'],true))api_error('VALIDATION_ERROR','Choose who will collect the children.',422);$pickerName=trim((string)($pickupInput['fullName']??''));$pickerRelationship=trim((string)($pickupInput['relationship']??''));$pickerPhone=api_phone($pickupInput['phone']??null);if($pickupMode==='OTHER'&&(!$pickerName||!$pickerRelationship||!$pickerPhone))api_error('VALIDATION_ERROR','Complete the authorised pickup person’s details.',422);
    $db->beginTransaction();try{
        $rows=$db->prepare('SELECT g.id,g.family_id,g.phone,g.secondary_phone FROM guardians g JOIN families f ON f.id=g.family_id WHERE f.campus_id=?');$rows->execute([$actor['campus_id']]);$existing=null;foreach($rows->fetchAll() as $row)if(api_phone($row['phone'])===$phone||($secondary&&api_phone($row['phone'])===$secondary)||api_phone($row['secondary_phone']??null)===$phone||($secondary&&api_phone($row['secondary_phone']??null)===$secondary)){$existing=$row;break;}
        if($returningFamilyId){$guardianId=$returningGuardianId;$familyId=$returningFamilyId;}
        elseif($existing){api_error('REGISTERED_FAMILY_FOUND','This phone number belongs to a registered family. Load their saved details before checking in so their profiles remain unchanged.',409);}
        else {$code='';do{$code='TPK-'.date('Y').'-'.strtoupper(bin2hex(random_bytes(3)));$exists=$db->prepare('SELECT 1 FROM families WHERE family_code=?');$exists->execute([$code]);}while($exists->fetchColumn());$db->prepare('INSERT INTO families(campus_id,family_code,surname,phone,email,home_address) VALUES(?,?,?,?,?,?)')->execute([$actor['campus_id'],$code,$last,$phone,$email?:null,$address]);$familyId=(int)$db->lastInsertId();$db->prepare('INSERT INTO guardians(family_id,first_name,last_name,phone,secondary_phone,email,relationship,is_primary,is_authorized) VALUES(?,?,?,?,?,?,?,?,?)')->execute([$familyId,$first,$last,$phone,$secondary?:null,$email?:null,$relationship,1,1]);$guardianId=(int)$db->lastInsertId();}
        if($pickupMode==='OTHER'){[$pickerFirst,$pickerLast]=array_pad(preg_split('/\s+/', $pickerName,2)?:[],2,'');$existingPicker=$db->prepare('SELECT id FROM authorized_pickups WHERE family_id=? AND first_name=? AND last_name=? AND is_active=1 LIMIT 1');$existingPicker->execute([$familyId,$pickerFirst,$pickerLast]);if($pickerId=(int)$existingPicker->fetchColumn())$db->prepare('UPDATE authorized_pickups SET phone=?,relationship=? WHERE id=?')->execute([$pickerPhone,$pickerRelationship,$pickerId]);else $db->prepare('INSERT INTO authorized_pickups(family_id,first_name,last_name,phone,relationship,is_active) VALUES(?,?,?,?,?,1)')->execute([$familyId,$pickerFirst,$pickerLast,$pickerPhone,$pickerRelationship]);}
$childIds=[];$checked=[];foreach($children as $index=>$child){if(!is_array($child))api_error('VALIDATION_ERROR','Each child needs a name and date of birth.',422);$childFirst=trim((string)($child['firstName']??''));$childLast=trim((string)($child['lastName']??''));$dob=trim((string)($child['dateOfBirth']??''));$gender=strtoupper(trim((string)($child['gender']??'')));$care=trim((string)($child['careInformation']??''));$requestedClassId=(int)($child['classId']??0);if(!$returningFamilyId&&(!$childFirst||!$childLast||!preg_match('/^\d{4}-\d{2}-\d{2}$/',$dob)||!in_array($gender,['MALE','FEMALE'],true)))api_error('VALIDATION_ERROR','Each child needs a first name, last name, date of birth, and Male or Female gender.',422);if($requestedClassId){$class=$db->prepare('SELECT id FROM classes WHERE id=? AND campus_id=? AND is_active=1');$class->execute([$requestedClassId,$actor['campus_id']]);if(!$class->fetchColumn())api_error('CLASS_NOT_AVAILABLE','Choose an active TPK class for this child.',422);}$existingChild=$db->prepare('SELECT id,class_id,is_first_visit FROM children WHERE '.($returningFamilyId?'id=? AND family_id=?':'family_id=? AND first_name=? AND last_name=? AND date_of_birth=?').' LIMIT 1 FOR UPDATE');$existingChild->execute($returningFamilyId?[(int)$child['id'],$familyId]:[$familyId,$childFirst,$childLast,$dob]);$saved=$existingChild->fetch();if($saved){$childId=(int)$saved['id'];$classId=$returningFamilyId?($saved['class_id']!==null?(int)$saved['class_id']:0):($requestedClassId?:($saved['class_id']!==null?(int)$saved['class_id']:0));$firstVisit=(int)$saved['is_first_visit'];if(!$returningFamilyId)$db->prepare('UPDATE children SET gender=?,class_id=CASE WHEN ? > 0 THEN ? ELSE class_id END,class_assignment_required=CASE WHEN ? > 0 THEN 0 ELSE class_assignment_required END WHERE id=?')->execute([$gender,$requestedClassId,$requestedClassId,$requestedClassId,$childId]);}else{if($returningFamilyId)api_error('CHILD_NOT_AVAILABLE','This child record changed. Please reload the family.',409);$birth=new DateTimeImmutable($dob);if($birth>new DateTimeImmutable('today'))api_error('VALIDATION_ERROR','A child date of birth cannot be in the future.',422);if(!$requestedClassId){$age=$birth->diff(new DateTimeImmutable('today'))->y;$class=$db->prepare('SELECT id FROM classes WHERE campus_id=? AND is_active=1 AND min_age IS NOT NULL AND max_age IS NOT NULL AND ? BETWEEN min_age AND max_age ORDER BY display_order,id LIMIT 1');$class->execute([$actor['campus_id'],$age]);$requestedClassId=(int)$class->fetchColumn();}if(!$requestedClassId)api_error('CLASS_NOT_AVAILABLE','Choose an active TPK class for this child or review the class age ranges.',422);$classId=$requestedClassId;$db->prepare('INSERT INTO children(family_id,class_id,first_name,last_name,date_of_birth,gender,is_active,is_first_visit,class_assignment_required,source_system,source_record_key) VALUES(?,?,?,?,?,?,?,?,?,?,?)')->execute([$familyId,$classId,$childFirst,$childLast,$dob,$gender,1,1,0,'staff-assisted-checkin',date('c').':'.$index]);$childId=(int)$db->lastInsertId();$firstVisit=1;$db->prepare('INSERT INTO child_guardians(child_id,guardian_id,relationship,is_primary,authorised_pickup) VALUES(?,?,?,?,?)')->execute([$childId,$guardianId,$relationship,1,1]);}
            if(!$classId)api_error('CLASS_ASSIGNMENT_REQUIRED','Choose an active TPK class for this child before saving the desk check-in.',422);if(!$returningFamilyId&&$care!=='')$db->prepare('INSERT INTO child_care_profiles(child_id,other_relevant_care_information) VALUES(?,?) ON DUPLICATE KEY UPDATE other_relevant_care_information=VALUES(other_relevant_care_information)')->execute([$childId,$care]);$db->prepare("INSERT INTO attendance(service_session_id,child_id,class_id,status,source,checked_in_by,is_first_visit,checked_in_at) VALUES(?,?,?,'CHECKED_IN','ASSISTED',?,?,NOW()) ON DUPLICATE KEY UPDATE class_id=VALUES(class_id),source='ASSISTED',checked_in_by=VALUES(checked_in_by),is_first_visit=VALUES(is_first_visit),checked_in_at=COALESCE(checked_in_at,NOW()),status=IF(status='PICKED_UP',status,'CHECKED_IN')")->execute([$sessionId,$childId,$classId,$actor['id'],$firstVisit]);$childIds[]=$childId;$checked[]=['id'=>$childId,'firstName'=>$childFirst,'lastName'=>$childLast];}
        $pickup=tpk_issue_pickup_code($db,$sessionId,$familyId,$guardianId);api_audit($db,$actor,'ASSISTED_CHECKIN_COMPLETED','PickupCode',(int)$pickup['id'],['guardianId'=>$guardianId,'childIds'=>$childIds]);$db->commit();api_ok(['familyId'=>$familyId,'guardianId'=>$guardianId,'children'=>$checked,'pickupCode'=>$pickup['code'],'pickupTicketUrl'=>$pickup['ticketUrl']],201);
    }catch(Throwable $e){if($db->inTransaction())$db->rollBack();throw $e;}
}
function api_pickup_code_lookup(PDO $db): never {
    $actor=api_actor($db);$value=trim((string)($_GET['code']??''));if(str_starts_with($value,'TPK-PICKUP:'))$value=substr($value,11);if($value==='')api_error('VALIDATION_ERROR','Scan a pickup QR code or enter a pickup code.',422);
    $where=preg_match('/^[a-f0-9]{64}$/i',$value)?'pc.qr_token=?':'pc.display_code=?';$s=$db->prepare("SELECT pc.id,pc.display_code AS pickupCode,pc.qr_token AS ticketToken,pc.collected_at AS collectedAt,f.surname,ss.name AS serviceName FROM service_pickup_codes pc JOIN families f ON f.id=pc.family_id JOIN service_sessions ss ON ss.id=pc.service_session_id WHERE ss.campus_id=? AND {$where} ORDER BY pc.id DESC LIMIT 1");$s->execute([$actor['campus_id'],$value]);$code=$s->fetch();if(!$code)api_error('PICKUP_CODE_NOT_FOUND','This pickup code is not available at this campus.',404);api_require_valid_pickup_code($db,(int)$code['id']);
    $children=$db->prepare("SELECT a.id AS attendanceId,c.first_name AS firstName,c.last_name AS lastName,cl.name AS className,a.status FROM attendance a JOIN children c ON c.id=a.child_id LEFT JOIN classes cl ON cl.id=a.class_id JOIN service_pickup_codes pc ON pc.service_session_id=a.service_session_id AND pc.family_id=c.family_id WHERE pc.id=? AND a.status IN ('CHECKED_IN','PICKUP_REQUESTED') ORDER BY c.first_name");$children->execute([$code['id']]);$code['children']=$children->fetchAll();$code['pickupTicketUrl']=tpk_pickup_ticket_url($code['ticketToken']);unset($code['ticketToken']);api_ok($code);
}
function api_assisted_pickup_lookup(PDO $db): never {
    $actor=api_actor($db);$v=api_input();$first=trim((string)($v['firstName']??''));$last=trim((string)($v['lastName']??''));$birthDate=trim((string)($v['dateOfBirth']??''));$serviceSessionId=(int)($v['serviceSessionId']??0);
    if($first===''||$last===''||!preg_match('/^\d{4}-\d{2}-\d{2}$/',$birthDate)) api_error('VALIDATION_ERROR','Enter the child’s first name, last name, and date of birth.',422);
    $sessionFilter=$serviceSessionId?' AND pc.service_session_id=?':'';$params=[$actor['campus_id'],$first,$last,$birthDate];if($serviceSessionId)$params[]=$serviceSessionId;
    $s=$db->prepare("SELECT pc.id,pc.display_code AS pickupCode,pc.qr_token AS ticketToken,pc.collected_at AS collectedAt,f.surname,ss.name AS serviceName FROM service_pickup_codes pc JOIN service_sessions ss ON ss.id=pc.service_session_id JOIN families f ON f.id=pc.family_id JOIN attendance a ON a.service_session_id=pc.service_session_id JOIN children c ON c.id=a.child_id AND c.family_id=pc.family_id WHERE ss.campus_id=? AND c.first_name=? AND c.last_name=? AND c.date_of_birth=? AND a.status IN ('CHECKED_IN','PICKUP_REQUESTED'){$sessionFilter} ORDER BY ss.service_date DESC,pc.id DESC LIMIT 1");$s->execute($params);$code=$s->fetch();
    if(!$code) api_error('ASSISTED_PICKUP_NOT_FOUND','We could not verify a checked-in child with those details.',404);
    api_require_valid_pickup_code($db,(int)$code['id']);
    $children=$db->prepare("SELECT a.id AS attendanceId,c.first_name AS firstName,c.last_name AS lastName,cl.name AS className,a.status FROM attendance a JOIN children c ON c.id=a.child_id LEFT JOIN classes cl ON cl.id=a.class_id JOIN service_pickup_codes pc ON pc.service_session_id=a.service_session_id AND pc.family_id=c.family_id WHERE pc.id=? AND a.status IN ('CHECKED_IN','PICKUP_REQUESTED') ORDER BY c.first_name");$children->execute([$code['id']]);$code['children']=$children->fetchAll();$code['pickupTicketUrl']=tpk_pickup_ticket_url($code['ticketToken']);unset($code['ticketToken']);
    api_audit($db,$actor,'PICKUP_ASSISTED_BIRTH_DATE_VERIFIED','PickupCode',(int)$code['id'],['pickupCode'=>$code['pickupCode']]);api_ok($code);
}
function api_complete_pickup_code(PDO $db,int $id): never {
    $v=api_input();$verificationMethod=(string)($v['verificationMethod']??'PICKUP_CODE');if(!in_array($verificationMethod,['PICKUP_CODE','QR_CODE','ASSISTED_BIRTH_DATE'],true))api_error('VALIDATION_ERROR','Use an approved pickup verification method.',422);
    $actor=api_actor($db);$s=$db->prepare("SELECT pc.id,pc.service_session_id,pc.family_id,pc.display_code,pc.collected_at FROM service_pickup_codes pc JOIN service_sessions ss ON ss.id=pc.service_session_id WHERE pc.id=? AND ss.campus_id=? FOR UPDATE");$s->execute([$id,$actor['campus_id']]);$code=$s->fetch();if(!$code)api_error('PICKUP_CODE_NOT_FOUND','This pickup code is not available.',404);api_require_valid_pickup_code($db,(int)$code['id']);if(!api_can_operate_sunday($db,$actor,(int)$code['service_session_id']))api_error('FORBIDDEN','Pick-up is read-only unless you are today’s Assembly lead.',403);if($code['collected_at'])api_error('PICKUP_ALREADY_COMPLETED','This pickup code has already been used.',409);
    $db->beginTransaction();try{api_require_valid_pickup_code($db,(int)$code['id']);$update=$db->prepare("UPDATE attendance a JOIN children c ON c.id=a.child_id SET a.status='PICKED_UP',a.picked_up_at=NOW() WHERE a.service_session_id=? AND c.family_id=? AND a.status IN ('CHECKED_IN','PICKUP_REQUESTED')");$update->execute([$code['service_session_id'],$code['family_id']]);$db->prepare('UPDATE service_pickup_codes SET collected_at=NOW(),collected_by_staff_user_id=? WHERE id=? AND collected_at IS NULL')->execute([$actor['id'],$id]);api_audit($db,$actor,'PICKUP_COMPLETED','PickupCode',$id,['pickupCode'=>$code['display_code'],'verificationMethod'=>$verificationMethod,'childrenReleased'=>$update->rowCount()]);$db->commit();api_ok(['pickupCode'=>$code['display_code'],'childrenReleased'=>$update->rowCount(),'completed'=>true]);}catch(Throwable $e){$db->rollBack();throw $e;}
}
function api_pickup_dashboard(PDO $db): never {
    $actor=api_actor($db);$serviceId=(int)($_GET['serviceSessionId']??0);$scope=strtoupper((string)($_GET['scope']??'CURRENT'));$month=trim((string)($_GET['month']??''));$year=trim((string)($_GET['year']??''));$zone=new DateTimeZone('Africa/Lagos');$today=new DateTimeImmutable('today',$zone);$current=null;$baseWhere=["ss.campus_id=?","ss.service_type IS NOT NULL"];$baseParams=[$actor['campus_id']];
    if($scope==='CURRENT'){$session=$serviceId?$db->prepare("SELECT id,name,service_date AS serviceDate FROM service_sessions WHERE id=? AND campus_id=? AND service_type IS NOT NULL LIMIT 1"):$db->prepare("SELECT id,name,service_date AS serviceDate FROM service_sessions WHERE campus_id=? AND service_type IS NOT NULL ORDER BY is_open DESC,service_date DESC,starts_at DESC,id DESC LIMIT 1");$session->execute($serviceId?[$serviceId,$actor['campus_id']]:[$actor['campus_id']]);$current=$session->fetch();if(!$current)api_ok(['service'=>null,'canOperate'=>false,'checkedIn'=>0,'pickedUp'=>0,'stillPresent'=>0,'items'=>[],'scope'=>$scope]);if(tpk_is_single_service_date((string)$current['serviceDate'])){$baseWhere[]='ss.service_date=?';$baseParams[]=$current['serviceDate'];}else{$baseWhere[]='a.service_session_id=?';$baseParams[]=(int)$current['id'];}}
    elseif($scope==='LAST_SUNDAY'){$last=$today->modify('last sunday')->format('Y-m-d');$baseWhere[]='ss.service_date=?';$baseParams[]=$last;}
    elseif($scope==='MONTH'){if(!preg_match('/^\d{4}-\d{2}$/',$month))api_error('VALIDATION_ERROR','Choose a valid history month.',422);$from=$month.'-01';$baseWhere[]='ss.service_date>=? AND ss.service_date<DATE_ADD(?,INTERVAL 1 MONTH)';$baseParams[]=$from;$baseParams[]=$from;}
    elseif($scope==='YEAR'){if(!preg_match('/^\d{4}$/',$year))api_error('VALIDATION_ERROR','Choose a valid history year.',422);$from=$year.'-01-01';$baseWhere[]='ss.service_date>=? AND ss.service_date<DATE_ADD(?,INTERVAL 1 YEAR)';$baseParams[]=$from;$baseParams[]=$from;}
    else api_error('VALIDATION_ERROR','Choose a valid pickup history filter.',422);
    $countSql="SELECT COUNT(*) AS checkedIn,SUM(a.status='PICKED_UP') AS pickedUp FROM attendance a JOIN service_sessions ss ON ss.id=a.service_session_id WHERE ".implode(' AND ',$baseWhere);$counts=$db->prepare($countSql);$counts->execute($baseParams);$summary=$counts->fetch()?:[];
    $where=$baseWhere;$params=$baseParams;if(($search=trim((string)($_GET['search']??'')))!==''){$where[]='(c.first_name LIKE ? OR c.last_name LIKE ? OR EXISTS (SELECT 1 FROM child_guardians search_cg JOIN guardians search_g ON search_g.id=search_cg.guardian_id WHERE search_cg.child_id=c.id AND (search_g.first_name LIKE ? OR search_g.last_name LIKE ? OR search_g.phone LIKE ?)))';$params=array_merge($params,["%$search%","%$search%","%$search%","%$search%","%$search%"]);}if(($classId=(int)($_GET['classId']??0))>0){$where[]='a.class_id=?';$params[]=$classId;}
    $status=strtoupper((string)($_GET['status']??'PRESENT'));if(!in_array($status,['PRESENT','COMPLETED'],true))$status='PRESENT';$where[]=$status==='COMPLETED'?"a.status='PICKED_UP'":"a.status IN ('CHECKED_IN','PICKUP_REQUESTED')";
    $sql="SELECT a.id AS attendanceId,a.status,a.checked_in_at AS checkedInAt,a.picked_up_at AS pickedUpAt,ss.service_date AS serviceDate,ss.name AS serviceName,c.id AS childId,c.first_name AS firstName,c.last_name AS lastName,cl.name AS className,COALESCE(guards.guardianName,'—') AS guardianName,COALESCE(guards.guardianPhone,'') AS guardianPhone,pc.display_code AS pickupCode,pc.qr_token AS pickupTicketToken FROM attendance a JOIN service_sessions ss ON ss.id=a.service_session_id JOIN children c ON c.id=a.child_id LEFT JOIN classes cl ON cl.id=a.class_id LEFT JOIN service_pickup_codes pc ON pc.service_session_id=a.service_session_id AND pc.family_id=c.family_id LEFT JOIN (SELECT cg.child_id,GROUP_CONCAT(DISTINCT TRIM(CONCAT(g.first_name,' ',g.last_name)) ORDER BY cg.is_primary DESC,g.first_name SEPARATOR ' · ') AS guardianName,GROUP_CONCAT(DISTINCT g.phone ORDER BY cg.is_primary DESC,g.first_name SEPARATOR ' · ') AS guardianPhone FROM child_guardians cg JOIN guardians g ON g.id=cg.guardian_id GROUP BY cg.child_id) guards ON guards.child_id=c.id WHERE ".implode(' AND ',$where).' ORDER BY ss.service_date DESC,'.($status==='COMPLETED'?'a.picked_up_at DESC':'a.checked_in_at ASC').',c.first_name LIMIT 500';$items=$db->prepare($sql);$items->execute($params);$items=$items->fetchAll();foreach($items as &$item){$item['pickupTicketUrl']=!empty($item['pickupTicketToken'])?tpk_pickup_ticket_url($item['pickupTicketToken']):null;unset($item['pickupTicketToken']);}unset($item);
    $checkedIn=(int)($summary['checkedIn']??0);$pickedUp=(int)($summary['pickedUp']??0);
    api_ok(['service'=>$current,'canOperate'=>$current?api_can_operate_sunday($db,$actor,(int)$current['id']):false,'checkedIn'=>$checkedIn,'pickedUp'=>$pickedUp,'stillPresent'=>max(0,$checkedIn-$pickedUp),'items'=>$items,'queue'=>$status,'scope'=>$scope,'month'=>$scope==='MONTH'?$month:null,'year'=>in_array($scope,['MONTH','YEAR'],true)?substr($scope==='MONTH'?$month:$year,0,4):null]);
}
function api_set_access(PDO $db,int $id): never {
    $actor=api_actor($db,true);
    if(workspace_badges($db)[$id]['globalAdmin']??false)api_error('FORBIDDEN','Global access is managed separately.',403);
    if($id===(int)$actor['id'])api_error('FORBIDDEN','A Super Admin cannot change their own access level.',403);
    $v=api_input();$next=$v['accessLevel']??'';
    if(!in_array($next,['TPK_SUPER_ADMIN','TPK_FOLLOW_UP_ADMIN','TPK_ADMIN'],true))api_error('VALIDATION_ERROR','Choose a valid team access level.',422);
    $db->beginTransaction();
    try {
        $s=$db->prepare("SELECT access_level FROM staff_users WHERE id=? AND campus_id=? AND is_active=1 AND account_status='VERIFIED' AND team_status<>'INACTIVE' FOR UPDATE");
        $s->execute([$id,$actor['campus_id']]);$previous=$s->fetchColumn();
        if($previous===false){$db->rollBack();api_error('STAFF_NOT_FOUND','Choose an active, verified teacher from this campus.',404);}
        if($previous===$next){$db->commit();api_ok(['id'=>$id,'accessLevel'=>$next]);}
        if($previous==='TPK_SUPER_ADMIN'&&$next!=='TPK_SUPER_ADMIN'){
            $others=$db->prepare("SELECT id FROM staff_users WHERE campus_id=? AND access_level='TPK_SUPER_ADMIN' AND is_active=1 AND account_status='VERIFIED' AND team_status<>'INACTIVE' AND id<>? FOR UPDATE");
            $others->execute([(int)$actor['campus_id'],$id]);
            if(!$others->fetchColumn()){$db->rollBack();api_error('LAST_SUPER_ADMIN','Keep at least one active Super Admin on this campus.',409);}
        }
        $db->prepare('UPDATE staff_users SET access_level=? WHERE id=? AND campus_id=?')->execute([$next,$id,$actor['campus_id']]);
        $db->prepare('INSERT INTO staff_access_audits(staff_user_id,previous_access_level,next_access_level,changed_by_staff_user_id) VALUES(?,?,?,?)')->execute([$id,$previous,$next,$actor['id']]);
        api_audit($db,$actor,'STAFF_ACCESS_UPDATED','StaffUser',$id,['from'=>$previous,'to'=>$next]);$db->commit();
    }catch(Throwable $e){if($db->inTransaction())$db->rollBack();throw $e;}
    api_ok(['id'=>$id,'accessLevel'=>$next]);
}
function api_sub_units(PDO $db): never {
    $actor=api_actor($db);$s=$db->prepare("SELECT u.id,u.name,u.description,u.is_active AS isActive,COUNT(a.id) AS assignedCount FROM ministry_sub_units u LEFT JOIN staff_sub_unit_assignments a ON a.sub_unit_id=u.id WHERE u.campus_id=? GROUP BY u.id,u.name,u.description,u.is_active ORDER BY u.name");$s->execute([$actor['campus_id']]);api_ok(['subUnits'=>$s->fetchAll()]);
}
function api_set_staff_sub_units(PDO $db,int $id): never {
    $actor=api_actor($db,true);$target=$db->prepare('SELECT id FROM staff_users WHERE id=? AND campus_id=?');$target->execute([$id,$actor['campus_id']]);if(!$target->fetch())api_error('STAFF_NOT_FOUND','Team member not found.',404);
    $v=api_input();$ids=array_values(array_unique(array_filter(array_map('intval',(array)($v['subUnitIds']??[])))));$valid=[];
    if($ids){$marks=implode(',',array_fill(0,count($ids),'?'));$units=$db->prepare("SELECT id FROM ministry_sub_units WHERE campus_id=? AND is_active=1 AND id IN ($marks)");$units->execute(array_merge([$actor['campus_id']],$ids));$valid=array_map('intval',array_column($units->fetchAll(),'id'));if(count($valid)!==count($ids))api_error('VALIDATION_ERROR','Choose active Sub Units from this campus.',422);}
    $db->beginTransaction();try{$db->prepare('DELETE a FROM staff_sub_unit_assignments a JOIN ministry_sub_units u ON u.id=a.sub_unit_id WHERE a.staff_user_id=? AND u.campus_id=?')->execute([$id,$actor['campus_id']]);if($valid){$insert=$db->prepare('INSERT INTO staff_sub_unit_assignments(staff_user_id,sub_unit_id,assigned_by_staff_user_id) VALUES(?,?,?)');foreach($valid as $subUnitId)$insert->execute([$id,$subUnitId,$actor['id']]);}api_audit($db,$actor,'STAFF_SUB_UNITS_UPDATED','StaffUser',$id,['subUnitIds'=>$valid]);$db->commit();}catch(Throwable $e){if($db->inTransaction())$db->rollBack();throw $e;}
    api_ok(['staffUserId'=>$id,'subUnitIds'=>$valid]);
}
function api_my_profile(PDO $db): never {
    $actor=api_actor($db);$s=$db->prepare("SELECT s.id AS staffUserId,s.email,s.team_status AS teamStatus,s.joined_at AS joinedAt,c.name AS campus,p.title,p.gender AS gender,p.first_name AS firstName,p.last_name AS lastName,p.birth_date AS birthDate,p.whatsapp_number AS whatsappNumber,p.mobile_number AS mobileNumber,p.residential_address AS residentialAddress,p.emergency_contact AS emergencyContact,p.emergency_relationship AS emergencyRelationship,p.emergency_phone AS emergencyPhone,p.profile_image_url AS profileImageUrl,p.whatsapp_verified_at AS whatsappVerifiedAt,COALESCE((SELECT JSON_ARRAYAGG(JSON_OBJECT('id',u.id,'name',u.name,'description',u.description)) FROM staff_sub_unit_assignments a JOIN ministry_sub_units u ON u.id=a.sub_unit_id WHERE a.staff_user_id=s.id AND u.is_active=1),'[]') AS subUnitsJson FROM staff_users s JOIN teacher_profiles p ON p.staff_user_id=s.id JOIN campuses c ON c.id=s.campus_id WHERE s.id=?");$s->execute([$actor['id']]);$profile=$s->fetch();if(!$profile)api_error('PROFILE_NOT_FOUND','Your staff profile is not available.',404);$profile['subUnits']=json_decode((string)($profile['subUnitsJson']??'[]'),true)?:[];unset($profile['subUnitsJson']);
    if($actor['minister']) $profile['title']='Min.';
    if(api_method()==='GET') api_ok($profile);
    $v=api_input();$allowed=['gender'=>'gender','firstName'=>'first_name','lastName'=>'last_name','birthDate'=>'birth_date','email'=>'email','mobileNumber'=>'mobile_number','residentialAddress'=>'residential_address','emergencyContact'=>'emergency_contact','emergencyRelationship'=>'emergency_relationship','emergencyPhone'=>'emergency_phone'];$profileSets=[];$userSets=[];$params=[];$userParams=[];
    foreach($allowed as $input=>$column)if(array_key_exists($input,$v)){if($input==='gender'){ $gender=strtoupper(trim((string)$v[$input]));if(!in_array($gender,['FEMALE','MALE'],true))api_error('VALIDATION_ERROR','Choose Female or Male.',422);$profileSets[]='gender=?';$params[]=$gender;$profileSets[]='title=?';$params[]=$gender==='FEMALE'?'Auntie':'Uncle';continue;}if($input==='email'&&!filter_var($v[$input],FILTER_VALIDATE_EMAIL))api_error('VALIDATION_ERROR','Enter a valid email address.',422);if($input==='mobileNumber'&&$v[$input]!==null&&$v[$input]!==''){ $number=tpk_normalize_nigerian_phone($v[$input]);if(!$number)api_error('VALIDATION_ERROR','Enter a valid Nigerian mobile number.',422);$profileSets[]='mobile_number=?';$params[]=$number;$profileSets[]='mobile_number_normalized=?';$params[]=$number;continue;}if($input==='email'){$userSets[]='email=?';$userParams[]=strtolower(trim($v[$input]));}else{$profileSets[]="$column=?";$params[]=$v[$input];}}
    if(!$profileSets&&!$userSets)api_error('VALIDATION_ERROR','No editable profile fields were supplied.',422);$db->beginTransaction();try{if($profileSets){$params[]=$actor['id'];$db->prepare('UPDATE teacher_profiles SET '.implode(',',$profileSets).' WHERE staff_user_id=?')->execute($params);}if($userSets){$userParams[]=$actor['id'];$db->prepare('UPDATE staff_users SET '.implode(',',$userSets).' WHERE id=?')->execute($userParams);}api_audit($db,$actor,'STAFF_PROFILE_UPDATED','StaffUser',(int)$actor['id'],array_keys($v));$db->commit();}catch(Throwable $e){$db->rollBack();throw $e;}api_ok(['updated'=>true]);
}
function api_profile_photo(PDO $db): never {
    $actor=api_actor($db);if(empty($_FILES['profilePhoto']))api_error('VALIDATION_ERROR','Choose a profile photo to upload.',422);try{$url=tpk_store_profile_photo($_FILES['profilePhoto'],(int)$actor['id']);}catch(Throwable $e){api_error('PROFILE_PHOTO_INVALID',$e->getMessage(),422);}$db->prepare('UPDATE teacher_profiles SET profile_image_url=? WHERE staff_user_id=?')->execute([$url,$actor['id']]);api_audit($db,$actor,'STAFF_PROFILE_PHOTO_UPDATED','StaffUser',(int)$actor['id']);api_ok(['profileImageUrl'=>$url]);
}
function api_remove_profile_photo(PDO $db): never { $actor=api_actor($db);$db->prepare('UPDATE teacher_profiles SET profile_image_url=NULL WHERE staff_user_id=?')->execute([$actor['id']]);api_audit($db,$actor,'STAFF_PROFILE_PHOTO_REMOVED','StaffUser',(int)$actor['id']);api_ok(['profileImageUrl'=>null]); }
function api_queue_post_cutoff_followups(PDO $db, int $campusId): void {
    if (!api_table_exists($db, 'follow_up_tasks')) return;
    $zone = new DateTimeZone('Africa/Lagos');
    $now = new DateTimeImmutable('now', $zone);
    if ($now->format('w') !== '0' || $now->format('H:i:s') < '14:00:00') return;
    $serviceDate = $now->format('Y-m-d');

    /* A child is considered absent only when they did not attend either
       service on that Sunday. Use the second service as the canonical task
       session (falling back to first service for campuses that only configure
       one), so a child who attended First Service is never flagged as absent
       merely because they were not present in Second Service. */
    $session = $db->prepare("SELECT id FROM service_sessions WHERE campus_id=? AND service_date=? AND service_type IS NOT NULL ORDER BY service_type='SECOND_SERVICE' DESC, starts_at DESC LIMIT 1");
    $session->execute([$campusId, $serviceDate]);
    $sessionId = (int)$session->fetchColumn();
    if (!$sessionId) return;

    $children = $db->prepare("SELECT c.id,c.class_id
        FROM children c
        JOIN families f ON f.id=c.family_id AND f.campus_id=? AND f.is_active=1
        WHERE c.is_active=1
          AND NOT EXISTS (
              SELECT 1
              FROM attendance a
              JOIN service_sessions attended ON attended.id=a.service_session_id
              WHERE a.child_id=c.id
                AND attended.campus_id=?
                AND attended.service_date=?
                AND a.status IN ('CHECKED_IN','PICKUP_REQUESTED','PICKED_UP')
          )");
    $children->execute([$campusId, $campusId, $serviceDate]);

    $insert = $db->prepare("INSERT INTO follow_up_tasks
        (campus_id,child_id,class_id,service_session_id,task_type,priority,due_at,notes)
        SELECT ?,?,?,?,'MISSED_SERVICE','NORMAL',?,?
        FROM DUAL
        WHERE NOT EXISTS (
            SELECT 1 FROM follow_up_tasks existing
            JOIN service_sessions existing_session ON existing_session.id=existing.service_session_id
            WHERE existing.campus_id=?
              AND existing.child_id=?
              AND existing.task_type='MISSED_SERVICE'
              AND existing_session.service_date=?
              AND existing.status IN ('OPEN','IN_PROGRESS')
        )");
    $note = 'No check-in recorded by 2:00 PM on Sunday.';
    foreach ($children->fetchAll() as $child) {
        $insert->execute([
            $campusId,
            (int)$child['id'],
            $child['class_id'] !== null ? (int)$child['class_id'] : null,
            $sessionId,
            $now->format('Y-m-d H:i:s'),
            $note,
            $campusId,
            (int)$child['id'],
            $serviceDate,
        ]);
    }
}

function api_followup_sync_cases(PDO $db,int $campusId): void {
    /* Only unresolved absence tasks become cases. Children without a trigger are
       deliberately excluded, even when they share the same family. */
    $tasks=$db->prepare("SELECT t.id,t.child_id,c.family_id,t.assigned_to_staff_user_id,ss.service_date AS missedServiceDate FROM follow_up_tasks t JOIN children c ON c.id=t.child_id LEFT JOIN service_sessions ss ON ss.id=t.service_session_id WHERE t.campus_id=? AND t.task_type IN ('MISSED_SERVICE','TWO_WEEK_ABSENCE') AND t.status IN ('OPEN','IN_PROGRESS') AND NOT EXISTS(SELECT 1 FROM follow_up_case_children cc WHERE cc.source_task_id=t.id)");
    $tasks->execute([$campusId]);foreach($tasks->fetchAll() as $task){$existing=$db->prepare("SELECT id FROM follow_up_cases WHERE campus_id=? AND family_id=? AND (status IN ('NEEDS_FOLLOW_UP','COULDNT_REACH') OR (status='CONTACTED' AND DATE(last_contacted_at)>=?)) ORDER BY updated_at DESC LIMIT 1");$existing->execute([$campusId,$task['family_id'],$task['missedServiceDate']??null]);$caseId=(int)$existing->fetchColumn();if(!$caseId){$insert=$db->prepare("INSERT INTO follow_up_cases(campus_id,family_id,owner_staff_user_id) VALUES(?,?,?)");$insert->execute([$campusId,$task['family_id'],$task['assigned_to_staff_user_id']?:null]);$caseId=(int)$db->lastInsertId();$db->prepare("INSERT INTO follow_up_case_events(follow_up_case_id,event_type,notes) VALUES(?,'CASE_CREATED',?)")->execute([$caseId,'Created from attendance follow-up trigger.']);}$db->prepare('INSERT IGNORE INTO follow_up_case_children(follow_up_case_id,child_id,source_task_id) VALUES(?,?,?)')->execute([$caseId,$task['child_id'],$task['id']]);}
}
function api_followup_case_allowed(PDO $db,array $actor,int $caseId,bool $sharedView = false): array {
    $s=$db->prepare('SELECT fc.id,fc.campus_id AS campusId,fc.family_id AS familyId,fc.owner_staff_user_id AS ownerId,COALESCE((SELECT name FROM staff_users WHERE id=fc.owner_staff_user_id),\'Unassigned\') AS ownerName,fc.status,fc.leadership_status AS leadershipStatus,fc.reason,fc.notes,fc.expected_back AS expectedBack,fc.last_contacted_at AS lastContactedAt,fc.created_at AS createdAt,f.surname AS familyName FROM follow_up_cases fc JOIN families f ON f.id=fc.family_id WHERE fc.id=? AND fc.campus_id=?');
    $s->execute([$caseId,$actor['campus_id']]);$case=$s->fetch();
    if(!$case) api_error('FOLLOW_UP_NOT_FOUND','This follow-up case is not available.',404);
    if(!api_is_followup_lead($actor) && (int)$case['ownerId'] !== (int)$actor['id']) api_error('FORBIDDEN','This follow-up has not been assigned to you.',403);
    return $case;
}
function api_followup_visible_condition(): string { return 'EXISTS(SELECT 1 FROM follow_up_case_children visible_link JOIN children visible_child ON visible_child.id=visible_link.child_id WHERE visible_link.follow_up_case_id=fc.id)'; }
function api_followup_summary(PDO $db): never {
    $actor=api_actor($db);api_followup_sync_cases($db,(int)$actor['campus_id']);$where=['fc.campus_id=?',api_followup_visible_condition()];$params=[$actor['campus_id']];
    if(!api_is_followup_lead($actor)){$where[]='fc.owner_staff_user_id=?';$params[]=$actor['id'];}
    $filter=' WHERE '.implode(' AND ',$where);$s=$db->prepare("SELECT COUNT(*) AS total,SUM(fc.status IN ('NEEDS_FOLLOW_UP','COULDNT_REACH')) AS needsFollowUp,SUM(fc.status='CONTACTED') AS contacted,SUM(fc.status='COULDNT_REACH') AS couldntReach,SUM(fc.leadership_status IN ('SENT','LEADERSHIP_ATTENTION_REQUIRED')) AS needsLeadership FROM follow_up_cases fc$filter");$s->execute($params);$row=$s->fetch()?:[];$kids=$db->prepare("SELECT COUNT(DISTINCT cc.child_id) FROM follow_up_cases fc JOIN follow_up_case_children cc ON cc.follow_up_case_id=fc.id$filter AND fc.status IN ('NEEDS_FOLLOW_UP','COULDNT_REACH')");$kids->execute($params);api_ok(['needFollowUp'=>(int)($row['needsFollowUp']??0),'contacted'=>(int)($row['contacted']??0),'couldntReach'=>(int)($row['couldntReach']??0),'needsLeadership'=>(int)($row['needsLeadership']??0),'childrenAcrossNeedFollowUp'=>(int)$kids->fetchColumn(),'canManage'=>api_is_followup_lead($actor)]);
}
function api_followups(PDO $db): never {
    $actor=api_actor($db);api_followup_sync_cases($db,(int)$actor['campus_id']);[$page,$limit,$offset]=api_page();$where=['fc.campus_id=?',api_followup_visible_condition()];$params=[$actor['campus_id']];$canManage=api_is_followup_lead($actor);
    if(!$canManage){$where[]='fc.owner_staff_user_id=?';$params[]=$actor['id'];}
    $tab=trim((string)($_GET['tab']??'needs'));if($tab==='contacted')$where[]="fc.status='CONTACTED'";elseif($tab==='leadership')$where[]="fc.leadership_status IN ('SENT','LEADERSHIP_ATTENTION_REQUIRED')";else $where[]="fc.status IN ('NEEDS_FOLLOW_UP','COULDNT_REACH')";
    if(($q=trim((string)($_GET['search']??'')))!==''){$needle='%'.$q.'%';$where[]='(f.surname LIKE ? OR EXISTS(SELECT 1 FROM follow_up_case_children scc JOIN children sc ON sc.id=scc.child_id WHERE scc.follow_up_case_id=fc.id AND (sc.first_name LIKE ? OR sc.last_name LIKE ?)) OR EXISTS(SELECT 1 FROM guardians sg WHERE sg.family_id=fc.family_id AND (sg.first_name LIKE ? OR sg.last_name LIKE ? OR sg.phone LIKE ?)))';$params=array_merge($params,[$needle,$needle,$needle,$needle,$needle,$needle]);}
    if(($classId=(int)($_GET['classId']??0))>0){$where[]='EXISTS(SELECT 1 FROM follow_up_case_children cc JOIN children c ON c.id=cc.child_id WHERE cc.follow_up_case_id=fc.id AND c.class_id=?)';$params[]=$classId;}
    if($canManage&&($_GET['ownerId']??'')==='unassigned')$where[]='fc.owner_staff_user_id IS NULL';
    if(($owner=(int)($_GET['ownerId']??0))>0&&$canManage){$where[]='fc.owner_staff_user_id=?';$params[]=$owner;}
    if(($status=trim((string)($_GET['status']??'')))!==''){if(in_array($status,['NEEDS_FOLLOW_UP','CONTACTED','COULDNT_REACH','RESOLVED'],true)){$where[]='fc.status=?';$params[]=$status;}}
    if(($missed=(int)($_GET['missed']??0))>0){$where[]="(SELECT MAX(CASE t.task_type WHEN 'TWO_WEEK_ABSENCE' THEN 2 ELSE 1 END) FROM follow_up_case_children cc LEFT JOIN follow_up_tasks t ON t.id=cc.source_task_id WHERE cc.follow_up_case_id=fc.id)>=?";$params[]=$missed;}
    $month=(int)($_GET['month']??0);$year=(int)($_GET['year']??0);
    if($month<0||$month>12||($year!==0&&($year<2020||$year>2100)))api_error('VALIDATION_ERROR','Choose a valid follow-up month and year.',422);
    if($month||$year){$dateConditions=[];if($month){$dateConditions[]='MONTH(fss.service_date)=?';$params[]=$month;}if($year){$dateConditions[]='YEAR(fss.service_date)=?';$params[]=$year;}$where[]='EXISTS(SELECT 1 FROM follow_up_case_children fcc JOIN follow_up_tasks ft ON ft.id=fcc.source_task_id JOIN service_sessions fss ON fss.id=ft.service_session_id WHERE fcc.follow_up_case_id=fc.id AND '.implode(' AND ',$dateConditions).')';}
    $filter=' WHERE '.implode(' AND ',$where);$count=$db->prepare("SELECT COUNT(*) FROM follow_up_cases fc JOIN families f ON f.id=fc.family_id$filter");$count->execute($params);$total=(int)$count->fetchColumn();
    $sql="SELECT fc.id,fc.family_id AS familyId,fc.status,fc.leadership_status AS leadershipStatus,fc.reason,fc.notes,fc.expected_back AS expectedBack,fc.last_contacted_at AS lastContactedAt,fc.created_at AS createdAt,f.surname AS familyName,COALESCE(owner.name,'Unassigned') AS ownerName,owner.id AS ownerId,pg.id AS guardianId,TRIM(CONCAT(COALESCE(pg.first_name,''),' ',COALESCE(pg.last_name,''))) AS guardianName,pg.phone AS guardianPhone,pg.relationship AS guardianRelationship,COUNT(DISTINCT cc.child_id) AS childrenCount,COALESCE(GROUP_CONCAT(DISTINCT CONCAT(c.id,':',c.first_name,' ',c.last_name) ORDER BY c.first_name SEPARATOR ' | '),'') AS children,COALESCE(GROUP_CONCAT(DISTINCT cl.name ORDER BY cl.display_order SEPARATOR ', '),'—') AS classes,(SELECT MAX(ss.service_date) FROM follow_up_case_children ac JOIN attendance a ON a.child_id=ac.child_id JOIN service_sessions ss ON ss.id=a.service_session_id WHERE ac.follow_up_case_id=fc.id AND a.status IN ('CHECKED_IN','PICKUP_REQUESTED','PICKED_UP')) AS lastAttended,(SELECT MAX(CASE t.task_type WHEN 'TWO_WEEK_ABSENCE' THEN 2 ELSE 1 END) FROM follow_up_case_children tc LEFT JOIN follow_up_tasks t ON t.id=tc.source_task_id WHERE tc.follow_up_case_id=fc.id) AS missedSundays FROM follow_up_cases fc JOIN families f ON f.id=fc.family_id JOIN follow_up_case_children cc ON cc.follow_up_case_id=fc.id JOIN children c ON c.id=cc.child_id LEFT JOIN classes cl ON cl.id=c.class_id LEFT JOIN guardians pg ON pg.id=(SELECT primary_guardian.id FROM guardians primary_guardian WHERE primary_guardian.family_id=f.id AND primary_guardian.is_primary=1 ORDER BY primary_guardian.id LIMIT 1) LEFT JOIN staff_users owner ON owner.id=fc.owner_staff_user_id$filter GROUP BY fc.id,f.id,owner.id,pg.id ORDER BY fc.status='NEEDS_FOLLOW_UP' DESC,fc.last_contacted_at IS NULL DESC,fc.updated_at DESC,fc.id DESC LIMIT $limit OFFSET $offset";
    $s=$db->prepare($sql);$s->execute($params);$rows=$s->fetchAll();$sender=$db->prepare("SELECT COALESCE(NULLIF(TRIM(CONCAT(COALESCE(profile.title,''),' ',COALESCE(profile.first_name,''),' ',COALESCE(profile.last_name,''))),''),staff.name,'TPK Team') FROM follow_up_case_escalations escalation LEFT JOIN staff_users staff ON staff.id=escalation.sent_by_staff_user_id LEFT JOIN teacher_profiles profile ON profile.staff_user_id=staff.id WHERE escalation.follow_up_case_id=? AND escalation.status='SENT' ORDER BY escalation.sent_at DESC,escalation.id DESC LIMIT 1");foreach($rows as &$row){$sender->execute([(int)$row['id']]);$row['followUpSentBy']=$sender->fetchColumn()?:null;}unset($row);$childCount=$db->prepare("SELECT COUNT(DISTINCT linked.child_id) FROM follow_up_cases fc JOIN families f ON f.id=fc.family_id JOIN follow_up_case_children linked ON linked.follow_up_case_id=fc.id JOIN children linked_child ON linked_child.id=linked.child_id$filter");$childCount->execute($params);api_ok($rows,200,['childrenTotal'=>(int)$childCount->fetchColumn(),'page'=>$page,'limit'=>$limit,'total'=>$total,'totalPages'=>max(1,(int)ceil($total/$limit))]);
}
function api_followup(PDO $db,int $id): never {
    $actor=api_actor($db);
    $case=api_followup_case_allowed($db,$actor,$id,api_method()==='GET');
    if(api_method()==='GET'){
        $children=$db->prepare("SELECT c.id,c.first_name AS firstName,c.last_name AS lastName,cl.name AS className,t.id AS sourceTaskId,t.task_type AS taskType,ss.service_date AS missedServiceDate,(SELECT MAX(prev.service_date) FROM attendance a JOIN service_sessions prev ON prev.id=a.service_session_id WHERE a.child_id=c.id AND a.status IN ('CHECKED_IN','PICKUP_REQUESTED','PICKED_UP')) AS lastAttended FROM follow_up_case_children cc JOIN children c ON c.id=cc.child_id LEFT JOIN classes cl ON cl.id=c.class_id LEFT JOIN follow_up_tasks t ON t.id=cc.source_task_id LEFT JOIN service_sessions ss ON ss.id=t.service_session_id WHERE cc.follow_up_case_id=? ORDER BY c.first_name");
        $children->execute([$id]);$case['children']=$children->fetchAll();$case['childrenCount']=count($case['children']);
        $g=$db->prepare('SELECT id,first_name AS firstName,last_name AS lastName,phone AS primaryPhone,secondary_phone AS secondaryPhone,email,relationship FROM guardians WHERE family_id=? AND is_primary=1 LIMIT 1');$g->execute([$case['familyId']]);$case['primaryContact']=$g->fetch()?:null;
        $events=$db->prepare("SELECT e.id,e.event_type AS eventType,e.reason,e.notes,e.expected_back AS expectedBack,e.created_at AS createdAt,COALESCE(u.name,'TPK Team') AS staffName FROM follow_up_case_events e LEFT JOIN staff_users u ON u.id=e.staff_user_id WHERE e.follow_up_case_id=? ORDER BY e.created_at DESC");$events->execute([$id]);$case['history']=$events->fetchAll();
        $esc=$db->prepare("SELECT e.id,e.status,e.note,e.created_at AS createdAt,COALESCE(u.name,'Leadership') AS recipientName FROM follow_up_case_escalations e LEFT JOIN staff_users u ON u.id=e.recipient_staff_user_id WHERE e.follow_up_case_id=? ORDER BY e.created_at DESC");$esc->execute([$id]);$case['escalations']=$esc->fetchAll();api_ok($case);
    }
    $v=api_input();$event=strtoupper((string)($v['outcome']??''));
    $map=['CONTACTED'=>['CONTACTED','CONTACTED'],'NO_ANSWER'=>['COULDNT_REACH','NO_ANSWER'],'NUMBER_UNAVAILABLE'=>['COULDNT_REACH','NUMBER_UNAVAILABLE'],'TRY_AGAIN'=>['COULDNT_REACH','TRY_AGAIN'],'RESOLVED'=>['RESOLVED','RESOLVED']];
    if(!isset($map[$event]))api_error('VALIDATION_ERROR','Choose a valid follow-up outcome.',422);
    [$status,$eventType]=$map[$event];$reason=trim((string)($v['reason']??''));$notes=trim((string)($v['notes']??''));$expected=trim((string)($v['expectedBack']??''));
    if($expected!==''&&!preg_match('/^\d{4}-\d{2}-\d{2}$/',$expected))api_error('VALIDATION_ERROR','Choose a valid expected return date.',422);
    $transferChildId=0;$destinationId=0;
    if($reason==='Campus transfer'){
        $transferChildId=(int)($v['transferChildId']??0);$destinationId=(int)($v['destinationCampusId']??0);
        $linked=$db->prepare('SELECT 1 FROM follow_up_case_children cc JOIN children c ON c.id=cc.child_id JOIN families f ON f.id=c.family_id WHERE cc.follow_up_case_id=? AND cc.child_id=? AND f.campus_id=? AND c.is_active=1');
        $linked->execute([$id,$transferChildId,(int)$case['campusId']]);
        if(!$linked->fetchColumn())api_error('VALIDATION_ERROR','Choose a current child in this follow-up before requesting a transfer.',422);
        if(!$destinationId)api_error('VALIDATION_ERROR','Choose the campus the child is moving to.',422);
    }
    $db->beginTransaction();$transferId=null;
    try{
        $db->prepare('UPDATE follow_up_cases SET status=?,reason=?,notes=?,expected_back=?,last_contacted_at=NOW(),resolved_at=? WHERE id=?')->execute([$status,$reason?:null,$notes?:null,$expected?:null,$status==='RESOLVED'?date('Y-m-d H:i:s'):null,$id]);
        $db->prepare('INSERT INTO follow_up_case_events(follow_up_case_id,staff_user_id,event_type,reason,notes,expected_back) VALUES(?,?,?,?,?,?)')->execute([$id,$actor['id'],$eventType,$reason?:null,$notes?:null,$expected?:null]);
        if($reason==='Campus transfer')$transferId=api_transfer_create_record($db,$actor,'CHILD',$transferChildId,$destinationId,$notes);
        if(in_array($status,['CONTACTED','RESOLVED'],true))$db->prepare("UPDATE follow_up_tasks t JOIN follow_up_case_children cc ON cc.source_task_id=t.id SET t.status='RESOLVED',t.resolved_at=NOW() WHERE cc.follow_up_case_id=? AND t.task_type IN ('MISSED_SERVICE','TWO_WEEK_ABSENCE') AND t.status IN ('OPEN','IN_PROGRESS')")->execute([$id]);
        api_audit($db,$actor,'FOLLOW_UP_RECORDED','FollowUpCase',$id,['outcome'=>$event,'transferId'=>$transferId]);$db->commit();
    }catch(Throwable $e){if($db->inTransaction())$db->rollBack();throw $e;}
    api_ok(['id'=>$id,'status'=>$status,'transferId'=>$transferId]);
}
function api_followup_recipients(PDO $db): never {$actor=api_actor($db);$s=$db->prepare("SELECT s.id,COALESCE(NULLIF(TRIM(CONCAT(COALESCE(p.title,''),' ',COALESCE(p.first_name,''),' ',COALESCE(p.last_name,''))),''),s.name) AS name,COALESCE(NULLIF(p.mobile_number,''),NULLIF(p.whatsapp_number,''),'') AS phone FROM staff_users s JOIN teacher_profiles p ON p.staff_user_id=s.id WHERE s.campus_id=? AND s.access_level IN ('TPK_SUPER_ADMIN','TPK_FOLLOW_UP_ADMIN') AND s.is_active=1 AND s.account_status='VERIFIED' ORDER BY p.first_name,p.last_name,s.name");$s->execute([$actor['campus_id']]);api_ok($s->fetchAll());}
function api_followup_assignees(PDO $db): never {
    $actor=api_actor($db);if(!api_is_followup_lead($actor))api_error('FORBIDDEN','Only Follow-Up Leads can assign family calls.',403);
    $s=$db->prepare("SELECT s.id,COALESCE(NULLIF(TRIM(CONCAT(COALESCE(p.title,''),' ',COALESCE(p.first_name,''),' ',COALESCE(p.last_name,''))),''),s.name) AS name,p.profile_image_url AS profileImageUrl,s.access_level AS accessLevel,CASE s.access_level WHEN 'TPK_SUPER_ADMIN' THEN 'Leader' WHEN 'TPK_FOLLOW_UP_ADMIN' THEN 'Follow-Up Lead' ELSE 'Teacher' END AS roleLabel FROM staff_users s LEFT JOIN teacher_profiles p ON p.staff_user_id=s.id WHERE s.campus_id=? AND s.access_level IN ('TPK_ADMIN','TPK_FOLLOW_UP_ADMIN','TPK_SUPER_ADMIN') AND s.is_active=1 AND s.account_status='VERIFIED' AND s.team_status<>'INACTIVE' ORDER BY p.first_name,p.last_name,s.name");$s->execute([$actor['campus_id']]);api_ok($s->fetchAll());
}
function api_assign_followup(PDO $db,int $id): never {
    $actor=api_actor($db);if(!api_is_followup_lead($actor))api_error('FORBIDDEN','Only Follow-Up Leads can assign family calls.',403);$case=api_followup_case_allowed($db,$actor,$id);$v=api_input();$staffId=(int)($v['staffUserId']??0);if(!$staffId)api_error('VALIDATION_ERROR','Choose a teacher to assign this follow-up to.',422);
    $teacher=$db->prepare("SELECT s.id,COALESCE(NULLIF(TRIM(CONCAT(COALESCE(p.title,''),' ',COALESCE(p.first_name,''),' ',COALESCE(p.last_name,''))),''),s.name) AS name FROM staff_users s LEFT JOIN teacher_profiles p ON p.staff_user_id=s.id WHERE s.id=? AND s.campus_id=? AND s.access_level IN ('TPK_ADMIN','TPK_FOLLOW_UP_ADMIN','TPK_SUPER_ADMIN') AND s.is_active=1 AND s.account_status='VERIFIED' AND s.team_status<>'INACTIVE'");$teacher->execute([$staffId,$actor['campus_id']]);$person=$teacher->fetch();if(!$person)api_error('TEACHER_NOT_AVAILABLE','Choose an active TPK teacher, Follow-Up Lead or Leader.',422);
    $db->beginTransaction();try{$db->prepare('UPDATE follow_up_cases SET owner_staff_user_id=?,status=CASE WHEN status=\'RESOLVED\' THEN \'NEEDS_FOLLOW_UP\' ELSE status END WHERE id=?')->execute([$staffId,$id]);$db->prepare('UPDATE follow_up_tasks t JOIN follow_up_case_children cc ON cc.source_task_id=t.id SET t.assigned_to_staff_user_id=?,t.status=CASE WHEN t.status=\'OPEN\' THEN \'IN_PROGRESS\' ELSE t.status END WHERE cc.follow_up_case_id=?')->execute([$staffId,$id]);$note='Assigned to '.$person['name'].' by '.$actor['name'].'.';$db->prepare("INSERT INTO follow_up_case_events(follow_up_case_id,staff_user_id,event_type,notes) VALUES(?,?,'ASSIGNED',?)")->execute([$id,$actor['id'],$note]);api_audit($db,$actor,'FOLLOW_UP_ASSIGNED','FollowUpCase',$id,['assignedTo'=>$staffId]);$db->commit();}catch(Throwable $e){if($db->inTransaction())$db->rollBack();throw $e;}if((int)($case['ownerId']??0)!==$staffId)tpk_create_notification_safe($db,['campusId'=>(int)$actor['campus_id'],'staffUserId'=>$staffId,'type'=>'FOLLOW_UP_ASSIGNED','title'=>'A child or family follow-up was assigned to you','body'=>'Please sign in to see your follow-up assignment and record your update.','targetPath'=>'/account/relations?caseId='.$id,'dedupeKey'=>'FAMILY_FOLLOWUP:'.$id.':'.$staffId.':'.bin2hex(random_bytes(6)),'payload'=>['followupKind'=>'child or family']]);api_ok(['id'=>$id,'assignedToStaffUserId'=>$staffId,'assignedToName'=>$person['name']]);
}
function api_followup_escalate(PDO $db,int $id): never {$actor=api_actor($db);$case=api_followup_case_allowed($db,$actor,$id);$v=api_input();$ids=array_values(array_unique(array_filter(array_map('intval',$v['recipientIds']??[]))));if(!$ids)api_error('VALIDATION_ERROR','Choose at least one leadership recipient.',422);$note=trim((string)($v['note']??''));$marks=implode(',',array_fill(0,count($ids),'?'));$valid=$db->prepare("SELECT id,name FROM staff_users WHERE campus_id=? AND access_level='TPK_SUPER_ADMIN' AND is_active=1 AND id IN ($marks)");$valid->execute(array_merge([$actor['campus_id']],$ids));$people=$valid->fetchAll();if(count($people)!==count($ids))api_error('VALIDATION_ERROR','Choose active TPK Super Admin recipients.',422);$childLines=$db->prepare("SELECT CONCAT(c.first_name,' ',c.last_name) AS name,cl.name AS className FROM follow_up_case_children cc JOIN children c ON c.id=cc.child_id LEFT JOIN classes cl ON cl.id=c.class_id WHERE cc.follow_up_case_id=?");$childLines->execute([$id]);$children=$childLines->fetchAll();$message="TPK Children Relations Follow-Up\n\nFamily: {$case['familyName']} Family\nChildren: ".implode('; ',array_map(fn($child)=>$child['name'].' — '.($child['className']?:'Class pending'),$children))."\nUpdate: ".($case['notes']?:'Follow-up requires leadership awareness.')."\nFollowed up by: {$actor['name']}";$db->beginTransaction();try{foreach($people as $person)$db->prepare("INSERT INTO follow_up_case_escalations(follow_up_case_id,recipient_staff_user_id,note,status,sent_by_staff_user_id,sent_at) VALUES(?,?,?,'SENT',?,NOW()) ON DUPLICATE KEY UPDATE note=VALUES(note),status='SENT',sent_by_staff_user_id=VALUES(sent_by_staff_user_id),sent_at=NOW()")->execute([$id,$person['id'],$note?:null,$actor['id']]);$db->prepare("UPDATE follow_up_cases SET leadership_status='SENT' WHERE id=?")->execute([$id]);$db->prepare("INSERT INTO follow_up_case_events(follow_up_case_id,staff_user_id,event_type,notes) VALUES(?,?,'ESCALATED',?)")->execute([$id,$actor['id'],$note?:null]);api_audit($db,$actor,'FOLLOW_UP_ESCALATED','FollowUpCase',$id,['recipients'=>$ids]);$db->commit();}catch(Throwable $e){if($db->inTransaction())$db->rollBack();throw $e;}$phones=array_values(array_filter(array_map(fn($p)=>tpk_normalize_nigerian_phone($p['phone']??null),$people)));api_ok(['id'=>$id,'leadershipStatus'=>'SENT','message'=>$message,'whatsappUrl'=>$phones?'https://wa.me/'.ltrim($phones[0],'+').'?text='.rawurlencode($message):null]);}
function api_team(PDO $db): never {
    $actor=api_actor($db);$isSuper=$actor['access_level']==='TPK_SUPER_ADMIN';$visibility=" AND s.access_level<>'EVENT_VOLUNTEER'".($isSuper?'':' AND s.is_active=1');
    $month=trim((string)($_GET['month']??date('Y-m')));if(!preg_match('/^\\d{4}-(0[1-9]|1[0-2])$/',$month))$month=date('Y-m');$week=max(0,min(5,(int)($_GET['week']??0)));
    $monthStart=$month.'-01';$monthEnd=(new DateTimeImmutable($monthStart))->modify('+1 month')->format('Y-m-d');$assignmentStart=$monthStart;$assignmentEnd=$monthEnd;
    /* A service week is a Sunday in the chosen month—not an arbitrary 1–7,
       8–14 calendar slice. September 2026 therefore has Weeks 1–4. */
    $serviceWeeks=[];$monthDate=new DateTimeImmutable($monthStart);$firstSunday=$monthDate->modify('+'.((7-(int)$monthDate->format('w'))%7).' days');for($sunday=$firstSunday;$sunday->format('Y-m-d')<$monthEnd;$sunday=$sunday->modify('+7 days'))$serviceWeeks[]=$sunday->format('Y-m-d');
    if($week>0){$candidate=$serviceWeeks[$week-1]??null;if($candidate){$assignmentStart=$candidate;$assignmentEnd=min($monthEnd,(new DateTimeImmutable($candidate))->modify('+7 days')->format('Y-m-d'));}else{$assignmentStart=$monthEnd;$assignmentEnd=$monthEnd;}}
    $sql="SELECT s.id,s.name,s.email,s.access_level AS accessLevel,s.is_active AS accountActive,s.inactive_reason AS inactiveReason,s.inactive_at AS inactiveAt,s.joined_at AS joinedAt,p.title,p.first_name AS firstName,p.last_name AS lastName,p.gender,p.profile_image_url AS profileImageUrl,p.whatsapp_number AS whatsappNumber,p.mobile_number AS mobileNumber,p.birth_date AS birthDate,p.residential_address AS residentialAddress,p.emergency_contact AS emergencyContact,p.emergency_relationship AS emergencyRelationship,p.emergency_phone AS emergencyPhone,COALESCE(op.onboarding_status,CASE WHEN s.team_status='PROBATION' THEN 'PROBATION' ELSE 'ONBOARDED' END) AS onboardingStatus,COALESCE(op.probation_started_at,DATE(s.joined_at)) AS probationStartedAt,COALESCE(op.probation_target_weeks,4) AS probationTargetWeeks,op.onboarded_at AS onboardedAt,op.extended_reason AS probationExtensionReason,GROUP_CONCAT(DISTINCT c.name ORDER BY c.name SEPARATOR ', ') AS assignedClasses,(SELECT CONCAT(dt.name,CASE WHEN ac.name IS NULL THEN '' ELSE CONCAT(' · ',ac.name) END) FROM roster_assignments ra JOIN duty_types dt ON dt.id=ra.duty_type_id LEFT JOIN classes ac ON ac.id=ra.class_id WHERE ra.user_id=s.id AND ra.assignment_date>=? AND ra.assignment_date<? AND ra.status NOT IN ('CANCELLED','REPLACED') ORDER BY ra.assignment_date,ra.id LIMIT 1) AS currentAssignment,COALESCE((SELECT JSON_ARRAYAGG(JSON_OBJECT('id',u.id,'name',u.name,'description',u.description)) FROM staff_sub_unit_assignments a JOIN ministry_sub_units u ON u.id=a.sub_unit_id WHERE a.staff_user_id=s.id AND u.is_active=1),'[]') AS subUnitsJson FROM staff_users s JOIN teacher_profiles p ON p.staff_user_id=s.id LEFT JOIN staff_onboarding_profiles op ON op.staff_user_id=s.id LEFT JOIN staff_class_assignments sca ON sca.staff_user_id=s.id AND sca.is_active=1 LEFT JOIN classes c ON c.id=sca.class_id WHERE s.campus_id=?$visibility GROUP BY s.id,s.inactive_reason,s.inactive_at,p.title,p.first_name,p.last_name,p.gender,p.profile_image_url,p.whatsapp_number,p.mobile_number,p.birth_date,p.residential_address,p.emergency_contact,p.emergency_relationship,p.emergency_phone,op.onboarding_status,op.probation_started_at,op.probation_target_weeks,op.onboarded_at,op.extended_reason ORDER BY p.first_name,p.last_name,s.name";
    /* The directory is for planning ahead: show only each person's next duty in
       the chosen month, never a comma-separated history of every role. */
$upcomingStart=max($assignmentStart,date('Y-m-d'));$s=$db->prepare($sql);$s->execute([$upcomingStart,$assignmentEnd,$actor['campus_id']]);$rows=$s->fetchAll();foreach($rows as &$row){
    $mark=workspace_role($db,(int)$row['id'],$row['accessLevel']);
    $row['badge']=$mark['badge'];
    if($mark['minister']) $row['title']='Min.';
    if($isSuper) $row['globalAdmin']=$mark['globalAdmin'];
    $row['subUnits']=json_decode((string)($row['subUnitsJson']??'[]'),true)?:[];unset($row['subUnitsJson']);$row['accountActive']=(bool)$row['accountActive'];$row['probationWeek']=$row['onboardingStatus']==='PROBATION'?max(1,min((int)$row['probationTargetWeeks'],(int)(floor((time()-strtotime((string)$row['probationStartedAt']))/604800)+1))):null;$row['birthDayMonth']=$row['birthDate']?date('m-d',strtotime((string)$row['birthDate'])):null;if(!$isSuper){unset($row['accessLevel'],$row['email'],$row['mobileNumber'],$row['birthDate'],$row['accountActive'],$row['inactiveReason'],$row['inactiveAt'],$row['probationExtensionReason']);}}unset($row);$roles=$db->query("SELECT name FROM duty_types WHERE active=1 ORDER BY id")->fetchAll();api_ok(['members'=>$rows,'roles'=>array_map(fn($role)=>$role['name'],$roles),'permissions'=>['isSuperAdmin'=>$isSuper,'staffUserId'=>(int)$actor['id']],'filters'=>['month'=>$month,'week'=>$week,'serviceWeeks'=>array_map(fn($date,$index)=>['value'=>$index+1,'label'=>'Week '.($index+1),'sunday'=>$date],$serviceWeeks,array_keys($serviceWeeks)),'assignmentStart'=>$upcomingStart,'assignmentEnd'=>$assignmentEnd]]);
}

function api_staff_roster(PDO $db,int $id): never {
    $actor=api_actor($db);$month=max(1,min(12,(int)($_GET['month']??date('n'))));$year=max(2020,min(2100,(int)($_GET['year']??date('Y'))));$start=sprintf('%04d-%02d-01',$year,$month);$end=(new DateTimeImmutable($start))->modify('+1 month')->format('Y-m-d');
    $teacher=$db->prepare('SELECT id FROM staff_users WHERE id=? AND campus_id=?');$teacher->execute([$id,$actor['campus_id']]);if(!$teacher->fetch())api_error('STAFF_NOT_FOUND','This teacher is not available.',404);
    $s=$db->prepare("SELECT ra.id,ra.assignment_date AS assignmentDate,ra.status,dt.name AS dutyName,dt.code AS dutyCode,COALESCE(ss.name,CASE WHEN dt.category='FIRST_SERVICE' THEN 'First Service' WHEN dt.category='SECOND_SERVICE' THEN 'Second Service' ELSE 'Ministry activity' END) AS serviceName,ss.starts_at AS startsAt,c.name AS className FROM roster_assignments ra JOIN duty_types dt ON dt.id=ra.duty_type_id LEFT JOIN service_sessions ss ON ss.id=ra.service_session_id LEFT JOIN classes c ON c.id=ra.class_id WHERE ra.user_id=? AND ra.assignment_date>=? AND ra.assignment_date<? AND ra.status NOT IN ('CANCELLED','REPLACED') ORDER BY ra.assignment_date,ss.starts_at,ra.id");$s->execute([$id,$start,$end]);api_ok(['month'=>$start,'activities'=>$s->fetchAll()]);
}
function api_update_onboarding(PDO $db,int $id): never {
    $actor=api_actor($db,true);if($id===(int)$actor['id'])api_error('FORBIDDEN','Ask another TPK Super Admin to change your onboarding status.',403);$v=api_input();$action=(string)($v['action']??'');$target=$db->prepare('SELECT s.id,s.team_status,COALESCE(op.onboarding_status,CASE WHEN s.team_status=\'PROBATION\' THEN \'PROBATION\' ELSE \'ONBOARDED\' END) AS onboardingStatus,COALESCE(op.probation_target_weeks,4) AS probationTargetWeeks FROM staff_users s LEFT JOIN staff_onboarding_profiles op ON op.staff_user_id=s.id WHERE s.id=? AND s.campus_id=?');$target->execute([$id,$actor['campus_id']]);$member=$target->fetch();if(!$member)api_error('STAFF_NOT_FOUND','Team member not found.',404);$previous=$member['onboardingStatus'];$next=$previous;$weeks=(int)$member['probationTargetWeeks'];$note=trim((string)($v['reason']??''));if($action==='MARK_ONBOARDED'){$next='ONBOARDED';}elseif($action==='START_PROBATION'){$next='PROBATION';$weeks=max(1,min(12,(int)($v['weeks']??4)));}elseif($action==='EXTEND_PROBATION'){$next='PROBATION';$weeks=max(1,min(12,$weeks+max(1,min(8,(int)($v['weeks']??1)))));}else api_error('VALIDATION_ERROR','Choose a valid onboarding action.',422);$db->beginTransaction();try{$profile=$db->prepare("INSERT INTO staff_onboarding_profiles(staff_user_id,onboarding_status,probation_started_at,probation_target_weeks,onboarded_at,extended_reason,updated_by_staff_user_id) VALUES(?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE onboarding_status=VALUES(onboarding_status),probation_started_at=CASE WHEN VALUES(onboarding_status)='PROBATION' AND probation_started_at IS NULL THEN VALUES(probation_started_at) ELSE probation_started_at END,probation_target_weeks=VALUES(probation_target_weeks),onboarded_at=VALUES(onboarded_at),extended_reason=VALUES(extended_reason),updated_by_staff_user_id=VALUES(updated_by_staff_user_id)");$profile->execute([$id,$next,$next==='PROBATION'?date('Y-m-d'):null,$weeks,$next==='ONBOARDED'?date('Y-m-d H:i:s'):null,$note?:null,$actor['id']]);$db->prepare('UPDATE staff_users SET team_status=? WHERE id=?')->execute([$next==='PROBATION'?'PROBATION':'ACTIVE',$id]);$db->prepare('INSERT INTO staff_onboarding_events(staff_user_id,action,previous_status,next_status,note,performed_by_staff_user_id) VALUES(?,?,?,?,?,?)')->execute([$id,$action,$previous,$next,$note?:null,$actor['id']]);api_audit($db,$actor,'STAFF_ONBOARDING_'.$action,'StaffUser',$id,['from'=>$previous,'to'=>$next,'weeks'=>$weeks]);$db->commit();}catch(Throwable $e){if($db->inTransaction())$db->rollBack();throw $e;}api_ok(['id'=>$id,'onboardingStatus'=>$next,'probationTargetWeeks'=>$weeks]);
}
function api_probation_service_day_has_occurred(?string $serviceDate): bool {
    return is_string($serviceDate)&&preg_match('/^\d{4}-\d{2}-\d{2}$/',$serviceDate)&&$serviceDate<=date('Y-m-d');
}
function api_require_probation_service_day_has_occurred(string $serviceDate): void {
    if(!api_probation_service_day_has_occurred($serviceDate))api_error('SERVICE_DAY_NOT_REACHED','This service day has not happened yet, so it cannot be signed or approved.',409);
}
function api_probation_staff_can_sign(PDO $db,array $actor,int $staffUserId,string $serviceDate): bool {
    if(!api_probation_service_day_has_occurred($serviceDate))return false;
    if($actor['access_level']==='TPK_SUPER_ADMIN')return true;
$s=$db->prepare("SELECT 1 FROM roster_assignments colleague JOIN roster_assignments volunteer ON volunteer.user_id=? AND volunteer.assignment_date=? AND volunteer.status NOT IN ('CANCELLED','REPLACED','ABSENT') WHERE colleague.user_id=? AND colleague.assignment_date=? AND colleague.status NOT IN ('CANCELLED','REPLACED','ABSENT') AND (colleague.service_session_id=volunteer.service_session_id OR colleague.service_session_id IS NULL OR volunteer.service_session_id IS NULL) AND (colleague.class_id=volunteer.class_id OR colleague.class_id IS NULL OR volunteer.class_id IS NULL) LIMIT 1");
    $s->execute([$staffUserId,$serviceDate,$actor['id'],$serviceDate]);return(bool)$s->fetchColumn();
}
function api_probation_log(PDO $db,int $id): never {
    $actor=api_actor($db);$s=$db->prepare("SELECT s.id,s.name,p.title,p.first_name AS firstName,p.last_name AS lastName,p.marital_status AS maritalStatus,p.primary_phone AS primaryPhone,p.secondary_phone AS secondaryPhone,s.email,p.birth_date AS birthDate,p.residential_address AS residentialAddress,p.emergency_contact AS emergencyContact,p.emergency_relationship_phone AS emergencyRelationshipPhone,COALESCE(op.onboarding_status,CASE WHEN s.team_status='PROBATION' THEN 'PROBATION' ELSE 'ONBOARDED' END) AS onboardingStatus,COALESCE(op.probation_started_at,DATE(s.joined_at)) AS probationStartedAt,COALESCE(op.probation_target_weeks,4) AS probationTargetWeeks FROM staff_users s JOIN teacher_profiles p ON p.staff_user_id=s.id LEFT JOIN staff_onboarding_profiles op ON op.staff_user_id=s.id WHERE s.id=? AND s.campus_id=?");$s->execute([$id,$actor['campus_id']]);$profile=$s->fetch();if(!$profile)api_error('STAFF_NOT_FOUND','This teacher is not available.',404);if($profile['onboardingStatus']!=='PROBATION')api_error('NOT_ON_PROBATION','This teacher is not currently on probation.',409);
    $logs=$db->prepare("SELECT l.week_number AS weekNumber,l.service_date AS serviceDate,l.service_type AS serviceType,l.tribe_age_group AS tribeAgeGroup,l.lesson_topic_activity AS lessonTopicActivity,l.time_in AS timeIn,l.staff_signed_at AS staffSignedAt,l.super_admin_signed_at AS superAdminSignedAt,COALESCE(staffSigner.name,'Not yet signed') AS staffSignerName,COALESCE(superSigner.name,'Not yet signed') AS superAdminSignerName FROM staff_probation_weekly_logs l LEFT JOIN staff_users staffSigner ON staffSigner.id=l.staff_signed_by_staff_user_id LEFT JOIN staff_users superSigner ON superSigner.id=l.super_admin_signed_by_staff_user_id WHERE l.staff_user_id=? ORDER BY l.week_number");$logs->execute([$id]);$stored=[];foreach($logs->fetchAll() as $log)$stored[(int)$log['weekNumber']]=$log;$start=new DateTimeImmutable((string)$profile['probationStartedAt']);$weeks=[];for($week=1;$week<=(int)$profile['probationTargetWeeks'];$week++){ $row=$stored[$week]??['weekNumber'=>$week,'serviceDate'=>$start->modify('+'.($week-1).' weeks')->format('Y-m-d'),'serviceType'=>null,'tribeAgeGroup'=>null,'lessonTopicActivity'=>null,'timeIn'=>null,'staffSignedAt'=>null,'superAdminSignedAt'=>null,'staffSignerName'=>'Not yet signed','superAdminSignerName'=>'Not yet signed'];$row['canStaffSign']=api_probation_staff_can_sign($db,$actor,$id,(string)$row['serviceDate']);$weeks[]=$row; }
    api_ok(['profile'=>$profile,'weeks'=>$weeks,'isSuperAdmin'=>$actor['access_level']==='TPK_SUPER_ADMIN']);
}
function api_sign_probation_log(PDO $db,int $id,int $week): never {
    $actor=api_actor($db);$v=api_input();if($week<1||$week>12)api_error('VALIDATION_ERROR','Choose a valid probation week.',422);$super=$actor['access_level']==='TPK_SUPER_ADMIN';
    $target=$db->prepare("SELECT COALESCE(op.onboarding_status,CASE WHEN s.team_status='PROBATION' THEN 'PROBATION' ELSE 'ONBOARDED' END) AS onboardingStatus,COALESCE(op.probation_target_weeks,4) AS weeks FROM staff_users s LEFT JOIN staff_onboarding_profiles op ON op.staff_user_id=s.id WHERE s.id=? AND s.campus_id=?");$target->execute([$id,$actor['campus_id']]);$probation=$target->fetch();if(!$probation||$probation['onboardingStatus']!=='PROBATION'||$week>(int)$probation['weeks'])api_error('NOT_ON_PROBATION','This probation log is not available.',409);
    $existing=$db->prepare('SELECT id,service_date AS serviceDate,service_type AS serviceType,tribe_age_group AS tribeAgeGroup,lesson_topic_activity AS lessonTopicActivity,time_in AS timeIn FROM staff_probation_weekly_logs WHERE staff_user_id=? AND week_number=?');$existing->execute([$id,$week]);$log=$existing->fetch();
    if(!$super){if(!$log)api_error('LOG_DETAILS_REQUIRED','The probation teacher or a TPK Super Admin must complete the service details before a duty teacher can sign.',409);api_require_probation_service_day_has_occurred((string)$log['serviceDate']);if(!api_probation_staff_can_sign($db,$actor,$id,(string)$log['serviceDate']))api_error('NOT_ASSIGNED_TO_PROBATION_DAY','Only a teacher assigned with this volunteer that day can sign this log.',403);$db->prepare('UPDATE staff_probation_weekly_logs SET staff_signed_by_staff_user_id=?,staff_signed_at=NOW() WHERE id=?')->execute([$actor['id'],$log['id']]);api_audit($db,$actor,'PROBATION_LOG_STAFF_SIGNED','StaffUser',$id,['week'=>$week,'date'=>$log['serviceDate']]);api_ok(['staffUserId'=>$id,'week'=>$week,'signedAs'=>'ASSIGNED_STAFF']);}
    $date=trim((string)($v['serviceDate']??($log['serviceDate']??'')));if(!preg_match('/^\d{4}-\d{2}-\d{2}$/',$date))api_error('VALIDATION_ERROR','Choose the service date for this week.',422);api_require_probation_service_day_has_occurred($date);
    $serviceType=(string)($v['serviceType']??($log['serviceType']??''));if(!in_array($serviceType,['FIRST_SERVICE','SECOND_SERVICE'],true))api_error('VALIDATION_ERROR','Choose the service taught for this review.',422);
    $tribe=trim((string)($v['tribeAgeGroup']??($log['tribeAgeGroup']??'')));$activity=trim((string)($v['lessonTopicActivity']??($log['lessonTopicActivity']??'')));$time=trim((string)($v['timeIn']??($log['timeIn']??'')));if($time!==''&&!preg_match('/^\d{2}:\d{2}(:\d{2})?$/',$time))api_error('VALIDATION_ERROR','Enter a valid time in.',422);
    $db->prepare("INSERT INTO staff_probation_weekly_logs(staff_user_id,week_number,service_date,service_type,tribe_age_group,lesson_topic_activity,time_in,super_admin_signed_by_staff_user_id,super_admin_signed_at) VALUES(?,?,?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE service_date=VALUES(service_date),service_type=VALUES(service_type),tribe_age_group=VALUES(tribe_age_group),lesson_topic_activity=VALUES(lesson_topic_activity),time_in=VALUES(time_in),super_admin_signed_by_staff_user_id=VALUES(super_admin_signed_by_staff_user_id),super_admin_signed_at=VALUES(super_admin_signed_at)")->execute([$id,$week,$date,$serviceType,$tribe?:null,$activity?:null,$time?:null,$actor['id'],date('Y-m-d H:i:s')]);api_audit($db,$actor,'PROBATION_LOG_SUPER_SIGNED','StaffUser',$id,['week'=>$week,'date'=>$date,'serviceType'=>$serviceType]);api_ok(['staffUserId'=>$id,'week'=>$week,'signedAs'=>'SUPER_ADMIN']);
}
function api_probation_journey(PDO $db,int $id): never {
    $actor=api_actor($db);$profile=$db->prepare("SELECT s.id,s.name,s.joined_at AS joinedAt,COALESCE(op.onboarding_status,CASE WHEN s.team_status='PROBATION' THEN 'PROBATION' ELSE 'ONBOARDED' END) AS onboardingStatus,COALESCE(op.probation_started_at,DATE(s.joined_at)) AS probationStartedAt,COALESCE(op.probation_target_weeks,4) AS probationTargetWeeks FROM staff_users s LEFT JOIN staff_onboarding_profiles op ON op.staff_user_id=s.id WHERE s.id=? AND s.campus_id=?");$profile->execute([$id,$actor['campus_id']]);$teacher=$profile->fetch();if(!$teacher)api_error('STAFF_NOT_FOUND','This teacher is not available.',404);
    $orientation=$db->prepare("SELECT o.id,o.orientation_date AS orientationDate,o.attendance_status AS attendanceStatus,o.notes,o.confirmed_at AS confirmedAt,COALESCE(NULLIF(TRIM(CONCAT(COALESCE(p.title,''),' ',COALESCE(p.first_name,''),' ',COALESCE(p.last_name,''))),''),s.name) AS confirmedBy FROM staff_orientation_records o JOIN staff_users s ON s.id=o.confirmed_by_staff_user_id LEFT JOIN teacher_profiles p ON p.staff_user_id=s.id WHERE o.staff_user_id=? ORDER BY o.orientation_date DESC,o.id DESC");$orientation->execute([$id]);$history=$orientation->fetchAll();$attended=null;foreach($history as $record)if($record['attendanceStatus']==='ATTENDED'){$attended=$record;break;}
    $logs=$db->prepare("SELECT l.week_number AS weekNumber,l.service_date AS serviceDate,l.service_type AS serviceType,l.tribe_age_group AS tribeAgeGroup,l.lesson_topic_activity AS lessonTopicActivity,l.time_in AS timeIn,l.teacher_reflection AS teacherReflection,l.leadership_review_note AS leadershipReviewNote,l.staff_signed_at AS staffSignedAt,l.super_admin_signed_at AS confirmedAt,COALESCE(NULLIF(TRIM(CONCAT(COALESCE(p.title,''),' ',COALESCE(p.first_name,''),' ',COALESCE(p.last_name,''))),''),u.name) AS confirmedBy,COALESCE(NULLIF(TRIM(CONCAT(COALESCE(sp.title,''),' ',COALESCE(sp.first_name,''),' ',COALESCE(sp.last_name,''))),''),su.name) AS staffSignedBy FROM staff_probation_weekly_logs l LEFT JOIN staff_users u ON u.id=l.super_admin_signed_by_staff_user_id LEFT JOIN teacher_profiles p ON p.staff_user_id=u.id LEFT JOIN staff_users su ON su.id=l.staff_signed_by_staff_user_id LEFT JOIN teacher_profiles sp ON sp.staff_user_id=su.id WHERE l.staff_user_id=? ORDER BY l.week_number");$logs->execute([$id]);$stored=[];foreach($logs->fetchAll() as $log)$stored[(int)$log['weekNumber']]=$log;
    $start=new DateTimeImmutable((string)$teacher['probationStartedAt']);$end=$start->modify('+'.(int)$teacher['probationTargetWeeks'].' weeks');$roster=$db->prepare("SELECT ra.assignment_date AS assignmentDate,ra.service_session_id AS serviceSessionId,ra.class_id AS classId,ss.service_type AS serviceType,ss.name AS serviceName,c.name AS className,ra.status FROM roster_assignments ra LEFT JOIN service_sessions ss ON ss.id=ra.service_session_id LEFT JOIN classes c ON c.id=ra.class_id WHERE ra.user_id=? AND ra.assignment_date>=? AND ra.assignment_date<? AND ra.status NOT IN ('CANCELLED','REPLACED') ORDER BY ra.assignment_date,ra.id");$roster->execute([$id,$start->format('Y-m-d'),$end->format('Y-m-d')]);$assignedTeacher=$db->prepare("SELECT COALESCE(NULLIF(TRIM(CONCAT(COALESCE(tp.title,''),' ',COALESCE(tp.first_name,''),' ',COALESCE(tp.last_name,''))),''),su.name) FROM roster_assignments colleague JOIN staff_users su ON su.id=colleague.user_id LEFT JOIN teacher_profiles tp ON tp.staff_user_id=su.id WHERE colleague.assignment_date=? AND colleague.user_id<>? AND colleague.status NOT IN ('CANCELLED','REPLACED','ABSENT') AND (colleague.service_session_id=? OR colleague.service_session_id IS NULL OR ? IS NULL) AND (colleague.class_id=? OR colleague.class_id IS NULL OR ? IS NULL) ORDER BY colleague.id LIMIT 1");$rosterWeeks=[];foreach($roster->fetchAll() as $assignment){$assignedTeacher->execute([$assignment['assignmentDate'],$id,$assignment['serviceSessionId'],$assignment['serviceSessionId'],$assignment['classId'],$assignment['classId']]);$assignment['assignedStaffName']=$assignedTeacher->fetchColumn()?:null;$number=max(1,min((int)$teacher['probationTargetWeeks'],(int)floor((strtotime($assignment['assignmentDate'])-$start->getTimestamp())/604800)+1));if(!isset($rosterWeeks[$number]))$rosterWeeks[$number]=$assignment;}
    $canEdit=(int)$actor['id']===$id||$actor['access_level']==='TPK_SUPER_ADMIN';$weeks=[];$completed=0;for($week=1;$week<=(int)$teacher['probationTargetWeeks'];$week++){ $assignment=$rosterWeeks[$week]??[];$row=$stored[$week]??[];$date=$row['serviceDate']??$assignment['assignmentDate']??null;$hasScheduledService=!empty($date);$hasOccurred=api_probation_service_day_has_occurred($date);$confirmed=!empty($row['confirmedAt']);if($confirmed)$completed++;$weeks[]=['weekNumber'=>$week,'serviceDate'=>$date,'serviceType'=>$row['serviceType']??$assignment['serviceType']??null,'serviceName'=>$assignment['serviceName']??null,'assignedStaffName'=>$assignment['assignedStaffName']??null,'tribeAgeGroup'=>$row['tribeAgeGroup']??$assignment['className']??null,'lessonTopicActivity'=>$row['lessonTopicActivity']??null,'timeIn'=>$row['timeIn']??null,'teacherReflection'=>$row['teacherReflection']??null,'leadershipReviewNote'=>$row['leadershipReviewNote']??null,'staffSignedAt'=>$row['staffSignedAt']??null,'staffSignedBy'=>$row['staffSignedBy']??null,'confirmedAt'=>$row['confirmedAt']??null,'confirmedBy'=>$row['confirmedBy']??null,'attendance'=>($assignment['status']??'')==='PRESENT'?'PRESENT':null,'hasScheduledService'=>$hasScheduledService,'hasOccurred'=>$hasOccurred,'canStaffSign'=>!$canEdit&&$hasOccurred&&api_probation_staff_can_sign($db,$actor,$id,(string)$date)]; }
    api_ok(['profile'=>$teacher,'orientation'=>['attended'=>$attended,'history'=>$history],'weeks'=>$weeks,'completedWeeks'=>$completed,'isSuperAdmin'=>$actor['access_level']==='TPK_SUPER_ADMIN','isSelf'=>(int)$actor['id']===$id,'canEdit'=>$canEdit]);
}
function api_record_orientation(PDO $db,int $id): never {
    $actor=api_actor($db,true);$v=api_input();$date=trim((string)($v['orientationDate']??''));$status=(string)($v['attendanceStatus']??'');if(!preg_match('/^\\d{4}-\\d{2}-\\d{2}$/',$date)||!in_array($status,['ATTENDED','DID_NOT_ATTEND','EXCUSED','RESCHEDULED'],true))api_error('VALIDATION_ERROR','Choose an orientation date and outcome.',422);$teacher=$db->prepare('SELECT id FROM staff_users WHERE id=? AND campus_id=?');$teacher->execute([$id,$actor['campus_id']]);if(!$teacher->fetch())api_error('STAFF_NOT_FOUND','This teacher is not available.',404);$note=trim((string)($v['notes']??''));$db->prepare('INSERT INTO staff_orientation_records(staff_user_id,orientation_date,attendance_status,notes,confirmed_by_staff_user_id) VALUES(?,?,?,?,?)')->execute([$id,$date,$status,$note?:null,$actor['id']]);api_audit($db,$actor,'STAFF_ORIENTATION_'.$status,'StaffUser',$id,['orientationDate'=>$date]);api_ok(['staffUserId'=>$id,'attendanceStatus'=>$status]);
}
function api_save_probation_reflection(PDO $db,int $id,int $week): never {
    $actor=api_actor($db);if((int)$actor['id']!==$id)api_error('FORBIDDEN','Only the probation teacher can add their reflection.',403);$v=api_input();$reflection=trim((string)($v['teacherReflection']??''));if($week<1||$week>12)api_error('VALIDATION_ERROR','Choose a valid supported-service week.',422);$db->prepare('INSERT INTO staff_probation_weekly_logs(staff_user_id,week_number,teacher_reflection) VALUES(?,?,?) ON DUPLICATE KEY UPDATE teacher_reflection=VALUES(teacher_reflection)')->execute([$id,$week,$reflection?:null]);api_audit($db,$actor,'PROBATION_REFLECTION_SAVED','StaffUser',$id,['week'=>$week]);api_ok(['staffUserId'=>$id,'week'=>$week]);
}
function api_save_probation_week_log(PDO $db,int $id,int $week): never {
    $actor=api_actor($db);$v=api_input();if($week<1||$week>12)api_error('VALIDATION_ERROR','Choose a valid supported-service week.',422);
    if((int)$actor['id']!==$id&&$actor['access_level']!=='TPK_SUPER_ADMIN')api_error('FORBIDDEN','Only the probation teacher or a TPK Super Admin can edit this weekly log.',403);
    $teacher=$db->prepare("SELECT COALESCE(op.onboarding_status,CASE WHEN s.team_status='PROBATION' THEN 'PROBATION' ELSE 'ONBOARDED' END) AS onboardingStatus,COALESCE(op.probation_target_weeks,4) AS weeks FROM staff_users s LEFT JOIN staff_onboarding_profiles op ON op.staff_user_id=s.id WHERE s.id=? AND s.campus_id=?");$teacher->execute([$id,$actor['campus_id']]);$profile=$teacher->fetch();if(!$profile||$profile['onboardingStatus']!=='PROBATION'||$week>(int)$profile['weeks'])api_error('NOT_ON_PROBATION','This supported-service log is not available.',409);
    $date=trim((string)($v['serviceDate']??''));if(!preg_match('/^\\d{4}-\\d{2}-\\d{2}$/',$date))api_error('VALIDATION_ERROR','A service date is required.',422);$service=trim((string)($v['serviceType']??''));$tribe=trim((string)($v['tribeAgeGroup']??''));$activity=trim((string)($v['lessonTopicActivity']??''));$time=trim((string)($v['timeIn']??''));
    $db->prepare("INSERT INTO staff_probation_weekly_logs(staff_user_id,week_number,service_date,service_type,tribe_age_group,lesson_topic_activity,time_in) VALUES(?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE service_date=VALUES(service_date),service_type=VALUES(service_type),tribe_age_group=VALUES(tribe_age_group),lesson_topic_activity=VALUES(lesson_topic_activity),time_in=VALUES(time_in)")->execute([$id,$week,$date,$service?:null,$tribe?:null,$activity?:null,$time?:null]);
    api_audit($db,$actor,'PROBATION_WEEK_LOG_UPDATED','StaffUser',$id,['week'=>$week]);api_ok(['staffUserId'=>$id,'week'=>$week]);
}
function api_update_probation_details(PDO $db,int $id): never {
    $actor=api_actor($db);if((int)$actor['id']!==$id&&$actor['access_level']!=='TPK_SUPER_ADMIN')api_error('FORBIDDEN','Only the probation teacher or a TPK Super Admin can edit probation details.',403);
    $v=api_input();$started=trim((string)($v['probationStartedAt']??''));if(!preg_match('/^\d{4}-\d{2}-\d{2}$/',$started))api_error('VALIDATION_ERROR','Choose a valid probation start date.',422);
    $target=$db->prepare("SELECT COALESCE(op.onboarding_status,CASE WHEN s.team_status='PROBATION' THEN 'PROBATION' ELSE 'ONBOARDED' END) AS onboardingStatus FROM staff_users s LEFT JOIN staff_onboarding_profiles op ON op.staff_user_id=s.id WHERE s.id=? AND s.campus_id=?");$target->execute([$id,$actor['campus_id']]);$profile=$target->fetch();if(!$profile||$profile['onboardingStatus']!=='PROBATION')api_error('NOT_ON_PROBATION','This teacher is not currently on probation.',409);
    $db->prepare('UPDATE staff_onboarding_profiles SET probation_started_at=?,updated_by_staff_user_id=? WHERE staff_user_id=?')->execute([$started,$actor['id'],$id]);api_audit($db,$actor,'PROBATION_START_DATE_UPDATED','StaffUser',$id,['probationStartedAt'=>$started]);api_ok(['staffUserId'=>$id,'probationStartedAt'=>$started]);
}
function api_require_probation_duty_signature(PDO $db,int $id,int $week): void {
    $actor=api_actor($db,true);
    $signature=$db->prepare('SELECT service_date AS serviceDate,staff_signed_at AS staffSignedAt FROM staff_probation_weekly_logs WHERE staff_user_id=? AND week_number=?');$signature->execute([$id,$week]);$log=$signature->fetch();
    if(!$log||!$log['staffSignedAt'])api_error('DUTY_TEACHER_SIGNATURE_REQUIRED','The teacher assigned alongside this probation teacher must sign the teaching record before leadership can complete the weekly report.',409);
    api_require_probation_service_day_has_occurred((string)$log['serviceDate']);
}
function api_confirm_probation_week(PDO $db,int $id,int $week): never {
    $actor=api_actor($db,true);$v=api_input();if($week<1||$week>12)api_error('VALIDATION_ERROR','Choose a valid supported-service week.',422);$teacher=$db->prepare("SELECT COALESCE(op.onboarding_status,CASE WHEN s.team_status='PROBATION' THEN 'PROBATION' ELSE 'ONBOARDED' END) AS onboardingStatus,COALESCE(op.probation_target_weeks,4) AS weeks FROM staff_users s LEFT JOIN staff_onboarding_profiles op ON op.staff_user_id=s.id WHERE s.id=? AND s.campus_id=?");$teacher->execute([$id,$actor['campus_id']]);$profile=$teacher->fetch();if(!$profile||$profile['onboardingStatus']!=='PROBATION'||$week>(int)$profile['weeks'])api_error('NOT_ON_PROBATION','This supported-service review is not available.',409);$orientation=$db->prepare("SELECT 1 FROM staff_orientation_records WHERE staff_user_id=? AND attendance_status='ATTENDED' LIMIT 1");$orientation->execute([$id]);$hasOrientation=(bool)$orientation->fetchColumn();if(!$hasOrientation&&empty($v['continueWithoutOrientation']))api_error('ORIENTATION_REQUIRED','This teacher has not yet been marked as having attended TPK Orientation.',409);$date=trim((string)($v['serviceDate']??''));if(!preg_match('/^\\d{4}-\\d{2}-\\d{2}$/',$date))api_error('VALIDATION_ERROR','A service date is required for this review.',422);$service=(string)($v['serviceType']??'');$tribe=trim((string)($v['tribeAgeGroup']??''));$activity=trim((string)($v['lessonTopicActivity']??''));$time=trim((string)($v['timeIn']??''));$note=trim((string)($v['leadershipReviewNote']??''));$db->prepare("INSERT INTO staff_probation_weekly_logs(staff_user_id,week_number,service_date,service_type,tribe_age_group,lesson_topic_activity,time_in,leadership_review_note,super_admin_signed_by_staff_user_id,super_admin_signed_at,attendance_confirmed_at) VALUES(?,?,?,?,?,?,?,?,?,?,NOW()) ON DUPLICATE KEY UPDATE service_date=VALUES(service_date),service_type=VALUES(service_type),tribe_age_group=VALUES(tribe_age_group),lesson_topic_activity=VALUES(lesson_topic_activity),time_in=VALUES(time_in),leadership_review_note=VALUES(leadership_review_note),super_admin_signed_by_staff_user_id=VALUES(super_admin_signed_by_staff_user_id),super_admin_signed_at=VALUES(super_admin_signed_at),attendance_confirmed_at=NOW()")->execute([$id,$week,$date,$service?:null,$tribe?:null,$activity?:null,$time?:null,$note?:null,$actor['id'],date('Y-m-d H:i:s')]);api_audit($db,$actor,'PROBATION_WEEK_CONFIRMED','StaffUser',$id,['week'=>$week,'continuedBeforeOrientation'=>!$hasOrientation]);api_ok(['staffUserId'=>$id,'week'=>$week]);
}
function api_finalize_onboarding(PDO $db,int $id): never {
    $actor=api_actor($db,true);$profile=$db->prepare("SELECT COALESCE(op.onboarding_status,CASE WHEN s.team_status='PROBATION' THEN 'PROBATION' ELSE 'ONBOARDED' END) AS onboardingStatus,COALESCE(op.probation_target_weeks,4) AS weeks FROM staff_users s LEFT JOIN staff_onboarding_profiles op ON op.staff_user_id=s.id WHERE s.id=? AND s.campus_id=?");$profile->execute([$id,$actor['campus_id']]);$teacher=$profile->fetch();if(!$teacher||$teacher['onboardingStatus']!=='PROBATION')api_error('NOT_ON_PROBATION','This teacher is not currently on probation.',409);$orientation=$db->prepare("SELECT COUNT(*) FROM staff_orientation_records WHERE staff_user_id=? AND attendance_status='ATTENDED'");$orientation->execute([$id]);$reviews=$db->prepare('SELECT COUNT(*) FROM staff_probation_weekly_logs WHERE staff_user_id=? AND staff_signed_at IS NOT NULL AND super_admin_signed_at IS NOT NULL');$reviews->execute([$id]);if(!(int)$orientation->fetchColumn()||(int)$reviews->fetchColumn()<(int)$teacher['weeks'])api_error('ONBOARDING_INCOMPLETE','Complete orientation and every supported-service review before onboarding.',409);$db->prepare("UPDATE staff_onboarding_profiles SET onboarding_status='ONBOARDED',onboarded_at=NOW(),updated_by_staff_user_id=? WHERE staff_user_id=?")->execute([$actor['id'],$id]);$db->prepare("UPDATE staff_users SET team_status='ACTIVE' WHERE id=?")->execute([$id]);api_audit($db,$actor,'STAFF_ONBOARDING_FINALIZED','StaffUser',$id);api_ok(['staffUserId'=>$id,'onboardingStatus'=>'ONBOARDED']);
}
function api_unconfirm_probation_week(PDO $db,int $id,int $week): never {
    $actor=api_actor($db,true);if($week<1||$week>12)api_error('VALIDATION_ERROR','Choose a valid supported-service week.',422);
    $log=$db->prepare('SELECT l.id FROM staff_probation_weekly_logs l JOIN staff_users s ON s.id=l.staff_user_id WHERE l.staff_user_id=? AND l.week_number=? AND s.campus_id=?');$log->execute([$id,$week,$actor['campus_id']]);$row=$log->fetch();if(!$row)api_error('PROBATION_LOG_NOT_FOUND','This supported-service record was not found.',404);
    $db->prepare('UPDATE staff_probation_weekly_logs SET super_admin_signed_by_staff_user_id=NULL,super_admin_signed_at=NULL,attendance_confirmed_at=NULL WHERE id=?')->execute([$row['id']]);
    api_audit($db,$actor,'PROBATION_WEEK_UNCONFIRMED','StaffUser',$id,['week'=>$week]);api_ok(['staffUserId'=>$id,'week'=>$week,'confirmed'=>false]);
}
function api_set_account_activity(PDO $db,int $id): never {
    $actor=api_actor($db,true);$v=api_input();if(!array_key_exists('active',$v))api_error('VALIDATION_ERROR','Choose whether the account is active.',422);
    if(!(bool)$v['active'])api_error('VALIDATION_ERROR','TPK team accounts stay active. Remove a person from a roster instead of deactivating their account.',422);
    $s=$db->prepare('SELECT id FROM staff_users WHERE id=? AND campus_id=?');$s->execute([$id,$actor['campus_id']]);if(!$s->fetch())api_error('STAFF_NOT_FOUND','Team member not found.',404);
    $db->prepare("UPDATE staff_users SET is_active=1,team_status=CASE WHEN team_status='INACTIVE' THEN 'ACTIVE' ELSE team_status END,inactive_reason=NULL,inactive_at=NULL,inactive_by_staff_user_id=NULL WHERE id=?")->execute([$id]);
    api_audit($db,$actor,'STAFF_ACCOUNT_ACTIVATED','StaffUser',$id);api_ok(['id'=>$id,'accountActive'=>true]);
}

/* Reports deliberately query only live operational tables.  Historical archive
   files are held in a separate table and never participate in these totals. */
require_once __DIR__.'/first-timers.php';
function api_report_period(): array {
    $year=max(2020,min(2100,(int)($_GET['year']??date('Y'))));$month=max(1,min(12,(int)($_GET['month']??date('n'))));
    $start=sprintf('%04d-%02d-01',$year,$month);$end=(new DateTimeImmutable($start))->modify('+1 month')->format('Y-m-d');
    return [$year,$month,$start,$end];
}
function api_report_data(PDO $db,array $actor,int $year,int $month,string $start,string $end): array {
    $campus=(int)$actor['campus_id'];
    $attendance=$db->prepare("SELECT COUNT(*) AS childrenAttended,SUM(ss.service_type='FIRST_SERVICE') AS firstService,SUM(ss.service_type='SECOND_SERVICE') AS secondService,COUNT(DISTINCT CASE WHEN c.is_first_visit=1 THEN c.id END) AS firstTimeVisits FROM attendance a JOIN service_sessions ss ON ss.id=a.service_session_id JOIN children c ON c.id=a.child_id WHERE ss.campus_id=? AND ss.service_date>=? AND ss.service_date<? AND a.status IN ('CHECKED_IN','PICKUP_REQUESTED','PICKED_UP')");$attendance->execute([$campus,$start,$end]);$summary=$attendance->fetch()?:[];$summary['firstTimeVisits']=tpk_first_timer_report($db,$campus,$start,$end)['total'];
    $children=$db->prepare("SELECT COUNT(*) AS activeChildren,SUM(c.joined_at>=? AND c.joined_at<?) AS newRegistrations,SUM(c.date_of_birth IS NOT NULL AND c.gender IS NOT NULL AND c.class_id IS NOT NULL AND EXISTS(SELECT 1 FROM child_guardians cg JOIN guardians g ON g.id=cg.guardian_id WHERE cg.child_id=c.id AND cg.is_primary=1 AND g.phone IS NOT NULL AND g.phone<>'')) AS completeProfiles FROM children c JOIN families f ON f.id=c.family_id WHERE f.campus_id=? AND c.is_active=1");$children->execute([$start,$end,$campus]);$childTotals=$children->fetch()?:[];
    $follow=$db->prepare("SELECT COUNT(*) AS total,SUM(status='CONTACTED') AS contacted,SUM(status='COULDNT_REACH') AS couldntReach,SUM(status='RESOLVED') AS resolved,SUM(leadership_status IN ('SENT','LEADERSHIP_ATTENTION_REQUIRED')) AS escalated FROM follow_up_cases WHERE campus_id=? AND created_at>=? AND created_at<?");$follow->execute([$campus,$start,$end]);$followTotals=$follow->fetch()?:[];
    $pickup=$db->prepare("SELECT COUNT(*) AS checkedIn,SUM(a.status='PICKED_UP') AS completedPickups FROM attendance a JOIN service_sessions ss ON ss.id=a.service_session_id WHERE ss.campus_id=? AND ss.service_date>=? AND ss.service_date<? AND a.status IN ('CHECKED_IN','PICKUP_REQUESTED','PICKED_UP')");$pickup->execute([$campus,$start,$end]);$pickupTotals=$pickup->fetch()?:[];
    $sunday=$db->prepare("SELECT ss.service_date AS serviceDate,SUM(ss.service_type='FIRST_SERVICE') AS firstService,SUM(ss.service_type='SECOND_SERVICE') AS secondService,COUNT(*) AS total FROM attendance a JOIN service_sessions ss ON ss.id=a.service_session_id WHERE ss.campus_id=? AND ss.service_date>=? AND ss.service_date<? AND a.status IN ('CHECKED_IN','PICKUP_REQUESTED','PICKED_UP') GROUP BY ss.service_date ORDER BY ss.service_date");$sunday->execute([$campus,$start,$end]);$sundays=$sunday->fetchAll();
    $byClass=$db->prepare("SELECT COALESCE(cl.name,'Class pending') AS className,COUNT(*) AS attendance FROM attendance a JOIN service_sessions ss ON ss.id=a.service_session_id LEFT JOIN classes cl ON cl.id=a.class_id WHERE ss.campus_id=? AND ss.service_date>=? AND ss.service_date<? AND a.status IN ('CHECKED_IN','PICKUP_REQUESTED','PICKED_UP') GROUP BY cl.id,cl.name ORDER BY attendance DESC,className");$byClass->execute([$campus,$start,$end]);
    $checked=(int)($pickupTotals['checkedIn']??0);$picked=(int)($pickupTotals['completedPickups']??0);
    return ['year'=>$year,'month'=>$month,'monthLabel'=>(new DateTimeImmutable($start))->format('F Y'),'status'=>(new DateTimeImmutable($end)>new DateTimeImmutable('today'))?'IN_PROGRESS':'COMPLETE','summary'=>['childrenAttended'=>(int)($summary['childrenAttended']??0),'firstTimeVisits'=>(int)($summary['firstTimeVisits']??0),'followUps'=>(int)($followTotals['contacted']??0),'safePickupRate'=>$checked?round($picked/$checked*100):0,'firstServiceAttendance'=>(int)($summary['firstService']??0),'secondServiceAttendance'=>(int)($summary['secondService']??0),'averageSundayAttendance'=>count($sundays)?round((int)($summary['childrenAttended']??0)/count($sundays)):0,'sundays'=>count($sundays),'newRegistrations'=>(int)($childTotals['newRegistrations']??0),'activeChildren'=>(int)($childTotals['activeChildren']??0),'completeProfiles'=>(int)($childTotals['completeProfiles']??0),'familiesNeedFollowUp'=>(int)($followTotals['total']??0),'familiesContacted'=>(int)($followTotals['contacted']??0),'couldntReach'=>(int)($followTotals['couldntReach']??0),'resolved'=>(int)($followTotals['resolved']??0),'escalated'=>(int)($followTotals['escalated']??0),'checkedIn'=>$checked,'completedPickups'=>$picked],'attendanceBySunday'=>$sundays,'attendanceByClass'=>$byClass->fetchAll()];
}
function api_reports_monthly(PDO $db): never {
    $actor=api_actor($db,true);[$year,$month,$start,$end]=api_report_period();$report=api_report_data($db,$actor,$year,$month,$start,$end);$months=[];
    for($m=1;$m<=12;$m++){ $from=sprintf('%04d-%02d-01',$year,$m);$to=(new DateTimeImmutable($from))->modify('+1 month')->format('Y-m-d');$exists=$db->prepare("SELECT COUNT(*) FROM attendance a JOIN service_sessions ss ON ss.id=a.service_session_id WHERE ss.campus_id=? AND ss.service_date>=? AND ss.service_date<?");$exists->execute([(int)$actor['campus_id'],$from,$to]);$count=(int)$exists->fetchColumn();$monthReport=$count?api_report_data($db,$actor,$year,$m,$from,$to):null;$months[]=['year'=>$year,'month'=>$m,'monthLabel'=>(new DateTimeImmutable($from))->format('F Y'),'sundays'=>$monthReport?count($monthReport['attendanceBySunday']):0,'available'=>$count>0,'attendance'=>$monthReport?$monthReport['summary']['childrenAttended']:0,'firstTimeVisits'=>$monthReport?$monthReport['summary']['firstTimeVisits']:0,'followUps'=>$monthReport?$monthReport['summary']['followUps']:0]; }
    api_ok(['selected'=>$report,'months'=>$months]);
}
function api_report_detail(PDO $db,int $year,int $month): never { $actor=api_actor($db,true);$start=sprintf('%04d-%02d-01',$year,$month);$end=(new DateTimeImmutable($start))->modify('+1 month')->format('Y-m-d');api_ok(api_report_data($db,$actor,$year,$month,$start,$end)); }
function api_archive_records(PDO $db): never {
    if(!api_table_exists($db,'historical_archive_records')){api_actor($db,true);[$page,$limit]=api_page();api_ok([],200,['page'=>$page,'limit'=>$limit,'total'=>0,'totalPages'=>1,'available'=>false]);}
    $actor=api_actor($db,true);[$page,$limit,$offset]=api_page();$where=['archive.campus_id=?','archive.is_archived=0'];$params=[(int)$actor['campus_id']];$search=trim((string)($_GET['search']??''));if($search!==''){$where[]='(archive.record_name LIKE ? OR archive.original_filename LIKE ? OR archive.description LIKE ?)';$params=array_merge($params,array_fill(0,3,'%'.$search.'%'));}if(($year=(int)($_GET['year']??0))>0){$where[]='YEAR(COALESCE(archive.period_start,archive.period_end))=?';$params[]=$year;}if(($type=trim((string)($_GET['type']??'')))!==''){ $where[]='archive.record_type=?';$params[]=$type;}$filter=' WHERE '.implode(' AND ',$where);$count=$db->prepare('SELECT COUNT(*) FROM historical_archive_records archive'.$filter);$count->execute($params);$total=(int)$count->fetchColumn();$sql="SELECT archive.id,archive.record_name AS recordName,archive.record_type AS recordType,archive.period_type AS periodType,archive.period_start AS periodStart,archive.period_end AS periodEnd,archive.description,archive.original_filename AS originalFilename,archive.mime_type AS mimeType,archive.file_size_bytes AS fileSizeBytes,archive.created_at AS uploadedAt,COALESCE(NULLIF(TRIM(CONCAT(COALESCE(profile.title,''),' ',COALESCE(profile.first_name,''),' ',COALESCE(profile.last_name,''))),''),staff.name) AS uploadedBy FROM historical_archive_records archive JOIN staff_users staff ON staff.id=archive.uploaded_by_staff_user_id LEFT JOIN teacher_profiles profile ON profile.staff_user_id=staff.id$filter ORDER BY archive.created_at DESC LIMIT $limit OFFSET $offset";$rows=$db->prepare($sql);$rows->execute($params);api_ok($rows->fetchAll(),200,['page'=>$page,'limit'=>$limit,'total'=>$total,'totalPages'=>max(1,(int)ceil($total/$limit))]);
}
function api_archive_download(PDO $db,int $id): never {
    $actor=api_actor($db,true);$record=$db->prepare('SELECT original_filename,stored_filename,mime_type FROM historical_archive_records WHERE id=? AND campus_id=? AND is_archived=0 LIMIT 1');$record->execute([$id,(int)$actor['campus_id']]);$file=$record->fetch();if(!$file)api_error('ARCHIVE_RECORD_NOT_FOUND','This historical record is not available.',404);$path=dirname(__DIR__).'/public/uploads/archive/'.basename((string)$file['stored_filename']);if(!is_file($path))api_error('ARCHIVE_FILE_NOT_FOUND','The original archive file is no longer available.',404);$downloadName=str_replace('"','',basename((string)$file['original_filename']));header('Access-Control-Allow-Origin: '.tpk_cors_origin());header('Vary: Origin');header('Access-Control-Expose-Headers: Content-Disposition');header('Content-Type: '.((string)$file['mime_type']?:'application/octet-stream'));header('Content-Length: '.(string)filesize($path));header('Content-Disposition: attachment; filename="'.$downloadName.'"');readfile($path);exit;
}
function api_archive_upload(PDO $db): never {
    $actor=api_actor($db,true);$file=$_FILES['file']??null;if(!is_array($file)||($file['error']??UPLOAD_ERR_NO_FILE)!==UPLOAD_ERR_OK)api_error('VALIDATION_ERROR','Choose a historical file to upload.',422);if(($file['size']??0)>20*1024*1024)api_error('VALIDATION_ERROR','Archive files must be 20 MB or smaller.',422);$name=trim((string)($_POST['recordName']??''));$type=strtoupper(trim((string)($_POST['recordType']??'')));$periodType=strtoupper(trim((string)($_POST['periodType']??'')));$allowedTypes=['ATTENDANCE','CHILDREN_RECORDS','REGISTRATION_RECORDS','FOLLOW_UP_RECORDS','TEAM_ROSTER','OTHER'];$allowedPeriods=['SINGLE_MONTH','DATE_RANGE','FULL_YEAR'];if($name===''||!in_array($type,$allowedTypes,true)||!in_array($periodType,$allowedPeriods,true))api_error('VALIDATION_ERROR','Complete the record name, type, and period.',422);$start=trim((string)($_POST['periodStart']??''));$end=trim((string)($_POST['periodEnd']??''));if(($start!==''&&!preg_match('/^\d{4}-\d{2}-\d{2}$/',$start))||($end!==''&&!preg_match('/^\d{4}-\d{2}-\d{2}$/',$end)))api_error('VALIDATION_ERROR','Choose a valid period.',422);$mime=(new finfo(FILEINFO_MIME_TYPE))->file($file['tmp_name']);$extensions=['application/pdf'=>'pdf','text/csv'=>'csv','application/vnd.ms-excel'=>'xls','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'=>'xlsx','application/msword'=>'doc','application/vnd.openxmlformats-officedocument.wordprocessingml.document'=>'docx'];if(!isset($extensions[$mime]))api_error('VALIDATION_ERROR','Use an XLS, XLSX, CSV, PDF, DOC, or DOCX file.',422);$dir=dirname(__DIR__).'/public/uploads/archive';if(!is_dir($dir)&&!mkdir($dir,0750,true)&&!is_dir($dir))api_error('STORAGE_UNAVAILABLE','Archive storage is unavailable.',503);$stored='archive-'.bin2hex(random_bytes(16)).'.'.$extensions[$mime];if(!move_uploaded_file($file['tmp_name'],$dir.'/'.$stored))api_error('STORAGE_UNAVAILABLE','The historical file could not be stored.',503);$insert=$db->prepare('INSERT INTO historical_archive_records(campus_id,record_name,record_type,period_type,period_start,period_end,description,original_filename,stored_filename,mime_type,file_size_bytes,uploaded_by_staff_user_id) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)');$insert->execute([(int)$actor['campus_id'],$name,$type,$periodType,$start?:null,$end?:null,trim((string)($_POST['description']??''))?:null,basename((string)$file['name']),$stored,$mime,(int)$file['size'],(int)$actor['id']]);$id=(int)$db->lastInsertId();api_audit($db,$actor,'HISTORICAL_ARCHIVE_UPLOADED','HistoricalArchiveRecord',$id,['recordType'=>$type,'archiveOnly'=>true]);api_ok(['id'=>$id,'archiveOnly'=>true],201);
}

if(api_method()==='OPTIONS') api_ok(null,204);
try { $db=api_db();$path=api_path();$method=api_method();
    if ($method==='GET' && $path==='/api/v1/global/overview') workspace_overview($db);
    if ($method==='GET' && $path==='/api/v1/global/admin-control') workspace_admin_control($db);
    if ($method==='PATCH' && preg_match('#^/api/v1/global/admin-control/(\d+)$#',$path,$m)) workspace_admin_control_update($db,(int)$m[1]);
    event_history_routes($db,$path,$method);
    if(preg_match('#^/api/v1/public/events/([a-f0-9]{48})$#',$path,$m)&&in_array($method,['GET','POST'],true))api_public_event($db,$m[1],$method==='POST');
    if($method==='GET'&&$path==='/api/v1/events')api_events($db);
    if($method==='PUT'&&preg_match('#^/api/v1/events/(\d+)/teen-rules$#',$path,$m))api_event_teen_rules($db,(int)$m[1]);
    if($method==='POST'&&$path==='/api/v1/events')api_event_save($db);
    if(preg_match('#^/api/v1/events/(\d+)$#',$path,$m)) { if($method==='GET')api_events($db,(int)$m[1]);if($method==='PATCH')api_event_save($db,(int)$m[1]); }
    if($method==='GET'&&preg_match('#^/api/v1/events/(\d+)/family$#',$path,$m))api_event_family($db,(int)$m[1]);
    if($method==='POST'&&preg_match('#^/api/v1/events/(\d+)/(sessions|groups|volunteers)$#',$path,$m))api_event_setup($db,(int)$m[1],$m[2]);
    if($method==='POST'&&preg_match('#^/api/v1/events/(\d+)/registrations$#',$path,$m))api_event_registration($db,(int)$m[1]);
    if($method==='POST'&&preg_match('#^/api/v1/events/(\d+)/check-in$#',$path,$m))api_event_arrival($db,(int)$m[1]);
    if($method==='POST'&&preg_match('#^/api/v1/events/(\d+)/pickup$#',$path,$m))api_event_arrival($db,(int)$m[1],true);
    if($method==='POST'&&preg_match('#^/api/v1/events/(\d+)/group-assignment$#',$path,$m))api_event_group_assignment($db,(int)$m[1]);
    if($method==='POST'&&preg_match('#^/api/v1/events/(\d+)/duplicate$#',$path,$m))api_event_duplicate($db,(int)$m[1]);
    if($method==='GET'&&$path==='/api/v1/teacher-attendance')api_teacher_attendance($db);
    if($method==='GET'&&$path==='/api/v1/teacher-attendance/my-sunday')api_teacher_my_sunday($db);
    if($method==='GET'&&$path==='/api/v1/teacher-attendance/my-mdwk')api_teacher_my_mdwk($db);
    if($method==='POST'&&preg_match('#^/api/v1/teacher-attendance/services/(\d+)/confirm$#',$path,$m))api_teacher_confirm_mdwk($db,(int)$m[1]);
    if($method==='PUT'&&preg_match('#^/api/v1/teacher-attendance/services/(\d+)/absence-reason$#',$path,$m))api_teacher_absence_reason($db,(int)$m[1]);
    if($method==='POST'&&$path==='/api/v1/teacher-attendance/services')api_teacher_create_service($db);
    if($method==='POST'&&preg_match('#^/api/v1/teacher-attendance/services/(\d+)/qr$#',$path,$m))api_teacher_qr($db,(int)$m[1]);
    if($method==='PUT'&&preg_match('#^/api/v1/teacher-attendance/services/(\d+)/security$#',$path,$m))api_teacher_security($db,(int)$m[1]);
    if($method==='GET'&&preg_match('#^/api/v1/teacher-attendance/services/(\d+)/challenge$#',$path,$m))api_teacher_challenge($db,(int)$m[1]);
    if($method==='POST'&&preg_match('#^/api/v1/teacher-attendance/services/(\d+)/sign-in$#',$path,$m))api_teacher_signin($db,(int)$m[1]);
    if($method==='PUT'&&preg_match('#^/api/v1/teacher-attendance/leads/(\d+)$#',$path,$m))api_teacher_welfare_lead($db,(int)$m[1]);
    if($method==='PATCH'&&preg_match('#^/api/v1/teacher-attendance/cases/(\d+)$#',$path,$m))api_teacher_welfare_case($db,(int)$m[1]);
    if($method==='GET'&&$path==='/api/v1/campuses')api_list_campuses($db);
    if(preg_match('#^/api/v1/campuses/(\d+)$#',$path,$m))api_campus($db,(int)$m[1]);
    if($method==='GET'&&$path==='/api/v1/classrooms')api_classrooms_context($db);
    if($method==='GET'&&$path==='/api/v1/assembly')api_assembly($db);
    if($method==='GET'&&preg_match('#^/api/v1/assembly/activities/(\d+)/reactions$#',$path,$m))api_assembly_activity_reaction($db,(int)$m[1]);
    if($method==='PUT'&&preg_match('#^/api/v1/assembly/activities/(\d+)/reaction$#',$path,$m))api_assembly_activity_reaction($db,(int)$m[1],true);
    if($method==='GET'&&$path==='/api/v1/curriculum')api_curriculum($db);
    if($method==='POST'&&$path==='/api/v1/curriculum/resources')api_curriculum_save($db);
    if($method==='GET'&&preg_match('#^/api/v1/curriculum/resources/(\d+)/file$#',$path,$m))api_curriculum_file($db,(int)$m[1]);
    if($method==='POST'&&$path==='/api/v1/curriculum/classes')api_curriculum_class_save($db);
    if($method==='PATCH'&&preg_match('#^/api/v1/curriculum/classes/(\d+)$#',$path,$m))api_curriculum_class_save($db,(int)$m[1]);
    if($method==='GET'&&preg_match('#^/api/v1/assembly/media/(\\d+)$#',$path,$m))api_assembly_media_download($db,(int)$m[1]);
    if(preg_match('#^/api/v1/classroom-reviews/(\\d+)/discussion$#',$path,$m)&&$method==='GET')api_discussion($db,(int)$m[1]);
    if(preg_match('#^/api/v1/classroom-reviews/(\\d+)/replies$#',$path,$m)&&$method==='POST')api_discussion($db,(int)$m[1],'reply');
    if(preg_match('#^/api/v1/classroom-reviews/(\\d+)/reaction$#',$path,$m)&&$method==='PUT')api_discussion($db,(int)$m[1],'reaction');
    if($method==='POST'&&$path==='/api/v1/assembly/activities')api_assembly_activity($db);
    if($method==='PATCH'&&preg_match('#^/api/v1/assembly/activities/(\d+)$#',$path,$m))api_assembly_activity($db,(int)$m[1]);
    if($method==='POST'&&$path==='/api/v1/assembly/notes')api_assembly_note($db);
    if($method==='GET'&&preg_match('#^/api/v1/assembly/notes/(\d+)/reactions$#',$path,$m))api_assembly_note_reaction($db,(int)$m[1]);
    if($method==='PUT'&&preg_match('#^/api/v1/assembly/notes/(\d+)/reaction$#',$path,$m))api_assembly_note_reaction($db,(int)$m[1],true);
    if($method==='GET'&&preg_match('#^/api/v1/classrooms/(\d+)$#',$path,$m))api_classroom_detail($db,(int)$m[1]);
    if($method==='POST'&&preg_match('#^/api/v1/classrooms/(\d+)/assignments$#',$path,$m))api_create_classroom_assignment($db,(int)$m[1]);
    if($method==='POST'&&preg_match('#^/api/v1/classrooms/(\d+)/notes$#',$path,$m))api_create_classroom_note($db,(int)$m[1]);
    if($method==='POST'&&preg_match('#^/api/v1/classrooms/(\d+)/weekly-reviews$#',$path,$m))api_create_classroom_weekly_review($db,(int)$m[1]);
    if($method==='PATCH'&&preg_match('#^/api/v1/classroom-assignments/(\d+)/children/(\d+)$#',$path,$m))api_submission($db,(int)$m[1],(int)$m[2]);
    if($method==='GET'&&$path==='/api/v1/classes')api_list_classes($db);
    if($method==='POST'&&$path==='/api/v1/classes')api_create_class($db);
    if(preg_match('#^/api/v1/classes/(\d+)$#',$path,$m))api_class($db,(int)$m[1]);
    if($method==='GET'&&preg_match('#^/api/v1/classes/(\d+)/children$#',$path,$m)){$_GET['classId']=$m[1];api_list_children($db);}
    if($method==='GET'&&$path==='/api/v1/children')api_list_children($db);
    if($method==='GET'&&$path==='/api/v1/children/summary')api_children_summary($db);
    if($method==='GET'&&$path==='/api/v1/children/attendance-report')api_children_attendance_report($db);
    if($method==='POST'&&$path==='/api/v1/children/registrations')api_register_children($db);
    if($method==='GET'&&$path==='/api/v1/children/registrations/family')api_registration_family_lookup($db);
    if($method==='POST'&&$path==='/api/v1/children')api_create_child($db);
    if($method==='GET'&&preg_match('#^/api/v1/children/(\d+)/attendance$#',$path,$m))api_child_attendance($db,(int)$m[1]);
    if($method==='GET'&&preg_match('#^/api/v1/children/(\d+)/follow-ups$#',$path,$m))api_child_followups($db,(int)$m[1]);
    if(preg_match('#^/api/v1/children/(\d+)/(care-profile|emergency-profile|ministry-profile)$#',$path,$m)){api_profile($db,(int)$m[1],['care-profile'=>'child_care_profiles','emergency-profile'=>'child_emergency_profiles','ministry-profile'=>'child_ministry_profiles'][$m[2]]);}
    if($method==='GET'&&preg_match('#^/api/v1/children/(\d+)/guardians$#',$path,$m))api_child_guardians($db,(int)$m[1]);
    if(preg_match('#^/api/v1/children/(\d+)$#',$path,$m))api_child($db,(int)$m[1]);
    if($method==='GET'&&$path==='/api/v1/guardians')api_guardians_directory($db);
    if($method==='GET'&&$path==='/api/v1/guardians/summary')api_guardian_directory_summary($db);
    if($method==='GET'&&$path==='/api/v1/guardians/relationships')api_guardian_relationships($db);
    if($method==='GET'&&$path==='/api/v1/follow-ups')api_followups($db);
    if($method==='GET'&&$path==='/api/v1/follow-ups/summary')api_followup_summary($db);
    if($method==='GET'&&$path==='/api/v1/follow-ups/recipients')api_followup_recipients($db);
    if($method==='GET'&&$path==='/api/v1/follow-ups/assignees')api_followup_assignees($db);
    if($method==='PATCH'&&preg_match('#^/api/v1/follow-ups/(\d+)/assignment$#',$path,$m))api_assign_followup($db,(int)$m[1]);
    if($method==='POST'&&preg_match('#^/api/v1/follow-ups/(\d+)/escalations$#',$path,$m))api_followup_escalate($db,(int)$m[1]);
    if(preg_match('#^/api/v1/follow-ups/(\d+)$#',$path,$m))api_followup($db,(int)$m[1]);
    if($method==='GET'&&$path==='/api/v1/reports/first-timers') { $actor=api_actor($db,true);[$year,$month,$start,$end]=api_report_period();api_ok(tpk_first_timer_report($db,(int)$actor['campus_id'],$start,$end)); }
    if($method==='GET'&&$path==='/api/v1/reports/monthly')api_reports_monthly($db);
    if($method==='GET'&&preg_match('#^/api/v1/reports/monthly/(\d{4})/(\d{1,2})$#',$path,$m))api_report_detail($db,(int)$m[1],(int)$m[2]);
    if($method==='GET'&&$path==='/api/v1/archive-records')api_archive_records($db);
    if($method==='GET'&&preg_match('#^/api/v1/archive-records/(\d+)/download$#',$path,$m))api_archive_download($db,(int)$m[1]);
    if($method==='POST'&&$path==='/api/v1/archive-records')api_archive_upload($db);
    if($method==='GET'&&$path==='/api/v1/families')api_families_directory($db);
    if($method==='GET'&&$path==='/api/v1/families/summary')api_families_summary($db);
    if($method==='GET'&&preg_match('#^/api/v1/families/(\d+)$#',$path,$m))api_family_directory_detail($db,(int)$m[1]);
    if($method==='GET'&&preg_match('#^/api/v1/guardians/(\d+)$#',$path,$m))api_guardian_directory_detail($db,(int)$m[1]);
    if($method==='PATCH'&&preg_match('#^/api/v1/guardians/(\d+)$#',$path,$m))api_guardian($db,(int)$m[1]);
    if($method==='POST'&&$path==='/api/v1/public/check-in/lookup')api_public_lookup($db);
    if($method==='POST'&&$path==='/api/v1/public/families/verify')api_parent_family_access($db);
    if($method==='POST'&&$path==='/api/v1/public/families/children')api_parent_add_sibling($db);
    if ($path === '/api/v1/system/modules' && in_array($method, ['GET', 'PATCH'], true)) {
        require_once __DIR__.'/module-visibility.php';
        api_module_visibility($db, $method);
    }
    if($method==='GET'&&$path==='/api/v1/system/status')api_system_status($db);
    if($method==='GET'&&$path==='/api/v1/me/people-access')api_people_permissions($db);
    if(in_array($method,['GET','POST'],true)&&$path==='/api/v1/webhooks/meta/whatsapp')tpk_notification_webhook($db);
    if(in_array($method,['GET','PATCH'],true)&&$path==='/api/v1/me/notification-preferences')api_notification_preferences($db);
    if($method==='GET'&&$path==='/api/v1/admin/notification-deliveries')api_notification_deliveries($db);
    if($method==='POST'&&preg_match('#^/api/v1/admin/notification-deliveries/(\d+)/retry$#',$path,$m))api_notification_retry($db,(int)$m[1]);
    if($method==='GET'&&$path==='/api/v1/notifications')api_notifications($db);
    if($method==='GET'&&$path==='/api/v1/service-sessions/current')api_current_session($db);
    if($path==='/api/v1/service-sessions/sunday-schedule')api_sunday_schedule($db);
    if($method==='POST'&&$path==='/api/v1/service-sessions/prepare-sunday')api_prepare_sunday($db);
    if($method==='GET'&&$path==='/api/v1/service-sessions')api_sessions($db);
    if(preg_match('#^/api/v1/service-sessions/(\d+)$#',$path,$m))api_session($db,(int)$m[1]);
    if($method==='GET'&&$path==='/api/v1/roster')api_roster($db);
    if($method==='GET'&&$path==='/api/v1/roster/management')api_roster_management($db);
    if($method==='POST'&&$path==='/api/v1/roster/assignments')api_create_roster_assignment($db);
    if($method==='DELETE'&&preg_match('#^/api/v1/roster/assignments/(\d+)$#',$path,$m))api_cancel_roster_assignment($db,(int)$m[1]);
    if($method==='PATCH'&&$path==='/api/v1/roster/month-state')api_roster_month_state($db);
    if($method==='POST'&&$path==='/api/v1/roster/teacher-reminders')api_roster_teacher_reminder($db);
    if($method==='GET'&&$path==='/api/v1/me/roster')api_my_roster($db,'all');
    if($path==='/api/v1/me/profile')api_my_profile($db);
    if($method==='POST'&&$path==='/api/v1/me/profile-photo')api_profile_photo($db);
    if($method==='DELETE'&&$path==='/api/v1/me/profile-photo')api_remove_profile_photo($db);
    if($method==='GET'&&$path==='/api/v1/me/assignments/today')api_my_roster($db,'today');
    if($method==='GET'&&$path==='/api/v1/me/assignments/upcoming')api_my_roster($db,'upcoming');
    if($method==='POST'&&preg_match('#^/api/v1/roster/assignments/(\d+)/confirm-presence$#',$path,$m))api_confirm_presence($db,(int)$m[1]);
    if($method==='GET'&&$path==='/api/v1/dashboard/overview')api_dashboard($db);
    if($method==='GET'&&$path==='/api/v1/check-in-requests')api_checkin_requests($db);
    if($method==='POST'&&preg_match('#^/api/v1/check-in-requests/(\d+)/approve$#',$path,$m))api_approve_checkin_request($db,(int)$m[1]);
    if($method==='GET'&&$path==='/api/v1/check-ins')api_checkins($db);
    if($method==='GET'&&$path==='/api/v1/assisted-check-ins/family')api_assisted_family_lookup($db);
    if($method==='POST'&&$path==='/api/v1/assisted-check-ins')api_assisted_checkin($db);
    if($method==='GET'&&$path==='/api/v1/pickup-dashboard')api_pickup_dashboard($db);
    if($method==='GET'&&$path==='/api/v1/pickup-codes')api_pickup_code_lookup($db);
    if($method==='POST'&&$path==='/api/v1/pickup-codes/assisted-lookup')api_assisted_pickup_lookup($db);
    if($method==='POST'&&preg_match('#^/api/v1/pickup-codes/(\d+)/complete$#',$path,$m))api_complete_pickup_code($db,(int)$m[1]);
    if($method==='PATCH'&&preg_match('#^/api/v1/staff/(\d+)/access-level$#',$path,$m))api_set_access($db,(int)$m[1]);
    if($method==='GET'&&$path==='/api/v1/sub-units')api_sub_units($db);
    if($method==='PUT'&&preg_match('#^/api/v1/staff/(\d+)/sub-units$#',$path,$m))api_set_staff_sub_units($db,(int)$m[1]);
    if($method==='GET'&&$path==='/api/v1/team/photos')api_teacher_photos($db);
    if($method==='GET'&&$path==='/api/v1/team')api_team($db);
    if ($method==='POST' && $path==='/api/v1/admin-invites') {
        require_once __DIR__.'/admin-invites.php';
        tpk_admin_invite($db);
    }
    if ($method==='POST' && $path==='/api/v1/directory/import') {
        $actor=api_actor($db,true);
        require_once __DIR__.'/directory-import.php';
        try { $result=directory_import($db,(int)$actor['campus_id'],api_input()['rows']??[]); }
        catch(InvalidArgumentException $e){api_error('INVALID_IMPORT',$e->getMessage(),422);}
        api_audit($db,$actor,'DIRECTORY_IMPORTED','Campus',(int)$actor['campus_id'],$result);
        api_ok($result);
    }
    if($method==='GET'&&$path==='/api/v1/transfers')api_transfer_list($db);
    if($method==='GET'&&$path==='/api/v1/transfers/campuses')api_transfer_campuses($db);
    if($method==='POST'&&$path==='/api/v1/transfers')api_transfer_create($db);
    if($method==='POST'&&preg_match('#^/api/v1/transfers/(\d+)/decision$#',$path,$m))api_transfer_decision($db,(int)$m[1]);
    if($method==='GET'&&preg_match('#^/api/v1/staff/(\d+)/roster$#',$path,$m))api_staff_roster($db,(int)$m[1]);
    if($method==='GET'&&preg_match('#^/api/v1/staff/(\d+)/probation/journey$#',$path,$m))api_probation_journey($db,(int)$m[1]);
    if($method==='POST'&&preg_match('#^/api/v1/staff/(\d+)/probation/orientation$#',$path,$m))api_record_orientation($db,(int)$m[1]);
    if($method==='PATCH'&&preg_match('#^/api/v1/staff/(\d+)/probation/details$#',$path,$m))api_update_probation_details($db,(int)$m[1]);
    if($method==='PATCH'&&preg_match('#^/api/v1/staff/(\d+)/probation/weeks/(\d+)/log$#',$path,$m))api_save_probation_week_log($db,(int)$m[1],(int)$m[2]);
    if($method==='PATCH'&&preg_match('#^/api/v1/staff/(\d+)/probation/weeks/(\d+)/reflection$#',$path,$m))api_save_probation_reflection($db,(int)$m[1],(int)$m[2]);
    if($method==='POST'&&preg_match('#^/api/v1/staff/(\d+)/probation/weeks/(\d+)/confirm$#',$path,$m)){api_require_probation_duty_signature($db,(int)$m[1],(int)$m[2]);api_confirm_probation_week($db,(int)$m[1],(int)$m[2]);}
    if($method==='DELETE'&&preg_match('#^/api/v1/staff/(\d+)/probation/weeks/(\d+)/confirm$#',$path,$m))api_unconfirm_probation_week($db,(int)$m[1],(int)$m[2]);
    if($method==='PATCH'&&preg_match('#^/api/v1/staff/(\d+)/probation/finalize$#',$path,$m))api_finalize_onboarding($db,(int)$m[1]);
    if($method==='PATCH'&&preg_match('#^/api/v1/staff/(\d+)/onboarding$#',$path,$m))api_update_onboarding($db,(int)$m[1]);
    if($method==='GET'&&preg_match('#^/api/v1/staff/(\d+)/probation-log$#',$path,$m))api_probation_log($db,(int)$m[1]);
    if($method==='POST'&&preg_match('#^/api/v1/staff/(\d+)/probation-log/weeks/(\d+)/sign$#',$path,$m))api_sign_probation_log($db,(int)$m[1],(int)$m[2]);
    if($method==='PATCH'&&preg_match('#^/api/v1/staff/(\d+)/account-activity$#',$path,$m))api_set_account_activity($db,(int)$m[1]);
    api_error('ROUTE_NOT_FOUND','The requested API endpoint was not found.',404);
} catch(PDOException $e){error_log('[TPK API v1] '.$e->getMessage());api_error('DATA_UNAVAILABLE','The requested data is not available yet. Confirm that the v1 database migration has been applied.',503);
} catch(Throwable $e){error_log('[TPK API v1] '.$e->getMessage());api_error('SERVER_ERROR','Something went wrong while handling your request.',500);}
