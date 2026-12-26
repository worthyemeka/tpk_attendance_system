<?php
declare(strict_types=1);

/* Public parent registration/check-in endpoints. No staff account is needed. */
require_once dirname(__DIR__) . '/config.php';
require_once dirname(__DIR__) . '/registration-eligibility.php';

function public_reply(mixed $data, int $status = 200): never {
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store, no-cache, must-revalidate, max-age=0');
    header('Pragma: no-cache');
    header('Access-Control-Allow-Origin: ' . tpk_cors_origin()); header('Vary: Origin');
    header('Access-Control-Allow-Headers: Content-Type');
    header('Access-Control-Allow-Methods: GET, POST, OPTIONS');
    echo json_encode(['success' => true, 'data' => $data], JSON_UNESCAPED_SLASHES);
    exit;
}
function public_error(string $code, string $message, int $status = 400): never {
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store, no-cache, must-revalidate, max-age=0');
    header('Pragma: no-cache');
    header('Access-Control-Allow-Origin: ' . tpk_cors_origin()); header('Vary: Origin');
    echo json_encode(['success' => false, 'error' => ['code' => $code, 'message' => $message]], JSON_UNESCAPED_SLASHES);
    exit;
}
function public_input(): array {
    $value = json_decode(file_get_contents('php://input') ?: '{}', true);
    if (!is_array($value)) public_error('INVALID_JSON', 'Request body must be valid JSON.');
    return $value;
}
function public_path(): string { return rtrim(parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) ?: '/', '/'); }
function public_phone(?string $value): ?string {
    $digits = preg_replace('/\D+/', '', (string)$value);
    if (str_starts_with($digits, '234') && strlen($digits) === 13) $digits = '0' . substr($digits, 3);
    return strlen($digits) === 11 && str_starts_with($digits, '0') ? $digits : null;
}
function public_name(string $value): string { return trim(preg_replace('/\s+/', ' ', $value) ?: ''); }
function public_split_name(string $name): array {
    $parts = preg_split('/\s+/', public_name($name)) ?: [];
    $first = array_shift($parts) ?: '';
    return [$first, implode(' ', $parts) ?: 'Pickup'];
}
function public_current_session(PDO $db, int $campusId): ?array {
    $now = new DateTimeImmutable('now', new DateTimeZone('Africa/Lagos'));
    if ($now->format('w') !== '0' || $now->format('H:i')<'06:00' || $now->format('H:i')>='14:00') return null;
    tpk_ensure_sunday_sessions($db, $campusId, $now);
    $statement = $db->prepare("SELECT id,campus_id,service_date,service_type,starts_at,ends_at FROM service_sessions WHERE campus_id=? AND service_date=? AND service_type IS NOT NULL AND is_open=1 ORDER BY starts_at ASC,id ASC LIMIT 1");
    $statement->execute([$campusId, $now->format('Y-m-d')]);
    return $statement->fetch() ?: null;
}

