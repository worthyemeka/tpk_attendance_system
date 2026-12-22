<?php
// Run with a disposable MySQL session. Only the connection-local temporary table is used.
declare(strict_types=1);
require_once __DIR__.'/../public/module-visibility.php';
class Response extends Exception {
    public function __construct(public int $status, public array $payload = []) { parent::__construct(); }
}
function api_actor(PDO $db, bool $requireSuper = false): array {
    global $campus, $super;
    if ($requireSuper && !$super) throw new Response(403);
    return ['campus_id'=>$campus, 'id'=>45];
}
function api_input(): array { return $GLOBALS['input']; }
function api_ok(array $data): never { throw new Response(200, $data); }
function api_error(string $code, string $message, int $status): never { throw new Response($status); }
function check(int $expected, array $expectedHidden, array $input = []): void {
    global $db;
    $GLOBALS['input'] = $input;
    try { api_module_visibility($db, $input ? 'PATCH' : 'GET'); }
    catch (Response $result) {
        if ($result->status !== $expected || ($result->payload['hidden'] ?? []) !== $expectedHidden) {
            throw new RuntimeException("Unexpected module visibility response");
        }
        return;
    }
}
$db = new PDO('mysql:dbname=tpk_attendance_system;host=localhost', 'root', null, [PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION]);
$sql = file_get_contents(__DIR__.'/../database/module_visibility.sql');
$db->exec(str_replace('CREATE TABLE IF NOT EXISTS', 'CREATE TEMPORARY TABLE', $sql));
$campus = 1;
$super = false;
check(200, ['friendship']);
check(403, [], ['module'=>'friendship','visible'=>true]);
$super = true;
check(422, [], ['module'=>'settings','visible'=>false]);
check(422, [], ['module'=>'team','visible'=>'false']);
check(200, [], ['module'=>'friendship','visible'=>true]);
check(200, ['roster'], ['module'=>'roster','visible'=>false,'campusId'=>2]);
$campus = 2;
check(200, ['friendship']);
$campus = 1;
$super = false;
check(200, ['roster']);
$super = true;
check(200, [], ['module'=>'roster','visible'=>true]);
check(200, ['friendship'], ['module'=>'friendship','visible'=>false]);
echo "PASS: module defaults, validation, Super Admin requirement, campus isolation, hide and restore.\n";
