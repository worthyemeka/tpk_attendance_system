<?php
declare(strict_types=1);
require_once __DIR__.'/public/pickup-validity.php';

function load_env_file(): void {
    $candidates = array_filter([
        getenv('TPK_ENV_FILE') ?: null,
        dirname(__DIR__) . '/.env',
        __DIR__ . '/.env',
    ]);
    $path = null;
    foreach ($candidates as $candidate) {
        if (is_readable($candidate)) {
            $path = $candidate;
            break;
        }
    }
    if ($path === null) return;
    foreach (file($path, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES) as $line) {
        $line = trim($line);
        if ($line === '' || str_starts_with($line, '#') || !str_contains($line, '=')) continue;
        [$key, $value] = explode('=', $line, 2);
        $key = trim($key);
        $value = trim($value);
        if (strlen($value) >= 2 && (($value[0] === '"' && $value[-1] === '"') || ($value[0] === "'" && $value[-1] === "'"))) {
            $value = substr($value, 1, -1);
        }
        if (getenv($key) === false) putenv("$key=$value");
    }
}

load_env_file();

function db(): PDO {
    static $pdo = null;
    if ($pdo instanceof PDO) return $pdo;
    $host = getenv('DB_HOST') ?: '127.0.0.1';
    $name = getenv('DB_NAME') ?: 'tpk_attendance_system';
    $user = getenv('DB_USER') ?: 'root';
    $pass = getenv('DB_PASSWORD') ?: '';
    $port = getenv('DB_PORT');
    $portClause = $port !== false && ctype_digit((string)$port) ? ';port=' . $port : '';
    $pdo = new PDO("mysql:host=$host{$portClause};dbname=$name;charset=utf8mb4", $user, $pass, [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
    ]);
    return $pdo;
}

/** Single regular TPK headquarters; event home campuses remain event-specific. */
function tpk_regular_campus(PDO $db): ?array {
    // The old code is a deployment-transition fallback, not a second campus.
    return $db->query("SELECT id,name,code FROM campuses WHERE code IN ('PETRA-WUSE','PETRA-MABUSHI') ORDER BY FIELD(code,'PETRA-WUSE','PETRA-MABUSHI') LIMIT 1")->fetch() ?: null;
}

/**
 * Sundays that intentionally run as one combined service. Keeping this in
 * deployment configuration lets the service-session guard and operational
 * reports apply the same rule without hardcoding a second service in either
 * layer.
 */
function tpk_single_service_dates(): array {
    static $dates = null;
    if (is_array($dates)) return $dates;
    $configured = getenv('TPK_SINGLE_SERVICE_DATES');
    $dates = array_values(array_filter(array_map('trim', explode(',', $configured === false ? '2026-10-04' : $configured))));
    return $dates;
}

function tpk_is_single_service_date(?string $date): bool {
    return is_string($date) && in_array($date, tpk_single_service_dates(), true);
}

/**
 * Ensure both Sunday service rows exist before current-service flows read them.
 * This is idempotent and safe to call when no scheduler is available.
 */