function public_session_for_request(PDO $db, int $campusId, int $requestedId, ?string $requestedType = null): ?array {
    $now = new DateTimeImmutable('now', new DateTimeZone('Africa/Lagos'));
    if ($now->format('w') !== '0' || $now->format('H:i')<'06:00' || $now->format('H:i')>='14:00') return null;
    tpk_ensure_sunday_sessions($db, $campusId, $now);
    $type = strtoupper(trim((string)$requestedType));
    if ($requestedId) {
        $selected = $db->prepare("SELECT id,campus_id,service_date,service_type,starts_at,ends_at FROM service_sessions WHERE id=? AND campus_id=? AND service_date=? AND service_type IS NOT NULL AND is_open=1 LIMIT 1");
        $selected->execute([$requestedId,$campusId,$now->format('Y-m-d')]);
        return $selected->fetch() ?: null;
    }
    if ($type !== '') {
        $selected = $db->prepare("SELECT id,campus_id,service_date,service_type,starts_at,ends_at FROM service_sessions WHERE campus_id=? AND service_date=? AND service_type=? AND is_open=1 LIMIT 1");
        $selected->execute([$campusId, $now->format('Y-m-d'), $type]);
        if ($row = $selected->fetch()) return $row;
    }
    return public_current_session($db, $campusId);
}
function public_campuses(PDO $db): never {
    $rows = $db->query("SELECT id,CASE WHEN code='PETRA-MABUSHI' THEN 'TPK Abuja' ELSE 'TPK Lekki' END AS name,code FROM campuses WHERE code IN ('PETRA-MABUSHI','PETRA-LEKKI') ORDER BY id")->fetchAll();
    foreach ($rows as &$row) $row['id'] = (int)$row['id'];
    unset($row);
    public_reply($rows);
}
function public_campus(PDO $db, ?int $requestedId = null): array {
    if ($requestedId) {
        $query = $db->prepare("SELECT id,name,code,timezone FROM campuses WHERE id=? AND code IN ('PETRA-MABUSHI','PETRA-LEKKI') LIMIT 1");
        $query->execute([$requestedId]);
        $row = $query->fetch();
        if (!$row) public_error('CAMPUS_NOT_FOUND', 'Choose a campus from the list.', 422);
        return $row;
    }
    $row = $db->query('SELECT id,name,code,timezone FROM campuses ORDER BY id LIMIT 1')->fetch();
    if (!$row) public_error('CAMPUS_NOT_CONFIGURED', 'The check-in campus has not been configured.', 503);
    return $row;
}
function public_class_for_child(PDO $db, int $campusId, string $dob): ?int {
    $birth = new DateTimeImmutable($dob);
    $today = new DateTimeImmutable('today', new DateTimeZone('Africa/Lagos'));
    $age = $birth->diff($today)->y;
    $statement = $db->prepare('SELECT id FROM classes WHERE campus_id=? AND is_active=1 AND min_age IS NOT NULL AND max_age IS NOT NULL AND ? BETWEEN min_age AND max_age ORDER BY display_order,id LIMIT 1');
    $statement->execute([$campusId, $age]);
    $id = $statement->fetchColumn();
    return $id === false ? null : (int)$id;
}
function public_find_guardian(PDO $db, int $campusId, string $phone): ?array {
    $statement = $db->prepare('SELECT g.id,g.family_id,g.phone,g.secondary_phone FROM guardians g JOIN families f ON f.id=g.family_id WHERE f.campus_id=? AND f.is_active=1');
    $statement->execute([$campusId]);
    $rows = $statement->fetchAll();
    foreach ($rows as $row) {
        if (public_phone($row['phone']) === $phone || public_phone($row['secondary_phone'] ?? null) === $phone) return $row;
    }
    return null;
}
function public_family_code(PDO $db): string {
    do {
        $code = 'TPK-' . date('Y') . '-' . strtoupper(bin2hex(random_bytes(3)));
        $statement = $db->prepare('SELECT 1 FROM families WHERE family_code=?');
        $statement->execute([$code]);
    } while ($statement->fetchColumn());
    return $code;
}
function public_session_endpoint(PDO $db): never {
    $requestedId = isset($_GET['campusId']) && ctype_digit((string)$_GET['campusId']) ? (int)$_GET['campusId'] : null;
    $campus = public_campus($db, $requestedId);
    $now = new DateTimeImmutable('now', new DateTimeZone('Africa/Lagos'));
    $services = [];
    if ($now->format('w') === '0' && $now->format('H:i')>='06:00' && $now->format('H:i')<'14:00') {
        tpk_ensure_sunday_sessions($db, (int)$campus['id'], $now);
        $available = $db->prepare("SELECT id,service_date AS serviceDate,service_type AS serviceType,name,starts_at AS startsAt,ends_at AS endsAt FROM service_sessions WHERE campus_id=? AND service_date=? AND service_type IS NOT NULL AND is_open=1 ORDER BY starts_at ASC,id ASC");
        $available->execute([(int)$campus['id'], $now->format('Y-m-d')]);
        $services = $available->fetchAll();
    }
    $session = $services[0] ?? null;
    public_reply($session ? ['id' => (int)$session['id'], 'serviceDate' => $session['serviceDate'], 'serviceType' => $session['serviceType'], 'startsAt' => $session['startsAt'], 'endsAt' => $session['endsAt'], 'services' => $services] : null);
}
function public_registration(PDO $db): never {
    $payload = public_input();
    $requestedId = isset($payload['campusId']) && filter_var($payload['campusId'], FILTER_VALIDATE_INT) ? (int)$payload['campusId'] : null;
    $campus = public_campus($db, $requestedId);
    $guardian = $payload['guardian'] ?? [];
    $children = $payload['children'] ?? [];
    if (!is_array($guardian) || !is_array($children) || !$children) public_error('VALIDATION_ERROR', 'Provide one or more children and the parent or guardian details.', 422);
    if ($ageError = tpk_registration_age_error($children)) public_error($ageError['code'], $ageError['message'], 422);
    foreach (['firstName', 'lastName', 'relationship'] as $field) if (!public_name((string)($guardian[$field] ?? ''))) public_error('VALIDATION_ERROR', "Guardian $field is required.", 422);
    $phone = public_phone($guardian['primaryPhone'] ?? null);
    if (!$phone) public_error('INVALID_PHONE', 'Enter a valid Nigerian primary phone number.', 422);
    $secondaryPhone = empty($guardian['secondaryPhone']) ? null : public_phone($guardian['secondaryPhone']);
    if (!empty($guardian['secondaryPhone']) && !$secondaryPhone) public_error('INVALID_PHONE', 'Enter a valid Nigerian secondary phone number.', 422);
    $registrationOnly = ($payload['registrationOnly'] ?? false) === true;
    $submissionKey = (string)($payload['submissionKey'] ?? '');
    if ($submissionKey !== '' && !preg_match('/^[a-f0-9]{32,64}$/', $submissionKey)) public_error('INVALID_SUBMISSION', 'Please reload the form and try again.', 422);
    $requestHash = hash('sha256', json_encode($payload));
    $sessionId = isset($payload['serviceSessionId']) ? (int)$payload['serviceSessionId'] : 0;
    $session = $registrationOnly ? null : public_session_for_request($db, (int)$campus['id'], $sessionId, (string)($payload['serviceStay'] ?? ''));
    $db->beginTransaction();
    try {
        // The receipt is committed with the children. Repeating the same request
        // after a dropped connection returns its saved result without duplicating it.
        if ($submissionKey !== '') {
            $db->prepare('INSERT INTO public_registration_submissions(submission_key,request_hash) VALUES(?,?) ON DUPLICATE KEY UPDATE submission_key=submission_key')->execute([$submissionKey,$requestHash]);
            $receiptQuery=$db->prepare('SELECT request_hash,response_json FROM public_registration_submissions WHERE submission_key=? FOR UPDATE');
            $receiptQuery->execute([$submissionKey]); $receipt=$receiptQuery->fetch();
            if (!hash_equals($receipt['request_hash'],$requestHash)) public_error('SUBMISSION_CHANGED','This submission has changed. Please review the details and try again.',409);
            if ($receipt['response_json']) { $db->commit(); public_reply(json_decode($receipt['response_json'],true),202); }
        }
        if (!$registrationOnly && !$session) public_error('SERVICE_SESSION_NOT_OPEN','Check-in is closed. Your registration has not been saved yet. Choose registration only to save your child’s details.',409);
        $campusLock=$db->prepare('SELECT id FROM campuses WHERE id=? FOR UPDATE');$campusLock->execute([(int)$campus['id']]);
        $existing = public_find_guardian($db, (int)$campus['id'], $phone);
        if ($existing) {
            public_error('REGISTERED_FAMILY_FOUND','This guardian is already registered. Use Add a sibling to your registered family for a new child, or Returning family for check-in. Your saved profiles have not been changed.',409);
        } else {
            $surname = public_name((string)$guardian['lastName']);
            $db->prepare('INSERT INTO families(campus_id,family_code,surname,phone,email,home_address) VALUES(?,?,?,?,?,?)')->execute([(int)$campus['id'],public_family_code($db),$surname,$phone,trim((string)($guardian['email'] ?? '')) ?: null,trim((string)($guardian['address'] ?? '')) ?: null]);
            $familyId = (int)$db->lastInsertId();
            $db->prepare('INSERT INTO guardians(family_id,first_name,last_name,phone,secondary_phone,email,relationship,is_primary,is_authorized) VALUES(?,?,?,?,?,?,?,?,?)')->execute([$familyId,public_name($guardian['firstName']),public_name($guardian['lastName']),$phone,$secondaryPhone,trim((string)($guardian['email'] ?? '')) ?: null,public_name($guardian['relationship']),1,1]);
            $guardianId = (int)$db->lastInsertId();
        }
        $registered = [];
        foreach ($children as $index => $child) {
            if (!is_array($child)) public_error('VALIDATION_ERROR', 'Each child must be an object.', 422);
            $first = public_name((string)($child['firstName'] ?? '')); $last = public_name((string)($child['lastName'] ?? '')); $dob = (string)($child['dateOfBirth'] ?? '');
            if (!$first || !$last || !preg_match('/^\d{4}-\d{2}-\d{2}$/', $dob)) public_error('VALIDATION_ERROR', 'Every child needs a first name, last name and valid date of birth.', 422);
            if ((new DateTimeImmutable($dob)) > new DateTimeImmutable('today')) public_error('VALIDATION_ERROR', 'A child date of birth cannot be in the future.', 422);
            $gender = strtoupper((string)($child['gender'] ?? '')); if (!in_array($gender, ['MALE','FEMALE'], true)) public_error('VALIDATION_ERROR', 'Choose Male or Female.', 422);
            $duplicate = $db->prepare('SELECT id FROM children WHERE family_id=? AND first_name=? AND last_name=? AND date_of_birth=? LIMIT 1'); $duplicate->execute([$familyId,$first,$last,$dob]);
            if ($duplicate->fetchColumn()) public_error('DUPLICATE_CHILD', "$first $last is already registered for this family.", 409);
            $classId = public_class_for_child($db, (int)$campus['id'], $dob);
            $db->prepare('INSERT INTO children(family_id,class_id,first_name,last_name,date_of_birth,gender,medical_notes,joined_at,is_active,is_first_visit,class_assignment_required,source_system,source_record_key) VALUES(?,?,?,?,?,?,?,CURDATE(),?,?,?,?,?)')->execute([$familyId,$classId,$first,$last,$dob,$gender,null,1,1,$classId ? 0 : 1,'public-parent-registration',date('c') . ':child:' . $index]);
            $childId = (int)$db->lastInsertId();
            $db->prepare('INSERT INTO child_guardians(child_id,guardian_id,relationship,is_primary,authorised_pickup) VALUES(?,?,?,?,?)')->execute([$childId,$guardianId,public_name($guardian['relationship']),1,1]);
            $care = trim((string)($child['careInformation'] ?? ''));
            if ($care !== '') $db->prepare('INSERT INTO child_care_profiles(child_id,other_relevant_care_information) VALUES(?,?)')->execute([$childId,$care]);
            $registered[] = ['id'=>$childId,'firstName'=>$first,'lastName'=>$last,'classId'=>$classId,'classAssignmentRequired'=>!$classId,'checkedIn'=>false];
        }
        $picker = $registrationOnly ? ['mode'=>'SELF'] : ($payload['pickup'] ?? ['mode'=>'SELF']);
        if (!is_array($picker) || !in_array($picker['mode'] ?? '', ['SELF','OTHER'],true)) public_error('INVALID_PICKUP','Please choose who will collect your children.',422);
        if (($picker['mode'] ?? 'SELF') === 'OTHER') {
            $pickerPhone = public_phone($picker['phone'] ?? null); $pickerName = public_name((string)($picker['fullName'] ?? '')); $relationship = public_name((string)($picker['relationship'] ?? ''));
            if (!$pickerPhone || !$pickerName || !$relationship) public_error('VALIDATION_ERROR', 'Enter the authorised pickup person’s name, relationship and phone number.', 422);
            [$pickupFirst,$pickupLast] = public_split_name($pickerName);
            $db->prepare('INSERT INTO authorized_pickups(family_id,first_name,last_name,phone,relationship,is_active) VALUES(?,?,?,?,?,1)')->execute([$familyId,$pickupFirst,$pickupLast,$pickerPhone,$relationship]);
        }
        $request = $session ? tpk_create_checkin_request($db,(int)$campus['id'],(int)$session['id'],$familyId,$guardianId,array_column($registered,'id'),['pickup'=>$picker,'serviceStay'=>$payload['serviceStay']??null]) : null;
        $result=['familyId'=>$familyId,'guardianId'=>$guardianId,'serviceSessionId'=>$session ? (int)$session['id'] : null,'status'=>$request ? 'PENDING' : 'REGISTERED','requestToken'=>$request['requestToken']??null,'children'=>$registered];
        audit($db, (int)$campus['id'], 'PUBLIC_CHILDREN_REGISTERED', 'Family', $familyId, ['guardianId'=>$guardianId,'childIds'=>array_column($registered,'id'),'serviceSessionId'=>$result['serviceSessionId'],'checkInRequestId'=>$request ? (int)$request['id'] : null]);
        if ($submissionKey !== '') $db->prepare('UPDATE public_registration_submissions SET response_json=? WHERE submission_key=?')->execute([json_encode($result),$submissionKey]);
        $db->commit();
        public_reply($result,202);
    } catch (Throwable $exception) {
        if ($db->inTransaction()) $db->rollBack();
        throw $exception;
    }
}
function public_pickup_ticket(PDO $db, string $token): never {
    if (!preg_match('/^[a-f0-9]{64}$/', $token)) public_error('INVALID_TICKET', 'This pickup ticket is invalid.', 422);
    $s=$db->prepare("SELECT pc.id AS pickupCodeId,pc.display_code AS pickupCode,pc.qr_token AS qrToken,pc.collected_at AS collectedAt,ss.name AS serviceName,COALESCE(ss.service_date,DATE(ss.starts_at)) AS serviceDate,f.surname FROM service_pickup_codes pc JOIN service_sessions ss ON ss.id=pc.service_session_id JOIN families f ON f.id=pc.family_id WHERE pc.qr_token=? LIMIT 1");$s->execute([$token]);$ticket=$s->fetch();if(!$ticket)public_error('TICKET_NOT_FOUND','This pickup ticket is unavailable.',404);
    $state=tpk_pickup_code_state($db,(int)$ticket['pickupCodeId']);if(!$state['valid'])public_error('PICKUP_CODE_EXPIRED','This pickup ticket has expired. It was only valid on its service Sunday.',410);
    $ticket['expiresAt']=$state['expiresAt'];unset($ticket['pickupCodeId']);
    $children=$db->prepare("SELECT c.first_name AS firstName,CONCAT(LEFT(c.last_name,1),'.') AS lastInitial,cl.name AS className FROM attendance a JOIN children c ON c.id=a.child_id LEFT JOIN classes cl ON cl.id=a.class_id JOIN service_pickup_codes pc ON pc.service_session_id=a.service_session_id AND pc.family_id=c.family_id WHERE pc.qr_token=? ORDER BY c.first_name");$children->execute([$token]);$ticket['children']=$children->fetchAll();$ticket['qrData']='TPK-PICKUP:'.$ticket['qrToken'];public_reply($ticket);
}
function public_checkin_request_status(PDO $db, string $token): never {
    if (!preg_match('/^[a-f0-9]{64}$/', $token)) public_error('INVALID_REQUEST', 'This check-in request is invalid.', 422);
    $s=$db->prepare("SELECT pc.id AS pickupCodeId,r.id,r.status,r.requested_at AS requestedAt,r.approved_at AS approvedAt,r.decision_note AS decisionNote,r.child_ids_json,r.family_id,pc.display_code AS pickupCode,pc.qr_token AS qrToken FROM check_in_requests r LEFT JOIN service_pickup_codes pc ON pc.id=r.pickup_code_id WHERE r.request_token=? LIMIT 1");$s->execute([$token]);$request=$s->fetch();
    if(!$request) public_error('REQUEST_NOT_FOUND','This check-in request is unavailable.',404);
    $ids=json_decode((string)$request['child_ids_json'],true);$ids=is_array($ids)?array_values(array_filter(array_map('intval',$ids))):[];
    $request['children']=[];
    if($ids){$marks=implode(',',array_fill(0,count($ids),'?'));$children=$db->prepare("SELECT first_name AS firstName,CONCAT(LEFT(last_name,1),'.') AS lastInitial FROM children WHERE id IN ($marks) ORDER BY first_name");$children->execute($ids);$request['children']=$children->fetchAll();}
    unset($request['child_ids_json'],$request['family_id']);
    if(!empty($request['qrToken'])){
        $state=tpk_pickup_code_state($db,(int)$request['pickupCodeId']);$request['pickupCodeExpired']=!$state['valid'];$request['pickupCodeExpiresAt']=$state['expiresAt'];
        if($state['valid'])$request['pickupTicketUrl']=tpk_pickup_ticket_url($request['qrToken']);else{$request['pickupCode']=null;$request['pickupTicketUrl']=null;}
    }
    unset($request['qrToken'],$request['pickupCodeId']); public_reply($request);
}

