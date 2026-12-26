<?php
declare(strict_types=1);

// Called only through teacher-auth.php. Keep delivery separate from the public reset form.
function recovery_actor(PDO $db): array {
    if (!preg_match('/^Bearer ([a-f0-9]{64})$/i', $_SERVER['HTTP_AUTHORIZATION'] ?? '', $m)
        || !($actor = tpk_staff_session($db, $m[1]))) {
        json_response(['error'=>'Sign in again to continue.'], 401);
    }
    return $actor;
}

function recovery_eligible(array $person): bool {
    return (bool)$person['is_active'] && $person['account_status']==='VERIFIED'
        && $person['team_status']!=='INACTIVE' && $person['access_level']!=='EVENT_VOLUNTEER';
}

function recovery_can_issue(PDO $db, array $actor, array $person): bool {
    if ($actor['access_level']!=='TPK_SUPER_ADMIN' || (int)$person['id']===(int)$actor['staff_user_id']) return false;
    $role=workspace_role($db,(int)$actor['staff_user_id'],$actor['access_level']);
    $campus=$role['globalAdmin'] ? ($_SERVER['HTTP_X_TPK_CAMPUS'] ?? $actor['campus_code']) : $actor['campus_code'];
    $targetGlobal=workspace_role($db,(int)$person['id'],$person['access_level'])['globalAdmin'];
    return $campus===$person['campus_code'] && in_array($campus,TPK_TEACHER_CAMPUSES,true)
        && (!$targetGlobal || $role['globalAdmin']);
}

function recovery_recipient(array $p): string {
    return hash('sha256',json_encode([(int)$p['id'],$p['email'],(int)$p['campus_id'],$p['access_level'],$p['password_hash']],JSON_THROW_ON_ERROR));
}

function recovery_issue(PDO $db, array $target, int $issuer): string {
    $code=strtoupper(bin2hex(random_bytes(8)));
    $db->prepare('DELETE FROM teacher_recovery_codes WHERE staff_user_id=?')->execute([$target['id']]);
    $db->prepare("INSERT INTO teacher_recovery_codes(staff_user_id,issued_by,campus_id,recipient_hash,code_hash,expires_at)
        VALUES(?,?,?,?,?,DATE_ADD(NOW(),INTERVAL 15 MINUTE))")
        ->execute([$target['id'],$issuer,$target['campus_id'],recovery_recipient($target),hash('sha256',$code)]);
    audit($db,(int)$target['campus_id'],'TEACHER_RESET_ISSUED','StaffUser',(int)$target['id'],['issuedBy'=>$issuer]);
    return implode('-',str_split($code,4));
}

// Caller holds the teacher row lock until after the password update and session revocation.
function recovery_accept(PDO $db, array $target, string $code): bool {
    $query=$db->prepare('SELECT * FROM teacher_recovery_codes WHERE staff_user_id=? AND expires_at>NOW() AND attempts<5 FOR UPDATE');
    $query->execute([$target['id']]);
    $row=$query->fetch();
    if (!$row || !hash_equals($row['recipient_hash'],recovery_recipient($target))) return false;
    $code=strtoupper(preg_replace('/[\s-]+/','',$code));
    if(!hash_equals($row['code_hash'],hash('sha256',$code))){
        $db->prepare('UPDATE teacher_recovery_codes SET attempts=attempts+1 WHERE staff_user_id=?')->execute([$target['id']]);
        return false;
    }
    return true;
}

function recovery_save(PDO $db, array $target, string $password): void {
    $id=(int)$target['id'];
    $db->prepare("UPDATE teacher_profiles SET password_hash=? WHERE staff_user_id=?")->execute([password_hash($password,PASSWORD_DEFAULT),$id]);
    $db->prepare("UPDATE staff_sessions SET revoked_at=NOW() WHERE staff_user_id=? AND revoked_at IS NULL")->execute([$id]);
    $db->prepare('DELETE FROM teacher_recovery_codes WHERE staff_user_id=? OR issued_by=?')->execute([$id,$id]);
    audit($db,(int)$target['campus_id'],'TEACHER_PASSWORD_CHANGED','StaffUser',$id,[]);
}

function recovery_handle(PDO $db, string $action, array $input): void {
    header('Cache-Control: no-store');
    $actor=$action==='reset-password'?null:recovery_actor($db);
    $issue=$action==='issue-reset';
    $self=$action==='change-password';
    $email=strtolower(trim((string)($input['email']??'')));
    $password=$input['password']??'';
    if(!$self && !filter_var($email,FILTER_VALIDATE_EMAIL)) json_response(['error'=>'Enter a valid sign-in email.'],422);
    if(!$issue && (!is_string($password)||strlen(trim($password))<10||strlen($password)>72||str_contains($password,"\0"))) {
        json_response(['error'=>'Use 10 or more characters, up to 72 bytes.'],422);
    }
    if($issue && $actor['access_level']!=='TPK_SUPER_ADMIN') json_response(['error'=>'Super Admin access required.'],403);
    if(!$actor && (!is_string($input['code']??null)||trim($input['code'])==='')) json_response(['error'=>'Enter your one-time code.'],422);
    try {
        $db->beginTransaction();
        if($actor){
            $q=$db->prepare('SELECT password_hash FROM teacher_profiles WHERE staff_user_id=? FOR UPDATE');
            $q->execute([$actor['staff_user_id']]);
            if(!password_verify((string)($input['currentPassword']??''),(string)$q->fetchColumn())){
                $db->rollBack();
                json_response(['error'=>'Check your current password.'],403);
            }
        }
        $invalid='Check the email and reset code. Codes expire after 15 minutes or five incorrect attempts.';
        $q=$db->prepare("SELECT s.id,s.campus_id,c.code campus_code,s.access_level,s.is_active,s.team_status,s.account_status,s.email,p.password_hash
            FROM staff_users s JOIN teacher_profiles p ON p.staff_user_id=s.id JOIN campuses c ON c.id=s.campus_id WHERE "
            .($self?'s.id=?':'LOWER(TRIM(s.email))=?').' LIMIT 2 FOR UPDATE');
        $q->execute([$self?$actor['staff_user_id']:$email]);
        $rows=$q->fetchAll();
        $target=count($rows)===1?$rows[0]:null;
        if(!$target || !recovery_eligible($target) || !in_array($target['campus_code'],TPK_TEACHER_CAMPUSES,true)
            || ($issue && !recovery_can_issue($db,$actor,$target))){
            $db->rollBack();
            json_response(['error'=>$issue?'Choose an active account in this campus. A Global Admin reset must be issued by a different Global Admin.':$invalid],422);
        }
        if($issue){
            $code=recovery_issue($db,$target,(int)$actor['staff_user_id']);
            $db->commit();
            json_response(['code'=>$code]);
        }
        if(!$self && !(preg_match('/^\\d{6,10}$/D',trim($input['code'])) ? tpk_email_code($email,trim($input['code'])) : recovery_accept($db,$target,$input['code']))){
            $db->commit();
            json_response(['error'=>$invalid],422);
        }
        if(password_verify($password,$target['password_hash'])){
            $db->rollBack();
            json_response(['error'=>'Choose a different new password.'],422);
        }
        recovery_save($db,$target,$password);
        $db->commit();
        json_response(['changed'=>true]);
    } catch (Throwable $e) {
        if($db->inTransaction()) $db->rollBack();
        json_response(['error'=>'Could not complete this request. Please try again.'],500);
    }
}