function tpk_ensure_sunday_sessions(PDO $db, int $campusId, ?DateTimeImmutable $serviceDate = null): array {
    $zone = new DateTimeZone('Africa/Lagos');
    $date = $serviceDate ? $serviceDate->setTimezone($zone) : new DateTimeImmutable('today', $zone);
    if ($date->format('w') !== '0') $date = $date->modify('next sunday');
    $hasPlans = $db->query("SELECT COUNT(*) FROM information_schema.tables WHERE table_schema=DATABASE() AND table_name='sunday_service_plans'")->fetchColumn();
    if ($hasPlans) {
        $plan = $db->prepare('SELECT 1 FROM sunday_service_plans WHERE campus_id=? AND service_date=?');
        $plan->execute([$campusId,$date->format('Y-m-d')]);
        if ($plan->fetchColumn()) {
            $configured = $db->prepare('SELECT id,name,service_date AS serviceDate,service_type AS serviceType FROM service_sessions WHERE campus_id=? AND service_date=? ORDER BY service_order,starts_at');
            $configured->execute([$campusId,$date->format('Y-m-d')]);
            return $configured->fetchAll();
        }
    }
    $campusCode = (string)($db->query("SELECT code FROM campuses WHERE id=" . (int)$campusId . " LIMIT 1")->fetchColumn() ?: '');
    // Lekki runs three Sunday services by default. Abuja currently runs one
    // combined first service; an explicit Sunday plan can still override this
    // deployment default for a particular date.
    $specifications = $campusCode === 'PETRA-LEKKI'
        ? [
            ['First Service', 'FIRST_SERVICE', 1, '08:30:00', '10:15:00'],
            ['Second Service', 'SECOND_SERVICE', 2, '10:30:00', '12:15:00'],
            ['Third Service', 'SERVICE_3', 3, '12:30:00', '14:15:00'],
        ]
        : [['First Service', 'FIRST_SERVICE', 1, '09:00:00', '11:00:00']];
    /* Some Sundays are intentionally configured as a single-service Sunday.
       Keep this as deployment configuration so a one-off schedule correction
       is not overwritten the next time the Sunday-session guard runs. */
    if (tpk_is_single_service_date($date->format('Y-m-d'))) $specifications = array_slice($specifications, 0, 1);
    $prepared = [];
    foreach ($specifications as [$name, $type, $order, $start, $end]) {
        $existing = $db->prepare('SELECT id FROM service_sessions WHERE campus_id=? AND service_date=? AND service_type=? LIMIT 1');
        $existing->execute([$campusId, $date->format('Y-m-d'), $type]);
        $id = (int)$existing->fetchColumn();
        if (!$id) {
            $insert = $db->prepare('INSERT INTO service_sessions(campus_id,name,starts_at,ends_at,is_open,service_date,service_order,service_type) VALUES(?,?,?,?,1,?,?,?)');
            $insert->execute([$campusId, $name, $date->format('Y-m-d') . ' ' . $start, $date->format('Y-m-d') . ' ' . $end, $date->format('Y-m-d'), $order, $type]);
            $id = (int)$db->lastInsertId();
        }
        $prepared[] = ['id' => $id, 'name' => $name, 'serviceDate' => $date->format('Y-m-d'), 'serviceType' => $type];
    }
    return $prepared;
}

function json_response(mixed $data, int $status = 200): never {
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    header('Access-Control-Allow-Origin: ' . tpk_cors_origin());
    header('Vary: Origin');
    header('Access-Control-Allow-Headers: Content-Type, Authorization');
    header('Access-Control-Allow-Methods: GET, POST, PUT, PATCH, DELETE, OPTIONS');
    echo json_encode($data, JSON_UNESCAPED_SLASHES);
    exit;
}

function tpk_cors_origin(): string {
    $configured = getenv('FRONTEND_ORIGINS') ?: (getenv('FRONTEND_ORIGIN') ?: 'http://localhost:3000');
    $allowed = array_values(array_filter(array_map('trim', explode(',', $configured))));
    $requestOrigin = $_SERVER['HTTP_ORIGIN'] ?? '';
    return in_array($requestOrigin, $allowed, true) ? $requestOrigin : ($allowed[0] ?? 'http://localhost:3000');
}

function body(): array { return json_decode(file_get_contents('php://input'), true) ?: []; }
function audit(PDO $db, int $campusId, string $action, string $entityType, int $entityId, array $metadata = []): void {
    $db->prepare('INSERT INTO audit_logs (campus_id, action, entity_type, entity_id, metadata) VALUES (?, ?, ?, ?, ?)')
       ->execute([$campusId, $action, $entityType, $entityId, json_encode($metadata)]);
}

function tpk_normalize_nigerian_phone(?string $value): ?string {
    $digits = preg_replace('/\D+/', '', (string)$value);
    if (str_starts_with($digits, '0') && strlen($digits) === 11) return '+234' . substr($digits, 1);
    if (str_starts_with($digits, '234') && strlen($digits) === 13) return '+' . $digits;
    return null;
}

function tpk_app_environment(): string { return strtolower((string)(getenv('APP_ENV') ?: 'production')); }

/**
 * Pickup tickets are PDF/QR-first.  Provider delivery stays opt-in so an
 * unapproved SMS sender or WhatsApp template can never interrupt check-in.
 */
function tpk_pickup_notifications_enabled(): bool {
    return filter_var((string)(getenv('TPK_PICKUP_NOTIFICATIONS_ENABLED') ?: 'false'), FILTER_VALIDATE_BOOLEAN);
}

