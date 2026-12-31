<?php
declare(strict_types=1);
require __DIR__ . '/../config.php';
require_once __DIR__ . '/staff-session.php';
require_once __DIR__ . '/workspace-roles.php';

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') json_response([]);
require_once __DIR__.'/admin-invites.php';
const TPK_TEACHER_CAMPUSES = ['PETRA-LEKKI', 'PETRA-MABUSHI'];
$db = db();
if ($_SERVER['REQUEST_METHOD']==='POST' && parse_url($_SERVER['REQUEST_URI'],PHP_URL_PATH)==='/api/teachers/recovery-relay') {
    require_once __DIR__.'/teacher-recovery-relay.php';
    tpk_recovery_relay($db,(string)file_get_contents('php://input'),(string)($_SERVER['HTTP_X_TPK_RECOVERY_SIGNATURE']??''));
}

if ($_SERVER['REQUEST_METHOD']==='POST' && parse_url($_SERVER['REQUEST_URI'],PHP_URL_PATH)==='/api/teachers/email-code'){
    $email=strtolower(trim((string)(teacher_input()['email']??'')));
    $member=$db->prepare("SELECT id FROM staff_users WHERE LOWER(TRIM(email))=? AND is_active=1 AND account_status='VERIFIED' AND team_status<>'INACTIVE' AND access_level<>'EVENT_VOLUNTEER' LIMIT 2");
    $member->execute([$email]);
    $matches=$member->fetchAll();
    // Use the same response for unknown and known addresses.
    if(count($matches)===1&&filter_var($email,FILTER_VALIDATE_EMAIL))tpk_email_code($email);
    json_response(['enabled'=>getenv('TPK_AUTH_MAIL_READY')==='1'&&getenv('TPK_SUPABASE_PUBLISHABLE_KEY')]);
}
$method = $_SERVER['REQUEST_METHOD'];
$path = rtrim(parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH), '/');

function teacher_input(): array { return $_POST ?: body(); }
function teacher_request_origin(): string {
    return rtrim(getenv('TPK_FRONTEND_URL') ?: (getenv('FRONTEND_ORIGIN') ?: 'http://localhost:3000'), '/');
}
function teacher_response(PDO $db, array $teacher): array {
    $role=workspace_role($db,(int)$teacher['staff_user_id'],$teacher['access_level']);
    if ($role['minister']) $teacher['title']='Min.';
    return $role+['campusCode' => $teacher['campus_code'], 'staffUserId' => (int)$teacher['staff_user_id'], 'name' => trim($teacher['first_name'] . ' ' . $teacher['last_name']), 'firstName' => $teacher['first_name'], 'lastName' => $teacher['last_name'], 'title' => $teacher['title'] ?: (($teacher['gender'] ?? '') === 'FEMALE' ? 'Auntie' : (($teacher['gender'] ?? '') === 'MALE' ? 'Uncle' : '')), 'accessLevel' => $teacher['access_level'], 'teamStatus' => $teacher['team_status'], 'profileImageUrl' => $teacher['profile_image_url'] ?? null, 'role' => $teacher['access_level']==='EVENT_VOLUNTEER'?'Event Volunteer':'TPK Teacher'];
}
function teacher_issue_session(PDO $db, int $staffId): string {
    $token = bin2hex(random_bytes(32));
    $db->prepare('DELETE FROM staff_sessions WHERE staff_user_id=? AND (expires_at < NOW() OR revoked_at IS NOT NULL)')->execute([$staffId]);
    $db->prepare('INSERT INTO staff_sessions(staff_user_id,token_hash,expires_at) VALUES(?,?,DATE_ADD(NOW(), INTERVAL 48 HOUR))')->execute([$staffId, hash('sha256', $token)]);
    return $token;
}
if ($method === 'GET' && $path === '/api/teachers/register') json_response(['endpoint' => '/api/teachers/register', 'method' => 'POST', 'message' => 'Submit teacher registration details to create a TPK account.']);

