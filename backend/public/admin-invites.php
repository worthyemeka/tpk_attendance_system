<?php
declare(strict_types=1);

// Only accept one-time codes verified against the configured Petra project.
function tpk_email_code(string $email, ?string $code=null):bool {
    $key=trim((string)getenv('TPK_SUPABASE_PUBLISHABLE_KEY'));
    if(!$key||getenv('TPK_AUTH_MAIL_READY')!=='1'||!function_exists('curl_init'))return false;
    $request=['email'=>$email];
    if($code!==null){
        if(!preg_match('/^\d{6,10}$/D',$code))return false;
        $request+=['type'=>'email','token'=>$code];
    }else $request+=['create_user'=>true];
    $curl=curl_init('https://jxrlraznobohpqjldfwq.supabase.co/auth/v1/'.($code===null?'otp':'verify'));
    curl_setopt_array($curl,[CURLOPT_HTTPHEADER=>['apikey: '.$key,'Content-Type: application/json'],CURLOPT_POSTFIELDS=>json_encode($request),CURLOPT_RETURNTRANSFER=>true,CURLOPT_CONNECTTIMEOUT=>3,CURLOPT_TIMEOUT=>10]);
    $response=json_decode((string)curl_exec($curl),true);
    $status=curl_getinfo($curl,CURLINFO_RESPONSE_CODE);
    $transportError=curl_errno($curl);
    curl_close($curl);
    // Never log addresses, codes, API keys or provider response bodies.
    if($status<200||$status>=300||$transportError){
        error_log('[TPK auth mail] '.($code===null?'send':'verify').' status='.$status.' transport='.$transportError);
        return false;
    }
    return $status>=200&&$status<300&&($code===null||(!empty($response['user']['email_confirmed_at'])&&strtolower($response['user']['email']??'')===$email));
}

function tpk_admin_invite(PDO $db):never {
    $actor=api_actor($db,true);
    $v=api_input();
    $email=strtolower(trim((string)($v['email']??'')));
    $global=($v['global']??false)===true;
    if($global&&!$actor['globalAdmin'])api_error('FORBIDDEN','Only a Global Admin can invite another Global Admin.',403);
    if(!filter_var($email,FILTER_VALIDATE_EMAIL)||strlen($email)>150)api_error('INVALID_EMAIL','Check the email.',422);
    $campus=(int)$actor['campus_id'];
    $check=$db->prepare('SELECT id FROM staff_users WHERE email=?');
    $check->execute([$email]);
    if($check->fetchColumn())api_error('EXISTS','Use the team access controls for an existing account.',409);
    $db->beginTransaction();
    $q=$db->prepare('SELECT campus_id,expires_at>NOW() active FROM admin_invites WHERE email=? FOR UPDATE');
    $q->execute([$email]);$prior=$q->fetch();
    if($prior&&$prior['active']){$db->rollBack();api_error('PENDING','An invitation is pending for that address.',409);}
    $db->prepare('DELETE FROM admin_invites WHERE email=?')->execute([$email]);
    $db->prepare('INSERT INTO admin_invites VALUES(?,?,?,?,DATE_ADD(NOW(),INTERVAL 1 HOUR))')->execute([$email,$campus,(int)$global,$actor['id']]);
    if(!tpk_email_code($email)){$db->rollBack();api_error('DELIVERY','Email delivery is unavailable. No invitation was created.',503);}
    api_audit($db,$actor,'ADMIN_INVITED','Campus',$campus,['global'=>$global]);
    $db->commit();api_ok(['sent'=>true]);
}

function tpk_invite_claim(PDO $db,string $email,int $campus,string $code):?array {
    $q=$db->prepare("SELECT i.global_admin FROM admin_invites i JOIN staff_users s ON s.id=i.issuer
        LEFT JOIN staff_workspace_roles r ON r.staff_user_id=s.id
        WHERE i.email=? AND i.campus_id=? AND i.expires_at>NOW()
        AND s.is_active=1 AND s.account_status='VERIFIED' AND s.team_status<>'INACTIVE'
        AND s.access_level='TPK_SUPER_ADMIN' AND (r.global_admin=1 OR (s.campus_id=i.campus_id AND i.global_admin=0)) FOR UPDATE");
    $q->execute([$email,$campus]);$invite=$q->fetch();
    if(!$invite||!tpk_email_code($email,$code))return null;
    $db->prepare('DELETE FROM admin_invites WHERE email=?')->execute([$email]);
    return $invite;
}