function tpk_store_profile_photo(array $file, int $staffUserId): string {
    if (($file['error'] ?? UPLOAD_ERR_NO_FILE) === UPLOAD_ERR_NO_FILE) return '';
    if (($file['error'] ?? UPLOAD_ERR_OK) !== UPLOAD_ERR_OK) throw new RuntimeException('The profile photo could not be uploaded.');
    if (($file['size'] ?? 0) > 5 * 1024 * 1024) throw new RuntimeException('Profile photos must be 5 MB or smaller.');
    $mime = (new finfo(FILEINFO_MIME_TYPE))->file($file['tmp_name']);
    $extensions = ['image/jpeg' => 'jpg', 'image/png' => 'png', 'image/webp' => 'webp'];
    if (!isset($extensions[$mime])) throw new RuntimeException('Use a JPEG, PNG, or WebP profile photo.');
    $directory = __DIR__ . '/public/uploads/profiles';
    if (!is_dir($directory) && !mkdir($directory, 0750, true) && !is_dir($directory)) throw new RuntimeException('Profile-photo storage is unavailable.');
    $filename = 'staff-' . $staffUserId . '-' . bin2hex(random_bytes(8)) . '.' . $extensions[$mime];
    if (!move_uploaded_file($file['tmp_name'], $directory . '/' . $filename)) throw new RuntimeException('The profile photo could not be saved.');
    return '/uploads/profiles/' . $filename;
}

/**
 * Accept the original META_WHATSAPP_* names as well as the shorter names used
 * by the current deployment documentation.  Both variants remain server-only.
 */
function tpk_whatsapp_env(string $name): string {
    $legacy = 'META_WHATSAPP_' . $name;
    return (string)(getenv('WHATSAPP_' . $name) ?: getenv($legacy) ?: '');
}

function tpk_send_meta_whatsapp_template(string $number, string $template, string $language, array $bodyParameters): string {
    $token = tpk_whatsapp_env('ACCESS_TOKEN');
    $phoneNumberId = tpk_whatsapp_env('PHONE_NUMBER_ID');
    if (!$token || !$phoneNumberId) throw new RuntimeException('WhatsApp verification is not configured.');
    $graphVersion = tpk_whatsapp_env('GRAPH_API_VERSION') ?: 'v25.0';
    $url = 'https://graph.facebook.com/' . $graphVersion . '/' . rawurlencode($phoneNumberId) . '/messages';
    $parameters = array_map(static fn (string $value): array => ['type' => 'text', 'text' => $value], $bodyParameters);
    $payload = json_encode(['messaging_product' => 'whatsapp', 'to' => ltrim($number, '+'), 'type' => 'template', 'template' => ['name' => $template, 'language' => ['code' => $language], 'components' => [['type' => 'body', 'parameters' => $parameters]]]], JSON_THROW_ON_ERROR);
    $request = stream_context_create(['http' => ['method' => 'POST', 'header' => "Authorization: Bearer {$token}\r\nContent-Type: application/json\r\n", 'content' => $payload, 'timeout' => 15, 'ignore_errors' => true]]);
    $response = @file_get_contents($url, false, $request);
    $status = (int)preg_replace('/.*\s(\d{3})\s.*/s', '$1', $http_response_header[0] ?? '500');
    if ($response === false || $status < 200 || $status >= 300) {
        $detail = json_decode((string)$response, true)['error']['message'] ?? 'The WhatsApp message could not be sent.';
        throw new RuntimeException($detail);
    }
    $decoded = json_decode((string)$response, true);
    return (string)($decoded['messages'][0]['id'] ?? 'accepted');
}

function tpk_whatsapp_is_configured(): bool {
    return (bool)(tpk_whatsapp_env('ACCESS_TOKEN') && tpk_whatsapp_env('PHONE_NUMBER_ID'));
}

function tpk_send_whatsapp_verification(string $number, string $name, string $code): void {
    tpk_send_meta_whatsapp_template($number, getenv('WHATSAPP_VERIFICATION_TEMPLATE') ?: 'teacher_verification_code', getenv('WHATSAPP_VERIFICATION_LANGUAGE') ?: 'en_US', [$name, $code]);
}