if (($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'OPTIONS') public_reply(null, 204);
try {
    $db = db(); $method = strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET'); $path = public_path();
    if ($method === 'GET' && $path === '/api/v1/public/campuses') public_campuses($db);
    if ($method === 'GET' && $path === '/api/v1/public/service-session/current') public_session_endpoint($db);
    if ($method === 'POST' && $path === '/api/v1/public/registrations') public_registration($db);
    if ($method === 'GET' && preg_match('#^/api/v1/public/pickup-tickets/([a-f0-9]{64})$#', $path, $match)) public_pickup_ticket($db, $match[1]);
    if ($method === 'GET' && preg_match('#^/api/v1/public/check-in-requests/([a-f0-9]{64})$#', $path, $match)) public_checkin_request_status($db, $match[1]);
    public_error('ROUTE_NOT_FOUND', 'The requested public API endpoint was not found.', 404);
} catch (PDOException $exception) {
    error_log('[TPK public registration] ' . $exception->getMessage()); public_error('DATA_UNAVAILABLE', 'Registration data is temporarily unavailable. Please ask a TPK team member for help.', 503);
} catch (Throwable $exception) {
    error_log('[TPK public registration] ' . $exception->getMessage()); public_error('SERVER_ERROR', 'We could not complete that request. Please try again or ask a TPK team member for help.', 500);
}