if ($method === 'POST' && $path === '/api/teachers/register') {
    $v = teacher_input();
    $code = $v['campusCode'] ?? null;
    if (!in_array($code, TPK_TEACHER_CAMPUSES, true)) json_response(['error'=>'Choose TPK Lekki or TPK Abuja to register.'],422);
    $lookup = $db->prepare('SELECT id FROM campuses WHERE code=?');
    $lookup->execute([$code]);
    $campusId = (int)$lookup->fetchColumn();
    if (!$campusId) json_response(['error'=>'This campus is currently unavailable. Please contact the TPK team.'],503);
    foreach (['gender','firstName','lastName','birthDate','whatsappNumber','email','residentialAddress','password','confirmPassword'] as $key) if (empty(trim((string)($v[$key] ?? '')))) json_response(['error' => 'Please complete all required registration details.'], 422);
    $gender = strtoupper(trim((string)$v['gender']));
    if (!in_array($gender, ['FEMALE', 'MALE'], true)) json_response(['error' => 'Choose Female or Male.'], 422);
    $title = $gender === 'FEMALE' ? 'Auntie' : 'Uncle';
    $firstName = trim(preg_replace('/\s+/', ' ', (string)$v['firstName']) ?: '');
    $lastName = trim(preg_replace('/\s+/', ' ', (string)$v['lastName']) ?: '');
    $address = trim((string)$v['residentialAddress']);
    if ($firstName === '' || $lastName === '' || $address === '') json_response(['error' => 'Enter your first name, last name, and house address.'], 422);
    $birthDate = trim((string)$v['birthDate']);
    $birth = DateTimeImmutable::createFromFormat('!Y-m-d', $birthDate);
    $birthErrors = DateTimeImmutable::getLastErrors();
    if (!$birth || ($birthErrors !== false && ($birthErrors['warning_count'] || $birthErrors['error_count'])) || $birth->format('Y-m-d') !== $birthDate || $birth > new DateTimeImmutable('today')) {
        json_response(['error' => 'Enter a valid date of birth that is not in the future.'], 422);
    }
    if ($v['password'] !== $v['confirmPassword']) json_response(['error' => 'Your passwords do not match.'], 422);
    if (strlen((string)$v['password']) < 8) json_response(['error' => 'Password must be at least 8 characters.'], 422);
    $whatsapp = tpk_normalize_nigerian_phone($v['whatsappNumber']);
    $mobile = empty(trim((string)($v['mobileNumber'] ?? ''))) ? $whatsapp : tpk_normalize_nigerian_phone($v['mobileNumber']);
    if (!$whatsapp || !$mobile) json_response(['error' => 'Enter valid Nigerian WhatsApp and mobile numbers.'], 422);
    if (!filter_var($v['email'], FILTER_VALIDATE_EMAIL)) json_response(['error' => 'Enter a valid email address.'], 422);
    $email = strtolower(trim($v['email']));
    $existing = $db->prepare('SELECT s.email,p.whatsapp_number_normalized FROM staff_users s LEFT JOIN teacher_profiles p ON p.staff_user_id=s.id WHERE LOWER(s.email)=? OR p.whatsapp_number_normalized=? LIMIT 1');
    $existing->execute([$email, $whatsapp]);
    if ($duplicate = $existing->fetch()) {
        $field = strtolower((string)($duplicate['email'] ?? '')) === $email ? 'email address' : 'WhatsApp number';
        json_response(['error' => "An account already exists for this {$field}. Please sign in instead or ask a TPK Super Admin to help you recover access."], 409);
    }
    $db->beginTransaction();
    try {
        $inviteCode=trim((string)($v['inviteCode']??''));
        $invite=$inviteCode!==''?tpk_invite_claim($db,strtolower($email),$campusId,$inviteCode):null;
        if($inviteCode!==''&&!$invite){$db->rollBack();json_response(['error'=>'Check your invitation code, email and campus.'],422);}
        $name = trim($firstName . ' ' . $lastName);
        $db->prepare("INSERT INTO staff_users(campus_id,name,email,role,access_level,team_status,account_status,is_active) VALUES(?,?,?,'VIEWER','TPK_ADMIN','ACTIVE','VERIFIED',1)")->execute([$campusId, $name, $email]);
        $staffId = (int)$db->lastInsertId();
        $db->prepare('INSERT INTO teacher_profiles(staff_user_id,title,first_name,last_name,birth_date,gender,marital_status,primary_phone,secondary_phone,residential_address,emergency_contact,emergency_relationship_phone,password_hash,whatsapp_number,whatsapp_number_normalized,mobile_number,mobile_number_normalized) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')->execute([$staffId, $title, $firstName, $lastName, $birthDate, $gender, 'Not provided', $whatsapp, $mobile === $whatsapp ? null : $mobile, $address, 'Not provided', 'Not provided', password_hash($v['password'], PASSWORD_DEFAULT), $whatsapp, $whatsapp, $mobile === $whatsapp ? null : $mobile, $mobile === $whatsapp ? null : $mobile]);
        /* A photo is optional. Do not roll back an otherwise valid account if
           the host cannot persist the optional upload; it can be added later. */
        if (!empty($_FILES['profilePhoto']) && ($_FILES['profilePhoto']['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_NO_FILE) {
            try {
                $photoUrl = tpk_store_profile_photo($_FILES['profilePhoto'], $staffId);
                if ($photoUrl !== '') $db->prepare('UPDATE teacher_profiles SET profile_image_url=? WHERE staff_user_id=?')->execute([$photoUrl, $staffId]);
            } catch (Throwable $photoError) {
                error_log('[TPK teacher registration photo] ' . $photoError->getMessage());
            }
        }
        $db->prepare('UPDATE teacher_profiles SET whatsapp_verified_at=NOW() WHERE staff_user_id=?')->execute([$staffId]);
        if($invite){
            $db->prepare("UPDATE staff_users SET access_level='TPK_SUPER_ADMIN' WHERE id=?")->execute([$staffId]);
            if($invite['global_admin'])$db->prepare('INSERT INTO staff_workspace_roles(staff_user_id,global_admin,is_minister) VALUES(?,1,0)')->execute([$staffId]);
            audit($db,$campusId,'ADMIN_INVITE_ACCEPTED','StaffUser',$staffId,['global'=>(bool)$invite['global_admin']]);
        }
        audit($db, $campusId, 'TEACHER_REGISTERED', 'StaffUser', $staffId, ['email' => $email]);
        $db->commit();
    } catch (Throwable $e) {
        if ($db->inTransaction()) $db->rollBack();
        $detail = $e->getMessage(); error_log('[TPK teacher registration] ' . $detail);
        json_response(['error' => 'We could not create the teacher account. Please check the details and try again.'], 502);
    }
    json_response(['message' => 'Account created. You can now sign in.'], 201);
}

if ($method==='POST' && preg_match('~^/api/teachers/(issue-reset|reset-password|change-password)$~D',$path,$matches)) {
    require_once __DIR__.'/teacher-recovery.php';
    recovery_handle($db,$matches[1],teacher_input());
}

if ($method === 'POST' && $path === '/api/teachers/login') {
    $v = teacher_input(); $identifier = trim((string)($v['identifier'] ?? $v['email'] ?? ''));
    if ($identifier === '' || empty($v['password'])) json_response(['error' => 'Email or WhatsApp number and password are required.'], 422);
    $email = str_contains($identifier, '@');
    $digits = preg_replace('/\D/', '', $identifier);
    $phone = preg_match('/^[0-9+().\s-]+$/D', $identifier)
        ? tpk_normalize_nigerian_phone(preg_replace('/^(?:00)?2340?(\d{10})$/D','0$1',strlen($digits)===10?'0'.$digits:$digits))
        : null;
    if (!$email && !$phone) json_response(['error'=>'Enter your registered email or Nigerian WhatsApp number.'],422);
    $s = $db->prepare("SELECT cp.code AS campus_code,s.id AS staff_user_id,s.is_active,s.account_status,s.access_level,s.team_status,p.first_name,p.last_name,p.title,p.gender,p.profile_image_url,p.password_hash FROM staff_users s JOIN teacher_profiles p ON p.staff_user_id=s.id JOIN campuses cp ON cp.id=s.campus_id WHERE (cp.code IN (?,?) OR s.access_level='EVENT_VOLUNTEER') AND ".($email?"LOWER(TRIM(s.email))=?":"p.whatsapp_number_normalized=?")." LIMIT 2");
    $s->execute([...TPK_TEACHER_CAMPUSES, ($email?strtolower($identifier):$phone)]);
    $matches=$s->fetchAll();
    $teacher=count($matches)===1?$matches[0]:null;
    if (!$teacher || !is_string($v['password']) || !password_verify($v['password'], $teacher['password_hash'])) json_response(['error' => 'Check your password and try your registered email. Accounts without a saved WhatsApp number need email sign-in.'], 401);
    if (!(bool)$teacher['is_active'] || $teacher['team_status'] === 'INACTIVE') json_response(['error' => 'This team account is inactive. Please speak with a TPK Super Admin.'], 403);
    if ($teacher['account_status'] !== 'VERIFIED') json_response(['error' => 'Please speak with a TPK Super Admin to verify your account.'], 403);
    $token = teacher_issue_session($db, (int)$teacher['staff_user_id']);
    $session = tpk_staff_session($db, $token);
    header('Cache-Control: no-store');
    json_response(['teacher' => teacher_response($db,$teacher), 'sessionToken' => $token] + tpk_staff_session_clock($session));
}

if (in_array($method, ['GET','POST'], true) && $path === '/api/teachers/session') {
    header('Cache-Control: no-store, no-cache, must-revalidate, max-age=0');
    $authorization = $_SERVER['HTTP_AUTHORIZATION'] ?? '';
    if (!preg_match('/^Bearer\s+([a-f0-9]{64})$/i', $authorization, $match)) json_response(['error' => 'Sign in is required.'], 401);
    $session = tpk_staff_session($db, $match[1], $method === 'POST');
    if (!$session) json_response(['error' => 'Your sign-in session has expired. Please sign in again.'], 401);
    json_response(['teacher' => teacher_response($db,$session)] + tpk_staff_session_clock($session));
}

if ($method === 'POST' && $path === '/api/teachers/logout') {
    $token = preg_replace('/^Bearer\s+/i', '', $_SERVER['HTTP_AUTHORIZATION'] ?? '');
    if ($token) $db->prepare('UPDATE staff_sessions SET revoked_at=NOW() WHERE token_hash=?')->execute([hash('sha256', $token)]);
    json_response(['message' => 'Signed out.']);
}

json_response(['error' => 'Route not found.'], 404);