/**
 * Monthly roster notifications are sent as an approved WhatsApp template.
 * The template body must contain these four variables in order:
 * teacher name, month label, concise assignment summary, roster URL.
 */
function tpk_roster_whatsapp_template_configured(): bool {
    return tpk_whatsapp_is_configured() && trim((string)getenv('WHATSAPP_ROSTER_PUBLISHED_TEMPLATE')) !== '';
}

function tpk_send_roster_whatsapp(string $number, string $teacherName, string $monthLabel, string $assignmentSummary, string $rosterUrl): string {
    $template = trim((string)getenv('WHATSAPP_ROSTER_PUBLISHED_TEMPLATE'));
    if (!tpk_roster_whatsapp_template_configured()) {
        throw new RuntimeException('The WhatsApp roster-published template is not configured.');
    }
    return tpk_send_meta_whatsapp_template(
        $number,
        $template,
        trim((string)getenv('WHATSAPP_ROSTER_PUBLISHED_LANGUAGE')) ?: 'en_US',
        [$teacherName, $monthLabel, $assignmentSummary, $rosterUrl],
    );
}

/** A roster reminder uses its own template when configured, otherwise the
 * approved roster-published template is reused with the same safe variables. */
function tpk_send_roster_reminder_whatsapp(string $number, string $teacherName, string $monthLabel, string $assignmentSummary, string $rosterUrl): string {
    $template = trim((string)(getenv('WHATSAPP_ROSTER_REMINDER_TEMPLATE') ?: getenv('WHATSAPP_ROSTER_PUBLISHED_TEMPLATE')));
    if (!tpk_whatsapp_is_configured() || $template === '') {
        throw new RuntimeException('The WhatsApp roster reminder template is not configured.');
    }
    return tpk_send_meta_whatsapp_template(
        $number,
        $template,
        trim((string)(getenv('WHATSAPP_ROSTER_REMINDER_LANGUAGE') ?: getenv('WHATSAPP_ROSTER_PUBLISHED_LANGUAGE'))) ?: 'en_US',
        [$teacherName, $monthLabel, $assignmentSummary, $rosterUrl],
    );
}

/** Email delivery is deliberately server-side. Configure TPK_EMAIL_FROM on the
 * live PHP host; no email credentials are ever sent to the browser. */
function tpk_send_roster_email(string $recipient, string $teacherName, string $monthLabel, string $assignmentSummary, string $rosterUrl): string {
    $from = trim((string)getenv('TPK_EMAIL_FROM'));
    if (!filter_var($from, FILTER_VALIDATE_EMAIL)) {
        throw new RuntimeException('Roster email delivery has not been configured.');
    }
    if (!filter_var($recipient, FILTER_VALIDATE_EMAIL)) {
        throw new RuntimeException('This teacher does not have a valid email address.');
    }
    $subject = "Your TribePetra Kids {$monthLabel} roster";
    $message = "Hi {$teacherName},\n\nYour TribePetra Kids roles and responsibilities for {$monthLabel} are ready.\n\n{$assignmentSummary}\n\nOpen your TPK board: {$rosterUrl}\n\nThank you for serving with TribePetra Kids.";
    $headers = [
        'From: TribePetra Kids <' . $from . '>',
        'Reply-To: ' . $from,
        'MIME-Version: 1.0',
        'Content-Type: text/plain; charset=UTF-8',
    ];
    if (!@mail($recipient, $subject, $message, implode("\r\n", $headers))) {
        throw new RuntimeException('The roster email could not be sent. Please try again later.');
    }
    return 'accepted';
}

/**
 * Sends one transactional SMS through Termii's Messaging API.  The API key is
 * intentionally read only on the PHP server; it is never available to Next.js
 * or the browser.
 */
