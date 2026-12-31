<?php
declare(strict_types=1);

// Only the trusted Vercel recovery handler can request eligibility or commit a
// reset after verifying a Supabase OTP. The signature covers the exact body.
function tpk_recovery_relay(PDO $db, string $raw, string $signature): never {
    header('Cache-Control: no-store');
    $secret=trim((string)getenv('TPK_RECOVERY_RELAY_SECRET'));
    if(strlen($secret)<32 || strlen($raw)>8192 ||
       !hash_equals(hash_hmac('sha256',$raw,$secret),$signature)) {
        json_response(['error'=>'Unavailable.'],403);
    }
    $input=json_decode($raw,true);
    if(!is_array($input)||abs(time()-(int)($input['timestamp']??0))>60)json_response(['error'=>'Expired request.'],422);
    $email=strtolower(trim((string)($input['email']??'')));
    $action=$input['action']??'';
    if(!filter_var($email,FILTER_VALIDATE_EMAIL)||!in_array($action,['eligible','reset'],true))json_response(['error'=>'Invalid request.'],422);
    $password=$input['password']??'';
    if($action==='reset'&&(!is_string($password)||strlen(trim($password))<10||strlen($password)>72||str_contains($password,"\0"))) {
        json_response(['error'=>'Use 10 or more characters, up to 72 bytes.'],422);
    }
    require_once __DIR__.'/teacher-recovery.php';
    try {
        $db->beginTransaction();
        $q=$db->prepare("SELECT s.id,s.campus_id,c.code campus_code,s.access_level,s.is_active,s.team_status,s.account_status,s.email,p.password_hash
          FROM staff_users s JOIN teacher_profiles p ON p.staff_user_id=s.id JOIN campuses c ON c.id=s.campus_id
          WHERE LOWER(TRIM(s.email))=? LIMIT 2 FOR UPDATE");
        $q->execute([$email]);$rows=$q->fetchAll();$target=count($rows)===1?$rows[0]:null;
        $eligible=$target&&recovery_eligible($target)&&in_array($target['campus_code'],TPK_TEACHER_CAMPUSES,true);
        if($action==='eligible'){
            $db->commit();
            json_response(['eligible'=>(bool)$eligible,'version'=>$eligible?hash_hmac('sha256',$target['password_hash'],$secret):null]);
        }
        if(!$eligible || !hash_equals(hash_hmac('sha256',$target['password_hash'],$secret),(string)($input['version']??''))){
            $db->rollBack();json_response(['error'=>'The reset could not be completed.'],422);
        }
        if(password_verify($password,$target['password_hash'])){$db->rollBack();json_response(['error'=>'Choose a different new password.'],422);}
        recovery_save($db,$target,$password);
        $db->commit();
        json_response(['changed'=>true]);
    } catch(Throwable $e){
        if($db->inTransaction())$db->rollBack();
        error_log('[TPK recovery relay] database update failed');
        json_response(['error'=>'The reset could not be completed.'],500);
    }
}