function tpk_send_termii_sms(string $number, string $message): void {
    $apiKey = getenv('TERMII_API_KEY');
    $baseUrl = rtrim((string)getenv('TERMII_BASE_URL'), '/');
    $senderId = trim((string)getenv('TERMII_SENDER_ID'));
    $channel = strtolower(trim((string)(getenv('TERMII_SMS_CHANNEL') ?: 'dnd')));

    if (!$apiKey || !$baseUrl || !$senderId) {
        throw new RuntimeException('Termii SMS is not fully configured. Add the API key, base URL, and approved sender ID.');
    }
    if (!in_array($channel, ['dnd', 'generic'], true)) {
        throw new RuntimeException('Termii SMS channel must be dnd or generic.');
    }

    $payload = json_encode([
        'api_key' => $apiKey,
        'to' => ltrim($number, '+'),
        'from' => $senderId,
        'sms' => $message,
        'type' => 'plain',
        'channel' => $channel,
    ], JSON_THROW_ON_ERROR);
    $request = stream_context_create(['http' => [
        'method' => 'POST',
        'header' => "Content-Type: application/json\r\n",
        'content' => $payload,
        'timeout' => 15,
        'ignore_errors' => true,
    ]]);
    $response = @file_get_contents($baseUrl . '/api/sms/send', false, $request);
    $status = (int)preg_replace('/.*\s(\d{3})\s.*/s', '$1', $http_response_header[0] ?? '500');
    $body = json_decode((string)$response, true);
    if ($response === false || $status < 200 || $status >= 300 || ($body['code'] ?? null) !== 'ok') {
        $detail = is_array($body) ? ($body['message'] ?? $body['error'] ?? null) : null;
        throw new RuntimeException(is_string($detail) ? $detail : 'Termii could not send the pickup-code SMS.');
    }
}

function tpk_pickup_ticket_url(string $token): string {
    $origin = rtrim(getenv('TPK_FRONTEND_URL') ?: (getenv('FRONTEND_ORIGIN') ?: 'http://localhost:3000'), '/');
    return $origin . '/pickup-ticket?token=' . rawurlencode($token);
}

function tpk_issue_pickup_code(PDO $db, int $serviceSessionId, int $familyId, ?int $guardianId): array {
    $session=$db->prepare('SELECT ss.service_type,ss.service_order,ss.service_date AS serviceDate,ss.service_type AS serviceType,cp.timezone FROM service_sessions ss JOIN campuses cp ON cp.id=ss.campus_id WHERE ss.id=? FOR UPDATE');$session->execute([$serviceSessionId]);$service=$session->fetch();
    if(!$service||!tpk_sunday_pickup_state($service)['valid'])throw new RuntimeException('Sunday pickup codes can only be issued on their service Sunday.');
    $existing = $db->prepare('SELECT id,display_code,qr_token FROM service_pickup_codes WHERE service_session_id=? AND family_id=? LIMIT 1');
    $existing->execute([$serviceSessionId, $familyId]);
    if ($row = $existing->fetch()) return ['id' => (int)$row['id'], 'code' => $row['display_code'], 'qrToken' => $row['qr_token'], 'ticketUrl' => tpk_pickup_ticket_url($row['qr_token'])];
    $letter = $service['service_type'] === 'FIRST_SERVICE' || (int)$service['service_order'] === 1 ? 'A' : 'B';
    $sequence = $db->prepare('SELECT COALESCE(MAX(sequence_number),0)+1 FROM service_pickup_codes WHERE service_session_id=? FOR UPDATE'); $sequence->execute([$serviceSessionId]); $number = (int)$sequence->fetchColumn();
    // Include the globally unique service ID so an old paper code cannot match a later Sunday.
    $code = sprintf('TPK-%s-%s-%03d', $letter, strtoupper(base_convert((string)$serviceSessionId,10,36)), $number); $token = bin2hex(random_bytes(32));
    $insert = $db->prepare('INSERT INTO service_pickup_codes(service_session_id,family_id,guardian_id,sequence_number,display_code,qr_token) VALUES(?,?,?,?,?,?)');
    $insert->execute([$serviceSessionId, $familyId, $guardianId, $number, $code, $token]);
    return ['id' => (int)$db->lastInsertId(), 'code' => $code, 'qrToken' => $token, 'ticketUrl' => tpk_pickup_ticket_url($token)];
}

function tpk_send_pickup_code(PDO $db, int $pickupCodeId, array $phones, string $code, string $ticketUrl): void {
    if (!tpk_pickup_notifications_enabled()) return;
    $message = "TribePetra Kids pickup code: {$code}. Show this code or ticket QR after service: {$ticketUrl}";
    $numbers = array_unique(array_filter(array_map('tpk_normalize_nigerian_phone', $phones)));
    foreach ($numbers as $phone) foreach (['SMS', 'WHATSAPP'] as $channel) {
        $status = 'FAILED'; $detail = null;
        try {
            if ($channel === 'SMS' && getenv('TERMII_API_KEY')) {
                tpk_send_termii_sms($phone, $message);
                $status = 'SENT';
            } elseif ($channel === 'WHATSAPP' && getenv('WHATSAPP_ACCESS_TOKEN') && getenv('WHATSAPP_PHONE_NUMBER_ID') && getenv('WHATSAPP_PICKUP_TEMPLATE')) {
                tpk_send_meta_whatsapp_template($phone, (string)getenv('WHATSAPP_PICKUP_TEMPLATE'), getenv('WHATSAPP_PICKUP_LANGUAGE') ?: 'en_US', [$code]);
                $status = 'SENT';
            } elseif ($webhook = getenv($channel === 'SMS' ? 'SMS_PICKUP_WEBHOOK' : 'WHATSAPP_PICKUP_WEBHOOK')) {
                $payload=json_encode(['to'=>$phone,'message'=>$message], JSON_THROW_ON_ERROR);$context=stream_context_create(['http'=>['method'=>'POST','header'=>"Content-Type: application/json\r\n",'content'=>$payload,'timeout'=>10]]);if(@file_get_contents($webhook,false,$context)===false)throw new RuntimeException('Provider request failed.');$status='SENT';
            }
            elseif (tpk_app_environment()==='development') { $directory=__DIR__.'/storage';if(!is_dir($directory))mkdir($directory,0700,true);file_put_contents($directory.'/pickup-code-notifications.log',gmdate('c')." {$channel} {$phone} {$message}\n",FILE_APPEND|LOCK_EX);$status='DEVELOPMENT_LOGGED'; }
            else $detail=$channel === 'SMS' ? 'SMS provider is not configured.' : 'WhatsApp pickup template is not configured.';
        } catch (Throwable $e) { $detail=$e->getMessage(); }
        $db->prepare('INSERT INTO pickup_code_notifications(pickup_code_id,phone,channel,status,provider_response) VALUES(?,?,?,?,?)')->execute([$pickupCodeId,$phone,$channel,$status,$detail]);
    }
}

/** Queue a parent request.  This deliberately does not create attendance or a
 * pickup code: the rostered Head of Service performs that final approval. */
function tpk_create_checkin_request(PDO $db, int $campusId, int $serviceSessionId, int $familyId, int $guardianId, array $childIds, array $pickupDetails = []): array {
    $childIds = array_values(array_unique(array_filter(array_map('intval', $childIds))));
    if (!$childIds) throw new RuntimeException('Select at least one child for check-in.');
    $existing = $db->prepare("SELECT id,request_token,status FROM check_in_requests WHERE service_session_id=? AND family_id=? AND status='PENDING' ORDER BY id DESC LIMIT 1");
    $existing->execute([$serviceSessionId, $familyId]);
    if ($row = $existing->fetch()) {
        // A family may retry while the Head of Service is still deciding. Keep a
        // single live request, but ensure it reflects the latest selected children
        // and pickup details instead of silently approving stale information.
        $update = $db->prepare('UPDATE check_in_requests SET guardian_id=?,child_ids_json=?,pickup_details_json=?,requested_at=NOW() WHERE id=?');
        $update->execute([$guardianId,json_encode($childIds, JSON_THROW_ON_ERROR),$pickupDetails ? json_encode($pickupDetails, JSON_THROW_ON_ERROR) : null,(int)$row['id']]);
        return ['id'=>(int)$row['id'], 'requestToken'=>$row['request_token'], 'status'=>$row['status'], 'reused'=>true];
    }
    $token = bin2hex(random_bytes(32));
    $insert = $db->prepare('INSERT INTO check_in_requests(campus_id,service_session_id,family_id,guardian_id,child_ids_json,pickup_details_json,request_token) VALUES(?,?,?,?,?,?,?)');
    $insert->execute([$campusId,$serviceSessionId,$familyId,$guardianId,json_encode($childIds, JSON_THROW_ON_ERROR),$pickupDetails ? json_encode($pickupDetails, JSON_THROW_ON_ERROR) : null,$token]);
    return ['id'=>(int)$db->lastInsertId(), 'requestToken'=>$token, 'status'=>'PENDING', 'reused'=>false];
}
